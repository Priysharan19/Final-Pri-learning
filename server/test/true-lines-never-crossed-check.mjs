// Pri Learning · an authored TRUE line is never crossed (the first marking invariant), pinned on the eleven units that main crossed.
//
// A coverage measurement (tools/annotation-coverage.mjs, PR 1141) fed each worked solution to the marker as a page, and eleven units came back with a
// line the author wrote true CROSSED: generated y11-trigfunc d4 (form d80e134), y11-sine-cosine-rule d2 (2fa9877), y11-trig-ident d2 and d4, and the
// bank parts A11-T1-018, A11-T2-069, X11-T1-025, A11-C1-043, A11-F1-016(i), A11-F1-021(i), A12-C2-009. Five root causes, each fixed where it starts:
//   1. an angle question's line `sin B = 0.96` was evaluated with B = 106 in RADIANS (expr.equationHoldsNear reads trig in degrees when the question
//      asks an angle in degrees: meta.angle);
//   2. an angle alone on a line (the reference angle 45°, the turn 360°, an end of the interval 0°) was crossed as a wrong ROOT; and a list of angles
//      under a question that asks for lengths (`30°, 60°, 90°`) was crossed as wrong roots (checker.anglesInTheWorking);
//   3. a root of the question's own equation that lies outside the stated interval (`240°, 300°` for sin θ = -√3/2 on -180° to 180°) was crossed
//      as "does not solve the original equation" (checker.rootOutsideInterval);
//   4. `x = (-3 ± √17)/4` was never read as the candidate roots it names, so the root the next line rejects was crossed (checker.namedRoots);
//   5. a bare expression in the answer's letters was crossed as a slip when it is a factor of the answer (60 - 2x into 60x - 2x^2), the function the
//      question differentiates (ln(√(x²+4)/x) rewritten), or the multiplier of the next step (2√(x+1)), each now proved, never guessed.
// Part 1 marks the committed pages (server/test/fixtures/true-lines-never-crossed.json): no line crossed, in the report the marks read and in the one
// the page shows. Part 2 marks near-miss FALSE variants of the same pages: each is still crossed, exactly as it was on main.
//
//   node server/test/true-lines-never-crossed-check.mjs
import './support/hermetic.mjs';
import { readFileSync } from 'node:fs';
process.env.PRI_EDITION = 'prithagoras';

const { MARKER_OPS, markerView } = await import('../platform/markerOps.js');
const G = await import('../../client/src/engine/generators/index.js');
await G.loadAllBanks();
const pack = await import('../platform/qbankPack.js');
await pack.ensureQbank({ ...process.env, PRI_EDITION: 'prithagoras' }, { strict: true });

let pass = 0; const failures = [];
const ok = (c, l) => { if (c) pass++; else failures.push(l); };

const fx = JSON.parse(readFileSync(new URL('./fixtures/true-lines-never-crossed.json', import.meta.url), 'utf8')).pages;
const questionOf = p => markerView(p.generator ? { ...G.generateQuestion(p.generator, p.difficulty, p.seed), _marking: 'final-answer-only' } : (p.worked ? pack.qbankManualQuestion(p.bank, 17) : pack.qbankEntryQuestion(p.bank, 17)));
const mark = (p, lines) => {
  const q = questionOf(p);
  const r = MARKER_OPS.practice({ q: p.worked ? { ...q, _bankWorked: true } : q, answer: p.answer, working: lines.join('\n'), ...(p.latex && p.latex.length && lines === p.lines ? { workingLatex: p.latex } : {}), evidenceIfWrong: true, policy: { methodMarks: true } }, () => {});
  return { raw: r.evidence?.stepReport?.lines || [], shown: (r.evidence?.shownReport || r.evidence?.stepReport)?.lines || [] };
};
const crossed = rows => rows.map((l, i) => (l?.status === 'break' ? i : -1)).filter(i => i >= 0);

// ── Part 1: the authored true pages ──────────────────────────────────────────
const units = new Set();
for (const p of fx) {
  units.add(p.unit);
  const r = mark(p, p.lines);
  ok(r.shown.length === p.lines.length, `${p.unit} ${p.seed ?? ''}: the page judges every line`);
  ok(crossed(r.raw).length === 0, `${p.unit} ${p.seed ?? ''}: the report the marks read crosses ${JSON.stringify(crossed(r.raw).map(i => p.lines[i]))}`);
  ok(crossed(r.shown).length === 0, `${p.unit} ${p.seed ?? ''}: the page shows a cross on ${JSON.stringify(crossed(r.shown).map(i => p.lines[i]))}`);
}
ok(units.size === 11, `all eleven units are pinned (${units.size})`);

