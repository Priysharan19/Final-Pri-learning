// Pri Learning · the style page pass (client/src/engine/styleProofs.js, displayFields.withNamedAnswers) through the real marking path
//
// The owner's fifth photographed page (the product rule, 27 November 2026) said "4 lines correct. 0 wrong. 7 not checked." and "True as written". Every line of it is now
// ticked with a verified fact, or is a neutral statement. This suite pins that page, and attacks each new recogniser from both sides:
//   - a TRUE variant (another way to write the same thing) is ticked / neutral and never crossed;
//   - a NEAR MISS (a wrong definition, a wrong formula, a changed coefficient, a value the prompt does not state, a label the question does not ask) is never ticked or neutralised;
//   - a bulk single-character mutation scan over every line the pass ticks or neutralises: a mutant is accepted only when an independent reference says it is still true.
// Display only: the marks are those of the engine without the pass. India questions never reach it.
import './support/hermetic.mjs';
process.env.PRI_EDITION = 'prithagoras';
const { withSchemePlan } = await import('../../client/src/engine/schemePlans.js');
const { PRODUCT_RULE_PAGE: PAGE, PRODUCT_RULE_PROMPT: PROMPT, productRuleQuestion } = await import('./support/student-style-fixtures.mjs');
const G = await import('../../client/src/engine/generators/index.js');
const { MARKER_OPS, stepEvidence, marksPossibleFor, practiceMarksEarned } = await import('../platform/markerOps.js');
const { buildAnnotatedWorking } = await import('../../client/src/components/annotatedWorkingModel.js');
const { buildMarkedPage } = await import('../../client/src/components/markedPageModel.js');
const T = await import('../../client/src/components/markedPageTeacher.js');
const SP = await import('../../client/src/engine/styleProofs.js');
const PP = await import('../../client/src/engine/pageProofs.js');
const EX = await import('../../client/src/engine/expr.js');
await G.loadAllBanks();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };

const Q = productRuleQuestion(G);
const policy = { methodMarks: true };
const mark = (lines, ans = '-18', q = Q) => {
  const r = MARKER_OPS.practice({ q, answer: ans, working: lines.join('\n'), evidenceIfWrong: true, policy }, () => {});
  const rep = r.evidence.shownReport || r.evidence.stepReport;
  const page = buildMarkedPage({ model: buildAnnotatedWorking({ lines, stepReport: rep, page: true }) });
  return { r, rep, page, marks: page ? T.buildTeacherMarks({ page }) : [], tally: page ? T.tallyOf(page) : null };
};
const state = (m, i) => m.page?.lines[i]?.status ?? 'none';
const accepted = (m, i) => ['checked', 'condition'].includes(state(m, i));
const phrase = (m, i) => m.marks.find(x => x.n === i + 1)?.phrase ?? null;

// ── the owner's page, line by line ────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const m = mark(PAGE);
  ok(m.tally === '9 lines correct. 0 wrong. 0 not checked.', `the page: ${m.tally}`);
  const want = ['condition', 'condition', 'checked', 'checked', 'checked', 'checked', 'checked', 'condition', 'checked', 'checked', 'checked', 'checked'];
  ok(JSON.stringify(PAGE.map((_, i) => state(m, i))) === JSON.stringify(want), `statuses ${PAGE.map((_, i) => state(m, i))}`);
  ok(phrase(m, 2) === 'u and v are the two factors of y', `line 3: ${phrase(m, 2)}`);
  ok(phrase(m, 3) === 'Product rule', `line 4: ${phrase(m, 3)}`);
  ok(phrase(m, 4) === 'u′ = 4, v′ = 2', `line 5: ${phrase(m, 4)}`);
  ok(/^4\(2x \+ 1\) \+ \(4x − 3\) × 2 = 8x \+ 4 \+ 8x − 6$/.test(phrase(m, 5) ?? ''), `line 6: ${phrase(m, 5)}`);
  ok(phrase(m, 6) === '8x + 4 + 8x − 6 = 16x − 2', `line 7: ${phrase(m, 6)}`);
  ok(phrase(m, 8) === 'Substituted x = −1 into 16x − 2', `line 9: ${phrase(m, 8)}`);
  ok(phrase(m, 9) === '16 × (−1) = −16', `line 10: ${phrase(m, 9)}`);
  ok(phrase(m, 10) === '−16 − 2 = −18', `line 11 keeps its arithmetic reason: ${phrase(m, 10)}`);
  ok(phrase(m, 11) === 'Correct answer' && m.rep.answerLine === 11, `line 12 is the one answer line: ${phrase(m, 11)} / ${m.rep.answerLine}`);
  ok(m.marks.filter(x => x.phrase === 'Correct answer').length === 1, 'the answer line appears once');
  ok(m.marks.every(x => x.phrase !== 'True as written'), 'no line says "True as written"');
  ok(m.rep.lines[1].context === true && /question/.test(m.rep.lines[1].note), 'line 2 is the end of the restated question');
  ok(m.rep.lines[7].context === true && /x = −1, from the question/.test(m.rep.lines[7].note), `line 8: ${m.rep.lines[7].note}`);
  const off = MARKER_OPS.practice({ q: Q, answer: '-18', working: PAGE.join('\n'), evidenceIfWrong: true, policy }, () => {});
  ok(off.result.correct === true, 'the answer is marked correct');
  const plain = mark(PAGE, '-18', { ...Q, contentId: 'qbank:x' });
  ok(!!plain, 'the same page on a question of another provenance still marks');
}

// ── the same page with the common variants of each line ─────────────────────────────────────────────────────────────────────────────────────
{
  const swap = (i, t) => { const p = PAGE.slice(); p[i] = t; return p; };
  for (const t of ['When x = −1,', 'Sub x = −1', 'at x = −1', 'At x = -1:', 'Put x = −1']) ok(accepted(mark(swap(7, t)), 7), `condition variant: ${t}`);
  for (const t of ["y′ = u′v + uv′", "dy/dx = vu′ + uv′", "dy/dx = u'v + uv'", "dy/dx = u′ × v + u × v′"]) ok(state(mark(swap(3, t)), 3) === 'checked', `product rule variant: ${t}`);
  for (const t of ['Let u = 4x − 3 and v = 2x + 1', 'u = 4x − 3, v = 2x + 1', 'Let v = 2x + 1, u = 4x − 3']) ok(state(mark(swap(2, t)), 2) === 'checked', `definition variant: ${t}`);
  for (const t of ['= (2x + 1)(4) + (4x − 3)(2)', '= 2(4x − 3) + 4(2x + 1)']) ok(state(mark(swap(4, t)), 4) === 'checked', `expansion variant: ${t}`);
  for (const t of ['Gradient = −18', 'The gradient = −18', '∴ Gradient = −18', 'So gradient = −18', 'Gradient = −18 (boxed)', '[Gradient = −18]']) ok(state(mark(swap(11, t)), 11) === 'checked', `answer variant: ${t}`);
  const wrapped = ['Use the product rule to find the gradient of', 'y = (4x−3)(2x+1) at the point where x = −1.', ...PAGE.slice(2)];
  ok(accepted(mark(wrapped), 0) && accepted(mark(wrapped), 1), 'a restatement wrapped at another place is still the question restated');
  const three = ['Use the product rule to find', 'the gradient of y = (4x−3)(2x+1)', 'at the point where x = −1.', ...PAGE.slice(2)];
  ok([0, 1, 2].every(i => accepted(mark(three), i)), 'a restatement over three lines');
}

