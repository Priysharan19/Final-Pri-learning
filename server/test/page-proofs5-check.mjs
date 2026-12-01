// Coverage pass (R4, display only): the fifth page pass (client/src/engine/pageProofs5.js): inequalities, evaluated lines (rounding, degrees) and standard formulas.
// A true line is ticked with a specific reason; a line that is a rewrite of a line the engine has computed and is provably different is crossed (generated pages only); everything
// else (a rounding that could be truncation, a decimal constant, a case split, a weaker consequence, a prose line, an ambiguous reading) stays a note. True variants first, then
// wrong variants, then the same through the real display layer.
//   node server/test/page-proofs5-check.mjs
import './support/hermetic.mjs';
process.env.PRI_EDITION = 'prithagoras'; delete process.env.PRI_QBANK_DIR;
const { pageProofs5 } = await import('../../client/src/engine/pageProofs5.js');
const { displayFields, CLASSES } = await import('../../client/src/engine/displayFields.js');
const { openNote, precisionOf, knownNumbers } = await import('../../client/src/engine/provedLines.js');
const { classOf, phraseOf } = await import('../../client/src/components/markedPageTeacher.js');
let pass = 0; const failures = [];
const ok = (c, l) => { if (c) pass++; else failures.push(l); };

const note = (text, extra = {}) => ({ text, status: 'note', state: 'unverified', unverified: true, ...extra });
const restated = text => note(text, { context: true, tickClass: 'restated' });
const Q = prompt => ({ contentId: 'gen:y11-lines:d1:s1', answerType: 'numeric', answer: { value: 1 }, prompt });
const run = (prompt, lines, opts = {}) => pageProofs5(Q(prompt), lines, lines.length, (l, i) => openNote(l), { precisionOf, knownNumbers, ...opts }).lines;
/** 'tick' | 'cross' | 'note' for each line */
const kinds = (prompt, texts, opts) => run(prompt, texts.map((t, i) => (i === 0 && opts?.restate ? restated(t) : note(t))), opts).map(l => (l.status === 'ok' ? 'tick' : l.status === 'break' ? 'cross' : 'note'));
const last = (prompt, texts, opts) => kinds(prompt, texts, opts).pop();
const says = (prompt, texts, opts) => { const r = run(prompt, texts.map((t, i) => (i === 0 && opts?.restate ? restated(t) : note(t))), opts).pop(); return r.fact?.says ?? r.note ?? ''; };
const R = { restate: true };

