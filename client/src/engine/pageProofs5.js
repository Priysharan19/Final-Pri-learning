// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Pri Learning · the fifth page-proof pass: inequalities, evaluated lines (rounding, degrees) and named formulas
// (1 December 2026, Prithagoras edition; owner rule: nothing "not checked" on a correct page, never a wrong line ticked, a TRUE line never crossed)
//
// Three kinds of line were left "not checked" (owner-actions/real-photo-e2e-2026-12-01.md, defect classes A, B, C):
//
//   A  inequalities       `3x - 5x < 1 + 7`, `-2x < 8`, `x > -4`, `(x - 2)(x - 3) < 0`, `2 < x < 3`, `x < 2 or x > 3`, `Roots: x = 2 and x = 3`.
//                         A line is ticked when its set of solutions is EXACTLY the set of the inequality above (or the question's own), found by
//                         computing: the critical points (real roots of every pair's difference, poles, kinks of an absolute value), and the truth of
//                         the statement at each critical point and between them. The reason says what was done (the sign reversed on dividing by a
//                         negative, terms moved, a quadratic below zero between its roots). A line that is a rewrite of the one above and has a
//                         different set (and does not contain the line above's set, as a weaker consequence does) is crossed, with a point that
//                         satisfies one and not the other. Anything else, a case split, a consequence, a prose line, is a note.
//   B  evaluated lines    `sin B = 0.5146`, `B = 28.8°`, `= (64 + 169 - 400)/224`, `c^2 = 64 + 169 - 2(8)(13)cos 60°`: a chain of values with no letter
//                         in it (or letters the question's triangle fixes). Each hop from one side to the next is computed. The unit of an angle is
//                         fixed by a degree sign or by the prompt (degrees only, or radians only); nothing is guessed.
//   C  named formulas     the standard statements of the sum of a series, compound interest, the cosine and sine rules and a conditional probability,
//                         recognised by computing the two sides against the standard form (never by a keyword).
//
// Rounding is respected. A written number that is the earlier value correctly rounded to the places it shows (half a unit of its last place) is TRUE;
// between half and one unit it could be truncation, so it stays a note; beyond one unit it is wrong. A decimal constant in the line (3.14, 1.02) that makes
// the two values differ by under 0.3 percent is a rounded input, not a slip: a note. A line that holds a division followed by an implied product (`24/2 (...)`),
// two numbers run together, or an expression the engine reads two ways is never crossed.
//
// A tick says that the line is true as a statement about these numbers. A cross is told only when the line is a rewrite (a continuation `= ...`, the same
// label again, or the next inequality) of a line the engine has computed, and only on the displayed page: no mark reads it.
// Only an Australian Years 11-12 question reaches this pass. Nothing here reads the answer, the worked solution, the hints or the traps. Pure, deterministic.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { evaluate, variablesOf, normalize, parse, ambiguousForms } from './expr.js';
import { clean, lead, fitPoly } from './pageProofs.js';
import { australianQuestion, angleModeOf, triangleWorld } from './pageProofs3.js';
import { joinGroupedNumbers } from './groupedNumber.js';

export const CLASS5 = Object.freeze({ step: 'inequality-step', boundary: 'inequality-boundary', evaluated: 'evaluation-checked', formula: 'formula-stated' });

const MAXC = 160;
const FMT = v => String(Number(Number(v).toPrecision(10)));
const FMT6 = v => String(Number(Number(v).toPrecision(6)));
const show = v => FMT(v).replace(/^-/, '-');
const close = (a, b, tol = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const FN_WORDS = /\b(?:sqrt|pi|sin|cos|tan|sec|cosec|csc|cot|ln|log|exp|abs|arcsin|arccos|arctan)\b|π|√/g;
const TRIG = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'csc', 'cot']);

// ── reading a line ──────────────────────────────────────────────────────────────────────────────────────────────
/** A line as plain text for reading: a thousands space joined, `2 x 8` a product, `sin^-1` an inverse, a trailing word comment dropped. */
function prep(text) {
  let t = lead(String(text ?? '')).replace(/[.;]+$/, '').trim();
  t = t.replace(/^(?:answer|ans)\s*[:\-]\s*/i, '').replace(/^(?:Q\d|quadrant \d|step \d|reference angle|related angle|check)\s*:\s*(?=\S)/i, '');
  t = joinGroupedNumbers(t);
  t = t.replace(/(?<=[\d)])\s+x\s+(?=[\d(])/g, ' * ');
  t = t.replace(/\b(sin|cos|tan)\s*(?:\^\s*\(?\s*-\s*1\s*\)?|⁻¹)/gi, (m, f) => `arc${f.toLowerCase()}`);
  t = t.replace(/\s*\((?:[A-Za-z][A-Za-z ,]*)\)\s*$/, '').trim();   // `(B acute)`, `(reverse the sign)`: a comment, not maths
  return t;
}
const squash = s => String(s ?? '').replace(/\s+/g, '');
const hasWords = s => (String(s).replace(FN_WORDS, ' ').match(/[A-Za-z]{3,}/g) || []).length > 0;

const UNIT = /\s*(?:cm²|cm³|m²|m³|cm|mm|km|kg|mL|ml|L|m|g|s|min|h|units?|°C)$/;
const PLAIN = /^-?\d+(?:\.\d+)?$/;
const decimalsOf = t => { const m = /\.(\d+)$/.exec(String(t).trim()); return m ? m[1].length : 0; };
const hasPi = n => !!n && typeof n === 'object' && (n.t === 'const' && n.v === 'pi' || ['l', 'r', 'v', 'arg'].some(k => hasPi(n[k])) || (Array.isArray(n.args) && n.args.some(hasPi)));
function trigUnitsFixed(node, env) {
  let ok = true;
  const walk = n => {
    if (!n || typeof n !== 'object' || !ok) return;
    if (n.t === 'call' && TRIG.has(n.fn) && n.arg) {
      let v; try { v = evaluate(n.arg, env || {}); } catch { v = NaN; }
      const letters = [...variablesOf(n.arg)];
      const angleLetters = env && letters.length > 0 && letters.every(x => /^[A-Z]$/.test(x));
      if (!hasPi(n.arg) && v !== 0 && !angleLetters) { ok = false; return; }
    }
    for (const k of ['l', 'r', 'v', 'arg']) walk(n[k]);
    if (Array.isArray(n.args)) n.args.forEach(walk);
  };
  walk(node);
  return ok;
}

/**
 * One side of a chain as a number: { v, dp, plain, deg, inv, dec, text }.
 *   plain  the side is just a number (with a unit or degree sign); `dp` is the decimal places it shows
 *   deg    the value is an angle in degrees (a bare `31°`, a sum of angles with degree signs, or an angle letter of the question's triangle)
 *   inv    the side holds an inverse trigonometric function (its value is in radians until read as a degree)
 *   dec    the side holds a decimal constant (3.14, 1.02)
 * `env` is the question's triangle (letters to values, angles in radians) or null. null for anything that is not a number.
 */
function sideInfo(raw, mode, env) {
  let t = String(raw ?? '').trim();
  if (!t || t.length > MAXC) return null;
  const u = UNIT.exec(t);
  if (u && u.index > 0 && PLAIN.test(t.slice(0, u.index).trim())) t = t.slice(0, u.index).trim();
  if (/^\$\s*\d/.test(t)) t = t.replace(/^\$\s*/, '');
  if (PLAIN.test(t)) return { v: Number(t), dp: decimalsOf(t), plain: true, deg: false, inv: false, dec: /\./.test(t), text: t };
  const dm = /^(-?\d+(?:\.\d+)?)\s*°$/.exec(t);
  if (dm) return { v: Number(dm[1]), dp: decimalsOf(dm[1]), plain: true, deg: true, inv: false, dec: /\./.test(dm[1]), text: t };
  if (env && /^[A-Z]$/.test(t) && env[t] !== undefined) return { v: env[t] * 180 / Math.PI, dp: 0, plain: false, deg: true, inv: false, dec: false, text: t, env: true };
  if (/[%$]/.test(t)) return null;
  const letters = t.replace(FN_WORDS, ' ').replace(/(?<=\d)\s*°/g, ' ');
  if (/[A-Za-z]/.test(letters) && !(env && [...letters.matchAll(/[A-Za-z]/g)].every(m => env[m[0]] !== undefined)) && !/^[\s\d.e+\-*/^()]*$/.test(letters.replace(/\be\b/g, 'e'))) {
    // letters that are not the question's triangle: not a number
    if (!env || ![...letters.matchAll(/[A-Za-z]+/g)].every(m => m[0].split('').every(c => env[c] !== undefined))) return null;
  }
  let s = t;
  if (mode === 'deg') s = s.replace(/\b(sin|cos|tan)\s*(\(\s*)?(-?\d+(?:\.\d+)?)(?!\d|\.|\s*°)(\s*\))?/g, '$1($3°)');
  const hasDeg = /°/.test(s);
  const hasTrig = /(?<![A-Za-z])(?:sin|cos|tan|sec|cosec|csc|cot)\b/.test(s);
  const inv = /\barc(?:sin|cos|tan)\b/.test(s);
  s = s.replace(/(\d+(?:\.\d+)?)\s*°/g, '($1*pi/180)');
  if (/°/.test(s)) return null;
  let ast;
  try { if (ambiguousForms(s).length) return null; ast = parse(normalize(s)); } catch { return null; }
  if (!ast || ast.t === 'equation') return null;
  const vars = [...variablesOf(ast)].filter(x => x !== 'e');
  if (vars.length && !(env && vars.every(x => env[x] !== undefined))) return null;
  // the triangle's letters are read only as the name of a quantity (a side `c^2`, an angle `B`) or inside a sine, cosine or tangent of an angle: `(a - 8)(a - 3) = 0` is an equation in a, never a statement about the triangle
  if (vars.length) {
    const rest = t.replace(/\b(?:sin|cos|tan|arcsin|arccos|arctan)\s*\(?\s*[A-Z]\s*\)?/g, ' ');
    if (/[A-Za-z]/.test(rest.replace(FN_WORDS, ' ').replace(/\be\b/g, ' ')) && !/^\s*[A-Za-z](?:\s*\^\s*2)?\s*$/.test(rest)) return null;
  }
  if (!trigUnitsFixed(ast, env)) return null;
  let v; try { v = evaluate(ast, env ? { ...env } : {}); } catch { return null; }
  if (!Number.isFinite(v) || Math.abs(v) > 1e12) return null;
  const angleExpr = hasDeg && !hasTrig && !inv;
  return { v: angleExpr ? v * 180 / Math.PI : v, dp: 0, plain: false, deg: angleExpr, inv, dec: /\d\.\d/.test(t), text: t, env: vars.length > 0 };
}

