// Bounded rational coefficient proof for everywhere-defined polynomials.
// Derived from the #1154 exact polynomial work. Shared engine primitives,
// original decimal lexemes, no samples, no binary64 coefficient matching.
// An unsupported expression is not a zero polynomial or a proof.
import { parse, normalize, variablesOf, withEvaluationBudget } from './expr.js';
import { fraction, exactOf, sameFraction } from './exact.js';
import { readingIsAmbiguous } from './falseStep.js';

export const ratAdd = (a,b) => fraction(a.n*b.d+b.n*a.d,a.d*b.d);
export const ratNeg = a => fraction(-a.n,a.d);
export const ratMul = (a,b) => fraction(a.n*b.n,a.d*b.d);
export const ratDiv = (a,b) => b.n===0n?null:fraction(a.n*b.d,a.d*b.n);
const zero=()=>fraction(0n);
const one=()=>fraction(1n);
const trim=p=>{while(p.length>1&&p.at(-1).n===0n)p.pop();return p;};
const MAX_DEGREE=16;
export const polyAdd=(a,b)=>trim(Array.from({length:Math.max(a.length,b.length)},(_,i)=>ratAdd(a[i]??zero(),b[i]??zero())));
export const polyScale=(p,k)=>trim(p.map(c=>ratMul(c,k)));
export function polyMul(a,b){
  if(a.length+b.length-2>MAX_DEGREE)return null;
  const out=Array(a.length+b.length-1).fill(zero());
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)out[i+j]=ratAdd(out[i+j],ratMul(a[i],b[j]));
  return trim(out);
}
export function polyDerivative(p){return trim(p.length===1?[zero()]:p.slice(1).map((c,i)=>fraction(c.n*BigInt(i+1),c.d)));}
export function polyEqual(a,b){return !!a&&!!b&&Array.from({length:Math.max(a.length,b.length)},(_,i)=>sameFraction(a[i]??zero(),b[i]??zero())).every(Boolean);}
export function polyAtExact(p,x){let v=zero();for(let i=p.length-1;i>=0;i--)v=ratAdd(ratMul(v,x),p[i]);return v;}
export function polyCompose(p,inner){
  let out=[zero()];
  for(let i=p.length-1;i>=0;i--){out=polyMul(out,inner);if(!out)return null;out=polyAdd(out,[p[i]]);}
  return out;
}
// Rational constants are evaluated only through a domain-checked grammar.
// In particular, 0^0 and variable denominators do not become identities.
export function rationalAst(a, depth=0){
  if(!a||depth>24)return null;
  if(a.t==='num')return exactOf(a);
  if(a.t==='group')return rationalAst(a.v,depth+1);
  if(a.t==='neg'){const v=rationalAst(a.v,depth+1);return v&&ratNeg(v);}
  if(a.t!=='bin')return null;
  const l=rationalAst(a.l,depth+1),r=rationalAst(a.r,depth+1);
  if(!l||!r)return null;
  if(a.op==='+')return ratAdd(l,r);
  if(a.op==='-')return ratAdd(l,ratNeg(r));
  if(a.op==='*')return ratMul(l,r);
  if(a.op==='/')return ratDiv(l,r);
  if(a.op==='^'&&r.d===1n&&r.n>=-64n&&r.n<=64n&&!(l.n===0n&&r.n<=0n))return exactOf(a);
  return null;
}
export function exactPolynomial(a,v,depth=0){
  if(!a||depth>24||v==='e')return null;
  const c=rationalAst(a);
  if(c)return [c];
  if(a.t==='group')return exactPolynomial(a.v,v,depth+1);
  if(a.t==='var'&&a.v===v)return [zero(),one()];
  if(a.t==='neg'){const p=exactPolynomial(a.v,v,depth+1);return p&&polyScale(p,fraction(-1n));}
  if(a.t!=='bin')return null;
  const l=exactPolynomial(a.l,v,depth+1);
  if(!l)return null;
  if(a.op==='/'||a.op==='^'){
    // Do not admit a variable denominator or exponent merely because its
    // coefficients cancel. The source must itself be a closed constant.
    const r=rationalAst(a.r);
    if(!r)return null;
    if(a.op==='/')return r.n!==0n?polyScale(l,fraction(r.d,r.n)):null;
    if(r.d!==1n||r.n<=0n||r.n>12n)return null;
    let p=[one()];for(let i=0n;i<r.n;i++){p=polyMul(p,l);if(!p)return null;}return p;
  }
  const r=exactPolynomial(a.r,v,depth+1);
  if(!r)return null;
  if(a.op==='+')return polyAdd(l,r);
  if(a.op==='-')return polyAdd(l,polyScale(r,fraction(-1n)));
  if(a.op==='*')return polyMul(l,r);
  return null;
}
export function exactAst(text){
  const s=String(text??'').trim();
  if(!s||s.length>180||/[<>≤≥≈≠,;:=]|[\[\]{}\\]/.test(s)||readingIsAmbiguous(s))return null;
  // Two stacked powers, unbracketed power before a slash, adjacency after
  // a denominator, and glued numeric tokens do not have one reading.
  if(/\^\s*\(?-?\d+\)?\s*\^|\d\s+\d|\/\s*\d+\s*\*/.test(s))return null;
  try{const ast=parse(normalize(s));return ast?.t==='equation'?null:ast;}catch{return null;}
}
export function polynomialText(text,v){
  const a=exactAst(text);
  if(!a||[...variablesOf(a)].some(x=>x!==v))return null;
  return exactPolynomial(a,v);
}
export function rationalText(text){const a=exactAst(text);return a&&rationalAst(a);}
export const ratText=r=>r.d===1n?String(r.n):String(r.n)+'/'+String(r.d);
export function boundedProof(fn){try{return withEvaluationBudget(60000,fn);}catch{return null;}}
