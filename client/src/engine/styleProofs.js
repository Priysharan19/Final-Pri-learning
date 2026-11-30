// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · the style page pass: the lines a student writes AROUND the working (27 November 2026, Prithagoras edition)
//
// A neat page is not terse worked solutions. It restates the question over two or three lines, defines `Let u = 4x - 3, v = 2x + 1`, states the rule it is
// about to use (`dy/dx = u'v + uv'`), writes the rule's expansion as a chain under that head (`= 4(2x+1) + (4x-3)(2)`), says where it works (`At x = -1:`),
// substitutes into the derivative it established (`dy/dx = 16(-1) - 2`) and gives the answer a name (`Gradient = -18`). Each of these was left "not checked",
// and the lines the engine did tick said only "True as written". This pass proves them, line by line, from the QUESTION's own function and the lines of the
// page it has already proved, and states the fact it verified. It runs last in the display layer (provedLines), after every other pass, so it can only turn
// an unjudged note into a tick (or a neutral) and never changes a mark.
//
//   a. a question restated over consecutive lines   the joined text is the prompt's own maths and words, exactly                         neutral
//   b. definitions        `Let u = A, v = B`          u times v (or u over v) is the question's y, checked at many values                 tick
//   c. part derivatives   `u' = 4, v' = 2`            each is the derivative of the page's own u and v                                     tick
//   d. rule statements    `dy/dx = u'v + uv'`         a fixed table of standard forms, only when the page's definitions fit               tick
//   e. chain lines        `= 4(2x+1) + (4x-3)(2)`     a line of a chain is checked against the chain's HEAD quantity (dy/dx), not only the line above
//   f. conditions         `At x = -1:`                the prompt states that very equation                                                neutral
//   g. substitutions      `dy/dx = 16(-1) - 2`        the derivative the page established, with the prompt's value put in for x           tick
//
// Hard rules. Nothing is ever crossed here. A line it cannot prove stays exactly as it was. A wrong definition, a wrong formula (`u'v - uv'`, `uv'`, `u'v'`),
// a derivative of the wrong part, a changed coefficient or a value the prompt does not state is never ticked or neutralised. Binding to the prompt is exact: a
// number that merely appears in it proves nothing. A box, a label or a prefix never makes a line true. Pure, deterministic, answer-blind (the prompt only).
// ─────────────────────────────────────────────────────────────────────────────
import { evaluate, variablesOf, ambiguousForms } from './expr.js';
import { differentiateAst } from './reason-v2.js';
import { clean, lead, astOf, worldOf, fitPoly, restatedQuestion } from './pageProofs.js';
import { printPlain, printTex, printCanon, findSubstitution } from './stepExplain.js';
import { texToPlain } from './texToPlain.js';