// ── hops: one side to the next ─────────────────────────────────────────────────────────────────────────────────────
/** 'equal' | 'rounded' | 'ambiguous' | 'loose' | 'differ' | 'back' for a side `b` written after the side `a`. `mode` is the prompt's angle unit. */
function hop(a, b, mode, pol = null, approx = false) {
  let av = a.v, bv = b.v;
  if (a.inv && !b.inv && (b.deg || mode === 'deg') && !a.deg) av = av * 180 / Math.PI;
  else if (b.inv && !a.inv && (a.deg || mode === 'deg') && !b.deg) bv = bv * 180 / Math.PI;
  else if (a.inv !== b.inv && a.inv) return null;
  if (!Number.isFinite(av) || !Number.isFinite(bv)) return null;
  if (close(av, bv)) return { kind: 'equal', exact: av };
  // a value the question's triangle fixes, written with numbers rounded on the way: close enough is the accuracy of the rounding, never a slip; far enough is wrong
  if ((a.env || b.env) && !(b.plain && Math.abs(av - bv) <= 0.5 * (b.dp === 0 ? 1 : 10 ** -b.dp) * (1 + 1e-9))) {
    const rel = Math.abs(av - bv) / Math.max(1e-12, Math.abs(av));
    if (b.plain && Math.abs(av - bv) <= (b.dp === 0 ? 1 : 10 ** -b.dp) * (1 + 1e-9)) return { kind: 'ambiguous', exact: av };
    if (rel <= 2e-3 && !b.plain) return { kind: 'input', exact: av };
    return { kind: rel <= 5e-2 ? 'loose' : 'differ', exact: av };
  }
  if (b.plain) {
    const zeros = b.dp === 0 ? (/0+$/.exec(String(Math.abs(Math.round(b.v))))?.[0].length || 0) : 0;
    const unit = 10 ** -b.dp, wide = b.dp === 0 ? 10 ** zeros : unit;
    const d = Math.abs(av - bv);
    // a whole number after an exact value is a rounding only when the question asks for one (or the number shows a decimal place): `log(101)/log(10) = 2` is a slip
    if (d <= 0.5 * unit * (1 + 1e-9) && pol && pol(a, b, av, approx)) return { kind: 'rounded', exact: av, dp: b.dp, unit };
    // a value that already shows in as few places as the written one cannot be moved by rounding: the two simply differ
    const exactHere = Math.abs(av - Number(av.toFixed(Math.min(b.dp, 12)))) <= 1e-9 * Math.max(1, Math.abs(av));
    if (d <= 0.5 * unit * (1 + 1e-9)) return { kind: 'ambiguous', exact: av };
    if (d <= wide * (1 + 1e-9) && !(exactHere && wide === unit)) return { kind: 'ambiguous', exact: av };
    return { kind: (a.dec || b.dec) && d <= 3e-3 * Math.max(1, Math.abs(av)) ? 'loose' : 'differ', exact: av };
  }
  if (a.plain) {
    const unit = a.dp === 0 ? 1 : 10 ** -a.dp;
    if (Math.abs(av - bv) <= unit * (1 + 1e-9)) return { kind: 'back', exact: av };
    return { kind: (a.dec || b.dec) && Math.abs(av - bv) <= 3e-3 * Math.max(1, Math.abs(bv)) ? 'loose' : 'differ', exact: av };
  }
  return { kind: (a.dec || b.dec) && Math.abs(av - bv) <= 3e-3 * Math.max(1, Math.abs(av)) ? 'loose' : 'differ', exact: av };
}

