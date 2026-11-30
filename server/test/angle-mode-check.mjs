// Pri Learning · the angle mode of a trigonometric solution is the QUESTION's, read from the prompt alone (pageProofs3.js angleModeOf)
// 'deg' (a degree sign or "degrees", no radians), 'rad' (a pi or "radians", no degrees), else unknown. Unknown: a bare-number solution is a note, never a tick.
// Degrees: `x = 30, 150` (or 30°, 150°) for sin x = 1/2 on 0° <= x <= 360° ticks; radian values do not. Radians: pi values tick; bare degree numbers do not. Both ways, wrong-mode values never tick.
import { listedSolutions, domainOfPrompt, angleModeOf, equationRelation } from '../../client/src/engine/pageProofs3.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
const run = (prompt, above, line) => listedSolutions(above, line, (v, deg) => domainOfPrompt(prompt, v, deg), angleModeOf(prompt));
const DEG = 'Solve $\\sin x = \\tfrac{1}{2}$ for $0^\\circ \\le x \\le 360^\\circ$.', RAD = 'Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 2\\pi$.';
const NONE = 'Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 360$.', BOTH = 'Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 2\\pi$, giving the answer in degrees.';
ok(angleModeOf(DEG) === 'deg' && angleModeOf(RAD) === 'rad' && angleModeOf(NONE) === null && angleModeOf(BOTH) === null, 'the mode is read from the prompt: degrees, radians, unknown, and both is unknown');
ok(angleModeOf('Find the angle in degrees.') === 'deg' && angleModeOf('Give x in radians.') === 'rad' && angleModeOf('Find x.') === null, 'the words degrees and radians set the mode');
for (const t of ['x = 30, 150', 'x = 30°, 150°']) ok(run(DEG, 'sin x = 1/2', t)?.count === 2, `degrees: ${t} ticks`);
for (const t of ['x = 0.5236, 2.618', 'x = π/6, 5π/6', 'x = 30, 120', 'x = 30', 'x = 30, 150, 210', 'x = 150, 30 + 360']) ok(run(DEG, 'sin x = 1/2', t) === null, `degrees: ${t} does not tick`);
ok(run(RAD, 'sin x = 1/2', 'x = π/6, 5π/6')?.count === 2, 'radians: π/6, 5π/6 ticks');
for (const t of ['x = 30, 150', 'x = 0.5, 2.5']) ok(run(RAD, 'sin x = 1/2', t) === null, `radians: ${t} does not tick`);
ok(run(RAD, 'sin x = 1/2', 'x = 30°, 150°')?.count === 2, 'radians: a value that carries its own degree sign is judged as the angle it says (30° is π/6)');
for (const t of ['x = 30, 150', 'x = π/6, 5π/6', 'x = 0.5236, 2.618']) { ok(run(NONE, 'sin x = 1/2', t) === null, `unknown mode (${t}): a note`); ok(run(BOTH, 'sin x = 1/2', t) === null, `both modes (${t}): a note`); }
ok(equationRelation('sin x = 1/2', 'x = 30', 'deg') === null && equationRelation('sin x = 1/2', 'sin x = 0.5', null) === null, 'an equation with a trigonometric function of the letter is not read under an unknown mode');
ok(equationRelation('sin x = 1/2', 'sin x = 0.5', 'deg')?.deg === true && equationRelation('sin x = 1/2', 'sin x = 0.5', 'rad')?.deg === false, 'the same equation is read under degrees and under radians');
ok(equationRelation('2x + 1 = 5', 'x = 2', null)?.kind === 'same', 'an equation with no trigonometric function needs no mode');
console.log(fail ? `ANGLE MODE: FAIL ${pass}/${pass + fail}` : `ANGLE MODE: PASS — ${pass}/${pass} checks`);
process.exit(fail ? 1 : 0);
