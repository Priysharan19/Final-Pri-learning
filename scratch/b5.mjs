import {buildCorpus,markCase,readLine} from '../tools/student-page-corpus.mjs';
const pages=(await buildCorpus({full:true})).filter(p=>p.variant==='true');
const ex=[];let n=0,np=0;
for(const p of pages){const m=await markCase(p); const rl=p.lines.map((l,i)=>[l,i]).filter(([l])=>l.kind==='restated');
 for(const [l,i] of rl){ if(m.noPage){np++;continue;} const r=readLine(m.view,m.marks,i); if(r.cat==='unchecked'){n++; if(ex.length<400)ex.push(p.id+' | '+p.question.prompt.replace(/\s+/g,' ').slice(0,120)+' || '+l.text.slice(0,90));}}}
console.log(n,np); const seen=new Set(); for(const e of ex){const k=e.split(' | ')[0].split(':').slice(0,2).join(':'); if(!seen.has(k)||Math.random()<0.02){seen.add(k);console.log(e);}}
