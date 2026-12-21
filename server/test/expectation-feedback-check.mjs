import assert from 'node:assert/strict';
import { generateQuestion, loadAllBanks } from '../../client/src/engine/generators/index.js';
import { expectationFeedback } from '../../client/src/engine/expectationFeedback.js';
import { adoptProved } from '../../client/src/engine/provedLines.js';
import { MARKER_OPS, stepEvidence, practiceMarksEarned } from '../platform/markerOps.js';
const question = { answerType:'numeric', answer:{value:29}, prompt:'Given E(X)=2, find E(2X+25).' };
const correct = ['E(X)=2','E(2X+25)=2E(X)+25','=2(2)+25','=4+25','=29'];
const working = correct.join('\n');
let count=0;
function eq(a,b,msg){assert.deepEqual(a,b,msg);count++;}
const result={correct:true};
const e=stepEvidence(question,'29',working,result);
eq(e.stepReport.summary.checked,2,'original evidence untouched');
eq(e.shownReport?.summary.checked,5,'display verifies all five lines');
eq(adoptProved(e.stepReport,e.shownReport).lines.map(l=>l.status),Array(5).fill('ok'),'actual response folding');
eq(practiceMarksEarned(question,result,e,1),1,'mark preserved');
eq(e.partial,null,'no method credit introduced');
const full=MARKER_OPS.practice({q:question,answer:'29',working,policy:{methodMarks:false},displayFinalOnly:true},()=>{});
eq(full.result.correct,true,'actual marker result correct');
eq(adoptProved(full.evidence.stepReport,full.evidence.shownReport).summary.checked,5,'actual marker display');
eq(practiceMarksEarned(question,full.result,full.evidence,1),1,'actual full mark');
const wrong=MARKER_OPS.practice({q:question,answer:'30',working:correct.slice(0,3).concat('=30').join('\n'),policy:{methodMarks:false},displayFinalOnly:true},()=>{});
eq(wrong.result.correct,false,'wrong answer stays wrong');
eq(practiceMarksEarned(question,wrong.result,wrong.evidence,1),0,'no credit for wrong answer');

const notes=lines=>({lines:lines.map(text=>({text,status:'note',state:'unverified'})),firstBreak:-1});
function run(lines,q=question,opts={}) {
  const report=notes(lines);
  const out=expectationFeedback(q,report,lines.join('\n'),opts);
  return out.lines.flatMap((l,i)=>l.fact?.proof==='affine-expectation'?[i]:[]);
}
eq(run(correct),[0,1,2,3,4],'all exact witnesses');
for(const [bad,expected] of [
  [['E(X)=3',...correct.slice(1)],[]],
  [[correct[0],'E(2X+25)=3E(X)+23','=29'],[0]],
  [[correct[0],'E(2X+25)=2E(X)+24','=29'],[0]],
  [[correct[0],'E(3X+25)=3E(X)+25','=31'],[0]],
  [[correct[0],correct[1],'=2(3)+25','=29'],[0,1]],
  [[correct[0],correct[1],'=29.00000001','=29'],[0,1]],
  [[correct[0],correct[1],'=0/0','=29'],[0,1]],
  [[correct[0],correct[1],'Case b','=29'],[0,1]],
  [[correct[0],correct[1],'','=29'],[]],
  [['=29'],[]],
  [[correct[0], 'E(2X+25)=2z+25','=29'],[0]],
  [[correct[0], 'E(2X+25)=2E(X)+25=30','=29'],[0]]
])eq(run(bad),expected,bad.join(';'));
for(const prompt of ['Given E(X)=2, find E(X^2+25).','Given E(X)=2, find e(2X+25).','Given E(X)=2, find E(2X+25). Explain why.','Given E(X)=2, find E(0X+25).'])eq(run(correct,{...question,prompt}),[],prompt);
eq(run(correct,question,{gaps:[2]}),[],'recognition gaps');
eq(run(correct,question,{latex:[{text:correct[1],latex:'incorrect'}]}),[],'unverified alternative reading');
eq(run(correct,{...question,_methodScheme:'draft'}),[],'method scheme excluded');
eq(run(correct,{...question,boardScheme:[]}),[],'board scheme excluded');
const alias={...question,prompt:'A random variable $X$ has $E(X) = 2$ and $\\text{Var}(X) = 4$. Let $Y = 2X + 25$. Find $E(Y)$.'};
eq(run([correct[0],'E(Y)=2E(X)+25',...correct.slice(2)],alias),[0,1,2,3,4],'actual generator prompt alias');
const decimal={...question,prompt:'Given $E(X)=-1.5$, find $E(3X-2)$.'};
eq(run(['E(X)=-1.5','E(3X-2)=3E(X)-2','=3(-1.5)-2','=-6.5'],decimal),[0,1,2,3],'signed decimal');
const r=notes(correct);r.lines[1].ambiguous=true;
eq(expectationFeedback(question,r,working).lines.map(l=>l.status),['ok','note','note','note','note'],'ambiguity stops chain');
const mismatch=notes(correct);mismatch.lines[0].text='E(X)=5';
eq(expectationFeedback(question,mismatch,working),mismatch,'text binding');
await loadAllBanks();
const issuedStyle={...generateQuestion('y12-stats',1,2),_marking:'final-answer-only'};
eq(issuedStyle.prompt,alias.prompt.replace('= 2','= 6').replace('2X + 25','4X + 7'),'actual generated prompt contract');
const generated=MARKER_OPS.practice({q:issuedStyle,answer:'31',working:['E(X)=6','E(Y)=4E(X)+7','=4(6)+7','=24+7','=31'].join('\n'),policy:{methodMarks:false},displayFinalOnly:true},()=>{});
eq(generated.result.correct,true,'generated question correct');
eq(adoptProved(generated.evidence.stepReport,generated.evidence.shownReport).summary.checked,5,'generator shape all lines checked');
eq(practiceMarksEarned(issuedStyle,generated.result,generated.evidence,1),1,'generated question score unchanged');
console.log('EXPECTATION FEEDBACK: PASS — '+count+' checks; display only, no provider.');
