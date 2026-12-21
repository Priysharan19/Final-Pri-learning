// Pri Learning · cloud restore — remote learning events into the local stores
//
// A student who signs into an existing account on a new device used to get
// their profile and bookmarks back and nothing else: syncWorker cached the other
// devices' practice events in the `device` store and never wrote them into the
// ratings/attempts/reviews/activity stores the product reads. This module is
// where a pulled append-only learning event becomes local learning state.
//
// Rules this keeps:
//   · The deterministic engine decides. A remote event carries facts about one
//     answer (which idea, how hard, right or wrong, how much help, when). The
//     rating, the FSRS review schedule and the streak calendar are re-derived
//     here with the same engine functions resolve() in backend.js uses — the
//     event's own `ratingAfter` is recorded on the attempt row as history and
//     never written into a rating row.
//   · Exactly once. Every restored row carries a key derived from the cloud
//     event id (`<pid>:remote:<eventId>`), and the attempt is written with an
//     exclusive `add` inside one atomic batch with the rating/review/activity
//     puts. A second pull of the same event collides on that key and changes
//     nothing. The caller filters this device's own events first; a reinstall
//     under a new device id that pulls its own old events lands here with
//     empty stores, which is exactly a restore.
//   · Privacy boundary unchanged. Only the append-only learning kinds the
//     generic replica already carries are applied (practice, exam, Rush,
//     Match). Shared class/assignment records never enter through here.

import { originalProofFromGradeEvent } from './restoredOriginalProof.js';
import { add, atomicBatch, byIndex, get, put } from '../local/idb.js';
import { withMutationLock } from '../local/mutationLock.js';
import { dayKey, timezoneOf } from '../lib/locale.js';
import { START_RATING, gradeFor, scheduleReview, updateRating, xpFor } from '../engine/adaptive.js';
import { indiaNameOf } from '../engine/indiaProduct.js';

// backend.js's RECENT_WINDOW: the rolling right/wrong window a rating row keeps.
const RECENT_WINDOW = 8;
const ID = /^[A-Za-z0-9._:-]{1,160}$/;
const LEARNING_MODES = new Set(['practice', 'review', 'task']);
const GAME_MODES = new Set(['rush', 'match']);
// Only a canonical server-created event may alter mastery, reviews, XP or
// resolved attempt history. Old client-supplied practice-progress and
// practice-attempt remain visible as archived sync data but are not marks.
const PRACTICE_KINDS = new Set(['graded-attempt']);

// An examination paper's result. Only the server writes this kind (the sync
// push route refuses it), so a row restored from one is the server's word.
const EXAM_RESULT_KIND = 'exam-result';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RESTORABLE_EVENT_KINDS = Object.freeze(['graded-attempt', 'exam-attempt', EXAM_RESULT_KIND, 'rush-history', 'match-history']);

function plain(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// An event's payload is whatever its author sent. Nothing in it is coerced:
// `Number({ valueOf: 1 })` and `String({ toString: 1 })` THROW, and one such
// field used to stop the whole pull before the cursor moved, for every device
// of the account. A number is a finite number (or a short numeric string); a
// text is a string (or a finite number); anything else — an object, an array,
// a boolean, NaN, Infinity — is simply absent.
const numOf = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.length <= 40 && value.trim() !== '') { const n = Number(value); return Number.isFinite(n) ? n : NaN; }
  return NaN;
};
const text = value => (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
const num = (value, fallback = 0) => { const n = numOf(value); return Number.isFinite(n) ? n : fallback; };
const clampInt = (value, lo, hi, fallback) => {
  const n = numOf(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(n)));
};
const safeId = value => (ID.test(text(value)) ? text(value) : null);

/** The local row key one cloud event owns. Stable, so a re-pull is a no-op. */
export function restoredRowId(pid, eventId) {
  return `${pid}:remote:${eventId}`;
}

/**
 * True for a local row that came from the cloud rather than from this device.
 * The full rescan must never republish one: the account already holds the
 * event it came from, and a second copy under this device's id would count the
 * same answer twice on every other device.
 */
