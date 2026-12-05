// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the maths a sentence STATES is checked
//
// A model sentence (a line comment, a note sentence, a mark sentence) may state maths: "16(-1) - 12 gives -28", "x = 16 - 12 so 4 = 16", "the derivative
// 16x - 12 at -1 gives 28". The anti-hallucination guard saw only whether its numbers appeared somewhere. This module evaluates what is stated, with the
// engine's evaluator, in the context of the page and the question:
//
//   · a statement that QUOTES the page, the question, the worked solution or an engine reason (it appears there, whitespace and brackets aside) is the
//     student's or the engine's own words: allowed even when it is wrong (the student's slip may be quoted; the quote must match the line's actual text);
//   · otherwise it must be TRUE: closed values equal; a derivative or a function value equal to the question's or the page's own function; a chain the
//     engine proves; "X gives Y" and "X at x = a gives Y" evaluated;
//   · a sentence with a false statement is dropped; so is one that contains "=" whose statements the engine can neither prove nor find on the page.
// ─────────────────────────────────────────────────────────────────────────────
import { engineCheckLine, evalText, varsOfText, derivativeText, promptDefinitions, pageDefinitions, statementCheck, foldMath, plainTeX } from './veto.js';

const squash = s => foldMath(s).replace(/[\s$(){}\[\]]+/g, '').replace(/[′’`]/g, "'").replace(/×|·/g, '*').toLowerCase();
const FUNCS = /^(?:sin|cos|tan|sec|cosec|csc|cot|ln|log|exp|sqrt|pi|abs)$/;
const SHORT_WORDS = new Set(['so', 'is', 'in', 'at', 'if', 'or', 'to', 'by', 'of', 'as', 'it', 'be', 'we', 'an', 'on', 'no', 'up', 'us', 'do', 'go', 'he', 'me', 'my', 'am', 'and', 'the', 'for', 'not', 'but', 'are', 'was', 'has', 'had', 'its', 'now', 'then', 'with', 'from', 'that', 'this', 'when', 'gives', 'give', 'equals', 'line']);
/** A token that is maths (a number, an operator, a letter, a product of letters, an expression), not an English word. */
const isMathToken = t => {
  const w = t.replace(/[.,;:]+$/, '');
  if (!w) return false;
  if (/^[A-Za-z]{2,}$/.test(w)) return FUNCS.test(w) || (w.length === 2 && !SHORT_WORDS.has(w.toLowerCase()) && /^(?:d[a-z]|[a-z]{2})$/.test(w) && w !== 'dy' ? false : (FUNCS.test(w) || ['dy', 'dx', 'dt', 'du', 'dv', 'uv', 'xy', 'ab'].includes(w)));
  return /^[-+*/^=()\[\]0-9.A-Za-z\u2032'\u00b2\u00b3\u2212\u00d7\u00b7\u03c0\u221a_]+$/.test(w);
};
/** Runs of maths tokens in a sentence (words break a run). */
function mathRuns(text) {
  const runs = []; let cur = [];
  for (const raw of String(text).split(/\s+/)) {
    if (isMathToken(raw)) cur.push(raw.replace(/[.,;:]+$/, '')); else { if (cur.length) runs.push(cur); cur = []; }
    if (/[.,;:]$/.test(raw) && cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs.map(r => r.join(' '));
}

/** The equalities a sentence states ("so dy/dx = 16x - 2 in one line" gives "dy/dx = 16x - 2"); a run with "=" is one statement. */
export function statementsIn(sentence) {
  return mathRuns(sentence).filter(r => r.includes('=') && !/^=|=$/.test(r.replace(/\s+/g, ''))).map(r => r.replace(/\s*=\s*/g, ' = '));
}

const NUM = '-?\\d+(?:\\.\\d+)?';
const VERB = new RegExp(`\\b(?:gives|give|equals|comes to|evaluates to|was evaluated as|is evaluated as|becomes)\\s+(${NUM})(?![\\d.]*[A-Za-z(])`, 'g');
const AT = new RegExp(`(?:at|when|for|with)\\s+(?:([a-z])\\s*=\\s*)?(${NUM})`, 'i');
/** The expression just before a verb: the trailing run of maths tokens, with an "at x = a" phrase taken off. */
function exprBefore(pre) {
  let t = pre.replace(/\s+(?:at|when|for|with)\s+(?:[a-z]\s*=\s*)?-?\d+(?:\.\d+)?\s*$/i, '').trim();
  const toks = t.split(/\s+/); const keep = [];
  let i = toks.length - 1;
  for (; i >= 0; i--) { if (!isMathToken(toks[i])) break; if (i < toks.length - 1 && /[.,;:]$/.test(toks[i])) break; keep.unshift(toks[i].replace(/[.,;:]+$/, '')); }
  // "subtracting 4 from 9 gives 5": the run is only the end of a larger phrase, so it is not judged
  if (i >= 0 && /^(?:from|by|to|of|with|and|between|into|than|over|under|per|plus|minus|times|substituting|substitute|putting|put|setting|using|taking|take|if|differentiating|differentiate|integrating|integrate|integral|constant|number)$/i.test(toks[i])) return '';
  return keep.join(' ');
}
// a relation between two plain numbers (not the tail of a longer expression), and the phrases that report what the student wrote or the engine found
const LITERAL = /(?<![A-Za-z_.])(?<![\d.)(^*/+\-]\s*)(-?\d+(?:\.\d+)?)\s*(=|≠|<=|>=|<|>|≤|≥)\s*(-?\d+(?:\.\d+)?)(?![\w.]|\s*[(^*/+\-]|\.\d)/g;
const REPORTING = /\b(?:you (?:wrote|have written|put|got|had)|written|wrote|your line|states?|stated|reads?)\b/i;
const SUBSTITUTES = new RegExp(`\\bsubstitut\\w*\\s+(?:[a-z]\\s*=\\s*)?(${NUM})\\s+(?:(?:in|into)\\s+[^.,;]*?\\s+)?(?:gives?|giving|equals?|yields?|results? in|makes|produces|comes to)\\s+(${NUM})(?![\\d.]*[A-Za-z(])`, 'gi');
const DERIV = /derivative of ([^,;]+?) (?:is|equals|gives) ([^,;.]+?)(?:[.,;]|$)/gi;

/**
 * A checker for one page. `lines` the student's lines, `prompt` the question's text (TeX allowed), `reference` the worked solution as text,
 * `quotable` more text that may be quoted (the engine's own reasons and corrected lines).
 * check(sentence, { upTo }): { ok, why } with `upTo` the line index the sentence is about (the context is the lines above it), or null for the whole page.
 */
export function makeChecker({ lines, prompt = '', reference = '', quotable = '' }) {
  const corpus = squash(`${String(prompt).replace(/\\\(|\\\)/g, '')}\n${plainTeX(prompt)}\n${reference}\n${plainTeX(reference)}\n${quotable}`);
  // The student's own lines are matched on whole statement boundaries (the start of a line, or just after an "="): "12 = -28" is not a quote of the tail of "16(-1) - 12 = -28".
  const PREFIXES = /^(?:at|so|hence|then|therefore|thus|now|let|put|when|for|we get|step\s*\d+\s*[:.)-]?)\s*/i;
  const lineForms = lines.flatMap(l => { const forms = [String(l)]; let t = String(l); for (let k = 0; k < 3 && PREFIXES.test(t); k++) { t = t.replace(PREFIXES, ''); forms.push(t); } return forms.map(squash); });
  const quotedInLines = st => {
    const q = squash(st);
    if (!q) return false;
    for (const L of lineForms) {
      for (let idx = L.indexOf(q); idx !== -1; idx = L.indexOf(q, idx + 1)) {
        const before = idx === 0 || '=,;:'.includes(L[idx - 1]);
        const after = idx + q.length === L.length || '=,;:.'.includes(L[idx + q.length]);
        if (before && after) return true;
      }
    }
    return false;
  };
  const quoted = st => quotedInLines(st) || corpus.includes(squash(st));
  const check = (sentence, { upTo = null } = {}) => {
    const text = String(sentence ?? '');
    const above = upTo === null ? lines : lines.slice(0, upTo + 1);
    const promptDefs = promptDefinitions(prompt);
    const pageDefs = pageDefinitions(above);
    let unverifiable = false;
    // (a) a false relation between plain numbers ("3 = -1", "12 = -28") is dropped wherever it stands, unless the sentence reports the student's own written line
    for (const m of foldMath(text).matchAll(LITERAL)) {
      const a = Number(m[1]), b = Number(m[3]), rel = m[2];
      const holds = rel === '=' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : rel === '≠' ? a !== b : rel === '<' ? a < b : rel === '>' ? a > b : rel === '≤' || rel === '<=' ? a <= b : a >= b;
      if (!holds && !(REPORTING.test(text) && quotedInLines(`${m[1]} ${rel} ${m[3]}`))) return { ok: false, why: `false relation between numbers: ${m[0]}` };
    }
    // (b) "substituting a gives V": the expression in force (the line discussed, the line it names, else any line or the question's function) at a must give V
    for (const m of foldMath(text).matchAll(SUBSTITUTES)) {
      const a = Number(m[1]), v = Number(m[2]);
      const named = [...text.matchAll(/\blines?\s+(\d+)/gi)].map(x => Number(x[1]) - 1).filter(n => n >= 0 && n < lines.length);
      const scope = /\b(?:last|final) line\b/i.test(text) ? [lines.length - 1] : named.length ? named : upTo !== null ? [upTo] : lines.map((_, i) => i);
      let seen = 0, hit = false;
      const tryScope = idxs => { for (const i of idxs) {
        for (const side of String(lines[i] ?? '').split('=')) {
          const vars = varsOfText(side);
          if (!vars || vars.length !== 1) continue;
          const got = evalText(side, { [vars[0]]: a });
          if (got === null) continue;
          seen++; if (Math.abs(got - v) <= 1e-6 * Math.max(1, Math.abs(v))) hit = true;
        }
      } };
      tryScope(scope);
      if (!seen) tryScope(lines.map((_, i) => i));          // the line named holds nothing to evaluate: look at the whole page
      if (!hit) for (const defs of [promptDefs]) for (const d of Object.values(defs)) { const vars = varsOfText(d.rhs); if (vars && vars.length === 1) { const got = evalText(d.rhs, { [vars[0]]: a }); if (got !== null) { seen++; if (Math.abs(got - v) <= 1e-6 * Math.max(1, Math.abs(v))) hit = true; } } }
      if (!hit) return { ok: false, why: seen ? `substituting ${a} does not give ${v}` : `substituting ${a} gives ${v}: the engine has no expression to evaluate` };
    }
    for (const st of statementsIn(text)) {
      if (quoted(st)) continue;
      const parts = st.split('=').map(x => x.trim());
      // closed values
      const vals = parts.map(x => evalText(x, {}));
      if (vals.every(v => v !== null)) {
        if (vals.some(v => Math.abs(v - vals[0]) > 1e-9 * Math.max(1, Math.abs(vals[0])))) return { ok: false, why: `false statement: ${st}` };
        continue;
      }
      // a bare value for a letter ("x = -1") asserts nothing the engine can check; its number is held to the page by the number guard
      if (parts.length === 2 && /^[A-Za-z][\u2032']?$/.test(parts[0]) && vals[1] !== null) continue;
      // the question's or the page's own function
      let decided = false;
      for (const defs of [promptDefs, pageDefs]) {
        if (!Object.keys(defs).length) continue;
        const r = statementCheck(foldMath(st), defs);
        if (r === 'refuted') return { ok: false, why: `disagrees with the function: ${st}` };
        if (r === 'proved') decided = true;
      }
      if (decided) continue;
      const r = engineCheckLine(st, { above, prompt, reference });
      if (r.refuted) return { ok: false, why: `refuted: ${st}` };
      if (r.proved) continue;
      unverifiable = true;
    }
    // "X gives Y", "X at x = a gives Y"
    const at = AT.exec(text);
    for (const m of text.matchAll(VERB)) {
      const expr = exprBefore(text.slice(0, m.index));
      const want = Number(m[1]);
      if (!expr || /=\s*$/.test(text.slice(0, m.index).trimEnd()) || quoted(`${expr}=${m[1]}`)) continue;
      const vars = varsOfText(expr);
      if (!vars) continue;
      let got = null;
      if (vars.length === 0) got = evalText(expr, {});
      else if (vars.length === 1 && at) got = evalText(expr, { [vars[0]]: Number(at[2]) });
      if (got !== null && Math.abs(got - want) > 1e-6 * Math.max(1, Math.abs(want))) return { ok: false, why: `false: ${expr} gives ${got}, not ${want}` };
    }
    // "the derivative of F is G"
    for (const m of text.matchAll(DERIV)) {
      const F = m[1].replace(/^(?:the\s+)?(?:function\s+)?/i, '').trim(), G = m[2].trim();
      const vf = varsOfText(F), vg = varsOfText(G);
      if (!vf || !vg || vf.length !== 1 || vg.length > 1 || (vg.length === 1 && vg[0] !== vf[0]) || quoted(`${F}=${G}`)) continue;
      let bad = false, n = 0;
      for (const x of [-1.7, -0.6, 0.8, 1.9, 2.7]) { const a = derivativeText(F, vf[0], x), b = evalText(G, { [vf[0]]: x }); if (a === null || b === null) continue; n++; if (Math.abs(a - b) > 1e-4 * Math.max(1, Math.abs(a))) bad = true; }
      if (bad && n >= 3) return { ok: false, why: `false derivative: ${F}` };
    }
    if (unverifiable) return { ok: false, why: 'states maths the engine cannot verify and the page does not contain' };
    return { ok: true };
  };
  return { check, quoted };
}