// ── Part 2: near-miss false variants stay crossed ────────────────────────────
const first = (unit, seed) => fx.find(p => p.unit === unit && (seed === undefined || p.seed === seed));
const CASES = [
  // [unit, seed, line index, the false text, the line stays crossed]
  ['y11-trigfunc:d4:d80e134', 1, 2, '50°', true],           // no root, no reference angle
  ['y11-trigfunc:d4:d80e134', 1, 2, '225°', true],          // not a reference angle, not a root of sin θ = √2/2
  ['y11-trigfunc:d4:d80e134', 1, 2, '45°, 50°', true],
  ['y11-trigfunc:d4:d80e134', 1, 2, '90°', true],
  ['y11-trig-ident:d2:69faed1', 1, 0, '10°', true],         // not a turn, not an end of the interval
  ['y11-trig-ident:d2:69faed1', 1, 1, '365°', true],
  ['y11-trig-ident:d2:69faed1', 1, 2, '250°, 300°', true],  // 250° is no root of sin θ = -√3/2
  ['y11-trig-ident:d2:69faed1', 1, 2, '240°, 310°', true],
  ['y11-trig-ident:d2:69faed1', 1, 2, '100°, -100°', true],
  ['A11-T1-018', undefined, 1, 'x = 31', true],
  ['A11-T2-069', undefined, 1, '400°', true],
  ['A11-T2-069', undefined, 1, '100°', true],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=0.69', true],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=0.5', true],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=0.9', true],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=0.97', true],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=1.2', true],
  ['X11-T1-025', undefined, 2, 'x=(-3±√(19))/4', true],
  ['X11-T1-025', undefined, 2, 'x=(3±√(17))/4', true],
  ['X11-T1-025', undefined, 2, 'x=(-3±√(17))/2', true],
  ['X11-T1-025', undefined, 2, 'x=(-3±√(17))', true],
  ['X11-T1-025', undefined, 2, 'x=0.3', true],
  ['A11-F1-016(i)', undefined, 0, '60-3x', true],
  ['A11-F1-016(i)', undefined, 0, '60+2x', true],
  ['A11-F1-016(i)', undefined, 0, 'x-2', true],
  ['A11-F1-016(i)', undefined, 0, '30-x', true],           // a true factor of 60x - 2x^2, but the page never uses it: held as before
  ['A12-C2-009', undefined, 0, '((1)/(2))ln(x^(2)+4)+ln x', true],
  ['A12-C2-009', undefined, 0, 'ln(x^(2)+4)-ln x', true],
  ['A12-C2-009', undefined, 0, '((1)/(2))ln(x^(2)+3)-ln x', true],
  ['A11-C1-043', undefined, 1, '2*sqrt(x+2)', true],
  ['A11-C1-043', undefined, 1, '3*sqrt(x+1)', true],
  ['A11-C1-043', undefined, 1, 'sqrt(x+1)', true],
  // and the true variants of the same root causes, which were crossed on main
  ['y11-trigfunc:d4:d80e134', 1, 2, '45°', false],
  ['y11-trig-ident:d2:69faed1', 1, 0, '0°', false],
  ['y11-trig-ident:d2:69faed1', 1, 1, '360°', false],
  ['y11-trig-ident:d2:69faed1', 1, 2, '240°, 300°', false],
  ['y11-sine-cosine-rule:d2:2fa9877', 12, 0, 'sin B=0.961', false],
  ['X11-T1-025', undefined, 2, 'x=(-3+√(17))/4 or x=(-3-√(17))/4', false]
];
for (const [unit, seed, at, text, stays] of CASES) {
  const p = first(unit, seed);
  const lines = p.lines.map((l, i) => (i === at ? text : l));
  const r = mark(p, lines);
  const hit = crossed(r.shown).includes(at) && crossed(r.raw).includes(at);
  if (stays) ok(hit, `${unit}: the false line ${JSON.stringify(text)} must still be crossed (crossed: shown ${JSON.stringify(crossed(r.shown))}, marks ${JSON.stringify(crossed(r.raw))})`);
  else ok(crossed(r.shown).length === 0 && crossed(r.raw).length === 0, `${unit}: the true line ${JSON.stringify(text)} must not be crossed (${JSON.stringify(crossed(r.shown))})`);
}

console.log(`${pass} checks, ${failures.length} failed`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `TRUE LINES NEVER CROSSED: FAIL ${failures.length}` : `TRUE LINES NEVER CROSSED: PASS: ${pass} checks, ${fx.length} authored pages, 11 units`);
process.exitCode = failures.length ? 1 : 0;