export function isRestoredRow(pid, row) {
  if (typeof row?.remoteEventId === 'string') return true;
  return text(row?.id).startsWith(`${pid}:remote:`);
}

// A moment in time is a whole number of milliseconds inside this century.
// Anything else (a fraction, 1e308, a year-287000 timestamp, an object) is no
// clock at all, and the next source is used.
const CLOCK_MIN = Date.UTC(2000, 0, 1);
const CLOCK_MAX = Date.UTC(2100, 0, 1);
const clockOf = value => { const n = Math.round(numOf(value)); return Number.isFinite(n) && n >= CLOCK_MIN && n <= CLOCK_MAX ? n : 0; };

/** When the answer happened: the payload's own clock first, the event's second. */
export function eventTime(event) {
  const created = clockOf(event?.payload?.createdAt);
  return created || clockOf(event?.occurredAt);
}

/**
 * The help an attempt had, in the units updateRating/gradeFor count.
 *
 * resolve() adds the wrong tries already spent to hints and tutor levels. The
 * event payload does not carry the try count, but an attempt filed as
 * `supported` with no hint and no tutor help can only have got there through a
 * spent try — so it is credited one, never zero.
 */
export function effectiveHelp(payload) {
  const hints = Math.max(0, num(payload?.hintsUsed, 0));
  const tutor = Math.max(0, Math.min(3, num(payload?.tutorLevel, 0)));
  // `after-feedback` is a re-submission after a spent try (support version 2,
  // server/platform/attemptSupport.js): credited one try, like `supported`.
  const supported = payload?.support === 'supported' || payload?.support === 'after-feedback' || payload?.support === 'revealed';
  return { hints, tutor, tries: supported && hints + tutor === 0 ? 1 : 0, help: hints + tutor };
}

/**
 * The key an answer's evidence is filed under on this device.
 *
 * The server's event names the GENERATOR that authored the question. The
 * device that sat it filed the evidence under the NCERT chapter the question
 * was served for (resolve(): evidenceKeyOf), and every chapter surface — the
 * progress table, /stats, the report, the review queue — reads that key. So an
 * Indian profile's restored answer is filed under the chapter that draws on
 * the generator, resolved the way a legacy generator-keyed row already is
 * (indiaNameOf; the profile's class breaks a tie). Anything that names no
 * Indian chapter keeps the id it came with.
 */
export function evidenceOwnerOf(profile, subtopic) {
  const id = safeId(subtopic);
  if (!id) return 'custom';
  if ((profile?.course || 'nsw') !== 'in') return id;
  return indiaNameOf(id, { grade: profile?.year ?? null })?.id || id;
}

