// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · Maths expression engine
// Tokeniser + precedence-climbing parser + evaluator for student maths input.
// Understands implicit multiplication (2x, 3(x+1), 2π), unicode maths symbols,
// functions (sin, cos, tan, sec, cosec, cot, sqrt, ln, log, …), factorials (n!),
// counting (nCr / C(n,r) / ⁿCᵣ / nPr), bounded sums (Σ_{k=1}^{n} k²) and the
// constants π and e.
// ─────────────────────────────────────────────────────────────────────────────

const FUNCTIONS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  // NCERT names the reciprocal ratios in Class 10–11; cosec is the Indian
  // spelling, csc the one an American calculator prints.
  sec: x => 1 / Math.cos(x), cosec: x => 1 / Math.sin(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x),
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2,
  exp: Math.exp, floor: Math.floor, ceil: Math.ceil
};

// ── Factorials and counting ──────────────────────────────────────────────────
// n! is Γ(n + 1). Using the gamma function rather than an integer product keeps
// n!/(n−2)! and n(n−1) comparable by the same sampling that decides every other
// equivalence: the samples are not integers, and a product that only exists at
// integers would leave nothing to compare. Poles at the negative integers come
// back NaN and are skipped like any other invalid sample.
const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
];
function gamma(z) {
  if (!Number.isFinite(z)) return NaN;
  if (z < 0.5) {
    const s = Math.sin(Math.PI * z);
    if (Math.abs(s) < 1e-300) return NaN;            // a pole
    return Math.PI / (s * gamma(1 - z));
  }
  z -= 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i++) x += LANCZOS[i] / (z + i + 1);
  const t = z + LANCZOS.length - 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}
export function factorial(n) {
  if (!Number.isFinite(n)) return NaN;
  if (Number.isInteger(n)) {
    if (n < 0) return NaN;
    if (n > 170) return Infinity;
    let out = 1;
    for (let k = 2; k <= n; k++) out *= k;
    return out;
  }
  return gamma(n + 1);
}
// ── What an evaluation may cost ──────────────────────────────────────────────
// The cost of evaluating must not depend on the VALUES written. A 26-character
// answer, `ncr(3000000000,1500000000)`, looped one and a half thousand million
// times; three nested sums ran twenty-seven million terms. So:
//   · a counting function never loops more than COUNT_LOOP_LIMIT times, and
//     stops as soon as its product is no longer finite. Past that many
//     factors the true value is beyond what a number can hold, so the answer
//     is Infinity either way — exact small values (`nCr(10, 3)`) are untouched;
//   · while a marker is checking something a student wrote, every term of
//     every sum and every turn of every counting loop is charged to ONE
//     budget for the whole check (`withEvaluationBudget`). When it is spent,
//     what is left evaluates to NaN — "not a number", which no marker accepts.
// Nothing here looks at the clock: the same input is always marked the same.
const COUNT_LOOP_LIMIT = 10000;
let evaluationBudget = null;               // null: no check in progress, nothing is charged
const spend = units => {
  // A cost is a count: anything else (a negative range would hand budget back) is refused.
  if (!Number.isFinite(units) || units < 0) return false;
  if (evaluationBudget === null) return true;
  evaluationBudget -= units;
  return evaluationBudget >= 0;
};

// A call with several arguments keeps its first one under two names, `arg`
// and `args[0]`. A walk that follows both visits that subtree twice, and its
// own first argument four times: twenty-four nested calls were sixteen million
// visits. Every walk follows `args` when there is one, and `arg` only otherwise.
const childKeys = node => (Array.isArray(node?.args) ? ['l', 'r', 'v'] : ['l', 'r', 'v', 'arg']);

/** How many nodes an expression has; counted once per expression. */
const sizes = new WeakMap();
function sizeOf(node) {
  if (!node || typeof node !== 'object') return 0;
  if (sizes.has(node)) return sizes.get(node);
  let size = 1;
  for (const key of childKeys(node)) size += sizeOf(node[key]);
  if (Array.isArray(node.args)) for (const each of node.args) size += sizeOf(each);
  sizes.set(node, size);
  return size;
}

/**
 * Charge `units` of other deterministic work (exact BigInt arithmetic) to the
 * check's one budget. False once the budget is spent; outside a check, free.
 */
export function chargeEvaluation(units) { return spend(units); }

/** Run `fn` with at most `units` evaluated sum-term nodes and counting-loop turns in total. An enclosing budget is kept. */
export function withEvaluationBudget(units, fn) {
  if (evaluationBudget !== null) return fn();
  evaluationBudget = units;
  try { return fn(); } finally { evaluationBudget = null; }
}

const MULTI_FUNCTIONS = {
  ncr: (n, r) => {
    if (Number.isInteger(n) && Number.isInteger(r)) {
      if (r < 0 || r > n || n < 0) return 0;
      const turns = Math.min(r, n - r);
      if (turns > COUNT_LOOP_LIMIT) return Infinity;
      if (!spend(turns)) return NaN;
      let out = 1;
      for (let k = 1; k <= turns && Number.isFinite(out); k++) out = out * (n - k + 1) / k;
      return Math.round(out);
    }
    return factorial(n) / (factorial(r) * factorial(n - r));
  },
  npr: (n, r) => {
    if (Number.isInteger(n) && Number.isInteger(r)) {
      if (r < 0 || r > n || n < 0) return 0;
      if (r > COUNT_LOOP_LIMIT) return Infinity;
      if (!spend(r)) return NaN;
      let out = 1;
      for (let k = 0; k < r && Number.isFinite(out); k++) out *= (n - k);
      return out;
    }
    return factorial(n) / factorial(n - r);
  }
};
const MULTI_NAMES = ['ncr', 'npr', 'sum'];
const SUM_LIMIT = 10000;

const CONSTANTS = { pi: Math.PI, e: Math.E };

const FUNC_NAMES = [...Object.keys(FUNCTIONS), ...MULTI_NAMES].sort((a, b) => b.length - a.length);
const CONST_NAMES = ['pi', 'theta', 'alpha', 'beta'];
// Names a bounded sum may bind: a single letter (the tokeniser's variables) or
// one of the named constants above.
const BINDABLE_NAME = /^(?:[A-Za-z]|pi|theta|alpha|beta)$/;

const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

/**
 * Commas separate the arguments of nCr(n, r), nPr(n, r) and sum(term, k, a, b),
 * and nothing else — everywhere else a comma is a thousands separator that
 * normalize() removes. Inside those calls it becomes ';' first, so the two
 * meanings never meet.
 */
function protectArguments(s) {
  const re = /\b(ncr|npr|sum)\s*\(/gi;
  let out = '';
  let cursor = 0;
  let m;
  while ((m = re.exec(s))) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let i = open; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') { depth--; if (depth === 0) { close = i; break; } }
    }
    if (close === -1) break;
    let inner = '';
    depth = 0;
    for (let i = open + 1; i < close; i++) {
      const c = s[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      inner += (c === ',' && depth === 0) ? ';' : c;
    }
    out += s.slice(cursor, open + 1) + inner + ')';
    cursor = close + 1;
    re.lastIndex = cursor;
  }
  return out + s.slice(cursor);
}

