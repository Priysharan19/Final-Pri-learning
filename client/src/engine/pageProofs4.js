// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Pri Learning · the fourth page-proof pass: a value stated with no relation to check
// (27 November 2026, Prithagoras edition; owner rule: nothing "not checked" on a correct page, and never a wrong line ticked or neutralised)
//
// A worked page is full of lines that are only a value, or a short list of values, with no `=` and nothing to compare: the sides of a triangle written out
// (`4, 3, 5`), the number a table needs (`12`), the value of the line above carried over (`24.4` under `(122/5)`). Such a line is neither true nor false on
// its own, so the older passes leave it a note ("not checked"), which on a correct page is the wrong thing to say.
//
// Two things are said here, each only when it can be proved or when nothing the engine can compute says otherwise:
//   equal-to-line-above   the line is one number and the line above is a letter-free expression (or ends on one) that comes to that very number, exact to
//                         1e-12 (a rounded value is not equal): a TICK, the continuation the line above begins
//   stated-value          the line is a number, a number with a unit or degree sign, a letter-free expression, or a short list of those, and nothing here
//                         contradicts it: NEUTRAL (context), never a tick and never a mark. The page says "A value stated without working".
// The rule: neutral ONLY when the engine has nothing to compute the value against. Where it can compute, a mismatch is never neutral:
//   · the line above ends in a value (an expression not yet worked out, or a chain result): a single value must be that value (tick, when it is not a word-for-word
//     repeat) or a correct rounding of it (neutral); any other number stays a note, and so does a LIST under such a line;
//   · the last line of the page is neutral only when the server's own answer check accepts it (a list is checked as a list); no check, no neutral;
//   · a unit, a degree sign or a percent is stripped and the number is judged by the same rules as a plain number;
//   · the line is a labelled value (`d = 4`), a point (`(3, 0)`), a relation, a word sentence: never read here.
// Only an Australian Years 11-12 question (australianQuestion) ever reaches this pass.
// Nothing here reads the worked solution, the hints or the traps. Nothing is ever crossed. Display only: no mark reads these lines. Pure, deterministic.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { valueOfSide, australianQuestion } from './pageProofs3.js';
import { clean, lead } from './pageProofs.js';
import { joinGroupedNumbers } from './groupedNumber.js';   // one reading of a thousands separator, shared with the final-answer pickup and the line recognisers

export const CLASS4 = Object.freeze({ stated: 'stated-value', equal: 'equal-to-line-above' });
export const NEUTRAL4 = Object.freeze(new Set([CLASS4.stated]));

const MAX_CHARS = 120;
const same = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b));
const UNIT = /\s*(?:%|cm²|cm³|m²|m³|cm|mm|km|kg|mL|ml|L|m|g|s|min|h|units?|°C|\$)$/;
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;
const decimals = t => { const m = /\.(\d+)$/.exec(String(t).trim()); return m ? m[1].length : 0; };

/** { v, plain, unit, dp } for one item that is a number, a number with a unit, or a letter-free expression; null for anything else. `v` is the bare number (an angle in degrees). */
function itemValue(raw) {
  let t = String(raw ?? '').trim().replace(/[.;]+$/, '').trim();
  if (!t || t.length > MAX_CHARS) return null;
  if (/[=<>≤≥≠≈≃~:;±⇒⟹→∫|{}\\]|=>|->|\bor\b|\band\b/i.test(t)) return null;
  t = joinGroupedNumbers(t.replace(/^\$\s*/, ''));
  const u = UNIT.exec(t);
  if (u && u.index > 0 && PLAIN_NUMBER.test(t.slice(0, u.index).trim())) { const n = t.slice(0, u.index).trim(); return { v: Number(n), plain: true, unit: u[0].trim(), dp: decimals(n) }; }
  if (PLAIN_NUMBER.test(t)) return { v: Number(t), plain: true, unit: null, dp: decimals(t) };
  const deg = /^(-?\d+(?:\.\d+)?)\s*°$/.exec(t);
  if (deg) return { v: Number(deg[1]), plain: true, unit: '°', dp: decimals(deg[1]) };
  const counted = t.replace(/(?<=\d)\s*C\s*(?=\d)/g, '*');
  if (/[A-Za-z]/.test(counted.replace(/\b(?:sqrt|pi|sin|cos|tan|sec|cosec|csc|cot|ln|log|exp|arcsin|arccos|arctan)\b|π|√/g, ''))) return null;
  if (!/\d/.test(t) && !/^(?:π|pi)$/.test(t)) return null;
  const r = valueOfSide(t);
  if (!r) return null;
  // an expression of degrees comes back in radians: its value is read in degrees, as the bare angles round it are written
  const inDegrees = /°/.test(t) && !/(?<![A-Za-z])(?:sin|cos|tan|sec|cosec|csc|cot)\b/.test(t);
  return { v: inDegrees ? r.v * 180 / Math.PI : r.v, plain: false, unit: inDegrees ? '°' : null, dp: 0 };
}

