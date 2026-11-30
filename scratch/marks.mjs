process.env.CORPUS_METHOD_MARKS='on';
import {buildCorpus,markCase} from '../tools/student-page-corpus.mjs';
import fs from 'node:fs';
const pages=await buildCorpus({full:true});
const out=[];
for(const p of pages){
  for (const wrongAns of [false,true]) {
    const pg = wrongAns ? {...p, answer: /^-?\d+(\.\d+)?$/.test(p.answer) ? String(Number(p.answer)+1) : p.answer+'+1'} : p;
    const m=await markCase(pg);
    out.push([p.id,p.variant,wrongAns?'W':'R',m.result?.correct ?? null, m.marksEarned, JSON.stringify(m.partial?.lines?.map(l=>l.status)??null)]);
  }
}
fs.writeFileSync(process.argv[2],out.map(x=>JSON.stringify(x)).join('\n'));
console.log(out.length);