// ⁿCᵣ / ⁵C₂ with unicode super/subscripts. The whole run of superscripts is
// always consumed, and the "C₂" that makes it a counting form is optional: a
// run that is not one is put back as it was. Requiring the tail outright, as
// /([⁰-⁹]+)\s*([CP])\s*([₀-₉]+)/g did, retried every suffix of a long run of
// "²" that no C follows — quadratic for the same rewrites.
const SUPERSCRIPT_COUNTING = /([⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?:\s*([CP])\s*([₀₁₂₃₄₅₆₇₈₉]+))?/g;
export function rewriteSuperscriptCounting(s) {
  return s.replace(SUPERSCRIPT_COUNTING, (whole, n, f, r) => (f === undefined ? whole
    : `${f === 'C' ? 'ncr' : 'npr'}(${[...n].map(ch => SUPER[ch]).join('')};${[...r].map(ch => SUB[ch]).join('')})`));
}

/** The counting and summation notations NCERT students actually write. */
function rewriteCounting(s) {
  // ⁿCᵣ / ⁵C₂ with unicode super/subscripts
  s = rewriteSuperscriptCounting(s);
  // \binom{n}{r}
  s = s.replace(/\\binom\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, 'ncr($1;$2)');
  // nCr(n, r) / C(n, r) / nPr(n, r) / P(n, r) as function calls. The bare
  // capital letters are only counting when they take exactly two arguments —
  // P(x) stays a product of P and x, as it always was.
  s = s.replace(/\bnCr\s*\(/g, 'ncr(').replace(/\bnPr\s*\(/g, 'npr(');
  s = s.replace(/(^|[^a-zA-Z])C\s*\(\s*([^(),]+?)\s*,\s*([^(),]+?)\s*\)/g, '$1ncr($2;$3)');
  s = s.replace(/(^|[^a-zA-Z])P\s*\(\s*([^(),]+?)\s*,\s*([^(),]+?)\s*\)/g, '$1npr($2;$3)');
  // 5C2 / 5P2 / 10C3 written inline with capital letters
  s = s.replace(/(^|[^a-zA-Z0-9.])(\d+)\s*C\s*(\d+)(?![a-zA-Z0-9.])/g, '$1ncr($2;$3)');
  s = s.replace(/(^|[^a-zA-Z0-9.])(\d+)\s*P\s*(\d+)(?![a-zA-Z0-9.])/g, '$1npr($2;$3)');
  // Σ_{k=1}^{n} term  →  sum(term; k; 1; n)
  s = s.replace(/[Σ∑]\s*_?\s*[{(]?\s*([a-zA-Z])\s*=\s*([^{}()^]+?)\s*[})]?\s*\^\s*[{(]?\s*([^{}()]+?)\s*[})]?\s*(.+)$/, 'sum($4;$1;$2;$3)');
  return protectArguments(s);
}

/** Normalise unicode / friendly maths notation into parseable ASCII. */
export function normalize(raw) {
  if (raw == null) return '';
  // A run of blank characters — spaces, tabs, no-break spaces — is cut to its
  // first one. Nothing in maths notation means more by being spaced wider,
  // and the notation rewrites below are patterns with optional blanks in
  // several places: four hundred spaces after `C(` took one of them thirty-three
  // seconds to give up on.
  let s = String(raw).replace(/\s{2,}/g, run => run[0]);
  s = s.replace(/[−–—]/g, '-')     // −, –, — → -
    .replace(/[×✕✖·⋅]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[［【\[]/g, '(').replace(/[］】\]]/g, ')')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/√/g, 'sqrt');
  s = rewriteCounting(s);
  // A braced exponent, e^{3x - 3} or x^{2}, as it is printed in a question and copied into working: the same power as e^(3x - 3).
  // The tokeniser refused "{" outright, so this only turns a line that was never read into one that is; nothing already read changes.
  for (let i = 0; i < 4 && /\^\s*\{[^{}]*\}/.test(s); i++) s = s.replace(/\^\s*\{([^{}]*)\}/g, '^($1)');
  // Superscript digits are a power: a⁷, x¹², 10⁻³. The counting notations
  // (⁵C₂) were rewritten above, so what is left is an exponent.
  s = s.replace(/⁻([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, d) => `^(-${[...d].map(ch => SUPER[ch]).join('')})`)
    // (a function's power followed by a digit, sin²3x, is (sin 3x)²: the superscript ends the exponent, it is not the digits 23)
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, d, at, whole) => { const n = [...d].map(ch => SUPER[ch]).join(''); return n.length === 1 && !(/^\s*[\d.]/.test(whole.slice(at + d.length)) && FUNCTION_POWER_BASE.test(whole.slice(0, at))) ? `^${n}` : `^(${n})`; })
    .replace(/,/g, '')                             // thousands separators (points use parse pair first)
    .replace(/\$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

// ── The reading of a function's bare argument ───────────────────────────────────────────────────────────────────────
// FUNCTION_ARGUMENT_RULE (26 November 2026). Students write and type `sin2x`, `cos 3x`, `tan2θ`, `ln2x`, `sin^2 x`, `sin²x`, `sin^2 3x`.
//   1. Explicit brackets always win: `cos(2)x` is cos(2)·x, `sin(2x)` is sin(2x).
//   2. (A number, π and one letter, `sin2πx`, is one product too.) A trigonometric, inverse trigonometric, ln or exp name followed (directly or after a space) by a number and ONE variable or
//      Greek letter takes that product as its argument: `cos2x` = cos(2x), `sin 3θ` = sin(3θ), `ln2x` = ln(2x), `exp2x` = exp(2x).
//   3. A power written on the name is the power of the value: `sin^2 x` and `sin²x` = (sin x)², `sin^2 3x` = (sin(3x))².
//   4. The argument stops at the first + or −, at a closing bracket, at * or /, and at another function name:
//      `sin2x cos3x` = sin(2x)·cos(3x), `sin2x+1` = sin(2x)+1.
//   5. A bare number is still a number: `cos2` is cos(2).
//   6. Where the product is followed by a power, a factorial or a further factor that is not a function name (`sin2x^2`, `sin2xy`,
//      `sin2x(x+1)`) there is no one conventional reading, and the argument is read as it always was (one atom: sin(2)·x^2). The same for
//      the inverse function written as a power, `tan^-1 3x`: unchanged.
//   7. `e^2x`, `xe^-3x`, `sqrt2x`, `cbrt2x`, `log2x` (the 2 may be a base), a number and a letter JUXTAPOSED (an explicit * · × means what it says),
//      have two readings that both parse, so the parser keeps the literal one (sqrt(2)·x, log(2)·x, e^2·x) and `ambiguousReadings` lists the
//      others. A typed FINAL ANSWER is accepted when the literal reading or another reading equals the key and no reading is a recorded trap of
//      the question (checker-core.js). A working LINE is judged as written and as the conventional reading (checker.js stepCheckAmbiguity): the same
//      verdict under both stands, true as the conventional reading only is ticked with a comment on how it was read, anything else is a held note.
const CONVENTIONAL_ARGUMENT = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'csc', 'cot', 'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan', 'ln', 'exp']);
const FUNCTION_NAMES_RE = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length).join('|');
const FUNCTION_POWER_BASE = new RegExp(`(?<![A-Za-z])(?:${FUNCTION_NAMES_RE})\\s*$`, 'i');
const FUNCTION_POWER_THEN_SPACE = new RegExp(`((?<![A-Za-z])(?:${FUNCTION_NAMES_RE})\\s*\\^\\s*)(\\d+) +(?=[\\d.])`, 'gi');
const GREEK_OR_LETTER = '(pi|theta|alpha|beta|[A-Za-z])';
const BARE_END = '(?![A-Za-z0-9(^!.])';
const ROOT_FORM = new RegExp(`(?<![A-Za-z])(sqrt|cbrt)\\s*(\\d+(?:\\.\\d+)?)\\s*${GREEK_OR_LETTER}${BARE_END}`, 'gi');
const LOG_FORM = new RegExp(`(?<![A-Za-z])(log)\\s*(\\d+(?:\\.\\d+)?)\\s*${GREEK_OR_LETTER}${BARE_END}`, 'gi');
const E_POWER_FORM = new RegExp(`(?<![A-Za-z]{2})(?<!\\.)e\\s*\\^\\s*(-?)\\s*(\\d+(?:\\.\\d+)?)\\s*${GREEK_OR_LETTER}${BARE_END}`, 'g');

/** The input in the engine's plain notation with its commas kept: a line rewritten under another reading must still say what it said. */
function readable(input) { return normalize(String(input ?? '').replace(/,/g, '\u0001')).replace(/\u0001/g, ','); }

/**
 * A number written as an exponent and then a space and another number (`u^4 2`, `x^2 3`): the reader may have dropped a times sign
 * (u^4 x 2) or the digits may be one exponent (u^42), and the engine's number grouping reads the second. No one reading is the student's,
 * so a line with it is never crossed and never ticked. A function power (`sin^2 3x`) ends its exponent at the space: not this.
 */
export function spacedExponent(input) {
  let s;
  try { s = readable(input); } catch { return false; }
  if (!s || s.length > 400) return false;
  // (the upper limit of a definite integral or a sum, `\int_0^1 12x dx`, ends at the space: not an exponent)
  for (const m of s.matchAll(/\^\s*\(?\s*-?\d+ +(?=[\d.])/g)) if (!FUNCTION_POWER_BASE.test(s.slice(0, m.index)) && !/(?:_\s*\{?[-+\w.()]+\}?\s*|[∫∑∏]\s*[-+\w.()]*)$/.test(s.slice(0, m.index))) return true;
  return false;
}

/** Each juxtaposed two-reading form in the input: { form: 'e^2x', reading: 'e^(2x)', literal: 'e^2 times x' }, in the order written. */
export function ambiguousForms(input) {
  let s;
  try { s = readable(input); } catch { return []; }
  if (!s || s.length > 400) return [];
  const out = [];
  const take = (re, make) => { const r = new RegExp(re.source, re.flags.includes('i') ? 'gi' : 'g'); for (const m of s.matchAll(r)) out.push({ at: m.index, ...make(...m) }); };
  take(ROOT_FORM, (w, f, k, v) => ({ form: w.replace(/\s+/g, ''), reading: `${f}(${k}${v})`, literal: `${f}(${k}) times ${v}` }));
  take(LOG_FORM, (w, f, k, v) => ({ form: w.replace(/\s+/g, ''), reading: `${f}(${k}${v})`, literal: `${f}(${k}) times ${v}` }));
  take(E_POWER_FORM, (w, neg, k, v) => ({ form: w.replace(/\s+/g, '').replace(/^.*?(e\^)/, '$1'), reading: `e^(${neg}${k}${v})`, literal: `e^${neg}${k} times ${v}` }));
  if (spacedExponent(s)) out.push({ at: -1, form: 'a number after an exponent', reading: 'the exponent, then a product', literal: 'one longer exponent' });
  return out.sort((a, b) => a.at - b.at).map(({ at, ...rest }) => rest);
}

/**
 * The other conventional readings of the forms that have two (rule 7): `sqrt2x` as sqrt(2x), `log2x` as log(2x) and as log base 2
 * of x, `e^2x` as e^(2x). Each string is the input rewritten with every such form bracketed (the log base reading separately);
 * empty when the input has none. Never used to judge a line.
 */
export function ambiguousReadings(input) {
  let s;
  try { s = readable(input); } catch { return []; }
  if (!s || s.length > 400) return [];
  const bracketed = s
    .replace(ROOT_FORM, (_, f, k, v) => `${f}(${k}${v})`)
    .replace(LOG_FORM, (_, f, k, v) => `${f}(${k}${v})`)
    .replace(E_POWER_FORM, (_, neg, k, v) => `e^(${neg}${k}${v})`);
  const out = [];
  if (bracketed !== s) out.push(bracketed);
  if (new RegExp(LOG_FORM.source, 'i').test(s)) {
    const base = s
      .replace(ROOT_FORM, (_, f, k, v) => `${f}(${k}${v})`)
      .replace(LOG_FORM, (m, f, k, v) => (Number(k) > 1 && Number.isInteger(Number(k)) ? `(ln(${v})/ln(${k}))` : `log(${k}${v})`))
      .replace(E_POWER_FORM, (_, neg, k, v) => `e^(${neg}${k}${v})`);
    if (base !== s && !out.includes(base)) out.push(base);
  }
  return out;
}

// ── Tokeniser ────────────────────────────────────────────────────────────────

function tokenize(input) {
  // `sin^2 3x`: the space ends the exponent of a function's power (sin^(2) 3x), it does not make the exponent 23.
  const src = normalize(input).replace(FUNCTION_POWER_THEN_SPACE, '$1($2)').replace(/ /g, '');
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      // scientific notation 1.5e3 / 2E-4 — only when followed by a digit or sign+digit
      if ((src[j] === 'e' || src[j] === 'E') && /^[+-]?\d/.test(src.slice(j + 1))) {
        j++;
        if (src[j] === '+' || src[j] === '-') j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      const numStr = src.slice(i, j);
      if ((numStr.match(/\./g) || []).length > 1) throw new Error('Malformed number');
      // The literal as written rides along so exact.js can read it exactly.
      tokens.push({ t: 'num', v: parseFloat(numStr), s: numStr });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      // Consume an alpha run, then greedily peel off function names, constants
      // and single-letter variables.
      let j = i;
      while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
      let run = src.slice(i, j);
      // `log2(x)`, `log10(x)`, `log_2(x)`: a base is part of the function name,
      // not a number multiplying the next factor.
      if (run.toLowerCase() === 'log') {
        const base = /^_?\{?(2|10)\}?(?=\()/.exec(src.slice(j));
        if (base) { tokens.push({ t: 'fn', v: `log${base[1]}` }); i = j + base[0].length; continue; }
      }
      while (run.length) {
        const lower = run.toLowerCase();
        const fn = FUNC_NAMES.find(f => lower.startsWith(f));
        const cn = CONST_NAMES.find(k => lower.startsWith(k));
        if (fn && (run.length === fn.length || true)) {
          // Only treat as a function if a '(' or an atom follows at the very end of the run
          if (run.length === fn.length) {
            tokens.push({ t: 'fn', v: fn.toLowerCase() });
            run = '';
            break;
          }
        }
        if (cn) { tokens.push({ t: 'const', v: cn }); run = run.slice(cn.length); continue; }
        if (fn) { tokens.push({ t: 'fn', v: fn.toLowerCase() }); run = run.slice(fn.length); continue; }
        tokens.push({ t: 'var', v: run[0] });
        run = run.slice(1);
      }
      i = j;
      continue;
    }
    if ('+-*/^()='.includes(c)) {
      if (c === '*' && src[i + 1] === '*') { tokens.push({ t: 'op', v: '^' }); i += 2; continue; }
      tokens.push({ t: c === '(' ? 'lp' : c === ')' ? 'rp' : c === '=' ? 'eq' : 'op', v: c });
      i++;
      continue;
    }
    if (c === '%') { tokens.push({ t: 'pct' }); i++; continue; }
    if (c === '!') { tokens.push({ t: 'fact' }); i++; continue; }
    if (c === ';') { tokens.push({ t: 'sep' }); i++; continue; }
    throw new Error(`Unexpected character "${c}"`);
  }
  return insertImplicitMult(tokens);
}

function insertImplicitMult(tokens) {
  const out = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    if (out.length) {
      const prev = out[out.length - 1];
      const prevEnds = prev.t === 'num' || prev.t === 'var' || prev.t === 'const' || prev.t === 'rp' || prev.t === 'pct' || prev.t === 'fact';
      const curStarts = cur.t === 'num' || cur.t === 'var' || cur.t === 'const' || cur.t === 'lp' || cur.t === 'fn';
      if (prevEnds && curStarts) out.push({ t: 'op', v: '*', implicit: true });
    }
    out.push(cur);
  }
  return out;
}

