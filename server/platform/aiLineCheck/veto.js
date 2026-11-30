// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the engine veto
//
// Before any AI opinion about a line is shown, the engine runs every check it
// can run on that line, with its own expression evaluator:
//
//   · each "=" in the line: the two sides are compared (a closed value to 1e-9; an
//     algebraic one at many points and by exprEquivalent). A leading "=" continues
//     the nearest line above that has a last side;
//   · a side with a letter against a side with none: the letter's value is read
//     from the question or from an earlier line ("x = -1"), then compared;
//   · the engine's verdict on the final answer: a line stating the submitted
//     answer is never AI-ticked when the engine judged that answer wrong.
//
// The result is one of
//   { proved: { kind, sentence, short } }   the engine can show the line true: it becomes an engine tick with the engine's own reason
//   { refuted: { why } }                    the engine can show a side differs: an AI "correct" is dropped
//   { unknown: true }                       the engine cannot say (a rounding, a unit, an inequality, an ambiguous reading, a label)
//
// Nothing here reads a model's words. Nothing here sets a mark or crosses a line.
// ─────────────────────────────────────────────────────────────────────────────
import { normalize, parse, evaluate, variablesOf, exprEquivalent, withEvaluationBudget } from '../../../client/src/engine/expr.js';
import { readingIsAmbiguous } from '../../../client/src/engine/falseStep.js';

const BUDGET = 60000;
const FN = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cosec', 'cot', 'ln', 'log', 'sqrt', 'exp', 'abs', 'arcsin', 'arccos', 'arctan', 'pi', 'theta', 'e']);
const UNKNOWN = Object.freeze({ unknown: true });

