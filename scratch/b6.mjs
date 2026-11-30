import {G,markPage} from './h.mjs';
const q=G.generateQuestion('me11-binomial',3,51);
const lines=['Find the coefficient of x^2 in the expansion of (2x − 1)^4.','C(4,2)(2x)^2(−1)^2 = 6 × 4x^2','Answer: 24'];
const r=await markPage(q,lines,String(q.answer.value));
console.log(q.contentId, JSON.stringify(q.answer));
console.log(JSON.stringify(r.run.evidence.shownReport?.lines?.map(l=>[l.status,l.context,l.tickClass])), JSON.stringify(r.run.evidence.stepReport?.lines?.map(l=>[l.status,l.context,l.note?.slice(0,40)])));