export const CLASS4 = Object.freeze({ factors: 'factors-defined', partDerivatives: 'part-derivatives', rule: 'rule-statement', expansion: 'rule-expansion', head: 'chain-head-value', substituted: 'substitution-into-derivative', condition: 'condition-stated', restated: 'restated' });
const SAMPLES = [0.37, 0.91, 1.64, 2.3, 3.1, -0.58, -1.37, -2.2];
const num = x => { const r = Math.round(x * 1e9) / 1e9; return String(Object.is(r, -0) ? 0 : r); };
const show = x => num(x).replace(/^-/, '−');
const norm = t => clean(t).replace(/[′’‘`´]/g, "'").replace(/\s+/g, ' ').trim();
const tail = t => t.replace(/[.;,:]+$/, '').trim();
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
const evAt = (ast, v, x) => { try { const r = evaluate(ast, { [v]: x }); return Number.isFinite(r) ? r : NaN; } catch { return NaN; } };
const onlyVar = (ast, v) => !!ast && ast.t !== 'equation' && [...variablesOf(ast)].every(x => x === v || x === 'e');
const everyAt = (v, f) => SAMPLES.every(x => { const r = f(x); return r === true; });
/** The derivative of an expression of v as a function, exact (symbolic) when the engine can, else a finite difference. `.exact` says which. */
const derivOf = (ast, v) => {
  try { const d = differentiateAst(ast, v); if (d) { const f = x => evAt(d, v, x); f.exact = true; return f; } } catch { /* numeric */ }
  const f = x => { const h = 1e-4 * Math.max(1, Math.abs(x)); return (-evAt(ast, v, x + 2 * h) + 8 * evAt(ast, v, x + h) - 8 * evAt(ast, v, x - h) + evAt(ast, v, x - 2 * h)) / (12 * h); };
  f.exact = false; return f;
};
/** a and b differ by more than the method can blame: exactly for a symbolic derivative, by a wide margin for a finite difference. */
const apart = (a, b, exact) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > (exact ? 1e-7 : 1e-3) * Math.max(1, Math.abs(a), Math.abs(b));
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

const topSplit = (s, seps) => {
  const out = []; let d = 0, last = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (d === 0 && seps.includes(c)) { out.push(s.slice(last, i)); last = i + 1; } }
  out.push(s.slice(last));
  return out.map(x => x.trim()).filter(Boolean);
};
/** The terms of a sum at the top level: `4(2x+1) + (4x-3)(2)` is two. A leading minus belongs to its term. */
function termsOf(s) {
  const t = String(s).replace(/\s+/g, ''); const out = []; let d = 0, last = 0;
  for (let i = 1; i < t.length; i++) { const c = t[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (d === 0 && (c === '+' || c === '-') && !'^*/('.includes(t[i - 1])) { out.push(t.slice(last, i)); last = c === '+' ? i + 1 : i; } }
  out.push(t.slice(last));
  return out;
}

// ── the prompt's own statements ──────────────────────────────────────────────
const MAXSPAN = 400;
/** The prompt's maths spans as plain text with the words between them: `[{ text, math }]`. */
function promptPieces(prompt) {
  const text = String(prompt ?? '').replace(/\\\$/g, '\u0001').slice(0, 4000);
  const pieces = []; let last = 0;
  for (const m of text.matchAll(/\$\$?([^$]{1,400})\$\$?/g)) {
    if (m.index > last) pieces.push({ text: text.slice(last, m.index), math: false });
    let plain = m[1]; try { plain = texToPlain(m[1]) || m[1]; } catch { /* as written */ }
    pieces.push({ text: plain.slice(0, MAXSPAN), math: true }); last = m.index + m[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), math: false });
  return pieces;
}
/** The values the prompt gives a variable by an equation of its own: `x = -1` stated in a maths span (one value only), else null. */
export function promptValueOf(prompt, v) {
  const found = new Set();
  for (const p of promptPieces(prompt)) {
    if (!p.math) continue;
    for (const part of p.text.replace(/[−–—]/g, '-').split(/\s*(?:,|;|\band\b)\s*/)) {
      const m = new RegExp(String.raw`^\(?\s*${v}\s*=\s*(-?\d+(?:\.\d+)?)\s*\)?$`).exec(part.trim());
      if (m) found.add(Number(m[1]));
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

// ── a. a question restated over consecutive lines ───────────────────────────

/**
 * The prompt's words, exactly: the joined lines are a contiguous stretch of the prompt as plain text (spaces and punctuation aside), at least three words, and the stretch
 * is the whole of what the lines say. Used when the prompt has no maths span for the structural comparison to anchor to (`... contains 4 aces. How many ...`).
 * A changed number, a dropped or added word, or a maths expression that is not the prompt's own is not a stretch of it.
 */
function proseRestated(q, joined) {
  const squash = t => String(t).toLowerCase().replace(/\*\*/g, '').replace(/[−–—]/g, '-').replace(/[.,;:!?'"“”‘’()]+/g, ' ').replace(/\s+/g, ' ').trim();
  const plain = promptPieces(q?.prompt).map(p => p.text).join('');
  const hay = ` ${squash(plain)} `, needle = squash(joined);
  if (needle.length < 12 || needle.split(' ').length < 3 || /[=<>^+*]/.test(needle)) return false;
  return hay.includes(` ${needle} `);
}
const restatedAlone = (q, l) => { try { return !!restatedQuestion(q, l, String(l.text ?? ''), true); } catch { return false; } };
/** Groups of 2 or 3 consecutive open lines whose joined text is the prompt's own words and maths, exactly. Returns [{ from, to }]. */
function restatedGroups(q, lines, limit, open, taken, single = true) {
  const out = [];
  for (let i = 0; i < Math.min(limit, lines.length); i++) {
    for (const len of single ? [3, 2, 1] : [3, 2]) {
      if (i + len > Math.min(limit, lines.length)) continue;
      let all = true, fresh = 0;
      for (let k = i; k < i + len; k++) {
        const l = lines[k];
        if (!l || taken.has(k)) { all = false; break; }
        // a part of the wrap the page already shows as the restated question is neutral already; the rest must be open notes
        if (l.status === 'note' && l.context === true && (l.tickClass === 'restated' || restatedAlone(q, l))) continue;
        if (l.status !== 'note' || !open(l, k) || l.unread || l.unreadable || l.context === true) { all = false; break; }
        fresh++;
      }
      if (!all || !fresh) continue;
      const joined = lines.slice(i, i + len).map(l => String(l.text ?? '').trim()).join(' ');
      let r = null; try { r = restatedQuestion(q, { text: joined }, joined, true) || (proseRestated(q, joined) ? true : null); } catch { r = null; }
      if (!r) continue;
      // each part of the page's wrap must itself be a stretch of the question (no stray line rides along)
      out.push({ from: i, to: i + len - 1 }); for (let k = i; k < i + len; k++) taken.add(k); i += len - 1; break;
    }
  }
  return out;
}

// ── b. definitions ───────────────────────────────────────────────────────────
const LETTER = /^[uvw]$/;
function definitionsOf(text, w) {
  const t = tail(norm(lead(text))).replace(/^(?:let|take|put|set|choose|where|using|with)\s+/i, '');
  const pieces = topSplit(t, ',;').flatMap(p => p.split(/\s+and\s+/i));
  const defs = {};
  for (const p of pieces) {
    const m = /^([uvw])\s*=\s*(.+)$/.exec(p.trim());
    if (!m || defs[m[1]] !== undefined) return null;
    const ast = astOf(m[2]);
    if (!onlyVar(ast, w.v) || !variablesOf(ast).has(w.v)) return null;
    defs[m[1]] = { text: m[2].trim(), ast };
  }
  const keys = Object.keys(defs);
  return keys.length && keys.every(k => LETTER.test(k)) ? defs : null;
}
/**
 * How the page's u and v make the question's function, or null: 'product' (u x v), 'quotient' (u / v), 'inverse' (v / u), 'sum' (u + v), 'difference' (u - v), 'reverse' (v - u).
 * Whichever combination reproduces y identically at every value tried is the truthful one; the question's wording ("use the quotient rule") does not decide it.
 */
function factorKind(w, u, v) {
  if (!u || !v) return null;
  const U = x => evAt(u.ast, w.v, x), V = x => evAt(v.ast, w.v, x);
  const every = f => SAMPLES.every(x => near(f(x), w.f(x)));
  if (every(x => U(x) * V(x))) return 'product';
  if (every(x => U(x) / V(x))) return 'quotient';
  if (every(x => V(x) / U(x))) return 'inverse';
  if (every(x => U(x) + V(x))) return 'sum';
  if (every(x => U(x) - V(x))) return 'difference';
  if (every(x => V(x) - U(x))) return 'reverse';
  return null;
}
const FACTOR_SAYS = {
  product: ['u and v are the two factors of y', '×'], quotient: ['u and v are the numerator and denominator of y', '÷'],
  inverse: ['v divided by u is y', 'v ÷ u'], sum: ['u and v add up to y', '+'], difference: ['u minus v is y', '−'], reverse: ['v minus u is y', 'v −']
};

// ── c. part derivatives ──────────────────────────────────────────────────────
function partDerivativesOf(text) {
  const t = tail(norm(lead(text))).replace(/^(?:then|so|hence|and|thus)\s+/i, '');
  const pieces = topSplit(t, ',;').flatMap(p => p.split(/\s+and\s+/i));
  const out = [];
  for (const p of pieces) {
    const m = /^(?:([uvw])'|d([uvw])\s*\/\s*dx)(?:\(\s*x\s*\))?\s*=\s*(.+)$/.exec(p.trim());
    if (!m) return null;
    out.push({ letter: m[1] || m[2], rhs: m[3].trim() });
  }
  return out.length ? out : null;
}

// ── d. rule statements: a fixed table, each form recognised only in its exact standard shape ────────────────────────
const strip = s => String(s).toLowerCase().replace(/[\s*·×]/g, '').replace(/²/g, '^2');
/** 'product', 'quotient', 'chain' or null for a rule statement; the page's own letters u and v. */
export function ruleStatementOf(text) {
  const t = norm(lead(text)).replace(/\s+x\s+/gi, '*');
  const parts = t.split('=');
  if (parts.length !== 2) return null;
  const L = strip(parts[0]), R = strip(parts[1]);
  const isD1 = /^(?:dy\/dx|y'|y'\(x\)|d\/dx\(y\)|f'\(x\)|dy\/dx\(x\))$/.test(L);
  const generalProd = /^(?:\(uv\)'|d\/dx\(uv\)|d\/dx\(u\*?v\))$/.test(L);
  const generalQuot = /^(?:\(u\/v\)'|d\/dx\(u\/v\)|\(\(u\)\/\(v\)\)')$/.test(L);
  const A = ["u'v", "vu'"], B = ["uv'", "v'u"];
  const sums = []; for (const a of A) for (const b of B) { sums.push(`${a}+${b}`, `${b}+${a}`); }
  if ((isD1 || generalProd) && sums.includes(R)) return { kind: 'product', general: generalProd };
  const dens = ['v^2', 'vv', '(v)^2', '(v^2)', 'v^(2)'];
  const nums = []; for (const a of A) for (const b of B) nums.push(`${a}-${b}`);
  const quot = dens.flatMap(d => nums.flatMap(n => [`(${n})/${d}`, `(${n})/(${d})`]));
  if ((isD1 || generalQuot) && quot.includes(R)) return { kind: 'quotient', general: generalQuot };
  if ((isD1 || /^dy\/dx$/.test(L)) && /^(?:dy\/du(?:\*)?du\/dx|du\/dx(?:\*)?dy\/du)$/.test(R)) return { kind: 'chain', general: false };
  return null;
}
const RULE_SAYS = {
  product: { short: 'Product rule', sentence: 'Product rule: for y = uv, dy/dx = u′v + uv′, and u and v are the two factors of y defined above.', tex: "\\text{Product rule: } (uv)' = u'v + uv'" },
  quotient: { short: 'Quotient rule', sentence: 'Quotient rule: for y = u/v, dy/dx = (u′v − uv′)/v², and u and v are the numerator and denominator of y defined above.', tex: "\\text{Quotient rule: } (u/v)' = (u'v - uv')/v^2" },
  chain: { short: 'Chain rule', sentence: 'Chain rule: dy/dx = dy/du × du/dx.', tex: '\\text{Chain rule: } \\dfrac{dy}{dx} = \\dfrac{dy}{du}\\times\\dfrac{du}{dx}' }
};

// ── polynomial text of a derivative ─────────────────────────────────────────
function polyText(f, v) {
  const co = fitPoly(f); if (!co || co.length > 5) return null;
  const parts = [];
  for (let k = co.length - 1; k >= 0; k--) {
    const c = Math.round(co[k] * 1e9) / 1e9; if (Math.abs(c) < 1e-12) continue;
    const a = Math.abs(c), body = k === 0 ? num(a) : `${a === 1 ? '' : num(a)}${v}${k === 1 ? '' : `^${k}`}`;
    parts.push({ neg: c < 0, body });
  }
  if (!parts.length) return '0';
  return parts.map((p, i) => (i === 0 ? (p.neg ? '−' : '') + p.body : ` ${p.neg ? '−' : '+'} ${p.body}`)).join('');
}

// ── the lines ───────────────────────────────────────────────────────────────
const tick = (l, cls, says, sentence, extra = {}) => ({ text: l.text, status: 'ok', state: 'arithmetic', note: sentence, valueChain: { rule: 'proved' }, fact: { kind: 'proved', proof: cls, says, saysSegs: [{ t: 'text', v: says }], sentence }, tickClass: cls, ...extra });
/** A line proved FALSE by computing: a cross with the computed evidence and, where the engine knows it, the corrected line. Only ever on the displayed page (adoptProved); no mark reads it. */
const cross = (l, note, corrected = null) => ({ text: l.text, status: 'break', state: 'wrong', note, diagnosis: { code: 'style-claim', title: 'This line does not check out', message: note, fix: 'Compute it again from the lines above.', confidence: 'high', ...(corrected ? { corrected } : {}) }, fact: { kind: 'proved', proof: 'style-false' } });
const neutral = (l, cls, note) => ({ text: l.text, status: 'note', state: 'unverified', unverified: true, context: true, note, tickClass: cls });

/**
 * @param q      the question (only `prompt` is read; never the answer, the worked solution, the hints or the traps)
 * @param lines  the report's lines, in order (already passed through every other pass)
 * @param limit  lines at or after this index are never touched (the first cross)
 * @param open   (l, i) => may this line take a new tick? Notes only.
 * @returns the new lines (the same array when nothing changed) and a count
 */
export function styleProofs(q, lines, limit, open) {
  let w = null; try { w = worldOf(q); } catch { w = null; }
  const stop = Math.min(limit, lines.length);
  const out = lines.slice();
  let n = 0;
  const taken = new Set();
  // a. the question restated over consecutive lines. A single line that restates a question defining a function (`Differentiate y = ...`) is left to the recognisers that tick it as the given function.
  for (const g of restatedGroups(q, lines, stop, open, taken, !w)) {
    for (let k = g.from; k <= g.to; k++) { if (lines[k].context === true) continue; out[k] = neutral(lines[k], CLASS4.restated, 'This line is part of the question, copied over several lines; there is no step in it to check.'); n++; }
  }
  if (!w || !w.name || !w.v) return { lines: n ? out : lines, n };
  const v = w.v;
  const d1 = derivOf(w.ast, v);
  const st = { defs: {}, kind: null, derivs: {}, rule: null, head: false, D: null, a: undefined };
  const candidate = i => { const l = lines[i]; return !!l && !taken.has(i) && l.status === 'note' && open(l, i) && !l.unread && !l.unreadable && l.context !== true; };
  const dOfDef = k => { const d = st.defs[k]; return d ? derivOf(d.ast, v) : null; };
  const isD1Label = s => { const t = strip(s).replace(/\(x\)$/, ''); return t === `d${w.name}/d${v}` || t === `${w.name}'`; };
  const learnD = (text) => {
    // a chain side (or a labelled one) that equals the question's derivative at every value is the derivative the page established
    const sides = norm(lead(text)).replace(/^=\s*/, '').split('=').map(s => s.trim()).filter(Boolean);
    const last = sides[sides.length - 1]; const ast = last ? astOf(last) : null;
    if (onlyVar(ast, v) && variablesOf(ast).has(v) && SAMPLES.every(x => near(evAt(ast, v, x), d1(x)))) st.D = { text: last, ast };
  };
  for (let i = 0; i < stop; i++) {
    const l = lines[i]; if (!l) { st.head = false; continue; }
    const text = String(l.text ?? '');
    const t = tail(norm(lead(text)));
    const isCont = /^=/.test(norm(text));
    // an already-judged line: keep what the page has learnt from it
    if (l.status === 'ok' || taken.has(i) || l.context === true) {
      if (l.status === 'ok' && (isCont ? st.head : isD1Label(t.split('=')[0] || ''))) { if (!isCont) st.head = true; learnD(text); }
      else if (!isCont && l.status === 'ok') st.head = false;
      continue;
    }
    if (!candidate(i)) { if (!isCont) st.head = false; continue; }
    let res = null, defsTried = null;
    const falsity = () => {
      // a line with two readings (`e^-3x`: e^(-3x) or e^-3 times x) is never crossed from one of them
      if (ambiguousForms(text).length) return null;
      const wrong = (note, corrected) => cross(l, note, corrected);
      const sample = f => { for (const x of SAMPLES) { const r = f(x); if (r) return { x, ...r }; } return null; };
      const at = x => num(x);
      // wrong definition: the page's u and v combine to y in NO standard way (product, quotient either way, sum, difference), the question or the page is about the product or the
      // quotient rule, and LATER lines use u and v as a decomposition of y. A definition alone is a claim about u and v, not about y: otherwise it stays a note.
      if (defsTried && defsTried.u && defsTried.v && factorKind(w, defsTried.u, defsTried.v) === null && definitionUsedLater(lines, i)) {
        let top = w.ast; while (top && top.t === 'group') top = top.v;
        const prompt = String(q?.prompt ?? '');
        const intent = (top?.op === '*' && (/product rule/i.test(prompt) || ruleOnPage(lines, 'product'))) || (top?.op === '/' && (/quotient rule/i.test(prompt) || ruleOnPage(lines, 'quotient')));
        if (intent) {
          const f = top.op === '*' ? (x => evAt(defsTried.u.ast, v, x) * evAt(defsTried.v.ast, v, x)) : (x => evAt(defsTried.u.ast, v, x) / evAt(defsTried.v.ast, v, x));
          const bad = sample(x => (Number.isFinite(f(x)) && Number.isFinite(w.f(x)) && !near(f(x), w.f(x)) ? { got: f(x), want: w.f(x) } : null));
          if (bad) return wrong(`u ${top.op === '*' ? '×' : '÷'} v is not the function in the question: at ${v} = ${at(bad.x)} it comes to ${at(bad.got)}, but ${w.name} is ${at(bad.want)} there. Later lines use u and v as the parts of ${w.name}.`, null);
        }
      }
      // wrong derivative of a part
      if (st.kind) {
        const parts = partDerivativesOf(text);
        if (parts && parts.every(p => st.defs[p.letter])) {
          for (const p of parts) {
            const rhs = astOf(p.rhs), d = dOfDef(p.letter);
            if (!onlyVar(rhs, v) || !d) continue;
            const bad = sample(x => (apart(evAt(rhs, v, x), d(x), d.exact) ? { got: evAt(rhs, v, x), want: d(x) } : null));
            if (bad && Number.isFinite(bad.got) && Number.isFinite(bad.want)) { const pt = polyText(d, v); return wrong(`${p.letter}′ is the derivative of ${p.letter} = ${st.defs[p.letter].text.replace(/-/g, '−')}: at ${v} = ${at(bad.x)} it is ${at(bad.want)}, not ${at(bad.got)}.`, pt === null ? null : `${p.letter}′ = ${pt}`); }
          }
        }
      }
      // a rule statement that does not give dy/dx for the page's own u and v
      if (st.kind && !isCont) {
        const sides = norm(lead(text)).split('=');
        if (sides.length === 2 && isD1Label(sides[0].replace(/\s/g, '')) && ruleStatementOf(text) === null) {
          const f = formulaOf(sides[1]);
          if (f) {
            const du = dOfDef('u'), dv = dOfDef('v');
            const bad = du && dv ? sample(x => { const got = f({ u: evAt(st.defs.u.ast, v, x), v: evAt(st.defs.v.ast, v, x), p: du(x), q: dv(x) }); return apart(got, d1(x), d1.exact && du.exact && dv.exact) ? { got, want: d1(x) } : null; }) : null;
            if (bad) return wrong(`This formula does not give dy/dx for the u and v above: at ${v} = ${at(bad.x)} it gives ${at(bad.got)}, but dy/dx is ${at(bad.want)}.`, st.kind === 'product' ? 'dy/dx = u′v + uv′' : 'dy/dx = (u′v − uv′)/v²');
          }
        }
      }
      // a line of a chain that is not the chain's head quantity
      if (st.head && isCont) {
        const sides = norm(lead(text)).replace(/^=\s*/, '').split('=').map(x => x.trim()).filter(Boolean);
        const asts = sides.map(astOf);
        if (sides.length && asts.every(a => onlyVar(a, v) && variablesOf(a).has(v))) {
          for (const a of asts) {
            const bad = sample(x => (apart(evAt(a, v, x), d1(x), d1.exact) ? { got: evAt(a, v, x), want: d1(x) } : null));
            if (bad && Number.isFinite(bad.got) && Number.isFinite(bad.want)) { const pt = polyText(d1, v); return wrong(`This line is not dy/dx of ${w.name} = ${w.expr.replace(/-/g, '−')}: at ${v} = ${at(bad.x)} it is ${at(bad.got)}, but dy/dx is ${at(bad.want)}.`, pt === null ? null : `= ${pt}`); }
          }
        }
      }
      // a substitution of the wrong value into the derivative the page established
      if (st.D) {
        const a = st.a !== undefined ? st.a : promptValueOf(q?.prompt, v);
        const m = /^(?:(dy\/dx|y'|f'\(x\))\s*=\s*|=\s*)(.+)$/i.exec(norm(lead(text)).replace(/\s+/g, ' '));
        if (a !== null && a !== undefined && m && (m[1] === undefined ? st.head : isD1Label(m[1].replace(/\s/g, '')))) {
          const B = astOf(m[2].split('=')[0].trim());
          const subs = B && B.t !== 'equation' ? findSubstitution(st.D.ast, B) : null;
          if (subs && subs.length === 1 && subs[0].v === v) {
            const b = valueOfNode(subs[0].node);
            if (Number.isFinite(b) && !near(b, a)) return wrong(`The question gives ${v} = ${show(a)}, but this line puts ${v} = ${show(b)} into ${printPlain(st.D.ast)}. At ${v} = ${show(a)} it comes to ${show(evAt(st.D.ast, v, a))}.`, `${isCont ? '=' : 'dy/dx ='} ${show(evAt(st.D.ast, v, a))}`);
          }
        }
      }
      return null;
    };
    try {
      // f. a condition the prompt states
      const c = /^(?:at|when|sub|substitute|substituting|put|for|if|set|take|using)?\s*,?\s*([a-z])\s*=\s*(-?\d+(?:\.\d+)?)\s*$/i.exec(t.replace(/[−–—]/g, '-'));
      const hasLead = /^(?:at|when|sub|substitute|substituting|put|for|if|set|take|using)\b/i.test(t) || /[:,]\s*$/.test(norm(lead(text)));
      if (c && hasLead && c[1] === v) {
        const given = promptValueOf(q?.prompt, v);
        if (given !== null && given === Number(c[2])) { st.a = given; res = neutral(l, CLASS4.condition, `${v} = ${show(given)}, from the question.`); }
      }
      // b. definitions
      if (!res) {
        const defs = definitionsOf(text, w);
        if (defs) {
          Object.assign(st.defs, defs);
          let kind = factorKind(w, st.defs.u, st.defs.v);
          // a product reading is true of any y that u times v makes; a quotient, inverse, sum or difference reading is ticked only when y is written that way (a quotient read of a
          // product, `v = e^(3x)` for y = x^2 e^(-3x), is a true statement about the numbers that the page is unlikely to mean: it is left a note, never crossed)
          let top0 = w.ast; while (top0 && top0.t === 'group') top0 = top0.v;
          const op0 = top0 && top0.t === 'bin' ? top0.op : null;
          if (kind && kind !== 'product' && !((kind === 'quotient' || kind === 'inverse') && op0 === '/') && !((kind === 'sum' || kind === 'difference' || kind === 'reverse') && (op0 === '+' || op0 === '-'))) kind = 'undecided';
          if (kind === 'undecided') { for (const k of Object.keys(defs)) delete st.defs[k]; }
          else if (kind) {
            st.kind = kind === 'product' || kind === 'quotient' ? kind : null;
            const [says, sign] = FACTOR_SAYS[kind];
            res = tick(l, CLASS4.factors, says, `${says.charAt(0).toUpperCase()}${says.slice(1)}: ${Object.entries(defs).map(([k, d]) => `${k} = ${d.text}`).join(', ')}, and ${kind === 'product' || kind === 'quotient' ? `u ${sign} v` : sign === '+' || sign === '−' ? `u ${sign} v` : sign} is the function in the question, checked at several values.`);
          } else { defsTried = { ...st.defs }; for (const k of Object.keys(defs)) delete st.defs[k]; }
        }
      }
      // c. part derivatives
      if (!res && st.kind) {
        const parts = partDerivativesOf(text);
        if (parts && parts.every(p => st.defs[p.letter])) {
          const good = parts.every(p => { const rhs = astOf(p.rhs); const d = dOfDef(p.letter); return onlyVar(rhs, v) && d && SAMPLES.every(x => near(evAt(rhs, v, x), d(x))); });
          if (good) {
            const says = parts.map(p => `${p.letter}′ = ${p.rhs.replace(/-/g, '−')}`).join(', ');
            res = tick(l, CLASS4.partDerivatives, says, `Correct derivatives of the parts: ${says}, each checked against u and v as defined above.`);
            for (const p of parts) st.derivs[p.letter] = true;
          }
        }
      }
      // d. rule statements
      if (!res) {
        const r = ruleStatementOf(text);
        if (r) {
          const fits = r.kind === 'chain' ? chainDefined(lines, i, w) : (r.general || st.kind === r.kind);
          if (fits) { const s = RULE_SAYS[r.kind]; st.rule = r.kind; st.head = !r.general; res = tick(l, CLASS4.rule, s.short, s.sentence); }
        }
      }
      // e. chain lines: a line of the chain is checked against the chain's head quantity
      if (!res && st.head && isCont) {
        const sides = norm(lead(text)).replace(/^=\s*/, '').split('=').map(s => s.trim()).filter(Boolean);
        const asts = sides.map(astOf);
        if (sides.length && asts.every(a => onlyVar(a, v) && variablesOf(a).has(v)) && asts.every(a => SAMPLES.every(x => near(evAt(a, v, x), d1(x))))) {
          let says = null, sentence = null;
          if (st.kind === 'product' && st.rule === 'product' && sides.length === 1) {
            const ts = termsOf(sides[0]);
            const du = dOfDef('u'), dv = dOfDef('v');
            if (ts.length === 2 && du && dv) {
              const a = ts.map(astOf);
              const fwd = a.every(x => onlyVar(x, v)) && SAMPLES.every(x => near(evAt(a[0], v, x), du(x) * evAt(st.defs.v.ast, v, x)) && near(evAt(a[1], v, x), evAt(st.defs.u.ast, v, x) * dv(x)));
              const rev = a.every(x => onlyVar(x, v)) && SAMPLES.every(x => near(evAt(a[1], v, x), du(x) * evAt(st.defs.v.ast, v, x)) && near(evAt(a[0], v, x), evAt(st.defs.u.ast, v, x) * dv(x)));
              if (fwd || rev) {
                const pu = polyText(du, v), pv = polyText(dv, v);
                if (pu !== null && pv !== null) { says = `u′ = ${pu}, v′ = ${pv}`; sentence = `This is u′v + uv′ with u′ = ${pu} and v′ = ${pv}, the derivatives of u and v as defined above, and it equals dy/dx of the function in the question.`; }
              }
            }
          }
          if (!says) { says = `Equals dy/dx = ${polyText(d1, v) ?? 'the derivative'}`; sentence = `Every side of this line equals dy/dx of ${w.name} = ${w.expr.replace(/-/g, '−')}, the quantity this chain started with, checked at several values.`; if (polyText(d1, v) === null) says = 'Equals dy/dx of the function'; }
          res = tick(l, CLASS4.expansion, says, sentence);
          learnD(text);
        }
      }
      // g. a substitution into the derivative the page established
      if (!res && st.D) {
        const a = st.a !== undefined ? st.a : promptValueOf(q?.prompt, v);
        const m = /^(?:(dy\/dx|y'|f'\(x\))\s*=\s*|=\s*)(.+)$/i.exec(norm(lead(text)).replace(/\s+/g, ' '));
        if (a !== null && a !== undefined && m && (m[1] === undefined ? st.head : isD1Label(m[1].replace(/\s/g, '')))) {
          const rhsText = m[2].split('=')[0].trim();
          const A = st.D.ast, B = astOf(rhsText);
          const subs = B && B.t !== 'equation' ? findSubstitution(A, B) : null;
          if (subs && subs.length === 1 && subs[0].v === v && near(valueOfNode(subs[0].node), a)) {
            const into = printPlain(A);
            res = tick(l, CLASS4.substituted, `Substituted ${v} = ${show(a)} into ${into}`, `Substituted ${v} = ${show(a)}, the value the question gives, into ${into}, the derivative above.`);
          }
        }
      }
      // h. lines the page's own facts prove FALSE (each needs a computed counter-value; a line that merely cannot be proved stays a note)
      if (!res) res = falsity();
    } catch { res = null; }
    if (res && res.status === 'break') { out[i] = res; n++; break; }
    if (res) {
      out[i] = res; n++; taken.add(i);
      if (res.status === 'ok' && (isCont ? st.head : isD1Label(t.split('=')[0] || ''))) { if (!isCont) st.head = true; learnD(text); }
    } else if (!isCont && !(/^\s*$/.test(t))) st.head = false;
  }
  void printTex; void printCanon;
  return { lines: n ? out : lines, n };
}

const valueOfNode = node => { try { return evaluate(node, {}); } catch { return NaN; } };

/** A `Let u = ...` line earlier on the page whose expression is a part (a subtree) of the question's function (y = f(u)); the chain rule is then stated for it. */
function chainDefined(lines, i, w) {
  const subtrees = [];
  const walk = n => { if (!n || typeof n !== 'object') return; if (n.t === 'bin' || n.t === 'call' || n.t === 'neg') { try { subtrees.push(printCanon(n)); } catch { /* skip */ } } for (const k of ['l', 'r', 'v', 'arg']) walk(n[k]); if (Array.isArray(n.args)) n.args.forEach(walk); };
  const top = w.ast; try { walk(top); } catch { return false; }
  let whole = null; try { whole = printCanon(top); } catch { return false; }
  for (let k = 0; k < i; k++) {
    const t = tail(norm(lead(String(lines[k]?.text ?? ''))));
    const m = /^(?:let\s+)?u\s*=\s*(.+)$/i.exec(t);
    if (!m) continue;
    const a = astOf(m[1]); if (!a || a.t === 'equation') continue;
    let part = null; try { part = printCanon(a); } catch { continue; }
    if (part && part !== whole && part.length >= 3 && subtrees.includes(part) && lines[k].status !== 'break') return true;
  }
  return false;
}

// ── h. the answer line, named ───────────────────────────────────────────────
const ASKS = /\b(?:find|calculate|determine|evaluate|what is|what are|how many|how much|state|show that|prove|hence|explain|describe|sketch)\b/gi;
const NOUNS = ['gradient', 'slope', 'area', 'volume', 'rate', 'value', 'derivative', 'speed', 'velocity', 'acceleration', 'distance', 'amount', 'balance', 'sum', 'total', 'probability', 'mean', 'length', 'angle', 'height', 'cost', 'profit', 'radius', 'perimeter', 'displacement', 'time', 'number', 'population', 'concentration', 'interest', 'instalment', 'payment', 'depth', 'width', 'tension', 'force', 'mass', 'ratio', 'difference', 'term'];
const proseOf = prompt => promptPieces(prompt).map(p => (p.math ? '§' : p.text)).join(' ');
/** The one quantity a prompt asks for: { nouns, letters }, or null when it asks for several things or none. Binding to the question's own wording, exactly. */
export function askedQuantity(prompt) {
  const raw = String(prompt ?? '');
  const prose = proseOf(raw).replace(/\*\*/g, '').replace(/\s+/g, ' ');
  if ((prose.match(ASKS) || []).length !== 1 || /\(\s*[a-z]\s*\)|\(\s*[ivx]+\s*\)|\b(?:part|parts)\b/i.test(raw)) return null;
  const sentence = prose.split(/(?<=[.?!])\s+/).find(x => new RegExp(ASKS.source, 'i').test(x)) || prose;
  const noun = new RegExp(`\\b(?:find|calculate|determine|evaluate|what is|what are|how many|how much)\\s+(?:the\\s+|a\\s+)?((?:[a-z]+\\s+){0,2}?)(${NOUNS.join('|')})\\b`, 'i').exec(sentence);
  const letter = /\b(?:find|calculate|determine)\s+(?:the\s+)?(?:values?\s+of\s+)?(?:the\s+)?(?:constant\s+|unknown\s+)?\$([a-zA-Z])\$/i.exec(raw);
  if (!noun && !letter) return null;
  // a second quantity joined by "and" in the same sentence: nothing is bound
  if (noun && new RegExp(`\\band\\s+(?:the\\s+)?(?:${NOUNS.join('|')})\\b`, 'i').test(sentence.slice(noun.index + noun[0].length))) return null;
  if (letter && /\$[a-zA-Z]\$\s*(?:,|and)\s*\$?[a-zA-Z]\$/.test(raw.slice(letter.index))) return null;
  const words = new Set((prose.toLowerCase().match(/[a-z]+/g) || []));
  return { noun: noun ? noun[2].toLowerCase() : null, nounPhrase: noun ? `${noun[1]}${noun[2]}`.toLowerCase().trim() : null, letter: letter ? letter[1] : null, words };
}
const ANSWER_WORD = /^(?:final\s+)?(?:answer|ans)$/i;
const VALUE = String.raw`(-?\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)`;
/**
 * `Gradient = -18`, `Area = 12 cm²`, `∴ k = 7`, `Maximum velocity = 12 m/s`, `Answer: 24`, `So the area is 84 square units.`: { label, valueText } when the label is
 * "answer" or names the one quantity the prompt asks for (by its own wording); else null. The caller ticks it only when the server's answer check accepted the value.
 */
export function namedAnswerOf(q, text) {
  const asked = askedQuantity(q?.prompt);
  const t = tail(norm(lead(text)).replace(/\\boxed\{([^}]*)\}/g, '$1').replace(/\s*\((?:boxed|box)\)\s*$/i, '').replace(/^\[(.*)\]$/, '$1'));
  const sentence = new RegExp(String.raw`^(?:the\s+)?((?:[A-Za-z]+\s+){0,2}[A-Za-z]+)\s+(?:is|are|equals|will be)\s+(?:about\s+|approximately\s+)?${VALUE}\s*((?:[A-Za-z°%²³/\s]|\^\d){0,24})$`, 'i').exec(t);
  const eq = new RegExp(String.raw`^((?:[A-Za-z]+\s+){0,2}[A-Za-z]+|[a-zA-Z])\s*[=:]\s*${VALUE}\s*((?:[A-Za-z°%²³/\s]|\^\d){0,14})$`).exec(t);
  const m = eq || sentence;
  if (!m) return null;
  const label = m[1].trim().replace(/^the\s+/i, '');
  const lower = label.toLowerCase().split(/\s+/);
  let named = false;
  if (ANSWER_WORD.test(label)) named = true;
  else if (asked) named = lower.length === 1 && label.length === 1 ? asked.letter === label : (asked.noun !== null && lower[lower.length - 1] === asked.noun && lower.every(x => asked.words.has(x)));
  return named ? { label, valueText: m[2].replace(/\s+/g, ''), unit: String(m[3] ?? '').trim() } : null;
}