// ── A. inequalities ───────────────────────────────────────────────────────────
const LIN = 'Solve $3x-7<5x+1$.';
ok(JSON.stringify(kinds(LIN, ['Solve 3x - 7 < 5x + 1', '3x - 5x < 1 + 7', '-2x < 8', 'x > -4', 'Answer: x > -4'], R)) === '["note","tick","tick","tick","tick"]', 'a linear inequality: every step ticked');
ok(/reverses the sign/.test(says(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x > -4'], R)), 'dividing by a negative: the reason says the sign is reversed');
ok(/Dividing by -2/.test(says(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x > -4'], R)), 'the divisor is named');
ok(last(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x < -4'], R) === 'cross', 'the sign not reversed is crossed');
ok(/not reversed/.test(says(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x < -4'], R)), 'the cross says the sign was not reversed');
ok(last(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x > -3'], R) === 'cross', 'a wrong bound in a solved linear form is crossed');
ok(last(LIN, ['Solve 3x - 7 < 5x + 1', '3x - 5x < 1 + 7', '-2x < 9'], R) === 'cross', 'a wrong sum is crossed');
ok(last(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x >= -4'], R) === 'cross', 'a strict sign made weak is crossed');
ok(last(LIN, ['Solve 3x - 7 < 5x + 1', '-2x < 8', 'x >= -4'], { ...R, cross: false }) === 'note', 'a bank page is never crossed by this pass');
ok(last('Solve $2x>6$.', ['2x > 6', 'x > 3'], {}) === 'tick' && /keeps the sign/.test(says('Solve $2x>6$.', ['2x > 6', 'x > 3'], {})), 'dividing by a positive keeps the sign');
ok(last('Solve $-x/2 \\le 3$.', ['-x/2 <= 3', 'x >= -6']) === 'tick', 'unicode and ascii signs');
ok(last('Solve $-x/2 \\le 3$.', ['-x/2 ≤ 3', 'x ≥ -6']) === 'tick', 'unicode signs');
ok(last('Solve $-x/2 \\le 3$.', ['-x/2 ≤ 3', 'x ≤ -6']) === 'cross', 'a weak sign not reversed');
ok(last('Solve $-x/2 \\le 3$.', ['-x/2 ≤ 3', '-6 ≤ x']) === 'tick', 'the same statement written backwards');
// quadratic
const QUAD = 'Solve $x^{2}-5x+6<0$.';
ok(JSON.stringify(kinds(QUAD, ['Solve x^2 - 5x + 6 < 0', 'Factorise: (x - 2)(x - 3) < 0', 'Roots: x = 2 and x = 3', '2 < x < 3'], R)) === '["note","tick","tick","tick"]', 'a quadratic: factorised, roots, solution between the roots');
ok(/Between the roots 2 and 3/.test(says(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', '2 < x < 3'], R)), 'between the roots is said');
ok(/Factorised/.test(says(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0'], R)), 'a factorised line says it was factorised');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'x < 2 or x > 3'], R) === 'cross', 'the complement of the solution is crossed');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', '2 <= x <= 3'], R) !== 'tick', 'closed ends for an open inequality are never ticked');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x + 3) < 0'], R) === 'cross', 'a wrong factorisation is crossed');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'Roots: x = 2 and x = 4'], R) === 'note', 'wrong roots are left a note');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'x = 2 and x = 3'], R) === 'note' && last('Solve $n>15$.', ['n > 15', 'n = 15']) === 'note', 'values with no word that says they are the roots are not read as the boundary');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'Critical values: x = 2, 3'], R) === 'tick' && last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'Roots: x = 2'], R) === 'note', 'the critical values, and a root left out');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'x > 2'], R) === 'note', 'a weaker consequence (one half of the answer) is a note, never crossed');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', '(x - 2)(x - 3) < 0', 'x < 3'], R) === 'note', 'the other half is a note too');
ok(last('Solve $x^2>9$.', ['x^2 > 9', 'x < -3 or x > 3']) === 'tick', 'an or-solution');
ok(last('Solve $x^2>9$.', ['x^2 > 9', 'x > 3']) === 'note', 'one branch of an or-solution is a note');
ok(last('Solve $x^2>9$.', ['x^2 > 9', '-3 < x < 3']) === 'cross', 'the wrong region is crossed');
ok(last('Solve $x^2 \\ge 9$.', ['x^2 >= 9', 'x <= -3 or x >= 3']) === 'tick', 'weak or-solution');
ok(last('Solve $x^2 \\ge 9$.', ['x^2 >= 9', 'x < -3 or x > 3']) !== 'tick', 'the ends dropped from a weak inequality are never ticked');
// compound, abs, rational, cubic
ok(last('Solve $-3 \\le 2x+1 < 7$.', ['-3 <= 2x + 1 < 7', '-4 <= 2x < 6', '-2 <= x < 3']) === 'tick', 'a compound inequality');
ok(last('Solve $-3 \\le 2x+1 < 7$.', ['-3 <= 2x + 1 < 7', '-4 <= 2x < 6', '-2 <= x <= 3']) !== 'tick', 'a compound inequality with a closed end it should not have is never ticked');
ok(last('Solve $|x-1|<2$.', ['|x - 1| < 2', '-1 < x < 3']) === 'tick', 'an absolute value');
ok(last('Solve $|x-1|<2$.', ['|x - 1| < 2', '-2 < x < 2']) === 'cross', 'a wrong absolute-value interval');
ok(last('Solve $\\dfrac{x}{x-1}>0$.', ['x/(x - 1) > 0', 'x < 0 or x > 1']) === 'tick', 'a rational inequality');
ok(last('Solve $\\dfrac{x}{x-1}>0$.', ['x/(x - 1) > 0', 'x <= 0 or x > 1']) !== 'tick', 'a rational inequality with its zero wrongly included is never ticked');
ok(last('Solve $x^3-x \\ge 0$.', ['x^3 - x >= 0', 'x(x - 1)(x + 1) >= 0', '-1 <= x <= 0 or x >= 1']) === 'tick', 'a cubic');
ok(last('Solve $x^2-4x+4 \\le 0$.', ['x^2 - 4x + 4 <= 0', '(x - 2)^2 <= 0', 'x = 2']) !== 'cross', 'a repeated root is never crossed');
ok(last('Solve $(x-2)^2 \\ge 0$.', ['(x - 2)^2 >= 0', 'x >= 2']) !== 'tick' && last('Solve $(x-2)^2 \\ge 0$.', ['(x - 2)^2 >= 0', 'x >= 0']) !== 'tick', 'a square is never negative, so a half-line is not the whole set');
// pages that restrict, or split into cases, never cross
ok(last('Solve $x^2<4$ for $x>0$.', ['x^2 < 4', '-2 < x < 2']) !== 'cross', 'a question with a condition is not read as one inequality');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', 'Case 1: both factors', '(x - 2)(x - 3) < 0', 'x < 2 or x > 3'], R) !== 'cross', 'a page that names cases is never crossed');
ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x >= 0', 'x < 2 or x > 3'], R) !== 'cross', 'a bare condition above is not a step the next line must keep');
ok(last('Solve the inequality.', ['x > -4', 'x < -4']) !== 'cross', 'a page the question does not fix: the first line is not trusted, so nothing is crossed after it');
ok(last('Evaluate $2+3$.', ['5 > 3', '5 < 3']) === 'note', 'a closed statement has no solution set to compare');

// ── B. evaluated lines ───────────────────────────────────────────────────────
const BALL = 'A ball is thrown upward from a balcony. Find the greatest height of the ball.';
ok(last(BALL, ['= -108 + 216 + 39', '= 147']) === 'tick', 'a continuation that comes to the value above');
ok(last(BALL, ['= -108 + 216 + 39', '= 141']) === 'cross' && /147/.test(says(BALL, ['= -108 + 216 + 39', '= 141'])), 'a wrong value, with both values in the reason');
ok(last(BALL, ['= -108 + 216 + 39', '= 141'], { cross: false }) === 'note', 'bank pages are not crossed');
ok(last(BALL, ['= 6 × 26/2', '= 78']) === 'tick' && last(BALL, ['= 6 × 26/2', '= 77']) === 'cross', 'a product over a quotient');
ok(last(BALL, ['x = 3', '= 9']) === 'note', 'a value written after `t = 3` is not a rewrite of it');
ok(last(BALL, ['x = (6 + 2)/2', 'x = (6 - 2)/2']) === 'note', 'two roots on two lines are never compared');
ok(last(BALL, ['= 12 500 x (1.02)^2', '= 12 500 x 1.0044']) === 'cross', 'a thousands space and a typed x for a product are read');
ok(last(BALL, ['= 12 500 x (1.02)^2', '= 12 500 x 1.0404']) === 'tick', 'the right factor is ticked');
ok(last(BALL, ['P = 12 500 x (1.02)^2', '= 12 500 x 1.0044']) === 'note', 'a line above that only names a value is not the head a later continuation must match');
ok(last(BALL, ['t^2 = 25/64', '= 39/89']) === 'note', 'a page that leaves out its head line is not crossed');
// rounding
const SIN = 'In triangle $ABC$, $\\angle A = 49°$, $a = 22$ cm and $b = 15$ cm, with $\\angle B$ acute. Find $\\angle C$ to the nearest degree.';
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146']) === 'tick' && /rounds to 0.5146 at 4 decimal places/.test(says(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146'])), 'a value correctly rounded to the places shown');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.515']) === 'tick', 'rounded to fewer places');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5145']) === 'note', 'between half a unit and a unit it could be truncation: a note');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5246']) !== 'tick', 'a value a little off is never ticked (the triangle was worked from rounded numbers, so it is a note)');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.3146']) === 'cross', 'wrong beyond rounding is crossed');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.6146']) === 'cross', 'the planted 0.6146');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.51']) === 'tick' && last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5']) === 'tick', 'rounded to 2 places and to 1');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146 (to 4 d.p.)']) !== 'cross', 'a comment after the number is not read as a different number');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146', 'B = sin^-1(0.5146) = 31° (B acute)']) === 'tick', 'an inverse sine in degrees, rounded to the nearest degree');
ok(last(SIN, ['B = sin^-1(0.5146) = 31° (B acute)']) === 'note', 'an operand no line reached (0.5146) is not hidden behind a rounding');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146', 'B = sin^-1(0.5146) = 35° (B acute)']) === 'cross', 'a wrong angle after an inverse sine');
ok(last(SIN, ['sin B = 15 sin 49° / 22', 'sin B = 0.5146', 'B = sin⁻¹(0.5146) = 31°']) === 'tick', 'a superscript minus one');
ok(last(SIN, ['C = 180° - 49° - 31°']) === 'tick' && last(SIN, ['C = 180° - 49° - 31°', 'C = 100°']) === 'tick', 'angles that add to 180, against the triangle');
ok(last(SIN, ['C = 180° - 49° - 31°', 'C = 110°']) === 'cross', 'a wrong angle against the triangle');
ok(last(SIN, ['C = 180° - 49° - 33°']) !== 'tick', 'two degrees off the triangle is not ticked');
ok(last(SIN, ['sin B / 15 = sin 49° / 22']) === 'tick' && last(SIN, ['sin B / 15 = sin 49° / 24']) === 'cross', 'the sine rule instance against the triangle');
ok(last(SIN, ['sin B / 15 = sin 49° / 22', 'sin B = 15 sin 49° / 22']) === 'tick', 'the sine rule solved for sin B');
const COS = 'In triangle $ABC$, $a = 20$, $b = 8$ and $c = 14$. Use the cosine rule to find $\\cos A$.';
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)']) === 'tick', 'the cosine rule with the sides of the question');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= (64 + 196 - 400)/224']) === 'tick', 'a continuation that evaluates it');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= (64 + 169 - 400)/224']) === 'cross', 'the planted 169');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= -0.625']) === 'tick', 'the same value as a decimal');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= -0.62']) !== 'cross', 'a coarse rounding is not crossed');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= -0.7']) === 'note', 'a value between half a unit and a unit off could be truncation: a note');
ok(last(COS, ['cos A = (8^2 + 14^2 - 20^2)/(2 x 8 x 14)', '= -0.8']) === 'cross', 'a wrong decimal is crossed');
ok(last('In triangle $ABC$, $a=7$, $b=8$ and $C=60°$. Find $c$.', ['c^2 = 7^2 + 8^2 - 2(7)(8)cos 60°', '= 49 + 64 - 56', '= 57']) === 'tick', 'SAS: the cosine rule and its arithmetic');
ok(last('In triangle $ABC$, $a=7$, $b=8$ and $C=60°$. Find $c$.', ['c^2 = 7^2 + 8^2 - 2(7)(8)cos 60°', '= 49 + 64 - 56', '= 58']) === 'cross', 'SAS: a wrong end value');
// degrees and radians
const DEG = 'Evaluate $\\sin 30°$ and $\\cos 60°$ without a calculator. Give each in degrees mode.';
ok(last('Find the exact value of $\\sin 30°$.', ['sin 30° = 0.5']) === 'tick' && last('Find the exact value of $\\sin 30°$.', ['sin 30° = 0.6']) === 'cross', 'a degree sign fixes the unit');
ok(last('Find $\\sin 30°$ and $\\cos 60°$ in degrees.', ['cos 60 = 0.5']) === 'tick', 'the prompt fixes degrees for a bare number');
ok(last('Evaluate the expression.', ['cos 60 = 0.5']) === 'note', 'no unit fixed: a note');
ok(last('Find $\\sin\\frac{\\pi}{6}$ in radians.', ['sin(π/6) = 0.5']) === 'tick' && last('Find $\\sin\\frac{\\pi}{6}$ in radians.', ['sin(π/6) = 0.6']) === 'cross', 'a pi fixes radians');
ok(last('Find $\\cos \\pi$ in radians.', ['cos 3 = -0.99']) === 'note', 'a bare number in a radian question is not read');
// rounded inputs and ambiguous readings are never crossed
ok(last('Find the area of a circle of radius 4.', ['A = π(4)^2', '= 3.14 × 16']) === 'note', 'a rounded constant (3.14) is not a slip');
ok(last('Find the area of a circle of radius 4.', ['A = π(4)^2', '= 50.27']) === 'tick', 'the area rounded to 2 decimal places');
ok(last('Find the area of a circle of radius 4.', ['A = π(4)^2', '= 50.3']) === 'tick' && last('Find the area of a circle of radius 4.', ['A = π(4)^2', '= 52']) === 'note' && last('Find the area of a circle of radius 4.', ['= π(4)^2', '= 52']) === 'cross', 'rounded to 1 place; a whole number that is off is crossed under a continuation');
ok(last(BALL, ['= 24/2 (2(15) + 23(4))', '= 12 × 122']) !== 'cross', 'a division then an implied product is not read one way');
ok(last(BALL, ['= -3^2', '= 9']) !== 'cross', 'a negative base with a power is read two ways');
ok(last(BALL, ['L = 10/(sin 30°) = 10 ÷ 1/2', 'L = 20']) !== 'cross', 'a division by a fraction written flat is read two ways');
ok(last(BALL, ['u = tan (π)/6', '4/(1 + tan^2 (π)/6) = 3']) !== 'cross' && last(BALL, ['= 4/(1 + tan^2 (π)/6) = 3']) !== 'cross', 'a function of a bracket then a division is read two ways (tan (π)/6)');
ok(last(BALL, ['= 13 005', '= 13 000']) !== 'cross', 'a value rounded to a few figures is not crossed');
ok(last(BALL, ['= 8.2', '= 8.20']) !== 'cross', 'trailing zeros');
const BAG = 'A bag holds 3 red marbles and 6 blue marbles. Give the probability correct to 2 decimal places.';
ok(last(BAG, ['= 1/3', '= 0.3333']) === 'tick' && last(BAG, ['= 1/3', '= 0.33']) === 'tick', 'a third rounded to the asked places or more');
ok(last(BAG, ['= 1/3', '= 0.3']) === 'note' && last(BAG, ['= 1/3', '= 0.33']) === 'tick', 'fewer places than the question asks are not ticked');
ok(last(BAG, ['= 1/3', '= 0.35']) === 'cross' && last(BAG, ['= 1/3', '= 0.34']) === 'note', 'a third wrongly rounded; one place of doubt is a note');
ok(last(BALL, ['= 1/3', '= 0.3333']) === 'note', 'a prompt that asks for no precision and an operand nobody reached: a note');
ok(last('Find the exact value.', ['= 1/3', '= 0.3333']) === 'note', 'an exact question never takes a decimal');
ok(last(BAG, ['= (54/100)', '= 0.5']) === 'note', 'a finite decimal under an equals sign is not a rounding');
ok(last(BALL, ['= √2/2', '= 0.7071']) === 'note', 'a surd over a number is read two ways, so it is a note');
ok(last(BALL, ['= 2 + 3', '= 5 cm']) === 'tick', 'a unit after a number');
ok(kinds(BALL, ['See Fig. 1 = 5', '= 6']).pop() === 'note', 'words are not a label');


