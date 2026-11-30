import {G,markPage} from './h.mjs';
const q=G.generateQuestion('me12-projectile',1,23);
for (const a of ['Answer: 10 m/s','Answer: 10','Answer: 8 m/s','x = 10 m/s','Answer: 14 m/s','Answer: 55°','Answer: 55','Answer: 7','Answer: 8']) {
 const r=await markPage(q,['Solution:',a],'8'); console.log(JSON.stringify(a), (r.page?.lines||[]).slice(1).map(l=>l.status+'/'+(l.card.tickClass||'')+':'+(l.card.note||'').slice(0,100)).join(' | '));
}
