// Pri Learning · the annotated-working panel's content, as plain data.
//
// Built from what the attempt already holds after it was marked:
//   · stepReport — Step Check's verdict on every line (the server's, for a
//     signed-in attempt; it is the same deterministic engine);
//   · lines — the lines that were checked (for handwriting, the reading the
//     student confirmed);
//   · receipt — the marks the server committed (attestedGrade), or null;
//   · solution — the released worked solution, after resolution only.
//
// It names the rule each checked step used (engine/stepJustify.js), but it
// never decides a mark: `marks` is the receipt copied as-is, and the criteria
// rows carry evidence (which lines show a method), never a mark. Every
// sentence is a fact the engine established; nothing is praise.
import { annotateWorking } from '../engine/stepJustify.js';

const MAX_LINES = 40;
// Optional per-line fields the engine may add: a specific comment (any line) and, on a wrong line, what changed, why it is wrong,
// the line it comes from (1-based), a quick check and a closing sentence about what was kept. Absent: null, nothing invented.
const clip = (v, n = 400) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
// Engine field names (task/first-wrong-step): a wrong line's detail is `diagnosis` { whatChanged, whyWrong, errorType, corrected, fromLine, check, kept, comment };
// a ticked line's "what you did right" sentence is `how`. The older top-level `comment`, `corrected` and `note` are the fallbacks.
const factsOf = l => { const d = l?.diagnosis || {}; const from = Number.isInteger(d.fromLine) ? d.fromLine : l?.fromLine; return { whatChanged: clip(d.whatChanged ?? l?.whatChanged), whyWrong: clip(d.whyWrong ?? l?.whyWrong), fromLine: Number.isInteger(from) && from >= 1 ? from : null, check: clip(d.check ?? l?.check), kept: clip(d.kept ?? l?.kept) }; };
// `firstBreak` is the zero-based index; `firstBreakLine` is the same line, one-based.
const breakIndexOf = r => (Number.isInteger(r?.firstBreak) && r.firstBreak >= 0 ? r.firstBreak : Number.isInteger(r?.firstBreakLine) && r.firstBreakLine >= 1 ? r.firstBreakLine - 1 : null);
const commentOf = l => clip(l?.diagnosis?.comment ?? l?.how ?? l?.comment, 300);
const correctedOf = l => clip(l?.diagnosis?.corrected ?? l?.corrected ?? l?.correctedLine, 200);

// An AI line check on a line the engine left open (server/platform/aiLineCheck): { verdict: 'checked'|'doubt', comment, generic, corrected? }.
// It is a comment on a line the engine did not judge; it never makes a line "checked".
const aiOf = l => {
  const a = l?.ai;
  if (!a || (a.verdict !== 'checked' && a.verdict !== 'doubt') || typeof a.comment !== 'string' || !a.comment) return null;
  return { verdict: a.verdict, comment: a.comment.slice(0, 200), generic: a.generic === true, corrected: typeof a.corrected === 'string' && a.corrected ? a.corrected.slice(0, 120) : null };
};
// An AI model's words for a line the ENGINE decided (server/platform/aiLineCheck/feedback.js): the engine's verdict and reason are unchanged; this only says what the line did.
const aiExplainOf = l => (typeof l?.aiComment?.comment === 'string' && l.aiComment.comment ? l.aiComment.comment.slice(0, 200) : null);
// The page-level feedback the AI wrote (the Examiner's note, the mark justification, how to fix it), already guarded on the server.
export const aiFeedbackOf = r => {
  const f = r?.aiFeedback;
  if (!f || typeof f !== 'object') return null;
  const note = typeof f.note === 'string' && f.note.trim() ? f.note.trim().slice(0, 900) : null;
  const justification = (Array.isArray(f.markJustification) ? f.markJustification : []).filter(x => x && Number.isInteger(x.criterion) && typeof x.sentence === 'string').slice(0, 8).map(x => ({ criterion: x.criterion, sentence: x.sentence.slice(0, 260), source: x.source === 'ai' ? 'ai' : 'engine' }));
  const steps = Array.isArray(f.fixSteps) && f.fixSteps.length >= 2 ? f.fixSteps.filter(t => typeof t === 'string').slice(0, 6).map(t => t.slice(0, 160)) : null;
  const fallback = f.fixFallback === true && !steps;
  return note || justification.length || steps || fallback ? { label: typeof f.label === 'string' ? f.label : null, note, justification, steps, fallback } : null;
};
const aiStatus = (status, ai) => (ai && status === 'not-verified' ? (ai.verdict === 'checked' ? 'ai-checked' : 'ai-doubt') : status);

