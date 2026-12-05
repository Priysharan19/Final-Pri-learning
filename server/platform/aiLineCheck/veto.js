// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the engine veto
//
// Before any AI opinion about a line is shown, the engine runs every check it
// can run on that line, with its own expression evaluator:
//
//   · each "=" in the line: positive proofs require exact arithmetic or supported
//     symbolic evidence. Sampling may only withhold a tick. A leading "=" continues
//     the nearest line above that has a last side;
//   · a side with a letter against a side with none: the letter's value is read
//     from the question or from an earlier line ("x = -1"), then compared;
//   · the engine's verdict on the final answer: a line stating the submitted
//     answer is never AI-ticked when the engine judged that answer wrong.
//
// The result is one of
//   { proved: { kind, sentence, short } }   the engine can show the line true: it becomes an engine tick with the engine's own reason
//   { refuted: { why } }                    the engine can show a side differs: an AI "correct" is dropped
//   { unknown: true }                       the engine cannot say (a rounding, a unit, an inequality, an ambiguous reading, a label)
//
// Nothing here reads a model's words. Nothing here sets a mark or crosses a line.
// ─────────────────────────────────────────────────────────────────────────────
import { normalize, parse, evaluate, variablesOf, exprEquivalent, withEvaluationBudget } from '../../../client/src/engine/expr.js';
import { exactOf, fraction, sameFraction, wholeFraction } from '../../../client/src/engine/exact.js';
import { scalar, closedCompare } from './exactProof.js';
import { scopedText, scopeBoundary, writesName, writesDifferential, hasTrig, angleMode } from './scope.js';
import { texToPlain } from '../../../client/src/engine/texToPlain.js';
import { readingIsAmbiguous } from '../../../client/src/engine/falseStep.js';

const BUDGET = 60000;
const FN = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cosec', 'cot', 'ln', 'log', 'sqrt', 'exp', 'abs', 'arcsin', 'arccos', 'arctan', 'pi', 'theta', 'e']);
const UNKNOWN = Object.freeze({ unknown: true });

const tidy = text => String(text ?? '')
  .replace(/\\boxed\{([^}]*)\}/g, '$1').replace(/[−‒–—]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/')
  .replace(/²/g, '^2').replace(/³/g, '^3').replace(/\s+/g, ' ').trim()
  .replace(/^step\s*\d+\s*[:.)-]\s*/i, '').replace(/^(?:∴|so|hence|then|therefore|thus)\s*:?\s*/i, '').replace(/[.]+$/, '').trim();

