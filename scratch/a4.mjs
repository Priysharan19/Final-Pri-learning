import {G} from './h.mjs';
const ids=['y12-diff','y12-integration','y12-series','y12-financial','y11-sine-cosine-rule','y11-quadfunc','y12-appdiff','me12-calc'];
for(const id of ids){ for(const d of [2,3]){ const q=G.generateQuestion(id,d,11+d); console.log('##',id,d,q.prompt,'=>',JSON.stringify(q.answer),q.answerType); for(const s of q.steps||[]) console.log('   ',s.h,'|',s.d);} }