// ── near misses: never ticked, never neutralised, never crossed by this pass ───────────────────────────────────────────────────────────────
{
  const swap = (i, t) => { const p = PAGE.slice(); p[i] = t; return p; };
  const refuse = (i, t, why) => { const m = mark(swap(i, t)); ok(!accepted(m, i), `${why}: "${t}" is not ticked or neutral (${state(m, i)})`); };
  for (const t of ['Let u = 4x − 3, v = 2x + 2', 'Let u = 4x − 3, v = 2x', 'Let u = 4x + 3, v = 2x + 1', 'Let u = 4x − 3, v = 3x + 1']) refuse(2, t, 'wrong definition');
  for (const t of ['dy/dx = u′v − uv′', 'dy/dx = uv′', 'dy/dx = u′v′', 'dy/dx = u′v + u′v′', 'dy/dx = u′ + v′', 'dy/dx = (u′v − uv′)/v^2', 'dy/dx = dy/du × du/dx', "dy/dx = u′v + uv′ + 1"]) refuse(3, t, 'wrong rule statement');
  for (const t of ['= 4(2x+1) + (4x−3)(3)', '= 4(2x+1) − (4x−3)(2)', '= 4(2x−1) + (4x−3)(2)', '= 4(2x+1) + (4x+3)(2)', '= 4(2x+1)(4x−3)(2)', '= 4(2x+1)']) refuse(4, t, 'wrong expansion');
  for (const t of ['At x = −2:', 'At x = 1:', 'At y = −1:', 'At x = 2:', 'At x = −1.5:']) refuse(7, t, 'a condition the question does not state');
  for (const t of ['dy/dx = 16(−2) − 2', 'dy/dx = 15(−1) − 2', 'dy/dx = 16(−1) + 2', 'dy/dx = 16(1) − 2']) refuse(8, t, 'wrong substitution');
  for (const t of ['Gradient = −17', 'Gradient = 18', 'Area = −18', 'Slope = −18', 'Volume = −18', 'Rate = −18', 'k = −18']) refuse(11, t, 'wrong or unbound answer');
  // a label never makes a line true: the right label over a wrong value
  ok(!accepted(mark(swap(11, 'Gradient = −17'), '-18'), 11), 'the asked name over a wrong value is not an answer line');
  ok(mark(swap(11, 'Gradient = −17')).rep.answerLine !== 11, 'and it is not named the answer line');
  // a part derivative of the wrong part
  const withParts = [...PAGE.slice(0, 3), "u′ = 4, v′ = 2", ...PAGE.slice(3)];
  ok(state(mark(withParts), 3) === 'checked' && /u′ = 4, v′ = 2/.test(phrase(mark(withParts), 3) ?? ''), 'u′ = 4, v′ = 2 is ticked with its values');
  for (const t of ["u′ = 3, v′ = 2", "u′ = 4, v′ = 3", "u′ = 4", "v′ = 4", "u′ = 4x, v′ = 2", "u′ = 4, v′ = 2, w′ = 1"]) { const p = [...PAGE.slice(0, 3), t, ...PAGE.slice(3)]; const m = mark(p); ok(state(m, 3) !== 'checked' || t === 'u′ = 4', `part derivative: "${t}" (${state(m, 3)})`); }
  for (const t of ["u′ = 3, v′ = 2", "u′ = 4, v′ = 3", "v′ = 4", "u′ = 4x, v′ = 2"]) { const p = [...PAGE.slice(0, 3), t, ...PAGE.slice(3)]; ok(state(mark(p), 3) !== 'checked', `wrong part derivative is not ticked: ${t}`); }
  // a restated question with one number changed is ordinary maths, not a restatement
  const changed = ['Use the product rule to find the gradient of y = (4x−3)(2x+2)', 'at the point where x = −1.', ...PAGE.slice(2)];
  // a restated first line whose maths is not the question's (a changed coefficient) is ordinary maths, not neutral; its unchanged second line is the question's own words and may be
  ok(!accepted(mark(changed), 0), 'a restated question line with a changed coefficient is not neutral (the maths is compared exactly)');
  const changedX = ['Use the product rule to find the gradient of y = (4x−3)(2x+1)', 'at the point where x = −2.', ...PAGE.slice(2)];
  ok(!accepted(mark(changedX), 1), 'a restated condition with a changed value is not neutral');
  // the definitions and rule are judged against the PAGE'S question: the same lines under another function do not tick
  const other = G.generateQuestion('y12-diff', 2, 9);
  const o = mark(PAGE, '72', other);
  ok(![2, 3, 4].some(i => state(o, i) === 'checked' && ['factors-defined', 'rule-statement', 'rule-expansion'].includes(o.page.lines[i].card.tickClass)), 'on a different question the definitions, the rule and its expansion are not ticked');
  // the rule statement is not ticked when the page has not defined u and v as the factors
  const noDefs = PAGE.filter((_, i) => i !== 2);
  ok(state(mark(noDefs), 2) !== 'checked', 'dy/dx = u′v + uv′ with no definitions of u and v on the page is not ticked');
  // a wrong answer is never an answer line, and nothing here changes the mark
  const wrong = mark(PAGE.slice(0, 11).concat(['Gradient = −17']), '-17');
  ok(wrong.r.result.correct === false && !accepted(wrong, 11), 'a wrong final answer is not accepted as the answer line');
}

// ── provably false lines are crossed, with the computed value; a true line never is ─────────────────────────────────────────────────────────────
{
  const swap = (i, t) => { const p = PAGE.slice(); p[i] = t; return p; };
  const crossed = (i, t, re, ans = '-18') => { const m = mark(swap(i, t), ans); const l = m.rep.lines[i]; ok(l.status === 'break' && re.test(String(l.note)), `crossed with the computed value: "${t}" (${l.status}: ${String(l.note).slice(0, 90)})`); ok(state(m, i) === 'first-error', `"${t}" is the first error on the page`); return m; };
  crossed(2, 'Let u = 4x − 3, v = 2x + 2', /not the function in the question/);
  crossed(2, 'Let u = 4x + 3, v = 2x + 1', /not the function in the question/);
  crossed(3, 'dy/dx = u′v − uv′', /does not give dy\/dx/);
  crossed(3, 'dy/dx = uv′', /does not give dy\/dx/);
  crossed(3, 'dy/dx = u′v′', /does not give dy\/dx/);
  crossed(4, '= 4(2x+1) + (4x−3)(3)', /not dy\/dx of/);
  crossed(4, '= 4(2x+1) − (4x−3)(2)', /not dy\/dx of/);
  crossed(4, '= 4(2x−1) + (4x−3)(2)', /not dy\/dx of/);
  crossed(8, 'dy/dx = 16(−2) − 2', /./);   // the engine's own derivative check crosses a labelled dy/dx line first
  const withParts = (t) => [...PAGE.slice(0, 3), t, ...PAGE.slice(3)];
  for (const t of ['u′ = 3, v′ = 2', 'u′ = 4, v′ = 3']) { const m = mark(withParts(t)); ok(m.rep.lines[3].status === 'break' && /is the derivative of/.test(String(m.rep.lines[3].note)), `a wrong part derivative is crossed: ${t}`); }
  // the corrected line is the computed one
  const m1 = mark(swap(4, '= 4(2x+1) + (4x−3)(3)'));
  ok(/16x/.test(String(m1.rep.lines[4].diagnosis?.corrected ?? '')) && /−\s*2/.test(String(m1.rep.lines[4].diagnosis?.corrected ?? '')), `the corrected line is the computed derivative (${m1.rep.lines[4].diagnosis?.corrected})`);
  // a named answer that contradicts the working above it
  const wrongBox = mark(PAGE.slice(0, 11).concat(['Gradient = −17']), '-18');
  ok(wrongBox.rep.lines[11].status === 'break' && /line above comes to −18/.test(String(wrongBox.rep.lines[11].note)) && wrongBox.rep.lines[11].diagnosis.corrected === 'Gradient = -18', `a named answer against the line above: ${wrongBox.rep.lines[11].note}`);
  // no cross when there is no working to contradict, when the answer was not accepted, or when the line above is not the accepted value
  ok(mark(PAGE.slice(0, 11).concat(['Gradient = −17']), '-17').rep.lines[11].status !== 'break', 'a wrong final answer: the line is not crossed by the contradiction rule');
  ok(mark(['Use the product rule', 'Gradient = −17'], '-18').page?.lines?.every(x => x.status !== 'first-error') !== false, 'no working above: nothing to contradict');
  // true variants and roundings are never crossed
  for (const t of ['= 4(2x+1) + (4x−3)(2)', '= (2x + 1)(4) + (4x − 3)(2)', '= 8x + 4 + 8x − 6', '= 16x − 2']) ok(mark(swap(4, t)).rep.lines[4].status !== 'break', `a true chain line is not crossed: ${t}`);
  // (an arithmetic slip between two number lines is left to the engine's own chain check: a line that starts with = may continue a line other than the one above it, so no cross is made from adjacency)
}