function attemptRowFrom(pid, event, at, profile = null) {
  const p = event.payload;
  const { hints, tutor, tries, help } = effectiveHelp(p);
  const originalProof = originalProofFromGradeEvent(event);
  return {
    id: restoredRowId(pid, event.id),
    pid,
    questionId: safeId(event.entityId) || restoredRowId(pid, event.id),
    subtopic: evidenceOwnerOf(profile, p.subtopic),
    generator: safeId(p.subtopic) || 'custom',
    difficulty: clampInt(p.difficulty, 1, 4, 2),
    ...(typeof p.contentId === 'string' && p.contentId ? {
      contentId: p.contentId.slice(0, 200),
      contentVersion: text(p.contentVersion).slice(0, 40) || null,
      contentHash: typeof p.contentHash === 'string' ? p.contentHash.slice(0, 32) : null
    } : {}),
    correct: p.correct ? 1 : 0,
    // A repeat stays a repeat on every device. The server flags an answer to
    // content whose solution the account had already been shown; restored
    // without the flag the row would read as learning evidence here (accuracy,
    // chapter counts, the progress table) that the device which sat it never
    // gave it.
    ...(p.repeat === true ? { repeat: true } : {}),
    // Only a real, server-grader-origin progress event reaches this path.
    // Legacy events missing the two certified numeric fields remain valid
    // historical attempts, but their marks are UNKNOWN, not inferred as
    // zero/full from the boolean correct verdict.
    ...(Number.isInteger(p.marksEarned) && Number.isInteger(p.marksPossible) &&
      p.marksPossible >= 1 && p.marksPossible <= 4 &&
      p.marksEarned >= 0 && p.marksEarned <= p.marksPossible &&
      (p.correct !== true || p.marksEarned === p.marksPossible) &&
      (p.correct !== false || p.marksEarned < p.marksPossible) &&
      (p.revealed !== true || p.marksEarned === 0)
      ? { marksEarned: p.marksEarned, marksPossible: p.marksPossible }
      : {}),
    // Keep only the server's existing original identity/digest, never its
    // bytes, reading, answer, feedback or annotation geometry.
    ...(originalProof ? { restoredOriginalProof: originalProof } : {}),
    // The student's written answer never travels through the generic replica.
    answerGiven: '',
    ms: Math.max(0, num(p.ms, 0)),
    hintsUsed: hints,
    mode: (text(p.mode) || 'practice').slice(0, 30),
    viaInk: !!p.viaInk,
    tutorLevel: tutor,
    support: help || tries ? 'supported' : 'independent',
    evidenceKey: null,
    ratingBefore: Number.isFinite(numOf(p.ratingBefore)) ? numOf(p.ratingBefore) : null,
    ratingAfter: Number.isFinite(numOf(p.ratingAfter)) ? numOf(p.ratingAfter) : null,
    createdAt: at,
    remoteEventId: event.id,
    remoteDeviceId: event.deviceId
  };
}

// The backup importer's row builders (backend.js IMPORT_ROWS) are the one
// definition of what a Rush run, a Match run or an exam row may hold. They are
// handed over by the local backend rather than imported: backend.js imports
// this module, and a static import back would be a cycle. A pull that lands
// before the backend has loaded loads it.
let rowSanitisers = null;
export function registerRestoreSanitisers(builders) {
  rowSanitisers = builders && typeof builders === 'object' ? builders : null;
}
async function sanitisers() {
  if (!rowSanitisers) await import('../local/backend.js');
  if (!rowSanitisers) throw new Error('Restore row sanitisers are unavailable.');
  return rowSanitisers;
}

async function alreadyRestored(store, id) {
  return !!(await get(store, id).catch(() => null));
}

/**
 * One practice answer from another device becomes: an attempt row, the rating
 * row the engine derives from it, the review row the engine schedules from it,
 * the activity row for the day it happened and the XP it earned. Returns
 * 'applied' or 'duplicate'.
 */