// a division followed by an implied product (`24/2 (2(15) + 23(4))`), or two numbers run together: read two ways, never crossed
const AMBIG = /\/\s*[\d.]+\s*[(A-Za-z√π]|\d\s+\d|\)\s*\/\s*\(?[\d.]+\)?\s*\(|(?:^|[(=*/^+])\s*-\s*\d+(?:\.\d+)?\s*\^|√\s*[\d.]+\s*\/|[÷\/]\s*[\d.]+\s*\/\s*[\d.(]|\^\s*[\d.]+\s*\^|\b(?:sin|cos|tan|sec|cosec|csc|cot|arcsin|arccos|arctan|ln|log)\s*(?:\^\s*\d+\s*)?(?:\([^()]*\)|[\dπ.]+(?![\d.]|\s*°))\s*\//;

const LABEL = /^(?:[A-Za-zθαβγφ][A-Za-z0-9_]{0,12}(?:\^\d)?(?:\([A-Za-z|∩ ]{1,8}\))?|(?:sin|cos|tan)\s*[A-Za-zθ]|[A-Za-z]\^\d|[A-Za-z]_\{?\w+\}?)$/;

/**
 * A line as a chain of values. { label, cont, sides: [info], approx: [bool per hop] }, or null when it is not one.
 * The first part is a label (a name that is not a number) or a value; every other part is a value.
 */
function chainOf(text, mode, env, wq = null) {
  if (/[\[\]]/.test(String(text ?? ''))) return null;   // a root index `√[3]`, an interval, a bracket: not read (the shared text clean-up would drop it)
  const t = prep(text);
  const probe = t.replace(/P\([^()]*\)/g, 'P');   // P(A and B), P(A | B): an event is named inside the brackets
  if (!t || t.length > MAXC * 2 || /[<>≤≥≠;:%±⇒⟹→∫|{}\[\]]|=>|->|,|\bor\b|\band\b/i.test(probe) || /\s[A-Za-z]{3,}\s/.test(probe.replace(FN_WORDS, ' '))) return null;
  const parts = t.split(/\s*(?:=|≈|≃)\s*/);
  const seps = [...t.matchAll(/(=|≈|≃)/g)].map(m => m[1] !== '=');
  const cont = parts[0] === '';
  if (cont) parts.shift();
  if (parts.length < (cont ? 1 : 2) || parts.length > 6 || parts.some(p => !p.trim())) return null;
  const sides = [];
  let label = null;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k].trim();
    const info = sideInfo(p, mode, env);
    if (info) { sides.push(info); continue; }
    if (k === 0 && !cont && LABEL.test(p.replace(/\s+/g, ' '))) {
      const qv = wq ? wq(p) : null;
      if (qv !== null && qv !== undefined && Number.isFinite(qv.v)) { sides.push({ v: qv.v, dp: 0, plain: false, deg: false, inv: false, dec: false, text: p, quantity: true, loose: qv.loose === true }); continue; }
      label = p; continue;
    }
    return null;
  }
  if (!sides.length) return null;
  return { label, cont, sides, approx: cont ? seps : seps.slice(0), text: t, ambiguous: AMBIG.test(label === null ? t : t.slice(parts[0].length)) };
}

const WORLD_MEMO = new Map();
const USES_S = /(?<![A-Za-z_\\])S(?![A-Za-z_0-9])/;
const CASEWORDS = /\b(?:case|if|when|assume|suppose|either|where|given|let)\b/i;

/** The question's triangle(s) as environments: [{ a: 20, A: 1.2, ... }]: one for a labelled or SAS triangle, two or one for SSA. */
function trianglesOf(prompt) {
  // a number stuck to a `/`, `^`, `√`, `π` or `%`, or sides in two units: the triangle is not certain
  { const t = String(prompt ?? '').replace(/\\\$/g, ' ').replace(/\$+/g, ' '); if (/\d\s*\\?[\/^√π%]|[\/^√π]\s*\d|\\(?:frac|sqrt|pi)/.test(t)) return []; const units = new Set([...t.matchAll(/\d\s*(mm|cm|km|m)\b/g)].map(m => m[1])); if (units.size > 1) return []; }
  let w = null; try { w = triangleWorld(prompt); } catch { w = null; }
  if (w && w.kind === 'labelled' && w.letters) return [w.letters];
  return ssaWorlds(prompt);
}
function ssaWorlds(prompt) {
  const t = String(prompt ?? '').replace(/\\\$/g, ' ').replace(/\$+/g, ' ').replace(/\^\s*\{?\s*\\circ\s*\}?/g, '°').replace(/\\angle/g, ' angle ').replace(/\\[,;:! ]/g, ' ').replace(/\s+/g, ' ');
  const name = /(?:triangle|△)\s*([A-Z])([A-Z])([A-Z])\b/.exec(t);
  if (!name) return [];
  const verts = [name[1], name[2], name[3]];
  const sides = {}, angles = {};
  for (const m of t.matchAll(/(?<![A-Za-z\\])([a-z])\s*=\s*(\d+(?:\.\d+)?)(?![\d.]|\s*°)/g)) sides[m[1]] = Number(m[2]);
  for (const m of t.matchAll(/(?<![A-Za-z\\])(?:angle\s*)?([A-Z])\s*=\s*(\d+(?:\.\d+)?)\s*°/g)) angles[m[1]] = Number(m[2]) * Math.PI / 180;
  const known = verts.filter(v => angles[v] !== undefined);
  if (known.length !== 1) return [];
  const kv = known[0];
  const other = verts.filter(v => v !== kv && sides[v.toLowerCase()] !== undefined);
  if (sides[kv.toLowerCase()] === undefined || other.length !== 1) return [];
  if (Object.keys(sides).some(k => !verts.map(x => x.toLowerCase()).includes(k)) || Object.keys(angles).some(k => !verts.includes(k))) return [];
  const ov = other[0], third = verts.find(v => v !== kv && v !== ov);
  const s = sides[ov.toLowerCase()] * Math.sin(angles[kv]) / sides[kv.toLowerCase()];
  if (!(s > 0 && s < 1)) return [];
  const kind = new RegExp(`\\b(?:angle\\s*)?${ov}\\s*(?:is\\s*)?(acute|obtuse)\\b`, 'i').exec(t)?.[1]?.toLowerCase() || null;
  const first = Math.asin(s);
  const options = kind === 'acute' ? [first] : kind === 'obtuse' ? [Math.PI - first] : [first, Math.PI - first];
  const worlds = [];
  for (const B of options) {
    const C = Math.PI - angles[kv] - B;
    if (!(C > 0)) continue;
    const env = {};
    env[kv] = angles[kv]; env[ov] = B; env[third] = C;
    const k = sides[kv.toLowerCase()] / Math.sin(angles[kv]);
    env[kv.toLowerCase()] = sides[kv.toLowerCase()]; env[ov.toLowerCase()] = sides[ov.toLowerCase()]; env[third.toLowerCase()] = k * Math.sin(C);
    worlds.push(env);
  }
  return worlds;
}

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────────
const tick = (l, cls, says, sentence) => ({ text: l.text, status: 'ok', state: 'arithmetic', note: sentence, valueChain: { rule: 'proved' }, fact: { kind: 'proved', proof: cls, says, sentence }, tickClass: cls });
const cross = (l, note, corrected = null) => ({ text: l.text, status: 'break', state: 'wrong', note, diagnosis: { code: 'style-claim', title: 'This line does not check out', message: note, fix: 'Compute it again from the lines above.', confidence: 'high', ...(corrected ? { corrected } : {}) }, fact: { kind: 'proved', proof: 'style-false' } });

// ── B and C: a chain of values ──────────────────────────────────────────────────────────────────────────────────────
const roundedTo = (v, dp) => (dp >= 0 && dp < 12 ? String(Number(v.toFixed(dp))) : FMT(v));
/**
 * @param prevChain the chain of the line above (or null)
 * @returns { verdict: 'ok'|'wrong'|null, says, sentence, corrected, hops } for the line
 */
function judgeChain(text, prevChain, mode, envs, flags = {}) {
  const worlds = envs && envs.length ? envs : [null];
  const results = worlds.map(env => {
    const ch = chainOf(text, mode, env, flags.wq);
    if (!ch) return null;
    const pc = prevChain ? chainOf(prevChain.text, mode, env, flags.wq) : null;
    return { ch, pc, env };
  });
  if (results.some(r => !r)) return null;
  const verdicts = results.map(({ ch, pc }) => judgeOne(ch, pc, mode, flags));
  if (verdicts.some(v => !v)) return null;
  if (verdicts.every(v => v.verdict === 'ok')) return { ...verdicts[0], world: !!worlds[0] };
  if (verdicts.every(v => v.verdict === 'wrong')) return { ...verdicts[0], world: !!worlds[0] };
  return null;
}
// Under an ambiguous notation (`6 ÷ 2/3`, `1/2π`, `24/2 (...)`) a tick needs every reading to agree, exactly as a cross does: the engine reads one way, so nothing is ticked.
function judgeOne(ch, pc, mode, flags = {}) {
  const v = judgeOneRaw(ch, pc, mode, flags);
  if (v && v.verdict === 'ok' && (ch.ambiguous || (pc && pc.ambiguous))) return { verdict: null };
  return v;
}
function judgeOneRaw(ch, pc, mode, flags = {}) {
  const hops = [];
  // the side before the first of this line: the line above's last value, for a continuation or the same label again
  let before = null, beforeKind = null;
  // a continuation rewrites the value to work out on the line above; a value already worked out (`t = 3`, `= 0.4821`) is not something a later `= 9` rewrites
  if (ch.cont && pc && pc.sides.length && !pc.sides[pc.sides.length - 1].plain) { before = pc.sides[pc.sides.length - 1]; beforeKind = 'above'; }
  else if (!ch.cont && ch.label && squash(ch.label).length >= 2 && !/^[A-Za-zθ]$/.test(squash(ch.label)) && pc && pc.label && squash(pc.label) === squash(ch.label) && pc.sides.length && !pc.sides[pc.sides.length - 1].plain) { before = pc.sides[pc.sides.length - 1]; beforeKind = 'label'; }
  const seq = before ? [before, ...ch.sides] : ch.sides;
  for (let k = 1; k < seq.length; k++) {
    const h = hop(seq[k - 1], seq[k], mode, flags.roundPolicy || null, !!ch.approx[Math.max(0, before ? k - 2 : k - 1)] || (k === 1 && before && /^\s*[≈≃]/.test(ch.text)));
    if (!h) return null;
    hops.push({ ...h, a: seq[k - 1], b: seq[k], fromAbove: before !== null && k === 1 });
  }
  if (!hops.length) return null;
  // a continuation of the line above is a rewrite of it only when it lands near it: a page may leave out its head (`= (24×60 - 7×11)/1525` under `sin B = 11/61`), and a slip is a small step from the value it replaced
  const far = h => h.fromAbove && Math.abs(h.exact - (h.b.inv && !h.a.inv ? h.b.v * 180 / Math.PI : h.b.v)) > 0.4 * Math.max(Math.abs(h.exact), Math.abs(h.b.v));
  const bad = hops.find(h => h.kind === 'differ');
  if (bad && (far(bad) || bad.a.loose)) return { verdict: null };   // a probability named P(A) is often written for the one the question asks (`P(A)` for `P(A | B)`): it is ticked when it is right, never crossed
  // a line above that only defines something (`t^2 = 25/64`) is not the head a later `= 39/89` continues: only a chain the page is already working along (a continuation), or a name the question fixes, is
  const anchored = !pc || pc.cont || (pc.sides[0].quantity && close(pc.sides[0].v, pc.sides[pc.sides.length - 1].v)) || pc.sides[0].env || pc.sides.length > 2;
  if (bad && bad.fromAbove && !anchored) return { verdict: null };
  if (bad) {
    if (ch.ambiguous || (pc && pc.ambiguous) || /[≈≃]/.test(ch.text)) return { verdict: null };
    const shownA = FMT6(bad.exact);
    const wrote = bad.b.plain ? FMT6(bad.b.v) : FMT6(bad.b.inv && !bad.a.inv && (bad.a.deg || mode === 'deg') ? bad.b.v * 180 / Math.PI : bad.b.v);
    const corrected = bad.b.plain ? (ch.cont ? `= ${roundedTo(bad.exact, bad.b.dp)}${bad.b.deg ? '°' : ''}` : ch.label ? `${ch.label} = ${roundedTo(bad.exact, bad.b.dp)}${bad.b.deg ? '°' : ''}` : null) : (ch.cont ? `= ${shownA}` : null);
    const where = bad.a.quantity ? `From the question, ${bad.a.text} comes to ${shownA}, but this line makes it ${wrote}.` : bad.fromAbove ? (beforeKind === 'above' ? `The line above comes to ${shownA}, but this line comes to ${wrote}, so the two are not equal.` : `The line above gives ${ch.label} as ${shownA}, but this line gives ${wrote}.`) : `On this line ${shownA} is written as ${wrote}, and the two are not equal.`;
    return { verdict: 'wrong', note: bad.a.quantity ? `${where} Work it out again from the numbers the question gives.` : `${where} Work it out again from the line above.`, corrected };
  }
  if (hops.some(h => h.kind !== 'equal' && h.kind !== 'rounded' && h.kind !== 'input')) return { verdict: null };
  if (ch.approx.some(Boolean) && hops.some(h => h.kind === 'equal') && false) return null;
  const rounded = hops.filter(h => h.kind === 'rounded');
  const last = hops[hops.length - 1];
  if (new Set(seq.map(s => squash(s.text))).size < 2) return { verdict: null };   // sides that read the same say nothing
  const bareLabel = ch.label !== null && !ch.cont && !before;
  // a name that is not checked never makes a line true: not on a page of the author's bank, and never when the name is a function of an angle (cos C for sin C is the usual slip)
  if (bareLabel && (flags.bank || /^(?:sin|cos|tan|sec|cosec|csc|cot)/i.test(squash(ch.label)))) return { verdict: null };
  const value = FMT(last.exact);
  const angleNote = seq.some(s => s.inv) ? ' (an angle read in degrees)' : '';
  // numbers alone (no triangle, no quantity from the question) are only arithmetic: the wording says no more
  const arith = !seq.some(x => x.quantity || x.env);
  const NOTE_ARITH = ' Nothing here checks that this is the right calculation for the question.';
  if (rounded.length) {
    const r = rounded[rounded.length - 1];
    const places = r.b.dp === 0 && r.unit > 1 ? `the nearest ${r.unit}` : r.dp === 0 ? 'the nearest whole number' : `${r.dp} decimal place${r.dp === 1 ? '' : 's'}`;
    const says = `${FMT(r.exact)} rounds to ${FMT(r.b.v)} at ${places}`;
    return { verdict: 'ok', says: says.length > 70 ? `Correctly rounded to ${places}` : says, sentence: `${arith ? 'The arithmetic on this line is correct' : 'Correct'}: the value before the rounding is ${FMT(r.exact)}${angleNote}, and ${FMT(r.b.v)} is that value rounded to ${places}.${bareLabel ? ' Only the numbers are checked; what the name on the left stands for is not.' : ''}${arith ? NOTE_ARITH : ''}` };
  }
  if (hops.some(h => h.kind === 'input')) return { verdict: 'ok', says: 'Agrees with the triangle, to the accuracy of the rounding', sentence: `Correct: for the triangle in the question this comes to ${FMT6(hops.find(h => h.kind === 'input').exact)}, and the line agrees with it to the accuracy of the numbers rounded on the way.` };
  if (seq.some(x => x.quantity)) { const qs = seq.find(x => x.quantity); return { verdict: 'ok', says: `Comes to ${FMT6(last.exact)}, as ${qs.text} does in the question`, sentence: `Correct: from the numbers the question gives, ${qs.text} is ${FMT6(qs.v)}, and every value on this line comes to it.` }; }
  const aboveWord = hops.some(h => h.fromAbove) ? `Equal to the line above, ${value}` : `Every value on this line comes to ${value}`;
  return { verdict: 'ok', says: arith ? `The arithmetic is correct: ${hops.some(h => h.fromAbove) ? 'equal to the line above, ' : ''}${value}` : aboveWord, sentence: `${arith ? 'The arithmetic on this line is correct' : 'Correct'}: ${hops.some(h => h.fromAbove) ? 'this line continues the line above and every value on it comes to' : 'every value on this line is computed and comes to'} ${value}${angleNote}.${bareLabel ? ' Only the numbers are checked; what the name on the left stands for is not.' : ''}${arith ? NOTE_ARITH : ''}` };
}

// ── A: inequalities ─────────────────────────────────────────────────────────────────────────────────────────────────
const REL_SPLIT = /(<=|>=|!=|<|>)/;
const PREFIX = /^(?:answer|ans|solution(?: set)?|so|hence|therefore|thus|∴|solve|factorise|factorize|expand|simplify|rearrange|we get|this gives|giving|gives)(?![A-Za-z])\s*[:\-]?\s*/i;
function exprOf(raw, v) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  s = s.replace(/\|([^|]+)\|/g, 'abs($1)');
  try { if (ambiguousForms(s).length) return null; const a = parse(normalize(s)); if (!a || a.t === 'equation') return null; return a; } catch { return null; }
}
/** { v, groups: [[{ l, r, rel, lt, rt }]], rawText, kind } for a line that is an inequality (or an `or`/`and` of them), or null. */
function readIneq(text) {
  if (/[\[\]]/.test(String(text ?? ''))) return null;
  let t = clean(String(text ?? '')).replace(/[.;]+$/, '').trim();
  t = joinGroupedNumbers(t).replace(/(?<=[\d)])\s+x\s+(?=[\d(])/g, ' * ');
  for (let i = 0; i < 3 && PREFIX.test(t); i++) t = t.replace(PREFIX, '');
  t = t.replace(/\s*\((?:[A-Za-z][A-Za-z ,]*)\)\s*$/, '').trim();
  if (!t || t.length > MAXC || !/[<>≤≥]|\\le|\\ge/.test(t) || /[;:⇒→]|=>|->/.test(t)) return null;
  // `x + 1 > 0, x ≠ 0`: a restriction written beside the inequality is part of the statement
  if (t.includes(',')) { const pieces = t.split(/\s*,\s*/); if (pieces.every(x => /[<>≤≥≠=]/.test(x))) t = pieces.join(' and '); }
  t = t.replace(/≠/g, '!=').replace(/≤|\\leq?(?![a-z])/g, '<=').replace(/≥|\\geq?(?![a-z])/g, '>=').replace(/−/g, '-');
  if (hasWords(t.replace(/\b(?:or|and)\b/g, ' '))) return null;
  const groupsText = t.split(/\s+or\s+|\s*∪\s*/i);
  const groups = [];
  let v = null;
  for (const gt of groupsText) {
    const conj = gt.split(/\s+and\s+|\s*∩\s*/i);
    const pairs = [];
    for (const ct of conj) {
      const parts = ct.split(REL_SPLIT).map(x => x.trim());
      if (parts.length < 3 || parts.length % 2 === 0) return null;
      for (let k = 0; k + 2 < parts.length + 0; k += 2) {
        const lt = parts[k], rel = parts[k + 1], rt = parts[k + 2];
        if (!REL_SPLIT.test(rel) || !lt || !rt) return null;
        const l = exprOf(lt), r = exprOf(rt);
        if (!l || !r) return null;
        for (const x of [...variablesOf(l), ...variablesOf(r)]) { if (x === 'e') continue; if (v !== null && x !== v) return null; v = x; }
        pairs.push({ l, r, rel, lt, rt });
      }
    }
    groups.push(pairs);
  }
  if (v === null || !groups.length) return null;
  return { v, groups, text: t, key: squash(t) };
}
const REL_FN = { '!=': (a, b, e) => Math.abs(a - b) > e, '<': (a, b, e) => a < b - e, '<=': (a, b, e) => a <= b + e, '>': (a, b, e) => a > b + e, '>=': (a, b, e) => a >= b - e };
const gOf = (p, v) => x => { try { return evaluate(p.l, { [v]: x }) - evaluate(p.r, { [v]: x }); } catch { return NaN; } };
function holds(S, x) {
  // a place where a side is not a number (a pole, a root of a negative, a log of zero) is in no solution set
  if (S.poles && S.poles.some(q => Math.abs(q - x) <= 1e-6 * (1 + Math.abs(x)))) return false;
  return S.groups.some(g => g.every(p => {
    let a, b; try { a = evaluate(p.l, { [S.v]: x }); b = evaluate(p.r, { [S.v]: x }); } catch { return false; }
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    const e = 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
    return REL_FN[p.rel](a, b, e);
  }));
}
function polyRoots(c) {
  const p = c.slice(); while (p.length > 1 && Math.abs(p[p.length - 1]) < 1e-12) p.pop();
  const n = p.length - 1;
  if (n < 1) return [];
  if (n === 1) return [-p[0] / p[1]];
  if (n === 2) {
    const [cc, b, a] = p, d = b * b - 4 * a * cc, scale = Math.max(1, b * b, Math.abs(4 * a * cc));
    if (Math.abs(d) <= 1e-12 * scale) return [-b / (2 * a)];
    if (d < 0) return [];
    const s = Math.sqrt(d), q = -0.5 * (b + Math.sign(b || 1) * s);
    return [q / a, cc / q].sort((x, y) => x - y);
  }
  // Durand-Kerner on the monic polynomial
  const m = p.map(x => x / p[n]);
  const bound = 1 + Math.max(...m.slice(0, n).map(Math.abs));
  let z = Array.from({ length: n }, (_, k) => ({ re: 0.9 * bound * Math.cos(2 * Math.PI * k / n + 0.4), im: 0.9 * bound * Math.sin(2 * Math.PI * k / n + 0.4) }));
  const mul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
  const sub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
  const div = (a, b) => { const d = b.re * b.re + b.im * b.im || 1e-300; return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d }; };
  const ev = zz => { let r = { re: 1, im: 0 }; for (let k = n - 1; k >= 0; k--) { r = mul(r, zz); r.re += m[k]; } return r; };
  for (let it = 0; it < 400; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let den = { re: 1, im: 0 };
      for (let j = 0; j < n; j++) if (j !== i) den = mul(den, sub(zi, z[j]));
      const dz = div(ev(zi), den);
      moved = Math.max(moved, Math.abs(dz.re) + Math.abs(dz.im));
      return sub(zi, dz);
    });
    if (moved < 1e-14) break;
  }
  const mag = Math.max(1, ...p.map(Math.abs));
  const real = z.filter(r => Math.abs(r.im) <= 1e-5 * (1 + Math.abs(r.re))).map(r => r.re).filter(x => Math.abs(p.reduce((s, k, i) => s + k * x ** i, 0)) <= 1e-7 * mag * Math.max(1, Math.abs(x)) ** n);
  return real.sort((x, y) => x - y);
}
const uniq = (xs, tol = 1e-7) => xs.slice().sort((a, b) => a - b).filter((x, i, a) => !i || Math.abs(x - a[i - 1]) > tol * (1 + Math.abs(x)));
/** The critical points of one pair: where the two sides are equal, or one of them stops being a number. null when they cannot be found for certain. */
function criticalsOfPair(S, p) {
  const g = gOf(p, S.v);
  const co = fitPoly(g);
  if (co) return polyRoots(co);
  // not a polynomial: scan a wide window for sign changes and for places where the difference is not a number; the tail must keep its sign
  const W = 200, N = 20000;
  const pts = [], xs = [-W], vs = [g(-W)];
  S.poles = S.poles || [];
  let px = -W, pv = g(px);
  for (let i = 1; i <= N; i++) {
    const x = -W + (2 * W * i) / N, v = g(x);
    xs.push(x); vs.push(v);
    const fp = Number.isFinite(pv), fv = Number.isFinite(v);
    if (fp !== fv) {
      let a = px, b = x;
      for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (Number.isFinite(g(m)) === fp) a = m; else b = m; }
      pts.push(fp ? a : b);   // the edge of the domain, on the side that is a number
      if (Math.abs(g(fp ? a : b)) > 1e6) S.poles.push((a + b) / 2);   // blows up on the side that is a number: a pole (a square root's edge does not)
    } else if (fp && fv) {
      if (pv === 0) pts.push(px);
      else if (pv * v < 0) {
        let a = px, b = x, fa = pv;
        for (let k = 0; k < 70; k++) { const m = (a + b) / 2, fm = g(m); if (!Number.isFinite(fm)) break; if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
        const r = (a + b) / 2;
        pts.push(r);
        if (Math.abs(g(r)) > 1e3 * Math.max(Math.abs(pv), Math.abs(v), 1)) S.poles.push(r);   // the difference blows up here: a pole, not a root
      }
    }
    px = x; pv = v;
  }
  // a pole the grid steps over without a sign change (1/x^2): a point where the difference is huge and far larger than both neighbours
  for (let i = 1; i < N; i++) {
    const m = Math.abs(vs[i]);
    if (Number.isFinite(m) && m > 1e4 && m > 50 * Math.abs(vs[i - 1]) && m > 50 * Math.abs(vs[i + 1])) {
      let a = xs[i - 1], b = xs[i + 1];
      for (let k = 0; k < 100; k++) { const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3; if (Math.abs(g(m1)) < Math.abs(g(m2))) a = m1; else b = m2; }
      const r = (a + b) / 2; pts.push(r); S.poles.push(r);
    }
  }
  const edge = [g(W - 1), g(W * 50), g(W * 5000)], edgeL = [g(-W + 1), g(-W * 50), g(-W * 5000)];
  const same = a => a.every(v => !Number.isFinite(v)) || (a.every(Number.isFinite) && (a.every(v => v > 0) || a.every(v => v < 0)));
  if (!same(edge) || !same(edgeL)) return null;
  return pts;
}
function criticalsOf(S) {
  if (S.crit !== undefined) return S.crit;
  const pts = [];
  for (const g of S.groups) for (const p of g) { const c = criticalsOfPair(S, p); if (c === null) { S.crit = null; return null; } pts.push(...c); }
  S.crit = uniq(pts);
  return S.crit;
}
/** The points to test two statements at: every critical point, a point between each pair, and a point beyond each end. */
function samplesOf(...Ss) {
  const all = [];
  for (const S of Ss) { const c = criticalsOf(S); if (c === null) return null; all.push(...c); }
  const pts = uniq(all);
  const out = [];
  if (!pts.length) return [{ x: 0, at: false }, { x: 1, at: false }, { x: -1, at: false }];
  out.push({ x: pts[0] - 1, at: false });
  pts.forEach((x, i) => { out.push({ x, at: true }); out.push({ x: i + 1 < pts.length ? (x + pts[i + 1]) / 2 : x + 1, at: false, lo: x, hi: i + 1 < pts.length ? pts[i + 1] : Infinity }); });
  return out;
}
/** { same, witness, aHas, bHas, bContainsA, comps } comparing the solution sets of two statements, or null when they cannot be found. */
function compareSets(A, B) {
  if (A.v !== B.v) return null;
  const pts = samplesOf(A, B);
  if (!pts) return null;
  let diff = null, bContainsA = true, aContainsB = true;
  for (const s of pts) {
    const a = holds(A, s.x), b = holds(B, s.x);
    if (a !== b) { if (!diff) diff = { ...s, a, b }; if (a && !b) bContainsA = false; if (b && !a) aContainsB = false; }
  }
  let runs = 0, inRun = false;
  for (const s of pts) { const a = holds(A, s.x); if (a && !inRun) runs++; inRun = a; }
  return { same: !diff, diff, bContainsA, aContainsB, aRuns: runs };
}
const niceWitness = d => {
  if (d.at) return Math.abs(d.x - Math.round(d.x)) < 1e-7 ? Math.round(d.x) : Number(d.x.toFixed(4));
  const lo = d.lo !== undefined ? d.lo : d.x - 1, hi = Number.isFinite(d.hi) ? d.hi : d.x + 1;
  const lowEnd = d.x < (d.lo ?? d.x) ? d.x - 1 : lo;
  for (const x of [Math.ceil(lowEnd + 1e-7), Math.floor(hi - 1e-7)]) if (Number.isFinite(x) && x > lowEnd + 1e-7 && x < hi - 1e-7 && x >= Math.min(lo, d.x) - 1e-9) { if (d.x >= lowEnd - 1e-9) return x; }
  return Number(d.x.toFixed(4));
};
const relOf = S => (S.groups.length === 1 && S.groups[0].length === 1 ? S.groups[0][0] : null);
const flipRel = r => ({ '<': '>', '<=': '>=', '>': '<', '>=': '<=' }[r]);

