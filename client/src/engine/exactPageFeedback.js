// Final-answer-only Australian display boundary. This is not a marking
// authority: all pay fields and the deciding report have already been set.
// It may retract a contradicted display tick, or hold locally true but
// unconnected integration work. Only exact, whole-claim witnesses qualify.
import { questionFacts } from './questionFacts.js';
import { texToPlain } from './texToPlain.js';
import { variablesOf } from './expr.js';
import { fraction, sameFraction } from './exact.js';
import { scopedAssignmentText, scopeBoundary, writesName, writesDifferential } from './proofScope.js';
import { exactAst, rationalText, polynomialText, polyAtExact, polyDerivative, polyEqual, polyCompose, polyMul, polyScale, ratText, ratAdd, ratNeg, ratDiv, ratMul, boundedProof } from './exactPolynomial.js';

const norm=s=>String(s??'').replace(/[−–—]/g,'-').replace(/[×·⋅]/g,'*').replace(/÷/g,'/').replace(/[′’]/g,"'").replace(/²/g,'^2').replace(/³/g,'^3').replace(/^\s*(?:step\s+\d+\s*[:.)]\s*|(?:hence|so|therefore|then)\s+)/i,'').replace(/\s*\.\s*$/,'').trim();
const parts=s=>norm(s).split('=').map(x=>x.trim());
const approximate=/\b(?:round(?:ed|ing)?|approximate(?:ly)?|estimate|decimal places?|significant figures?|nearest)\b/i;
const isLiteral=s=>/^[-+]?\d+(?:\.\d+)?$/.test(s);
const fail=(message,corrected)=>({kind:'false',message,...(corrected?{corrected}:{})});
const hold=message=>({kind:'hold',message});
const closeToRounded=(value,lit,places)=>{
  if(places===null)return false;
  const delta=ratAdd(value,ratNeg(lit));return (delta.n<0n?-delta.n:delta.n)*2n*10n**BigInt(places)<=delta.d;
};
function writtenPlaces(s,prompt){
  if(!isLiteral(s))return null;
  const m=/\.(\d+)$/.exec(s);
  if(m)return m[1].length;
  return /\bnearest\s+(?:integer|whole|dollar|unit)\b|\b0\s+decimal places?\b/i.test(prompt)?0:null;
}
function exactMismatch(a,b,at,bt,prompt){
  if(sameFraction(a,b))return false;
  return !closeToRounded(a,b,writtenPlaces(bt,prompt))&&!closeToRounded(b,a,writtenPlaces(at,prompt));
}
function plainMath(s){
  const t=norm(s);
  if(!/[\\{}]/.test(t))return t;
  const p=texToPlain(t);return p?norm(p):null;
}
function directIntegralPrompt(prompt){
  const m=/^\s*(?:find|evaluate|calculate)\s+(?:the\s+(?:indefinite\s+)?integral\s+of\s+)?\$([^$]+)\$\s*\.?\s*(?:\(\s*You may omit the\s*\$\+C\$\s*\.?\s*\))?\s*$/i.exec(prompt);
  if(!m)return null;
  const raw=m[1].replace(/\\(?:displaystyle|textstyle)\b/g,'').trim();
  const a=/^\\int\s*(?![_^])(.+?)\s*(?:\\[,;!]\s*)?d\s*([a-z])$/.exec(raw);
  if(!a||/\\int|\\sum|\\begin/.test(a[1])||a[2]==='e')return null;
  const p=texToPlain(a[1]);if(!p)return null;
  const target=polynomialText(p,a[2]);return target?{target,v:a[2],omitC:/You may omit the/i.test(prompt)}:null;
}
function integralSide(s){
  const m=/^(?:(-?(?:\d+(?:\.\d+)?|\(\s*-?\d+\s*\/\s*\d+\s*\)))\s*\*?\s*)?∫\s*(?![_^])(.+?)\s*d([a-z])$/.exec(s);
  if(!m||m[3]==='e')return null;
  const coef=m[1]?rationalText(m[1]):fraction(1n);
  const p=polynomialText(m[2],m[3]);
  return coef&&p?{v:m[3],p:polyScale(p,coef)}:null;
}
function substitutionOf(above,u,v){
  let found=null,rate=null;
  for(const text of above){
    // Do not use a stale definition after a rebind in prose, function
    // notation, a compound line, or another question part. A repeated
    // identical explicit definition/differential is harmless.
    if(scopeBoundary(text))return null;
    const line=scopedAssignmentText(norm(text));
    const m=new RegExp('^'+u+'\\s*=\\s*([^=]+)$').exec(line);
    if(m){
      const p=polynomialText(m[1],v);
      if(!p||found&&!polyEqual(p,found))return null;
      found=p;
    }else if(writesName(line,u))return null;
    const r=new RegExp('^d'+u+'\\s*\\/\\s*d'+v+'\\s*=\\s*([^=]+)$').exec(line)||new RegExp('^d'+u+'\\s*=\\s*(.+?)\\s*d'+v+'$').exec(line);
    if(r){
      if(!found)return null;
      const p=polynomialText(r[1],v);
      if(!p||!polyEqual(p,polyDerivative(found))||rate&&!polyEqual(p,rate))return null;
      rate=p;
    }else if(writesDifferential(line,u))return null;
  }
  return found&&rate?{found,rate}:null;
}
// Parse a primitive as its exact polynomial and its single written
// integration constant. Never silently erase the constant from an
// equality chain. A single shifted polynomial is still a valid primitive.
function primitiveSide(side,v){
  const parsed=/^(.+?)\s*([+-])\s*([CcKk])$/.exec(side);
  const m=parsed&&parsed[3]!==v?parsed:null;
  const p=polynomialText(m?m[1]:side,v);
  return p?{p,constant:m?m[3]:null,sign:m?m[2]:null}:null;
}
function integralConnection(goal,text,above){
  const sides=parts(text);
  if(!sides.some(s=>/∫/.test(s)))return null;
  // A locally true auxiliary integral is not yet a proved transition
  // towards the assigned integral. Do not cross a valid alternate method.
  let start=null;
  for(const s of sides.filter(s=>/∫/.test(s))){
    const i=integralSide(s);
    if(!i)return null;
    let p=i.p;
    if(i.v!==goal.v){
      const sub=substitutionOf(above,i.v,goal.v);
      if(!sub)return hold('This integral has not been connected to the question by a verified substitution.');
      const c=polyCompose(p,sub.found);
      p=c&&polyMul(c,sub.rate);
    }
    if(!p||!polyEqual(p,goal.target))return hold('This is not the whole integrand of the question. Show how this integral follows from it, or identify the term you are integrating.');
    start=i;
  }
  // The last contiguous integral is the local integration variable.
  // Each primitive must differentiate back EXACTLY, even without +C.
  // Adjacent primitive equalities must also agree as expressions.
  const at=sides.findLastIndex(s=>s.includes('∫'));
  if(!start||at<0)return null;
  // A primitive sandwiched between two integrals would otherwise bypass
  // the last-integral check. Its equality to the next integral is not a
  // certificate. Hold the mixed chain rather than claim an identity.
  if(sides.slice(0,at+1).some(s=>!s.includes('∫')))return hold('This chain mixes integral and antiderivative expressions. Show the intermediate equalities separately.');
  if(at===sides.length-1)return null;
  let prev=null;
  for(const side of sides.slice(at+1)){
    const current=primitiveSide(side,start.v);
    if(!current)return hold('This antiderivative cannot be verified exactly from the written expression.');
    if(!polyEqual(polyDerivative(current.p),start.p))return fail('Differentiating this expression does not give the integrand on this line. Recheck the power and coefficient exactly.');
    if(prev){
      if(prev.constant!==current.constant||prev.sign!==current.sign)return hold('These equalities use different integration constants. State the relationship between the constants before treating the expressions as equal.');
      if(!polyEqual(prev.p,current.p))return fail('These two antiderivatives differ as written. The same integration constant cannot absorb a nonzero difference in an equality chain.');
    }
    prev=current;
  }
  // Missing C in a task that requires it is an incomplete family rather
  // than a false derivative. This guard changes display only.
  if(!goal.omitC&&!prev.constant)return hold('This differentiates back, but the arbitrary integration constant is not written.');
  return null;
}
function functionDefs(q){
  const defs=questionFacts(q)?.defs??[];
  const out=new Map();
  for(const d of defs){
    const a=exactAst(d.expr),vars=a?[...variablesOf(a)]:[];
    const v=d.variable||(vars.length===1?vars[0]:null);
    if(!v||v===d.name||v==='e'||vars.some(x=>x!==v))continue;
    const p=polynomialText(d.expr,v);
    if(p)out.set(d.name,{v,p,text:d.expr});
  }
  return out;
}
function stillGiven(d,name,above){
  for(const text of above){
    if(scopeBoundary(text))return false;
    const s=scopedAssignmentText(norm(text));
    const m=new RegExp('^'+name+'\\s*(?:\\(\\s*'+d.v+'\\s*\\))?\\s*=\\s*(.*)$').exec(s);
    if(!m&&writesName(s,name))return false;
    if(m){
      const p=polynomialText(m[1],d.v);
      if(!p||!polyEqual(p,d.p))return false;
    }
  }
  return true;
}
function derivativeWitness(defs,text,above,prompt){
  if(approximate.test(prompt)||approximate.test(text))return null;
  const sides=parts(text);
  if(sides.length!==2||sides.some(s=>!s))return null;
  const head=/^([A-Za-z])('{1,2})\(\s*([a-z])\s*\)$/.exec(sides[0]);
  // Explicit free-variable derivative label, including the generator's
  // lossless fraction reading of dy/dx. Bare f'=number may be a condition.
  const compact=sides[0].replace(/\s+/g,'');
  const leibniz=/^d([A-Za-z])\/d([a-z])$/.exec(compact)||/^\(\(d([A-Za-z])\)\/\(d([a-z])\)\)$/.exec(compact);
  const applied=/^d\/d([a-z])\((.+)\)$/.exec(compact)||/^\(\(d\)\/\(d([a-z])\)\)\*\((.+)\)$/.exec(compact);
  let v,d,order,name;
  if(head||leibniz){
    name=head?head[1]:leibniz[1];v=head?head[3]:leibniz[2];order=head?head[2].length:1;
    d=defs.get(name);
    if(!d||d.v!==v||!stillGiven(d,name,above))return null;
  }else if(applied&&/\b(?:differentiat\w*|gradient|derivative|rate of change)\b/i.test(prompt)){
    v=applied[1];order=1;
    const p=polynomialText(applied[2],v);
    if(!p)return null;
    // Explicit operator on the stated expression: only when the
    // expression is itself the question's unique given function.
    const ds=[...defs.values()].filter(x=>x.v===v&&polyEqual(x.p,p));
    if(ds.length!==1)return null;
    d=ds[0];
  }else return null;
  if(!new RegExp('(?<![A-Za-z])'+v+'(?![A-Za-z])').test(sides[1]))return null;
  if(above.some(t=>new RegExp('^\\s*(?:at|when|for|set|let)\\s+'+v+'\\s*=','i').test(t)))return null;
  let want=polyDerivative(d.p);
  if(order===2)want=polyDerivative(want);
  const got=polynomialText(sides[1],v);
  if(!got||polyEqual(got,want))return null;
  // The coefficient mismatch itself is exact, including a decimal that
  // binary64 would round to the expected coefficient.
  const term=(c,i)=>{
    const abs=fraction(c.n<0n?-c.n:c.n,c.d), label=i===0?'':i===1?v:v+'^'+i;
    const coeff=label&&abs.n===abs.d?'':abs.d===1n?ratText(abs):'('+ratText(abs)+')';
    return {negative:c.n<0n,body:coeff+label};
  };
  const ts=want.map((c,i)=>c.n===0n?null:term(c,i)).filter(Boolean).reverse();
  const expected=ts.map((t,i)=>(t.negative?'-':i?'+':'')+t.body).join('')||'0';
  const corrected=sides[0]+' = '+expected;
  return fail('The derivative written here does not equal the derivative of the function given in the question. The exact derivative is '+corrected+'.',corrected);
}
function goalTransform(prompt,defs,text,above){
  if(approximate.test(prompt)||above.some(t=>scopeBoundary(t)))return null;
  const sides=parts(text);
  if(sides.length!==2||sides.some(s=>!s))return null;
  const complete=/^\s*Write\s+\$([^$]+)\$\s+in the form\s+\$([^$]+)\$\.\s+Find the value of\s+\$[pq]\$\.\s*$/i.exec(prompt);
  if(complete&&/\(\s*x\s*[+-]\s*p\s*\)\s*\^\{?2\}?\s*[+-]\s*q/.test(complete[2])){
    const p=plainMath(complete[1]),target=p&&polynomialText(p,'x');
    if(!target||above.some(t=>/^\s*(?:let\s+|at\s+|when\s+)?x\s*=/i.test(t)))return null;
    const a=polynomialText(sides[0],'x'),b=polynomialText(sides[1],'x');
    if(!a||!b||a.length<2||b.length<2||polyEqual(a,b))return null;
    if(polyEqual(a,target)||polyEqual(b,target))return fail('This completed-square equality changes the polynomial. Expand both sides and compare each coefficient.');
  }
  const axis=/^The parabola \$y\s*=\s*[^$]+\$ has an axis of symmetry with equation \$x\s*=\s*h\$\.\s*Find \$h\$\.\s*$/i.test(prompt);
  if(axis&&sides[0]==='x'&&above.length&&/^\s*x\s*=\s*-\s*\(\(b\)\/\(2a\)\)\s*$/.test(above.at(-1))){
    const d=defs.get('y');
    if(!d||d.v!=='x'||d.p.length!==3||!stillGiven(d,'y',above))return null;
    const expected=ratDiv(ratNeg(d.p[1]),ratMul(fraction(2n),d.p[2])),got=rationalText(sides[1]);
    if(expected&&got&&!sameFraction(expected,got))return fail('The axis of symmetry is x = -b/(2a) = '+ratText(expected)+', not '+ratText(got)+'.','x = '+ratText(expected));
  }
  return null;
}
function equalityWitness(defs,text,above,prompt){
  let sides=parts(text);
  if(sides[0]===''&&above.length){
    const prev=parts(above.at(-1));
    const closed=prev.length>=3&&/^[A-Za-z]$/.test(prev[0])?prev.slice(1):prev;
    const values=closed.map(rationalText);
    if(closed.length<2||values.some(v=>!v)||!values.every(v=>sameFraction(v,values[0])))return null;
    sides=[closed.at(-1),...sides.slice(1)];
  }
  if(sides.length<2||sides.some(s=>!s)||/[<>≤≥≈≠:%°;,\[\]|]/.test(norm(text))||/⇒|→|=>|->/.test(text)||approximate.test(text))return null;
  if(above.some(t=>scopeBoundary(t)))return null;
  // A first label does not certify the calculation after it. A function
  // evaluated at an exact point is grounded in the prompt's definition;
  // its written point is part of the assertion, not the answer key.
  let values=[],written=sides;
  const call=/^([A-Za-z])\(\s*(.+)\s*\)$/.exec(sides[0]);
  const d=call&&defs.get(call[1]);
  if(d&&stillGiven(d,call[1],above)){
    if(/\\(?:ge|le|lt|gt|in)\b|[<>≤≥]|\b(?:domain|piecewise|restricted|between|interval)\b/i.test(prompt))return null;
    const x=rationalText(call[2]);
    if(!x)return null;
    const rs=sides.slice(1).map(rationalText);
    if(rs.some(r=>!r))return null;
    values=[polyAtExact(d.p,x),...rs];
  }else if(sides.length>=3&&/^[A-Za-z](?:_[A-Za-z0-9]{1,6}|\([A-Za-z0-9]{1,6}\))?$/.test(sides[0])){
    written=sides.slice(1);values=written.map(rationalText);
  }else{values=sides.map(rationalText);}
  if(values.length<2||values.some(v=>!v)||written.every(isLiteral))return null;
  // Decimals can be rounded intermediate results. Do not cross a chain
  // whose expression includes a rounded input unless exactness is clear.
  // The first tranche deliberately keeps such cases as notes.
  if(written.some(s=>/\d\.\d/.test(s)&&!isLiteral(s)))return null;
  for(let i=1;i<values.length;i++){
    if(!exactMismatch(values[i-1],values[i],written[i-1],written[i],prompt))continue;
    // An integer written in a rounded-answer problem may be an approximate
    // value; ambiguity about precision is not a red cross.
    if(approximate.test(prompt))return null;
    return fail('The two expressions '+written[i-1]+' and '+written[i]+' have different exact values ('+ratText(values[i-1])+' and '+ratText(values[i])+'). Recheck this equality.');
  }
  return null;
}
function lineFor(l,hit){
  const proof=hit.kind==='false'?'exact-display-false':'exact-display-hold';
  if(hit.kind==='hold')return {text:l.text,status:'note',state:'unverified',unverified:true,note:hit.message,fact:{kind:'unverified',proof}};
  const diagnosis={code:'exact-mathematical-contradiction',title:'This equality does not hold',message:hit.message,fix:'Recheck this line using the exact values, before rounding.',confidence:'high',...(hit.corrected?{corrected:hit.corrected}:{})};
  return {text:l.text,status:'break',state:'wrong',note:hit.message,diagnosis,fact:{kind:'proved',proof}};
}
export const exactDisplayWitness=l=>l?.fact?.proof==='exact-display-false'||l?.fact?.proof==='exact-display-hold';
export function exactPageFeedback(q,report,working,{latex=null,displayFinalOnly=false}={}){
  if(!q||(q._marking!=='final-answer-only'&&!(displayFinalOnly===true&&typeof q._methodScheme==='string'))||(q._methodScheme&&displayFinalOnly!==true)||q._bank||Array.isArray(q.boardScheme)||!/^gen:(?:y11|y12|me11|me12)-/.test(String(q.contentId??''))||!Array.isArray(report?.lines))return report;
  const prompt=String(q.prompt??'');
  if(prompt.length>2000||/\([a-h]\)|\bpart\s+[a-h0-9]/i.test(prompt))return report;
  const originals=String(working??'').split('\n').map(s=>s.trim()).filter(Boolean);
  // A proof attaches to the actual original line, not a stale or differently
  // indexed recognizer payload. A conflicting independent TeX reading holds.
  if(originals.length!==report.lines.length||report.lines.some((l,i)=>String(l?.text??'').trim()!==originals[i]))return report;
  if(originals.length>40||originals.some(s=>s.length>240))return report;
  if(Array.isArray(latex)&&latex.some(pair=>{
    if(typeof pair?.text!=='string'||!originals.includes(pair.text.trim()))return false;
    const other=plainMath(pair.latex);
    return !other||norm(other).replace(/\s/g,'')!==norm(pair.text).replace(/\s/g,'');
  }))return report;
  return boundedProof(()=>checkPage(q,report,originals,prompt))??report;
}
function checkPage(q,report,originals,prompt){
  const defs=functionDefs(q),goal=directIntegralPrompt(prompt);
  const limit=report.lines.findIndex(l=>l?.status==='break');
  const out=report.lines.slice();let changed=false;
  for(let i=0;i<out.length&&(limit<0||i<limit);i++){
    const l=out[i];if(!l||l.unreadable||l.unread||l.ambiguous||l.read==='conventional'||l.candidate||l.slipFollow||l.context||l.note==='Follows from the earlier slip.'||scopeBoundary(l.text))continue;
    const raw=originals[i];
    const hit=boundedProof(()=> {
      if(goal){
        const direct=integralConnection(goal,raw,originals.slice(0,i));
        if(direct)return direct;
        if(/^\s*=/.test(raw)&&i>0){
          // A standalone unrelated integral may already be an unverified
          // note, so do not require the preceding line to carry our hold.
          // Check the explicit continuation against the original goal.
          if(out[i-1]?.fact?.proof==='exact-display-hold')return hold('This continuation is not verified against the original integral.');
          let anchor=i-1;
          while(anchor>0&&/^\s*=/.test(originals[anchor]))anchor--;
          const previous=parts(originals[anchor]);
          if(previous.some(s=>integralSide(s))){
            const chain=originals.slice(anchor,i+1).map(norm).join(' ');
            return integralConnection(goal,chain,originals.slice(0,anchor));
          }
        }
      }
      return derivativeWitness(defs,raw,originals.slice(0,i),prompt)||goalTransform(prompt,defs,raw,originals.slice(0,i))||equalityWitness(defs,raw,originals.slice(0,i),prompt);
    });
    if(!hit||(hit.kind==='hold'&&l.status!=='ok'))continue;
    out[i]=lineFor(l,hit);changed=true;
    if(hit.kind==='false')break;
  }
  if(!changed)return report;
  const first=out.findIndex(l=>l?.status==='break');
  const r={...report,lines:out,firstBreak:first,diagnosis:first>=0?out[first].diagnosis??null:null};
  if(Number.isInteger(r.answerLine)&&out[r.answerLine]?.status!=='ok')delete r.answerLine;
  return r;
}
