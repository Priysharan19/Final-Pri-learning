// Prompt-grounded proof for the issued NSW quadratic tangent-intercept form.
// A tangent point is a given; the intercept is a different quantity. Only a
// final assignment immediately following an exact linear equation with the
// prompt-derived intercept as its unique solution can be contradicted here.
// No keys, worked solutions, approximate evaluation or mark authority.
import { normalize, parse, withEvaluationBudget } from './expr.js';
import { exactOf, fraction, sameFraction } from './exact.js';
import { readingIsAmbiguous } from './falseStep.js';

const zero = () => fraction(0n);
const add = (a,b) => fraction(a.n*b.d+b.n*a.d,a.d*b.d);
const neg = a => fraction(-a.n,a.d);
const sub = (a,b) => add(a,neg(b));
const mul = (a,b) => fraction(a.n*b.n,a.d*b.d);
const div = (a,b) => b.n === 0n ? null : fraction(a.n*b.d,a.d*b.n);
const isZero = a => a.n === 0n;
const clean = text => String(text ?? '').replace(/[−–—]/g,'-').trim();

// Bounded rational polynomial arithmetic, degree at most two. No cancellation
// of a variable denominator, functions, general powers or sampled identities.
function coefficients(ast, depth=0) {
  if (!ast || depth>20) return null;
  const constant=exactOf(ast);
  if (constant) return [constant,zero(),zero()];
  if (ast.t==='group') return coefficients(ast.v,depth+1);
  if (ast.t==='var' && ast.v==='x') return [zero(),fraction(1n),zero()];
  if (ast.t==='neg') return coefficients(ast.v,depth+1)?.map(neg) ?? null;
  if (ast.t!=='bin') return null;
  const l=coefficients(ast.l,depth+1), r=coefficients(ast.r,depth+1);
  if (!l||!r) return null;
  const product=(a,b)=>{
    const out=[zero(),zero(),zero()];
    for(let i=0;i<3;i++) for(let j=0;j<3;j++){
      if(isZero(a[i])||isZero(b[j])) continue;
      if(i+j>2) return null;
      out[i+j]=add(out[i+j],mul(a[i],b[j]));
    }
    return out;
  };
  if(ast.op==='+') return l.map((v,i)=>add(v,r[i]));
  if(ast.op==='-') return l.map((v,i)=>sub(v,r[i]));
  if(ast.op==='*') return product(l,r);
  if(ast.op==='/' && isZero(r[1]) && isZero(r[2]) && !isZero(r[0])) return l.map(v=>div(v,r[0]));
  if(ast.op==='^' && isZero(r[1]) && isZero(r[2]) && r[0].d===1n){
    if(r[0].n===1n) return l;
    if(r[0].n===2n) return product(l,l);
    // Do not use x^0 to prove a statement about x=0.
  }
  return null;
}
function astOf(s) {
  const t=clean(s);
  if (!t || t.length>100 || !/^[0-9x\s.+*/^()-]+$/.test(t) || readingIsAmbiguous(t)) return null;
  const ast = parse(normalize(t));
  const valid = (a, depth=0) => {
    if (!a || depth>20) return false;
    if (a.t==='num' || a.t==='var') return true;
    if (a.t==='group' || a.t==='neg') return valid(a.v,depth+1);
    if (a.t!=='bin' || !valid(a.l,depth+1) || !valid(a.r,depth+1)) return false;
    if (a.op==='^') {
      const e=exactOf(a.r);
      return !!e && e.d===1n && e.n>0n && e.n<=12n;
    }
    return ['+','-','*','/'].includes(a.op);
  };
  return valid(ast) ? ast : null;
}
function exactText(s) {
  const ast=astOf(s);
  return ast && exactOf(ast);
}
const stripStep = text => clean(text).replace(/^step\s+\d{1,2}\s*[:.)]\s*/i,'');
function linearRoot(text) {
  const t=stripStep(text).replace(/^(?:so|hence|therefore|thus|then|∴)\s+/i,'');
  const parts=t.split('=');
  if(parts.length!==2 || parts.some(x=>!x.trim())) return null;
  const a=coefficients(astOf(parts[0])), b=coefficients(astOf(parts[1]));
  if(!a||!b||!isZero(a[2])||!isZero(b[2])) return null;
  return div(sub(b[0],a[0]),sub(a[1],b[1]));
}
function answerOf(fact) {
  const c=coefficients(astOf(fact.curve));
  const at=exactText(fact.point);
  if(!c||!at||isZero(c[2])) return null;
  const gradient=add(c[1],mul(fraction(2n),mul(c[2],at)));
  const y=add(c[0],mul(at,add(c[1],mul(c[2],at))));
  if(isZero(gradient)||isZero(y)) return null; // no unique distinct intercept
  const result = sub(at,div(y,gradient));
  // This issued form has an integer intercept. Other prompt shapes may have
  // a rounded answer contract not represented by these public facts.
  return result.d === 1n ? result : null;
}
const printable = r => r.d===1n?String(r.n):String(r.n)+'/'+String(r.d);

/** Returns a false-claim witness, or null. Only the whole prompt contract
 * extracted by questionFacts and an immediately preceding linear equation
 * whose unique exact solution is the same intercept establish the context.
 */
export function tangentInterceptContradiction(fact, lines) {
  if (!fact || !Array.isArray(lines) || lines.length<2 || lines.length>20) return null;
  return withEvaluationBudget(6000,()=>{
    try {
      const i=lines.length-1;
      const t=stripStep(lines[i]).replace(/^(?:so|hence|therefore|thus|then|∴)\s+/i,'');
      const m=/^x\s*=\s*(.+)$/.exec(t);
      if(!m || !/^[0-9\s.+*/^()-]+$/.test(m[1])) return null;
      const want=answerOf(fact), root=linearRoot(lines[i-1]), got=exactText(m[1]);
      if(!want||!root||!got||!sameFraction(root,want)||sameFraction(got,want)) return null;
      return {index:i, expected:printable(want), got:printable(got)};
    } catch { return null; }
  });
}
