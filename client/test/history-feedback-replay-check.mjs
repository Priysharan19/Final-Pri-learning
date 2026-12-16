import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { savedHistoryFeedback } from '../src/local/historyFeedback.js';

const row = () => {
  const value = ({
  id: 'local-q', pid: 'student', answered: 1, mode: 'topic', serverQuestionId: 'server-q', payload: { answer: 'NEVER PROJECT THIS' },
  serverReceipt: { authoritative: true, resolved: true, correct: false, questionId: 'server-q', attemptId: 'attempt', submissionId: 'final', reading: { excludedLines: [1] }, solution: { answerText: 'NEVER PROJECT THIS' } },
  lastTry: { replay: { feedback: 'First try is not the final one' } },
  resolution: { correct: false, submissionId: 'final', replay: {
    feedback: 'Saved feedback',
    stepReport: { lines: [
      { text: 'x=2', status: 'ok' },
      { text: '3+4=7', status: 'ok', state: 'arithmetic' },
      { text: 'x=-2', status: 'break', diagnosis: { message: 'Saved reason', fix: 'NEVER PROJECT THIS' }, note: 'Saved note', box: [1,2,3,4] },
      { text: '2x=-4', status: 'ok', ecf: true },
      { text: 'some text', status: 'note', unreadable: true },
      { text: 'given', status: 'note', state: 'condition' },
      { text: 'not checked', status: 'note' }
    ] }
  } }
});
  value.serverReceipt.serverAcknowledgedAt = 1710000000000;
  value.serverReceipt.feedback = value.resolution.replay.feedback;
  value.serverReceipt.stepReport = structuredClone(value.resolution.replay.stepReport);
  return value;
};
const actual = savedHistoryFeedback(row());
assert.equal(actual.feedback, 'Saved feedback');
assert.deepEqual(actual.lines.map(l => l.kind), ['checked','arithmetic','wrong','carried','unread','context','unverified']);
assert.equal(actual.lines[2].diagnosis, 'Saved reason');
assert.equal(actual.lines[2].note, 'Saved note');
assert.equal(actual.excludedLines, true);
assert.doesNotMatch(JSON.stringify(actual), /NEVER PROJECT|First try|box/);
for (const mutate of [
  r => r.answered = 0, r => r.discardedAt = 1, r => r.examId = 'paper', r => r.mode = 'exam',
  r => r.payload.multipart = true, r => r.serverReceipt.authoritative = false, r => r.serverReceipt.resolved = false,
  r => r.serverReceipt.invalid = true, r => r.serverReceipt.revealed = true, r => r.serverReceipt.fromServerEvent = true,
  r => r.serverReceipt.questionId = 'another', r => r.serverReceipt.submissionId = 'first',
  r => delete r.serverReceipt.attemptId, r => delete r.serverReceipt.serverAcknowledgedAt, r => r.resolution.correct = true, r => delete r.resolution.replay
]) { const saved = row(); mutate(saved); assert.equal(savedHistoryFeedback(saved), null); }
const altered = row(); altered.resolution.replay = { feedback: 'tampered replay', stepReport: { lines: [{ text: 'tampered line', status: 'ok' }] } }; assert.deepEqual(savedHistoryFeedback(altered), actual);
const old = row(); delete old.serverReceipt.feedback; delete old.serverReceipt.stepReport; assert.equal(savedHistoryFeedback(old), null);
const backend = readFileSync(new URL('../src/local/backend.js', import.meta.url), 'utf8');
const route = backend.slice(backend.indexOf("'GET /history/:id/detail'"), backend.indexOf('// ---- data safety:'));
assert.match(route, /row\.pid !== p\.id[\s\S]*await assertReviewableRow\(row\)[\s\S]*savedFeedback: savedHistoryFeedback\(row\)/);
const history = readFileSync(new URL('../src/pages/History.jsx', import.meta.url), 'utf8');
assert.match(history, /<SavedHistoryFeedback data=\{open\.detail\.savedFeedback\}/);
assert.doesNotMatch(history.slice(history.indexOf('function SavedHistoryFeedback'),history.indexOf('const FILTERS')), /MarkedPage|boxesFrom|markSubmission/);
console.log('PASS: saved resolved feedback only, no inferred geometry or answers');