/** Why the two statements have one set of solutions, in words, from what was computed. */
function describeStep(A, B, vsym) {
  const a = relOf(A), b = relOf(B);
  if (a && b) {
    const ga = gOf(a, A.v), gb = gOf(b, B.v);
    const xs = [-3.7, -1.3, 0.6, 2.9, 5.1, 8.3];
    const ratios = xs.map(x => { const va = ga(x); return Math.abs(va) > 1e-9 ? gb(x) / va : NaN; }).filter(Number.isFinite);
    if (ratios.length >= 4 && ratios.every(r => close(r, ratios[0], 1e-7))) {
      const c = ratios[0];
      const ia = a.rel, ib = b.rel;
      const sameDir = ia === ib, flipped = ib === flipRel(ia);
      const pick = (k) => (Math.abs(k) < 1 && close(1 / k, Math.round(1 / k), 1e-9) ? `dividing by ${show(1 / k)}` : `multiplying by ${show(k)}`);
      if (c < 0 && flipped) return { says: `${pick(c)[0].toUpperCase()}${pick(c).slice(1)} reverses the sign`, sentence: `Correct: ${pick(c)} both sides turns ${ia} into ${ib}, because dividing or multiplying by a negative number reverses the sign. It is reversed here.` };
      const bracketed = S => /\)\s*\(|\)\s*\^/.test(S.text.replace(/\(\s*[^()]*\)\s*\/\s*\(/g, ''));
      if (c > 0 && sameDir && close(c, 1) && bracketed(B) && !bracketed(A)) return { says: 'Factorised correctly, the sign unchanged', sentence: 'Correct: the factorised form is the same expression as the line above, so the sign stays the same.' };
      if (c > 0 && sameDir && close(c, 1) && bracketed(A) && !bracketed(B)) return { says: 'Expanded correctly, the sign unchanged', sentence: 'Correct: the expanded form is the same expression as the line above, so the sign stays the same.' };
      if (c > 0 && sameDir && close(c, 1)) return { says: 'Same inequality, terms moved or collected', sentence: `Correct: both sides have the same difference as the line above, so terms were moved or collected without changing the sign.` };
      if (c > 0 && sameDir) return { says: `${pick(c)[0].toUpperCase()}${pick(c).slice(1)} keeps the sign`, sentence: `Correct: ${pick(c)} both sides, which is positive, so the sign stays ${ia}.` };
    }
  }
  const parts = (S) => { const c = criticalsOf(S); return c; };
  const ca = parts(A), cb = parts(B);
  if (a && ca && ca.length === 2 && cb && cb.length === 2 && ca.every((x, i) => close(x, cb[i], 1e-6))) {
    const mid = (ca[0] + ca[1]) / 2, inside = holds(A, mid);
    const r1 = show(Number(ca[0].toFixed(6))), r2 = show(Number(ca[1].toFixed(6)));
    return { says: inside ? `Between the roots ${r1} and ${r2}` : `Outside the roots ${r1} and ${r2}`, sentence: `Correct: the expression above changes sign at ${r1} and ${r2}, and it satisfies the inequality ${inside ? 'between' : 'outside'} them, which is the set written here.` };
  }
  return { says: 'Same solutions as the line above', sentence: 'Correct: the solutions of this line are exactly the solutions of the line above, found by computing where each statement changes and testing between.' };
}

