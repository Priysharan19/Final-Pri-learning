import {worldOf,astOf,clean} from '../client/src/engine/pageProofs.js';
import {printPlain,printTex,findSubstitution,printCanon} from '../client/src/engine/stepExplain.js';
const q={prompt:'Use the product rule to find the gradient of $y = (4x - 3)(2x + 1)$ at the point where $x = -1$.'};
const w=worldOf(q); console.log(w&&{name:w.name,v:w.v,expr:w.expr,d1:w.d1(-1),poly:w.poly});
console.log(printPlain(astOf('16(−1) − 2')), printPlain(astOf('4(2x+1) + (4x−3)(2)')), printCanon(astOf('4(2x+1)+(4x-3)(2)')));
const A=astOf('16x − 2'),B=astOf('16(−1) − 2'); console.log(JSON.stringify(findSubstitution(A,B)));