/** 6, 7, 8 → "6–8"; 2, 4 → "2, 4". */
export function lineRange(ns) {
  const out = [];
  for (let i = 0; i < ns.length; i += 1) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j += 1;
    out.push(j - i >= 2 ? `${ns[i]}–${ns[j]}` : j > i ? `${ns[i]}, ${ns[j]}` : `${ns[i]}`);
    i = j;
  }
  return out.join(', ');
}

/** 'LHS = RHS' of a released "prove that" solution, or null. */
export function proofStatementOf(solution) {
  const steps = Array.isArray(solution?.steps) ? solution.steps : [];
  if (!steps.some(s => Array.isArray(s?.rules))) return null;
  const lines = String(solution?.answerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  return lines.length >= 2 ? `${lines[0]} = ${lines[lines.length - 1]}` : null;
}

function mergeRules(steps) {
  const rules = [];
  let more = false, same = false, unnamed = false;
  for (const s of steps) {
    const j = s.justification;
    if (!j?.valid) continue;
    if (j.same) same = true;
    if (j.more) more = true;
    if (!j.rules.length && !j.same) unnamed = true;
    for (const r of j.rules) if (!rules.some(x => x.rule === r.rule)) rules.push(r);
  }
  return { rules: rules.slice(0, 2), more: more || rules.length > 2, same: same && !rules.length, unnamed: unnamed && !rules.length };
}

/**
 * @param {object} input { lines: string[], stepReport, receipt: { awarded, possible } | null,
 *   solution, readStates?: ('read'|'check'|'cant')[], source?: 'handwriting'|'typed' }
 * @returns {null | { cards, proof, summary, marks, criteria, jumps, source }}
 */
export function buildAnnotatedWorking({ lines, stepReport, receipt = null, solution = null, readStates = null, source = 'typed', attempt = null, page = false } = {}) {
  const report = Array.isArray(stepReport?.lines) ? stepReport.lines.slice(0, MAX_LINES) : null;
  if (!report || report.length < 2) return null;
  if (stepReport?.source === 'value-chain') return buildValueChainModel({ report, lines, stepReport, receipt, source, attempt });
  const texts = report.map((l, i) => String(l?.text ?? lines?.[i] ?? ''));
  const statement = proofStatementOf(solution);
  let ann;
  try { ann = annotateWorking(texts, statement ? { statement } : {}); } catch { return null; }
  // Only working whose lines are expressions is annotated: an equation or a
  // relation on any line is Step Check's other kinds, and stays with its report.
  if (ann.lines.filter(l => l.readable).length < 2) return null;
  // A line Step Check accepted whose '=' does not join equal expressions is an
  // equation (2x + 3 = 7), not a chain of equal expressions: not this panel's.
  // On the marked page (`page`: the student's own ink or photo) the same lines are judged one by one, as a value chain is: a fully
  // correct page of working that states equations is still a marked page, with a tick per line (launch QA 26 Nov 2026: it was
  // shown as a plain list). Elsewhere it stays with its report.
  if (ann.lines.some((a, i) => report[i]?.status === 'ok' && a.steps.some(s => report[s.fromLine]?.status === 'ok' && s.justification && s.justification.valid === false))) {
    return page ? buildValueChainModel({ report, lines, stepReport, receipt, source, attempt }) : null;
  }

  const firstBreak = report.findIndex(l => l?.status === 'break');
  const cards = report.map((l, i) => {
    const a = ann.lines[i] || { steps: [] };
    const merged = mergeRules(a.steps);
    const prevValid = a.steps.length > 0 && a.steps.every(s => s.justification?.valid);
    let status;
    if (readStates?.[i] === 'cant') status = 'unread';
    else if (l?.status === 'break' && i === firstBreak) status = 'first-error';
    else if (firstBreak >= 0 && i > firstBreak) status = prevValid ? 'follows' : 'not-verified';
    else if (l?.status === 'ok') status = 'checked';
    else status = 'not-verified';
    const from = a.steps[0]?.fromLine;
    const ai = aiOf(l);
    status = aiStatus(status, ai);
    return {
      n: i + 1, line: i, status, ai: status === 'ai-checked' || status === 'ai-doubt' ? ai : null,
      start: status === 'checked' && a.steps.length === 0,
      startSide: a.side || null,
      rules: status === 'checked' || status === 'follows' ? merged.rules : [],
      more: status === 'checked' && merged.more,
      same: status === 'checked' && merged.same,
      unnamed: status === 'checked' && merged.unnamed,
      followsFrom: status === 'follows' && Number.isInteger(from) ? from + 1 : null,
      diagnosis: status === 'first-error' ? (l.diagnosis || null) : null,
      note: status === 'first-error' ? (l.note || null) : null,
      previousText: status === 'first-error' && i > 0 && report[i - 1]?.status === 'ok' ? texts[i - 1] : null,
      text: texts[i],
      // the engine's display fields (engine/displayFields.js), as the value-chain cards below carry them: the class of the proof that ticked the line and the answer-bearing line
      tickClass: status === 'checked' && typeof l?.tickClass === 'string' ? l.tickClass : null,
      // a value stated with no working (engine/pageProofs4.js): neutral, but never counted as a checked line and never hidden from the summary
      stated: l?.context === true && l?.tickClass === 'stated-value',
      explain: status === 'checked' && l?.explain && typeof l.explain.short === 'string' ? l.explain : null, fact: status === 'checked' ? (l?.fact || null) : null, notRequired: status === 'checked' && l?.notRequired === true,
      answerLine: status === 'checked' && (l?.answerLine === true || (Number.isInteger(stepReport?.answerLine) && stepReport.answerLine === i && l?.status === 'ok')),
      corrected: status === 'first-error' ? correctedOf(l) : null,
      comment: commentOf(l), facts: status === 'first-error' ? factsOf(l) : null,
      aiExplain: aiExplainOf(l)
    };
  });

  const checked = cards.filter(c => c.status === 'checked').length;
  const jumps = cards.filter(c => c.unnamed && c.more).map(c => c.n);
  const named = new Set(cards.flatMap(c => c.rules.map(r => r.rule)));
  const proof = statement ? ann.proof : null;
  // "Every line was checked" is said only when every line is: a line Pri could not place, read or verify is not a checked line.
  const allChecked = cards.length > 0 && cards.every(c => c.status === 'checked');
  const noneChecked = checked === 0 && firstBreak < 0;
  const aiChecked = cards.filter(c => c.status === 'ai-checked').map(c => c.n), aiDoubt = cards.filter(c => c.status === 'ai-doubt').map(c => c.n);
  const plain = named.size === 0;   // no named rule: the sentence about named rules is dropped, not said as "0 were found"
  let summary;
  if (firstBreak >= 0) summary = { key: 'aw.summary.breaks', vars: { n: firstBreak + 1, checked } };
  else if (noneChecked) summary = { key: 'aw.summary.none', vars: { total: cards.length, checked } };
  else if (!allChecked) summary = { key: 'aw.summary.some', vars: { checked, total: cards.length } };
  else if (proof?.complete && proof.mode === 'meet') summary = { key: plain ? 'aw.summary.proofMeetPlain' : 'aw.summary.proofMeet', vars: { checked, rules: named.size } };
  else if (proof?.complete) summary = { key: plain ? 'aw.summary.proofDirectPlain' : 'aw.summary.proofDirect', vars: { checked, rules: named.size } };
  else if (proof) summary = { key: 'aw.summary.proofOpen', vars: { checked } };
  else summary = { key: plain ? 'aw.summary.allCheckedPlain' : 'aw.summary.allChecked', vars: { checked, rules: named.size } };

  // Evidence rows: the worked solution's steps that name the rule they use.
  const evidenceSteps = (Array.isArray(solution?.steps) ? solution.steps : []).filter(s => Array.isArray(s?.rules) && s.rules.length);
  const before = c => firstBreak < 0 || c.line < firstBreak;
  const criteria = evidenceSteps.map(s => {
    const linesSeen = cards.filter(c => before(c) && c.status === 'checked' && c.rules.some(r => s.rules.includes(r.rule))).map(c => c.n);
    // shown only in lines that follow from the first error: follow-through,
    // which is a teacher's decision and is not counted here
    const following = linesSeen.length ? [] : cards.filter(c => c.status === 'follows' && c.rules.some(r => s.rules.includes(r.rule))).map(c => c.n);
    return { text: s.h, lines: linesSeen, ...(following.length ? { followThrough: following } : {}) };
  });
  const followThrough = cards.filter(c => c.status === 'follows').map(c => c.n);
  if (proof) criteria.push({ text: null, kind: 'reaches-rhs', lines: proof.complete ? (proof.meetLines || [cards.length - 1]).map(i => i + 1) : [] });

  const marks = receipt && Number.isFinite(Number(receipt.awarded)) && Number(receipt.possible) > 0
    ? { awarded: Number(receipt.awarded), possible: Number(receipt.possible), receiptId: typeof receipt.id === 'string' && receipt.id ? receipt.id.slice(-8) : null } : null;
  const firstBreakIndex = breakIndexOf(stepReport);
  return { cards, proof, summary, marks, criteria, jumps, followThrough, source, firstBreakIndex, allChecked, noneChecked, aiChecked, aiDoubt, aiFeedback: aiFeedbackOf(stepReport), attempt: Number.isInteger(attempt) && attempt > 1 ? attempt : null };
}

/**
 * A value-chain report (engine/valueChain.js) already says, per line, what it established: the line is
 * given by the question, verified, a stated condition, wrong, unverified or unread. The cards follow
 * that state one for one, and the lines Pri could not verify share ONE reason (the model's
 * `unverified`) instead of repeating it on every card. The summary counts the lines honestly.
 */
function buildValueChainModel({ report: reportIn, stepReport, receipt, source, attempt }) {
  let report = reportIn;
  const STATUS = { given: 'checked', verified: 'checked', arithmetic: 'checked', condition: 'condition', wrong: 'first-error', unverified: 'not-verified', unread: 'unread', incomplete: 'incomplete' };
  // (a milestone tick added after the check carries no state: read it from its status)
  report = report.map(l => ({ ...l, state: l?.state === 'unverified' && l.status === 'ok' ? 'verified' : l?.state || (l?.status === 'ok' ? 'verified' : l?.status === 'break' ? 'wrong' : 'unverified') }));
  const firstBreak = report.findIndex(l => l?.state === 'wrong');
  const base = report.map(l => (l?.context === true && !['wrong', 'verified', 'given', 'arithmetic', 'unread'].includes(l?.state) ? 'condition' : STATUS[l?.state] || 'not-verified'));
  const cards = report.map((l, i) => ({
    n: i + 1, line: i, stated: l?.context === true && l?.tickClass === 'stated-value', status: aiStatus(base[i], aiOf(l)), ai: base[i] === 'not-verified' ? aiOf(l) : null,
    valueChain: l?.state || 'unverified', vcRule: typeof l?.valueChain?.rule === 'string' ? l.valueChain.rule : null,
    start: false, startSide: null, rules: [], more: false, same: false, unnamed: false, followsFrom: null,
    diagnosis: l?.state === 'wrong' ? (l.diagnosis || null) : null, note: l?.state === 'wrong' || l?.state === 'given' || l?.state === 'incomplete' || l?.state === 'arithmetic' || l?.state === 'verified' ? (l.note || null) : null,
    previousText: null, text: String(l?.text ?? ''), restated: l?.state === 'given' && l?.solutionMatch === true, restates: l?.restates === true, answerLine: l?.answerLine === true || (Number.isInteger(stepReport?.answerLine) && stepReport.answerLine === i && l?.status === 'ok'), tickClass: typeof l?.tickClass === 'string' ? l.tickClass : null, notRequired: l?.notRequired === true, followsFromError: l?.followsFromError === true ? (Number.isInteger(l.followsFrom) ? l.followsFrom : true) : null, fact: l?.fact || null, explain: l?.explain && typeof l.explain.short === 'string' ? l.explain : null, how: l?.how || null,
    corrected: l?.state === 'wrong' ? correctedOf(l) : null,
    comment: commentOf(l), facts: l?.state === 'wrong' ? factsOf(l) : null,
    aiExplain: aiExplainOf(l)
  }));
  const summaryOf = stepReport.summary || {};
  const unverified = cards.filter(c => c.status === 'not-verified' || c.status === 'unread').map(c => c.n);
  const checked = cards.filter(c => c.status === 'checked').length;
  const aiChecked = cards.filter(c => c.status === 'ai-checked').map(c => c.n), aiDoubt = cards.filter(c => c.status === 'ai-doubt').map(c => c.n);
  const total = cards.length;
  // Every tick only says the line is true as written: the headline must not say "checked" (it is not checked as the right step).
  const onlyArithmetic = checked > 0 && firstBreak < 0 && cards.every(c => c.status === 'checked' && c.valueChain === 'arithmetic');
  const mixedAll = checked > 0 && firstBreak < 0 && !onlyArithmetic && cards.every(c => c.status === 'checked') && cards.some(c => c.valueChain === 'arithmetic');
  const summary = firstBreak >= 0 ? { key: 'aw.summary.breaksSome', vars: { n: firstBreak + 1, checked, total } }
    : onlyArithmetic ? { key: 'aw.summary.arithmeticAll', vars: { total, checked } }
    : mixedAll ? { key: 'aw.summary.mixedAll', vars: { total, checked } }
    : checked === 0 ? { key: 'aw.summary.none', vars: { total, checked } }
    : (unverified.length || aiChecked.length || aiDoubt.length || cards.some(c => c.status === 'incomplete')) ? { key: 'aw.summary.some', vars: { checked, total } }
      : { key: 'aw.summary.valueAll', vars: { checked, total } };
  return {
    firstBreakIndex: breakIndexOf(stepReport),
    cards, proof: null, summary, marks: receipt && Number.isFinite(Number(receipt.awarded)) && Number(receipt.possible) > 0 ? { awarded: Number(receipt.awarded), possible: Number(receipt.possible), receiptId: typeof receipt.id === 'string' && receipt.id ? receipt.id.slice(-8) : null } : null,
    criteria: [], jumps: [], followThrough: [], source, attempt: Number.isInteger(attempt) && attempt > 1 ? attempt : null,
    allChecked: unverified.length === 0 && aiChecked.length === 0 && aiDoubt.length === 0 && firstBreak < 0 && !cards.some(c => c.status === 'incomplete'),
    aiChecked, aiDoubt, aiFeedback: aiFeedbackOf(stepReport),
    noneChecked: checked === 0 && firstBreak < 0,
    onlyArithmetic, mixedAll,
    unverified: unverified.length ? { lines: unverified, reason: summaryOf.reason || null } : null
  };
}