async function applyPracticeEvent(pid, profile, event) {
  const id = restoredRowId(pid, event.id);
  if (await alreadyRestored('attempts', id)) return 'duplicate';
  const p = event.payload;
  const at = eventTime(event) || Date.now();
  const attempt = attemptRowFrom(pid, event, at, profile);
  const owner = attempt.subtopic;
  const correct = !!p.correct;
  const mode = attempt.mode;
  const { tries, help } = effectiveHelp(p);
  const effHints = help + tries;
  const isGame = GAME_MODES.has(mode);

  const ops = [{ type: 'add', store: 'attempts', value: attempt }];
  // A repeat of content the account had already been shown the solution of is
  // history, not progress: the server flags it and it earns nothing here.
  const isRepeat = p.repeat === true;
  let xp = isRepeat ? 0 : isGame ? (correct ? 6 : 0) : xpFor(attempt.difficulty, correct, 0, effHints);

  if (!isGame && !isRepeat && owner !== 'custom') {
    const st = (await get('ratings', `${pid}:${owner}`).catch(() => null))
      || { key: `${pid}:${owner}`, pid, subtopic: owner, rating: START_RATING, attempts: 0, correct: 0, last_at: null, dp: {}, traps: {}, recent: [] };
    // A pre-cutover row (no dot-point map) keeps its legacy totals frozen
    // before this restored answer is added (#300; backend.js legacyBaselineOf).
    const legacy = (!st.dp || typeof st.dp !== 'object') && num(st.attempts, 0) > 0
      ? { attempts: num(st.attempts, 0), correct: num(st.correct, 0), rating: num(st.rating, START_RATING), last_at: st.last_at || null }
      : st.legacy || null;
    const ratingNext = {
      ...st, ...(legacy ? { legacy } : {}), key: `${pid}:${owner}`, pid, subtopic: owner,
      rating: updateRating(num(st.rating, START_RATING), num(st.attempts, 0), attempt.difficulty, correct, effHints),
      attempts: num(st.attempts, 0) + 1,
      correct: num(st.correct, 0) + (correct ? 1 : 0),
      last_at: Math.max(num(st.last_at, 0), at),
      dp: plain(st.dp) ? st.dp : {},
      traps: plain(st.traps) ? st.traps : {},
      recent: [correct ? 1 : 0, ...(Array.isArray(st.recent) ? st.recent : [])].slice(0, RECENT_WINDOW)
    };
    ops.push({ type: 'put', store: 'ratings', value: ratingNext });

    if (LEARNING_MODES.has(mode)) {
      const key = `${pid}:${owner}`;
      const rev = await get('reviews', key).catch(() => null);
      const grade = gradeFor({ correct, hintsUsed: help, tries, ms: attempt.ms, difficulty: attempt.difficulty });
      let reviewNext = null;
      if (rev) reviewNext = { ...rev, key, pid, subtopic: owner, ...scheduleReview(rev, grade, at) };
      else if (ratingNext.attempts >= 3) reviewNext = { key, pid, subtopic: owner, ...scheduleReview(null, grade, at) };
      if (reviewNext) ops.push({ type: 'put', store: 'reviews', value: reviewNext });
    }
  }

  // As on the device that sat it: a repeat earns nothing, but a review that
  // already exists has been sat and is rescheduled as a helped recall at best.
  if (!isGame && isRepeat && owner !== 'custom' && LEARNING_MODES.has(mode)) {
    const key = `${pid}:${owner}`;
    const rev = await get('reviews', key).catch(() => null);
    if (rev) {
      const grade = gradeFor({ correct, hintsUsed: Math.max(1, help), tries, ms: attempt.ms, difficulty: attempt.difficulty });
      ops.push({ type: 'put', store: 'reviews', value: { ...rev, key, pid, subtopic: owner, ...scheduleReview(rev, grade, at) } });
    }
  }

  const tz = timezoneOf(profile || 'nsw');
  const date = dayKey(at, tz);
  const activityKey = `${pid}:${date}`;
  const activity = (await get('activity', activityKey).catch(() => null))
    || { key: activityKey, pid, date, questions: 0, correct: 0, xp: 0, ms: 0, predicted: null };
  ops.push({
    type: 'put', store: 'activity',
    value: {
      ...activity, key: activityKey, pid, date,
      // Exactly as resolve() counts it: a repeat is time the student spent, so
      // it is a question of the day (and keeps a streak), and it is never one
      // of the day's correct answers.
      questions: num(activity.questions, 0) + 1,
      correct: num(activity.correct, 0) + (correct && !isRepeat ? 1 : 0),
      xp: num(activity.xp, 0) + xp,
      ms: num(activity.ms, 0) + attempt.ms
    }
  });

  try {
    await atomicBatch(ops);
  } catch (error) {
    // The exclusive `add` is the exactly-once claim: a collision means another
    // pull already restored this event, and the whole batch was rolled back.
    if (await alreadyRestored('attempts', id)) return 'duplicate';
    throw error;
  }
  return { applied: true, xp };
}

