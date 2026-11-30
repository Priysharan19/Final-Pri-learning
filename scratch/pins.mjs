import fs from 'node:fs';
const m=JSON.parse(fs.readFileSync('ci/check-counts.json','utf8'));
const pins=[]; (function walk(o){ if(Array.isArray(o)) o.forEach(walk); else if(o&&typeof o==='object'){ if(o.has||o.re) pins.push(o); Object.values(o).forEach(walk);} })(m);
const logs=fs.readdirSync('/tmp').filter(f=>f.startsWith('out-')).map(f=>[f,fs.readFileSync('/tmp/'+f,'utf8')]);
for (const f of ['/tmp/ep.txt']) {}
let bad=0;
for(const p of pins){ if(!p.has) continue; const key=p.has.split(/: PASS|: FAIL| — | PASS/)[0].trim(); if(key.length<8) continue;
  for(const [f,t] of logs){ const lines=t.split('\n').filter(l=>l.includes(key)); if(lines.length && !lines.some(l=>l.includes(p.has))){ bad++; console.log('MISMATCH',f,'| pin:',p.has.slice(0,110),'| log:',lines[0].slice(0,140)); } } }
console.log(pins.length,'pins,',bad,'mismatches');
