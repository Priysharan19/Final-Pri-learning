// Coverage pass (R4, display only): the fourth page pass (client/src/engine/pageProofs4.js) and the display fields that read it (engine/displayFields.js).
// A value stated with no relation to check is neutral ("A value stated without working"); a value that is the value of the line above carried on is a tick; a line that
// could be a WRONG continuation, a wrong last number or a claim of any kind stays a note. Adversarial cases first (false near-misses must not tick or neutralise; true
// variants must not be crossed), then the same through the real marker.
//   node server/test/page-proofs4-check.mjs
import './support/hermetic.mjs';
process.env.PRI_EDITION = 'prithagoras'; delete process.env.PRI_QBANK_DIR;
const { pageProofs4, valuesOf, aboveValue } = await import('../../client/src/engine/pageProofs4.js');
const { displayFields } = await import('../../client/src/engine/displayFields.js');
const { openNote } = await import('../../client/src/engine/provedLines.js');
const { classOf, phraseOf } = await import('../../client/src/components/markedPageTeacher.js');
let pass = 0; const failures = [];
const ok = (c, l) => { if (c) pass++; else failures.push(l); };

const note = (text, extra = {}) => ({ text, status: 'note', state: 'unverified', unverified: true, ...extra });
const tick = text => ({ text, status: 'ok', state: 'verified' });
const CID = 'gen:y11-lines:d1:s1';
const KEY = 12;
// the server's own answer check, as a stand-in: the key 12 (a list [-4, 4, 2] for the list question)
const acceptsNum = t => Math.abs(Number(String(t).replace('%', '')) - KEY) < 1e-9;
const acceptsList = t => String(t).replace(/\s+/g, '') === '-4,4,2';
const Q = { contentId: CID, answerType: 'numeric', answer: { value: KEY }, prompt: 'Find the value.' };
const QL = { contentId: CID, answerType: 'set', answer: { values: [-4, 4, 2] }, prompt: 'Find the values.' };
const QNO = { contentId: CID, answerType: 'expression', answer: { expr: 'x+1' }, prompt: 'Simplify.' };
const run = (q, lines, limit = lines.length, accepts = acceptsNum) => pageProofs4(q, lines, limit, (l, i) => openNote(l), { accepts }).lines;
const kinds = (q, ...texts) => run(q, texts.map(t => note(t)), texts.length, q === QL ? acceptsList : acceptsNum).map(l => (l.status === 'ok' ? `tick:${l.tickClass}` : l.tickClass === 'stated-value' ? 'neutral' : 'note'));
const last = (q, ...texts) => kinds(q, ...texts).pop();
const mid = (q, ...texts) => kinds(q, ...texts, '12')[texts.length - 1];   // a line followed by a last line, so it is not the last

// ── 1. what is read as a value ───────────────────────────────────────────────
const shape = t => { const v = valuesOf(t); return v === null ? null : v.map(x => x.v); };
ok(JSON.stringify(shape('12')) === '[12]' && JSON.stringify(shape('-0.5')) === '[-0.5]', 'a number is a value');
ok(JSON.stringify(shape('4, 3, 5')) === '[4,3,5]', 'a list of numbers is values');
ok(JSON.stringify(shape('45°')) === '[45]' && JSON.stringify(shape('12 cm')) === '[12]' && JSON.stringify(shape('40%')) === '[40]', 'a number with a degree sign or a unit is a value');
ok(JSON.stringify(shape('±2')) === '[2,-2]' && JSON.stringify(shape('170±16')) === '[186,154]', '± states two values');
ok(JSON.stringify(shape('115,170')) === '[115170]', 'a thousands comma is one number');
ok(JSON.stringify(shape('(6C4)')) === '[15]' && JSON.stringify(shape('8!')) === '[40320]', 'a count and a factorial are values');
ok(shape('2*sqrt(2)') !== null && shape('(122/5)') !== null, 'a letter-free expression is a value');
ok(Math.abs(shape('(3*180°)/2')[0] - 270) < 1e-9, 'an expression of degrees is read in degrees');
for (const t of ['x', 'x = 3', 'd = 4', '(3, 0)', '(-4, 8)', '[-2,0)', 'x > 3', '3 = 4', '5 > 3', 'the answer is 12', 'sin x', '2x+1', '12 apples', 'P(3)=28', '≈ 0.1641', '1 → 2', '\\boxed{12}']) ok(shape(t) === null, `${t} is not read as a bare value`);
ok(aboveValue('2*sqrt(2)')?.open === true && aboveValue('(122/5)=24.4')?.open === false && aboveValue('x+1') === null, 'the line above: an unworked expression is open, a chain ending on a number is not, a letter is not read');