// ── review 1 Dec 2026: a valid decomposition is never crossed; a definition alone is not a claim about y ─────────────────────────────────────
{
  const { withSchemePlan } = await import('../../client/src/engine/schemePlans.js');
  const { stepcheck: _s, ...rest } = G.generateQuestion('y12-diff', 2, 8);
  const QQ = withSchemePlan({ ...rest, prompt: 'Use the quotient rule to find the gradient of $y = \\dfrac{3x + 1}{x - 2}$ at the point where $x = 1$.', answer: { value: -7 } }, 'y12-diff');
  const head = 'Use the quotient rule to find the gradient of y = (3x+1)/(x−2) at x = 1';
  const page = def => [head, def, "dy/dx = u′v + uv′", '= 3(x−2)^(−1) + (3x+1)(−1)(x−2)^(−2)', 'At x = 1:', 'dy/dx = −7', 'Gradient = −7'];
  for (const d of ['Let u = 3x + 1, v = (x−2)^(−1)', 'Let u = 3x + 1, v = 1/(x−2)', 'Let v = 3x + 1, u = 1/(x − 2)']) {
    const m = mark(page(d), '-7', QQ);
    ok(m.rep.lines[1].status !== 'break' && m.page.lines[1].status === 'checked', `a valid decomposition is ticked, never crossed: ${d} (${m.page.lines[1].status})`);
  }
  const quot = mark([head, 'Let u = 3x + 1, v = x − 2', "dy/dx = (u′v − uv′)/v^2"], '-7', QQ);
  ok(quot.page.lines[1].status === 'checked' && /numerator and denominator/.test(quot.marks.find(x => x.n === 2)?.phrase ?? ''), 'u/v with the quotient rule: the truthful reason');
  const alone = mark([head, 'Let u = 3x + 1, v = x + 2', '= 5'], '-7', QQ);
  ok(alone.page.lines[1].status !== 'first-error' && alone.page.lines[1].status !== 'checked', `a definition nobody uses is a note, not a cross (${alone.page.lines[1].status})`);
  const used = mark([head, 'Let u = 3x + 1, v = x + 2', "dy/dx = (u′v − uv′)/v^2"], '-7', QQ);
  ok(used.rep.lines[1].status === 'break' && /not the function in the question/.test(String(used.rep.lines[1].note)), 'a definition that no combination matches and that later lines use as the parts of y is crossed with the computed values');
  // the product prompt written the other way round is also a valid decomposition
  const swapped = mark(['Use the product rule to find the gradient of y = (4x−3)(2x+1) at the point where x = −1.', 'Let u = 2x + 1, v = 4x − 3', "dy/dx = u′v + uv′"], '-18');
  ok(swapped.page.lines[1].status === 'checked', 'swapped u and v are ticked');
  const constant = mark(['Use the product rule to find the gradient of y = (4x−3)(2x+1) at the point where x = −1.', 'Let u = 2(2x − 1.5), v = 2x + 1', "dy/dx = u′v + uv′"], '-18');
  ok(constant.rep.lines[1].status !== 'break', 'a constant factored out is not crossed');
}

// ── review 1 Dec 2026: a rounded named answer is not a contradiction of the working above it ─────────────────────────────────────────────────
{
  const qi = G.generateQuestion('y12-integration', 2, 2);
  const base = ['∫_0^2 (x^2 − x) dx', '= [x^3/3 − x^2/2]_0^2', '= 8/3 − 2', '= 2/3', '= 0.6667'];
  ok(/x\^\{?2\}? - x/.test(qi.prompt) && Math.abs(qi.answer.value - 0.667) < 0.01, `the question is the reviewer's (${qi.prompt.slice(0, 60)}, key ${qi.answer.value})`);
  for (const t of ['Answer = 0.67', 'Answer = 0.7', 'Answer = 0.667', 'Answer = 0.6667', 'Answer = 2/3', 'Answer: 0.67', 'Answer = 0.66', 'Answer = 0.6']) {
    const m = mark([...base, t], '0.667', qi);
    ok(m.rep.lines[5].status !== 'break', `a correct rounding, truncation or exact form is never crossed: ${t} (${m.rep.lines[5].status}: ${String(m.rep.lines[5].note).slice(0, 60)})`);
  }
  for (const t of ['Answer = 0.68', 'Answer = 0.65', 'Answer = 1.2']) { const m = mark([...base, t], '0.667', qi); ok(m.page?.lines?.[5]?.status !== 'checked', `a wrong value is not ticked: ${t}`); }
  const { mayBeRoundingOf } = SP;
  ok(mayBeRoundingOf('0.67', 2 / 3, '0.6667') && mayBeRoundingOf('0.7', 2 / 3, '') && mayBeRoundingOf('2/3', 0.6667, '0.6667') && mayBeRoundingOf('1200', 1234, '1234'), 'roundings to places and to figures, and an exact form');
  ok(!mayBeRoundingOf('-17', -18, '-18') && !mayBeRoundingOf('0.68', 2 / 3, '0.6667') && !mayBeRoundingOf('4', 2.9, '2.9') && !mayBeRoundingOf('0.65', 0.6667, '0.6667'), 'a different value is not a rounding');
  // a unit on the line: no cross from the contradiction rule
  const withUnit = mark([...base, 'Area = 0.7 cm²'], '0.667', qi);
  ok(withUnit.rep.lines[5].status !== 'break', 'a value with a unit is not crossed by the contradiction rule');
}

// ── India: display passes never run for an India question ────────────────────────────────────────────────────────────────────────────────────
{
  const NEW = new Set(['factors-defined', 'part-derivatives', 'rule-statement', 'rule-expansion', 'substitution-into-derivative']);
  const k = Object.keys(G.GENERATORS).find(x => /^c12-/.test(x));
  const base = G.generateQuestion(k, 2, 5);
  // an India question carrying the owner's prompt and page: nothing of the style pass reaches it (no new class, no neutral restatement from the group rule, no named answer)
  const india = { ...base, prompt: PROMPT, answerType: 'numeric', answer: { value: -18 }, stepcheck: undefined };
  const r = MARKER_OPS.practice({ q: india, answer: '-18', working: PAGE.join('\n'), evidenceIfWrong: true, policy }, () => {});
  const lines = (r.evidence.shownReport || r.evidence.stepReport)?.lines ?? [];
  ok(india.contentId.startsWith('gen:c12-'), 'the carrier is an India question');
  ok(lines.every(l => !NEW.has(l.tickClass) && !l.explain && l.tickClass !== 'conclusion-matches'), `no style-pass class on an India question (${lines.map(l => l.tickClass ?? '-').join(',')})`);
  const idx = await import('../../client/src/engine/displayFields.js');
  const rep = { lines: PAGE.map(t => ({ text: t, status: 'note', state: 'unverified' })) };
  ok(idx.displayFields(india, rep, { correct: true, accepts: () => true }) !== null, 'displayFields is a pure function; markerOps gates it to the Australian generated banks');
}

