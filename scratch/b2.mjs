import fs from 'node:fs';
import {G,markPage} from './h.mjs';
const F=JSON.parse(fs.readFileSync('server/test/support/real-photo-readings-2026-11-27.json'));
const p=F.pages['synth6-wrong-middle-step']; console.log(JSON.stringify(p.question));
const q=G.generateQuestion(p.question.gen,p.question.level,p.question.seed);
const lines=p.reading.lines.map(l=>l.text);
const r=await markPage(q,lines,'8x(2x^2 - 4)');
console.log(JSON.stringify(r.report.lines[0]));