// ── 2. the pass on a page ────────────────────────────────────────────────────
// nothing to compute against: neutral
ok(mid(Q, '4, 3, 5') === 'neutral' && mid(Q, '12 cm') === 'neutral' && mid(Q, '45°') === 'neutral' && mid(Q, '7%') === 'neutral', 'with nothing above to compute against, a value, a list, a unit, a degree, a percent are neutral');
// a continuation
ok(kinds(Q, '(122/5)', '24.4', '12')[1] === 'tick:equal-to-line-above' && kinds(Q, '3+4', '7', '12')[1] === 'tick:equal-to-line-above', 'the value of the line above, carried on, is a tick');
ok(kinds(Q, '4!', '4!', '12')[1] === 'note', 'a line that only repeats the line above is not ticked');
// rule 1: a unit, a degree or a percent is judged exactly as a plain number is
for (const [above, bad] of [['3+4', '8 cm'], ['3+4', '8°'], ['3+4', '8%'], ['3+4', '8'], ['(3*180°)/2', '271°'], ['(3*180°)/2', '271'], ['(5210/1200)=4.3417', '7%'], ['(5210/1200)=4.3417', '7'], ['8.5%', '7.5%'], ['14.5%', '13.5%']]) ok(mid(Q, above, bad) === 'note', `${above} then ${bad} is a note, never neutral`);
ok(kinds(Q, '(3*180°)/2', '270°', '12')[1] === 'tick:equal-to-line-above', 'a unit is stripped and the same rules apply: 270° under (3*180°)/2 is the value carried on');
// rule 2: a list under a computable line is never neutral; a last-line list is held to the key as a list
ok(mid(Q, '3+4', '8, 9') === 'note' && mid(Q, '3+4', '7, 9') === 'note' && mid(Q, '(5210/1200)=4.3417', '1, 2') === 'note', 'a list under a computable line is a note (whatever its elements)');
ok(last(QL, '-4, 4, 2') === 'neutral' && last(QL, '-4, 4, 3') === 'note' && last(QL, '-4, 4') === 'note', 'a last-line list is checked against the key as a list');
// rule 3: a value that contradicts a worked-out line above is never neutral
for (const bad of ['4.35', '5', '99', '4.4', '4.33']) ok(mid(Q, '(5210/1200)=4.3417', bad) === 'note', `(5210/1200)=4.3417 then ${bad} is a note`);
ok(mid(Q, '(5210/1200)=4.3417', '4.34') === 'neutral' && mid(Q, '(5210/1200)=4.3417', '4.3') === 'neutral' && mid(Q, '(5210/1200)=4.3417', '4.3417') === 'note', 'a correct rounding of the value above is neutral; the same text again is a note');
for (const bad of ['8', '70', '6']) ok(mid(Q, '3+4 = 7', bad) === 'note', `3+4 = 7 then ${bad} is a note`);
for (const bad of ['3.15', '3.2', '3.13']) ok(mid(Q, '3.14159', bad) === 'note', `3.14159 then ${bad} is a note`);
ok(mid(Q, '3.14159', '3.14') === 'neutral' && mid(Q, '3.14159', '3') === 'neutral', 'a correct rounding (3.14, 3) of 3.14159 is neutral');
ok(mid(Q, '2*sqrt(2)', '2.83') === 'neutral' && mid(Q, '2*sqrt(2)', '2.84') === 'note' && mid(Q, '2*sqrt(2)', '3') === 'neutral' && mid(Q, '2*sqrt(2)', '2') === 'note', 'under an unworked expression a correct rounding is neutral and anything else is a note');
// rule 4: the last line is neutral only when the answer check accepts it
ok(last(Q, 'x + 1', '13') === 'note' && last(Q, 'x + 1', '12') === 'neutral' && last(Q, 'x + 1', '12 cm') === 'neutral' && last(Q, 'x + 1', '13 cm') === 'note' && last(Q, 'x + 1', '13%') === 'note', 'the last line: the key is neutral, anything else (with or without a unit) is a note');
ok(kinds(Q, '4, 3, 5').pop() === 'note' && pageProofs4(Q, [note('12')], 1, (l, i) => openNote(l)).lines[0].status === 'note', 'with no answer check the last line is never neutral');
ok(mid(QNO, '13') === 'neutral' && mid(Q, 'x + 1', '13') === 'neutral', 'a value in the middle with nothing to compute against is neutral');
for (const t of ['d = 4', 'x = 3, 4', '(3, 0)', 'x > 3', '3 = 4', '12 apples', '2x + 1']) ok(mid(Q, t) === 'note', `${t} is left a note`);
// states the marker gave stay
{
  const lines = [note('7', { state: 'incomplete' }), note('8', { candidate: true }), note('9', { slipFollow: true }), note('10', { note: 'Follows from the earlier slip.' }), note('11', { unread: true }), { text: '12', status: 'note', state: 'wrong' }, tick('13'), { text: '14', status: 'break', state: 'wrong' }];
  const out = run(QNO, lines);
  ok(out.every((l, i) => l === lines[i]), 'an incomplete, candidate, slip, unread, wrong, ticked or crossed line is never touched');
}
{
  const lines = [note('4, 3, 5'), { text: 'x = 9', status: 'break', state: 'wrong' }, note('6, 7')];
  const out = run(QNO, lines, 1);
  ok(out[0].tickClass === 'stated-value' && out[2] === lines[2], 'nothing at or after the first cross is touched');
}
ok(run(QNO, [note('4, 3, 5'), note('1')]).every(l => l.status !== 'break'), 'the pass never crosses');
{
  const r = run(QNO, [note('4, 3, 5'), note('1')])[0];
  ok(r.context === true && r.status === 'note' && !r.fact && r.tickClass === 'stated-value' && r.state === 'unverified', 'a stated value is neutral context: a note, not a tick, with no proof field');
  ok(phraseOf(classOf({ ...r, tickClass: 'stated-value' })) !== undefined, 'the class has a phrase');
}
// India (and any question that is not an Australian Years 11-12 one) never reaches the pass
{
  const lines = [note('4, 3, 5'), note('1')];
  for (const q of [{ answerType: 'numeric', answer: { value: 1 }, prompt: 'p' }, { contentId: 'gen:cbse-class10-quadratics:d1:s1', answerType: 'numeric', answer: { value: 1 }, prompt: 'p' }, { contentId: 'qb:jee-main-001', _bank: 'J12-X-001', answerType: 'numeric', answer: { value: 1 }, prompt: 'p' }, null]) {
    ok(pageProofs4(q, lines, lines.length, (l, i) => openNote(l), { accepts: () => true }).lines === lines, 'a question that is not Australian Years 11-12 is returned untouched');
  }
  const { stepEvidence } = await import('../platform/markerOps.js');
  const { checkAnswer } = await import('../../client/src/engine/checker.js');
  const G = await import('../../client/src/engine/generators/index.js');
  await G.loadAllBanks();
  const indian = [];
  for (const id of ['y7-equations', 'y7-angles', 'c11-counting-principle-reasoning', 'c11-complex-quadratic-reasoning']) { try { const q = G.generateQuestion(id, 1, 3); if (q && typeof q.prompt === 'string') indian.push(q); } catch { /* no such generator */ } }
  let seen = 0, stated = 0;
  for (const q of indian) { seen++; const ev = stepEvidence(q, '1', '4, 3, 5\n12\n1', checkAnswer(q, '1'), { slipWarnings: true }); for (const rep of [ev.stepReport, ev.shownReport]) for (const l of rep?.lines || []) if (l.tickClass === 'stated-value' || l.tickClass === 'equal-to-line-above') stated++; }
  ok(seen >= 3 && stated === 0, `no India-edition page (${seen} questions run through the marker) carries a stated-value or continuation line`);
}

