// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · Local backend — the entire platform running on this device.
// Implements every API the UI uses against IndexedDB. No network required.
// ─────────────────────────────────────────────────────────────────────────────
import { originalProofForRestoredAttempt } from '../platform/restoredOriginalProof.js';
import { remoteEventPrefix } from '../platform/syncReplicaState.js';
import { savedHistoryFeedback, savedHistoryOriginal } from './historyFeedback.js';
import { derivedMetaOff } from '../engine/derivedMetaOff.js';
import { angleUnitOfSuffix } from '../engine/units.js';
import {
  get, put, del, add, all, byIndex, rawByIndex, atomicBatch, uuid, wipeProfile,
  requestPersistentStorage, storageEstimate,
  ENCRYPTED_STORES, setDataKey, dataKeyFor, hasDataKey, dropDataKeys, sealField, openField
} from './idb.js';
import {
  streakFor, bumpActivity, ratingsFor, getRating, putRating, currentPid, setCurrentPid, activityFor
} from './store.js';
import { cleanTimezone, dayKey, defaultTimezone, timezoneOf, localeOf } from '../lib/locale.js';
import { cleanLanguage } from '../i18n/languages.js';
import { translate } from '../i18n/core.js';
import { DEFAULT_THEME_PREF, THEME_PREFS, cleanThemePref } from '../lib/theme.js';
import {
  CURRICULUM, STREAM_CURRICULUM, PATHWAYS, streamSubtopics, SUBTOPIC_BY_ID, subtopicsForYear,
  scopeForYear, DIFF_LABELS, DIFF_WORDS, dotpointsFor, dotpointById, dotpointAt
} from '../engine/curriculum.js';
import {
  cleanIndiaTrack, indiaTrack, indiaCourseLabel, indiaScope, indiaChapter,
  indiaChapterGrade, indiaDotpointIndex, resolveIndiaTarget, indiaRequestableDifficulties, indiaProductSections,
  indiaDotpointKey, indiaNameOf, indiaDifficultyWindow, clampToIndiaWindow,
  indiaPracticeScope, indiaAheadUnlocked, indiaDotpointsInWindow, indiaChaptersForGenerator,
  indiaPyqAlternatives
} from '../engine/indiaProduct.js';
import { indiaReasonLabel } from '../engine/indiaProgress.js';
import { reportSeries, needsAnotherLookIds, HISTORY_FILTERS, HISTORY_SORTS } from '../engine/reportSeries.js';
import { attemptTotals, evidenceByKey, isCreditedCorrect, isRepeat as isRepeatAttempt, quotedTotals } from '../engine/progressTruth.js';
import { indiaExamBlueprint } from '../engine/indiaExams.js';
import { predictExamMark } from '../engine/markPredictor.js';
import { nswIssuedLevels, nswIssuedForms, nswExactLevels, nswOfferedCell, nearestLevel } from '../engine/nswOffer.js';
import {
  entryIdOf, entryIssuedLevels, dotpointOfEntry, requestOnEntry, resolveSide, groupBy, mergeRows
} from '../engine/curriculum.js';
import { IN_CHAPTERS, OLYMPIAD_TOPICS } from '../engine/curriculum-in.js';
import { evidenceProgress } from '../engine/progressEvidence.js';
import { generateQuestion } from '../engine/generators/index.js';
import { HINT_RUNGS, rungLevelOf, nextRungAfter, markWeightAfter, helpUnitsAfter } from '../engine/hintLadder.js';
import { offeredScope } from '../engine/offering.js';
import { hintsFree, walkthroughFixes, yearOffered, pathwayOffered, courseOffered, offering } from '../platform/edition.js';
import { contentRefOf, contentHashOf, drawDistinct } from '../engine/contentIdentity.js';
import { checkAnswer, stepCheck, methodMarks } from '../engine/checker.js';
import { authoredRegion, formatRegion, formatMatrix, formatVector } from '../engine/answer-forms.js';
import {
  misconceptionIdForTrap, misconceptionIdForDiagnosis, misconceptionById, confirmCloudMisconception,
  verifiedWorkingRepairs
} from '../engine/misconceptions.js';
import {
  START_RATING, updateRating, masteryOf, masteryBand, pickDifficulty, pickNext, pickNextAmong,
  predictMark, priorities, prioritiesAmong, xpFor, levelFromXp, pickDotpoint, scheduleReview, migrateReview, gradeFor,
  retrievability, misconceptionLabel, activeTraps, seekableTraps, trapPressureOf, trapSittingsOf,
  TRAP_ACTIVE_AT, TRAP_CREDIT_FORGET, TRAP_SITTING_GAP_MS, TRAP_SEEK_GIVE_UP, MISCONCEPTION_UNTARGETED_WHY
} from '../engine/adaptive.js';
import { BADGES, checkBadges } from './badges.js';
import {
  hashPassword, verifyPassword, needsRehash,
  createVault, openVault, rewrapVault, blindHash
} from './auth.js';
import { sanitizeFigure, sanitizeText } from '../lib/sanitize.js';
import {
  startExamClock, ensureExamClock, saveExamResponses, isReplayOf, examSessionView
} from './examSession.js';
import {
  assertExamAllowed, assertPracticeAllowed, examAllowance, practiceAllowance,
  planView, profileCloudAccountId, profileCloudLinked, recordExamSimulation, recordPracticeServed, requireCapability, serverGateRefusal, usageView
} from './entitlementGate.js';
import { ENTITLEMENTS } from '../platform/entitlements.js';
import { featureEnabled } from '../platform/features.js';
import { stageAttemptProgress, pendingProfileMutations } from '../platform/profileOutbox.js';
import { requestLineCheck, requestTutorHelp } from './tutorBridge.js';
import { tutorDisabledError, tutorFeatureEnabled } from '../tutor/flag.js';
import { priNative } from '../platform/native/index.js';
import { cloud, nativeCloudAvailable } from '../platform/cloudTransport.js';
import { withMutationLock } from './mutationLock.js';
import { serveAvoidingRepeat, chapterRetarget } from './retargetOnRepeat.js';
import { registerIssuedAttemptRecorder, registerRestoreSanitisers } from '../platform/cloudSyncRestore.js';
import { publicQuestionFields } from '../engine/publicQuestion.js';
import {
  isServerPaper, markedByOf, issueServerExam, serverFieldOf, localStartOf, scheduleCheckpoint,
  finishOnServer, reconcileWithServer, noteReconciled, pendingView, localResult, serverFinal, finishedAtOf, fetchRemotePaper,
  markPendingLines, recoverHandwriting, retryHandwriting, confirmExamPagesSaved
} from './serverExam.js';
import { nswExamsFor, nswExamSpec, namedOutcomes } from './nswExamBackend.js';
import { pendingSummary } from './examPages.js';
import { settleIfLeaving } from './pageLeaving.js';
import { rasterizeInk } from '../ink/cloudRaster.js';
import { preparePhoto } from '../ink/photoRaster.js';
import { buildImageOriginal, buildInkOriginal, originalWireChars } from '../ink/originalWork.js';
import { isPdf } from '../ink/pdfPage.js';

// True in a production build made with the tutor off. tutorFeatureEnabled() is
// then false on every device, so the ask route below is dead code; written as
// a literal test of the build constants (not a helper in flag.js) because the
// bundler folds only what it can see in this module, and that fold is what
// keeps askRoute.js and the conversation code out of a dark build entirely.
/* global __PRI_FEATURE_TUTOR__, __PRI_PRODUCTION_BUILD__ */
const TUTOR_BUILT_OUT = typeof __PRI_PRODUCTION_BUILD__ === 'boolean' && __PRI_PRODUCTION_BUILD__ && __PRI_FEATURE_TUTOR__ !== true;

export const COURSES = {
  nsw: { name: 'NSW · HSC', junior: y => `Year ${y} · Stage ${y <= 8 ? 4 : 5}`, senior: y => y === 11 ? 'Year 11 · Mathematics Advanced' : 'Year 12 · Mathematics Advanced (HSC)' },
  vic: { name: 'VIC · VCE', junior: y => `Year ${y} · Victorian Curriculum`, senior: y => `Year ${y} · VCE Mathematical Methods` },
  qld: { name: 'QLD · QCE', junior: y => `Year ${y} · Australian Curriculum`, senior: y => `Year ${y} · QCE Mathematical Methods` },
  wa: { name: 'WA · WACE', junior: y => `Year ${y} · WA Curriculum`, senior: y => `Year ${y} · WACE Mathematics Methods` },
  sa: { name: 'SA · SACE', junior: y => `Year ${y} · Australian Curriculum`, senior: y => `Year ${y} · SACE Mathematical Methods` },
  ib: { name: 'IB', junior: y => `MYP Year ${y - 6}`, senior: () => 'IB DP · Mathematics AA' },
  in: { name: 'India · CBSE / JEE', junior: y => `Class ${y} · CBSE / NCERT`, senior: y => `Class ${y} · CBSE / NCERT` }
};
export const courseLabel = (course, year, pathway, indiaTrackId = 'cbse') => {
  if (course === 'in') return indiaCourseLabel(year, indiaTrackId);
  const c = COURSES[course] || COURSES.nsw;
  if (year >= 11 && (course || 'nsw') === 'nsw' && pathway && PATHWAYS[pathway]) {
    return `Year ${year} · ${PATHWAYS[pathway].name}${year === 12 ? ' (HSC)' : ''}`;
  }
  return year >= 11 ? c.senior(year) : c.junior(year);
};

/** Validated pathway for a profile: only meaningful in Years 11–12. */
export function pathwayOf(p) {
  if (!p || p.year < 11) return 'advanced';
  const pw = p.pathway;
  if (!PATHWAYS[pw]) return 'advanced';
  if (!PATHWAYS[pw].years.includes(p.year)) return pw === 'ext2' ? 'ext1' : 'advanced';
  return pw;
}
const cleanPathway = (raw, year) => {
  if (year < 11 || !PATHWAYS[raw]) return null;
  if (!PATHWAYS[raw].years.includes(year)) return raw === 'ext2' ? 'ext1' : null;
  return raw;
};

// ── Syllabus dot points ──────────────────────────────────────────────────────
// A subtopic is three syllabus dot points, and they are not one skill: "find
// the gradient through two points" and "sketch from an equation" live under one
// heading and fail for different reasons. Progress is therefore tracked at
// dot-point resolution and the next question is chosen there.
//
// curriculum.js owns the identities — `dotpointsFor`, `dotpointById`, and
// `difficultiesForDotpoint`, which lists the difficulties whose authored form
// actually exercises a dot point and returns [] when nothing does. The
// generator bank takes `generateQuestion(subtopicId, difficulty, seed,
// dotpointId)` and answers with `dotpoints` (every dot point the question
// exercises), `dotpoint` (the one id when the question pins to exactly one),
// and `dotpointExact` (whether a requested one was delivered).
//
// That last flag is why nothing here has to guess. A dot point with no form
// behind it is never offered as a dot point: the request is served at subtopic
// level and the reply says so, rather than telling a student they are drilling
// something the bank cannot produce.

/** Is there an authored form that actually exercises this dot point? */
const dotpointIsGeneratable = (dp) => !!dp && (dp.forms || []).length > 0;

/**
 * The dot points one generated question counts towards. `dotpoints` is the
 * bank's own list; `dotpoint` is its single-id form. Anything the curriculum
 * does not recognise is dropped rather than stored under a name nothing owns.
 */
function dotpointsCredited(q) {
  const raw = Array.isArray(q?.dotpoints) && q.dotpoints.length ? q.dotpoints : (q?.dotpoint ? [q.dotpoint] : []);
  return [...new Set(raw.map(id => dotpointOf(q.subtopic, id)?.id).filter(Boolean))];
}

/** The dot points of a subtopic that a generator can really deliver. */
const generatableDotpoints = (subtopicId) => dotpointsFor(subtopicId).filter(dotpointIsGeneratable);

// How far the difficulty may be dragged from the success target to reach a dot
// point: one rung. Two is the difference between "a stretch" and "a wall".
const DOTPOINT_DRIFT = 1;

/** The difficulty closest to `want` among those that deliver a dot point. */
const nearestForm = (forms, want) => (forms || []).length
  ? forms.reduce((best, f) => (Math.abs(f - want) < Math.abs(best - want) ? f : best))
  : want;

/**
 * Pick the dot point of a subtopic that most needs work, and the difficulty to
 * ask it at. `fixed` is a difficulty the caller has already committed to — the
 * pool is then limited to dot points an authored form delivers at exactly that
 * difficulty, because a dot point that cannot be reached there is not a choice,
 * it is a promise that would be broken on the next line.
 */
function chooseDotpoint(subtopicId, ratingRow, { fixed = null, want = 2, prefer = null, trapKey = null, nowMs = Date.now() } = {}) {
  let pool = generatableDotpointStates(subtopicId, ratingRow);
  // A dot point is only reachable through the difficulties whose authored form
  // exercises it, and some are reachable at one rung only. That constraint is
  // not allowed to overrule the success target: a dot point whose only form is
  // two rungs above what this student should be seeing is dropped from the
  // pool, and the question is served at subtopic level instead. Aiming at the
  // finer target is worth nothing if the price is a wall of D4.
  pool = fixed
    ? pool.filter(dp => dp.forms.includes(fixed))
    : pool.filter(dp => Math.abs(nearestForm(dp.forms, want) - want) <= DOTPOINT_DRIFT);
  // A misconception lives on a dot point. When one is being hunted, that dot
  // point is the place to hunt it, not wherever the ranking would have gone.
  const preferred = prefer ? pool.find(dp => dp.id === prefer) : null;
  // A misconception with no dot point of its own still has to be offered, and
  // only some cells of a subtopic can offer it: the trap seek inside
  // generateFocused looks at one dot point and one difficulty, and is bounded.
  // So the cell is chosen for the trap before the seek starts, rather than
  // chosen blind and left to a seek that cannot succeed there.
  if (trapKey && !preferred) {
    const hunted = trapCell(subtopicId, pool, { fixed, want, trapKey, nowMs });
    if (hunted) return hunted;
  }
  const dp = preferred || pickDotpoint(pool, { rand: Math.random(), nowMs });
  if (!dp) return { dp: null, difficulty: fixed || want };
  if (fixed) return { dp, difficulty: fixed };
  const aimed = dp.attempts ? pickDifficulty(dp.rating, dp.attempts, { state: dp, nowMs }) : want;
  const d = nearestForm(dp.forms, aimed);
  return { dp, difficulty: Math.abs(d - want) <= DOTPOINT_DRIFT ? d : nearestForm(dp.forms, want) };
}

/** Does a generated question carry a designed slip that maps to `trapKey`? */
const carriesTrap = (owner, q, trapKey) => (Array.isArray(q?.traps) ? q.traps : [])
  .concat(Object.values(q?.answer?.optionTraps || {}).map(why => ({ why })))
  .some(t => t && misconceptionIdForTrap(owner, t.why) === trapKey);

// How often a cell (dot point × difficulty) yields a question carrying a trap,
// measured on fixed seeds and remembered: the bank is deterministic per seed,
// so the figure is a property of the content, not of the sitting. The probe
// runs synchronously inside the in-browser backend before the seek starts, so
// it stops early in both directions — once enough hits have landed to know the
// cell is rich, and once enough empty seeds have passed to know it is barren.
// The seed order is fixed, so the same content always gives the same figure.
const TRAP_PROBE_SEEDS = 48;
// Hits after which the yield is extrapolated from the seeds seen so far.
const TRAP_PROBE_SATURATE = 8;
// Seeds without a single hit after which the cell is scored empty. A cell this
// rare would give the bounded seek poor odds anyway, and offering the slip is
// never worth stalling the question.
const TRAP_PROBE_EMPTY_AT = 24;
const trapYieldCache = new Map();
// Probe accounting, read by the regression check that bounds the cost of a
// first hunt. Counting the generations here, not in the generator, keeps the
// bound about the trap probe specifically.
const trapProbeStats = { generations: 0, cells: 0 };
export function trapProbeStatsForTests() { return { ...trapProbeStats }; }
// The cache outlives a single hunt, so a check that bounds the cost of a FIRST
// hunt clears it first; otherwise an earlier hunt of the same cell (from
// whatever questions were served before) leaves nothing to measure.
export function resetTrapYieldCacheForTests() { trapYieldCache.clear(); }
function trapYield(subtopicId, dotpointId, difficulty, trapKey) {
  const k = `${subtopicId}|${dotpointId || ''}|${difficulty}|${trapKey}`;
  if (trapYieldCache.has(k)) return trapYieldCache.get(k);
  let hits = 0;
  let probed = 0;
  for (let i = 1; i <= TRAP_PROBE_SEEDS; i++) {
    if (hits >= TRAP_PROBE_SATURATE || (hits === 0 && i > TRAP_PROBE_EMPTY_AT)) break;
    // A missing bank propagates: nothing is written yet, and the API layer
    // loads the bank and re-runs the request.
    const q = generateQuestion(subtopicId, difficulty, i * 104729, dotpointId || undefined);
    probed = i;
    trapProbeStats.generations++;
    if (carriesTrap(subtopicId, q, trapKey)) hits++;
  }
  trapProbeStats.cells++;
  const y = hits / probed;
  trapYieldCache.set(k, y);
  return y;
}

// Odds at which a cell is good enough that no further cell needs measuring:
// the seek will find the slip there all but once in a hundred sittings.
const TRAP_CELL_VIABLE = 0.99;

/**
 * The cell most likely to let the bounded trap seek find `trapKey`, inside the
 * same difficulty limits chooseDotpoint keeps. Subtopic-level cells count:
 * offering the slip outranks aiming at a dot point. Null when no reachable cell
 * carries it — the caller then serves as before and honestly reports no trap.
 *
 * Cells are measured in a fixed order — dot points in pool order, each at the
 * difficulty nearest the target first, then the subtopic-level cells — and the
 * scan stops at the first cell that is clearly viable. Every measurement is
 * cached, so a later hunt on the same pair pays nothing.
 */
function trapCell(subtopicId, pool, { fixed, want, trapKey, nowMs }) {
  const tries = Math.max(TRAP_SEEK_TRIES, CONTENT_DEDUP_TRIES);
  const near = d => (fixed ? d === fixed : Math.abs(d - want) <= DOTPOINT_DRIFT);
  const nearest = (a, b) => (Math.abs(a - want) - Math.abs(b - want)) || (a - b);
  const cells = [];
  for (const dp of pool) {
    for (const d of dp.forms.filter(near).sort(nearest)) cells.push({ dp, d });
  }
  for (const d of [1, 2, 3, 4].filter(near).sort(nearest)) cells.push({ dp: null, d });
  const scored = [];
  let best = 0;
  for (const c of cells) {
    const odds = 1 - (1 - trapYield(subtopicId, c.dp?.id, c.d, trapKey)) ** tries;
    if (odds <= 0) continue;
    scored.push({ ...c, odds });
    if (odds > best) best = odds;
    if (best >= TRAP_CELL_VIABLE) break;
  }
  if (!scored.length) return null;
  // Among equally good cells a dot point beats the subtopic level, the normal
  // ranking picks the dot point, and the difficulty nearest the target wins.
  const top = scored.filter(c => c.odds === best);
  const dps = [...new Set(top.map(c => c.dp).filter(Boolean))];
  const dp = dps.length ? pickDotpoint(dps, { rand: Math.random(), nowMs }) : null;
  const cell = top.filter(c => c.dp === dp)
    .reduce((a, c) => (Math.abs(c.d - want) < Math.abs(a.d - want) ? c : a));
  return { dp, difficulty: cell.d };
}

/** The dot point of `subtopicId` named by an id, a slug key, or an ordinal. */
function dotpointOf(subtopicId, ref) {
  if (ref === undefined || ref === null || ref === '') return null;
  const dp = (typeof ref === 'number' || /^\d+$/.test(String(ref)))
    ? dotpointAt(subtopicId, Number(ref))
    : dotpointById(String(ref));
  return dp && dp.subtopic === subtopicId ? dp : null;
}

// ── Interleaving memory ──────────────────────────────────────────────────────
// What Smart Practice has served this session, newest first, so the picker can
// refuse to serve the same subtopic five times in a row. It is deliberately not
// stored: interleaving is a property of a sitting, and a student who closes the
// app and comes back tomorrow is starting a new one. Kept per profile and
// bounded, so a long-lived tab cannot grow it.

const SERVED_WINDOW = 8;
const SERVED_PROFILES = 6;
const servedByPid = new Map();
// The dot points served this sitting, kept apart from the subtopic list so the
// dot-point picker's recency penalty has something real to read.
const servedDpByPid = new Map();

const recentlyServed = pid => servedByPid.get(pid) || [];
const recentlyServedDotpoints = pid => servedDpByPid.get(pid) || [];

function remember(map, pid, id) {
  const list = [id, ...(map.get(pid) || [])].slice(0, SERVED_WINDOW);
  map.set(pid, list);
  while (map.size > SERVED_PROFILES) map.delete(map.keys().next().value);
}

const noteServed = (pid, subtopicId) => remember(servedByPid, pid, subtopicId);

// The questions themselves served this sitting, by content hash, so the same
// item is not handed back while it is still fresh — whichever seed, cell or
// generator would have produced it. Kept like the lists above: per profile,
// bounded, never stored. A draw that collides is retried (re-resolving the
// target where the caller can), and a pool too small to avoid a repeat is
// served with `repeat: true` so the card can say so instead of looping.
const CONTENT_WINDOW = 20;
const CONTENT_DEDUP_TRIES = 32;
const servedContentByPid = new Map();
const recentlyServedContent = pid => servedContentByPid.get(pid) || [];
function noteServedContent(pid, q) {
  const hash = q?.contentHash || (q ? contentHashOf(q) : null);
  if (!hash) return;
  const list = [hash, ...recentlyServedContent(pid).filter(h => h !== hash)].slice(0, CONTENT_WINDOW);
  servedContentByPid.set(pid, list);
  while (servedContentByPid.size > SERVED_PROFILES) servedContentByPid.delete(servedContentByPid.keys().next().value);
}
const noteServedDotpoint = (pid, dotpointKey) => { if (dotpointKey) remember(servedDpByPid, pid, dotpointKey); };

// ── Indian evidence keys ─────────────────────────────────────────────────────
// An Indian question row carries `india: { chapterId, track, dotpointIndex }`.
// Its evidence — rating, dot points, traps, review, attempt — is keyed by that
// chapter id, never by `q.subtopic`: that is the generator which authored the
// question and, for 36 of the generators the Indian spine reaches, an NSW
// subtopic id. The dot point hangs off the chapter row under the chapter's own
// dot-point key, so two chapters that borrow one generator keep separate books.

/** The rating-row id a question's evidence lands on. */
const evidenceKeyOf = (row, q) => row?.india?.chapterId || q?.subtopic;

/** The stored dot-point key of an Indian question, or null at chapter level. */
const indiaDpKeyOf = row => (row?.india ? indiaDotpointKey(row.india.chapterId, row.india.dotpointIndex) : null);

// ── Dot-point and misconception state ────────────────────────────────────────
// Both hang off the subtopic's existing rating row rather than a new store, so
// a device that already holds a year of work keeps it: a row written before any
// of this existed simply has no `dp` and no `traps`, and reads as an empty one.

// How many recent outcomes a rating row remembers, and how many of them the
// success target looks at when deciding whether a student is wobbling.
const RECENT_WINDOW = 8;
const RECENT_LOOKBACK = 3;

const EMPTY_DP = () => ({ rating: START_RATING, attempts: 0, correct: 0, last_at: null });

/** How many of the last few attempts in a subtopic went wrong. */
const recentWrongOf = (st) =>
  (Array.isArray(st?.recent) ? st.recent : []).slice(0, RECENT_LOOKBACK).filter(v => !v).length;

const dpStateOf = (ratingRow, dotpointId) =>
  (ratingRow?.dp && ratingRow.dp[dotpointId]) || EMPTY_DP();

/** Dot-point rows in the shape the picker ranks, restricted to what can be generated. */
function generatableDotpointStates(subtopicId, ratingRow) {
  return generatableDotpoints(subtopicId)
    .map(dp => ({
      id: dp.id, index: dp.ordinal, text: dp.text, forms: dp.forms,
      ...dpStateOf(ratingRow, dp.id), traps: trapsForDotpoint(ratingRow?.traps, dp.id)
    }));
}

const trapsForDotpoint = (traps, dotpointId) => Object.fromEntries(
  Object.entries(traps || {}).filter(([, t]) => t && t.dotpoint === dotpointId)
);

// A misconception ledger is capped so it cannot grow without bound on a device
// that never syncs anywhere; the least recently seen slip is the one that goes.
const MAX_TRAPS_PER_SUBTOPIC = 8;

function trimTraps(traps) {
  const keys = Object.keys(traps);
  if (keys.length <= MAX_TRAPS_PER_SUBTOPIC) return traps;
  const keep = keys
    .sort((a, b) => (traps[b].lastAt || 0) - (traps[a].lastAt || 0))
    .slice(0, MAX_TRAPS_PER_SUBTOPIC);
  return Object.fromEntries(keep.map(k => [k, traps[k]]));
}

/** Every designed slip a question carries: its numeric traps and its MCQ distractors. */
const trapProbesOf = q => [
  ...(Array.isArray(q?.traps) ? q.traps : []),
  ...Object.values(q?.answer?.optionTraps || {}).map(why => ({ why }))
];

/**
 * The misconception IDs a question gave the student a real chance to repeat —
 * the only misconceptions a clean answer to it can be evidence against. Keyed
 * by the same owner and the same rule `recordTrap` uses (the ontology ID where
 * the trap maps to one, its derived `<owner>.t<hash>` otherwise), so the key a
 * slip was recorded under is the key its repair opportunity carries.
 */
function repairOpportunitiesOf(q, owner) {
  const keys = new Set();
  for (const t of trapProbesOf(q)) {
    const key = t && t.why ? misconceptionIdForTrap(owner, t.why) : null;
    if (key) keys.add(key);
  }
  return keys;
}

/** The trap whose explanation the marker just handed back, if it was one. */
function trapHitBy(q, feedback) {
  if (!feedback) return null;
  const text = String(feedback);
  const hit = trapProbesOf(q).find(t => t && String(t.why) === text);
  return hit ? { why: String(hit.why) } : null;
}

/**
 * Record one wrong answer against the misconception it encodes. Counted once
 * per question, so answering the same question wrongly twice is one slip.
 * Rush and Match are 90-second games: a wrong answer there is usually the clock
 * rather than a wrong idea, and counting it would name a weakness the student
 * does not have.
 */
async function recordTrap(pid, row, q, feedback) {
  if (row.trapKey || q.custom || !q.subtopic) return null;
  if (row.mode === 'rush' || row.mode === 'match') return null;
  const hit = trapHitBy(q, feedback);
  if (!hit) return null;
  const owner = evidenceKeyOf(row, q);
  return recordMisconception(pid, row, q, owner, misconceptionIdForTrap(owner, hit.why), misconceptionLabel(hit.why));
}

/**
 * Write one occurrence of a misconception into the owner's ledger under its
 * ontology ID (or derived ID), once per question. The label is display text
 * only — the authored sentence or the diagnosis title — and never the key.
 */
async function recordMisconception(pid, row, q, owner, key, label) {
  // Server-attested distractors take this direct path rather than recordTrap.
  // Both wrong tries belong to the same question and must count as ONE slip;
  // fast games and custom questions must not create a conceptual weakness.
  if (!key || row.trapKey || q.custom || !q.subtopic ||
      row.mode === 'rush' || row.mode === 'match') return null;
  const st = await ratingWithOccurrence(pid, row, q, owner, key, label);
  await putRating(pid, owner, st);
  row.trapKey = key;
  return key;
}

/** The owner's rating row with one more occurrence of `key` in its ledger — not yet written. */
async function ratingWithOccurrence(pid, row, q, owner, key, label) {
  const now = Date.now();
  const st = (await getRating(pid, owner)) || { rating: START_RATING, attempts: 0, correct: 0, last_at: null };
  const traps = { ...(st.traps || {}) };
  const prev = traps[key] || { n: 0, credit: 0, firstAt: now };
  // Sittings since the slip was last walked back: a recurrence after any
  // repair credit starts the count again, and a second slip inside the same
  // sitting adds an occurrence but not a sitting (adaptive.js).
  const fresh = !traps[key] || (Number(prev.credit) || 0) > 0;
  const newSitting = !prev.lastAt || now - prev.lastAt >= TRAP_SITTING_GAP_MS;
  traps[key] = {
    n: Math.min(9, (prev.n || 0) + 1), credit: 0, firstAt: prev.firstAt || now, lastAt: now,
    s: Math.min(9, fresh ? 1 : trapSittingsOf(prev) + (newSitting ? 1 : 0)),
    label: safeLabel(label, 140),
    // A fresh sighting proves a form in this owner can spring the slip, so any
    // earlier give-up on the seek (noteTrapSeek) is dropped with it.
    dotpoint: indiaDpKeyOf(row) || (row.india ? null : q.dotpoint) || prev.dotpoint || null
  };
  return { ...st, traps: trimTraps(traps) };
}

// Questions whose cloud-proposed misconception is being written right now. The
// local backend runs in one JS context, so this closes the window between
// reading `trapKey` and writing it: a retried or doubled request cannot count
// the same question twice.
const recordingMisconception = new Set();

/**
 * A misstep Step Check could name is the same kind of evidence a designed
 * distractor is, and often better: the student showed their working, so the
 * mistake was watched happening rather than inferred from a final answer. Only
 * confidently named missteps are counted — a bare counterexample says the line
 * is false without saying what was done, which is not a pattern to schedule
 * against. The code carries no numbers, so the same slip in two questions lands
 * on one key.
 */
async function recordStepTrap(pid, row, q, diagnosis) {
  if (!diagnosis || row.trapKey || q.custom || !q.subtopic) return null;
  if (row.mode === 'rush' || row.mode === 'match') return null;
  if (diagnosis.confidence !== 'high' || diagnosis.code === 'counterexample') return null;
  const owner = evidenceKeyOf(row, q);
  return recordMisconception(pid, row, q, owner, misconceptionIdForDiagnosis(diagnosis), diagnosis.title);
}

/**
 * The named weakness to tell the student about, once a slip has happened often
 * enough to be a pattern. A first occurrence gets the question's own feedback
 * and nothing more — being told you "keep" doing something you did once is
 * both wrong and discouraging.
 */
async function namedTrap(pid, subtopicId, key) {
  if (!key || !subtopicId) return null;
  const st = await getRating(pid, subtopicId);
  const t = st?.traps?.[key];
  if (!t || t.n < TRAP_ACTIVE_AT) return null;
  return { key, id: misconceptionById(key)?.id || null, label: t.label, count: t.n };
}

/**
 * A clean, unaided correct answer is evidence a slip is receding only when the
 * question gave the student the chance to make that slip — it carried the same
 * designed trap or distractor. Only those traps bank a credit; every other trap
 * in the subtopic is left exactly as it was, because getting an unrelated form
 * right says nothing about the misconception (issue #232). Two credits stop a
 * trap being surfaced or steering the queue; four and it is forgotten. A hinted
 * or second-try answer banks nothing — it is not evidence the student can do it
 * unaided. Opportunities are ontology IDs, so a misconception Step Check
 * named in the student's working (say `distribute-sign`) is repaired by a clean
 * answer to a question whose designed trap maps to that same ID — that
 * question really did offer the slip. A Step Check misconception no authored
 * trap maps to has no opportunity on any question, so no single answer
 * repairs it; it leaves the active set through the recency window and the
 * ledger cap instead.
 */
function decayTraps(traps, opportunities) {
  const out = {};
  for (const [key, t] of Object.entries(traps || {})) {
    if (!opportunities || !opportunities.has(key)) { out[key] = t; continue; }
    const credit = (Number(t?.credit) || 0) + 1;
    if (credit < TRAP_CREDIT_FORGET) out[key] = { ...t, credit };
  }
  return out;
}

/**
 * Every live misconception across the syllabus, worst first — a weakness with
 * a name on it. "You keep reading the vertex off with the sign of the bracket"
 * is something a student can fix this afternoon; "Quadratics · 41%" is not.
 */
function namedWeaknesses(ratings, nowMs = Date.now(), limit = 6, { india = false, grade = null } = {}) {
  const out = [];
  for (const [subtopic, st] of Object.entries(ratings || {})) {
    // An Indian profile names its rows through the Indian spine — a chapter id,
    // or a generator id from before evidence was keyed by chapter — and never
    // through the NSW table, which would label a Class 7 chapter "Year 7".
    const named = india ? indiaNameOf(subtopic, { grade }) : null;
    const sub = india ? null : SUBTOPIC_BY_ID[subtopic];
    if (!named && !sub) continue;
    for (const t of activeTraps(st.traps, nowMs)) {
      const dp = named ? indiaNameOf(t.dotpoint) : dotpointOf(subtopic, t.dotpoint);
      out.push({
        key: t.key, id: misconceptionById(t.key)?.id || null,
        subtopic, subtopicName: named ? named.name : sub.name, strand: named ? named.strand : sub.strand,
        year: named ? named.year : sub.year,
        label: t.label, count: t.n, lastAt: t.lastAt,
        dotpoint: named ? (dp && dp.dotpoint != null ? dp.dotpoint : null) : (dp ? dp.id : null),
        dotpointText: named ? (dp?.dotpointText || null) : (dp ? dp.text : null)
      });
    }
  }
  return out.sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, limit);
}

// Every per-profile store included in a full backup file
const BACKUP_STORES = ['ratings', 'attempts', 'questions', 'reviews', 'exams', 'badges', 'activity', 'rushRuns', 'matchRuns', 'inks', 'taskProgress', 'bookmarks'];

// Stores whose keys the database hands out, so a restored row must not carry one
const AUTO_ID_STORES = ['attempts', 'rushRuns', 'matchRuns'];

const DAY = 86400000;
const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ── Untrusted file input ─────────────────────────────────────────────────────
// Backups, task packs and progress files are AirDropped between people who have
// never met, so an untrusted file is the designed input, not the edge case.
// Nothing from one is ever spread into a record: every value below is rebuilt
// field by field from a whitelist, and a row that does not match the shape of
// the store it claims is dropped rather than repaired.

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHOTO_RE = /^data:image\/(png|jpe?g|webp|gif);base64,/;
const MAX_PHOTO = 2500000;

const safeId = (v) => {
  const s = sanitizeText(v, 80);
  return ID_RE.test(s) && !RESERVED_KEYS.has(s) ? s : null;
};
// A value from a file or from another device is never coerced: Number() and
// String() of an object run that object's own valueOf/toString, and throw when
// those are not functions. Only a primitive is read; anything else is absent.
const primitive = v => (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined);
const safeNum = (v, dflt = 0) => { const n = Number(primitive(v)); return Number.isFinite(n) ? n : dflt; };
const safeInt = (v, lo, hi, dflt = lo) => {
  const n = Math.round(Number(primitive(v) ?? NaN));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const safeTime = (v) => { const n = Number(primitive(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 4102444800000) : null; };
const safeFigure = (v) => sanitizeFigure(typeof v === 'string' ? v : '') || null;
// A bank question's server-held diagram: its text alternative and size only (the file is fetched with the session, components/BankFigure.jsx).
const safeDiagram = d => (d && typeof d.alt === 'string' && d.alt.length <= 500 && Number.isFinite(d.w) && d.w > 0 && d.w <= 1200 && Number.isFinite(d.h) && d.h > 0 && d.h <= 1200 ? { alt: d.alt, w: d.w, h: d.h } : null);

// Names, titles and provenance labels are never mathematical, so anything
// tag-shaped in one came from a file rather than from a person and goes. Maths
// text is left exactly as written — `x < 5` is a question, not an attack — and
// is escaped by the renderer that shows it.
const safeLabel = (v, max) => sanitizeText(String(primitive(v) ?? '').replace(/<[^>]*>?/g, ' ').replace(/\s+/g, ' '), max);
const safeSteps = (v) => (Array.isArray(v) ? v : []).slice(0, 40)
  .map(s => {
    const step = { h: sanitizeText(s?.h, 200), d: sanitizeText(s?.d, 2000) };
    // A worked-solution step may carry a figure (SVG); it goes through the
    // same figure sanitiser as a question's figure, or is dropped.
    const figure = typeof s?.figure === 'string' ? safeFigure(s.figure) : null;
    if (figure) step.figure = figure;
    return step;
  });
const safeOptions = (v) => (Array.isArray(v) ? v : []).slice(0, 6).map(o => sanitizeText(o, 200));
const safeStrokes = (v, max) => (Array.isArray(v) ? v : []).slice(0, max)
  .map(st => ({ points: (Array.isArray(st?.points) ? st.points : []).slice(0, 4000).map(pt => ({
    x: safeNum(Array.isArray(pt) ? pt[0] : pt?.x),
    y: safeNum(Array.isArray(pt) ? pt[1] : pt?.y)
  })) }));

/** A photo is only ever a base64 raster: no svg, no scheme games, no markup. */
const safePhoto = (v) => {
  if (typeof v !== 'string' || v.length > MAX_PHOTO || !PHOTO_RE.test(v)) return null;
  return /[^A-Za-z0-9+/=]/.test(v.slice(v.indexOf(',') + 1)) ? null : v;
};

/** A modelled quantity: in range, or absent so the model derives it again. */
const safeSpan = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null;
};

// Dot-point ids and misconception keys become object keys, so both maps are
// rebuilt key by key through the id allowlist — a file cannot name `__proto__`
// as a dot point — and both are capped so one cannot be used to grow a row.
const MAX_DP_ROWS = 12;

const safeDotpointStats = (v) => {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [rawKey, s] of Object.entries(v).slice(0, MAX_DP_ROWS)) {
    const key = safeId(rawKey);
    if (!key || !s || typeof s !== 'object') continue;
    out[key] = {
      rating: safeNum(s.rating, START_RATING), attempts: safeInt(s.attempts, 0, 1e7, 0),
      correct: safeInt(s.correct, 0, 1e7, 0), last_at: safeTime(s.last_at)
    };
  }
  return out;
};

const safeTrapLedger = (v) => {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [rawKey, t] of Object.entries(v).slice(0, MAX_TRAPS_PER_SUBTOPIC)) {
    const key = safeId(rawKey);
    if (!key || !t || typeof t !== 'object') continue;
    out[key] = {
      n: safeInt(t.n, 0, 9, 0), credit: safeInt(t.credit, 0, 9, 0),
      firstAt: safeTime(t.firstAt), lastAt: safeTime(t.lastAt),
      label: safeLabel(t.label, 140), dotpoint: safeId(t.dotpoint),
      ...(t.s != null ? { s: safeInt(t.s, 0, 9, 0) } : {}),
      ...(t.seekMisses ? { seekMisses: safeInt(t.seekMisses, 0, 9, 0) } : {}),
      ...(t.unreachable === true ? { unreachable: true } : {})
    };
  }
  return out;
};

// ── Profile helpers ──────────────────────────────────────────────────────────

async function currentProfile() {
  const pid = currentPid();
  if (!pid) return null;
  return (await get('profiles', pid)) || null;
}

/**
 * The selected profile, and proof that it was actually opened. A protected
 * profile is only usable while its data key is held in memory: writing the
 * selection key by hand names a profile but unlocks nothing.
 */
async function requireProfile() {
  const p = await currentProfile();
  if (!p) { const e = new Error('No profile selected'); e.status = 401; throw e; }
  if (p.auth && !hasDataKey(p.id)) {
    throw Object.assign(new Error('This profile is protected. Enter its password.'), { status: 401, needsPassword: true, profileId: p.id });
  }
  return p;
}

// ── What the picker may say about an address ─────────────────────────────────
// The picker is drawn before anybody proves who they are, so every field it
// reads is a field a stranger holding the iPad is shown. It used to be handed
// `m•••@example.com`, stored in the clear on the profile row, and that one
// string undid the keyed index sitting next to it: the audit needed no key, no
// crypto and no password — it masked a five-entry guess list by the same rule,
// exactly one entry came out `m•••@example.com`, and the address was named.
// A masking rule is a hash with a tiny output and no key, and a hash with no key
// over a guessable value confirms guesses. That is all it ever was.
//
// So nothing derived from an address is stored any more. What the picker gets
// depends on what the row is already giving away, and on nothing else:
//
//   · A profile with no password has its address in the clear on its row, along
//     with its name, its year and everything else it owns, because that is what
//     having no password means. Masking it for the picker withholds nothing
//     from a dump — the address is right there — but it does keep the whole
//     thing off a screen in a classroom, so the mask is computed at render time
//     from the address itself and never written down.
//
//   · A protected profile's address is sealed. The picker gets one bit —
//     "this account has an email on it" — drawn as a placeholder that is
//     identical for every such profile. One bit cannot be run against a guess
//     list. What it buys is real and small: somebody who has an account with an
//     address and one without can tell which row is which.
//
// Two protected profiles with the same name, the same avatar and both carrying
// addresses are therefore not told apart by this line, and that is the deliberate
// cost. The distinguishing the picker does is by name and avatar, both of which
// the owner chooses; anything more would have to be a stable function of the
// address on a row anyone can read, which is the thing that was wrong.

const SEALED_MARK = '•••';

/** A mask for an address that is already legible on the row it sits on. */
function maskAddress(email) {
  const at = String(email || '').indexOf('@');
  return at < 1 ? null : `${email[0]}•••${email.slice(at)}`;
}

const maskedEmail = p => maskAddress(p.email) || (p.emailSealed || p.emailHash ? SEALED_MARK : null);

/**
 * Store an address on a profile: sealed under the profile's own key when it has
 * one, and a blind index either way so two profiles can be told apart without
 * either address being readable.
 */
async function setProfileEmail(p, email) {
  delete p.email; delete p.emailSealed; delete p.emailHash; delete p.emailMask;
  if (!email) return;
  p.emailHash = await blindHash(email);
  if (p.auth && hasDataKey(p.id)) p.emailSealed = await sealField(p.id, email);
  else p.email = email;
}

/** The full address — for the profile's own owner and nobody else. */
async function profileEmail(p) {
  if (p.emailSealed) return (await openField(p.id, p.emailSealed)) ?? null;
  return p.email || null;
}

/** True when some other profile already answers to this address. */
async function emailTaken(email, exceptId = null) {
  const hash = await blindHash(email);
  return (await all('profiles')).some(x => x.id !== exceptId && (x.emailHash ? x.emailHash === hash : x.email === email));
}

// ── Password gate ────────────────────────────────────────────────────────────
// Every password check in the app comes through this one door, and only one
// guess at a time per profile: the count is read, incremented and written
// inside the same link of a promise chain. Guesses fired all at once are spent
// one after another, so they reach the lockout instead of slipping past it
// while the count sits unwritten.

const MAX_FAILS = 5;
const LOCK_STEP = 30000;
const LOCK_MAX = 15 * 60000;
const gate = new Map();

function serialize(id, job) {
  const next = (gate.get(id) || Promise.resolve()).then(job, job);
  gate.set(id, next.then(() => { }, () => { }));
  return next;
}

const lockedFor = (p, now) => Math.max(0, (p?.lockedUntil || 0) - now);

function lockedError(ms) {
  const secs = Math.ceil(ms / 1000);
  const when = secs > 90 ? `${Math.ceil(secs / 60)} minutes` : `${secs} seconds`;
  return Object.assign(new Error(`Too many wrong passwords. Try again in ${when}.`), { status: 429, locked: true, retryAfterMs: ms });
}

/**
 * Spend one guess against a profile. On success the record is brought up to the
 * current hashing cost and `after` runs while the chain still holds the lock,
 * so nothing can slip between the check and what it authorises.
 */
async function withPassword(pid, password, after) {
  return serialize(pid, async () => {
    const p = await get('profiles', pid);
    if (!p) throw Object.assign(new Error('Profile not found'), { status: 404 });
    const now = Date.now();
    const waiting = lockedFor(p, now);
    if (waiting) throw lockedError(waiting);

    if (!p.auth || !(await verifyPassword(String(password ?? ''), p.auth))) {
      p.failCount = (p.failCount || 0) + 1;
      p.lockedUntil = p.failCount >= MAX_FAILS
        ? now + Math.min(LOCK_MAX, LOCK_STEP * 2 ** (p.failCount - MAX_FAILS))
        : null;
      await put('profiles', p);
      const left = lockedFor(p, now);
      if (left) throw lockedError(left);
      throw Object.assign(new Error('Wrong password. Try again.'), { status: 401, needsPassword: true, triesLeft: MAX_FAILS - p.failCount });
    }

    p.failCount = 0;
    p.lockedUntil = null;
    const pw = String(password);
    if (needsRehash(p.auth)) p.auth = await hashPassword(pw);
    if (after) await after(p, pw);
    await put('profiles', p);
    return p;
  });
}

/**
 * Bring a protected profile's data key into memory, minting the vault the first
 * time, then bring anything it wrote before the vault existed under the key.
 * Runs inside the gate, so it never races another attempt.
 */
async function openProfileData(p, password) {
  if (p.vault) {
    const key = await openVault(password, p.vault);
    if (!key) throw Object.assign(new Error('This profile’s data can’t be unlocked on this device.'), { status: 500 });
    setDataKey(p.id, key);
    if (needsRehash(p.vault)) p.vault = await rewrapVault(key, password);
  } else {
    const made = await createVault(password);
    p.vault = made.vault;
    setDataKey(p.id, made.key);
  }
  await encryptRows(p.id);
  if (p.email) await setProfileEmail(p, p.email);
}

/**
 * Bring a profile's data key into memory and do nothing else with it.
 * `openProfileData` above does the housekeeping a sign-in wants — minting a
 * vault the first time, sweeping rows that predate it, re-indexing an address —
 * and a delete wants none of that. It needs the key for one reason: the classes
 * and tasks this profile owns say so only inside their sealed bodies now, so
 * they cannot be found, and therefore cannot be deleted, without it.
 */
async function takeDataKey(p, password) {
  if (!p.vault) return;
  const key = await openVault(password, p.vault);
  if (key) setDataKey(p.id, key);
}

/** Seal any of a profile's private rows that are still lying about in the clear. */
async function encryptRows(pid) {
  for (const [st, owner] of ENCRYPTED_STORES) {
    const raw = await rawByIndex(st, owner, pid).catch(() => []);
    if (!raw.length || raw.every(r => !!r.sealed)) continue;
    for (const row of await byIndex(st, owner, pid).catch(() => [])) await put(st, row);
  }
}

/** Give a profile's rows back in the clear, then give up the key. Order matters. */
async function decryptRows(pid) {
  const snapshot = [];
  for (const [st, owner] of ENCRYPTED_STORES) snapshot.push([st, await byIndex(st, owner, pid).catch(() => [])]);
  dropDataKeys();
  for (const [st, rows] of snapshot) for (const row of rows) await put(st, row);
}

// ── Ownership ────────────────────────────────────────────────────────────────

/** A class the signed-in teacher actually runs. Anyone else gets a 404. */
async function requireClass(id) {
  const p = await requireProfile();
  const c = await get('classes', id);
  if (!c || c.teacherPid !== p.id) throw Object.assign(new Error('Class not found'), { status: 404 });
  return c;
}

/** A task this profile set, or one belonging to a class it runs. */
async function requireTask(id) {
  const p = await requireProfile();
  const t = await get('tasks', id);
  if (!t) throw Object.assign(new Error('Task not found'), { status: 404 });
  const c = t.classId ? await get('classes', t.classId) : null;
  if (t.ownerPid !== p.id && c?.teacherPid !== p.id) {
    throw Object.assign(new Error('That task isn’t yours.'), { status: 403 });
  }
  return t;
}

async function publicUser(p, nowMs = Date.now()) {
  const { level, progress, needed } = levelFromXp(p.xp || 0);
  // "Today" is the student's today: an Indian profile's day turns over at
  // midnight in Kolkata, not in Sydney.
  const tz = timezoneOf(p);
  const today = (await get('activity', `${p.id}:${dayKey(nowMs, tz)}`)) || { questions: 0, correct: 0, xp: 0 };
  return {
    id: p.id, name: p.name, year: p.year, theme: cleanThemePref(p.theme),
    // The language the interface is drawn in. `locale` above is a different
    // thing and stays as it is: it decides how a date, a number and a price are
    // written for this student's region, and a Hindi-medium student in India
    // still reads en-IN dates and ₹ prices. One is region, one is language.
    language: cleanLanguage(p.language),
    // The NCERT term bridge is deliberately not part of `language`. A student
    // who reads the interface in English and studied maths in Hindi is exactly
    // who it is for, and nesting it under the interface language would make
    // them switch the whole app to get it. Off until turned on, like every
    // other setting that changes what a student is shown.
    mathsGloss: p.mathsGloss === true,
    course: p.course || 'nsw', timezone: tz, locale: localeOf(p),
    courseLabel: courseLabel(p.course || 'nsw', p.year, pathwayOf(p), cleanIndiaTrack(p.indiaTrack, p.year)),
    pathway: p.course === 'nsw' && p.year >= 11 ? pathwayOf(p) : null,
    pathwayName: p.course === 'nsw' && p.year >= 11 ? PATHWAYS[pathwayOf(p)].name : null,
    indiaTrack: p.course === 'in' ? cleanIndiaTrack(p.indiaTrack, p.year) : null,
    indiaTrackName: p.course === 'in' ? indiaTrack(p.indiaTrack, p.year).name : null,
    role: p.role || 'student', avatar: p.avatar || '🙂',
    email: await profileEmail(p), provider: p.provider || null, hasPassword: !!p.auth,
    dailyGoal: p.dailyGoal || 10, xp: p.xp || 0, level, levelProgress: progress, levelNeeded: needed,
    streak: await streakFor(p.id, nowMs, tz),
    today: { questions: today.questions, correct: today.correct, xp: today.xp },
    isDemo: !!p.isDemo, handwriting: p.handwriting !== false,
    // Tri-state: true / false when the student chose in Settings, null when
    // they never did. A null profile gets server reading by default only while
    // it is linked to a cloud account and the server says reading is usable
    // (ink/cloudReader.js cloudReadingWanted; ADR-0001 online-first).
    cloudHandwriting: p.cloudHandwriting === true ? true : p.cloudHandwriting === false ? false : null,
    cloudLinked: await profileCloudLinked(p.id),
    cloudMarking: p.cloudMarking === true,
    // Plan and free-tier usage are read from device rows: the entitlement is the
    // server-issued snapshot (or 'free'), the usage is the local counter.
    // The free-tier counter keeps its own clock (entitlementGate's), so the
    // allowance a student is shown and the allowance the gate enforces can
    // never disagree about when the day turns over.
    plan: await planView(p),
    usage: await usageView(p)
  };
}

// ── Question serving ─────────────────────────────────────────────────────────

// The structured Section II bank is 26 kB of question text that only a practice
// paper ever reaches, so — like the year and stream banks behind
// engine/generators/index.js — it is a dynamic chunk rather than freight in the
// entry bundle. A chunk that could not be fetched is not remembered as loaded,
// so one unreachable fetch costs one paper rather than every paper after it.
let multipartBank = null;

function loadMultipart() {
  if (!multipartBank) {
    multipartBank = import('../engine/generators/multipart.js')
      .catch(err => { multipartBank = null; throw err; });
  }
  return multipartBank;
}

// The HSC priorities engine (Prithagoras): its NESA metadata is a chunk of its
// own (vite.config.js 'hsc-priorities'), fetched only when an NSW Year 11–12
// student asks for a paper weighted by the priorities.
let hscPracticeModule = null;

function loadHscPractice() {
  if (!hscPracticeModule) {
    hscPracticeModule = import('../engine/hsc/hscPractice.js')
      .catch(err => { hscPracticeModule = null; throw err; });
  }
  return hscPracticeModule;
}

const indiaGeneratorIds = chapter => [...new Set((chapter?.covers || []).map(c => c.gen))];

/** Attempt-weighted aggregate of rating rows — the legacy, generator-keyed reading of a chapter. */
function aggregateRows(rows, now) {
  const attempts = rows.reduce((n, st) => n + (st.attempts || 0), 0);
  const correct = rows.reduce((n, st) => n + (st.correct || 0), 0);
  const weights = rows.reduce((n, st) => n + Math.max(1, st.attempts || 0), 0);
  const rating = rows.reduce((n, st) => n + (st.rating || START_RATING) * Math.max(1, st.attempts || 0), 0) / Math.max(1, weights);
  const mastery = rows.reduce((n, st) => n + masteryOf(st.rating, st.attempts, st.last_at, now) * Math.max(1, st.attempts || 0), 0) / Math.max(1, weights);
  const last_at = rows.reduce((n, st) => Math.max(n, st.last_at || 0), 0) || null;
  return { attempts, correct, rating, mastery, last_at };
}

/**
 * The evidence on an Indian chapter, in the shape the picker ranks: the
 * chapter's own rating row — with its dot points, traps and recent outcomes —
 * or, on a device whose rows predate chapter keying, the aggregate of the
 * generator rows its covers name, which carries none of those.
 */
function indiaState(chapter, ratings, now = Date.now()) {
  const own = chapter?.id ? ratings[chapter.id] : null;
  // Generator-keyed rows a device recorded before chapters had rows (#300).
  // An India answer is recorded under its chapter id only, so a sibling
  // generator's row (any id other than the chapter's own) is frozen legacy
  // evidence: it is added to the chapter, never double-counted. A generator
  // that shares the chapter's id already lives in `own`.
  const siblings = indiaGeneratorIds(chapter).filter(id => id !== chapter?.id).map(id => ratings[id]).filter(Boolean);
  if (own) {
    const base = { ...own, rating: own.rating || START_RATING, attempts: own.attempts || 0, correct: own.correct || 0 };
    if (!siblings.length) return { ...base, mastery: masteryOf(own.rating, own.attempts, own.last_at, now), legacy: false };
    return { ...base, ...aggregateRows([base, ...siblings], now), legacy: true };
  }
  if (!siblings.length) return { attempts: 0, correct: 0, rating: START_RATING, mastery: 0, last_at: null, legacy: false };
  return { ...aggregateRows(siblings, now), legacy: true };
}

/**
 * The answers on a rating row that no dot point accounts for: what a row keyed
 * by a generator that shares its chapter's id held before chapters recorded
 * dot points, kept whether or not the row has since gained a `dp` map (a new
 * answer, a backup restore) (#300).
 */
function unattributedOf(row) {
  if (!row) return null;
  // Legacy is decided by what the row IS, never by a missing dot point: a row
  // written before rows recorded dot points has no dp map at all; once such a
  // row is written again its pre-cutover totals are frozen in `legacy`
  // (legacyBaselineOf). An answer recorded today without a dot point (a
  // notebook twin, a past-paper question) is current evidence and is never
  // spread over dot points.
  const frozen = row.legacy && typeof row.legacy === 'object' ? row.legacy
    : (!row.dp || typeof row.dp !== 'object') ? row : null;
  const attempts = Number(frozen?.attempts) || 0;
  if (attempts <= 0) return null;
  return { rating: Number(frozen.rating) || START_RATING, attempts, correct: Math.max(0, Math.min(attempts, Number(frozen.correct) || 0)), last_at: frozen.last_at || null };
}

/**
 * The pre-cutover totals of a rating row written before rows recorded dot
 * points, frozen the first time it is written again (#300); null for a
 * current row. Kept on the row as `legacy`.
 */
export function legacyBaselineOf(st) {
  if (!st || (st.dp && typeof st.dp === 'object')) return st?.legacy || null;
  if (!(Number(st.attempts) > 0)) return null;
  return { attempts: Number(st.attempts) || 0, correct: Number(st.correct) || 0, rating: Number(st.rating) || START_RATING, last_at: st.last_at || null };
}

/**
 * The rating state of one Indian dot point: its own state under the chapter,
 * plus the legacy generator evidence that covers it — sibling generators'
 * rows, and the unattributed answers of a generator row sharing the
 * chapter's id (#300).
 */
function indiaDotpointState(chapter, ordinal, chapterRow, ratings, now = Date.now()) {
  const ids = [...new Set((chapter.covers || []).filter(c => c.dp.includes(ordinal)).map(c => c.gen))];
  const own = chapterRow ? dpStateOf(chapterRow, indiaDotpointKey(chapter.id, ordinal)) : null;
  const parts = [];
  if (own?.attempts) parts.push(own);
  if (chapterRow && ids.includes(chapter.id)) { const rest = unattributedOf(chapterRow); if (rest) parts.push(rest); }
  for (const id of ids) if (id !== chapter.id && ratings[id]) parts.push(ratings[id]);
  if (!parts.length) return own || EMPTY_DP();
  if (parts.length === 1 && parts[0] === own) return own;
  const { rating, attempts, correct, last_at } = aggregateRows(parts, now);
  return { ...(own || {}), rating, attempts, correct, last_at };
}

/**
 * The dot points of an Indian chapter in the shape the dot-point picker ranks,
 * limited to the ones an authored form reaches inside the track's window.
 */
function indiaDotpointStates(chapter, chapterRow, trackId, grade, ratings, now = Date.now()) {
  return indiaDotpointsInWindow(chapter, trackId, grade).map(ordinal => {
    const key = indiaDotpointKey(chapter.id, ordinal);
    return {
      id: key, index: ordinal, text: chapter.dotpoints[ordinal],
      ...indiaDotpointState(chapter, ordinal, chapterRow, ratings, now),
      traps: trapsForDotpoint(chapterRow?.traps, key)
    };
  });
}

/**
 * Generate an Indian question at a resolved target. When a misconception is
 * being hunted the bank is asked up to TRAP_SEEK_TRIES times for a form that
 * carries that trap, and `trapKey` in the reply says whether one was found —
 * the same honesty the NSW path keeps, so a "same slip" question is one that
 * can actually spring the slip.
 */
async function createIndiaQuestion(pid, chapter, target, mode, trackId, examId = null, taskId = null, trapKey = null, retarget = null) {
  if (!chapter || !target) throw Object.assign(new Error('That India syllabus target has no authored question form yet.'), { status: 409, code: 'INDIA_TARGET_UNCOVERED' });
  const springs = cand => carriesTrap(chapter.id, cand, trapKey);
  // Only used with no connection: the device draws its own draft, re-resolving
  // the target when the caller can so a chapter is not stuck on one small cell.
  let draftTarget = target;
  const localDraft = () => {
    const targetOf = new Map();
    const picked = drawDistinct(k => {
      const t = (k > 0 && typeof retarget === 'function' && retarget()) || target;
      const cand = generateQuestion(t.generator, t.difficulty);
      targetOf.set(cand, t);
      return cand;
    }, recentlyServedContent(pid), { tries: trapKey ? Math.max(TRAP_SEEK_TRIES, CONTENT_DEDUP_TRIES) : CONTENT_DEDUP_TRIES, accept: trapKey ? springs : null });
    draftTarget = targetOf.get(picked.q) || target;
    return { q: picked.q, repeat: picked.repeat };
  };
  // The server draws inside the one cell it is given. When it flags a repeat
  // and the request can be re-resolved to another cell on the same terms, ask
  // again there rather than hand a student a repeat on a chapter that still
  // has fresh questions (retargetOnRepeat.js; issue #540). Not while a
  // misconception is being worked on: the slip lives on this dot point, and a
  // repeat that can spring it outranks a fresh question that cannot — the
  // same order drawDistinct keeps for a draft, whose re-resolutions the
  // picker keeps on the hunted dot point (chapterRetarget).
  const { out, target: issued } = await serveAvoidingRepeat(t => serveQuestion(pid, {
    generator: t.generator, difficulty: t.difficulty, mode,
    trap: trapKey ? { owner: chapter.id, key: trapKey } : null
  }, localDraft), target, trapKey ? null : retarget);
  const q = out.q;
  const served = out.fields.draftOnly ? draftTarget : issued;
  const delivered = trapKey && out.trapDelivered ? trapKey : null;
  const picked = { repeat: out.repeat };
  const row = {
    id: uuid(), ...out.fields, pid, subtopic: q.subtopic,
    difficulty: q.difficulty || served.difficulty, payload: q,
    // The generator is stored alongside the subtopic because they are not
    // always the same id: a previous-year question's payload names the chapter
    // it belongs to, while the bank that produced it is the archive.
    generator: served.generator,
    india: { chapterId: chapter.id, track: trackId, dotpointIndex: served.dotpointIndex },
    mode, examId, taskId, answered: 0, tries: 0, hintsUsed: 0, createdAt: Date.now()
  };
  await put('questions', row);
  noteServedContent(pid, q);
  return { row, payload: q, trapKey: delivered, target: served, repeat: picked.repeat };
}

// ── Indian smart practice ────────────────────────────────────────────────────
// The same four axes NSW smart practice runs on — retrieval urgency from the
// FSRS rows, weakness weighted by chapter weight, misconception pressure, and
// coverage of the student's own class — scored over the chapters of the
// profile's track at the track's difficulty window, then narrowed to one dot
// point by the same dot-point picker. Nothing here is a second engine: it is
// pickNextAmong and pickDotpoint over Indian ids.

const INDIA_WHY = {
  review: c => translate('msg.reason.review', { name: c.name }),
  'weak-spot': c => translate('msg.reason.weakSpot', { name: c.name }),
  misconception: (c, trap) => (trap ? translate('msg.reason.misconceptionNamed', { name: c.name, label: trap.label }) : translate('msg.reason.misconceptionPlain', { name: c.name })),
  'new-ground': c => translate('msg.reason.newGround', { name: c.name }),
  rotation: (c, _t, track) => translate('msg.reason.rotation', { track, name: c.name }),
  topic: (c, _t, track) => `${track} · focused practice on ${c.name}.`
};

/**
 * The chapters smart practice may draw on right now — the student's own class,
 * plus the year ahead once it has been earned — with every chapter's state.
 * `aheadIds` is what the picker's coverage axis treats as revision rather than
 * own ground; a Class 11 JEE student's Class 12 chapters stay reachable by
 * explicit choice whether or not they are in the pool.
 */
/**
 * The pool a game mode should draw from: this student's own curriculum.
 *
 * Rapid Fire and Match both called scopeForYear() directly, which is the NSW
 * scope and has no India branch — so two top-level navigation items served
 * Australian subtopics to Indian students and then counted the results into
 * India Progress. Everything either mode needs is a chapter with an id and a
 * strand, which both spines provide.
 */
/** The difficulty as the student reads it: the words only where the edition offers a plain list (Prithagoras), the D-coded label elsewhere. */
const diffLabelOf = d => (offering() ? DIFF_WORDS[d] : DIFF_LABELS[d]);

const notOffered = () => Object.assign(new Error('That year or course is not offered yet.'), { status: 400, code: 'COURSE_NOT_OFFERED' });

async function practicePoolFor(profile, now = Date.now()) {
  if (profile.course !== 'in') {
    const { own, revision } = offeredScope(scopeForYear(profile.year, pathwayOf(profile)));
    // Rapid Fire and Match draw only from subtopics the server issues
    // (engine/nswOffer.js); a scope with none has nothing to play.
    const entries = [...own, ...revision].filter(s => nswIssuedLevels(s.id).length > 0);
    if (!entries.length) throw practiceNotOffered();
    return { india: false, entries };
  }
  const trackId = cleanIndiaTrack(profile.indiaTrack, profile.year);
  const ratings = await ratingsFor(profile.id);
  const { pool } = indiaPool(trackId, profile.year, ratings, now);
  return { india: true, trackId, grade: profile.year, entries: pool };
}

/**
 * One drawable question target from that pool.
 *
 * An India chapter is not itself a generator id — the chapter declares which
 * generators cover which dot points, and resolveIndiaTarget picks one inside
 * the track's difficulty window. The Australian scope is already keyed by
 * generator, so it passes straight through.
 */
function practiceTargetFrom(pool, entry, difficulty) {
  if (!pool.india) return { subtopic: entry.id, difficulty };
  const target = resolveIndiaTarget(entry, { track: pool.trackId, grade: pool.grade, difficulty });
  if (!target?.generator) return null;
  // Past-paper questions are deliberately excluded from the timed modes. A
  // board question is written to be worked, not answered in four seconds
  // against Captain Cosine, and its archive is a lazily-loaded chunk that has
  // no business being fetched inside a draw loop. The caller retries.
  if (target.pyq) return null;
  return { subtopic: target.generator, difficulty: target.difficulty ?? difficulty };
}

function indiaPool(trackId, grade, ratings, now) {
  const { own, ahead } = indiaPracticeScope(trackId, grade);
  const states = Object.fromEntries([...own, ...ahead].map(c => [c.id, indiaState(c, ratings, now)]));
  const aheadUnlocked = ahead.length > 0 && indiaAheadUnlocked(own.map(c => states[c.id]));
  return { own, ahead, states, aheadUnlocked, pool: aheadUnlocked ? [...own, ...ahead] : own, aheadIds: new Set(ahead.map(c => c.id)) };
}

/**
 * What to serve an Indian profile next, and why. With `chapter` the choice is
 * the student's (reason 'topic'); without it the optimiser chooses, and the
 * reply carries the reason tag, the plain-language why and the runner-up. The
 * result is a resolved target — chapter, dot point, generator, difficulty in
 * the track's window — and nothing is written, so GET /stats can ask the same
 * question for its "what next" strip.
 */
function indiaPick(p, trackId, ratings, reviews, now, { chapter = null, dotpoint = null, difficulty = null, pyqOnly = false, rand = Math.random() } = {}) {
  const grade = p.year;
  const trackName = indiaTrack(trackId, grade).name;
  const scoped = indiaPool(trackId, grade, ratings, now);
  const { states, aheadIds, aheadUnlocked } = scoped;
  // Smart practice under "past papers only" chooses among the chapters an
  // archive can actually serve; choosing over the whole track first refused
  // most requests with INDIA_PYQ_UNAVAILABLE for a chapter the student never
  // picked (content certification, §06).
  let pool = pyqOnly && !chapter
    ? scoped.pool.filter(c => resolveIndiaTarget(c, { track: trackId, grade, pyqOnly: true, random: () => 0 }))
    : scoped.pool;
  // A named difficulty is a condition on what may be served, never a wish
  // (issue #408). On a chapter or dot point the student chose, a level with no
  // authored form there is refused with the levels that do exist. When the
  // optimiser chooses the chapter, it chooses among the chapters that have the
  // level. A selection nothing can serve at all keeps its own refusal below.
  const askedLevel = namedDifficultyOf(difficulty);
  const levelsOf = (c, dp = null) => indiaLevelsFor(c, { dotpoint: dp, track: trackId, grade, pyqOnly });
  if (askedLevel != null && chapter) {
    const dp = pyqOnly ? null : indiaDotpointIndex(chapter, dotpoint);
    const servable = resolveIndiaTarget(chapter, { dotpoint: dp, track: trackId, grade, pyqOnly, random: () => 0 });
    const levels = levelsOf(chapter, dp);
    if (servable && !levels.includes(askedLevel)) throw difficultyUnavailable(askedLevel, levels, { subtopic: chapter.id, dotpoint: dp, track: trackId });
  }
  if (askedLevel != null && !chapter && pool.length) {
    const atLevel = pool.filter(c => levelsOf(c).includes(askedLevel));
    if (!atLevel.length) throw difficultyUnavailable(askedLevel, pool.flatMap(c => levelsOf(c)), { track: trackId });
    pool = atLevel;
  }
  if (pyqOnly && !chapter && scoped.pool.length && !pool.length) {
    throw Object.assign(
      new Error(`Pri's previous-year archive has no ${trackName} past-paper question for your class yet. Turn the past-papers-only filter off to practise authored questions.`),
      { status: 409, code: 'INDIA_PYQ_UNAVAILABLE' }
    );
  }
  let choice;
  if (chapter) {
    const st = states[chapter.id] || indiaState(chapter, ratings, now);
    choice = { chapter, st, reason: 'topic', reasonTag: null, trap: seekableTraps(st.traps, now)[0] || null, target: null, difficulty: null, nextUp: null, explicit: true };
  } else {
    if (!pool.length) throw Object.assign(new Error('No generated questions are available for this India track yet.'), { status: 409, code: 'INDIA_TRACK_UNCOVERED' });
    const poolIds = new Set(pool.map(c => c.id));
    const reviewsDue = reviews.filter(r => r.dueAt <= now && poolIds.has(r.subtopic)).sort((a, b) => a.dueAt - b.dueAt);
    // A finished placement check nudges which untouched chapter comes first —
    // a bounded prior that stops counting the moment the chapter has evidence.
    const priors = placementPriorsOf(p);
    const picked = pickNextAmong({
      candidates: pool.map(c => ({ id: c.id, weight: c.weight, own: !aheadIds.has(c.id), prior: priors[c.id] || 0 })),
      ratings: states, reviewsDue, rand, recent: recentlyServed(p.id), nowMs: now
    });
    const c = indiaChapter(picked.subtopic);
    const up = picked.nextUp ? indiaChapter(picked.nextUp.subtopic) : null;
    choice = {
      chapter: c, st: states[c.id] || indiaState(c, ratings, now), reason: picked.reason, reasonTag: picked.reasonTag,
      trap: picked.trap, target: picked.target, difficulty: picked.difficulty, explicit: false,
      nextUp: up ? { subtopic: up.id, name: up.name, year: indiaChapterGrade(up), reasonTag: picked.nextUp.reasonTag, label: indiaReasonLabel(picked.nextUp.reasonTag) } : null
    };
  }
  const { chapter: c, st } = choice;
  const chapterRow = ratings[c.id] || null;
  const asked = indiaDotpointIndex(c, dotpoint);
  let dp = null;
  // Past papers are filed by chapter, never by dot point (resolveIndiaTarget
  // consults the archives only for a chapter-level request). Narrowing a
  // "past papers only" request to a dot point the student never named sent
  // every such request to the dot-point branch, so the filter refused even the
  // chapters whose archive does hold questions (content certification, §06).
  // A difficulty the student named on a chapter they chose (the Class X
  // library's D1–D4 buttons, a ?difficulty= link) is held to the track window
  // like every other request (adaptive-08) — and said so when it had to move —
  // and the dot point is then chosen among those authored closest to it.
  // The same holds when the optimiser chose the chapter but the student named
  // the rung (smart practice with a difficulty set): the dot point is chosen
  // among those authored at it, so the rung asked for is served wherever the
  // chapter has it (issue #408).
  const namedDifficulty = difficulty != null && difficulty !== '' && Number.isFinite(Number(difficulty));
  const namedRung = namedDifficulty ? clampToIndiaWindow(Number(difficulty), trackId, grade) : null;
  let dpPool = [];
  if (asked == null && !pyqOnly) {
    dpPool = indiaDotpointStates(c, chapterRow, trackId, grade, ratings, now);
    // With a named difficulty, the dot point is chosen among those authored at
    // that rung, so "this chapter at D3" is not answered with a D1 question
    // because the picker landed on a dot point that has no D3 form.
    if (namedRung != null) {
      // Nearest authored rung per dot point; keep the dot points that get
      // closest to the rung asked for (exactly it, when any has it).
      const gapOf = i => Math.min(Infinity, ...(c.covers || []).filter(cv => cv.dp.includes(i)).flatMap(cv => cv.diff || []).map(r => Math.abs(r - namedRung)));
      const gaps = c.dotpoints.map((_, i) => gapOf(i));
      const best = Math.min(...gaps);
      const atRung = c.dotpoints.map((_, i) => i).filter(i => Number.isFinite(best) && gaps[i] === best).map(ordinal => {
        const key = indiaDotpointKey(c.id, ordinal);
        return { id: key, index: ordinal, text: c.dotpoints[ordinal], ...indiaDotpointState(c, ordinal, chapterRow, ratings, now), traps: trapsForDotpoint(chapterRow?.traps, key) };
      });
      if (atRung.length) dpPool = atRung;
    }
    // A misconception lives on a dot point: when one is being hunted, that dot
    // point is the place to hunt it.
    const preferred = choice.trap?.dotpoint ? dpPool.find(d => d.id === choice.trap.dotpoint) : null;
    dp = preferred || pickDotpoint(dpPool, { rand, nowMs: now, recent: recentlyServedDotpoints(p.id) });
  }
  const ordinal = asked != null ? asked : (dp ? dp.index : null);
  // Difficulty is read off whichever rating describes what is about to be
  // asked — the dot point's own once it has evidence, the chapter's otherwise
  // — then held inside the track's window.
  const basis = dp && dp.attempts ? dp : { rating: st.rating ?? START_RATING, attempts: st.attempts || 0, correct: st.correct || 0, last_at: st.last_at || 0 };
  let want;
  if (difficulty != null && difficulty !== '') want = Number(difficulty);
  else if (choice.explicit || !dp || dp.attempts) {
    want = pickDifficulty(basis.rating, basis.attempts, {
      state: { ...basis, trapPressure: trapPressureOf(st.traps, now), recentWrong: recentWrongOf(st) }, nowMs: now, rand
    });
  } else want = choice.difficulty;
  // A chapter the placement check found a gap in, and that has no practice
  // evidence yet, starts at the bottom of the track's window.
  const placementPrior = placementPriorsOf(p)[c.id] || 0;
  const diagnosticStart = !choice.explicit && !st.attempts && placementPrior > 0 && (difficulty == null || difficulty === '');
  if (diagnosticStart) want = indiaDifficultyWindow(trackId, grade).floor;
  want = clampToIndiaWindow(want, trackId, grade);
  // "Past papers only" is a filter on what may be served, not a preference:
  // when the archive has nothing for the chapter the request is refused with a
  // reason, because serving an authored question under that filter would be
  // telling the student it came from a real paper.
  const target = resolveIndiaTarget(c, { dotpoint: ordinal, difficulty: want, track: trackId, grade, pyqOnly });
  if (!target && pyqOnly) {
    throw Object.assign(
      new Error(`Pri's previous-year archive has no ${trackName} past-paper question for ${c.name} yet. Turn the past-papers-only filter off to practise authored questions on this chapter.`),
      // The nearest chapters that DO have past papers, so the empty state can
      // offer one tap to real exam questions instead of a dead end. Nothing is
      // substituted here: the student chooses.
      { status: 409, code: 'INDIA_PYQ_UNAVAILABLE', detail: { chapter: c.id, alternatives: indiaPyqAlternatives(c, { track: trackId, grade }) } }
    );
  }
  if (!target) {
    throw Object.assign(new Error(`That India ${ordinal != null ? 'dot point' : 'chapter'} has no authored question form at this track yet.`), { status: 409, code: 'INDIA_TARGET_UNCOVERED' });
  }
  // What is said about a question describes the cell that answers it — which
  // may not be `target` when that cell is spent (retargetOnRepeat.js). A
  // misconception hunt whose question could not carry the slip (`untargeted`)
  // says so with the misconception sentence that names no slip.
  const whyFor = (t, { untargeted = false } = {}) => {
    let why = untargeted && choice.reason === 'misconception'
      ? INDIA_WHY.misconception(c, null, trackName)
      : INDIA_WHY[choice.reason](c, choice.trap, trackName);
    if (t.pyq) why += ' ' + translate('msg.why.pyq');
    if (t.dotpointIndex != null) why += ' ' + translate('msg.why.dotPoint', { text: c.dotpoints[t.dotpointIndex] });
    if (t.windowed === false) why += ' ' + translate('msg.why.served', { n: t.difficulty, track: trackName });
    if (diagnosticStart) why += ' ' + translate('msg.why.placement');
    return why;
  };
  // Last line of defence: whatever chose the target, a named level is served
  // at exactly that level inside the track's window or not at all.
  if (askedLevel != null && (target.difficulty !== askedLevel || target.windowed === false)) {
    throw difficultyUnavailable(askedLevel, levelsOf(c, asked), { subtopic: c.id, dotpoint: asked, track: trackId });
  }
  // Where a request goes when the cell it landed on has nothing fresh left: a
  // re-resolution on the same terms (difficulty, archive status, inside the
  // window), each call naming the next place to try (chapterRetarget). A dot
  // point the student named has only its own cells to offer. A chapter — the
  // student's by name, or the optimiser's — was narrowed to one dot point by
  // the picker above, so after that dot point's own cells the chapter's other
  // dot points follow, next-best first: Class X Quadratic Equations has three
  // cells at D2 and the one behind its fourth dot point holds twelve items,
  // fewer than the repeat window, so a chapter request that landed there was
  // served a flagged repeat while the chapter had 1,400 fresh questions (issue
  // #540). A misconception hunt stays on its dot point, online and in the
  // device's offline draft alike: the slip lives there.
  const onTerms = t => (t && t.difficulty === target.difficulty && !!t.pyq === !!target.pyq && (t.windowed !== false) === (target.windowed !== false) ? t : null);
  const retarget = chapterRetarget({
    sameDotpoint: sameTerms(target, () => resolveIndiaTarget(c, { dotpoint: ordinal, difficulty: want, track: trackId, grade, pyqOnly })),
    others: dp && asked == null ? dpPool.filter(d => d !== dp && d.index !== dp.index) : null,
    pickNext: remaining => pickDotpoint(remaining, { rand, nowMs: now, recent: recentlyServedDotpoints(p.id) }),
    resolveAt: next => onTerms(resolveIndiaTarget(c, { dotpoint: next.index, difficulty: want, track: trackId, grade, pyqOnly })),
    hunting: !!choice.trap?.key
  });
  return {
    chapter: c, target, dotpointKey: target.dotpointIndex != null ? indiaDotpointKey(c.id, target.dotpointIndex) : null,
    retarget, whyFor,
    reason: choice.reason, reasonTag: choice.reasonTag, why: whyFor(target), nextUp: choice.nextUp, trap: choice.trap,
    // The same sentence for a question that could not carry the slip.
    whyUntargeted: whyFor(target, { untargeted: true }),
    successTarget: choice.target, mastery: st.mastery || 0, explicit: choice.explicit, aheadUnlocked
  };
}

/**
 * A worked-solution row (answerType 'manual': the question was shown, never marked). Its row is closed (`answered`) only so it is not resumed; it is
 * not a question answered, so no history list, report series, total or streak counts it.
 */
const isWorkedRow = r => r?.payload?.answerType === 'manual' || !!r?.workedReceipt;

/**
 * A profile's attempt rows in the order they were answered.
 *
 * The attempts store is keyed by `${pid}:resolved:<digest>` — an exactly-once
 * claim, not a sequence — so its natural order is the digest's order, which
 * has nothing to do with time. "Recent" on Progress was the last fifteen rows
 * in that order: fifteen answers from anywhere in the history, presented as
 * the latest. Every consumer that means "most recent" reads through here.
 * Ties (the parts of one exam question are resolved in the same millisecond)
 * keep their store order, which is stable.
 */
async function attemptsInOrder(pid) {
  const rows = await byIndex('attempts', 'pid', pid);
  return rows.map((a, i) => [a, i])
    .sort((x, y) => (Number(x[0].createdAt) || 0) - (Number(y[0].createdAt) || 0) || x[1] - y[1])
    .map(([a]) => a);
}

/**
 * The headline totals GET /stats serves, derived from the attempt rows and
 * nothing else (engine/progressTruth.js; docs/product/progress-metrics.md).
 * `attempts` and `correct` keep their old meaning — every marked answer, games
 * included — and `evidence`/`accuracy` are the learning-evidence subset the
 * progress page's accuracy is allowed to quote, gated below its sample floor.
 */
function statsTotals(attempts) {
  const t = attemptTotals(attempts);
  return { attempts: t.answered, correct: t.correct, repeats: t.repeats, scored: t.scored, ms: t.ms, evidence: t.evidence, accuracy: t.accuracy };
}

/**
 * The India chapter a practice request names. A chapter id is taken as is. A
 * generator id — what the Class X NCERT library's practice buttons and older
 * bookmarks send — resolves to the chapter that draws on that generator,
 * preferring one in the student's own track scope and class; before this,
 * 8 of the library's 14 chapters answered INDIA_TOPIC_NOT_FOUND.
 */
function indiaChapterForRequest(subtopic, trackId, grade) {
  const direct = indiaChapter(subtopic);
  if (direct) return direct;
  const users = indiaChaptersForGenerator(subtopic);
  if (!users.length) return null;
  const scope = new Set(indiaScope(trackId, grade).map(c => c.id));
  return users.find(c => scope.has(c.id) && indiaChapterGrade(c) === Number(grade))
    || users.find(c => scope.has(c.id))
    || users.find(c => indiaChapterGrade(c) === Number(grade))
    || users[0];
}

/**
 * The level a request named, as a whole number D1–D4, or null when it named
 * none (adaptive practice).
 */
export function namedDifficultyOf(requested) {
  if (requested == null || requested === '' || !Number.isFinite(Number(requested))) return null;
  return Math.min(4, Math.max(1, Math.round(Number(requested))));
}

/**
 * The refusal for a named difficulty that has no authored form (issue #408).
 *
 * A level that was asked for and does not exist for the chapter / dot point /
 * track is never answered with a question at another level — not even under a
 * notice. Nothing is generated, no question row is written and no allowance is
 * spent. The refusal carries the level asked for and the levels that genuinely
 * exist for the same selection, so the page can name them and the student can
 * choose one; a question is served only after that choice.
 */
export function difficultyUnavailable(requested, available, scope = {}) {
  const levels = [...new Set((available || []).map(Number).filter(d => Number.isInteger(d) && d !== requested))].sort((a, b) => a - b);
  return Object.assign(
    new Error(`There are no questions at ${diffLabelOf(requested) || `D${requested}`} for this ${scope.dotpoint != null ? 'dot point' : 'topic'} yet.`),
    {
      status: 409, code: 'DIFFICULTY_UNAVAILABLE',
      detail: {
        difficultyRequested: requested, requestedLabel: diffLabelOf(requested) || `D${requested}`,
        available: levels.map(d => ({ difficulty: d, label: diffLabelOf(d) || `D${d}` })),
        subtopic: scope.subtopic ?? null, dotpoint: scope.dotpoint ?? null, track: scope.track ?? null
      }
    }
  );
}

/** What a served reply says about the level the request named: always the level served. */
function difficultyServedAs(requested, served) {
  const asked = namedDifficultyOf(requested);
  return asked == null ? {} : { difficultyRequested: asked, difficultyServed: Number(served) };
}

/**
 * The levels an India selection can be served at exactly on a track: the
 * authored forms inside the track's window, or — under "past papers only" —
 * the levels the previous-year archive holds for the chapter.
 */
function indiaLevelsFor(chapter, { dotpoint = null, track, grade, pyqOnly = false }) {
  if (!pyqOnly) return indiaRequestableDifficulties(chapter, { dotpoint, track, grade });
  const { floor, ceiling } = indiaDifficultyWindow(track, grade);
  const out = [];
  for (let d = floor; d <= ceiling; d++) {
    const t = resolveIndiaTarget(chapter, { difficulty: d, track, grade, pyqOnly: true, random: () => 0 });
    if (t && t.windowed !== false && t.difficulty === d) out.push(d);
  }
  return out;
}

/**
 * A re-resolver for the repeat window that only ever offers a target on the
 * same terms as the one already explained to the student — same rung, same
 * past-paper status, same window disclosure — so a retried draw can change
 * which form serves the request but never what the reply said about it.
 */
function sameTerms(target, resolve) {
  return () => {
    const t = resolve();
    return t && t.difficulty === target.difficulty && !!t.pyq === !!target.pyq
      && (t.windowed !== false) === (target.windowed !== false) && t.dotpointIndex === target.dotpointIndex ? t : null;
  };
}

/** GET /stats for an Indian profile: every surface named through the Indian spine. */
async function indiaStats(p, ratings, now) {
  const pid = p.id;
  const trackId = cleanIndiaTrack(p.indiaTrack, p.year);
  const { pool, states, aheadIds, aheadUnlocked } = indiaPool(trackId, p.year, ratings, now);
  const reviews = await byIndex('reviews', 'pid', pid);
  const due = new Set(reviews.filter(r => r.dueAt <= now).map(r => r.subtopic));
  const misconceptions = namedWeaknesses(ratings, now, 6, { india: true, grade: p.year });
  const notes = Object.fromEntries(misconceptions.map(m => [m.subtopic, `keeps repeating: ${m.label}`]));
  const prio = prioritiesAmong(
    pool.map(c => ({ id: c.id, name: c.name, year: indiaChapterGrade(c), strand: c.strand, weight: c.weight, rev: aheadIds.has(c.id) })),
    states, now, 5, notes
  ).map(row => ({ ...row, due: due.has(row.subtopic) }));
  const strandAgg = {};
  for (const c of pool) {
    const m = states[c.id]?.attempts ? states[c.id].mastery : 0;
    strandAgg[c.strand] = strandAgg[c.strand] || { sum: 0, n: 0 };
    strandAgg[c.strand].sum += m; strandAgg[c.strand].n++;
  }
  const strands = Object.entries(strandAgg).map(([name, v]) => ({ name, mastery: Math.round(100 * v.sum / v.n) }));
  const chapters = pool.map(c => {
    const st = states[c.id];
    const m = st.attempts ? st.mastery : 0;
    return {
      id: c.id, name: c.name, year: indiaChapterGrade(c), strand: c.strand, weight: c.weight,
      mastery: Math.round(m * 100), band: st.attempts ? masteryBand(m) : 'unseen',
      attempts: st.attempts, correct: st.correct, due: due.has(c.id), ahead: aheadIds.has(c.id)
    };
  });
  // The "what next" strip: the picker's answer right now, with a fixed jitter
  // seed so the strip does not change on every refresh. The next real serve
  // draws its own randomness, so it can differ — this is a preview, not a lock.
  let recommendation = null;
  try {
    const pick = indiaPick(p, trackId, ratings, reviews, now, { rand: 0.5 });
    recommendation = {
      subtopic: pick.chapter.id, name: pick.chapter.name, year: indiaChapterGrade(pick.chapter), strand: pick.chapter.strand,
      reason: pick.reason, reasonTag: pick.reasonTag, label: indiaReasonLabel(pick.reasonTag), why: pick.why,
      dotpoint: pick.target.dotpointIndex,
      dotpointText: pick.target.dotpointIndex != null ? pick.chapter.dotpoints[pick.target.dotpointIndex] : null,
      difficulty: pick.target.difficulty, misconception: pick.trap?.label || null, nextUp: pick.nextUp
    };
  } catch { recommendation = null; }
  const days = await activityFor(pid);
  const attempts = await attemptsInOrder(pid);
  const totals = statsTotals(attempts);
  const byDiff = [1, 2, 3, 4].map(d => {
    // An accuracy by difficulty: a repeat is in neither side of it.
    const rows = attempts.filter(a => a.difficulty === d && !isRepeatAttempt(a));
    return { difficulty: d, n: rows.length, c: rows.filter(isCreditedCorrect).length };
  }).filter(r => r.n);
  const rushRuns = await byIndex('rushRuns', 'pid', pid);
  const matchRuns = await byIndex('matchRuns', 'pid', pid);
  const exams = await byIndex('exams', 'pid', pid);
  const recent = attempts.slice(-15).reverse().map(a => {
    const named = indiaNameOf(a.subtopic, { grade: p.year });
    return {
      subtopic: a.subtopic, difficulty: a.difficulty, correct: a.correct, created_at: a.createdAt, mode: a.mode,
      name: named ? named.name : (a.subtopic === 'custom' ? translate('msg.custom') : a.subtopic), year: named ? named.year : null
    };
  });
  return {
    course: 'in', indiaTrack: trackId, window: indiaDifficultyWindow(trackId, p.year), aheadUnlocked,
    // Still no NSW-scaled mark, no CBSE percentage, no JEE percentile and no
    // rank: none of those can be honestly derived from a practice history, and
    // the India progress page says so in words.
    predicted: null, trajectory: [],
    // What CAN be said honestly is narrower and more useful: on the marks of
    // this paper the student has actually practised, what would they score.
    // It never scales to the untouched remainder, and it refuses a headline
    // below a coverage floor. See engine/markPredictor.js.
    examPrediction: (() => {
      const blueprint = indiaExamBlueprint({ track: trackId, grade: p.year, variant: p.indiaVariant || 'standard' });
      if (!blueprint?.units?.length) return null;
      // Evidence per chapter as every other India surface reads it: the
      // chapter's row plus its legacy generator rows (#300).
      const evidenceFor = id => { const c = indiaChapter(id); return c ? indiaState(c, ratings, now) : ratings[id]; };
      try { return predictExamMark(blueprint, ratings, { nowMs: now, evidenceFor }); } catch { return null; }
    })(),
    priorities: prio, strands, misconceptions, recommendation, chapters, reviewsDue: due.size,
    activity: days.slice(-120), totals, byDiff,
    bestRush: rushRuns.length ? Math.max(...rushRuns.map(r => r.score)) : 0,
    matchWins: matchRuns.filter(r => r.won).length, matchPlayed: matchRuns.length,
    examCount: exams.filter(e => e.finishedAt).length, inkCount: attempts.filter(a => a.viaInk).length, recent,
    streak: await streakFor(pid, now)
  };
}

// ── India teacher model ──────────────────────────────────────────────────────
// A teacher of an India class sees the evidence the India student product
// shows — chapters started, attempts, demonstrated accuracy, chapter mastery —
// and never an HSC-scaled predicted mark or band. Everything here is computed
// from the same ratings the practice engine writes, keyed by generator id, so
// a chapter covered by a shared generator (an NSW-era bank reused as an asset)
// is still credited to the NCERT chapter the student was actually working on.

/** generator id → the India chapter/topic ids whose covers name it */
const INDIA_CHAPTER_IDS_BY_GEN = (() => {
  const map = Object.create(null);
  for (const ch of [...IN_CHAPTERS, ...OLYMPIAD_TOPICS]) {
    for (const gen of indiaGeneratorIds(ch)) (map[gen] ||= []).push(ch.id);
  }
  return map;
})();

const isIndiaGenerator = id => !!INDIA_CHAPTER_IDS_BY_GEN[id];

/** One evidence row per chapter in the profile's India scope. */
function indiaChapterRows(trackId, year, ratings, now = Date.now()) {
  return indiaScope(trackId, year).map(ch => {
    const st = indiaState(ch, ratings, now);
    return {
      id: ch.id, name: ch.name, strand: ch.strand,
      attempts: st.attempts, correct: st.correct,
      accuracy: st.attempts ? Math.round(100 * st.correct / st.attempts) : null,
      mastery: Math.round(100 * st.mastery),
      band: st.attempts ? masteryBand(st.mastery) : 'unseen'
    };
  });
}

/** Chapter coverage summary — the India product's own numbers, no prediction. */
function indiaEvidence(rows) {
  const started = rows.filter(r => r.attempts > 0);
  return {
    chaptersStarted: started.length, chaptersTotal: rows.length,
    chaptersPractised: rows.filter(r => r.attempts >= 5).length,
    mastery: started.length ? Math.round(started.reduce((n, r) => n + r.mastery, 0) / started.length) : null,
    weakest: [...started].sort((a, b) => a.mastery - b.mastery || (a.accuracy ?? 0) - (b.accuracy ?? 0) || b.attempts - a.attempts).slice(0, 3)
      .map(r => ({ id: r.id, name: r.name, mastery: r.mastery, accuracy: r.accuracy, attempts: r.attempts }))
  };
}

/** Repeated misconceptions for an India profile, named by NCERT chapter. */
function indiaWeaknesses(ratings, nowMs = Date.now(), limit = 6) {
  const out = [];
  for (const [gen, st] of Object.entries(ratings || {})) {
    const ids = INDIA_CHAPTER_IDS_BY_GEN[gen];
    if (!ids) continue;
    const ch = indiaChapter(ids[0]);
    for (const t of activeTraps(st.traps, nowMs)) {
      out.push({
        key: t.key, subtopic: gen, subtopicName: ch?.name || gen, strand: ch?.strand || null, chapterId: ch?.id || null,
        label: t.label, count: t.n, lastAt: t.lastAt, dotpoint: null, dotpointText: null
      });
    }
  }
  return out.sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, limit);
}

/**
 * Distinct days with at least one answered question inside the window, counted
 * in the student's own timezone. A day boundary fixed to one country would
 * start and end an Indian student's day in the middle of their evening.
 */
function activeDaysIn(days, nowMs, windowDays = 28, timezone = defaultTimezone()) {
  const cutoff = dayKey(nowMs - windowDays * 86400000, timezone);
  return days.filter(d => d.questions > 0 && d.date >= cutoff).length;
}

// Intervention thresholds. Each flag carries the plain-language reason a
// teacher would say out loud, so the chip in the class table is explainable.
const INACTIVE_DAYS = 7;
const DROP_WINDOW = 20;
const DROP_POINTS = 15;

function interventionFlags({ attempts, lastActiveAt, sinceMs, overdueTasks, weaknesses, nowMs }) {
  const flags = [];
  const anchor = lastActiveAt || sinceMs || null;
  const idle = anchor ? Math.floor((nowMs - anchor) / 86400000) : null;
  if (!attempts.length) {
    if (idle == null || idle >= INACTIVE_DAYS) {
      flags.push({ code: 'inactive', label: translate('msg.flag.notStarted'), reason: idle == null ? translate('msg.flag.noneYet') : translate('msg.flag.noneSince', { n: idle }) });
    }
  } else if (idle != null && idle >= INACTIVE_DAYS) {
    flags.push({ code: 'inactive', label: translate('msg.flag.inactive', { n: idle }), reason: translate('msg.flag.lastAnswered', { n: idle }) });
  }
  if (overdueTasks.length) {
    flags.push({
      code: 'overdue', label: `${overdueTasks.length} overdue`,
      reason: translate('msg.flag.pastDue', { list: overdueTasks.map(t => `${t.title} (${t.done}/${t.count})`).join(', ') })
    });
  }
  // Accuracy over first sittings only: a run of repeats is neither a rise nor a drop.
  const recent = attempts.filter(a => !isRepeatAttempt(a)).slice(-DROP_WINDOW);
  if (recent.length >= DROP_WINDOW) {
    const half = DROP_WINDOW / 2;
    const acc = rows => Math.round(100 * rows.filter(isCreditedCorrect).length / rows.length);
    const before = acc(recent.slice(0, half));
    const after = acc(recent.slice(half));
    if (before - after >= DROP_POINTS) {
      flags.push({ code: 'accuracy-drop', label: translate('msg.flag.accuracyLabel', { n: before - after }), reason: translate('msg.flag.accuracyFell', { before, after, n: DROP_WINDOW }) });
    }
  }
  const repeated = (weaknesses || []).filter(w => w.count >= TRAP_ACTIVE_AT);
  if (repeated.length) {
    const w = repeated[0];
    flags.push({ code: 'misconception', label: translate('msg.flag.repeated'), reason: translate('msg.flag.seen', { label: w.label, count: w.count, name: w.subtopicName }) });
  }
  return flags;
}

/** The class-analytics row for one on-device student. */
async function studentAnalyticsRow(prof, classTasks, now) {
  const pid = prof.id;
  const ratings = await ratingsFor(pid);
  const attempts = (await byIndex('attempts', 'pid', pid)).sort((a, b) => a.createdAt - b.createdAt);
  const days = await activityFor(pid);
  const lastActiveAt = attempts.length ? attempts[attempts.length - 1].createdAt : null;
  const overdue = [];
  for (const t of classTasks) {
    if (!t.dueAt || t.dueAt > now) continue;
    const tp = await get('taskProgress', `${t.id}:${pid}`);
    if (!tp?.finishedAt) overdue.push({ id: t.id, title: t.title, done: tp?.done || 0, count: t.count });
  }
  const india = (prof.course || 'nsw') === 'in';
  const trackId = india ? cleanIndiaTrack(prof.indiaTrack, prof.year) : null;
  const weaknesses = india ? indiaWeaknesses(ratings, now) : namedWeaknesses(ratings, now);
  // What a teacher is quoted: every sitting as an attempt, correct answers
  // that were not repeats, and an accuracy over the sittings that were not.
  const quoted = quotedTotals(attempts);
  const correct = quoted.correct;
  const base = {
    id: pid, name: prof.name, avatar: prof.avatar, year: prof.year,
    course: prof.course || 'nsw', indiaTrack: trackId,
    courseLabel: courseLabel(prof.course || 'nsw', prof.year, pathwayOf(prof), trackId || 'cbse'),
    attempts: attempts.length, correct, repeats: quoted.repeats,
    accuracy: quoted.scored ? Math.round(100 * correct / quoted.scored) : null,
    streak: await streakFor(pid, now, timezoneOf(prof)), activeDays: activeDaysIn(days, now, 28, timezoneOf(prof)), lastActiveAt,
    misconceptions: weaknesses.slice(0, 3),
    flags: interventionFlags({ attempts, lastActiveAt, sinceMs: prof.createdAt || null, overdueTasks: overdue, weaknesses, nowMs: now })
  };
  if (india) {
    const chapters = indiaChapterRows(trackId, prof.year, ratings, now);
    const evidence = indiaEvidence(chapters);
    return { ...base, predicted: null, evidence, chapters, weakest: evidence.weakest[0]?.name || '—', weakestChapters: evidence.weakest };
  }
  const pred = predictMark(ratings, prof.year, now, pathwayOf(prof));
  return {
    ...base, predicted: pred.mark, evidence: null, chapters: null,
    weakest: priorities(ratings, prof.year, now, 1, pathwayOf(prof))[0]?.name || '—', weakestChapters: []
  };
}

/** The class-analytics row for a progress file imported from another device. */
function importedAnalyticsRow(imp, now) {
  const d = imp.data || {};
  const st = d.student || {};
  const india = st.course === 'in';
  const ratings = d.ratings || {};
  const lastActiveAt = Object.values(ratings).reduce((m, r) => Math.max(m, r?.last_at || 0), 0) || null;
  const attempts = d.totals?.attempts || 0;
  const repeats = Math.min(attempts, d.totals?.repeats || 0);
  // Never more correct answers than sittings an accuracy can be taken over.
  const correct = Math.min(d.totals?.correct || 0, attempts - repeats);
  const weaknesses = india ? indiaWeaknesses(ratings, now) : [];
  const base = {
    id: `import-${imp.id}`, name: st.name || 'Imported student', avatar: st.avatar || '📄', year: st.year,
    course: india ? 'in' : 'nsw', indiaTrack: india ? cleanIndiaTrack(st.indiaTrack, st.year || 9) : null,
    courseLabel: india ? courseLabel('in', st.year || 9, null, cleanIndiaTrack(st.indiaTrack, st.year || 9)) : (st.year ? `Year ${st.year}` : '—'),
    attempts, correct, repeats, accuracy: attempts - repeats > 0 ? Math.round(100 * correct / (attempts - repeats)) : null,
    streak: d.streak || 0, activeDays: null, lastActiveAt,
    misconceptions: weaknesses.slice(0, 3),
    // A file carries totals, not the attempt log, so only the flags a snapshot
    // can justify are raised: inactivity from the last rating timestamp and a
    // repeated misconception from the trap ledger.
    flags: [
      ...(attempts === 0 ? [{ code: 'inactive', label: translate('msg.flag.notStarted'), reason: translate('msg.flag.importedNone') }]
        : lastActiveAt && now - lastActiveAt >= INACTIVE_DAYS * 86400000
          ? [{ code: 'inactive', label: translate('msg.flag.inactive', { n: Math.floor((now - lastActiveAt) / 86400000) }), reason: translate('msg.flag.importedLast', { n: Math.floor((now - lastActiveAt) / 86400000) }) }]
          : []),
      ...interventionFlags({ attempts: [], lastActiveAt: now, sinceMs: now, overdueTasks: [], weaknesses, nowMs: now }).filter(f => f.code === 'misconception')
    ],
    imported: true, importedAt: imp.importedAt
  };
  if (india) {
    const chapters = indiaChapterRows(base.indiaTrack, st.year || 9, ratings, now);
    const evidence = indiaEvidence(chapters);
    return { ...base, predicted: null, evidence, chapters, weakest: evidence.weakest[0]?.name || '—', weakestChapters: evidence.weakest };
  }
  let weakest = '—';
  try { weakest = priorities(ratings, st.year || 9, now, 1, st.pathway || 'advanced')[0]?.name || '—'; } catch { }
  return { ...base, predicted: d.predicted?.mark ?? null, evidence: null, chapters: null, weakest, weakestChapters: [] };
}

/** Class-level chapter table: which NCERT chapters this class finds hardest. */
function classChapterRows(students) {
  const agg = Object.create(null);
  for (const s of students) {
    for (const r of s.chapters || []) {
      if (!r.attempts) continue;
      const a = agg[r.id] ||= { id: r.id, name: r.name, strand: r.strand, students: 0, attempts: 0, correct: 0, masterySum: 0 };
      a.students++; a.attempts += r.attempts; a.correct += r.correct; a.masterySum += r.mastery;
    }
  }
  return Object.values(agg)
    .map(a => ({
      id: a.id, name: a.name, strand: a.strand, students: a.students, attempts: a.attempts, correct: a.correct,
      accuracy: Math.round(100 * a.correct / a.attempts), mastery: Math.round(a.masterySum / a.students)
    }))
    .sort((a, b) => a.mastery - b.mastery || a.accuracy - b.accuracy || b.attempts - a.attempts);
}

/**
 * India targets for a task: {chapterId, dotpoint, track, difficulty}. Accepts
 * explicit target objects and, for the student's own Tasks page, chapter ids or
 * `chapter#dotpoint` refs in the same `subtopics` list the NSW picker uses.
 */
function indiaTargetsFrom(rawTargets, rawSubtopics, rawTrack = null, rawDifficulty = null) {
  const out = [];
  const push = (chapterId, dotpoint, track, difficulty) => {
    if (out.length >= 40) return;
    const chapter = indiaChapter(safeId(chapterId));
    if (!chapter) return;
    const grade = indiaChapterGrade(chapter) || 12;
    const trackId = cleanIndiaTrack(track, grade);
    const ceiling = indiaTrack(trackId, grade).difficultyCeiling || 4;
    const dp = indiaDotpointIndex(chapter, dotpoint);
    const d = difficulty === null || difficulty === undefined || difficulty === '' ? null : Math.min(ceiling, safeInt(difficulty, 1, 4, 2));
    if (out.some(t => t.chapterId === chapter.id && t.dotpoint === dp && t.track === trackId && t.difficulty === d)) return;
    out.push({ chapterId: chapter.id, dotpoint: dp, track: trackId, difficulty: d });
  };
  for (const t of (Array.isArray(rawTargets) ? rawTargets : []).slice(0, 100)) {
    if (!t || typeof t !== 'object') continue;
    push(t.chapterId, t.dotpoint ?? t.dotpointIndex ?? null, t.track ?? rawTrack, t.difficulty ?? rawDifficulty);
  }
  for (const s of (Array.isArray(rawSubtopics) ? rawSubtopics : []).slice(0, 100)) {
    const [chapterId, dp] = String(s || '').split('#');
    if (!SUBTOPIC_BY_ID[chapterId]) push(chapterId, dp === undefined ? null : dp, rawTrack, rawDifficulty);
  }
  return out;
}

function criteriaFor(q) {
  const steps = q.steps || [];
  const marks = Math.min(4, Math.max(1, q.difficulty));
  const keySteps = steps.filter(s => !/^(check|note|bonus)/i.test(s.h)).slice(0, marks);
  if (!keySteps.length) return [{ mark: 1, text: translate('msg.correctFinal') }];
  return keySteps.map((s, i) => ({
    mark: 1,
    text: i === keySteps.length - 1 ? `${s.h}, leading to the correct answer` : s.h
  }));
}

/**
 * Step Check meta for a question: the authored one, or one derived from the
 * answer itself (an expression's canonical form; an equation pinned by its
 * solution). This is what lets ANY question accept marked working.
 */
function stepMetaFor(q) {
  if (q.stepcheck) return q.stepcheck;
  if (derivedMetaOff(q)) return null;   // answer only until the family has a structured meta
  const a = q.answer;
  if (!a) return null;
  if (q.answerType === 'expression' && a.expr) return { kind: 'expression', canonical: a.expr };
  if (q.answerType === 'numeric' && a.value !== undefined) {
    const m = (q.answerPrefix || '').match(/^([a-z])\s*=$/i);
    if (m) return { kind: 'equation', variable: m[1], solutions: [a.value], ...(a.tol > 0 ? { tol: a.tol } : {}), ...(angleUnitOfSuffix(q.answerSuffix) === 'deg' ? { angle: 'deg' } : {}) };
    // Kept identical to the server's stepMetaFor (server/platform/markerOps.js), the marker's authority: a
    // numeric prompt that is one plain single-variable equation is checked as that equation.
    const source = String(q.prompt || '').match(/^\s*\$([^$]+)\$\s*$/);
    const equation = source?.[1]?.trim();
    if (equation && /^[0-9a-z\s+*/().=\-]+$/i.test(equation) &&
        equation.split('=').length === 2 && Number.isFinite(Number(a.value))) {
      const symbols = [...new Set((equation.match(/[a-z]/gi) || []).map(v => v.toLowerCase()))];
      if (symbols.length === 1) return { kind: 'equation', variable: symbols[0], solutions: [a.value], ...(a.tol > 0 ? { tol: a.tol } : {}), source: equation };
    }
  }
  if (q.answerType === 'set' && Array.isArray(a.values) && a.values.length) {
    {
      const asked = String(q.prompt || '').match(/\b(?:values?|solutions?|roots?)\s+of\s+\$([A-Za-z])\$/i);
      return { kind: 'equation', variable: asked ? asked[1] : 'x', solutions: a.values };
    }
  }
  return null;
}

// Figures render as raw markup, so every one is put back through the allowlist
// on the way out as well as on the way in: a device may already be holding a
// row that was stored before the import boundary was closed.
// A row whose payload is the public form: issued, prepared, or an offline draft.
const publicShaped = row => !!(row.serverQuestionId || row.prepared || row.draftOnly || row.examServer);

// Lost-mark explanations restored from a file: catalogue keys only, from the
// namespaces the marker writes, with whole-number line references. A key
// outside those namespaces would render as itself, so it is dropped here.
function safeLostMarks(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map(l => {
    if (!l || typeof l !== 'object') return null;
    const key = typeof l.key === 'string' && /^marks\.lost\.[a-zA-Z]+$/.test(l.key) ? l.key : null;
    if (!key) return null;
    const ruleKey = typeof l.ruleKey === 'string' && /^(?:marks\.rule\.[a-zA-Z]+|misconception\.[a-zA-Z]+\.name)$/.test(l.ruleKey) ? l.ruleKey : null;
    const line = safeInt(l.line, 1, 400, 1);
    const vars = { line };
    if (l.vars && Number.isFinite(Number(l.vars.breakLine))) vars.breakLine = safeInt(l.vars.breakLine, 1, 400, 1);
    return { line, key, vars, ruleKey };
  }).filter(Boolean);
}

const SKETCH_ASK = ['xIntercepts', 'yIntercept', 'turning', 'vertical', 'horizontal'];
/** The features a sketch form asks for, from the closed list the form knows how to take. */
function safeSketchAsk(list) {
  return (Array.isArray(list) ? list : []).filter((k, i, all) => SKETCH_ASK.includes(k) && all.indexOf(k) === i);
}

function sanitize(q, row) {
  if (q.multipart) {
    return {
      id: row.id, multipart: true, title: q.title, stem: q.stem, figure: safeFigure(q.figure),
      subtopicName: q.title, difficulty: q.difficulty, diffLabel: translate('msg.structured'),
      marks: q.totalMarks,
      parts: partsOf(q).map(pt => ({
        key: pt.key, prompt: pt.prompt, answerType: pt.answerType, mcqOptions: pt.mcqOptions,
        inputHint: pt.inputHint, answerPrefix: pt.answerPrefix, answerSuffix: pt.answerSuffix, marks: pt.marks
      })),
      taskId: row.taskId || null
    };
  }
  const s = SUBTOPIC_BY_ID[q.subtopic];
  const dp = s ? dotpointOf(q.subtopic, q.dotpoint) : null;
  const inChapter = row.india ? indiaChapter(row.india.chapterId) : null;
  const inDp = inChapter && Number.isInteger(row.india?.dotpointIndex) ? row.india.dotpointIndex : null;
  return {
    id: row.id, subtopic: inChapter?.id || entryIdOf(q.subtopic),
    subtopicName: inChapter?.name || (q.custom ? q.customName || translate('msg.custom') : (s?.name || q.subtopic)),
    year: inChapter ? indiaChapterGrade(inChapter) : s?.year, strand: inChapter?.strand || s?.strand,
    indiaTrack: row.india?.track || null,
    dotpoint: inChapter ? inDp : (dp ? dp.id : null),
    dotpointText: inChapter && inDp != null ? inChapter.dotpoints[inDp] : (dp ? dp.text : null),
    dotpointIndex: inChapter ? inDp : (dp ? dp.ordinal : null),
    difficulty: q.difficulty, diffLabel: diffLabelOf(q.difficulty) || 'Custom',
    prompt: q.prompt, answerType: q.answerType, mcqOptions: q.mcqOptions,
    // Which features a graph-sketch answer form asks for: names only, never values.
    ...(q.answerType === 'graph-sketch' ? { sketchAsk: safeSketchAsk(q.sketchAsk) } : {}),
    figure: safeFigure(q.figure), code: s?.code || null,
    ...(safeDiagram(q.diagram) ? { diagram: safeDiagram(q.diagram) } : {}),
    // A previous-year question carries its sitting and its sources with it, so
    // the card can say "JEE Advanced 2025 · Paper 1 · Q12" and mean it.
    pyq: !!q.pyq,
    pyqSource: q.pyqSource || null,
    pyqYear: q.pyqYear || null,
    pyqExam: q.pyqExam || null,
    pyqArchive: q.archive || null,
    inputHint: q.inputHint, answerPrefix: q.answerPrefix, answerSuffix: q.answerSuffix,
    hintsAvailable: (q.hints || []).length, hintsUsed: row.hintsUsed || 0,
    // The hint ladder (engine/hintLadder.js): four rungs the server serves and
    // charges. `hintLevel` is the level the server committed for this row.
    // An author-bank question the server says has no rung (`hintsOffered: false`, safeQuestion) offers no ladder at all.
    hintLadder: !q.multipart && !q.custom && !['rush', 'match', 'placement', 'exam'].includes(row.mode) && !row.examId && q.hintsOffered !== false ? HINT_RUNGS.length : 0,
    hintLevel: rungLevelOf(row.hintLevel),
    tutorLevel: row.tutorLevel || 0,
    triesLeft: 2 - (row.tries || 0),
    // Who marks this question as it stands: the server (issued there, its
    // answer key never on this device) or the bundled deterministic engine.
    serverIssued: !!row.serverQuestionId,
    // The server's own id of the issued question: an opaque reference the
    // card passes with a read so the read receipt is bound to this question.
    serverQuestionId: row.serverQuestionId || null,
    // issued: the server's, markable now. prepared: markable once an account
    // binds it. draft: opened with no connection, never markable.
    checkState: row.serverQuestionId ? 'issued' : row.prepared ? 'prepared' : row.draftOnly ? 'draft' : 'legacy',
    supportsSteps: publicShaped(row) ? q.supportsSteps === true : !!stepMetaFor(q),
    // The server says, on the question it issued, that it will pay step marks on it (stamped, a paying mode, the switch on). Never inferred on the device.
    stepMarks: publicShaped(row) && q.stepMarks === true,
    criteria: publicShaped(row)
      ? Array.from({ length: Math.min(4, Math.max(1, Number(q.criteriaCount) || 1)) },
        (_, i) => ({ mark: 1, text: translate('msg.methodCriterion', { n: i + 1 }) }))
      : criteriaFor(q),
    taskId: row.taskId || null
  };
}

// How many seeds to look through when a specific misconception is being
// hunted. Generation is a few hundred microseconds of local arithmetic and
// nothing is written until one is chosen, so this costs a student nothing —
// but it is bounded, because a trap the bank cannot produce must not spin.
const TRAP_SEEK_TRIES = 12;

/**
 * Generate a question, optionally aimed at one dot point and one misconception.
 * Returns the payload and an honest account of what was actually honoured, so
 * a caller never claims a focus the generator did not deliver.
 */
function generateFocused(subtopic, difficulty, { dotpointId = null, trapKey = null, recent = [] } = {}) {
  const want = dotpointIsGeneratable(dotpointOf(subtopic, dotpointId)) ? dotpointId : null;
  // `dotpointExact` is the bank's own word for whether the question it just
  // built really exercises what was asked for. It is the only thing allowed to
  // decide that a dot point was practised.
  const delivered = q => (want && q?.dotpointExact ? want : null);
  const gen = () => generateQuestion(subtopic, difficulty, undefined, want || undefined);
  const springs = q => carriesTrap(subtopic, q, trapKey);
  // Bounded either way: a trap the bank cannot produce, or a pool too small to
  // avoid the repeat window, ends in the best candidate rather than a spin.
  const picked = drawDistinct(gen, recent, {
    tries: trapKey ? Math.max(TRAP_SEEK_TRIES, CONTENT_DEDUP_TRIES) : CONTENT_DEDUP_TRIES,
    accept: trapKey ? springs : null
  });
  const q = picked.q;
  return { q, dotpoint: delivered(q), trapKey: trapKey && picked.accepted && springs(q) ? trapKey : null, repeat: picked.repeat };
}

async function createQuestion(pid, subtopic, difficulty, mode, examId = null, taskId = null, customQ = null, focus = null) {
  // An exam paper is one sitting and a teacher's own question has no server
  // copy; both stay device rows. Every other generated question is the
  // server's (see serveQuestion).
  if (customQ || examId) {
    const made = customQ ? null : generateFocused(subtopic, difficulty, { ...(focus || {}), recent: recentlyServedContent(pid) });
    const q = customQ ? { ...customQ, custom: true } : made.q;
    const row = {
      id: uuid(), pid, subtopic: q.subtopic || 'custom', difficulty: q.difficulty || 2, payload: q,
      mode, examId, taskId, answered: 0, tries: 0, hintsUsed: 0, createdAt: Date.now()
    };
    await put('questions', row);
    if (!customQ) noteServedContent(pid, q);
    return { row, payload: q, dotpoint: made?.dotpoint || null, trapKey: made?.trapKey || null, repeat: !!made?.repeat };
  }
  const want = dotpointIsGeneratable(dotpointOf(subtopic, focus?.dotpointId)) ? focus.dotpointId : null;
  const out = await serveQuestion(pid, {
    generator: subtopic, difficulty, mode, dotpoint: want, aimed: focus?.aimed === true && !!want,
    trap: focus?.trapKey ? { owner: subtopic, key: focus.trapKey } : null
  }, cell => generateFocused(subtopic, cell?.difficulty ?? difficulty, { ...(focus || {}), ...(cell ? { dotpointId: cell.dotpoint } : {}), recent: recentlyServedContent(pid) }));
  const q = out.q;
  const row = {
    id: uuid(), ...out.fields, pid, subtopic: q.subtopic || subtopic, difficulty: q.difficulty || 2, payload: q,
    mode, examId, taskId, answered: 0, tries: 0, hintsUsed: 0, createdAt: Date.now()
  };
  await put('questions', row);
  noteServedContent(pid, q);
  return {
    row, payload: q,
    // `dotpointExact` is the bank's own word for whether the question really
    // exercises what was asked for; only that may say a dot point was practised.
    dotpoint: want && q.dotpointExact ? want : null,
    trapKey: focus?.trapKey && out.trapDelivered ? focus.trapKey : null,
    repeat: out.repeat
  };
}

function displayAnswer(q) {
  const a = q.answer;
  switch (q.answerType) {
    case 'mcq': return q.mcqOptions?.[a.correctIndex] ?? '';
    case 'numeric': {
      if (a.canonicalInput) return a.canonicalInput;
      if (a.simplestFraction) return `${a.simplestFraction.n}/${a.simplestFraction.d}`;
      if (a.surdForm) return `${a.surdForm.k === 1 ? '' : a.surdForm.k}√${a.surdForm.r}`;
      return `${q.answerPrefix ? q.answerPrefix + ' ' : ''}${a.value}${q.answerSuffix ? ' ' + q.answerSuffix : ''}`;
    }
    case 'expression': return a.expr;
    case 'set': return a.values.join(', ');
    case 'point': return `(${a.x}, ${a.y})`;
    case 'ratio': return `${a.a} : ${a.b}`;
    case 'working': return a.canonicalWorking || '';
    case 'interval': {
      const region = authoredRegion(a);
      return region ? formatRegion(region, a.variable || 'x') : (a.region || '');
    }
    case 'matrix': return Array.isArray(a.rows) ? formatMatrix(a.rows) : '';
    case 'vector': return Array.isArray(a.components) ? formatVector(a.components) : '';
    default: return '';
  }
}

// ── Submission identity (§09) ────────────────────────────────────────────────
// A practice submission carries a client idempotency key: one per tap of
// Submit, reused unchanged when the same submission is retried after a timeout
// or replayed after the app was killed mid-submit. The key is bound to the
// content it was minted for by a digest, so a key can only ever answer the
// request it first answered.

const SUBMISSION_ID = /^[A-Za-z0-9_-]{8,80}$/;

/** The request's idempotency key, or null when it carries none (or a malformed one). */
export function submissionIdOf(body) {
  const id = body?.submissionId;
  return typeof id === 'string' && SUBMISSION_ID.test(id) ? id : null;
}

/** A stable digest of what a submission asked to be marked. Not a security hash. */
export function submissionDigest(answer, steps) {
  const text = JSON.stringify([String(answer ?? ''), steps === undefined || steps === null ? '' : String(steps)]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}`;
}

/**
 * The deterministic marking of one practice answer, with no side effects. The
 * live submit and an idempotent replay share it, so a replay explains the
 * answer with exactly the feedback the first delivery gave.
 */
function markSubmission(q, answer, steps) {
  const result = checkAnswer(q, answer);
  let feedback = result.feedback;
  if (!result.correct && q.answerType === 'mcq' && q.answer.optionTraps) {
    feedback = q.answer.optionTraps[Number(answer)] || feedback;
  }
  let stepReport = null;
  const meta0 = stepMetaFor(q);
  if (steps && meta0) {
    try { stepReport = stepCheck(meta0, steps); } catch { stepReport = null; }
  }
  // Working-type questions mark every submitted line — surface that report
  if (!stepReport && result.stepReport) stepReport = result.stepReport;
  // Method marks under the exam rule: a wrong answer with working that moves
  // the solution on earns marks for those lines; restating the question does
  // not. Practice and exams share methodMarks() so the two never disagree.
  let partial = null;
  if (!result.correct && !result.invalid && steps && String(steps).trim() && meta0) {
    try {
      const mm = methodMarks({ meta: meta0, working: String(steps), marks: criteriaFor(q).length, prompt: q.prompt, report: stepReport });
      if (mm) partial = { okLines: mm.okLines, awarded: mm.awarded, note: mm.note, lost: mm.lost };
    } catch { partial = null; }
  }
  return { result, feedback, stepReport, partial, meta0 };
}

function solutionOf(q) {
  return { steps: q.steps, answerText: displayAnswer(q), criteria: criteriaFor(q), solutionText: q.solutionText };
}

/**
 * The recorded outcome of a submission this question has already taken, or
 * null when `submissionId` is new to it. The verdict comes from what was
 * recorded, never from marking again: an engine that changed between the
 * first delivery and the replay cannot move a mark that already stands.
 */
/** The explanation a submission was answered with, as stored with its record. */
/**
 * What the server's reading floor said about the page (ADR-0001 amendment 19 Nov 2026): the lines it left out as "couldn't
 * read" and that nothing was confirmed by the student. Display only; never a mark.
 */
function readingFloorOf(reading) {
  if (!reading || typeof reading !== 'object' || !Array.isArray(reading.excludedLines)) return {};
  return { reading: { studentConfirmed: false, excludedLines: reading.excludedLines.filter(Number.isInteger).slice(0, 80),
    lineStates: Array.isArray(reading.lineStates) ? reading.lineStates.slice(0, 80).map(x => (x === 'not-read' ? 'not-read' : 'judged')) : [] } };
}

function replayRecord({ feedback, stepReport, partial, diagnosis }) {
  return {
    feedback: feedback ?? null,
    stepReport: stepReport ?? null,
    partial: partial ?? null,
    diagnosis: diagnosis ?? null
  };
}

function storedReplay(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    feedback: raw.feedback ?? null,
    stepReport: raw.stepReport ?? null,
    partial: raw.partial ?? null,
    diagnosis: raw.diagnosis ?? null
  };
}

// Project only server-attested numerical marks. A legacy/partial receipt that
// has no explicit numbers is UNKNOWN, not 0 or full marks. Never reconstruct
// awards from correctness, method text, a client rubric or a sync projection.
function certifiedPracticeMarks(receipt) {
  const earned = receipt?.marksEarned, possible = receipt?.marksPossible;
  if (receipt?.authoritative !== true ||
      !Number.isInteger(earned) || !Number.isInteger(possible) ||
      possible < 1 || possible > 4 || earned < 0 || earned > possible ||
      (receipt.correct === true && earned !== possible) ||
      (receipt.invalid === true && earned !== 0) ||
      (receipt.revealed === true && earned !== 0) ||
      (receipt.correct === false && earned === possible) ||
      (receipt.partial != null && receipt.correct === false &&
        receipt.partial.awarded !== earned)) {
    throw Object.assign(new Error('The server has not certified a consistent numerical mark for this attempt.'), {
      status: 503, code: 'GRADE_MARKS_UNCERTIFIED'
    });
  }
  // A repeat is the server's finding; the card says the answer earned nothing.
  return { marksEarned: earned, marksPossible: possible, ...(receipt.repeat === true ? { repeat: true } : {}) };
}

/**
 * The server-certified mark of an answered question, or null. Read from the
 * receipt the server sent (never inferred on the device), through the same
 * consistency rules the card uses; anything uncertified counts for nothing.
 */
function certifiedMarksOfRow(row) {
  const receipt = row?.serverReceipt;
  if (!receipt) return null;
  try {
    const marks = certifiedPracticeMarks(receipt);
    return { earned: marks.marksEarned, possible: marks.marksPossible, repeat: marks.repeat === true, markRows: receipt.markRows || null };
  } catch { return null; }
}

async function replaySubmission(p, row, q, submissionId, requestDigest, answer, steps) {
  const recorded = row.answered ? row.resolution : null;
  // A question skipped after its first try has no try left to report: the
  // replay falls through to the skipped refusal instead of reopening it.
  const tried = !row.answered && !row.discardedAt ? row.lastTry : null;
  const match = recorded?.submissionId === submissionId ? recorded
    : tried?.submissionId === submissionId ? tried : null;
  if (!match) return null;
  const digest = match === recorded ? recorded.requestDigest : tried.digest;
  if (digest !== requestDigest) {
    throw Object.assign(new Error('This submission id already answered a different answer.'), { status: 409, code: 'SUBMISSION_ID_REUSED' });
  }
  const owner = evidenceKeyOf(row, q);
  // The explanation the student was given is the one stored with the record.
  // Only a record written before explanations were stored is explained again.
  const stored = storedReplay(match.replay);
  const { feedback, stepReport, partial, diagnosis } = stored || (row.serverQuestionId
    ? { feedback: null, stepReport: null, partial: null, diagnosis: null }
    : (() => {
        const m = markSubmission(q, answer, steps);
        return { ...m, diagnosis: m.stepReport?.diagnosis || null };
      })());
  if (row.serverQuestionId && !(match === tried ? tried.serverReceipt : row.serverReceipt)?.authoritative) {
    throw Object.assign(new Error('The stored authoritative grade receipt is unavailable.'), {
      status: 503, code: 'GRADE_RECEIPT_MISSING'
    });
  }
  const replayMarks = row.serverQuestionId
    ? certifiedPracticeMarks(match === tried ? tried.serverReceipt : row.serverReceipt) : {};
  if (match === tried) {
    return {
      ...(row.serverQuestionId ? {
        ...replayMarks,
        authoritative: true, attemptId: tried.serverReceipt.attemptId,
        serverAcknowledgedAt: tried.serverReceipt.serverAcknowledgedAt
      } : { authoritative: false }),
      correct: false, resolved: false, triesLeft: 1,
      feedback: feedback || translate('msg.notQuite'), stepReport, partial,
      diagnosis: diagnosis || null,
      misconception: await namedTrap(p.id, owner, tried.trapHit || null),
      submissionId, replayed: true
    };
  }
  let streak = 0;
  try { streak = await streakFor(p.id, Date.now(), timezoneOf(p)); } catch { }
  const correct = !!recorded.correct;
  return {
    correct, resolved: true, feedback, stepReport, partial: correct ? null : partial,
    diagnosis: diagnosis || null,
    misconception: await namedTrap(p.id, owner, recorded.trapHit || null),
    solution: row.serverQuestionId ? row.serverReceipt.solution || null : solutionOf(q),
    ...(row.serverQuestionId ? readingFloorOf(row.serverReceipt?.reading) : {}),
    // Replayed mark explanations come from the same immutable server receipt.
    ...(row.serverQuestionId && row.serverReceipt?.markRows ? { markRows: row.serverReceipt.markRows } : {}),
    ...(row.serverQuestionId && row.serverReceipt?.methodScheme?.paid === true && row.serverReceipt.methodCriteria && !['rush', 'match', 'placement'].includes(row.mode) ? { methodScheme: row.serverReceipt.methodScheme, methodCriteria: row.serverReceipt.methodCriteria } : {}),
    ...(row.serverQuestionId ? {
      ...replayMarks,
      authoritative: true, attemptId: row.serverReceipt.attemptId,
      serverAcknowledgedAt: row.serverReceipt.serverAcknowledgedAt
    } : { authoritative: false }),
    xp: recorded.xp ?? 0, totalXp: recorded.totalXp ?? p.xp ?? 0, level: recorded.level ?? levelFromXp(p.xp || 0),
    ratingDelta: recorded.ratingDelta ?? 0, mastery: recorded.mastery ?? 0, band: recorded.band ?? null,
    predicted: recorded.predicted ?? null, streak, newBadges: [],
    submissionId, replayed: true
  };
}

async function resolve(profile, row, q, correct, answerGiven, ms, mode, viaInk = false, resolution = {}) {
  const pid = profile.id;
  const now = Date.now();
  // Evidence lands on the chapter for an Indian question, on the subtopic for
  // an NSW one — never on the generator that happened to author the form.
  const owner = evidenceKeyOf(row, q);
  const st = (await getRating(pid, owner)) || { rating: START_RATING, attempts: 0, correct: 0, last_at: null };
  // Every level of tutor help counts as one hint: the same 15% a hint bulb
  // costs, under the same floor (adaptive.js), so a tutored success is credited
  // less than an independent one and never more than a hinted one.
  const tutorLevel = Math.max(0, Math.min(3, Number(row.tutorLevel) || 0));
  const helpUsed = (row.hintsUsed || 0) + tutorLevel;
  // `row.tries` counts the wrong tries this question has already spent — it is
  // only ever bumped by a first answer that was wrong (POST /practice/:id/submit).
  // Each one is help in the same sense a hint is: the student was told the
  // first answer was wrong. Subtracting one for a correct answer — a holdover
  // from when `tries` counted every submission — handed a second-try success
  // the full unaided rating gain, while the same attempt was filed as
  // `supported` and graded Hard. One rule, one weighting (§12, #246).
  const effHints = helpUsed + Math.max(0, row.tries || 0);
  let ratingAfter = st.rating;
  const isRush = mode === 'rush' || mode === 'match';
  // A repeat of a question whose solution this account has already been shown
  // is recorded, and earns nothing: no rating, review, mastery or XP.
  // An exam item flagged the same way by the server's result arrives through
  // `resolution.repeat` (the paper's receipt is stored only after recording).
  const isRepeat = row.serverReceipt?.repeat === true || resolution?.repeat === true;
  const isCustom = q.custom || isRepeat;
  let ratingNext = null;

  if (!isRush && !isCustom) {
    ratingAfter = updateRating(st.rating, st.attempts, q.difficulty, correct, effHints);
    const dp = { ...(st.dp || {}) };
    const credited = row.india ? [indiaDpKeyOf(row)].filter(Boolean) : dotpointsCredited(q);
    for (const dpId of credited) {
      const prev = dpStateOf(st, dpId);
      dp[dpId] = {
        rating: updateRating(prev.rating, prev.attempts, q.difficulty, correct, effHints),
        attempts: prev.attempts + 1,
        correct: prev.correct + (correct ? 1 : 0),
        last_at: now
      };
    }
    const clean = correct && !helpUsed && !(row.tries || 0);
    const opportunities = row.serverQuestionId
      ? new Set((row.serverRepairOpportunities || []).map(why => misconceptionIdForTrap(owner, why)).filter(Boolean))
      : repairOpportunitiesOf(q, owner);
    // A clean, fully verified piece of working is also an opportunity for each
    // misconception Step Check can see in working (misconceptions.js).
    if (clean) for (const key of verifiedWorkingRepairs(st.traps, resolution?.stepReport)) opportunities.add(key);
    const traps = clean ? decayTraps(st.traps, opportunities) : (st.traps || {});
    const recent = [correct ? 1 : 0, ...(Array.isArray(st.recent) ? st.recent : [])].slice(0, RECENT_WINDOW);
    ratingNext = {
      ...st, key: `${pid}:${owner}`, pid, subtopic: owner,
      rating: ratingAfter, attempts: st.attempts + 1,
      correct: st.correct + (correct ? 1 : 0), last_at: now,
      dp, traps, recent,
      ...(legacyBaselineOf(st) ? { legacy: legacyBaselineOf(st) } : {})
    };
  }

  let reviewNext = null;
  if ((mode === 'practice' || mode === 'review' || mode === 'task') && !q.custom) {
    const key = `${pid}:${owner}`;
    const rev = await get('reviews', key);
    // A repeat earns nothing, but a review that was due has still been sat: it
    // is rescheduled as if help had been used (never as an easy recall), so a
    // chapter whose few questions have all been seen does not stay due for
    // ever. A repeat never starts a review schedule.
    const grade = gradeFor({
      correct, hintsUsed: isRepeat ? Math.max(1, helpUsed) : helpUsed, tries: row.tries || 0,
      ms: ms || 0, difficulty: q.difficulty || 2
    });
    if (rev) reviewNext = { ...rev, subtopic: owner, ...scheduleReview(rev, grade, now) };
    else if (!isRepeat && st.attempts + 1 >= 3) reviewNext = { key, pid, subtopic: owner, ...scheduleReview(null, grade, now) };
  }

  const xp = isRepeat ? 0 : isRush ? (correct ? 6 : 0) : xpFor(q.difficulty, correct, 0, effHints);
  // The profile row this request read may be stale by now: a placement answer,
  // a settings change or another tab can have written it while this request
  // awaited. XP is therefore added to the row as it is at write time below
  // (`profileNext`), so neither side's write can roll the other back.
  let profileNext = { ...profile, xp: (profile.xp || 0) + xp };
  const tz = timezoneOf(profile);
  const date = dayKey(now, tz);
  const activityKey = `${pid}:${date}`;
  const activityNext = (await get('activity', activityKey))
    || { key: activityKey, pid, date, questions: 0, correct: 0, xp: 0, ms: 0, predicted: null };
  // A repeat (M3). One rule per counter, the same on this device and on a
  // device that restores the attempt from the server (cloudSyncRestore.js):
  //   · the day's `questions` — counts. The student did sit a question; the
  //     day is an active day and the streak is kept.
  //   · the day's `correct` — does not count. A correct answer to content whose
  //     solution the account has already seen is not a result.
  //   · a teacher's task: `done` advances (the question was sat, so the task
  //     can still be finished when its pool has run out of unseen content),
  //     `correct` does not, and `repeats` records why the two differ.
  //   · badges — none is earned on a repeat, and no repeat is counted towards
  //     one later (badges.js).
  //   · rating, review start, mastery and XP — nothing, as above.
  // A teacher's custom question is different: it has no chapter to rate, but
  // its answer is a real first result and counts as `correct` in all of these.
  const creditedCorrect = correct && !isRepeat;
  activityNext.questions += 1;
  activityNext.correct += creditedCorrect ? 1 : 0;
  activityNext.xp += xp || 0;
  activityNext.ms += ms || 0;

  const projectedRatings = await ratingsFor(pid);
  if (ratingNext) projectedRatings[owner] = ratingNext;
  const pred = predictMark(projectedRatings, profile.year, now, pathwayOf(profile));
  activityNext.predicted = pred.mark;

  let taskProgressNext = null;
  if (row.taskId) {
    const key = `${row.taskId}:${pid}`;
    const task = await get('tasks', row.taskId);
    const tp = (await get('taskProgress', key)) || { key, taskId: row.taskId, pid, done: 0, correct: 0, finishedAt: null };
    taskProgressNext = {
      ...tp, done: tp.done + 1, correct: tp.correct + (creditedCorrect ? 1 : 0),
      ...(isRepeat ? { repeats: (Number(tp.repeats) || 0) + 1 } : {})
    };
    if (task && taskProgressNext.done >= task.count && !taskProgressNext.finishedAt) taskProgressNext.finishedAt = now;
  }

  // The attempt id is also the exactly-once claim. It is a keyed digest of the
  // opaque question id, so it is stable across tabs/restarts without linking an
  // attempts-row dump back to the clear question primary key.
  const evidenceKey = resolution?.evidenceKey ? String(resolution.evidenceKey) : null;
  const claimSource = evidenceKey
    ? `india-exam-resolution:${row.examId || 'unknown'}:${row.id}:${evidenceKey}`
    : `practice-resolution:${row.id}`;
  const claim = await blindHash(claimSource);
  const attempt = {
    id: `${pid}:resolved:${claim}`,
    pid, questionId: row.id, subtopic: owner, generator: q.subtopic, difficulty: q.difficulty || 2,
    // A grade event pulled back from the server must not award XP/mastery a
    // second time on the device that already committed this exact receipt.
    ...(row.serverQuestionId && row.serverReceipt?.attemptId
      ? {
          serverAttemptId: row.serverReceipt.attemptId,
          ...certifiedPracticeMarks(row.serverReceipt)
        } : {}),
    // A paper the server marked: the attempt id its result gave this question
    // (or part), so the event pulled back later is recognised as this one.
    ...(resolution?.serverAttemptId ? { serverAttemptId: String(resolution.serverAttemptId) } : {}),
    ...(resolution?.repeat === true ? { repeat: true } : {}),
    // Which item, at which content version, this attempt was made on — so it
    // stays interpretable after the bank changes. A row from before identity
    // existed reads as the legacy version, never as current content.
    ...attemptContentRef(q),
    correct: correct ? 1 : 0, answerGiven: String(answerGiven ?? '').slice(0, 300),
    ms: ms || 0, hintsUsed: row.hintsUsed || 0, mode, viaInk,
    // Learner-state evidence (§12): a success with hints, tutor help or a
    // second try is supported evidence, never independent mastery.
    tutorLevel,
    support: helpUsed || (row.tries || 0) ? 'supported' : 'independent',
    evidenceKey,
    ratingBefore: st.rating, ratingAfter, createdAt: now
  };

  const stNew = ratingNext || st;
  const mastery = stNew ? Math.round(masteryOf(stNew.rating, stNew.attempts, stNew.last_at, now) * 100) : 0;
  const coreMeta = {
    xp, totalXp: profileNext.xp, level: levelFromXp(profileNext.xp),
    ratingDelta: ratingAfter - st.rating, mastery, band: masteryBand(mastery / 100),
    predicted: profile.course === 'in' ? null : pred
  };
  // The submission that resolved this question is recorded with the verdict,
  // in the same transaction, so a replay of it can never find one without the
  // other (§09).
  const submission = resolution?.submission?.submissionId ? resolution.submission : null;
  const { lastTry: _spentTry, ...settledRow } = row;
  const questionNext = {
    ...settledRow, answered: 1, resolvedAt: now,
    resolution: {
      correct: !!correct, at: now, ...coreMeta,
      ...(submission ? {
        submissionId: submission.submissionId,
        requestDigest: submission.requestDigest,
        trapHit: submission.trapHit || null,
        // What the student was told, as it was told: a replay hands this back
        // rather than asking whatever engine is installed by then (§09).
        ...(submission.replay ? { replay: submission.replay } : {})
      } : {})
    }
  };

  const learningOps = [
    // `add`, not `put`: collision means another delivery already won.
    { type: 'add', store: 'attempts', value: attempt },
    ...(ratingNext ? [{ type: 'put', store: 'ratings', value: ratingNext }] : []),
    ...(reviewNext ? [{ type: 'put', store: 'reviews', value: reviewNext }] : []),
    { type: 'put', store: 'profiles', value: profileNext },
    { type: 'put', store: 'activity', value: activityNext },
    { type: 'put', store: 'questions', value: questionNext },
    ...(taskProgressNext ? [{ type: 'put', store: 'taskProgress', value: taskProgressNext }] : [])
  ];
  try {
    // XP is added to the profile row as it is at write time, under the
    // per-profile row lock, so a concurrent placement step or settings change
    // is never rolled back by this write (and vice versa).
    await withProfileRow(pid, async freshProfile => {
      if (freshProfile) profileNext = { ...freshProfile, xp: (freshProfile.xp || 0) + xp };
      const ops = learningOps.map(op => (op.store === 'profiles' ? { ...op, value: profileNext } : op));
      // A practice attempt and its cloud queue entry are one write (§22): an app
      // killed after the commit can no longer leave an attempt the cloud never
      // hears about.
      if (resolution?.syncQueue === true) {
        await stageAttemptProgress(pid, row.id, attempt.id, queueOp => atomicBatch([...ops, queueOp]));
      } else {
        await atomicBatch(ops);
      }
    });
  } catch (err) {
    // The attempt key is the authoritative exactly-once claim. A collision on
    // that key means another delivery already committed this same resolution;
    // any other transaction failure must remain visible to the caller.
    const existingAttempt = await get('attempts', attempt.id).catch(() => null);
    if (existingAttempt) {
      throw Object.assign(new Error('Already answered'), {
        status: 409, code: 'ALREADY_RESOLVED', idempotent: true
      });
    }
    throw err;
  }

  // Only now is it safe to update the object the caller is still holding.
  profile.xp = profileNext.xp;
  coreMeta.totalXp = profileNext.xp;
  coreMeta.level = levelFromXp(profileNext.xp);

  // Badges are derived, fixed-key and idempotent. They are intentionally after
  // the learning transaction: a badge may be recomputed after a crash, while
  // an attempt/rating/activity split-brain must never be possible.
  let newBadges = [];
  try {
    newBadges = await checkBadges(pid, {
      type: 'attempt', difficulty: q.difficulty, correct,
      hintsUsed: helpUsed, year: profile.year, xp: profileNext.xp,
      ...(isRepeat ? { repeat: true } : {})
    }, now, tz);
  } catch { /* core learning result is already durable */ }

  let streak = 0;
  try { streak = await streakFor(pid, now, tz); } catch { }

  return { ...coreMeta, streak, newBadges };
}

// ── Record builders for file-sourced data ────────────────────────────────────
// One builder per record shape, and every route that accepts that shape uses
// it. The teacher tool and the task-pack importer share the question builder on
// purpose: two copies would drift, and the copy that drifted would be the one
// reading a file written by a stranger.

const CUSTOM_ANSWER_TYPES = new Set(['numeric', 'expression', 'mcq']);

/** The content fields an attempt (or restored row) carries, migration-safe. */
function attemptContentRef(src) {
  const ref = contentRefOf(src);
  const seed = Number(src?.seed);
  return {
    contentId: ref.contentId, contentVersion: ref.contentVersion, contentHash: ref.contentHash,
    seed: Number.isSafeInteger(seed) && seed >= 0 ? seed : null
  };
}

/** The one shape a custom question may take, wherever it came from. */
function buildCustomQuestion(src, ownerPid, strict = false) {
  const raw = src && typeof src === 'object' ? src : {};
  const prompt = sanitizeText(raw.prompt, 4000);
  const answerType = CUSTOM_ANSWER_TYPES.has(raw.answerType) ? raw.answerType : null;
  if (!prompt || !answerType) {
    if (strict) throw Object.assign(new Error('A prompt and answer type are required'), { status: 400 });
    return null;
  }
  const a = raw.answer && typeof raw.answer === 'object' ? raw.answer : {};
  const name = safeLabel(raw.name, 60) || translate('msg.custom');
  const difficulty = safeInt(raw.difficulty, 1, 4, 2);
  const solutionText = sanitizeText(raw.solutionText, 2000);
  const hint = sanitizeText(raw.hint, 500);
  const q = {
    subtopic: 'custom', custom: true, customName: name, difficulty,
    prompt, answerType,
    answer: answerType === 'mcq' ? { correctIndex: safeInt(a.correctIndex, 0, 3, 0) }
      : answerType === 'expression' ? { expr: sanitizeText(a.expr, 200) }
        : { value: safeNum(a.value) },
    mcqOptions: answerType === 'mcq' ? safeOptions(raw.mcqOptions).slice(0, 4) : undefined,
    figure: safeFigure(raw.figure),
    steps: [{ h: translate('msg.teacherSolution'), d: solutionText || translate('msg.seeTeacher') }],
    hints: hint ? [hint] : [],
    solutionText
  };
  return { id: uuid(), ownerPid, q, difficulty: q.difficulty, name: q.customName, createdAt: Date.now() };
}

/** Flatten one packed question record into the builder's vocabulary. */
function packQuestion(cq) {
  const rec = cq && typeof cq === 'object' ? cq : {};
  const q = rec.q && typeof rec.q === 'object' ? rec.q : {};
  return {
    prompt: q.prompt, answerType: q.answerType, answer: q.answer, mcqOptions: q.mcqOptions,
    figure: q.figure, solutionText: q.solutionText ?? (Array.isArray(q.steps) ? q.steps[0]?.d : undefined),
    hint: Array.isArray(q.hints) ? q.hints[0] : undefined,
    name: q.customName ?? rec.name, difficulty: q.difficulty ?? rec.difficulty
  };
}

/**
 * A backup is a file people hand around — Settings offers it for sharing. It
 * carries the work and none of the keys: no password record, no vault, no
 * address, no lockout state. A restored profile comes back unprotected.
 */
const exportProfile = p => ({
  name: p.name, year: p.year, course: p.course || 'nsw', indiaTrack: p.indiaTrack || null, role: p.role || 'student',
  timezone: timezoneOf(p),
  avatar: p.avatar || '🙂', theme: cleanThemePref(p.theme), language: cleanLanguage(p.language),
  mathsGloss: p.mathsGloss === true, dailyGoal: p.dailyGoal || 10,
  xp: p.xp || 0, pathway: p.pathway ?? null, provider: p.provider || null,
  handwriting: p.handwriting !== false, isDemo: false,
  createdAt: p.createdAt || null
});

function importProfile(src, id) {
  const year = safeInt(src.year, 7, 12, 9);
  return {
    id, name: safeLabel(src.name, 40) || 'Student', year,
    course: COURSES[src.course] ? src.course : 'nsw',
    indiaTrack: (COURSES[src.course] ? src.course : 'nsw') === 'in' ? cleanIndiaTrack(src.indiaTrack, year) : null,
    timezone: cleanTimezone(src.timezone) || defaultTimezone(COURSES[src.course] ? src.course : 'nsw'),
    role: src.role === 'teacher' ? 'teacher' : 'student',
    avatar: safeLabel(src.avatar, 4) || '🙂',
    theme: cleanThemePref(src.theme),
    language: cleanLanguage(src.language),
    mathsGloss: src.mathsGloss === true,
    dailyGoal: safeInt(src.dailyGoal, 3, 60, 10),
    xp: safeInt(src.xp, 0, 1e9, 0),
    pathway: (COURSES[src.course] ? src.course : 'nsw') === 'nsw' ? (cleanPathway(src.pathway, year) || (year >= 11 ? 'advanced' : null)) : null,
    provider: ['apple', 'google', 'email'].includes(src.provider) ? src.provider : null,
    handwriting: src.handwriting !== false,
    isDemo: false,
    createdAt: safeTime(src.createdAt) || Date.now(),
    lastActiveAt: Date.now()
  };
}

// Question payloads are read back by the checker and the step marker, so their
// own vocabulary is kept — but only that vocabulary, and every figure in it is
// rebuilt from the allowlist first.
const PAYLOAD_KEYS = ['subtopic', 'custom', 'multipart', 'multipartId', 'answerType', 'answer',
  'inputHint', 'answerPrefix', 'answerSuffix', 'stepcheck', 'seed', 'totalMarks'];
const PART_KEYS = ['key', 'answerType', 'answer', 'inputHint', 'answerPrefix', 'answerSuffix', 'traps'];

function safePayload(src) {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
  const out = {};
  for (const k of PAYLOAD_KEYS) if (src[k] !== undefined) out[k] = src[k];
  out.dotpoint = safeId(src.dotpoint) || undefined;
  out.customName = safeLabel(src.customName, 60) || undefined;
  out.title = safeLabel(src.title, 200) || undefined;
  out.stem = sanitizeText(src.stem, 4000) || undefined;
  out.prompt = sanitizeText(src.prompt, 4000) || undefined;
  out.difficulty = safeInt(src.difficulty, 1, 4, 2);
  // Content identity survives a restore only when well formed; a legacy row
  // comes back without it, which contentRefOf reads as the legacy version.
  const ref = contentRefOf(src);
  if (ref.contentId) { out.contentId = ref.contentId; out.contentVersion = ref.contentVersion; }
  if (ref.contentHash) out.contentHash = ref.contentHash;
  out.figure = safeFigure(src.figure);
  if (src.answerType === 'graph-sketch') out.sketchAsk = safeSketchAsk(src.sketchAsk);
  out.mcqOptions = src.mcqOptions === undefined ? undefined : safeOptions(src.mcqOptions);
  out.steps = safeSteps(src.steps);
  out.hints = (Array.isArray(src.hints) ? src.hints : []).slice(0, 8).map(h => sanitizeText(h, 500));
  out.solutionText = sanitizeText(src.solutionText, 4000) || undefined;
  // `multipart` is a promise about the shape of the row: everything that reads
  // one walks `parts`. A file can set the flag and leave the list off, and the
  // row that produced used to be a TypeError in History, in the exam room and
  // in marking. The flag and the list arrive together, or the flag means nothing.
  if (Array.isArray(src.parts)) {
    out.parts = src.parts.slice(0, 20).map(pt => {
      const part = {};
      const raw = pt && typeof pt === 'object' ? pt : {};
      for (const k of PART_KEYS) if (raw[k] !== undefined) part[k] = raw[k];
      part.prompt = sanitizeText(raw.prompt, 4000);
      part.marks = safeInt(raw.marks, 0, 20, 1);
      part.mcqOptions = raw.mcqOptions === undefined ? undefined : safeOptions(raw.mcqOptions);
      part.steps = safeSteps(raw.steps);
      part.figure = safeFigure(raw.figure);
      return part;
    });
  }
  if (out.multipart && !Array.isArray(out.parts)) out.parts = [];
  return out.prompt || out.stem ? out : null;
}

/**
 * The parts of a structured question, for code that has already decided the
 * payload is multipart. safePayload guarantees the list on everything that has
 * come through the import boundary since, but a row this device stored before
 * that may still be sitting in IndexedDB, and a question that cannot be drawn
 * is a blank card — not a crash that takes History or the exam room with it.
 */
const partsOf = q => (Array.isArray(q?.parts) ? q.parts : []);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeUuid = v => (typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : null);

/** The solution a server result disclosed for one exam question, from a backup. */
function safeExamReceipt(src) {
  const out = { authoritative: true, examId: safeUuid(src.examId), attemptId: safeUuid(src.attemptId) };
  if (Array.isArray(src.parts)) {
    out.parts = src.parts.slice(0, 20).map(pt => ({ key: sanitizeText(pt?.key, 8), answerText: sanitizeText(pt?.answerText, 300), steps: safeSteps(pt?.steps), attemptId: safeUuid(pt?.attemptId) }));
  } else if (src.solution && typeof src.solution === 'object') out.solution = safeSolution(src.solution);
  return out;
}

const safeSolution = (s) => ({
  steps: safeSteps(s?.steps),
  answerText: sanitizeText(s?.answerText, 300),
  criteria: (Array.isArray(s?.criteria) ? s.criteria : []).slice(0, 12)
    .map(c => ({ mark: safeInt(c?.mark, 0, 20, 1), text: sanitizeText(c?.text, 300) })),
  solutionText: sanitizeText(s?.solutionText, 4000) || undefined
});

// A marked-up detail row names the question it marked, so on a restore its id
// goes through the same map the questions themselves did; without `ids` — any
// caller that is not the importer — the id is only sanitised.
function safeExamDetail(rows, ids = null) {
  if (!Array.isArray(rows)) return null;
  const questionId = ids ? ids.question : safeId;
  return rows.slice(0, 60).map(src => {
    const d = src && typeof src === 'object' ? src : {};
    const out = {
      id: questionId(d.id), difficulty: safeInt(d.difficulty, 1, 4, 2),
      subtopicName: safeLabel(d.subtopicName, 120), figure: safeFigure(d.figure),
      correct: !!d.correct, marks: safeInt(d.marks, 0, 40, 0), awarded: safeInt(d.awarded, 0, 40, 0)
    };
    if (d.multipart) {
      out.multipart = true;
      out.title = safeLabel(d.title, 200);
      out.stem = sanitizeText(d.stem, 4000);
      out.parts = (Array.isArray(d.parts) ? d.parts : []).slice(0, 20).map(p => ({
        key: sanitizeText(p?.key, 8), prompt: sanitizeText(p?.prompt, 4000),
        answerType: sanitizeText(p?.answerType, 20), mcqOptions: safeOptions(p?.mcqOptions),
        given: sanitizeText(p?.given, 300), correct: !!p?.correct,
        marks: safeInt(p?.marks, 0, 20, 0), awarded: safeInt(p?.awarded, 0, 20, 0),
        feedback: sanitizeText(p?.feedback, 600), answerText: sanitizeText(p?.answerText, 300),
        steps: safeSteps(p?.steps)
      }));
      return out;
    }
    return Object.assign(out, {
      subtopic: safeId(d.subtopic), prompt: sanitizeText(d.prompt, 4000),
      answerType: sanitizeText(d.answerType, 20), mcqOptions: safeOptions(d.mcqOptions),
      given: sanitizeText(d.given, 300), feedback: sanitizeText(d.feedback, 600),
      partial: d.partial && typeof d.partial === 'object'
        ? { okLines: safeInt(d.partial.okLines, 0, 40, 0), awarded: safeInt(d.partial.awarded, 0, 40, 0), note: sanitizeText(d.partial.note, 300), lost: safeLostMarks(d.partial.lost) }
        : null,
      working: d.working == null ? null : sanitizeText(d.working, 4000),
      solution: safeSolution(d.solution)
    });
  });
}

/**
 * Fresh ids for the stores a backup cannot safely re-key by itself.
 *
 * Most backup stores are keyed by `${pid}:${something}`, so rebuilding the key
 * around the new profile id is enough to guarantee a restored row lands on the
 * profile the import just made. `questions`, `exams` and `inks` are keyed by an
 * id instead, and the id in the file is the one the profile that MADE the backup
 * is still using. Restoring your own backup on your own iPad therefore used to
 * `put()` straight over the live row and rewrite its `pid`: the original
 * profile's History, handwriting archive and papers moved to the copy, and
 * deleting the copy afterwards destroyed them for good.
 *
 * So every id-keyed row is minted a new id here, and one shared map does the
 * rewriting, so that every reference between restored rows follows it — an
 * exam's question list and marked-up detail, an ink's question, and the question
 * a bookmark or an attempt is about. An id the file never declared as a row
 * still gets an entry, so two rows that pointed at the same missing question
 * still point at the same thing afterwards.
 */
function restoreIds() {
  const minted = { questions: new Map(), exams: new Map() };
  const mint = (map, raw) => {
    const id = safeId(raw);
    if (!id) return null;
    if (!map.has(id)) map.set(id, uuid());
    return map.get(id);
  };
  return {
    question: raw => mint(minted.questions, raw),
    exam: raw => mint(minted.exams, raw)
  };
}

/**
 * The shape each backup store accepts. Keys are re-derived from the values that
 * survived sanitising rather than carried over from the file, so a crafted row
 * cannot choose which profile — or which other row — it lands on. `ids` is the
 * per-import id map above; an id-keyed store must take its key from there and
 * never from the file.
 */
const IMPORT_ROWS = {
  ratings: (r, pid) => {
    const subtopic = safeId(r.subtopic);
    return subtopic && {
      key: `${pid}:${subtopic}`, pid, subtopic,
      rating: safeNum(r.rating, START_RATING), attempts: safeInt(r.attempts, 0, 1e7, 0),
      correct: safeInt(r.correct, 0, 1e7, 0), last_at: safeTime(r.last_at),
      // A row restored without a dot-point map stays without one (#300).
      ...(r.dp && typeof r.dp === 'object' ? { dp: safeDotpointStats(r.dp) } : {}), traps: safeTrapLedger(r.traps),
      ...(r.legacy && typeof r.legacy === 'object' ? { legacy: {
        attempts: safeInt(r.legacy.attempts, 0, 1e7, 0), correct: safeInt(r.legacy.correct, 0, 1e7, 0),
        rating: safeNum(r.legacy.rating, START_RATING), last_at: safeTime(r.legacy.last_at) } } : {}),
      recent: (Array.isArray(r.recent) ? r.recent : []).slice(0, RECENT_WINDOW).map(v => (v ? 1 : 0))
    };
  },
  reviews: (r, pid) => {
    const subtopic = safeId(r.subtopic);
    // The FSRS state is the student's memory model for this idea. A restore
    // that dropped it would silently reset every interval to day one, so it
    // comes across with the row — rebuilt field by field like everything else,
    // and derived from `intervalDays` when the file predates the model.
    return subtopic && {
      key: `${pid}:${subtopic}`, pid, subtopic,
      dueAt: safeTime(r.dueAt) || Date.now(), intervalDays: safeInt(r.intervalDays, 0, 3650, 1),
      stability: safeSpan(r.stability, 0.1, 3650),
      fsrsDifficulty: safeSpan(r.fsrsDifficulty, 1, 10),
      // A file that predates the memory model has no `reps`. Defaulting it to 0
      // is what tells scheduleReview this is a brand-new item, which throws away
      // the schedule the row's own intervalDays describes — so a restore would
      // quietly reset a year of revision to day one. An interval on the row is
      // itself evidence the student has seen this idea at least once.
      reps: Number.isFinite(r?.reps) ? safeInt(r.reps, 0, 1e6, 0) : (safeInt(r.intervalDays, 0, 3650, 1) > 0 ? 1 : 0),
      lapses: safeInt(r.lapses, 0, 1e6, 0),
      lastAt: safeTime(r.lastAt)
    };
  },
  badges: (r, pid) => {
    const badgeId = safeId(r.badgeId);
    return badgeId && { key: `${pid}:${badgeId}`, pid, badgeId, earnedAt: safeTime(r.earnedAt) || Date.now() };
  },
  activity: (r, pid) => {
    const date = DATE_RE.test(String(r.date || '')) ? String(r.date) : null;
    return date && {
      key: `${pid}:${date}`, pid, date,
      questions: safeInt(r.questions, 0, 1e6, 0), correct: safeInt(r.correct, 0, 1e6, 0),
      xp: safeInt(r.xp, 0, 1e9, 0), ms: safeInt(r.ms, 0, 1e11, 0),
      predicted: r.predicted == null ? null : safeInt(r.predicted, 0, 100, 0)
    };
  },
  bookmarks: (r, pid, ids) => {
    const questionId = ids.question(r.questionId);
    return questionId && { key: `${pid}:${questionId}`, pid, questionId, createdAt: safeTime(r.createdAt) || Date.now() };
  },
  taskProgress: (r, pid) => {
    const taskId = safeId(r.taskId);
    return taskId && {
      key: `${taskId}:${pid}`, taskId, pid,
      done: safeInt(r.done, 0, 1e5, 0), correct: safeInt(r.correct, 0, 1e5, 0), finishedAt: safeTime(r.finishedAt),
      ...(safeInt(r.repeats, 0, 1e5, 0) > 0 ? { repeats: safeInt(r.repeats, 0, 1e5, 0) } : {})
    };
  },
  attempts: (r, pid, ids) => ({
    pid, questionId: ids.question(r.questionId), subtopic: safeId(r.subtopic) || 'custom',
    difficulty: safeInt(r.difficulty, 1, 4, 2), correct: r.correct ? 1 : 0,
    answerGiven: sanitizeText(r.answerGiven, 300), ms: safeInt(r.ms, 0, 1e9, 0),
    hintsUsed: safeInt(r.hintsUsed, 0, 20, 0), mode: sanitizeText(r.mode, 20) || 'practice',
    tutorLevel: safeInt(r.tutorLevel, 0, 3, 0),
    support: ['independent', 'after-feedback', 'supported', 'revealed'].includes(r.support) ? r.support : undefined,
    viaInk: !!r.viaInk, ratingBefore: safeNum(r.ratingBefore, 0), ratingAfter: safeNum(r.ratingAfter, 0),
    createdAt: safeTime(r.createdAt) || Date.now(),
    // A repeat stays a repeat: restored without the flag it would count as
    // learning evidence the original device never gave it.
    ...(r.repeat === true ? { repeat: true } : {}),
    // A backup written before content identity existed restores as legacy.
    ...attemptContentRef(r)
  }),
  rushRuns: (r, pid) => ({
    pid, score: safeInt(r.score, 0, 100, 0), correct: safeInt(r.correct, 0, 100, 0),
    total: safeInt(r.total, 0, 100, 0), bestCombo: safeInt(r.bestCombo, 0, 100, 0),
    createdAt: safeTime(r.createdAt) || Date.now()
  }),
  matchRuns: (r, pid) => ({
    pid, won: !!r.won, playerScore: safeInt(r.playerScore, 0, 100, 0),
    rivalScore: safeInt(r.rivalScore, 0, 100, 0), rival: safeLabel(r.rival, 40),
    ms: safeInt(r.ms, 0, 1e9, 0), createdAt: safeTime(r.createdAt) || Date.now()
  }),
  inks: (r, pid, ids) => {
    // An ink row is filed under the id of the question it was written for, so
    // it follows the question map rather than getting an id of its own.
    const id = ids.question(r.id);
    return id && {
      id, pid, strokes: safeStrokes(r.strokes, 4000),
      recognized: sanitizeText(r.recognized, 500) || null, photo: safePhoto(r.photo),
      scribble: r.scribble == null ? null : safeStrokes(r.scribble, 400),
      createdAt: safeTime(r.createdAt) || Date.now()
    };
  },
  questions: (r, pid, ids) => {
    const id = ids.question(r.id);
    const payload = safePayload(r.payload);
    return id && payload && {
      id, pid, subtopic: safeId(r.subtopic) || 'custom', difficulty: safeInt(r.difficulty, 1, 4, 2),
      payload, mode: sanitizeText(r.mode, 20) || 'practice',
      examId: ids.exam(r.examId), taskId: safeId(r.taskId),
      answered: r.answered ? 1 : 0, tries: safeInt(r.tries, 0, 9, 0), hintsUsed: safeInt(r.hintsUsed, 0, 20, 0),
      tutorLevel: safeInt(r.tutorLevel, 0, 3, 0),
      createdAt: safeTime(r.createdAt) || Date.now(),
      // WP india-exams: an India question is filed under its NCERT chapter and
      // marked on its section's own grid. Dropping these fields on the way back
      // in re-graded a restored 100-mark JEE Main paper as 25 marks with no
      // negative marking, and moved every answer's evidence off the chapter and
      // onto whichever NSW generator happened to draw the question.
      ...safeIndiaQuestion(r),
      // A question on a server-issued paper holds no answer; what it does hold
      // is the fact that the server issued it and, once marked, the solution
      // the result disclosed. Losing the marker would have every reader of the
      // row look for an answer key that was never on this device.
      ...(r.examServer === true ? { examServer: true, ...(r.serverReceipt && typeof r.serverReceipt === 'object' ? { serverReceipt: safeExamReceipt(r.serverReceipt) } : {}) } : {})
    };
  },
  exams: (r, pid, ids) => {
    const id = ids.exam(r.id);
    // A server-issued paper comes back naming the server's exam and question
    // ids, position for position with the local ones, so it can be reconciled
    // with the server again. A score from a file is not the server's word:
    // the row is marked `restored` until the server confirms it.
    const serverIds = r.server && typeof r.server === 'object' && Array.isArray(r.server.questionIds) ? r.server.questionIds : null;
    const pairs = (Array.isArray(r.questionIds) ? r.questionIds : []).slice(0, 80)
      .map((qid, i) => [ids.question(qid), serverIds ? safeUuid(serverIds[i]) : null]).filter(([local]) => local);
    const serverExamId = serverIds && pairs.every(([, remote]) => remote) ? safeUuid(r.server.examId) : null;
    return id && {
      ...(serverExamId ? { server: { examId: serverExamId, questionIds: pairs.map(([, remote]) => remote), kind: sanitizeText(r.server.kind, 20) || null, savedRev: 0, savedAt: null, restored: true } } : {}),
      id, pid, year: safeInt(r.year, 7, 12, 9), pathway: PATHWAYS[r.pathway] ? r.pathway : null,
      title: safeLabel(r.title, 80) || translate('msg.practicePaper'), durationMin: safeInt(r.durationMin, 5, 240, 30),
      questionIds: pairs.map(([local]) => local),
      createdAt: safeTime(r.createdAt) || Date.now(), finishedAt: safeTime(r.finishedAt),
      score: r.score == null ? null : safeInt(r.score, -999, 999, 0),
      total: r.total == null ? null : safeInt(r.total, 0, 999, 0),
      detail: safeExamDetail(r.detail, ids),
      // WP india-exams: an India paper is only listed and reviewed while it
      // carries its blueprint; a restore that dropped this would make every
      // sat CBSE/JEE/IOQM paper vanish from the India exams page.
      ...(r.indiaExam && typeof r.indiaExam === 'object' ? { indiaExam: safeIndiaExamMeta(r.indiaExam), summary: safeIndiaExamSummary(r.summary) } : {})
    };
  }
};

// Cloud restore rebuilds a device-published Rush run, Match run or legacy exam
// row with the same builders a backup import uses (see cloudSyncRestore.js):
// one definition of what such a row may hold, whichever way it arrives.
// On top of the importer's types and ranges, a restored run is held to what
// this product can produce: a Rapid Fire run scores at most 20 (POST
// /rush/finish) with `correct` equal to the score and `total` no smaller, and
// a Match is ten questions (POST /match/start).
const RUSH_MAX_SCORE = 20;
const MATCH_QUESTIONS = 10;

/**
 * What the server marked in this profile's latest Rapid Fire or Match run:
 * the questions /rush/start or /match/start stamped with one run id, joined to
 * their attempt rows, of which only those carrying the server's attempt id
 * count. A run that was already finished counts for nothing a second time.
 */
async function serverMarkedRun(pid, mode) {
  const rows = (await byIndex('questions', 'pid', pid)).filter(r => r.mode === mode && typeof r.runId === 'string');
  if (!rows.length) return { runId: null, correct: 0, answered: 0 };
  const latest = rows.reduce((a, b) => ((b.createdAt || 0) >= (a.createdAt || 0) ? b : a));
  const finished = (await byIndex(mode === 'rush' ? 'rushRuns' : 'matchRuns', 'pid', pid)).some(r => r.runId === latest.runId);
  if (finished) return { runId: null, correct: 0, answered: 0 };
  const ids = new Set(rows.filter(r => r.runId === latest.runId).map(r => r.id));
  const marked = (await byIndex('attempts', 'pid', pid)).filter(a => ids.has(a.questionId) && typeof a.serverAttemptId === 'string' && a.serverAttemptId);
  return { runId: latest.runId, correct: marked.filter(a => a.correct).length, answered: marked.length };
}
registerRestoreSanitisers({
  rushRuns: (r, pid) => {
    const row = IMPORT_ROWS.rushRuns(r, pid);
    const score = Math.min(row.score, RUSH_MAX_SCORE);
    return { ...row, score, correct: Math.min(row.correct, score), total: Math.max(row.total, score), bestCombo: Math.min(row.bestCombo, Math.max(row.total, score)) };
  },
  matchRuns: (r, pid) => {
    const row = IMPORT_ROWS.matchRuns(r, pid);
    return { ...row, playerScore: Math.min(row.playerScore, MATCH_QUESTIONS), rivalScore: Math.min(row.rivalScore, MATCH_QUESTIONS) };
  },
  exams: IMPORT_ROWS.exams
});

/**
 * The India fields a question row carries, rebuilt from the backup.
 *
 * `india` is what files the row under an NCERT chapter instead of the generator
 * that drew it, and it only survives if the chapter still exists in this build —
 * a chapter id nobody knows any more would put the evidence nowhere. The rest is
 * what the exam room and the marker read back: which section the question sat
 * in, what number it was, and the grid it is marked on. Each field is present
 * only when the file actually had it, so an ordinary NSW question row restores
 * exactly as it did before.
 */
function safeIndiaQuestion(r) {
  const out = {};
  const chapter = r.india && typeof r.india === 'object' ? indiaChapter(safeId(r.india.chapterId)) : null;
  if (chapter) {
    out.india = {
      chapterId: chapter.id,
      track: cleanIndiaTrack(r.india.track, indiaChapterGrade(chapter) || 12),
      dotpointIndex: indiaDotpointIndex(chapter, r.india.dotpointIndex)
    };
  }
  if (r.indiaExamSection !== undefined && r.indiaExamSection !== null) out.indiaExamSection = sanitizeText(r.indiaExamSection, 8);
  if (r.indiaExamSectionLabel !== undefined && r.indiaExamSectionLabel !== null) out.indiaExamSectionLabel = safeLabel(r.indiaExamSectionLabel, 80);
  if (r.indiaExamItem !== undefined && r.indiaExamItem !== null) out.indiaExamItem = sanitizeText(r.indiaExamItem, 40);
  if (r.examOrder !== undefined && r.examOrder !== null) out.examOrder = safeInt(r.examOrder, 0, 400, 0);
  if (r.sourceKind !== undefined && r.sourceKind !== null) out.sourceKind = sanitizeText(r.sourceKind, 40);
  // The marking grid decides what the paper is worth, so it is clamped rather
  // than trusted: `correct` and `partialPerOption` award marks, `incorrect` is
  // the negative-marking penalty and is negative or zero on every real grid.
  if (r.examMarking && typeof r.examMarking === 'object' && !Array.isArray(r.examMarking)) {
    out.examMarking = {
      correct: safeInt(r.examMarking.correct, 0, 20, 1),
      incorrect: safeInt(r.examMarking.incorrect, -20, 0, 0),
      unanswered: safeInt(r.examMarking.unanswered, -20, 20, 0),
      partialPerOption: r.examMarking.partialPerOption == null ? null : safeInt(r.examMarking.partialPerOption, 0, 20, 0)
    };
  }
  return out;
}

function safeIndiaExamMeta(m) {
  const out = {
    blueprintId: safeId(m.blueprintId) || null, track: sanitizeText(m.track, 20) || 'cbse', variant: sanitizeText(m.variant, 20) || null,
    authenticity: sanitizeText(m.authenticity, 60) || null, sourceSession: sanitizeText(m.sourceSession, 20) || null,
    fullPaper: !!m.fullPaper, sectionTimerOfficial: !!m.sectionTimerOfficial, seed: safeInt(m.seed, 0, 0x7fffffff, 0),
    reducedPattern: (Array.isArray(m.reducedPattern) ? m.reducedPattern : []).slice(0, 20).map(t => sanitizeText(t, 300)),
    sections: (Array.isArray(m.sections) ? m.sections : []).slice(0, 10).map(x => ({
      id: sanitizeText(x?.id, 8), label: sanitizeText(x?.label, 80), questions: safeInt(x?.questions, 0, 80, 0), marks: safeInt(x?.marks, 0, 200, 0),
      marksEach: safeInt(x?.marksEach, 0, 20, 1), negative: safeInt(x?.negative, 0, 20, 0), partialPerOption: x?.partialPerOption == null ? null : safeInt(x.partialPerOption, 0, 20, 0)
    }))
  };
  if (Number.isFinite(Number(m.fullPaperDurationMinutes))) out.fullPaperDurationMinutes = safeInt(m.fullPaperDurationMinutes, 5, 600, 180);
  return out;
}

function safeIndiaExamSummary(s) {
  if (!s || typeof s !== 'object') return null;
  const row = x => ({
    id: sanitizeText(x?.id, 80), label: sanitizeText(x?.label, 120), questions: safeInt(x?.questions, 0, 80, 0), attempted: safeInt(x?.attempted, 0, 80, 0),
    correct: safeInt(x?.correct, 0, 80, 0), incorrect: safeInt(x?.incorrect, 0, 80, 0), partial: safeInt(x?.partial, 0, 80, 0), unanswered: safeInt(x?.unanswered, 0, 80, 0),
    marks: safeInt(x?.marks, 0, 200, 0), awarded: safeInt(x?.awarded, -200, 200, 0), negative: safeInt(x?.negative, 0, 200, 0), ms: safeInt(x?.ms, 0, 1e8, 0)
  });
  return {
    sections: (Array.isArray(s.sections) ? s.sections : []).slice(0, 10).map(row),
    chapters: (Array.isArray(s.chapters) ? s.chapters : []).slice(0, 40).map(row),
    negativeMarks: safeInt(s.negativeMarks, 0, 200, 0), totalMs: safeInt(s.totalMs, 0, 1e8, 0),
    markingSchemes: s.markingSchemes && typeof s.markingSchemes === 'object'
      ? Object.fromEntries(Object.entries(s.markingSchemes).slice(0, 6).map(([k, v]) => [sanitizeText(k, 30), safeInt(v, 0, 80, 0)])) : {}
  };
}

/** A teacher's copy of someone else's progress, rebuilt from the file. */
function importProgress(src) {
  const st = src.student && typeof src.student === 'object' ? src.student : {};
  const year = safeInt(st.year, 7, 12, 9);
  const pred = src.predicted && typeof src.predicted === 'object' ? src.predicted : null;
  const band = pred?.band && typeof pred.band === 'object' ? pred.band : null;
  const ratings = Object.create(null);
  for (const [k, v] of Object.entries(src.ratings && typeof src.ratings === 'object' ? src.ratings : {})) {
    const id = safeId(k);
    if (!id || !(SUBTOPIC_BY_ID[id] || isIndiaGenerator(id)) || !v || typeof v !== 'object') continue;
    ratings[id] = {
      rating: safeNum(v.rating, START_RATING), attempts: safeInt(v.attempts, 0, 1e7, 0),
      correct: safeInt(v.correct, 0, 1e7, 0), last_at: safeTime(v.last_at),
      traps: safeTrapLedger(v.traps)
    };
  }
  const india = st.course === 'in';
  return {
    format: 'pri-progress', version: 1, exportedAt: safeTime(src.exportedAt) || Date.now(),
    student: {
      name: safeLabel(st.name, 40), year, avatar: safeLabel(st.avatar, 4) || '🙂',
      course: india ? 'in' : 'nsw',
      indiaTrack: india ? cleanIndiaTrack(st.indiaTrack, year) : null,
      pathway: india ? null : cleanPathway(st.pathway, year)
    },
    predicted: pred ? {
      mark: safeInt(pred.mark, 0, 100, 0), low: safeInt(pred.low, 0, 100, 0), high: safeInt(pred.high, 0, 100, 0),
      coverage: safeInt(pred.coverage, 0, 100, 0), attempts: safeInt(pred.attempts, 0, 1e7, 0),
      band: band ? { scale: safeLabel(band.scale, 20), label: safeLabel(band.label, 20), desc: safeLabel(band.desc, 200) } : null
    } : null,
    streak: safeInt(src.streak, 0, 100000, 0),
    totals: { attempts: safeInt(src.totals?.attempts, 0, 1e7, 0), correct: safeInt(src.totals?.correct, 0, 1e7, 0), repeats: safeInt(src.totals?.repeats, 0, 1e7, 0) },
    ratings,
    taskProgress: (Array.isArray(src.taskProgress) ? src.taskProgress : []).slice(0, 500)
      .map(t => {
        const taskId = safeId(t?.taskId);
        return taskId ? { taskId, done: safeInt(t.done, 0, 1e5, 0), correct: safeInt(t.correct, 0, 1e5, 0), finished: !!t.finished } : null;
      }).filter(Boolean)
  };
}

// ── Route implementations ────────────────────────────────────────────────────

// The tutor conversation route, built on first use from its own module (see
// the 'POST /practice/:id/tutor/ask' entry below). Function declarations above
// and below this table are hoisted, so the deps are live by the time it runs.
let tutorAskRoutePromise = null;
const tutorAskRoute = () => (tutorAskRoutePromise ||= import('../tutor/askRoute.js')
  .then(m => m.createTutorAskRoute({ requireProfile, get, assertPracticeRow, tutorRequest, tutorWork, displayAnswer, sanitizeText })));

// ── Review queue and notebook naming ─────────────────────────────────────────
// The server knows a generator and its dot point; this profile names them
// through its own spine (the NCERT chapter on an Indian profile, the NSW
// table otherwise) and links each to practice on that chapter.
function namedDotpoint(p, subtopic, dotpointId) {
  const dp = dotpointId ? dotpointById(String(dotpointId)) : null;
  if (p.course === 'in') {
    const named = indiaNameOf(subtopic, { grade: p.year });
    return { chapterId: named?.id || subtopic, chapterName: named?.name || subtopic, text: dp?.text ?? null, ordinal: Number.isInteger(dp?.ordinal) ? dp.ordinal : null };
  }
  return { chapterId: subtopic, chapterName: SUBTOPIC_BY_ID[subtopic]?.name || subtopic, text: dp?.text ?? null, ordinal: Number.isInteger(dp?.ordinal) ? dp.ordinal : null };
}

async function serverReviewQueue(p) {
  if (!(await profileCloudAccountId(p.id).catch(() => null))) return null;
  let out;
  try { out = await cloud.reviewQueue(); } catch { return null; }
  const decorate = r => {
    const named = namedDotpoint(p, r.subtopic, r.dotpoint);
    const href = p.course === 'in'
      ? `/practice?subtopic=${encodeURIComponent(named.chapterId)}&track=${encodeURIComponent(p.indiaTrack || 'cbse')}`
      : `/practice?subtopic=${encodeURIComponent(named.chapterId)}${Number.isInteger(named.ordinal) ? `&dotpoint=${named.ordinal}` : ''}`;
    return { id: `${r.subtopic}|${r.dotpoint}`, subtopic: r.subtopic, dotpoint: r.dotpoint, chapterName: named.chapterName, text: named.text,
      recall: Number(r.recall) || 0, target: Number(r.target) || 0.9, overdueDays: Number(r.overdueDays) || 0, dueAt: Number(r.dueAt) || 0, href,
      // The history the estimate rests on, as the server counted it.
      attempts: Math.max(0, Number(r.attempts) || 0), correct: Math.max(0, Number(r.correct) || 0), lastAt: Number(r.lastAt) || 0 };
  };
  // Due today on the server's spaced ladder (engine/spacedReview.js).
  const today = (Array.isArray(out?.spaced?.today) ? out.spaced.today : []).map(r => ({ ...decorate(r),
    intervalDays: Math.max(0, Number(r.intervalDays) || 0), dueAt: Number(r.dueAt) || 0 }));
  return { due: (out?.due || []).map(decorate), upcoming: (out?.upcoming || []).map(decorate), dueCount: Number(out?.dueCount) || 0, counted: Number(out?.counted) || 0,
    today, todayCount: Number(out?.spaced?.todayCount) || today.length };
}

const routes = {

  // ---- profiles / accounts ----
  'GET /profiles': async () => {
    const profiles = (await all('profiles')).sort((a, b) => (b.lastActiveAt || b.createdAt || 0) - (a.lastActiveAt || a.createdAt || 0));
    return {
      profiles: profiles.map(p => ({
        id: p.id, name: p.name, year: p.year, avatar: p.avatar, role: p.role || 'student',
        course: p.course || 'nsw', isDemo: !!p.isDemo, xp: p.xp || 0,
        email: maskedEmail(p), provider: p.provider || null, hasPassword: !!p.auth,
        lastActiveAt: p.lastActiveAt || null
      })), currentId: currentPid()
    };
  },
  'POST /profiles': async (body) => {
    // Profile creation is an authority boundary, not just a form handler. Reject
    // contradictory explicit identity before anything is written rather than
    // silently cleaning a JEE/Class mismatch into a different learner.
    const requestedYear = body.year === undefined ? (offering()?.defaultYear ?? 9) : Number(body.year);
    if (!Number.isInteger(requestedYear) || requestedYear < 7 || requestedYear > 12) {
      throw Object.assign(new Error('Choose a supported class or year from 7 to 12.'), { status: 400 });
    }
    if (body.course !== undefined && !COURSES[body.course]) {
      throw Object.assign(new Error('Choose a supported curriculum.'), { status: 400 });
    }
    if (body.role !== undefined && !['student', 'teacher'].includes(body.role)) {
      throw Object.assign(new Error('Choose Student or Teacher.'), { status: 400 });
    }
    const requestedCourse = COURSES[body.course] ? body.course : 'nsw';
    const explicitTrack = body.indiaTrack !== undefined && body.indiaTrack !== null && body.indiaTrack !== '';
    const allowedIndiaTracks = new Set(['cbse', 'jee-main', 'jee-advanced', 'olympiad']);
    if (requestedCourse === 'in' && explicitTrack && !allowedIndiaTracks.has(body.indiaTrack)) {
      throw Object.assign(new Error('Choose a supported India maths track.'), { status: 400 });
    }
    if (requestedCourse === 'in' && ['jee-main', 'jee-advanced'].includes(body.indiaTrack) && requestedYear < 11) {
      throw Object.assign(new Error('JEE Main and JEE Advanced profiles must use Class 11 or 12.'), { status: 400 });
    }
    if (requestedCourse !== 'in' && explicitTrack) {
      throw Object.assign(new Error('An India maths track can only be used with the India curriculum.'), { status: 400 });
    }
    if (requestedCourse === 'nsw' && body.pathway === 'ext2' && requestedYear !== 12) {
      throw Object.assign(new Error('Mathematics Extension 2 is only supported for Year 12.'), { status: 400 });
    }
    // Owner decision, 19 Nov 2026: a new student can only start on an offered year and course.
    // A profile restored from the student's own account is a vessel for what the account holds: it keeps
    // its stored year and course (the student chooses an offered one on sign-in), never refused here.
    if (requestedCourse === 'nsw' && body.restoring !== true && offering() && !courseOffered(requestedYear, requestedYear >= 11 ? (body.pathway || 'advanced') : null)) {
      throw notOffered();
    }

    const p = {
      id: uuid(), name: String(body.name || 'Student').trim().slice(0, 40) || 'Student',
      year: requestedYear,
      course: requestedCourse,
      role: body.role === 'teacher' ? 'teacher' : 'student',
      avatar: body.avatar || '🙂', theme: DEFAULT_THEME_PREF, dailyGoal: 10, xp: 0,
      // The language the sign-up screen was being read in. Somebody who chose
      // Hindi and then filled this form in Hindi has already told us what they
      // read; making them find the setting afterwards to say it a second time
      // would be a poor welcome. Absent, it cleans to English like every other
      // profile.
      language: cleanLanguage(body.language),
      mathsGloss: body.mathsGloss === true,
      createdAt: Date.now(), lastActiveAt: Date.now()
    };
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    if (email && !EMAIL_RE.test(email)) throw Object.assign(new Error('That email doesn’t look right.'), { status: 400 });
    // Nobody signing up gets told whose account an address belongs to, or even
    // that the address they typed is the one that clashed.
    if (email && await emailTaken(email)) {
      throw Object.assign(new Error('That email can’t be used for a new profile. If the account is yours, pick it from the list.'), { status: 409 });
    }
    if (['apple', 'google', 'email'].includes(body.provider)) p.provider = body.provider;
    // An empty password is a mistake, not a choice: it would hand back a profile
    // the owner believes is protected and isn't. Leave the field out to opt out.
    if (body.password !== undefined && body.password !== null) {
      const pw = String(body.password);
      if (pw.length < MIN_PASSWORD) throw Object.assign(new Error(`Passwords need at least ${MIN_PASSWORD} characters.`), { status: 400 });
      p.auth = await hashPassword(pw);
      const made = await createVault(pw);
      p.vault = made.vault;
      setDataKey(p.id, made.key);
    }
    p.pathway = p.course === 'nsw' ? (cleanPathway(body.pathway, p.year) || (p.year >= 11 ? 'advanced' : null)) : null;
    p.indiaTrack = p.course === 'in' ? cleanIndiaTrack(body.indiaTrack, p.year) : null;
    // The day boundary for streaks and daily goals: the profile's own IANA
    // timezone if it named a real one, else the course's home (Asia/Kolkata
    // for India, Australia/Sydney for the Australian syllabuses).
    p.timezone = cleanTimezone(body.timezone) || defaultTimezone(p.course);
    await setProfileEmail(p, email);
    await put('profiles', p);
    setCurrentPid(p.id);
    return { user: await publicUser(p) };
  },
  'POST /profiles/select': async ({ id, password }) => {
    const p = await get('profiles', id);
    if (!p) throw Object.assign(new Error('Profile not found'), { status: 404 });
    if (!p.auth) {
      p.lastActiveAt = Date.now();
      await put('profiles', p);
      setCurrentPid(id);
      return { user: await publicUser(p) };
    }
    if (!password) throw Object.assign(new Error('This profile is protected. Enter its password.'), { status: 401, needsPassword: true });
    const opened = await withPassword(id, password, openProfileData);
    setCurrentPid(id);
    opened.lastActiveAt = Date.now();
    await put('profiles', opened);
    return { user: await publicUser(opened) };
  },
  // Deleting a profile is final, so it always costs something: the password on a
  // protected profile, an explicit confirmation on one without. The two refusals
  // carry different shapes so the UI knows which to ask for.
  //
  // The password is spent on the key as well as on the check. A teacher's
  // classes and tasks carry nothing in the clear that says whose they are, so
  // the wipe has to open them to take them, and only this password opens them.
  'POST /profiles/delete': async (body) => {
    const { id, password, confirm } = body || {};
    const p = await get('profiles', id);
    if (!p) throw Object.assign(new Error('Profile not found'), { status: 404 });
    if (p.auth) {
      if (!password) throw Object.assign(new Error('Enter this profile’s password to delete it.'), { status: 401, needsPassword: true });
      await withPassword(id, password, takeDataKey);
    } else if (confirm !== true) {
      throw Object.assign(new Error('Deleting this profile erases its work for good.'), { status: 400, needsConfirm: true });
    }
    await wipeProfile(id);
    if (currentPid() === id) setCurrentPid(null);
    return { ok: true };
  },
  'POST /profiles/password': async (body) => {
    const p = await requireProfile();
    const { current, next, confirm } = body || {};
    const wanted = next !== undefined && next !== null && String(next) !== '';
    if (wanted && String(next).length < MIN_PASSWORD) {
      throw Object.assign(new Error(`Passwords need at least ${MIN_PASSWORD} characters.`), { status: 400 });
    }

    if (p.auth) {
      if (!current) throw Object.assign(new Error('Enter your current password.'), { status: 401, needsPassword: true });
      const fresh = await withPassword(p.id, current, async (row) => {
        if (wanted) {
          const pw = String(next);
          row.auth = await hashPassword(pw);
          row.vault = await rewrapVault(dataKeyFor(row.id), pw);
          return;
        }
        const address = await profileEmail(row);
        await decryptRows(row.id);
        delete row.auth;
        delete row.vault;
        await setProfileEmail(row, address);
      });
      return { user: await publicUser(fresh) };
    }

    if (!wanted) return { user: await publicUser(p) };
    // Putting a first password on an open profile is a one-way door — there is
    // nothing on this device that could reset it — so it is never silent.
    if (confirm !== true) {
      throw Object.assign(new Error('A password can’t be reset if it’s forgotten: this profile’s work would be gone for good.'), { status: 400, needsConfirm: true });
    }
    return serialize(p.id, async () => {
      const pw = String(next);
      const address = await profileEmail(p);
      p.auth = await hashPassword(pw);
      const made = await createVault(pw);
      p.vault = made.vault;
      setDataKey(p.id, made.key);
      await encryptRows(p.id);
      await setProfileEmail(p, address);
      await put('profiles', p);
      return { user: await publicUser(p) };
    });
  },
  // The account-less demo is an Indian Class 10 student. The legacy NSW demo
  // is still there for the Australian flows — ask for it by course.
  'POST /profiles/demo': async (body) => {
    const course = body?.course === 'nsw' ? 'nsw' : 'in';
    let demo = (await all('profiles')).find(p => p.isDemo && (p.course || 'nsw') === course);
    if (!demo) {
      const { seedDemo } = await import('./demoSeed.js');
      demo = await seedDemo({ course });
    }
    setCurrentPid(demo.id);
    return { user: await publicUser(demo) };
  },
  'POST /auth/logout': async () => { setCurrentPid(null); return { ok: true }; },

  // ---- me ----
  'GET /me': async () => ({ user: await publicUser(await requireProfile()) }),
  'PATCH /me': async (body) => {
    const p = await requireProfile();
    const original = { ...p };
    // Owner decision, 19 Nov 2026: a year or pathway this edition does not offer cannot be chosen
    // (a student already on one keeps it, and their history, until they pick an offered course).
    if ((body.year !== undefined || body.pathway !== undefined) && (body.course ?? p.course ?? 'nsw') === 'nsw') {
      const nextYear = body.year !== undefined ? Math.min(12, Math.max(7, Number(body.year) || p.year)) : p.year;
      const nextPathway = nextYear >= 11 ? (body.pathway ?? p.pathway ?? 'advanced') : null;
      if (offering() && (body.year !== undefined && !yearOffered(nextYear) || body.pathway !== undefined && nextYear >= 11 && !pathwayOffered(nextPathway))) {
        throw notOffered();
      }
    }
    const wasCourse = { year: p.year, pathway: p.pathway ?? null };
    if (body.name !== undefined) p.name = String(body.name).trim().slice(0, 40) || p.name;
    if (body.year !== undefined) p.year = Math.min(12, Math.max(7, Number(body.year) || p.year));
    if (body.pathway !== undefined && p.course === 'nsw') p.pathway = cleanPathway(body.pathway, p.year) || (p.year >= 11 ? 'advanced' : null);
    if (body.year !== undefined && body.pathway === undefined && p.course === 'nsw') p.pathway = cleanPathway(p.pathway, p.year) || (p.year >= 11 ? 'advanced' : null);
    if (body.theme !== undefined && THEME_PREFS.includes(body.theme)) p.theme = body.theme;
    // Language is per profile, not per device: two siblings sharing one iPad
    // each get their own. An unrecognised id is cleaned to English rather than
    // rejected — a profile restored from a backup written by a build that had a
    // language this one does not must still open.
    if (body.language !== undefined) p.language = cleanLanguage(body.language);
    if (body.mathsGloss !== undefined) p.mathsGloss = body.mathsGloss === true;
    if (body.dailyGoal !== undefined) p.dailyGoal = Math.min(60, Math.max(3, Number(body.dailyGoal) || p.dailyGoal));
    const courseBefore = p.course || 'nsw';
    if (body.course !== undefined && COURSES[body.course]) p.course = body.course;
    // A profile that never chose its own timezone follows its course when the
    // course changes; one that named a timezone keeps it.
    if (body.timezone !== undefined) p.timezone = cleanTimezone(body.timezone) || defaultTimezone(p.course);
    else if (!cleanTimezone(p.timezone) || (p.course !== courseBefore && p.timezone === defaultTimezone(courseBefore))) p.timezone = defaultTimezone(p.course);
    if (p.course === 'in') {
      p.pathway = null;
      p.indiaTrack = cleanIndiaTrack(body.indiaTrack !== undefined ? body.indiaTrack : p.indiaTrack, p.year);
    } else {
      p.indiaTrack = null;
      if (p.course === 'nsw') p.pathway = cleanPathway(p.pathway, p.year) || (p.year >= 11 ? 'advanced' : null);
      else p.pathway = null;
    }
    // The one-time re-choice (components/OfferedCourse.jsx) keeps what the student was on, on the profile (no schema change).
    if (offering() && p.course === 'nsw' && !p.previousCourse && !courseOffered(wasCourse.year, wasCourse.year >= 11 ? (wasCourse.pathway || 'advanced') : null)
        && courseOffered(p.year, p.year >= 11 ? (p.pathway || 'advanced') : null)) p.previousCourse = { ...wasCourse, at: Date.now() };
    if (body.avatar !== undefined) p.avatar = String(body.avatar).slice(0, 4);
    if (body.handwriting !== undefined) p.handwriting = !!body.handwriting;
    // Server-side handwriting reading is off unless the student turns it on:
    // it is the one setting that sends their work off the device.
    if (body.cloudHandwriting !== undefined) p.cloudHandwriting = body.cloudHandwriting === true;
    if (body.cloudMarking !== undefined) p.cloudMarking = body.cloudMarking === true;
    if (body.email !== undefined) {
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      if (email && !EMAIL_RE.test(email)) throw Object.assign(new Error('That email doesn’t look right.'), { status: 400 });
      if (email && await emailTaken(email, p.id)) {
        throw Object.assign(new Error('That email can’t be used on this device.'), { status: 409 });
      }
      await setProfileEmail(p, email);
    }
    // Only the fields this request changed are written, onto the row as it is
    // now: XP from a practice answer or a placement step that landed while this
    // request awaited (the email check above) is kept rather than rolled back.
    const changed = {};
    for (const k of new Set([...Object.keys(original), ...Object.keys(p)])) {
      if (p[k] !== original[k]) changed[k] = p[k];
    }
    const next = await withProfileRow(p.id, async fresh => {
      const merged = { ...(fresh || original), ...changed };
      await put('profiles', merged);
      return merged;
    });
    return { user: await publicUser(next) };
  },

  // ---- curriculum ----
  'GET /curriculum': async () => {
    const p = await requireProfile();
    const ratings = await ratingsFor(p.id);
    const reviews = await byIndex('reviews', 'pid', p.id);
    const due = new Set(reviews.filter(r => r.dueAt <= Date.now()).map(r => r.subtopic));
    const now = Date.now();
    if (p.course === 'in') {
      const product = indiaProductSections();
      const trackId = cleanIndiaTrack(p.indiaTrack, p.year);
      const { own, aheadIds, aheadUnlocked } = indiaPool(trackId, p.year, ratings, now);
      const ownIds = new Set(own.map(c => c.id));
      // `requestable` is the difficulty rungs this section can serve EXACTLY for
      // the chapter and for each dot point, on the section's own track. The
      // picker offers only these, so a student is never invited to ask for a
      // level the bank cannot produce here (issue #408).
      const decorate = (chapter, section) => {
        const scope = { track: section.track, grade: section.year ?? indiaChapterGrade(chapter) ?? p.year };
        const state = indiaState(chapter, ratings, now);
        const chapterRow = ratings[chapter.id] || null;
        const dotpoints = chapter.dotpoints.map((text, ordinal) => {
          const covers = (chapter.covers || []).filter(c => c.dp.includes(ordinal));
          const forms = [...new Set(covers.flatMap(c => c.diff || []))].sort((a, b) => a - b);
          const d = indiaDotpointState(chapter, ordinal, chapterRow, ratings, now);
          const m = d.attempts ? masteryOf(d.rating, d.attempts, d.last_at, now) : 0;
          return { id: `${chapter.id}#${ordinal}`, key: String(ordinal), text, difficulties: forms, requestable: indiaRequestableDifficulties(chapter, { ...scope, dotpoint: ordinal }), mastery: Math.round(m * 100), band: d.attempts ? masteryBand(m) : 'unseen', attempts: d.attempts, correct: d.correct, generated: forms.length > 0 };
        });
        const ahead = aheadIds.has(chapter.id);
        return {
          id: chapter.id, name: chapter.name, strand: chapter.strand, weight: chapter.weight, code: null, dotpoints,
          year: indiaChapterGrade(chapter),
          requestable: indiaRequestableDifficulties(chapter, scope),
          mastery: Math.round(state.mastery * 100), band: state.attempts ? masteryBand(state.mastery) : 'unseen',
          attempts: state.attempts, correct: state.correct,
          due: due.has(chapter.id) || (state.legacy && indiaGeneratorIds(chapter).some(id => due.has(id))),
          rating: state.attempts ? Math.round(state.rating) : null,
          // `ahead` is the year ahead of the student's class on a JEE track;
          // `smart` says whether smart practice draws on it yet. Explicit
          // choice is never gated.
          ahead, smart: ownIds.has(chapter.id) || (ahead && aheadUnlocked)
        };
      };
      const years = product.years.map(section => ({
        year: section.year, key: section.key, track: section.track, title: section.title, caption: section.caption,
        courseLabel: section.label, difficultyFloor: section.difficultyFloor, difficultyCeiling: section.difficultyCeiling, subtopics: section.chapters.map(ch => decorate(ch, section))
      }));
      const streams = product.streams.map(section => ({
        year: section.year, allYears: !!section.allYears, key: section.key, track: section.track, title: section.title, caption: section.caption,
        courseLabel: section.label, difficultyFloor: section.difficultyFloor, difficultyCeiling: section.difficultyCeiling, subtopics: section.chapters.map(ch => decorate(ch, section))
      }));
      return { country: 'in', years, streams, userYear: p.year, pathway: null, course: 'in', indiaTrack: trackId, aheadUnlocked, window: indiaDifficultyWindow(trackId, p.year) };
    }
    // Learning evidence per subtopic from the attempt rows (engine/progressTruth.js):
    // answers, right answers, and right answers with no help. The HSC priorities
    // view (Prithagoras) reads `independentCorrect`; the ratings above stay the
    // adaptive engine's and are not changed by this.
    const evidence = evidenceByKey(await byIndex('attempts', 'pid', p.id));
    const evidenceOf = id => {
      const e = evidence[id];
      return { attempts: e?.attempts || 0, correct: e?.correct || 0, independentCorrect: e?.independentCorrect || 0 };
    };
    /** Dot points with their own mastery, and an honest `generated` flag. */
    // Only what the server can issue is offered (engine/nswOffer.js): a dot
    // point's levels, its `generated` flag and the `requestable` list the
    // selectors read are the ISSUED cells, not every form the engine holds.
    const dotpointRows = (s, st) => dotpointsFor(s.id).map(dp => {
      const d = dpStateOf(st, dp.id);
      const m = d.attempts ? masteryOf(d.rating, d.attempts, d.last_at, now) : 0;
      const issued = nswIssuedForms(s.id, nswExactLevels(s.id, dp.id));
      return {
        id: dp.id, key: dp.key, text: dp.text, difficulties: issued, requestable: issued,
        mastery: Math.round(m * 100), band: d.attempts ? masteryBand(m) : 'unseen',
        attempts: d.attempts, correct: d.correct,
        generated: issued.length > 0
      };
    });
    // Owner decision, 19 Nov 2026: Prithagoras offers Years 11 and 12 only (the edition table
    // `offering`); the other years stay in the catalogue, hidden. India (offering null) is unchanged.
    const years = CURRICULUM.filter(y => yearOffered(y.year)).map(y => ({
      year: y.year, title: y.title, caption: y.caption,
      courseLabel: courseLabel(p.course || 'nsw', y.year),
      subtopics: mergeRows(y.subtopics.map(s => {
        const st = ratings[s.id];
        const m = st ? masteryOf(st.rating, st.attempts, st.last_at, now) : 0;
        return {
          id: s.id, name: s.name, strand: s.strand, weight: s.weight, code: s.code || null,
          dotpoints: dotpointRows(s, st), requestable: [...nswIssuedLevels(s.id)],
          mastery: Math.round(m * 100), band: st ? masteryBand(m) : 'unseen',
          attempts: st?.attempts || 0, correct: st?.correct || 0, evidence: evidenceOf(s.id),
          due: due.has(s.id), rating: st?.rating || null
        };
      }), masteryBand)
    }));
    // Senior pathway streams: appended as extra sections for Years 11–12
    const pw = pathwayOf(p);
    const streamKeys = p.year >= 11 && pathwayOffered(pw)
      ? (pw === 'standard' ? ['standard-11', 'standard-12']
        : pw === 'ext1' ? ['ext1-11', 'ext1-12']
        : pw === 'ext2' ? ['ext1-11', 'ext1-12', 'ext2-12'] : [])
      : [];
    const streams = streamKeys.map(key => {
      const grp = STREAM_CURRICULUM[key];
      const yr = Number(key.split('-')[1]);
      return {
        year: yr, key, stream: true, title: grp.title, caption: grp.caption,
        courseLabel: PATHWAYS[pw]?.name || '',
        subtopics: mergeRows(streamSubtopics(key).map(s2 => {
          const st = ratings[s2.id];
          const m = st ? masteryOf(st.rating, st.attempts, st.last_at, now) : 0;
          return {
            id: s2.id, name: s2.name, strand: s2.strand, weight: s2.weight, code: s2.code,
            dotpoints: dotpointRows(s2, st), requestable: [...nswIssuedLevels(s2.id)],
            mastery: Math.round(m * 100), band: st ? masteryBand(m) : 'unseen',
            attempts: st?.attempts || 0, correct: st?.correct || 0, evidence: evidenceOf(s2.id),
            due: due.has(s2.id), rating: st?.rating || null
          };
        }), masteryBand)
      };
    });
    return { years, streams, userYear: p.year, pathway: p.year >= 11 ? pw : null, course: p.course || 'nsw' };
  },

  // ---- practice ----
  // KALP-04 continuity summary: identifiers/context only — never question content.
  'GET /practice/resume': async () => {
    const p = await requireProfile();
    const row = (await byIndex('questions', 'pid', p.id))
      .filter(r => r && !r.answered && !r.discardedAt && !isExamRow(r) && r.mode !== 'rush' && r.mode !== 'match')
      // Home's "continue" must be a promise /practice keeps: a row the current
      // class/track no longer serves is not offered (resumeInScope). Task rows
      // keep their own contract.
      .filter(r => r.taskId || resumeInScope(p, r))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (!row) return { resume: null };
    const task = row.taskId ? await get('tasks', row.taskId) : null;
    // The destination names the row's own chapter (and the past-papers filter
    // when it is a previous-year question), so opening it resumes exactly this
    // question even when a newer unfinished one exists under other filters.
    const chapterId = row.india?.chapterId || null;
    const exact = !row.taskId && chapterId
      ? '/practice?' + new URLSearchParams({ subtopic: chapterId, ...(row.india?.track ? { track: row.india.track } : {}), ...(row.payload?.pyq ? { pyq: '1' } : {}) }).toString()
      : null;
    return { resume: {
      kind: row.taskId ? 'task' : 'practice',
      questionId: row.id,
      taskId: row.taskId || null,
      title: task?.title || '',
      subtopic: row.india?.chapterId || row.payload?.subtopic || row.subtopic || null,
      difficulty: row.difficulty || null,
      createdAt: row.createdAt || null,
      destination: row.taskId ? '/practice?task=' + encodeURIComponent(row.taskId) : (exact || '/practice')
    } };
  },

  'POST /practice/next': async (body) => {
    const p = await requireProfile();
    const unfinished = await resumableQuestion(p, body);
    // A resumed question is the one already on the student's desk. It comes
    // back under a request that names a difficulty only when it sits at that
    // level; otherwise the request is answered afresh (or refused) below, so an
    // unfinished D3 question is never handed back as the answer to "D4". An
    // answered row is a verdict being replayed, not a question being served.
    if (unfinished) {
      const level = Number(unfinished.payload?.difficulty ?? unfinished.difficulty);
      const named = namedDifficultyOf(body?.difficulty);
      if (unfinished.answered || named == null || named === level) {
        return { ...resumedQuestionResponse(unfinished), ...(unfinished.answered ? {} : difficultyServedAs(body?.difficulty, level)) };
      }
    }
    const { mode = 'smart', difficulty, taskId, track, pyqOnly = false } = body || {};
    let { subtopic, dotpoint } = body || {};
    // Task-driven question
    if (taskId) {
      const task = await get('tasks', taskId);
      if (!task) throw Object.assign(new Error('Task not found'), { status: 404 });
      const tp = await get('taskProgress', `${taskId}:${p.id}`);
      const done = tp?.done || 0;
      if (task.mode === 'custom' && task.customIds?.length) {
        const cq = await get('customQs', task.customIds[done % task.customIds.length]);
        if (cq) {
          const { row, payload } = await createQuestion(p.id, 'custom', cq.difficulty || 2, 'task', null, taskId, cq.q);
          return { question: sanitize(payload, row), reason: 'task', why: translate('msg.task.why', { title: task.title, n: done + 1, total: task.count }) };
        }
      }
      // An India-targeted task (NCERT chapter / dot point / track) is served
      // through the same resolver as India practice, so the question carries
      // the chapter it was set for rather than an NSW subtopic name.
      if (Array.isArray(task.targets) && task.targets.length) {
        const nowMs = Date.now();
        const target = task.targets[done % task.targets.length];
        const chapter = indiaChapter(target.chapterId);
        if (!chapter) throw Object.assign(new Error('That task targets an India chapter this app no longer knows.'), { status: 409, code: 'INDIA_TARGET_UNCOVERED' });
        const grade = indiaChapterGrade(chapter) || p.year;
        const trackId = cleanIndiaTrack(target.track || p.indiaTrack, grade);
        const ratings = await ratingsFor(p.id);
        const state = indiaState(chapter, ratings, nowMs);
        // A task that names a level is held to it like any other request. The
        // student's own choice among the levels that exist (sent after a
        // DIFFICULTY_UNAVAILABLE refusal) takes the place of the task's.
        const namedLevel = namedDifficultyOf(difficulty) ?? namedDifficultyOf(target.difficulty);
        const want = namedLevel != null ? namedLevel : pickDifficulty(state.rating, state.attempts, { state, nowMs });
        const resolved = resolveIndiaTarget(chapter, { dotpoint: target.dotpoint, difficulty: want, track: trackId, grade });
        if (namedLevel != null && resolved && (resolved.difficulty !== namedLevel || resolved.windowed === false)) {
          const dp = indiaDotpointIndex(chapter, target.dotpoint);
          throw difficultyUnavailable(namedLevel, indiaLevelsFor(chapter, { dotpoint: dp, track: trackId, grade }), { subtopic: chapter.id, dotpoint: dp, track: trackId });
        }
        const retarget = resolved ? sameTerms(resolved, () => resolveIndiaTarget(chapter, { dotpoint: target.dotpoint, difficulty: want, track: trackId, grade })) : null;
        const { row, payload, repeat } = await createIndiaQuestion(p.id, chapter, resolved, 'task', trackId, null, taskId, null, retarget);
        return {
          question: sanitize(payload, row), reason: 'task', repeat: !!repeat,
          why: translate('msg.task.why', { title: task.title, n: done + 1, total: task.count }),
          dotpoint: resolved.dotpointIndex, target: state.mastery, misconception: null,
          ...difficultyServedAs(namedLevel, payload.difficulty ?? row.difficulty)
        };
      }
      if (!task.subtopics?.length) throw Object.assign(new Error('That task has no topics to practise.'), { status: 409 });
      const sub = task.subtopics[done % task.subtopics.length];
      const st = await getRating(p.id, sub);
      const aim = pickDifficulty(st?.rating ?? START_RATING, st?.attempts ?? 0, { state: st || {}, nowMs: Date.now() });
      const { dp, difficulty: d } = chooseDotpoint(sub, st, { want: aim });
      // `aimed`: the device's own aim, not a dot point the student chose; the server does not hold it to exact questions (practice.js seekQuestion).
      const { row, payload } = await createQuestion(p.id, sub, d, 'task', null, taskId, null, { dotpointId: dp?.id || null, aimed: true });
      return { question: sanitize(payload, row), reason: 'task', why: translate('msg.task.why', { title: task.title, n: done + 1, total: task.count }) };
    }
    const now = Date.now();
    if (p.course === 'in' && !taskId) {
      const trackId = cleanIndiaTrack(track || p.indiaTrack, p.year);
      const ratings = await ratingsFor(p.id);
      const chapter = subtopic ? indiaChapterForRequest(subtopic, trackId, p.year) : null;
      if (subtopic && !chapter) throw Object.assign(new Error('That topic is not part of the India syllabus.'), { status: 404, code: 'INDIA_TOPIC_NOT_FOUND' });
      const reviews = await byIndex('reviews', 'pid', p.id);
      const pick = indiaPick(p, trackId, ratings, reviews, now, {
        chapter, dotpoint, difficulty: difficulty != null && difficulty !== '' ? difficulty : null,
        pyqOnly: !!pyqOnly, rand: Math.random()
      });
      const made = await createIndiaQuestion(
        p.id, pick.chapter, pick.target, pick.reason === 'review' ? 'review' : 'practice', trackId, null, null, pick.trap?.key || null, pick.retarget
      );
      const { row, payload, trapKey, repeat } = made;
      // The cell that answered: the one the picker chose, unless that one was
      // spent and the request was answered from another on the same terms
      // (retargetOnRepeat.js), or the device drew its own draft elsewhere.
      // Everything said about the question describes the cell that served it.
      const served = made.target || pick.target;
      const dotpointKey = served.dotpointIndex != null ? indiaDotpointKey(pick.chapter.id, served.dotpointIndex) : null;
      // Only what the optimiser chose feeds the interleaving memory: a chapter
      // the student asked for by name is their sitting, not the picker's.
      if (!pick.explicit) { noteServed(p.id, pick.chapter.id); noteServedDotpoint(p.id, dotpointKey); }
      return {
        question: sanitize(payload, row), reason: pick.reason, reasonTag: pick.reasonTag,
        why: served === pick.target ? (trapKey ? pick.why : pick.whyUntargeted) : pick.whyFor(served, { untargeted: !trapKey }), nextUp: pick.nextUp,
        dotpoint: served.dotpointIndex, target: pick.successTarget ?? null,
        misconception: trapKey ? pick.trap?.label || null : null,
        windowed: served.windowed !== false, aheadUnlocked: pick.aheadUnlocked,
        pyq: !!served.pyq, repeat: !!repeat,
        ...difficultyServedAs(difficulty, payload.difficulty ?? row.difficulty)
      };
    }
    let choice;
    if (mode === 'topic' && subtopic && SUBTOPIC_BY_ID[subtopic]) {
      // A topic is one entry however many generators stand behind it (engine/curriculum.js): a request that names a
      // `-forms` id (an old link, a saved task) is read on its base entry, and one of the entry's generators answers
      // it: the one a named dot point belongs to, else one drawn from a seed. The server
      // still issues, and still refuses, by generator.
      const entry = requestOnEntry(subtopic, dotpoint);
      const issuedLevels = entryIssuedLevels(entry.subtopic);
      // A topic the server issues nothing from is not practised at all, and a
      // level the student NAMED that it does not issue is answered with the
      // levels it does — never moved silently, never a draft (engine/nswOffer.js).
      if (!issuedLevels.length) throw practiceNotOffered();
      if (difficulty && !issuedLevels.includes(Math.min(4, Math.max(1, Number(difficulty))))) {
        throw difficultyUnavailable(Math.min(4, Math.max(1, Number(difficulty))), issuedLevels, { subtopic: entry.subtopic });
      }
      const side = resolveSide(entry.subtopic, { dotpoint: entry.dotpoint, difficulty, seed: Math.random() });
      ({ subtopic, dotpoint } = side);
      const sub = SUBTOPIC_BY_ID[subtopic];
      const st = await getRating(p.id, subtopic);
      const asked = dotpointOf(subtopic, dotpoint);
      // The levels this dot point is served at: on NSW only those where its own questions are its own (content-reviewed or author-numbered)
      // (engine/nswOffer.js nswExactLevels). A dot point with none is not answered with the topic's questions.
      const askedForms = !asked ? [] : practiceCurriculumOf(p) === 'nsw' ? nswIssuedForms(subtopic, nswExactLevels(subtopic, asked.id)) : asked.forms;
      if (asked && practiceCurriculumOf(p) === 'nsw' && !askedForms.length) throw practiceNotOffered();
      const real = askedForms.length > 0;
      const dpState = asked ? dpStateOf(st, asked.id) : null;
      // Difficulty is read off whichever rating actually describes what is
      // about to be asked: the dot point's own when one is in play, the
      // subtopic's otherwise.
      const basis = dpState && dpState.attempts ? dpState
        : { rating: st?.rating ?? START_RATING, attempts: st?.attempts ?? 0, correct: st?.correct ?? 0, last_at: st?.last_at ?? 0 };
      let d = difficulty
        ? Math.min(4, Math.max(1, Number(difficulty)))
        : pickDifficulty(basis.rating, basis.attempts, {
          state: { ...basis, trapPressure: trapPressureOf(st?.traps, now), recentWrong: recentWrongOf(st) }, nowMs: now
        });
      // Only the difficulties whose authored form exercises this dot point can
      // deliver it, so the choice is snapped into that set rather than sent as
      // a wish the generator has to talk itself out of.
      if (real && !difficulty) d = nearestForm(askedForms, d);
      // A level the student named that this dot point has no form at is
      // refused with the levels it does have (issue #408): the generator would
      // otherwise snap it to the nearest one.
      if (real && difficulty && !askedForms.includes(d)) throw difficultyUnavailable(d, askedForms, { subtopic, dotpoint: asked.ordinal });
      // "Practise this topic" with no dot point named still gets practised at
      // dot-point resolution: the one inside it with the least behind it wins.
      let auto = null;
      if (!asked) {
        const chosen = chooseDotpoint(subtopic, st, {
          fixed: difficulty ? d : null, want: d, prefer: seekableTraps(st?.traps, now)[0]?.dotpoint || null,
          trapKey: seekableTraps(st?.traps, now)[0]?.key || null, nowMs: now
        });
        auto = chosen.dp;
        d = chosen.difficulty;
      }
      // Two explanations, and which one is sent is decided after the question
      // exists — because until the bank has built it, whether it really lands
      // on that dot point is a guess. Where no authored form exercises the
      // requested dot point at all, the reply says the topic is the target.
      // Claiming otherwise would be worse than not having the feature.
      const whyPlain = asked && !real
        ? translate('msg.focus.noForm', { name: sub.name })
        : translate('msg.focus.plain', { name: sub.name });
      choice = {
        subtopic, difficulty: d, reason: 'topic', dotpoint: real ? asked.id : (auto?.id || null), aimed: !real && !!auto,
        trap: seekableTraps(st?.traps, now)[0] || null,
        whyPlain,
        why: real ? translate('msg.focus.real', { text: asked.text })
          : auto ? translate('msg.focus.auto', { name: sub.name, text: auto.text })
            : whyPlain
      };
    } else {
      const ratings = await ratingsFor(p.id);
      const reviews = await byIndex('reviews', 'pid', p.id);
      const reviewsDue = reviews.filter(r => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
      // Smart practice chooses only among subtopics the server issues.
      choice = pickNext({
        ratings, reviewsDue, year: p.year, pathway: pathwayOf(p),
        rand: Math.random(), recent: recentlyServed(p.id), nowMs: now,
        offered: id => nswIssuedLevels(id).length > 0
      });
      if (!choice) throw practiceNotOffered();
      if (difficulty) choice = { ...choice, difficulty: Math.min(4, Math.max(1, Number(difficulty))) };
      // Within the chosen subtopic, aim at the dot point that needs it most —
      // but only ever at one the bank can really produce.
      const chosen = chooseDotpoint(choice.subtopic, ratings[choice.subtopic], {
        fixed: difficulty ? choice.difficulty : null, want: choice.difficulty,
        prefer: choice.trap?.dotpoint || null, trapKey: choice.trap?.key || null, nowMs: now
      });
      choice.whyPlain = choice.why;
      // A cell chosen for the trap may sit at subtopic level; its difficulty
      // still applies (otherwise this is the difficulty already chosen).
      choice.difficulty = chosen.difficulty;
      if (chosen.dp) {
        choice = { ...choice, aimed: true, dotpoint: chosen.dp.id, difficulty: chosen.difficulty, why: `${choice.why} Dot point: ${chosen.dp.text}` };
      }
      noteServed(p.id, choice.subtopic);
    }
    const focus = { dotpointId: choice.dotpoint || null, trapKey: choice.trap?.key || null, aimed: choice.aimed === true };
    const { row, payload, dotpoint: served, trapKey, repeat } = await createQuestion(
      p.id, choice.subtopic, choice.difficulty, choice.reason === 'review' ? 'review' : 'practice', null, null, null, focus
    );
    return {
      question: sanitize(payload, row), reason: choice.reason, repeat,
      // "Same slip keeps coming back" only when the server said this question
      // can spring that slip; otherwise the true, question-neutral reason.
      why: (() => {
        const why = served || !choice.dotpoint ? choice.why : choice.whyPlain;
        return choice.reason === 'misconception' && !trapKey ? why.replace(choice.whyPlain, MISCONCEPTION_UNTARGETED_WHY) : why;
      })(),
      dotpoint: served, target: choice.target ?? null,
      misconception: trapKey ? choice.trap?.label || null : null,
      ...difficultyServedAs(difficulty, payload.difficulty ?? row.difficulty)
    };
  },

  'POST /practice/:id/discard': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409 });
    if (!row.discardedAt) {
      row.discardedAt = Date.now();
      await put('questions', row);
    }
    return { discarded: true, id: row.id };
  },

  'POST /practice/:id/hint': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409, code: 'ALREADY_RESOLVED' });
    // The hint ladder is the server's: it serves each rung from its own copy
    // of the question and charges it there, in order (server/platform/
    // practice.js). This device asks for the next rung by name and records the
    // level the server committed — never a level of its own.
    const asked = HINT_RUNGS.includes(body?.rung) ? body.rung : nextRungAfter(rungLevelOf(row.hintLevel));
    if (!asked) throw Object.assign(new Error('Every hint has been opened.'), { status: 409, code: 'HINT_LADDER_SPENT' });
    await requireServerIssue(row);
    const r = await viaServer(() => cloud.hintPractice(row.serverQuestionId, asked));
    const level = rungLevelOf(r?.level);
    row.hintLevel = Math.max(rungLevelOf(row.hintLevel), level);
    // `hintsUsed` keeps feeding the rating update and the FSRS grade, in the
    // same help units the server's attempt carries.
    row.hintsUsed = helpUnitsAfter(row.hintLevel);
    if (r?.endsQuestion) {
      // The full solution: the server resolved the question as revealed.
      if (r.authoritative !== true || r.revealed !== true || r.resolved !== true || r.questionId !== row.serverQuestionId ||
          typeof r.attemptId !== 'string' || !r.solution) {
        throw Object.assign(new Error('The server did not acknowledge the reveal.'), { status: 503, code: 'REVEAL_ACK_MISSING' });
      }
      certifiedPracticeMarks(r);
      row.serverReceipt = r;
      const meta = await resolve(p, row, row.payload, false, 'revealed', Math.max(0, Number(body?.ms) || 0), row.mode, false, { syncQueue: true });
      return { rung: 'solution', level, remaining: 0, markWeight: 0, endsQuestion: true,
        correct: false, resolved: true, revealed: true, authoritative: true,
        attemptId: r.attemptId, serverAcknowledgedAt: r.serverAcknowledgedAt,
        solution: r.solution, ...meta, ...certifiedPracticeMarks(r), syncQueued: true };
    }
    await put('questions', row);
    return { hint: typeof r?.hint === 'string' ? r.hint : null, rung: r?.rung || asked, level, thin: r?.thin === true, ...(r?.charged === false ? { charged: false } : {}),
      remaining: Math.max(0, HINT_RUNGS.length - level), markWeight: markWeightAfter(level, hintsFree()), next: nextRungAfter(level) };
  },

  // ---- AI tutor (vision item 3) ----
  // Three levels, strictly in order: 1 nudge → 2 Socratic question → 3 narrated
  // walkthrough of the verified solution. The level is recorded on the row the
  // moment it is asked for — the help is on screen whatever answered it — and
  // resolve() charges it like a hint. assertPracticeRow runs before anything
  // else, so an exam question is refused here and never reaches the network.
  'POST /practice/:id/tutor': async (body, params) => {
    if (!tutorFeatureEnabled()) throw tutorDisabledError();
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409, code: 'ALREADY_RESOLVED' });
    const level = Number(body?.level);
    if (![1, 2, 3].includes(level)) throw Object.assign(new Error('Choose help level 1, 2 or 3.'), { status: 400, code: 'TUTOR_LEVEL_INVALID' });
    const used = Math.max(0, Math.min(3, Number(row.tutorLevel) || 0));
    if (level > used + 1) {
      throw Object.assign(new Error('Ask for the help levels in order.'), { status: 409, code: 'TUTOR_LEVEL_ORDER', next: used + 1 });
    }
    const q = row.payload;
    // Level 3 shows the solution, which the server may refuse (no account, no
    // connection, a question it never issued). Its level is recorded only once
    // the server has revealed, so a refused walkthrough leaves no help charged.
    if (level > used && level < 3) {
      row.tutorLevel = level;
      await put('questions', row);
    }
    const tutorLevel = Math.max(used, level);
    // A server-issued question has no solution on this device before it is
    // resolved, and none is ever sent for it: tutorRequest() names the question
    // and /v1/tutor grounds the help in the server's own copy.
    const solution = row.serverQuestionId ? (row.serverReceipt?.solution
      ? { steps: row.serverReceipt.solution.steps || [], answerText: row.serverReceipt.solution.answerText,
          solutionText: row.serverReceipt.solution.solutionText }
      : null)
      : { steps: q.steps || [], answerText: displayAnswer(q), solutionText: q.solutionText };

    if (level === 3) {
      await requireServerIssue(row);
      const serverReveal = await revealOnServer(row);
      row.serverReceipt = serverReveal;
      row.tutorLevel = tutorLevel;
      // The walkthrough is the deterministic Pri Explain storyboard of the
      // verified solution — the whole solution, final answer included. Showing
      // it therefore ends the question exactly as Reveal does: resolved, marked
      // not correct, with the same rating, review, XP and task consequences.
      // A student cannot watch the answer and then submit it for credit.
      // Captions may be reworded afterwards through /tutor/captions; the
      // mathematics never changes.
      // The attempt and its cloud queue entry are one transaction (§22), as on Reveal.
      const meta = await resolve(p, row, q, false, 'revealed', Math.max(0, Number(body?.ms) || 0), row.mode, false, { syncQueue: true });
      // `level` in the reply is the XP level from resolve(), as on Reveal; the
      // help level is `tutorLevel`.
      return {
        tutorLevel, source: 'deterministic',
        correct: false, resolved: true, revealed: true,
        walkthrough: { solution: serverReveal.solution },
        solution: serverReveal.solution, authoritative: true, attemptId: serverReveal.attemptId,
        serverAcknowledgedAt: serverReveal.serverAcknowledgedAt,
        ...meta, ...certifiedPracticeMarks(serverReveal), syncQueued: true
      };
    }

    const work = tutorWork(q, body?.work);
    const request = tutorRequest(p, row, q, solution, { level: level === 1 ? 'nudge' : 'socratic', locale: body?.locale, work });
    const outcome = request ? await requestTutorHelp(request) : { error: { code: 'TUTOR_UNGROUNDED' } };
    const hints = Array.isArray(q.hints) ? q.hints : [];
    const authored = hints.length ? hints[Math.min(level - 1, hints.length - 1)] : null;
    const fromModel = outcome?.tutor?.source === 'model' && typeof outcome.tutor.message === 'string' && outcome.tutor.message.trim();
    return {
      level, tutorLevel,
      message: fromModel ? sanitizeText(outcome.tutor.message, 600) : (sanitizeText(outcome?.tutor?.message, 600) || authored),
      source: fromModel ? 'tutor' : outcome?.tutor?.source === 'safety' ? 'safety' : 'deterministic',
      ...(outcome?.tutor?.source === 'safety' ? { distress: true } : {}),
      // Why the deterministic text is showing, as a code the UI can name — never
      // the server's own message, which is not written for a student.
      code: fromModel ? null : (outcome?.error?.code || outcome?.tutor?.reason || null)
    };
  },

  'POST /practice/:id/tutor/captions': async (body, params) => {
    if (!tutorFeatureEnabled()) throw tutorDisabledError();
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if ((Number(row.tutorLevel) || 0) < 3) {
      throw Object.assign(new Error('Captions follow the walkthrough.'), { status: 409, code: 'TUTOR_LEVEL_ORDER', next: (Number(row.tutorLevel) || 0) + 1 });
    }
    const q = row.payload;
    const captions = (Array.isArray(body?.captions) ? body.captions : []).slice(0, 24)
      .map(c => ({ id: String(c?.id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40), text: sanitizeText(c?.text, 700) }))
      .filter(c => c.id && c.text);
    if (!captions.length) return { captions: [], source: 'deterministic', code: 'TUTOR_NO_CAPTIONS' };
    // A server-issued question has no solution on this device before it is
    // resolved, and none is ever sent for it: tutorRequest() names the question
    // and /v1/tutor grounds the help in the server's own copy.
    const solution = row.serverQuestionId ? (row.serverReceipt?.solution
      ? { steps: row.serverReceipt.solution.steps || [], answerText: row.serverReceipt.solution.answerText,
          solutionText: row.serverReceipt.solution.solutionText }
      : null)
      : { steps: q.steps || [], answerText: displayAnswer(q), solutionText: q.solutionText };
    const request = tutorRequest(p, row, q, solution, { level: 'walkthrough', locale: body?.locale, work: tutorWork(q, body?.work), captions });
    const outcome = request ? await requestTutorHelp(request) : { error: { code: 'TUTOR_UNGROUNDED' } };
    const returned = Array.isArray(outcome?.tutor?.captions) ? outcome.tutor.captions : [];
    return {
      captions: captions.map(c => {
        const hit = returned.find(r => r?.id === c.id && r?.source === 'model' && typeof r.text === 'string');
        return hit ? { id: c.id, text: sanitizeText(hit.text, 400), source: 'tutor' } : { ...c, source: 'deterministic' };
      }),
      source: returned.some(r => r?.source === 'model') ? 'tutor' : 'deterministic',
      code: outcome?.error?.code || null
    };
  },
  // "What went wrong?" — a diagnosis of working the deterministic engine has
  // already judged. It explains the verdict and never changes it: nothing here
  // touches the mark. Asked while the attempt is still open it is help, so it is
  // charged like the first tutor level (once); asked after the question is
  // resolved it costs nothing, because the mark is already decided. The
  // server grounds a server-issued question in its own escrow and decides for
  // itself whether that question is resolved; it never takes the device's word.
  'POST /practice/:id/tutor/diagnose': async (body, params) => {
    if (!tutorFeatureEnabled()) throw tutorDisabledError();
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    const q = row.payload;
    const resolvedRow = !!row.answered;
    const used = Math.max(0, Math.min(3, Number(row.tutorLevel) || 0));
    const solution = row.serverQuestionId ? (row.serverReceipt?.solution
      ? { steps: row.serverReceipt.solution.steps || [], answerText: row.serverReceipt.solution.answerText,
          solutionText: row.serverReceipt.solution.solutionText }
      : null)
      : { steps: q.steps || [], answerText: displayAnswer(q), solutionText: q.solutionText };
    const work = tutorWork(q, body?.work);
    // Nothing written: nothing to diagnose, and nothing charged (F5).
    if (!work.lines.length && !work.typedAnswer) {
      return { source: 'deterministic', diagnosis: null, message: null, code: 'TUTOR_NOTHING_TO_DIAGNOSE', tutorLevel: used };
    }
    if (!resolvedRow && used < 1) {
      row.tutorLevel = 1;
      await put('questions', row);
    }
    const finalAnswer = ['correct', 'wrong'].includes(body?.finalAnswer) ? body.finalAnswer : 'unknown';
    const request = tutorRequest(p, row, q, solution, {
      level: 'diagnose', locale: body?.locale,
      work: { ...work, lineStatus: work.lines.map((_, i) => (i === work.firstBreak ? 'break' : i < work.verifiedLines && (work.firstBreak < 0 || i < work.firstBreak) ? 'ok' : 'unknown')), finalAnswer },
      resolved: resolvedRow
    });
    // A diagnosis waits for a high-effort model: longer than the ladder's 25 s.
    const outcome = request ? await requestTutorHelp(request, { timeoutMs: 58_000 }) : { error: { code: 'TUTOR_UNGROUNDED' } };
    const d = outcome?.tutor?.diagnosis;
    const clean = d && typeof d === 'object' ? {
      didRight: sanitizeText(d.didRight, 400) || '',
      wentWrong: sanitizeText(d.wentWrong, 400) || '',
      nextStep: sanitizeText(d.nextStep, 400) || '',
      wentWrongLine: Number.isInteger(d.wentWrongLine) ? d.wentWrongLine : -1
    } : null;
    // A student's text that signals distress is met with a calm message and a
    // support line, not a diagnosis (server tutorSafety.js).
    if (outcome?.tutor?.source === 'safety' && typeof outcome.tutor.message === 'string') {
      return { diagnosis: null, source: 'safety', distress: true, message: sanitizeText(outcome.tutor.message, 900), code: 'DISTRESS_SUPPORT', tutorLevel: Number(row.tutorLevel) || 0 };
    }
    return {
      diagnosis: clean && clean.wentWrong ? clean : null,
      source: outcome?.tutor?.source === 'model' ? 'tutor' : 'deterministic',
      code: outcome?.tutor?.source === 'model' ? null : (outcome?.error?.code || outcome?.tutor?.reason || null),
      tutorLevel: Number(row.tutorLevel) || 0
    };
  },

  // "Why this step?" — a grounded dialogue about one step of a RESOLVED
  // question's verified solution. Writes nothing to the row (no charge: the
  // mark is decided; Premium and the free taster are the server's to enforce).
  // The tutor policy's smallest next step (engine/tutorPolicy.js), decided by
  // the server for its own issued question (server/platform/helpPlan.js).
  // It serves and charges nothing: a rung it points at is opened through the
  // hint route above. Lines ride only while this question still has a line
  // check left, and a check the server spent is counted here like the line
  // check's, so the two never give a question more than two between them.
  'POST /practice/:id/help-plan': async (body, params) => {
    if (!featureEnabled('tutorPolicy')) throw Object.assign(new Error('Not enabled in this build.'), { status: 404, code: 'NOT_FOUND' });
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409, code: 'ALREADY_RESOLVED' });
    if (!row.serverQuestionId) throw Object.assign(new Error('Only a question the server issued has a help plan.'), { status: 409, code: 'HELP_PLAN_UNAVAILABLE' });
    const usedChecks = Math.max(0, Number(row.lineChecks) || 0);
    const lines = usedChecks < 2 ? (Array.isArray(body?.lines) ? body.lines : []).map(l => sanitizeText(l, 400)).filter(Boolean).slice(0, 40) : [];
    // Action names only; the server checks them against the policy's menu.
    const offered = (Array.isArray(body?.offered) ? body.offered : []).filter(a => typeof a === 'string' && /^[a-z-]{1,24}$/.test(a)).slice(0, 8);
    const recognition = ['confirmed', 'unconfirmed', 'low-confidence'].includes(body?.recognition) ? body.recognition : undefined;
    const r = await viaServer(() => cloud.helpPlanPractice(row.serverQuestionId, {
      ...(lines.length ? { lines } : {}), ...(recognition ? { recognition } : {}), offered,
      // Line numbers are the server's count of the lines it receives: if
      // cleaning dropped any line here, the device's drawable numbers no
      // longer match, so the view is not offered at all.
      ...(Array.isArray(body?.drawable) && lines.length === (Array.isArray(body?.lines) ? body.lines.length : -1)
        ? { mistakeGraph: body?.mistakeGraph === true, drawable: body.drawable.filter(n => Number.isInteger(n) && n >= 2 && n <= lines.length).slice(0, 40) }
        : { mistakeGraph: false }),
      helpRequested: body?.helpRequested !== false
    }));
    if (r?.lineCheckSpent === true) { row.lineChecks = usedChecks + 1; await put('questions', row); }
    return { plan: r?.plan && typeof r.plan === 'object' ? r.plan : null, experiment: r?.experiment || null };
  },
  'POST /practice/:id/tutor/why': async (body, params) => {
    if (!tutorFeatureEnabled()) throw tutorDisabledError();
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (!row.answered) throw Object.assign(new Error('"Why this step?" follows the answer.'), { status: 409, code: 'TUTOR_LEVEL_ORDER' });
    const q = row.payload;
    const stepIndex = Number(body?.stepIndex);
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > 23) throw Object.assign(new Error('Choose a step of the solution.'), { status: 400, code: 'TUTOR_BODY_INVALID' });
    const solution = row.serverQuestionId ? (row.serverReceipt?.solution
      ? { steps: row.serverReceipt.solution.steps || [], answerText: row.serverReceipt.solution.answerText, solutionText: row.serverReceipt.solution.solutionText }
      : null)
      : { steps: q.steps || [], answerText: displayAnswer(q), solutionText: q.solutionText };
    const base = tutorRequest(p, row, q, solution, { level: 'why', locale: body?.locale, work: tutorWork(q, body?.work), resolved: true });
    if (!base) return { message: null, source: 'deterministic', code: 'TUTOR_UNGROUNDED' };
    const message = typeof body?.message === 'string' ? sanitizeText(body.message, 600) : '';
    const history = (Array.isArray(body?.history) ? body.history : []).slice(-6)
      .map(turn => ({ role: turn?.role === 'tutor' ? 'tutor' : 'student', text: sanitizeText(turn?.text, 600) })).filter(turn => turn.text);
    const outcome = await requestTutorHelp({ ...base, stepIndex, ...(message ? { message, history } : {}) });
    const tutor = outcome?.tutor;
    if (!tutor || typeof tutor.message !== 'string') return { message: null, source: 'deterministic', code: outcome?.error?.code || 'TUTOR_FAILED' };
    return { message: sanitizeText(tutor.message, 1200), source: tutor.source === 'model' ? 'tutor' : tutor.source === 'safety' ? 'safety' : 'deterministic', ...(tutor.source === 'safety' ? { distress: true } : {}), code: tutor.source === 'model' ? null : (tutor.reason || null) };
  },

  // "Check this line so far": the server's Step Check of the lines on an OPEN
  // server-issued question. It names a step of the method, never a value, and
  // never marks. It is help, so it is charged like a tutor level (one level
  // per check, never past 2 so the walkthrough stays its own rung), and a
  // question allows at most two, so it cannot be used to test guesses.
  'POST /practice/:id/tutor/line-check': async (body, params) => {
    if (!tutorFeatureEnabled()) throw tutorDisabledError();
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409, code: 'ALREADY_RESOLVED' });
    if (!row.serverQuestionId) throw Object.assign(new Error('Only a question the server issued can be checked.'), { status: 409, code: 'LINE_CHECK_UNAVAILABLE' });
    const lines = (Array.isArray(body?.lines) ? body.lines : []).map(l => sanitizeText(l, 400)).filter(Boolean).slice(0, 40);
    if (!lines.length) return { lineCheck: null, code: 'TUTOR_NOTHING_TO_DIAGNOSE', tutorLevel: Number(row.tutorLevel) || 0 };
    const usedChecks = Math.max(0, Number(row.lineChecks) || 0);
    if (usedChecks >= 2) throw Object.assign(new Error('Two line checks per question.'), { status: 409, code: 'LINE_CHECK_LIMIT' });
    const outcome = await requestLineCheck({ context: 'practice', serverQuestionId: String(row.serverQuestionId), lines, locale: body?.locale === 'hi' ? 'hi' : 'en' });
    const lc = outcome?.lineCheck;
    if (outcome?.error?.code === 'LINE_CHECK_LIMIT') throw Object.assign(new Error('Two line checks per question.'), { status: 409, code: 'LINE_CHECK_LIMIT' });
    if (!lc || typeof lc.message !== 'string') return { lineCheck: null, code: outcome?.error?.code || 'TUTOR_FAILED', tutorLevel: Number(row.tutorLevel) || 0 };
    // Charged only when the server actually checked (an 'unchecked' reply costs nothing).
    if (lc.status !== 'unchecked' && lc.status !== 'final') {
      row.lineChecks = usedChecks + 1;
      const level = Math.max(0, Number(row.tutorLevel) || 0);
      row.tutorLevel = Math.max(level, Math.min(2, level + 1));
      await put('questions', row);
    }
    return {
      lineCheck: { status: ['ok', 'break', 'unplaced', 'unchecked', 'final'].includes(lc.status) ? lc.status : 'unplaced', message: sanitizeText(lc.message, 300) },
      tutorLevel: Number(row.tutorLevel) || 0, checksLeft: Math.max(0, 2 - (Number(row.lineChecks) || 0))
    };
  },

  // The live step coach (F1): is it on for this account? The server decides.
  // Its code is an on-demand chunk; offline or unloadable means off.
  // Folded out of a tutor-off production build, like the ask route.
  'GET /tutor/step-coach': TUTOR_BUILT_OUT
    ? async () => ({ on: false })
    : async () => ({ on: tutorFeatureEnabled() && await import('./stepCoach.js').then(m => m.stepCoachAvailable(), () => false) }),

  // The live step coach (F1): the server's Step Check of the FINISHED lines of
  // an OPEN server-issued question, as the student writes. One status per
  // line — 'ok' (with the plan step), 'break' (the first line that does not
  // follow from a verified line above), 'unsure' (say nothing) or 'final' (a
  // final-answer attempt: only "Press Check"). No value, no mark. The server
  // gates it (switch, Premium, per-question cap, daily allowance).
  //
  // Assistance provenance (PRODUCTIVE_MISTAKE_REPAIR_PROTOCOL §6): a shown
  // break is A1 (localization only), a shown tick is verification feedback.
  // Both are recorded on the attempt, system-initiated, with the line index;
  // no help credit is charged here — that policy is the owner's decision.
  'POST /practice/:id/tutor/step-coach': TUTOR_BUILT_OUT
    ? async () => { throw tutorDisabledError(); }
    : async (body, params) => {
      if (!tutorFeatureEnabled()) throw tutorDisabledError();
      return (await import('./stepCoach.js')).coachRoute(body, params, { requireProfile, get, put, assertPracticeRow, sanitizeText });
    },

  // The student's own question, between levels 1 and 3. Grounded and streamed
  // here (client/src/tutor/askRoute.js); the panel never sees the solution.
  // The route module (and the conversation and streaming code behind it) is
  // reached through import() on the first question, and in a production build
  // with the tutor off it is not built at all: the route then refuses with
  // TUTOR_DISABLED exactly as the built route does when the flag is off.
  'POST /practice/:id/tutor/ask': TUTOR_BUILT_OUT
    ? async () => { throw tutorDisabledError(); }
    : (body, params) => tutorAskRoute().then(route => route(body, params)),


  // A misconception the cloud working checker PROPOSED for a wrong answer the
  // on-device Step Check could not place. ADR-0001: the model proposes, the
  // engine decides. It is written into learner state only when the
  // deterministic diagnoser, run here on the same line, names the same
  // ontology ID and no on-device break sits elsewhere; anything else comes
  // back as 'possible' and changes nothing.
  'POST /practice/:id/misconception': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (!row.answered) throw Object.assign(new Error('Answer the question first'), { status: 409 });
    // A proposal is about one submission's working. One that names a different
    // submission from the one that resolved this question arrived late, from
    // working that is no longer the answer of record, and changes nothing.
    const proposedFor = submissionIdOf(body);
    if (proposedFor && row.resolution?.submissionId && row.resolution.submissionId !== proposedFor) {
      return { status: null, id: null, line: null, recorded: false, misconception: null, stale: true };
    }
    const q = row.payload;
    const lines = (Array.isArray(body?.lines) ? body.lines : [])
      .slice(0, 40).map(l => sanitizeText(l, 400)).filter(Boolean);
    const firstBreak = Number.isInteger(body?.firstBreak) ? body.firstBreak : -1;
    const meta = stepMetaFor(q);
    let localFirstBreak = -1;
    if (meta && lines.length) {
      try { localFirstBreak = stepCheck(meta, lines.join('\n'))?.firstBreak ?? -1; } catch { localFirstBreak = -1; }
    }
    const verdict = confirmCloudMisconception({
      proposedId: body?.misconceptionId, firstBreak, lines, meta,
      confident: body?.confident === true, localFirstBreak
    });
    if (!verdict) return { status: null, id: null, line: null, recorded: false, misconception: null };
    const owner = evidenceKeyOf(row, q);
    let recorded = null;
    if (verdict.status === 'confirmed' && !recordingMisconception.has(row.id)) {
      recordingMisconception.add(row.id);
      try {
        // Re-read under the guard: the check-and-set is on the stored row.
        const fresh = await get('questions', row.id);
        if (fresh && fresh.resolution && fresh.resolution.correct === false
          && !fresh.trapKey && !q.custom && q.subtopic && fresh.mode !== 'rush' && fresh.mode !== 'match') {
          const ratingNext = await ratingWithOccurrence(p.id, fresh, q, owner, verdict.id, verdict.title);
          // The occurrence and the question's "already counted" mark land in
          // one transaction, so neither can exist without the other.
          await atomicBatch([
            { type: 'put', store: 'ratings', value: { ...ratingNext, key: `${p.id}:${owner}`, pid: p.id, subtopic: owner } },
            { type: 'put', store: 'questions', value: { ...fresh, trapKey: verdict.id } }
          ]);
          recorded = verdict.id;
        }
      } finally {
        recordingMisconception.delete(row.id);
      }
    }
    return {
      status: verdict.status, id: verdict.id, line: verdict.line, recorded: !!recorded,
      misconception: recorded ? await namedTrap(p.id, owner, recorded) : null
    };
  },

  'POST /practice/:id/submit': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    let q = row.payload;
    const { answer, ms, steps, viaInk, ink, photo, scribble } = body || {};
    // One tap is one submission (§09). The card names each submission with a
    // client idempotency key and sends that same key again when it retries
    // after a timeout or replays after a relaunch. A key this question already
    // answered gets that answer back, rebuilt from what was recorded — it is
    // never marked a second time, never spends the second try, and never adds
    // an attempt. The same key over different content is refused: replaying an
    // old verdict for a new answer would hide the new answer.
    const submissionId = submissionIdOf(body);
    const requestDigest = submissionId ? submissionDigest(answer, steps) : null;
    if (submissionId) {
      const replay = await replaySubmission(p, row, q, submissionId, requestDigest, answer, steps);
      if (replay) return replay;
    }
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409 });
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });

    // Only the server marks. No mark is computed or published before its
    // receipt; without a signed-in eligible account, a connection and a
    // server-issued question the submission is refused with the reason, nothing
    // is spent, and the student's working stays where it is. A 401/403/503,
    // timeout or disconnection leaves the question ungraded and retryable
    // under the same key.
    // Binding a prepared question to the account is not marking: whatever
    // stops it (no account, no connection, an expired or draft question), the
    // answer was not sent to be marked.
    try { await requireServerIssue(row); } catch (cause) { throw notMarked(cause); }
    q = row.payload;
    const authoritative = await gradeOnServer(row, body, submissionId, requestDigest);
    const result = { correct: authoritative.correct, invalid: authoritative.invalid };
    if (authoritative.resolved !== true && authoritative.resolved !== false) {
      throw Object.assign(new Error('The server did not specify whether this attempt resolved the question.'), {
        status: 503, code: 'GRADE_RESOLUTION_MISSING'
      });
    }
    const { feedback, stepReport, partial } = authoritative;
    const resolvedNow = authoritative.resolved;
    const certified = {
      authoritative: true, attemptId: authoritative.attemptId,
      serverAcknowledgedAt: authoritative.serverAcknowledgedAt,
      ...certifiedPracticeMarks(authoritative)
    };
    // A wrong answer that landed on a designed distractor is not a random miss:
    // the trap names the misconception behind it. Counted here, before the
    // two-try branch below, because the first attempt is the honest evidence.
    // The server-attested distractor is counted first; only where there is
    // none does a confidently named misstep in the working count instead.
    // Nothing is recorded from local feedback: every answer reaching this line
    // was marked by the server (requireServerIssue above), and a locally
    // produced verdict is not evidence (ADR-0001 amendment 2026-10-10).
    let trapHit = null;
    if (!result.correct && !result.invalid) {
      if (row.serverQuestionId && authoritative.trapWhy) {
        const owner = evidenceKeyOf(row, q);
        trapHit = await recordMisconception(p.id, row, q, owner,
          misconceptionIdForTrap(owner, authoritative.trapWhy), misconceptionLabel(authoritative.trapWhy));
      }
      if (!trapHit) trapHit = await recordStepTrap(p.id, row, q, stepReport?.diagnosis);
    }
    // The student's own work is stored before any early return below. A first
    // wrong answer sends them back for another try, and losing the ink at that
    // point would mean their handwriting could never be replayed in History and
    // the marker would have nothing to draw its per-line ticks on — the attempt
    // they most want to look back at is the one they got wrong.
    const scribbleStrokes = Array.isArray(scribble) && scribble.length ? safeStrokes(scribble, 400) : null;
    if ((ink && ink.strokes?.length) || photo || scribbleStrokes) {
      await put('inks', {
        id: row.id, pid: p.id, strokes: safeStrokes(ink?.strokes, 4000), recognized: sanitizeText(ink?.recognized, 500) || null,
        photo: safePhoto(photo),
        scribble: scribbleStrokes,
        createdAt: Date.now()
      });
    }

    if (!result.correct && !result.invalid && !resolvedNow) {
      row.tries = (row.tries || 0) + 1;
      // The spent try remembers which submission spent it, in the same write.
      row.lastTry = submissionId ? {
        submissionId, digest: requestDigest, trapHit: trapHit || null,
        serverReceipt: authoritative,
        replay: replayRecord({ feedback: feedback || translate('msg.notQuite'), stepReport, partial, diagnosis: stepReport?.diagnosis || null })
      } : null;
      row.pendingGrade = null;
      await put('questions', row);
      return { ...certified,
        correct: false, resolved: false, triesLeft: 1, feedback: feedback || translate('msg.notQuite'), stepReport, partial, ...readingFloorOf(authoritative.reading), diagnosis: stepReport?.diagnosis || null, misconception: await namedTrap(p.id, evidenceKeyOf(row, q), trapHit), ...(submissionId ? { submissionId } : {}) };
    }
    if (result.invalid && !resolvedNow) {
      row.pendingGrade = null;
      await put('questions', row);
      return { ...certified,
        correct: false, resolved: false,
        triesLeft: authoritative.triesLeft,
        invalid: true, feedback, stepReport,
        // An entry the marker could not read, and an entry the marker was
        // stopped on at its deadline (server markerPool.js), come back in the
        // same shape — nothing spent, nothing recorded — but they are not the
        // same thing to the student or to a suite: the second is worth sending
        // again as it is. The server says which, and the device now passes it
        // on. Today only the suites read it; the card still shows both as an
        // unreadable entry, and its own "send it again as it is" wording is a
        // separate change.
        ...(authoritative.tooComplex === true ? { tooComplex: true, code: authoritative.code || 'MARKING_TOO_COMPLEX' } : {}),
        // The card matches a server receipt to the submission it sent. Without
        // this an unreadable answer on a server-issued question was shown as
        // "the server response did not match this submission".
        ...(submissionId ? { submissionId } : {}) };
    }
    // The persisted server receipt—not an inferred local grade—is the
    // recovery/replay authority even if the device crashes during local sync.
    row.serverReceipt = authoritative;
    row.pendingGrade = null;
    if (!result.correct && authoritative.resolved) row.tries = Math.max(row.tries || 0, 1);
    if (Array.isArray(authoritative.repairOpportunities)) {
      row.serverRepairOpportunities = authoritative.repairOpportunities;
    }
    const meta = await resolve(p, row, q, result.correct, answer, ms, row.mode, !!viaInk, {
      submission: submissionId ? {
        submissionId, requestDigest, trapHit: trapHit || null,
        replay: replayRecord({ feedback, stepReport, partial, diagnosis: stepReport?.diagnosis || null })
      } : null,
      stepReport: result.correct ? stepReport || null : null,
      syncQueue: true
    });
    return {
      correct: result.correct, resolved: true, feedback, stepReport, partial,
      diagnosis: stepReport?.diagnosis || null,
      misconception: await namedTrap(p.id, evidenceKeyOf(row, q), trapHit),
      solution: authoritative.solution || null,
      ...readingFloorOf(authoritative.reading),
      // The server's mark as CBSE-style step rows (server/platform/markRows.js):
      // display only, passed through as the server sent them.
      markRows: authoritative.markRows || null,
      ...meta,
      ...certified,
      ...(authoritative.markRows ? { markRows: authoritative.markRows } : {}),
      // A scheme-paid reply's criteria table, as the server sent it: shown only for an approved scheme at its digest, and only when it adds up (components/criteriaTableModel.js).
      ...(authoritative.methodScheme?.paid === true && authoritative.methodCriteria && !['rush', 'match', 'placement'].includes(row.mode) ? { methodScheme: authoritative.methodScheme, methodCriteria: authoritative.methodCriteria } : {}),
      syncQueued: true,
      ...(submissionId ? { submissionId } : {})
    };
  },

  'POST /practice/:id/reveal': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409 });
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    // The solution is the server's to show, for the question it issued.
    await requireServerIssue(row);
    const q = row.payload;
    const serverReveal = await revealOnServer(row);
    row.serverReceipt = serverReveal;
    const meta = await resolve(p, row, q, false, 'revealed', body?.ms || 0, row.mode, false, { syncQueue: true });
    return { correct: false, resolved: true, revealed: true, authoritative: true,
      attemptId: serverReveal.attemptId, serverAcknowledgedAt: serverReveal.serverAcknowledgedAt,
      solution: serverReveal.solution, ...meta,
      ...certifiedPracticeMarks(serverReveal), syncQueued: true };
  },

  // A worked-solution question (answerType 'manual': his show-that, prove, explain, sketch and unkeyed "find" questions). Nothing marks it, so this is
  // NOT a reveal and NOT a resolution: no attempt, no rating, no review, no XP, no streak, no mastery, no mark, no sync event. The server sends his
  // steps and his criteria (and a note on the student's own lines); the row is closed so it is not resumed, and that is all.
  'POST /practice/:id/solution': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    assertPracticeRow(row);
    if (row.payload?.answerType !== 'manual') throw Object.assign(new Error('This question is marked, not shown.'), { status: 409, code: 'PRACTICE_NOT_A_WORKED_SOLUTION' });
    if (row.workedReceipt) return row.workedReceipt;
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409 });
    if (row.discardedAt) throw Object.assign(new Error('Question was skipped'), { status: 409, code: 'QUESTION_DISCARDED' });
    await requireServerIssue(row);
    const lines = Array.isArray(body?.lines) ? body.lines.filter(l => typeof l === 'string').map(l => l.trim().slice(0, 400)).filter(Boolean).slice(0, 40) : [];
    const receipt = await viaServer(() => cloud.workedSolutionPractice(row.serverQuestionId, lines));
    if (receipt?.authoritative !== true || receipt.worked !== true || receipt.resolved !== true || receipt.questionId !== row.serverQuestionId
        || !Array.isArray(receipt.solution?.steps) || !Array.isArray(receipt.solution?.criteria) || !Number.isFinite(receipt.serverAcknowledgedAt)) {
      throw Object.assign(new Error('The server did not acknowledge the solution.'), { status: 503, code: 'REVEAL_ACK_MISSING' });
    }
    const out = { authoritative: true, worked: true, resolved: true, questionId: row.serverQuestionId, serverAcknowledgedAt: receipt.serverAcknowledgedAt,
      solution: { steps: receipt.solution.steps.map(s => ({ h: String(s.h), d: String(s.d) })),
        criteria: receipt.solution.criteria.map(c => ({ marks: Number(c.marks), point: String(c.point) })), marksAvailable: Number(receipt.solution.marksAvailable) || 0 },
      ...(receipt.workNote && Number.isInteger(receipt.workNote.lines) && Number.isInteger(receipt.workNote.verified)
        ? { workNote: { lines: receipt.workNote.lines, verified: receipt.workNote.verified, ...(Number.isInteger(receipt.workNote.lookAgain) ? { lookAgain: receipt.workNote.lookAgain } : {}) } } : {}) };
    row.answered = true;
    row.workedReceipt = out;
    row.workedAt = Date.now();
    await put('questions', row);
    return out;
  },

  // ---- reviews ----
  'GET /reviews': async () => {
    const p = await requireProfile();
    const now = Date.now();
    const rows = (await byIndex('reviews', 'pid', p.id)).sort((a, b) => a.dueAt - b.dueAt);
    // `recall` is the model's estimate of how much of this is still there right
    // now, which is the thing a student can act on — an interval is only the
    // bookkeeping behind it.
    const decorate = r => {
      const st = migrateReview(r, now);
      // An Indian profile's rows are named through the Indian spine — the
      // chapter, or the generator a row written before chapter keying carries —
      // and never through the NSW table.
      const named = p.course === 'in' ? indiaNameOf(r.subtopic, { grade: p.year }) : null;
      const sub = p.course === 'in' ? null : SUBTOPIC_BY_ID[r.subtopic];
      return {
        subtopic: r.subtopic, due_at: r.dueAt, interval_days: r.intervalDays,
        recall: Math.round(100 * retrievability(Math.max(0, (now - st.lastAt) / DAY), st.stability)),
        stability_days: Math.round(st.stability * 10) / 10, lapses: st.lapses, reps: st.reps,
        name: named ? named.name : (p.course === 'in' ? r.subtopic : sub?.name),
        year: named ? named.year : (p.course === 'in' ? null : sub?.year),
        strand: named ? named.strand : (p.course === 'in' ? null : sub?.strand)
      };
    };
    return {
      due: rows.filter(r => r.dueAt <= now).map(decorate),
      upcoming: rows.filter(r => r.dueAt > now && r.dueAt < now + 7 * DAY).map(decorate),
      // The per-dot-point queue is derived by the server from this account's
      // server-marked attempts (GET /v1/practice/review-queue). Signed out or
      // offline there is none: null, never a locally invented schedule.
      dotpoints: await serverReviewQueue(p)
    };
  },

  // ---- the error notebook ----
  // The server files a wrong resolution only under a misconception its
  // deterministic engine diagnosed; this device names what it is sent.
  'GET /notebook': async () => {
    const p = await requireProfile();
    if (!(await profileCloudAccountId(p.id).catch(() => null))) return { entries: [], available: false, reason: 'sign-in' };
    let out;
    try { out = await cloud.practiceNotebook(); } catch { return { entries: [], available: false, reason: 'offline' }; }
    const entries = (Array.isArray(out?.entries) ? out.entries : []).map(g => ({
      key: String(g.key || ''),
      misconception: { id: misconceptionById(g.misconception?.id)?.id || null, nameKey: misconceptionById(g.misconception?.id)?.name || null,
        label: typeof g.misconception?.label === 'string' ? g.misconception.label : null },
      count: Number(g.count) || 0, lastAt: Number(g.lastAt) || 0,
      chapterNames: [...new Set((g.subtopics || []).map(s => namedDotpoint(p, s, null).chapterName))],
      items: (g.items || []).map(item => ({
        id: item.id, prompt: typeof item.prompt === 'string' ? item.prompt : null, difficulty: Number(item.difficulty) || 2,
        answeredAt: Number(item.answeredAt) || 0, canTwin: item.canTwin === true,
        dotpointText: namedDotpoint(p, item.subtopic, item.dotpoint).text
      }))
    }));
    // The mistake notebook (engine/mistakeNotebook.js on the server): every
    // wrong resolution with its first broken line, fixed and due states. This
    // device only names chapters and dot points; it decides nothing.
    const book = out?.notebook && typeof out.notebook === 'object' ? out.notebook : null;
    const notebook = book ? { ...book, groups: (Array.isArray(book.groups) ? book.groups : []).map(g => ({
      ...g, chapterName: namedDotpoint(p, g.subtopic, null).chapterName,
      misconception: g.misconception ? { ...g.misconception, nameKey: misconceptionById(g.misconception.id)?.name || null } : null,
      items: (Array.isArray(g.items) ? g.items : []).map(item => ({ ...item, dotpointText: namedDotpoint(p, item.subtopic, item.dotpoint).text }))
    })) } : null;
    return { entries, notebook, available: true };
  },

  // A twin is drawn and issued by the server; this device keeps the row it
  // will be answered on, exactly like a History repeat.
  'POST /notebook/:id/twin': async (body, params) => {
    const p = await requireProfile();
    const linked = await profileCloudAccountId(p.id).catch(() => null);
    if (!linked) throw checkUnavailable('sign-in');
    // A twin counts toward the free day and JEE Advanced stays Premium (D19):
    // the server's refusal is explained by the one paywall, like a repeat's.
    const out = await viaServer(() => cloud.notebookTwin(params.id)).catch(cause => { throw serverGateRefusal(cause) || cause; });
    const q = out?.question;
    if (!q?.id || String(out?.accountId || '') !== linked) throw checkUnavailable('unavailable');
    const named = p.course === 'in' ? indiaNameOf(q.subtopic, { grade: p.year }) : null;
    // An Indian twin keeps its chapter, so its evidence lands where the slip was.
    const newRow = { id: uuid(), serverQuestionId: q.id, pid: p.id, subtopic: named?.id || q.subtopic, difficulty: q.difficulty, payload: q,
      ...(named ? { india: { chapterId: named.id, track: p.indiaTrack || 'cbse', dotpointIndex: null } } : {}),
      generator: q.subtopic, mode: 'review', examId: null, taskId: null, answered: 0, tries: out.triesLeft === 1 ? 1 : 0, hintsUsed: 0, createdAt: Date.now() };
    await put('questions', newRow);
    return { question: sanitize(q, newRow), twin: { sameDotpoint: out.twin?.sameDotpoint === true } };
  },

  // ---- exams ----
  // A practice paper is issued and marked by the server (server/platform/
  // exams.js; owner decision 2026-10-10). The device decides WHAT the paper
  // covers — the year, the spread of subtopics and difficulty, the structured
  // question — and sends that spec; the server chooses the questions and holds
  // their answers until it has marked the paper. Nothing here marks an answer.
  'POST /exams': async (body) => {
    const p = await requireProfile();
    // An NSW HSC-style paper (plan G4): named by its blueprint, composed and
    // marked by the server. Stored like any other server paper below.
    if (body?.nsw !== undefined) {
      if (!nswExamsFor(p)) throw Object.assign(new Error('These papers are not available here.'), { status: 404, code: 'EXAM_KIND_UNAVAILABLE' });
      const issued = await issueServerExam(p.id, nswExamSpec(body.nsw), `nsw:${body.nsw}`);
      return storeServerPaper(p, issued, { year: 12, pathway: null, title: issued.title, readingMin: issued.readingMin, nsw: issued.nsw });
    }
    // A generated paper (both editions): the request goes to the server, which
    // assembles it from the edition's approved banks and keeps its seed.
    if (body?.generated !== undefined) {
      const g = body.generated;
      const signature = `generated:${g.year}:${g.marks ?? `m${g.minutes}`}:${g.mix}:${g.weak ? 'w' : ''}:${(g.topics || []).join(',')}`;
      const issued = await issueServerExam(p.id, { kind: 'generated', generated: g }, signature);
      return storeServerPaper(p, issued, { year: g.year, pathway: g.pathway ?? null, title: issued.title, generated: true });
    }
    const length = [10, 15, 20].includes(Number(body?.length)) ? Number(body.length) : 10;
    const minutes = Math.round(Math.min(90, Math.max(10, Number(body?.minutes) || (length * 3))));
    const year = Math.min(12, Math.max(7, Math.round(Number(body?.year) || p.year)));
    const examPw = year >= 11 ? (cleanPathway(p.pathway, year) || 'advanced') : null;
    const subtopics = examPw ? offeredScope(scopeForYear(year, examPw)).own : subtopicsForYear(year);
    const diffs = [];
    for (let i = 0; i < length; i++) { const t = i / length; diffs.push(t < 0.2 ? 1 : t < 0.6 ? 2 : t < 0.9 ? 3 : 4); }
    // A paper weighted by the HSC 2027 priorities (Prithagoras, Year 12 only):
    // the same practice paper — Pri's own questions from the issued banks, the
    // same ladder, checked by the server — whose subtopics are drawn in
    // proportion to the priorities' expected marks share instead of the
    // syllabus weights. It predicts nothing; its title says how it was weighted.
    const hsc = body?.hscPriorities;
    let hscWeights = null;
    if (hsc !== undefined) {
      const { hscCoursesFor, hscPaperWeights } = await loadHscPractice();
      if (year !== 12 || !hscCoursesFor({ ...p, course: p.course || 'nsw', year, pathway: examPw }).includes(hsc)) {
        throw Object.assign(new Error('A paper weighted by the HSC priorities is for Year 12 Advanced or Extension 1 only.'), { status: 400, code: 'EXAM_KIND_UNAVAILABLE' });
      }
      hscWeights = hscPaperWeights(hsc, subtopics.map(s => s.id));
      if (Object.keys(hscWeights).length < 2) throw Object.assign(new Error('Not enough Pri practice behind the priorities for this paper yet.'), { status: 409, code: 'EXAM_BLUEPRINT_NOT_RELEASED' });
    }
    const bag = [];
    if (hscWeights) {
      for (const [id, w] of Object.entries(hscWeights)) for (let i = 0; i < Math.max(1, Math.round(w * 40)); i++) bag.push(id);
    } else {
      for (const s of subtopics) for (let i = 0; i < Math.max(1, Math.round(s.weight / 3)); i++) bag.push(s.id);
    }
    const slots = [];
    let lastPick = null;
    for (let i = 0; i < length; i++) {
      let pick = bag[Math.floor(Math.random() * bag.length)];
      let guard = 20;
      while (pick === lastPick && guard--) pick = bag[Math.floor(Math.random() * bag.length)];
      lastPick = pick;
      slots.push({ generator: pick, difficulty: diffs[i] });
    }
    // Section II: one structured multipart question, HSC-style
    const { multipartForYear } = await loadMultipart();
    const mpIds = multipartForYear(year, examPw || 'advanced');
    if (mpIds.length) slots.push({ multipart: mpIds[Math.floor(Math.random() * mpIds.length)] });
    const count = (await byIndex('exams', 'pid', p.id)).length;
    const pwLabel = examPw && examPw !== 'advanced' ? ` ${PATHWAYS[examPw].short}` : '';
    const title = `Year ${year}${pwLabel} Practice Paper ${count + 1}${hscWeights ? ` · weighted by HSC 2027 priorities (${hsc === 'extension1' ? 'Extension 1' : 'Advanced'})` : ''}`;
    const issued = await issueServerExam(p.id, {
      kind: 'practice-paper', paper: { year, minutes, ...(examPw ? { pathway: examPw } : {}) }, slots
    }, `practice-paper:${year}:${examPw || ''}:${length}:${minutes}${hscWeights ? `:hsc-${hsc}` : ''}`);
    return storeServerPaper(p, issued, { year, pathway: examPw, title });
  },
  'GET /exams': async () => {
    const p = await requireProfile();
    const rows = (await byIndex('exams', 'pid', p.id)).sort((a, b) => b.createdAt - a.createdAt);
    return { exams: rows.map(e => ({
      id: e.id, title: e.title, year: e.year, duration_min: e.durationMin, created_at: e.createdAt, finished_at: e.finishedAt,
      deadline_at: Number.isFinite(e.deadlineAt) ? e.deadlineAt : null, score: e.score, total: e.total,
      // Who marked a finished paper, and whether one is still waiting to be.
      marked_by: markedByOf(e), pending: !!e.pendingFinish,
      // Marks not yet decided: handwriting saved at the close and not read.
      pending_marks: e.finishedAt ? pendingSummary(e.detail).marks : 0,
      provisional: !!e.finishedAt && (e.provisional === true || pendingSummary(e.detail).any)
    })) };
  },
  'GET /exams/:id': async (body, params) => {
    const p = await requireProfile();
    // An open server paper is brought up to date with the server first: a
    // queued finish is sent, a result from another device is adopted, a newer
    // snapshot replaces the local one. Unreachable: the local state stands.
    const held = await get('exams', params.id);
    if (held && held.pid === p.id && isServerPaper(held) && held.server.remote && held.finishedAt) {
      // A paper the server marked on another device reached this one as a
      // result only: read its public questions and stored result back from
      // the account so it opens in review. Nothing is marked or recorded here.
      await withMutationLock(`exam:${params.id}`, async () => {
        const fresh = await get('exams', params.id);
        const remote = await fetchRemotePaper(fresh);
        if (!remote) return;
        const ids = [];
        for (const sq of remote.paper.questions) { const row = paperRowOf(p.id, fresh.id, sq, fresh.createdAt); await put('questions', row); ids.push(row.id); }
        const kept = fresh.finishedAt;
        Object.assign(fresh, { questionIds: ids, durationMin: remote.paper.durationMin, paperVersion: remote.paper.paperVersion, server: { ...fresh.server, questionIds: ids.slice(), remote: false } });
        await adoptPaperResult(p, fresh, remote.result, { record: false });
        if (kept) { fresh.finishedAt = kept; await put('exams', fresh); }
      });
    } else if (held && held.pid === p.id && isServerPaper(held) && (!held.finishedAt || held.server.restored)) {
      await withMutationLock(`exam:${params.id}`, async () => {
        const fresh = await get('exams', params.id);
        if (!fresh || (fresh.finishedAt && !fresh.server?.restored)) return;
        const out = await reconcileWithServer(fresh, { rebuildRow: (sq, localId) => paperRowOf(p.id, fresh.id, sq, fresh.createdAt, localId) });
        if (out.result && !fresh.finishedAt) await adoptPaperResult(p, fresh, out.result);
        else if (out.changed) await put('exams', fresh);
      });
    } else if (held && held.pid === p.id && isServerPaper(held) && held.finishedAt && held.server.handwriting) {
      // Handwriting that was not read when the paper closed is still pending:
      // its frozen page is presented again (the server bounds how often).
      await withMutationLock(`exam:${params.id}`, async () => {
        const fresh = await get('exams', params.id);
        if (fresh && await recoverHandwriting(fresh)) await put('exams', fresh);
      });
    }
    const exam = await examFor(p.id, params.id);
    if (!exam) throw Object.assign(new Error('Exam not found'), { status: 404 });
    return { exam };
  },
  'GET /exams/:id/paper': async (body, params) => {
    const p = await requireProfile();
    const e = await get('exams', params.id);
    if (!e || e.pid !== p.id) throw Object.assign(new Error('Exam not found'), { status: 404 });
    // A paper still being sat prints as a question paper only: answers, worked
    // steps and marking criteria join it once the paper is submitted (#230).
    const finished = !!e.finishedAt;
    const marked = new Map((e.detail || []).map(d => [String(d.id), d]));
    const questions = [];
    for (const qid of e.questionIds) {
      const row = await get('questions', qid);
      // An exam lists question ids; the rows they name can be missing — a
      // restore whose questions store was truncated, or a half-finished delete.
      // examFor() has always skipped those, and the printable paper does too:
      // one lost question must not take the paper it was on with it.
      if (!row?.payload) continue;
      const q = row.payload;
      // A server-issued paper prints its solutions from the server's result —
      // the only place they exist on this device.
      const d = row.examServer ? marked.get(String(qid)) : null;
      if (q.multipart) {
        questions.push({
          multipart: true, stem: q.stem, title: q.title, figure: safeFigure(q.figure),
          subtopicName: q.title, difficulty: q.difficulty,
          parts: partsOf(q).map(pt => {
            const dp = (d?.parts || []).find(x => String(x.key) === String(pt.key));
            return {
              key: pt.key, prompt: pt.prompt, marks: pt.marks, answerType: pt.answerType, mcqOptions: pt.mcqOptions,
              ...(finished ? (row.examServer ? { answerText: dp?.answerText ?? '', steps: dp?.steps || [] } : {
                answerText: displayAnswer({ answerType: pt.answerType, answer: pt.answer, mcqOptions: pt.mcqOptions, answerPrefix: pt.answerPrefix, answerSuffix: pt.answerSuffix }),
                steps: pt.steps
              }) : {})
            };
          }),
          criteria: finished ? partsOf(q).map(pt => ({ mark: pt.marks, text: `Part (${pt.key})` })) : undefined
        });
        continue;
      }
      if (row.examServer) {
        questions.push({
          prompt: q.prompt, difficulty: q.difficulty, subtopicName: SUBTOPIC_BY_ID[q.subtopic]?.name,
          answerType: q.answerType, mcqOptions: q.mcqOptions, figure: safeFigure(q.figure),
          marks: Number(row.examMarking?.correct) || 1,
          ...(finished && d?.solution ? { answerText: d.solution.answerText ?? '', steps: d.solution.steps || [], criteria: d.solution.criteria || [] } : {})
        });
        continue;
      }
      const criteria = criteriaFor(q);
      questions.push({
        prompt: q.prompt, difficulty: q.difficulty, subtopicName: SUBTOPIC_BY_ID[q.subtopic]?.name,
        answerType: q.answerType, mcqOptions: q.mcqOptions, figure: safeFigure(q.figure),
        marks: criteria.reduce((n, c) => n + Number(c.mark || 1), 0),
        ...(finished ? { answerText: displayAnswer(q), steps: q.steps, criteria } : {})
      });
    }
    return { title: e.title, year: e.year, durationMin: e.durationMin, course: courseLabel(p.course || 'nsw', e.year, e.pathway), questions, solutionsAvailable: finished, markedBy: markedByOf(e) };
  },
  'POST /exams/:id/responses': async (body, params) => {
    const p = await requireProfile();
    const e = await get('exams', params.id);
    if (!e || e.pid !== p.id) throw Object.assign(new Error('Exam not found'), { status: 404 });
    if (e.pendingFinish) throw Object.assign(new Error('This paper has been submitted and is waiting to be marked. It can no longer change.'), { status: 409, code: 'EXAM_SUBMITTED_PENDING' });
    const saved = saveExamResponses(e, body || {});
    await put('exams', e);
    // Saved on the device; the server's copy follows a moment later and is
    // retried until it lands. It never delays or fails this save.
    if (isServerPaper(e)) scheduleCheckpoint(e.id, body?.urgent === true ? 0 : undefined);
    // A frozen page of handwriting is "saved" only once it has been read back.
    return { saved: true, ...saved, pagesSaved: await confirmExamPagesSaved(e.id, e.responses?.pages) };
  },
  // "Retry checking" for one answer whose handwriting was saved at the close
  // and is not marked: the frozen picture, no edits, the server's limits.
  'POST /exams/:id/handwriting': async (body, params) => {
    const p = await requireProfile();
    return withMutationLock(`exam:${params.id}`, async () => {
      const e = await get('exams', params.id);
      if (!e || e.pid !== p.id) throw Object.assign(new Error('Exam not found'), { status: 404 });
      try { return await retryHandwriting(e, String(body?.key || '')); }
      finally { await put('exams', e); }
    });
  },
  'POST /exams/:id/submit': async (body, params) => {
    const p = await requireProfile();
    const e = await get('exams', params.id);
    if (!e || e.pid !== p.id) throw Object.assign(new Error('Exam not found'), { status: 404 });
    if (isReplayOf(e, body || {})) {
      return { score: e.score, total: e.total, pct: Math.round(100 * e.score / Math.max(1, e.total)), detail: e.detail, newBadges: [], replayed: true, markedBy: markedByOf(e) };
    }
    if (e.finishedAt) throw Object.assign(new Error('Exam already submitted'), { status: 409 });
    // A paper an earlier version of the app composed holds its answers on the
    // device. Marking is the server's alone now, and the server never issued it.
    if (!isServerPaper(e)) {
      throw Object.assign(new Error('This paper was started in an earlier version of the app, so it cannot be marked. Start a new paper to be marked.'), { status: 409, code: 'EXAM_NOT_SERVER_ISSUED' });
    }
    const out = await finishOnServer(e, body || {}, Date.now());
    if (out.pending) {
      // Queued: frozen on the device, unmarked, and no score exists yet.
      await put('exams', e);
      return { ...out.pending, score: null, total: e.total, detail: null, newBadges: [] };
    }
    const newBadges = await adoptPaperResult(p, e, out.result);
    return { score: e.score, total: e.total, pct: Math.round(100 * e.score / Math.max(1, e.total)), detail: e.detail, newBadges, markedBy: 'server', final: { submittedAt: e.final.submittedAt, finalisedBy: e.final.finalisedBy, late: e.final.late, paperVersion: e.final.paperVersion } };
  },

  // ---- rush ----
  'POST /rush/start': async () => {
    const p = await requireProfile();
    await requireCheckableSession(p.id);
    // Rapid Fire drew from the NSW scope for every profile, so an Indian
    // Class 10 student playing it was answering MA5 subtopics. The India spine
    // already knows this student's chapters; there is no reason a game mode
    // should be the one surface that forgets which country they are in.
    const pool = await practicePoolFor(p);
    const questions = [];
    // The run these questions belong to: its score is counted from them.
    const runId = uuid();
    for (let guard = 0; questions.length < 20 && guard < 120; guard++) {
      const entry = pool.entries[Math.floor(Math.random() * pool.entries.length)];
      const target = practiceTargetFrom(pool, entry, Math.random() < 0.7 ? 1 : 2);
      if (!target) continue;
      const { row, payload } = await createQuestion(p.id, target.subtopic, target.difficulty, 'rush');
      await put('questions', { ...(await get('questions', row.id)), runId });
      questions.push(sanitize(payload, row));
    }
    return { questions, seconds: 90 };
  },
  'POST /rush/answer': async (body) => {
    const p = await requireProfile();
    const row = await get('questions', body.id);
    if (!row || row.pid !== p.id || row.mode !== 'rush' && row.mode !== 'match') throw Object.assign(new Error('Question not found'), { status: 404 });
    if (row.answered) throw Object.assign(new Error('Already answered'), { status: 409 });
    // One answer, marked by the server like any other question. The key is
    // fixed to the row, so a retry after a lost reply returns the same receipt.
    await requireServerIssue(row);
    const q = row.payload;
    const answer = String(body.answer ?? '');
    const submissionId = `fast-${row.id}`;
    let receipt = await gradeOnServer(row, { answer, viaInk: false }, submissionId, submissionDigest(answer, undefined));
    // An unreadable answer is not an attempt in practice; in a timed game it
    // ends the question, which the server records as shown-the-answer.
    if (receipt.resolved !== true) receipt = await revealOnServer(row);
    row.serverReceipt = receipt;
    row.pendingGrade = null;
    const correct = receipt.correct === true;
    // Attempt and cloud queue entry in one transaction (§22): an app killed
    // mid-Rush can no longer leave an attempt the cloud never hears about.
    await resolve(p, row, q, correct, answer, 0, row.mode, false, { syncQueue: true });
    return { correct, answerText: receipt.solution?.answerText ?? '', authoritative: true, attemptId: receipt.attemptId, ...certifiedPracticeMarks(receipt), syncQueued: true };
  },
  'POST /rush/finish': async (body) => {
    const p = await requireProfile();
    // The score is what the server marked in this run, not what the page
    // says: a body that claims more is ignored (review 5, M2-2).
    const run = await serverMarkedRun(p.id, 'rush');
    const score = Math.min(RUSH_MAX_SCORE, run.correct);
    const now = Date.now();
    await add('rushRuns', {
      pid: p.id, score, correct: score, total: Math.max(score, run.answered),
      bestCombo: safeInt(body?.bestCombo, 0, score, 0), createdAt: now, ...(run.runId ? { runId: run.runId } : {})
    });
    const runs = await byIndex('rushRuns', 'pid', p.id);
    const best = Math.max(...runs.map(r => r.score));
    const newBadges = await checkBadges(p.id, { type: 'rush', score }, now, timezoneOf(p));
    return { score, best, newBadges };
  },

  // ---- match mode ----
  'POST /match/start': async (body) => {
    const p = await requireProfile();
    await requireCheckableSession(p.id);
    const rivals = {
      rookie: { name: 'Robo-Rookie', avatar: '🤖', secPerQ: 22, accuracy: 0.62 },
      pro: { name: 'Captain Cosine', avatar: '🦾', secPerQ: 14, accuracy: 0.78 },
      legend: { name: 'The Integrator', avatar: '👾', secPerQ: 9, accuracy: 0.9 }
    };
    const rival = rivals[body?.rival] || rivals.rookie;
    const strandPick = body?.strand; // 'Algebra' | 'Calculus' | 'Statistics & Probability' | undefined
    const pool = await practicePoolFor(p);
    let entries = pool.entries;
    if (strandPick) {
      const filtered = entries.filter(s => strandPick === 'Calculus' ? s.strand === 'Calculus' : s.strand === strandPick);
      if (filtered.length) entries = filtered;
    }
    const questions = [];
    const runId = uuid();
    for (let guard = 0; questions.length < 10 && guard < 60; guard++) {
      const entry = entries[Math.floor(Math.random() * entries.length)];
      const target = practiceTargetFrom(pool, entry, Math.random() < 0.6 ? 1 : 2);
      if (!target) continue;
      const { row, payload } = await createQuestion(p.id, target.subtopic, target.difficulty, 'match');
      await put('questions', { ...(await get('questions', row.id)), runId });
      questions.push(sanitize(payload, row));
    }
    return { questions, rival, total: 10 };
  },
  'POST /match/finish': async (body) => {
    const p = await requireProfile();
    const now = Date.now();
    // The player's score is what the server marked in this match. The rival is
    // a bot that runs on the device, so its score is the page's word, bounded;
    // a win needs at least one marked correct answer and a score no lower than
    // the rival's, whatever the body claims.
    const run = await serverMarkedRun(p.id, 'match');
    const playerScore = Math.min(MATCH_QUESTIONS, run.correct);
    const rivalScore = safeInt(body?.rivalScore, 0, MATCH_QUESTIONS, 0);
    const won = body?.won === true && playerScore >= 1 && playerScore >= rivalScore;
    await add('matchRuns', {
      pid: p.id, won, playerScore, rivalScore, rival: safeLabel(body?.rival, 40), ms: safeInt(body?.ms, 0, 1e9, 0),
      createdAt: now, ...(run.runId ? { runId: run.runId } : {})
    });
    const runs = await byIndex('matchRuns', 'pid', p.id);
    const newBadges = await checkBadges(p.id, { type: 'match', won }, now, timezoneOf(p));
    return { won, wins: runs.filter(r => r.won).length, played: runs.length, newBadges };
  },
  'GET /match/history': async () => {
    const p = await requireProfile();
    const runs = (await byIndex('matchRuns', 'pid', p.id)).sort((a, b) => b.createdAt - a.createdAt);
    return {
      played: runs.length, wins: runs.filter(r => r.won).length,
      recent: runs.slice(0, 8).map(r => ({ won: r.won, playerScore: r.playerScore, rivalScore: r.rivalScore, rival: r.rival, at: r.createdAt }))
    };
  },

  // ---- stats / badges / report ----
  'GET /stats': async () => {
    const p = await requireProfile();
    const now = Date.now();
    const pid = p.id;
    const ratings = await ratingsFor(pid);
    if (p.course === 'in') return indiaStats(p, ratings, now);
    const pred = predictMark(ratings, p.year, now, pathwayOf(p));
    const misconceptions = namedWeaknesses(ratings, now);
    const notes = Object.fromEntries(misconceptions.map(m => [m.subtopic, `keeps repeating: ${m.label}`]));
    const prio = priorities(ratings, p.year, now, 5, pathwayOf(p), notes);
    const days = await activityFor(pid);
    let lastPred = null;
    const trajectory = days.map(d => { if (d.predicted != null) lastPred = d.predicted; return { date: d.date, predicted: lastPred }; }).filter(d => d.predicted != null);
    const { own, revision } = offeredScope(scopeForYear(p.year, pathwayOf(p)));
    const strandAgg = {};
    for (const s of [...own, ...revision]) {
      const st = ratings[s.id];
      const m = st ? masteryOf(st.rating, st.attempts, st.last_at, now) : 0;
      strandAgg[s.strand] = strandAgg[s.strand] || { sum: 0, n: 0 };
      strandAgg[s.strand].sum += m; strandAgg[s.strand].n++;
    }
    const strands = Object.entries(strandAgg).map(([name, v]) => ({ name, mastery: Math.round(100 * v.sum / v.n) }));
    const attempts = await attemptsInOrder(pid);
    const totals = statsTotals(attempts);
    const byDiff = [1, 2, 3, 4].map(d => {
      // An accuracy by difficulty: a repeat is in neither side of it.
      const rows = attempts.filter(a => a.difficulty === d && !isRepeatAttempt(a));
      return { difficulty: d, n: rows.length, c: rows.filter(isCreditedCorrect).length };
    }).filter(r => r.n);
    const rushRuns = await byIndex('rushRuns', 'pid', pid);
    const bestRush = rushRuns.length ? Math.max(...rushRuns.map(r => r.score)) : 0;
    const matchRuns = await byIndex('matchRuns', 'pid', pid);
    const exams = await byIndex('exams', 'pid', pid);
    const inkCount = attempts.filter(a => a.viaInk).length;
    const recent = attempts.slice(-15).reverse().map(a => ({ subtopic: a.subtopic, difficulty: a.difficulty, correct: a.correct, created_at: a.createdAt, mode: a.mode, name: SUBTOPIC_BY_ID[a.subtopic]?.name || translate('msg.custom') }));
    return {
      // Lists a student reads show a topic once (engine/curriculum.js); the engine's own rows above are untouched.
      predicted: pred, trajectory, priorities: groupBy(prio, r => entryIdOf(r.subtopic)), strands, misconceptions,
      activity: days.slice(-120), totals, byDiff, bestRush,
      matchWins: matchRuns.filter(r => r.won).length, matchPlayed: matchRuns.length,
      examCount: exams.filter(e => e.finishedAt).length, inkCount, recent,
      streak: await streakFor(pid, now, timezoneOf(p))
    };
  },
  // What the student's own record supports, in words and bands (engine/progressEvidence.js):
  // no mastery figure, percentage, predicted mark or band, for either edition.
  'GET /progress/evidence': async () => {
    const p = await requireProfile();
    // Attempts recorded under a `-forms` generator count under the topic's entry (engine/curriculum.js).
    return evidenceProgress((await attemptsInOrder(p.id)).map(a => ({ ...a, subtopic: entryIdOf(a.subtopic) })), { now: Date.now() });
  },
  // The syllabus board's inputs (progress/SyllabusBoard.jsx, engine/
  // syllabusBoard.js): each attempt with the dot points its question named —
  // Pri dot point ids for NSW, `${chapter}#${ordinal}` for India, none when the
  // question named none — and the finished papers with who marked them. Only
  // the fields the evidence reading uses leave this handler.
  'GET /progress/board': async () => {
    const p = await requireProfile();
    const india = p.course === 'in';
    const questions = new Map((await byIndex('questions', 'pid', p.id)).map(r => [r.id, r]));
    const dotpointsOf = row => {
      if (!row) return [];
      if (india) {
        const idx = row.india?.dotpointIndex;
        return row.india?.chapterId && Number.isInteger(idx) ? [`${row.india.chapterId}#${idx}`] : [];
      }
      const q = row.payload || {};
      if (typeof q.dotpoint === 'string' && q.dotpoint) return [q.dotpoint];
      return Array.isArray(q.dotpoints) ? q.dotpoints.filter(id => typeof id === 'string' && id) : [];
    };
    const attempts = (await attemptsInOrder(p.id)).map(a => ({
      createdAt: a.createdAt, subtopic: a.subtopic, generator: a.generator, correct: a.correct, support: a.support,
      hintsUsed: a.hintsUsed, tutorLevel: a.tutorLevel, revealed: a.revealed, mode: a.mode,
      ...(a.repeat === true ? { repeat: true } : {}),
      dotpoints: dotpointsOf(questions.get(a.questionId))
    }));
    // Marks by section, from the server's per-question result and the section each
    // question was sealed in; null unless every question has both.
    const sectionsOf = e => {
      const out = [];
      for (const d of Array.isArray(e.detail) ? e.detail : []) {
        const row = questions.get(String(d.id));
        const id = row?.examSection ?? row?.indiaExamSection;
        const marks = Number(d.marks), got = Number(d.awarded);
        if (id == null || !Number.isFinite(marks) || !Number.isFinite(got)) return null;
        let sec = out.find(x => x.id === String(id));
        if (!sec) { sec = { id: String(id), label: String(row.examSectionLabel ?? row.indiaExamSectionLabel ?? ''), marks: 0, awarded: 0 }; out.push(sec); }
        sec.marks += marks; sec.awarded += got;
      }
      return out.length ? out : null;
    };
    const papers = (await byIndex('exams', 'pid', p.id)).filter(e => e.finishedAt).map(e => ({
      id: e.id, title: e.title, finishedAt: e.finishedAt, score: e.score, total: e.total,
      durationMin: Number.isFinite(e.durationMin) ? e.durationMin : null, readingMin: Number.isFinite(e.readingMin) ? e.readingMin : null,
      sections: sectionsOf(e),
      deadlineAt: Number.isFinite(e.deadlineAt) ? e.deadlineAt : null, markedBy: markedByOf(e),
      pending: !!e.pendingFinish, provisional: e.provisional === true || pendingSummary(e.detail).any,
      full: e.nsw ? e.nsw.partial !== true : e.indiaExam ? e.indiaExam.fullPaper === true : false,
      // The NSW course a blueprint paper was set for (its key matches the board's), else null.
      course: e.nsw?.course || null
    }));
    if (!india) return { course: 'nsw', attempts, papers };
    const trackId = cleanIndiaTrack(p.indiaTrack, p.year);
    const chapters = indiaScope(trackId, p.year).map(ch => ({
      id: ch.id, name: ch.name, strand: ch.strand || null,
      dotpoints: (ch.dotpoints || []).map((text, ordinal) => ({ text, generated: (ch.covers || []).some(c => c.dp.includes(ordinal)) }))
    }));
    return { course: 'in', track: trackId, attempts, papers, chapters };
  },
  'GET /badges': async () => {
    const p = await requireProfile();
    const earned = await byIndex('badges', 'pid', p.id);
    const map = Object.fromEntries(earned.map(b => [b.badgeId, b.earnedAt]));
    return { badges: BADGES.map(b => ({ ...b, earnedAt: map[b.id] || null })), earnedCount: earned.length, total: BADGES.length };
  },
  'GET /report': async () => {
    const p = await requireProfile();
    const now = Date.now();
    const ratings = await ratingsFor(p.id);
    if (p.course === 'in') {
      // The India report is the India product's own evidence: chapter coverage,
      // attempts, accuracy and mastery. No predicted board/JEE score exists,
      // so none is reported — the same rule the student progress page keeps.
      const trackId = cleanIndiaTrack(p.indiaTrack, p.year);
      const rows = indiaChapterRows(trackId, p.year, ratings, now);
      const evidence = indiaEvidence(rows);
      const attempts = (await byIndex('attempts', 'pid', p.id)).sort((a, b) => a.createdAt - b.createdAt);
      const acts = await activityFor(p.id);
      const weaknesses = indiaWeaknesses(ratings, now);
      return {
        student: {
          name: p.name, year: p.year, course: courseLabel('in', p.year, null, trackId),
          country: 'in', track: trackId, trackName: indiaTrack(trackId, p.year).name
        },
        generatedAt: now, predicted: null, evidence, chapters: rows,
        misconceptions: weaknesses,
        strengths: [...rows].filter(r => r.attempts >= 3).sort((a, b) => b.mastery - a.mastery).slice(0, 3),
        focus: evidence.weakest,
        weekly: acts.slice(-28),
        totals: quotedTotals(attempts),
        streak: await streakFor(p.id, now, timezoneOf(p)),
        activeDays: activeDaysIn(acts, now, 28, timezoneOf(p)),
        flags: interventionFlags({
          attempts, lastActiveAt: attempts.length ? attempts[attempts.length - 1].createdAt : null,
          sinceMs: p.createdAt || null, overdueTasks: [], weaknesses, nowMs: now
        })
      };
    }
    const pred = predictMark(ratings, p.year, now, pathwayOf(p));
    const { own } = offeredScope(scopeForYear(p.year, pathwayOf(p)));
    const rows = mergeRows(own.map(s => {
      const st = ratings[s.id];
      const m = st ? Math.round(100 * masteryOf(st.rating, st.attempts, st.last_at, now)) : 0;
      return { id: s.id, name: s.name, strand: s.strand, mastery: m, attempts: st?.attempts || 0, correct: st?.correct || 0, band: st ? masteryBand(m / 100) : 'unseen' };
    }), masteryBand);
    const attempts = await byIndex('attempts', 'pid', p.id);
    const acts = await activityFor(p.id);
    return {
      student: { name: p.name, year: p.year, course: courseLabel(p.course || 'nsw', p.year, pathwayOf(p)) },
      generatedAt: now, predicted: pred, subtopics: rows,
      misconceptions: groupBy(namedWeaknesses(ratings, now, 6, { india: p.course === 'in', grade: p.year }), m => `${m.label}|${entryIdOf(m.subtopic)}`),
      strengths: [...rows].filter(r => r.attempts >= 3).sort((a, b) => b.mastery - a.mastery).slice(0, 3),
      focus: [...rows].sort((a, b) => a.mastery - b.mastery).slice(0, 3),
      weekly: acts.slice(-28),
      totals: quotedTotals(attempts),
      streak: await streakFor(p.id, now, timezoneOf(p))
    };
  },

  // ---- classes & tasks (teacher mode, local profiles) ----
  'GET /classes': async () => {
    const p = await requireProfile();
    const classes = (await all('classes')).filter(c => c.teacherPid === p.id);
    const profiles = await all('profiles');
    const out = [];
    const brief = x => ({
      id: x.id, name: x.name, year: x.year, avatar: x.avatar,
      course: x.course || 'nsw', indiaTrack: x.course === 'in' ? cleanIndiaTrack(x.indiaTrack, x.year) : null
    });
    for (const c of classes) {
      const students = profiles.filter(x => c.studentPids.includes(x.id)).map(brief);
      out.push({ ...c, students });
    }
    return { classes: out, allProfiles: profiles.filter(x => (x.role || 'student') === 'student').map(brief) };
  },
  'POST /classes': async (body) => {
    const p = await requireProfile();
    const c = { id: uuid(), name: String(body.name || translate('msg.myClass')).slice(0, 60), teacherPid: p.id, studentPids: [], createdAt: Date.now() };
    await put('classes', c);
    return { class: c };
  },
  'POST /classes/:id/students': async (body, params) => {
    const c = await requireClass(params.id);
    const idList = v => (Array.isArray(v) ? v : []).slice(0, 200).map(safeId).filter(Boolean);
    const joining = idList(body?.add);
    const leaving = new Set(idList(body?.remove));
    const known = new Set((await all('profiles')).map(x => x.id));
    const staying = (c.studentPids || []).filter(id => !leaving.has(id));
    c.studentPids = [...new Set([...staying, ...joining.filter(id => known.has(id))])];
    await put('classes', c);
    // Re-sealing the class alone leaves the homework hanging off it sealed to
    // the OLD roll, so a student enrolled mid-term cannot open a task that
    // already exists — their task list looks empty and starting one 404s. The
    // background repair only runs on the teacher's next password sign-in, which
    // is typically after they have handed the iPad over. Re-seal here, while the
    // teacher's key is in hand and the roll is what they just set.
    for (const t of await all('tasks')) {
      if (t.classId === c.id) await put('tasks', t);
    }
    return { class: c };
  },
  // Bulk roster: a pasted/CSV list of names. A name that matches a student
  // profile already on this device joins the class; any other name becomes a
  // new password-free student profile (India syllabus unless the row says
  // otherwise) and joins. The teacher stays signed in throughout.
  'POST /classes/:id/roster': async (body, params) => {
    const teacher = await requireProfile();
    const c = await requireClass(params.id);
    const rows = (Array.isArray(body?.rows) ? body.rows : []).slice(0, 200);
    const profiles = await all('profiles');
    const byName = new Map(profiles.filter(x => (x.role || 'student') === 'student').map(x => [String(x.name || '').trim().toLowerCase(), x]));
    const matched = [];
    const created = [];
    let skipped = 0;
    const now = Date.now();
    // India first: a row's own `course` wins, a row naming an India track is
    // India, and otherwise a new student follows the class it is joining — the
    // syllabus most of its current students use, or India when it is empty and
    // the teacher has not chosen an Australian syllabus for themselves.
    const current = profiles.filter(x => (c.studentPids || []).includes(x.id));
    const nswMajority = current.length > 0 && current.filter(x => (x.course || 'nsw') !== 'in').length > current.length / 2;
    const defaultCourse = teacher.course === 'in' ? 'in' : nswMajority ? 'nsw' : 'in';
    for (const raw of rows) {
      const name = safeLabel(raw && typeof raw === 'object' ? raw.name : raw, 40);
      if (!name) { skipped++; continue; }
      let prof = byName.get(name.toLowerCase());
      if (!prof) {
        const year = safeInt(raw?.year ?? raw?.class, 7, 12, safeInt(teacher.year, 7, 12, 9));
        const rowTrack = raw?.track ?? raw?.indiaTrack;
        const course = COURSES[raw?.course] ? raw.course : rowTrack ? 'in' : defaultCourse;
        prof = {
          id: uuid(), name, year, course, role: 'student',
          avatar: safeLabel(raw?.avatar, 4) || '🙂', theme: DEFAULT_THEME_PREF, dailyGoal: 10, xp: 0,
          pathway: course === 'nsw' ? (year >= 11 ? 'advanced' : null) : null,
          indiaTrack: course === 'in' ? cleanIndiaTrack(raw?.track ?? raw?.indiaTrack, year) : null,
          rosteredBy: teacher.id, createdAt: now, lastActiveAt: now
        };
        await put('profiles', prof);
        byName.set(name.toLowerCase(), prof);
        created.push({ id: prof.id, name: prof.name });
      } else if (!matched.some(m => m.id === prof.id) && !created.some(m => m.id === prof.id)) {
        matched.push({ id: prof.id, name: prof.name });
      }
    }
    const ids = [...matched, ...created].map(x => x.id);
    c.studentPids = [...new Set([...(c.studentPids || []), ...ids])];
    await put('classes', c);
    for (const t of await all('tasks')) {
      if (t.classId === c.id) await put('tasks', t);
    }
    return { class: c, matched: matched.length, created: created.length, skipped, students: ids };
  },
  'GET /classes/:id/analytics': async (body, params) => {
    const c = await requireClass(params.id);
    const now = Date.now();
    // Which class a task belongs to is inside the task's sealed body, so this
    // is a scan and a filter rather than an index lookup. The store holds the
    // tasks one teacher typed out by hand, and only the ones this profile can
    // open come back at all.
    const tasks = (await all('tasks')).filter(t => t.classId === params.id);
    const students = [];
    for (const pid of c.studentPids) {
      const prof = await get('profiles', pid);
      if (!prof) continue;
      students.push(await studentAnalyticsRow(prof, tasks, now));
    }
    // Progress files imported from other devices join the class analytics
    const imports = (await all('progressImports')).filter(r => r.classId === params.id);
    for (const imp of imports) students.push(importedAnalyticsRow(imp, now));
    const taskRows = [];
    for (const t of tasks) {
      const progress = [];
      for (const pid of c.studentPids) {
        const tp = await get('taskProgress', `${t.id}:${pid}`);
        const prof = await get('profiles', pid);
        progress.push({ pid, name: prof?.name || '?', done: tp?.done || 0, correct: tp?.correct || 0, finished: !!tp?.finishedAt });
      }
      // imported progress files may reference this task id from the pack's origin device
      for (const imp of imports) {
        const tp = (imp.data?.taskProgress || []).find(x => x.taskId === t.id);
        if (tp) progress.push({ pid: `import-${imp.id}`, name: `${imp.data?.student?.name || '?'} (file)`, done: tp.done, correct: tp.correct, finished: tp.finished });
      }
      taskRows.push({ ...t, overdue: !!t.dueAt && t.dueAt < now, progress });
    }
    const chapters = classChapterRows(students);
    const courses = new Set(students.map(s => s.course));
    const syllabus = courses.size === 0 ? null : courses.size > 1 ? 'mixed' : [...courses][0];
    const attention = students.filter(s => s.flags.length).map(s => ({ id: s.id, name: s.name, flags: s.flags }));
    return {
      class: c, generatedAt: now, syllabus, students, tasks: taskRows,
      chapters, weakestChapters: chapters.slice(0, 3), attention
    };
  },
  'GET /tasks': async () => {
    const p = await requireProfile();
    const classes = (await all('classes')).filter(c => c.studentPids.includes(p.id));
    const classIds = classes.map(c => c.id);
    const allTasks = await all('tasks');
    const mine = allTasks.filter(t => classIds.includes(t.classId) || t.ownerPid === p.id);
    const out = [];
    for (const t of mine) {
      const tp = await get('taskProgress', `${t.id}:${p.id}`);
      out.push({ ...t, className: classes.find(c => c.id === t.classId)?.name, done: tp?.done || 0, correctCount: tp?.correct || 0, finished: !!tp?.finishedAt });
    }
    return { tasks: out.sort((a, b) => (a.finished - b.finished) || (a.dueAt || 9e15) - (b.dueAt || 9e15)) };
  },
  'POST /tasks': async (body) => {
    const p = await requireProfile();
    const targets = indiaTargetsFrom(body.targets, body.subtopics, body.track, body.difficulty);
    const t = {
      id: uuid(), classId: body.classId || null, ownerPid: p.id,
      title: String(body.title || translate('msg.practiceTask')).slice(0, 80),
      mode: body.customIds?.length ? 'custom' : targets.length ? 'india' : 'subtopics',
      subtopics: (Array.isArray(body.subtopics) ? body.subtopics : []).filter(s => SUBTOPIC_BY_ID[s]),
      targets,
      customIds: body.customIds || [],
      count: Math.min(40, Math.max(1, Number(body.count) || 10)),
      dueAt: body.dueAt ? Number(body.dueAt) : null,
      createdAt: Date.now()
    };
    if (!t.subtopics.length && !t.targets.length && !t.customIds.length) throw Object.assign(new Error('Pick at least one topic or custom question'), { status: 400 });
    await put('tasks', t);
    return { task: t };
  },
  'POST /tasks/:id/delete': async (body, params) => {
    await requireTask(params.id);
    await del('tasks', params.id);
    return { ok: true };
  },

  // ---- history: every answered question, revisitable ----
  'POST /history/list': async (body) => {
    const p = await requireProfile();
    const { filter = 'all', page = 0, pageSize = 20, subtopic = null, sort = 'newest' } = body || {};
    if (!Object.hasOwn(HISTORY_FILTERS, filter)) throw Object.assign(new Error('Unknown history filter'), { status: 400 });
    if (!Object.hasOwn(HISTORY_SORTS, sort)) throw Object.assign(new Error('sort must be newest, oldest or marks'), { status: 400 });
    const allRows = await byIndex('questions', 'pid', p.id);
    // A worked-solution question that was shown is not a question answered: it has no correctness, so History does not list it.
    const rows = allRows.filter(r => r.answered && !isWorkedRow(r));
    // Historic exam questions can name NSW generators no longer issued as
    // markable Practice. Do not advertise an impossible Retry action; a
    // server-issued question can still be replayed by its source id.
    const nswHistory = practiceCurriculumOf(p) === 'nsw';
    const canRetryFromBank = r => !nswHistory || !!nswOfferedCell({
      generator: r.generator || r.subtopic, difficulty: r.difficulty
    });
    const attempts = await attemptsInOrder(p.id);
    const attemptByQ = {};
    for (const a of attempts) attemptByQ[a.questionId] = a;   // latest wins (answer order)
    const marks = await byIndex('bookmarks', 'pid', p.id);
    const marked = new Set(marks.map(b => b.key.split(':').slice(1).join(':')));
    const inkRows = await byIndex('inks', 'pid', p.id);
    const inkById = Object.fromEntries(inkRows.map(r => [r.id, r]));
    const needsLook = needsAnotherLookIds(allRows.filter(r => !isWorkedRow(r)).map(r => ({
      id: r.id, answered: !!r.answered, retryOf: r.retryOf, repeatOf: r.repeatOf,
      correct: attemptByQ[r.id] ? !!attemptByQ[r.id].correct : null, marks: certifiedMarksOfRow(r)
    })));

    let list = rows.map(r => {
      const q = r.payload;
      const a = attemptByQ[r.id];
      const ink = inkById[r.id];
      // An India row is filed under its NCERT chapter, not the generator that
      // happened to draw it: a student practising Coordinate Geometry from a
      // reused NSW bank must still see "Coordinate Geometry" in History, and
      // the row must carry the chapter id the practice route understands.
      const inChapter = r.india ? indiaChapter(r.india.chapterId) : null;
      return {
        id: r.id, subtopic: inChapter ? inChapter.id : entryIdOf(r.subtopic),
        subtopicName: q.multipart ? q.title : (inChapter?.name || (q.custom ? q.customName || translate('msg.custom') : (SUBTOPIC_BY_ID[r.subtopic]?.name || r.subtopic))),
        year: inChapter ? indiaChapterGrade(inChapter) : undefined,
        dotpointText: inChapter && Number.isInteger(r.india?.dotpointIndex) ? inChapter.dotpoints[r.india.dotpointIndex] : undefined,
        multipart: !!q.multipart,
        prompt: q.multipart ? q.stem : q.prompt,
        difficulty: r.difficulty, mode: r.mode,
        correct: a ? !!a.correct : null, answerGiven: a?.answerGiven ?? '',
        viaInk: !!a?.viaInk, hasInk: !!(ink && ink.strokes?.length), hasPhoto: !!ink?.photo, hasScribble: !!(ink?.scribble?.length),
        bookmarked: marked.has(r.id),
        needsLook: needsLook.has(r.id),
        canRetry: !q.custom && !q.multipart && (!!r.serverQuestionId || canRetryFromBank(r)),
        answeredAt: a?.createdAt || r.createdAt,
        // The server-certified mark and its step rows, when the server sent one.
        ...(() => { const m = certifiedMarksOfRow(r); return m ? { marksEarned: m.earned, marksPossible: m.possible, markRows: m.markRows, ...(m.repeat || r.repeatOf ? { repeat: true } : {}) } : {}; })()
      };
    });
    // Answers this ACCOUNT gave on another device (§22.2: History on a second
    // device). Sync restores each of them as an attempt row only
    // (platform/cloudSyncRestore.js): the question itself and the typed answer
    // never travel through the replica, so this device has no question row
    // for them and the list above, built from question rows, left them out —
    // History read "Nothing here yet" on a second device that had restored
    // every marked attempt. They are listed from the restored attempt itself:
    // the chapter, difficulty, the verdict, the server-certified marks when
    // the server sent them, and when — newest restored attempt per question,
    // only for a question this device has no row of its own for. Nothing is
    // invented: no prompt (it never arrived), no answer or retry. When the
    // original server event named a kept original, it can be fetched with
    // its own identity and checked digest. No paper content travels here.
    const local = new Set(allRows.map(r => r.id));
    const restoredByQ = {};
    for (const a of attempts) {
      if (!a.remoteEventId || !a.questionId || local.has(a.questionId)) continue;
      restoredByQ[a.questionId] = a;   // latest wins (answer order)
    }
    // Read the bounded replica cache only for legacy restored attempts whose
    // original proof has not been recorded. A missing/evicted event remains
    // history without a preview; never reconstruct a proof from a verdict.
    const restored = Object.values(restoredByQ);
    const legacyIds = new Set(restored.filter(a => !a.restoredOriginalProof && a.remoteDeviceId === 'server-grader').map(a => remoteEventPrefix(p.id)+a.remoteEventId));
    const cached = legacyIds.size
      ? new Map((await all('device').catch(() => [])).filter(row => legacyIds.has(row.id)).map(row => [row.id, row]))
      : new Map();
    for (const a of restored) {
      const inChapter = indiaChapter(a.subtopic);
      const certified = Number.isInteger(a.marksEarned) && Number.isInteger(a.marksPossible);
      const savedOriginal = originalProofForRestoredAttempt(a, p.id, cached.get(remoteEventPrefix(p.id)+a.remoteEventId));
      list.push({
        id: a.questionId, subtopic: inChapter ? inChapter.id : entryIdOf(a.subtopic),
        subtopicName: inChapter?.name || SUBTOPIC_BY_ID[a.subtopic]?.name || a.subtopic,
        year: inChapter ? indiaChapterGrade(inChapter) : undefined,
        multipart: false, prompt: '',
        difficulty: a.difficulty, mode: a.mode,
        correct: !!a.correct, answerGiven: '',
        viaInk: !!a.viaInk || savedOriginal?.kind === 'strokes', hasInk: savedOriginal?.kind === 'strokes', hasPhoto: savedOriginal?.kind === 'image', hasScribble: false,
        ...(savedOriginal ? { savedOriginal } : {}),
        bookmarked: marked.has(a.questionId),
        needsLook: false,
        canRetry: false,
        fromAnotherDevice: true,
        answeredAt: a.createdAt,
        ...(certified ? { marksEarned: a.marksEarned, marksPossible: a.marksPossible, markRows: [] } : {}),
        ...(a.repeat ? { repeat: true } : {})
      });
    }
    // Counts per filter, inside the chapter asked for (before paging).
    if (subtopic) list = list.filter(x => x.subtopic === entryIdOf(subtopic));
    const counts = Object.fromEntries(Object.entries(HISTORY_FILTERS).map(([k, f]) => [k, list.filter(f).length]));
    list = list.filter(HISTORY_FILTERS[filter]).sort(HISTORY_SORTS[sort]);

    const start = page * pageSize;
    return { total: list.length, page, pageSize, filter, sort, subtopic: subtopic || null, counts, items: list.slice(start, start + pageSize) };
  },

  // Marks per chapter, from server-certified receipts only (read-only; nothing
  // is stored or inferred). A repeat (a question whose solution the student
  // had already seen) is left out entirely — it earns nothing, and counting
  // its possible marks would read as marks lost; `repeats` says how many.
  // `since` (YYYY-MM-DD) keeps only answers on or after that calendar day in
  // the profile's timezone; `monthStart` is the first day of the current
  // month there. Each chapter also carries `dotpoints`: marks per dot point,
  // for answers whose stored question names exactly one dot point; the rest
  // are counted in `unattributed` (a mark is never split across dot points).
  'GET /marks/by-chapter': async (body) => {
    const p = await requireProfile();
    const tz = timezoneOf(p);
    const since = body?.since == null ? null : String(body.since);
    if (since != null && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw Object.assign(new Error('since must be a date, YYYY-MM-DD'), { status: 400 });
    const rows = (await byIndex('questions', 'pid', p.id)).filter(r => r.answered && !isWorkedRow(r));
    const answeredAt = {};
    for (const a of await attemptsInOrder(p.id)) answeredAt[a.questionId] = a.createdAt;
    const chapters = {};
    for (const r of rows) {
      const m = certifiedMarksOfRow(r);
      if (!m) continue;
      if (since && dayKey(Number(answeredAt[r.id] || r.createdAt) || 0, tz) < since) continue;
      const inChapter = r.india ? indiaChapter(r.india.chapterId) : null;
      const id = inChapter ? inChapter.id : r.subtopic;
      if (!id) continue;
      const c = chapters[id] ||= { earned: 0, possible: 0, questions: 0, repeats: 0, dotpoints: {}, unattributed: { earned: 0, possible: 0, questions: 0 } };
      if (m.repeat || r.repeatOf) { c.repeats += 1; continue; }
      c.earned += m.earned;
      c.possible += m.possible;
      c.questions += 1;
      let dp = null;
      if (inChapter && Number.isInteger(r.india?.dotpointIndex) && inChapter.dotpoints?.[r.india.dotpointIndex]) {
        dp = { key: String(r.india.dotpointIndex), text: inChapter.dotpoints[r.india.dotpointIndex] };
      } else if (!r.india) {
        const ids = dotpointsCredited(r.payload);
        if (ids.length === 1) dp = { key: ids[0], text: dotpointOf(r.subtopic, ids[0])?.text || null };
      }
      const bucket = dp ? (c.dotpoints[dp.key] ||= { text: dp.text, earned: 0, possible: 0, questions: 0 }) : c.unattributed;
      bucket.earned += m.earned; bucket.possible += m.possible; bucket.questions += 1;
    }
    const today = dayKey(Date.now(), tz);
    return { chapters, since, monthStart: `${today.slice(0, 7)}-01`, timezone: tz, source: 'server-certified-receipts' };
  },

  // Windowed report figures and their chart series (engine/reportSeries.js
  // documents every definition). Read-only, this profile's rows only.
  'GET /report/series': async (body) => {
    const p = await requireProfile();
    const period = String(body?.period || 'week');
    const rows = (await byIndex('questions', 'pid', p.id)).filter(r => r.answered && !isWorkedRow(r));
    const answeredAt = {};
    for (const a of await attemptsInOrder(p.id)) answeredAt[a.questionId] = a.createdAt;
    const activity = await byIndex('activity', 'pid', p.id);
    return reportSeries({
      period, now: Date.now(), timezone: timezoneOf(p),
      activeDates: activity.filter(a => a.questions > 0).map(a => a.date),
      rows: rows.map(r => ({ answeredAt: answeredAt[r.id] || r.createdAt, mode: r.mode, repeatOf: r.repeatOf, marks: certifiedMarksOfRow(r) }))
    });
  },

  'POST /history/:id/bookmark': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    const key = `${p.id}:${params.id}`;
    const existing = await get('bookmarks', key);
    if (existing) { await del('bookmarks', key); return { bookmarked: false }; }
    await put('bookmarks', { key, pid: p.id, questionId: params.id, createdAt: Date.now() });
    return { bookmarked: true };
  },

  // Saved library resources (plan F2). The ids are the public catalogue's, kept
  // per profile and synced as the account's `resource-bookmark` entities. A
  // resource counts as `pending` until the cloud has acknowledged it: it is
  // never shown as saved before the server has it.
  'GET /library/saved': async () => {
    const p = await requireProfile();
    const rows = await byIndex('resourceBookmarks', 'pid', p.id);
    // A failed read, or a queue as long as the read allows, says nothing is
    // acknowledged: every saved resource then shows as pending, never as saved.
    const asked = 500;
    const pendingAll = await pendingProfileMutations(p.id, asked).catch(() => null);
    const queued = new Map((pendingAll || [])
      .filter(item => item.kind === 'resource-bookmark' || item.kind === 'full-rescan')
      .map(item => [item.kind === 'full-rescan' ? '*' : item.entityId, item.operation]));
    const everything = queued.has('*') || !pendingAll || pendingAll.length >= asked;
    return {
      items: rows.map(r => ({ id: r.resourceId, at: r.createdAt || 0, pending: everything || queued.has(r.resourceId) }))
        .filter(r => typeof r.id === 'string').sort((a, b) => b.at - a.at)
    };
  },

  'POST /library/:id/bookmark': async (body, params) => {
    const p = await requireProfile();
    if (!/^[a-z0-9][a-z0-9-]{2,119}$/.test(String(params.id || ''))) throw Object.assign(new Error('Unknown resource.'), { status: 404 });
    const key = `${p.id}:${params.id}`;
    if (await get('resourceBookmarks', key)) { await del('resourceBookmarks', key); return { saved: false }; }
    const held = await byIndex('resourceBookmarks', 'pid', p.id);
    if (held.length >= 500) throw Object.assign(new Error('You have saved as many resources as one account can hold.'), { status: 422, code: 'RESOURCE_BOOKMARK_LIMIT' });
    await put('resourceBookmarks', { key, pid: p.id, resourceId: params.id, createdAt: Date.now() });
    return { saved: true };
  },

  'POST /history/:id/retry': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    await assertReviewableRow(row);
    const q = row.payload;
    if (q.custom) throw Object.assign(new Error('Custom questions can’t be regenerated'), { status: 400 });
    if (q.multipart) throw Object.assign(new Error('Structured exam questions live in exam review'), { status: 400 });
    const wantSame = (body?.variant || 'same') === 'same';
    // The bank that made this question: its subtopic, or for a previous-year
    // question the archive whose payload names the chapter instead.
    const generator = row.generator || row.subtopic;
    // Only the server can hand a question back to be marked. "The same
    // question again" is the server re-issuing the question it holds, as a
    // repeat; a question the server never issued (an earlier app version, an
    // offline draft) cannot be reproduced by it, so the student gets a fresh
    // one from the same place and is told so.
    let out = null;
    if (wantSame && row.serverQuestionId && await profileCloudAccountId(p.id).catch(() => null)) {
      try {
        const again = await cloud.repeatPractice(row.serverQuestionId);
        if (again?.question?.id) out = { q: again.question, fields: { serverQuestionId: again.question.id, repeatOf: row.id }, same: true };
      } catch (cause) {
        // A repeat is a practice question of the account's day (#537): the
        // server's cap refusal stands, rather than being tried again as a
        // fresh question it would refuse the same way.
        const gate = serverGateRefusal(cause);
        if (gate) throw gate;
        out = null;
      }
    }
    if (!out) {
      const fresh = await serveQuestion(p.id, { generator, difficulty: row.difficulty, mode: 'practice' },
        cell => ({ q: generateQuestion(generator, cell?.difficulty ?? row.difficulty), repeat: false }));
      out = { q: fresh.q, fields: fresh.fields, same: false };
    }
    // A retried Indian question keeps its chapter, or its evidence would fall
    // onto the generator id instead of the chapter the student is working on.
    const newRow = { id: uuid(), ...out.fields, retryOf: row.id, pid: p.id, subtopic: row.subtopic, difficulty: row.difficulty, payload: out.q, generator, india: row.india || undefined, mode: 'practice', examId: null, taskId: null, answered: 0, tries: 0, hintsUsed: 0, createdAt: Date.now() };
    await put('questions', newRow);
    return { question: sanitize(out.q, newRow), variant: out.same ? 'same' : 'fresh' };
  },

  'GET /history/:id/detail': async (body, params) => {
    const p = await requireProfile();
    const row = await get('questions', params.id);
    if (!row || row.pid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    await assertReviewableRow(row);
    const q = row.payload;
    const ink = await get('inks', params.id);
    return {
      question: sanitize(q, row),
      // Text that was already disclosed with this resolved submission. No
      // new judgement, solution disclosure, or reconstructed page geometry.
      savedFeedback: savedHistoryFeedback(row),
      savedOriginal: savedHistoryOriginal(row),
      solution: q.multipart
        // A server-marked paper's parts carry the solutions its result disclosed.
        ? row.examServer
          ? { parts: (row.serverReceipt?.parts || []).map(pt => ({ key: pt.key, answerText: pt.answerText ?? '', steps: pt.steps || [] })) }
          : { parts: partsOf(q).map(pt => ({ key: pt.key, answerText: displayAnswer({ answerType: pt.answerType, answer: pt.answer, mcqOptions: pt.mcqOptions }), steps: pt.steps })) }
        // A server-marked question's solution is the one its receipt carried;
        // the device never held the answer. An unresolved one has none to show.
        : publicShaped(row)
          ? (row.serverReceipt?.solution
            ? { steps: row.serverReceipt.solution.steps || [], answerText: row.serverReceipt.solution.answerText ?? '', solutionText: row.serverReceipt.solution.solutionText, criteria: row.serverReceipt.solution.criteria || [] }
            : null)
          : { steps: q.steps, answerText: displayAnswer(q), criteria: criteriaFor(q) },
      ink: ink ? { strokes: ink.strokes || [], recognized: ink.recognized, scribble: ink.scribble || null, photo: safePhoto(ink.photo) } : null
    };
  },

  // ---- data safety: backup, restore, task packs, progress files ----
  'GET /data/storage': async () => {
    const est = await storageEstimate();
    if (priNative.storage.durable()) {
      // Native app: data lives in the app's own sandbox — nothing can evict it.
      return { supported: true, persisted: true, native: true, usage: est?.usage || 0, quota: est?.quota || 0 };
    }
    const persist = await requestPersistentStorage();
    return { ...persist, native: false, usage: est?.usage || 0, quota: est?.quota || 0 };
  },

  'GET /data/export': async () => {
    const p = await requireProfile();
    const stores = {};
    for (const st of BACKUP_STORES) stores[st] = await byIndex(st, 'pid', p.id).catch(() => []);
    return {
      format: 'pri-learning-backup', version: 2, exportedAt: Date.now(),
      app: 'Pri Learning', profile: exportProfile(p), stores
    };
  },

  'POST /data/import': async (body) => {
    if (!body || body.format !== 'pri-learning-backup' || !body.profile || typeof body.profile !== 'object') {
      throw Object.assign(new Error('That file isn’t a Pri Learning backup.'), { status: 400 });
    }
    const newPid = uuid();
    const prof = importProfile(body.profile, newPid);
    const existing = await all('profiles');
    if (existing.some(x => x.name === prof.name)) prof.name = sanitizeText(`${prof.name} (restored)`, 60);
    await put('profiles', prof);

    const stores = body.stores && typeof body.stores === 'object' ? body.stores : {};
    // One map for the whole import, so a question, the exam that lists it, the
    // handwriting written on it and the bookmark that marks it all arrive under
    // the same new id — and none of them under an id this device already uses.
    const ids = restoreIds();
    let rows = 0;
    for (const st of BACKUP_STORES) {
      const shape = IMPORT_ROWS[st];
      const src = Array.isArray(stores[st]) ? stores[st] : [];
      for (const raw of src) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        let row = null;
        try { row = shape(raw, newPid, ids); } catch { row = null; }
        if (!row) continue;
        try {
          if (AUTO_ID_STORES.includes(st)) await add(st, row);
          else await put(st, row);
          rows++;
        } catch { }
      }
    }
    setCurrentPid(newPid);
    // The caller needs to know protection was dropped, not just that rows landed.
    return { user: await publicUser(prof), rows, unprotected: true };
  },

  'GET /tasks/:id/pack': async (body, params) => {
    const p = await requireProfile();
    const t = await requireTask(params.id);
    const customQs = [];
    for (const cid of t.customIds || []) {
      const cq = await get('customQs', cid);
      if (cq) customQs.push(cq);
    }
    return {
      format: 'pri-task-pack', version: 1, exportedAt: Date.now(), teacher: p.name,
      task: { title: t.title, mode: t.mode, subtopics: t.subtopics, targets: t.targets || [], customIds: t.customIds, count: t.count, dueAt: t.dueAt },
      customQs
    };
  },

  'POST /tasks/import-pack': async (body) => {
    const p = await requireProfile();
    if (!body || body.format !== 'pri-task-pack' || !body.task) {
      throw Object.assign(new Error('That file isn’t a Pri Learning task pack.'), { status: 400 });
    }
    // The pack chooses none of this: each question is rebuilt by the same
    // whitelist the teacher tool uses, and the new ids are ours.
    const idMap = Object.create(null);
    for (const cq of Array.isArray(body.customQs) ? body.customQs : []) {
      const rec = buildCustomQuestion(packQuestion(cq), p.id);
      if (!rec) continue;
      const from = safeId(cq?.id);
      if (from) idMap[from] = rec.id;
      await put('customQs', rec);
    }
    const src = body.task && typeof body.task === 'object' ? body.task : {};
    const customIds = (Array.isArray(src.customIds) ? src.customIds : [])
      .slice(0, 100).map(cid => idMap[safeId(cid)]).filter(Boolean);
    const targets = indiaTargetsFrom(src.targets, src.subtopics);
    const t = {
      id: uuid(), classId: null, ownerPid: p.id,
      title: safeLabel(src.title, 80) || translate('msg.importedTask'),
      mode: customIds.length ? 'custom' : targets.length ? 'india' : 'subtopics',
      subtopics: (Array.isArray(src.subtopics) ? src.subtopics : []).slice(0, 100).filter(s => SUBTOPIC_BY_ID[s]),
      targets,
      customIds,
      count: safeInt(src.count, 1, 40, 10),
      dueAt: safeTime(src.dueAt),
      fromPack: safeLabel(body.teacher, 40) || true,
      createdAt: Date.now()
    };
    if (!t.subtopics.length && !t.targets.length && !t.customIds.length) throw Object.assign(new Error('This pack has no usable content.'), { status: 400 });
    await put('tasks', t);
    return { task: t };
  },

  'GET /data/progress-file': async () => {
    const p = await requireProfile();
    const now = Date.now();
    const ratings = await ratingsFor(p.id);
    const attempts = await byIndex('attempts', 'pid', p.id);
    const tps = await byIndex('taskProgress', 'pid', p.id);
    const india = p.course === 'in';
    const trackId = india ? cleanIndiaTrack(p.indiaTrack, p.year) : null;
    return {
      format: 'pri-progress', version: 1, exportedAt: now,
      student: {
        name: p.name, year: p.year, avatar: p.avatar || '🙂',
        course: india ? 'in' : 'nsw', indiaTrack: trackId,
        pathway: !india && p.year >= 11 ? pathwayOf(p) : null
      },
      // India profiles export the evidence the India product shows; there is
      // no predicted mark to export because none exists for them.
      predicted: india ? null : predictMark(ratings, p.year, now, pathwayOf(p)),
      evidence: india ? indiaEvidence(indiaChapterRows(trackId, p.year, ratings, now)) : null,
      streak: await streakFor(p.id, now, timezoneOf(p)),
      totals: quotedTotals(attempts),
      ratings: Object.fromEntries(Object.entries(ratings).map(([k, v]) => [k, { rating: v.rating, attempts: v.attempts, correct: v.correct, last_at: v.last_at, traps: trimTraps(v.traps || {}) }])),
      taskProgress: tps.map(tp => ({ taskId: tp.taskId, done: tp.done, correct: tp.correct, finished: !!tp.finishedAt }))
    };
  },

  'POST /classes/:id/import-progress': async (body, params) => {
    const c = await requireClass(params.id);
    if (!body || body.format !== 'pri-progress' || !body.student || typeof body.student !== 'object') {
      throw Object.assign(new Error('That file isn’t a Pri Learning progress file.'), { status: 400 });
    }
    const data = importProgress(body);
    if (!data.student.name) throw Object.assign(new Error('That progress file has no student on it.'), { status: 400 });
    // one row per student name per class — a re-import replaces the old snapshot
    const olds = (await all('progressImports')).filter(r => r.classId === c.id && r.data?.student?.name === data.student.name);
    for (const old of olds) await del('progressImports', old.id);
    await put('progressImports', { id: uuid(), teacherPid: c.teacherPid, classId: c.id, importedAt: Date.now(), data });
    return { ok: true, student: data.student.name };
  },

  // ---- custom questions (teacher tool) ----
  'GET /custom-questions': async () => {
    const p = await requireProfile();
    return { questions: await byIndex('customQs', 'ownerPid', p.id) };
  },
  'POST /custom-questions': async (body) => {
    const p = await requireProfile();
    const rec = buildCustomQuestion(body || {}, p.id, true);
    await put('customQs', rec);
    return { question: rec };
  },
  'POST /custom-questions/:id/delete': async (body, params) => {
    const p = await requireProfile();
    const rec = await get('customQs', params.id);
    if (!rec || rec.ownerPid !== p.id) throw Object.assign(new Error('Question not found'), { status: 404 });
    await del('customQs', params.id);
    return { ok: true };
  },

  // ---- ink archive ----
  'GET /ink/:id': async (body, params) => {
    const p = await requireProfile();
    const row = await get('inks', params.id);
    if (!row || row.pid !== p.id) return { ink: null };
    return {
      ink: {
        id: row.id, pid: row.pid, strokes: row.strokes || [], recognized: row.recognized || null,
        scribble: row.scribble || null, photo: safePhoto(row.photo), createdAt: row.createdAt
      }
    };
  },

  // ---- placement diagnostic ----
  'GET /placement': async () => {
    const p = await requireProfile();
    return placementView(p, await ratingsFor(p.id));
  },

  'POST /placement/start': async (body) => {
    const p = await requireProfile();
    requirePlacementCourse(p);
    const pl = p.placement || null;
    if (pl?.status === 'active' && pl.current && body?.restart !== true) {
      return { question: placementQuestionView(pl.current), progress: placementProgress(pl), resumed: true };
    }
    const { placementConfig, replayPlacement } = await loadPlacementEngine();
    const cfg = placementConfig({
      grade: p.year, track: cleanIndiaTrack(p.indiaTrack, p.year),
      seed: Math.floor(Math.random() * 2 ** 31)
    });
    const { probe } = replayPlacement(cfg, []);
    // Generated before anything is written: a question bank that is not loaded
    // yet throws here, the API layer fetches it and re-runs this route.
    const current = await servePlacementQuestion(p.id, cfg, probe, 0);
    const now = Date.now();
    const placement = {
      v: 1, id: uuid(), config: { ...cfg }, status: 'active', startedAt: now, finishedAt: null,
      // A retake keeps the last finished result visible until it is replaced.
      items: [], current, result: pl?.result || null, previous: Array.isArray(pl?.previous) ? pl.previous : []
    };
    await writePlacement(p.id, { placement });
    return { question: placementQuestionView(current), progress: placementProgress(placement), resumed: false };
  },

  'POST /placement/:id/answer': async (body, params) => {
    const p = await requireProfile();
    requirePlacementCourse(p);
    const pl = p.placement || null;
    if (!pl || pl.status !== 'active' || !pl.current) {
      throw Object.assign(new Error('There is no placement check in progress.'), { status: 409, code: 'PLACEMENT_NOT_ACTIVE' });
    }
    if (pl.current.id !== params.id) {
      const answered = (pl.items || []).some(it => it.questionId === params.id);
      throw Object.assign(new Error(answered ? 'That placement question is already answered.' : 'That is not the current placement question.'),
        { status: 409, code: answered ? 'PLACEMENT_ALREADY_ANSWERED' : 'PLACEMENT_STALE' });
    }
    const cur = pl.current;
    const q = cur.payload;
    // A check begun by a version that marked on the device has no server
    // question behind it and cannot be finished under online-only marking.
    if (!cur.serverQuestionId) {
      throw Object.assign(new Error('This placement check was started by an older version of Pri. Start it again.'), { status: 409, code: 'PLACEMENT_RESTART_REQUIRED' });
    }
    const skipped = body?.skip === true;
    let correct = false;
    let feedback = '';
    let stepReport = null;
    let solution = null;
    const settled = receipt => receipt?.authoritative === true && receipt.questionId === cur.serverQuestionId &&
      typeof receipt.attemptId === 'string' && Number.isFinite(receipt.serverAcknowledgedAt);
    const refused = cause => checkUnavailable(cause?.status === 401 ? 'sign-in' : cause?.status === 403 || cause?.status === 426 ? 'refused'
      : !cause?.status || cause.status >= 500 || cause.status === 429 || cause?.code === 'CLOUD_DISABLED' ? 'offline' : 'unavailable', cause);
    if (skipped) {
      // Skipping shows the solution, which is the server's to show.
      let receipt;
      try { receipt = await cloud.revealPractice(cur.serverQuestionId); } catch (cause) { throw refused(cause); }
      if (!settled(receipt) || receipt.revealed !== true) throw checkUnavailable('unavailable');
      solution = receipt.solution || null;
    } else {
      // The server's deterministic marker decides, exactly as in practice.
      // Nothing a model says reaches this verdict, and nothing is marked here.
      const answer = String(body?.answer ?? '');
      const steps = typeof body?.steps === 'string' && body.steps.trim() ? body.steps : undefined;
      const submissionId = `placement-${cur.id}-${submissionDigest(answer, steps)}`.slice(0, 96);
      let receipt;
      try {
        receipt = await cloud.gradePractice(cur.serverQuestionId, { submissionId, answer, mode: 'typed', ...(steps ? { steps } : {}), ms: Math.max(0, Math.min(36e5, Number(body?.ms) || 0)) });
      } catch (cause) { throw refused(cause); }
      if (!settled(receipt) || receipt.submissionId !== submissionId || typeof receipt.correct !== 'boolean') throw checkUnavailable('unavailable');
      if (receipt.invalid) {
        return { correct: false, resolved: false, invalid: true, triesLeft: 1, feedback: receipt.feedback || translate('msg.unreadable') };
      }
      correct = receipt.correct === true;
      feedback = receipt.feedback || '';
      stepReport = receipt.stepReport || null;
      solution = receipt.solution || null;
    }
    const now = Date.now();
    const item = {
      questionId: cur.id, chapterId: cur.probe.chapterId, grade: cur.probe.grade, phase: cur.probe.phase,
      requested: cur.probe.difficulty, difficulty: cur.difficulty, answerType: q.answerType || null,
      correct, skipped, viaInk: body?.viaInk === true, ms: Math.max(0, Math.min(36e5, Number(body?.ms) || 0)),
      given: skipped ? '' : sanitizeText(String(body?.answer ?? ''), 120), answeredAt: now
    };
    const items = [...(pl.items || []), item];
    const { replayPlacement, summarisePlacement, PLACEMENT_MAX } = await loadPlacementEngine();
    const cfg = pl.config;
    let replay;
    try { replay = replayPlacement(cfg, items); }
    catch (err) {
      if (err?.code !== 'PLACEMENT_REPLAY_MISMATCH') throw err;
      throw Object.assign(new Error('This placement check was started by an older version of Pri. Start it again.'), { status: 409, code: 'PLACEMENT_RESTART_REQUIRED' });
    }
    const done = replay.done || items.length >= PLACEMENT_MAX;
    const next = done ? null : await servePlacementQuestion(p.id, cfg, replay.probe, items.length);
    const result = done ? { ...summarisePlacement(cfg, items), finishedAt: now } : null;
    const placement = {
      ...pl, items, current: next,
      status: done ? 'finished' : 'active',
      finishedAt: done ? now : null,
      result: done ? result : pl.result || null,
      previous: done ? placementHistoryOf(pl) : (pl.previous || [])
    };
    await writePlacement(p.id, { placement });
    return {
      correct, resolved: true, skipped, feedback, stepReport, diagnosis: stepReport?.diagnosis || null,
      solution, authoritative: true,
      progress: placementProgress(placement), done,
      next: next ? placementQuestionView(next) : null,
      result
    };
  },

  'POST /placement/skip': async () => {
    const p = await requireProfile();
    requirePlacementCourse(p);
    await writePlacement(p.id, { placementSkippedAt: Date.now() });
    return { skipped: true };
  }
};

// ── Placement diagnostic ─────────────────────────────────────────────────────
// About ten questions that estimate where an Indian student is working and
// trace a miss down the Pri-authored prerequisite graph to its plausible root.
// The adaptive process and the summary live in engine/placement.js, which is
// fetched only when a student opens the diagnostic: none of it is on the boot
// path. Every question is issued and marked by the server (online-only
// grading); the check writes no attempt and counts as no progress.
//
// Storage. The whole session — configuration, the outcome of every answered
// question and the one question on screen, exactly as it was generated — lives
// on the profile row, so it is profile-isolated, sealed with the rest of a
// protected profile, removed with the profile, and resumable on relaunch at the
// exact question. Nothing is written to the attempts, ratings, reviews or
// activity stores: a placement result is diagnostic evidence, not mastery, and
// it earns no XP and counts toward no streak or free-tier allowance. The only
// thing it feeds is a small, bounded prior on which untouched chapter smart
// practice offers first (see indiaPick).

const loadPlacementEngine = () => import('../engine/placement.js');

/**
 * Write only the placement fields onto the profile row as it is NOW. Every
 * placement route awaits the engine import and question generation between
 * reading the profile and writing it, and in that gap PATCH /me, a practice
 * answer's XP or a settings change may have written the same row. Writing back
 * the copy read at the start would silently undo them; re-reading and merging
 * only these fields does not. Placement routes are serialised among themselves
 * by the placement lock, so the placement fields have one writer.
 */
async function writePlacement(pid, fields) {
  await withProfileRow(pid, async fresh => {
    if (!fresh) throw Object.assign(new Error('No profile selected'), { status: 401 });
    await put('profiles', { ...fresh, ...fields });
  });
}

/**
 * Read-merge-write of one profile row, serialised per profile. Every writer
 * that merges onto the row as it is now — placement steps, the XP an answer
 * earns, a settings change — goes through here, so two of them can never both
 * read the same row and each write back a copy missing the other's change.
 */
function withProfileRow(pid, work) {
  return withMutationLock(`profile-row:${pid}`, async () => work(await get('profiles', pid).catch(() => null)));
}

function requirePlacementCourse(p) {
  // Outside the frozen V1 scope: a build without the flag has no placement
  // check at all, so its routes refuse rather than half-work.
  if (!featureEnabled('placement')) {
    throw Object.assign(new Error('The placement check is not available in this build.'), { status: 404, code: 'FEATURE_DISABLED' });
  }
  if (p.course !== 'in') {
    throw Object.assign(new Error('The placement check covers the India curriculum (NCERT Class 7–12) only.'), { status: 409, code: 'PLACEMENT_UNAVAILABLE' });
  }
}

function seededRandom(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The question for one probe. The device picks the chapter and level from
 * the session seed and the probe's position; the server picks the question. A handwritten answer is the point of the
 * diagnostic and a multiple-choice item can be guessed, so a few variants are
 * looked at and the first one with a written answer is preferred.
 */
async function servePlacementQuestion(pid, cfg, probe, index) {
  const chapter = indiaChapter(probe?.chapterId);
  if (!chapter) throw Object.assign(new Error('The placement check asked for a chapter this app does not know.'), { status: 409, code: 'PLACEMENT_RESTART_REQUIRED' });
  const grade = indiaChapterGrade(chapter);
  const base = (Number(cfg.seed) + Math.imul(index + 1, 0x9E3779B1)) >>> 0;
  const random = seededRandom(base);
  const track = probe.difficulty >= 4 && grade >= 11 ? 'jee-main' : 'cbse';
  const opts = { difficulty: probe.difficulty, track, grade, random };
  // The first dot point is the chapter's core skill; a chapter-level target is
  // the fallback when that dot point has no form near the asked difficulty.
  const target = (chapter.dotpoints?.length ? resolveIndiaTarget(chapter, { ...opts, dotpoint: 0 }) : null)
    || resolveIndiaTarget(chapter, opts);
  if (!target?.generator) throw Object.assign(new Error(`${chapter.name} has no authored question form for the placement check.`), { status: 409, code: 'INDIA_TARGET_UNCOVERED' });
  // The check gives a verdict on every answer, so each question is the
  // server's from the start: a signed-in eligible account, online. The server
  // chooses it and prefers a form the student writes out.
  const linkedAccount = await profileCloudAccountId(pid).catch(() => null);
  if (!linkedAccount) throw checkUnavailable('sign-in');
  let out;
  try {
    out = await cloud.issuePractice({ generator: target.generator, difficulty: target.difficulty, curriculum: practiceCurriculumOf(await get('profiles', pid).catch(() => null)), mode: 'placement', written: true, account: linkedAccount });
  } catch (cause) {
    throw checkUnavailable(cause?.status === 401 ? 'sign-in' : cause?.status === 403 || cause?.status === 426 ? 'refused'
      : !cause?.status || cause.status >= 500 || cause.status === 429 || cause?.code === 'CLOUD_DISABLED' ? 'offline' : 'unavailable', cause);
  }
  const q = out?.question;
  if (String(out?.accountId || '') !== linkedAccount) throw checkUnavailable('sign-in');
  if (!q?.id || typeof q.prompt !== 'string' || !q.prompt) throw checkUnavailable('unavailable');
  return {
    id: uuid(), serverQuestionId: q.id, index, probe: { ...probe }, generator: target.generator,
    difficulty: q.difficulty || target.difficulty, dotpointIndex: target.dotpointIndex ?? null,
    payload: q, servedAt: Date.now()
  };
}

/** What the question card is shown: the practice sanitiser, with no help on offer. */
function placementQuestionView(cur) {
  const row = { id: cur.id, serverQuestionId: cur.serverQuestionId || null, india: { chapterId: cur.probe.chapterId, track: 'cbse', dotpointIndex: cur.dotpointIndex }, hintsUsed: 0, tries: 0 };
  return { ...sanitize(cur.payload, row), hintsAvailable: 0, triesLeft: 1, placement: true, phase: cur.probe.phase };
}

function placementProgress(pl) {
  return { asked: (pl?.items || []).length, target: 10, max: 12 };
}

function placementHistoryOf(pl) {
  const prior = Array.isArray(pl?.previous) ? pl.previous : [];
  if (!pl?.result) return prior.slice(0, 5);
  const r = pl.result;
  return [{
    finishedAt: r.finishedAt || pl.finishedAt || null, grade: r.grade, track: r.track, asked: r.asked,
    overallLevel: r.overallLevel ?? null, rootGaps: (r.rootGaps || []).map(g => g.chapterId)
  }, ...prior].slice(0, 5);
}

/** The diagnostic's priors, read only from a finished result. */
function placementPriorsOf(p) {
  // No flag, no learner-state seeding — even from a result stored by a build
  // that had it.
  if (!featureEnabled('placement')) return {};
  const r = p?.course === 'in' ? p?.placement?.result : null;
  if (!r || r.kind !== 'diagnostic' || !r.priors || typeof r.priors !== 'object') return {};
  const out = {};
  for (const [id, v] of Object.entries(r.priors)) {
    const n = Number(v);
    if (IN_CHAPTER_IDS.has(id) && Number.isFinite(n)) out[id] = Math.max(-0.4, Math.min(0.4, n));
  }
  return out;
}

const IN_CHAPTER_IDS = new Set(IN_CHAPTERS.map(ch => ch.id));

function placementView(p, ratings, now = Date.now()) {
  if (!featureEnabled('placement')) return { available: false, status: 'disabled' };
  if (p.course !== 'in') return { available: false, status: 'unavailable' };
  const pl = p.placement || null;
  const status = pl?.status === 'active' && pl.current ? 'active'
    : pl?.result ? 'finished'
      : p.placementSkippedAt ? 'skipped' : 'none';
  // Practice evidence for every Class 7–12 chapter, so the map can show what
  // was practised beside what the diagnostic found — kept as separate fields.
  const chapters = IN_CHAPTERS.filter(ch => ch.grade >= 7 && ch.grade <= 12).map(ch => {
    const st = indiaState(ch, ratings, now);
    return {
      id: ch.id, name: ch.name, grade: ch.grade, strand: ch.strand,
      attempts: st.attempts, mastery: Math.round(100 * st.mastery),
      band: st.attempts ? masteryBand(st.mastery) : 'unseen'
    };
  });
  return {
    available: true, status, grade: p.year, track: cleanIndiaTrack(p.indiaTrack, p.year),
    skippedAt: p.placementSkippedAt || null,
    progress: pl ? placementProgress(pl) : { asked: 0, target: 10, max: 12 },
    question: status === 'active' ? placementQuestionView(pl.current) : null,
    result: pl?.result || null,
    previous: Array.isArray(pl?.previous) ? pl.previous : [],
    chapters
  };
}

// ── Assessment boundary ──────────────────────────────────────────────────────
// Exam questions live in the same `questions` store as practice, so a route
// that takes a question id must decide from the stored row — not from which
// page called it — what that row may be used for. An exam row is answered only
// through POST /exams/:id/submit; the practice help and marking routes (hints,
// reveal, two-try submit, skip) never touch it, before or after the paper is
// finished. Review routes (history detail, retry) may open an exam row only
// once its paper has been submitted. Anything that cannot prove the paper is
// finished — a missing exam record included — fails closed.

const isExamRow = row => row?.mode === 'exam' || !!row?.examId;

function examQuestionLocked(message) {
  return Object.assign(new Error(message), { status: 403, code: 'EXAM_QUESTION_LOCKED' });
}

/**
 * What the tutor may see of the student's attempt: their own lines and typed
 * answer, bounded, plus where the deterministic checker says it broke.
 */
function tutorWork(q, raw) {
  const lines = (Array.isArray(raw?.lines) ? raw.lines : [])
    .map(l => sanitizeText(l, 400)).filter(Boolean).slice(0, 40);
  const typedAnswer = sanitizeText(raw?.typed, 300) || '';
  let firstBreak = -1;
  let verifiedLines = 0;
  let misconception;
  const meta = stepMetaFor(q);
  if (meta && lines.length) {
    try {
      const report = stepCheck(meta, lines.join('\n'));
      const at = (report?.lines || []).findIndex(l => l?.status === 'break');
      if (at >= 0 && at < 40) firstBreak = at;
      // How many leading lines the deterministic checker verified. The server
      // excuses a result only when it is the final line and ALL lines are here.
      const judged = report?.lines || [];
      while (verifiedLines < judged.length && verifiedLines < lines.length && judged[verifiedLines]?.status === 'ok') verifiedLines += 1;
      const code = report?.diagnosis?.code;
      if (typeof code === 'string' && /^[a-z0-9._:-]{1,80}$/i.test(code)) misconception = code;
    } catch { /* the checker's silence is not an error here */ }
  }
  return { lines, typedAnswer, firstBreak, verifiedLines, ...(misconception ? { misconception } : {}) };
}

/** The /v1/tutor/help body for a practice row, or null when there is no verified solution to ground it. */
function tutorRequest(p, row, q, solution, { level, locale, work, captions, resolved }) {
  // `resolved` belongs to a diagnosis only (the server refuses it elsewhere);
  // for a server-issued question the server decides it from its own records.
  const diagnosis = level === 'diagnose' || level === 'why' ? { resolved: resolved === true } : {};
  if (row.serverQuestionId) {
    // Server-issued: name the question, send the student's own work, and
    // nothing else. No prompt, step, answer or hint leaves the device for it —
    // the server reads its own copy for this account and refuses any body that
    // tries to describe a solution alongside the id.
    const lang = locale === 'hi' || locale === 'en' ? locale : cleanLanguage(p.language);
    return {
      context: 'practice',
      level,
      locale: lang === 'hi' ? 'hi' : 'en',
      serverQuestionId: String(row.serverQuestionId),
      studentWork: work,
      ...(captions ? { captions } : {}),
      ...diagnosis
    };
  }
  if (!solution) return null;
  const steps = (solution.steps || []).slice(0, 24)
    .map(s => ({ h: String(s?.h ?? '').slice(0, 300), d: String(s?.d ?? '').slice(0, 700) }))
    .filter(s => s.h || s.d);
  const answer = String(solution.answerText ?? '').slice(0, 300).trim();
  if (!steps.length || !answer || !q.prompt) return null;
  const lang = locale === 'hi' || locale === 'en' ? locale : cleanLanguage(p.language);
  return {
    context: 'practice',
    level,
    locale: lang === 'hi' ? 'hi' : 'en',
    questionId: String(row.id).slice(0, 120),
    questionVersion: String(q.version || q.contentVersion || 1).slice(0, 60),
    question: {
      prompt: String(q.prompt).slice(0, 2000),
      steps,
      answer,
      hints: (Array.isArray(q.hints) ? q.hints : []).slice(0, 6).map(h => String(h).slice(0, 500))
    },
    studentWork: work,
    ...(captions ? { captions } : {}),
    ...diagnosis
  };
}

function assertPracticeRow(row) {
  if (isExamRow(row)) throw examQuestionLocked('This question belongs to an exam paper. Answer it in the exam room.');
}

async function assertReviewableRow(row) {
  if (!isExamRow(row)) return;
  const exam = row.examId ? await get('exams', row.examId).catch(() => null) : null;
  if (!exam || exam.pid !== row.pid || !exam.finishedAt) {
    throw examQuestionLocked('Solutions for this exam question open once the paper is submitted.');
  }
}

async function examFor(pid, examId) {
  const e = await get('exams', examId);
  if (!e || e.pid !== pid) return null;
  const viewedAt = Date.now();
  if (ensureExamClock(e, viewedAt)) await put('exams', e);
  const questions = [];
  for (const qid of e.questionIds) {
    const row = await get('questions', qid);
    if (!row) continue;
    questions.push(sanitize(row.payload, row));
  }
  return { id: e.id, title: e.title, year: e.year, durationMin: e.durationMin, createdAt: e.createdAt, finishedAt: e.finishedAt, score: e.score, total: e.total, questions, detail: e.detail || null, session: { ...examSessionView(e, viewedAt), pending: pendingView(e) }, markedBy: markedByOf(e), serverIssued: isServerPaper(e), ...(e.nsw ? { nsw: e.nsw } : {}), ...(e.generated ? { generated: true } : {}) };
}

/**
 * Store a paper the server has just issued — a practice paper or an NSW
 * paper (plan G4) — as this profile's open paper: its public questions, the
 * server's clock, and for an NSW paper its reading time and what it is.
 */
async function storeServerPaper(p, issued, { year, pathway, title, readingMin = null, nsw = null, generated = false }) {
  const examId = String(issued.id);
  const now = Date.now();
  const qids = [];
  try {
    for (const sq of issued.questions) {
      const row = paperRowOf(p.id, examId, sq, now);
      await put('questions', row);
      qids.push(row.id);
    }
  } catch (err) {
    await Promise.all(qids.map(id => del('questions', id).catch(() => {})));
    throw err;
  }
  const exam = {
    id: examId, pid: p.id, year, pathway, title, durationMin: issued.durationMin, questionIds: qids,
    createdAt: now, finishedAt: null, score: null, total: issued.total, detail: null,
    paperVersion: issued.paperVersion,
    ...(generated ? { generated: true } : {}),
    ...(Number.isFinite(Number(readingMin)) && Number(readingMin) > 0 ? { readingMin: Number(readingMin) } : {}),
    ...(nsw && typeof nsw === 'object' ? { nsw: {
      label: String(nsw.label || ''), markingNote: String(nsw.markingNote || ''), blueprintId: String(nsw.blueprintId || ''), course: String(nsw.course || ''),
      partial: nsw.partial === true, omittedOutcomes: namedOutcomes(nsw.omittedOutcomes)
    } } : {}),
    server: serverFieldOf(issued, await profileCloudAccountId(p.id).catch(() => null))
  };
  startExamClock(exam, localStartOf(issued, now));
  await put('exams', exam);
  noteReconciled(exam.id);
  return { exam: await examFor(p.id, examId) };
}

/** The device's row for one server-issued practice-paper question: the public payload only. */
function paperRowOf(pid, examId, sq, now, id = String(sq.id)) {
  const q = sq.payload;
  return {
    id, pid, subtopic: q.multipart ? sq.generator : (q.subtopic || sq.generator), difficulty: q.multipart ? 3 : (q.difficulty || sq.difficulty || 2),
    // No answer, step or trap is on this device.
    payload: q, mode: 'exam', examId, taskId: null, answered: 0, tries: 0, hintsUsed: 0, createdAt: now,
    examMarking: sq.marking, examServer: true,
    // The paper's section, as the server sealed it, so a result can be read by section.
    ...(sq.section != null ? { examSection: String(sq.section), examSectionLabel: String(sq.sectionLabel || '') } : {})
  };
}

/**
 * Store the server's result on a practice paper and record the evidence it
 * certifies. Each attempt carries the server's attempt id, so recording is
 * exactly-once here and is recognised when the event is pulled back by sync.
 */
async function adoptPaperResult(p, e, serverResult, { record = true } = {}) {
  const result = localResult(e, serverResult);
  const now = Date.now();
  const nQ = Math.max(1, e.questionIds.length);
  const detail = [];
  for (const d of result.detail) {
    const row = await get('questions', d.id);
    if (d.multipart) {
      detail.push({
        id: d.id, multipart: true, title: d.title, stem: d.stem, figure: safeFigure(d.figure),
        subtopicName: d.title, difficulty: d.difficulty, marks: d.marks, awarded: d.awarded, correct: d.correct, unanswered: d.unanswered,
        parts: (d.parts || []).map(pt => ({
          key: pt.key, prompt: pt.prompt, answerType: pt.answerType, mcqOptions: pt.mcqOptions,
          given: pt.given ?? '', correct: !!pt.correct, marks: pt.marks, awarded: pt.awarded, feedback: pt.feedback,
          answerText: pt.answerText, steps: pt.steps
        }))
      });
      if (row && !row.answered && !record) {
        row.answered = 1;
        row.serverReceipt = { authoritative: true, examId: e.server.examId, parts: (d.parts || []).map(pt => ({ key: pt.key, answerText: pt.answerText, steps: pt.steps || [] })) };
        await put('questions', row);
      } else if (row && !row.answered) {
        // A structured question is one piece of work with no single subtopic:
        // it earns XP and a history row, and moves no rating.
        row.answered = 1;
        row.serverReceipt = { authoritative: true, examId: e.server.examId, parts: (d.parts || []).map(pt => ({ key: pt.key, answerText: pt.answerText, steps: pt.steps || [] })) };
        await put('questions', row);
        // A structured question the account had already been shown the
        // solution of (the server's finding) is history and earns no XP.
        const xp = d.repeat === true ? 0 : Math.max(0, Number(d.awarded) || 0) * 6;
        const profile = (await get('profiles', p.id)) || p;
        profile.xp = (profile.xp || 0) + xp;
        await put('profiles', profile);
        const ms = Math.round((Number(result.summary?.totalMs) || 0) / nQ);
        // As in resolve(): a repeat is a question of the day, never a correct one.
        await bumpActivity(p.id, { correct: !!d.correct && d.repeat !== true, xp, ms }, now, timezoneOf(p));
        await add('attempts', {
          pid: p.id, questionId: row.id, subtopic: row.payload?.multipartId || row.subtopic, difficulty: 3,
          correct: d.correct ? 1 : 0, answerGiven: `${d.awarded}/${d.marks} marks`, ms,
          hintsUsed: 0, mode: 'exam', viaInk: false, ratingBefore: 0, ratingAfter: 0, createdAt: now,
          // The server's finding stays on the row, so it is never read as evidence.
          ...(d.repeat === true ? { repeat: true } : {})
        });
      }
      continue;
    }
    detail.push({
      id: d.id, subtopic: d.subtopic, subtopicName: SUBTOPIC_BY_ID[d.subtopic]?.name || SUBTOPIC_BY_ID[d.generator]?.name,
      difficulty: d.difficulty, prompt: d.prompt, answerType: d.answerType, mcqOptions: d.mcqOptions, figure: safeFigure(d.figure),
      given: d.given ?? '', correct: !!d.correct, unanswered: !!d.unanswered, feedback: d.feedback,
      marks: d.marks, awarded: d.awarded, partial: d.partial, working: d.working || null,
      solution: d.solution, ...(d.repeat === true ? { repeat: true } : {})
    });
    if (!row) continue;
    // `record: false` — a paper sat on another device: its evidence reaches
    // this one through the server's own graded-attempt events, once.
    if (record && d.attemptId) {
      // An exam answer that landed on a designed distractor is the same
      // evidence a practice one is, and under exam conditions it is better
      // evidence — so it is counted here too.
      await recordIndiaExamEvidence(row, row.payload, {
        correct: d.correct, given: d.given, ms: d.ms, feedback: d.feedback, evidenceKey: 'question', serverAttemptId: d.attemptId,
        repeat: d.repeat === true,
        trapWhy: !d.correct && d.feedback && (d.repairOpportunities || []).includes(d.feedback) ? d.feedback : null
      });
    }
    const settled = (await get('questions', d.id)) || row;
    settled.answered = 1;
    settled.serverReceipt = { authoritative: true, examId: e.server.examId, attemptId: d.attemptId || null, solution: d.solution };
    await put('questions', settled);
  }
  // An answer pending on handwriting that was not read says so on its line.
  markPendingLines(result, detail, e);
  Object.assign(e, { finishedAt: finishedAtOf(e, result), score: result.score, total: result.total, detail });
  e.final = serverFinal(e, { ...result, detail });
  delete e.responses;
  delete e.pendingFinish;
  await put('exams', e);
  if (!record) return [];
  const pct = Math.round(100 * e.score / Math.max(1, e.total));
  return checkBadges(p.id, { type: 'exam', pct }, now, timezoneOf(p));
}

// ── Dispatcher (same contract as the old fetch layer) ────────────────────────

// ── WP india-exams: evidence from India exam simulations ─────────────────────
// local/indiaExamBackend.js composes and marks CBSE/JEE/IOQM papers, but the
// evidence a sat paper produces — ratings, traps, activity, XP, the attempt
// row — is recorded through exactly the path every practice answer takes, so
// progress and the adaptive engine read exam outcomes without a second system.
export function examStepMeta(q) { return stepMetaFor(q); }

// `repeat` is the server's finding that the account had already been shown this
// item's solution before the paper was marked: the attempt is recorded, and
// earns no XP, rating, review or mastery (resolve()).
export async function recordIndiaExamEvidence(row, q, { correct, given, ms, feedback, evidenceKey, serverAttemptId = null, trapWhy = null, repeat = false } = {}) {
  const p = await requireProfile();
  if (!correct) {
    // A server-marked paper names the authored distractor explanation the
    // answer landed on; the device holds no trap list to look it up in.
    if (trapWhy) {
      const owner = evidenceKeyOf(row, q);
      await recordMisconception(p.id, row, q, owner, misconceptionIdForTrap(owner, trapWhy), misconceptionLabel(trapWhy));
    } else await recordTrap(p.id, row, q, feedback);
  }
  try {
    return await resolve(
      p, row, q, !!correct, given ?? '', Math.max(0, Number(ms) || 0), 'exam', false,
      // each exam part's attempt is queued for the cloud in its own transaction (§22)
      { evidenceKey: evidenceKey || 'question', syncQueue: true, ...(serverAttemptId ? { serverAttemptId } : {}), ...(repeat === true ? { repeat: true } : {}) }
    );
  } catch (err) {
    // Exam submission is replayable after an ambiguous interruption. The same
    // stable exam-part claim is a no-op; different parts use different claims.
    if (err?.code === 'ALREADY_RESOLVED' && err?.idempotent) return { idempotent: true };
    throw err;
  }
}

export async function finishIndiaExamEvidence(pct) {
  const p = await requireProfile();
  return checkBadges(p.id, { type: 'exam', pct: Number(pct) || 0 }, Date.now());
}

/**
 * Latest unresolved real-practice row matching this request. `resume` is an
 * explicit product-path flag: tests/tools that intentionally generate a bank of
 * unanswered questions can still ask for fresh rows, while the student UI never
 * silently throws away the question it was already working on.
 */
/**
 * Whether an unfinished practice row still answers the request being made, so
 * "resume" never hands back a question the current filters would not serve:
 *   · an Indian profile resumes only India rows on the requested track (a
 *     Class 12 JEE question does not reappear after the student moves to Class
 *     10 CBSE, nor an NSW row after a course change);
 *   · smart practice (no chapter named) resumes only chapters inside the
 *     profile's current class scope;
 *   · "past papers only" resumes only a previous-year question, because the
 *     filter claims every card under it came from a real exam.
 * A row outside the scope is left untouched (not discarded): it is still the
 * student's work and resumes when the matching filter is chosen again.
 */
function resumeInScope(profile, row, { track = null, pyqOnly = false, explicit = false } = {}) {
  if (pyqOnly && !row?.payload?.pyq) return false;
  if ((profile?.course || 'nsw') !== 'in') return !row?.india;
  if (!row?.india?.chapterId) return false;
  const trackId = cleanIndiaTrack(track || profile.indiaTrack, profile.year);
  if ((row.india.track || 'cbse') !== trackId) return false;
  if (explicit) return true;
  const { own, ahead } = indiaPracticeScope(trackId, profile.year);
  return [...own, ...ahead].some(c => c.id === row.india.chapterId);
}

async function resumableQuestion(profile, body = {}) {
  if (body?.resume !== true) return null;
  // A submission that was in flight when the app went away names its question.
  // That question comes back first — answered or not — so the card can replay
  // the submission under its idempotency key and show the student the one
  // verdict it produced, rather than leaving them to wonder whether it went
  // (§09). Only this profile's own practice rows qualify; a skipped one does not.
  // A request that names a difficulty resumes only a question at that level
  // (issue #408); the entitlement gate and the route both read this, so they
  // agree on whether the request is a resume.
  const namedLevel = namedDifficultyOf(body.difficulty);
  const atNamedLevel = r => namedLevel == null || Number(r.payload?.difficulty ?? r.difficulty) === namedLevel;
  if (body.pendingQuestionId) {
    const pending = await get('questions', String(body.pendingQuestionId)).catch(() => null);
    if (pending && pending.pid === profile.id && !pending.discardedAt && !pending.examId && !isExamRow(pending)
      && pending.mode !== 'rush' && pending.mode !== 'match' && (pending.answered || atNamedLevel(pending))) return pending;
  }
  const rows = await byIndex('questions', 'pid', profile.id);
  const taskId = body.taskId ? String(body.taskId) : null;
  const subtopic = body.subtopic ? String(body.subtopic) : null;
  const difficulty = body.difficulty !== undefined && body.difficulty !== null && body.difficulty !== ''
    ? Math.min(4, Math.max(1, Number(body.difficulty))) : null;

  const scope = { track: body.track, pyqOnly: body.pyqOnly === true, explicit: !!subtopic };
  const askedDotpoint = subtopic && body.dotpoint != null && body.dotpoint !== '' ? dotpointOfEntry(subtopic, body.dotpoint) : null;
  const candidates = rows.filter(r => {
    if (!r || r.answered || r.discardedAt || r.examId || r.mode === 'rush' || r.mode === 'match') return false;
    if (!atNamedLevel(r)) return false;
    if (taskId) return String(r.taskId || '') === taskId;
    if (r.taskId) return false;
    if (!resumeInScope(profile, r, scope)) return false;
    if (!subtopic) return r.mode === 'practice' || r.mode === 'review';
    const actual = r.india?.chapterId || r.payload?.subtopic || r.subtopic;
    // A topic is its entry: a question from either generator behind it resumes under it (engine/curriculum.js).
    if (entryIdOf(String(actual || '')) !== entryIdOf(subtopic)) return false;
    if (difficulty !== null && Number(r.difficulty) !== difficulty) return false;
    // A request that names a dot point resumes only a question that belongs to it, so choosing
    // a dot point on the practice page is answered with one from that dot point.
    if (askedDotpoint && !r.india && !dotpointsCredited(r.payload).includes(askedDotpoint.id)) return false;
    return true;
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return candidates[0] || null;
}

function resumedQuestionResponse(row) {
  return {
    question: sanitize(row.payload, row),
    reason: 'resume',
    // A pending submission's question can come back already answered (§09):
    // it is shown to give the student its verdict, not to be answered again.
    why: row.answered
      ? translate('msg.resume.answered')
      : translate('msg.resume.open'),
    resumed: true
  };
}

// ── Entitlement gates ────────────────────────────────────────────────────────
// The free tier (practice uncapped under value-2026-11, owner decision 2026-11-18 — 20 a
// day under the superseded d19-d20 — and one exam simulation per 30 days)
// and the Premium-only JEE Advanced track are enforced at the dispatcher, so a
// smart-practice call, a retry from History and a teacher task all meet the same
// rule on the same device-local counter. The route bodies stay pure builders.
// Nothing is counted until the route has actually produced a question or paper.

/**
 * Which India track a request will actually be served from.
 *
 * The gate has to ask the same question the route is about to answer, not what
 * the request looks like. A request with a `taskId` used to be exempt from the
 * JEE Advanced check on the grounds that a task is something a teacher set —
 * but the shipped Tasks page lets a student set their own, so "has a taskId"
 * bought the track for free. `null` means nothing on this request resolves to
 * an India track that needs checking.
 */
async function resolvedIndiaTrack(profile, key, body, params) {
  if (key === 'POST /history/:id/retry') {
    // A retry re-draws the question that is already in History, which keeps its
    // own track — including one earned during a subscription that has lapsed.
    const row = await get('questions', params?.id).catch(() => null);
    if (!row || row.pid !== profile.id || !row.india) return null;
    return cleanIndiaTrack(row.india.track, profile.year);
  }
  if (key !== 'POST /practice/next') return null;
  if (!body?.taskId) return cleanIndiaTrack(body?.track || profile.indiaTrack, profile.year);
  const task = await get('tasks', body.taskId).catch(() => null);
  const targets = Array.isArray(task?.targets) ? task.targets : [];
  if (!targets.length) return null;
  // A task serves one target per question and works through them in turn, so a
  // task holding a JEE Advanced target is a JEE Advanced task from the first
  // question: the gate reads the whole list rather than only today's slot.
  for (const target of targets) {
    const chapter = indiaChapter(target?.chapterId);
    const grade = (chapter && indiaChapterGrade(chapter)) || profile.year;
    if (cleanIndiaTrack(target?.track || profile.indiaTrack, grade) === 'jee-advanced') return 'jee-advanced';
  }
  return null;
}

async function entitlementGate(method, pattern, body, params) {
  const key = `${method} ${pattern}`;
  if (key === 'POST /practice/next' || key === 'POST /history/:id/retry') {
    const p = await requireProfile();
    const resuming = key === 'POST /practice/next' ? await resumableQuestion(p, body) : null;
    if (!resuming) await assertPracticeAllowed(p);
    if (!resuming && p.course === 'in' && await resolvedIndiaTrack(p, key, body, params) === 'jee-advanced') {
      await requireCapability(p, ENTITLEMENTS.JEE_ADVANCED);
    }
    return async result => {
      // A worked-solution question is not marked, so it is not a counted practice question.
      if (!result?.resumed && result?.question?.answerType !== 'manual') await recordPracticeServed(p);
      return { ...result, allowance: await practiceAllowance(p) };
    };
  }
  if (key === 'POST /exams') {
    const p = await requireProfile();
    // An exam is marked work, so it starts only for a signed-in account that
    // can reach the server now (online-only grading). The server issues the
    // paper and marks it (server/platform/exams.js); nothing is marked here.
    await requireCheckableSession(p.id);
    await assertExamAllowed(p);
    return async result => {
      await recordExamSimulation(p);
      return { ...result, allowance: await examAllowance(p) };
    };
  }
  return null;
}

/**
 * Why this question cannot be checked right now, as an error the card can act
 * on. Checking an answer, awarding marks and showing the solution all need a
 * verified, eligible, signed-in account, a connection, and a question the
 * server has issued (owner decision 2026-10-10: online-only grading). What the
 * student has typed or written is untouched and stays saved on the device.
 */
function checkUnavailable(reason, cause = null) {
  const known = {
    'sign-in': [401, 'SIGN_IN_TO_CHECK', translate('msg.check.signIn')],
    offline: [503, 'RECONNECT_TO_CHECK', translate('msg.check.offline')],
    unavailable: [503, 'QUESTION_CHECK_UNAVAILABLE', translate('msg.check.unavailable')],
    // Owner decision, 19 Nov 2026 (Prithagoras): the server answered with a fault of its own (a 500).
    fault: [503, 'SERVER_FAULT', translate('msg.check.fault')],
    // Opened with no connection: it was never the server's question.
    draft: [409, 'QUESTION_NOT_SERVER_ISSUED', translate('msg.check.draft')],
    expired: [409, 'QUESTION_PREPARED_EXPIRED', translate('msg.check.expired')]
  };
  // An eligibility refusal (email not verified, guardian consent pending,
  // account restricted) keeps the server's own code so the card names it.
  if (reason === 'refused' && cause?.code) {
    return Object.assign(new Error(cause.message || 'This account cannot check answers yet.'), { status: cause.status || 403, code: cause.code, beforeMarking: true });
  }
  const [status, code, message] = known[reason] || known.unavailable;
  // `beforeMarking` (H4): this refusal is proof that nothing was marked — the
  // server answered that it will not mark for this session or account, or the
  // question never was the server's. A lost connection or a fault proves
  // nothing by itself (the request may have left and been committed), so
  // 'offline' and 'unavailable' carry the mark only where a caller knows the
  // marking request was never sent (notMarked below).
  const proven = reason === 'sign-in' || reason === 'refused' || reason === 'draft' || reason === 'expired';
  return Object.assign(new Error(message), { status, code, ...(proven ? { beforeMarking: true } : {}) });
}

/**
 * Stamp an error raised at a point where the marking request provably had not
 * been sent. The card holds such a submission (practiceRecovery.js): it is
 * never sent again without the student pressing Submit. Anything not stamped
 * is "sent, outcome unknown" and stays in flight, to be replayed under the
 * same key so it lands as exactly one attempt.
 */
function notMarked(error) {
  if (error && typeof error === 'object') error.beforeMarking = true;
  return error;
}

const SERVER_MODES = ['practice', 'review', 'task', 'rush', 'match'];

/**
 * A server call that could not be made, as the reason a check is unavailable.
 * An answer the server did give — a finished question, a reused key, an
 * unreadable image — is the server's and passes through unchanged.
 */
function unreachable(cause) {
  if (cause?.status === 401) return checkUnavailable('sign-in', cause);
  if (cause?.status === 403 || cause?.status === 426) return checkUnavailable('refused', cause);
  // A server that answered with a 500 of its own is not "check your connection" (walk-through fix, Prithagoras).
  if (walkthroughFixes() && cause?.status >= 500 && cause.status !== 503 && cause?.code !== 'CLOUD_DISABLED') return checkUnavailable('fault', cause);
  if (cause?.code === 'CLOUD_DISABLED' || !cause?.status || cause.status >= 500 || cause.status === 429 || cause.status === 408) {
    return checkUnavailable('offline', cause);
  }
  return cause;
}
const viaServer = async call => { try { return await call(); } catch (cause) { throw unreachable(cause); } };

/** A locally generated question reduced to what a student may see unmarked. */
function draftQuestion(q) {
  return { ...publicQuestionFields(q), supportsSteps: !!stepMetaFor(q), criteriaCount: criteriaFor(q).length };
}

/**
 * A timed activity is marked answer by answer, so it starts only when marking
 * is possible: a linked account whose session the server accepts right now.
 * Refusing at the start is kinder than stopping a running clock.
 */
async function requireCheckableSession(pid) {
  if (!(await profileCloudAccountId(pid).catch(() => null))) throw checkUnavailable('sign-in');
  try { await cloud.me(); } catch (cause) { throw unreachable(cause); }
}

/**
 * Get the next question from the only place that can mark it.
 *
 * The device decides WHAT to practise (generator, difficulty, the dot point,
 * the misconception being worked on, what was seen recently); the server
 * decides WHICH question, with a seed the device never learns.
 *  · A signed-in account that reaches the server is issued the question.
 *  · Otherwise, if the server is reachable, the student is shown a prepared
 *    question and holds a sealed token the account binds after signing in.
 *  · With no connection the device shows one of its own as a draft to work
 *    on. A draft was never the server's, so it cannot be marked later.
 * Returns { q, fields, trapDelivered, repeat }; `fields` go on the row.
 */
/**
 * The course a server-issued request names: the profile's own (`in` for an
 * India profile, `nsw` for an NSW one). The server issues only its edition's
 * course and refuses any other (server/platform/editionBanks.js), so a
 * hard-coded 'in' left every NSW student on a Prithagoras server with
 * unmarkable drafts. A profile with no course, or a course no server issues,
 * names NSW.
 */
export function practiceCurriculumOf(profile) {
  // Only the two courses a server issues (editionBanks.js): any other course
  // the device knows (vic, qld, wa, sa, ib) is no server's, and names NSW.
  return profile?.course === 'in' ? 'in' : 'nsw';
}

/** The honest answer when the server issues nothing for what was asked: never a draft that cannot be marked. */
export function practiceNotOffered() {
  return Object.assign(new Error('There are no questions for this topic yet.'), { status: 409, code: 'PRACTICE_NOT_OFFERED' });
}
const SERVER_BANK_REFUSALS = new Set(['PRACTICE_BANK_OUTSIDE_CURRICULUM', 'PRACTICE_CONTENT_UNSUPPORTED']);

async function serveQuestion(pid, asked, localDraft) {
  const curriculum = practiceCurriculumOf(await get('profiles', pid).catch(() => null));
  let { generator, difficulty, mode, dotpoint = null, trap = null, aimed = false } = asked;
  // NSW: the request names only a cell the server issues (engine/nswOffer.js).
  // A level the server does not issue is moved to the nearest it does; a
  // generator it issues nothing from is refused here — and so is anything the
  // server itself refuses as outside its bank. Neither becomes a local draft:
  // a draft of a question the server will never issue can never be marked.
  const nsw = curriculum === 'nsw' && generator !== 'custom';
  if (nsw) {
    if (aimed && dotpoint) {
      // The device's own aim: the level the dot point's forms name, as before. A dot point with none is dropped (the topic is asked for).
      const own = nswIssuedForms(generator, dotpointOf(generator, dotpoint)?.forms);
      const base = nswOfferedCell({ generator, difficulty });
      if (!base) throw practiceNotOffered();
      difficulty = own.length ? nearestLevel(own, difficulty) : base.difficulty;
      if (!own.length) dotpoint = null;
    } else {
      const cell = nswOfferedCell({ generator, difficulty, dotpoint });
      // A dot point none of whose questions is its own is never answered with the topic's (launch QA 26 Nov 2026).
      if (!cell || cell.refused) throw practiceNotOffered();
      ({ difficulty, dotpoint } = cell);
    }
  }
  const body = {
    generator, difficulty, curriculum, mode: SERVER_MODES.includes(mode) ? mode : 'practice',
    avoid: recentlyServedContent(pid).filter(h => typeof h === 'string' && /^[a-zA-Z0-9:_-]{6,96}$/.test(h)).slice(0, 40),
    ...(dotpoint ? { dotpoint: String(dotpoint) } : {}),
    ...(dotpoint && aimed ? { aimed: true } : {})
  };
  const usable = q => q && typeof q.prompt === 'string' && q.prompt && typeof q.answerType === 'string';
  const linkedAccount = await profileCloudAccountId(pid).catch(() => null);
  if (linkedAccount) {
    try {
      const out = await cloud.issuePractice({ ...body, ...(trap ? { trap } : {}), account: linkedAccount });
      if (String(out?.accountId || '') === linkedAccount && out?.question?.id && usable(out.question)) {
        if (trap) await noteTrapSeek(pid, trap, out.trapDelivered === true);
        // A copy of content this account has already spent a try on starts with
        // that try spent; the card must say one try is left, as the server will.
        return { q: out.question, fields: { serverQuestionId: out.question.id, ...(out.triesLeft === 1 ? { tries: 1 } : {}) }, trapDelivered: out.trapDelivered === true, repeat: out.repeat === true };
      }
    } catch (cause) {
      // The server's own daily cap (#537), or a Premium gate, is the account's
      // answer for today: it is explained as such (FreeCapNotice), never worked
      // around with a prepared question or a draft the account could not have
      // marked anyway.
      const gate = serverGateRefusal(cause);
      if (gate) throw gate;
      if ((nsw || dotpoint) && SERVER_BANK_REFUSALS.has(cause?.code)) throw practiceNotOffered();
      // Owner decision, 19 Nov 2026: a year or course the server does not offer is refused, never drafted.
      if (cause?.code === 'COURSE_NOT_OFFERED') throw cause;
      /* not issuable right now: prepared or draft below */
    }
  }
  try {
    const out = await cloud.preparePractice(body);
    if (usable(out?.question) && typeof out.prepared === 'string' && out.prepared) {
      return { q: out.question, fields: { prepared: out.prepared, preparedExpiresAt: Number(out.expiresAt) || null }, trapDelivered: false, repeat: out.repeat === true };
    }
  } catch (cause) {
    if ((nsw || dotpoint) && SERVER_BANK_REFUSALS.has(cause?.code)) throw practiceNotOffered();
    if (cause?.code === 'COURSE_NOT_OFFERED') throw cause;
    /* no server: an offline draft */
  }
  // Requests cancelled because the page is navigating away fail exactly like a
  // dropped connection, and WebKit lets this code run on before the page goes.
  // A draft stored then could never be marked, though the student was online
  // all along: when the page has said it is leaving, wait — a page that really
  // unloads never gets here (client/src/local/pageLeaving.js).
  await settleIfLeaving();
  const local = localDraft(nsw ? { difficulty, dotpoint } : undefined);
  return { q: draftQuestion(local.q), fields: { draftOnly: true }, trapDelivered: false, repeat: !!local.repeat, local };
}

/**
 * The server's answer to "a question that can spring this slip", kept on the
 * ledger record. Only an issued question counts — a prepared or offline draft
 * never asked. TRAP_SEEK_GIVE_UP misses running mark the misconception
 * unreachable (it stops boosting its topic, adaptive.js); a delivery, or a
 * fresh sighting of the slip (ratingWithOccurrence), clears it.
 */
async function noteTrapSeek(pid, trap, delivered) {
  try {
    const st = await getRating(pid, trap.owner);
    const t = st?.traps?.[trap.key];
    if (!t) return;
    const misses = delivered ? 0 : Math.min(9, (Number(t.seekMisses) || 0) + 1);
    const next = { ...t, seekMisses: misses };
    if (!misses) delete next.seekMisses;
    if (delivered) delete next.unreachable;
    else if (misses >= TRAP_SEEK_GIVE_UP) next.unreachable = true;
    await putRating(pid, trap.owner, { ...st, traps: { ...st.traps, [trap.key]: next } });
  } catch { /* bookkeeping only: the question is still served */ }
}

/**
 * A prepared question becomes an issued one the moment it has to be checked:
 * the account the profile is linked to binds the sealed token, once. The row,
 * its id and its saved ink are unchanged. Throws the reason when it cannot be
 * issued; a draft made without a connection never can be.
 */
async function requireServerIssue(row) {
  if (row.serverQuestionId) return;
  const linkedAccount = await profileCloudAccountId(row.pid).catch(() => null);
  if (!row.prepared) throw checkUnavailable(row.draftOnly ? 'draft' : 'unavailable');
  if (!linkedAccount) throw checkUnavailable('sign-in');
  let out;
  // The request names the account it is for: a session that belongs to
  // another profile's account is refused by the server before the prepared
  // question is taken up, so it stays bindable by the right one.
  try { out = await cloud.issuePractice({ prepared: row.prepared, account: linkedAccount }); } catch (cause) {
    // Binding would make this a creditable question, and the account's free
    // day is used up (#537): the server refused, nothing is marked, the work
    // is kept, and the card says what ran out and when it comes back.
    const gate = serverGateRefusal(cause);
    if (gate) throw gate;
    if (cause?.code === 'PRACTICE_ACCOUNT_MISMATCH') throw checkUnavailable('sign-in', cause);
    if (cause?.status === 401) throw checkUnavailable('sign-in', cause);
    if (cause?.status === 403 || cause?.status === 426) throw checkUnavailable('refused', cause);
    if (cause?.code === 'CLOUD_DISABLED' || !cause?.status || cause.status >= 500 || cause.status === 429) throw checkUnavailable('offline', cause);
    throw checkUnavailable(cause?.status === 410 || cause?.status === 409 ? 'expired' : 'unavailable', cause);
  }
  // The session may belong to another profile's account on a shared iPad.
  if (String(out?.accountId || '') !== linkedAccount) throw checkUnavailable('sign-in');
  const q = out?.question;
  if (!q?.id || q.prompt !== row.payload?.prompt || q.answerType !== row.payload?.answerType) throw checkUnavailable('unavailable');
  row.serverQuestionId = q.id;
  if (out.triesLeft === 1) row.tries = Math.max(1, row.tries || 0);
  row.payload = q;
  delete row.prepared;
  delete row.preparedExpiresAt;
  await put('questions', row);
}

// P0 live receipt boundary. Persist the recognition token before sending a
// grade so a disconnect after COMMIT can retry with the identical payload.
async function revealOnServer(row) {
  if (!row.serverQuestionId) throw Object.assign(new Error('A live issued question is required.'), {
    status: 503, code: 'ONLINE_REVEAL_REQUIRED'
  });
  const receipt = await viaServer(() => cloud.revealPractice(row.serverQuestionId));
  if (receipt?.authoritative !== true || receipt.revealed !== true || receipt.resolved !== true ||
      receipt.questionId !== row.serverQuestionId || typeof receipt.attemptId !== 'string' ||
      !receipt.solution || !Number.isFinite(receipt.serverAcknowledgedAt)) {
    throw Object.assign(new Error('The server did not acknowledge the reveal.'), {
      status: 503, code: 'REVEAL_ACK_MISSING'
    });
  }
  certifiedPracticeMarks(receipt);
  return receipt;
}

// The /v1 JSON body limit is 1 MB (server/app.js). A picture shares the
// submission's body only when the two fit with room to spare; otherwise the
// picture is read by its own request, as before.
const SINGLE_REQUEST_BODY_CHARS = 960_000;

// The server's answers that mean "the picture was not read, so nothing was
// marked" when a submission carries its picture (server/platform/practice.js).
const READING_REFUSALS = new Set(['RATE_LIMITED', 'AI_ALLOWANCE_EXHAUSTED', 'PAID_CAPACITY_REACHED', 'PAID_CAPACITY_NOT_CONFIGURED',
  'RECOGNITION_FAILED', 'RECOGNITION_EMPTY', 'RECOGNITION_CORRECTION_INVALID', 'RECOGNITION_IMAGE_INVALID', 'RECOGNITION_READ_EXPIRED']);
const readingRefused = cause => READING_REFUSALS.has(String(cause?.code || '')) || /^HANDWRITING_/.test(String(cause?.code || ''));

/** A reading that failed, as the reason the answer was not checked — with the reader's own refusal kept beside it. */
function readerRefusal(cause) {
  const refusal = unreachable(cause);
  if (refusal && typeof refusal === 'object') {
    refusal.readerFailure = { code: cause?.code || null, status: cause?.status || null, resetAt: cause?.resetAt || null };
  }
  return refusal;
}

async function gradeOnServer(row, body, submissionId, requestDigest, { receiptFlow = false, keepOriginal = true } = {}) {
  if (!row.serverQuestionId || !submissionId) {
    throw notMarked(Object.assign(new Error('An online-issued question and stable submission are required to mark.'), {
      status: 503, code: 'ONLINE_GRADE_REQUIRED'
    }));
  }
  const earlier = row.pendingGrade;
  // Whether a marking request under this key may already have left this
  // device. Once one has, no later failure proves the answer was not marked.
  // (A send the server answered with its own refusal to mark is recorded as
  // `notSent` below: that one is known not to have been marked.)
  const sentBefore = earlier?.submissionId === submissionId && earlier.notSent !== true;
  if (earlier?.submissionId === submissionId && earlier.digest !== requestDigest) {
    throw Object.assign(new Error('This submission key belongs to another answer.'), {
      status: 409, code: 'SUBMISSION_ID_REUSED'
    });
  }
  const mode = earlier?.submissionId === submissionId ? earlier.mode
    : body.viaInk === true ? 'ink' : body.photo ? 'photo' : 'typed';
  let receipt = earlier?.submissionId === submissionId ? earlier.receipt : null;
  // The request bytes of an earlier send under this key, when there was one.
  const resend = earlier?.submissionId === submissionId && earlier.payload ? earlier.payload : null;
  // A handwritten or photographed answer was read when the student asked
  // (Read my answer / Read my photo, #440). Submit goes to the server in ONE
  // request (#506): the picture travels with the submission and the server
  // replays the reading the student asked for (paid: false — Submit never
  // buys a read; a picture never read is RECOGNITION_READ_EXPIRED, nothing
  // marked), writes the receipt (and the student's correction) with the mark
  // in one transaction. The reader still sees the picture alone. The receipt
  // sequence below is kept for a server that does not take a picture here,
  // a picture too large to share a request body, and a kept read that has
  // expired while the draft still holds its signed read receipt.
  let picture = null;
  // The student's original page, kept by the server with the mark (standard
  // #08, server/platform/originalWork.js): the pen samples the card built
  // before compacting the strokes, or — for a photo — the picture itself.
  let original = null;
  // Reading the handwriting or photo comes before marking and is not marking:
  // a failure anywhere in it means the answer was not sent to be marked. (It
  // runs only while no marking request under this key has been sent: after
  // one, the reading receipt is the one stored with it.)
  if (mode !== 'typed' && !receipt && !resend) try {
    const image = mode === 'ink'
      ? rasterizeInk(body.ink?.strokes)?.dataUrl
      : (await preparePhoto(body.photo))?.dataUrl;
    if (!image) {
      throw Object.assign(new Error('Your writing is safe, but the image cannot be read online. Please retry.'), {
        status: 422, code: 'RECOGNITION_IMAGE_REQUIRED'
      });
    }
    // Read on request (#440): the student pressed Read my answer / Read my
    // photo, saw the reading and confirmed or corrected it. Submit never buys
    // a read: the attested read replays the server's kept reading (or its
    // signed read receipt proves it), and a correction is sent explicitly.
    // The picture never travels with the marking request.
    const attested = mode === 'ink' ? body.ink?.attested : body.photoAttested;
    const workingChars = Array.isArray(body.steps) ? body.steps.join('\n').length : String(body.steps || '').length;
    if (mode === 'ink' && keepOriginal) {
      const carried = body.ink?.original;
      original = carried && typeof carried === 'object' && carried.kind === 'strokes' ? carried
        // A page restored from this device's draft has only its drawn points
        // (rounded, no timing): kept all the same, and marked as such inside
        // the format (CONDITIONED), never presented as raw pen samples.
        : await buildInkOriginal({ strokes: (body.ink?.strokes || []).map(s => ({ points: (s?.points || []).map(p => (Array.isArray(p) ? { x: p[0], y: p[1] } : p)) })) }).catch(() => null);
    }
    const originalChars = mode === 'ink' ? originalWireChars(original) : 0;
    if (receiptFlow !== true && image.length + originalChars + String(body.answer).length + workingChars + 2048 <= SINGLE_REQUEST_BODY_CHARS) {
      picture = image;
      // A photo's original is the picture this request already carries.
      if (mode === 'photo' && keepOriginal) original = await buildImageOriginal(image, { origin: isPdf(body.photo) ? 'pdf-page' : 'photo', samePicture: true }).catch(() => null);
    } else {
    // Without the picture in the body, a photo's original would not fit
    // beside it: it stays on this device (the reply says it was not kept).
    if (mode === 'photo') original = null;
    const read = await cloud.recognizePractice(row.serverQuestionId, mode, image, attested && typeof attested === 'object' ? attested : null).catch(cause => {
      throw readerRefusal(cause);
    });
    receipt = read?.receipt;
    if (!receipt || typeof read?.transcription?.text !== 'string') {
      throw Object.assign(new Error('The server did not issue a valid reading receipt.'), {
        status: 503, code: 'RECOGNITION_ACK_MISSING'
      });
    }
    // Student corrections cannot forge a provider receipt. The server saves
    // the original reading and the explicit correction under a second token.
    // A reading the reader doubted is NOT confirmed on the student's behalf (owner decision 19 Nov 2026): this
    // fallback path (a page too large to travel with the submission) cannot apply the line-by-line floor, so a
    // doubted reading is refused as an unreadable answer rather than marked.
    if (read.transcription.needsConfirmation === true && !(body.answerTyped === true)) {
      throw Object.assign(new Error('Pri could not read your final answer.'), { status: 200, code: 'FINAL_ANSWER_UNREADABLE' });
    }
    if (read.transcription.text !== String(body.answer) || read.transcription.needsConfirmation === true) {
      const corrected = await viaServer(() => cloud.confirmPracticeRecognition(row.serverQuestionId, receipt, String(body.answer)));
      if (!corrected?.receipt) throw new Error('The corrected reading was not acknowledged by the server.');
      receipt = corrected.receipt;
    }
    }
  } catch (cause) { throw notMarked(cause); }
  // Preserve the complete request bytes across uncertain acknowledgements.
  // A later UI timer value must not silently change a committed idempotency key.
  const payload = resend
    || {
        submissionId, answer: String(body.answer), mode, steps: body.steps,
        ms: body.ms, ...(receipt ? { transcriptionReceipt: receipt } : picture ? { image: picture } : {}),
        // Tutor help this device showed (the server marks what it served
        // itself; this covers the offline fallback). One-way: it can only
        // make the attempt count as supported.
        // (the live step coach also records its reads on row.assistance)
        ...(Number(row.tutorLevel) > 0 || row.assistance?.stepCoach?.reads > 0 ? { deviceHelp: true } : {}),
        // A final answer the student typed themselves, beside the picture (the reading floor judges the rest).
        ...(picture && body.answerTyped === true ? { answerTyped: true } : {}),
        ...(original ? { original } : {})
      };
  // `at` lets a sync pull tell a grade in flight from one abandoned after the
  // server committed it (cloudSyncRestore: issued-here events).
  // The device knows it has no connection: refuse here, before anything is
  // sent and before the row records a grade in flight.
  if (!sentBefore && globalThis.navigator?.onLine === false) throw notMarked(checkUnavailable('offline'));
  row.pendingGrade = { submissionId, digest: requestDigest, mode, receipt: receipt || null, payload, at: Date.now() };
  await put('questions', row);
  let acknowledged;
  try { acknowledged = await cloud.gradePractice(row.serverQuestionId, payload); } catch (cause) {
    // The server refused the ORIGINAL (it checks it before reading or marking
    // anything): the answer is still the student's to have marked. This same
    // press goes again under the same key without it; the page stays on this
    // device and the reply says the server did not keep it.
    // A server that does not take an original yet refuses the request by its
    // shape (PRACTICE_SUBMISSION_INVALID) before reading or marking anything:
    // the same press goes without it too.
    if (payload.original && !sentBefore && Number(cause?.status) >= 400 && Number(cause?.status) < 500 && keepOriginal
      && (/^ORIGINAL_/.test(String(cause?.code || '')) || cause?.code === 'PRACTICE_SUBMISSION_INVALID')) {
      row.pendingGrade = null;
      await put('questions', row).catch(() => {});
      return gradeOnServer(row, body, submissionId, requestDigest, { receiptFlow, keepOriginal: false });
    }
    if (typeof payload.image === 'string' && !sentBefore && Number(cause?.status) >= 400) {
      // A server that does not take a picture here yet refuses the request by
      // its shape, before reading or marking anything: use the receipt
      // sequence for this same press, under the same key.
      if (cause.status === 400 && cause.code === 'PRACTICE_SUBMISSION_INVALID' && receiptFlow !== true) {
        row.pendingGrade = null;
        await put('questions', row).catch(() => {});
        return gradeOnServer(row, body, submissionId, requestDigest, { receiptFlow: true, keepOriginal });
      }
      // The server no longer keeps the read the student asked for, but the
      // draft holds its signed read receipt: prove the read with it (no new
      // provider read), under the same key. Nothing was marked (409 comes
      // before marking). Without a receipt the student presses Read again.
      const attestedRead = mode === 'ink' ? body.ink?.attested : body.photoAttested;
      if (cause.status === 409 && cause.code === 'RECOGNITION_READ_EXPIRED' && receiptFlow !== true && attestedRead && typeof attestedRead === 'object') {
        row.pendingGrade = null;
        await put('questions', row).catch(() => {});
        return gradeOnServer(row, body, submissionId, requestDigest, { receiptFlow: true, keepOriginal });
      }
      // The reading failed or was refused (a limit, an allowance, a reader
      // that did not answer, nothing legible). The server answers these
      // before it marks, so the answer was not marked — exactly as when the
      // separate reading request failed — and the card can name the reason.
      if (readingRefused(cause)) {
        row.pendingGrade = { ...row.pendingGrade, notSent: true };
        await put('questions', row).catch(() => {});
        throw notMarked(readerRefusal(cause));
      }
    }
    // The server's own refusal to mark (no session, account not eligible) is
    // stamped by checkUnavailable. Beyond that, only a web build with no
    // server origin is known not to have sent anything: the transport refuses
    // before it opens a connection. A timeout, a dropped connection or a 5xx
    // is left unstamped — the request may have been marked.
    //
    // None of that is proof once an EARLIER send of this key may have been
    // marked (review 5, H4-1): the reply to press 1 was lost, press 2 meets a
    // 401 — the 401 says nothing about press 1. Then the refusal is NOT
    // stamped: the submission stays in flight under its key, and after
    // sign-in the same key is replayed and the stored first result comes back.
    const refusal = unreachable(cause);
    const proven = !sentBefore && (refusal?.beforeMarking === true ||
      (cause?.code === 'CLOUD_DISABLED' && !cause?.status && !nativeCloudAvailable()));
    if (proven) {
      notMarked(refusal);
      // This send is known not to have been marked; the reading receipt and
      // the request bytes are kept for the student's own next Submit.
      row.pendingGrade = { ...row.pendingGrade, notSent: true };
      await put('questions', row).catch(() => {});
    } else if (refusal && typeof refusal === 'object') delete refusal.beforeMarking;
    throw refusal;
  }
  // The server could not read the final answer line (its reading floor, ADR-0001 amendment 19 Nov 2026): nothing was
  // marked or recorded and no try was spent. The question stays exactly as it was; the card asks for the line again.
  if (acknowledged?.code === 'FINAL_ANSWER_UNREADABLE' && acknowledged.questionId === row.serverQuestionId) {
    row.pendingGrade = null;
    await put('questions', row).catch(() => {});
    throw Object.assign(new Error('Pri could not read your final answer.'), { status: 200, code: 'FINAL_ANSWER_UNREADABLE' });
  }
  if (acknowledged?.authoritative !== true || acknowledged.questionId !== row.serverQuestionId ||
      acknowledged.submissionId !== submissionId || typeof acknowledged.attemptId !== 'string' ||
      typeof acknowledged.correct !== 'boolean' || !Number.isFinite(acknowledged.serverAcknowledgedAt)) {
    throw Object.assign(new Error('The server did not confirm an authoritative mathematical grade.'), {
      status: 503, code: 'GRADE_ACK_MISSING'
    });
  }
  certifiedPracticeMarks(acknowledged);
  return acknowledged;
}

// The sync pull hands a server-marked attempt on a question this device was
// issued to the same resolution routine a submit uses (see cloudSyncRestore).
registerIssuedAttemptRecorder((pid, rowId, event) => withMutationLock(`question:${rowId}`, async () => {
  // Under the question's own lock, the one a submit holds from before it reads
  // the row until its last write: a pull and a submit on the same question
  // never interleave, and the row is read only once the lock is held.
  const profile = await get('profiles', pid).catch(() => null);
  const row = await get('questions', rowId).catch(() => null);
  if (!profile || !row || row.pid !== pid || row.serverQuestionId !== String(event.entityId || '')) return 'unsupported';
  if (row.answered) return 'duplicate';
  // A submit that got in first and is still waiting on the server records the
  // attempt itself; keep the event with the row in case it never does.
  if (row.pendingGrade && row.pendingGrade.notSent !== true && Date.now() - (Number(row.pendingGrade.at) || 0) < 2 * 60 * 1000) {
    if (row.deferredGrade?.event?.id !== event.id) await put('questions', { ...row, deferredGrade: { event, at: Date.now() } });
    return 'deferred';
  }
  const p = event.payload || {};
  // The receipt this device never received, rebuilt from the server's own
  // event. It carries the verdict and the marks; the solution was only in the
  // reply, so it is absent until the student opens the question again online.
  const receipt = {
    authoritative: true, questionId: row.serverQuestionId, attemptId: String(event.id), resolved: true,
    correct: p.correct === true, ...(p.revealed === true ? { revealed: true } : {}),
    marksEarned: p.marksEarned, marksPossible: p.marksPossible,
    serverAcknowledgedAt: Number(p.serverAcknowledgedAt) || Number(event.occurredAt) || Date.now(),
    ...(p.repeat === true ? { repeat: true } : {}), fromServerEvent: true
  };
  try { certifiedPracticeMarks(receipt); } catch { return 'unsupported'; }
  const pending = row.pendingGrade || null;
  row.serverReceipt = receipt;
  row.pendingGrade = null;
  delete row.deferredGrade;
  if (!receipt.correct) row.tries = Math.max(row.tries || 0, 1);
  try {
    await resolve(profile, row, row.payload, receipt.correct, receipt.revealed ? 'revealed' : String(pending?.payload?.answer ?? ''),
      Math.max(0, Number(pending?.payload?.ms) || 0), row.mode, pending?.mode === 'ink', {
        // The submission that was in flight when the reply was lost: a replay
        // of it now finds this verdict instead of colliding with the claim.
        submission: pending?.submissionId ? { submissionId: pending.submissionId, requestDigest: pending.digest, trapHit: null } : null,
        syncQueue: false
      });
  } catch (error) {
    if (error?.code === 'ALREADY_RESOLVED') return 'duplicate';
    throw error;
  }
  return { applied: true, xp: 0 };
}));

async function runGated(method, pattern, handler, body, params) {
  const key = `${method} ${pattern}`;
  const work = async () => {
    const settle = await entitlementGate(method, pattern, body, params);
    const result = await handler(body, params);
    return settle ? settle(result) : result;
  };

  if (params?.id && (
    key === 'POST /practice/:id/submit'
    || key === 'POST /practice/:id/reveal'
    || key === 'POST /practice/:id/solution'
    || key === 'POST /practice/:id/hint'
    || key === 'POST /practice/:id/help-plan'
    || key === 'POST /practice/:id/tutor'
    || key === 'POST /practice/:id/tutor/diagnose'
    || key === 'POST /practice/:id/tutor/line-check'
    || key === 'POST /practice/:id/tutor/step-coach'
    || key === 'POST /practice/:id/discard'
    || key === 'POST /practice/:id/misconception'
  )) return withMutationLock(`question:${params.id}`, work);

  // A Rush or Match answer is marked by the server and resolves its row with
  // a whole-row write, like a practice submit: it holds the same question lock
  // so a sync pull settling that row can never interleave with it.
  if (key === 'POST /rush/answer' && body?.id) {
    return withMutationLock(`question:${body.id}`, work);
  }

  if (key === 'POST /practice/next') {
    return withMutationLock(`next:${currentPid() || 'none'}`, work);
  }
  // One placement session per profile: start, answer and skip are serialised
  // so a double tap cannot record one question twice or fork the session.
  if (key.startsWith('POST /placement')) {
    return withMutationLock(`placement:${currentPid() || 'none'}`, work);
  }
  // An autosave and the final submit both rewrite the paper's row; serialised,
  // a save that read the paper before it was finalised can never write it back
  // over the finalised copy.
  if (params?.id && (key === 'POST /exams/:id/submit' || key === 'POST /exams/:id/responses')) {
    return withMutationLock(`exam:${params.id}`, work);
  }
  return work();
}

/** The same per-paper lock, for the India exam backend's own routes. */
export function withExamLock(examId, work) {
  return withMutationLock(`exam:${examId}`, work);
}

// The coded refusals a practice check uses, for starting and finishing a paper
// (local/serverExam.js, local/indiaExamBackend.js).
export { checkUnavailable };

export async function dispatch(method, path, body) {
  // exact match first
  // Own keys only: a path such as "/constructor" must never resolve to a
  // property inherited from Object.prototype and be called as a handler.
  // A GET may carry its parameters as a query string; they reach the handler
  // as its body, the way a POST's do.
  const qAt = typeof path === 'string' ? path.indexOf('?') : -1;
  if (qAt >= 0) {
    const query = Object.fromEntries(new URLSearchParams(path.slice(qAt + 1)));
    path = path.slice(0, qAt);
    body = method === 'GET' ? { ...query, ...(body || {}) } : body;
  }
  const exactKey = `${method} ${path}`;
  const exact = Object.hasOwn(routes, exactKey) && typeof routes[exactKey] === 'function' ? routes[exactKey] : null;
  if (exact) return runGated(method, path, exact, body, {});
  // parameterised match
  for (const key of Object.keys(routes)) {
    if (typeof routes[key] !== 'function') continue;
    const [m, pattern] = key.split(' ');
    if (m !== method || !pattern.includes(':')) continue;
    const pp = pattern.split('/');
    const aa = path.split('/');
    if (pp.length !== aa.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(':')) params[pp[i].slice(1)] = aa[i];
      else if (pp[i] !== aa[i]) { ok = false; break; }
    }
    if (ok) return runGated(method, pattern, routes[key], body, params);
  }
  throw Object.assign(new Error(`No local route for ${method} ${path}`), { status: 404 });
}
