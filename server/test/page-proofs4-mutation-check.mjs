// Coverage pass (R4, display only): bulk mutation scans of the fourth page pass (client/src/engine/pageProofs4.js: a value stated with no relation to check, and
// a value that continues the line above). The rule it holds: a bare value is neutral ONLY when the engine has nothing to compute it against; where it can compute,
// a mismatch is never neutral. "Computable reference" = (1) the line above ends in a value (an expression or a chain result), or (2) the line is the last line and
// the server's own answer check (server/platform/qbankMarking.js checkBankAnswer) can accept or refuse it.
//   Scan 1, single characters: over every unit of the coverage measure (the author's bank and the NSW Year 11-12 generator forms), every line the pass ticks or
//     makes neutral in the unit's own worked solution is mutated one character at a time (a digit to another digit, a digit deleted or inserted, + and - exchanged),
//     unit-bearing values and each element of a list included. A mutant that is WRONG against its computable reference (a different number that is not a correct
//     rounding of the value above; any list under such a line; a last line the answer check refuses) must never be ticked or neutralised. The line above each tick
//     is mutated too: the tick must go unless the values still agree.
//   Scan 2, value plus or minus one: for every neutralised line that HAS a computable reference, the value (and, in a list, one element at a time) is replaced by
//     value+1 and value-1 (the unit kept): the mutant must not be neutral.
//   node server/test/page-proofs4-mutation-check.mjs
import './support/hermetic.mjs';
process.env.PRI_EDITION = 'prithagoras'; delete process.env.PRI_QBANK_DIR;
const C = await import('../../tools/annotation-coverage.mjs');
const { pageProofs4, valuesOf, aboveValue } = await import('../../client/src/engine/pageProofs4.js');
const { openNote } = await import('../../client/src/engine/provedLines.js');
const { checkBankAnswer } = await import('../platform/qbankMarking.js');
const W = await C.loadWorld();
const note = text => ({ text, status: 'note', state: 'unverified', unverified: true });
const accepter = q => t => { try { return (checkBankAnswer(q, t) || {}).correct === true; } catch { return false; } };
const kind = l => (l.status === 'ok' ? 'tick' : l.status === 'note' && l.tickClass === 'stated-value' ? 'neutral' : null);
const run = (u, texts) => pageProofs4(u.view, texts.map(note), texts.length, (l, i) => openNote(l), { accepts: u.accepts }).lines.map(kind);
const rounds = (p, m, dp) => Math.abs(Number(p.toFixed(dp)) - m) <= 1e-12 * Math.max(1, Math.abs(m));
const decimals = t => { const x = /\.(\d+)\s*(?:%|°|[a-z]+)?$/i.exec(String(t).trim()); return x ? x[1].length : 0; };
function mutants(t) {
  const out = new Set();
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (/\d/.test(ch)) { for (const d of '0123456789') if (d !== ch) out.add(t.slice(0, i) + d + t.slice(i + 1)); out.add(t.slice(0, i) + t.slice(i + 1)); for (const d of '0123456789') out.add(t.slice(0, i) + d + t.slice(i)); }
    else if (ch === '+' || ch === '-') out.add(t.slice(0, i) + (ch === '+' ? '-' : '+') + t.slice(i + 1));
  }
  out.delete(t);
  return [...out];
}
// is the mutant text wrong against a computable reference? returns null when it has none (then it is only counted)
function verdict(u, L, i, m) {
  const items = valuesOf(m);
  if (!items) return null;                                           // not a bare value any more: the pass does not read it
  const above = i > 0 ? aboveValue(L[i - 1]) : null;
  if (above) {
    if (items.length !== 1) return 'wrong';
    const v = items[0].v;
    const agree = Math.abs(v - above.v) <= 1e-12 * Math.max(1, Math.abs(above.v)) || rounds(above.v, v, decimals(m));
    return agree ? 'agrees' : 'wrong';
  }
  if (i === u.lastIdx) {
    const text = items.length === 1 ? String(items[0].v) : items.map(x => String(x.v)).join(', ');
    return u.accepts(text) ? 'agrees' : 'wrong';
  }
  return null;
}
const units = [];
for (const f of C.generatedForms(W)) for (const seed of f.seeds) { const q0 = W.G.generateQuestion(f.generator, f.difficulty, seed); units.push({ view: C.markerViewOf({ ...q0, _marking: 'final-answer-only' }), toPlain: C.genToPlain }); }
for (const b of C.bankEntriesOf(W)) { if (!b.place) continue; const q = b.worked ? W.pack.qbankManualQuestion(b.entry.id, 17) : W.pack.qbankEntryQuestion(b.entry.id, 17); units.push({ view: C.markerViewOf(q), toPlain: C.bankToPlain }); }
let unitsWith = 0, ticks = 0, neutrals = 0, withRef = 0, scanned = 0, wrongMutants = 0, uncomputable = 0, plusMinus = 0, plusMinusWrong = 0; const bad = [];
for (const u of units) {
  const { lines: L } = C.authoredLines(u.view, u.toPlain);
  if (!L.length) continue;
  u.accepts = accepter(u.view);
  u.lastIdx = (() => { for (let k = L.length - 1; k >= 0; k--) if (String(L[k]).trim()) return k; return -1; })();
  const base = run(u, L);
  if (!base.some(Boolean)) continue;
  unitsWith++;
  for (let i = 0; i < L.length; i++) {
    if (!base[i]) continue;
    if (base[i] === 'tick') ticks++; else neutrals++;
    const hasRef = (i > 0 && !!aboveValue(L[i - 1])) || i === u.lastIdx;
    if (hasRef) withRef++;
    // scan 1: one character at a time, on the line and (for a tick) the line above
    for (const m of mutants(L[i])) {
      scanned++;
      const v = verdict(u, L, i, m);
      if (v === null) { uncomputable++; continue; }
      if (v !== 'wrong') continue;
      wrongMutants++;
      const got = run(u, L.map((x, j) => (j === i ? m : x)))[i];
      if (got) bad.push(`${u.view.id || u.view._bank}: ${L[i]}  ->  ${m}  [${got}]`);
    }
    if (base[i] === 'tick' && i > 0) {
      for (const m of mutants(L[i - 1])) {
        scanned++;
        const a2 = aboveValue(m), me = valuesOf(L[i])?.[0];
        if (a2 && me && Math.abs(me.v - a2.v) <= 1e-12 * Math.max(1, Math.abs(a2.v))) continue;
        wrongMutants++;
        const got = run(u, L.map((x, j) => (j === i - 1 ? m : x)))[i];
        if (got === 'tick') bad.push(`${u.view.id || u.view._bank}: above ${L[i - 1]}  ->  ${m}  keeps the tick on ${L[i]}`);
      }
    }
    // scan 2: value +1 and -1, a list one element at a time, only where the reference is computable
    if (base[i] === 'neutral' && hasRef) {
      const parts = L[i].replace(/[.]+$/, '').split(',').map(x => x.trim());
      const items = valuesOf(L[i]);
      if (!items || items.length !== parts.length) continue;
      for (let k = 0; k < parts.length; k++) {
        const mm = /^(-?\d+(?:\.\d+)?)(\s*(?:%|°|[A-Za-z²³]+)?)$/.exec(parts[k]);
        if (!mm) continue;
        for (const d of [1, -1]) {
          const nv = Number((Number(mm[1]) + d).toFixed(Math.max(0, decimals(mm[1])) || 0));
          const text = parts.map((p, j) => (j === k ? `${nv}${mm[2]}` : p)).join(', ');
          plusMinus++;
          const v = verdict(u, L, i, text);
          if (v !== 'wrong') continue;
          plusMinusWrong++;
          const got = run(u, L.map((x, j) => (j === i ? text : x)))[i];
          if (got) bad.push(`${u.view.id || u.view._bank}: ${L[i]}  ->  ${text}  [${got}] (value ${d > 0 ? '+' : '-'}1)`);
        }
      }
    }
  }
}
console.log(`PAGE PROOFS 4 MUTATION SCAN: ${units.length} units, ${unitsWith} with a line the pass ticks or neutralises; ${ticks} ticked and ${neutrals} neutral lines, ${withRef} of them with a computable reference; scan 1: ${scanned} single-character mutants, ${wrongMutants} wrong against a computable reference, ${uncomputable} with no reference to judge by (reported, not asserted); scan 2: ${plusMinus} value+-1 mutants of neutral lines, ${plusMinusWrong} wrong against a computable reference; ${bad.length} of the wrong ones ticked or neutralised`);
if (bad.length) { for (const w of bad.slice(0, 30)) console.error('  ' + w); process.exit(1); }
console.log('PAGE PROOFS 4 MUTATION: PASS');
