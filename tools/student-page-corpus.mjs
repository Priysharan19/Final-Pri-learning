// Pri Learning · the student-page corpus (27 November 2026)
//
// The coverage tools measure the TERSE worked solutions of the generators and the bank. The owner photographs the pages students really write: the question
// restated at the top (wrapped over lines), "Solution:" / "Given:" / "Method:" headings, "Let u = ..., v = ..." definitions, the standard formula stated before
// it is used, "=" continuation chains under a head line, "At x = a:" conditions, substitutions, and a boxed named answer ("Gradient = -18") and a sentence.
// This tool SYNTHESISES such pages, deterministically, from each question and its worked solution, marks them through the same server path a photo's
// lines take (reader-shaped line text -> practice marker -> interpreter -> proved/display passes -> the marked page), and measures what the page says.
//
// Every synthesised line carries GROUND TRUTH: true by construction (and machine-verified where it is an equality), or the one planted error of a WRONG variant.
// Metrics (per topic and overall): the share of TRUE lines ticked or correctly neutral; the share left "not checked"; the share of ticks with a specific verified reason /
// a class phrase / "True as written"; TRUE lines crossed (must be 0); planted errors crossed at their line / missed / WRONG LINE TICKED or neutralised (must be 0).
//
//   node tools/student-page-corpus.mjs                 measure the whole corpus (about 6,000 pages, under a minute) and print the summary
//   node tools/student-page-corpus.mjs --sample        a deterministic sample (3 seeds per cell, every ninth bank part)
//   node tools/student-page-corpus.mjs --check         compare with docs/marking/student-page-corpus-floor.json (ratchet: only down for not-checked and "True as written")
//   node tools/student-page-corpus.mjs --write-floor   rewrite the floor from this run (a reviewed change)
//   node tools/student-page-corpus.mjs --gaps          rank the remaining unchecked / generic line kinds (counts and examples)
//   node tools/student-page-corpus.mjs --shard=i/n     the i-th of n deterministic slices (CI shards)
// Evidence class: SYNTHETIC pages (not a student's, not a photo); a regression and ranking instrument, never a claim about real students or the reader.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.PRI_EDITION = process.env.CORPUS_EDITION || 'prithagoras';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
export const FLOOR_FILE = path.join(ROOT, 'docs', 'marking', 'student-page-corpus-floor.json');
const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const valueOf = n => { const a = argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };

// ── deterministic helpers ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const bit = (id, k) => (hash(`${id}:${k}`) & 1) === 1;
const pick = (id, k, n) => hash(`${id}:${k}`) % n;

// ── TeX to the text a reader returns ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function group(s, i) {            // s[i] === '{' -> [content, indexAfter]
  let d = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}') { d--; if (d === 0) return [s.slice(i + 1, j), j + 1]; } }
  return null;
}
const simple = t => /^[A-Za-z0-9.′']+$/.test(t) || /^\(.*\)$/.test(t) && !/\)\s*[(A-Za-z0-9]/.test(t.slice(1, -1).replace(/\([^()]*\)/g, '')) && balancedParens(t);
function balancedParens(t) { let d = 0; for (let i = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')') { d--; if (d === 0 && i < t.length - 1) return false; } } return d === 0; }
const wrap = t => (simple(t) ? t : `(${t})`);
const GREEK = { '\\theta': 'θ', '\\alpha': 'α', '\\beta': 'β', '\\pi': 'π', '\\lambda': 'λ', '\\mu': 'μ', '\\sigma': 'σ', '\\Delta': 'Δ', '\\gamma': 'γ' };
const SYM = { '\\times': '×', '\\cdot': '×', '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥', '\\neq': '≠', '\\approx': '≈', '\\Rightarrow': '=>', '\\therefore': '∴', '\\pm': '±', '\\infty': '∞', '\\ldots': '...', '\\cdots': '...', '\\prime': '′' };
/** TeX -> reader text, or null when a command is left over. `minus` is the minus sign the page uses. */
export function readerText(tex, minus = '-') {
  const walk = s => {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\') {
        const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); if (!m) return null;
        const cmd = `\\${m[1]}`;
        i += cmd.length - 1;
        if (cmd === '\\dfrac' || cmd === '\\frac') {
          while (s[i + 1] === ' ') i++;
          const a = group(s, i + 1); if (!a) return null; const b = group(s, a[1]); if (!b) return null; i = b[1] - 1;
          const n = walk(a[0]), d = walk(b[0]); if (n === null || d === null) return null;
          out += `${wrap(n)}/${wrap(d)}`;
        } else if (cmd === '\\sqrt') {
          if (s[i + 1] === '[') return null;
          const a = group(s, i + 1); if (!a) return null; i = a[1] - 1; const n = walk(a[0]); if (n === null) return null; out += simple(n) && !/[+\-−]/.test(n) ? `√${n}` : `√(${n})`;
        } else if (cmd === '\\text' || cmd === '\\mathrm' || cmd === '\\textbf') {
          const a = group(s, i + 1); if (!a) return null; i = a[1] - 1; out += a[0];
        } else if (cmd === '\\left' || cmd === '\\right' || cmd === '\\displaystyle') { /* nothing */ }
        else if (cmd === '\\;' || cmd === '\\,' || cmd === '\\!' || cmd === '\\ ' || cmd === '\\quad' || cmd === '\\qquad') out += ' ';
        else if (cmd === '\\circ') out += '°';
        else if (cmd === '\\%') out += '%';
        else if (cmd === '\\$') out += '$';
        else if (cmd === '\\|') out += '|';
        else if (cmd === '\\{') out += '{'; else if (cmd === '\\}') out += '}';
        else if (['\\sin', '\\cos', '\\tan', '\\ln', '\\log', '\\sec', '\\exp'].includes(cmd)) out += cmd.slice(1);
        else if (GREEK[cmd]) out += GREEK[cmd];
        else if (SYM[cmd]) out += SYM[cmd];
        else return null;
      } else if (c === '^' || c === '_') {
        let body;
        if (s[i + 1] === '{') { const a = group(s, i + 1); if (!a) return null; body = walk(a[0]); i = a[1] - 1; } else if (s.startsWith('\\circ', i + 1)) { out += '°'; i += 5; continue; } else { body = s[i + 1] ?? ''; i += 1; }
        if (body === null) return null;
        if (body === '°') { out += '°'; continue; }
        out += `${c}${/^[A-Za-z0-9]$/.test(body) ? body : `(${body})`}`;
      } else if (c === '{' || c === '}') { /* grouping */ }
      else if (c === "'") out += '′';
      else if (c === '-') out += minus;
      else out += c;
    }
    return out;
  };
  const r = walk(String(tex));
  return r === null ? null : r.replace(/\s+/g, ' ').replace(/(?<!\d)\s*,\s*|\s*,\s*(?!\d)/g, ', ').trim();
}

