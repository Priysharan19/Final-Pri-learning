// Exact tangent point versus derived x-intercept, on issued NSW forms and
// the real practice/issue -> practice/submit path. Synthetic, no paid traffic.
import './support/hermetic.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.NODE_ENV='test';
process.env.PRI_EDITION='prithagoras';
process.env.PRI_OFFERING='catalogue';
process.env.PRI_QBANK_DIR='off';
process.env.PRI_FREE_PRACTICE_PER_DAY='100000';
delete process.env.PRI_PUBLIC_ORIGIN;
const scratch=mkdtempSync(join(tmpdir(),'pri-tangent-intercept-'));
process.env.PRI_PLATFORM_DB=join(scratch,'platform.db');
process.env.PRI_AUTH_DELIVERY_KEY='e7'.repeat(32);
const G=await import('../../client/src/engine/generators/index.js');
const {MARKER_OPS, marksPossibleFor, practiceMarksEarned}=await import('../platform/markerOps.js');
const {questionFacts}=await import('../../client/src/engine/questionFacts.js');
const {tangentInterceptContradiction}=await import('../../client/src/engine/tangentIntercept.js');
const {stepCheckArithmetic}=await import('../../client/src/engine/arithmeticLines.js');
const {authoredLines}=await import('../platform/genericSteps.js');
const {startApp,checks,registerAccount,verifyEmail}=await import('./support/app-harness.mjs');
const {requestedEngine}=await import('./support/engine.mjs');
await G.loadAllBanks();
const c=checks();
const exactQuestion=q=>/^The tangent to \$y = .+\$ at the point where \$x = -?\d+\$ crosses the \$x\$-axis at \$A\$\. Find the \$x\$-coordinate of \$A\$\.$/.test(q.prompt);
const pointOf=q=>q.prompt.match(/where \$x = (-?\d+)\$/)[1];
const workedOf=q=>authoredLines(q).map(x=>x.text);
const mark=(q,lines,answer)=>MARKER_OPS.practice({q:{...q,_marking:'final-answer-only'},answer,working:lines.join('\n'),evidenceIfWrong:true,policy:{methodMarks:true}},()=>{});
const report=r=>r.evidence.shownReport||r.evidence.stepReport;
let eligible=0;
const targets=[];
for(let seed=1;seed<=200;seed++){
  const q=G.generateQuestion('y12-appdiff',3,seed);
  if(!exactQuestion(q))continue;
  eligible++;
  const given=pointOf(q), answer=String(q.answer.value);
  // The actual form is final-answer-only; no step-check rubric is present.
  c.ok(!q.stepcheck && Number.isSafeInteger(q.answer.value) && given!==answer,'eligible issued form '+q.contentId);
  const lines=workedOf(q), bad=lines.slice(0,-1).concat('x='+given);
  const good=mark(q,lines,answer), wrong=mark(q,bad,given), recovered=mark(q,bad,answer);
  const i=lines.length-1;
  c.eq(report(wrong).lines[i].status,'break',q.contentId+' false given is crossed');
  c.eq(report(wrong).firstBreak,i,q.contentId+' correct first break');
  c.eq(report(recovered).lines[i].status,'break',q.contentId+' correct answer box does not validate false working');
  c.eq(report(good).lines[i].status,'ok',q.contentId+' correct intercept tick preserved');
  c.ok(good.result.correct===true && wrong.result.correct===false && recovered.result.correct===true,q.contentId+' final answer authority unchanged');
  c.eq(practiceMarksEarned(q,good.result,good.evidence,marksPossibleFor(q)),practiceMarksEarned(q,recovered.result,recovered.evidence,marksPossibleFor(q)),q.contentId+' final-answer-only mark preserved');
  targets.push({seed,q,lines,bad,answer,given});
}
c.ok(eligible>=20,'the actual generator reaches the proof in at least twenty seeds: '+eligible);
const chosen=targets.find(t=>t.seed===26);
c.ok(!!chosen,'exact inherited corpus question y12-appdiff d3 s26 exists');
const styled=['(2, 1)','Step 2: m=1','y-1=1(x-2)','Hence -1=1(x-2)','Step 5: x-2=-1','x=2'];
for (const answer of [chosen.answer,chosen.given]) {
  const r=mark(chosen.q,styled,answer);
  c.eq(report(r).lines.at(-1).status,'break','auditor exact styled false line');
  c.eq(report(r).firstBreak,styled.length-1,'auditor styled first break');
}
// MA02-014: a later contradiction must not hide a previously proved earlier
// error. Exercise both recovered and wrong final boxes, and ordinary arithmetic.
const multiError=[
  [['dy/dx=2x-4','x-2=-1','x=2'],0],
  [['y(2)=3','x-2=-1','x=2'],0],
  [['x-2=-1','x=4','x-2=-1','x=2'],1],
  [['2x=4','x=3','x-2=-1','x=2'],1],
  [['2+2=5','x-2=-1','x=2'],0],
];
for (const [lines,first] of multiError) for (const answer of [chosen.answer,chosen.given]) {
  const r=mark(chosen.q,lines,answer);
  c.eq(report(r).firstBreak,first,'earliest independently proved error '+lines.join(' | ')+' answer '+answer);
  c.eq(report(r).lines[first].status,'break','earlier error remains crossed');
  c.eq(r.result.correct,answer===chosen.answer,'final-answer correctness unchanged');
  c.eq(practiceMarksEarned(chosen.q,r.result,r.evidence,marksPossibleFor(chosen.q)),answer===chosen.answer?marksPossibleFor(chosen.q):0,'final-only mark authority unchanged');
}
const styledTrue=styled.slice(0,-1).concat('x=1');
c.eq(report(mark(chosen.q,styledTrue,chosen.answer)).lines.at(-1).status,'ok','styled correct control');
const facts=questionFacts(chosen.q);
const expected={index:1,expected:'1',got:'2'};
c.deq(tangentInterceptContradiction(facts.tangentIntercept,['x-2=-1','x=2']),expected,'exact linear witness');
c.deq(tangentInterceptContradiction(facts.tangentIntercept,['2x=2','x=2']),expected,'equivalent linear alternate');
c.deq(tangentInterceptContradiction(facts.tangentIntercept,['-1=x-2','Hence x=2']),expected,'reversed equation and conclusion cue');
c.eq(tangentInterceptContradiction(facts.tangentIntercept,['x-2=-1','x=1']),null,'correct solution never crossed');
for(const lines of [
  ['x=2'],['x-2=-2','x=2'],['x-2=-1','At x=2'],['x-2=-1','Let x=2'],['x-2=-1','x≈2'],
  ['x-2=-1','x=2,1'],['x-2=-1','x=2','x=1'],['(x-1)/(x-1)=1','x=2'],['x^2=1','x=2'],
  ['x-2=-1','x=1+1/0'],['x-2=-1','x=2+0^0'],['x-2=-1','x=2^65'],['x-2=-1','x=2(1/2)'],
  ['x-x+1=1','x=2'],['0*x=0','x=2'],['x-2=-1','at the tangent point x=2']
]) c.eq(tangentInterceptContradiction(facts.tangentIntercept,lines),null,'abstain or correct: '+lines.join(' | '));
c.eq(questionFacts({prompt:chosen.q.prompt+' (b) Find the gradient.'})?.tangentIntercept,undefined,'multipart excluded');
c.eq(questionFacts({prompt:chosen.q.prompt.replace('tangent','normal')})?.tangentIntercept,undefined,'normal excluded');
c.eq(questionFacts({prompt:chosen.q.prompt.replace('$x$-axis','$y$-axis')})?.tangentIntercept,undefined,'y-intercept excluded');
for(const fact of [{curve:'x^2-4x+1',point:'2'},{curve:'x^2-3x+2',point:'2'},{curve:'1/x',point:'2'},{curve:'x^3-3x+3',point:'2'},{curve:'x^2+x+1',point:'2'}])
  c.eq(tangentInterceptContradiction(fact,['x-2=-1','x=2']),null,'noneligible quadratic/domain '+fact.curve);