/** Do lines after line i USE u and v as a decomposition of y (a rule statement, a derivative of a part, dy/du)? A definition nobody uses is not a claim about y. */
function definitionUsedLater(lines, i) {
  for (let k = i + 1; k < lines.length; k++) {
    const t = String(lines[k]?.text ?? '');
    try { if (ruleStatementOf(t)) return true; if (partDerivativesOf(t)) return true; } catch { /* next */ }
    if (/\bd[uv]\s*\/\s*dx|\bdy\s*\/\s*d[uv]/i.test(t)) return true;
  }
  return false;
}
/** Is a rule of this kind stated anywhere on the page? (the page's own intent, for a wrong definition) */
function ruleOnPage(lines, kind) { return lines.some(l => { try { return ruleStatementOf(String(l?.text ?? ''))?.kind === kind; } catch { return false; } }); }
/** A formula in the page's own letters (u, v and their primes) as a function of their values, or null: `u'v - uv'`, `(u'v - uv')/v^2`, `u'v'`. */
function formulaOf(raw) {
  let t = String(raw).replace(/[′’‘`´]/g, "'").replace(/[×·]/g, '*').replace(/−/g, '-').replace(/\s+/g, '').replace(/²/g, '^2');
  t = t.replace(/u'/g, 'p').replace(/v'/g, 'q');
  if (!t || /[^puvq0-9+\-*/^().]/.test(t) || !/[pq]/.test(t)) return null;
  t = t.replace(/([puvq0-9)])(?=[puvq(])/g, '$1*').replace(/([0-9])\*([0-9])/g, '$1$2');
  const ast = astOf(t);
  if (!ast || ast.t === 'equation') return null;
  return env => { try { const r = evaluate(ast, env); return Number.isFinite(r) ? r : NaN; } catch { return NaN; } };
}

/** The number a plain decimal, integer or `a/b` text stands for, or NaN. */
const numberOfText = t => { const m = /^(-?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(String(t).replace(/\s+/g, '')); return m ? (m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1])) : NaN; };
/**
 * Could `written` be the value `exact` (a line above comes to it, written as `exactText`) correctly rounded, or truncated, at the places or significant figures it shows? Or equal to it
 * as another exact form (a fraction)? When it could, a line that says it is not wrong: nothing is crossed. The exact value may itself be a rounding (0.6667 for 2/3), so the allowed gap
 * includes half a unit of ITS last place.
 */
export function mayBeRoundingOf(writtenText, exact, exactText = '') {
  const v = numberOfText(writtenText);
  if (!Number.isFinite(v) || !Number.isFinite(exact)) return true;
  if (Math.abs(v - exact) <= 1e-9 * Math.max(1, Math.abs(exact))) return true;
  const dW = (/^-?\d+\.(\d+)$/.exec(String(exactText).replace(/\s+/g, '')) || [, ''])[1].length;
  const slack = dW ? 0.5 * 10 ** -dW : 0;
  const plain = String(writtenText).replace(/\s+/g, '').replace(/^-/, '');
  if (plain.includes('/')) return Math.abs(v - exact) <= slack + 1e-9;
  const d = (plain.split('.')[1] || '').length;
  const gap = Math.abs(v - exact);
  if (gap <= 0.5 * 10 ** -d * (1 + 1e-9) + slack + 1e-12) return true;                              // a correct rounding
  if (gap < 10 ** -d * (1 - 1e-9) + slack && Math.sign(v) === Math.sign(exact) && Math.abs(v) <= Math.abs(exact) + slack) return true;   // a truncation
  const digits = plain.replace('.', '').replace(/^0+/, '');                                          // significant figures, written
  for (let sf = Math.max(1, digits.replace(/0+$/, '').length); sf <= Math.max(1, digits.length); sf++) { if (Math.abs(Number(exact.toPrecision(sf)) - v) <= 1e-12 * Math.max(1, Math.abs(v)) + slack) return true; }
  return false;
}