// ── Parser (precedence climbing → AST) ───────────────────────────────────────

const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 };
const RIGHT = { '^': true };

class Parser {
  constructor(tokens) { this.toks = tokens; this.pos = 0; }
  peek() { return this.toks[this.pos]; }
  next() { return this.toks[this.pos++]; }
  expect(t) {
    const tok = this.next();
    if (!tok || tok.t !== t) throw new Error(`Expected ${t}`);
    return tok;
  }

  parseExpression(minPrec = 0) {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (!tok || tok.t !== 'op' || PREC[tok.v] === undefined || PREC[tok.v] < minPrec) break;
      const op = this.next().v;
      const nextMin = RIGHT[op] ? PREC[op] : PREC[op] + 1;
      const right = this.parseExpression(nextMin);
      left = { t: 'bin', op, l: left, r: right };
    }
    return left;
  }

  parseUnary() {
    const tok = this.peek();
    if (tok && tok.t === 'op' && (tok.v === '-' || tok.v === '+')) {
      this.next();
      const operand = this.parseExpression(3); // binds tighter than * but looser than ^
      return tok.v === '-' ? { t: 'neg', v: operand } : operand;
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let node = this.parseAtom();
    while (this.peek() && (this.peek().t === 'pct' || this.peek().t === 'fact')) {
      const tok = this.next();
      node = tok.t === 'pct'
        ? { t: 'bin', op: '/', l: node, r: { t: 'num', v: 100 } }
        : { t: 'fact', v: node };
    }
    return node;
  }

  parseAtom() {
    const tok = this.next();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.t === 'num') return this.maybePower({ t: 'num', v: tok.v, ...(tok.s !== undefined ? { s: tok.s } : {}) });
    if (tok.t === 'const') return this.maybePower({ t: 'const', v: tok.v });
    if (tok.t === 'var') return this.maybePower({ t: 'var', v: tok.v });
    if (tok.t === 'lp') {
      const inner = this.parseExpression(0);
      this.expect('rp');
      return this.maybePower({ t: 'group', v: inner });
    }
    if (tok.t === 'fn') {
      let arg;
      // sin^2(x), sec²θ, cos^2 x — the power written on the function name is
      // the power of the whole value: (sin x)^2. The exponent is a tight atom
      // (a number or a bracketed expression) so "^-1" still reads as a group.
      if (this.peek() && this.peek().t === 'op' && this.peek().v === '^') {
        this.next();
        const power = this.parseAtom();
        if (this.peek() && this.peek().t === 'op' && this.peek().v === '*' && this.peek().implicit) this.next();
        let bareArg = true;
        if (this.peek() && this.peek().t === 'lp') {
          this.next();
          arg = this.parseExpression(0);
          this.expect('rp');
          bareArg = false;
        } else {
          // (not for sin^-1 2x: the inverse function written as a power is left as it was, FUNCTION_ARGUMENT_RULE 6)
          const inverse = (() => { let pw = power; while (pw && pw.t === 'group') pw = pw.v; return !!pw && ((pw.t === 'num' && pw.v === -1) || (pw.t === 'neg' && pw.v && pw.v.t === 'num' && pw.v.v === 1)); })();
          arg = (inverse ? null : this.conventionalArgument(tok.v)) ?? this.parseUnary();
        }
        // sin^(-1) x, cos^-1 x, tan^{-1} x: in Australian courses the INVERSE function (arcsin), never the reciprocal (1/sin, written cosec)
        { let pw = power; while (pw && pw.t === 'group') pw = pw.v;
          const minusOne = pw && ((pw.t === 'num' && pw.v === -1) || (pw.t === 'neg' && pw.v && pw.v.t === 'num' && pw.v.v === 1));
          // `sin^(-1)1/2` is arcsin(1/2) or arcsin(1)/2: the reading is not decided, so the line is not read
          if (minusOne && bareArg && this.peek() && this.peek().t === 'op' && (this.peek().v === '/' || this.peek().v === '*')) throw new Error('Ambiguous inverse function: write its argument in brackets');
          if (minusOne && (tok.v === 'sin' || tok.v === 'cos' || tok.v === 'tan')) return { t: 'call', fn: `arc${tok.v}`, arg }; }
        return { t: 'bin', op: '^', l: { t: 'call', fn: tok.v, arg }, r: power };
      }
      if (this.peek() && this.peek().t === 'lp') {
        this.next();
        arg = this.parseExpression(0);
        // nCr(n; r) / sum(term; k; a; b) — commas became ';' in normalize()
        if (this.peek() && this.peek().t === 'sep') {
          const args = [arg];
          while (this.peek() && this.peek().t === 'sep') { this.next(); args.push(this.parseExpression(0)); }
          this.expect('rp');
          // `arg` is the first argument under its single-argument name, kept for
          // code that reads it — but not enumerable: it is the same subtree as
          // `args[0]`, and anything that copies, counts or serialises a node by
          // its keys would otherwise take that subtree twice at every level.
          const call = { t: 'call', fn: tok.v, args };
          Object.defineProperty(call, 'arg', { value: arg, enumerable: false, writable: true, configurable: true });
          return this.maybePower(call);
        }
        this.expect('rp');
      } else if (this.peek() && this.peek().t === 'op' && this.peek().v === '*' && this.peek().implicit) {
        // "sqrt2" tokenised as fn * num — consume the implicit * then a tight atom
        this.next();
        arg = this.parseUnary();
        // keep only the tight atom: since parseUnary parses a postfix atom with powers, fine
      } else {
        arg = this.conventionalArgument(tok.v) ?? this.parseUnary();
      }
      return this.maybePower({ t: 'call', fn: tok.v, arg });
    }
    throw new Error(`Unexpected token ${tok.t}`);
  }

  /**
   * The conventional reading of a bare argument (see FUNCTION_ARGUMENT_RULE): a number and ONE variable or Greek letter
   * straight after the function name, `cos2x`, `sin 3θ`, `ln2x`, is that product, cos(2x). Null, and the argument is read
   * as it always was (one atom: cos(2)·x), when the product is followed by a power, a factorial, a percent sign or a
   * further factor that is not a function name (`sin2x^2`, `sin2xy`, `sin2x(x+1)`): those have no one conventional reading.
   */
  conventionalArgument(fn) {
    if (!CONVENTIONAL_ARGUMENT.has(fn)) return null;
    const at = k => this.toks[this.pos + k];
    const num = at(0), times = at(1), letter = at(2);
    if (!num || num.t !== 'num' || !times || times.t !== 'op' || times.v !== '*' || !times.implicit) return null;
    if (!letter || (letter.t !== 'var' && letter.t !== 'const')) return null;
    // `sin2πx`: a number, π and ONE letter are one product, the same as `sin2x`
    let used = 3, arg = { t: 'bin', op: '*', l: { t: 'num', v: num.v, ...(num.s !== undefined ? { s: num.s } : {}) }, r: { t: letter.t, v: letter.v } };
    if (letter.t === 'const' && letter.v === 'pi') {
      const t2 = at(3), l2 = at(4);
      if (t2 && t2.t === 'op' && t2.v === '*' && t2.implicit && l2 && (l2.t === 'var' || l2.t === 'const')) { arg = { t: 'bin', op: '*', l: arg, r: { t: l2.t, v: l2.v } }; used = 5; }
    }
    const after = at(used), afterNext = at(used + 1);
    if (after) {
      if (after.t === 'fact' || after.t === 'pct') return null;
      if (after.t === 'op' && after.v === '^') return null;
      if (after.t === 'op' && after.v === '*' && after.implicit && !(afterNext && afterNext.t === 'fn')) return null;
    }
    this.pos += used;
    return arg;
  }

  /** allow x^2 style exponent directly after an atom (handled by climb too, kept for fn results) */
  maybePower(node) { return node; }
}

export function parse(input) {
  const tokens = tokenize(input);
  if (!tokens.length) throw new Error('Empty expression');
  const eqIdx = tokens.findIndex(t => t.t === 'eq');
  if (eqIdx !== -1) {
    const lhs = new Parser(tokens.slice(0, eqIdx)).parseExpression(0);
    const rhsToks = tokens.slice(eqIdx + 1);
    if (rhsToks.some(t => t.t === 'eq')) throw new Error('Multiple = signs');
    const p2 = new Parser(rhsToks);
    const rhs = p2.parseExpression(0);
    if (p2.pos !== rhsToks.length) throw new Error('Trailing input');
    return { t: 'equation', l: lhs, r: rhs };
  }
  const p = new Parser(tokens);
  const ast = p.parseExpression(0);
  if (p.pos !== tokens.length) throw new Error('Trailing input');
  return ast;
}

// ── Evaluator ────────────────────────────────────────────────────────────────

/**
 * The reduced odd denominator q of a rational exponent p/q (q ≤ 99), or 0 when
 * r is not such a rational. 1/3 → 3, 2/3 → 3, 0.2 → 5; 1/2 and 0.7 → 0.
 */
function oddDenominator(r) {
  for (let q = 1; q < 100; q++) {
    const pq = r * q;
    if (Math.abs(pq - Math.round(pq)) < 1e-9) return q % 2 === 1 ? q : 0;
  }
  return 0;
}

