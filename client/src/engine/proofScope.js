// Lexical invalidation of previously established facts. A detected write
// is not evidence of a new valid binding. Unsupported notation fails closed.
const assignmentText=text=>String(text??'').replace(/\\(?:left|right)\b/g,'').replace(/\\(?:approx|simeq)\b/g,'≈').replace(/\\(?:gets|leftarrow|longleftarrow)\b/g,'←').replace(/\\(?:coloneqq|coloneq)\b/g,':=').replace(/\$/g,'').replace(/\\[,;! ]/g,' ').replace(/＝/g,'=');
const prefix=/^(?:(?:now|then|let|set|put|take|choose|use|where|given|assume|suppose|if|when|at|for|with|we\s+(?:get|have|set|let))\s+)+/i;
export const scopedAssignmentText=text=>assignmentText(text).trim().replace(prefix,'').trim();
export const scopeBoundary=text=>/^\s*(?:\([a-h]\)|(?:part|case|question)\s+[a-z0-9]|otherwise\b|alternatively\b|new\s+case\b)/i.test(assignmentText(text));
const op='(?:=|≈|:=|≔|≜|←|→|\\bis\\b|\\bdefined\\s+as\\b)';
export function writesName(text,name){
  if(!/^[A-Za-z]$/.test(name))return false;
  return new RegExp('(?<![A-Za-z0-9_])'+name+'\\s*(?:\\(\\s*[a-z]\\s*\\))?\\s*'+op,'i').test(assignmentText(text));
}
export function writesDifferential(text,name){
  if(!/^[a-z]$/.test(name))return false;
  return new RegExp('(?<![A-Za-z])(?:d\\s*'+name+'\\s*(?:\\/\\s*d\\s*[a-z])?|\\(\\(d\\s*'+name+'\\)\\/\\(d\\s*[a-z]\\)\\))\\s*'+op,'i').test(assignmentText(text));
}
