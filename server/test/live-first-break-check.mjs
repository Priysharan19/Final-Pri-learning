// Zero-provider-cost replay of redacted QA transcriptions, 16 Dec 2026.
// Fixtures reconstruct the prompts/keys from issue #1143; they are NOT live content IDs.
import assert from 'node:assert/strict';
import { exactPageFeedback } from '../../client/src/engine/exactPageFeedback.js';
import { adoptProved } from '../../client/src/engine/provedLines.js';
import { MARKER_OPS, stepEvidence, practiceMarksEarned } from '../platform/markerOps.js';
import { generateQuestion, loadAllBanks } from '../../client/src/engine/generators/index.js';

let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++;};
const eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
const common={_marking:'final-answer-only',_bank:'QA-FIXTURE',contentId:'qbank:QA-FIXTURE'};
const log={...common,subtopic:'y12-appdiff',difficulty:2,prompt:String.raw`Find the minimum turning point of $y=x\ln x$ for $x>0$.`,answerType:'point',answer:{x:1/Math.E,y:-1/Math.E},steps:[{h:'Derivative',d:String.raw`$y'=\ln x+1$`},{h:'Turning point',d:'$x=1/e$, $y=-1/e$'}]};
const prob={...common,subtopic:'y12-random',difficulty:1,prompt:'The probability distribution of X is 1,2,3 with probabilities 0.7,k,0.2. Find E(X).',answerType:'numeric',answer:{value:1.5},steps:[{h:'Find k',d:'$k=1-0.7-0.2=0.1$'},{h:'Expectation',d:'$E(X)=1(0.7)+2(0.1)+3(0.2)=1.5$'}]};
const L=['y=x ln x',"y'=ln x+2",'ln x+2=0','ln x=-2','x=e^(-2)','y=e^(-2) ln(e^(-2))','y=-2e^(-2)','Minimum at (e^(-2),-2e^(-2))'];
const Ltrue=['y=x ln x',"y'=ln x+1",'ln x+1=0','ln x=-1','x=1/e','y=(1/e) ln(1/e)','y=-1/e','Minimum at (1/e,-1/e)'];
const P=['0.7+k+0.2=1','k=1-0.7-0.2','k=0.3','E(X)=1(0.7)+2(0.3)+3(0.2)','=0.7+0.6+0.6','E(X)=1.9'];
const Ptrue=['0.7+k+0.2=1','k=1-0.7-0.2','k=0.1','E(X)=1(0.7)+2(0.1)+3(0.2)','=0.7+0.2+0.6','E(X)=1.5'];
const report=(rows,ticks=[])=>({lines:rows.map((text,i)=>({text,status:ticks.includes(i)?'ok':'note'}))});
const run=(q,rows,answer,gaps)=>MARKER_OPS.practice({q,answer,working:rows.join('\n'),workingGaps:gaps,evidenceIfWrong:true,policy:{methodMarks:false},displayFinalOnly:true},()=>{});
function shown(r){return r.evidence.shownReport?adoptProved(r.evidence.stepReport,r.evidence.shownReport):r.evidence.stepReport;}
function receipt(q,r,total){return {correct:r.result.correct,marks:practiceMarksEarned(q,r.result,r.evidence,total),partial:r.evidence.partial,board:r.evidence.board,stepReport:r.evidence.stepReport};}
for(const [q,rows,ans,total,index,corrected,follow] of [[log,L,'(e^(-2),-2e^(-2))',2,1,"y' = ln(x) + 1",[2,3,4,5,6]],[prob,P,'1.9',1,2,'k = 0.1',[3,4,5]]]){
  const r=run(q,rows,ans);
  const d=shown(r);
  eq(d.firstBreak,index,'actual marker display first break');
  eq(d.lines[index].status,'break','actual marker display cross');
  eq(d.lines[index].diagnosis.corrected,corrected,'exact correction');
  for(const i of follow){eq([d.lines[i].status,d.lines[i].followsFromError,d.lines[i].followsFrom],['note',true,index+1],'conditional, not a global tick');}
  const old=stepEvidence(q,ans,rows.join('\n'),r.result,{slipWarnings:true,displayFinalOnly:true,exactPageFeedback:false});
  eq(r.evidence.stepReport,old.stepReport,'deciding report unchanged with guard disabled');
  eq(r.evidence.partial,null,'no method marks');
  eq(practiceMarksEarned(q,r.result,r.evidence,total),0,'wrong score unchanged');
  eq(d.lines.filter(l=>l.status==='break').length,1,'one cross');
  const g=run(q,rows,ans,[index]);
  ok(shown(g).lines[index].fact?.targeted!==true,'recognition gap passed by markerOps prevents targeted cross');
}
for(const [q,rows,ans,total] of [[log,Ltrue,'(1/e,-1/e)',2],[prob,Ptrue,'1.5',1]]){
  const r=run(q,rows,ans);eq(practiceMarksEarned(q,r.result,r.evidence,total),total,'right score unchanged');
  ok(!shown(r).lines.some(l=>l.fact?.targeted===true),'no targeted false witness on correct page');
}
const guarded=(q,rows,ticks=[],opts={},mutate)=>{const r=report(rows,ticks);if(mutate)mutate(r);eq(exactPageFeedback(q,r,rows.join('\n'),opts),r,'abstains on negative control');};
guarded(log,Ltrue,[0,1]);
guarded(log,[L[0],"y'=1+ln(x)"]);
guarded(log,[L[0],"dy/dx=ln(x)+x*(1/x)"]);
guarded(log,['y=x-ln x',L[1]]);
guarded({...log,prompt:String.raw`Differentiate $y=x\ln x$ for $x>0$.`},L);
guarded({...log,prompt:String.raw`Find the minimum turning point of $y=x\ln x$.`},L);
guarded({...log,prompt:String.raw`Find the minimum turning point of $y=x^2\ln x$ for $x>0$.`},L);
guarded(log,L,[],{},r=>{r.lines[1].unread=true;});
guarded(log,L,[],{},r=>{r.lines[1].ambiguous=true;});
guarded(log,L,[],{latex:[{text:L[1],latex:String.raw`y'=\ln x+1`}]});
guarded(log,L,[],{gaps:[1]});
guarded(prob,Ptrue,[1]);
guarded(prob,[P[0],P[1],'m=0.3'],[1]);
guarded(prob,[P[0],'k=1-0.6-0.2',P[2]],[1]);
guarded(prob,P,[]);
guarded(prob,P,[1],{gaps:[2]});
guarded({...prob,prompt:'The probability distribution of X is 1,2,3 with probabilities 0.7,k,0.2. Find k.'},P,[1]);
guarded({...prob,prompt:'The probability distribution of X is 1,2,3 with probabilities 0.7,k,0.2. Find k and E(X).'},P,[1]);
guarded({...prob,prompt:'Given probabilities 0.7,k,0.2. Find E(X), rounded to 2 decimal places.'},P,[1]);
guarded({...log,_marking:'method-marks',_methodScheme:'example'},L);
guarded({...log,_marking:undefined},L);
guarded({...log,boardScheme:[]},L);
guarded({...log,_bank:undefined,contentId:'gen:c12-diff'},L);
const a=report([...L,'2+2=4'],[0,3,4,6,8]);
const b=exactPageFeedback(log,a,[...L,'2+2=4'].join('\n'));
eq(b.lines[8],a.lines[8],'independent later tick unchanged');
eq(a.lines[3].status,'ok','source report immutable');
const unreadOriginal=structuredClone(a);unreadOriginal.lines[1].unread=true;
const c=adoptProved(unreadOriginal,b);
ok(c.lines.every(l=>l.fact?.targeted!==true),'no orphan follow-through after blocked first witness');
const d=structuredClone(a);d.lines[3].ambiguous=true;
const e=adoptProved(d,b);
ok(e.lines[2].followsFromError===true&&!e.lines[4].followsFromError,'adoption stops conditional chain at ambiguous row');
// A missing reading can contain an independent definition of C or a new
// integral. Never infer a false equality across that missing scope.
await loadAllBanks();
const integral={...generateQuestion('y12-integration',1,7),_marking:'final-answer-only'};
const chain=['∫ 12x dx = 6x^2+C','= 6x^2+7+C'];
const noGap=run(integral,chain,'6x^2');
eq(shown(noGap).lines[1].fact?.proof,'exact-display-false','uninterrupted same-C contradiction still caught');
for(const [rows,gaps,label] of [[chain,[1],'excluded reading'],[[chain[0],'',chain[1]],undefined,'blank separator']]){
  const r=run(integral,rows,'6x^2',gaps);
  const off=stepEvidence(integral,'6x^2',rows.join('\n'),r.result,{slipWarnings:true,displayFinalOnly:true,exactPageFeedback:false,...(gaps?{gaps}:{})});
  const before=off.shownReport?adoptProved(off.stepReport,off.shownReport):off.stepReport;
  eq(shown(r).lines[1].status,before.lines[1].status,label+' preserves previous display judgement');
  ok(!shown(r).lines.some(l=>l.fact?.proof==='exact-display-false'),label+' no new false cross');
  eq(r.evidence.stepReport,off.stepReport,label+' deciding report unchanged');
  eq(practiceMarksEarned(integral,r.result,r.evidence,1),1,label+' correct score unchanged');
}
const faultRows=['2+2=5'],holdRows=['∫ 3x^2 dx = x^3+C'];
for(const [rows,proof] of [[faultRows,'exact-display-false'],[holdRows,'exact-display-hold']]){
  const original=report(rows,[0]);
  const witness=exactPageFeedback(integral,original,rows.join('\n'));
  eq(witness.lines[0].fact?.proof,proof,'real generic display witness');
  for(const flags of [{state:'unread'},{unread:true},{unreadable:true},{ambiguous:true},{read:'conventional'},{candidate:true},{pageClaimHeld:true},{slipFollow:true}]){
    const base=report(rows);Object.assign(base.lines[0],flags);
    eq(adoptProved(base,witness),base,'generic adoption preserves '+Object.keys(flags)[0]);
  }
}
for(const flags of [{unread:true},{ambiguous:true},{read:'conventional'},{state:'unread'}]){
  const base=report(chain,[0,1]);Object.assign(base.lines[0],flags);
  eq(exactPageFeedback(integral,base,chain.join('\n')),base,'no generic proof crosses prior '+Object.keys(flags)[0]);
  const witness=exactPageFeedback(integral,report(chain,[0,1]),chain.join('\n'));
  eq(adoptProved(base,witness),base,'no generic adoption crosses prior '+Object.keys(flags)[0]);
}
// Two mutually exclusive branches followed by their sum are not a claim
// that the second branch alone equals the total (real issued seed examples).
for(const [seed,rows,answer] of [
  [7,['(2/14)*(1/13)=(1/91)','(12/14)*(11/13)=(66/91)','=(67/91)'],'67/91'],
  [19,['(5/11)*(4/10)=(2/11)','(6/11)*(5/10)=(3/11)','=(5/11)'],'5/11'],
]){
  const question={...generateQuestion('y11-probability',4,seed),_marking:'final-answer-only'};
  const r=run(question,rows,answer);
  ok(!shown(r).lines.some(l=>l.status==='break'),'correct branch sum has no cross, seed '+seed);
  ok(!shown(r).lines.some(l=>l.fact?.proof==='exact-display-false'),'generic witness never infers a branch equality, seed '+seed);
  eq(practiceMarksEarned(question,r.result,r.evidence,1),1,'branch sum score unchanged, seed '+seed);
}
console.log(`LIVE FIRST BREAK: PASS: ${checks} checks (reconstructed prompts; real markerOps and adoptProved; no provider calls)`);