// ── C. quantities the question fixes: a series, a probability from counts, compound interest ─────────────────
const SIG = 'Evaluate $\\displaystyle\\sum_{k=1}^{3} 2\\cdot 3^{k}$.';
ok(last(SIG, ['S_3 = 6(3^3 - 1)/(3 - 1)']) === 'tick' && last(SIG, ['S_3 = 6 + 18 + 54']) === 'tick' && last(SIG, ['S_3 = 6 + 18 + 54 = 78']) === 'tick', 'a sum from sigma notation');
ok(last(SIG, ['S_3 = 6(3^3 - 1)/(3 - 2)']) === 'cross' && /78/.test(says(SIG, ['S_3 = 6(3^3 - 1)/(3 - 2)'])), 'a wrong sum is crossed, with the value from the question');
ok(last(SIG, ['S_4 = 6(3^4 - 1)/(3 - 1)']) === 'tick' && last(SIG, ['S_3 = 6(3^3 - 1)/(3 - 1)', '= 79']) !== 'tick', 'another number of terms; a wrong continuation');
const ARI = 'An arithmetic sequence has first term $a = -4$ and common difference $d = 3$. Find the $19$th term.';
ok(last(ARI, ['T_19 = -4 + (18)(3)']) === 'tick' && last(ARI, ['T_19 = -4 + (18)(3) = -4 + 54 = 50']) === 'tick', 'the 19th term');
ok(last(ARI, ['T_19 = -4 + (18)(3) = -4 + 54 = 52']) === 'cross' && last(ARI, ['T_19 = -4 + (19)(3)']) === 'cross', 'a wrong 19th term, and the wrong number of steps');
ok(last('Find the sum of the first $16$ terms of the arithmetic series $2 + 8 + 14 + \\cdots$', ['S_16 = (16/2)(2(2) + (15)(6))']) === 'tick' && last('Find the sum of the first $16$ terms of the arithmetic series $2 + 8 + 14 + \\cdots$', ['S_16 = 16/2 (2(2) + (15)(6))']) === 'note', 'a sum read from the first three terms; a division then an implied product is a note even when right');
ok(last('Find the sum of the first $16$ terms of the arithmetic series $2 + 8 + 14 + \\cdots$', ['S_16 = (16/2)(2(2) + (15)(5))']) === 'cross' && last('Find the sum of the first $16$ terms of the arithmetic series $2 + 8 + 14 + \\cdots$', ['S_16 = 16/2 (2(2) + (15)(5))']) !== 'cross', 'a wrong common difference in the sum; a division then an implied product is not read one way');
const GRP = 'In a group of $46$ students, $18$ play violin ($A$), $26$ play piano ($B$) and $16$ play both. One student is chosen at random.';
ok(last(GRP, ['P(B) = 26/46']) === 'tick' && last(GRP, ['P(A and B) = 16/46']) === 'tick' && last(GRP, ['P(A | B) = (16/46) / (26/46)']) === 'tick' && last(GRP, ['P(A or B) = (18 + 26 - 16)/46']) === 'tick', 'probabilities from the counts the question states');
ok(last(GRP, ['P(B) = 28/46']) === 'note' && last(GRP, ['P(A | B) = (18/46) / (26/46)']) === 'note' && last(GRP, ['P(A and B) = 18/46']) === 'note', 'a probability that differs from the counts is a note: the name is often written loosely, so it is ticked when right and never crossed');
ok(last(GRP, ['P(A | B) = (16/46) / (26/46)', '= 16/27']) === 'cross' || last(GRP, ['= (16/46) / (26/46)', '= 16/27']) === 'cross', 'a wrong simplification under a continuation is crossed');
ok(last(GRP, ['16/26 = 8/13', 'P(A) = 0.6154']) !== 'cross', 'P(A) written for the probability the question asks is not crossed');
ok(last(GRP, ['P(C) = 5/46']) === 'note', 'an event the question does not name is a note');
const MON = 'An investment bond of \\$12,500 grows at 2% per annum, compounded annually. How much interest has been earned after 2 years, in dollars?';
ok(last(MON, ['A = 12 500 x (1.02)^2']) === 'tick' && last(MON, ['Interest = 13 005 - 12 500']) === 'tick' && last(MON, ['Interest = 13 005 - 12 500 = 505']) === 'tick', 'compound interest from the numbers the question gives');
ok(last(MON, ['A = 12 500 x (1.04)^2']) === 'note' && last(MON, ['Interest = 13 005 - 12 000']) === 'note', 'a wrong rate or a wrong principal under a bare name is a note, never ticked and never crossed (A and Interest can mean something else)');
ok(last(MON, ['A = 12 500 x (1.02)^2', '= 12 500 x 1.0044']) === 'cross', 'a continuation of the proved amount is still crossed');
ok(last('\\$90,000 is invested for 2 years, compounded annually, and grows to \\$104,976. What is the rate?', ['A = 90 000 x (1.04)^2']) === 'note', 'when the rate is what is asked, the amount is not fixed by the question');
ok(last('\\$12,500 grows at 2% per annum, compounded monthly, for 2 years. Find the amount.', ['A = 12 500 x (1.02)^2']) === 'note', 'monthly compounding is not read');