/** `Roots: x = 2 and x = 3`, `x = 2 or x = 3`, `x = 2, 3`, `critical values: x = 2, 3`: the values, or null. */
function rootsLineOf(text) {
  let t = clean(String(text ?? '')).replace(/[.;]+$/, '').trim();
  const kw = ROOTWORD.test(t);
  t = t.replace(/^(?:so\s*,?\s*|hence\s*,?\s*)?(?:roots?|critical (?:values?|points?)|boundary (?:values?|points?)|zeros?|solving[^:]*|the roots? (?:are|is))\s*[:\-]?\s*/i, '').replace(/\s*\((?:[A-Za-z][A-Za-z ,]*)\)\s*$/, '').trim();
  if (!t || t.length > 80 || /[<>≤≥]/.test(t)) return null;
  const items = t.split(/\s*(?:,|\band\b|\bor\b)\s*/i).map(s => s.trim()).filter(Boolean);
  let v = null; const vals = [];
  for (const it of items) {
    const m = /^(?:([A-Za-z])\s*=\s*)?(.+)$/.exec(it);
    if (!m) return null;
    if (m[1]) { if (v !== null && v !== m[1]) return null; v = m[1]; }
    const e = exprOf(m[2]); if (!e || variablesOf(e).size) return null;
    let val; try { val = evaluate(e, {}); } catch { return null; }
    if (!Number.isFinite(val)) return null;
    vals.push(val);
  }
  if (!vals.length || v === null) return null;
  return { v, vals: uniq(vals), kw };
}
const isProse = t => { const s = String(t ?? '').trim(); return !/[=<>≤≥]/.test(s) && (s.match(/[A-Za-z]{2,}/g) || []).length >= 3; };
const ROOTWORD = /^(?:so\s*,?\s*|hence\s*,?\s*)?(?:roots?|critical (?:values?|points?)|boundary (?:values?|points?)|zeros?)\b/i;

