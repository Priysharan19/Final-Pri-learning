p = 'client/src/engine/stepExplain.js'
s = open(p).read()
old = """    const r = explainStep({ above: String(p.text ?? ''), line: String(l.text ?? '') });
    return r ? { kind: r.kind, named: r.named, short: r.short, sentence: r.sentence, segs: r.segs } : null;
  });"""
new = """    const r = p ? explainStep({ above: String(p.text ?? ''), line: String(l.text ?? '') }) : null;
    if (r) return { kind: r.kind, named: r.named, short: r.short, sentence: r.sentence, segs: r.segs };
    return bothSidesOf(String(l.text ?? ''));
  });"""
assert old in s
s = s.replace(old, new)
old2 = """    let j = i - 1;
    while (j >= 0 && lines[j] && lines[j].context === true) j--;
    const p = j >= 0 ? lines[j] : null;
    if (!p || p.status === 'break' || p.unreadable || p.unread) return null;"""
new2 = """    let j = i - 1;
    while (j >= 0 && lines[j] && lines[j].context === true) j--;
    let p = j >= 0 ? lines[j] : null;
    // a line with no usable parent is still a fact about ITSELF when its own sides are numbers that come to one value
    if (p && (p.status === 'break' || p.unreadable || p.unread)) p = null;"""
assert old2 in s
s = s.replace(old2, new2)
helper = """/** `5040/12 = 420`: every side is a number and they all come to one value. The sentence says exactly that. null otherwise. */
function bothSidesOf(text) {
  try {
    const cur = sidesOf(text);
    if (!cur || cur.cont || cur.sides.length < 2 || cur.seps.some(x => (x || '=') !== '=')) return null;
    const trees = cur.sides.map(astOf);
    if (trees.some(t => !t || !closed(t))) return null;
    const vals = trees.map(valueOf);
    if (vals.some(v => v === null || !Number.isFinite(v)) || !vals.every(v => close(v, vals[0]))) return null;
    const shownV = fmtValue(vals[0]);
    return { kind: 'both-sides', named: true, short: `Both sides come to ${shownV}`, sentence: `Both sides of this line come to $${shownV}$.`, segs: [{ t: 'text', v: `Both sides come to ${shownV}` }] };
  } catch { return null; }
}
const fmtValue = v => { const r = Math.round(v * 1e9) / 1e9; return String(Object.is(r, -0) ? 0 : r).replace(/^-/, '\\u2212'); };
const NO_EXPLAIN = new Set("""
s = s.replace("const NO_EXPLAIN = new Set(", helper, 1)
open(p, 'w').write(s)
