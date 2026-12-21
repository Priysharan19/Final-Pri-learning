// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · the guest trial, device side (ADR-0003)
//
// Five typed or multiple-choice questions a day for a visitor with no account.
// Everything that matters is the server's: it mints the anonymous token (an
// HttpOnly cookie this code never sees), chooses and seals each question,
// marks each answer and counts. This module only carries the CSRF value the
// session reply names, in memory, and turns the server's refusals into the
// handful of states the screen has words for.
//
// It never marks, never reads a key, never touches the on-device engine, never
// stores an answer, and is not offered inside a native shell (whose cookie and
// CSRF jar is the shell's own, ADR-0003 item 7).
// ─────────────────────────────────────────────────────────────────────────────
import { cloud, cloudAvailable, nativeCloudAvailable } from '../platform/cloudTransport.js';
import { priNative } from '../platform/native/index.js';

let session = null;

/** Whether the first screen may be the guest trial: a browser with a reachable server, never a native shell. */
export function guestTrialAvailable() {
  try { return typeof window !== 'undefined' && !priNative.isNativeShell() && !nativeCloudAvailable() && cloudAvailable(); }
  catch { return false; }
}

const reason = error => {
  const code = error?.code;
  if (code === 'GUEST_LIMIT_REACHED') return 'limit';
  if (code === 'GUEST_ADDRESS_LIMIT') return 'address';
  if (code === 'GUEST_BUSY') return 'busy';
  if (code === 'GUEST_SIGN_UP_REQUIRED' || error?.status === 402) return 'account';
  if (code === 'GUEST_NO_QUESTION' || code === 'PRACTICE_BANK_OUTSIDE_CURRICULUM') return 'none';
  if (code === 'GUEST_QUESTION_EXPIRED') return 'expired';
  if (code === 'GUEST_TOO_FAST') return 'fast';
  if (code === 'MARKING_BUSY') return 'marking-busy';
  if (code === 'GUEST_ALREADY_ANSWERED') return 'answered';
  if (code === 'GUEST_NOT_ANSWERED' || code === 'GUEST_STEP_ORDER' || code === 'GUEST_NO_STEPS') return 'steps';
  return 'offline';
};

/** Start or resume the trial on this device: { limit, remaining }. */
export async function startGuest() {
  const out = await cloud.guestStart();
  session = { csrf: out.csrf, limit: out.limit, remaining: out.remaining };
  return { limit: out.limit, remaining: out.remaining };
}

// One restart when the token has lapsed (a day passed with the page open).
async function withSession(call) {
  if (!session) await startGuest();
  try { return await call(session.csrf); }
  catch (error) {
    if (error?.status === 401 || error?.code === 'CSRF_REJECTED') { await startGuest(); return call(session.csrf); }
    throw error;
  }
}

/** Retry at most four distinct same-cell targets. A similar-question ticket
 * must only be sent to its original generator and difficulty (server binding).
 * A quota, network or account refusal must never trigger another request.
 */
export async function askGuestTargets(targets, {curriculum, form, like, originalTarget} = {}, request = askGuest) {
  const none = () => Object.assign(new Error('not offered'), {reason:'none'});
  const allowed = like ? targets.filter(t => t.generator === originalTarget?.generator && t.difficulty === originalTarget?.difficulty) : targets;
  const seen = new Set();
  let refusal = none();
  for (const target of allowed) {
    const key = target.generator + ':' + target.difficulty;
    if (seen.has(key)) continue;
    if (seen.size >= 4) break;
    seen.add(key);
    try {
      const out = await request({generator:target.generator,difficulty:target.difficulty,curriculum,form,like});
      return {...out,target};
    } catch (error) {
      if (error.reason !== 'none') throw error;
      refusal = error;
    }
  }
  throw refusal;
}

/** Only offer the alternative for the exact failed fresh picker selection.
 * A bounded search is not proof of absence; switching form requires a new,
 * explicit visitor action and never changes the curriculum cell. */
export function alternateGuestChoice(current, failed) {
  if (!current || !failed || !['typed', 'choice'].includes(current.form)) return null;
  if (!['year', 'course', 'chapter', 'difficulty', 'form'].every(k => current[k] === failed[k])) return null;
  return { ...current, form: current.form === 'typed' ? 'choice' : 'typed' };
}

/** One question: { question, sealed, remaining, limit } or throws { reason }. */
export async function askGuest({ generator, difficulty, curriculum, form, like }) {
  try {
    const out = await withSession(csrf => cloud.guestQuestion({ generator, difficulty, curriculum, form, ...(typeof like === 'string' ? { like } : {}) }, csrf));
    session.remaining = out.remaining;
    return out;
  } catch (error) { throw Object.assign(new Error('guest question refused'), { reason: reason(error), resetAt: error?.resetAt }); }
}

/** One verdict: { resolved, correct, answer, remaining } | { resolved: false, retry, step, shown, total } | { invalid } or throws { reason }. */
export async function answerGuest({ sealed, answer }) {
  try {
    const out = await withSession(csrf => cloud.guestAnswer({ sealed, answer }, csrf));
    if (typeof out?.remaining === 'number') session.remaining = out.remaining;
    return out;
  } catch (error) { throw Object.assign(new Error('guest answer refused'), { reason: reason(error) }); }
}

export const guestRemaining = () => session?.remaining ?? null;

/** The worked step after the ones shown (the server releases them in order): { step, shown, total } or, past the last, { answer, resolved }. Throws { reason }. */
export async function stepsGuest({ sealed, step }) {
  try {
    const out = await withSession(csrf => cloud.guestSteps({ sealed, step }, csrf));
    if (typeof out?.remaining === 'number') session.remaining = out.remaining;
    return out;
  } catch (error) { throw Object.assign(new Error('guest step refused'), { reason: reason(error) }); }
}