// ── C. standard formulas ─────────────────────────────────────────────────────
const SER = 'Evaluate $\\displaystyle\\sum_{k=1}^{3} 2\\cdot 3^{k}$.';
ok(last(SER, ['S_n = a(r^n - 1)/(r - 1)']) === 'tick' && last(SER, ['S_n = a(1 - r^n)/(1 - r)']) === 'tick', 'the geometric sum, both forms');
ok(last(SER, ['S_n = a(r^n + 1)/(r - 1)']) === 'note' && last(SER, ['S_n = a(r^n - 1)/r - 1']) === 'note', 'a changed sign or a dropped bracket is not the formula');
ok(last(SER, ['S_n = n/2 (2a + (n - 1)d)']) === 'tick' && last(SER, ['S_n = n/2 (a + l)']) === 'tick', 'the arithmetic sum, both forms');
ok(last(SER, ['S_n = n/2 (2a + (n + 1)d)']) === 'note', 'a wrong arithmetic sum');
ok(last(SER, ['T_n = a + (n - 1)d']) === 'tick' && last(SER, ['T_n = ar^(n-1)']) === 'tick' && last(SER, ['T_n = ar^n']) === 'note', 'the nth terms');
ok(last(SER, ['S = a/(1 - r)']) === 'tick', 'the limiting sum');
ok(last('Find the final amount.', ['A = P(1 + r)^n']) === 'tick' && last('Find the final amount.', ['A = P(1 + r)n']) === 'note' && last('Find the final amount.', ['A = P(1 - r)^n']) === 'note', 'compound interest');
const FREE = 'Use the cosine rule.';
ok(last(FREE, ['Cosine rule: cos A = (b^2 + c^2 - a^2)/(2bc)']) === 'tick' && last(FREE, ['cos A = (b^2 + c^2 + a^2)/(2bc)']) === 'note', 'the cosine rule, right and altered');
ok(last(COS, ['cos A = (b^2 + c^2 + a^2)/(2bc)']) === 'note', 'the altered cosine rule in letters is a note, even for a triangle where it could be true');
ok(last('In triangle $ABC$, $a = 8$, $b = 8$ and $c = 3$. Find $c$.', ['(a - 8)(a - 3) = 0']) === 'note', 'an equation in a side letter is never a statement about the triangle');
ok(last(FREE, ['a^2 = b^2 + c^2 - 2bc cos A']) === 'tick' && last(FREE, ['a^2 = b^2 + c^2 + 2bc cos A']) === 'note', 'the cosine rule solved for a^2');
ok(last('Use the sine rule.', ['Sine rule: sin B / b = sin A / a']) === 'tick' && last('Use the sine rule.', ['sin B / a = sin A / b']) === 'note', 'the sine rule, and a swapped one');
ok(last(SIN, ['sin B / a = sin A / b']) === 'note', 'a swapped sine rule in letters is a note');
ok(last('A group of 46 students.', ['P(A | B) = P(A and B) / P(B)']) === 'tick' && last('A group of 46 students.', ['P(A | B) = P(A and B) / P(A)']) === 'note', 'conditional probability');
ok(last('A group of 46 students.', ['P(A | B) = P(A ∩ B) / P(B)']) === 'tick', 'with the intersection sign');