// ── the mutation scan: every line the pass ticks or neutralises, one character changed ───────────────────────────────────────────────────────
{
  const ast = s => { try { return PP.astOf(s); } catch { return null; } };
  const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  const f = x => (4 * x - 3) * (2 * x + 1), d = x => 16 * x - 2;
  const evAt = (s, x) => { const a = ast(s); if (!a || a.t === 'equation') return NaN; try { return EX.evaluate(a, { x }); } catch { return NaN; } };
  const side = t => PP.clean(t).replace(/^=\s*/, '').split('=').pop().trim();
  const REF = {
    2: t => { const m = /^(?:let\s+)?u\s*=\s*(.+?)\s*(?:,|and)\s*v\s*=\s*(.+)$/i.exec(PP.clean(t)); return !!m && [0.4, 1.7, -2.2].every(x => near(evAt(m[1], x) * evAt(m[2], x), f(x))); },
    4: t => { const s = side(t); return [0.4, 1.7, -2.2].every(x => near(evAt(s, x), d(x))); },
    8: t => { const m = /^(?:dy\/dx|y′|y')\s*=\s*(.+)$/.exec(PP.clean(t)); return !!m && near(evAt(m[1], -1), -18) && false || (!!m && (() => { const e = ast(m[1]); if (!e || e.t === 'equation') return false; try { return near(EX.evaluate(e, {}), -18); } catch { return false; } })()); },
    11: t => { const m = /^Gradient\s*=\s*(.+)$/.exec(PP.clean(t)); return !!m && near(evAt(m[1], 0), -18); }
  };
  let scanned = 0, accepted_ = 0, falseAccepts = [];
  const MUT = (t) => {
    const out = new Set();
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      out.add(t.slice(0, i) + t.slice(i + 1));
      if (/\d/.test(c)) for (const d2 of [1, -1, 3]) { const n = (Number(c) + d2 + 10) % 10; out.add(t.slice(0, i) + n + t.slice(i + 1)); }
      if (c === '+') out.add(t.slice(0, i) + '−' + t.slice(i + 1));
      if (c === '−' || c === '-') out.add(t.slice(0, i) + '+' + t.slice(i + 1));
      if (c === 'x') out.add(t.slice(0, i) + 'y' + t.slice(i + 1));
      if (c === '′') out.add(t.slice(0, i) + t.slice(i + 1));
    }
    out.delete(t);
    return [...out];
  };
  for (const i of [2, 4, 8, 11]) {
    for (const mu of MUT(PAGE[i])) {
      const p = PAGE.slice(); p[i] = mu;
      const m = mark(p); scanned++;
      if (state(m, i) === 'checked') { accepted_++; if (!REF[i](mu)) falseAccepts.push(`${i + 1}: ${mu}`); }
    }
  }
  // the rule statement (line 4) and the condition (line 8) have no numeric reference: the table is exact, so a mutant is accepted only when it is one of the table's own forms
  for (const i of [3, 7]) for (const mu of MUT(PAGE[i])) {
    const p = PAGE.slice(); p[i] = mu; const m = mark(p); scanned++;
    if (accepted(m, i)) { accepted_++; const okForm = i === 3 ? SP.ruleStatementOf(mu)?.kind === 'product' : /^(?:at|when|sub|put)?\s*,?\s*x\s*=\s*[−-]1\s*[:,]?$/i.test(PP.clean(mu).replace(/\s+/g, ' ')); if (!okForm) falseAccepts.push(`${i + 1}: ${mu}`); }
  }
  console.log(`style mutation scan: ${scanned} single-character mutants of the 6 lines the pass proves (3, 4, 5, 8-condition 8, 9, 12), ${accepted_} still accepted (each still true by an independent reference), ${falseAccepts.length} accepted that the reference calls false`);
  ok(falseAccepts.length === 0, `no false mutant is accepted: ${falseAccepts.slice(0, 8).join(' | ')}`);
  ok(scanned > 150 && accepted_ < scanned / 3, `the scan is not vacuous (${scanned} mutants, ${accepted_} accepted)`);
}


// The exponential proof is prompt-only, exact and conservative on ambiguous working.
{
  const { exponentialPageContext, exponentialPageClaim } = await import('../../client/src/engine/calculusSteps.js');
  const ctx = exponentialPageContext('Differentiate $y = e^{2x+6}$ using the chain rule.');
  const prior = ['Let u = 2x + 6, so y = e^u'];
  ok(!!ctx, 'exponential context is derived from the prompt, not the answer key');
  ok(exponentialPageClaim('dy/dx = e^u × 2', ctx, prior)?.status === 'ok', 'exponential coefficient exactly matches');
  ok(exponentialPageClaim('dy/dx = e^u × 3', ctx, prior)?.status === 'break', 'exponential wrong coefficient is disproved');
  for (const [line, before] of [
    ['dy/dx = e^u × 2 + 3', prior], ['dy/dx = e^u × 2 3', prior],
    ['dy/dx = e^u × 2', []], ['dy/dx = e^u × 2', [...prior, 'u = 7']],
    ['dy/dx = e^u × 2', [...prior, 'u = 3x + 6']],
    ['dy/dx = e^u × 2', [...prior, 'At x = 1']],
    ['dy/du = e^u × 2', prior], ['dy/dx = e^u × 2', ['Let u = 3x + 6']],
    ['= e^u × 2', prior], ['dy/dx = e^u × 2.0', prior],
  ]) ok(exponentialPageClaim(line, ctx, before) === null, 'exponential proof abstains: ' + line + ' / ' + before.join('; '));
  ok(exponentialPageContext('Differentiate $y = e^{2x+6}$ at x = 1.') === null, 'exponential point request not treated as a function');
  // An unread prior line may contain the very definition (or redefinition)
  // on which this display-only proof depends. Its text is not evidence.
  const { pageClaimLines } = await import('../../client/src/engine/pageClaimLines.js');
  const question = { contentId: 'gen:y12-chain', prompt: 'Differentiate $y = e^{2x+6}$ using the chain rule.' };
  const definition = { text: prior[0], status: 'note' };
  for (const factor of ['2', '3']) {
    const claim = { text: 'dy/dx = e^u × ' + factor, status: 'note' };
    const proof = pageClaimLines(question, { lines: [definition, claim] }, () => true);
    ok(proof.lines[1].status === (factor === '2' ? 'ok' : 'break'), 'readable prior supports exponential proof: ' + factor);
    for (const flag of ['unread', 'unreadable']) {
      for (const prefix of [[{ ...definition, [flag]: true }], [definition, { text: '?', status: 'note', [flag]: true }]]) {
        const report = { lines: [...prefix, claim] };
        const next = pageClaimLines(question, report, () => true);
        ok(next.lines.at(-1) === claim, 'exponential proof holds uncertain prior context: ' + flag + ' / ' + factor);
      }
    }
  }

}
// ── a line in the student's own letter (Let u = …) or at the student's own point (At x = 1): judged there (live defect, 1 Dec 2026, p07 of the real-photo run) ──────
// `dy/dx = 5u^4 × 2` is TRUE after `Let u = 2x + 6`, and was crossed ("does not follow from the question") because u was left unbound; the false cross also took the
// first-error slot, so the planted `= 10u^5` after it was only "Follows from the earlier slip". A line the engine cannot prove false under the page's own
// definition is never crossed; true under it is ticked with the substitution as the reason; a letter the page never defines is a note; display never moves a mark.
{
  const tex = t => t.replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/\^(-?\d+)/g, '^{$1}');
  const mkq = (y, answer) => withSchemePlan({ ...G.generateQuestion('y12-diff', 1, 7), prompt: `Differentiate $y = ${tex(y)}$ using the chain rule.`, answer }, 'y12-diff');
  const run = (q, lines, ans) => { const r = MARKER_OPS.practice({ q, answer: ans, working: lines.join('\n'), evidenceIfWrong: true, policy }, () => {}); const rep = r.evidence.shownReport || r.evidence.stepReport; const page = buildMarkedPage({ model: buildAnnotatedWorking({ lines, stepReport: rep, page: true }) }); return { r, rep, page, marks: T.buildTeacherMarks({ page }) }; };
  const crossedAt = (m, i) => m.rep.lines[i]?.status === 'break';
  const tickedAt = (m, i) => m.rep.lines[i]?.status === 'ok';
  // the real page (p07: y12-diff level 1 seed 7)
  const q7 = G.generateQuestion('y12-diff', 1, 7);
  const P7 = ['Differentiate y = (2x + 6)^5 using the chain rule.', 'Let u = 2x + 6, so y = u^5', 'du/dx = 2 and dy/du = 5u^4', 'Chain rule: dy/dx = dy/du × du/dx', 'dy/dx = 5u^4 × 2', '= 10u^4', '= 10(2x + 6)^4', 'Answer: dy/dx = 10(2x + 6)^4'];
  const base = run(q7, P7, '10(2x + 6)^4');
  ok(P7.every((_, i) => !crossedAt(base, i)), 'p07: no line of the true chain-rule page is crossed');
  ok(tickedAt(base, 4) && tickedAt(base, 5) && tickedAt(base, 6), 'p07: dy/dx = 5u^4 × 2, = 10u^4 and the answer in x are ticked');
  const ph4 = base.marks.find(x => x.n === 5)?.phrase;
  ok(ph4 === 'With u = 2x + 6, this line equals dy/dx', `p07: the tick says why: ${ph4}`);
  const planted = run(q7, P7.map((t, i) => (i === 5 ? '= 10u^5' : t)), '10(2x + 6)^4');
  ok(!crossedAt(planted, 4) && crossedAt(planted, 5) && planted.rep.lines[5].note.includes('u = 2x + 6'), `p07 planted: the true line stays true, the planted = 10u^5 is crossed at its own line: ${planted.rep.lines[5].note}`);
  ok(!tickedAt(planted, 5), 'p07 planted: the wrong line is not ticked');
  ok(base.r.result.correct === true && planted.r.result.correct === true, 'the marks do not move: the answer is marked on its own');
  // every composite form, in both ways of writing the definition: a true line is never crossed; the same line with one number changed is never ticked
  const forms = [['(U)^4', 'u^4', '4u^3', U => `4(${U})^3`], ['(U)^5', 'u^5', '5u^4', U => `5(${U})^4`], ['sin(U)', 'sin u', 'cos u', U => `cos(${U})`], ['cos(U)', 'cos u', '-sin u', U => `-sin(${U})`], ['e^(U)', 'e^u', 'e^u', U => `e^(${U})`], ['ln(U)', 'ln u', '1/u', U => `1/(${U})`]];
  const inners = [['2x + 6', '2'], ['3x - 4', '3'], ['x^2 + 1', '2x'], ['3x^2 - 2', '6x'], ['4 - x', '-1']];
  let trueLines = 0, crossedTrue = 0, wrongLines = 0, wrongTicked = 0, wrongCrossed = 0;
  for (const [yOf, yu, dydu, dydx] of forms) for (const [U, du] of inners) {
    const y = yOf.replace('U', U), ans = `${dydx(U)} * (${du})`.replace(/(\d)\(/g, '$1*(');
    const q = mkq(y, { expr: ans });
    const t1 = [`Differentiate y = ${y} using the chain rule.`, `Let u = ${U}, so y = ${yu}`, `du/dx = ${du} and dy/du = ${dydu}`, 'Chain rule: dy/dx = dy/du × du/dx', `dy/dx = ${dydu} × ${du}`, `dy/dx = ${dydx(U)} × ${du}`];
    const t2 = [`Differentiate y = ${y} using the chain rule.`, `u = ${U}`, `y = ${yu}`, `dy/du = ${dydu}`, `du/dx = ${du}`, 'dy/dx = dy/du × du/dx', `dy/dx = ${dydu} × ${du}`, `dy/dx = ${dydx(U)} × ${du}`];
    for (const [t, claim] of [[t1, 4], [t2, 6]]) {
      const m = run(q, t, `${dydx(U)} × ${du}`);
      trueLines += t.length; crossedTrue += t.filter((_, i) => crossedAt(m, i)).length;
      if (/^e\^/.test(y)) {
        // The display proof must not change the report used for method credit,
        // awarded marks or rubric evidence, even with the final answer wrong.
        for (const answer of [ans, '99991']) {
          const text = t.join('\n');
          const result = MARKER_OPS.practice({q, answer, working: text, evidenceIfWrong: true, policy}, () => {}).result;
          const on = stepEvidence(q, answer, text, result, {slipWarnings: true});
          const off = stepEvidence(q, answer, text, result, {slipWarnings: true, proved: false});
          const deciding = e => JSON.stringify([e.stepReport, e.partial, e.board, e.topicTicks, practiceMarksEarned(q, result, e, marksPossibleFor(q))]);
          ok(deciding(on) === deciding(off), 'exponential display preserves authoritative evidence and awarded marks');
        }
      }
      ok(tickedAt(m, claim), `${y} with u = ${U}: ${t[claim]} is ticked`);
      const bump = t[claim].replace(/(×\s*)(-?\d+)(x?)$/, (all, a, n, x) => `${a}${Number(n) + 1}${x}`);
      if (bump !== t[claim]) { const w = t.slice(); w[claim] = bump; const mw = run(q, w, `${dydx(U)} × ${du}`); wrongLines++; if (tickedAt(mw, claim)) wrongTicked++; if (crossedAt(mw, claim)) wrongCrossed++; }
    }
  }
  ok(crossedTrue === 0, `${trueLines} true chain-rule lines in u, ${crossedTrue} crossed`);
  ok(wrongTicked === 0 && wrongCrossed === wrongLines, `${wrongLines} wrong coefficient variants: ${wrongTicked} ticked, ${wrongCrossed} crossed`);
  // a letter the page never defines is not provable: a note, never a cross, never a tick
  const un = run(q7, ['Differentiate y = (2x + 6)^5 using the chain rule.', 'dy/dx = 5w^4 × 2', '= 10(2x + 6)^4'], '10(2x + 6)^4');
  ok(un.rep.lines[1].status !== 'ok', `a letter the page never defines is never ticked (judged as before: ${un.rep.lines[1].status})`);
  // a letter defined two different ways is not read either way
  const two = run(q7, ['Differentiate y = (2x + 6)^5 using the chain rule.', 'Let u = 2x + 6', 'Let u = 3x', 'dy/dx = 5u^4 × 2'], '10(2x + 6)^4');
  ok(two.rep.lines[3].status !== 'break' && two.rep.lines[3].status !== 'ok', `a letter defined twice is not provable: ${two.rep.lines[3].status}`);
  // product and quotient rule with named u, v, u', v'  (real generated questions: y12-diff level 2 seed 7 and level 3 seed 8)
  const prod = G.generateQuestion('y12-diff', 2, 7);
  const pr = ['Use the product rule to differentiate y = x^3(x + 5), giving your answer expanded and simplified.', 'Let u = x^3 and v = x + 5', "u' = 3x^2 and v' = 1", "dy/dx = u'v + uv'", 'dy/dx = 3x^2(x + 5) + x^3(1)', '= 3x^3 + 15x^2 + x^3', '= 4x^3 + 15x^2'];
  const mp = run(prod, pr, '4x^3 + 15x^2'); ok(pr.every((_, i) => !crossedAt(mp, i)), `product rule in u and v: no true line crossed (${pr.map((_, i) => mp.rep.lines[i]?.status)})`);
  const pr2 = [pr[0], 'u = x^3', 'v = x + 5', 'du/dx = 3x^2', 'dv/dx = 1', 'dy/dx = v du/dx + u dv/dx', 'dy/dx = (x + 5)(3x^2) + (x^3)(1)', '= 4x^3 + 15x^2'];
  const mp2 = run(prod, pr2, '4x^3 + 15x^2'); ok(pr2.every((_, i) => !crossedAt(mp2, i)), `product rule written v du/dx + u dv/dx: no true line crossed (${pr2.map((_, i) => mp2.rep.lines[i]?.status)})`);
  const wr = pr.slice(); wr[3] = "dy/dx = u'v - uv'"; ok(!tickedAt(run(prod, wr, '4x^3 + 15x^2'), 3), "the wrong product rule u'v - uv' is not ticked");
  const wr2 = pr.slice(); wr2[4] = 'dy/dx = 3x^2(x + 5) + x^3(2)'; ok(crossedAt(run(prod, wr2, '4x^3 + 15x^2'), 4), 'a wrong product-rule expansion is crossed at its own line');
  const quot = G.generateQuestion('y12-diff', 3, 8);
  const qr = ['Find the gradient of y = (2x - 3)/(4x - 2) at the point where x = 1. Give your answer as a decimal.', 'Let u = 2x - 3 and v = 4x - 2', "u' = 2 and v' = 4", "dy/dx = (u'v - uv')/v^2", 'At x = 1: u = -1, v = 2', "dy/dx = (2(2) - (-1)(4))/2^2", '= 8/4 = 2'];
  const mq = run(quot, qr, '2'); ok(qr.every((_, i) => !crossedAt(mq, i)), `quotient rule in u and v: no true line crossed (${qr.map((_, i) => mq.rep.lines[i]?.status)})`);
  const qw = qr.slice(); qw[5] = 'dy/dx = (2(2) - (-1)(5))/2^2'; ok(!tickedAt(run(quot, qw, '2'), 5), 'a wrong quotient-rule substitution is not ticked');
  // the value at the point the page fixed: true lines are not crossed, a wrong value is not ticked
  const qe = mkq('(3x^2 + 1)^4', { expr: '24x(3x^2 + 1)^3' });
  const pt = ['Differentiate y = (3x^2 + 1)^4 using the chain rule.', 'Let u = 3x^2 + 1, so y = u^4', 'dy/dx = 4(3x^2 + 1)^3 × 6x', 'dy/dx = 24x(3x^2 + 1)^3', 'At x = 1:', 'dy/dx = 24(1)(3 + 1)^3', 'dy/dx = 24 × 64', '= 1536'];
  const mpt = run(qe, pt, '24x(3x^2 + 1)^3'); ok(pt.every((_, i) => !crossedAt(mpt, i)), `value at the page's own point: no true line crossed (${pt.map((_, i) => mpt.rep.lines[i]?.status)})`);
  ok(tickedAt(mpt, 5) && /^At x = 1 this line equals dy\/dx$/.test(mpt.marks.find(x => x.n === 6)?.phrase ?? ''), `the value at the point is ticked with its reason: ${mpt.marks.find(x => x.n === 6)?.phrase}`);
  const ptw = pt.slice(); ptw[5] = 'dy/dx = 24(1)(3 + 2)^3';
  ok(!tickedAt(run(qe, ptw, '24x(3x^2 + 1)^3'), 5), 'a wrong value at the point is not ticked');
  const ptn = pt.slice(); ptn[4] = 'Then:'; ok(tickedAt(run(qe, ptn, '24x(3x^2 + 1)^3'), 5) === false, 'no point on the page: the constant claim is not read at a point');

  // ── review of PR 1149: the point IN FORCE, the line's own point, a spaced exponent, a constant for a defined letter ──
  const Y = ['Differentiate y = (3x^2 + 1)^4 using the chain rule.', 'Let u = 3x^2 + 1, so y = u^4'];
  const st = (m, i) => m.rep.lines[i]?.status;
  // stale point: At x = 1 / 1536 (true) / At x = 2 / 1536 (wrong at 2) / the x = 1 value again (stale) / the value at 2 (true)
  const stale = run(qe, [...Y, 'At x = 1', 'dy/dx = 1536', 'At x = 2', 'dy/dx = 1536', 'dy/dx = 24(1)(4)^3', 'dy/dx = 48(13)^3'], '24x(3x^2 + 1)^3');
  ok(st(stale, 3) === 'ok', `stale page: the value at the point in force is ticked (${[2, 3, 4, 5, 6, 7].map(i => st(stale, i))})`);
  ok(st(stale, 5) !== 'ok', 'stale page: 1536 at x = 2 is not ticked');
  ok(st(stale, 6) !== 'ok' && st(stale, 6) !== 'break', 'stale page: the x = 1 value after At x = 2 is a note, neither ticked nor crossed');
  ok(st(stale, 7) === 'ok', 'stale page: 48(13)^3 at x = 2 is ticked');
  const three = run(qe, [...Y, 'When x = 1:', 'dy/dx = 1536', 'x = 2:', 'dy/dx = 48(13)^3', 'sub x = 3', 'dy/dx = 72(28)^3'], '24x(3x^2 + 1)^3');
  ok([3, 5, 7].every(i => st(three, i) === 'ok'), `a sequence of points (when x = a, x = a:, sub x = a): each value ticked at its own point (${[3, 5, 7].map(i => st(three, i))})`);
  const wrongNow = run(qe, [...Y, 'At x = 1', 'dy/dx = 1536', 'At x = 2', 'dy/dx = 1537'], '24x(3x^2 + 1)^3');
  ok(st(wrongNow, 5) !== 'ok', 'a value that fits no point is not ticked');
  // a line that names its own point
  for (const t of ['At x = 1, dy/dx = 24(1)(4)^3', 'x = 1: dy/dx = 24(1)(4)^3', 'dy/dx|x=1 = 1536', 'dy/dx at x = 1 = 1536', "y'(1) = 1536"]) {
    const m = run(qe, [...Y, 'At x = 2', t], '24x(3x^2 + 1)^3');
    ok(st(m, 3) === 'ok', `own point beats the point in force: ${t} (${st(m, 3)})`);
  }
  for (const t of ['At x = 1, dy/dx = 24(1)(4)^3 + 1', 'dy/dx|x=1 = 1537', "y'(1) = 48(13)^3"]) { const m = run(qe, [...Y, 'At x = 1', t], '24x(3x^2 + 1)^3'); ok(st(m, 3) !== 'ok', `own point, wrong value, never ticked: ${t} (${st(m, 3)})`); }
  // multiple variables: the other letter's value is not the point
  const multi = run(qe, [...Y, 'At x = 1, y = 256', 'dy/dx = 1536'], '24x(3x^2 + 1)^3');
  ok(st(multi, 3) === 'ok', `a second letter on the point line does not hide the point (${st(multi, 3)})`);
  // spaced exponent: u^4 2 is u^42 or u^4 times 2, never crossed
  for (const t of ['dy/dx = 5 u^4 2', 'dy/dx = 5u^4 2', 'dy/dx = 5(2x + 6)^4 2']) {
    const m = run(q7, [P7[0], P7[1], t, '= 10(2x + 6)^4'], '10(2x + 6)^4');
    ok(st(m, 2) === 'note' && !crossedAt(m, 3), `a spaced number after an exponent is a note, never a cross: ${t} (${st(m, 2)}; the next line ${st(m, 3)})`);
  }
  ok(run(q7, [P7[0], 'dy/dx = 5(2x + 6)^4 × 2'], '10(2x + 6)^4').rep.lines[1].status === 'ok', 'a written times sign is read as written');
  // a constant given to a letter the page defined fixes a point
  const asg = run(q7, [P7[0], 'u = 2x + 6', 'u = 8', 'dy/dx = 10 × 4096', 'dy/dx = 10 × 4097'], '10(2x + 6)^4');
  ok(st(asg, 3) === 'ok', `u = 2x + 6 then u = 8 is x = 1: 10 × 4096 is ticked (${st(asg, 3)})`);
  ok(st(asg, 4) !== 'ok', 'the same page: 10 × 4097 is not ticked');
  const nl = run(qe, [...Y, 'u = 3x^2 + 1', 'u = 4', 'dy/dx = 24 × 64', 'dy/dx = 5'], '24x(3x^2 + 1)^3');
  ok(st(nl, 4) !== 'break', `a non-linear definition has no unique point: a constant line that could be true is never crossed (${st(nl, 4)})`);
  const none = run(q7, [P7[0], 'Let u = 2x + 6', 'dy/dx = 10 × 4097'], '10(2x + 6)^4');
  ok(st(none, 2) !== 'ok', 'no point on the page: a constant line is not ticked');

  // ── the second review: values at a stated point, and derivatives of the page's own f, g, h ──
  const PQ = ['Use the product rule to differentiate y = x^3(x + 5), giving your answer expanded and simplified.', 'Let u = x^3 and v = x + 5'];
  const pv = (t, extra = []) => run(prod, [...PQ, ...extra, t], '4x^3 + 15x^2');
  const at = (m, i) => m.rep.lines[i]?.status;
  const tickPhrase = (m, n) => m.marks.find(x => x.n === n)?.phrase ?? '';
  for (const t of ["At x = 1: u = 1, v = 6, u' = 3, v' = 1", 'At x = 1: u = 1, v = 6, du/dx = 3, dv/dx = 1', "At x = 2: u = 8, v = 7, u' = 12, v' = 1", 'At x = 1: du/dx = 3, dv/dx = 1']) {
    const m = pv(t); ok(at(m, 2) === 'ok', `values at a stated point, each clause true, are ticked: ${t} (${at(m, 2)})`);
    ok(/^At x = \d, each value checks against your own u/.test(tickPhrase(m, 3)), `the tick says why: ${tickPhrase(m, 3)}`);
  }
  for (const t of ["At x = 1: u = 1, v = 6, u' = 4, v' = 1", 'At x = 1: u = 2, v = 6, du/dx = 3, dv/dx = 1', "At x = 2: u = 8, v = 7, u' = 3, v' = 1", 'At x = 1: du/dx = 3, dv/dx = 2']) {
    const m = pv(t); ok(at(m, 2) === 'break' && m.rep.lines[2].note.length > 10, `one clause false at the point: crossed, naming it: ${t} (${at(m, 2)}: ${m.rep.lines[2].note})`);
  }
  { const m = pv("u' = 3 and v' = 1", ['At x = 1:']); ok(at(m, 3) === 'ok', `the point in force from an earlier line: u′ = 3 is ticked (${at(m, 3)})`);
    const w = pv("u' = 4 and v' = 1", ['At x = 1:']); ok(at(w, 3) === 'break', `the point in force: u′ = 4 is crossed (${at(w, 3)})`);
    const f = pv("u' = 3x^2 and v' = 1"); ok(at(f, 2) === 'ok', 'a function-level derivative needs no point'); const no = pv("u' = 3 and v' = 1"); ok(at(no, 2) !== 'ok' && at(no, 2) !== 'break', `a number for a changing derivative with no point on the page is a note (${at(no, 2)})`);
    const und = pv('At x = 1: w = 2, w\' = 1'); ok(at(und, 2) !== 'ok' && at(und, 2) !== 'break', `a letter the page never defined is a note (${at(und, 2)})`);
    const old = pv("At x = 2: u' = 3", ['At x = 1:']); ok(at(old, 3) === 'break', `the line's own point beats the point in force (${at(old, 3)})`); }
  // the numeric-answer product question (the stationary-point form): the display passes read the same page the same way
  { let qs = null; for (let sd = 1; sd <= 160 && !qs; sd++) { const c = G.generateQuestion('y12-diff', 2, sd); if (/y = x\^\{3\}\(x \+ 12\)\$ has two stationary/.test(c.prompt)) qs = c; }
    if (qs) { const P = ['Find the stationary points of y = x^3(x + 12).', 'Let u = x^3 and v = x + 12', "At x = 1: u = 1, v = 13, u' = 3, v' = 1", "u' = 3 and v' = 1"];
      const m = run(qs, P, '-9'); ok(!m.rep.lines.some(l => l?.status === 'break'), `numeric question: the true values at the point are not crossed (${m.rep.lines.map(l => l?.status)})`);
      const w = run(qs, [P[0], P[1], "At x = 1: u = 1, v = 13, u' = 4, v' = 1"], '-9'); ok(w.rep.lines[2]?.status === 'break', 'numeric question: a wrong value at the point is crossed'); } else ok(false, 'the stationary-point product question was found'); }
  // f, g, h defined by the page
  const FP = ['Use the product rule to differentiate y = x^3(x + 5), giving your answer expanded and simplified.'];
  const fp = (...ls) => run(prod, [...FP, ...ls], '4x^3 + 15x^2');
  { const m = fp('Let f(x) = 2x + 6', "f'(x) = 2"); ok(at(m, 2) === 'ok' && /^The derivative of your f\(x\) = 2x \+ 6$/.test(tickPhrase(m, 3)), `f′(x) = 2 after Let f(x) = 2x + 6 is ticked (${at(m, 2)}; ${tickPhrase(m, 3)})`);
    for (const t of ["f'(x) = 2", 'df/dx = 2', 'd/dx(f) = 2', 'd/dx(f(x)) = 2']) { const k = fp('Let f(x) = 2x + 6', t); ok(at(k, 2) === 'ok', `${t} is the derivative of your f (${at(k, 2)})`); }
    for (const t of ["f'(x) = 3", 'df/dx = 2x', 'd/dx(f) = 6', "f'(x) = 2x + 6"]) { const k = fp('Let f(x) = 2x + 6', t); ok(at(k, 2) === 'break', `${t} is not the derivative of your f: crossed (${at(k, 2)})`); }
    const g = fp('Let g(x) = x^2 + 1', "g'(x) = 2x"); ok(at(g, 2) === 'ok', 'g′(x) = 2x is ticked'); ok(at(fp('Let g(x) = x^2 + 1', "g'(x) = 2x + 1"), 2) === 'break', 'g′(x) = 2x + 1 is crossed');
    ok(at(fp('Let h(x) = 3x', "h'(x) = 3"), 2) === 'ok', 'h′(x) = 3 for h = 3x is ticked');
    const un = fp("f'(x) = 2"); ok(at(un, 1) !== 'ok' && at(un, 1) !== 'break', `f never defined: a note (${at(un, 1)})`);
    const twice = fp('Let f(x) = 2x + 6', 'Let f(x) = x^2', "f'(x) = 2"); ok(at(twice, 3) !== 'ok' && at(twice, 3) !== 'break', `f defined twice: a note (${at(twice, 3)})`);
    const nt = fp('Let g(x) = x^2', "g'(x) = 3"); ok(at(nt, 2) !== 'ok', 'a number for a changing derivative with no point is not ticked'); }

  // ── the third review: f′(a) and f(a) at a number, rounded decimals, y and dy/dx clauses on a point line ──
  const at3 = (m, i) => m.rep.lines[i]?.status;
  const f3 = (...ls) => run(prod, [...FP, ...ls], '4x^3 + 15x^2');
  for (const [def, t] of [['Let f(x) = x^3', "f'(0) = 0"], ['Let f(x) = x^3', "f'(2) = 12"], ['Let f(x) = 2x + 6', "f'(1) = 2"], ['Let f(x) = x^3', 'f(2) = 8'], ['Let f(x) = x^3', "f''(2) = 12"], ['Let f(x) = x^3', "f'(x) = 3x^2"]]) {
    const m = f3(def, t); ok(at3(m, 2) === 'ok', `${def}, ${t} is true of the page's own f: ticked (${at3(m, 2)})`); }
  for (const [def, t] of [['Let f(x) = x^3', "f'(2) = 13"], ['Let f(x) = x^3', 'f(2) = 9'], ['Let f(x) = x^3', "f''(2) = 6"], ['Let f(x) = 2x + 6', "f'(1) = 3"]]) {
    const m = f3(def, t); ok(at3(m, 2) === 'break', `${def}, ${t} is false of the page's own f: crossed (${at3(m, 2)})`); }
  { const m = f3("g'(2) = 12"); ok(at3(m, 1) === 'note', `a name neither the question's nor the page's is a note (${at3(m, 1)})`);
    const mm = f3('Let f(x) = x^3', 'Let f(x) = x^2', "f'(2) = 12"); ok(at3(mm, 3) === 'note', `f defined twice: a note (${at3(mm, 3)})`); }
  // rounded values: correctly rounded or truncated is true, more than one unit in the last place off is false, in between is a note; a trig decimal needs the angle unit
  const rr = (def, t, pre = []) => f3(...pre, def, t);
  for (const [def, t] of [['Let u = e^x', 'At x = 1: u = 2.718'], ['Let u = e^x', 'At x = 1: u = 2.72'], ['Let u = e^x', 'At x = 2: u = 7.389'], ['Let u = e^x', 'At x = 2: u = 7.38'], ['Let u = ln(x)', 'At x = 2: u = 0.6931'], ['Let u = ln(x)', 'At x = 2: u = 0.693']]) {
    const m = rr(def, t); ok(at3(m, 2) === 'ok', `${t} (rounded or truncated, exact ${def}) is ticked (${at3(m, 2)})`); }
  for (const [def, t] of [['Let u = e^x', 'At x = 1: u = 2.7'], ['Let u = e^x', 'At x = 1: u = 2.7183'], ['Let u = e^x', 'At x = 2: u = 7.38906']]) { const m = rr(def, t); ok(at3(m, 2) !== 'break', `${t}: not crossed (${at3(m, 2)})`); }
  for (const [def, t] of [['Let u = e^x', 'At x = 1: u = 2.74'], ['Let u = e^x', 'At x = 2: u = 7.399'], ['Let u = e^x', 'At x = 1: u = 3.718']]) { const m = rr(def, t); ok(at3(m, 2) === 'break', `${t}: more than a unit in the last place off is crossed (${at3(m, 2)})`); }
  { const sin = rr('Let u = sin(x)', 'At x = 1: u = 0.8415'); ok(at3(sin, 2) === 'note', `a trig decimal with no angle unit on the page is a note (${at3(sin, 2)})`);
    const rad = rr('Let u = sin(x)', 'At x = 1: u = 0.8415', ['Work in radians.']); ok(at3(rad, 3) === 'ok', `radians fixed: ticked (${at3(rad, 3)})`);
    const radw = rr('Let u = sin(x)', 'At x = 1: u = 0.8425', ['Work in radians.']); ok(at3(radw, 3) === 'break', `radians fixed: 0.8425 is crossed (${at3(radw, 3)})`);
    const assigned = run(prod, [...FP, 'Let u = e^x', 'u = 2.718', 'dy/dx = 5'], '4x^3 + 15x^2'); ok(at3(assigned, 3) !== 'ok', 'a rounded constant for a non-linear definition fixes no point'); }
  // y and dy/dx clauses beside u, v clauses
  const PQ3 = [...PQ];
  const mix = (t) => run(prod, [...PQ3, t], '4x^3 + 15x^2');
  ok(at3(mix("At x = 1: u = 1, dy/dx = 19, u' = 3"), 2) === 'ok', 'a true dy/dx clause beside u and u′ at the point: ticked');
  ok(at3(mix("At x = 1: u = 1, dy/dx = 20, u' = 3"), 2) === 'break', 'a false dy/dx clause is crossed');
  ok(at3(mix("At x = 1: u = 1, dy/dx = 19, u' = 4"), 2) === 'break', 'a false u′ clause beside a true dy/dx is crossed');
  ok(at3(mix("At x = 1: y = 6, u' = 3"), 2) === 'ok', 'the question\'s y at the point is judged against the question');
  ok(at3(mix("At x = 1: u = 1, dy/dx = 19.0, u' = 3"), 2) !== 'break', 'a decimal dy/dx is not crossed');

  // ── the general rule: no line that main ticks or notes is crossed by this branch unless it is provably false ──
  // Every true line of 12 functions (polynomial, trigonometric, exponential, logarithmic) at 3 points as `f(a) = …`, `f′(a) = …`, `f″(a) = …`, `At x = a: u = …, v = 6` and
  // `At x = a: u′ = …`, the decimals correctly rounded and truncated, with and without the angle unit; main's verdict on each is in the fixture (written from a checkout of main).
  // Here: none is crossed, none main ticked is lost, and the same line two units in its last place off is never ticked.
  {
    const E = await import('../../client/src/engine/expr.js');
    const mainSt = JSON.parse((await import('node:fs')).readFileSync(new URL('./fixtures/page-claims-main-2026-12-01.json', import.meta.url), 'utf8'));
    const val = (t, x) => E.evaluate(E.parse(E.normalize(t)), { x });
    const d1 = (t, x) => (val(t, x + 1e-5) - val(t, x - 1e-5)) / 2e-5, d2 = (t, x) => (val(t, x + 1e-3) - 2 * val(t, x) + val(t, x - 1e-3)) / 1e-6;
    const fmt = (v, dp, mode) => { const sc = 10 ** dp; return ((mode === 'trunc' ? Math.trunc(v * sc + 1e-9) : Math.round(v * sc)) / sc).toFixed(dp); };
    const P0 = 'Differentiate y = (2x + 6)^5 using the chain rule.';
    let n = 0, crossed = 0, lost = 0, wrongTicked = 0, missing = 0;
    for (const f of ['x^3', 'x^2 + 3x', '2x + 6', '3x^2 - 2x + 1', 'x^4', 'sin(x)', 'cos(2x)', 'e^x', 'e^(2x)', 'ln(x)', 'ln(3x + 1)', 'sqrt(x)']) for (const a of [1, 2, 0.5]) {
      const poly = !/sin|cos|e\^|ln|sqrt/.test(f), V = val(f, a), D = d1(f, a), D2 = d2(f, a), specs = [];
      const texts = (v, mode) => (poly ? [String(Math.round(v * 1e3) / 1e3)] : [fmt(v, 4, mode), fmt(v, 3, mode)]);
      for (const mode of ['round', 'trunc']) {
        for (const t of texts(V, mode)) { specs.push({ lines: [`Let f(x) = ${f}`, `f(${a}) = ${t}`], t }); specs.push({ lines: [`Let u = ${f}`, `At x = ${a}: u = ${t}, v = 6`], t }); }
        for (const t of texts(D, mode)) { specs.push({ lines: [`Let f(x) = ${f}`, `f'(${a}) = ${t}`], t }); specs.push({ lines: [`Let u = ${f}`, `At x = ${a}: u' = ${t}`], t }); }
        if (poly) for (const t of texts(D2, mode)) specs.push({ lines: [`Let f(x) = ${f}`, `f''(${a}) = ${t}`], t });
      }
      for (const radians of poly ? [false] : [false, true]) for (const sp of specs) {
        const pre = radians ? [P0, 'Work in radians.'] : [P0], L = [...pre, ...sp.lines], idx = L.length - 1;
        const st = run(q7, L, '10(2x + 6)^4').rep.lines[idx]?.status; n++;
        const before = mainSt[`${f}|${a}|${radians}|${sp.lines.at(-1)}`];
        if (before === undefined) missing++;
        if (st === 'break') crossed++;
        if (before === 'ok' && st !== 'ok') lost++;
        const dec = /\.(\d+)$/.exec(sp.t), unit = dec ? 10 ** -dec[1].length : 1, wt = dec ? (Number(sp.t) + 2 * unit).toFixed(dec[1].length) : String(Number(sp.t) + 1);
        const W = L.slice(); W[idx] = W[idx].replace(/(u'? = |\) = |= )-?[\d.]+(, v = 6)?$/, (m0, a0, b0) => `${a0}${wt}${b0 ?? ''}`);
        if (run(q7, W, '10(2x + 6)^4').rep.lines[idx]?.status === 'ok') wrongTicked++;
      }
    }
    ok(n === 822 && missing === 0, `the battery is the fixture's (${n} lines, ${missing} missing from the fixture)`);
    ok(crossed === 0, `${n} true lines about the page's own functions and rounded values: ${crossed} crossed`);
    ok(lost === 0, `no line main ticked is lost (${lost})`);
    ok(wrongTicked === 0, `the same lines two units in the last place off: ${wrongTicked} ticked`);
  }

  // the spaced-exponent rule never reads the upper limit of an integral or a sum as an exponent (integration-lines-check), and a real one is still read
  for (const t of ['∫_0^1 12x (x² + 8)⁵ dx', '\\int_0^1 12x dx', '∑_1^5 2n']) ok(!EX.spacedExponent(t), `an upper limit is not a spaced exponent: ${t}`);
  for (const t of ['5u^4 2', 'x^2 3', '5 u^4 2x']) ok(EX.spacedExponent(t), `a spaced number after an exponent is read: ${t}`);
  ok(!EX.spacedExponent('sin^2 3x'), 'a function power ends at the space');
}

// ── the named answer: exact binding to the asked quantity ───────────────────────────────────────────────────────────────────────────────────
{
  const q = p => ({ prompt: p });
  const nm = (p, t) => SP.namedAnswerOf(q(p), t);
  ok(nm('Find the area of the triangle.', 'Area = 12 cm²')?.valueText === '12', 'Area = 12 cm² under "Find the area"');
  ok(nm('Find the maximum velocity of the particle.', 'Maximum velocity = 12 m/s')?.valueText === '12', 'a named quantity with its modifier');
  ok(nm('Find $k$.', '∴ k = 7')?.valueText === '7', '∴ k = 7 under "Find k"');
  ok(nm('Find the value of $k$.', 'So k = 7')?.valueText === '7', 'So k = 7');
  ok(nm('Find the area.', 'Answer: 84')?.valueText === '84', 'Answer: 84 is the answer label');
  ok(nm('Find the area of the triangle.', 'So the area is 84 square units.')?.valueText === '84', 'a conclusion sentence with the asked quantity');
  ok(nm('Find the area and the perimeter.', 'Area = 12') === null, 'two quantities asked: the name binds nothing');
  ok(nm('Find the area. Hence find the perimeter.', 'Area = 12') === null, 'a second ask: the name binds nothing');
  ok(nm('(a) Find the area. (b) Find the perimeter.', 'Area = 12') === null, 'parts: the name binds nothing');
  ok(nm('Find the area of the triangle.', 'Perimeter = 12') === null, 'a quantity the question does not ask');
  ok(nm('Find the gradient.', 'Gradient of the tangent = 4') === null, 'a label with words that are not the question\'s');
  ok(nm('Find the area.', 'Area = 12 and Perimeter = 5') === null, 'two values on one line');
  ok(nm('Show that the area is 12.', 'Area = 12') === null, 'no ask of a quantity: nothing is bound');
}

console.log(`STUDENT STYLE PAGES: ${fail ? 'FAIL' : 'PASS'} — ${pass}/${pass + fail} checks — the owner's product-rule page, true variants, near misses, a single-character mutation scan, named answers`);
if (fail) process.exit(1);
