p = 'client/src/components/attemptEvidence.js'
s = open(p).read()

old = """  if (report.source === 'value-chain') {
    const at = pred => report.lines.flatMap((l, i) => (pred(l) ? [i + 1] : []));
    return { kind: 'some', ok, total, which: {
      checked: at(l => l.status === 'ok'),
      unread: at(l => l.status !== 'ok' && l.unreadable === true),
      rest: at(l => l.status !== 'ok' && l.unreadable !== true)
    } };
  }
  return { kind: 'some', ok, total };
}"""
new = """  if (report.source === 'value-chain' || (edition === 'prithagoras' && report.lines.some(statedContext))) {
    const at = pred => report.lines.flatMap((l, i) => (pred(l) ? [i + 1] : []));
    // Prithagoras: a line the engine recognised as a STATEMENT (the question restated, a condition the question gives, a heading) is neither checked nor
    // "not verified": there is nothing in it to check, and the marked page says so. The other edition's wording is unchanged.
    const neutral = edition === 'prithagoras' ? at(l => l.status !== 'ok' && statedContext(l)) : [];
    return { kind: 'some', ok, total, which: {
      checked: at(l => l.status === 'ok'),
      unread: at(l => l.status !== 'ok' && l.unreadable === true),
      rest: at(l => l.status !== 'ok' && l.unreadable !== true && !(edition === 'prithagoras' && statedContext(l))),
      ...(neutral.length ? { neutral } : {})
    } };
  }
  return { kind: 'some', ok, total };
}

/** A line the engine recognised as a stated context (never a step): the question restated, a condition the question gives, a heading. */
const statedContext = l => !!l && l.status === 'note' && l.context === true && l.unreadable !== true && l.unread !== true;

/**
 * True when every line of a marked page is a tick or a stated context: nothing is left "not checked" and nothing is wrong. Prithagoras only; the other
 * edition keeps its caution. The answer card says so instead of the general caution that full marks do not mean every line was verified.
 */
export function everyLineAccountedFor(stepReport, edition = EDITION) {
  if (edition !== 'prithagoras' || !stepReport || !Array.isArray(stepReport.lines) || stepReport.lines.length < 2) return false;
  return stepReport.lines.every(l => !!l && (l.status === 'ok' || statedContext(l))) && stepReport.lines.some(l => l.status === 'ok');
}"""
assert old in s
s = s.replace(old, new)

s = s.replace("export function workingEvidence({ res, submitted } = {}) {", "export function workingEvidence({ res, submitted, edition = EDITION } = {}) {")

old2 = """    if (!unread.length && !rest.length) return Array.isArray(evidence.which.arithmetic)"""
new2 = """    const { neutral } = evidence.which;
    if (Array.isArray(neutral) && neutral.length) {
      const nv = { ...vars, neutral: neutral.join(', ') };
      return { key: !unread.length && !rest.length ? 'verdict.workingWhichNeutralAll' : unread.length && rest.length ? 'verdict.workingWhichNeutralMixed' : unread.length ? 'verdict.workingWhichNeutralUnread' : 'verdict.workingWhichNeutralRest', vars: nv };
    }
    if (!unread.length && !rest.length) return Array.isArray(evidence.which.arithmetic)"""
assert old2 in s
s = s.replace(old2, new2)
open(p, 'w').write(s)