// ── review of PR #1150: prompts read exactly or not at all ────────────────────────────────────────────
{
  const GEO = 'A geometric series has first term 16 and common ratio 1/2. Find the sum of the first 4 terms.';
  ok(last(GEO, ['S_4 = 16(1 - (1/2)^4)/(1 - 1/2)']) === 'tick' && last(GEO, ['S_4 = 30']) === 'tick' && last(GEO, ['S_4 = 64']) === 'cross', 'a bare-slash ratio is read as a fraction, not as its numerator');
  ok(last('The geometric series has first term $16$ and common ratio $\\frac{1}{2}$.', ['S_4 = 30']) === 'tick' && last('The geometric series has first term $16$ and common ratio $\\dfrac{1}{2}$.', ['S_4 = 64']) === 'cross', 'a LaTeX fraction');
  const FR = 'An arithmetic sequence has first term 1/2 and common difference 3/2. Find the sum of the first 4 terms.';
  ok(last(FR, ['S_4 = 11']) === 'tick' && last(FR, ['S_4 = 22']) === 'cross', 'first term and difference as fractions');
  ok(last('An arithmetic sequence has first term -4 and common difference 1/2. Find the 19th term.', ['T_19 = -4 + 18(1/2)']) === 'tick', 'a negative first term and a fractional difference');
  ok(last('A geometric sequence has first term 0.5 and common ratio -0.5. Find the 4th term.', ['T_4 = 0.5 x (-0.5)^3']) === 'tick' && last('A geometric sequence has first term 0.5 and common ratio -0.5. Find the 4th term.', ['T_4 = 0.5 x (-0.5)^3 = 0.0625']) === 'cross', 'decimals and a negative ratio');
  for (const awkward of [
    'A geometric series has first term 2√3 and common ratio 2. Find the sum of the first 4 terms.',
    'A geometric series has first term 1 1/2 and common ratio 2. Find the sum of the first 4 terms.',
    'A geometric series has first term 3 and common ratio 2^{-1}. Find the sum of the first 4 terms.',
    'A geometric series has first term 3 and common ratio 50%. Find the sum of the first 4 terms.',
    'A geometric series has first term 3 and common ratio 1/2π. Find the sum of the first 4 terms.',
    'A geometric series has first term 3 and common ratio 2. Another series has first term 5 and common ratio 3. Find S_4 of the first.',
    'A geometric series has first term 3 and common ratio 2. Find the sum of the first 4 terms, S_4.'.replace('3 and', '3x and'),
  ]) ok(['S_4 = 45', 'S_4 = 99', 'S_4 = 3(2^4 - 1)/(2 - 1)'].every(t => last(awkward, [t]) === 'note'), `an uncertain prompt number makes the world unknown: ${awkward.slice(0, 70)}`);
  const COMP = 'An investment bond of \\$12,500 grows at 2% per annum, compounded annually. How much interest has been earned after 2 years, in dollars?';
  for (const awkward of [COMP.replace('2%', '2/3%'), COMP.replace('2%', '2.5%^2'), COMP.replace('after 2 years', 'after 2 years and 6 months'), COMP.replace('2 years', '2/3 years'), COMP.replace('\\$12,500', '\\$12,500/4'), COMP.replace('at 2%', 'at 2% or 3%')])
    ok(['A = 12 500 x (1.02)^2', 'A = 12 500 x (1.04)^2', 'Interest = 13 005 - 12 000'].every(t => last(awkward, [t]) === 'note'), `compound interest with an uncertain number is unknown: ${awkward.slice(24, 80)}`);
  const GRP2 = 'In a group of $46$ students, $18$ play violin ($A$), $26$ play piano ($B$) and $16$ play both.';
  for (const awkward of [GRP2.replace('$18$', '$18/20$'), GRP2.replace('$26$', '$26$%'), GRP2.replace('$16$ play both', '$16$ play both and $14$ play both'), GRP2 + ' In a group of $50$ students, $5$ play chess.', GRP2.replace('($B$)', '($A$)')])
    ok(['P(B) = 26/46', 'P(B) = 28/46', 'P(A and B) = 18/46'].every(t => last(awkward, [t]) === 'note'), `probability counts with an uncertain number are unknown: ${awkward.slice(0, 60)}`);
  const TRI = 'In triangle $ABC$, $\\angle A = 49°$, $a = 22$ cm and $b = 15$ cm, with $\\angle B$ acute. Find $\\angle C$.';
  for (const awkward of [TRI.replace('$a = 22$ cm', '$a = 22/2$ cm'), TRI.replace('$b = 15$ cm', '$b = 1.5$ m'), TRI.replace('$a = 22$', '$a = 2^2$'), TRI.replace('$a = 22$', '$a = 22\\%$')])
    ok(['sin B = 15 sin 49° / 22', 'sin B = 0.3146', 'sin B = 0.5146'].every(t => last(awkward, [t]) !== 'cross'), `triangle data with an uncertain number is unknown: ${awkward.slice(40, 90)}`);
  ok(last(TRI, ['sin B = 0.3146']) === 'cross', 'the same triangle, certain, still crosses a wrong value');

  // 2. under an ambiguous notation a tick needs every reading to agree
  for (const [a, b] of [['= 6 ÷ 2/3', '= 1'], ['= 1/2 ÷ 1/3', '= 1/6'], ['= 1/2π', '= 1.5708'], ['= 10 / 2 sin 30°', '= 2.5'], ['= 6 ÷ 2/3', '= 9'], ['= 1/2π', '= 0.0796']])
    ok(last(BALL, [a, b]) === 'note' && last(BALL, [b.replace('=', '= 0 +'), b]) !== 'cross', `an ambiguous line is never ticked or crossed: ${a} / ${b}`);
  ok(last(BALL, ['= 6 ÷ (2/3)', '= 9']) === 'tick' && last(BALL, ['= 1/(2π)', '= 0.1592']) === 'tick' && last(BALL, ['= 10 / (2 sin 30°)', '= 10']) === 'tick', 'the same lines with brackets are read one way and ticked');

  // 3. points where a line is not defined are not in its solutions
  const DOM = 'Solve $\\dfrac{x+1}{x^2}>0$.';
  ok(last(DOM, ['(x + 1)/x^2 > 0', 'x + 1 > 0']) === 'note' && last(DOM, ['(x + 1)/x^2 > 0', 'x > -1']) === 'note', 'a step that gains x = 0 is not the same solution set');
  ok(last(DOM, ['(x + 1)/x^2 > 0', 'x > -1 and x != 0']) === 'tick' && last(DOM, ['(x + 1)/x^2 > 0', 'x > -1, x ≠ 0']) === 'tick', 'a stated restriction restores equality');
  ok(last(DOM, ['(x + 1)/x^2 > 0', 'x + 1 > 0 and x ≠ 0']) === 'tick', 'the restriction beside the step');
  ok(last('Solve $\\sqrt{x}>-1$.', ['sqrt(x) > -1', 'x > -1']) === 'note' && last('Solve $\\sqrt{x}>-1$.', ['sqrt(x) > -1', 'x >= 0']) === 'tick', 'a square root has x >= 0 as its domain');
  ok(last('Solve $\\ln x>0$.', ['ln(x) > 0', 'x > 1']) === 'tick' && last('Solve $\\ln x<1$.', ['ln(x) < 1', 'x < e']) === 'note' && last('Solve $\\ln x<1$.', ['ln(x) < 1', '0 < x < e']) === 'tick', 'a logarithm has x > 0 as its domain');
  ok(last('Solve $\\dfrac{1}{x}<1$.', ['1/x < 1', 'x > 1']) !== 'tick' && last('Solve $\\dfrac{1}{x}<1$.', ['1/x < 1', 'x < 0 or x > 1']) === 'tick', 'a reciprocal');
  ok(last(DOM, ['(x + 1)/x^2 > 0', 'x + 1 > 0']) !== 'cross', 'a step that gains a point is a note, never crossed');

  // 4. a sum ticked against the wrong series
  const SUM = 'Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.';
  ok(last(SUM, ['S = 2 + 4 + 6 + 8 = 20']) === 'note', 'a bare S that contradicts the sum in the question is not ticked and not crossed');
  ok(last(SUM, ['S = 3 + 5 + 7 + 9 = 24']) === 'tick' && last(SUM, ['S = 3 + 5 + 7 + 9']) === 'tick', 'the right series is ticked');
  ok(/arithmetic/i.test(says(BALL, ['x = 2 + 3 = 5'])) && !/follows|question/i.test(says(BALL, ['x = 2 + 3 = 5'])), 'a chain that only checks arithmetic says arithmetic and nothing about the question');
  ok(/Nothing here checks/.test(run(BALL, [note('= 2 + 3'), note('= 5')]).pop().note), 'the sentence says it does not check the calculation');
  ok(last('Find the sum of the series.', ['S = 2 + 4 + 6 + 8 = 20']) !== 'cross', 'with no series in the question there is nothing to contradict');

  // 5. a reference is a verified line
  ok(JSON.stringify(kinds(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x^2 - 5x < 6', 'x(x - 5) < 6'], R)) === '["note","note","note"]', 'a superset is a note and a rewrite of it is not "the same as the line above"');
  ok(JSON.stringify(kinds(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x^2 - 5x < -6', 'x(x - 5) < -6'], R)) === '["note","tick","tick"]', 'a correct step then its rewrite are ticked');
  ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x^2 - 5x < 6', '(x - 2)(x - 3) < 0'], R) === 'tick', 'a later line is compared with the question, not with the unverified one');
  ok(last(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x >= 0', '(x - 2)(x - 3) < 0'], R) === 'tick' && last(QUAD, ['Solve x^2 - 5x + 6 < 0', 'x >= 0', 'x < 2 or x > 3'], R) !== 'cross', 'a loose condition in between: ticked when right, never crossed');
}


// ── re-review of PR #1150: a bare name is never crossed ──────────────────────────────────────────────
{
  const TRUE_PAGES = [
    ['Find the area S of a rectangle 3 by 4, and evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['S = 3 × 4', '= 12']],
    ['Find the area S of a triangle with base 6 and height 4. Hence evaluate $\\displaystyle\\sum_{k=1}^{4} k$.', ['S = 1/2 × 6 × 4 = 12']],
    ['A car travels S metres. Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['S = 5 × 3 = 15']],
    ['\\$1000 is deposited yearly at 5% per annum. Also evaluate $\\displaystyle\\sum_{k=1}^{3} 2^{k}$.', ['Total = 1000 + 1050 + 1102.5', '= 3152.5']],
    ['Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['S = 3 + 5 = 8', 'S = 3 + 5 + 7 = 15']],
    ['Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['Sum = 3 + 5 + 7', 'Total = 15']],
    ['Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['S = 3 × 4 = 12']],
  ];
  for (const [pr, ls] of TRUE_PAGES) ok(kinds(pr, ls).every(k => k !== 'cross'), `a true line under a bare name is never crossed: ${ls[0]}`);
  const SUM4 = 'Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.';
  ok(last(SUM4, ['S = 3 + 5 + 7 + 9 = 24']) === 'tick' && last(SUM4, ['Total = 3 + 5 + 7 + 9 = 24']) === 'tick', 'the stated sum is ticked under S and Total');
  for (const wrong of ['S = 2 + 4 + 6 + 8 = 20', 'Sum = 3 + 5 + 7 + 8 = 23', 'Total = 24 + 1', 'S = 3 + 5 + 7 + 9 + 1']) ok(last(SUM4, [wrong]) === 'note', `a wrong sum under a bare name is never ticked: ${wrong}`);
  ok(last('Find the area S of a rectangle 3 by 4, and evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$.', ['S = 3 × 4 = 12']) !== 'cross', 'a prompt that uses S for something else: S is not the sum');
  // an indexed name that the prompt also uses for something else is unknown
  ok(last('The series $S_{4}$ is shown. Evaluate $\\displaystyle\\sum_{k=1}^{4}(2k+1)$ where T is a time.', ['S_4 = 24', 'S_4 = 25']) !== 'cross', 'an indexed name used elsewhere in the prompt is unknown');
  ok(last(SUM4, ['S_4 = 25']) === 'cross' && last(SUM4, ['S_4 = 24']) === 'tick', 'an explicitly indexed sum is still crossed when wrong');
  // other names: a probability, compound-interest words, an area
  ok(last('A bag has 3 red and 5 blue marbles. Find P, the chance of red, correct to 2 decimal places.', ['P = 3/8', 'P = 0.38']) !== 'cross', 'P = is never crossed');
  for (const w of ['Area = 12 × 5', 'Interest = 13 005 - 12 000', 'A = 12 500 x (1.04)^2', 'Total = 99', 'P(B) = 28/46']) ok(last(MON_OR_GRP(w), [w]) !== 'cross', `a word or letter name is never crossed: ${w}`);
  function MON_OR_GRP(w) { return /^P\(/.test(w) ? 'In a group of $46$ students, $18$ play violin ($A$), $26$ play piano ($B$) and $16$ play both.' : 'An investment of \\$12,500 grows at 2% per annum, compounded annually. Find the interest after 2 years. Area of the plot is also needed.'; }
  // the hover detail of an arithmetic-only tick carries the caveat
  const r = run('Evaluate $\\displaystyle\\sum_{k=1}^{3} 2\\cdot 3^{k}$ for the plot.', [note('x = 6 + 18 + 54 = 78')]);
  const shownLine = displayFields(Q('Evaluate.'), { lines: r, summary: {} }, null).lines[0];
  ok(shownLine.status === 'ok' && /arithmetic/i.test(shownLine.explain?.short ?? '') && /Nothing here checks/.test(shownLine.explain?.sentence ?? '') && /Nothing here checks/.test(shownLine.note ?? ''), 'the short reason says arithmetic, and the detail the student opens carries the caveat');
}

// ── not for another edition, and the rest of the page is left alone ──────────────────
{
  const q = { contentId: 'gen:jee-algebra:d1:s1', prompt: LIN };
  const lines = ['-2x < 8', 'x > -4'].map(t => note(t));
  ok(pageProofs5(q, lines, 2, () => true).lines === lines, 'a question of another course is returned untouched');
  const own = ['-2x < 8', 'x > -4'].map(t => ({ ...note(t), status: 'ok', state: 'verified' }));
  ok(pageProofs5(Q(LIN), own, 2, (l, i) => openNote(l)).lines === own, 'a line already ticked is never touched');
  const cut = pageProofs5(Q(LIN), ['-2x < 8', 'x > -4'].map(t => note(t)), 1, () => true).lines;
  ok(cut[1].status === 'note', 'a line at or after the limit is never touched');
  const crossed = run(LIN, [restated('Solve 3x - 7 < 5x + 1'), note('-2x < 8'), note('x < -4'), note('x > -4')]);
  ok(crossed[2].status === 'break' && crossed[3].status === 'note', 'nothing after a cross is ticked by this pass');
}

// ── through the real display layer: a tick has a class, a phrase and an explanation; no mark moves ─────────────────
{
  const q = Q(QUAD);
  const base = { lines: [restated('Solve x^2 - 5x + 6 < 0'), note('(x - 2)(x - 3) < 0'), note('Roots: x = 2 and x = 3'), note('2 < x < 3')], summary: {} };
  const p5 = pageProofs5(q, base.lines, base.lines.length, (l, i) => openNote(l));
  ok(p5.n === 3 && p5.lines.every(l => l.status !== 'ok' || (CLASSES.includes(l.tickClass) && phraseOf(classOf({ status: 'checked', tickClass: l.tickClass })))), 'each new class is a known class with a phrase');
  const shown = displayFields(q, { ...base, lines: p5.lines }, { accepts: t => /2\s*<\s*x\s*<\s*3/.test(t), correct: true });
  ok(shown.lines.slice(1, 3).every(l => l.status === 'ok' && l.explain && typeof l.explain.short === 'string' && l.explain.short.length > 0), 'every tick carries a specific explanation');
  ok(shown.lines.slice(1, 3).every(l => !/true as written/i.test(l.explain?.short ?? '')), 'none says "true as written"');
}
for (const cls of ['inequality-step', 'inequality-boundary', 'evaluation-checked', 'formula-stated']) ok(CLASSES.includes(cls) && !!phraseOf(classOf({ status: 'checked', tickClass: cls })), `${cls} is a class with a phrase`);

// wording: no em dash, no praise, plain
{
  const lines = run(LIN, [restated('Solve 3x - 7 < 5x + 1'), note('-2x < 8'), note('x < -4')]);
  const all = lines.map(l => `${l.note ?? ''} ${l.fact?.says ?? ''} ${l.fact?.sentence ?? ''}`).join(' ');
  ok(!/[—–]/.test(all) && !/\b(?:great|well done|excellent|nice|good job)\b/i.test(all), 'plain wording, no dash, no praise');
}

console.log(failures.length ? `PAGE PROOFS 5: FAIL (${failures.length})\n  ${failures.join('\n  ')}` : `PAGE PROOFS 5: PASS: ${pass} checks`);
process.exit(failures.length ? 1 : 0);
