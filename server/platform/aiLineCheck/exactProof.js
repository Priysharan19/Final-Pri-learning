// Small exact proof primitives for the AI feedback boundary. Unsupported
// syntax/domain => null. No numeric samples/tolerance can certify equality.
import { parse, normalize } from '../../../client/src/engine/expr.js';
import { exactOf, fraction, sameFraction, exactRadical, sameRadical, compareRadical } from '../../../client/src/engine/exact.js';

export const add = (a,b) => fraction(a.n*b.d+b.n*a.d,a.d*b.d);
export const neg = a => fraction(-a.n,a.d);
export const sub = (a,b) => add(a,neg(b));
export const mul = (a,b) => fraction(a.n*b.n,a.d*b.d);
export const div = (a,b) => b.n===0n?null:fraction(a.n*b.d,a.d*b.n);
export const cmp = (a,b) => a.n*b.d<b.n*a.d?-1:a.n*b.d>b.n*a.d?1:0;
const z=()=>fraction(0n);
const one=()=>fraction(1n);
const repr=a=>'('+String(a.n)+'/'+String(a.d)+')';
const whole=a=>a&&a.d===1n;
const sqrtInt=n=>{
  if(n<0n)return null;
  if(n<2n)return n;
  let a=1n<<BigInt(Math.ceil(n.toString(2).length/2));
  for(let i=0;i<128;i++){const b=(a+n/a)/2n;if(b>=a)return a*a===n?a:null;a=b;}
  return null;
};
const exponent=(a,b)=>{
  if(!whole(b)||b.n< -64n||b.n>64n||(a.n===0n&&b.n<=0n))return null;
  // exactOf enforces its own intermediate bit limits; preserve literal
  // rational arithmetic rather than doing unchecked bigint exponentiation.
  return exactOf(parse(normalize(repr(a)+'^('+String(b.n)+')')));
};
const exactLogRatio=(x,b)=>{
  if(!whole(x)||!whole(b)||x.n<1n||b.n<=1n)return null;
  let n=x.n,k=0n;
  while(n>1n&&n%b.n===0n&&k<128n){n/=b.n;k++;}
  return n===1n?fraction(k):null;
};
function piMultiple(a,depth=0){
  if(!a||depth>24)return null;
  if(a.t==='group')return piMultiple(a.v,depth+1);
  if(a.t==='const'&&a.v==='pi')return one();
  if(a.t==='neg'){const x=piMultiple(a.v,depth+1);return x&&neg(x);}
  if(a.t!=='bin')return null;
  const l=piMultiple(a.l,depth+1),r=piMultiple(a.r,depth+1);
  if(a.op==='+'||a.op==='-')return l&&r?(a.op==='+'?add(l,r):sub(l,r)):null;
  if(a.op==='*'){
    const x=scalar(a.l,{},depth+1),y=scalar(a.r,{},depth+1);
    return l&&y?mul(l,y):r&&x?mul(r,x):null;
  }
  if(a.op==='/'&&l){const y=scalar(a.r,{},depth+1);return y&&div(l,y);}
  return null;
}
// sin(k*pi/12) at the standard exact angles (multiples of pi/6 or pi/4).
const SIN=Object.freeze({0:'0',2:'1/2',3:'sqrt(2)/2',4:'sqrt(3)/2',6:'1',8:'sqrt(3)/2',9:'sqrt(2)/2',10:'1/2',12:'0',14:'-1/2',15:'-sqrt(2)/2',16:'-sqrt(3)/2',18:'-1',20:'-sqrt(3)/2',21:'-sqrt(2)/2',22:'-1/2'});
function trig(a,env={},depth=0){
  if(depth>24)return null;
  const name=a.fn;
  if(!['sin','cos','tan','sec','csc','cot'].includes(name))return null;
  const r=piMultiple(a.arg,depth+1);
  if(!r){const c=scalar(a.arg,env,depth+1);if(c&&c.n===0n)return ['cos','sec'].includes(name)?'1':['sin','tan'].includes(name)?'0':null;return null;}
  const k=mul(r,fraction(12n));
  if(!whole(k))return null;
  const i=Number((k.n%24n+24n)%24n),s=SIN[i],c=SIN[(i+6)%24];
  if(name==='sin')return s??null;
  if(name==='cos')return c??null;
  if(name==='tan')return s!==undefined&&c!==undefined&&c!=='0'?'('+s+')/('+c+')':null;
  if(name==='cot')return s!==undefined&&c!==undefined&&s!=='0'?'('+c+')/('+s+')':null;
  if(name==='sec')return c!==undefined&&c!=='0'?'1/('+c+')':null;
  return s!==undefined&&s!=='0'?'1/('+s+')':null;
}
export function scalar(a,env={},depth=0){
  if(!a||depth>24)return null;
  if(a.t==='num')return exactOf(a);
  if(a.t==='var')return Object.hasOwn(env,a.v)?env[a.v]:null;
  if(a.t==='group')return scalar(a.v,env,depth+1);
  if(a.t==='neg'){const x=scalar(a.v,env,depth+1);return x&&neg(x);}
  if(a.t==='call'){
    const x=scalar(a.arg,env,depth+1);
    if(a.fn==='sqrt'&&x){const n=sqrtInt(x.n),d=sqrtInt(x.d);return n!==null&&d!==null?fraction(n,d):null;}
    if(a.fn==='abs'&&x)return x.n<0n?neg(x):x;
    if(a.fn==='exp'&&x&&x.n===0n)return one();
    if(a.fn==='ln'&&x&&sameFraction(x,one()))return z();
    if(a.fn==='log'&&x&&sameFraction(x,one()))return z();
    const known=trig(a,env,depth+1);
    return known?scalar(parse(normalize(known)),{},depth+1):null;
  }
  if(a.t!=='bin')return null;
  const l=scalar(a.l,env,depth+1),r=scalar(a.r,env,depth+1);
  if(a.op==='/'&&a.l?.t==='call'&&a.r?.t==='call'&&a.l.fn==='ln'&&a.r.fn==='ln')return exactLogRatio(scalar(a.l.arg,env,depth+1),scalar(a.r.arg,env,depth+1));
  // Euler's constant is not a rational binding. Its zeroth power is one
  // only when used as the named constant, not a potentially zero variable.
  if(a.op==='^'&&a.l?.t==='var'&&a.l.v==='e'&&!Object.hasOwn(env,'e')&&r&&r.n===0n)return one();
  if(!l||!r)return null;
  return a.op==='+'?add(l,r):a.op==='-'?sub(l,r):a.op==='*'?mul(l,r):a.op==='/'?div(l,r):a.op==='^'?exponent(l,r):null;
}
// Construct an explicitly parenthesized expression in the existing exact
// radical grammar, only from a fully supported, domain-checked tree.
function radicalSource(a,env={},depth=0){
  if(!a||depth>24)return null;
  const x=scalar(a,env,depth);
  if(x)return repr(x);
  if(a.t==='group')return radicalSource(a.v,env,depth+1);
  if(a.t==='neg'){const q=radicalSource(a.v,env,depth+1);return q?'(-('+q+'))':null;}
  if(a.t==='call'){
    if(a.fn==='sqrt'){
      const q=scalar(a.arg,env,depth+1);
      return q&&q.n>=0n?'sqrt('+repr(q)+')':null;
    }
    return trig(a,env,depth+1);
  }
  if(a.t!=='bin'||!['+','-','*','/'].includes(a.op))return null;
  const l=radicalSource(a.l,env,depth+1),r=radicalSource(a.r,env,depth+1);
  return l&&r?'('+l+')'+a.op+'('+r+')':null;
}
export function closedCompare(a,b,env={}){
  const x=scalar(a,env),y=scalar(b,env);
  if(x&&y)return cmp(x,y);
  const s=radicalSource(a,env),t=radicalSource(b,env);
  if(!s||!t||s.length>512||t.length>512)return null;
  const u=exactRadical(s),v=exactRadical(t);
  if(!u||!v)return null;
  if(sameRadical(u,v))return 0;
  // A nonzero canonical square-free radical difference proves inequality,
  // but not its sign unless the exact sign comparator supports the terms.
  return compareRadical(u,v)??'different';
}