// ── 3b. the reviewer's exact inputs, through the real marker and the marked page ──
{
  const { MARKER_OPS, markerView } = await import('../platform/markerOps.js');
  const G = await import('../../client/src/engine/generators/index.js'); await G.loadAllBanks();
  const { buildAnnotatedWorking } = await import('../../client/src/components/annotatedWorkingModel.js');
  const { buildMarkedPage } = await import('../../client/src/components/markedPageModel.js');
  const { tallyOf } = await import('../../client/src/components/markedPageTeacher.js');
  const page = (g, d, seed, typed, lines) => {
    const q = markerView({ ...G.generateQuestion(g, d, seed), _marking: 'final-answer-only' });
    const r = MARKER_OPS.practice({ q, answer: typed, working: lines.join('\n'), evidenceIfWrong: true, policy: { methodMarks: true } }, () => {});
    const rep = r.evidence.shownReport || r.evidence.stepReport;
    const model = buildAnnotatedWorking({ lines, stepReport: rep, page: true });
    return { rep, tally: tallyOf(buildMarkedPage({ model })), classes: rep.lines.map(l => l.tickClass || l.status) };
  };
  for (const [g, d, seed, typed, lines, why] of [
    ['y11-trigfunc', 1, 38, '270', ['(3× 180°)/2', '271°'], '271° under (3× 180°)/2'],
    ['y11-trigfunc', 1, 38, '270', ['(3× 180°)/2', '271'], 'a plain 271 under it'],
    ['y12-financial', 2, 6, '6', ['(5210/1200)=4.3417', '7%'], '7% under (5210/1200)=4.3417'],
    ['y12-financial', 3, 14, '7.5', ['7.5%', '8.5%'], '8.5% under 7.5%'],
    ['y12-stats', 4, 7, '13.5', ['13.5%', '14.5%'], '14.5% under 13.5%'],
    ['y12-fin-exact', 3, 1, '97325', ['67,501', '77,861', '97325'], '77,861 under 67,501, and 97325 under that']
  ]) {
    const p = page(g, d, seed, typed, lines);
    ok(p.classes[p.classes.length - 1] !== 'stated-value' && (lines.length < 3 || p.classes[1] !== 'stated-value'), `${g}/${d}/${seed}: ${why} is not neutral (${p.classes.join(', ')})`);
  }
  {
    const { buildMarkedPage } = await import('../../client/src/components/markedPageModel.js');
    const cards = [{ n: 1, status: 'checked' }, { n: 2, status: 'condition', stated: true }, { n: 3, status: 'checked' }];
    const pg = buildMarkedPage({ model: { cards, allChecked: true } });
    ok(pg.header.everyLine === false && pg.header.stated === 1 && pg.header.parts.some(x => x.key === 'mp.sum.stated'), 'a page with a stated value never reads "every line checked"');
  }
  const t = page('y12-fin-exact', 3, 1, '97325', ['67,501', '77,861', '97325']).tally;
  ok(!/0 not checked/.test(t), `the page does not read clean: ${t}`);
  const t2 = page('y11-trigfunc', 1, 38, '270', ['(3× 180°)/2', '271°']).tally;
  ok(/1 value without working\./.test(t2) && !/^0 lines correct\. 0 wrong\. 0 not checked/.test(t2), `a stated value has its own count: ${t2}`);
}

