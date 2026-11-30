import {G,mark} from './h.mjs';
import {withSchemePlan} from '../client/src/engine/schemePlans.js';
const base=G.generateQuestion('y12-diff',2,8);
const {stepcheck,...rest}=base;
const q=withSchemePlan({...rest,prompt:'Use the product rule to find the gradient of $y = (4x - 3)(2x + 1)$ at the point where $x = -1$.',answer:{value:-18},steps:[
 {h:'Identify',d:"$u = 4x - 3,\; v = 2x + 1$, so $u' = 4,\; v' = 2$"},{h:'Product rule',d:"$y' = 4(2x + 1) + 2(4x - 3)$"},{h:'Substitute',d:"$4(-1) + 2(-7) = -18$"}]},'y12-diff');
console.log(JSON.stringify(q.stepcheck)?.slice(0,160));
const page=['Use the product rule to find the gradient of y = (4x−3)(2x+1)','at the point where x = −1.','Let u = 4x − 3, v = 2x + 1','dy/dx = u′v + uv′','= 4(2x+1) + (4x−3)(2)','= 8x + 4 + 8x − 6','= 16x − 2','At x = −1:','dy/dx = 16(−1) − 2','= −16 − 2','= −18','Gradient = −18'];
const r=await mark(q,page.join('\n'),'-18');
(r.report?.lines||[]).forEach((l,i)=>console.log(i+1,l.status,l.state,'|',page[i],'|',(l.note||'').slice(0,140)));
import {displayFields} from '../client/src/engine/displayFields.js';
const d=displayFields(q,r.report,{correct:true,accepts:t=>/-18/.test(t)});
d.lines.forEach((l,i)=>console.log(i+1,l.status,'ctx='+l.context,'cls='+l.tickClass,'exp='+(l.explain?.short||'-'),'ans='+(d.answerLine===i)));
console.log(JSON.stringify(r.report.summary));