/** The TeX of an inequality span as plain text (fractions, powers, roots, bars, the relation signs), or null when a command is left over. */
function texIneq(tex) {
  let t = String(tex ?? '').replace(/\\(?:left|right|displaystyle|,|;|!|quad|qquad)/g, ' ').replace(/\\(?:leqslant|leq|le)(?![A-Za-z])/g, '<=').replace(/\\(?:geqslant|geq|ge)(?![A-Za-z])/g, '>=').replace(/\\(?:times|cdot)/g, '*').replace(/\\(?:lvert|rvert|mid)/g, '|');
  for (let i = 0; i < 4; i++) t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))').replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)');
  t = t.replace(/\\(ln|log|sin|cos|tan|exp)\s*\(/g, '$1(').replace(/\\(ln|log|sin|cos|tan|exp)\s*([A-Za-z0-9])/g, '$1($2)');
  t = t.replace(/\^\s*\{([^{}]*)\}/g, '^($1)').replace(/[{}]/g, m => (m === '{' ? '(' : ')'));
  return /\\[A-Za-z]/.test(t) ? null : t.replace(/\s+/g, ' ').trim();
}
const CONDITION = /\b(?:given|where|provided|domain|integers?|whole|natural|positive|negative|restrict\w*|only|if|such that|when|assume)\b/i;
/** The question's own inequality, read from a maths span of the prompt: only when the prompt holds exactly one statement with a relation. */
function promptIneq(prompt) {
  const text = String(prompt ?? '').replace(/\\\$/g, ' ');
  if (CONDITION.test(text.replace(/\$[^$]*\$/g, ' $ '))) return null;   // a question that restricts the values (for x > 0, integers only) is not one plain inequality
  const found = [];
  for (const m of text.matchAll(/\$\$?([^$]+)\$\$?/g)) {
    const p = texIneq(m[1]);
    if (p && /[<>≤≥]|<=|>=/.test(p)) found.push(p);
  }
  if (found.length !== 1) return null;
  return readIneq(found[0]);
}