async function applyExamEvent(pid, event) {
  const p = event.payload;
  // An exam another device started and never finished cannot be resumed here:
  // the paper itself does not travel. Finished results are history worth keeping.
  if (p.state !== 'finished') return 'unsupported';
  // A paper the server marked is recorded by the server's own `exam-result`
  // event. The sitting device's copy of the same paper says which server exam
  // it was; restoring both would list the paper twice, and the device's copy
  // carries a score no server vouched for on this path.
  const serverResult = event.kind === EXAM_RESULT_KIND;
  if (serverResult) {
    if (event.deviceId !== 'server-grader' || p.serverMarked !== true || !UUID.test(text(p.examId)) ||
        p.examId !== event.id || p.examId !== event.entityId) return 'unsupported';
    // The device that sat the paper already holds it, with its questions.
    const held = (await byIndex('exams', 'pid', pid).catch(() => [])).some(e => e?.server?.examId === p.examId);
    if (held) return 'duplicate';
  } else if (p.serverExamId) return 'unsupported';
  const id = restoredRowId(pid, event.id);
  if (await alreadyRestored('exams', id)) return 'duplicate';
  const at = eventTime(event) || Date.now();
  // The server's own result is the server's word and is kept as it is. A
  // device's `exam-attempt` is whatever that device published: every field is
  // rebuilt by the backup importer's exam builder (title, year, score and
  // total ranges, the India blueprint field by field) rather than copied. Such
  // a row carries no `server`, so it is listed as a paper marked by an earlier
  // version, never as certified, and it writes no attempt, rating, review,
  // activity, XP or badge: it is history only.
  let fields;
  if (serverResult) {
    fields = {
      title: text(p.title).slice(0, 120),
      year: Number.isFinite(numOf(p.year)) ? numOf(p.year) : null,
      finishedAt: clockOf(p.finishedAt) || at,
      score: p.score == null ? null : num(p.score, 0),
      total: p.total == null ? null : num(p.total, 0),
      indiaExam: plain(p.indiaExam) ? { ...p.indiaExam } : null,
      // The server said some answers were still waiting on handwriting when
      // it wrote this event: the score is provisional, and is shown as such.
      ...(Number(p.pendingHandwriting) > 0 ? { provisional: true } : {})
    };
  } else {
    const safe = (await sanitisers()).exams({
      id, title: p.title, year: p.year, createdAt: at, finishedAt: clockOf(p.finishedAt) || at,
      score: p.score, total: p.total, indiaExam: plain(p.indiaExam) ? p.indiaExam : null
    }, pid, { exam: () => id, question: () => null });
    fields = {
      title: safe.title,
      year: Number.isFinite(numOf(p.year)) ? safe.year : null,
      finishedAt: safe.finishedAt || at,
      // A score above the paper's own total is not a result any paper can have.
      score: safe.score != null && safe.total != null ? Math.min(safe.score, safe.total) : safe.score,
      total: safe.total,
      // Only the fields the event carried: the builder's defaults (a seed,
      // say) are not facts about this paper.
      indiaExam: safe.indiaExam && plain(p.indiaExam)
        ? Object.fromEntries(Object.entries(safe.indiaExam).filter(([field]) => Object.prototype.hasOwnProperty.call(p.indiaExam, field)))
        : null
    };
  }
  try {
    await add('exams', {
      id, pid,
      title: fields.title,
      year: fields.year,
      questionIds: [],
      createdAt: at,
      finishedAt: fields.finishedAt,
      score: fields.score,
      total: fields.total,
      indiaExam: fields.indiaExam,
      ...(numOf(p.durationMin) > 0 ? { durationMin: Math.min(600, Math.round(numOf(p.durationMin))) } : {}),
      // The server's own result: this row names the server's exam, so its
      // questions and marked detail can be read back from the account. Any
      // other restored paper carries no `server` and is never shown as certified.
      ...(serverResult ? { server: { examId: text(p.examId), questionIds: [], kind: typeof p.kind === 'string' ? p.kind.slice(0, 20) : null, remote: true } } : {}),
      remoteEventId: event.id,
      remoteDeviceId: event.deviceId
    });
  } catch (error) {
    if (await alreadyRestored('exams', id)) return 'duplicate';
    throw error;
  }
  return { applied: true, xp: 0 };
}