// ── the expression engine: is a stated equality true? ───────────────────────────────────────────────────────────────────────────────────────
let E = null;
const SAMPLES = [0.7, 1.3, 2.1, -0.9, 3.4];
/** true / false / null (cannot say) for "a = b = c": every adjacent pair equal at sample points. */
function chainTruth(sides) {
  if (!E || sides.length < 2) return null;
  const asts = sides.map(s => { try { return E.astOf(s); } catch { return null; } });
  if (asts.some(a => !a || a.t === 'equation')) return null;
  const names = new Set(); for (const a of asts) for (const v of E.variablesOf(a)) names.add(v);
  if ([...names].some(v => v.length > 1 && !/^(?:pi|e)$/.test(v))) return null;
  let compared = 0;
  for (let k = 0; k < SAMPLES.length; k++) {
    const env = {}; [...names].forEach((v, j) => { env[v] = SAMPLES[(k + j) % SAMPLES.length]; });
    const vals = asts.map(a => { try { return E.evaluate(a, env); } catch { return NaN; } });
    if (vals.some(v => !Number.isFinite(v))) continue;
    compared++;
    for (let i = 1; i < vals.length; i++) if (Math.abs(vals[i] - vals[0]) > 1e-7 * Math.max(1, Math.abs(vals[0]))) return false;
  }
  return compared >= 2 ? true : null;
}
const topSplit = (s, ch) => { const parts = []; let d = 0, last = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ch && d === 0) { parts.push(s.slice(last, i)); last = i + 1; } } parts.push(s.slice(last)); return parts.map(x => x.trim()); };
const unminus = s => s.replace(/−/g, '-');

