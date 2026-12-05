// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the follow-up request (POST /v1/practice/:id/feedback)
//
// The mark NEVER waits for the AI. The submit reply is the engine's, exactly as it is with the layer off; it carries one flag, `aiFeedbackPending`, when feedback may
// follow. The client then asks for it here, after the commit, off the submit's request path. This service:
//   · refuses (the route answers 404) when the layer is off, the edition is not Prithagoras, the question is not this account's, was not submitted and marked,
//     is in a sealed mode, or has no lines to comment on;
//   · returns the stored feedback if it exists (so a re-opened page never changes), else computes it ONCE (concurrent requests share one provider call), checks
//     the same budgets as before, stores it with the attempt (idempotency_keys scope `practice-ai-feedback`, covered by export and deleted with the account)
//     and returns it;
//   · on any failure returns "none" (cached briefly): the student keeps exactly the page they had.
// ─────────────────────────────────────────────────────────────────────────────
import { aiLineCheckEnabled, runAiLineCheck, applyAiLineCheck, nonBlankLines, LAYER_VERSION } from './index.js';
import { reserveLineCheck } from './budget.js';

export const FEEDBACK_SCOPE = 'practice-ai-feedback';
export const NO_FEEDBACK_TTL_MS = 10 * 60 * 1000;
const inflight = new Map();

/** Why this attempt gets no AI feedback, or null. `q` is the issued question, `reply` the stored grade reply. */
export function feedbackRefusal({ env, q, reply }) {
  if (!aiLineCheckEnabled(env)) return 'off';
  if (!q || !reply) return 'not-found';
  if (!['practice', 'task'].includes(q._practiceMode || 'practice')) return 'sealed';
  if (['mcq', 'graph-sketch', 'manual'].includes(q.answerType)) return 'no-lines';
  if (reply.resolved !== true || reply.invalid === true || reply.workingNotRead === true) return 'not-marked';
  const lines = Array.isArray(reply.stepReport?.lines) ? reply.stepReport.lines : [];
  if (!lines.length) return 'no-lines';
  return null;
}

/** Will this reply be followed by AI feedback? (The one flag the submit reply carries.) */
export const feedbackMayFollow = ({ env, q, reply }) => feedbackRefusal({ env, q, reply }) === null;

/** The engine's award data from the stored reply (what the layer may compare its sentences with). */
export function marksOfReply(reply) {
  const items = reply?.methodCriteria?.items;
  return {
    awarded: Number(reply?.marksEarned ?? 0), possible: Number(reply?.marksPossible ?? 0),
    rows: Array.isArray(items) && reply?.methodScheme?.paid ? items.map(i => ({ text: String(i.text ?? ''), marks: Number(i.marks) || 0, awarded: i.awarded === true, lines: Array.isArray(i.lines) ? i.lines : [], reason: String(i.reason ?? '') })) : null
  };
}

/**
 * Feedback for one attempt. `fetchImpl` is the provider (tests pass a fake). Returns { status: 'ready', stepReport, version } or { status: 'none' }.
 * Never throws.
 */
export async function feedbackForAttempt({ db, accountId, qid, q, reply, reference, env = process.env, now = Date.now(), maxAge, fetchImpl = globalThis.fetch }) {
  const held = await db.get('SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope=? AND key=? AND expires_at>?', [accountId, FEEDBACK_SCOPE, qid, now]);
  if (held) {
    try {
      const cached=JSON.parse(held.response_json);
      // Feedback from a superseded verifier is not safe to replay. Retain
      // the record for audit/export; no automatic paid recomputation.
      if (cached.status==='ready' && cached.version!==LAYER_VERSION) return {status:'none'};
      return cached;
    } catch { /* recompute */ }
  }
  const id = `${accountId}:${qid}`;
  if (inflight.has(id)) return inflight.get(id);
  const job = (async () => {
    let out = { status: 'none' };
    try {
      const working = (reply.stepReport.lines || []).map(l => String(l?.text ?? '')).filter(t => t.trim()).join('\n');
      const key = q.answerType === 'numeric' && Number.isFinite(Number(q.answer?.value)) ? { kind: 'numeric', value: Number(q.answer.value) } : null;
      const marks = marksOfReply(reply);
      const result = await runAiLineCheck({
        question: q, questionId: qid, working, report: reply.stepReport, reference, env, marks, fetchImpl,
        answer: { key, correct: reply.correct === true, submitted: null },
        reserve: () => reserveLineCheck(db, { accountId, env, now })
      });
      if (result) {
        const folded = applyAiLineCheck({ report: reply.stepReport, result, working, marksFinal: { awarded: marks.awarded, possible: marks.possible } });
        if (folded && folded !== reply.stepReport) out = { status: 'ready', version: result.version, stepReport: folded };
      }
    } catch { out = { status: 'none' }; }
    const keep = out.status === 'ready' ? (maxAge ?? 400 * 24 * 3600 * 1000) : NO_FEEDBACK_TTL_MS;
    try {
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id,scope,key) DO NOTHING",
        [accountId, FEEDBACK_SCOPE, qid, JSON.stringify(out), '', now, now + keep]);
    } catch { /* an unstored result is recomputed next time, within the budgets */ }
    return out;
  })();
  inflight.set(id, job);
  try { return await job; } finally { inflight.delete(id); }
}

export { nonBlankLines };
