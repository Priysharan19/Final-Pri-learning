p = 'client/src/engine/pageProofs3.js'
s = open(p).read()

def rep(old, new, count=1):
    global s
    assert old in s, old[:70]
    s = s.replace(old, new, count)

# (b) dead code
rep("      let v = NaN; try { v = evaluate(n.arg, {}); } catch { v = NaN; }\n      if (!hasPi(n.arg) && v !== 0) { ok = false; return; }",
    "      let v; try { v = evaluate(n.arg, {}); } catch { v = NaN; }\n      if (!hasPi(n.arg) && v !== 0) { ok = false; return; }")
rep("      let v = NaN; try { v = evaluate(n.arg, env); } catch { v = NaN; }\n      const hasPi",
    "      let v; try { v = evaluate(n.arg, env); } catch { v = NaN; }\n      const hasPi")
s = s.replace("let x = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), dp = 1;", "let x = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), dp;")
rep("const PEQ = /([A-Za-z])\\^\\((-?\\d+)\\)|(?<![A-Za-z])([A-Za-z])(?![A-Za-z\\^(])/;\n", "")

# (a) the angle mode, from the prompt
rep("""const WINDOW = 30, GRID = 24000;""", """const WINDOW = 30, GRID = 24000, WINDOW_DEG = 720;
/**
 * The unit a question's angles are in, from the PROMPT alone: 'deg' (a degree sign or the word "degrees", and no radians), 'rad' (a π or the word "radians", and no degrees),
 * null when the prompt says neither or both. A bare number as a solution of a trigonometric equation (`x = 30`) is read only under a known mode; with an unknown mode it is a note.
 */
export function angleModeOf(prompt) {
  const t = String(prompt ?? '');
  const deg = /°|\\\\circ|\\bdegrees?\\b/i.test(t), rad = /π|\\\\pi\\b|\\bradians?\\b/i.test(t);
  return deg && !rad ? 'deg' : rad && !deg ? 'rad' : null;
}
const hasPiNode = n => !!n && typeof n === 'object' && (n.t === 'const' && n.v === 'pi' || ['l', 'r', 'v', 'arg'].some(k => hasPiNode(n[k])) || (Array.isArray(n.args) && n.args.some(hasPiNode)));
/** Does a trigonometric function in the tree take an argument that holds the letter (so its unit is the question's angle mode)? 'pi' when one of them also holds a π. */
function trigOfLetter(node, v) {
  let found = false, withPi = false;
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'call' && TRIG.has(n.fn) && n.arg && variablesOf(n.arg).has(v)) { found = true; if (hasPiNode(n.arg)) withPi = true; }
    for (const k of ['l', 'r', 'v', 'arg']) walk(n[k]);
    if (Array.isArray(n.args)) n.args.forEach(walk);
  };
  walk(node);
  return found ? (withPi ? 'pi' : 'letter') : null;
}
/** The tree with the argument of every trigonometric function of the letter read in degrees (multiplied by π/180). */
function inDegrees(node, v) {
  if (!node || typeof node !== 'object') return node;
  const o = Array.isArray(node) ? node.map(x => inDegrees(x, v)) : { ...node };
  if (Array.isArray(node)) return o;
  for (const k of ['l', 'r', 'v', 'arg']) if (o[k] && typeof o[k] === 'object') o[k] = inDegrees(o[k], v);
  if (Array.isArray(o.args)) o.args = o.args.map(x => inDegrees(x, v));
  if (o.t === 'call' && TRIG.has(o.fn) && o.arg && variablesOf(node.arg).has(v)) o.arg = { t: 'bin', op: '/', l: { t: 'bin', op: '*', l: o.arg, r: { t: 'const', v: 'pi' } }, r: { t: 'num', v: 180, s: '180' } };
  return o;
}""")

rep("function equationOf(text) {", "function equationOf(text, mode = null) {")
rep("""  if (vs.length !== 1 || /^(?:pi|theta|alpha|beta)$/.test(vs[0]) && false) return null;
  if (!trigUnitsFixedOrVar(l) || !trigUnitsFixedOrVar(r)) return null;
  const v = vs[0];
""", """  if (vs.length !== 1) return null;
  const v = vs[0];
  // a trigonometric function of the letter has a unit: the question's angle mode, or nothing is read (a bare number is then a note, never a tick)
  const tl = trigOfLetter(l, v), tr = trigOfLetter(r, v), trig = tl || tr;
  if (trig && mode === null) return null;
  if (trig && mode === 'deg') { if (tl === 'pi' || tr === 'pi') return null; l = inDegrees(l, v); r = inDegrees(r, v); }
""")
rep("  return { v, f, l, r, text: t };\n}", "  return { v, f, l, r, text: `${mode === 'deg' && trig ? 'deg:' : ''}${t}`, win: mode === 'deg' && trig ? WINDOW_DEG : WINDOW, deg: mode === 'deg' && !!trig };\n}")
rep("""// a trigonometric function of the one letter (sin x, cos 2x, tan θ) is read in radians, as every NSW Year 11-12 equation in x is: only a degree sign in the line changes that, and a degree sign was turned into radians above
const trigUnitsFixedOrVar = () => true;
""", "")
rep("const rootsCached = e => { if (!rootLists.has(e.text)) { if (rootLists.size > 400) rootLists.clear(); rootLists.set(e.text, rootsOf(e.f)); } return rootLists.get(e.text); };",
    "const rootsCached = e => { if (!rootLists.has(e.text)) { if (rootLists.size > 400) rootLists.clear(); rootLists.set(e.text, rootsOf(e.f, -e.win, e.win, e.win === WINDOW ? GRID : GRID * 4)); } return rootLists.get(e.text); };")
