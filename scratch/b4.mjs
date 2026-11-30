process.env.PRI_EDITION='prithagoras';
import {G,markPage} from './h.mjs';
import {PRODUCT_RULE_PAGE as P, productRuleQuestion} from '../server/test/support/student-style-fixtures.mjs';
const q=productRuleQuestion(G);
const ch=['Use the product rule to find the gradient of y = (4x−3)(2x+2)','at the point where x = −1.',...P.slice(2)];
const r=await markPage(q,ch,'-18'); console.log(r.page.lines.slice(0,3).map(l=>l.status+'/'+(l.card.tickClass||'')+'/'+(l.card.note||'').slice(0,80)));
console.log(JSON.stringify(r.report.lines[0]));
