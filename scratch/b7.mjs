process.env.PRI_METHOD_MARKS='on';
import {G,MO,mark} from './h.mjs';
import {PRODUCT_RULE_PAGE as P, productRuleQuestion} from '../server/test/support/student-style-fixtures.mjs';
const q=productRuleQuestion(G);
const {editionMarkingPolicy}=await import('../server/platform/editionMarking.js');
const policy=editionMarkingPolicy(process.env);console.log(JSON.stringify(policy));
const run=MO.MARKER_OPS.practice({q,answer:'-17',working:P.join('\n'),evidenceIfWrong:true,policy},()=>{});
console.log(Object.keys(run), Object.keys(run.evidence), JSON.stringify(run.evidence.partial)?.slice(0,300), JSON.stringify(run.result)?.slice(0,200));
