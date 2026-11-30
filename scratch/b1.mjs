import {buildCorpus,markCase} from '../tools/student-page-corpus.mjs';
const pages=(await buildCorpus({full:true})).filter(p=>p.variant==='true');
let nop=0,tot=0; const ex=[]; const byT={};
for(const p of pages){tot++; const m=await markCase(p); if(m.noPage){nop++; byT[p.topic]=(byT[p.topic]||0)+1; if(ex.length<6)ex.push([p.id,p.lines.map(l=>l.text).join(' ¦ ').slice(0,200), p.lines.length]);}}
console.log(tot,nop); console.log(JSON.stringify(ex,null,1)); console.log(Object.entries(byT).sort((a,b)=>b[1]-a[1]).slice(0,12));