// ── the worked solution as reader lines ──────────────────────────────────────────────────────────────────────────────────────────────────────
const stripBold = t => String(t).replace(/\*\*/g, '').replace(/\\\$/g, '\u0001');
/** The prompt as the student would copy it: maths spans in reader text, words as they are. null when it holds a table or a figure. */
export function restatedText(prompt, minus) {
  if (/\\begin\{|\n\n|!\[|\[figure/i.test(prompt)) return null;
  const t = stripBold(prompt); let out = '', last = 0;
  for (const m of t.matchAll(/\$\$?([^$]+)\$\$?/g)) {
    const r = readerText(m[1], minus); if (r === null) return null;
    out += t.slice(last, m.index) + r; last = m.index + m[0].length;
  }
  out += t.slice(last);
  return out.replace(/\u0001/g, '$').replace(/\s+/g, ' ').trim();
}
/** Wrap at spaces into 1 to 3 lines (a word is never broken; a maths expression with spaces may be, as a real page wraps). */
export function wrapText(text, parts) {
  if (parts <= 1 || text.length < 50) return [text];
  const words = text.split(' '), lines = [], per = Math.ceil(text.length / parts);
  let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > per && lines.length < parts - 1) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) lines.push(cur);
  return lines;
}

/** Pieces of one maths span: split on the separators a worked step uses between statements. */
function piecesOf(tex) {
  return tex.replace(/\\(?:quad|qquad)/g, ';;').replace(/,\\;|,\\ |\\;|\\text\{\s*(?:and|or)\s*\}/g, ';;').split(';;').map(x => x.trim().replace(/^,|,$/g, '').trim()).filter(Boolean);
}
/** Lines of one worked step: { text, kind, truth } with chains split head + continuations. */
function stepLines(step, minus) {
  const out = [];
  const spans = [...String(step.d ?? '').matchAll(/\$([^$]+)\$/g)].map(m => m[1]);
  for (const sp of spans) for (const piece of piecesOf(sp)) {
    if (/\\approx|\\text|\\ge|\\le|<|>|\\ne/.test(piece)) continue;
    const r = readerText(piece, minus); if (r === null) continue;
    if (r.includes('=>')) { out.push({ text: r, kind: 'implication', truth: 'authored', step: step.h }); continue; }
    const sides = topSplit(r, '=');
    if (sides.length < 2 || sides.some(x => !x)) continue;
    const t = chainTruth(sides.map(unminus));
    if (t === false) continue;                              // a worked step the engine does not read as equal (a rounding, a unit): not scored
    out.push({ text: `${sides[0]} = ${sides[1]}`, kind: 'chain-head', truth: t === true ? 'verified' : 'authored', step: step.h });
    for (let i = 2; i < sides.length; i++) out.push({ text: `= ${sides[i]}`, kind: 'continuation', truth: t === true ? 'verified' : 'authored', step: step.h });
  }
  return out;
}

const NOUNS = ['gradient', 'area', 'volume', 'rate', 'value', 'derivative', 'speed', 'velocity', 'acceleration', 'distance', 'amount', 'balance', 'sum', 'total', 'probability', 'mean', 'length', 'angle', 'height', 'cost', 'profit', 'radius', 'perimeter', 'slope'];
const askedNoun = prompt => { const m = new RegExp(`\\b(?:find|calculate|determine|what is|evaluate) (?:the )?(?:exact |total |maximum |minimum )?(${NOUNS.join('|')})\\b`, 'i').exec(String(prompt)); return m ? m[1].toLowerCase() : null; };
const askedLetter = prompt => { const m = /\b(?:find|calculate|determine) (?:the )?(?:values? of )?(?:the )?(?:constant |unknown )?\$([a-z])\$/i.exec(String(prompt)); return m ? m[1] : null; };
/** The decimal places a prompt asks for ("to 2 decimal places", "three decimal places"), or null. A named answer is rounded only where the question asks for rounding, and never to fewer places than it asks. */
const askedDecimals = prompt => { const m = /\b(one|two|three|four|1|2|3|4)\s+decimal\s+places?/i.exec(String(prompt)); if (!m) return null; return { one: 1, two: 2, three: 3, four: 4 }[m[1].toLowerCase()] ?? Number(m[1]); };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const unitOf = steps => { const last = steps.at(-1)?.d ?? ''; const m = /\$\s*(?:[^$]*)\$\s*([A-Za-z][A-Za-z0-9 ²/]*)\s*$/.exec(last); const u = m ? m[1].trim() : ''; return /^(?:seats|users|terms|dollars|litres|cm|m|km|metres|years|days|hours|m\/s|m²|cm²|m²\/day|mg\/L per hour)$/.test(u) ? u : ''; };

/** The function of the prompt: the right-hand side of the first `y = ...`, `f(x) = ...` span, as TeX. */
const functionOf = prompt => { const m = /\$\s*(?:y|f\(x\)|A|V|C)\s*=\s*([^$]+)\$/.exec(String(prompt)); return m ? m[1].trim() : null; };
const conditionOf = prompt => { const m = /(?:at|when|where|for)\b[^$.]*\$([a-z])\s*=\s*(-?\d+(?:\.\d+)?)\$/i.exec(String(prompt)); return m ? { v: m[1], a: m[2] } : null; };

/** Method lines the worked solution implies. Each returns [{ text, kind, truth }] placed before the worked lines, and which worked lines it replaces. */
function methodLines(q, steps, minus, id = '') {
  const out = { before: [], formulaFor: null };
  const prompt = String(q.prompt);
  const hs = steps.map(s => String(s.h ?? '')).join(' | ');
  const f = functionOf(prompt);
  const U = (u, v, variant = 'plain') => ({ text: `Let u = ${u}, v = ${v}`, kind: 'definitions', truth: 'construction', variant });
  if (/product rule/i.test(hs) && f) {
    const m = /^\(([^()]+)\)\s*\(([^()]+)\)$/.exec(f.replace(/\\left|\\right/g, '')) || /^(x\^\{?\d\}?)\s*\(([^()]+)\)$/.exec(f);
    if (m) {
      const a = readerText(m[1], minus), b = readerText(m[2], minus);
      // valid alternatives the student may choose: the factors the other way round (u x v is still y)
      const swapped = bit(id, 'swapuv') && a && b;
      if (a && b) { out.before.push(swapped ? U(b, a, 'swapped') : U(a, b), { text: 'dy/dx = u′v + uv′', kind: 'formula', truth: 'construction', formula: 'product' }); out.formulaFor = 'product'; out.parts = swapped ? [b, a] : [a, b]; }
    }
  } else if (/quotient rule/i.test(hs) && f) {
    const m = /^\\d?frac\{(.+)\}\{(.+)\}$/.exec(f);
    if (m) { const a = readerText(m[1], minus), b = readerText(m[2], minus); if (a && b && bit(id, 'quotasproduct')) { out.before.push(U(a, `(${b})^(${minus}1)`, 'product-for-quotient'), { text: 'dy/dx = u′v + uv′', kind: 'formula', truth: 'construction', formula: 'product' }); out.formulaFor = 'product'; out.parts = [a, `(${b})^(-1)`]; } else if (a && b) { out.before.push(U(a, b), { text: 'dy/dx = (u′v − uv′)/v^2', kind: 'formula', truth: 'construction', formula: 'quotient' }); out.formulaFor = 'quotient'; out.parts = [a, b]; } }
  }
  return out;
}

const answerOf = q => {
  const a = q.answer || {};
  if (typeof a.canonicalInput === 'string' && a.canonicalInput) return a.canonicalInput;
  if (typeof a.value === 'number' && Number.isFinite(a.value)) return String(Math.round(a.value * 1e9) / 1e9);
  if (typeof a.expr === 'string') return a.expr;
  return null;
};
const showNumber = (s, minus) => String(s).replace(/-/g, minus);

/**
 * One student-style page for a question: { lines: [{text, kind, truth}], answer, id, topic }.
 * Deterministic in (id): the layout choices are bits of a hash.
 */
export function synthesise(q, id, topic) {
  const minus = bit(id, 'minus') ? '−' : '-';
  const steps = Array.isArray(q.steps) ? q.steps : [];
  if (!steps.length) return null;
  const answer = answerOf(q);
  if (answer === null) return null;
  const lines = [];
  const push = (text, kind, truth = 'construction', extra = {}) => lines.push({ text, kind, truth, ...extra });
  // 1  the restated question, wrapped over 1 to 3 lines
  const rest = restatedText(q.prompt, minus);
  if (rest && !bit(id, 'norestate')) { const parts = 1 + pick(id, 'wrap', 3); wrapText(rest, parts).forEach((t, k, all) => push(t, 'restated', 'construction', { part: all.length > 1 ? `${k + 1}/${all.length}` : null })); }
  // 2  headings
  if (bit(id, 'solution')) push(bit(id, 'colon') ? 'Solution:' : 'Solution', 'heading');
  const noun = askedNoun(q.prompt);
  if (bit(id, 'given') && functionOf(q.prompt)) { const fr = readerText(functionOf(q.prompt), minus); const lhs = /\$\s*(y|f\(x\)|A|V|C)\s*=/.exec(q.prompt)?.[1]; if (fr && lhs) push(`Given: ${lhs} = ${fr}`, 'given'); }
  if (bit(id, 'tofind') && noun) push(`To find: the ${noun}.`, 'aim');
  // 3-4  definitions and the formula the method implies
  const method = methodLines(q, steps, minus, id);
  if (method.before.length && bit(id, 'methodhead')) push(`Method: Use the ${method.formulaFor} rule.`, 'method');
  if (bit(id, 'working')) push('Working:', 'heading');
  for (const m of method.before) push(m.text, m.kind, m.truth, { formula: m.formula ?? null });
  // 5-7  the worked steps as lines; a condition line before the first substitution
  const cond = conditionOf(q.prompt);
  let condDone = false;
  const worked = [];
  const variant = method.before.find(l => l.kind === 'definitions')?.variant ?? 'plain';
  for (const st of steps) {
    let sl = stepLines(st, minus);
    // the derivative lines of the parts are about the page's own u and v: swapped factors swap them; a quotient written as a product has no simple u′, v′ lines
    if (variant === 'swapped') sl = sl.map(x => (/^[uv]′ = /.test(x.text) ? { ...x, text: x.text.replace(/^([uv])′/, (m, c) => `${c === 'u' ? 'v' : 'u'}′`) } : x));
    if (variant === 'product-for-quotient') sl = sl.filter(x => !/^[uv]′ = /.test(x.text));
    const isSub = /substitut|evaluate|rate|gradient|value|total/i.test(String(st.h));
    if (cond && !condDone && isSub && sl.length) {
      const kinds = ['At', 'When', 'Sub'];
      const form = [`At ${cond.v} = ${showNumber(cond.a, minus)}:`, `When ${cond.v} = ${showNumber(cond.a, minus)},`, `Sub ${cond.v} = ${showNumber(cond.a, minus)}`, `at ${cond.v} = ${showNumber(cond.a, minus)}`][pick(id, 'cond', 4)];
      worked.push({ text: form, kind: 'condition', truth: 'construction' }); condDone = true; void kinds;
    }
    // the rule step of a product / quotient page: the head `dy/dx = u′v + uv′` is on the page already, so the derivative line continues it
    if (method.formulaFor && /^(?:y|[A-Z])′ = /.test(sl[0]?.text ?? '') && /rule/i.test(String(st.h))) {
      const [h, ...rest2] = sl;
      worked.push({ ...h, text: h.text.replace(/^(?:y|[A-Z])′ =/, '='), kind: 'continuation', truth: h.truth, subkind: 'rule-expansion' }, ...rest2);
      continue;
    }
    for (const l of sl) worked.push(l);
  }
  for (const l of worked) lines.push(l);
  // (c) a second method / check block: the student works the last line again under a "Check:" heading (true by construction: it is the worked line)
  const lastWorked = [...lines].reverse().find(l => l.kind === 'chain-head' || l.kind === 'continuation');
  if (lastWorked && bit(id, 'check') && lastWorked.kind === 'chain-head') { push('Check:', 'heading'); push(lastWorked.text, 'check', lastWorked.truth); }
  // 8  the answer line and a sentence
  const numeric = typeof q.answer?.value === 'number' && !q.answer.canonicalInput;
  const unit = unitOf(steps);
  const letter = askedLetter(q.prompt);
  if (numeric && letter && bit(id, 'named')) push(`${letter} = ${showNumber(answer, minus)}${unit ? ` ${unit}` : ''}`, 'answer-named', 'construction', { value: answer });
  else if (numeric && noun && bit(id, 'named')) push(`${cap(noun)} = ${showNumber(answer, minus)}${unit ? ` ${unit}` : ''}`, 'answer-named', 'construction', { value: answer });
  else if (bit(id, 'ans')) push(`Answer: ${showNumber(answer, minus)}${unit ? ` ${unit}` : ''}`, 'answer-labelled', 'construction', { value: answer });
  // (b) a rounded named answer: the value to 4 places in the chain, then the answer to 1 to 4 places (a correct rounding of it), or as the exact fraction
  const av = Number(answer);
  if (numeric && Number.isFinite(av) && !Number.isInteger(av) && Math.abs(av) < 1e6 && bit(id, 'rounded') && askedDecimals(q.prompt) !== null) {
    const dp = Math.min(4, Math.max(askedDecimals(q.prompt), 1 + pick(id, 'dp', 4)));
    // a continuation `= 6.6000` is only a true line when the line above comes to that value (the answer): under an intermediate value (`= 11.47`) it is a false continuation, so it is not written
    const above = lines[lines.length - 1];
    const aboveLast = above ? String(above.text).split(/[=≈]/).pop().replace(/[^0-9.\-−]/g, '').replace(/−/g, '-') : '';
    const aboveIsValue = above && /[=≈]/.test(above.text) && /^-?\d+(?:\.\d+)?$/.test(aboveLast) && !['restated', 'heading', 'given', 'aim', 'method', 'answer-named', 'answer-labelled', 'conclusion'].includes(above.kind);
    if (!aboveIsValue || Math.abs(Number(aboveLast) - av) <= 0.01 * Math.max(1, Math.abs(av))) push(`= ${showNumber(av.toFixed(4), minus)}`, 'chain-rounded', 'construction', { subkind: 'rounded-chain' });
    push(`Answer = ${showNumber(av.toFixed(dp), minus)}`, 'answer-rounded', 'construction', { value: av.toFixed(dp), dp });
  }
  if (numeric && (noun || letter) && bit(id, 'concl')) push(letter ? `So ${letter} = ${showNumber(answer, minus)}${unit ? ` ${unit}` : ''}.` : `So the ${noun} is ${showNumber(answer, minus)}${unit ? ` ${unit}` : ''}.`, 'conclusion', 'construction', { value: answer });
  // a page needs working: at least one line of working besides the restated question, headings and the answer, and three lines in all (a marked page needs two)
  if (lines.filter(l => !['restated', 'heading', 'given', 'aim', 'method', 'answer-named', 'answer-labelled', 'conclusion'].includes(l.kind)).length < 1 || lines.length < 3) return null;
  const fnTex = functionOf(q.prompt);
  return { id, topic, lines, answer, question: q, parts: method.parts ?? null, fn: fnTex ? readerText(fnTex, '-') : null };
}

// ── wrong variants: one planted error ────────────────────────────────────────────────────────────────────────────────────────────────────────
const bump = (tok, id, k) => { const n = Number(tok.replace(/[−]/g, '-')); const d = [1, -1, 2, 3][pick(id, `bump${k}`, 4)]; const v = Number.isInteger(n) ? n + d : Math.round((n + d) * 100) / 100; return String(v); };
/** Change one number token of `text` after `from` (index), or null. */
function mutateNumber(text, from, id, k) {
  const re = /\d+(?:\.\d+)?/g; const hits = []; let m;
  while ((m = re.exec(text))) if (m.index >= from && !/[A-Za-z^_]/.test(text[m.index - 1] ?? ' ')) hits.push(m);
  if (!hits.length) return null;
  const h = hits[pick(id, `which${k}`, hits.length)];
  const nv = bump(h[0], id, k); if (nv === h[0]) return null;
  return text.slice(0, h.index) + nv + text.slice(h.index + h[0].length);
}
const lastSideOf = t => unminus(topSplit(t.replace(/^=\s*/, ''), '=').at(-1) ?? '');
const prevSideOf = lines => { for (let i = lines.length - 1; i >= 0; i--) { const t = lines[i].text; if (/^(?:restated|heading)$/.test(lines[i].kind)) continue; const s = topSplit(t.replace(/^=\s*/, ''), '='); if (s.length) return unminus(s.at(-1)); } return null; };

/** Is `rhs` the derivative of `fn` (single variable x or t), by central differences at three points? true / false / null. */
function derivativeTruth(fn, rhs) {
  if (!E || !fn || !rhs) return null;
  let f, g; try { f = E.astOf(unminus(fn)); g = E.astOf(unminus(rhs)); } catch { return null; }
  if (!f || !g || f.t === 'equation' || g.t === 'equation') return null;
  const names = new Set([...E.variablesOf(f), ...E.variablesOf(g)]);
  if (names.size !== 1) return null;
  const v = [...names][0]; let seen = 0;
  for (const x0 of [0.6, 1.4, 2.2]) {
    try {
      const h = 1e-5, d = (E.evaluate(f, { [v]: x0 + h }) - E.evaluate(f, { [v]: x0 - h })) / (2 * h), got = E.evaluate(g, { [v]: x0 });
      if (!Number.isFinite(d) || !Number.isFinite(got)) continue;
      seen++; if (Math.abs(d - got) > 1e-4 * Math.max(1, Math.abs(d))) return false;
    } catch { /* next */ }
  }
  return seen >= 2 ? true : null;
}
export const PLANTS = ['arithmetic-slip', 'definition', 'formula', 'derivative-term', 'substitution', 'boxed-value'];
/** The wrong variant of a page for one plant kind, or null when the page has no line for it or the engine cannot confirm the new line false. */
export function plant(page, kind) {
  const { id, lines } = page;
  const L = lines.map(l => ({ ...l }));
  const set = (i, text) => { L[i] = { ...L[i], text, truth: 'false', planted: kind }; return { ...page, lines: L, plantedAt: i, plantKind: kind, variant: kind }; };
  if (kind === 'definition') {
    const i = L.findIndex(l => l.kind === 'definitions'); if (i < 0) return null;
    const m = /^Let u = (.+?), v = (.+)$/.exec(L[i].text); if (!m) return null;
    const nu = mutateNumber(m[1], 0, id, 'u'); if (!nu) return null;
    const t = chainTruth([`(${unminus(nu)})*(${unminus(m[2])})`, `(${unminus(m[1])})*(${unminus(m[2])})`]); if (t !== false) return null;
    return set(i, `Let u = ${nu}, v = ${m[2]}`);
  }
  if (kind === 'formula') {
    const i = L.findIndex(l => l.kind === 'formula'); if (i < 0) return null;
    const f = L[i].formula;
    const bad = f === 'product' ? ['dy/dx = u′v − uv′', 'dy/dx = uv′', 'dy/dx = u′v′'] : ['dy/dx = (uv′ − u′v)/v^2', 'dy/dx = (u′v + uv′)/v^2', 'dy/dx = u′/v′'];
    return set(i, bad[pick(id, 'badformula', bad.length)]);
  }
  if (kind === 'derivative-term') {
    const i = L.findIndex(l => l.subkind === 'rule-expansion'); if (i < 0) return null;
    const nt = mutateNumber(L[i].text, 1, id, 'd'); if (!nt) return null;
    if (derivativeTruth(page.fn, unminus(nt.replace(/^=\s*/, ''))) !== false) return null;
    return set(i, nt);                                       // false: the sum is no longer u′v + uv′ (checked by the engine below)
  }
  if (kind === 'arithmetic-slip' || kind === 'substitution') {
    const want = kind === 'substitution' ? l => l.kind === 'continuation' && /\(/.test(l.text) : l => l.kind === 'continuation' && !/[a-zA-Z]/.test(l.text.replace(/^=/, ''));
    const idx = L.map((l, i) => (want(l) ? i : -1)).filter(i => i >= 0); if (!idx.length) return null;
    const i = idx[pick(id, `at${kind}`, idx.length)];
    const above = prevSideOf(L.slice(0, i));
    const nt = mutateNumber(L[i].text, 1, id, kind); if (!nt || above === null) return null;
    if (chainTruth([above, unminus(lastSideOf(nt))]) !== false) return null;
    return set(i, nt);
  }
  if (kind === 'boxed-value') {
    const i = L.findIndex(l => (l.kind === 'answer-named' || l.kind === 'answer-labelled') && /^-?\d+(?:\.\d+)?$/.test(String(l.value))); if (i < 0) return null;
    const nv = bump(L[i].value, id, 'box'); if (Number(nv) === Number(L[i].value)) return null;
    const minus = L[i].text.includes('−') ? '−' : '-';
    return set(i, L[i].text.replace(/(-|−)?\d+(?:\.\d+)?/, nv.replace(/-/g, minus)));
  }
  return null;
}

// ── marking and measuring ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let H = null;
async function harness() {
  if (H) return H;
  await imp('server/test/support/hermetic.mjs');
  const G = await imp('client/src/engine/generators/index.js');
  const MO = await imp('server/platform/markerOps.js');
  const QB = await imp('server/platform/qbankPack.js');
  const { editionMarkingPolicy } = await imp('server/platform/editionMarking.js');
  const { bankPolicy, sealForEdition } = await imp('server/platform/editionBanks.js');
  const { interpretAfterStepCheck, reportWithInterpretation } = await imp('server/platform/lineInterpreter/overlay.js');
  const { adoptProved } = await imp('client/src/engine/provedLines.js');
  const { buildAnnotatedWorking } = await imp('client/src/components/annotatedWorkingModel.js');
  const { buildMarkedPage } = await imp('client/src/components/markedPageModel.js');
  const T = await imp('client/src/components/markedPageTeacher.js');
  const PP = await imp('client/src/engine/pageProofs.js');
  const EX = await imp('client/src/engine/expr.js');
  E = { astOf: PP.astOf, variablesOf: EX.variablesOf, evaluate: EX.evaluate };
  await G.loadAllBanks();
  await QB.ensureQbank({ PRI_EDITION: 'prithagoras' }, { strict: false });
  H = { G, MO, QB, editionMarkingPolicy, bankPolicy, sealForEdition, interpretAfterStepCheck, reportWithInterpretation, adoptProved, buildAnnotatedWorking, buildMarkedPage, T };
  return H;
}
export async function markCase(page) {
  const h = await harness();
  const lines = page.lines.map(l => l.text);
  // CORPUS_METHOD_MARKS=on marks with the method-mark scheme on (what PRI_METHOD_MARKS=on does once an examiner has signed a result), to compare marks between two trees
  const policy = process.env.CORPUS_METHOD_MARKS === 'on' ? { methodMarks: true } : h.editionMarkingPolicy(process.env);
  const run = h.MO.MARKER_OPS.practice({ q: page.question, answer: page.answer, working: lines.join('\n'), evidenceIfWrong: true, policy }, () => {});
  const ev = run.evidence; let report = ev.stepReport;
  const working = lines.join('\n');
  const li = await h.interpretAfterStepCheck({ question: page.question, working, stepReport: report, env: process.env });
  report = h.reportWithInterpretation({ stepReport: report, lineInterpretation: li, working });
  if (ev.shownReport) report = report ? h.adoptProved(report, ev.shownReport) : ev.shownReport;
  // a page with no line report draws no marked page at all: every line of it is "not checked"
  const view = report ? h.buildMarkedPage({ model: h.buildAnnotatedWorking({ lines, stepReport: report, page: true }) }) : null;
  if (!view) return { view: { lines: [] }, marks: [], result: run.result, partial: ev.partial ?? null, marksEarned: ev.partial?.awarded ?? null, noPage: true };
  const marks = h.T.buildTeacherMarks({ page: view });
  return { view, marks, result: run.result, partial: ev.partial ?? null, marksEarned: ev.partial?.awarded ?? null };
}

/** What one line of a marked page says: right (specific / class / true-as-written), neutral, crossed or not checked. */
export function readLine(view, marks, i) {
  const l = view.lines[i]; if (!l) return { cat: 'missing' };
  if (l.status === 'first-error') return { cat: 'crossed' };
  if (l.status === 'condition') return { cat: 'neutral' };
  if (l.status === 'checked') {
    const m = marks.find(x => x.n === l.n);
    const phrase = m?.phrase ?? null;
    if (m?.explain) return { cat: 'tick', how: 'specific', phrase };
    if (phrase === 'True as written') return { cat: 'tick', how: 'true-as-written', phrase };
    return { cat: 'tick', how: 'class', phrase };
  }
  return { cat: 'unchecked' };
}

// ── the corpus ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const SEEDS = [11, 23, 37, 51, 67, 83, 101, 127, 149, 163, 181, 197];
export async function buildCorpus({ full = false, india = false } = {}) {
  const h = await harness();
  const cases = [];
  const ids = Object.keys(h.G.GENERATORS).filter(i => (india ? /^(?!(?:y11|y12|me11|me12|y7|y8|y9|y10)-)/ : /^(y11|y12|me11|me12)-/).test(i)).sort();
  const seeds = full ? SEEDS : SEEDS.slice(0, 3);
  for (const id of ids) for (let d = 1; d <= 4; d++) for (const s of seeds) {
    let q; try { q = h.G.generateQuestion(id, d, s); } catch { continue; }
    if (!q || typeof q.prompt !== 'string') continue;
    if (!india) { try { h.sealForEdition(q, h.bankPolicy('prithagoras')); } catch { /* keep as generated */ } }
    cases.push({ cid: `gen:${id}:d${d}:s${s}`, topic: id, q });
  }
  const entries = india ? [] : h.QB.qbankEntries().filter(e => e.entry && Array.isArray(e.entry.steps) && e.entry.steps.length || e.entry?.worked);
  const stride = full ? 1 : 9;
  entries.forEach((e, i) => {
    if (i % stride) return;
    let q; try { q = h.QB.qbankEntryQuestion(e.entry.id, 1); } catch { return; }
    if (!q || !Array.isArray(q.steps) || !q.steps.length) return;
    cases.push({ cid: `bank:${e.entry.id}`, topic: `bank:${String(q._family ?? e.family ?? 'bank')}`, q });
  });
  const pages = [];
  for (const c of cases) {
    const base = synthesise(c.q, c.cid, c.topic);
    if (!base) continue;
    pages.push({ ...base, variant: 'true' });
    const kinds = PLANTS.map(k => [hash(`${c.cid}:${k}`), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    let made = 0;
    for (const k of kinds) { if (made >= 3) break; const w = plant(base, k); if (w) { pages.push(w); made++; } }
  }
  return pages;
}

// ── metrics ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const SCORED = new Set(['verified', 'construction', 'authored']);
const blank = () => ({ pages: 0, trueLines: 0, ticked: 0, neutral: 0, unchecked: 0, trueCrossed: 0, specific: 0, klass: 0, taw: 0, planted: 0, caught: 0, missed: 0, wrongTick: 0, wrongNeutral: 0, fullyClean: 0, cleanEligible: 0 });
export async function measure(pages, { onPage = null } = {}) {
  const total = blank(), by = new Map(), kinds = new Map(), defects = [], plants = new Map();
  const bucket = t => { if (!by.has(t)) by.set(t, blank()); return by.get(t); };
  for (const p of pages) {
    const m = await markCase(p);
    const b = bucket(p.topic);
    for (const t of [total, b]) t.pages++;
    const planted = p.plantedAt ?? -1;
    let clean = p.variant === 'true';
    p.lines.forEach((l, i) => {
      const r = readLine(m.view, m.marks, i);
      if (i === planted) {
        const pk = plants.get(p.plantKind) ?? { planted: 0, caught: 0, missed: 0, wrongTick: 0, wrongNeutral: 0 }; plants.set(p.plantKind, pk); pk.planted++; if (r.cat === 'crossed') pk.caught++; else if (r.cat === 'tick') pk.wrongTick++; else if (r.cat === 'neutral') pk.wrongNeutral++; else pk.missed++;
        for (const t of [total, b]) { t.planted++; if (r.cat === 'crossed') t.caught++; else if (r.cat === 'tick') { t.wrongTick++; defects.push({ type: 'WRONG TICK', page: p.id, plant: p.plantKind, text: l.text }); } else if (r.cat === 'neutral') { t.wrongNeutral++; defects.push({ type: 'WRONG NEUTRAL', page: p.id, plant: p.plantKind, text: l.text }); } else t.missed++; }
        return;
      }
      if (p.variant !== 'true' && i > planted) return;      // lines after a planted error follow from it
      if (!SCORED.has(l.truth) || l.truth === 'false') return;
      for (const t of [total, b]) t.trueLines++;
      const kk = `${l.kind}${l.subkind ? `/${l.subkind}` : ''}`;
      if (!kinds.has(kk)) kinds.set(kk, { lines: 0, unchecked: 0, taw: 0, class: 0, specific: 0, neutral: 0, crossed: 0, examples: [] });
      const kd = kinds.get(kk); kd.lines++;
      if (r.cat === 'crossed') { for (const t of [total, b]) t.trueCrossed++; kd.crossed++; defects.push({ type: 'TRUE LINE CROSSED', page: p.id, text: l.text }); clean = false; }
      else if (r.cat === 'tick') { for (const t of [total, b]) { t.ticked++; if (r.how === 'specific') t.specific++; else if (r.how === 'class') t.klass++; else t.taw++; } if (r.how === 'specific') kd.specific++; else if (r.how === 'class') kd.class++; else { kd.taw++; if (kd.examples.length < 3) kd.examples.push(l.text); } }
      else if (r.cat === 'neutral') { for (const t of [total, b]) t.neutral++; kd.neutral++; }
      else { if (r.cat === 'missing') kd.missing = (kd.missing ?? 0) + 1; for (const t of [total, b]) t.unchecked++; kd.unchecked++; clean = false; if (kd.examples.length < 3) kd.examples.push(l.text); }
    });
    if (p.variant === 'true') for (const t of [total, b]) { t.cleanEligible++; if (clean) t.fullyClean++; }
    if (onPage) onPage(p, m);
  }
  return { plants: Object.fromEntries([...plants].sort()), total, by: Object.fromEntries([...by].sort()), kinds: Object.fromEntries([...kinds].sort((a, b) => (b[1].unchecked + b[1].taw) - (a[1].unchecked + a[1].taw))), defects };
}
const pc = (a, b) => (b ? Math.round(1000 * a / b) / 10 : 0);
export function summarise(t) {
  const covered = t.ticked + t.neutral;
  return {
    pages: t.pages, trueLines: t.trueLines,
    trueTickedOrNeutralPct: pc(covered, t.trueLines), notCheckedPct: pc(t.unchecked, t.trueLines), trueCrossed: t.trueCrossed,
    ticksSpecificPct: pc(t.specific, t.ticked), ticksClassPct: pc(t.klass, t.ticked), ticksTrueAsWrittenPct: pc(t.taw, t.ticked), trueAsWrittenOfTrueLinesPct: pc(t.taw, t.trueLines),
    planted: t.planted, plantedCaughtPct: pc(t.caught, t.planted), plantedMissedPct: pc(t.missed, t.planted), wrongTicks: t.wrongTick, wrongNeutrals: t.wrongNeutral,
    pagesFullyCleanPct: pc(t.fullyClean, t.cleanEligible)
  };
}
export const format = (name, s) => `${name.padEnd(26)} pages ${String(s.pages).padStart(5)}  true lines ${String(s.trueLines).padStart(6)}  ticked-or-neutral ${String(s.trueTickedOrNeutralPct).padStart(5)}%  not checked ${String(s.notCheckedPct).padStart(5)}%  ` +
  `ticks: specific ${s.ticksSpecificPct}% / class ${s.ticksClassPct}% / "True as written" ${s.ticksTrueAsWrittenPct}%  true crossed ${s.trueCrossed}  planted ${s.planted}: caught ${s.plantedCaughtPct}% missed ${s.plantedMissedPct}% WRONG TICKS ${s.wrongTicks} WRONG NEUTRAL ${s.wrongNeutrals}  fully clean ${s.pagesFullyCleanPct}%`;

// ── command line ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  let pages = await buildCorpus({ full: !flag('sample') });
  const dump = valueOf('dump');
  if (dump) {
    for (const p of pages.filter(x => x.id.includes(dump))) {
      const m = await markCase(p);
      console.log(`## ${p.id} ${p.variant}  answer ${p.answer}\n   ${p.question.prompt.replace(/\s+/g, ' ').slice(0, 200)}`);
      p.lines.forEach((l, i) => { const r = readLine(m.view, m.marks, i); console.log(`${String(i + 1).padStart(2)} ${r.cat.padEnd(9)} ${(r.how ?? '').padEnd(15)} ${l.kind.padEnd(14)} ${l.truth === 'false' ? 'FALSE ' : ''}${l.text}   | ${r.phrase ?? m.view.lines[i]?.card?.note ?? ''}`); });
    }
    process.exit(0);
  }
  const sh = valueOf('shard');
  if (sh) { const [i, n] = sh.split('/').map(Number); pages = pages.filter((_, k) => k % n === i); }
  const res = await measure(pages);
  const overall = summarise(res.total);
  console.log(format('OVERALL', overall));
  if (!flag('quiet')) for (const [t, v] of Object.entries(res.by)) console.log(format(t, summarise(v)));
  console.log('\nPlanted errors by kind:'); for (const [k, v] of Object.entries(res.plants)) console.log(`  ${k.padEnd(18)} planted ${String(v.planted).padStart(4)}  crossed ${String(v.caught).padStart(4)} (${pc(v.caught, v.planted)}%)  missed ${String(v.missed).padStart(4)}  WRONG TICK ${v.wrongTick}  WRONG NEUTRAL ${v.wrongNeutral}`);
  const topK = Object.entries(res.kinds).slice(0, 15);
  if (flag('gaps') || !flag('quiet')) { console.log('\nTop line kinds still unchecked or "True as written":'); topK.forEach(([k, v], i) => console.log(`${String(i + 1).padStart(2)}. ${k.padEnd(28)} lines ${v.lines}  not checked ${v.unchecked}  true-as-written ${v.taw}  class ${v.class}  specific ${v.specific}  neutral ${v.neutral}  crossed ${v.crossed}   e.g. ${JSON.stringify(v.examples[0] ?? '')}`)); }
  for (const d of res.defects.slice(0, 40)) console.log('DEFECT', d.type, d.page, d.plant ?? '', JSON.stringify(d.text));
  console.log(`\n${pages.length} pages in ${Math.round((Date.now() - t0) / 1000)} s`);
  if (flag('write-floor')) { fs.writeFileSync(FLOOR_FILE, `${JSON.stringify({ sample: sh ? `shard ${sh}` : flag('sample') ? 'sample' : 'full', measuredAt: '2026-12-01', overall, plantedCaughtPctByKind: Object.fromEntries(Object.entries(res.plants).map(([k, v]) => [k, pc(v.caught, v.planted)])), note: 'Synthetic student-style pages (tools/student-page-corpus.mjs). notCheckedPct and ticksTrueAsWrittenPct may only go down; plantedCaughtPct (overall and per kind) may only go up; wrongTicks, wrongNeutrals and trueCrossed must stay 0.' }, null, 2)}\n`); console.log('floor written'); }
  if (flag('check')) {
    const fl = JSON.parse(fs.readFileSync(FLOOR_FILE, 'utf8')).overall; let bad = 0;
    const fail = m => { console.error('FAIL:', m); bad++; };
    if (overall.wrongTicks !== 0) fail(`wrong ticks ${overall.wrongTicks} (must be 0)`);
    if (overall.wrongNeutrals !== 0) fail(`wrong neutrals ${overall.wrongNeutrals} (must be 0)`);
    if (overall.trueCrossed !== 0) fail(`true lines crossed ${overall.trueCrossed} (must be 0)`);
    if (overall.notCheckedPct > fl.notCheckedPct) fail(`not checked ${overall.notCheckedPct}% above the floor ${fl.notCheckedPct}%`);
    if (overall.ticksTrueAsWrittenPct > fl.ticksTrueAsWrittenPct) fail(`"True as written" ${overall.ticksTrueAsWrittenPct}% of ticks above the floor ${fl.ticksTrueAsWrittenPct}%`);
    if (overall.plantedCaughtPct < fl.plantedCaughtPct) fail(`planted errors crossed ${overall.plantedCaughtPct}% below the floor ${fl.plantedCaughtPct}%`);
    const kf = JSON.parse(fs.readFileSync(FLOOR_FILE, 'utf8')).plantedCaughtPctByKind ?? {};
    for (const [k, v] of Object.entries(res.plants)) if (kf[k] !== undefined && pc(v.caught, v.planted) < kf[k]) fail(`planted ${k}: crossed ${pc(v.caught, v.planted)}% below the floor ${kf[k]}%`);
    if (overall.pages !== fl.pages || overall.trueLines !== fl.trueLines) fail(`the sample changed: ${overall.pages} pages / ${overall.trueLines} true lines, the floor was measured on ${fl.pages} / ${fl.trueLines}; rewrite the floor with --write-floor in a reviewed change`);
    if (bad) process.exit(1);
    console.log(`student-page corpus: ok (not checked ${overall.notCheckedPct}% <= ${fl.notCheckedPct}%, True as written ${overall.ticksTrueAsWrittenPct}% <= ${fl.ticksTrueAsWrittenPct}%)`);
  }
  process.exit(0);
}