const proofText = text => {
  const raw=String(text??'').trim().replace(/^\$+|\$+$/g,'').replace(/(?<![A-Za-z])([A-Za-z])_\{(\d+)\}/g,'$1_$2');
  if (!/[\\{}]/.test(raw)) return tidy(raw);
  const plain=texToPlain(raw);
  return plain?tidy(plain):null;
};
const numberText = v => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6)).replace('-', '−');
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** An expression the engine can parse, or null. Words (other than function names) make a side a label, not an expression. */
function exprOf(side) {
  const s = proofText(side);
  if (!s || s.length > 120) return null;
  const words = s.match(/[A-Za-z]{2,}/g) || [];
  if (words.some(w => !FN.has(w.toLowerCase()) && !/^[a-z]{2,3}$/.test(w) )) return null;
  // implicit products of two or more letters (uv, dy) are not read as expressions here: u'v + uv' is notation, not arithmetic
  if (words.some(w => !FN.has(w.toLowerCase()))) return null;
  if (/['′’]/.test(s)) return null;
  try { const text = normalize(s); const ast = parse(text); const vars = [...variablesOf(ast)].filter(v => !FN.has(v)); return { text, ast, vars, decimal: /\d\.\d/.test(s) }; } catch { return null; }
}

const valueAt = (e, env) => { try { const v = evaluate(e.ast, env); return typeof v === 'number' && Number.isFinite(v) ? v : null; } catch { return null; } };

/** The value a letter is bound to by "x = -1" on a line of its own (or at the start of one: "At x = -1:"), or null. */
/** Every value assignment a line makes: "Let a = 3 and b = 4", "a = 3, b = 4", "At x = -1:". {} when the line is not one. */
export function bindingsOf(text) {
  const t = tidy(text).replace(/^(?:at|when|for|put|let|sub(?:stitute|stituting)?|with|if|suppose|given|take)\s*,?\s*/i, '').replace(/[:;,.]\s*$/, '').trim();
  const out = {};
  for (const piece of t.split(/\s*(?:,|;|\band\b)\s*/i)) {
    const m = /^([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(piece.trim());
    if (!m) return {};
    out[m[1]] = Number(m[2]);
  }
  return out;
}

export function bindingOf(text) {
  const t = tidy(text).replace(/^(?:at|when|for|put|let|sub(?:stitute|stituting)?|with|if)\s*,?\s*/i, '').replace(/[:;,.]\s*$/, '').trim();
  const m = /^([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(t);
  return m ? { name: m[1], value: Number(m[2]) } : null;
}

/** A closed binding stated in the question ("... where x = -1"). Only when the prompt binds one letter once. */
export function promptBindings(prompt) {
  const plain = tidy(String(prompt ?? '').replace(/\\\(|\\\)|\$/g, ' ').replace(/\\minus/g, '-'));
  const found = new Map();
  for (const m of plain.matchAll(/(?<![A-Za-z])([a-z])\s*=\s*(-?\d+(?:\.\d+)?)(?![\d.]*\s*[a-z(])/g)) {
    if (found.has(m[1]) && found.get(m[1]) !== Number(m[2])) found.set(m[1], null); else found.set(m[1], Number(m[2]));
  }
  const env = {};
  for (const [k, v] of found) if (v !== null) env[k] = v;
  return env;
}

const POINTS = [-2.7, -1.3, -0.4, 0.6, 1.9, 3.1, 4.3];

// Reuse the marking engine's bounded BigInt rational arithmetic. Never
// treat a rational that exceeds the exact budget as a floating-point proof.
const exactCompare = (a, b) => a.n * b.d < b.n * a.d ? -1 : a.n * b.d > b.n * a.d ? 1 : 0;
const rAdd = (a,b) => fraction(a.n*b.d+b.n*a.d,a.d*b.d);
const rNeg = a => fraction(-a.n,a.d);
const rSub = (a,b) => rAdd(a,rNeg(b));
const rMul = (a,b) => fraction(a.n*b.n,a.d*b.d);
const rDiv = (a,b) => b.n === 0n ? null : fraction(a.n*b.d,a.d*b.n);
const minRat = xs => xs.reduce((a,b)=>exactCompare(a,b)<=0?a:b);
const maxRat = xs => xs.reduce((a,b)=>exactCompare(a,b)>=0?a:b);
const inside = (x, lo, hi) => exactCompare(x,lo)>=0 && exactCompare(x,hi)<=0;
function roundingPlaces(prompt) {
  const t=String(prompt??'');
  if (/\bnearest (?:whole number|integer|dollar|unit)\b/i.test(t)) return 0;
  if (/\bnearest cent\b/i.test(t)) return 2;
  const m=/\b(?:to|correct to|rounded to)\s+(\d{1,2})\s*(?:decimal places?|d\.?\s*p\.?)\b/i.exec(t);
  return m && Number(m[1])<=12 ? Number(m[1]) : null;
}
// An uncertainty interval is used ONLY to abstain, never to prove equality.
// Treat written decimal inputs as potentially rounded at their last place
// when the task explicitly requests rounding and the immediately preceding
// mathematical context contains a non-rational function evaluation.
function roundedInputInterval(ast, depth=0) {
  if (!ast || depth>24) return null;
  if (ast.t==='group') return roundedInputInterval(ast.v,depth+1);
  if (ast.t==='num') {
    const v=exactOf(ast);
    if (!v) return null;
    const m=/^\d*\.(\d+)$/.exec(String(ast.s??''));
    const h=m?fraction(1n,2n*10n**BigInt(m[1].length)):fraction(0n);
    return [rSub(v,h),rAdd(v,h)];
  }
  if (ast.t==='neg') { const a=roundedInputInterval(ast.v,depth+1); return a&&[rNeg(a[1]),rNeg(a[0])]; }
  if (ast.t!=='bin') return null;
  const a=roundedInputInterval(ast.l,depth+1),b=roundedInputInterval(ast.r,depth+1);
  if (!a||!b) return null;
  if (ast.op==='+') return [rAdd(a[0],b[0]),rAdd(a[1],b[1])];
  if (ast.op==='-') return [rSub(a[0],b[1]),rSub(a[1],b[0])];
  if (ast.op==='*'||ast.op==='/') {
    if (ast.op==='/' && inside(fraction(0n),b[0],b[1])) return null;
    const f=ast.op==='*'?rMul:rDiv, xs=a.flatMap(x=>b.map(y=>f(x,y)));
    return xs.some(x=>!x)?null:[minRat(xs),maxRat(xs)];
  }
  return null;
}
function exactPair(p, q, {prompt='', above=[]}={}) {
  try {
    const a = scalar(p.ast), b = scalar(q.ast);
    if (!a || !b) return null;
    if (sameFraction(a, b)) return { r: 'equal', exactText: (String(a.n)+(a.d===1n?'':'/'+String(a.d))).replace('-', '−') };
    const places=roundingPlaces(prompt);
    const rounded = (lit, x, y) => {
      const m = /^[-+]?\d+(?:\.(\d+))?$/.exec(lit.text);
      if (!m) return false;
      const k=m[1]?.length??0;
      // Decimal literals may be an unstated rounded approximation; integral
      // literals get this interpretation only for explicit rounding to units.
      if (!k && places!==0) return false;
      const half=fraction(1n,2n*10n**BigInt(k));
      return inside(y,rSub(x,half),rAdd(x,half));
    };
    if (rounded(p,a,b)||rounded(q,b,a)) return { r:'unknown', exactMismatch:true };
    if (places!==null && /(?:(?:sin|cos|tan|ln|log|exp|sqrt)\b|e\s*\^)/i.test(String(above[above.length-1]??''))) {
      for(const [expr,lit,value] of [[p,q,b],[q,p,a]]) {
        const m=/^[-+]?\d+(?:\.(\d+))?$/.exec(lit.text);
        if (!m||!expr.decimal) continue;
        const interval=roundedInputInterval(expr.ast);
        const h=fraction(1n,2n*10n**BigInt(m[1]?.length??0));
        if (interval&&inside(value,rSub(interval[0],h),rAdd(interval[1],h))) return {r:'unknown',exactMismatch:true};
      }
    }
    return { r:'unequal',exactMismatch:true };
  } catch { return { r:'unknown',exactMismatch:true }; }
}

/** Exact rational polynomial algebra for the bounded, everywhere-defined
 * polynomial subset. Uses the same rational primitives as final-answer marking.
 * No sampling or symbolic cancellation of denominators.
 */
function polynomial(ast, variable, depth = 0) {
  if (!ast || depth > 24 || variable==='e') return null;
  if(ast.t==='call'&&hasTrig(ast.fn))return null;
  const nonPolynomialConstant = a => a && (a.t==='call'&&hasTrig(a.fn)||a.t==='var'&&a.v==='e'||(a.t==='bin'&&(nonPolynomialConstant(a.l)||nonPolynomialConstant(a.r)))||(['group','neg'].includes(a.t)&&nonPolynomialConstant(a.v))||(a.t==='call'&&nonPolynomialConstant(a.arg)));
  if(nonPolynomialConstant(ast))return null;
  const c = scalar(ast);
  if (c) return [c];
  if (ast.t === 'group') return polynomial(ast.v, variable, depth + 1);
  if (ast.t === 'var' && ast.v === variable) return [fraction(0n), fraction(1n)];
  if (ast.t === 'neg') return polynomial(ast.v, variable, depth + 1)?.map(a => fraction(-a.n, a.d)) ?? null;
  if (ast.t !== 'bin') return null;
  const a = polynomial(ast.l, variable, depth + 1), b = polynomial(ast.r, variable, depth + 1);
  if (!a || !b) return null;
  const zero = fraction(0n);
  const add = (x, y) => fraction(x.n*y.d + y.n*x.d, x.d*y.d);
  const mul = (x, y) => fraction(x.n*y.n, x.d*y.d);
  const product = (x, y) => {
    if (x.length + y.length > 18) return null;
    const out = Array(x.length + y.length - 1).fill(zero);
    x.forEach((v, i) => y.forEach((w, j) => { out[i+j] = add(out[i+j], mul(v, w)); }));
    return out;
  };
  if (ast.op === '+' || ast.op === '-') return Array.from({length: Math.max(a.length,b.length)}, (_,i) => add(a[i] ?? zero, ast.op === '+' ? b[i] ?? zero : fraction(-(b[i] ?? zero).n, (b[i] ?? zero).d)));
  if (ast.op === '*') return product(a,b);
  if (ast.op === '/' && b.length === 1 && b[0].n !== 0n) return a.map(x => fraction(x.n*b[0].d, x.d*b[0].n));
  if (ast.op === '^' && b.length === 1 && b[0].d === 1n && b[0].n > 0n && b[0].n <= 12n) {
    let out = [fraction(1n)];
    for (let j = 0n; j < b[0].n; j++) { out = product(out,a); if (!out) return null; }
    return out;
  }
  return null;
}
const derivativePoly = p => p.length === 1 ? [fraction(0n)] : p.slice(1).map((c,i) => fraction(c.n*BigInt(i+1), c.d));
const equalPoly = (a,b) => Array.from({length:Math.max(a.length,b.length)}, (_,i)=>sameFraction(a[i]??fraction(0n),b[i]??fraction(0n))).every(Boolean);
const holdProof = Object.freeze({ unknown: true, proofBlocked: true });

/** equal | unequal | unknown for two parsed sides, under the page's known letter values. */
function comparePair(p, q, env, decisive = true, context = {}) {
  const letters = [...new Set([...p.vars, ...q.vars])];
  const rounding = p.decimal || q.decimal;
  try {
    if (!letters.length) {
      const exact=exactPair(p,q,context);
      if(exact)return exact;
      const comparison=closedCompare(p.ast,q.ast);
      if(comparison===0)return {r:'equal'};
      if(comparison!==null && !rounding)return {r:'unequal',exactMismatch:true};
    } else if (letters.length===1 && p.vars.length===q.vars.length && p.vars.every(v=>q.vars.includes(v))) {
      const a=polynomial(p.ast,letters[0]),b=polynomial(q.ast,letters[0]);
      if(a&&b){
        if(equalPoly(a,b))return {r:'equal'};
        if(decisive)return {r:'unequal',exactMismatch:true};
        return {r:'unknown',equation:true};
      }
    } else if (letters.every(v=>Object.hasOwn(env,v))) {
      const comparison=closedCompare(p.ast,q.ast,env);
      if(comparison===0){
        const value=scalar(p.ast,env);
        return {r:'equal',exactText:value?String(value.n)+(value.d===1n?'':'/'+String(value.d)):null,substituted:letters.map(v=>v+' = '+String(env[v].n)+(env[v].d===1n?'':'/'+String(env[v].d))).join(', ')};
      }
      if(comparison!==null&&!rounding)return {r:'unequal',exactMismatch:true};
    }
  } catch { return {r:'unknown'}; }
  // Numerical evaluations may conservatively veto a proposed tick when a
  // large discrepancy exists. They NEVER certify a positive proof.
  const same=p.vars.length===q.vars.length&&p.vars.every(v=>q.vars.includes(v));
  const different=(a,b)=>a!==null&&b!==null&&!close(a,b)&&!(rounding&&Math.abs(a-b)<=0.006*Math.max(1,Math.abs(a),Math.abs(b)));
  if(!letters.length){
    const a=valueAt(p,{}),b=valueAt(q,{});
    return different(a,b)?{r:'unequal',a,b}:{r:'unknown'};
  }
  if(letters.every(v=>Object.hasOwn(env,v))){
    const approx=Object.fromEntries(letters.map(v=>[v,Number(env[v].n)/Number(env[v].d)]));
    const a=valueAt(p,approx),b=valueAt(q,approx);
    return different(a,b)?{r:'unequal',a,b}:{r:'unknown'};
  }
  if(same&&decisive)for(const x of POINTS){
    const e=Object.fromEntries(letters.map((v,k)=>[v,x+0.37*k]));
    const a=valueAt(p,e),b=valueAt(q,e);
    if(different(a,b))return {r:'unequal',a,b,e};
  }
  return {r:'unknown'};
}

// Exact bindings are parsed from their original decimal token, never from
// the rounded binary64 value used by the legacy advisory checks.
function exactBindings(text){
  const t=tidy(text).replace(/^(?:at|when|for|put|let|sub(?:stitute|stituting)?|with|if|suppose|given|take)\s*,?\s*/i,'').replace(/[:;,.]\s*$/,'').trim();
  const out={};
  for(const piece of t.split(/\s*(?:,|;|\band\b)\s*/i)){
    const m=/^([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(piece.trim());
    if(!m)return {};
    let r=null;try{const e=exprOf(m[2]);r=e&&scalar(e.ast);}catch{return {};}
    if(!r)return {};
    if(Object.hasOwn(out,m[1])&&!sameFraction(out[m[1]],r))return {};
    out[m[1]]=r;
  }
  return out;
}
function activeBindings(prompt,above){
  const env={}, conflict=new Set();
  const set=(k,r)=>{if(env[k]&&!sameFraction(env[k],r))conflict.add(k);env[k]=r;};
  const plain=String(prompt??'').replace(/\\\(|\\\)|\$/g,' ').replace(/[−–—]/g,'-');
  for(const m of plain.matchAll(/\b(?:given|where|when|at|with|let|suppose|assume|take)\s+(?:the\s+point\s+where\s+)?([a-z])\s*=\s*(-?\d+(?:\.\d+)?)(?![\d.]|\s*[a-z(*/^+-])/gi)){
    const r=exactBindings(m[1]+'='+m[2])[m[1]];
    if(r)set(m[1],r);
  }
  const names=new Set(Object.keys(env));
  for(const l of above)for(const k of Object.keys(exactBindings(scopedText(tidy(l)))))names.add(k);
  for(const l of above){
    if(scopeBoundary(l)){names.forEach(k=>conflict.add(k));continue;}
    const t=scopedText(tidy(l));
    const bindings=exactBindings(t);
    for(const k of names)if(writesName(t,k)&&!Object.hasOwn(bindings,k))conflict.add(k);
    for(const [k,r] of Object.entries(bindings))set(k,r);
  }
  for(const k of conflict)delete env[k];
  return {env,conflict};
}
function exactEnvironment(prompt,above){return activeBindings(prompt,above).env;}

/** The sides of a line of "=" joined expressions, or null when the line is anything else (a relation, a list, words). */
function sidesOf(text) {
  const t = tidy(text);
  if (!t || /[<>≤≥≠≈]|!=|=>|⇒|->|→/.test(t) || /[,;:]/.test(t) || /\b(?:or|and)\b/i.test(t)) return null;
  const parts = t.split('=').map(s => s.trim());
  if (parts.length < 2) return null;
  const leading = parts[0] === '';
  const sides = leading ? parts.slice(1) : parts;
  if (sides.some(s => !s)) return null;
  return { leading, sides };
}

const LABEL = /^(?:d[a-z]?\/d[a-z]|d\^?2?[a-z]\/d[a-z]\^?2?|[a-z]['′]{1,2}(?:\(\s*[a-z]\s*\))?|[a-z]\(\s*[a-z]\s*\)|gradient|slope|ans(?:wer)?|area|volume|length|value|total|sum|distance|speed|velocity|rate)$/i;

const isLabelSide = side => LABEL.test(tidy(side)) || (!exprOf(side) && /^[A-Za-z]{3,}$/.test(tidy(side)) && !FN.has(tidy(side).toLowerCase()));

const labelKey = side => tidy(side).toLowerCase().replace(/\s+/g, '');

/**
 * The last side of the nearest line above that is a plain chain of expressions, or null.
 * A line that opens with a LABEL (dy/dx, y', Gradient) continues only a chain that opened with the same label: dy/dx is the derivative of y, so
 * "dy/dx = 12x^2" under "y = 4x^3" is not a continuation of it (this was a wrong refutation of a true line, found by the evaluation).
 * A line that begins with "=" continues whatever chain is nearest above.
 */
function lastSideAbove(above, label = null) {
  let nearest = null;
  for (let i = above.length - 1; i >= 0; i--) {
    if(scopeBoundary(above[i]))return label===null?nearest:null;
    let s = sidesOf(above[i]);
    if (!s) {
      // a line that is a bare expression "(x + 3)(x - 2)" is the head of a chain a following "= ..." continues
      const bare = bareExpression(above[i]);
      if (!bare) continue;
      if (label !== null) return null;
      return nearest || { expr: bare, text: tidy(above[i]) };
    }
    let sides = s.sides;
    let head = null;
    if (!s.leading && sides.length >= 2 && isLabelSide(sides[0])) { head = labelKey(sides[0]); sides = sides.slice(1); }
    const parsed = sides.map(exprOf);
    if (parsed.some(e => !e)) {
      if (!nearest) return null;                            // the nearest chain line cannot be read: say nothing rather than reach past it
      if (s.leading) continue;                              // an unreadable continuation inside a chain whose last side is already known
      return label === null || head === label ? nearest : null;   // an unreadable head: the chain it opened is the one already found
    }
    if (!nearest) nearest = { expr: parsed[parsed.length - 1], text: tidy(sides[sides.length - 1]) };
    if (s.leading) continue;                                // a continuation: its chain opened higher up
    if (label === null) return nearest;                     // an unlabelled "=" line continues the nearest chain
    return head === label ? nearest : null;                 // a labelled line continues only a chain with the same label
  }
  return label === null ? nearest : null;
}


/** A line that is one expression and nothing else ("(x + 3)(x - 2)", "3x^2 + 5"), with an operator or a bracket in it, or null. */
function bareExpression(text) {
  const t = tidy(text);
  if (!t || /[=<>≤≥≠≈,;:]|!=|\b(?:or|and)\b/i.test(t) || !/[+\-*/^()]/.test(t.replace(/^-/, ''))) return null;
  return exprOf(t);
}

// ── solution lines, antiderivative lines and conclusion lines against what the page and the question already fix ─────────────────────
const CONCLUDE = /^\s*(?:∴|so|hence|then|therefore|thus)\b/i;
const closedValue = text => { const e = exprOf(text); return e && e.vars.length === 0 ? valueAt(e, {}) : null; };
const ASSIGN_PREFIX = /^(?:at|when|for|let|put|sub(?:stitute|stituting)?|with|if|suppose|given|take|where)\b/i;

/** "x = 2 or x = 4", "x = 3", "Therefore 3": the values the line states for one letter, or null when it is anything else. */
function statedSolutions(text) {
  const raw = tidy(text);
  if (!raw || /[<>≤≥≠≈]|!=|[:]\s*$|^\s*=/.test(raw) || ASSIGN_PREFIX.test(raw)) return null;
  const pieces = raw.split(/\s*(?:,|;|\bor\b|\band\b)\s*/i).map(x => x.trim()).filter(Boolean);
  if (!pieces.length || pieces.length > 6) return null;
  let letter = null; const values = [];
  for (const piece of pieces) {
    const m = /^([A-Za-z])\s*=\s*(.+)$/.exec(piece);
    if (m) {
      if (/=/.test(m[2]) || (letter && letter !== m[1])) return null;
      const v = closedValue(m[2]);
      if (v === null) return null;
      letter = m[1]; values.push({ v, source:m[2], decimal: /\d\.\d/.test(m[2]) });
    } else {
      const v = closedValue(piece);
      if (v === null || (!letter && !(CONCLUDE.test(String(text)) || pieces.length === 1))) return null;
      values.push({ v, source:piece, decimal: /\d\.\d/.test(piece), bare: true });
    }
  }
  return values.length ? { letter, values } : null;
}

/** The equation in one letter a line states ("x^2 - 5x + 6 = 0"), or null. A label, a chain, a lone assignment ("x = 2") is not one. */
function equationOf(text) {
  const s = sidesOf(text);
  if (!s || s.leading || s.sides.length !== 2 || isLabelSide(s.sides[0])) return null;
  const l = exprOf(s.sides[0]), r = exprOf(s.sides[1]);
  if (!l || !r) return null;
  const vars = [...new Set([...l.vars, ...r.vars])];
  if (vars.length !== 1) return null;
  if (/^[A-Za-z]$/.test(tidy(s.sides[0])) && r.vars.length === 0) return null;
  return { l, r, v: vars[0], text: tidy(text) };
}

/** The equation the question asks to solve ("Solve x^2 - 5x + 6 = 0."), or null. */
function promptEquation(prompt) {
  const t=String(prompt??'').trim();
  const m=/^(?:solve|find the (?:roots?|solutions?|zeros?) of)\s+(\$[^$]+\$|[^.!?]+?)\s*[.?]?\s*$/i.exec(t);
  if(!m)return null;
  const plain=proofText(m[1]);return plain?equationOf(plain):null;
}

const TRANSCENDENTAL = /\b(?:sin|cos|tan|sec|csc|cot|ln|log|exp|arcsin|arccos|arctan|sqrt)\b|\be\^/i;
const satisfies = (eq, x, decimal, source) => {
  try { if(hasTrig(eq.text))return null;const e=exprOf(source),r=e&&scalar(e.ast); if(r){const c=closedCompare(eq.l.ast,eq.r.ast,{[eq.v]:r});if(c===0)return true;if(c!==null&&!decimal)return false;} } catch { /* no proof */ }
  if (hasTrig(eq.text))return null;
  if (TRANSCENDENTAL.test(eq.text)) decimal = true;       // the roots are irrational: a value written to fewer places is not judged
  const a = valueAt(eq.l, { [eq.v]: x }), b = valueAt(eq.r, { [eq.v]: x });
  if (a === null || b === null) return null;
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  const gap = Math.abs(a - b);
  if (gap <= 1e-7 * scale) return null;
  if (decimal && gap <= 0.05 * scale) return null;      // a rounded root is not judged
  return false;
};

/** A solution line against the equation in force (the nearest equation above) and the question's equation: every stated value must satisfy both. */
function solutionCheck(text, { above, prompt }) {
  const sol = statedSolutions(text);
  if (!sol) return null;
  const eqs = [];
  const bareOnly = sol.values.every(x => x.bare);
  for (let i = above.length - 1; i >= 0; i--) {
    if(scopeBoundary(above[i]))break;
    if (bareOnly && i !== above.length - 1) break;     // a bare value is judged only against the equation on the line directly above
    if (!/=/.test(above[i])) continue;
    const e = equationOf(above[i]);
    if (e) eqs.push(e);
    else if (!bindingsOf(above[i]) || !Object.keys(bindingsOf(above[i])).length) { /* a chain line is not an equation to solve: look no further for one */ if (!statedSolutions(above[i])) break; }
    if (eqs.length) break;
  }
  const pe = bareOnly ? null : promptEquation(prompt);
  if (pe) eqs.push(pe);
  if (!eqs.length) return null;
  let all = true;
  for (const eq of eqs) {
    if (sol.letter && sol.letter !== eq.v) { all = false; continue; }
    for (const { v, decimal, source } of sol.values) {
      const r = satisfies(eq, v, decimal, source);
      if (r === false) return { refuted: { why: `${sol.letter ?? eq.v} = ${numberText(v)} does not satisfy the equation ${eq === pe ? 'the question gives' : 'above'}` } };
      if (r === null) all = false;
    }
  }
  return all ? { proved: { kind: 'satisfies-equation', short: 'Satisfies the equation above', sentence: sol.values.length === 1 ? 'This value satisfies the equation above.' : 'These values satisfy the equation above.' } } : null;      // never worded as complete: other solutions may exist

}

/** "Therefore 6" (or a bare value) against the value the line directly above ends on. */
function conclusionCheck(text, { above }) {
  if (!above.length) return null;
  const raw = tidy(text);
  let v = closedValue(raw);
  const assign = /^[A-Za-z][A-Za-z ]{0,12}\s*=\s*([^=]+)$/.exec(raw);
  if (v === null && assign && !LABEL.test(raw.split('=')[0].trim()) ) v = null;
  if (v === null && assign) v = closedValue(assign[1]);
  if (v === null || !(CONCLUDE.test(String(text)) || closedValue(raw) !== null)) return null;
  const prevLine = above[above.length - 1];
  const prev = sidesOf(prevLine);
  let pv = null;
  if (prev) { const e = exprOf(prev.sides[prev.sides.length - 1]); pv = e && e.vars.length === 0 ? valueAt(e, {}) : null; }
  else pv = closedValue(tidy(prevLine));
  if (pv === null) return null;
  if (close(v, pv)) return null;
  if (/\d\.\d/.test(raw) && Math.abs(v - pv) <= 0.006 * Math.max(1, Math.abs(pv))) return null;
  return { refuted: { why: 'the conclusion differs from the value the line above ends on' } };
}

const INTEGRAL = /(?:∫|\bint\b|\bintegral of\b|\bintegrate\b|\\int\b)\s*(?![_^])(.+?)\s*(?:\\[,;! ]\s*)?d([a-z])\b/i;
function safeIntegralText(text) {
  return tidy(String(text??'').replace(/\$+/g,' ').replace(/\\(?:displaystyle|textstyle)\b/g,'').replace(/\\[,;! ]/g,' '));
}
function integrandIn(text) {
  const t=safeIntegralText(text);
  if (/(?:∫|\bint\b|\\int\b)\s*[_^]|\bfrom\b|\bbetween\b|\blimits?\b/i.test(t)) return null;
  const m=INTEGRAL.exec(t);
  if(!m)return null;
  const body=m[1].trim(), plain=/\\|[{}]/.test(body)?texToPlain(body):body;
  if(!plain||readingIsAmbiguous(plain))return null;
  const f=exprOf(plain);
  if(!f||f.vars.length>1||(f.vars.length===1&&f.vars[0]!==m[2])||m[2]==='e')return null;
  return {f,v:m[2],before:t.slice(0,m.index),after:t.slice(m.index+m[0].length)};
}
function integralGoal(prompt){
  const t=safeIntegralText(prompt);
  // Only a single, explicit, whole indefinite-integration request, with an
  // optional generated-bank permission to omit C. Never a definite integral,
  // an example in a question about something else, or a multi-part task.
  const src=integrandIn(t);
  if(!src||!/^(?:find\s*(?:the\s*(?:indefinite\s*)?)?|evaluate\s*|calculate\s*)?$/i.test(src.before.trim()))return null;
  if(!/^(?:\s*\.?\s*(?:\(\s*You may omit the\s*\+C\s*\.?\s*\))?)?$/i.test(src.after.trim()))return null;
  if((t.match(/∫|\\int\b|\bint\b|\bintegrate\b|\bintegral of\b/gi)||[]).length!==1)return null;
  return src;
}
function exactAffineSubstitution(above,goal,src,target,anchor){
  if(src.v===goal.v||src.v==='e'||goal.v==='e')return false;
  let def=null,diff=null;
  for(const text of above){
    if(scopeBoundary(text))return false;
    const t=scopedText(tidy(text));
    const m=new RegExp('^'+src.v+'\\s*=\\s*([^=]+)$').exec(t);
    if(m){ if(def)return false;const e=exprOf(m[1]);def=e&&polynomial(e.ast,goal.v);if(!def||def.length!==2||!def[1].n)return false; }
    else if(writesName(t,src.v))return false;
    const d=new RegExp('^d'+src.v+'\\s*\\/\\s*d'+goal.v+'\\s*=\\s*(.+)$').exec(t);
    const dd=new RegExp('^d'+src.v+'\\s*=\\s*(.+?)\\s*d'+goal.v+'$').exec(t);
    if(d||dd){if(diff||!def)return false;const e=exprOf((d||dd)[1]);diff=e&&scalar(e.ast);if(!diff||!sameFraction(diff,def[1]))return false;}
    else if(writesDifferential(t,src.v))return false;
  }
  if(!def||!diff)return false;
  // Compose the polynomial in u with the exact affine change u=a*x+b.
  // For all real x, a!=0 gives a bijective differentiable substitution.
  // Verify target(u(x))*du/dx == the original integrand coefficient-wise.
  const z=fraction(0n),o=fraction(1n);
  let total=[z],power=[o];
  for(let i=0;i<target.length;i++){
    const term=power.map(c=>rMul(c,target[i]));
    total=Array.from({length:Math.max(total.length,term.length)},(_,k)=>rAdd(total[k]??z,term[k]??z));
    if(i+1<target.length){
      const next=Array(power.length+1).fill(z);
      for(let j=0;j<power.length;j++){next[j]=rAdd(next[j],rMul(power[j],def[0]));next[j+1]=rAdd(next[j+1],rMul(power[j],def[1]));}
      power=next;
    }
  }
  return equalPoly(total.map(c=>rMul(c,diff)),anchor);
}
const antiderivativeOf = side => { const g = tidy(side).replace(/\s*[+-]\s*[CcKk]\s*$/, ''); const e = exprOf(g); return e && e.vars.length <= 1 ? e : null; };

/** A line that states an antiderivative ("= 3x^3 + C", "∫ 6x^2 dx = 3x^3 + C", "3x^3 + C"): differentiated and compared with the integrand written above or given by the question. */
function integralCheck(text, { above, prompt }) {
  const raw = tidy(text);
  let claims = [], src = null;
  const own = integrandIn(raw);
  const s = sidesOf(text);
  if (own) {
    if (!s || s.leading || s.sides.length < 2 || own.before.trim() || !own.after.trim().startsWith('=')) return null;
    claims = s.sides.slice(1); src = own;
  } else {
    const leadingEq = s && s.leading && s.sides.length >= 1;
    const bareC = !s && /[+-]\s*[CcKk]$/.test(raw) && /[a-z]/.test(raw);
    if (!leadingEq && !bareC) return null;
    claims = leadingEq ? s.sides : [raw];
    for (let i = above.length - 1; i >= 0 && !src; i--) {
      if (!/(?:∫|\bint\b|\bintegral of\b|\bintegrate\b)/i.test(safeIntegralText(above[i]))) continue;
      const w = integrandIn(above[i]);
      if (!w || w.before.trim() || (w.after.trim() && !w.after.trim().startsWith('='))) return holdProof;
      src = w;
    }
    if (!src) src = integrandIn(prompt);
  }
  if (!src) return null;
  if (readingIsAmbiguous(claims.join(' = '))) return holdProof;
  try {
    const target = polynomial(src.f.ast, src.v);
    const goal = integralGoal(prompt);
    const anchor = goal && polynomial(goal.f.ast,goal.v);
    if(!target||!anchor)return holdProof;
    const substituted=src.v!==goal.v;
    if(substituted ? !exactAffineSubstitution(above,goal,src,target,anchor) : !equalPoly(target,anchor)) return holdProof;


    // Each RHS must be an antiderivative. Equality links between explicitly
    // written antiderivatives also need identical polynomial and constant.
    let previous = null, previousC = null;
    for (const side of claims) {
      const g = antiderivativeOf(side);
      const p = g && polynomial(g.ast, src.v);
      if (!p) return holdProof;
      if (!equalPoly(derivativePoly(p), target)) return { refuted: { why: side + ' does not differentiate back to the integrand' } };
      const c = /\s*([+-])\s*([CcKk])\s*$/.exec(tidy(side));
      const constant = c ? c[1]+c[2] : '';
      if (previous && (!equalPoly(previous,p) || previousC !== constant)) return holdProof;
      previous=p; previousC=constant;
    }
    if (s?.leading && above.length) {
      const last = above[above.length-1], lastIntegral = integrandIn(last), lastChain = sidesOf(last);
      if (!(lastIntegral && !lastIntegral.after.trim() && !lastIntegral.before.trim())) {
        const tail = lastChain ? lastChain.sides[lastChain.sides.length-1] : last;
        const prev = antiderivativeOf(tail), pp = prev && polynomial(prev.ast,src.v);
        const c = /\s*([+-])\s*([CcKk])\s*$/.exec(tidy(tail));
        if (!pp || !equalPoly(pp,previous) || (c ? c[1]+c[2] : '') !== previousC) return holdProof;
      }
    }
    return { proved: { kind: 'antiderivative', short: 'Differentiates back', sentence: substituted ? 'Each expression differentiates back to the integrand after the verified affine substitution.' : 'Each expression differentiates back to the integrand of the question.' } };
  } catch { return holdProof; }
}


// ── closed numeric relations, linear inequality steps, exact trig values ─────────────────────────────────────────────────────────
// PRINCIPLE: when both sides of a relation are closed numeric expressions the engine can evaluate, the ENGINE decides: a false link vetoes any AI tick, a true chain is
// the engine's own tick. Words, units and letters make an operand "not closed" and nothing is said about it.
const factorialOf = n => { if (!Number.isInteger(n) || n < 0 || n > 20) return null; let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i; return r; };
const nCr = (n, r) => { if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n > 60) return null; let x = 1n; for (let i = 1n; i <= BigInt(r); i++) x = x * (BigInt(n-r)+i) / i; return x; };
const nPr = (n, r) => { if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n > 20) return null; let x = 1n; for (let i = 0n; i < BigInt(r); i++) x *= BigInt(n)-i; return x; };
const TRIG = '(?:sin|cos|tan|sec|csc|cosec|cot)';

/** log_b(arg) / log_b arg with a number base: the argument is a number with an optional ^ and a balanced bracket or number; rewritten as (ln(arg)/ln(b)). */
function rewriteLogs(t) {
  const re = /\blog\s*_\s*\(?(\d+(?:\.\d+)?)\)?\s*/gi;
  let out = '', last = 0, m;
  while ((m = re.exec(t))) {
    let i = re.lastIndex;
    const start = i;
    const take = () => {                                  // one operand: a number, or a balanced (...)
      if (t[i] === '(') { let d = 0; for (; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && --d === 0) { i++; return true; } } return false; }
      const n = /^-?\d+(?:\.\d+)?/.exec(t.slice(i)); if (!n) return false; i += n[0].length; return true;
    };
    if (!take()) return null;
    if (/^\s*\^/.test(t.slice(i))) { i += t.slice(i).indexOf('^') + 1; while (t[i] === ' ') i++; if (!take()) return null; }
    out += t.slice(last, m.index) + `(ln(${t.slice(start, i)})/ln(${m[1]}))`;
    last = i; re.lastIndex = i;
  }
  return out + t.slice(last);
}

/** Rewrite the closed-form notations the engine's parser does not read ("60°", "sin π/6", "5!", "C(5,2)", "|-3|", "20% of 50", "log_2 8", "√8") into plain arithmetic, or null. */
function closedForm(text, mode = 'rad') {
  let t = proofText(text);
  if (!t || t.length > 90) return null;
  t = t.replace(/π/g, 'pi').replace(/√\s*\(?(\d+(?:\.\d+)?)\)?/g, 'sqrt($1)').replace(/\\?\bcosec\b/g, 'csc');
  t = t.replace(/(-?\d+(?:\.\d+)?)\s*°/g, '(($1)*pi/180)');
  if (mode === 'deg') t = t.replace(new RegExp(`\\b(${TRIG})\\s*\\(?\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\)?(?![\\d.*/]|\\s*\\*)`, 'g'), '$1((($2))*pi/180)');
  t = t.replace(new RegExp(`\\b(${TRIG})\\s+(-?\\d+(?:\\.\\d+)?|\\(\\([^()]*\\)\\*pi/180\\)|pi(?:\\s*/\\s*\\d+)?)`, 'g'), '$1($2)');
  let bad = false;
  t = t.replace(/(\d+)\s*!/g, (m, n) => { const f = factorialOf(Number(n)); if (f === null) bad = true; return `(${f})`; });
  t = t.replace(/\^\(?(\d+)\)?\s*C\s*_?\(?(\d+)\)?|\bC\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)|\b(\d+)\s*C\s*(\d+)\b/g, (m, a, b, c, d, e, f) => { const v = nCr(Number(a ?? c ?? e), Number(b ?? d ?? f)); if (v === null) bad = true; return String(v); });
  t = t.replace(/\^\(?(\d+)\)?\s*P\s*_?\(?(\d+)\)?|\bP\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)|\b(\d+)\s*P\s*(\d+)\b/g, (m, a, b, c, d, e, f) => { const v = nPr(Number(a ?? c ?? e), Number(b ?? d ?? f)); if (v === null) bad = true; return String(v); });
  if ((t.match(/\|/g) || []).length % 2 || /\|\s*_|_\s*\|/.test(t)) return null;      // an evaluation bar (g|_x=1) is not an absolute value
  if (/\b(?:ln|log|exp|sqrt)\s+[A-Za-z\d]/i.test(t)) return null;                      // "ln e^(11)": the argument is ambiguous
  t = t.replace(/\|\s*([^|]+?)\s*\|/g, 'abs($1)');
  t = t.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/gi, '(($1)/100*($2))').replace(/(\d+(?:\.\d+)?)\s*%/g, '(($1)/100)');
  t = rewriteLogs(t);
  if (t === null) return null;
  if (bad || /[A-Za-z]{2,}/.test(t.replace(/\b(?:sin|cos|tan|sec|csc|cot|ln|log|sqrt|exp|abs|pi|arcsin|arccos|arctan)\b/g, ''))) return null;
  return t;
}
/** { v, decimal } for a closed numeric operand, or null. */
function closedOperand(text, mode = 'rad') {
  const t = closedForm(text, mode);
  if (!t) return null;
  const e = exprOf(t);
  if (!e || e.vars.length) return null;
  const v = valueAt(e, {});
  let exact = null; try { exact = scalar(e.ast); } catch { return { limited: true }; }
  return v === null && !exact ? null : { v, exact, ast:e.ast, text: e.text, decimal: /\d\.\d/.test(String(text)) };
}
const RELS = /(<=|>=|!=|≠|≤|≥|=|<|>)/;
const holds = (rel, a, b, decimal) => {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  const near = Math.abs(a - b) <= 1e-9 * scale;
  const roughly = decimal && Math.abs(a - b) <= 0.006 * scale;
  switch (rel) {
    case '=': return near ? true : roughly ? null : false;
    case '≠': case '!=': return near ? false : roughly ? null : true;
    case '<': return a < b ? (roughly ? null : true) : roughly ? null : false;
    case '>': return a > b ? (roughly ? null : true) : roughly ? null : false;
    case '≤': case '<=': return a <= b + 1e-9 * scale ? true : roughly ? null : false;
    case '≥': case '>=': return a >= b - 1e-9 * scale ? true : roughly ? null : false;
    default: return null;
  }
};


// A name given a computed value on the page ("q = 3 + 5") holds it for the lines below. A bare number ("x = 2": a case, a root), a list, a redefinition cue, a subscript and a
// function value ("f(2)") never bind, and the most recent line that writes the name decides.
const REDEFINING = /^\s*(?:let|now|suppose|if|when|put|set|take|for|at|part|new|next|\(?[a-z]\)[.:]?)\b/i;
const NAME_TEXT = '[A-Za-z](?:_\\(?\\{?\\d+\\}?\\)?|\\d+)?';
const NAME = new RegExp(`^${NAME_TEXT}$`);
/** x_1, x_{1} and x_(1) are one name; x1 is its own name (never merged with x_1); x_1 and x_2 stay distinct. */
const nameKey = n => String(n).replace(/\s+/g, '').replace(/^([A-Za-z])_\(?\{?(\d+)\}?\)?$/, '$1_$2');
const placesOf = v => { for (let k = 0; k <= 12; k++) if (Math.abs(v - Math.round(v * 10 ** k) / 10 ** k) < 1e-9) return k; return Infinity; };
const roundHalfUp = (v, k) => Math.floor(v * 10 ** k + 0.5 + 1e-9) / 10 ** k;
function boundNames(above) {
  const bound = new Map(), decided = new Set();
  for (let i = above.length - 1; i >= 0; i--) {
    const raw = proofText(above[i]);
    if(!raw)continue;
    if(scopeBoundary(above[i]))break;
    const m = new RegExp(`^(${NAME_TEXT})\\s*=`).exec(raw);
    if (!m) continue;
    m[1] = nameKey(m[1]);
    if (decided.has(m[1])||above.slice(i+1).some(t=>writesName(t,m[1]))) continue;
    decided.add(m[1]);
    if (/[<>≤≥≠]|\b(?:or|and)\b|[,;:]/i.test(raw) || REDEFINING.test(String(above[i]))) continue;
    const sides = raw.split('=').map(x => x.trim());
    if (sides.length < 2 || sides.slice(1).some(x => !x)) continue;
    const vals = sides.slice(1).map(x => closedOperand(x));
    if (vals.some(v => !v?.exact) || vals.some(v => !sameFraction(v.exact,vals[0].exact))) continue;
    if (/^-?\d+(?:\.\d+)?$/.test(sides[1]) && sides.length === 2) continue;       // "x = 2": a case or a root, not a computed value
    // only an exact computation binds: whole numbers and fractions and terminating decimals combined with + - * / ^ and brackets; a function, a percentage, "≈" or "d.p." may be written rounded
    if (!/[-+*/^()]/.test(sides[1]) || !/^[\d\s.+\-*/()^]+$/.test(sides[1]) || /≈|d\.?p\.?|decimal place|significant|sig\.? ?fig|round/i.test(raw) || !Number.isFinite(vals[0].v)) continue;
    bound.set(m[1], vals[0]);
  }
  return bound;
}

/** Every link of "a rel b rel c" between two closed numeric operands: false vetoes, an all-true closed chain is the engine's tick. */
function relationCheck(text, { prompt, above = [], angleContract = null }) {
  const raw = proofText(text);
  if(!raw)return null;
  if (/\|\s*_|_\s*[{(]?\s*[a-z]\s*=/i.test(raw)) return null;        // an evaluation bar or a subscripted condition holds an "=" of its own
  if (!raw || /=>|⇒|→|->|\b(?:or|and)\b/i.test(raw) || /[,;:]/.test(raw.replace(/\([^()]*\)/g, ''))) return null;
  const parts = raw.split(RELS).map(x => x.trim());
  if (parts.length < 3) return null;
  const operands = [], rels = [];
  for (let i = 0; i < parts.length; i += 2) operands.push(parts[i]);
  for (let i = 1; i < parts.length; i += 2) rels.push(parts[i]);
  if (operands[0] === '') { operands.shift(); rels.shift(); }          // a leading "= ..." continues the line above: its own links are judged here
  if (operands.some(o => !o) || !rels.length) return null;
  let anyClosed = false, allClosed = true, allTrue = true, viaBinding = false;
  const bound = boundNames(above);
  const operandValue = (text, mode) => {
    const c = closedOperand(text, /°/.test(text)?'rad':mode);
    if (c) return c;
    const name = tidy(text);
    if (NAME.test(name) && bound.has(nameKey(name)) && !REDEFINING.test(raw)) { viaBinding = true; return { ...bound.get(nameKey(name)), decimal: false, bound: true }; }
    return null;
  };
  // A bound name written later as a decimal with FEWER places than its exact value needs is tolerated only when it is the exact value correctly ROUNDED to that many places
  // (half up; truncation is not accepted: "to 2 d.p." means rounded). Anything else is compared exactly: 2.6 after 2.5 is a mismatch.
  const roundedOk = (a, b, rel, textA, textB) => {
    if (rel !== '=') return false;
    const [nameSide, lit, litText] = a.bound ? [a, b, textB] : b.bound ? [b, a, textA] : [null, null, null];
    if (!nameSide || !/^-?\d+\.\d+$/.test(tidy(litText))) return false;
    const k = (tidy(litText).split('.')[1] || '').length;
    return k < placesOf(nameSide.v) && Math.abs(lit.v - roundHalfUp(nameSide.v, k)) < 1e-9;
  };
  for (let i = 0; i < rels.length; i++) {
    const trigLink=hasTrig(operands[i]+' '+operands[i+1]);
    const angle=angleContract??angleMode(prompt,above,raw);
    if(trigLink&&(['deg','open','explicit-degree'].includes(angle)||operands[i].includes('°')||operands[i+1].includes('°'))){
      // A compound formula with unmarked numeric trig arguments must not
      // be partially rewritten. This tranche supports only simple calls.
      const calls=[operands[i],operands[i+1]].filter(hasTrig);
      const literal=/^\s*(?:sin|cos|tan|sec|csc|cosec|cot)\s*(?:\(\s*-?\d+(?:\.\d+)?\s*°?\s*\)|-?\d+(?:\.\d+)?\s*°?)\s*$/i;
      if(calls.some(t=>!literal.test(t)))return holdProof;
      if(angle==='explicit-degree'&&calls.some(t=>!t.includes('°')))return holdProof;
    }
    if(trigLink&&(angle==='conflict'||angle==='deg'&&/[π]|\bpi\b|\\pi\b/.test(operands[i]+' '+operands[i+1])))return holdProof;
    const modes = trigLink ? angle==='deg'?['deg']:angle==='rad'||angle==='explicit-degree'?['rad']:['rad','deg'] : ['rad'];
    const outcomes = [];
    for (const mode of modes) {
      const a = operandValue(operands[i], mode), b = operandValue(operands[i + 1], mode);
      if (!a || !b) { outcomes.push('open'); continue; }
      let h;
      if (a.limited || b.limited) h = null;
      else if (roundedOk(a,b,rels[i],operands[i],operands[i+1])) h=null;
      else if (a.exact && b.exact) {
        const cmp = exactCompare(a.exact,b.exact);
        const rel = rels[i];
        if (rel === '=' && cmp !== 0) {
          const pair = exactPair(exprOf(a.text),exprOf(b.text),{prompt,above});
          h = pair?.r === 'unknown' ? null : false;
        } else h = rel === '=' ? cmp === 0 : rel === '!=' || rel === '≠' ? cmp !== 0 : rel === '<' ? cmp < 0 : rel === '>' ? cmp > 0 : rel === '<=' || rel === '≤' ? cmp <= 0 : cmp >= 0;
      } else {
        const c=closedCompare(a.ast,b.ast);
        const rel=rels[i];
        if(c===0) h=rel==='='||rel==='≤'||rel==='<='||rel==='≥'||rel==='>=';
        else if(c!==null && !(a.decimal||b.decimal))h=rel==='='?false:rel==='!='||rel==='≠'?true:c==='different'?null:rel==='<'||rel==='≤'||rel==='<='?c<0:c>0;
        else {const tentative=holds(rel,a.v,b.v,(a.bound||b.bound)?false:a.decimal||b.decimal);h=tentative===false?false:null;}
      }
      outcomes.push(h === true ? 'true' : h === false ? 'false' : 'unsure');
    }
    if (outcomes.includes('open')) { allClosed = false; continue; }
    anyClosed = true;
    if (outcomes.every(o => o === 'false')) return { refuted: { why: `${operands[i]} ${rels[i]} ${operands[i + 1]} is false` } };   // false in every angle mode the question leaves open
    if (!outcomes.every(o => o === 'true')) allTrue = false;
  }
  if (anyClosed && allClosed && allTrue && !viaBinding) return { proved: { kind: 'closed-relation', short: 'Correct arithmetic', sentence: 'The arithmetic on this line is correct.' } };
  return null;
}

const FLIP = { '<': '>', '>': '<', '≤': '≥', '≥': '≤' };
/** { v, rel, c }: a single-variable linear inequality solved as "v rel c", or null. */
function inequalityOf(text) {
  const plain=proofText(text);
  if(!plain)return null;
  const t = plain.replace(/<=/g, '≤').replace(/>=/g, '≥');
  if (!t || /[,;:=≠]|\b(?:or|and)\b/i.test(t) || /=>|⇒|→|->/.test(t)) return null;
  const m = /^([^<>≤≥]+)([<>≤≥])([^<>≤≥]+)$/.exec(t);
  if (!m) return null;
  const l = exprOf(m[1]), r = exprOf(m[3]);
  if (!l || !r) return null;
  const vars = [...new Set([...l.vars, ...r.vars])];
  if (vars.length !== 1) return null;
  const v = vars[0];
  let a,b;
  try {
    const p=polynomial(l.ast,v),q=polynomial(r.ast,v);
    if(!p||!q)return null;
    const d=Array.from({length:Math.max(p.length,q.length)},(_,i)=>rSub(p[i]??fraction(0n),q[i]??fraction(0n)));
    if(d.slice(2).some(x=>x.n!==0n)||!d[1]||d[1].n===0n)return null;
    a=d[1];b=rDiv(rNeg(d[0]),a);
  }catch{return null;}
  const bare = x => new RegExp(`^\\(?${v}\\)?$`).test(x.trim());
  const solved = (bare(m[1]) && r.vars.length === 0) || (bare(m[3]) && l.vars.length === 0);
  return { v, rel: a.n > 0n ? m[2] : FLIP[m[2]], c: Number(b.n)/Number(b.d), exact:b, solved };
}
function promptInequality(prompt) {
  let t = ''; try { t = tidy(plainTeX(String(prompt ?? ''))).replace(/[$]/g, ''); } catch { return null; }
  const m = /\bsolve\b[^<>≤≥=]*?([^<>≤≥=]{1,60}(?:<=|>=|<|>|≤|≥)[^<>≤≥=]{1,60}?)(?:\.\s|\.$|$|\s+for\b|\?)/i.exec(t);
  return m ? inequalityOf(m[1].trim().replace(/^:\s*/, '')) : null;
}

// ── any single-variable inequality, by sampling (one-way: it can only withhold a tick, it never proves) ───────────────────────────
const REL_SPLIT = /([<>≤≥≠])/;
const NO_RESTRICTION = Object.freeze([]);
/** A truth function for one inequality or restriction written in the text ("|x| < 3", "x^2 > 4", "1 < x < 5", "x < -1 or x > 3", "x ≠ 0"), or null. */
function ineqModel(text) {
  let t = '';
  try { t = tidy(plainTeX(String(text ?? ''))); } catch { return null; }
  t = t.replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').replace(/\bis not equal to\b/gi, '≠');
  let restriction = null;
  const r = /\s+(?:for|where|given|provided(?: that)?|if|when)\s+(.+)$/i.exec(t);
  if (r) { restriction = ineqModel(r[1]); t = t.slice(0, r.index); }
  if (!t || t.length > 120 || /=>|⇒|→|->|[;:]/.test(t) || /(?<![<>≤≥≠])=/.test(t)) return null;
  if ((t.match(/\|/g) || []).length % 2) return null;
  t = t.replace(/\|\s*([^|]+?)\s*\|/g, 'abs($1)');
  if (/,/.test(t.replace(/\([^()]*\)/g, ''))) return null;
  const groups = t.split(/\s+or\s+|∪/i).map(g => g.split(/\s+and\s+|∩/i).map(a => a.trim()));
  const vars = new Set();
  const atoms = [];
  for (const g of groups) for (const atom of g) {
    const parts = atom.split(REL_SPLIT).map(x => x.trim());
    if (parts.length < 3 || parts.length % 2 === 0) return null;
    const operands = [], rels = [];
    for (let i = 0; i < parts.length; i += 2) { const e = exprOf(parts[i]); if (!e) return null; e.vars.forEach(v => vars.add(v)); operands.push(e); }
    for (let i = 1; i < parts.length; i += 2) rels.push(parts[i]);
    atoms.push({ operands, rels, text: atom });
  }
  if (vars.size !== 1) return null;
  const v = [...vars][0];
  const link = (rel, a, b) => {
    const tol = 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
    if (Math.abs(a - b) <= tol) return rel === '≤' || rel === '≥' ? true : rel === '≠' ? false : rel === '<' || rel === '>' ? false : null;
    return rel === '<' ? a < b : rel === '>' ? a > b : rel === '≤' ? a < b : rel === '≥' ? a > b : rel === '≠' ? true : null;
  };
  const test = x => {
    let any = false;
    for (const g of groups.map((grp, gi) => atoms.slice(groups.slice(0, gi).reduce((n, q) => n + q.length, 0), groups.slice(0, gi + 1).reduce((n, q) => n + q.length, 0)))) {
      let all = true;
      for (const at of g) {
        const vals = at.operands.map(e => valueAt(e, { [v]: x }));
        if (vals.some(q => q === null)) return null;
        for (let i = 0; i < at.rels.length; i++) { const h = link(at.rels[i], vals[i], vals[i + 1]); if (h === null) return null; if (!h) { all = false; break; } }
        if (!all) break;
      }
      if (all) any = true;
    }
    return any;
  };
  const solved = atoms.every(at => at.operands.length === 2 ? (at.operands[0].vars.length !== at.operands[1].vars.length && /^\(?[A-Za-z]\)?$/.test(at.text.split(REL_SPLIT)[at.operands[0].vars.length ? 0 : 2].trim())) : at.operands.length === 3 && at.operands[1].vars.length === 1 && /^\(?[A-Za-z]\)?$/.test(at.text.split(REL_SPLIT)[2].trim()));
  return { v, test, solved, consts: (t.match(/\d+(?:\.\d+)?/g) || []).map(Number), restriction };
}
const samplePoints = (...models) => {
  const pts = new Set();
  for (let i = -12; i <= 12; i++) pts.add(i);
  for (let i = -6; i <= 6; i++) pts.add(i + 0.5);
  for (const x of [100, -100, 1000, -1000, 1e5, -1e5]) pts.add(x);
  const cs = [...new Set(models.flatMap(m => m.consts))].filter(c => Number.isFinite(c) && c < 1e4).slice(0, 8);
  for (const c of cs) for (const d of [0, 0.01, -0.01, 0.5, -0.5]) { pts.add(c + d); pts.add(-c + d); }
  return [...pts];
};
/** 'differs' when, at a sample both lines evaluate and the restrictions allow, one holds and the other does not; else 'same' or 'unknown'. */
function sampleCompare(a, b, restrictions = NO_RESTRICTION) {
  let compared = 0;
  const rs = restrictions.filter(r => r && r.v === a.v);
  // a decimal in either line is a rounded value: a sample within rounding distance of any constant is not judged
  const rounded = [...a.consts, ...b.consts].some(c => !Number.isInteger(c));
  const nearConstant = x => [...a.consts, ...b.consts].some(c => Math.abs(Math.abs(x) - c) <= Math.max(0.011, 0.006 * c));
  for (const x of samplePoints(a, b)) {
    if (rs.some(r => r.test(x) !== true)) continue;
    if (rounded && nearConstant(x)) continue;
    const p = a.test(x), q = b.test(x);
    if (p === null || q === null) continue;
    compared++;
    if (p !== q) return 'differs';
  }
  return compared >= 8 ? 'same' : 'unknown';
}
/** The restrictions the question or the page states ("for x > 0", "x ≠ 0", "Given x > 0"), as models. */
function restrictionsOf(prompt, above, text) {
  const out = [];
  const add = clause => { const m = ineqModel(clause); if (m) out.push(m); };
  let p = ''; try { p = tidy(plainTeX(String(prompt ?? ''))); } catch { p = ''; }
  for (const m of p.matchAll(/\b(?:for|where|given|provided(?: that)?|assuming|if|when|with)\s+([^.;?]+)/gi)) add(m[1].trim());
  for (const m of p.matchAll(/\b([a-z])\s*(?:≠|!=)\s*-?\d+(?:\.\d+)?/gi)) add(m[0]);
  for (const line of [...above, text]) {
    const t = tidy(plainTeX(String(line)));
    const g = /^(?:given|assume|assuming|domain|where|for|provided)\b[:\s]*(.+)$/i.exec(t);
    if (g) add(g[1]);
    const suf = /\s+(?:for|where|given)\s+(.+)$/i.exec(t);
    if (suf) add(suf[1]);
  }
  return out;
}
/**
 * An inequality line against the nearest inequality above it that was not itself vetoed against ITS predecessor: the solution sets must agree. Linear steps are compared by
 * solving (the engine may tick "same solutions"); any other single-variable form is compared by sampling, which only ever withholds a tick.
 */
function inequalityStep(text, { above, prompt }) {
  const cur = ineqModel(text);
  if (!cur) return null;
  const restr = restrictionsOf(prompt, above, text);
  const verdict = (prev, now, prevLine, nowLine) => {
    if (prev.m.v !== now.v || (prev.m.solved && now.solved)) return 'skip';
    const la = prev.lin, lb = inequalityOf(nowLine);
    if (la && lb && la.v === lb.v) return la.rel === lb.rel && sameFraction(la.exact,lb.exact) ? 'same-linear' : 'differs';
    return sampleCompare(prev.m, now, restr);
  };
  let anchor = null;
  for (const line of above) {
    if(scopeBoundary(line)){anchor=null;continue;}
    const m = ineqModel(line);
    if (!m) continue;
    const now = { m, lin: inequalityOf(line), line };
    if (anchor) {
      const r = verdict(anchor, m, anchor.line, line);
      if (r === 'differs') continue;                       // vetoed against its predecessor: it never becomes the line the next one is judged against
    }
    anchor = now;
  }
  if (!anchor) return null;
  const r = verdict(anchor, cur, anchor.line, text);
  if (r === 'differs') return { refuted: { why: 'the inequality has different solutions from the one above (check the sign when multiplying or dividing by a negative, and the cases for |x| and x^2)' } };
  if (r === 'same-linear') return { proved: { kind: 'same-solutions', short: 'Same solutions as above', sentence: 'This inequality has the same solutions as the one above.' } };
  return null;
}

/**
 * What the engine can establish about one line.
 * @param {string} text      the line
 * @param {{ above?: string[], prompt?: string }} ctx   the lines above it (in order) and the question's text
 */
export function engineCheckLine(text, { above = [], prompt = '', reference = '', key = null, isLast = false } = {}) {
  return withEvaluationBudget(BUDGET, () => {
    const {conflict}=activeBindings(prompt,above);
    const lineMath=tidy(text);
    const chain0=sidesOf(text);
    const previous=chain0?.leading?lastSideAbove(above):chain0&&isLabelSide(chain0.sides[0])?lastSideAbove(above,labelKey(chain0.sides[0])):null;
    const source=previous?.text??'';
    if(chain0?.leading&&above.length&&scopeBoundary(above.at(-1)))return holdProof;
    if([...conflict].some(k=>new RegExp('(?<![A-Za-z0-9_])'+k+'(?![A-Za-z0-9_])').test(lineMath+' '+source)))return holdProof;
    if(hasTrig(lineMath+' '+source)){
      if(!chain0?.leading&&hasTrig(source)&&!hasTrig(lineMath))return holdProof;
      const mode=angleMode(prompt,above,lineMath+' '+source);
      if(mode==='conflict')return holdProof;
      // A leading equality has no own LHS. Reconstruct only the immediately
      // preceding expression, never jump over a case/rebinding heading.
      let claim=lineMath;
      if(chain0?.leading){
        const last=above.at(-1);
        if(!last||scopeBoundary(last))return holdProof;
        const prior=lastSideAbove([last]);
        if(!prior)return holdProof;
        claim=prior.text+' '+lineMath;
      }
      const verdict=relationCheck(claim,{prompt,above,angleContract:mode});
      if(verdict?.proved){
        const task=/^\s*(?:evaluate|calculate|find the value of|find)\s+(.+?)\s*[.?]?\s*$/i.exec(String(prompt));
        const goal=task&&task[1].replace(/\s+(?:in\s+)?(?:degrees?|radians?)$/i,'').replace(/^\$|\$$/g,'');
        const first=sidesOf(claim)?.sides[0];
        if(goal&&first&&hasTrig(goal)){
          const mode0=mode==='deg'?'deg':'rad';
          const a=closedForm(goal,goal.includes('°')?'rad':mode0), b=closedForm(first,first.includes('°')?'rad':mode0);
          const canonical=x=>x&&normalize(x).replace(/\s+/g,'');
          // The same literal target or a direct continuation is enough;
          // a different function/angle is only local truth.
          if(a&&b&&canonical(a)!==canonical(b)&&!above.some(t=>{
            const p=lastSideAbove([t]);return p&&canonical(closedForm(p.text,mode0))===canonical(b)&&!hasTrig(p.text);
          }))return holdProof;
        }
      }
      return verdict??holdProof;
    }
    const publicDefs=promptDefinitions(prompt);
    for(const [name,def] of Object.entries(publicDefs)){
      if(!def.variable||!new RegExp('(?<![A-Za-z])'+name+"(?:['′]?\\s*\\(|\\s*=)").test(lineMath+' '+source))continue;
      const target=polynomial(exprOf(def.rhs)?.ast,def.variable);
      for(const raw of above){
        const t=scopedText(tidy(raw));
        if(scopeBoundary(raw))return holdProof;
        if(!writesName(t,name))continue;
        const m=new RegExp('(?<![A-Za-z])'+name+'\\s*(?:\\(\\s*'+def.variable+'\\s*\\))?\\s*=\\s*([^=]+)$').exec(t);
        const p=m&&polynomial(exprOf(m[1])?.ast,def.variable);
        if(!target||!p||!equalPoly(target,p))return holdProof;
      }
    }
    // A page-defined function is not an unconditional given. In particular
    // a derivative correct only for a wrong copied function is not a tick.
    if(/['′]|d[a-z]?\/d[a-z]/.test(lineMath)){
      const pd=promptDefinitions(prompt), ad=pageDefinitions(above);
      const name=/^([A-Za-z])['′]/.exec(lineMath)?.[1]??/^d([a-z])\/d[a-z]/.exec(lineMath)?.[1];
      if(name&&pd[name]){
        const expected=pd[name],v=expected.variable||exprOf(expected.rhs)?.vars[0];
        const target=v&&polynomial(exprOf(expected.rhs)?.ast,v);
        for(const raw of above){
          const t=scopedText(tidy(raw));
          if(scopeBoundary(raw))return holdProof;
          if(!writesName(t,name))continue;
          const m=new RegExp('(?<![A-Za-z])'+name+'\\s*(?:\\(\\s*'+v+'\\s*\\))?\\s*=\\s*([^=]+)$').exec(t);
          const p=m&&v&&polynomial(exprOf(m[1])?.ast,v);
          if(!target||!p||!equalPoly(target,p))return holdProof;
        }
      }else if(name&&ad[name]&&String(prompt).trim()){
        // Without a public goal anchor this is conditional local truth.
        return holdProof;
      }
    }
    // A closed exact equality cannot be promoted by another recogniser merely
    // because its rounded endpoint happens to match. Inspect each literal link.
    const chain = sidesOf(text);
    if (/\be\b/.test(tidy(text))) { try { if(Object.hasOwn(exactEnvironment(prompt,above),'e')||/\be\s*=/i.test([prompt,...above].join(' ')))return holdProof; } catch {return holdProof;} }
    if (chain && !/\|\s*_?|_\s*[{(]?\s*[a-z]\s*=/i.test(tidy(text))) {
      let xs = chain.sides.map(exprOf);
      if (chain.leading) { const prev = lastSideAbove(above); if (prev) xs.unshift(prev.expr); }
      for (let i=0;i+1<xs.length;i++) {
        if (!xs[i] || !xs[i+1] || xs[i].vars.length || xs[i+1].vars.length) continue;
        if (readingIsAmbiguous(xs[i].text+' = '+xs[i+1].text)) continue;
        const pair = exactPair(xs[i],xs[i+1],{prompt,above});
        if (pair?.r === 'unequal') return { refuted: { why: 'The exact arithmetic values are not equal.' } };
        if (pair?.exactMismatch) return holdProof;
      }
    }
    const task=/^\s*(?:evaluate|calculate|find the value of)\s+(\$[^$]+\$|[^.!?]+?)\s*[.?]?\s*$/i.exec(prompt);
    if(task&&chain&&!chain.leading&&chain.sides.length>=2&&!hasTrig(task[1])){
      const goal=exprOf(task[1]),first=exprOf(chain.sides[0]);
      if(goal&&!goal.vars.length&&first&&!first.vars.length&&scalar(goal.ast)&&scalar(first.ast)&&chain.sides.every(x=>{const e=exprOf(x);return e&&!e.vars.length;})){
        const sameTree=(a,b)=>{
          if(!a||!b)return false;
          if(a.t==='group')return sameTree(a.v,b);
          if(b.t==='group')return sameTree(a,b.v);
          if(a.t!==b.t)return false;
          if(a.t==='num')return sameFraction(exactOf(a),exactOf(b));
          if(a.t==='bin')return a.op===b.op&&sameTree(a.l,b.l)&&sameTree(a.r,b.r);
          if(a.t==='neg')return sameTree(a.v,b.v);
          if(a.t==='call')return a.fn===b.fn&&sameTree(a.arg,b.arg);
          return a.v===b.v;
        };
        const contains=(a,b)=>a&&(sameTree(a,b)||(a.t==='bin'&&(contains(a.l,b)||contains(a.r,b)))||(['group','neg'].includes(a.t)&&contains(a.v,b))||(a.t==='call'&&contains(a.arg,b)));
        const pairs=chain.sides.map(exprOf);
        const isTrue=pairs.every((e,i)=>i===0||closedCompare(pairs[i-1].ast,e.ast)===0);
        if(isTrue&&!contains(goal.ast,first.ast)&&!above.some(t=>{const prev=lastSideAbove([t]);return prev&&sameTree(prev.expr.ast,first.ast);}))return holdProof;
      }
    }
    let primary = UNKNOWN;
    try { primary = engineCheckInner(text, { above, prompt }); } catch { primary = UNKNOWN; }
    if(primary.proved?.kind==='same-equation'&&!matchesEquationGoal(text,prompt))return holdProof;
    // Every other check the engine can run on this line GIVEN the page and the question: any one that refutes it wins.
    let extra = null;
    try { extra = pageRefutation(text, { above, prompt, reference, key, isLast }); } catch { extra = null; }
    if (extra) return { refuted: extra };
    // the line against the equation in force and the question's own, an antiderivative against its integrand, a conclusion against the line above
    let more = [];
    let integral = null;
    try { integral=integralCheck(text,{above,prompt}); } catch { integral=holdProof; }
    if (/(?:∫|\\int\b|\bint\b|\bintegrate\b|\bintegral of\b)/i.test(tidy(text)) && /=/.test(text) && !integral) return holdProof;
    if (integral) more.push(integral);
    for (const f of [solutionCheck, relationCheck, inequalityStep]) { try { const r = f(text, { above, prompt }); if (r) more.push(r); } catch { /* unknown */ } }
    const hit = more.find(r => r.refuted);
    if (hit) return hit;
    if (more.some(r => r.proofBlocked)) return holdProof;
    if(more.some(r=>r.proved?.kind==='same-solutions')&&!matchesInequalityGoal(text,prompt))return holdProof;
    const closed = more.find(r => r.proved && r.proved.kind === 'closed-relation');
    if (closed && (!chain?.leading || primary.proved)) return closed;                       // both sides closed and true: the engine's own evaluation outranks a reading of the notation ("sin π/6")
    if (primary.refuted) return primary;
    if (primary.unknown) {
      const proof = more.find(r => r.proved);
      if (proof && (!chain?.leading || proof.proved.kind !== 'closed-relation')) return proof;
      // a derivative or definition line that agrees with the function written above (the page's own, as the student wrote it)
      try {
        const s = sidesOf(text);
        const defs = pageDefinitions(above);
        if (s && Object.keys(defs).length && statementCheck(tidy(text), defs) === 'proved') return { proved: { kind: 'definition', short: 'Agrees with the function above', sentence: 'This agrees with the function written above.' } };
      } catch { /* unknown stays unknown */ }
    }
    if(primary.unknown&&chain){
      if(chain.leading||chain.sides.length>=3)return holdProof;
      // Exact identity/derivative/evaluation claims unsupported by this
      // proof layer may not acquire a positive result from a sampled probe.
      const [l,r]=chain.sides.map(exprOf);
      if(l&&r&&l.vars.length===0&&r.vars.length===0)return holdProof;
      if(l&&r&&l.vars.length&&r.vars.length&&l.vars.every(v=>r.vars.includes(v)))return /\b(?:simplify|expand|factorise|factorize|prove|show|identity|differentiate)\b/i.test(prompt)?holdProof:primary;
      if(/['′]|d[a-z]?\/d[a-z]/.test(text))return holdProof;
    }
    return primary;
  });
}

/** The page's own definitions: the nearest earlier "y = ..." or "f(x) = ..." per letter, with a variable in it. */
export function pageDefinitions(above) {
  const defs = {};
  for (const line of above) {
    const t = tidy(line).replace(/^(?:so|hence|then|therefore|thus|now|we get|step\s*\d+\s*:|let|put|set|take|where)\s*/i, '');
    for (const piece of t.split(/\s*(?:,|;|\band\b)\s*/i)) {
      const m = /^([A-Za-z])\s*(?:\(\s*([a-z])\s*\))?\s*=\s*([^=<>,;:]+)$/.exec(piece.trim());
      if (!m || /^[a-z]\s*['\u2032]/.test(piece)) continue;
      const e = exprOf(m[3]);
      if (e && e.vars.length === 1) defs[m[1]] = { rhs: m[3].trim(), variable: m[2] || e.vars[0] };
    }
  }
  return defs;
}

const refNumbers = reference => {
  const map = new Map(); const conflicts = new Set();
  for (const raw of String(reference ?? '').split(/\n|\\Rightarrow|\\Longrightarrow|,\s*\\;/)) {
    const t = tidy(texToPlainLite(raw.replace(/\$/g, ' ')));
    const m = /([A-Za-z][A-Za-z0-9]*(?:['\u2032])?(?:\([^()=]*\))?)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:[A-Za-z%]{0,6})?\s*$/.exec(t);
    if (m) { const name = m[1].replace(/\s+/g, ''); const v = Number(m[2]); if (map.has(name) && map.get(name) !== v) conflicts.add(name); map.set(name, v); }
  }
  for (const name of conflicts) map.delete(name);       // a name used for two different values in the worked solution is not a fixed value
  return map;
};

/** A reason the line is false given the page and the question, or null. */
function pageRefutation(text, { above, prompt, reference, key, isLast }) {
  const t = tidy(text);
  const s = sidesOf(text);
  // 1. a derivative or definition line against the page's own function and the question's
  if (s) {
    const promptDefs = promptDefinitions(prompt);
    const pageDefs = pageDefinitions(above);
    for (const defs of [pageDefs, promptDefs]) {
      if (Object.keys(defs).length && statementCheck(t, defs) === 'refuted') return { why: 'it disagrees with the function written or given above' };
    }
    // 2. the same letter written again with a free variable: the new right-hand side must equal the one above
    if (s.sides.length === 2 && !s.leading && /^[A-Za-z](?:\(\s*[a-z]\s*\))?$/.test(tidy(s.sides[0]))) {
      const R = exprOf(s.sides[1]);
      if (R && R.vars.length) {
        const letter = tidy(s.sides[0])[0];
        for (let i = above.length - 1; i >= 0; i--) {
          const a = sidesOf(above[i]);
          if (!a || a.leading || a.sides.length !== 2 || tidy(a.sides[0])[0] !== letter || !/^[A-Za-z](?:\(\s*[a-z]\s*\))?$/.test(tidy(a.sides[0]))) continue;
          const A = exprOf(a.sides[1]);
          if (A && A.vars.length) { if (comparePair(A, R, {}, true).r === 'unequal') return { why: `${letter} is written differently from the line above` }; }
          break;
        }
      }
    }
  }
  // 2b. an antiderivative written down ("F(x) = ...") must differentiate back to the integrand the question gives
  if (s && s.sides.length === 2 && !s.leading && /^[A-Z](?:\(\s*[a-z]\s*\))?$/.test(tidy(s.sides[0]))) {
    const G = exprOf(s.sides[1]);
    for (const m of String(prompt).matchAll(/\\int(?:_\{[^}]*\}\^\{[^}]*\})?\s*(.+?)\s*(?:\\,|\\;)?\s*d([a-z])\b/g)) {
      const f = exprOf(tidy(texToPlainLite(m[1])));
      if (!f || !G || f.vars.length !== 1 || f.vars[0] !== m[2] || G.vars.length !== 1 || G.vars[0] !== m[2]) continue;
      let n = 0, bad = false;
      for (const x of POINTS) { const a = dAt(G, m[2], x), b = valueAt(f, { [m[2]]: x }); if (a === null || b === null) continue; n++; if (Math.abs(a - b) > 1e-3 * Math.max(1, Math.abs(b))) bad = true; }
      if (n >= 3 && bad) return { why: 'it does not differentiate back to the integrand' };
      break;
    }
  }
  // 3. the key, for the line that states the final answer
  if (isLast && key && key.kind === 'numeric') {
    const bare = t.replace(/^(?:so|hence|then|therefore|thus|answer|ans|the answer is|final answer|\u2234)\s*[:=]?\s*/i, '').replace(/[.\s]+$/, '');
    const end = endValueOf(text) ?? closedValue(bare);
    const e = exprOf(s ? s.sides[s.sides.length-1] : bare);
    const exact = e && scalar(e.ast), wanted = wholeFraction(key.value);
    if (exact && wanted ? !sameFraction(exact,wanted) : end !== null && Math.abs(end - key.value) > 1e-9 * Math.max(1, Math.abs(key.value))) return { why: 'the last line gives a value other than the question\'s answer' };
  }
  // 3b. the same for an expression or fraction answer: the worked solution's first line is "Answer: <the answer>"
  if (isLast && !(key && key.kind === 'numeric')) {
    const am = /^\s*Answer:\s*(.+)$/m.exec(String(reference ?? ''));
    const want = am ? exprOf(tidy(plainTeX(am[1]))) : null;
    const lastSide = s ? s.sides[s.sides.length - 1] : t.replace(/^(?:answer|ans|the answer is|final answer)\s*[:=]?\s*/i, '');
    const got = want ? exprOf(String(lastSide).replace(/\s*[+-]\s*[CcKk]\s*$/, '')) : null;
    if (want && got && comparePair(got, want, {}, true).r === 'unequal') return { why: 'the last line differs from the question\'s answer' };
  }
  // 3d. "q = 7 > 1": the value the last line gives a letter, with a relation written after it, against the numeric answer
  if (isLast && key && key.kind === 'numeric') {
    const m = /^[A-Za-z]\s*=\s*(.+?)\s*(?:>=|≥|<=|≤|>|<)\s*[^=]+$/.exec(t);
    const v = m ? closedValue(m[1]) : null;
    if (v !== null && Math.abs(v - key.value) > 1e-9 * Math.max(1, Math.abs(key.value))) return { why: 'the last line gives a value other than the question\'s answer' };
  }
  // 3c. a bound on the last line ("f(x) >= -5", "x >= 25") against the numeric answer
  if (isLast && key && key.kind === 'numeric') {
    const m = /^[A-Za-z](?:\s*\(\s*[a-z]\s*\))?\s*(?:>=|≥|<=|≤|>|<)\s*(.+)$/.exec(t);
    const bound = m ? closedValue(m[1]) : null;
    if (bound !== null && Math.abs(bound - key.value) > 1e-9 * Math.max(1, Math.abs(key.value))) return { why: 'the bound on the last line is not the question\'s answer' };
  }
  // 4. a value the worked solution states for the same expression
  const refs = refNumbers(reference);
  if (refs.size) {
    const m = /([A-Za-z][A-Za-z0-9]*(?:['\u2032])?(?:\([^()=]*\))?)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:[A-Za-z%]{0,6})?\s*$/.exec(t);
    if (m && !/^[A-Za-z]$/.test(m[1])) { const want = refs.get(m[1].replace(/\s+/g, ''));      // a bare letter may be one of several roots: not a fixed value
       if (want !== undefined && Math.abs(want - Number(m[2])) > 1e-9 * Math.max(1, Math.abs(want))) return { why: 'the worked solution gives a different value for this' }; }
  }
  return null;
}

/** F(arg) for a function the question defines ("P(x) = ...", "f(x) = ..."): replaced by its right-hand side with the argument put in. */
export function expandDefined(text, defs) {
  let t = String(text);
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    t = t.replace(/(?<![A-Za-z])([A-Za-z])\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (all, name, arg) => {
      const d = defs[name];
      if (!d || !d.variable || arg.includes(',') ) return all;
      changed = true;
      return `(${d.rhs.replace(new RegExp(`(?<![A-Za-z])${d.variable}(?![A-Za-z])`, 'g'), `(${arg})`)})`;
    });
    if (!changed) break;
  }
  return t;
}

/**
 * An equation step. "5x - 4 = x" then "4x = 4": the same equation (the difference of the sides is a constant multiple of the one above at every point
 * tried). Then "x = 1": a value that satisfies the equation above. Only for a line of exactly two sides in the same one letter. null when it is not one.
 */
function equationStep(text, s, above) {
  if (s.leading || s.sides.length !== 2) return null;
  const [l, r] = s.sides.map(exprOf);
  if (!l || !r) return null;
  const letters = [...new Set([...l.vars, ...r.vars])];
  if (letters.length !== 1) return null;
  const v = letters[0];
  let prev = null;
  for (let i = above.length - 1; i >= 0 && !prev; i--) {
    if(scopeBoundary(above[i]))return null;
    const t = sidesOf(above[i]);
    if (!t || t.leading || t.sides.length !== 2) continue;
    const a = exprOf(t.sides[0]), b = exprOf(t.sides[1]);
    if (!a || !b) return null;
    const lt = [...new Set([...a.vars, ...b.vars])];
    if (lt.length === 1 && lt[0] === v) prev = [a, b];
    else return null;
  }
  if (!prev) return null;
  try {
    const difference=(a,b)=>{
      const p=polynomial(a.ast,v),q=polynomial(b.ast,v);
      return p&&q?Array.from({length:Math.max(p.length,q.length)},(_,i)=>rSub(p[i]??fraction(0n),q[i]??fraction(0n))):null;
    };
    if(r.vars.length===0&&/^[A-Za-z]$/.test(tidy(s.sides[0]))){
      const c=scalar(r.ast);
      if(c&&!hasTrig(prev.map(e=>e.text).join(' '))&&closedCompare(prev[0].ast,prev[1].ast,{[v]:c})===0)
        return {proved:{kind:'satisfies-equation',short:'Satisfies the equation above',sentence:v+' = '+tidy(s.sides[1])+' satisfies the equation above.'}};
      return null;
    }
    const p=difference(...prev),q=difference(l,r);
    if(!p||!q)return null;
    const zero=fraction(0n);let ratio=null;
    for(let i=0;i<Math.max(p.length,q.length);i++){
      const x=p[i]??zero,y=q[i]??zero;
      if(x.n===0n&&y.n===0n)continue;
      if(x.n===0n||y.n===0n)return null;
      const k=rDiv(x,y);
      if(ratio&&!sameFraction(k,ratio))return null;
      ratio=k;
    }
    return ratio?{proved:{kind:'same-equation',short:'Same equation as above',sentence:'This is the equation above, rearranged.'}}:null;
  }catch{return null;}
}

function matchesEquationGoal(text,prompt){
  const goal=promptEquation(prompt);
  if(!goal)return true;
  const current=equationOf(text);
  if(!current||current.v!==goal.v)return false;
  const diff=eq=>{
    const p=polynomial(eq.l.ast,eq.v),q=polynomial(eq.r.ast,eq.v);
    return p&&q?Array.from({length:Math.max(p.length,q.length)},(_,i)=>rSub(p[i]??fraction(0n),q[i]??fraction(0n))):null;
  };
  const a=diff(goal),b=diff(current),zero=fraction(0n);
  if(!a||!b)return false;
  let ratio=null;
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const x=a[i]??zero,y=b[i]??zero;
    if(x.n===0n&&y.n===0n)continue;
    if(x.n===0n||y.n===0n)return false;
    const r=rDiv(x,y);
    if(ratio&&!sameFraction(ratio,r))return false;
    ratio=r;
  }
  return ratio!==null;
}
function matchesInequalityGoal(text,prompt){
  const raw=/^\s*solve\s+(\$[^$]+\$|[^.!?]+?)\s*[.?]?\s*$/i.exec(String(prompt));
  const goal=raw?inequalityOf(raw[1]):promptInequality(prompt);
  if(!goal)return true;
  const current=inequalityOf(text);
  return !!current&&goal.v===current.v&&goal.rel===current.rel&&sameFraction(goal.exact,current.exact);
}

function engineCheckInner(text, { above, prompt }) {
  const defs = promptDefinitions(prompt);
  const hasDefs = Object.values(defs).some(d => d.variable);
  if (hasDefs) { text = expandDefined(text, defs); above = above.map(l => expandDefined(l, defs)); }
  const s = sidesOf(text);
  if (!s) return UNKNOWN;
  if (Object.keys(defs).length) {
    const st = statementCheck(tidy(text), defs);
    if (st === 'proved') return { proved: { kind: 'definition', short: 'Agrees with the question', sentence: 'This agrees with the function the question gives.' } };
    if (st === 'refuted') return { refuted: { why: 'it disagrees with the function the question gives' } };
  }
  const eq = equationStep(text, s, above);
  if (eq) return eq;
  const env = exactEnvironment(prompt,above);
  // the chain: [the line above's last side when this line continues it] + this line's sides; a label before the first "=" is notation, not a side
  let sides = s.sides.slice();
  let chain = [];
  const labelled = !s.leading && sides.length >= 2 && isLabelSide(sides[0]);
  if (labelled) sides = sides.slice(1);
  // "r = 8 - 2 - 1 = 5": a lone letter before the chain names the value; the equalities after it are what is checked
  if (!labelled && !s.leading && sides.length >= 3 && /^[A-Za-z][\u2032']?$/.test(tidy(sides[0]))) sides = sides.slice(1);
  // a reading that could be taken two ways (sin 2x, e^2x, 1/2x) is not judged either way; the label itself is notation and is not read
  if (readingIsAmbiguous(sides.join(' = '))) return UNKNOWN;
  const prev = lastSideAbove(above, labelled ? labelKey(s.sides[0]) : null);
  const needsAbove = s.leading || labelled;
  if (needsAbove) { if (!prev) return UNKNOWN; chain.push({ expr: prev.expr, text: prev.text, fromAbove: true }); }
  for (const side of sides) {
    const e = exprOf(side);
    if (!e) return UNKNOWN;
    chain.push({ expr: e, text: tidy(side), fromAbove: false });
  }
  if (chain.length < 2) return UNKNOWN;
  // an assignment ("x = -1") is a definition, not a claim
  if (chain.length === 2 && !needsAbove && chain[0].expr.vars.length === 1 && /^[A-Za-z]$/.test(chain[0].text) && chain[1].expr.vars.length === 0) return UNKNOWN;
  let substituted = null, value, exactText, unknown = false, usedAbove = needsAbove;
  for (let i = 0; i + 1 < chain.length; i++) {
    const c = comparePair(chain[i].expr, chain[i + 1].expr, env, chain[i].fromAbove === true, {prompt,above});
    if (c.r === 'unequal') return { refuted: { why: `${chain[i].text} and ${chain[i + 1].text} are not equal` } };
    if (c.r === 'unknown') { unknown = true; continue; }
    if (c.substituted) substituted = c.substituted;
    if (c.value !== undefined) value = c.value;
    if (c.exactText) exactText = c.exactText.replace('-', '−');
  }
  if (unknown) return UNKNOWN;
  const kind = substituted ? 'substitution' : usedAbove ? 'equal-to-line-above' : 'both-sides';
  const shown = exactText || (value !== undefined ? numberText(value) : null);
  const sentence = substituted
    ? `Putting ${substituted} into the line above gives ${shown ?? 'this value'}, as written here.`
    : usedAbove ? 'This line is equal to the line above.' : (shown ? `Both sides come to ${shown}.` : 'Both sides are equal.');
  return { proved: { kind, short: substituted ? 'Correct substitution' : usedAbove ? 'Equal to the line above' : 'Both sides equal', sentence } };
}

/** A small, fail-closed proof of a COMPLETE correction path. Local truth,
 * answer-key coincidence and arbitrary earlier lines are not derivation
 * certificates. Unsupported answer/domain contracts deliberately fall back.
 */
export function connectedCorrection({steps, lines, wrongIndex, prompt, key}) {
  return withEvaluationBudget(BUDGET, () => {
    try {
      if (key?.kind !== 'numeric' || !Number.isSafeInteger(key.value) || !Number.isInteger(wrongIndex) ||
          wrongIndex < 0 || wrongIndex >= lines.length || !Array.isArray(steps) || steps.length < 2 || steps.length > 6) return null;
      const expected = wholeFraction(key.value);
      const rawPrompt = String(prompt ?? '').trim();
      const before = lines.slice(0,wrongIndex);
      let anchor = null, label = null;
      const arithmetic = /^(?:evaluate|calculate|work out|simplify)\s+([$]?[0-9\s.+*/^()−-]+[$]?)\s*[.?]?$/i.exec(rawPrompt);
      if (arithmetic) {
        anchor = exprOf(arithmetic[1].replace(/\$/g,''));
        if (!anchor || readingIsAmbiguous(anchor.text) || !sameFraction(scalar(anchor.ast),expected)) return null;
      } else {
        // Whole-number key, polynomial y=f(x), explicitly asked gradient at
        // one point. Independently derive f' and evaluate at that point.
        const defs = promptDefinitions(rawPrompt), point = exactEnvironment(rawPrompt,[]);
        if (!/\bgradient\b/i.test(rawPrompt) || !/\b(?:at|where)\b/i.test(rawPrompt) || !defs.y || Object.keys(point).length !== 1 || !Object.hasOwn(point,'x')) return null;
        if (!/^\s*(?:use the (?:product|chain|power) rule to )?find the gradient of\s+\$y\s*=\s*[^$]+\$\s+at (?:the point )?(?:where\s+)?\$?x\s*=\s*-?\d+(?:\.\d+)?\$?\.?\s*$/i.test(rawPrompt)) return null;
        const f=exprOf(defs.y.rhs), x=point.x, p=f && polynomial(f.ast,'x');
        if (!p || !x) return null;
        const d=derivativePoly(p);
        let v=fraction(0n);
        for(let i=d.length-1;i>=0;i--) v=fraction(v.n*x.n*d[i].d+d[i].n*v.d*x.d,v.d*x.d*d[i].d);
        if (!sameFraction(v,expected)) return null;
        const prior=[...before].reverse().find(t=>/^\s*dy\s*\/\s*dx\s*=/.test(t));
        const priorSides=prior && sidesOf(prior);
        if (!priorSides || priorSides.sides.length!==2) return null;
        const e=exprOf(priorSides.sides[1]), q=e && polynomial(e.ast,'x');
        if (!q || !equalPoly(q,d)) return null;
        // Contradictory point statements invalidate the proposed continuation.
        if (before.some(t=>{const b=exactEnvironment('',[t]);return writesName(t,'x')&&(!Object.hasOwn(b,'x')||!sameFraction(b.x,x));})) return null;
        label='dy/dx';
        // The first proposed line must perform the substitution into the
        // independently checked derivative, not just repeat the answer.
        anchor=exprOf(e.text.replace(/(?<![A-Za-z])x(?![A-Za-z])/g,'('+String(x.n)+(x.d===1n?'':'/'+String(x.d))+')'));
        if (!anchor || !sameFraction(scalar(anchor.ast),expected)) return null;
      }
      let prev=anchor, kept=[];
      for (let i=0;i<steps.length;i++) {
        const raw=String(steps[i]??'').replace(/\s+/g,' ').trim();
        if (!raw || /[<>{}$\\\x60]|https?:/i.test(raw)) return null;
        const chain=sidesOf(raw);
        if (!chain) return null;
        let parts=chain.sides.slice();
        if (i===0 && label && !chain.leading && labelKey(parts[0])===label) {
          parts.shift();
          if (!parts.length || exprOf(parts[0])?.text.replace(/\s/g,'')!==prev.text.replace(/\s/g,'')) return null;
        } else if (!chain.leading) {
          if (parts.length<2 || exprOf(parts[0])?.text.replace(/\s/g,'')!==prev.text.replace(/\s/g,'')) return null;
        }
        // No skip-over: every expression, including every internal equality,
        // must have exactly the prompt-derived value.
        for (const part of parts) {
          if (readingIsAmbiguous(part)) return null;
          const e=exprOf(part);
          if (!e || !sameFraction(scalar(e.ast),expected)) return null;
          prev=e;
        }
        kept.push(raw);
      }
      return kept;
    } catch { return null; }
  });
}

/** The numeric value a line ends on ("= -18", "Gradient = -18"), or null. */
export function endValueOf(text) {
  const s = sidesOf(text);
  if (!s) return null;
  const e = exprOf(s.sides[s.sides.length - 1]);
  if (!e || e.vars.length) return null;
  return valueAt(e, {});
}

/**
 * A model's "corrected right-hand side" is shown only when the engine can confirm it: the line's own left side (or the line above's last
 * side, for a line that continues it) equals the corrected expression. Returns the corrected text, or null.
 */
export function correctionHolds(text, corrected, { above = [], prompt = '' } = {}) {
  return withEvaluationBudget(BUDGET, () => {
    try {
      const s = sidesOf(text);
      const fixed = exprOf(corrected);
      if (!s || !fixed || readingIsAmbiguous(corrected)) return null;
      const env = exactEnvironment(prompt,above);
      let sides = s.sides;
      const label = !s.leading && sides.length >= 2 && isLabelSide(sides[0]) ? labelKey(sides[0]) : null;
      if (label) sides = sides.slice(1);
      let left;
      if (s.leading || sides.length < 2) { const prev = lastSideAbove(above, label); left = prev?.expr; } else left = exprOf(sides[sides.length - 2]);
      if (!left) return null;
      return comparePair(left, fixed, env).r === 'equal' ? tidy(corrected) : null;
    } catch { return null; }
  });
}

// ── statements inside a sentence (the page note) ─────────────────────────────
// A sentence of the note may state maths ("y = 8x^2 - 2x - 3", "dy/dx = 16x - 2"). The engine checks such a statement against the question's own definition
// ("y = (4x - 3)(2x + 1)"): equal at many points, or the derivative of it. Proved: its numbers may stand. Refuted: the sentence is dropped.

/** `{ y: '(4x - 3)(2x + 1)' }`: the single-letter definitions the question states in its own maths spans. */
export function promptDefinitions(prompt) {
  const defs = {}, duplicates=new Set();
  for(const m of String(prompt??'').matchAll(/\$+([^$]+)\$+/g)){
    const plain=texToPlain(m[1]);
    if(!plain)continue;
    const d=/^([A-Za-z])\s*(?:\(\s*([a-z])\s*\))?\s*=\s*([^=<>]+)$/.exec(tidy(plain));
    if(!d)continue;
    if(defs[d[1]]&&(defs[d[1]].rhs!==d[3].trim()||defs[d[1]].variable!==(d[2]||null)))duplicates.add(d[1]);
    defs[d[1]]={rhs:d[3].trim(),variable:d[2]||null};
  }
  for(const k of duplicates)delete defs[k];
  if(!Object.keys(defs).length){
    const m=/^\s*(?:(?:find|calculate|determine)\s+the\s+derivative\s+of|differentiate)\s+([A-Za-z])\(([a-z])\)\s*=\s*([^=<>]+?)\.?\s*$/i.exec(String(prompt??''));
    if(m)defs[m[1]]={rhs:m[3].trim(),variable:m[2]};
  }
  return defs;
}
const texToPlainLite = tex => String(tex).replace(/\\left|\\right/g, '').replace(/\\cdot|\\times/g, '*').replace(/\\dfrac|\\frac/g, '').replace(/\\([a-zA-Z]+)/g, '$1').replace(/\{([^{}]*)\}/g, '($1)').replace(/\s+/g, ' ');

const dAt = (e, v, x) => { const h = 1e-5; const a = valueAt(e, { [v]: x + h }), b = valueAt(e, { [v]: x - h }); return a === null || b === null ? null : (a - b) / (2 * h); };

/** 'proved' | 'refuted' | 'unknown' for one statement "L = R" against the question's definitions. */
export function statementCheck(text, defs) {
  return withEvaluationBudget(BUDGET, () => {
    try {
      const t = tidy(text);
      const parts = t.split('=').map(x => x.trim());
      if (parts.length !== 2 || parts.some(x => !x)) return 'unknown';
      const lhs = parts[0], rhs = parts[parts.length - 1];
      const R = exprOf(rhs);
      if (!R) return 'unknown';
      let L = null, derivOf = null, v = null;
      let m;
      if ((m = /^([a-z])$/.exec(lhs)) && defs[m[1]]) { L = exprOf(defs[m[1]].rhs); v = defs[m[1]].variable || [...(L?.vars || [])][0]; }
      else if ((m = /^d([a-z])\/d([a-z])$/.exec(lhs.replace(/\s+/g, ''))) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = m[2]; }
      else if ((m = /^([A-Za-z])['′]\(\s*([a-z])\s*\)$/.exec(lhs)) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = m[2]; }
      else if ((m = /^([a-z])['′]$/.exec(lhs)) && defs[m[1]]) { derivOf = exprOf(defs[m[1]].rhs); v = defs[m[1]].variable || [...(derivOf?.vars || [])][0]; }
      if (!L && !derivOf) return 'unknown';
      if(!v)return 'unknown';
      const target=polynomial((derivOf||L).ast,v),got=polynomial(R.ast,v);
      if(target&&got){
        const want=derivOf?derivativePoly(target):target;
        if(equalPoly(want,got))return 'proved';
        // A bare derivative value could refer to a point rather than an identity.
        if(derivOf&&R.vars.length===0&&want.slice(1).some(c=>c.n!==0n))return 'unknown';
        if(R.vars.length===1&&R.vars[0]===v)return 'refuted';
      }
      if(R.vars.length!==1||R.vars[0]!==v)return 'unknown';
      for(const x of POINTS){
        const a=derivOf?dAt(derivOf,v,x):valueAt(L,{[v]:x}),b=valueAt(R,{[v]:x});
        if(a!==null&&b!==null&&Math.abs(a-b)>1e-4*Math.max(1,Math.abs(a),Math.abs(b)))return 'refuted';
      }
      return 'unknown';
    } catch { return 'unknown'; }
  });
}

/** Can the engine evaluate this line's maths at all (every side of its equalities is an expression it can read)? Such a line is not AI-ticked on the model's word alone. */
export function lineIsComputable(text) {
  try {
    const s = sidesOf(text);
    if (!s) return false;
    let sides = s.sides;
    if (!s.leading && sides.length >= 2 && isLabelSide(sides[0])) sides = sides.slice(1);
    return sides.length >= 1 && sides.every(x => !!exprOf(x)) && !readingIsAmbiguous(sides.join(' = '));
  } catch { return false; }
}

// ── small evaluators the sentence guard uses (statements.js) ──────────────────
/** The value of a plain-maths expression with the letters in `env` put in, or null (unreadable, ambiguous, or a letter without a value). */
export function evalText(text, env = {}) {
  return withEvaluationBudget(BUDGET, () => { try { const e = exprOf(text); return e ? valueAt(e, env) : null; } catch { return null; } });
}
/** The letters an expression holds, or null when it cannot be read. */
export function varsOfText(text) {
  try { const e = exprOf(text); return e ? e.vars : null; } catch { return null; }
}
/** The derivative of an expression of one letter at x (central difference), or null. */
export function derivativeText(text, variable, x) {
  return withEvaluationBudget(BUDGET, () => { try { const e = exprOf(text); return e ? dAt(e, variable, x) : null; } catch { return null; } });
}
export const foldMath = tidy;
/** TeX of a question or a worked solution as plain maths (braces to brackets, \\left and \\right dropped). */
export const plainTeX = text => String(text ?? '').replace(/\$+/g, ' ').split('\n').map(l => { try { return texToPlainLite(l); } catch { return l; } }).join('\n');
