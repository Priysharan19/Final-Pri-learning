p = 'client/src/components/attemptEvidence.js'
s = open(p).read()
s = s.replace("import { reconcileLostRows } from '../engine/markExplanation.js';", "import { reconcileLostRows } from '../engine/markExplanation.js';\nimport { EDITION } from '../platform/edition.js';", 1)
open(p, 'w').write(s)

p = 'client/src/i18n/strings.au.js'
s = open(p).read()
anchor = "  'verifiedMarks.notOfficial':"
add = """  // The marked page and the lines summary below it speak the same words: a statement (the question restated, a condition, a heading) is neither checked nor "not verified".
  'verdict.workingWhichNeutralAll': 'Lines checked: {checked}. Lines {neutral} restate the question, give a condition or head the working, so there was nothing in them to check.',
  'verdict.workingWhichNeutralRest': 'Lines checked: {checked}. Lines {neutral} restate the question, give a condition or head the working. Not verified: {rest}.',
  'verdict.workingWhichNeutralUnread': 'Lines checked: {checked}. Lines {neutral} restate the question, give a condition or head the working. Could not be read as maths: {unread}.',
  'verdict.workingWhichNeutralMixed': 'Lines checked: {checked}. Lines {neutral} restate the question, give a condition or head the working. Could not be read as maths: {unread}. Not verified: {rest}.',
  'verifiedMarks.finalAcceptedAllChecked': 'Final answer accepted. Every line of your working was checked, or restates the question or gives a condition.',
"""
assert anchor in s
s = s.replace(anchor, add + anchor, 1)
open(p, 'w').write(s)

p = 'client/src/components/VerifiedMarkBreakdown.jsx'
s = open(p).read()
s = s.replace("import { verifiedMarkBreakdown } from './verifiedMarkRows.js';", "import { verifiedMarkBreakdown } from './verifiedMarkRows.js';\nimport { everyLineAccountedFor } from './attemptEvidence.js';", 1)
s = s.replace("{t(evidence.finalAnswer === 'accepted' ? 'verifiedMarks.finalAccepted' : 'verifiedMarks.finalNotAccepted')}", "{t(evidence.finalAnswer === 'accepted' ? (everyLineAccountedFor(result.stepReport) ? 'verifiedMarks.finalAcceptedAllChecked' : 'verifiedMarks.finalAccepted') : 'verifiedMarks.finalNotAccepted')}", 1)
open(p, 'w').write(s)