/** The items of a line that is only values: [{ v, plain, unit, dp }, ...] (one item for a single value), or null. */
export function valuesOf(text) {
  const t = lead(String(text ?? '')).replace(/[.]+$/, '').trim();
  if (!t || t.length > MAX_CHARS) return null;
  if (/^[(\[]\s*[^()\[\]]*,\s*[^()\[\]]*[)\]]$/.test(t)) return null;
  const pieces = [];
  let depth = 0, cur = '';
  for (const c of t) {
    if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--;
    if (depth === 0 && c === ',') { pieces.push(cur); cur = ''; continue; }
    cur += c;
  }
  pieces.push(cur);
  if (pieces.length === 2 && /^\s*\d{1,3}\s*$/.test(pieces[0]) && /^\d{3}(?:\.\d+)?\s*$/.test(pieces[1])) { const one = itemValue(`${pieces[0].trim()}${pieces[1].trim()}`); return one ? [one] : null; }
  if (pieces.length > 12 || pieces.some(p => !p.trim())) return null;
  const expand = p => {
    const m = /^(.*?)±(.*)$/.exec(p.trim());
    if (!m || /±/.test(m[2])) return [p];
    const a = m[1].trim(), b = m[2].trim();
    return a ? [`${a}+${b}`, `${a}-${b}`] : [b, `-${b}`];
  };
  const items = pieces.flatMap(expand).map(itemValue);
  return items.some(x => x === null) ? null : items;
}

/** What the line above ends on, as a number: { v, open, dp } where `open` is true when it ends on an expression not yet worked out. null when it ends on nothing computable. */
export function aboveValue(text) {
  const t = joinGroupedNumbers(lead(String(text ?? '')).replace(/[.]+$/, '')).trim();
  if (!t || t.length > MAX_CHARS * 2 || /[<>≤≥≠≈≃~:;±⇒⟹→∫,]|=>|->/.test(t)) return null;
  const sides = t.split('=').map(s => s.trim());
  if (sides.some(s => !s)) return null;
  const x = itemValue(sides[sides.length - 1]);
  if (!x) return null;
  return { v: x.v, open: !x.plain, dp: x.dp };
}

const roundsTo = (v, shown, dp) => dp < 12 && Math.abs(Number(v.toFixed(dp)) - shown) <= 1e-12 * Math.max(1, Math.abs(shown));
const note4 = (kind, v) => (kind === 'equal'
  ? `Correct: this is the value of the line above, ${fmt(v)}, carried on.`
  : 'A value stated without working: Pri cannot check it.');
const fmt = v => String(Number(v.toPrecision(12)));
const squash = t => String(t ?? '').replace(/\s+/g, '').replace(/[.]+$/, '');

/**
 * @param q      the question (an Australian Years 11-12 question only; any other is returned untouched)
 * @param lines  the report's lines, in order
 * @param limit  lines at or after this index are never touched (the first cross)
 * @param open   (l, i) => may this line take a new tick? Notes only.
 * @param ctx    { accepts(text) } the server's own answer check; without it the last line is never neutral
 */
export function pageProofs4(q, lines, limit, open, ctx = null) {
  if (!australianQuestion(q)) return { lines, n: 0 };
  const out = lines.slice();
  let n = 0;
  const stop = Math.min(limit, lines.length);
  const accepts = ctx && typeof ctx.accepts === 'function' ? t => { try { return ctx.accepts(t) === true; } catch { return false; } } : null;
  const lastIdx = (() => { for (let k = lines.length - 1; k >= 0; k--) { const t = String(lines[k]?.text ?? '').trim(); if (t) return k; } return -1; })();
  for (let i = 0; i < stop; i++) {
    const l = lines[i];
    // only an unjudged note: a note the marker gave a state of its own (an incomplete list of roots, a candidate, a slip follow-on) keeps what it says
    if (!l || l.status !== 'note' || !open(l, i) || l.unread || l.unreadable || l.context === true || (l.state !== undefined && l.state !== 'unverified')) continue;
    const items = valuesOf(l.text);
    if (!items) continue;
    const single = items.length === 1 ? items[0] : null;
    const prev = i > 0 ? aboveValue(lines[i - 1]?.text) : null;
    if (prev) {
      // the line above ends in a value the engine can compute: this line must be that value (a tick) or a correct rounding of it (neutral); anything else is not neutral
      if (!single) continue;
      if (same(prev.v, single.v)) {
        const repeat = squash(lines[i - 1]?.text).split('=').pop() === squash(l.text);
        if (!repeat && prev.open) { out[i] = { text: l.text, status: 'ok', state: 'arithmetic', note: note4('equal', single.v), valueChain: { rule: 'proved' }, fact: { kind: 'proved', proof: CLASS4.equal }, tickClass: CLASS4.equal }; n++; }
        continue;
      }
      if (!roundsTo(prev.v, single.v, single.dp) || (!prev.open && !(single.dp < prev.dp))) continue;
    }
    // the last line of the page: only what the server's own answer check accepts
    if (i === lastIdx) {
      if (!accepts) continue;
      const as = items.length === 1 ? String(items[0].v) : items.map(x => String(x.v)).join(', ');
      if (!accepts(as)) continue;
    }
    out[i] = { text: l.text, status: 'note', state: 'unverified', unverified: true, context: true, note: note4('stated'), tickClass: CLASS4.stated };
    n++;
  }
  return { lines: n ? out : lines, n };
}
