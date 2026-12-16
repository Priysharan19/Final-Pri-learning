// The photo reader must propose only the student's written coordinate pair,
// never solve the problem from the earlier calculations or use the answer key.
import assert from 'node:assert/strict';
import { lookedAt, proposeFinalAnswer, readsAsAnswer } from '../src/photo/finalAnswer.js';

let n = 0;
const ok = (condition, description) => { assert.ok(condition, description); n += 1; };
const point = { answerType: 'point', prompt: 'Find the coordinates of the minimum.' };
const working = ['dy/dx = ln x + 1', 'ln x = -1', 'x = 1/e'];

for (const [written, pair] of [
  ['Minimum at (1/e,-1/e)', '(1/e,-1/e)'],
  ['Minimum at (e^(-2),-2e^(-2))', '(e^(-2),-2e^(-2))'],
  ['The stationary point is at (ln(2),sqrt(3))', '(ln(2),sqrt(3))'],
  ['Therefore the local minimum is (2, 5).', '(2, 5)'],
  ['Vertex: (4,-9)', '(4,-9)'],
  ['P = (2,3)', 'P = (2,3)'],
]) {
  const result = proposeFinalAnswer([...working, written], point);
  ok(result.status === 'proposed' && result.answer === pair && result.line === working.length, written);
}

// A mathematically wrong answer stays exactly what was written. Extracting it
// must not depend on any answer-key or worked-solution fields.
const wrong = 'Minimum at (7,8)';
for (const answer of ['(1/e,-1/e)', '(7,8)']) {
  const result = proposeFinalAnswer([...working, wrong], { ...point, answer });
  ok(result.status === 'proposed' && result.answer === '(7,8)', 'answer-blind extraction');
}

for (const written of [
  'Minimum at x=2',
  'Minimum at (e^(-2),)',
  'Minimum at (,3)',
  'Minimum at (a,3)',
  'Minimum at (2,3,4)',
  'Minimum at (e^(-2,-2),4)',
  'Minimum at (e^(-2,-3)',
  'Minimum not at (2,3)',
  'Minimum at (2,3) or (4,5)',
]) {
  const result = proposeFinalAnswer([...working, written], point);
  ok(result.status === 'none' && result.best === null &&
     result.lineText === written && result.lineIndex === working.length,
  'incomplete or ambiguous line stays unread: ' + written);
}
ok(!readsAsAnswer('(2,3),(4,5)', point), 'two pairs cannot read as one');
ok(readsAsAnswer('(e^(-2),-2e^(-2))', point), 'nested parentheses are valid coordinate arithmetic');
const multiple = proposeFinalAnswer([...working, 'Minimum at (2,3)', 'Maximum at (4,5)'], point);
ok(multiple.status === 'ambiguous' && multiple.candidates.length === 2 &&
   multiple.candidates.includes('(2,3)') && multiple.candidates.includes('(4,5)'),
   'different labelled points cannot silently be selected');
const withNote = proposeFinalAnswer([...working, wrong, 'this is a minimum'], point);
ok(withNote.status === 'proposed' && withNote.answer === '(7,8)' && withNote.line === working.length,
   'explicit conclusion remains the candidate before a trailing note');
for (const written of ['Minimum at x=4', 'Minimum at (4,)', 'Minimum at (4,5) or (6,7)', 'Minimum not at (2,3)']) {
  const result = proposeFinalAnswer([...working, 'Minimum at (2,3)', written], point);
  ok(result.status === 'none' && result.best === null && result.lineText === written,
     'unreadable latest conclusion cannot be replaced by an older pair: ' + written);
}
const diagnosis = lookedAt(['ln x = -1', 'Minimum at (e^(-2),)'], point);
ok(diagnosis.lineIndex === 1 && diagnosis.best === null, 'diagnostic cites the unread conclusion, not the preceding equation');
console.log(`PHOTO POINT CONCLUSION: ${n} checks passed`);
