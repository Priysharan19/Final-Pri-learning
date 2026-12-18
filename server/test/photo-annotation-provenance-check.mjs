import assert from 'node:assert/strict';
import { photoAnnotationFor, durablePhotoAnnotationFor, boundOriginalAnnotation } from '../platform/photoAnnotation.js';
const sha256 = 'a'.repeat(64);
const box = { x:.1,y:.2,w:.5,h:.04 };
const request = () => ({ original: { saved:true, kind:'image', sha256 },
 submissionId:'submission', attemptId:'attempt', floor:.8, submittedLines:['x=2','x+1=3'], report:{ lines:[{ text:'x=2' },{ text:'x+1=3' }] },
 readLines:[{ text:'x=2', box, confidence:.9, uncertain:false },{ text:'x+1=3', box:{ ...box,y:.4 }, confidence:.9, uncertain:false }] });
const valid = photoAnnotationFor(request());
assert.equal(valid.sha256,sha256);
assert.equal(valid.submissionId,'submission');
assert.equal(valid.attemptId,'attempt');
assert.deepEqual(valid.lines.map(l=>l.reportLine),[0,1]);
for (const mutate of [
 r=>r.original.saved=false, r=>r.original.kind='strokes',r=>r.original.sha256='bad',
 r=>delete r.floor,r=>r.submittedLines=[],r=>r.readLines[0].confidence=r.readLines[1].confidence=.5,
 r=>r.readLines[0].uncertain=r.readLines[1].uncertain=true,
 r=>r.readLines[0].box=r.readLines[1].box={x:.9,y:.9,w:.2,h:.2},
 r=>r.report.lines=[{text:'x=2'},{text:'x=2'}],
 r=>r.readLines[1].box=r.readLines[0].box
]) { const r=request(); mutate(r); assert.equal(photoAnnotationFor(r),null); }
const edited=request();edited.report.lines[0].text='x = 2'; assert.equal(photoAnnotationFor(edited),null);
const reordered=request(); reordered.report.lines.reverse(); assert.equal(photoAnnotationFor(reordered),null);
const reorderedSubmitted=request(); reorderedSubmitted.submittedLines.reverse(); assert.equal(photoAnnotationFor(reorderedSubmitted),null);
const duplicatedRead=request(); duplicatedRead.readLines.push({ text:'x=2', box, confidence:.1, uncertain:true }); assert.equal(photoAnnotationFor(duplicatedRead),null);
const subset=request(); subset.report.lines.shift(); assert.deepEqual(photoAnnotationFor(subset).lines[0].box,subset.readLines[1].box);
console.log('PASS: photo annotation provenance, no inferred/uncertain matches');

const source = request();
source.report.firstBreak = 1;
source.report.lines[0].status = 'ok'; source.report.lines[1].status = 'break';
const durable = durablePhotoAnnotationFor({ ...source, validatedOriginal:source.original, questionId:'question' });
assert.equal(durable.version,2); assert.equal(durable.firstBreak,1);
assert.equal(durable.lines[0].report.text,'x=2'); assert.equal(durable.lines[1].report.status,'break');
const row = { kind:'image', sha256, question_id:'question', submission_id:'submission', attempt_id:'attempt' };
assert.deepEqual(boundOriginalAnnotation(row,durable),durable);
for (const field of ['sha256','question_id','submission_id','attempt_id','kind']) assert.equal(boundOriginalAnnotation({ ...row,[field]:'wrong' },durable),null);
const wrong = structuredClone(durable); wrong.lines[0].box.x = 2; assert.equal(boundOriginalAnnotation(row,wrong),null);
const overlap = structuredClone(durable); overlap.lines[1].box = overlap.lines[0].box; assert.equal(boundOriginalAnnotation(row,overlap),null);
const earlierBreak = structuredClone(durable); earlierBreak.lines[0].report.status='break'; assert.equal(boundOriginalAnnotation(row,earlierBreak),null);
const missingBreak = structuredClone(durable); missingBreak.lines[1].report.status='ok'; assert.equal(boundOriginalAnnotation(row,missingBreak),null);
const gap = request(); gap.readLines.splice(1,0,{text:'heading',box:{ ...box,y:.3 },confidence:.9,uncertain:false});
gap.submittedLines.splice(1,0,'heading');
assert.equal(durablePhotoAnnotationFor({ ...gap, validatedOriginal:gap.original, questionId:'question' }),null);
console.log('PASS: durable photo proof identity, safe projection and gaps');