/**
 * Evaluate an AST to a real number.
 *
 * `opts.realOddRoots` reads a negative base under a rational exponent with an
 * odd denominator as the real odd root: (−8)^(1/3) = −2, as cbrt(−8) is. It is
 * off by default, so every value the marker compares is unchanged; only the
 * domain probe in exprEquivalent() turns it on, so that x^(1/3) and cbrt(x)
 * are not judged to have different domains.
 */
export function evaluate(ast, env = {}, opts) {
  switch (ast.t) {
    case 'num': return ast.v;
    case 'const':
      if (Object.hasOwn(CONSTANTS, ast.v)) return CONSTANTS[ast.v];
      if (Object.hasOwn(env, ast.v)) return env[ast.v];
      return NaN;
    case 'var':
      if (Object.hasOwn(env, ast.v)) return env[ast.v];
      if (ast.v === 'e') return Math.E;
      return NaN;
    case 'group': return evaluate(ast.v, env, opts);
    case 'neg': return -evaluate(ast.v, env, opts);
    case 'fact': return factorial(evaluate(ast.v, env, opts));
    case 'call': {
      if (Array.isArray(ast.args)) {
        if (ast.fn === 'sum') {
          // sum(term; k; a; b): the bound variable shadows anything in env
          if (ast.args.length !== 4) return NaN;
          const bound = ast.args[1];
          const name = bound && (bound.t === 'var' || bound.t === 'const') ? bound.v : null;
          // The bound name is a letter or a named constant the tokeniser produced;
          // nothing else (and never an object property name) becomes an env key.
          if (!name || !BINDABLE_NAME.test(name)) return NaN;
          const lo = evaluate(ast.args[2], env, opts), hi = evaluate(ast.args[3], env, opts);
          if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi - lo > SUM_LIMIT) return NaN;
          // One budget for every sum in the check, however they are nested.
          // A term costs what it is: `sum(170! + 170! + …; k; 1; 10000)` is
          // ten thousand terms of a thousand nodes each, not ten thousand units.
          // An upper bound below the lower one is the empty sum: nothing to add, nothing to charge.
          if (hi < lo) return 0;
          if (!spend((hi - lo + 1) * sizeOf(ast.args[0]))) return NaN;
          let total = 0;
          for (let k = lo; k <= hi; k++) {
            const scope = Object.assign(Object.create(null), env);
            scope[name] = k;
            total += evaluate(ast.args[0], scope, opts);
          }
          return total;
        }
        const f = Object.hasOwn(MULTI_FUNCTIONS, ast.fn) ? MULTI_FUNCTIONS[ast.fn] : null;
        if (!f || ast.args.length !== f.length) return NaN;
        return f(...ast.args.map(a => evaluate(a, env, opts)));
      }
      if (Object.hasOwn(MULTI_FUNCTIONS, ast.fn) || ast.fn === 'sum') return NaN;
      const a = evaluate(ast.arg, env, opts);
      const f = Object.hasOwn(FUNCTIONS, ast.fn) ? FUNCTIONS[ast.fn] : null;
      if (!f) return NaN;
      return f(a);
    }
    case 'bin': {
      const l = evaluate(ast.l, env, opts);
      const r = evaluate(ast.r, env, opts);
      switch (ast.op) {
        case '+': return l + r;
        case '-': return l - r;
        case '*': return l * r;
        case '/': return r === 0 ? NaN : l / r;
        case '^': {
          if (l < 0 && !Number.isInteger(r)) {
            const q = opts && opts.realOddRoots && Number.isFinite(r) ? oddDenominator(r) : 0;
            if (!q) return NaN; // stay real
            const mag = Math.pow(-l, r);
            return Math.round(r * q) % 2 === 0 ? mag : -mag;
          }
          return Math.pow(l, r);
        }
      }
      return NaN;
    }
    case 'equation': throw new Error('Cannot evaluate an equation as a value');
    default: return NaN;
  }
}

/** Collect the variable names used in an AST (excluding known constants). */
export function variablesOf(ast, acc = new Set()) {
  if (!ast || typeof ast !== 'object') return acc;
  if (ast.t === 'var') acc.add(ast.v);
  if (ast.t === 'const' && !(ast.v in CONSTANTS)) acc.add(ast.v);
  if (ast.t === 'call' && Array.isArray(ast.args)) {
    if (ast.fn === 'sum' && ast.args.length === 4) {
      // the index of a summation is bound, not free
      const bound = ast.args[1];
      const name = bound && (bound.t === 'var' || bound.t === 'const') ? bound.v : null;
      const inner = variablesOf(ast.args[0], new Set());
      for (const v of inner) if (v !== name) acc.add(v);
      variablesOf(ast.args[2], acc);
      variablesOf(ast.args[3], acc);
      return acc;
    }
    for (const a of ast.args) variablesOf(a, acc);
    return acc;
  }
  for (const key of childKeys(ast)) {
    if (ast[key] && typeof ast[key] === 'object') variablesOf(ast[key], acc);
  }
  return acc;
}

/**
 * Variables that stand in the bounds of a summation. Σ_{k=1}^{n} k only has a
 * value at whole-number n, so an equivalence test has to sample those names
 * over the integers — a real-valued sample would make every evaluation NaN and
 * a true identity like Σ_{k=1}^{n} k = n(n+1)/2 undecidable.
 */
function integerVarsOf(ast, acc = new Set()) {
  if (!ast || typeof ast !== 'object') return acc;
  if (ast.t === 'call' && ast.fn === 'sum' && Array.isArray(ast.args) && ast.args.length === 4) {
    variablesOf(ast.args[2], acc);
    variablesOf(ast.args[3], acc);
  }
  for (const key of childKeys(ast)) {
    if (ast[key] && typeof ast[key] === 'object') integerVarsOf(ast[key], acc);
  }
  if (Array.isArray(ast.args)) for (const a of ast.args) integerVarsOf(a, acc);
  return acc;
}

/** Parse + evaluate a variable-free expression to a number. Throws on failure. */
export function evalNumeric(input, env = {}) {
  const ast = parse(input);
  if (ast.t === 'equation') throw new Error('Expected a value, not an equation');
  const value = evaluate(ast, env);
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    throw new Error('Could not evaluate');
  }
  return value;
}

// ── Equivalence testing ──────────────────────────────────────────────────────

const SAMPLE_SETS = [
  [0.7, 1.3, -0.6, 2.1, -1.7, 0.35, 3.4, -2.3],
  [1.9, -0.9, 0.15, 2.8, -3.1, 1.1, -1.35, 0.55]
];

// ── Domain probing ───────────────────────────────────────────────────────────
//
// Sampling at fixed points cannot see a removable hole: x/x and 1 agree at every
// sample, but only one of them is defined at 0. A final answer is a claim about
// a function, so the marker also asks where the two sides are defined. The
// points that can differ are the ones where a denominator vanishes or a
// log/root argument leaves its domain, so those "guard" subexpressions are
// collected from both sides and their real roots located directly:
//
// · a guard that is a polynomial in the variable (x − 25, x² − 50, 0.001x − 5)
//   has its coefficients recovered exactly, linear and quadratic roots are
//   solved in closed form, and higher degrees are searched inside the Cauchy
//   bound, so a hole is found wherever on the real line it is;
// · any other guard (eˣ − e, cos x, √x − 5.5) is searched finely on [−20, 20]
//   and coarsely, by whole numbers and sign changes, on [−1000, 1000].
//
// Definedness at a located root never depends on how exactly the root was
// located: a guard counts as vanishing there if it changes sign within a
// relative 10⁻⁶ of the point, or if its |value| dips to (numerically) zero
// inside a relative 10⁻³ window. So (x − √2)² and (x − √2), located a few
// ulps apart, are judged to vanish at the same point, and 1/(x − √2)² and
// (x − √2)^(−2) are the same function.
//
// POLICY (owner-delegated default for #231). Each difference is classified:
//
// · ISOLATED — the sides differ only at the point itself, inside their common
//   domain (both are defined on both sides of it): x/x vs 1, (x² − 1)/(x − 1) vs x + 1, (xy)/y vs x, x⁰ vs 1,
//   sec²x − tan²x vs 1. This is the #231 defect class and is refused under
//   `isolatedDomain` (the marker's default for final answers). One leniency:
//   when the hole comes only from a trigonometric (non-polynomial) guard AND
//   the side that is defined there has poles of its own, the two are standard
//   trigonometric identities that differ only at scattered points among
//   singularities — tan 2x vs 2tan x/(1 − tan²x), (1 − cos x)/sin x vs tan(x/2)
//   — and are accepted. A hole from a polynomial guard is always refused, and
//   so is a trigonometric hole in an expression with no poles (sec²x − tan²x
//   vs 1).
// · INTERVAL — one side is undefined on an open interval beside the point
//   (ln x + ln y vs ln xy, ln x² vs 2 ln x, √x·√x vs x, ln x vs ln|x|), or the
//   sides differ only at an ENDPOINT of their natural common domain, where
//   both are undefined just beyond it on the real line, at every scale (x/√x
//   vs √x at 0; sin⁻¹x vs tan⁻¹(x/√(1 − x²)) at ±1, the standard NCERT
//   conversion). An authored domain bound is not such an endpoint. An isolated hole is one inside the
//   common domain, with both sides defined either side of it. NCERT
//   treats these as equal under implied positivity, and marking a correct
//   CBSE answer wrong is worse than the leniency, so they behave as on main
//   (values compared where both are defined) unless the question authors
//   `answer.strictDomain: true`, which the marker passes as `strictDomain`.
//
// `strictDomain` refuses every difference of either kind, with no leniency.
//
// The probe never reads e or π as a variable (e is Euler's number here even
// though the tokenizer spells it as a one-letter name), and it reads a negative
// base under an odd-denominator power as the real odd root, so x^(1/3) and
// cbrt(x) share a domain. Beyond |x| = 20 the whole-number scan also refines
// dips that touch zero (a far tangency such as cos(x/100) + 1 at 100π) and
// ignores exact-zero plateaus from underflow (eˣ for x < −745). Residual
// limitation: a far tangency of a guard that oscillates faster than the
// whole-number grid can resolve, and every root past |x| = 1000, is not seen.

