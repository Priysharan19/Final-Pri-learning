// Fail-closed active scope contract. A mentioned reassignment that cannot
// be parsed as the same explicit fact invalidates the older fact. This is
// not a general natural-language scope parser; conflicting cases are held.
export const scopeCue = /^(?:(?:now|then|let|set|put|take|choose|use|where|given|assume|suppose|if|when|at|for|with|we\s+(?:get|have|set|let))\s+)+/i;
const assignmentText=text=>String(text??'').replace(/\\(?:left|right)\b/g,'').replace(/\\approx\b/g,'≈').replace(/\$/g,'').replace(/\\[,;! ]/g,' ').replace(/＝/g,'=');
export const scopedText = text => assignmentText(text).trim().replace(/^at\s+the\s+point\s+where\s+/i,'').replace(scopeCue,'').trim();
export const scopeBoundary = text => /^\s*(?:\([a-h]\)|(?:part|case|question)\s+[a-z0-9]|otherwise\b|alternatively\b|new\s+case\b)/i.test(assignmentText(text));
export function writesName(text,name){
  if(!/^[A-Za-z](?:_\d+|\d+)?$/.test(name))return false;
  const n=name.replace('_','_\\s*\\{?');
  return new RegExp('(?<![A-Za-z0-9_])'+n+(name.includes('_')?'\\}?':'')+'\\s*(?:\\(\\s*[a-z]\\s*\\))?\\s*(?:=|≈|:=|→)').test(assignmentText(text));
}
export function writesDifferential(text,name){
  return /^[a-z]$/.test(name)&&new RegExp('(?<![A-Za-z])d'+name+'\\s*(?:\\/\\s*d[a-z])?\\s*(?:=|≈|:=)').test(assignmentText(text));
}
const direct=/(?<![A-Za-z])(?:arcsin|arccos|arctan|cosec|sin|cos|tan|sec|csc|cot)(?![A-Za-z])/i;
export const hasTrig = text => direct.test(String(text).replace(/\\/g,' '));
// Exact radian proof is admissible only under explicit radian or pi
// notation, never merely the parser's default. Degree calculations go
// through the dedicated closed-form conversion, not generic radian ASTs.
export function angleMode(prompt,above=[],text=''){
  const context=[prompt,...above,text].join('\n');
  const d=/\bdegrees?\b/i.test(context),r=/\bradians?\b/i.test(context);
  if(d&&r)return 'conflict';
  if(d)return 'deg';
  if(r)return 'rad';
  if(/[°]|\\circ\b/.test(text))return 'explicit-degree';
  if(/[°]|\\circ\b/.test([prompt,...above].join(' ')))return 'open';
  if(/π|\\pi\b|\bpi\b/.test([prompt,text].join(' ')))return 'rad';
  return 'open';
}