async function applyRunEvent(pid, event, store, fields) {
  const id = restoredRowId(pid, event.id);
  if (await alreadyRestored(store, id)) return 'duplicate';
  // A Rush or Match run is published by the device that played it, so another
  // device of the same account can publish anything. The row is rebuilt by the
  // backup importer's builder for that store — typed and range-clamped — and
  // only the fields the event actually carried are kept.
  const safe = (await sanitisers())[store]({ ...event.payload, createdAt: eventTime(event) || Date.now() }, pid);
  const row = { id, pid, remoteEventId: event.id, remoteDeviceId: event.deviceId };
  for (const field of fields) {
    const sent = event.payload[field];
    // A label that did not arrive as text is dropped, not stringified.
    if (sent === undefined || sent === null || (typeof safe[field] === 'string' && typeof sent !== 'string')) continue;
    row[field] = safe[field];
  }
  row.createdAt = safe.createdAt;
  try {
    await add(store, row);
  } catch (error) {
    if (await alreadyRestored(store, id)) return 'duplicate';
    throw error;
  }
  return { applied: true, xp: 0 };
}

/**
 * Add XP to the profile row as it is at write time, under the same lock
 * backend.js's withProfileRow takes (local/mutationLock.js: Web Locks, or the
 * shared in-process queue where there are none), so a concurrent answer's XP
 * and this restore's XP cannot roll each other back.
 */
async function creditXp(pid, xp) {
  if (!xp) return;
  await withMutationLock(`profile-row:${pid}`, async () => {
    const row = await get('profiles', pid).catch(() => null);
    if (!row) return;
    await put('profiles', { ...row, xp: num(row.xp, 0) + xp });
  });
}

/**
 * Apply remote learning events to this profile's local stores, idempotently.
 *
 * `events` are pull-envelope events (validated by syncContract) that did NOT
 * originate on this device. They are replayed in the order the answers
 * happened, so the engine sees the same sequence the student produced.
 */
// How long a grade request may still be running before its server event is
// taken as abandoned by this device.
const GRADE_IN_FLIGHT_MS = 2 * 60 * 1000;
const gradeInFlight = row => !row.answered && !!row.pendingGrade && row.pendingGrade.notSent !== true && Date.now() - num(row.pendingGrade.at, 0) < GRADE_IN_FLIGHT_MS;

// A server-marked attempt on a question THIS device was issued is settled by
// the device's own resolution routine, which the local backend registers here:
// the attempt (under the same exactly-once claim a submit uses), the rating,
// review and activity, the question row and any task progress are one write.
// A partial copy written from here would leave the question open, so that a
// replayed submit collides with the claim instead of returning the verdict.
let recordIssuedAttempt = null;
export function registerIssuedAttemptRecorder(fn) { recordIssuedAttempt = typeof fn === 'function' ? fn : null; }

/**
 * Settle an issued question from its server event. Returns the usual outcome,
 * or 'deferred' when it must wait: the device's own submit is in flight, or
 * the recorder is not loaded yet. A deferred event is kept on the row.
 *
 * Every write to the row happens under the question's lock, the one a submit
 * holds from before it reads the row until its last write. Keeping the event
 * with the row is a read-modify-write of the whole row: done outside the lock,
 * a copy read while the submit was in flight and put back after the submit
 * resolved the question undid the resolution (unanswered again, its grade
 * still "in flight"), so the finished question was served again and its next
 * Submit refused as already finished.
 */
async function settleIssued(pid, rowId, event) {
  const listed = await get('questions', rowId).catch(() => null);
  if (!listed || listed.answered) return 'duplicate';
  // The recorder takes the lock itself, and defers under it when a submit
  // that got in first is still waiting on the server.
  if (recordIssuedAttempt) return recordIssuedAttempt(pid, rowId, event);
  return withMutationLock(`question:${rowId}`, async () => {
    const row = await get('questions', rowId).catch(() => null);
    if (!row || row.answered) return 'duplicate';
    if (!row.deferredGrade || row.deferredGrade.event?.id !== event.id) await put('questions', { ...row, deferredGrade: { event, at: Date.now() } });
    return 'deferred';
  });
}

/**
 * Settle server-marked attempts that were held back while this device's own
 * submit was in flight, once that submit is no longer running. Run on every
 * sync pass, with or without new events.
 */