// ── 3. the display fields: the answer line ───────────────────────────────────
const accepting = (...texts) => t => texts.includes(String(t).trim());
const al = (q, lines, correct, accepts) => displayFields(q, { lines }, { correct, accepts });
const stated = text => ({ text, status: 'note', state: 'unverified', unverified: true, context: true, tickClass: 'stated-value' });
const line = text => ({ text, status: 'ok', state: 'verified' });
{
  const r = al(Q, [line('x = 3'), stated('12')], true, accepting('12'));
  ok(r.answerLine === 1 && r.lines[1].status === 'ok' && r.lines[1].tickClass === 'conclusion-matches', 'a value stated alone that the server\'s check accepts is the answer line, ticked as stating the answer');
  const w = al(Q, [line('x = 3'), stated('12')], false, accepting('12'));
  ok(w.answerLine === undefined && (w.lines || [stated('12'), stated('12')])[1].status === 'note', 'a wrong answer names no answer line and the stated line stays neutral');
  const n = al(Q, [line('x = 3'), stated('11')], true, accepting('12'));
  ok(n.answerLine === undefined && n.lines === undefined ? true : (n.answerLine === undefined && n.lines[1].status === 'note'), 'a stated value the check does not accept is not the answer line');
  const later = al(Q, [stated('12'), line('x = 5')], true, accepting('12'));
  ok(later.answerLine === undefined, 'a later line that states another value withdraws the answer line');
  const laterStated = al(Q, [stated('12'), stated('13')], true, accepting('12'));
  ok(laterStated.answerLine === undefined, 'a later stated number that is not the answer withdraws it too');
}
// a value written with a thousands comma, and a function of numbers, are offered to the answer check as values
ok(al(Q, [line('84,375 - 43,200 = 41,175')], true, accepting('41175')).answerLine === 0, 'a thousands comma is one number in a result');
ok(al({ ...Q, answer: { value: 0.5236 } }, [line('arcsin((1/2))')], true, t => Math.abs(Number(t) - 0.5235987755982989) < 1e-6).answerLine === 0, 'a function of a number is offered as its value');
ok(al({ ...Q, answer: { value: 0.5 } }, [line('arcsin((1/2))')], true, t => Math.abs(Number(t) - 0.5) < 1e-6).answerLine === undefined, 'and is not the answer when its value is not accepted');
ok(al({ ...Q, answer: { value: 0.5 } }, [line('sin(30)')], true, t => Math.abs(Number(t) - 0.5) < 1e-3).answerLine === undefined, 'a trig function of a bare number (degrees or radians?) is never read');
ok(al({ ...Q, answer: { value: 0.5 } }, [line('sin(30°)')], true, t => Math.abs(Number(t) - 0.5) < 1e-6).answerLine === 0, 'a trig function whose angle fixes its unit is');
ok(al(Q, [line('1, 2')], true, accepting('12')).answerLine === undefined, 'a list is not a thousands comma');

