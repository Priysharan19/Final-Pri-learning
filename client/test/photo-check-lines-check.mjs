// Read the student's answer, not a separate line on which they verify it.
import assert from 'node:assert/strict';
import { isCheckLine, proposeFinalAnswer } from '../src/photo/finalAnswer.js';

let n = 0;
const ok = (condition, description) => { assert.ok(condition, description); n += 1; };
const cases = [
  ['point', '(1,2)', '(3,4)'],
  ['numeric', '4', '5'],
  ['expression', '2x', '3x'],
  ['set', '{1,2}', '{4,5}'],
  ['ratio', '1:2', '2:3'],
  ['interval', '[1,2]', '[3,4]'],
  ['vector', '(1,2)', '(3,4)'],
  ['matrix', '[[1,2],[3,4]]', '[[2,3],[4,5]]'],
];
for (const [answerType, answer, check] of cases) {
  const question = { answerType, prompt: 'Find the answer.' };
  const checkLine = 'Check: answer: ' + check;
  const onlyCheck = proposeFinalAnswer([checkLine, 'done'], question);
  ok(onlyCheck.status === 'none' && onlyCheck.best === null, answerType + ': verification alone is not an answer');
  const both = proposeFinalAnswer(['answer: ' + answer, checkLine, 'done'], question);
  ok(both.status === 'proposed' && both.answer === answer && both.line === 0,
    answerType + ': never replace or add ambiguity to a genuine answer with a check');
  const trailing = proposeFinalAnswer(['answer: ' + answer, checkLine], question);
  ok(trailing.status === 'proposed' && trailing.answer === answer && trailing.line === 0,
    answerType + ': trailing check remains excluded');
}

const point = { answerType: 'point', prompt: 'Find the coordinates of the minimum.' };
for (const prefix of ['1. Check:', '(i) Check:', 'a) verification:', '✓ Check:', 'then check:', '∴ check:']) {
  const line = prefix + ' answer: (1,2)';
  const result = proposeFinalAnswer([line, 'done'], point);
  ok(isCheckLine(line) && result.status === 'none' && result.best === null,
     'a check with an ordinary leading mark is still a check: ' + prefix);
}
const earlier = 'Minimum at (2,3)';
const incomplete = 'Minimum at (4,)';
const after = proposeFinalAnswer([earlier, incomplete, 'done'], point);
ok(after.status === 'none' && after.best === null && after.lineText === incomplete && after.lineIndex === 1,
  'an unreadable revised conclusion cannot be replaced by an earlier one after a trailing note');
const finished = proposeFinalAnswer([earlier, incomplete, '(4,5)'], point);
ok(finished.status === 'ambiguous' && finished.candidates.length === 2,
  'when both written pairs are present ask rather than guess which answer');
ok(!isCheckLine('Answer: (1,2)') && !isCheckLine('checkered region = 12'), 'normal answers and words merely starting with check are not checks');
console.log(`PHOTO CHECK LINES: ${n} checks passed`);