// short local names: this section ships in the install bundle
const fin = Number.isFinite, abs = Math.abs;
const LOG_FNS = new Set(['ln', 'log', 'log10', 'log2']);
const POLE_FNS = { sec: 'cos', cosec: 'sin', csc: 'sin', cot: 'sin' };
const DOMAIN_EVAL = { realOddRoots: true };
const domainEval = (ast, env) => evaluate(ast, env, DOMAIN_EVAL);
/** The sample env as the domain probe reads it: e and π are never variables. */
// eslint-disable-next-line no-unused-vars
const domainEnv = ({ e, pi, ...env }) => env;
/** Do two sampled values differ beyond rounding? */
const apart = (u, v) => abs(u - v) > 1e-6 * Math.max(1, abs(u), abs(v));
/**
 * Running rounding-error bound for one evaluation (the final-answer probe).
 * Returns [value, bound]: the value exactly as `evaluate` computes it, and a
 * first-order bound on the binary64 error it carries, propagated through every
 * operation (a sum carries both errors, a quotient its denominator's relative
 * error, a function the change in its value across its argument's error). A
 * difference of large terms therefore carries their rounding, whichever side of
 * the comparison wrote it, and an answer padded with a huge zero (+ 10²⁰ − 10²⁰)
 * carries a bound that says its value cannot be read (PR #992 review). Odd
 * roots are read as real, as the domain probe reads them: (−x)^(1/3) is −x^(1/3).
 */
const EPS = Number.EPSILON;
function withError(ast, env, memo = new Map()) {
  // A function-free subtree is computed exactly and rounded once, so an expanded
  // polynomial beside a function carries no cancellation noise of its own
  // (sin(x)·(expanded sextic) against sin(x)·(its factors)).
  if (ast.t === 'bin' || ast.t === 'group' || ast.t === 'neg') {
    const q = exactOrUndefined(ast, env, memo);
    if (q === null) return [NaN, NaN];
    if (q !== undefined) { const v = xqNumber(q); if (fin(v)) return [v, abs(v) * EPS]; }
  }
  switch (ast.t) {
    case 'group': return withError(ast.v, env, memo);
    case 'neg': { const [v, e] = withError(ast.v, env, memo); return [-v, e]; }
    case 'num': { const v = ast.v; return [v, Number.isSafeInteger(v) ? 0 : abs(v) * EPS]; }   // a whole literal is exact
    case 'bin': {
      if (ast.op === '^') {
        const [l, el] = withError(ast.l, env, memo);
        const [r, er] = withError(ast.r, env, memo);
        // the power of the children's values (exact where they are), not a fresh float evaluation
        const powAt = (lv, rv) => evaluate({ t: 'bin', op: '^', l: { t: 'num', v: lv }, r: { t: 'num', v: rv } }, env, DOMAIN_EVAL);
        const v = powAt(l, r);
        const shift = (dl, dr) => abs(powAt(l + dl, r + dr) - v);
        const dl = el ? Math.max(shift(el, 0), shift(-el, 0)) : 0, dr = er ? Math.max(shift(0, er), shift(0, -er)) : 0;
        return [v, dl + dr + abs(v) * 2 * EPS];
      }
      const [l, el] = withError(ast.l, env, memo);
      const [r, er] = withError(ast.r, env, memo);
      switch (ast.op) {
        case '+': { const v = l + r; return [v, el + er + abs(v) * EPS]; }
        case '-': { const v = l - r; return [v, el + er + abs(v) * EPS]; }
        case '*': { const v = l * r; return [v, abs(r) * el + abs(l) * er + el * er + abs(v) * EPS]; }
        case '/': {
          if (r === 0) return [NaN, NaN];
          const v = l / r;
          return [v, (el + abs(v) * er) / Math.max(abs(r) - er, 0) + abs(v) * EPS];
        }
        default: { const v = evaluate(ast, env, DOMAIN_EVAL); return [v, abs(v) * EPS]; }
      }
    }
    case 'call': {
      if (Array.isArray(ast.args) || !Object.hasOwn(FUNCTIONS, ast.fn)) { const v = evaluate(ast, env, DOMAIN_EVAL); return [v, abs(v) * 1e-13]; }   // sums, counting: Lanczos-level
      const [a, ea] = withError(ast.arg, env, memo);
      const f = FUNCTIONS[ast.fn];
      // the function of the argument's value (exact where it is), not a fresh float evaluation
      const v = f(a);
      return [v, (ea ? Math.max(abs(f(a + ea) - v), abs(f(a - ea) - v)) : 0) + abs(v) * 2 * EPS];
    }
    // a probe variable is exact by construction; π and e are rounded once
    default: { const v = evaluate(ast, env, DOMAIN_EVAL); return [v, ast.t === 'var' && Object.hasOwn(env, ast.v) ? 0 : abs(v) * EPS]; }
  }
}

// ── Exact probe: polynomial-identity testing in rationals ────────────────────
// An answer built only from + − × ÷, whole powers, abs and decimal literals is
// evaluated EXACTLY (BigInt fractions) at each probe point, the reference too.
// No rounding means nothing an answer writes can hide behind rounding: a padded
// zero, a term that vanishes on half the line (#992 review, round 5) or a
// coefficient one part in 10¹⁵ off are all seen. Past the bounds, or with any
// other function, the float probe below is used instead.
let XQ_BITS = 512n, XQ_POW = 64n;
let xqHitLimit = false;   // set when an exact evaluation passed its bounds
const xqGcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const xqBits = n => BigInt((n < 0n ? -n : n).toString(2).length);
class XqLimit extends Error {}
function xq(n, d = 1n) {
  if (d === 0n) return null;
  if (d < 0n) { n = -n; d = -d; }
  const g = xqGcd(n, d) || 1n; n /= g; d /= g;
  if (xqBits(n) > XQ_BITS || xqBits(d) > XQ_BITS) throw new XqLimit();
  return { n, d };
}
function xqDecimal(text) {
  const m = /^(-?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text));
  if (!m || (m[2] === '' && !m[3])) return undefined;
  const digits = BigInt((m[2] || '0') + (m[3] || '')) * (m[1] ? -1n : 1n);
  const exp = BigInt(m[4] || '0') - BigInt((m[3] || '').length);
  if (exp > 400n || exp < -400n) throw new XqLimit();
  return exp >= 0n ? xq(digits * 10n ** exp) : xq(digits, 10n ** -exp);
}
/** Exact value, null where undefined (÷ 0), undefined where this probe cannot say. */
function exactAt(ast, env, memo = null) {
  if (memo) {
    if (memo.has(ast)) return memo.get(ast);
    const v = exactNode(ast, env, memo);
    memo.set(ast, v);
    return v;
  }
  return exactNode(ast, env, null);
}
function exactNode(ast, env, memo) {
  switch (ast.t) {
    case 'num': return typeof ast.s === 'string' ? xqDecimal(ast.s) : Number.isSafeInteger(ast.v) ? xq(BigInt(ast.v)) : undefined;
    case 'var': case 'const': return Object.hasOwn(env, ast.v) ? xqDecimal(String(env[ast.v])) : undefined;
    case 'group': return exactAt(ast.v, env, memo);
    case 'neg': { const v = exactAt(ast.v, env, memo); return v ? xq(-v.n, v.d) : v; }
    case 'call': {
      if (ast.fn !== 'abs' || Array.isArray(ast.args)) return undefined;
      const v = exactAt(ast.arg, env, memo); return v ? xq(v.n < 0n ? -v.n : v.n, v.d) : v;
    }
    case 'bin': {
      const l = exactAt(ast.l, env, memo); if (l === undefined) return undefined;
      const r = exactAt(ast.r, env, memo); if (r === undefined) return undefined;
      if (l === null || r === null) return null;
      switch (ast.op) {
        case '+': return xq(l.n * r.d + r.n * l.d, l.d * r.d);
        case '-': return xq(l.n * r.d - r.n * l.d, l.d * r.d);
        case '*': return xq(l.n * r.n, l.d * r.d);
        case '/': return r.n === 0n ? null : xq(l.n * r.d, l.d * r.n);
        case '^': {
          if (r.d !== 1n) return undefined;
          const e = r.n < 0n ? -r.n : r.n;
          if (e > XQ_POW || xqBits(l.n) * e > XQ_BITS || xqBits(l.d) * e > XQ_BITS) throw new XqLimit();
          if (r.n < 0n && l.n === 0n) return null;
          const p = xq(l.n ** e, l.d ** e);
          return r.n < 0n ? xq(p.d, p.n) : p;
        }
        default: return undefined;
      }
    }
    default: return undefined;
  }
}
/** A rational as the nearest double, or NaN when it is past what a double holds. */
function xqNumber(q) {
  if (xqBits(q.n) < 1000n && xqBits(q.d) < 1000n) return Number(q.n) / Number(q.d);
  return NaN;
}
function exactOrUndefined(ast, env, memo = null) {
  try { return exactAt(ast, env, memo); } catch (err) { if (err instanceof XqLimit) { xqHitLimit = true; return undefined; } throw err; }
}