// ── 4. the coverage tool's reader text (tools/annotation-coverage.mjs): the flat line a handwriting reader returns for a line of TeX, with its TeX alongside ──
{
  const C = await import('../../tools/annotation-coverage.mjs');
  const f = C.readerFlat;
  const eq = (tex, want) => ok(f(tex) === want, `readerFlat(${tex}) = ${want} (got ${f(tex)})`);
  eq('\\dfrac{3}{4}', '3/4'); eq('\\tfrac{\\pi}{3}', 'π/3'); eq('\\frac{x+1}{x-1}', '(x+1)/(x-1)'); eq('90^\\circ', '90°'); eq('x=3\\pm\\sqrt3', 'x=3±√(3)');
  eq('e^{2x}', 'e^(2x)'); eq('x^2', 'x^2'); eq('\\binom{8}{3}', '(8C3)'); eq('2\\binom{7}{2}', '2(7C2)'); eq('\\sin 30^\\circ = \\tfrac12', 'sin 30° = 1/2'); eq('30\\,000', '30000');
  ok(f('\\begin{cases} x \\end{cases}') === null && f('\\overrightarrow{AB}') === null && f('\\unknowncommand x') === null, 'a layout the reader text would only guess at is not read');
  // what the tool does with them: a line the engine's own reading cannot give is flattened and carries its TeX; a line the engine reads keeps its own reading and carries none
  const q = { steps: [{ h: 'a', d: '$\\sin 30^\\circ = \\tfrac12$ and $x = 4$' }] };
  const r = C.authoredLines(q, () => null);
  ok(r.lines.length === 2 && r.unreadable === 0 && r.latex.length === 2 && r.latex[0].text === r.lines[0], 'a flattened line carries its TeX (the pair the marker takes as workingLatex)');
  const r2 = C.authoredLines(q, t => (/circ/.test(t) ? null : 'x=4'));
  ok(r2.lines.length === 2 && r2.latex.length === 1 && r2.flattened === 1, 'only a flattened line carries TeX');
  const r3 = C.authoredLines({ steps: [{ h: 'a', d: '$\\begin{cases} x \\end{cases}$' }] }, () => null);
  ok(r3.unreadable === 1 && r3.lines.length === 0, 'a line that cannot be flattened is still counted as unreadable, never dropped');
}

if (failures.length) { console.error(`PAGE PROOFS 4: FAIL (${failures.length})`); for (const f of failures) console.error('  ' + f); process.exit(1); }
console.log(`PAGE PROOFS 4: PASS: ${pass} checks`);