const tidy = text => String(text ?? '')
  .replace(/\\boxed\{([^}]*)\}/g, '$1').replace(/[−‒–—]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/')
  .replace(/²/g, '^2').replace(/³/g, '^3').replace(/\s+/g, ' ').trim()
  .replace(/^(?:∴|so|hence|then|therefore|thus)\s*:?\s*/i, '').replace(/[.]+$/, '').trim();

const numberText = v => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6)).replace('-', '−');
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** An expression the engine can parse, or null. Words (other than function names) make a side a label, not an expression. */
function exprOf(side) {
  const s = tidy(side);
  if (!s || s.length > 120) return null;
  const words = s.match(/[A-Za-z]{2,}/g) || [];
  if (words.some(w => !FN.has(w.toLowerCase()) && !/^[a-z]{2,3}$/.test(w) )) return null;
  // implicit products of two or more letters (uv, dy) are not read as expressions here: u'v + uv' is notation, not arithmetic
  if (words.some(w => !FN.has(w.toLowerCase()))) return null;
  if (/['′’]/.test(s)) return null;
  try { const text = normalize(s); const ast = parse(text); const vars = [...variablesOf(ast)].filter(v => !FN.has(v)); return { text, ast, vars, decimal: /\d\.\d/.test(s) }; } catch { return null; }
}

const valueAt = (e, env) => { try { const v = evaluate(e.ast, env); return typeof v === 'number' && Number.isFinite(v) ? v : null; } catch { return null; } };

/** The value a letter is bound to by "x = -1" on a line of its own (or at the start of one: "At x = -1:"), or null. */
/** Every value assignment a line makes: "Let a = 3 and b = 4", "a = 3, b = 4", "At x = -1:". {} when the line is not one. */
export function bindingsOf(text) {
  const t = tidy(text).replace(/^(?:at|when|for|put|let|sub(?:stitute|stituting)?|with|if|suppose|given|take)\s*,?\s*/i, '').replace(/[:;,.]\s*$/, '').trim();
  const out = {};
  for (const piece of t.split(/\s*(?:,|;|\band\b)\s*/i)) {
    const m = /^([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(piece.trim());
    if (!m) return {};
    out[m[1]] = Number(m[2]);
  }
  return out;
}

export function bindingOf(text) {
  const t = tidy(text).replace(/^(?:at|when|for|put|let|sub(?:stitute|stituting)?|with|if)\s*,?\s*/i, '').replace(/[:;,.]\s*$/, '').trim();
  const m = /^([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(t);
  return m ? { name: m[1], value: Number(m[2]) } : null;
}

/** A closed binding stated in the question ("... where x = -1"). Only when the prompt binds one letter once. */
export function promptBindings(prompt) {
  const plain = tidy(String(prompt ?? '').replace(/\\\(|\\\)|\$/g, ' ').replace(/\\minus/g, '-'));
  const found = new Map();
  for (const m of plain.matchAll(/(?<![A-Za-z])([a-z])\s*=\s*(-?\d+(?:\.\d+)?)(?![\d.]*\s*[a-z(])/g)) {
    if (found.has(m[1]) && found.get(m[1]) !== Number(m[2])) found.set(m[1], null); else found.set(m[1], Number(m[2]));
  }
  const env = {};
  for (const [k, v] of found) if (v !== null) env[k] = v;
  return env;
}

const POINTS = [-2.7, -1.3, -0.4, 0.6, 1.9, 3.1, 4.3];

/** equal | unequal | unknown for two parsed sides, under the page's known letter values. */
function comparePair(p, q, env, decisive = true) {
  const letters = new Set([...p.vars, ...q.vars]);
  const same = p.vars.length === q.vars.length && p.vars.every(v => q.vars.includes(v));
  const rounding = p.decimal || q.decimal;
  if (letters.size === 0) {
    const a = valueAt(p, {}), b = valueAt(q, {});
    if (a === null || b === null) return { r: 'unknown' };
    if (close(a, b)) return { r: 'equal', value: a };
    if (rounding && Math.abs(a - b) <= 0.006 * Math.max(1, Math.abs(a), Math.abs(b))) return { r: 'unknown' };
    return { r: 'unequal', a, b };
  }
  if (same) {
    let agreed = 0, firstDiff = null;
    for (const x of POINTS) {
      const e = Object.fromEntries([...letters].map((v, k) => [v, x + 0.37 * k]));
      const a = valueAt(p, e), b = valueAt(q, e);
      if (a === null || b === null) continue;
      if (close(a, b)) agreed++; else if (!firstDiff) firstDiff = { a, b, e };
    }
    // Two sides with the same letters that differ, both written on THIS line, are an equation to solve (2x + 3 = x + 7), not a false
    // identity: it is neither proved nor refuted. Against the line above (an expression carried forward) a difference is decisive.
    if (firstDiff && !decisive) return { r: 'unknown', equation: true };
    if (firstDiff && !(rounding && Math.abs(firstDiff.a - firstDiff.b) <= 0.006 * Math.max(1, Math.abs(firstDiff.a)))) return { r: 'unequal', ...firstDiff };
    if (!firstDiff && agreed >= 3) { let eq = false; try { eq = exprEquivalent(p.text, q.text) === true; } catch { eq = false; } return eq ? { r: 'equal' } : { r: 'unknown' }; }
    return { r: 'unknown' };
  }
  // letters differ: substitute the letters the page or the question gives a value for
  const needed = [...letters];
  if (!needed.every(v => Object.hasOwn(env, v))) return { r: 'unknown' };
  const a = valueAt(p, env), b = valueAt(q, env);
  if (a === null || b === null) return { r: 'unknown' };
  const bound = needed.map(v => `${v} = ${numberText(env[v])}`).join(', ');
  if (close(a, b)) return { r: 'equal', value: a, substituted: bound };
  if (rounding && Math.abs(a - b) <= 0.006 * Math.max(1, Math.abs(a), Math.abs(b))) return { r: 'unknown' };
  return { r: 'unequal', a, b, substituted: bound };
}

/** The sides of a line of "=" joined expressions, or null when the line is anything else (a relation, a list, words). */
function sidesOf(text) {
  const t = tidy(text);
  if (!t || /[<>≤≥≠≈]|!=|=>|⇒|->|→/.test(t) || /[,;:]/.test(t) || /\b(?:or|and)\b/i.test(t)) return null;
  const parts = t.split('=').map(s => s.trim());
  if (parts.length < 2) return null;
  const leading = parts[0] === '';
  const sides = leading ? parts.slice(1) : parts;
  if (sides.some(s => !s)) return null;
  return { leading, sides };
}

const LABEL = /^(?:d[a-z]?\/d[a-z]|d\^?2?[a-z]\/d[a-z]\^?2?|[a-z]['′]{1,2}(?:\(\s*[a-z]\s*\))?|[a-z]\(\s*[a-z]\s*\)|gradient|slope|ans(?:wer)?|area|volume|length|value|total|sum|distance|speed|velocity|rate)$/i;

const isLabelSide = side => LABEL.test(tidy(side)) || (!exprOf(side) && /^[A-Za-z]{3,}$/.test(tidy(side)) && !FN.has(tidy(side).toLowerCase()));

const labelKey = side => tidy(side).toLowerCase().replace(/\s+/g, '');

/**
 * The last side of the nearest line above that is a plain chain of expressions, or null.
 * A line that opens with a LABEL (dy/dx, y', Gradient) continues only a chain that opened with the same label: dy/dx is the derivative of y, so
 * "dy/dx = 12x^2" under "y = 4x^3" is not a continuation of it (this was a wrong refutation of a true line, found by the evaluation).
 * A line that begins with "=" continues whatever chain is nearest above.
 */
function lastSideAbove(above, label = null) {
  let nearest = null;
  for (let i = above.length - 1; i >= 0; i--) {
    const s = sidesOf(above[i]);
    if (!s) continue;
    let sides = s.sides;
    let head = null;
    if (!s.leading && sides.length >= 2 && isLabelSide(sides[0])) { head = labelKey(sides[0]); sides = sides.slice(1); }
    const parsed = sides.map(exprOf);
    if (parsed.some(e => !e)) {
      if (!nearest) return null;                            // the nearest chain line cannot be read: say nothing rather than reach past it
      if (s.leading) continue;                              // an unreadable continuation inside a chain whose last side is already known
      return label === null || head === label ? nearest : null;   // an unreadable head: the chain it opened is the one already found
    }
    if (!nearest) nearest = { expr: parsed[parsed.length - 1], text: tidy(sides[sides.length - 1]) };
    if (s.leading) continue;                                // a continuation: its chain opened higher up
    if (label === null) return nearest;                     // an unlabelled "=" line continues the nearest chain
    return head === label ? nearest : null;                 // a labelled line continues only a chain with the same label
  }
  return label === null ? nearest : null;
}

/**
 * What the engine can establish about one line.
 * @param {string} text      the line
 * @param {{ above?: string[], prompt?: string }} ctx   the lines above it (in order) and the question's text
 */
export function engineCheckLine(text, { above = [], prompt = '', reference = '', key = null, isLast = false } = {}) {
  return withEvaluationBudget(BUDGET, () => {
    let primary = UNKNOWN;
    try { primary = engineCheckInner(text, { above, prompt }); } catch { primary = UNKNOWN; }
    // Every other check the engine can run on this line GIVEN the page and the question: any one that refutes it wins.
    let extra = null;
    try { extra = pageRefutation(text, { above, prompt, reference, key, isLast }); } catch { extra = null; }
    if (extra) return { refuted: extra };
    if (primary.unknown) {
      // a derivative or definition line that agrees with the function written above (the page's own, as the student wrote it)
      try {
        const s = sidesOf(text);
        const defs = pageDefinitions(above);
        if (s && Object.keys(defs).length && statementCheck(tidy(text), defs) === 'proved') return { proved: { kind: 'definition', short: 'Agrees with the function above', sentence: 'This agrees with the function written above.' } };
      } catch { /* unknown stays unknown */ }
    }
    return primary;
  });
}

/** The page's own definitions: the nearest earlier "y = ..." or "f(x) = ..." per letter, with a variable in it. */
export function pageDefinitions(above) {
  const defs = {};
  for (const line of above) {
    const t = tidy(line).replace(/^(?:so|hence|then|therefore|thus|now|we get|step\s*\d+\s*:|let|put|set|take|where)\s*/i, '');
    for (const piece of t.split(/\s*(?:,|;|\band\b)\s*/i)) {
      const m = /^([A-Za-z])\s*(?:\(\s*([a-z])\s*\))?\s*=\s*([^=<>,;:]+)$/.exec(piece.trim());
      if (!m || /^[a-z]\s*['\u2032]/.test(piece)) continue;
      const e = exprOf(m[3]);
      if (e && e.vars.length === 1) defs[m[1]] = { rhs: m[3].trim(), variable: m[2] || e.vars[0] };
    }
  }
  return defs;
}

const refNumbers = reference => {
  const map = new Map();
  for (const raw of String(reference ?? '').split(/\n|\\Rightarrow|\\Longrightarrow|,\s*\\;/)) {
    const t = tidy(texToPlainLite(raw.replace(/\$/g, ' ')));
    const m = /([A-Za-z][A-Za-z0-9]*(?:['\u2032])?(?:\([^()=]*\))?)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:[A-Za-z%]{0,6})?\s*$/.exec(t);
    if (m) map.set(m[1].replace(/\s+/g, ''), Number(m[2]));
  }
  return map;
};

/** A reason the line is false given the page and the question, or null. */
function pageRefutation(text, { above, prompt, reference, key, isLast }) {
  const t = tidy(text);
  const s = sidesOf(text);
  // 1. a derivative or definition line against the page's own function and the question's
  if (s) {
    const promptDefs = promptDefinitions(prompt);
    const pageDefs = pageDefinitions(above);
    for (const defs of [pageDefs, promptDefs]) {
      if (Object.keys(defs).length && statementCheck(t, defs) === 'refuted') return { why: 'it disagrees with the function written or given above' };
    }
    // 2. the same letter written again with a free variable: the new right-hand side must equal the one above
    if (s.sides.length === 2 && !s.leading && /^[A-Za-z](?:\(\s*[a-z]\s*\))?$/.test(tidy(s.sides[0]))) {
      const R = exprOf(s.sides[1]);
      if (R && R.vars.length) {
        const letter = tidy(s.sides[0])[0];
        for (let i = above.length - 1; i >= 0; i--) {
          const a = sidesOf(above[i]);
          if (!a || a.leading || a.sides.length !== 2 || tidy(a.sides[0])[0] !== letter || !/^[A-Za-z](?:\(\s*[a-z]\s*\))?$/.test(tidy(a.sides[0]))) continue;
          const A = exprOf(a.sides[1]);
          if (A && A.vars.length) { if (comparePair(A, R, {}, true).r === 'unequal') return { why: `${letter} is written differently from the line above` }; }
          break;
        }
      }
    }
  }
  // 2b. an antiderivative written down ("F(x) = ...") must differentiate back to the integrand the question gives
  if (s && s.sides.length === 2 && !s.leading && /^[A-Z](?:\(\s*[a-z]\s*\))?$/.test(tidy(s.sides[0]))) {
    const G = exprOf(s.sides[1]);
    for (const m of String(prompt).matchAll(/\\int(?:_\{[^}]*\}\^\{[^}]*\})?\s*(.+?)\s*(?:\\,|\\;)?\s*d([a-z])\b/g)) {
      const f = exprOf(tidy(texToPlainLite(m[1])));
      if (!f || !G || f.vars.length !== 1 || f.vars[0] !== m[2] || G.vars.length !== 1 || G.vars[0] !== m[2]) continue;
      let n = 0, bad = false;
      for (const x of POINTS) { const a = dAt(G, m[2], x), b = valueAt(f, { [m[2]]: x }); if (a === null || b === null) continue; n++; if (Math.abs(a - b) > 1e-3 * Math.max(1, Math.abs(b))) bad = true; }
      if (n >= 3 && bad) return { why: 'it does not differentiate back to the integrand' };
      break;
    }
  }
  // 3. the key, for the line that states the final answer
  if (isLast && key && key.kind === 'numeric') {
    const bare = t.replace(/^(?:so|hence|then|therefore|thus|answer|ans|the answer is|final answer|\u2234)\s*[:=]?\s*/i, '').replace(/[.\s]+$/, '');
    const end = endValueOf(text) ?? (/^-?[\d.]+$/.test(bare.replace(/\u2212/g, '-')) ? Number(bare.replace(/\u2212/g, '-')) : null);
    if (end !== null && Math.abs(end - key.value) > 1e-9 * Math.max(1, Math.abs(key.value))) return { why: 'the last line gives a value other than the question\'s answer' };
  }
  // 4. a value the worked solution states for the same expression
  const refs = refNumbers(reference);
  if (refs.size) {
    const m = /([A-Za-z][A-Za-z0-9]*(?:['\u2032])?(?:\([^()=]*\))?)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:[A-Za-z%]{0,6})?\s*$/.exec(t);
    if (m) { const want = refs.get(m[1].replace(/\s+/g, '')); if (want !== undefined && Math.abs(want - Number(m[2])) > 1e-9 * Math.max(1, Math.abs(want))) return { why: 'the worked solution gives a different value for this' }; }
  }
  return null;
}

/** F(arg) for a function the question defines ("P(x) = ...", "f(x) = ..."): replaced by its right-hand side with the argument put in. */
export function expandDefined(text, defs) {
  let t = String(text);
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    t = t.replace(/(?<![A-Za-z])([A-Za-z])\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (all, name, arg) => {
      const d = defs[name];
      if (!d || !d.variable || arg.includes(',') ) return all;
      changed = true;
      return `(${d.rhs.replace(new RegExp(`(?<![A-Za-z])${d.variable}(?![A-Za-z])`, 'g'), `(${arg})`)})`;
    });
    if (!changed) break;
  }
  return t;
}

/**
 * An equation step. "5x - 4 = x" then "4x = 4": the same equation (the difference of the sides is a constant multiple of the one above at every point
 * tried). Then "x = 1": a value that satisfies the equation above. Only for a line of exactly two sides in the same one letter. null when it is not one.
 */
function equationStep(text, s, above) {
  if (s.leading || s.sides.length !== 2) return null;
  const [l, r] = s.sides.map(exprOf);
  if (!l || !r) return null;
  const letters = [...new Set([...l.vars, ...r.vars])];
  if (letters.length !== 1) return null;
  const v = letters[0];
  let prev = null;
  for (let i = above.length - 1; i >= 0 && !prev; i--) {
    const t = sidesOf(above[i]);
    if (!t || t.leading || t.sides.length !== 2) continue;
    const a = exprOf(t.sides[0]), b = exprOf(t.sides[1]);
    if (!a || !b) return null;
    const lt = [...new Set([...a.vars, ...b.vars])];
    if (lt.length === 1 && lt[0] === v) prev = [a, b];
    else return null;
  }
  if (!prev) return null;
  const diff = (p, q, x) => { const a = valueAt(p, { [v]: x }), b = valueAt(q, { [v]: x }); return a === null || b === null ? null : a - b; };
  // x = c, c satisfying the equation above
  if (r.vars.length === 0 && /^[A-Za-z]$/.test(tidy(s.sides[0]))) {
    const c = valueAt(r, {});
    const d0 = c === null ? null : diff(prev[0], prev[1], c);
    if (d0 !== null && Math.abs(d0) <= 1e-9 * Math.max(1, Math.abs(c))) return { proved: { kind: 'satisfies-equation', short: 'Satisfies the equation above', sentence: `${v} = ${numberText(c)} satisfies the equation above.` } };
    return null;
  }
  let ratio = null, n = 0;
  for (const x of POINTS) {
    const f1 = diff(prev[0], prev[1], x), f2 = diff(l, r, x);
    if (f1 === null || f2 === null) continue;
    if (Math.abs(f2) < 1e-9) { if (Math.abs(f1) < 1e-9) { n++; continue; } return null; }
    const k = f1 / f2;
    if (ratio === null) ratio = k; else if (Math.abs(k - ratio) > 1e-7 * Math.max(1, Math.abs(ratio))) return null;
    n++;
  }
  return n >= 4 && ratio !== null && Math.abs(ratio) > 1e-9 ? { proved: { kind: 'same-equation', short: 'Same equation as above', sentence: 'This is the equation above, rearranged.' } } : null;
}

function engineCheckInner(text, { above, prompt }) {
  const defs = promptDefinitions(prompt);
  const hasDefs = Object.values(defs).some(d => d.variable);
  if (hasDefs) { text = expandDefined(text, defs); above = above.map(l => expandDefined(l, defs)); }
  const s = sidesOf(text);
  if (!s) return UNKNOWN;
  if (Object.keys(defs).length) {
    const st = statementCheck(tidy(text), defs);
    if (st === 'proved') return { proved: { kind: 'definition', short: 'Agrees with the question', sentence: 'This agrees with the function the question gives.' } };
    if (st === 'refuted') return { refuted: { why: 'it disagrees with the function the question gives' } };
  }
  const eq = equationStep(text, s, above);
  if (eq) return eq;
  const env = { ...promptBindings(prompt) };
  for (const line of above) Object.assign(env, bindingsOf(line));
  // the chain: [the line above's last side when this line continues it] + this line's sides; a label before the first "=" is notation, not a side
  let sides = s.sides.slice();
  let chain = [];
  const labelled = !s.leading && sides.length >= 2 && isLabelSide(sides[0]);
  if (labelled) sides = sides.slice(1);
  // "r = 8 - 2 - 1 = 5": a lone letter before the chain names the value; the equalities after it are what is checked
  if (!labelled && !s.leading && sides.length >= 3 && /^[A-Za-z][\u2032']?$/.test(tidy(sides[0]))) sides = sides.slice(1);
  // a reading that could be taken two ways (sin 2x, e^2x, 1/2x) is not judged either way; the label itself is notation and is not read
  if (readingIsAmbiguous(sides.join(' = '))) return UNKNOWN;
  const prev = lastSideAbove(above, labelled ? labelKey(s.sides[0]) : null);
  const needsAbove = s.leading || labelled;
  if (needsAbove) { if (!prev) return UNKNOWN; chain.push({ expr: prev.expr, text: prev.text, fromAbove: true }); }
  for (const side of sides) {
    const e = exprOf(side);
    if (!e) return UNKNOWN;
    chain.push({ expr: e, text: tidy(side), fromAbove: false });
  }
  if (chain.length < 2) return UNKNOWN;
  // an assignment ("x = -1") is a definition, not a claim
  if (chain.length === 2 && !needsAbove && chain[0].expr.vars.length === 1 && /^[A-Za-z]$/.test(chain[0].text) && chain[1].expr.vars.length === 0) return UNKNOWN;
  let substituted = null, value, unknown = false, usedAbove = needsAbove;
  for (let i = 0; i + 1 < chain.length; i++) {
    const c = comparePair(chain[i].expr, chain[i + 1].expr, env, chain[i].fromAbove === true);
    if (c.r === 'unequal') return { refuted: { why: `${chain[i].text} and ${chain[i + 1].text} are not equal` } };
    if (c.r === 'unknown') { unknown = true; continue; }
    if (c.substituted) substituted = c.substituted;
    if (c.value !== undefined) value = c.value;
  }
  if (unknown) return UNKNOWN;
  const kind = substituted ? 'substitution' : usedAbove ? 'equal-to-line-above' : 'both-sides';
  const shown = value !== undefined ? numberText(value) : null;
  const sentence = substituted
    ? `Putting ${substituted} into the line above gives ${shown ?? 'this value'}, as written here.`
    : usedAbove ? 'This line is equal to the line above.' : (shown ? `Both sides come to ${shown}.` : 'Both sides are equal.');
  return { proved: { kind, short: substituted ? 'Correct substitution' : usedAbove ? 'Equal to the line above' : 'Both sides equal', sentence } };
}

/** The numeric value a line ends on ("= -18", "Gradient = -18"), or null. */
export function endValueOf(text) {
  const s = sidesOf(text);
  if (!s) return null;
  const e = exprOf(s.sides[s.sides.length - 1]);
  if (!e || e.vars.length) return null;
  return valueAt(e, {});
}

/**
 * A model's "corrected right-hand side" is shown only when the engine can confirm it: the line's own left side (or the line above's last
 * side, for a line that continues it) equals the corrected expression. Returns the corrected text, or null.
 */
export function correctionHolds(text, corrected, { above = [], prompt = '' } = {}) {
  return withEvaluationBudget(BUDGET, () => {
    try {
      const s = sidesOf(text);
      const fixed = exprOf(corrected);
      if (!s || !fixed || readingIsAmbiguous(corrected)) return null;
      const env = { ...promptBindings(prompt) };
      for (const line of above) { const b = bindingOf(line); if (b) env[b.name] = b.value; }
      let sides = s.sides;
      const label = !s.leading && sides.length >= 2 && isLabelSide(sides[0]) ? labelKey(sides[0]) : null;
      if (label) sides = sides.slice(1);
      let left;
      if (s.leading || sides.length < 2) { const prev = lastSideAbove(above, label); left = prev?.expr; } else left = exprOf(sides[sides.length - 2]);
      if (!left) return null;
      return comparePair(left, fixed, env).r === 'equal' ? tidy(corrected) : null;
    } catch { return null; }
  });
}

// ── statements inside a sentence (the page note) ─────────────────────────────
// A sentence of the note may state maths ("y = 8x^2 - 2x - 3", "dy/dx = 16x - 2"). The engine checks such a statement against the question's own definition
// ("y = (4x - 3)(2x + 1)"): equal at many points, or the derivative of it. Proved: its numbers may stand. Refuted: the sentence is dropped.

/** `{ y: '(4x - 3)(2x + 1)' }`: the single-letter definitions the question states in its own maths spans. */
export function promptDefinitions(prompt) {
  const defs = {};
  for (const m of String(prompt ?? '').matchAll(/\$+([^$]+)\$+/g)) {
    let plain = '';
    try { plain = tidy(texToPlainLite(m[1])); } catch { plain = ''; }
    const d = /^([A-Za-z])\s*(?:\(\s*([a-z])\s*\))?\s*=\s*([^=<>]+)$/.exec(plain);
    if (d && !defs[d[1]]) defs[d[1]] = { rhs: d[3].trim(), variable: d[2] || null };
  }
  return defs;
}
const texToPlainLite = tex => String(tex).replace(/\\left|\\right/g, '').replace(/\\cdot|\\times/g, '*').replace(/\\dfrac|\\frac/g, '').replace(/\\([a-zA-Z]+)/g, '$1').replace(/\{([^{}]*)\}/g, '($1)').replace(/\s+/g, ' ');

const dAt = (e, v, x) => { const h = 1e-5; const a = valueAt(e, { [v]: x + h }), b = valueAt(e, { [v]: x - h }); return a === null || b === null ? null : (a - b) / (2 * h); };

/** 'proved' | 'refuted' | 'unknown' for one statement "L = R" against the question's definitions. */
export function statementCheck(text, defs) {
  return withEvaluationBudget(BUDGET, () => {
    try {
      const t = tidy(text);
      const parts = t.split('=').map(x => x.trim());
      if (parts.length < 2 || parts.some(x => !x)) return 'unknown';
      const lhs = parts[0], rhs = parts[parts.length - 1];
      const R = exprOf(rhs);
      if (!R) return 'unknown';
      let L = null, derivOf = null, v = null;
      let m;
      if ((m = /^([a-z])$/.exec(lhs)) && defs[m[1]]) { L = exprOf(defs[m[1]].rhs); v = defs[m[1]].variable || [...(L?.vars || [])][0]; }
      else if ((m = /^d([a-z])\/d([a-z])$/.exec(lhs.replace(/\s+/g, ''))) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = m[2]; }
      else if ((m = /^([A-Za-z])['′]\(\s*([a-z])\s*\)$/.exec(lhs)) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = m[2]; }
      else if ((m = /^([a-z])['′]$/.exec(lhs)) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = defs[m[1]].variable || [...(derivOf?.vars || [])][0]; }
      if (!L && !derivOf) return 'unknown';
      if (derivOf && v && R.vars.length === 0) {
        // a constant derivative ("u' = 4"): proved when the derivative is that constant at every point tried; a varying derivative is not judged by a bare value
        let n = 0;
        for (const x of POINTS) { const a = dAt(derivOf, v, x), b = valueAt(R, {}); if (a === null || b === null) continue; if (Math.abs(a - b) > 1e-4 * Math.max(1, Math.abs(b))) return 'unknown'; n++; }
        return n >= 3 ? 'proved' : 'unknown';
      }
      if (!v || R.vars.length !== 1 || R.vars[0] !== v) return 'unknown';
      let agreed = 0;
      for (const x of POINTS) {
        const a = derivOf ? dAt(derivOf, v, x) : valueAt(L, { [v]: x });
        const b = valueAt(R, { [v]: x });
        if (a === null || b === null) continue;
        if (Math.abs(a - b) > 1e-4 * Math.max(1, Math.abs(a), Math.abs(b))) return 'refuted';
        agreed++;
      }
      return agreed >= 3 ? 'proved' : 'unknown';
    } catch { return 'unknown'; }
  });
}

/** Can the engine evaluate this line's maths at all (every side of its equalities is an expression it can read)? Such a line is not AI-ticked on the model's word alone. */
export function lineIsComputable(text) {
  try {
    const s = sidesOf(text);
    if (!s) return false;
    let sides = s.sides;
    if (!s.leading && sides.length >= 2 && isLabelSide(sides[0])) sides = sides.slice(1);
    return sides.length >= 1 && sides.every(x => !!exprOf(x)) && !readingIsAmbiguous(sides.join(' = '));
  } catch { return false; }
}

// ── small evaluators the sentence guard uses (statements.js) ──────────────────
/** The value of a plain-maths expression with the letters in `env` put in, or null (unreadable, ambiguous, or a letter without a value). */
export function evalText(text, env = {}) {
  return withEvaluationBudget(BUDGET, () => { try { const e = exprOf(text); return e ? valueAt(e, env) : null; } catch { return null; } });
}
/** The letters an expression holds, or null when it cannot be read. */
export function varsOfText(text) {
  try { const e = exprOf(text); return e ? e.vars : null; } catch { return null; }
}
/** The derivative of an expression of one letter at x (central difference), or null. */
export function derivativeText(text, variable, x) {
  return withEvaluationBudget(BUDGET, () => { try { const e = exprOf(text); return e ? dAt(e, variable, x) : null; } catch { return null; } });
}
export const foldMath = tidy;
/** TeX of a question or a worked solution as plain maths (braces to brackets, \\left and \\right dropped). */
export const plainTeX = text => String(text ?? '').replace(/\$+/g, ' ').split('\n').map(l => { try { return texToPlainLite(l); } catch { return l; } }).join('\n');
