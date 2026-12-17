// Exact display guard: real sealed content and HTTP, no mark authority,
// no provider, actual original text and conflicting recognition controls.
import './support/hermetic.mjs';
import { mkdtempSync,rmSync } from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.NODE_ENV='test';
process.env.PRI_EDITION='prithagoras';
process.env.PRI_OFFERING='catalogue';
process.env.PRI_METHOD_MARKS='off';
process.env.PRI_QBANK_DIR='off';
process.env.PRI_FREE_PRACTICE_PER_DAY='100000';
delete process.env.PRI_PUBLIC_ORIGIN;
const scratch=mkdtempSync(join(tmpdir(),'pri-exact-page-'));
process.env.PRI_PLATFORM_DB=join(scratch,'platform.db');
process.env.PRI_AUTH_DELIVERY_KEY='f1'.repeat(32);
const G=await import('../../client/src/engine/generators/index.js');
const {MARKER_OPS,stepEvidence,marksPossibleFor,practiceMarksEarned}=await import('../platform/markerOps.js');
const {exactPageFeedback}=await import('../../client/src/engine/exactPageFeedback.js');
const {rationalText,polynomialText,polyDerivative,polyEqual,boundedProof}=await import('../../client/src/engine/exactPolynomial.js');
const {adoptProved}=await import('../../client/src/engine/provedLines.js');
const {startApp,checks,registerAccount,verifyEmail}=await import('./support/app-harness.mjs');
const {requestedEngine}=await import('./support/engine.mjs');
await G.loadAllBanks();
const c=checks();
const cases=[
 ['integral','y12-integration',1,7,'6x^2',['∫ 12x dx','∫ 3x^2 dx = x^3 + C','∫ 12x dx = 6x^2 + C'],1,'note'],
 ['correct integral','y12-integration',1,7,'6x^2',['∫ 12x dx','∫ 12x dx = 6x^2 + C'],1,'ok'],
 ['unrelated integral continuation','y12-integration',1,7,'6x^2',['∫ 3x^2 dx','= x^3+C','∫ 12x dx = 6x^2 + C'],1,'note'],
 ['correct integral continuation','y12-integration',1,7,'6x^2',['∫ 12x dx','= 6x^2+C'],1,'ok'],
 ['near integral continuation','y12-integration',1,7,'6x^2',['∫ 12x dx','= 6.00000000001x^2+C'],1,'break'],
 ['near integral','y12-integration',1,7,'6x^2',['∫ 12x dx','∫ 12x dx = 6.00000000001x^2 + C'],1,'break'],
 ['valid substitution','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','∫ 15u^4 du = 3u^5+C'],2,'ok'],
 ['stale substitution','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','Now u=3x-4','∫ 15u^4 du = 3u^5+C'],3,'note'],
 ['function rebind','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','u(x)=3x-4','∫ 15u^4 du = 3u^5+C'],3,'note'],
 ['stale differential','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','Now du=3dx','∫ 15u^4 du = 3u^5+C'],3,'note'],
 // MA02-019: omission of C is an explicit prompt permission, not
 // permission to round the derivative or change an equality's constant.
 ['near integral without C','y12-integration',1,7,'6x^2',['∫ 12x dx = 6.00000000001x^2'],0,'break'],
 ['correct integral without C','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2'],0,'ok'],
 ['near integral continuation without C','y12-integration',1,7,'6x^2',['∫ 12x dx','= 6.00000000001x^2'],1,'break'],
 ['correct shifted primitive','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2+7+C'],0,'ok'],
 ['same C changes','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2+C = 6x^2+7+C'],0,'break'],
 ['same C across lines changes','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2+C','= 6x^2+7+C'],1,'break'],
 ['same C exact chain','y12-integration',1,7,'6x^2',['∫ 12x dx = 3x^2+3x^2+C = 6x^2+C'],0,'ok'],
 ['different constant chain','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2+C = 6x^2+K'],0,'note'],
 ['same bare primitive chain changes','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2 = 6x^2+7'],0,'break'],
 ['mixed integral and primitive chain','y12-integration',1,7,'6x^2',['∫ 12x dx = 6x^2+C = ∫ 12x dx = 6x^2+7+C'],0,'note'],
 ['same bare primitive exact chain','y12-integration',1,7,'6x^2',['∫ 12x dx = 3x^2+3x^2 = 6x^2'],0,'ok'],
 // MA02-020: all lexical invalidations are detected, including the
 // OCR/TeX alternatives. The proof does not need to interpret the write.
 ...['u:=3x-4','u ← 3x-4','u≔3x-4','u≜3x-4','u is 3x-4','u defined as 3x-4','u \\gets 3x-4','u\\left(x\\right)=3x-4','du:=3dx','du ← 3dx','du/dx:=3','Case b','Alternatively'].map(rebind=>
   ['stale scope '+rebind,'y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx',rebind,'∫ 15u^4 du = 3u^5+C'],3,'note']),
 ['equivalent substitution repeat','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','u=5x-4','∫ 15u^4 du = 3u^5+C'],3,'ok'],
 ['valid derivative ratio','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du/dx=5','∫ 15u^4 du = 3u^5+C'],2,'ok'],
 ['near substituted primitive','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','∫ 15u^4 du = 3.00000000001u^5+C'],2,'break'],
 ['same C substituted chain','y12-integration',1,8,'3(5x-4)^5',['u=5x-4','du=5dx','∫ 15u^4 du = 3u^5+C = 3u^5+1+C'],2,'break'],
 ['near derivative','y12-appdiff',3,1,'147',["h(t)=-3t^2+36t+39","h'(t)=-6t+36.00000000001","t=6","h(6)=147"],1,'break'],
 ['decimal lexeme','y12-appdiff',3,1,'147',["h(t)=-3t^2+36t+39","h'(t)=-6t+36.00000000000000000001","t=6","h(6)=147"],1,'break'],
 ['correct derivative','y12-appdiff',3,1,'147',["h(t)=-3t^2+36t+39","h'(t)=36-6t","t=6","h(6)=147"],1,'ok'],
 ['label chain','y11-functions',2,2,'-2',['x=(4/(2*1))=-2','x>=-2','p=-2'],0,'break'],
 ['correct label chain','y11-functions',2,2,'-2',['x=-(4/(2*1))=-2','x>=-2','p=-2'],0,'ok'],
 ['function substitution','y11-functions',4,1,'25',['g(4)=2(3)+4=10','f(10)=3(10)-5=25'],0,'break'],
 ['correct substitution','y11-functions',4,1,'25',['g(3)=2(3)+4=10','f(10)=3(10)-5=25'],0,'ok'],
 ['fraction chain','y11-probability',4,8,'28/33',['(6/12)*(4/11)=(5/33)','1-(5/33)=(28/33)'],0,'break'],
 ['correct fraction chain','y11-probability',4,8,'28/33',['(5/12)*(4/11)=(5/33)','1-(5/33)=(28/33)'],0,'ok'],
 ["Leibniz derivative", "y11-diff", 3, 20, "13", ["((dy)/(dx))=5x+1", "13"], 0, "break"],
 ["point-restricted Leibniz", "y11-diff", 3, 20, "13", ["x=3","dy/dx=4x+1+0.00000000001(x-3)","13"], 1, "note"],
 ["correct Leibniz derivative", "y11-diff", 3, 20, "13", ["((dy)/(dx))=4x+1", "13"], 0, "ok"],
 ["explicit operator", "y11-diff", 1, 4, "27", ["((d)/(dx))*(x^3)=4x^2", "27"], 0, "break"],
 ["correct explicit operator", "y11-diff", 1, 4, "27", ["((d)/(dx))*(x^3)=3x^2", "27"], 0, "ok"],
 ["complete square", "y11-quadfunc", 2, 8, "-32", ["p=8/2=4", "x^3+8x-16=(x+4)^2-16-16", "q=-32"], 1, "break"],
 ["correct complete square", "y11-quadfunc", 2, 8, "-32", ["p=8/2=4", "x^2+8x-16=(x+4)^2-16-16", "q=-32"], 1, "ok"],
 ["axis substitution", "y11-quadfunc", 2, 9, "-9", ["x=-((b)/(2a))", "x=(90/(2(5)))", "h=-9"], 1, "break"],
 ["correct axis substitution", "y11-quadfunc", 2, 9, "-9", ["x=-((b)/(2a))", "x=-(90/(2(5)))", "h=-9"], 1, "ok"],
 // The old margin-number heuristic ignored a genuine operand in this
 // issued logarithm question. This is a typed equality, not a margin.
 ['logarithm explicit false equality','y11-explog-more',1,6,'2/3',['8 = 2^(3)','4 = 2^(3)','t = log_8 4','(2^(3))^t = 2^(2)','3t=2','t=(2/3)'],1,'break'],
 ['logarithm explicit correct equality','y11-explog-more',1,6,'2/3',['8 = 2^(3)','4 = 2^(2)','t = log_8 4','(2^(3))^t = 2^(2)','3t=2','t=(2/3)'],1,'ok'],
 ['earlier contradiction','y12-appdiff',3,1,'147',['2+2=5',"h'(t)=-6t+36.00000000001","t=6","h(6)=147"],0,'break'],
];
const report=r=>r.evidence.shownReport||r.evidence.stepReport;
const mark=(q,lines,answer)=>MARKER_OPS.practice({q,answer,working:lines.join('\n'),evidenceIfWrong:true,policy:{methodMarks:true}},()=>{});
for(const [label,g,d,s,key,lines,index,expected] of cases){
  const q={...G.generateQuestion(g,d,s),_marking:'final-answer-only'};
  for(const answer of [key,'999999999']){
    const r=mark(q,lines,answer), rep=report(r), off=stepEvidence(q,answer,lines.join('\n'),r.result,{slipWarnings:true,exactPageFeedback:false});
    c.eq(rep.lines[index].status,expected,label+' display '+answer);
    c.deq(r.evidence.stepReport,off.stepReport,label+' deciding report unchanged');
    c.deq(r.evidence.partial,off.partial,label+' partial unchanged');
    c.deq(r.evidence.board,off.board,label+' board unchanged');
    c.deq(r.evidence.topicTicks,off.topicTicks,label+' topic ticks unchanged');
    if(expected==='break')c.eq(rep.firstBreak,index,label+' earliest confirmed index');
    c.eq(practiceMarksEarned(q,r.result,r.evidence,marksPossibleFor(q)),r.result.correct?marksPossibleFor(q):0,label+' final-only marks unchanged');
    const adopted=r.evidence.stepReport&&r.evidence.shownReport?adoptProved(r.evidence.stepReport,r.evidence.shownReport):rep;
    c.eq(adopted.lines[index].status,expected,label+' adopted verdict');
  }
}
const q={...G.generateQuestion('y12-appdiff',3,1),_marking:'final-answer-only'};
const fake=lines=>({lines:lines.map(text=>({text,status:'ok',state:'arithmetic'})),firstBreak:-1});
function verify(q,lines,latex=null){const r=fake(lines);return exactPageFeedback(q,r,lines.join('\n'),{latex});}
const bad=["h'(t)=-6t+36.00000000001"];
for(const [label,qq,lines,latex] of [
 ['India excluded',{...q,contentId:'gen:cbse:1'},bad,null],
 ['unsealed excluded',{...q,_marking:undefined},bad,null],
 ['method scheme excluded',{...q,_methodScheme:'approved'},bad,null],
 ['bank excluded',{...q,_bank:'A12-test'},bad,null],
 ['conflicting transcription',q,bad,[{text:bad[0],latex:"h'(t)=-6t+36"}]],
 ['redefined function',q,['Let h(t)=t^2',"h'(t)=2t"],null],
 ['redefined in prose',q,['Now let h(t)=t^2',"h'(t)=2t"],null],
 ['condition',q,['h(t)=-3t^2+36t+39',"h'(t)=0"],null],
 ['prior part',q,['(b) Next',"h'(t)=-6t+36.00000000001"],null],
 ['approximation',q,['1/3=0.3333'],null],
 ['bare numbers',q,['5=4'],null],
 ['bare calculations',q,['(12)^3-3(32)(12)'],null],
 ['ambiguous denominator',q,['2/3(4)=8/3'],null],
 ['undefined expression',q,['0^0=1'],null],
 ['explicit approximate relation',q,['3/2≈1'],null],
 ['point derivative',q,["h'(2)=24"],null],
])c.ok(!verify(qq,lines,latex).lines.some(l=>l.status==='break'),label+' no new cross');
c.eq(verify(q,bad).lines[0].diagnosis?.corrected,"h'(t) = -6t+36",'specific corrected derivative');
for(const s of ['0^0','(0^0)+1','1/(2-2)','2/3(4)','1 2','1/0'])c.eq(boundedProof(()=>rationalText(s)),null,'unsupported exact number '+s);
c.ok(boundedProof(()=>polyEqual(polyDerivative(polynomialText('-3t^2+36t+39','t')),polynomialText('36-6t','t'))),'exact expanded polynomial derivative');
c.ok(!boundedProof(()=>polyEqual(polyDerivative(polynomialText('-3t^2+36t+39','t')),polynomialText('36.00000000000000000001-6t','t'))),'lexical coefficient difference');
const app=await startApp({engine:requestedEngine()});
try{
  const a=await registerAccount(app,{email:'exact-page-feedback@example.test',deviceId:'ipad-exact-page'});
  c.eq(a.status,201,'registered');c.eq((await verifyEmail(app,a.account.id)).status,200,'verified');
  let count=0;
  for(const [label,g,d,s,key,lines,index,expected] of cases){
    for(const answer of [key,'999999999']){
      const issued=await app.request('/v1/practice/issue',{method:'POST',jar:a.jar,body:{generator:g,difficulty:d,seed:s,curriculum:'nsw'}});
      c.eq(issued.status,201,label+' issued');
      c.eq(issued.data.question.prompt,G.generateQuestion(g,d,s).prompt,label+' exact public prompt');
      const send=async()=>{const id='exact-page-feedback-'+(++count);return app.request('/v1/practice/'+issued.data.question.id+'/submit',{method:'POST',jar:a.jar,headers:{'Idempotency-Key':id},body:{submissionId:id,answer,mode:'typed',steps:lines.join('\n')}});};
      let r=await send();if(!r.data.resolved)r=await send();
      c.eq(r.status,200,label+' HTTP response');
      c.eq(r.data.resolved,true,label+' resolved');
      c.eq(r.data.correct,answer===key,label+' correctness');
      c.eq(r.data.marksEarned,answer===key?r.data.marksPossible:0,label+' earned marks');
      if(r.data.stepReport?.lines[index]?.status!==expected)console.log('HTTP MISMATCH',label,JSON.stringify(r.data.stepReport),JSON.stringify(r.data.markingReport),JSON.stringify(issued.data.question));
      c.eq(r.data.stepReport?.lines[index]?.status,expected,label+' HTTP display '+answer);
      if(expected==='break')c.eq(r.data.stepReport?.firstBreak,index,label+' HTTP first break');
      console.log('ISSUED',g,d,s,label,answer===key?'correct box':'wrong box',expected);
    }
  }
}finally{await app.close();rmSync(scratch,{recursive:true,force:true});}
console.log('EXACT PAGE FEEDBACK: PASS — '+c.count()+'/'+c.count()+' checks; '+cases.length*2+' sealed HTTP cases, no provider');