rep("export function equationRelation(above, line) {\n  const A = equationOf(above), B = equationOf(line);\n  if (!A || !B || A.v !== B.v) return null;",
    "export function equationRelation(above, line, mode = null) {\n  const A = equationOf(above, mode), B = equationOf(line, mode);\n  if (!A || !B || A.v !== B.v || A.win !== B.win) return null;")
rep("  if (sameRoots(ra, rb)) return { kind: 'same', count: ra.length, v: A.v };", "  if (sameRoots(ra, rb)) return { kind: 'same', count: ra.length, v: A.v, win: A.win, deg: A.deg };")
rep("A.text.replace(/\\s+/g, '') === B.text.replace(/\\s+/g, '')", "A.text.replace(/\\s+/g, '') === B.text.replace(/\\s+/g, '')")

# degrees in the domain and the listed values
rep("export function domainOfPrompt(prompt, v) {", "export function domainOfPrompt(prompt, v, deg = false) {")
rep("""    const t = sp.replace(/\\\\leqslant|""", """    const t = (deg ? sp.replace(/\\^\\{?\\\\circ\\}?|°/g, '') : sp).replace(/\\\\leqslant|""")
rep("export function listedSolutions(above, text, domFor) {\n  const A = equationOf(above); if (!A) return null;\n  const dom = typeof domFor === 'function' ? domFor(A.v) : domFor;",
    "export function listedSolutions(above, text, domFor, mode = null) {\n  const A = equationOf(above, mode); if (!A) return null;\n  const dom = typeof domFor === 'function' ? domFor(A.v, A.deg) : domFor;")
rep("  for (const piece of listTxt.split(',')) { const r = valueOfSide(piece.trim()); if (!r) return null; vals.push(r.v); }",
    "  // in a question of degrees a value is a number of degrees (`30` or `30°`); a value written with π is a radian one, which a degrees question does not allow\n  for (const piece of listTxt.split(',')) { const txt = piece.trim(); if (A.deg && /π|\\bpi\\b/i.test(txt)) return null; const r = valueOfSide(A.deg ? txt.replace(/°/g, '') : txt); if (!r) return null; vals.push(r.v); }")
rep("  let L; try { if (ambiguousForms(radians(lhs) ?? '').length) return null; L = parse(normalize(radians(lhs))); } catch { return null; }",
    "  let L; try { const lt = A.deg ? lhs.replace(/°/g, '') : radians(lhs); if (ambiguousForms(lt ?? '').length) return null; L = parse(normalize(lt)); } catch { return null; }")
rep("  const roots = rootsOf(A.f, dom.lo, dom.hi, 16000);", "  const roots = rootsOf(A.f, dom.lo, dom.hi, A.deg ? 64000 : 16000);")
rep("domFor: v => { if (!doms.has(v)) doms.set(v, safe(() => domainOfPrompt(key, v))); return doms.get(v); } };",
    "mode: angleModeOf(key), domFor: (v, deg = false) => { const k = deg ? `${v}|deg` : v; if (!doms.has(k)) doms.set(k, safe(() => domainOfPrompt(key, v, deg))); return doms.get(k); } };")
rep("  const { ask, integ, tri, domFor } = factsOf(q.prompt);", "  const { ask, integ, tri, domFor, mode } = factsOf(q.prompt);")
rep("listedSolutions(String(prev.text ?? ''), text, domFor);", "listedSolutions(String(prev.text ?? ''), text, domFor, mode);")
rep("equationRelation(String(prev.text ?? ''), text);", "equationRelation(String(prev.text ?? ''), text, mode);")
rep("(${r.count} in all between -${WINDOW} and ${WINDOW})", "(${r.count} in all between -${r.win} and ${r.win}${r.deg ? ' degrees' : ''})")
open(p, 'w').write(s)

p = 'server/test/page-proofs3-mutation-check.mjs'
s = open(p).read()
s = s.replace("const { markerView } = await import('../platform/markerOps.js');\n", "")
open(p, 'w').write(s)