/** FNV-1a over both sides as written: the probe points follow from the answer, not from a published table. */
function probeSeed(a, b) {
  const text = `${typeof a === 'string' ? a : JSON.stringify(a)}\u0000${typeof b === 'string' ? b : JSON.stringify(b)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h || 1;
}

/**
 * Do the two sides agree at six further readable points drawn from `seed` (mulberry32),
 * to within evaluation noise? A point where either side is undefined says
 * nothing and is skipped; the domain probe judges definedness.
 */
/** Does a tree write a decimal literal (0.5, 1e-7)? */
function writesDecimal(ast) {
  if (!ast || typeof ast !== 'object') return false;
  if (ast.t === 'num') return typeof ast.s === 'string' ? /[.eE]/.test(ast.s) : !Number.isInteger(ast.v);
  return ['v', 'l', 'r', 'arg'].some(k => writesDecimal(ast[k])) || (Array.isArray(ast.args) && ast.args.some(writesDecimal));
}

/**
 * Compare the two sides at one point: 'ok', 'differ', 'skip' (the reference is
 * undefined or unreadable here), 'undefined' (the answer is undefined where the
 * reference is not) or 'noisy' (only the answer's rounding hides the value).
 */
function comparePoint(astA, astB, env, decimals) {
  const qa = exactOrUndefined(astA, env), qb = exactOrUndefined(astB, env);
  if (qa !== undefined && qb !== undefined) {
    if (qb === null) return 'skip';
    if (qa === null) return 'undefined';
    if (qa.n === qb.n && qa.d === qb.d) return 'ok';
    // A written decimal gets the numeric noise floor (marking-tolerance.md):
    // 0.333333333333333x is x/3 as 0.333333333333 is 1/3. Nothing coarser.
    if (decimals) {
      // the same band as an exact-value demand: max(1e-12, 8 ulps of the value)
      const diff = abs(xqNumber(xq(qa.n * qb.d - qb.n * qa.d, qa.d * qb.d))), v = abs(xqNumber(qb));
      if (diff <= Math.max(1e-12, v * 8 * EPS)) return 'ok';
    }
    return 'differ';
  }
  // One side exact, the other not (a function): the exact side is its true
  // value, rounded once, so an expanded polynomial carries no rounding of its own.
  const [va, ea] = qa === null ? [NaN, NaN] : qa ? [xqNumber(qa), abs(xqNumber(qa)) * EPS] : withError(astA, env);
  const [vb, eb] = qb === null ? [NaN, NaN] : qb ? [xqNumber(qb), abs(xqNumber(qb)) * EPS] : withError(astB, env);
  if (!fin(vb)) return 'skip';
  if (!fin(va)) return 'undefined';
  const size = Math.max(1, abs(va), abs(vb));
  // Only the REFERENCE's rounding widens the band (the second argument: the key,
  // in every marking call); the answer's own rounding never does (#992 review,
  // round 4). A point the reference cannot read says nothing; a point only the
  // ANSWER makes unreadable refuses it, so an answer cannot choose where it is
  // compared (round 5).
  const band = Math.max(1e-9 * size, 64 * eb);
  if (!(64 * eb <= 1e-6 * size)) return 'skip';
  if (!(64 * ea <= band)) return 'noisy';
  return abs(va - vb) > band ? 'differ' : 'ok';
}

function agreesAtProbes(astA, astB, names, integers, domain, positiveOnly, seed, wide = false) {
  let x = seed >>> 0;
  // mulberry32: xorshift32's first draws from nearby seeds bunch together
  const next = () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const decimals = writesDecimal(astA) || writesDecimal(astB);
  let readable = 0, undefinedHere = 0;
  // Up to 24 draws for 6 readable points (8 with a whole-number variable, whose
  // values 1‥8 are each visited in turn, so a term that is zero for n ≤ 4 and
  // not after is always seen).
  const wanted = integers.size ? 8 : 6;
  const offset = seed % 8;
  for (let k = 0; k < 24 && readable < wanted; k++) {
    const env = {};
    for (const [idx, n] of names.entries()) {
      const u = next();
      if (integers.has(n)) { env[n] = 1 + ((k + offset + idx * 3) % 8); continue; }
      env[n] = domain[0] + u * (domain[1] - domain[0]);
      if (positiveOnly) env[n] = abs(env[n]) + 0.3;
      // on a 1/1024 grid: exact in binary64 and short as a decimal, so the
      // exact probe's denominators stay small
      env[n] = Math.round(env[n] * 1024) / 1024;
    }
    const r = comparePoint(astA, astB, env, decimals);
    if (r === 'differ' || r === 'noisy') return false;
    if (r === 'ok') readable++;
    else if (r === 'undefined') undefinedHere++;
  }
  // An answer undefined almost everywhere it could be compared (+ 0·sqrt(tiny −
  // …²), defined only near the published samples) is not shown equal. (An
  // interval difference is the domain policy's to judge, not this probe's: ln x
  // + ln y for ln(xy) is accepted by default.) Where the reference itself is
  // mostly undefined or unreadable, the sampling above decides.
  if ((readable < 3 && undefinedHere >= 3) || undefinedHere > 3 * readable) return false;
  // With no authored domain, the pair is also compared far out (|x| from 1 to
  // 10⁶), exactly or in floats: a term that vanishes on the sampled interval and
  // not beyond it (1000·(x − 4 + |x − 4|)) is seen there (rounds 5 and 6).
  if (wide) {
    for (let k = 0; k < 12; k++) {
      const env = {};
      for (const n of names) {
        if (integers.has(n)) { env[n] = 1 + Math.floor(next() * 8); continue; }
        // one probe per sign at every decade from 10 to 10⁶ (jittered inside it),
        // so the top decades and both signs are always visited (round 8:
        // x + x^8/1e40 shows at 10⁶ only; 1000(x − 4 + |x − 4|) only for x > 4)
        const mag = 10 ** (1 + (k >> 1) + next() * 0.9), sign = positiveOnly || (k & 1) === 0 ? 1 : -1;
        env[n] = sign * Math.round(mag * 1024) / 1024;
      }
      // Far out, floats overflow and lose their argument (e^x, sec x at 10⁵): the
      // float comparison is used only to |x| ≤ 10³, and there only a clear
      // disagreement refuses; the exact comparison runs at every magnitude.
      // Far out the exact bounds are widened (x^30 at 10⁶ is 600 bits). An
      // answer that still passes them where the key does not carries a term the
      // key cannot have (x + x^300/10^900) and is not shown equal (round 7).
      const [b0, p0] = [XQ_BITS, XQ_POW]; XQ_BITS = 32768n; XQ_POW = 512n;
      let pair, answerOverflow = false;
      try {
        xqHitLimit = false; const qb = exactOrUndefined(astB, env); const keyLimited = xqHitLimit;
        xqHitLimit = false; const qa = exactOrUndefined(astA, env); answerOverflow = xqHitLimit && !keyLimited && qb !== undefined;
        pair = qa !== undefined && qb !== undefined;
      } finally { XQ_BITS = b0; XQ_POW = p0; }
      if (answerOverflow) return false;
      if (!pair && names.some(n => abs(env[n]) > 1000)) continue;
      const wideBits = XQ_BITS; XQ_BITS = 32768n; XQ_POW = 512n;
      let r;
      try { r = comparePoint(astA, astB, env, decimals); } finally { XQ_BITS = wideBits; XQ_POW = p0; }
      if (r === 'differ' || (pair && r === 'noisy')) return false;
    }
  }
  return true;
}

// Guard kinds, one letter each because they ship in the install bundle:
// 'z' must be nonzero (a denominator, a tan/sec/cosec/cot pole), 'p' must be
// positive (a log argument), 'n' must be nonnegative (a square-root argument),
// 'b' is a power's base (0 to a non-positive power is undefined).

/** Subexpressions whose zeros (or sign) bound where an expression is defined. */
function guardsOf(ast, acc = []) {
  if (!ast || typeof ast !== 'object') return acc;
  if (ast.t === 'bin' && ast.op === '/') acc.push({ k: 'z', g: ast.r });
  if (ast.t === 'bin' && ast.op === '^') acc.push({ k: 'b', g: ast.l, e: ast.r });
  if (ast.t === 'call' && !Array.isArray(ast.args)) {
    if (LOG_FNS.has(ast.fn)) acc.push({ k: 'p', g: ast.arg });
    if (ast.fn === 'sqrt') acc.push({ k: 'n', g: ast.arg });
    const pole = ast.fn === 'tan' ? 'cos' : POLE_FNS[ast.fn];
    if (pole) acc.push({ k: 'z', g: { t: 'call', fn: pole, arg: ast.arg } });
  }
  if (Array.isArray(ast.args)) { if (ast.fn !== 'sum') for (const a of ast.args) guardsOf(a, acc); return acc; }
  for (const key of childKeys(ast)) if (ast[key] && typeof ast[key] === 'object') guardsOf(ast[key], acc);
  return acc;
}

/** A stable text for a guard, so two guard sets can be compared structurally. */
const guardKey = ({ k, g, e }) => k + JSON.stringify([g, e]);

/** x ↦ ast evaluated with `name` = x and the other variables from env (one reused env object). */
function along(ast, env, name) {
  const scratch = { ...env };
  return x => { scratch[name] = x; return domainEval(ast, scratch); };
}

/**
 * Does g vanish at p, allowing for p being a few ulps off the true root? It
 * does if it changes sign within a relative 10⁻⁶ of p, or if |g| dips to
 * (numerically) zero inside a relative 10⁻³ window — a double root such as
 * (x − √2)² touches zero without crossing, and its smallest value at a
 * slightly-off p is ~10⁻¹⁶ while a simple root's is ~10⁻⁸; neither is
 * compared to a fixed tolerance.
 */
function vanishesNear(at, p) {
  const g0 = at(p), s = Math.max(1, abs(p));
  if (g0 === 0) return true;
  if (!fin(g0)) return false;
  const sl = at(p - 1e-6 * s), sr = at(p + 1e-6 * s);
  if (fin(sl) && fin(sr) && (Math.sign(sl) !== Math.sign(g0) || Math.sign(sr) !== Math.sign(g0))) return true;
  let a = p - 1e-3 * s, b = p + 1e-3 * s;
  const m = Math.max(abs(at(a)), abs(at(b)));
  if (!(abs(g0) <= 1e-3 * m)) return false;       // no dip at p (or an edge is undefined)
  return abs(at(ternaryMin(at, a, b))) <= 1e-7 * m;
}

/** Where |f| is smallest on [a, b], by ternary search. */
function ternaryMin(f, a, b) {
  for (let k = 0; k < 80; k++) {
    const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
    if (abs(f(m1)) < abs(f(m2))) b = m2; else a = m1;
  }
  return (a + b) / 2;
}

/**
 * Is a side defined at the located root p of some guard? Decided from its
 * guards (a vanishing denominator or log argument, 0 to a non-positive power)
 * rather than by evaluating at p, because p carries the root-finder's error.
 */
function sideDefinedAt(ast, guards, env, name, p) {
  let near = false;
  for (const { k, g, e } of guards) {
    const at = along(g, env, name);
    if (vanishesNear(at, p)) {
      near = true;
      if (k === 'z' || k === 'p' || (k === 'b' && !(along(e, env, name)(p) > 0))) return false;
      continue;                                       // √0 and 0^(1/3) are fine
    }
    const v = at(p);
    if (!fin(v) || (k === 'p' && v <= 0) || (k === 'n' && v < 0)) return false;
  }
  const self = along(ast, env, name);
  if (fin(self(p))) return true;
  // just off a root where the side is defined (√ of −10⁻¹⁷): judge by the
  // immediate neighbourhood instead
  const es = 1e-6 * Math.max(1, abs(p));
  return near && (fin(self(p - es)) || fin(self(p + es)));
}

/**
 * If x ↦ g(x) is a polynomial of degree ≤ 6, its coefficients [c0, c1, …]
 * (trailing zeros trimmed); otherwise null. Newton's divided differences
 * through x = 0‥6, expanded to powers of x and confirmed at off-grid points,
 * so √x, eˣ and 1/x are rejected.
 */
function polynomialOf(at) {
  const d = [];
  for (let i = 0; i < 7; i++) { d.push(at(i)); if (!fin(d[i])) return null; }
  for (let k = 1; k < 7; k++) for (let i = 6; i >= k; i--) d[i] = (d[i] - d[i - 1]) / k;
  // p(x) = d0 + x(d1 + (x − 1)(d2 + …)), expanded from the innermost term out
  let c = [d[6]];
  for (let k = 5; k >= 0; k--) {
    const next = [0, ...c];
    for (let j = 0; j < c.length; j++) next[j] -= k * c[j];
    next[0] += d[k];
    c = next;
  }
  const scale = Math.max(1, ...c.map(Math.abs));
  c = c.map(v => abs(v - Math.round(v)) < 1e-9 * scale ? Math.round(v) : abs(v) < 1e-10 * scale ? 0 : v);
  for (const x of [-1.37, 0.43, 2.71, -7.9, 11.3]) {
    const v = at(x), p = c.reduce((s, ck, k) => s + ck * x ** k, 0);
    if (!(abs(v - p) <= 1e-7 * Math.max(1, abs(v), abs(p)))) return null;
  }
  while (c.length > 1 && !c[c.length - 1]) c.pop();
  return c;
}

/**
 * Real roots of `at` on [lo, hi] by a grid of N steps: exact zeros, bisected
 * sign changes and (with no `skip`) tangencies and zeros at whole numbers and
 * halves. Passing `skip`, an interval already searched finely, makes it the
 * coarse far scan, which stops after 16 roots: it exists to catch an isolated
 * far hole, and a periodic guard is already represented on the fine grid.
 */
function gridRoots(at, lo, hi, N, skip) {
  const roots = [], xs = [], ys = [], cap = skip ? 16 : Infinity;
  const h = (hi - lo) / N;
  for (let i = 0; i <= N; i++) { const x = lo + (i / N) * (hi - lo); xs.push(x); ys.push(at(x)); }
  // An exact zero with an exact zero beside it is a plateau, not a root: e^x
  // underflows to 0 for x < −745, which is not where ln(e^x) is undefined.
  const zeroAt = x => at(x) === 0 && at(x - h) !== 0 && at(x + h) !== 0;
  // whole numbers and halves are where authored questions put their holes
  if (!skip && hi - lo <= 200) for (let k = Math.ceil(lo * 2); k <= hi * 2; k++) if (zeroAt(k / 2)) roots.push(k / 2);
  for (let i = 0; i < N && roots.length < cap; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    if (!fin(y0) || !fin(y1) || (skip && xs[i] >= skip[0] && xs[i + 1] <= skip[1])) continue;
    if (y0 === 0) { if (ys[i - 1] !== 0 && y1 !== 0) roots.push(xs[i]); continue; }
    // far scan: a slowly varying guard that only touches zero between two
    // grid points (cos(x/100) + 1 at x = 100π) shows as a dip whose parabola
    // through the three samples bottoms out at zero; refine it and keep it
    // only if |g| really vanishes there, relative to its neighbours
    if (skip && i > 0 && fin(ys[i - 1]) && Math.sign(ys[i - 1]) === Math.sign(y0) && Math.sign(y1) === Math.sign(y0) &&
        abs(y0) <= abs(ys[i - 1]) && abs(y0) <= abs(y1)) {
      const c2 = (ys[i - 1] + y1 - 2 * y0) / 2, c1 = (y1 - ys[i - 1]) / 2, top = Math.max(abs(ys[i - 1]), abs(y1));
      if (c2 > 0 === y0 > 0 && abs(y0 - c1 * c1 / (4 * c2)) <= 1e-3 * top) {
        const m = ternaryMin(at, xs[i - 1], xs[i + 1]);
        if (abs(at(m)) <= 1e-7 * top) { roots.push(m); continue; }
      }
    }
    const crosses = Math.sign(y0) !== Math.sign(y1) && y1 !== 0;
    if (crosses) {
      let a = xs[i], b = xs[i + 1];
      for (let k = 0; k < 64; k++) { const m = (a + b) / 2; if (Math.sign(at(m)) === Math.sign(y0)) a = m; else b = m; }
      roots.push((a + b) / 2);
    }
    // a double root (x² in a denominator) touches zero without crossing; a
    // dip beside a sign change is that simple root, already bisected
    if (!skip && i > 0 && !crosses && !(Math.sign(ys[i - 1]) !== Math.sign(y0)) &&
        abs(y0) < abs(ys[i - 1]) && abs(y0) <= abs(y1)) {
      const m = ternaryMin(at, xs[i - 1], xs[i + 1]);
      if (abs(at(m)) <= 1e-7) roots.push(m);
    }
  }
  if (ys[N] === 0 && ys[N - 1] !== 0) roots.push(xs[N]);
  return roots;
}

/**
 * Real roots of g as a function of `name` (other variables fixed by env),
 * within [lo, hi] — which is ±∞ when no domain was authored.
 */
function rootsOf(g, name, env, lo, hi) {
  const at = along(g, env, name);
  const coef = polynomialOf(at);
  if (coef) {
    const d = coef.length - 1;
    if (d === 0) return [];
    if (d === 1) return [-coef[0] / coef[1]].filter(x => x >= lo && x <= hi);
    // every real root lies within the Cauchy bound
    const B = 1 + Math.max(...coef.slice(0, -1).map(c => abs(c / coef[d])));
    const a = Math.max(lo, -B), b = Math.min(hi, B);
    return b > a ? gridRoots(at, a, b, Math.min(4000, Math.max(800, Math.ceil((b - a) / 0.05)))) : [];
  }
  const roots = [];
  const na = Math.max(lo, -20), nb = Math.min(hi, 20);
  if (nb > na) roots.push(...gridRoots(at, na, nb, 800));
  const fa = Math.ceil(Math.max(lo, -1000)), fb = Math.floor(Math.min(hi, 1000));
  if (fb > fa && (fa < na || fb > nb)) roots.push(...gridRoots(at, fa, fb, fb - fa, nb > na ? [na, nb] : [NaN]));
  return roots;
}

/**
 * Do a and b differ in definedness in a way the policy refuses (see Domain
 * probing)? `range` bounds where to look (the whole real line when none is
 * authored), so an authored domain that excludes a hole accepts the
 * cancelled form.
 */
function domainDiffers(astA, astB, names, integers, baseEnvs, range, positiveOnly, strict) {
  const guardsA = guardsOf(astA), guardsB = guardsOf(astB);
  const keysA = new Set(guardsA.map(guardKey)), keysB = new Set(guardsB.map(guardKey));
  // Pre-filter: the same guards on both sides restrict both sides alike.
  if (keysA.size === keysB.size && [...keysA].every(k => keysB.has(k))) return false;
  const unique = [...new Map([...guardsA, ...guardsB].map(gd => [guardKey(gd), gd])).values()];
  const lo = positiveOnly ? Math.max(range[0], 1e-6) : range[0], hi = range[1];
  if (!(hi > lo)) return false;

  for (const env of baseEnvs) {
    for (const name of names) {
      if (integers.has(name)) continue;
      const memo = new Map();
      const once = (key, f) => (memo.has(key) ? memo : memo.set(key, f())).get(key);
      const isPoly = gd => once(gd, () => polynomialOf(along(gd.g, env, name)) !== null);
      const fA = along(astA, env, name), fB = along(astB, env, name);
      const points = unique.flatMap(gd => rootsOf(gd.g, name, env, lo, hi)).sort((x, y) => x - y)
        .filter((p, i, all) => i === 0 || abs(p - all[i - 1]) > 1e-9 * Math.max(1, abs(p)));
      for (const p of points) {
        const delta = Math.max(1e-4, abs(p) * 1e-6);
        // interval: the sides disagree beside the point
        if ([p - delta, p + delta].some(x => x >= lo && x <= hi && fin(fA(x)) !== fin(fB(x)))) {
          if (strict) return true;
          continue;
        }
        const a0 = sideDefinedAt(astA, guardsA, env, name, p);
        if (a0 === sideDefinedAt(astB, guardsB, env, name, p)) continue;
        if (strict) return true;
        // An endpoint of the natural domain (as at 0 for x/√x vs √x, or ±1 for
        // sin⁻¹x vs tan⁻¹(x/√(1−x²))) is an interval difference. It is judged
        // on the real line, not the authored range, so a hole at an authored
        // bound stays a hole; and only if both sides are undefined beyond p at
        // every scale down to 10⁻¹² — a hole at x = 10⁻⁷ beside √x's boundary
        // at 0 is defined on both sides once the probe is close enough.
        const s = Math.max(1, abs(p));
        if ([-1, 1].some(dir => [1e-4, 1e-6, 1e-8, 1e-10, 1e-12].every(d => !fin(fA(p + dir * d * s)) && !fin(fB(p + dir * d * s))))) continue;
        // isolated: exactly one side has a hole inside the common domain
        const [holeGuards, fullAst, fullGuards] = a0 ? [guardsB, astA, guardsA] : [guardsA, astB, guardsB];
        const causes = holeGuards.filter(gd => vanishesNear(along(gd.g, env, name), p));
        const trigonometric = causes.length > 0 && !causes.some(isPoly);
        // does the defined side have poles of its own (a non-polynomial
        // denominator vanishing where that side is undefined)?
        const ownPoles = trigonometric && once(fullAst, () => fullGuards.some(gd => gd.k === 'z' && !isPoly(gd) &&
          rootsOf(gd.g, name, env, lo, hi).some(r => !sideDefinedAt(fullAst, fullGuards, env, name, r))));
        if (!ownPoles) return true;
      }
    }
  }
  return false;
}

const EQUIV_CACHE = new Map();

/**
 * Are two expressions equivalent as functions of their variables?
 * Samples both over shared variable assignments and compares.
 *
 * Final answers add a domain comparison (see Domain probing above):
 * `isolatedDomain` refuses an isolated removable-point difference (the #231
 * class: x/x vs 1), and `strictDomain` refuses every definedness difference,
 * interval ones included. Leave both off for a line of working compared with
 * the expression the working started from: cancelling a common factor is a
 * valid step, and the line after it is meant to lose the hole.
 */
export function exprEquivalent(a, b, opts = {}) {
  // final-answer verdicts are cached per (answer, key): the domain probe is the costly part
  if (!(opts.strictDomain || opts.isolatedDomain) || typeof a + typeof b !== 'stringstring') return exprEquivalentUncached(a, b, opts);
  const key = JSON.stringify([a, b, opts]);
  if (!EQUIV_CACHE.has(key)) {
    if (EQUIV_CACHE.size > 2000) EQUIV_CACHE.clear();
    EQUIV_CACHE.set(key, exprEquivalentUncached(a, b, opts));
  }
  return EQUIV_CACHE.get(key);
}

/** The most distinct letters two expressions may hold between them and still be compared. */
export const EQUIVALENCE_LETTERS = 8;

function exprEquivalentUncached(a, b, opts) {
  let astA, astB;
  try { astA = typeof a === 'string' ? parse(a) : a; astB = typeof b === 'string' ? parse(b) : b; }
  catch { return false; }
  if (astA.t === 'equation' || astB.t === 'equation') return false;

  const finalAnswer = Boolean(opts.strictDomain || opts.isolatedDomain);
  const vars = new Set([...variablesOf(astA), ...variablesOf(astB)]);
  // e is Euler's number, never a sampled variable: sampling it made ln(eˣ)
  // vs x (and even ln(e⁵) vs 5) disagree, a false negative on a correct answer
  vars.delete('e');
  // Two expressions are compared over the letters of both, and the domain
  // probe is paid once for each. No answer on any syllabus is written in more
  // than a handful of letters; one written in more than EQUIVALENCE_LETTERS
  // is not the same expression as the key, and is not sampled to find out.
  if (vars.size > EQUIVALENCE_LETTERS) return false;
  const names = [...vars];
  const integers = new Set([...integerVarsOf(astA), ...integerVarsOf(astB)]);
  const domain = opts.domain || [-3.5, 3.5];
  const needed = opts.samples || 8;
  let matches = 0, valid = 0;
  const envs = [];

  for (const base of SAMPLE_SETS) {
    for (let s = 0; s < base.length && valid < needed; s++) {
      const env = {};
      names.forEach((n, idx) => {
        const raw = base[(s + idx * 3) % base.length];
        if (integers.has(n)) { env[n] = 1 + Math.floor(((raw + 3.5) / 7) * 8); return; }   // 1‥8
        env[n] = domain[0] + ((raw + 3.5) / 7) * (domain[1] - domain[0]);
        if (opts.positiveOnly) env[n] = abs(env[n]) + 0.3;
      });
      const va = evaluate(astA, env);
      const vb = evaluate(astB, env);
      let domainValid = false;
      if (finalAnswer) {
        // definedness is judged with e as Euler's number and odd roots real
        const denv = domainEnv(env);
        const da = domainEval(astA, denv), db = domainEval(astB, denv);
        if (opts.strictDomain && fin(da) !== fin(db)) return false;
        // where an odd root makes both sides real, they must also agree there:
        // (x²)^(1/6) is |x|^(1/3), not x^(1/3)
        if (fin(da) && fin(db)) {
          if (apart(da, db)) return false;
          domainValid = true;
        }
        envs.push(denv);
      }
      // (−x)^(1/3) and −x^(1/3) are only both real under the odd-root reading
      if (!fin(va) || !fin(vb)) { if (domainValid) { valid++; matches++; } continue; }
      valid++;
      if (apart(va, vb)) return false;
      matches++;
    }
  }
  if (!(valid >= Math.min(3, needed) && matches === valid)) return false;
  // A final answer is also checked at points the student cannot know in
  // advance, and there to within rounding noise only. The fixed samples above
  // are published in this file, so a polynomial that vanishes at all of them
  // (x² + (x − 0.7)(x − 1.3)…(x + 2.3)) agreed with x² there, and the 1e-6 band
  // forgave a coefficient written one part in ten million off (x² + 0.0000001x).
  // Both were marked right for x² (SymPy differential oracle, 2026-11-18).
  if (finalAnswer && !agreesAtProbes(astA, astB, names, integers, domain, opts.positiveOnly, probeSeed(a, b), !opts.domain)) return false;
  if (finalAnswer) {
    // Without an authored domain, look along the whole real line: a hole at
    // x = 25 is as real as one at x = 1.
    const range = opts.domain || [-Infinity, Infinity];
    // the probe never searches over e or π
    const domainNames = names.filter(n => n !== 'e' && n !== 'pi');
    // one base point is enough for one variable; two cover the others' values
    const bases = envs.slice(0, domainNames.length > 1 ? 2 : 1);
    if (domainDiffers(astA, astB, domainNames, integers, bases, range, opts.positiveOnly, Boolean(opts.strictDomain))) return false;
  }
  return true;
}

/**
 * Compare two numbers with sensible tolerance.
 *
 * An authored `tol` always wins — that is how a question says its answer is
 * measured or rounded. With no authored tolerance the default depends on the
 * target: a whole number is an exact answer (12 m² is 120000 cm², not 120012),
 * so it is compared to within floating-point noise only, while a target that
 * is not a whole number is the result of a real calculation and keeps the
 * relative 1e-4 band that forgives a student's rounding. The exact band is
 * capped well below a half so no other whole number can ever fall inside it.
 *
 * A relative band grows with the target, so on its own it let 98770 pass for
 * 98765.4 and ₹1234.6 pass for ₹1234.5. The band is therefore also capped in
 * absolute terms: a target written to one or two decimal places is exact to
 * half a unit of its last place, and any longer decimal (π, √2, 1/3) is never
 * forgiven more than rounding to one decimal place.
 */
/** The same equation with every inverse trig value read in degrees: arcsin(0.446) is 26.49°, not 0.4623 rad. */
function inverseTrigInDegrees(node) {
  if (!node || typeof node !== 'object') return node;
  const out = Array.isArray(node) ? node.slice() : { ...node };
  for (const key of Object.keys(out)) if (out[key] && typeof out[key] === 'object') out[key] = inverseTrigInDegrees(out[key]);
  if (out.t === 'call' && ['arcsin', 'arccos', 'arctan'].includes(out.fn)) return { t: 'bin', op: '*', l: out, r: { t: 'bin', op: '/', l: { t: 'num', v: 180 }, r: { t: 'num', v: Math.PI } } };
  return out;
}
/** The same equation with the argument of every direct trig function read in degrees: `sin B` at B = 106 is sin 106°, the unit the question works in. */
export function directTrigInDegrees(node) {
  if (!node || typeof node !== 'object') return node;
  const out = Array.isArray(node) ? node.slice() : { ...node };
  for (const key of Object.keys(out)) if (out[key] && typeof out[key] === 'object') out[key] = directTrigInDegrees(out[key]);
  if (out.t === 'call' && ['sin', 'cos', 'tan', 'sec', 'csc', 'cosec', 'cot'].includes(out.fn) && out.arg) return { ...out, arg: { t: 'bin', op: '*', l: out.arg, r: { t: 'bin', op: '/', l: { t: 'const', v: 'pi' }, r: { t: 'num', v: 180 } } } };
  return out;
}
export function containsInverseTrig(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.t === 'call' && ['arcsin', 'arccos', 'arctan'].includes(node.fn)) return true;
  return Object.values(node).some(v => v && typeof v === 'object' && containsInverseTrig(v));
}

/**
 * Does the equation `ast` hold at `sol`, read the way a student may mean it? Two things the engine's one strict reading gets wrong:
 *   · a root the question states ROUNDED (`k ≈ 0.036`, answer tolerance `tol`) is not the exact root, so putting it into a line the exact root
 *     satisfies leaves a small difference (e^(-19·0.036) = 0.5046, not 0.5): the line holds when the difference of its sides is zero somewhere
 *     within `tol` of `sol`, which the exact root is;
 *   · an inverse trig value is an angle: `B = sin⁻¹(0.446)` is 26.49 when the page works in degrees and 0.4623 when it works in radians, and a line
 *     true in either unit is not false.
 * False when neither is provable.
 */
export function equationHoldsNear(ast, variable, sol, tol, { degrees = false } = {}) {
  if (!ast || ast.t !== 'equation' || !Number.isFinite(sol)) return false;
  const readings = containsInverseTrig(ast) ? [ast, inverseTrigInDegrees(ast)] : [ast];
  // The question works in degrees (its answer is an angle in °): the line `sin B = 0.96` is read with B = 106 as 106°, as well as in radians.
  if (degrees === true) readings.push(directTrigInDegrees(ast));
  for (const reading of readings) {
    const diff = x => {
      try {
        const L = evaluate(reading.l, { [variable]: x }), R = evaluate(reading.r, { [variable]: x });
        return Number.isFinite(L) && Number.isFinite(R) ? { d: L - R, scale: Math.max(1e-6, Math.abs(L), Math.abs(R)) } : null;
      } catch { return null; }
    };
    const at = diff(sol);
    if (reading !== ast && at && Math.abs(at.d) <= 1e-6 * at.scale) return true;
    if (!(tol > 0)) continue;
    const N = 24;
    let prev = null, prevX = null;
    for (let i = 0; i <= N; i++) {
      const x = sol - tol + (2 * tol * i) / N, cur = diff(x);
      if (!cur) { prev = null; continue; }
      if (Math.abs(cur.d) <= 1e-9 * cur.scale) return true;
      if (prev && prev.d * cur.d < 0) {
        let lo = prevX, hi = x, flo = prev.d;
        for (let k = 0; k < 60; k++) {
          const mid = (lo + hi) / 2, m = diff(mid);
          if (!m) return false;
          if (flo * m.d <= 0) hi = mid; else { lo = mid; flo = m.d; }
        }
        const e = diff((lo + hi) / 2);
        if (e && Math.abs(e.d) <= 1e-6 * e.scale) return true;   // a crossing, not a pole
      }
      prev = cur; prevX = x;
    }
  }
  return false;
}

export function numsClose(a, b, tol) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (tol != null) return Math.abs(a - b) <= tol;
  // A rounded decimal is right only when it is the target rounded to the
  // places it was written to: 141.43 is not 100√2 to two places (141.42),
  // though it sits inside the relative band (#518).
  // The places of an evaluated exact form (17496√2) cap at twelve, and half a
  // unit of the twelfth place is below binary64 noise once |b| passes ~2000,
  // so the band never falls under four units of b's last binary place.
  const band = Number.isInteger(b) ? numericBand(b)
    : Math.min(numericBand(b), Math.max(0.5 * 10 ** -decimalPlaces(a) * (1 + 1e-9), Math.abs(b) * 4 * Number.EPSILON));
  return Math.abs(a - b) <= band;
}

/** The default band numsClose allows around a target b. */
export function numericBand(b) {
  // A whole-number target is exact: its band only absorbs floating-point
  // noise — 1e-9 near zero, two units of the last binary place at any size
  // (#680: a |b|·1e-9 band, capped at 0.25, accepted 21149700.019 for a key of
  // 21149700 and 3840000000000.2 for 3840000000000).
  return Number.isInteger(b)
    ? Math.max(1e-9, Math.abs(b) * 2 * Number.EPSILON)
    : Math.min(decimalCap(b), relativeBand(b));
}

/**
 * The relative band a non-integer value gets: 1e-4 of its size, with a 1e-9
 * floor that only absorbs floating-point noise around zero (a 1e-6 floor
 * forgave 0 for a target of 3e-7).
 */
export function relativeBand(b) {
  return Math.max(1e-9, Math.abs(b) * 1e-4);
}

// The decimal places a value is written to: the fewest (up to 12) that
// reproduce it to floating-point noise, so a computed 1357.9500000000003 is
// two places, not sixteen. Infinity for anything longer (π, √2, 1/3).
function decimalPlaces(b) {
  for (let p = 0; p <= 12; p++) if (Math.abs(b - Number(b.toFixed(p))) <= Math.abs(b) * 4 * Number.EPSILON + 1e-12) return p;
  return Infinity;
}

// Half a unit of the last decimal place for a target authored to one or two
// places; 0.05 (one-place rounding) for every longer or non-terminating value.
function decimalCap(b) {
  const places = decimalPlaces(b);
  return places <= 2 ? 0.5 * 10 ** -places : 0.05;
}
