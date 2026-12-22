import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { originalProofFromGradeEvent, originalProofForRestoredAttempt } from '../src/platform/restoredOriginalProof.js';
const originalId = '00000000-1111-2222-3333-444444444444';
const sha256 = 'a'.repeat(64);
const event = () => ({ id:'attempt-q', entityId:'question-q', kind:'graded-attempt', deviceId:'server-grader',
  payload:{ attemptId:'attempt-q', questionId:'question-q', submissionId:'submission-q', correct:false, inputMode:'photo',
    answer:'NEVER SYNC', original:{ id:originalId, kind:'image', sha256, data:'NEVER SYNC', annotation:{ text:'NEVER SYNC' } } } });
const proof = originalProofFromGradeEvent(event());
const ink = event(); ink.payload.inputMode='ink'; ink.payload.original.kind='strokes';
assert.equal(originalProofFromGradeEvent(ink).kind,'strokes');
assert.deepEqual(proof, { id:originalId, kind:'image', sha256, attemptId:'attempt-q', questionId:'question-q', submissionId:'submission-q' });
for (const mutate of [e=>e.deviceId='client',e=>e.kind='practice-progress',e=>e.payload.attemptId='another-attempt',
  e=>e.payload.questionId='another-question',e=>e.payload.revealed=true,e=>delete e.payload.submissionId,
  e=>e.payload.original.id='bad',e=>e.payload.original.sha256='bad',e=>e.payload.inputMode='ink',e=>delete e.payload.original]) {
  const e=event();mutate(e);assert.equal(originalProofFromGradeEvent(e),null);
}
const row = { pid:'student-one', remoteDeviceId:'server-grader', remoteEventId:'attempt-q', questionId:'question-q', restoredOriginalProof:proof };
assert.deepEqual(originalProofForRestoredAttempt(row,'student-one'),{ ...proof, photoMarkers:[] });
assert.equal(originalProofForRestoredAttempt(row,'student-two'),null);
assert.equal(originalProofForRestoredAttempt({ ...row, remoteEventId:'attempt-other' },'student-one'),null);
assert.equal(originalProofForRestoredAttempt({ ...row, questionId:'question-other' },'student-one'),null);
assert.equal(originalProofForRestoredAttempt({ ...row, restoredOriginalProof:undefined },'student-one'),null);
const legacy = {...row,restoredOriginalProof:undefined};
const cache = {...event(),id:'pri-cloud-remote-event-v1:student-one:attempt-q',eventId:'attempt-q',serverCursor:1};
assert.deepEqual(originalProofForRestoredAttempt(legacy,'student-one',cache),{...proof,photoMarkers:[]});
for(const invalid of [
  {...cache,id:'pri-cloud-remote-event-v1:student-two:attempt-q'},
  {...cache,eventId:'attempt-other'},
  {...cache,entityId:'question-other'},
  {...cache,deviceId:'client'},
  {...cache,serverCursor:0},
  {...cache,payload:{...cache.payload,original:undefined}},
])assert.equal(originalProofForRestoredAttempt(legacy,'student-one',invalid),null);
assert.equal(originalProofForRestoredAttempt(legacy,'student-two',cache),null);
assert.equal(originalProofForRestoredAttempt(legacy,'student-one',null),null);
assert.doesNotMatch(JSON.stringify(row.restoredOriginalProof),/NEVER SYNC/);
const restore = readFileSync(new URL('../src/platform/cloudSyncRestore.js',import.meta.url),'utf8');
assert.match(restore,/originalProofFromGradeEvent\(event\)/);
assert.match(restore,/restoredOriginalProof: originalProof[\s\S]*answerGiven: ''/);
const backend = readFileSync(new URL('../src/local/backend.js',import.meta.url),'utf8');
assert.match(backend,/originalProofForRestoredAttempt\(a, p\.id, cached\.get\(/);
const history = readFileSync(new URL('../src/pages/History.jsx',import.meta.url),'utf8');
assert.match(history,/if \(item\?\.fromAnotherDevice && !item\.savedOriginal\) return;\s*detailGate\.current\?\.cancel\(\)/);
assert.match(history,/item\?\.fromAnotherDevice[\s\S]*detail: \{ savedOriginal: item\.savedOriginal \}[\s\S]*return;[\s\S]*api.get\(\x60\/history\//);
assert.match(history,/expectedIdentity=\{open\.detail\.savedOriginal\}[\s\S]*showReading=\{false\}/);
console.log('PASS: restored original proof only, exact identity and profile, no raw answers or geometry');