const early=mark(chosen.q,['x=2',...chosen.lines],chosen.answer);
c.ok(report(early).lines[0].status!=='break','legitimate given x at beginning is not crossed');
c.ok(stepCheckArithmetic(chosen.bad.join('\n'),{facts,equationRewrite:false}).lines.at(-1).status!=='break','non-Australian switch preserves existing behavior');

// Actual sealed questions, not fabricated IDs. Do not rely on generator key
// reaching the client: compare public prompt to the pinned seeded fixture.
const h=await startApp({engine:requestedEngine()});
try {
  const a=await registerAccount(h,{email:'tangent-intercept@example.test',deviceId:'ipad-tangent'});
  c.eq(a.status,201,'registered account');
  c.eq((await verifyEmail(h,a.account.id)).status,200,'verified account');
  let count=0;
  for(const t of targets.filter(t=>[6,10,26].includes(t.seed))){
    for(const mode of ['true','wrong','recovered']){
      const issued=await h.request('/v1/practice/issue',{method:'POST',jar:a.jar,body:{generator:'y12-appdiff',difficulty:3,seed:t.seed,curriculum:'nsw'}});
      c.eq(issued.status,201,'issued '+t.seed+' '+mode);
      const q=issued.data.question;
      c.eq(q.prompt,t.q.prompt,'exact issued prompt '+t.seed+' '+mode);
      const answer=mode==='wrong'?t.given:t.answer, lines=t.seed===26?(mode==='true'?styledTrue:styled):(mode==='true'?t.lines:t.bad);
      const send=async()=>{const id='tangent-intercept-test-'+(++count);return h.request('/v1/practice/'+q.id+'/submit',{method:'POST',jar:a.jar,headers:{'Idempotency-Key':id},body:{submissionId:id,answer,mode:'typed',steps:lines.join('\n')}});};
      let r=await send();if(!r.data.resolved)r=await send();
      c.eq(r.status,200,'submitted '+t.seed+' '+mode+' '+JSON.stringify(r.data));
      c.eq(r.data.resolved,true,'resolved '+t.seed+' '+mode);
      c.eq(r.data.correct,mode!=='wrong','authoritative correctness '+t.seed+' '+mode);
      c.eq(r.data.marksEarned,mode==='wrong'?0:r.data.marksPossible,'final-only marks '+t.seed+' '+mode);
      c.eq(r.data.stepReport?.lines?.at(-1)?.status,mode==='true'?'ok':'break','display verdict '+t.seed+' '+mode);
      if(mode!=='true')c.eq(r.data.stepReport?.firstBreak,lines.length-1,'first-break localisation '+t.seed+' '+mode);
      console.log('ISSUED',t.q.contentId,q.id,mode,r.data.stepReport?.lines?.at(-1)?.status);
    }
  }
  for (const [lines,first] of multiError) for (const answer of [chosen.answer,chosen.given]) {
    const issued=await h.request('/v1/practice/issue',{method:'POST',jar:a.jar,body:{generator:'y12-appdiff',difficulty:3,seed:26,curriculum:'nsw'}});
    c.eq(issued.status,201,'multi-error actual issue');
    const q=issued.data.question;
    c.eq(q.prompt,chosen.q.prompt,'same audited tangent prompt');
    const send=async()=>{const id='tangent-intercept-test-'+(++count);return h.request('/v1/practice/'+q.id+'/submit',{method:'POST',jar:a.jar,headers:{'Idempotency-Key':id},body:{submissionId:id,answer,mode:'typed',steps:lines.join('\n')}});};
    let r=await send();if(!r.data.resolved)r=await send();
    c.eq(r.status,200,'multi-error submission');
    c.eq(r.data.resolved,true,'multi-error resolved');
    c.eq(r.data.correct,answer===chosen.answer,'multi-error correct answer authority');
    c.eq(r.data.marksEarned,answer===chosen.answer?r.data.marksPossible:0,'multi-error final-only mark authority');
    c.eq(r.data.stepReport.firstBreak,first,'multi-error earliest witness');
    c.eq(r.data.stepReport.lines[first].status,'break','multi-error earliest cross');
  }
}finally{await h.close();rmSync(scratch,{recursive:true,force:true});}
console.log('TANGENT INTERCEPT: PASS — '+c.count()+'/'+c.count()+' checks; '+eligible+' eligible issued-generator seeds, real HTTP, no provider');
