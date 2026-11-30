import {restatedQuestion} from '../client/src/engine/pageProofs.js';
const q={prompt:'Find the coefficient of $x^{4}$ in the expansion of $(1 - 3x)^{6}$.'};
for (const t of ['Find the coefficient of x^4 in the expansion of (1 − 3x)^6.','Find the coefficient of x^4 in the expansion of (1-3x)^6.']) console.log(!!restatedQuestion(q,{text:t},t,true),t);
