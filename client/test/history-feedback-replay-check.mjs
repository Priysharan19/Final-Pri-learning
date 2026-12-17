import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { historyText } from '../src/pages/historyText.js';
import { savedHistoryFeedback, savedHistoryOriginal, storedPhotoMarkers } from '../src/local/historyFeedback.js';

const row = () => {
  const value = ({
  id: 'local-q', pid: 'student', answered: 1, mode: 'topic', serverQuestionId: 'server-q', payload: { answer: 'NEVER PROJECT THIS' },
  serverReceipt: { authoritative: true, resolved: true, correct: false, questionId: 'server-q', attemptId: 'attempt', submissionId: 'final', reading: { excludedLines: [1] }, solution: { answerText: 'NEVER PROJECT THIS' } },
  lastTry: { replay: { feedback: 'First try is not the final one' } },
  resolution: { correct: false, submissionId: 'final', replay: {
    feedback: 'Saved feedback',
    stepReport: { firstBreak: 2, lines: [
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
const image = row(); image.serverReceipt.original = { id: 'original', saved: true, kind: 'image', sha256: 'a'.repeat(64),
  annotation: { version: 1, source: 'picture-reader', sha256: 'a'.repeat(64), submissionId: 'final', attemptId: 'attempt',
    lines: [{ reportLine: 0, box: { x:.1,y:.1,w:.2,h:.05 } }, { reportLine: 2, box: { x:.1,y:.3,w:.2,h:.05 } }] } };
assert.deepEqual(savedHistoryOriginal(image).photoMarkers.map(m => [m.line,m.status]), [[0,'checked'],[2,'first-error']]);
const different = structuredClone(image); different.serverReceipt.original.annotation.attemptId = 'another';
assert.equal(savedHistoryOriginal(different).photoMarkers.length, 0);
const ink = structuredClone(image); ink.serverReceipt.original.kind = 'strokes';
assert.equal(savedHistoryOriginal(ink).photoMarkers.length, 0);
const later = structuredClone(image); later.serverReceipt.stepReport.lines.push({ text:'later mistake', status:'break' });
later.serverReceipt.original.annotation.lines.push({ reportLine:7, box:{ x:.1,y:.6,w:.2,h:.05 } });
assert.deepEqual(savedHistoryOriginal(later).photoMarkers.map(m=>m.line),[0,2]);
const disagreement = structuredClone(image); disagreement.serverReceipt.stepReport.firstBreak = 0;
assert.deepEqual(savedHistoryOriginal(disagreement).photoMarkers.map(m=>m.line),[0]);
const missing = structuredClone(image); missing.serverReceipt.original.saved = false;
assert.equal(savedHistoryOriginal(missing), null);
const backend = readFileSync(new URL('../src/local/backend.js', import.meta.url), 'utf8');
const route = backend.slice(backend.indexOf("'GET /history/:id/detail'"), backend.indexOf('// ---- data safety:'));
assert.match(route, /row\.pid !== p\.id[\s\S]*await assertReviewableRow\(row\)[\s\S]*savedFeedback: savedHistoryFeedback\(row\)/);
const history = readFileSync(new URL('../src/pages/History.jsx', import.meta.url), 'utf8');
assert.match(history, /<SavedHistoryFeedback data=\{open\.detail\.savedFeedback\}/);
assert.match(history, /showReading=\{false\}/);
assert.doesNotMatch(history.slice(history.indexOf('function SavedHistoryFeedback'),history.indexOf('const SavedOriginal')), /mp\.photoNote|photoMarkers|ow-num/);
assert.doesNotMatch(history.slice(history.indexOf('function SavedHistoryFeedback'),history.indexOf('const FILTERS')), /MarkedPage|boxesFrom|markSubmission/);
const saved = history.slice(history.indexOf('function SavedHistoryFeedback'), history.indexOf('const FILTERS'));
assert.match(saved, /const \{ t, language \} = useLanguage\(\)/);
assert.match(saved, /const historyCopy = historyText\(language\)/);
for (const key of ['savedFeedback', 'savedFeedbackTextOnly', 'savedFeedbackExcluded']) {
  assert.ok(history.includes('historyCopy.' + key), key + ' is rendered');
  assert.ok(historyText('en')[key]);
  assert.match(historyText('hi')[key], /[\u0900-\u097F]/u);
  assert.equal(historyText('unexpected')[key], historyText('en')[key]);
}
assert.match(history, /!open\.detail\.savedOriginal\?\.photoMarkers\?\.length && <p[^>]+>\{historyCopy\.savedFeedbackTextOnly\}/);
console.log('PASS: saved resolved feedback only, no inferred geometry or answers');

const durableOriginal = { ...image.serverReceipt.original, questionId:'server-q', submissionId:'final', attemptId:'attempt',
  annotation:{ ...image.serverReceipt.original.annotation, version:2, questionId:'server-q', firstBreak:2,
    lines:image.serverReceipt.original.annotation.lines.map(l=>({ ...l, report:image.serverReceipt.stepReport.lines[l.reportLine] })) } };
assert.deepEqual(storedPhotoMarkers(durableOriginal),savedHistoryOriginal(image).photoMarkers);
assert.deepEqual(storedPhotoMarkers({ ...durableOriginal, questionId:'other' }),[]);
assert.deepEqual(storedPhotoMarkers({ ...durableOriginal, annotation:{ ...durableOriginal.annotation, sha256:'b'.repeat(64) } }),[]);
const overlap = structuredClone(durableOriginal); overlap.annotation.lines[1].box=overlap.annotation.lines[0].box; assert.deepEqual(storedPhotoMarkers(overlap),[]);
const earlierBreak = structuredClone(durableOriginal); earlierBreak.annotation.lines[0].report.status='break'; assert.deepEqual(storedPhotoMarkers(earlierBreak),[]);
const missingBreak = structuredClone(durableOriginal); missingBreak.annotation.lines[1].report.status='ok'; assert.deepEqual(storedPhotoMarkers(missingBreak),[]);
console.log('PASS: durable original markers match original receipt and reject mismatched identity');
