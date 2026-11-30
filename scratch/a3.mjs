import {explainStep} from '../client/src/engine/stepExplain.js';
const P=[['= 4(2x+1) + (4x−3)(2)','= 8x + 4 + 8x − 6'],['= 8x + 4 + 8x − 6','= 16x − 2'],['dy/dx = 16(−1) − 2','= −16 − 2'],['= −16 − 2','= −18']];
for(const [a,b] of P) console.log(b,'=>',JSON.stringify(explainStep({above:a,line:b})));