// ── C: standard formulas ────────────────────────────────────────────────────────────────────────────────────────────
// Each: the label on the left (as a name) and the right-hand side; a line is the formula when its right side equals the standard one at many points.
const FORMULAS = [
  { name: 'the compound interest formula', label: /^[A-Z]|^FV$/, rhs: 'P*(1+r)^n', vars: ['P', 'r', 'n'] },
  { name: 'the sum of a geometric series', label: /^S_?n$|^S_\{n\}$/, rhs: 'a*(r^n-1)/(r-1)', vars: ['a', 'r', 'n'] },
  { name: 'the sum of a geometric series', label: /^S_?n$|^S_\{n\}$/, rhs: 'a*(1-r^n)/(1-r)', vars: ['a', 'r', 'n'] },
  { name: 'the sum of an arithmetic series', label: /^S_?n$|^S_\{n\}$/, rhs: 'n/2*(2a+(n-1)d)', vars: ['a', 'd', 'n'] },
  { name: 'the sum of an arithmetic series', label: /^S_?n$|^S_\{n\}$/, rhs: 'n/2*(a+l)', vars: ['a', 'l', 'n'] },
  { name: 'the limiting sum', label: /^S_?∞$|^S_\{?inf\}?$|^S$/, rhs: 'a/(1-r)', vars: ['a', 'r'] },
  { name: 'the nth term of an arithmetic sequence', label: /^T_?n$|^T_\{n\}$/, rhs: 'a+(n-1)d', vars: ['a', 'd', 'n'] },
  { name: 'the nth term of a geometric sequence', label: /^T_?n$|^T_\{n\}$/, rhs: 'a*r^(n-1)', vars: ['a', 'r', 'n'] },
  { name: 'the cosine rule', label: /^cos ?[A-C]$/, rhs: null },
  { name: 'the area of a triangle', label: /^(?:A|Area)$/, rhs: '1/2*a*b*sin(C)', vars: ['a', 'b', 'C'] }
];
function rhsEquivalent(studentRhs, std, vars) {
  const A = exprOf(studentRhs), Bt = exprOf(std.replace(/\bC\b/g, 'C'));
  if (!A || !Bt) return false;
  const names = new Set([...variablesOf(A)].filter(x => x !== 'e'));
  const stdNames = new Set([...variablesOf(Bt)].filter(x => x !== 'e'));
  if (names.size !== stdNames.size || [...names].some(x => !stdNames.has(x))) return false;
  let seen = 0;
  const pts = [[2.3, 1.7, 5.1, 3.2, 0.9], [4.1, 2.6, 3.4, 1.8, 2.2], [1.9, 3.3, 6.2, 2.7, 1.4], [3.6, 1.2, 4.8, 4.4, 3.1], [5.2, 4.5, 2.9, 1.3, 2.8]];
  const letters = [...names].sort();
  for (const row of pts) {
    const env = {}; letters.forEach((x, i) => { env[x] = row[i % row.length] + (i >= row.length ? 0.37 * i : 0); });
    let a, b; try { a = evaluate(A, env); b = evaluate(Bt, env); } catch { return false; }
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (!close(a, b, 1e-9)) return false;
    seen++;
  }
  return seen >= 3;
}
function formulaLine(text) {
  const t = clean(String(text ?? '')).replace(/[.;]+$/, '').trim().replace(/^(?:formula|rule|sum formula|compound interest(?: formula)?|cosine rule|sine rule|geometric series|arithmetic series|conditional probability)\s*[:\-]\s*/i, '');
  if (!t || t.length > 100 || /[<>≤≥≈;:,]/.test(t) || /\s[A-Za-z]{3,}\s/.test(t.replace(FN_WORDS, ' '))) return null;
  const eq = t.split('=');
  if (eq.length !== 2) return null;
  const label = squash(eq[0]), rhs = eq[1].trim();
  if (!label || !rhs) return null;
  const compact = squash(rhs).replace(/\^\(?([a-z])\)?/g, '^$1');
  // the cosine rule, three forms
  if (/^cos[A-C]$/.test(label)) {
    const v = label[3], others = ['A', 'B', 'C'].filter(x => x !== v).map(x => x.toLowerCase()), vs = v.toLowerCase();
    const std = `(${others[0]}^2+${others[1]}^2-${vs}^2)/(2*${others[0]}*${others[1]})`;
    if (rhsEquivalent(rhs.replace(/\s*[x×]\s*/g, '*').replace(/(\d)\s+(?=[a-z(])/g, '$1*'), std, null)) return { name: 'the cosine rule' };
    return null;
  }
  if (/^[a-c]\^2$/.test(label)) {
    const v = label[0], others = ['a', 'b', 'c'].filter(x => x !== v), V = v.toUpperCase();
    const std = `${others[0]}^2+${others[1]}^2-2*${others[0]}*${others[1]}*cos(${V})`;
    if (rhsEquivalent(rhs.replace(/\bcos\s*([A-C])\b/g, 'cos($1)').replace(/\s*[x×]\s*/g, '*'), std, null)) return { name: 'the cosine rule' };
    return null;
  }
  for (const f of FORMULAS) {
    if (!f.rhs || !f.label.test(label)) continue;
    if (rhsEquivalent(rhs.replace(/\s*[x×]\s*/g, '*'), f.rhs, f.vars)) return { name: f.name };
  }
  return null;
}
function sineRuleLine(text) {
  const t = clean(String(text ?? '')).replace(/[.;]+$/, '').replace(/^(?:sine rule|by the sine rule)\s*[:\-]?\s*/i, '').trim();
  const m = /^sin\s*([A-C])\s*\/\s*([a-c])\s*=\s*sin\s*([A-C])\s*\/\s*([a-c])$/.exec(t) || /^([a-c])\s*\/\s*sin\s*([A-C])\s*=\s*([a-c])\s*\/\s*sin\s*([A-C])$/.exec(t);
  if (!m) return null;
  const pairs = m.length === 5 && /^sin/.test(t) ? [[m[1], m[2]], [m[3], m[4]]] : [[m[2], m[1]], [m[4], m[3]]];
  if (!pairs.every(([ang, side]) => ang.toLowerCase() === side) || pairs[0][0] === pairs[1][0]) return null;
  return { name: 'the sine rule' };
}
function probabilityRule(text) {
  const t = squash(clean(String(text ?? '')).replace(/[.;]+$/, '').replace(/\band\b/gi, '∩')).replace(/\|/g, '|');
  const m = /^P\(([A-Z])\|([A-Z])\)=P\(([A-Z])∩([A-Z])\)\/P\(([A-Z])\)$/.exec(t);
  if (m && m[1] === m[3] && m[2] === m[4] && m[2] === m[5]) return { name: 'the conditional probability formula' };
  const m2 = /^P\(([A-Z])\|([A-Z])\)=P\(([A-Z])∩([A-Z])\)\/P\(([A-Z])\)$/.exec(t.replace(/P\(([A-Z])∩([A-Z])\)/, (s, a, b) => `P(${a}∩${b})`));
  return m2 && m2[2] === m2[5] && ((m2[1] === m2[3] && m2[2] === m2[4]) || (m2[1] === m2[4] && m2[2] === m2[3])) ? { name: 'the conditional probability formula' } : null;
}

// ── quantities the question fixes: a series, a probability from stated counts, a compound-interest amount ────────────────────────────
// `S_3`, `T_19`, `P(A and B)`, `A`, `Interest`: a name whose value the PROMPT alone fixes. Used as the first side of a chain, so a closed expression after it is compared with that value.
const plainPrompt = prompt => String(prompt ?? '').replace(/\\\$/g, '\u0001').replace(/\$\$?([^$]+)\$\$?/g, (_, t) => ` ${texIneq(t) ?? t} `).replace(/\u0001/g, '$').replace(/\*\*/g, '').replace(/\s+/g, ' ');
const numIn = s => Number(String(s).replace(/[,\s]/g, ''));
// A number read from the prompt is read exactly or not at all: a decimal, a negative, a fraction `a/b` (also `\frac{a}{b}` and `(a)/(b)`); anything stuck to it (`/`, `^`, `√`, `π`, `%`,
// a letter, a bracket, a second digit group as in a mixed number) makes the quantity unknown, and a world with an unknown quantity ticks and crosses nothing.
const NUMX = String.raw`(-?\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?`;
const unbracket = p => p.replace(/\(\s*(-?\d+(?:\.\d+)?)\s*\)/g, '$1').replace(/\(\s*(-?\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?)\s*\)/g, '$1');
/** The exact value of the number a regex match ends with (groups g, g+1 are numerator and denominator), or null when anything is stuck to it. */
function exactNum(p, m, g) {
  const end = m.index + m[0].length, start = m.index + m[0].indexOf(m[g]);
  const next = p.slice(end).match(/^\s*(.)/)?.[1] ?? '', after = p.slice(end, end + 2);
  if (/^[\/^√π%(]/.test(next) || /^[A-Za-z]/.test(p.slice(end)) || /^\.\d/.test(after) || (/^\s+\d/.test(p.slice(end)) && !/^\s+\d+\s*(?:cm|m|km|mm|units?|years?|terms?)\b/.test(p.slice(end)))) return null;
  if (/[\/^√π\d.]$/.test(p.slice(0, start).trimEnd()) && !/[=:\s]$/.test(p.slice(0, start).slice(-1))) return null;
  const a = Number(m[g]), d = m[g + 1] === undefined ? 1 : Number(m[g + 1]);
  return d === 0 ? null : a / d;
}
/** Exactly one `prefix number` in the prompt, read exactly: its value; null when there is none, two, or one that is not certain. */
function soleNum(p, prefix) {
  const ms = [...p.matchAll(new RegExp(`${prefix}\\s*(?:is|of|=|:)?\\s*(?:[a-z]\\s*=\\s*)?${NUMX}`, 'gi'))];
  return ms.length === 1 ? exactNum(p, ms[0], ms[0].length - 2) : null;
}
function seriesWorld(prompt) {
  const raw = String(prompt ?? '');
  // sigma notation: \sum_{k=1}^{N} f(k)
  if ((raw.match(/\\sum/g) || []).length > 1) return null;
  const sg = /\\sum_\{?\s*([a-z])\s*=\s*1\s*\}?\^\{?\s*(\d+)\s*\}?\s*(.+?)(?:\$|\.?$)/.exec(raw.replace(/\\displaystyle/g, ''));
  if (sg) {
    const k = sg[1];
    const body = sg[3].replace(/\\cdot|\\times/g, '*').replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/[{}]/g, m => (m === '{' ? '(' : ')')).replace(/\$.*$/, '').replace(/[.]+$/, '').trim();
    if (/\\/.test(body) || !body) return null;
    let ast; try { if (ambiguousForms(body).length) return null; ast = parse(normalize(body)); } catch { return null; }
    if (!ast || ast.t === 'equation' || [...variablesOf(ast)].some(x => x !== k)) return null;
    const t = n => evaluate(ast, { [k]: n });
    return { N: Number(sg[2]), T: n => t(n), S: n => { let s = 0; for (let i = 1; i <= n; i++) s += t(i); return s; } };
  }
  const p = unbracket(plainPrompt(raw));
  const A = soleNum(p, 'first term'), D = soleNum(p, 'common difference'), Rr = soleNum(p, 'common ratio');
  const stated = n => n !== null && Number.isFinite(n);
  const geo = /\bgeometric\b/i.test(p), ari = /\barithmetic\b/i.test(p);
  if (stated(A) && stated(D) && !/common ratio/i.test(p) && !geo) return { T: n => A + (n - 1) * D, S: n => (n / 2) * (2 * A + (n - 1) * D) };
  if (stated(A) && stated(Rr) && !/common difference/i.test(p) && !ari) return { T: n => A * Rr ** (n - 1), S: n => (Rr === 1 ? A * n : A * (Rr ** n - 1) / (Rr - 1)) };
  const lm = [...p.matchAll(/(?:series|sequence)\s*(-?\d+(?:\.\d+)?)\s*\+\s*(-?\d+(?:\.\d+)?)\s*\+\s*(-?\d+(?:\.\d+)?)\s*\+/gi)];
  if (lm.length === 1 && !/[\/^√π%]/.test(p.slice(lm[0].index + lm[0][0].length, lm[0].index + lm[0][0].length + 2)) && !/[\/^√π]\s*$/.test(p.slice(0, lm[0].index + lm[0][0].indexOf(lm[0][1]) ))) {
    const [x, y, z] = [Number(lm[0][1]), Number(lm[0][2]), Number(lm[0][3])];
    if (ari && !geo) { const Dd = y - x; if (close(z - y, Dd)) return { T: n => x + (n - 1) * Dd, S: n => (n / 2) * (2 * x + (n - 1) * Dd) }; }
    if (geo && !ari && x !== 0) { const R = y / x; if (close(z / y, R)) return { T: n => x * R ** (n - 1), S: n => (R === 1 ? x * n : x * (R ** n - 1) / (R - 1)) }; }
  }
  return null;
}
const cleanCount = (p, m, idx, pct = false) => { const s = m.index + m[0].indexOf(m[idx]), e = s + m[idx].length; return !/[\/^√π.\-\d]$/.test(p.slice(Math.max(0, s - 1), s)) && !(pct ? /^\s*%\s*[\/^√π%.\d]/ : /^[\/^√π%.]/).test(p.slice(e)) && !/^\s*\d/.test(p.slice(pct ? e + p.slice(e).indexOf('%') + 1 : e)); };
function probabilityWorld(prompt) {
  const p = plainPrompt(prompt);
  const tots = [...p.matchAll(/(?:group|class|among|of)\s+(?:of\s+)?(\d+)\s+(?:students|people|children|pupils|customers|candidates|members|adults)/gi)];
  if (tots.length !== 1 || !cleanCount(p, tots[0], 1)) return null;
  const N = Number(tots[0][1]);
  const counts = {};
  for (const m of p.matchAll(/(\d+)\s+(?:[A-Za-z]+\s+){1,3}?\(\s*([A-Z])\s*\)/g)) { if (!cleanCount(p, m, 1) || counts[m[2]] !== undefined) return null; counts[m[2]] = Number(m[1]); }
  const boths = [...p.matchAll(/(\d+)\s+(?:[A-Za-z]+\s+)?both/gi)];
  const letters = Object.keys(counts);
  if (letters.length !== 2 || boths.length !== 1 || !cleanCount(p, boths[0], 1) || /%/.test(p)) return null;
  const [X, Y] = letters, n = { [X]: counts[X], [Y]: counts[Y] }, nb = Number(boths[0][1]);
  if (!(N > 0 && nb <= Math.min(n[X], n[Y]) && n[X] <= N && n[Y] <= N)) return null;
  return { N, n, nb, X, Y };
}
/** The value a label stands for from the prompt alone, or null: `S_3`, `T_5`, `P(B)`, `P(A and B)`, `P(A | B)`, `P(A or B)`. */
function labelValueOf(label, prompt, memo) {
  const L = squash(label).replace(/[{}]/g, '');
  const key = String(prompt ?? '');
  const w = (memo.get(key) ?? (() => { const o = { series: (() => { try { return seriesWorld(prompt); } catch { return null; } })(), prob: (() => { try { return probabilityWorld(prompt); } catch { return null; } })() }; memo.set(key, o); return o; })());
  let m;
  if (/^(?:A|FV|Amount|Total|Interest|I)$/.test(L)) { const c = compoundWorld(prompt); if (c) return { v: /^(?:Interest|I)$/.test(L) ? c.A - c.P : c.A, loose: true }; }
  // a bare S, Sum or Total may mean an area, a distance, a running total: it is ticked when it is the sum the question states, and never crossed
  if (w.series && w.series.N && /^(?:S|Sum|Total)$/.test(L) && !(L === 'S' && USES_S.test(plainPrompt(prompt)))) { const v = w.series.S(w.series.N); return Number.isFinite(v) ? { v, loose: true } : null; }
  if (w.series && (m = /^([ST])_?(\d{1,3})$/.exec(L)) && !new RegExp(`(?<![A-Za-z_\\\\])${m[1]}(?:(?![A-Za-z_0-9])|_[{(]?\\d)`).test(plainPrompt(prompt))) { const n = Number(m[2]); const v = m[1] === 'S' ? w.series.S(n) : w.series.T(n); return Number.isFinite(v) ? { v } : null; }
  if (w.prob && (m = /^P\(([A-Z])(?:(?:and|∩)([A-Z])|(?:or|∪)([A-Z])|\|([A-Z]))?\)$/.exec(L))) {
    const { N, n, nb, X, Y } = w.prob;
    const ev = c => (c === X || c === Y ? n[c] : null);
    if (m[2]) { const a = [m[1], m[2]].sort().join(''); return a === [X, Y].sort().join('') ? { v: nb / N, loose: true } : null; }
    if (m[3]) { const a = [m[1], m[3]].sort().join(''); return a === [X, Y].sort().join('') ? { v: (n[X] + n[Y] - nb) / N, loose: true } : null; }
    if (m[4]) { const a = [m[1], m[4]].sort().join(''); return a === [X, Y].sort().join('') && ev(m[4]) ? { v: nb / ev(m[4]), loose: true } : null; }
    return ev(m[1]) !== null ? { v: ev(m[1]) / N, loose: true } : null;
  }
  return null;
}
function compoundWorld(prompt) {
  const p = plainPrompt(prompt);
  const dollars = [...p.matchAll(/\$\s*(\d[\d,]*(?:\.\d+)?)/g)], rates = [...p.matchAll(/(\d+(?:\.\d+)?)\s*%/g)], years = [...p.matchAll(/(?:after|for|over)\s+(\d+)\s+years?/gi)];
  if (dollars.length !== 1 || rates.length !== 1 || years.length !== 1 || !/compound/i.test(p) || /monthly|quarterly|half[- ]year|daily|weekly|fortnight|each (?:month|year)|per month|\b(?:months?|weeks?|days?)\b/i.test(p)) return null;
  if (/\b(?:rate|opening|how many years|how long|deposit)\b/i.test(p)) return null;
  if (!cleanCount(p, rates[0], 1, true) || !cleanCount(p, years[0], 1) || /^[\/^√π]/.test(p.slice(dollars[0].index + dollars[0][0].length))) return null;
  const P = numIn(dollars[0][1]), r = Number(rates[0][1]) / 100, n = Number(years[0][1]);
  if (!(P > 0 && r > 0 && n > 0 && n <= 60)) return null;
  return { P, A: P * (1 + r) ** n };
}

// ── the pass ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const candidateOf = (l, i, open) => !!l && l.status === 'note' && open(l, i) && !l.unread && !l.unreadable && l.context !== true && !l.candidate && !l.slipFollow;

/**
 * @param q      the question (an Australian Years 11-12 question only; any other is returned untouched)
 * @param lines  the report's lines, in order
 * @param limit  lines at or after this index are never touched (the first cross)
 * @param open   (l, i) => may this line take a new tick? Notes only.
 * @param opts   { cross: may this page be told a cross } (default true)
 */
export function pageProofs5(q, lines, limit, open, opts = {}) {
  if (!australianQuestion(q) || !Array.isArray(lines)) return { lines, n: 0 };
  const canCross = opts.cross !== false;
  const out = lines.slice();
  let n = 0;
  const stop = Math.min(limit, lines.length);
  const prompt = String(q?.prompt ?? '');
  const mode = angleModeOf(prompt);
  const bank = typeof q._bank === 'string';
  let worlds; const worldsOf = () => { if (worlds === undefined) { try { worlds = trianglesOf(prompt); } catch { worlds = []; } } return worlds; };
  let pIneq; const promptIneqOf = () => { if (pIneq === undefined) { try { pIneq = promptIneq(prompt); } catch { pIneq = null; } } return pIneq; };
  const pageText = lines.slice(0, stop).map(l => String(l?.text ?? ''));
  const trusted = new Set();
  // A rounded value is true under the same rules the rest of the marker uses (provedLines.proveRounded): the question asks no exact value, the places shown are at least the places
  // asked (three significant figures when nothing is asked), a finite decimal is never rounded under an equals sign, and every number of the calculation is one the question gives or an
  // earlier line reached, so a slipped operand never hides behind a rounding. Without the marker's helpers nothing is read as rounded.
  const known = typeof opts.knownNumbers === 'function' ? opts.knownNumbers(q).slice() : [];
  const learn = text => { for (const side of String(text ?? '').replace(/[≈≃]/g, '=').split('=')) { const info = (() => { try { return sideInfo(side.trim(), mode, null); } catch { return null; } })(); if (info) known.push(info.v); } };
  lines.forEach((l, i) => { if (i < stop && l && l.status === 'ok') learn(l.text); });
  const want = typeof opts.precisionOf === 'function' ? opts.precisionOf(q) : null;
  const sigOf = t => String(t).replace(/^-/, '').replace('.', '').replace(/^0+/, '').length;
  const terminating = v => { for (let k = 0; k <= 8; k++) { const x = Math.abs(v) * 10 ** k; if (Math.abs(x - Math.round(x)) < 1e-7) return true; } return false; };
  const roundPolicy = (a, b, av, approx) => {
    if (!want || want.exact) return false;
    if (!approx && terminating(av)) return false;
    if (!a.env && !a.quantity) { const nums = [...String(a.text).matchAll(/\d+(?:\.\d+)?/g)].map(m => Number(m[0])); if (!nums.length || nums.some(x => !known.some(k => close(k, x)))) return false; }
    if (want.dp !== undefined) return b.dp >= want.dp;
    if (want.sf !== undefined) return sigOf(b.text) >= want.sf;
    return sigOf(b.text) >= 3;
  };
  for (let i = 0; i < stop; i++) {
    const l = out[i];
    if (!candidateOf(l, i, open)) continue;
    const text = String(l.text ?? '');
    if (text.length > MAXC * 2) continue;
    let res = null;
    try {
      // A. an inequality, or the roots of the one above
      const S = readIneq(text);
      if (S || ROOTWORD.test(clean(text)) || rootsLineOf(text)) {
        const P = promptIneqOf();
        let skipped = false;
        const ref = (() => {
          for (let j = i - 1; j >= 0; j--) {
            const lj = out[j];
            if (!lj || lj.status === 'break') return null;
            const tj = String(lj.text ?? '');
            const sj = readIneq(tj);
            // a restated line is the question's own inequality only when it says exactly what the question says; any other statement kept out of the working (a condition) is not a step
            if (sj && lj.context === true) { if (P && compareSets(P, sj)?.same) { trusted.add(j); return { S: sj, j }; } continue; }
            // only a line proved against the question (or against such a line) is a reference: an inequality nobody verified is not one more line can be said to match
            if (sj) { if (P && !trusted.has(j) && compareSets(P, sj)?.same) trusted.add(j); if (trusted.has(j)) return { S: sj, j }; skipped = true; continue; }
            if (lj.context === true || isProse(tj) || ROOTWORD.test(clean(tj)) || (lj.status === 'ok' && rootsLineOf(tj))) continue;
            return null;
          }
          return P ? { S: P, j: -1 } : null;
        })();
        if (ref && S) {
          const cmp = compareSets(ref.S, S);
          if (cmp && cmp.same) {
            res = ref.S.key !== S.key ? (() => { const d = describeStep(ref.S, S); return tick(l, CLASS5.step, d.says, d.sentence); })() : tick(l, CLASS5.step, 'Same solutions as the line above', 'Correct: this line states the same inequality as the line above.');
            if (ref.j === -1 || trusted.has(ref.j)) trusted.add(i);
          } else if (cmp && cmp.diff && canCross && !skipped && (ref.j === -1 || trusted.has(ref.j)) && !pageText.slice(0, i + 1).some(tx => CASEWORDS.test(tx))) {
            const a = relOf(ref.S), b = relOf(S);
            // a different set is a wrong rewrite when neither set holds the other (a sign not reversed, a complement), or when both lines are one plain inequality (a solved form of a linear step)
            const linear = p => { const co = fitPoly(gOf(p, ref.S.v)); return !!co && co.length <= 2; };
            const wrongRewrite = (!cmp.bContainsA && !cmp.aContainsB) || (a && b && linear(a) && linear(b));
            if (wrongRewrite) {
              let sign = null;
              if (a && b) {
                const ga = gOf(a, ref.S.v), gb = gOf(b, S.v);
                const ratios = [-3.7, -1.3, 0.6, 2.9, 5.1].map(x => { const va = ga(x); return Math.abs(va) > 1e-9 ? gb(x) / va : NaN; }).filter(Number.isFinite);
                if (ratios.length >= 4 && ratios.every(r => close(r, ratios[0], 1e-7)) && ratios[0] < 0 && a.rel === b.rel) sign = ratios[0];
              }
              const w = niceWitness(cmp.diff), at = `${S.v} = ${show(w)}`;
              const hold = cmp.diff.a ? 'satisfies the line above but not this line' : 'satisfies this line but not the line above';
              const note = sign !== null
                ? `Multiplying or dividing both sides by a negative number reverses the sign, and it is not reversed here: ${at} ${hold}, so the two lines do not have the same solutions.`
                : `This line does not have the same solutions as the line above: ${at} ${hold}.`;
              const fixed = sign !== null && b ? text.replace(/<=|>=|≤|≥|<|>/, m => ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=', '≤': '≥', '≥': '≤' }[m])) : null;
              res = cross(l, note, fixed ? clean(fixed) : null);
            }
          }
        } else if (ref && !S) {
          const R = rootsLineOf(text);
          if (R && R.kw && R.v === ref.S.v) {
            const crit = criticalsOf(ref.S);
            const zeros = [];
            if (crit) { for (const g of ref.S.groups) for (const p of g) { const gf = gOf(p, ref.S.v); for (const x of crit) if (Math.abs(gf(x)) <= 1e-7 * Math.max(1, Math.abs(x))) zeros.push(x); } }
            const z = uniq(zeros);
            if (crit && z.length && z.length === R.vals.length && z.every((x, k) => close(x, R.vals[k], 1e-6))) {
              const list = z.map(x => show(Number(x.toFixed(6)))).join(' and ');
              res = tick(l, CLASS5.boundary, `The values where the line above changes: ${list}`, `Correct: ${list} ${z.length === 1 ? 'is the one value' : 'are the only values'} where the two sides of the line above are equal, which is where its solutions begin or end.`);
            }
          }
        }
      }
      // B and C. a chain of values (labels and angles read in the question's own unit)
      if (!res && !S) {
        let prevChain = null;
        for (let j = i - 1; j >= 0; j--) { const lj = out[j]; if (!lj || lj.context === true) continue; if (lj.status === 'break') break; prevChain = { text: String(lj.text ?? '') }; break; }
        const r = judgeChain(text, prevChain, mode, worldsOf(), { roundPolicy, bank, wq: label => { try { return labelValueOf(label, prompt, WORLD_MEMO); } catch { return null; } } });
        const withWorld = r && r.world;
        if (r && r.verdict === 'ok') res = tick(l, CLASS5.evaluated, withWorld ? `${r.says}, for the triangle` : r.says, withWorld ? `${r.sentence} The letters stand for the sides and angles of the triangle in the question.` : r.sentence);
        else if (r && r.verdict === 'wrong' && canCross) res = cross(l, r.note, r.corrected);
        if (!res) {
          const f = formulaLine(text) || sineRuleLine(text) || probabilityRule(text);
          if (f) res = tick(l, CLASS5.formula, `This is ${f.name}`, `Correct: this line states ${f.name}. It was checked against the standard form by computing both at several values.`);
        }
      }
    } catch { res = null; }
    if (!res) continue;
    out[i] = res;
    n++;
    if (res.status === 'break') break;
    if (res.status === 'ok') learn(text);
  }
  return { lines: n ? out : lines, n };
}
