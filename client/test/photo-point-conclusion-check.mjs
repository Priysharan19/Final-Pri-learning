// The photo reader must propose only the student's written coordinate pair,
// never solve the problem from the earlier calculations or use the answer key.
import assert from 'node:assert/strict';
import { lookedAt, proposeFinalAnswer, readsAsAnswer } from '../src/photo/finalAnswer.js';
import {generateQuestion,loadAllBanks} from '../src/engine/generators/index.js';

let n = 0;
const ok = (condition, description) => { assert.ok(condition, description); n += 1; };
const point = { answerType: 'point', prompt: 'Find the coordinates of the minimum.' };
const working = ['dy/dx = ln x + 1', 'ln x = -1', 'x = 1/e'];

for (const [written, pair, prompt=point.prompt] of [
  ['Minimum at (1/e,-1/e)', '(1/e,-1/e)'],
  ['Minimum at (e^(-2),-2e^(-2))', '(e^(-2),-2e^(-2))'],
  ['The stationary point is at (ln(2),sqrt(3))', '(ln(2),sqrt(3))', 'Find the stationary point.'],
  ['Therefore the local minimum is (2, 5).', '(2, 5)'],
  ['Vertex: (4,-9)', '(4,-9)', 'Find the vertex.'],
  ['P = (2,3)', 'P = (2,3)'],
  ['Point: (2, 3)', '(2, 3)', 'Find the coordinates of the point.'],
  ['the coordinates are (2,3)', '(2,3)', 'Find the coordinates.'],
]) {
  const result = proposeFinalAnswer([...working, written], {...point,prompt});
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
  'Point: (2,3) or (4,5)',
  'The coordinates are (2,3) or (4,5)',
]) {
  const result = proposeFinalAnswer([...working, written], point);
  ok(result.status === 'none' && result.best === null &&
     result.lineText === written && result.lineIndex === working.length,
  'incomplete or ambiguous line stays unread: ' + written);
}
ok(!readsAsAnswer('(2,3),(4,5)', point), 'two pairs cannot read as one');
ok(readsAsAnswer('(e^(-2),-2e^(-2))', point), 'nested parentheses are valid coordinate arithmetic');
const multiple = proposeFinalAnswer([...working, 'Minimum at (2,3)', 'Maximum at (4,5)'], {...point,prompt:'Find the minimum and maximum turning points.'});
ok(multiple.status === 'ambiguous' && multiple.candidates.length === 2 &&
   multiple.candidates.includes('(2,3)') && multiple.candidates.includes('(4,5)'),
   'different labelled points cannot silently be selected');