export async function reconcileDeferredGrades(pid) {
  let applied = 0;
  // XP from events restored by the fallback below; the device's own routine
  // credits the profile itself and reports none.
  let xp = 0;
  for (const listed of await byIndex('questions', 'pid', pid)) {
    if (!listed.deferredGrade) continue;
    // Decide on the row as it is now, not as it was listed: a retry may have
    // started, or the submit may have finished, since.
    const row = await get('questions', listed.id).catch(() => null);
    if (!row?.deferredGrade || gradeInFlight(row)) continue;
    const event = row.deferredGrade.event;
    if (!row.answered && plain(event) && event.kind === 'graded-attempt' && recordIssuedAttempt) {
      const held = { ...event, payload: plain(event.payload) ? event.payload : {} };
      let outcome = await recordIssuedAttempt(pid, row.id, held);
      // A submit took the question's lock first and is now in flight: leave
      // the deferred copy where it is for a later pass.
      if (outcome === 'deferred') continue;
      // An event the device's own routine cannot settle (one from before marks
      // were carried) is restored the way the pull path restores it, never
      // dropped: the sync cursor has already moved past it.
      if (outcome === 'unsupported' && held.deviceId === 'server-grader') {
        const profile = await get('profiles', pid).catch(() => null);
        if (!profile) continue;
        outcome = await applyPracticeEvent(pid, profile, held);
      }
      if (outcome && outcome.applied) { applied++; xp += num(outcome.xp, 0); }
    } else if (!row.answered && !recordIssuedAttempt) continue;
    // Whatever happened, the copy kept with the row is no longer needed. Strip
    // it from the row as it stands after that write — read and written under
    // the question's lock, so a submit's resolution cannot land in between.
    await withMutationLock(`question:${row.id}`, async () => {
      const after = await get('questions', row.id).catch(() => null);
      if (after?.deferredGrade) { const { deferredGrade: _dropped, ...rest } = after; await put('questions', rest); }
    });
  }
  if (xp > 0) await creditXp(pid, xp);
  return applied;
}