for(const [prompt,written] of [
  ['Find the maximum turning point.','Minimum at (2,3)'],
  ['Find the minimum turning point.','Maximum at (2,3)'],
  ['Find the x-intercept.','Minimum at (2,3)'],
  ['Find the centre of the circle.','Vertex: (2,3)'],
  ['Find the minimum turning point.','Conclusion: Maximum at (2,3)'],
  ['Find the maximum turning point.','Answer: min = (2,3)'],
  ['Find the minimum turning point.','Max: (2,3)'],
  ['Find the midpoint.','Centre: (2,3)'],
  ['Solve the simultaneous equations and give your answer as a point.','Minimum: (2,3)'],
]){
  const question={...point,prompt};
  const result=proposeFinalAnswer([...working,written],question);
  ok(result.status==='none'&&result.best===null&&result.lineIndex===working.length,'do not propose other role: '+prompt+' / '+written);
  const bare=proposeFinalAnswer([...working,'(2,3)'],question);
  ok(bare.status==='proposed'&&bare.answer==='(2,3)','unlabelled pair remains answer-blind: '+prompt);
}
for(const [prompt,written] of [
  ['Find the global maximum point.','Local maximum at (2,3)'],
  ['Find the absolute minimum point.','Local minimum at (2,3)'],
  ['Find the local maximum point.','Global maximum at (2,3)'],
  ['Find the global minimum point.','Minimum at (2,3)'],
  ['Find the minimum and maximum turning points.','Minimum at (2,3)'],
  ['Find the minimum and maximum turning points.','(2,3)'],
]){
  const q={...point,prompt},r=proposeFinalAnswer([written],q);
  ok(r.status==='none'&&r.best===null,'scope/multiple-role abstention: '+prompt+' / '+written);
}
ok(proposeFinalAnswer(['Absolute maximum at (2,3)'],{...point,prompt:'Find the global maximum point.'}).answer==='(2,3)','global and absolute synonyms');
ok(proposeFinalAnswer(['Local maximum at (2,3)'],{...point,prompt:'Find the local maximum point.'}).answer==='(2,3)','matching local scope');
ok(proposeFinalAnswer(['Minimum at (2,3)','Maximum at (2,3)'],{...point,prompt:'Find the minimum and maximum points.'}).status==='none','distinct roles with same pair still require confirmation');
ok(proposeFinalAnswer(['Minimum at (2,3)','Maximum at (4,5)'],point).status==='none','incompatible final role cannot fall back to earlier pair');
ok(proposeFinalAnswer(['Centre: (2,3)'],{...point,prompt:'Find the centre of the circle.'}).answer==='(2,3)','matching centre conclusion');
ok(proposeFinalAnswer(['Minimum at (2,3)'],{...point,prompt:'Find the stationary point.'}).answer==='(2,3)','specific extremum is a candidate for the broader point ask');
// Real issued prompts use Markdown, TeX and possessive articles. The role
// check must bind the public ask, not infer a key from the coordinates.
await loadAllBanks();
for(const [generator,difficulty,seed,pattern,matching,other] of [
  ['y9-linear',2,12,/\*\*x-intercept\*\*/,'x-intercept: (2,3)','y-intercept: (2,3)'],
  ['y10-nonlinear',1,7,/its \*\*vertex\*\*/,'Vertex: (2,3)','x-intercept: (2,3)'],
  ['y10-nonlinear',4,45,/its \*\*\$y\$-intercept\*\*/,'y-intercept: (2,3)','x-intercept: (2,3)'],
]){
  const q=generateQuestion(generator,difficulty,seed);
  ok(q.answerType==='point'&&pattern.test(q.prompt),'issued fixture retains exact formatted ask');
  const wrongRole=proposeFinalAnswer([other],q);
  ok(wrongRole.status==='none'&&wrongRole.best===null,'issued formatted ask rejects '+other);
  ok(proposeFinalAnswer([matching],q).answer==='(2,3)','issued formatted ask retains written matching role');
  ok(proposeFinalAnswer(['(2,3)'],q).answer==='(2,3)','issued formatted ask retains unlabelled pair');
}
const xIntercept=generateQuestion('y9-linear',2,12);
for(const written of [
  'Ans. y-intercept: (0,2)','Answer is y-intercept: (0,2)','Therefore: y-intercept: (0,2)',
  '$y$-intercept: (0,2)','y–intercept: (0,2)','not the y-intercept: (0,2)',
  'x-intercept and y-intercept: (0,2)','Answer: not the x-intercept: (0,2)',
  'different point: (0,2)','y-intercept: (0,2), so (0,2)',
]){
  const r=proposeFinalAnswer([written],xIntercept);
  ok(r.status==='none'&&r.best===null,'no generic connector or label fallback: '+written);
}
for(const written of ['Ans. x-intercept: (2,0)','Answer is x-intercept: (2,0)','Therefore: x-intercept: (2,0)','$x$-intercept: (2,0)','x–intercept: (2,0)','the point is (2,0)','x = 2, y = 0']){
  const r=proposeFinalAnswer([written],xIntercept);
  ok(r.status==='proposed'&&r.answer.replace(/\s/g,'')==='(2,0)','valid whole point retained: '+written);
}
ok(proposeFinalAnswer(['x-intercept: (2*3,0)'],xIntercept).answer==='(2*3,0)','presentation cleanup never changes written multiplication');
ok(proposeFinalAnswer(['x-intercept: (2,0)','not the y-intercept: (0,2)','done'],xIntercept).status==='none','negated later label remains unresolved after note');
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