export async function applyRemoteLearningEvents(pid, events) {
  const summary = { applied: 0, duplicates: 0, unsupported: 0, rejected: 0, byKind: {}, xp: 0 };
  const list = (Array.isArray(events) ? events : []).filter(event => plain(event) && plain(event.payload || {}) && safeId(event.id));
  if (!list.length) return summary;
  const profile = await get('profiles', pid).catch(() => null);
  if (!profile) return summary;
  // Server-owned events carry the reserved "server-grader" device identity,
  // even when the student's OWN device received and committed the grade.
  // Hence the normal sync deviceId filter cannot prevent double-awarding.
  // Our durable attempt row links the original local resolution to the exact
  // server attempt ID, without trusting a client-provided mark or event body.
  const locallyCommitted = new Set();
  // A question this device was issued is recorded by this device, in the same
  // write as its resolution, and by nothing else. Matching only on the attempt
  // id raced with a submit in flight: a pull landing between the server's
  // commit and the local write imported the same attempt a second time. The
  // question row carries the server question id before any grade is sent, so
  // it is already here for every event the server can have for it.
  const issuedHere = new Map();
  if (list.some(event => event.kind === 'graded-attempt')) {
    for (const attempt of await byIndex('attempts', 'pid', pid)) {
      if (typeof attempt.serverAttemptId === 'string' && safeId(attempt.serverAttemptId)) {
        locallyCommitted.add(attempt.serverAttemptId);
      }
    }
    for (const question of await byIndex('questions', 'pid', pid)) {
      if (typeof question.serverQuestionId === 'string' && question.serverQuestionId) issuedHere.set(question.serverQuestionId, question);
    }
  }

  // A total order over anything: every key is a finite number or a string.
  list.sort((a, b) => (eventTime(a) - eventTime(b)) || (num(a.serverCursor) - num(b.serverCursor)) || text(a.id).localeCompare(text(b.id)));
  const applyOne = async event => {
    let outcome;
    if (PRACTICE_KINDS.has(event.kind)) {
      const issuedRow = issuedHere.get(text(event.entityId)) || null;
      // Already committed locally in the same atomic batch as the source
      // question resolution. Cache/sync is still safe; progress is not.
      if (locallyCommitted.has(event.id) || issuedRow?.answered) return 'duplicate';
      // A client cannot publish graded-attempt through /sync/push: it is
      // excluded from server APPEND_EVENT. The server alone writes it, using
      // the reserved device identity in the same DB transaction as the grade.
      outcome = event.deviceId === 'server-grader' &&
          event.payload?.questionId === event.entityId &&
          event.payload?.attemptId === event.id &&
          (event.payload?.correct === true || event.payload?.correct === false) &&
          // A server-committed Reveal is an incorrect, supported attempt too;
          // local resolve() already records it, so restore must not omit it.
          (event.payload?.revealed !== true || event.payload?.correct === false) &&
          safeId(event.payload?.subtopic)
        ? (issuedRow ? await settleIssued(pid, issuedRow.id, event) : await applyPracticeEvent(pid, profile, event)) : 'unsupported';
      // An issued question whose event cannot be settled through the device's
      // own routine (an event from before marks were carried) is restored as
      // any other device's attempt would be.
      if (issuedRow && outcome === 'unsupported' && event.deviceId === 'server-grader') outcome = await applyPracticeEvent(pid, profile, event);
      return outcome === 'deferred' ? 'duplicate' : outcome;
    }
    if (event.kind === 'exam-attempt' || event.kind === EXAM_RESULT_KIND) return applyExamEvent(pid, event);
    if (event.kind === 'rush-history') return applyRunEvent(pid, event, 'rushRuns', ['score', 'correct', 'total', 'bestCombo', 'createdAt']);
    if (event.kind === 'match-history') return applyRunEvent(pid, event, 'matchRuns', ['won', 'playerScore', 'rivalScore', 'rival', 'ms', 'createdAt']);
    return 'unsupported';
  };

  // One event never stops the others (review 5, R1). An event a DEVICE
  // published that cannot be applied — whatever it holds — is counted as
  // rejected and passed over for good: the pull goes on and the cursor moves
  // past it, so no device of the account can wedge restore for the rest. An
  // event the SERVER wrote is different: it is a real mark, and failing to
  // record it is this device's fault, not the event's. Every other event is
  // still applied, and then the failure is thrown, so the pull does not move
  // its cursor past a mark it did not record and the next sync tries again
  // (everything already applied is a duplicate by then).
  const serverFailures = [];
  for (const raw of list) {
    const event = { ...raw, payload: plain(raw.payload) ? raw.payload : {} };
    let outcome;
    try { outcome = await applyOne(event); } catch (error) {
      if (event.deviceId === 'server-grader') { serverFailures.push({ id: event.id, kind: text(event.kind), error }); continue; }
      summary.rejected++;
      outcome = 'unsupported';
    }
    if (outcome === 'duplicate') summary.duplicates++;
    else if (outcome === 'unsupported') summary.unsupported++;
    else {
      summary.applied++;
      summary.xp += outcome.xp || 0;
      summary.byKind[event.kind] = (summary.byKind[event.kind] || 0) + 1;
    }
  }
  if (summary.xp) await creditXp(pid, summary.xp);
  if (serverFailures.length) {
    throw Object.assign(new Error(`${serverFailures.length} server-marked event(s) could not be recorded on this device.`), {
      code: 'RESTORE_SERVER_EVENT_FAILED', eventIds: serverFailures.map(f => f.id), cause: serverFailures[0].error, summary
    });
  }
  return summary;
}

/** How many of this profile's local rows came from the cloud rather than this device. */
export async function restoredRowCounts(pid) {
  const out = {};
  for (const store of ['attempts', 'exams', 'rushRuns', 'matchRuns']) {
    const rows = await byIndex(store, 'pid', pid).catch(() => []);
    out[store] = rows.filter(row => typeof row?.remoteEventId === 'string').length;
  }
  return out;
}
