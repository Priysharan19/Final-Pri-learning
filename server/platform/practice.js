// Pri Learning — V1 authoritative online practice grading.
//
// No caller-supplied answer key, mark or question body is ever authoritative.
// The server regenerates and escrows its own canonical question, then commits
// a deterministic grade and its progress effect in one account-scoped
// transaction. A timeout after COMMIT is recovered with the same submission
// idempotency key, not a second attempt. No AI model decides correctness.
//
// Storage uses existing idempotency_keys and learning_events, requiring no
// unapproved production Postgres DDL. Old clients are not authorised to treat
// their offline grades as server grades. The client transport integration is
// a separate mandatory release gate.
import { interpretAfterStepCheck, reportWithInterpretation } from './lineInterpreter/overlay.js';
import { adoptProved } from '../../client/src/engine/provedLines.js';
import { aiLineCheckEnabled, runAiLineCheck, applyAiLineCheck } from './aiLineCheck/index.js';
import { reserveLineCheck } from './aiLineCheck/budget.js';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { asyncRouter, asyncHandler } from './asyncRouter.js';
import { asStore } from './store.js';
import { nextSyncCursor, syncLockKey } from './db.js';
import { requireSession, requireVerifiedEmail, requireRole, rateLimit, consumeRateLimit, sessionFromRequest, sha256 } from './security.js';
import { encryptDeliveryToken, decryptDeliveryToken } from './deliveryCrypto.js';
import { opaqueContentId, opaqueContentHash, contentSeenEvidence, markContentSeen, contentTried, markContentTried, markContentIssued, issuedKeyOf, seenAmong, seenKeysOf, triedKeysOf, repeatEvidenceOf } from './contentSeen.js';
import { misconceptionIdForTrap, misconceptionIdForDiagnosis, misconceptionById } from '../../client/src/engine/misconceptions.js';
import { slipHint } from '../../client/src/engine/slipHint.js';
import { cleanLatex, safeLatexLines } from '../../client/src/engine/texSafe.js';
import { slipPatterns } from '../../client/src/engine/slipPattern.js';
import { nswContentTrusted } from '../../client/src/engine/nswOffer.js';
import { misconceptionLabel } from '../../client/src/engine/adaptive.js';
import { HINT_RUNGS, buildHintLadder, ladderAvailable, ladderEvidence, markWeightAfter, nextRungAfter, rungLevelOf } from '../../client/src/engine/hintLadder.js';
import { dueDotpoints, reviewStateFromAttempts } from '../../client/src/engine/reviewQueue.js';
import { spacedSchedule, LADDER_DAYS, MISS_DROP } from '../../client/src/engine/spacedReview.js';
import { buildNotebook, firstErrorOf, isMistake } from '../../client/src/engine/mistakeNotebook.js';
import { PUBLIC_QUESTION_FIELDS } from '../../client/src/engine/publicQuestion.js';
import { CONTENT_VERSION, UNVERSIONED_TOKEN_CONTENT_VERSION } from '../../client/src/engine/contentIdentity.js';
import { consentState, consentBlockerCode } from './guardianConsent.js';
import { loadAllBanks, loadBanksFor, generateQuestion as generateGeneratorQuestion } from '../../client/src/engine/generators/index.js';
import { ensureQbank, qbankDraw, qbankServes, qbankVersion } from './qbankPack.js';
import { readBankFigure, FIGURE_HEADERS } from './qbankFigures.js';
// The marker itself (checkAnswer, stepCheck, methodMarks) is never called on
// this thread: markerOps.js holds the operations and markerPool.js runs them in
// worker threads under a hard deadline. Only the two pure rubric helpers
// below, which read the server's own question and run no student text through
// the engine, are used directly here.
import { stepMetaFor, marksPossibleFor, practiceMarksEarned, lineLevelFeedback } from './markerOps.js';
import { LINE_CHECKS_PER_QUESTION, LINE_CHECK_WINDOW_MS, lineCheckFeatureEnabled, tutorDailyLimit } from './tutor.js';
import { markRowsFor } from './markRows.js';
import { schemePay, stepMarksOpen } from './schemeAward.js';
import {
  markerPool, markerCooldownUntil, recordMarkerKills, sendMarkerCooldown, sendMarkerBusy,
  MARKING_TOO_COMPLEX, MARKING_BUSY, TOO_COMPLEX_MESSAGE, WORKING_NOT_READ_NOTE
} from './markerPool.js';
import { authoredRegion, formatRegion, formatMatrix, formatVector, formatComplex } from '../../client/src/engine/answer-forms.js';
import { transcribeHandwriting, validateImage, HandwritingProviderError, providerStaticStatus } from './handwritingProvider.js';
import { applyReadingFloor } from './readingFloor.js';
import { recognitionOpsFor, sendRecognitionRefusal } from './recognitionOps.js';
// The free plan's daily cap is decided here, per account, where a creditable
// question is issued (#537): practiceAllowance.js reads the server's own
// entitlement record and its own count, inside the issue transaction.
import { practiceAllowanceVerdict, practiceModeCounted, premiumContentRefusal, recordPracticeIssue, refusePracticeCap, refusePremiumContent } from './practiceAllowance.js';
import { timePhase } from './requestTiming.js';
import { verifyReadReceipt } from './readReceipt.js';
// The server's edition decides which banks are issued (editionBanks.js):
// Priyabhata the India curriculum's (D15, indiaBanks.js), Prithagoras the NSW
// banks that passed their gates (nswBanks.js). Never a request field.
import { bankPolicy, sealForEdition, FINAL_ANSWER_MARKING } from './editionBanks.js';
import { courseAllowedForTests } from './indiaBanks.js';
import { serverEdition, hintsAreFree, editionOffering } from './edition.js';
import { subtopicOfferedIn } from '../../client/src/engine/offeringRules.js';
import { serverEntitlementCapabilities } from './entitlements.js';
import { PYQ_RECORDS } from '../../client/src/engine/pyq/pyqArchive.js';
import { pyqPayload } from '../../client/src/engine/pyq/pyqSchema.js';
import { JEE_BAND_IDS, jeeBandCatalog, jeeBandRecords } from '../../client/src/engine/pyq/jeeBands.js';
import { OriginalRefused, keepOriginal, originalProof, parseOriginal } from './originalWork.js';
import { figureHasExternalRef } from './figureRefs.js';
import { activeArm, activeExperiments, experimentStamp } from './experiments.js';
import { buildHelpPlan, causeFromWork, helpPlanBodyError, HELP_PLAN_ATTEMPTS, TUTOR_POLICY_EXPERIMENT, TUTOR_POLICY_VERSION, tutorPolicyServerEnabled } from './helpPlan.js';
import { deriveSupport, helpRecordsFor, markHelp } from './attemptSupport.js';

const MAX_AGE = 90 * 24 * 60 * 60 * 1000;
const ID = /^[a-zA-Z0-9_-]{8,100}$/;
const UUID = /^[0-9a-f-]{36}$/i;
// Every authored generator the client can serve is issuable: with online-only
// grading a question the server refuses to issue could never be checked. The
// name is only a lookup key; an unknown one fails generation with 422.
const AUTHORED_BANK = /^[a-z][a-z0-9]{0,11}-[a-z0-9][a-z0-9-]{1,95}$/;
const ISSUE_FIELDS = new Set(['generator', 'difficulty', 'seed', 'curriculum', 'mode', 'prepared', 'avoid', 'trap', 'dotpoint', 'aimed', 'written', 'account', 'band', 'worked']);
// F7: practice of official JEE questions by length-of-working band (jeeBands.js).
// Premium, decided by the server's entitlement record before anything is drawn.
export const JEE_BAND_CAPABILITY = 'premium-exams';
const JEE_PYQ = /^pyq-jee-(main|advanced)-[a-z0-9-]+$/;

/** The band's own pick: one of its records, chosen by the question's seeded rng. */
function bandPick(request) {
  if (!request.band) return null;
  const rows = jeeBandRecords(PYQ_RECORDS, request.generator, request.band);
  return rng => pyqPayload(rows[Math.floor(Math.max(0, Math.min(0.999999999, Number(rng()))) * rows.length)]);
}
const PREPARE_FIELDS = new Set(['generator', 'difficulty', 'curriculum', 'mode', 'avoid', 'dotpoint', 'aimed']);
const PRACTICE_MODES = ['practice', 'review', 'task', 'rush', 'match', 'placement'];
// One answer settles the question in these modes.
const ONE_TRY_MODES = ['rush', 'match', 'placement'];
// The placement check is diagnostic evidence, not practice: its verdicts are
// the server's, but it writes no attempt, so it can never count as progress.
const recordsProgress = q => q._practiceMode !== 'placement';
// A prepared question is shown to a student who has not signed in yet. Its
// seed travels only inside an encrypted, expiring token that one account can
// bind once; the device never learns the seed and so cannot compute the answer
// from the bundled generators any faster than by solving the question.
const PREPARED_TTL = 12 * 60 * 60 * 1000;
const PREPARED_CONTEXT = 'practice-prepared-v1';
// How many questions the server draws before it gives up on a fresh one. It
// used to be a flat twelve whatever was being avoided, so on a cell whose pool
// is small the picker gave up on a fresh item it could still have found and
// the student was handed a repeat (issue #540). The server does not know the
// pool; it knows how many items, k, it is avoiding — and while a fresh item
// exists at all, the pool holds at least k + 1. When a generator draws its
// items about evenly, every draw therefore finds a fresh one with chance at
// least 1 / (k + 1), and fourteen draws per such chance (≈ ln 10^6) miss a
// surviving fresh item below once in a million for any pool size — the last
// of twelve as surely as the eleventh of thirty. An item a generator reaches
// from few seeds can still be missed more often; the student is then served a
// repeat flagged as one, never one passed off as new. The budget is spent
// only when the cell is nearly exhausted: a draw that is fresh ends the seek.
// Capped at 300 draws (the shipped client's 20-item window, k ≤ 20, stays
// below the cap at 294). A draw costs ~0.025 ms on the median cell; measured
// on a development machine, a request that spends the whole cap costs ≈20 ms
// on the slowest India cells (c12-applications-integrals, ~0.06 ms a draw)
// and up to ≈50–60 ms on the slowest cell a client's 60-hash avoid list can
// exhaust (y9-algebra at D4, ~0.16 ms a draw), against at most 12 draws
// before. The practice-issue and practice-prepare rate limits bound how often
// one account can make the server spend it. A pool genuinely smaller than the
// window is served a flagged repeat, as before.
const SEEK_TRIES = 12;                   // the floor: a trap or a written form is sought at least this far
const SEEK_TRIES_PER_FRESH_CHANCE = 14;  // ≈ ln(10^6)
const SEEK_TRIES_CAP = 300;
// A requested dot point is sought at least this far. Some cells draw a form of a sibling dot point on most seeds
// (the least on-target cell, me11-comb.3 at D4, lands on its dot point on about one draw in nine), which 12 draws
// would miss one time in four; 120 misses it about once in 10^6.
const DOTPOINT_SEEK_TRIES = 120;
export const seekBudget = avoided => Math.min(SEEK_TRIES_CAP, Math.max(SEEK_TRIES, SEEK_TRIES_PER_FRESH_CHANCE * (Math.max(0, avoided | 0) + 1)));
const CONTENT_HASH = /^[a-zA-Z0-9:_-]{6,96}$/;
const DOTPOINT = /^[a-zA-Z0-9._:-]{1,80}$/;
// A caller-chosen seed makes a question predictable, so the product never
// sends one: the server picks it. Fixed seeds exist only for the test suites,
// which need the same question twice; they are honoured in NODE_ENV=test and
// nowhere else, and a suite can switch them off to exercise the real contract.
const fixedSeedsAllowed = env => env.NODE_ENV === 'test' && env.PRI_PRACTICE_SERVER_SEEDS_ONLY !== '1';
const GRADE_FIELDS = new Set(['submissionId', 'answer', 'mode', 'steps', 'transcriptionReceipt', 'ms', 'image', 'deviceHelp', 'original', 'answerTyped']);
// One reading per request to /recognize, and per submission that carries its
// own picture: the two share this bucket, so the one-request Submit cannot be
// used to read more pictures an hour than the receipt route allows.
const RECOGNIZE_LIMIT = Object.freeze({ limit: 120, windowMs: 60 * 60 * 1000 });
const RECOGNITION_FIELDS = new Set(['image', 'mode', 'receipt', 'text']);
const CORRECTION_FIELDS = new Set(['text']);
const PUBLIC_Q = PUBLIC_QUESTION_FIELDS;

const digest = input => createHash('sha256').update(JSON.stringify(input)).digest('hex');
const reject = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const unknown = (value, allowed) => Object.keys(value).filter(key => !allowed.has(key));
const limitedText = (s, n) => typeof s === 'string' && s.length <= n && !/[\u0000-\u0008\u000b\u000e-\u001f]/.test(s);
let banksReady;
const ensureBanks = () => { if (!banksReady) banksReady = loadAllBanks().catch(e => { banksReady = null; throw e; }); return banksReady; };
// The author's question bank (qbankPack.js) is mixed into the practice of the subtopic and dot point each of its questions is placed at
// (qbankDotpoints.js): a seed is either an authored question's turn or a generator's, by the pack's mix rule. With no pack loaded (and
// on every edition but Prithagoras) qbankDraw is null and this is generateQuestion unchanged. A picked item (a past-paper cell) and a
// request that names `bank: false` (a timed paper) never draw from the bank.
// `bank` is true, false, or the Set of authored question ids this seek has already found stale (resolved, or just served): those are not
// drawn again, so once the pool is used the seek is answered by the generators.
// `manual`: a worked-solution question (no key, no mark) may be this draw (qbankPack.js MANUAL_TURNS). Only an account's own seek says so, and only
// when the last question it was dealt was not one; a prepared (signed-out) question never is, nor a timed paper, Rush, Match or the placement check.
const generateQuestion = (generator, difficulty, seed, dotpoint, pick, bank = true, manual = false) => (bank && !pick && qbankServes(generator)
  ? qbankDraw(generator, difficulty, seed, dotpoint ?? null, bank instanceof Set ? bank : null, { manual: manual === true }) ?? generateGeneratorQuestion(generator, difficulty, seed, dotpoint, pick)
  : generateGeneratorQuestion(generator, difficulty, seed, dotpoint, pick));
const ensureQbankFromEnv = () => ensureQbank();
// Rush and Match are one-line, timed rounds: an authored question (up to six marks, a working to show) is not dealt in them, nor in a timed paper.
// The placement check is a diagnostic of what the student knows: it is composed from the generators alone, as a timed paper is.
const bankAllowed = request => request.bank !== false && request.mode !== 'rush' && request.mode !== 'match' && request.mode !== 'placement';
// A worked-solution question (no key, no mark) is dealt only in plain practice (by topic or dot point): not in review, task, Rush, Match, the placement check or a timed paper.
export const manualAllowed = request => request.allowManual === true && request.mode === 'practice' && bankAllowed(request);

// ── What an open question may be told about its working ─────────────────────
// A practice question allows two tries. Until it resolves, the reply to a
// wrong try carries NOTHING derived from the answer key about the working:
// no step report, no first mistake, no diagnosis, no per-line marks, no method
// marks, and no feedback that depends on the lines. Any verdict on any line is
// a test of a candidate answer — `2t = 6` is right exactly when t is 3, and a
// ladder of `abs(t - c) = t - c` lines breaks one line after the answer — so
// no choice of which lines to judge is safe, and none is judged. The working
// is not even checked: it is checked, and its method marks are paid, by the
// reply that resolves the question (a correct answer or the second try).
// Nothing is lost by waiting; an unresolved try commits no mark.
const OPEN_WORKING = 'Your working is checked when this question is finished.';
const OPEN_FEEDBACK = {
  workingOnly: `There is no final answer here. ${OPEN_WORKING}`,
  working: OPEN_WORKING
};

// Working arrives as one text or as lines. Either way it is at most this many
// characters in all: the lines are checked inside the account's transaction,
// and an array of 100 lines of 1000 characters was 92 KB of polynomial to
// expand while every other request waited.
const MAX_WORKING_CHARS = 8000;
const MAX_WORKING_LINES = 100;
const MAX_WORKING_LINE_CHARS = 1000;
function acceptableWorking(steps) {
  if (steps === undefined || steps === null) return true;
  if (typeof steps === 'string') return limitedText(steps, MAX_WORKING_CHARS);
  if (!Array.isArray(steps) || steps.length > MAX_WORKING_LINES) return false;
  let total = Math.max(0, steps.length - 1);          // the line breaks that join them
  for (const line of steps) {
    if (!limitedText(line, MAX_WORKING_LINE_CHARS)) return false;
    total += line.length;
    if (total > MAX_WORKING_CHARS) return false;
  }
  return true;
}

// What a device may know a question by (`opaqueContentId`, `opaqueContentHash`)
// and what an account has already been shown the solution of or spent a try on
// (`contentSeen`, `contentTried`) have ONE definition, in contentSeen.js, shared
// with the examination router. A later copy of the same content — however it
// comes to be issued, and whatever order its options are dealt in — is a
// repeat once its solution has been shown: it is marked like any question, and
// its receipt and attempt say it is not new work.
//
// Tries follow the content too. A question allows two tries; were they counted
// per issued copy alone, each fresh copy of one question would be a free,
// unrecorded guess with feedback. So a try spent on any copy is spent on every
// copy of that content the account holds or is later issued, until the content
// resolves. `triesLeft: 1` on an issue response says so, so the card is honest
// about the copy it shows; a copy with both tries in hand says nothing.

// The curriculum identity sealed with a question (editionBanks.js), as its
// attempt records it: jurisdiction, syllabus id and version, outcome codes
// (ADR-0002 decision 7). Absent on an edition that seals none.
const curriculumOf = q => (plain(q?._curriculum) ? { curriculum: q._curriculum } : {});
// The item family an experiment's outcome analysis compares: the generator.
const generatorOf = q => (typeof q?._generator === 'string' && q._generator ? q._generator : (typeof q?.subtopic === 'string' ? q.subtopic : null));

// The aggregate mark rows of a question limited to its final answer carry no
// method row: there is no method mark to report, awarded or not.
function finalAnswerRows(q, rows, schemePaid = false) {
  // Sealed final-answer-only, or an approved-scheme question the scheme is not paying: no method row, awarded or not.
  if (!rows || !rows.method || (q._marking !== FINAL_ANSWER_MARKING && !(typeof q._methodScheme === 'string' && !schemePaid))) return rows;
  const { method, ...rest } = rows;
  return rest;
}

function safeQuestion(id, q, env = process.env) {
  const publicQ = { id, supportsSteps: !!stepMetaFor(q),
    criteriaCount: marksPossibleFor(q) };
  // Only when the server will actually pay step marks on this question (stamped, a paying mode, the switch on): the device says so before the answer.
  if (stepMarksOpen({ q, env })) publicQ.stepMarks = true;
  for (const k of PUBLIC_Q) if (Object.hasOwn(q, k)) publicQ[k] = q[k];
  // A worked-solution question (qbankPack.js): nothing marks it, so it says no marks and no step support before it is revealed.
  if (q.answerType === 'manual') { delete publicQ.criteriaCount; publicQ.supportsSteps = false; publicQ.worked = true; }
  // An author-bank question carries the rungs its importer chose and none else: with none, the device is told no hint is offered (no control, no panel).
  if (q.ladder && typeof q.ladder === 'object' && !ladderAvailable(q)) publicQ.hintsOffered = false;
  if ('contentId' in publicQ) publicQ.contentId = opaqueContentId(q.contentId);
  if ('contentHash' in publicQ) publicQ.contentHash = opaqueContentHash(q.contentHash);
  return publicQ;
}

// Release only after the server has committed a final resolution. This must
// never be present on an unresolved or newly issued public question.
/**
 * One solution of a 'set' key as the student reads it. A rational solution
 * keyed as a float (4/3 -> 1.3333333333333333) is shown as the fraction the
 * question asks for; anything that is not within 1e-9 of a fraction with a
 * denominator of at most 12 is left as authored.
 */
function setValueText(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || Number.isInteger(v)) return String(v);
  for (let d = 2; d <= 12; d++) {
    const n = Math.round(v * d);
    if (Math.abs(v - n / d) < 1e-9) return `${n}/${d}`;
  }
  return String(v);
}

function answerTextFor(q) {
  const a = q.answer || {};
  switch (q.answerType) {
    case 'mcq': return q.mcqOptions?.[a.correctIndex] ?? '';
    case 'numeric':
      if (typeof q.answerDisplay === 'string') return q.answerDisplay;   // an author-bank question (qbankPack.js): the fraction its decimal key is
      if (a.canonicalInput) return a.canonicalInput;
      if (a.simplestFraction) return a.simplestFraction.n + '/' + a.simplestFraction.d;
      if (a.surdForm) return (a.surdForm.k === 1 ? '' : a.surdForm.k) + '√' + a.surdForm.r;
      return (q.answerPrefix ? q.answerPrefix + ' ' : '') + a.value + (q.answerSuffix ? ' ' + q.answerSuffix : '');
    case 'expression': return a.expr || '';
    case 'set': return Array.isArray(a.values) ? a.values.map(setValueText).join(', ') : '';
    case 'point': return '(' + a.x + ', ' + a.y + ')';
    case 'ratio': return a.a + ' : ' + a.b;
    case 'working': return a.canonicalWorking || '';
    case 'interval': {
      const region = authoredRegion(a);
      return region ? formatRegion(region, a.variable || 'x') : (a.region || '');
    }
    case 'matrix': return Array.isArray(a.rows) ? formatMatrix(a.rows) : '';
    case 'vector': return Array.isArray(a.components) ? formatVector(a.components) : '';
    case 'complex': return Number.isFinite(Number(a.re)) && Number.isFinite(Number(a.im)) ? formatComplex({ re: Number(a.re), im: Number(a.im) }) : '';
    // The authored sentence for the features a sketch states (graph-sketch forms write it from the numbers shown).
    case 'graph-sketch': return typeof a.text === 'string' ? a.text : '';
    default: return '';
  }
}

function solutionFor(q, sketch = null, scheme = null) {
  const steps = q.steps || [];
  const marks = marksPossibleFor(q);
  const keySteps = steps.filter(s => !/^(check|note|bonus)/i.test(s.h)).slice(0, marks);
  // A question limited to its final answer (editionBanks.js) states one
  // criterion: no row may suggest a step of the working earned or lost a mark.
  // The scheme's own criteria only while the scheme is actually paying this question; otherwise exactly what a sealed question says.
  const criteria = scheme?.paid ? scheme.items.map(i => ({ mark: i.marks, text: i.text }))
    : q._marking === FINAL_ANSWER_MARKING || typeof q._methodScheme === 'string'
    ? [{ mark: marks, text: 'Correct final answer' }]
    : keySteps.length
      ? keySteps.map((step, i) => ({ mark: 1, text: i === keySteps.length - 1
        ? step.h + ', leading to the correct answer' : step.h }))
      : [{ mark: 1, text: 'Correct final answer' }];
  return { steps, answerText: answerTextFor(q), criteria, solutionText: q.solutionText,
    // A sketch question: the function the graph is of (the prompt states it) and, once the student has answered, the marker's
    // verdict on each feature (graphFeatures.sketchVerdicts). Only a resolved reply reaches here.
    ...(q.answerType === 'graph-sketch' && q.answer?.graph?.spec ? { sketch: { spec: q.answer.graph.spec, ...(sketch || {}) } } : {}) };
}

/**
 * Server-side tutor grounding for one issued question (server/platform/tutor.js).
 *
 * The escrowed question is read for THIS account only: another account's
 * question id is indistinguishable from an id that never existed (null). What
 * comes back never leaves the server — it is the material the tutor guard
 * checks a model's reply against, not a response body. `workEvidence` runs the
 * deterministic Step Check on the student's own lines, so the device's word
 * about which lines are verified is never trusted for an issued question.
 */
export async function issuedQuestionForTutor(db, accountId, questionId, now = Date.now()) {
  db = asStore(db);
  if (typeof questionId !== 'string' || !UUID.test(questionId)) return null;
  const sealed = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?",
    [accountId, questionId, now]);
  if (!sealed) return null;
  let q;
  try { q = JSON.parse(sealed.response_json); } catch { return null; }
  const completed = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?",
    [accountId, questionId]);
  return {
    resolved: !!completed,
    mode: q._practiceMode || 'practice',
    version: String(q.contentVersion || q.version || 1),
    prompt: String(q.prompt || ''),
    // A step figure is SVG authored with the question; the client sanitises it
    // (sanitizeFigure) before it is ever rendered.
    // A figure that references anything outside itself is dropped here too.
    steps: (q.steps || []).map(step => (typeof step?.figure === 'string' && step.figure && step.figure.length <= 60000 && !figureHasExternalRef(step.figure)
      ? { h: String(step?.h ?? ''), d: String(step?.d ?? ''), figure: step.figure }
      : { h: String(step?.h ?? ''), d: String(step?.d ?? '') })),
    answerText: String(answerTextFor(q) ?? ''),
    hints: Array.isArray(q.hints) ? q.hints.filter(h => typeof h === 'string') : [],
    // Runs in the marker pool, never on this thread. A Step Check that is cut
    // off at its deadline, refused because the pool is busy, or skipped
    // because the account is cooling down says nothing: no line is verified
    // and no line is the first mistake — "the checker's silence is not
    // evidence", exactly as when the engine threw.
    async workEvidence(lines) {
      const silent = { firstBreak: -1, verifiedLines: 0, misconception: null };
      // Silence because the check did not RUN (cooldown, busy pool, deadline)
      // is marked `unchecked`, so a caller can say "couldn't check your working
      // this time" instead of showing nothing — or, worse, implying the lines
      // were checked and held. It is still no evidence about any line.
      const unchecked = { ...silent, unchecked: true };
      if (!stepMetaFor(q) || !Array.isArray(lines) || !lines.length) return silent;
      if (await markerCooldownUntil(db, accountId)) return unchecked;
      let outcome;
      try { outcome = await markerPool().run('tutor', { q, lines }, { key: accountId }); } catch { return unchecked; }
      if (outcome.ok) return outcome.value.evidence;
      if (outcome.code === MARKING_TOO_COMPLEX) await recordMarkerKills(db, accountId);
      return unchecked;
    },
    // "Check this line so far": the marker pool decides, by form and never by
    // value, where the first final-answer attempt is, and Step Checks the lines
    // only when there is none. Did not run → `unchecked`, for any lines.
    // The live step coach (F1): per-line rows from the marker pool, by form
    // and never by value. Did not run → null (the caller says nothing).
    async stepCoachEvidence(lines) {
      if (!Array.isArray(lines) || !lines.length) return null;
      if (await markerCooldownUntil(db, accountId)) return null;
      let outcome;
      try { outcome = await markerPool().run('stepCoach', { q, lines, answerText: String(answerTextFor(q) ?? '') }, { key: accountId }); } catch { return null; }
      if (outcome.ok && Array.isArray(outcome.value)) return outcome.value;
      if (outcome.code === MARKING_TOO_COMPLEX) await recordMarkerKills(db, accountId);
      return null;
    },
    async lineCheckEvidence(lines) {
      const unchecked = { firstBreak: -1, verifiedLines: 0, misconception: null, attemptAt: -1, unchecked: true };
      if (!Array.isArray(lines) || !lines.length) return { ...unchecked, unchecked: false, attemptAt: 0 };
      if (await markerCooldownUntil(db, accountId)) return unchecked;
      let outcome;
      try { outcome = await markerPool().run('lineCheck', { q, lines, answerText: String(answerTextFor(q) ?? '') }, { key: accountId }); } catch { return unchecked; }
      if (outcome.ok) return outcome.value;
      if (outcome.code === MARKING_TOO_COMPLEX) await recordMarkerKills(db, accountId);
      return unchecked;
    }
  };
}

// ── Authority where a mark commits ──────────────────────────────────────────
// Marking is awaited on another thread, between the request's own session
// check and the transaction that commits the mark. During that wait a student
// may sign out, a session may expire or be revoked, or a guardian may withdraw
// consent. The pre-mark consent read is NOT authorization: withdrawal can land
// before that read and the marker can finish much later. Every new write must
// recheck current guardian consent under the committing transaction's lock,
// regardless of the pre-mark result. Invalid session → 401; invalid consent
// → 403. Either way no student evidence is committed.
export async function consentBlockedNow(db, accountId) {
  return consentBlockerCode(await consentState(asStore(db), accountId));
}
export async function authorityAtCommit(db, req, accountId, _consentBlockedBefore) {
  db = asStore(db);
  const liveSession = await sessionFromRequest(db, req);
  if (!liveSession || liveSession.account_id !== accountId) {
    return { status: 401, code: 'AUTH_REQUIRED', message: 'Sign in again before retrying.' };
  }
  // The cached pre-mark blocker must never short-circuit this final read.
  // A concurrent PostgreSQL guardian withdrawal updates this exact row. It is
  // locked by the final consent check itself (consentState `lock`), so the
  // withdrawal cannot commit between validation and the mark. SQLite
  // transactions already serialize writers.
  const blocker = consentBlockerCode(await consentState(db, accountId, { lock: true }));
  return blocker ? { status: 403, code: blocker, message: 'Guardian consent changed while this was being checked.' } : null;
}

/**
 * Several of this account's own records, in ONE statement.
 *
 * Every decision on these routes starts by reading a handful of rows of
 * idempotency_keys for one account — the sealed question, its completion, a
 * reading receipt, an earlier reply, the tries. They were read one statement at
 * a time, each a trip to the database; the same rows are now named in one
 * WHERE. Each `want` is { scope, key, live }: `live` adds the expiry test that
 * record's own lookup always had (a completion and a try count never had one,
 * exactly as before). Every clause is under `account_id = ?`, so no key can
 * ever name another account's row. Returns a Map by scope; the scopes of one
 * call are distinct.
 */
async function recordsOf(db, accountId, now, wants) {
  const clauses = wants.map(want => (want.live ? '(scope=? AND key=? AND expires_at>?)' : '(scope=? AND key=?)'));
  // Only fixed clauses and `?` placeholders are joined into the statement; every value is bound.
  const rows = await db.all('SELECT scope,response_json,request_digest FROM idempotency_keys WHERE account_id=? AND (' + clauses.join(' OR ') + ')',
    [accountId, ...wants.flatMap(want => (want.live ? [want.scope, want.key, now] : [want.scope, want.key]))]);
  return new Map(rows.map(row => [row.scope, row]));
}

const carriesTrap = (owner, q, key) => (Array.isArray(q?.traps) ? q.traps : [])
  .concat(Object.values(q?.answer?.optionTraps || {}).map(why => ({ why })))
  .some(t => t && misconceptionIdForTrap(owner, t.why) === key);

/** Validate what a client may ask for. Returns { error } or the cleaned request. */
function readQuestionRequest(body, fields, banks = bankPolicy()) {
  if (!plain(body) || unknown(body, fields).length) {
    return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Only an authored generator, difficulty and practice mode may be requested.'] };
  }
  const generator = typeof body.generator === 'string' ? body.generator : '';
  const difficulty = typeof body.difficulty === 'number' || typeof body.difficulty === 'string' ? Number(body.difficulty) : NaN;
  if ((body.curriculum !== banks.curriculum && !courseAllowedForTests(body.curriculum)) || !AUTHORED_BANK.test(generator) || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 4) {
    return { error: [400, 'PRACTICE_GENERATOR_INVALID', 'Choose an authored question and difficulty 1–4.'] };
  }
  if (!banks.issues(generator)) return { error: [banks.outside.status, banks.outside.code, banks.outside.message] };
  const mode = body.mode ?? 'practice';
  if (!PRACTICE_MODES.includes(mode)) return { error: [400, 'PRACTICE_MODE_INVALID', 'Invalid practice mode.'] };
  const avoid = body.avoid === undefined ? [] : body.avoid;
  if (!Array.isArray(avoid) || avoid.length > 60 || !avoid.every(h => typeof h === 'string' && CONTENT_HASH.test(h))) {
    return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Invalid recently-seen list.'] };
  }
  if (body.dotpoint !== undefined && (typeof body.dotpoint !== 'string' || !DOTPOINT.test(body.dotpoint))) {
    return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Invalid dot point.'] };
  }
  // `aimed`: the device's own aim at a dot point for "the next question of this topic" (the student did not ask for it). Such a request is
  // answered as before (any question that credits the dot point), not held to exact questions: only a dot point the student chose is
  // (launch QA 26 Nov 2026).
  if (body.aimed !== undefined && (typeof body.aimed !== 'boolean' || body.dotpoint === undefined)) {
    return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Invalid dot point aim.'] };
  }
  let trap = null;
  if (body.trap !== undefined) {
    const t = body.trap;
    if (!plain(t) || unknown(t, new Set(['owner', 'key'])).length || !limitedText(t.owner, 120) || !limitedText(t.key, 200) || !t.owner || !t.key) {
      return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Invalid misconception target.'] };
    }
    trap = { owner: t.owner, key: t.key };
  }
  if (body.written !== undefined && typeof body.written !== 'boolean') {
    return { error: [400, 'PRACTICE_ISSUE_INVALID', 'Invalid answer-form preference.'] };
  }
  let band = null;
  if (body.band !== undefined) {
    if (typeof body.band !== 'string' || !JEE_BAND_IDS.includes(body.band) || !JEE_PYQ.test(generator) || body.dotpoint !== undefined || body.trap !== undefined) {
      return { error: [400, 'PRACTICE_BAND_INVALID', 'A band is chosen for an official JEE chapter only.'] };
    }
    if (!jeeBandRecords(PYQ_RECORDS, generator, body.band).length) {
      return { error: [422, 'PRACTICE_BAND_EMPTY', 'This chapter has no official question in that band.'] };
    }
    band = body.band;
  }
  return { generator, difficulty, mode, avoid: new Set(avoid), dotpoint: body.dotpoint, aimed: body.aimed === true, trap, written: body.written === true, band };
}

/**
 * The seek, shared by both pickers below: draw seeds and keep the first
 * question that is fresh and, when asked for, springs the misconception or is
 * written out. A generator: it yields each batch of drawn questions and is
 * sent back, for each, whether the account has already resolved it (null when
 * no account is known). "Fresh" is neither in the request's `avoid` list (what
 * this device has just been served) nor resolved by the account.
 *
 * When nothing fresh is found the fallback is the best of what was drawn:
 * unresolved before resolved (an unresolved question can still earn credit; a
 * resolved one is a repeat and cannot), then not avoided before avoided, then
 * the earliest drawn. Every resolved question met adds to the budget exactly
 * as an avoided one does, since it rules out one more item of the pool.
 */
function* seekQuestion(request, { draw, tries, batches, admits = null }) {
  const { generator, difficulty, dotpoint, aimed = false, avoid = new Set(), trap, written = false } = request;
  const pick = bandPick(request);
  // `written` asks for a form the student writes out; a multiple-choice
  // item can be guessed, which a diagnostic must avoid where it can.
  const springs = q => (!trap || carriesTrap(trap.owner, q, trap.key)) && (!written || (q.answerType !== 'mcq' && !q.multipart));
  const resolvedElsewhere = new Set();
  const staleBank = new Set();   // authored questions this seek has found avoided or resolved: never drawn again in it
  const budget = () => tries ?? (dotpoint == null ? seekBudget(avoid.size + resolvedElsewhere.size)
    : Math.max(DOTPOINT_SEEK_TRIES, seekBudget(avoid.size + resolvedElsewhere.size)));
  let fallback = null, drawn = 0;
  for (let round = 0; drawn < budget(); round++) {
    const size = Math.min(batches[Math.min(round, batches.length - 1)], budget() - drawn);
    const batch = [];
    for (let i = 0; i < size; i++, drawn++) batch.push(generateQuestion(generator, difficulty, draw(), dotpoint, pick, bankAllowed(request) && staleBank, manualAllowed(request)));
    const resolved = yield batch;
    for (const [i, q] of batch.entries()) {
      // A form this edition does not issue (editionBanks.js `admits`) is never
      // served, fresh or as a fallback: the seek passes over it.
      if (admits && !admits(q, generator)) continue;
      // A dot point that was asked for is never answered with another one, fresh or as a fallback: a cell's other
      // forms (a sibling dot point's) are passed over, as a form the edition does not issue is. When the whole
      // seek finds none, the request is refused below (PRACTICE_CONTENT_UNSUPPORTED), never substituted.
      // Launch QA 26 Nov 2026: "credits the dot point" was not enough. A cell that names two dot points cannot say which one a
      // question is, so a request for either was answered by a sibling's question. Only a question the engine can prove is on the
      // dot point (`dotpointExact`) answers it; a request nothing exact answers is refused, and the device says so.
      // ... and at the level asked for: the engine snaps a level a dot point has no form at to its nearest one, which would be a silent change
      // of level (the device offers a dot point only at the levels it is served at, nswDotpointExact.js).
      // Prithagoras only (`admits` is null on Priyabhata, whose dot point requests are served and refused exactly as before):
      if (dotpoint != null && (admits && !aimed ? (q.dotpointExact !== true || Number(q.difficulty) !== Number(difficulty) || !nswContentTrusted(q, generator, difficulty, dotpoint)) : !(q.dotpoints || []).includes(q.dotpointRequested))) continue;
      // Rush and Match answer in one line of their own: a sketch is a form of features, so neither is ever dealt one.
      if (q.answerType === 'graph-sketch' && (request.mode === 'rush' || request.mode === 'match')) continue;
      const hash = opaqueContentHash(q.contentHash);
      const avoided = avoid.has(hash);
      const done = resolved?.[i] === true;
      if (done && !avoided) resolvedElsewhere.add(hash);
      if (!avoided && !done && springs(q)) return { q, repeat: false, trapDelivered: !!trap };
      if (typeof q._bank === 'string' && (done || avoided)) staleBank.add(q._bank);
      const rank = (done ? 0 : 2) + (avoided ? 0 : 1);
      // Among equals a generator's question is preferred to an authored one: the mix rule says a generator takes over once the pool is used.
      if (!fallback || rank > fallback.rank || (rank === fallback.rank && typeof fallback.q._bank === 'string' && typeof q._bank !== 'string')) fallback = { q, rank };
    }
  }
  if (!fallback) throw Object.assign(new Error('No form of this question may be issued.'), { code: 'PRACTICE_CONTENT_UNSUPPORTED' });
  return { q: fallback.q, repeat: fallback.rank < 3, trapDelivered: !!(trap && carriesTrap(trap.owner, fallback.q, trap.key)) };
}

/**
 * The server picks the question: a fresh random seed, re-drawn (seekBudget)
 * to avoid content the student has just seen and, when a misconception is
 * being worked on, to find a form that can spring it. `seed` is given only by
 * the test suites. `draw` is where each seed comes from — crypto.randomInt in
 * the product; a test may hand in a seeded one. Throws when the generator has
 * no such form.
 *
 * This one knows no account (signed-out preparation, and the seek-budget
 * suite): it draws one seed at a time, exactly as before. An account's
 * questions are picked by chooseQuestionFor, which also passes over what the
 * account has resolved.
 */
function chooseQuestion(request, seed = null, { draw = () => randomInt(0x80000000), tries, banks = bankPolicy() } = {}) {
  const { generator, difficulty, dotpoint, trap } = request;
  // A bank outside this edition's is never drawn from, by any route (a twin included; D15 for India).
  if (!banks.issues(generator)) throw Object.assign(new Error(banks.outside.message), { code: banks.outside.code });
  if (seed !== null) {
    const q = generateQuestion(generator, difficulty, seed, dotpoint, bandPick(request), bankAllowed(request), manualAllowed(request));
    if (banks.admits && !banks.admits(q, generator)) throw Object.assign(new Error('This form may not be issued.'), { code: 'PRACTICE_CONTENT_UNSUPPORTED' });
    return { q, repeat: false, trapDelivered: !!(trap && carriesTrap(trap.owner, q, trap.key)) };
  }
  const seek = seekQuestion(request, { draw, tries, batches: [1], admits: banks.admits });
  let step = seek.next();
  while (!step.done) step = seek.next(null);
  return step.value;
}

/** True unless the question this account was last dealt is a worked-solution question (so one is never dealt twice in a row). Reads only. */
async function lastDealtWasNotWorked(db, accountId) {
  const row = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' ORDER BY created_at DESC LIMIT 1", [accountId])
    .catch(error => { throw Object.assign(error, { pickerStore: true }); });
  if (!row) return true;
  try { return JSON.parse(row.response_json)?.answerType !== 'manual'; } catch { return true; }
}

// An account's seek asks its records once per batch: a small first batch,
// since nearly every issue ends on its first fresh draw, then larger ones
// when the cell is nearly exhausted (the 300-draw cap is five reads).
const ACCOUNT_SEEK_BATCHES = [8, 32, 96];

/**
 * chooseQuestion for a signed-in account. The request's `avoid` list is what
 * this DEVICE has just been served, held in its memory: empty after a relaunch
 * and on any other device. The account's seen records are the server's own
 * and are what the repeat verdict reads, so the seek passes over everything
 * they hold too. Otherwise a relaunched app could be handed content it had
 * already resolved, marked a repeat for no credit, while fresh questions were
 * left in the pool. A repeat is served only when the cell has nothing fresh
 * left for this account (or the budget could not find it), and it is flagged
 * one, as before. Reads only; the verdict is still decided where it was.
 */
async function chooseQuestionFor(db, accountId, request, now, { draw = () => randomInt(0x80000000), tries, banks = bankPolicy() } = {}) {
  // A bank outside this edition's is never drawn from, by any route (a twin included; D15 for India).
  if (!banks.issues(request.generator)) throw Object.assign(new Error(banks.outside.message), { code: banks.outside.code });
  const seek = seekQuestion(request, { draw, tries, batches: ACCOUNT_SEEK_BATCHES, admits: banks.admits });
  let step = seek.next();
  while (!step.done) {
    // An author-bank question this account was already dealt (resolved or not: revealed, abandoned) is as stale as one it answered.
    const keys = step.value.map(q => [...seenKeysOf(q), ...(typeof q._bank === 'string' ? [issuedKeyOf(q)] : [])]);
    // A failed read is the store's failure, not an unsupported question: it is
    // tagged so the routes rethrow it rather than answer 422.
    const known = await seenAmong(db, accountId, keys.flat(), now).catch(error => { throw Object.assign(error, { pickerStore: true }); });
    step = seek.next(keys.map(itemKeys => itemKeys.some(key => known.has(key))));
  }
  return step.value;
}

/**
 * Signed-out preparation. No account, no escrow row: the question a student
 * may start working on before signing in, and the sealed token that lets one
 * account turn it into an issued question later.
 */
/** What the client sees of a stored grade reply: `markingReport` stays in the record; the reply says only THAT it differs. */
function clientVisibleGrade(response) {
  if (!response || typeof response !== 'object' || !response.markingReport) return response;
  const { markingReport, ...visible } = response;
  return { ...visible, markingReportDiffers: true };
}

export function createPracticePrepareRoute(db, { banks = bankPolicy(), env = process.env } = {}) {
  db = asStore(db);
  return [rateLimit(db, 'practice-prepare', { limit: 90, windowMs: 60 * 60 * 1000 }), asyncHandler(async (req, res) => {
    await ensureQbankFromEnv();
    const request = readQuestionRequest(req.body, PREPARE_FIELDS, banks);
    if (request.error) return reject(res, ...request.error);
    if (!subtopicOfferedIn(editionOffering(env), request.generator)) return refuseNotOffered(res);
    await ensureBanks();
    let chosen;
    try { chosen = chooseQuestion(request, null, { banks }); }
    catch { return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.'); }
    const now = Date.now();
    let prepared;
    try {
      prepared = encryptDeliveryToken(JSON.stringify({
        g: request.generator, d: request.difficulty, s: chosen.q.seed, m: request.mode,
        ...(request.dotpoint ? { p: request.dotpoint } : {}), ...(qbankServes(request.generator) ? { k: qbankVersion() } : {}), x: now + PREPARED_TTL, n: randomUUID(), c: CONTENT_VERSION
      }), PREPARED_CONTEXT);
    } catch { return reject(res, 503, 'PRACTICE_PREPARE_UNAVAILABLE', 'Questions cannot be prepared right now.'); }
    const question = safeQuestion(null, chosen.q, env);
    delete question.id;
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ question, prepared, expiresAt: now + PREPARED_TTL, repeat: chosen.repeat });
  })];
}

function readPrepared(token, banks) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  try {
    const v = JSON.parse(decryptDeliveryToken(token, PREPARED_CONTEXT));
    if (!plain(v) || !AUTHORED_BANK.test(String(v.g)) || !banks.issues(v.g) || !Number.isInteger(v.d) || !Number.isSafeInteger(v.s) ||
        !PRACTICE_MODES.includes(v.m) || (v.c !== undefined && typeof v.c !== 'string') || !Number.isFinite(v.x) || typeof v.n !== 'string' || !UUID.test(v.n)) return null;
    return v;
  } catch { return null; }
}

// ── The nudge from the student's work: bounds and words ──────────────────────
const HINT_WORK_LIMITS = Object.freeze({ lines: 40, line: 400 });
const HINT_WORK_TEXT = Object.freeze({
  en: {
    breakFirst: 'Look again at line {line}: that is where your working first stops following.',
    breakAfter: { one: 'Your first line holds. Look again at line {line}.', other: 'Your first {n} lines hold. Look again at line {line}.' },
    held: { one: 'Your line so far holds. Carry on from there.', other: 'Your {n} lines so far hold. Carry on from there.' },
    final: 'Your working already reaches an answer, so it is not checked line by line here. Submit it to have it marked.',
    limit: 'This question has had its line checks. The hint below still applies.',
    unchecked: 'Your working could not be checked this time. The hint below still applies.',
    unread: 'Your lines could not be matched to a step yet. The hint below still applies.'
  },
  hi: {
    breakFirst: 'पंक्ति {line} को फिर से देखें: वहीं से आपका हल पहली बार भटकता है।',
    breakAfter: { one: 'आपकी पहली पंक्ति सही है। पंक्ति {line} को फिर से देखें।', other: 'आपकी पहली {n} पंक्तियाँ सही हैं। पंक्ति {line} को फिर से देखें।' },
    held: { one: 'अब तक की आपकी पंक्ति सही है। वहीं से आगे बढ़ें।', other: 'अब तक की आपकी {n} पंक्तियाँ सही हैं। वहीं से आगे बढ़ें।' },
    final: 'आपका हल पहले ही उत्तर तक पहुँच गया है, इसलिए यहाँ उसकी पंक्ति-दर-पंक्ति जाँच नहीं होती। अंक के लिए उसे जमा करें।',
    limit: 'इस प्रश्न की पंक्ति-जाँच पूरी हो चुकी है। नीचे का संकेत अब भी काम का है।',
    unchecked: 'इस बार आपके हल की जाँच नहीं हो सकी। नीचे का संकेत अब भी काम का है।',
    unread: 'आपकी पंक्तियाँ अभी किसी चरण से मेल नहीं खा सकीं। नीचे का संकेत अब भी काम का है।'
  }
});
/** The line-check note, plus one Socratic question about the move that broke the line, when the engine named one. */
export function stepNudge(work, move, locale = 'en') {
  const note = hintWorkNote(work, locale);
  const stepHint = work?.status === 'break' && note ? slipHint(move, locale) : null;
  return { note: stepHint ? `${note} ${stepHint}` : note, stepHint };
}

export function hintWorkNote(work, locale = 'en') {
  const T = HINT_WORK_TEXT[locale] || HINT_WORK_TEXT.en;
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
  const plural = (o, n) => (n === 1 ? o.one : o.other);
  if (!work?.status) return null;
  if (work.status === 'break') return work.verifiedLines > 0
    ? fill(plural(T.breakAfter, work.verifiedLines), { n: work.verifiedLines, line: work.line }) : fill(T.breakFirst, { line: work.line });
  if (work.status === 'held') return fill(plural(T.held, work.verifiedLines), { n: work.verifiedLines });
  return T[work.status] || null;
}

/**
 * Owner decision, 19 Nov 2026: Prithagoras offers Years 11 and 12, Advanced and Extension 1 only.
 * The student app hides everything else; this is the server's refusal for a request that names it
 * anyway (defence in depth). Priyabhata's offering is null, so it never refuses.
 */
function refuseNotOffered(res) {
  res.set('Cache-Control', 'no-store');
  return res.status(403).json({ error: { code: 'COURSE_NOT_OFFERED', message: 'This year or course is not offered yet. Year 11 and Year 12 Mathematics Advanced and Extension 1 are.', retryable: false } });
}

export function createPracticeRouter(db, { transcribe = transcribeHandwriting, env = process.env, banks = bankPolicy() } = {}) {
  db = asStore(db);
  // The free-practice day is the deployment edition's calendar day (plan H7).
  const edition = serverEdition(env);
  // Start the marker workers now, so the first submission does not wait for
  // them to import the engine.
  markerPool();
  const router = asyncRouter();
  router.use(requireSession(db), requireVerifiedEmail, requireRole('student'));

  router.post('/issue', rateLimit(db, 'practice-issue', { limit: 200, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const body = req.body;
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    // A device holding several profiles names the account it means. A session
    // that belongs to another one is refused before anything is issued,
    // bound or escrowed, so one student's question can never land in, or use
    // up a prepared question for, another's account.
    // The account is named by its id as a string, exactly as the server gave
    // it; anything else (an array or number that merely prints the same) is
    // not that name.
    if (plain(body) && body.account !== undefined && (typeof body.account !== 'string' || body.account !== String(accountId))) {
      return reject(res, 409, 'PRACTICE_ACCOUNT_MISMATCH', 'This device is signed in to a different account.');
    }
    // A prepared question is bound once. The request that binds it must say
    // whose it is, so a shared device cannot spend it under the wrong account.
    if (plain(body) && body.prepared !== undefined && body.account === undefined) {
      return reject(res, 400, 'PRACTICE_ISSUE_INVALID', 'A prepared question names the account it is for.');
    }
    await ensureBanks();
    await ensureQbankFromEnv();
    let q, practiceMode, repeat = false, trapDelivered = false, preparedNonce = null, preparedExpiry = 0, seedGiven = false;
    if (plain(body) && body.prepared !== undefined) {
      // Binding a question the student started signed out. Nothing else in the
      // body is honoured: the sealed token is the whole request.
      if (unknown(body, new Set(['prepared', 'account'])).length) {
        return reject(res, 400, 'PRACTICE_ISSUE_INVALID', 'A prepared question is bound on its own.');
      }
      const sealed = readPrepared(body.prepared, banks);
      if (!sealed) return reject(res, 400, 'PRACTICE_PREPARED_INVALID', 'This prepared question is not valid.');
      if (sealed.x < now) return reject(res, 410, 'PRACTICE_PREPARED_EXPIRED', 'This prepared question has expired.');
      // Prepared under other content than this server serves: the seed would draw a different question from the one the
      // student saw, so it is refused as an expired one is and the device fetches a fresh question.
      if ((sealed.c ?? UNVERSIONED_TOKEN_CONTENT_VERSION) !== CONTENT_VERSION) return reject(res, 410, 'PRACTICE_PREPARED_EXPIRED', 'This prepared question has expired.');
      // JEE Advanced's own questions are Premium (D19). Decided from the
      // server's entitlement record before anything is generated or written,
      // so a refused bind leaves the prepared token for an account that may.
      const premiumGap = await premiumContentRefusal(db, { accountId, generator: sealed.g, now });
      if (premiumGap) return refusePremiumContent(res, premiumGap);
      if (!subtopicOfferedIn(editionOffering(env), sealed.g)) return refuseNotOffered(res);
      // A bank question prepared under another pack would draw a different question from the one the student saw: expired, as above.
      if ((qbankServes(sealed.g) ? qbankVersion() : undefined) !== sealed.k) return reject(res, 410, 'PRACTICE_PREPARED_EXPIRED', 'This prepared question has expired.');
      try { q = generateQuestion(sealed.g, sealed.d, sealed.s, sealed.p, null, bankAllowed({ mode: sealed.m })); }
      catch { return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.'); }
      practiceMode = sealed.m;
      q._generator = sealed.g;
      preparedNonce = sealed.n;
      preparedExpiry = sealed.x;
    } else {
      const request = readQuestionRequest(body, ISSUE_FIELDS, banks);
      if (request.error) return reject(res, ...request.error);
      const premiumGap = await premiumContentRefusal(db, { accountId, generator: request.generator, now });
      if (premiumGap) return refusePremiumContent(res, premiumGap);
      if (!subtopicOfferedIn(editionOffering(env), request.generator)) return refuseNotOffered(res);
      if (request.band) {
        const snapshot = await db.get('SELECT plan,status,current_period_end,grace_until FROM entitlement_snapshots WHERE account_id=?', [accountId]);
        if (!serverEntitlementCapabilities(snapshot, now).includes(JEE_BAND_CAPABILITY)) {
          res.set('Cache-Control', 'no-store');
          return res.status(402).json({ error: { code: 'PREMIUM_REQUIRED', message: 'Practice by band is part of Pri Learning Premium. JEE Main and the CBSE / NCERT chapters stay on the free plan.', capability: JEE_BAND_CAPABILITY, plan: 'free', retryable: false } });
        }
        // The archive's chapter bank is loaded on demand (it is not in loadAllBanks).
        await loadBanksFor([request.generator]);
      }
      if (body.worked !== undefined && (body.worked !== true || body.seed === undefined)) return reject(res, 400, 'PRACTICE_SEED_INVALID', 'worked is a test flag that goes with a seed.');
      let seed = null;
      if (body.seed !== undefined) {
        if (!fixedSeedsAllowed(env)) return reject(res, 400, 'PRACTICE_SEED_NOT_ALLOWED', 'The server chooses the question.');
        seed = typeof body.seed === 'number' || typeof body.seed === 'string' ? Number(body.seed) : NaN;
        if (!Number.isSafeInteger(seed) || seed < 0 || seed >= 0x80000000) {
          return reject(res, 400, 'PRACTICE_SEED_INVALID', 'Invalid question seed.');
        }
        seedGiven = true;
      }
      // A test's fixed seed is that question; otherwise the account's own records steer the seek.
      // A worked-solution question (no key, no mark) may be this draw only when the last question this account was dealt was not one: never two in a row.
      // A test's fixed seed asks for one by name (`worked: true`, with the seed: the server chooses in production).
      try { ({ q, repeat, trapDelivered } = seed !== null ? chooseQuestion({ ...request, allowManual: body.worked === true }, seed, { banks }) : await chooseQuestionFor(db, accountId, { ...request, allowManual: await lastDealtWasNotWorked(db, accountId) }, now, { banks })); }
      catch (error) { if (error?.pickerStore) throw error; return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.'); }
      practiceMode = request.mode;
      q._generator = request.generator;
      if (request.band) q._band = request.band;
    }
    // What this edition requires of every question it issues, sealed with it:
    // its curriculum identity and its marking limit (editionBanks.js). A
    // question that cannot carry them is not issued. Priyabhata seals nothing.
    // The one-try modes (Rush, Match, the placement check) stay final-answer only: sealed without the approved step-mark list, and any scheme
    // stamp a prepared question already carries is dropped, so they are never stamped, whatever the repository's list holds.
    if (ONE_TRY_MODES.includes(practiceMode)) delete q._methodScheme;
    if (!sealForEdition(q, ONE_TRY_MODES.includes(practiceMode) ? { ...banks, methodSchemeTypes: [] } : banks)) return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.');
    // Optional issue idempotency: normal practice may request a fresh question;
    // network retries can opt into the same server question with a stable key.
    const idem = String(req.get('idempotency-key') || '');
    if (idem && !ID.test(idem)) return reject(res, 400, 'IDEMPOTENCY_INVALID', 'Invalid issuance idempotency key.');
    const requestDigest = digest({ generator: q.subtopic, difficulty: q.difficulty, seed: seedGiven ? q.seed : null, prepared: preparedNonce, curriculum: banks.curriculum, mode: practiceMode, ...(q._band ? { band: q._band } : {}) });
    // The issuance mode is escrowed with the answer. A later submission cannot
    // falsely claim or downgrade the one-try Rush/Match policy.
    q._practiceMode = practiceMode;
    // Sealed with the question, so the receipt and the attempt carry it
    // whatever the device does or does not send.
    // (Seen and tried are records of one scope: one statement answers both.)
    const triedKeys = triedKeysOf(q);
    const known = await seenAmong(db, accountId, [...seenKeysOf(q), ...triedKeys], now);
    const evidence = repeatEvidenceOf(q, known);
    if (evidence) { q._repeat = true; repeat = true; if (evidence.ambiguous) q._repeatEvidence = 'legacy'; }
    // A try already spent on another copy of this content is spent on this one
    // (decided again, authoritatively, when it is marked). Content that has
    // resolved is a repeat and starts over with both tries: it earns nothing.
    const trySpent = !repeat && !ONE_TRY_MODES.includes(practiceMode) && triedKeys.some(key => known.has(key));
    // Serialize once: nothing client-provided can replace the stored answer.
    const payload = JSON.stringify(q);
    const id = randomUUID();
    const publicResponse = { question: safeQuestion(id, q, env), ...(repeat ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}), ...(trySpent ? { triesLeft: 1 } : {}), ...(trapDelivered ? { trapDelivered: true } : {}) };
    // The free plan's daily cap counts the Practice surface's own modes; Rush,
    // Match and the placement check are "everything else", unlimited.
    // A worked-solution question is not marked and calls no model, so it is not a counted practice question: it neither uses nor needs the free day's allowance.
    const counted = practiceModeCounted(practiceMode) && q.answerType !== 'manual';
    const response = await db.transaction(async () => {
      // Replays come first: a question already issued is handed back whatever
      // today's count says. Then the account's standing against the free daily
      // cap (#537), read under the same lock that serialises its issues, so two
      // devices on one account cannot both be the twentieth question — and
      // before anything is written, so a capped bind never burns a prepared
      // token and a capped issue escrows nothing.
      if (preparedNonce) {
        // One account, once — decided in the same transaction as the issue it
        // allows, so a failed issue never burns the token and a retry by the
        // same account (a lost reply, a double tap) gets the same issue back.
        const mine = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-prepared' AND key=? AND expires_at>?",
          [accountId, preparedNonce, now]);
        if (mine) return JSON.parse(mine.response_json);
      }
      if (idem) {
        const before = await db.get("SELECT response_json,request_digest FROM idempotency_keys WHERE account_id=? AND scope='practice-issue' AND key=? AND expires_at>?", [accountId, idem, now]);
        if (before) {
          if (before.request_digest !== requestDigest) return { conflict: true };
          return JSON.parse(before.response_json);
        }
      }
      if (counted) {
        const allowance = await practiceAllowanceVerdict(db, { accountId, now, env, edition });
        if (!allowance.allowed) return { capped: allowance };
      }
      if (preparedNonce) {
        const claim = await db.run("INSERT INTO rate_limits(bucket, window_start, count) VALUES (?, ?, 1) ON CONFLICT(bucket) DO NOTHING",
          ['practice-prepared-claim:' + preparedNonce, now]);
        if (!claim?.changes) return { preparedUsed: true };
      }
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-question',?,?,?,?,?)",
        [accountId, id, payload, digest(payload), now, now + MAX_AGE]);
      // Dealt is dealt: an author-bank question steers the seek from here on, whatever becomes of it (contentSeen.js issuedKeyOf).
      if (typeof q._bank === 'string') await markContentIssued(db, accountId, q, now);
      if (idem) await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-issue',?,?,?,?,?)",
        [accountId, idem, JSON.stringify(publicResponse), requestDigest, now, now + MAX_AGE]);
      if (preparedNonce) await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-prepared',?,?,?,?,?)",
        [accountId, preparedNonce, JSON.stringify(publicResponse), requestDigest, now, Math.max(preparedExpiry, now) + PREPARED_TTL]);
      // Counted only now: this question was really issued, in this transaction.
      if (counted) await recordPracticeIssue(db, { accountId, now, edition });
      return publicResponse;
    }, { accountScope: accountId, lock: 'practice-issue:' + accountId });
    if (response.conflict) return reject(res, 409, 'IDEMPOTENCY_KEY_REUSED', 'This key already issued a different question.');
    if (response.preparedUsed) return reject(res, 409, 'PRACTICE_PREPARED_USED', 'This prepared question has already been taken up.');
    if (response.capped) return refusePracticeCap(res, response.capped, now);
    // The account that owns this issue, so a device holding several profiles
    // can refuse a question issued under another profile's session.
    return res.status(201).json({ ...response, accountId: String(accountId) });
  });

  // "The same question again" from History. The account has already been shown
  // this question's solution, so the copy is marked as a repeat: it is checked
  // by the server like any other, and its attempt is recorded as a repeat so
  // it can never be counted as new credit.
  router.post('/:id/repeat', rateLimit(db, 'practice-repeat', { limit: 120, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const qid = req.params.id;
    if (!UUID.test(qid)) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    if (req.body !== undefined && (!plain(req.body) || Object.keys(req.body).length)) {
      return reject(res, 400, 'PRACTICE_ISSUE_INVALID', 'A repeat takes no parameters.');
    }
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const sealed = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (!sealed) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    const done = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
    if (!done) return reject(res, 409, 'QUESTION_NOT_RESOLVED', 'Finish this question before repeating it.');
    const q = JSON.parse(sealed.response_json);
    // A copy is a new issue: it must still be one this edition issues (a bank
    // or form withdrawn since is not repeated) and carries today's identity.
    // (Priyabhata admits and seals nothing here: its repeats are unchanged.)
    if (banks.admits && (!banks.issues(typeof q._generator === 'string' ? q._generator : q.subtopic) || !sealForEdition(q, banks))) {
      return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.');
    }
    q._practiceMode = 'practice';
    q._repeat = true;
    const payload = JSON.stringify(q);
    const id = randomUUID();
    // A repeat is a practice question the account is issued, so it counts
    // toward the free day exactly as a retry from History does on the device
    // (#537) — decided and counted under the account's issue lock.
    const outcome = await db.transaction(async () => {
      // A JEE Advanced question seen while Premium was live is not repeated
      // once it has lapsed (D19): the repeat is a new issue.
      const premiumGap = await premiumContentRefusal(db, { accountId, generator: typeof q._generator === 'string' ? q._generator : q.subtopic, now });
      if (premiumGap) return { premium: premiumGap };
      // A worked-solution question is not marked and calls no model: it neither uses nor needs the free day's allowance, on any issuing path.
      const counted = q.answerType !== 'manual';
      if (counted) {
        const allowance = await practiceAllowanceVerdict(db, { accountId, now, env, edition });
        if (!allowance.allowed) return { capped: allowance };
      }
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-question',?,?,?,?,?)",
        [accountId, id, payload, digest(payload), now, now + MAX_AGE]);
      if (counted) await recordPracticeIssue(db, { accountId, now, edition });
      return {};
    }, { accountScope: accountId, lock: 'practice-issue:' + accountId });
    if (outcome.premium) return refusePremiumContent(res, outcome.premium);
    if (outcome.capped) return refusePracticeCap(res, outcome.capped, now);
    return res.status(201).json({ question: safeQuestion(id, q, env), repeat: true, accountId: String(accountId) });
  });

  // Recognition is issued by this server only after a live provider response.
  // We send image data alone to the reader: no question, solution or answer key.
  // The token is an opaque reference to a per-account, per-question DB record.
  router.post('/:id/recognize', rateLimit(db, 'practice-recognize', RECOGNIZE_LIMIT), async (req, res) => {
    const qid = String(req.params.id || '');
    const body = req.body;
    if (!UUID.test(qid) || !plain(body) || unknown(body, RECOGNITION_FIELDS).length ||
        !['ink', 'photo'].includes(body.mode) || typeof body.image !== 'string' ||
        (body.receipt !== undefined && typeof body.receipt !== 'string') || (body.text !== undefined && !limitedText(body.text, 12000))) {
      return reject(res, 400, 'RECOGNITION_INVALID', 'Send only an ink/photo image and its input mode.');
    }
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const held = await recordsOf(db, accountId, now, [
      { scope: 'practice-question', key: qid, live: true }, { scope: 'practice-completion', key: qid }]);
    if (!held.get('practice-question')) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    if (held.get('practice-completion')) return reject(res, 409, 'QUESTION_ALREADY_GRADED', 'This question has been completed.');
    try { validateImage(body.image); }
    catch (error) { return reject(res, error.status || 400, error.code || 'RECOGNITION_IMAGE_INVALID', error.message || 'Invalid image.'); }

    // One paid read per picture (recognitionOps.js). A transcript this account
    // already paid for through /handwriting/transcribe — or a read of the same
    // picture still in flight — is reused, so showing the transcript and
    // minting this receipt cost one provider call. Only the read is shared:
    // every authority check above and at commitment below still runs here.
    let result;
    let reused = false;
    try {
      // Submit is not a request to read. This route never starts a provider
      // call: it binds the transcript the student was already shown (the kept
      // read, or one still in flight). When that read is gone the answer is a
      // named, retryable refusal and the student presses Read again.
      const read = await recognitionOpsFor(db).read({ db, accountId, image: body.image, env, transcribe, requestId: req.requestId, paid: false });
      if (read.missing) {
        // The 15-minute kept read is gone. The student was given a read
        // receipt when they had the page read (readReceipt.js): if it
        // verifies — this account, this question, this picture, this reader,
        // this text, recent enough — the read is proven and marking proceeds
        // on the text they were shown. Otherwise: read again. Never a call.
        const proven = verifyReadReceipt(body.receipt, { accountId, questionId: qid, image: body.image, text: body.text, env });
        if (!proven.ok) return reject(res, 409, 'RECOGNITION_READ_EXPIRED', 'This page needs to be read again before it can be submitted. Press Read again.');
        result = { text: body.text, lines: [], confidence: null, needsConfirmation: proven.needsConfirmation };
        reused = true;
      } else {
        if (read.refusal) return sendRecognitionRefusal(res, read.refusal);
        ({ result, reused } = read);
      }
    } catch (error) {
      if (error instanceof HandwritingProviderError) return reject(res, error.status, error.code, error.message);
      return reject(res, 502, 'RECOGNITION_FAILED', 'The answer could not be read this time.');
    }
    const text = String(result?.text || '');
    if (!text || !limitedText(text, 12000)) {
      return reject(res, 422, 'RECOGNITION_EMPTY', 'No reliable answer transcription was returned.');
    }
    const receipt = randomUUID();
    const acknowledgedAt = Date.now();
    const evidence = { questionId: qid, mode: body.mode, text, recognizedAt: acknowledgedAt,
      providerNeedsConfirmation: result.needsConfirmation === true };
    const committed = await timePhase('commit', () => db.transaction(async () => {
      // The provider runs outside the transaction. During that wait a student
      // may sign out, a session may expire, or a guardian may withdraw consent.
      // The initial middleware gate is no longer sufficient authority to
      // persist new student evidence: recheck at the point of commitment.
      const liveSession = await sessionFromRequest(db, req);
      if (!liveSession || liveSession.account_id !== accountId) {
        return { status: 401, code: 'AUTH_REQUIRED' };
      }
      // A concurrent PostgreSQL guardian withdrawal updates this exact row.
      // The final consent check locks it (consentState `lock`), so it cannot
      // commit between validation and the recognition receipt. SQLite
      // transactions already serialize writers for this commit.
      const blocker = consentBlockerCode(await consentState(db, accountId, { lock: true }));
      if (blocker) return { status: 403, code: blocker };
      const stillOpen = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
      if (stillOpen) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-recognition',?,?,?,?,?)",
        [accountId, receipt, JSON.stringify(evidence), digest(evidence), acknowledgedAt, acknowledgedAt + MAX_AGE]);
      return { status: 201 };
    }, { accountScope: accountId, lock: syncLockKey(accountId) }));
    if (committed.status !== 201) return reject(res, committed.status, committed.code,
      committed.status === 403 ? 'Guardian consent changed while this answer was being read.' :
      committed.status === 401 ? 'Sign in again before retrying recognition.' : 'This question has been completed.');
    return res.status(201).json({ receipt, questionId: qid, mode: body.mode, reused,
      transcription: { text, lines: safeLatexLines(result.lines || []), confidence: result.confidence ?? null,
        needsConfirmation: result.needsConfirmation === true } });
  });

  // A learner may correct a recognition error explicitly. A new server receipt
  // preserves the original provider evidence and records the human correction.
  router.post('/:id/recognition/:receipt/confirm', rateLimit(db, 'practice-correction', { limit: 200, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const qid = String(req.params.id || '');
    const sourceId = String(req.params.receipt || '');
    const body = req.body;
    if (!UUID.test(qid) || !UUID.test(sourceId) || !plain(body) ||
        unknown(body, CORRECTION_FIELDS).length || !limitedText(body.text, 12000) || !body.text.trim()) {
      return reject(res, 400, 'RECOGNITION_CORRECTION_INVALID', 'Provide corrected text for a valid server receipt.');
    }
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    // A correction and a final mark must serialize under the same account
    // lock. Checking completion before the transaction leaves a race where a
    // correction can be written after the last grade commits.
    const outcome = await timePhase('commit', () => db.transaction(async () => {
      const held = await recordsOf(db, accountId, now, [
        { scope: 'practice-recognition', key: sourceId, live: true }, { scope: 'practice-completion', key: qid }]);
      const prior = held.get('practice-recognition');
      if (!prior) return { status: 404, code: 'RECOGNITION_RECEIPT_INVALID' };
      const original = JSON.parse(prior.response_json);
      if (original.questionId !== qid || !['ink', 'photo'].includes(original.mode)) {
        return { status: 404, code: 'RECOGNITION_RECEIPT_INVALID' };
      }
      if (held.get('practice-completion')) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };
      const receipt = randomUUID();
      const proof = { questionId: qid, mode: original.mode, text: body.text,
        parentReceipt: sourceId, correctedByStudent: true, recognizedAt: now };
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-recognition',?,?,?,?,?)",
        [accountId, receipt, JSON.stringify(proof), digest(proof), now, now + MAX_AGE]);
      return { receipt, mode: original.mode };
    }, { accountScope: accountId, lock: syncLockKey(accountId) }));
    if (outcome.status) return reject(res, outcome.status, outcome.code,
      outcome.status === 409 ? 'This question has been completed.' : 'The recognition receipt is not available for this question.');
    return res.status(201).json({ receipt: outcome.receipt, questionId: qid, mode: outcome.mode, corrected: true });
  });

  // ── Reveal, and the hint ladder's last rung ─────────────────────────────
  // Both end the question as REVEALED: resolved, not correct, no marks. Called
  // inside the account's transaction. A second call replays the first reply.
  async function commitReveal(accountId, qid, now, viaHint = false) {
    const prior = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-reveal' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (prior) return { response: JSON.parse(prior.response_json) };
    const escrow = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (!escrow) return { status: 404, code: 'QUESTION_NOT_FOUND' };
    const completed = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
    if (completed) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };
    const q = JSON.parse(escrow.response_json);
    // A worked-solution question is never marked, so it is never "revealed as a miss": its solution has its own route (/solution), which records nothing.
    if (q.answerType === 'manual') return { status: 409, code: 'PRACTICE_NOT_MARKED' };
    // Decided now, not only at issue: copies issued before the first of them
    // was resolved are repeats the moment its solution has been shown.
    const evidence = await contentSeenEvidence(db, accountId, q, now);
    if (evidence) { q._repeat = true; if (evidence.ambiguous) q._repeatEvidence = 'legacy'; }
    await markContentSeen(db, accountId, q, now);
    const ladder = ladderEvidence(viaHint ? HINT_RUNGS.length : await hintLevelOf(accountId, qid));
    const attemptId = randomUUID();
    const response = { authoritative: true, revealed: true, resolved: true, correct: false,
      marksEarned: 0, marksPossible: marksPossibleFor(q), creditedMarks: 0,
      hintLevel: ladder.hintLevel, markWeight: 0,
      questionId: qid, attemptId, serverAcknowledgedAt: now, solution: solutionFor(q),
      ...(q._repeat === true ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}) };
    const hash = digest({ qid, operation: 'reveal' });
    for (const [scope, value] of [['practice-reveal', response], ['practice-completion', { attemptId, revealed: true }]]) {
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,?,?,?,?,?,?)",
        [accountId, scope, qid, JSON.stringify(value), hash, now, now + MAX_AGE]);
    }
    if (!recordsProgress(q)) return { response };
    const last = await db.get("SELECT MAX(device_seq) AS n FROM learning_events WHERE account_id=? AND device_id='server-grader'", [accountId]);
    const cursor = await nextSyncCursor(db, accountId);
    await db.run("INSERT INTO learning_events(server_cursor,id,account_id,device_id,device_seq,kind,entity_id,occurred_at,payload_json,created_at) VALUES (?,?,?, 'server-grader',?,'graded-attempt',?,?,?,?)",
      [cursor, attemptId, accountId, Number(last?.n || 0) + 1, qid, now, JSON.stringify({ attemptId, questionId: qid, correct: false,
        // A reveal: support 'revealed' (attemptSupport.js), with the other help it had.
        ...deriveSupport({ revealed: true, hintLevel: ladder.hintLevel, records: await helpRecordsFor(db, accountId, qid, q), solutionSeen: q._repeat === true }),
        revealed: true, marksEarned: 0, marksPossible: response.marksPossible,
        ...(q._repeat === true ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}),
        contentId: opaqueContentId(q.contentId),
        subtopic: q.subtopic || null, difficulty: Number(q.difficulty) || 2,
        dotpoint: typeof q.dotpoint === 'string' ? q.dotpoint : null,
        ...curriculumOf(q),
        mode: q._practiceMode || 'practice', hintsUsed: Math.max(1, ladder.hintHelpUnits),
        ...ladder, markWeight: 0, creditedMarks: 0,
        // An active experiment's arm (server/platform/experiments.js); empty, and
        // the event unchanged, while none is active.
        ...experimentStamp(activeExperiments(env), accountId, { family: generatorOf(q) }),
        createdAt: now, serverAcknowledgedAt: now }), now]);
    return { response };
  }

  // The rungs this account has opened on this question (0–4), as committed.
  // The guarded line-check evidence for a nudge (see the hint route). Returns
  // null when there is nothing to say (no such open question), else
  // { reply, charge, capBucket } or { status, ... } for a check that did not run.
  async function hintWorkEvidence(accountId, qid, lines, now) {
    const issued = await issuedQuestionForTutor(db, accountId, qid, now);
    if (!issued || issued.resolved) return null;
    const capBucket = `line-check:${sha256(`${accountId}:${qid}`).slice(0, 32)}`;
    const capRow = await db.get('SELECT window_start, count FROM rate_limits WHERE bucket = ?', [capBucket]);
    if (capRow && Number(capRow.count) >= LINE_CHECKS_PER_QUESTION && now - Number(capRow.window_start) < LINE_CHECK_WINDOW_MS) {
      return { status: 'limit' };
    }
    const evidence = await issued.lineCheckEvidence(lines);
    if (evidence.unchecked) return { status: 'unchecked' };
    if (evidence.attemptAt >= 0) return { status: 'final' };
    const verifiedLines = Math.max(0, Math.min(lines.length, Number(evidence.verifiedLines) || 0));
    // `code` (the engine's diagnosis code) stays on the server: the hint route
    // sends only `reply`; the help plan reads it for the cause class.
    if (evidence.firstBreak >= 0) return { charge: true, capBucket, code: typeof evidence.misconception === 'string' ? evidence.misconception : null, reply: { status: 'break', verifiedLines, line: evidence.firstBreak + 1 }, move: typeof evidence.misconception === 'string' ? evidence.misconception : null };
    // `lineCount` stays on the server like `code`: the help plan says the
    // working holds only when every line sent was verified.
    if (verifiedLines > 0) return { charge: true, capBucket, lineCount: lines.length, reply: { status: 'held', verifiedLines } };
    return { status: 'unread' };
  }

  async function hintLevelOf(accountId, qid) {
    const row = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-hints' AND key=?", [accountId, qid]);
    if (!row) return 0;
    try { return rungLevelOf(JSON.parse(row.response_json).level); } catch { return 0; }
  }

  router.post('/:id/reveal', rateLimit(db, 'practice-reveal', { limit: 120, windowMs: 3600000 }), async (req, res) => {
    const qid = String(req.params.id || '');
    if (!UUID.test(qid) || !plain(req.body ?? {}) || Object.keys(req.body ?? {}).length)
      return reject(res, 400, 'PRACTICE_REVEAL_INVALID', 'Invalid question reveal request.');
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const result = await db.transaction(() => commitReveal(accountId, qid, now), { accountScope: accountId, lock: syncLockKey(accountId) });
    if (result.status) return reject(res, result.status, result.code, result.code === 'PRACTICE_NOT_MARKED' ? 'This question is not marked. Ask for its worked solution.' : 'The question is unavailable or already resolved.');
    return res.status(200).json(result.response);
  });

  // ── A worked-solution question's solution (answerType 'manual': qbankPack.js) ──────────────────────────────────────────────────────────
  // His show-that, prove, explain, sketch and unkeyed "find" questions have NO key, so nothing can mark them and no mark is ever invented. The
  // student reads the question, may write or type working, and presses for the solution. This is a server call tied to the issued question and
  // account, like marking: it sends his worked steps and his criteria (what a marker looks for, with his marks as information) and, where the
  // question's own gate allows it (every step of his own page passes the deterministic step report, none crossed), a quiet note on the student's own
  // lines: ticks for lines that follow, one "look again" at the first that does not. It never crosses a line and never says a mark.
  //
  // What it records: the question as completed (so it cannot be answered, hinted or revealed afterwards) and as SEEN (so the no-repeat rule passes
  // over it). What it does NOT record: no graded attempt, no learning event, no mark earned or credited, no mastery, readiness, streak or XP: it
  // is not a correct or an incorrect answer, so it counts as neither.
  router.post('/:id/solution', rateLimit(db, 'practice-solution', { limit: 120, windowMs: 3600000 }), async (req, res) => {
    const qid = String(req.params.id || '');
    const body = req.body ?? {};
    if (!UUID.test(qid)) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    if (!plain(body) || unknown(body, new Set(['lines'])).length
      || (body.lines !== undefined && (!Array.isArray(body.lines) || body.lines.length > HINT_WORK_LIMITS.lines || !body.lines.every(l => typeof l === 'string' && l.length <= HINT_WORK_LIMITS.line))))
      return reject(res, 400, 'PRACTICE_SOLUTION_INVALID', 'Ask for the solution of one question, with at most 40 lines of working of 400 characters.');
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const lines = Array.isArray(body.lines) ? body.lines.map(l => l.trim()).filter(Boolean) : [];
    const escrow = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (!escrow) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    let q;
    try { q = JSON.parse(escrow.response_json); } catch { return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.'); }
    if (q.answerType !== 'manual') return reject(res, 409, 'PRACTICE_NOT_A_WORKED_SOLUTION', 'This question is marked, not shown.');
    const prior = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-worked' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (prior) return res.status(200).json(JSON.parse(prior.response_json));
    // The note on the student's own lines, from the marker pool (never on this thread), only for a question whose own page the report never crosses.
    let note = null;
    if (lines.length && q._lineFeedback === true && lineCheckFeatureEnabled(env) && !(await markerCooldownUntil(db, accountId))) {
      let outcome = null;
      try { outcome = await markerPool().run('worked', { q, lines }, { key: accountId }); } catch { outcome = null; }
      if (outcome && !outcome.ok && outcome.code === MARKING_TOO_COMPLEX) await recordMarkerKills(db, accountId);
      const evidence = outcome?.ok ? outcome.value : null;
      if (evidence?.judged === true) note = { lines: lines.length, verified: Math.max(0, Math.min(lines.length, Number(evidence.verified) || 0)), ...(evidence.firstBreak >= 0 ? { lookAgain: evidence.firstBreak + 1 } : {}) };
    }
    const response = {
      authoritative: true, worked: true, resolved: true, questionId: qid, serverAcknowledgedAt: now,
      solution: {
        steps: (q.steps || []).map(s => ({ h: String(s.h), d: String(s.d) })),
        // What a marker looks for: his criteria, each with his marks, as information. The `line` of a criterion stays on the server.
        criteria: (q.criteria || []).map(c => ({ marks: Number(c.marks), point: String(c.point) })),
        marksAvailable: (q.criteria || []).reduce((n, c) => n + Number(c.marks || 0), 0)
      },
      ...(note ? { workNote: note } : {})
    };
    const result = await db.transaction(async () => {
      const again = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-worked' AND key=?", [accountId, qid]);
      if (again) return { response: JSON.parse(again.response_json) };
      const done = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
      if (done) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };
      // Seen, so the no-repeat rule passes over it; completed, so nothing else can be done to it. No learning event, no attempt, no mark.
      await markContentSeen(db, accountId, q, now);
      const hash = digest({ qid, operation: 'worked-solution' });
      for (const [scope, value] of [['practice-worked', response], ['practice-completion', { worked: true }]]) {
        await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,?,?,?,?,?,?)",
          [accountId, scope, qid, JSON.stringify(value), hash, now, now + MAX_AGE]);
      }
      return { response };
    }, { accountScope: accountId, lock: syncLockKey(accountId) });
    if (result.status) return reject(res, result.status, result.code, 'The question is unavailable or already resolved.');
    return res.status(200).json(result.response);
  });

  // ── A bank question's diagram (qbankFigures.js) ───────────────────────────
  // Only to the account the question was issued to: the escrow row is this account's own, so another account's question id, an id that was
  // never issued, and a question with no diagram are all the same 404. The SVG is a file of the committed pack, checked against the hash the
  // pack names; it shows no answer (the importer leaves out any figure that does). `/figure` streams the image (a browser); `/figure/data`
  // is the same bytes as JSON for the native app, whose bridge carries JSON only.
  const sendFigure = asJson => async (req, res) => {
    const qid = String(req.params.id || '');
    if (!UUID.test(qid)) return reject(res, 404, 'QUESTION_NOT_FOUND', 'No such diagram.');
    const accountId = req.platformSession.account_id;
    const escrow = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, Date.now()]);
    let q = null;
    try { q = escrow ? JSON.parse(escrow.response_json) : null; } catch { q = null; }
    const figure = q && q.diagram && typeof q._bank === 'string' ? await readBankFigure(q._bank, env) : null;
    if (!figure) return reject(res, 404, 'QUESTION_NOT_FOUND', 'No such diagram.');
    res.set(FIGURE_HEADERS);
    res.set('ETag', `"${figure.sha256}"`);
    if (req.get('if-none-match') === `"${figure.sha256}"`) return res.status(304).end();
    if (asJson) { res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; sandbox" }); return res.json({ sha256: figure.sha256, svg: figure.bytes.toString('utf8') }); }
    return res.send(figure.bytes);
  };
  router.get('/:id/figure', rateLimit(db, 'practice-figure', { limit: 1200, windowMs: 3600000 }), sendFigure(false));
  router.get('/:id/figure/data', rateLimit(db, 'practice-figure', { limit: 1200, windowMs: 3600000 }), sendFigure(true));

  // ── The hint ladder (engine/hintLadder.js) ───────────────────────────────
  // nudge → method → worked step → full solution, strictly in order, served
  // from the server's escrowed question and charged HERE, in the account's
  // transaction, the moment a rung is served. The charge is the committed
  // level: a device cannot skip a rung (409 HINT_RUNG_ORDER), cannot lower
  // it (asking for an opened rung again re-serves it and charges nothing
  // more), and the submission commit reads the level under the same lock, so
  // a correct answer is credited with the weight left after the rungs
  // actually served. The solution rung is a reveal: the question resolves as
  // revealed, never correct. Another account's question is 404.
  //
  // The nudge from the student's own work (audit #13, K2). A nudge request may
  // carry the student's current working `lines`. When the line check is on
  // (PRI_FEATURE_LINE_CHECK, the same switch as "Check this line so far"), the
  // server runs that same guarded Step Check in the marker pool — never on a
  // line that is a final-answer attempt, never by value — and adds `work`:
  // how many lines hold and the first line that breaks. It names a line
  // number, never a value or a mark, and it is one of the question's
  // LINE_CHECKS_PER_QUESTION (the same bucket as the line check), so a hint
  // cannot be used as an extra, uncapped checker. A check that did not run,
  // or a final attempt, costs nothing and says only that. The authored nudge
  // is always served as before; nothing about the charge changes.
  router.post('/:id/hint', rateLimit(db, 'practice-hint', { limit: 400, windowMs: 3600000 }), async (req, res) => {
    const qid = String(req.params.id || '');
    const body = req.body ?? {};
    if (!UUID.test(qid)) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    if (!plain(body) || unknown(body, new Set(['rung', 'lines', 'locale'])).length || !HINT_RUNGS.includes(body.rung)) {
      return reject(res, 400, 'HINT_RUNG_INVALID', 'Choose a hint rung: nudge, method, worked or solution.');
    }
    if (body.lines !== undefined && (body.rung !== 'nudge' || !Array.isArray(body.lines) || body.lines.length > HINT_WORK_LIMITS.lines
      || !body.lines.every(l => typeof l === 'string' && l.length <= HINT_WORK_LIMITS.line))) {
      return reject(res, 400, 'HINT_WORK_INVALID', 'Working lines ride only on the nudge: at most 40 lines of 400 characters.');
    }
    if (body.locale !== undefined && !['en', 'hi'].includes(body.locale)) return reject(res, 400, 'HINT_WORK_INVALID', 'locale is en or hi.');
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const want = HINT_RUNGS.indexOf(body.rung) + 1;
    const workLines = Array.isArray(body.lines) ? body.lines.map(l => l.trim()).filter(Boolean) : [];
    const work = workLines.length && lineCheckFeatureEnabled(env) ? await hintWorkEvidence(accountId, qid, workLines, now) : null;
    const result = await db.transaction(async () => {
      const escrow = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, now]);
      if (!escrow) return { status: 404, code: 'QUESTION_NOT_FOUND' };
      const completed = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
      if (completed) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };
      const q = JSON.parse(escrow.response_json);
      if (ONE_TRY_MODES.includes(q._practiceMode) || !ladderAvailable(q)) return { status: 409, code: 'HINT_NOT_AVAILABLE' };
      // A worked-solution question offers its hints only: its solution is not a rung (it ends nothing and marks nothing; it has its own route).
      if (q.answerType === 'manual' && body.rung === 'solution') return { status: 409, code: 'HINT_NOT_AVAILABLE' };
      const level = await hintLevelOf(accountId, qid);
      // Prithagoras: a rung the answer guard emptied (it would have stated the answer) is `thin`. Nothing was shown, so nothing is charged:
      // the level the account has reached, the help recorded against the question and the mark weight stay as they were, and the student may
      // go on to the next rung without it (launch QA 26 Nov 2026, review of #1122). The other edition's ladders are served and charged as before.
      const guarded = serverEdition(env) === 'prithagoras';
      const ladder = buildHintLadder(q, { withholdAnswer: guarded });
      const emptied = r => guarded && r.rung !== 'solution' && r.thin;
      if (want > level + 1 && !ladder.slice(level, want - 1).every(emptied)) return { status: 409, code: 'HINT_RUNG_ORDER', next: nextRungAfter(level) };
      if (body.rung !== 'solution' && emptied(ladder[want - 1])) {
        const rung = ladder[want - 1];
        return { response: { authoritative: true, questionId: qid, rung: rung.rung, level, hint: null, thin: true, charged: false,
          remaining: HINT_RUNGS.length - level, markWeight: markWeightAfter(level, hintsAreFree(env)), next: nextRungAfter(level) } };
      }
      const reached = Math.max(level, want);
      if (reached > level) {
        await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-hints',?,?,?,?,?) ON CONFLICT(account_id,scope,key) DO UPDATE SET response_json=excluded.response_json",
          [accountId, qid, JSON.stringify({ level: reached, rungs: HINT_RUNGS.slice(0, reached), at: now }), digest({ qid, level: reached }), now, now + MAX_AGE]);
        // Also recorded per content, so a hint on this copy follows the item
        // to any other copy's support (attemptSupport.js, help-on-copy).
        await markHelp(db, accountId, qid, `hint:${HINT_RUNGS[reached - 1]}`, now);
      }
      if (body.rung === 'solution') {
        const revealed = await commitReveal(accountId, qid, now, true);
        if (revealed.status) return revealed;
        return { response: { ...revealed.response, rung: 'solution', level: HINT_RUNGS.length, remaining: 0, endsQuestion: true } };
      }
      const rung = ladder[want - 1];
      return { response: { authoritative: true, questionId: qid, rung: rung.rung, level: reached,
        hint: rung.text, thin: rung.thin, remaining: HINT_RUNGS.length - reached,
        markWeight: markWeightAfter(reached, hintsAreFree(env)), next: nextRungAfter(reached) } };
    }, { accountScope: accountId, lock: syncLockKey(accountId) });
    if (!result.status && work) {
      // Charged only after the rung was served, and only for a check that ran.
      let shown = work;
      if (work.charge) {
        const cap = await consumeRateLimit(db, work.capBucket, { limit: LINE_CHECKS_PER_QUESTION, windowMs: LINE_CHECK_WINDOW_MS }, now);
        shown = cap.allowed ? work.reply : { status: 'limit' };
        if (cap.allowed) await markHelp(db, accountId, qid, 'line-check', now);
      }
      const locale = body.locale === 'hi' ? 'hi' : 'en';
      result.response.work = shown;
      // The Socratic nudge about THIS step (engine/slipHint.js), only after a
      // line check that ran and charged. The engine's id for the move stays here.
      const stepped = stepNudge(shown, work.charge ? work.move : null, locale);
      result.response.workNote = stepped.note;
      if (stepped.stepHint) result.response.stepHint = stepped.stepHint;
    }
    if (result.status) {
      const message = result.code === 'HINT_RUNG_ORDER' ? 'Open the hint rungs in order.'
        : result.code === 'HINT_NOT_AVAILABLE' ? 'This question offers no hints.'
          : result.status === 404 ? 'This question does not belong to this account.' : 'This question has been completed.';
      return res.status(result.status).json({ error: { code: result.code, message }, ...(result.next ? { next: result.next } : {}) });
    }
    return res.status(200).json(result.response);
  });

  router.post('/:id/submit', rateLimit(db, 'practice-grade', { limit: 300, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const body = req.body;
    const qid = String(req.params.id || '');
    if (!UUID.test(qid) || !plain(body) || unknown(body, GRADE_FIELDS).length) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'A server-issued question and allowed answer fields are required.');
    }
    const submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
    const mode = body.mode ?? 'typed';
    if (!ID.test(submissionId) || !['typed', 'ink', 'photo'].includes(mode) ||
        !limitedText(body.answer, 12000) ||
        !acceptableWorking(body.steps)) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'Supply a valid stable submission key and limited mathematical working.');
    }
    if (req.get('idempotency-key') && req.get('idempotency-key') !== submissionId) {
      return reject(res, 400, 'IDEMPOTENCY_KEY_MISMATCH', 'The header and submission key must agree.');
    }
    if (body.ms !== undefined && (!Number.isSafeInteger(body.ms) || body.ms < 0 || body.ms > 86_400_000)) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'Invalid answer duration.');
    }
    // `deviceHelp: true` — help the device showed that the server never served
    // (the tutor's offline fallback, the authored hint shown with no
    // connection). It can only make an attempt LESS independent, so the
    // device's word is enough for it; nothing can claim independence
    // (attemptSupport.js). Only `true` is accepted.
    // `answerTyped: true` — the student typed the final answer themselves (the box that asks for it when Pri could
    // not read that line). Only meaningful with a picture; only `true` is accepted.
    if (body.answerTyped !== undefined && (body.answerTyped !== true || body.image === undefined)) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'answerTyped, when sent, is true and goes with a picture.');
    }
    if (body.deviceHelp !== undefined && body.deviceHelp !== true) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'deviceHelp, when sent, is true.');
    }
    // ── A handwritten or photographed answer may carry its own picture ──────
    // Submit used to be three requests for one press: /recognize (mint a
    // receipt for the picture), /recognition/:receipt/confirm (when the answer
    // is not the whole transcript — the usual case: the answer is the last
    // line of the page) and then this route. Each repeated the same session,
    // consent, rate-limit and lock work. A submission may now send the picture
    // instead of a receipt, and this one request does what the three did, in
    // the same order and under the same checks:
    //
    //   · the picture's reading comes from recognitionOps — only the
    //     transcript the student asked for and was shown is reused; a picture
    //     never read is refused (RECOGNITION_READ_EXPIRED) and nothing is
    //     paid for or marked (#440: Submit never buys a read);
    //   · the reader is sent the picture and nothing else. The answer in this
    //     body, the question, its solution and its key never reach it: reading
    //     stays answer-blind (handwritingProvider.js);
    //   · the reading never sets a mark: the deterministic marker marks the
    //     ANSWER TEXT in this body, exactly as for a receipt — the reading is
    //     only the evidence the text came from the student's page;
    //   · the provider's receipt, and — when the submitted answer is not the
    //     transcript, or the reader asked for confirmation — the student's
    //     correction receipt, are written in the SAME transaction as the mark,
    //     after the same live-session and locked-consent recheck;
    //   · the same request rate limit as /recognize is counted.
    //
    // A receipt and a picture together are refused: a submission names one
    // source of its reading.
    const withPicture = body.image !== undefined;
    if (withPicture && (typeof body.image !== 'string' || mode === 'typed' || body.transcriptionReceipt !== undefined)) {
      return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'Send either a reading receipt or the picture of a handwritten or photographed answer.');
    }
    if (withPicture) {
      try { validateImage(body.image); }
      catch (error) { return reject(res, error.status || 400, error.code || 'RECOGNITION_IMAGE_INVALID', error.message || 'Invalid image.'); }
    }
    // ── The original the answer was read from (standard #08) ─────────────
    // The student's own strokes or photographed page, checked against its
    // SHA-256 here, before anything is read or marked, and kept in the same
    // transaction as the mark. A typed answer has none. It is never sent to
    // any reader: reading happened before Submit and stays answer-blind.
    let original = null;
    if (body.original !== undefined) {
      if (mode === 'typed') return reject(res, 400, 'PRACTICE_SUBMISSION_INVALID', 'A typed answer has no handwriting to keep.');
      try { original = parseOriginal(body.original, { mode, picture: withPicture ? body.image : null }); }
      catch (error) {
        if (error instanceof OriginalRefused) return reject(res, error.status, error.code, error.message);
        throw error;
      }
    }
    const accountId = req.platformSession.account_id;
    // The key remembers the request it answered, the picture and the original
    // included (by digest). A request without them hashes exactly as it always
    // did, so a submission in flight across a deploy still replays.
    const hash = digest({ qid, submissionId, answer: body.answer, mode, steps: body.steps ?? [], transcriptionReceipt: body.transcriptionReceipt || null, ms: body.ms ?? null,
      ...(withPicture ? { picture: createHash('sha256').update(body.image).digest('hex') } : {}),
      ...(body.deviceHelp === true ? { deviceHelp: true } : {}),
      ...(body.answerTyped === true ? { answerTyped: true } : {}),
      ...(original ? { original: original.sha256 } : {}) });
    const now = Date.now();
    const idKey = qid + ':' + submissionId;
    // `let`: a submission that carries its picture is judged only on the lines the reading floor lets through
    // (applyReadingFloor, section 1b); typed work and receipts are unchanged.
    // `markAnswer`: what the engine is given as the answer (the submitted answer, less any line the reading floor left out of a
    // question answered by its working).
    let markAnswer = body.answer;
    let working = Array.isArray(body.steps) ? body.steps.join('\n') : String(body.steps || '');
    // The reader's own TeX for the lines it read, kept on the server beside their text (never sent by the client).
    // A submitted line is matched to it only by identical text, so a line the student edited carries none. The line
    // checker may use it to tick or to leave a note, never to cross (arithmeticLines.js).
    let workingLatex = null;
    let workingGaps = null;

    // ── Mark first, with no transaction open; then commit under the lock ────
    // The marker runs in a worker thread (markerPool.js) and is awaited, so it
    // cannot run inside the account's transaction: on SQLite one connection
    // serves every request, and an open transaction held across an await lets
    // other requests' statements into it. So a submission is three steps:
    //
    //   1. READ, outside any transaction, everything that says whether this
    //      submission may be marked at all and what it would need (`gate`).
    //   2. MARK in the pool: a pure function of the sealed question, the answer
    //      and the working. Nothing is written.
    //   3. COMMIT in the account's transaction under its lock — and there
    //      `gate` is read AGAIN from scratch. Every decision the transaction
    //      makes (replay, 409, 404, receipt, closed question, repeat, tries,
    //      resolution) is made from that second, locked read, exactly as it
    //      was before marking moved out; step 1 is only a forecast. If the
    //      state moved in between so that the commit needs something step 2
    //      did not compute, nothing is written and the steps run again.
    //
    // So two submissions racing on one question are still ordered by the
    // lock: the second sees the first's try (or its completion) in its own
    // locked read and can never also be accepted as the first try.
    const gate = async () => {
      // Everything this decision reads about the submission — an earlier reply
      // under this key, the sealed question, the reading receipt, a completion
      // and the tries — is this account's own rows of one table, read in one
      // statement (recordsOf) and judged in the order it always was.
      const token = mode !== 'typed' && !withPicture && typeof body.transcriptionReceipt === 'string' && ID.test(body.transcriptionReceipt)
        ? body.transcriptionReceipt : null;
      const held = await recordsOf(db, accountId, now, [
        { scope: 'practice-grade', key: idKey, live: true },
        { scope: 'practice-question', key: qid, live: true },
        ...(token ? [{ scope: 'practice-recognition', key: token, live: true }] : []),
        { scope: 'practice-completion', key: qid },
        { scope: 'practice-tries', key: qid },
        // The help the server served on this question and the hint rungs it
        // charged: read with the rest, in this one statement, so the submit
        // path adds no round trip for them (attemptSupport.js helpRecordsFor).
        { scope: 'practice-tutor-help', key: qid },
        { scope: 'practice-help-plan', key: qid },
        { scope: 'practice-hints', key: qid }]);
      // Replay comes before the closed-question check: the reply to a request
      // that committed before a timeout remains available for safe recovery.
      const prior = held.get('practice-grade');
      if (prior) return prior.request_digest === hash ? { response: JSON.parse(prior.response_json) } : { status: 409, code: 'IDEMPOTENCY_KEY_REUSED' };

      const sealed = held.get('practice-question');
      if (!sealed) return { status: 404, code: 'QUESTION_NOT_FOUND' };

      // A submission that carries its own picture has no receipt yet: the
      // picture is read below and its receipt is written with the mark.
      if (mode !== 'typed' && !withPicture) {
        if (!token) return { status: 422, code: 'RECOGNITION_RECEIPT_REQUIRED' };
        const evidence = held.get('practice-recognition');
        if (!evidence) return { status: 422, code: 'RECOGNITION_RECEIPT_INVALID' };
        const proof = JSON.parse(evidence.response_json);
        if (proof.mode !== mode || proof.text !== body.answer || proof.questionId !== qid) {
          return { status: 422, code: 'RECOGNITION_RECEIPT_MISMATCH' };
        }
        if (proof.providerNeedsConfirmation === true) return { status: 422, code: 'RECOGNITION_CONFIRMATION_REQUIRED' };
      }
      if (held.get('practice-completion')) return { status: 409, code: 'QUESTION_ALREADY_GRADED' };

      const q = JSON.parse(sealed.response_json);
      // A worked-solution question has no key: nothing is marked, ever (its solution is /solution).
      if (q.answerType === 'manual') return { status: 409, code: 'PRACTICE_NOT_MARKED' };
      // Whether this content has been resolved before, and whether a try has
      // been spent on any copy of it: both are records of one scope, asked for
      // together (they were two statements).
      const triedKeys = triedKeysOf(q);
      const known = await seenAmong(db, accountId, [...seenKeysOf(q), ...triedKeys], now);
      // Decided now, not only at issue: several copies of one question can be
      // issued before any is resolved, and once one of them has shown its
      // solution the others are no longer new work.
      const evidence = repeatEvidenceOf(q, known);
      if (evidence) { q._repeat = true; if (evidence.ambiguous) q._repeatEvidence = 'legacy'; }
      const priorTry = held.get('practice-tries') || null;
      const tries = priorTry ? Number(JSON.parse(priorTry.response_json).tries) || 0 : 0;
      // A try spent on ANY copy of this content is spent on this one: the
      // first try is not renewed by asking for the question again. Content
      // already resolved is a repeat, which earns nothing and keeps its own
      // two tries.
      const spent = tries >= 1 || (q._repeat !== true && triedKeys.some(key => known.has(key)));
      // The hint rungs served so far, as the server charged them.
      let hintLevel = 0;
      try { hintLevel = held.get('practice-hints') ? rungLevelOf(JSON.parse(held.get('practice-hints').response_json).level) : 0; } catch { hintLevel = 0; }
      // The reading receipt this answer stands on, for the original's reading
      // layer (what was read beside what the student confirmed).
      const readingProof = token && held.get('practice-recognition') ? JSON.parse(held.get('practice-recognition').response_json) : null;
      return { sealedJson: sealed.response_json, q, priorTry, tries, spent, hintLevel, readingProof, helpRows: { marker: held.get('practice-tutor-help') || null, plan: held.get('practice-help-plan') || null } };
    };
    const refuse = outcome => reject(res, outcome.status, outcome.code,
      outcome.code === 'QUESTION_NOT_FOUND' ? 'This question does not belong to this account.'
        : outcome.code === 'PRACTICE_NOT_MARKED' ? 'This question is not marked. Ask for its worked solution.'
        : outcome.code === 'AUTH_REQUIRED' ? 'Sign in again before retrying this answer.'
          : outcome.status === 403 ? 'Guardian consent changed while this answer was being checked.'
            : 'The submission cannot be accepted.');

    // Evidence the commit turned out to need although step 1 forecast it would
    // not (another submission spent the first try meanwhile).
    let evidenceForced = false;
    // The AI line check's result for this request (see 2b), computed at most once.
    let aiCheck = null, aiCheckDone = false;
    // The reading of a picture this submission carries (read once, kept across
    // the rounds below).
    let reading = null;
    const writtenWorking = withPicture || mode !== 'typed';
    for (let round = 0; round < 3; round++) {
      // ── 1. Read ──────────────────────────────────────────────────────────
      // Three independent reads, asked for together rather than one after the
      // other. Their answers are still used in the order they always were.
      const [forecast, cooling, consentBlockedBefore] = await Promise.all([
        gate(), markerCooldownUntil(db, accountId), consentBlockedNow(db, accountId)]);
      if (forecast.status) return refuse(forecast);
      if (forecast.response) return res.status(200).json(clientVisibleGrade(forecast.response));
      // An account that has just had several entries stopped at the deadline
      // waits (markerPool.js MARKER_COOLDOWN). A committed receipt is replayed
      // above regardless: recovering a reply costs no marking.
      if (cooling) return sendMarkerCooldown(res, cooling);

      // ── 1b. Read the picture, when the submission carries one ───────────
      // After the replay above, so recovering a committed reply never reads
      // (or is rate limited or charged) again. Answer-blind: the reader is
      // handed the picture, and at most a bare stem-symbol list (recognitionOps → handwritingProvider).
      if (withPicture && !reading) {
        const verdict = await timePhase('limit', () => consumeRateLimit(db, `practice-recognize:${sha256(accountId).slice(0, 24)}`, RECOGNIZE_LIMIT));
        if (!verdict.allowed) {
          res.set('RateLimit-Remaining', '0');
          res.set('RateLimit-Reset', String(Math.ceil(verdict.resetAt / 1000)));
          res.set('Retry-After', String(Math.max(1, Math.ceil((verdict.resetAt - Date.now()) / 1000))));
          return reject(res, 429, 'RATE_LIMITED', 'Too many requests. Try again later.');
        }
        let read;
        try {
          // Read on request (#440): Submit never buys a read. Only a reading the
          // student asked for (Read my answer / Read my photo) is replayed; a
          // picture never read is refused before anything is marked.
          read = await recognitionOpsFor(db).read({ db, accountId, image: body.image, env, transcribe, requestId: req.requestId, paid: false });
          if (read.missing) return reject(res, 409, 'RECOGNITION_READ_EXPIRED', 'This page needs to be read again before it can be submitted. Press Read again.');
          if (read.refusal) return sendRecognitionRefusal(res, read.refusal);
        } catch (error) {
          if (error instanceof HandwritingProviderError) return reject(res, error.status, error.code, error.message);
          return reject(res, 502, 'RECOGNITION_FAILED', 'The answer could not be read this time.');
        }
        const text = String(read.result?.text || '');
        if (!text || !limitedText(text, 12000)) {
          return reject(res, 422, 'RECOGNITION_EMPTY', 'No reliable answer transcription was returned.');
        }
        const needsConfirmation = read.result.needsConfirmation === true;
        // The student's own correction of the reading — exactly what
        // /recognition/:receipt/confirm records, and under its rule: a
        // correction is never blank.
        const corrected = text !== body.answer || needsConfirmation;
        // ── The reading floor (owner decision 19 Nov 2026, ADR-0001 amendment) ──
        // The student no longer confirms the reading. In its place: a line the reader read below
        // PRI_HANDWRITING_CONFIDENCE_FLOOR (never lowered), flagged uncertain, or blank is NEVER judged. It
        // is dropped from step checking and from the final answer, and comes back as "couldn't read"
        // (not checked): no tick, no cross. A final answer that is unreadable or absent is not marked
        // wrong: 200 FINAL_ANSWER_UNREADABLE, nothing recorded, no try spent, the page and reading kept.
        // The reader never saw the answer, and the engine alone judges what is left. A line the student
        // edited is their own text, absent from the read lines, and so is judged as typed.
        const readLines = Array.isArray(read.result.lines) ? read.result.lines
          // fail closed: a kept read with no per-line record is one doubtful block, never a judgeable page
          : String(read.result.text || '').split('\n').map(t => ({ text: t, confidence: Number(read.result.confidence), uncertain: read.result.needsConfirmation === true }));
        const floorOf = Number.isFinite(Number(read.result.confidenceFloor)) ? Number(read.result.confidenceFloor) : providerStaticStatus(env).confidenceFloor;
        // The card sends the working as ONE string, a line to each row (a list is accepted too). A string used to leave this empty,
        // so the reading floor saw no working lines and a line the reader was unsure of was still checked (26 Nov 2026).
        const stepsSent = Array.isArray(body.steps) ? body.steps.map(String) : (typeof body.steps === 'string' && body.steps.trim() ? body.steps.split('\n') : []);
        // A question answered BY its working (answerType 'working') sends its lines as the answer itself: there is no
        // separate final-answer line, so the floor is applied to those lines and the answer is unreadable only when no
        // judged line is left. Any other question: the working is `steps` and the final answer is `answer`.
        const byWorking = forecast.q?.answerType === 'working';
        const answerLines = byWorking ? String(body.answer).split('\n') : null;
        const floored = byWorking
          ? applyReadingFloor({ readLines, floor: floorOf, steps: answerLines, answer: answerLines.find(l => l.trim()) ?? '', answerTyped: true })
          : applyReadingFloor({ readLines, floor: floorOf, steps: stepsSent, answer: body.answer, answerTyped: body.answerTyped === true });
        const lineStates = (byWorking ? answerLines : stepsSent).map((_, i) => (floored.excluded.includes(i) ? 'not-read' : 'judged'));
        if (byWorking ? floored.judged.length === 0 : floored.answerUnreadable) {
          return res.status(200).json({ authoritative: true, questionId: qid, submissionId, resolved: false, code: 'FINAL_ANSWER_UNREADABLE',
            unreadable: true, studentConfirmed: false, excludedLines: floored.excluded, lineStates,
            message: 'Pri couldn\u2019t read your final answer. Rewrite that line or type it here.', serverAcknowledgedAt: now });
        }
        // (an absent answer was answered above: FINAL_ANSWER_UNREADABLE; this guards a blank answer that got through)
        if (corrected && !body.answer.trim()) {
          return reject(res, 400, 'RECOGNITION_CORRECTION_INVALID', 'Provide corrected text for a valid server receipt.');
        }
        if (byWorking && floored.excluded.length) markAnswer = answerLines.filter((_, i) => !floored.excluded.includes(i)).join('\n');
        else if (floored.excluded.length) working = stepsSent.filter((_, i) => !floored.excluded.includes(i)).join('\n');
        // Where the reading floor dropped a line: the kept line at each of these positions follows a line the engine never saw, so a
        // line there is never crossed as a false continuation of the line above it (engine/lineChains.js, `gaps`).
        if (!byWorking && floored.excluded.length) {
          workingGaps = []; let kept = 0;
          stepsSent.forEach((t, i) => { if (floored.excluded.includes(i)) { if (!workingGaps.includes(kept)) workingGaps.push(kept); } else if (String(t).trim()) kept++; });
        }
        if (!byWorking) workingLatex = readLines.filter(l => cleanLatex(l?.latex)).map(l => ({ text: String(l.text ?? ''), latex: cleanLatex(l.latex) }));
        reading = { text, needsConfirmation, corrected, reused: read.reused === true, recognizedAt: Date.now(),
          studentConfirmed: false, excludedLines: floored.excluded, lineStates,
          readLines: readLines.map(l => ({ text: String(l?.text ?? ''), confidence: Number(l?.confidence), uncertain: l?.uncertain === true })), floor: floorOf };
      }

      // ── 2. Mark ──────────────────────────────────────────────────────────
      // One round trip: the answer, and the working only when the reply could
      // use it (the answer is right, or a wrong answer resolves the question).
      const marked = await timePhase('marker', () => markerPool().run('practice', {
        q: forecast.q, answer: markAnswer, working, ...(workingLatex?.length ? { workingLatex } : {}), ...(workingGaps?.length ? { workingGaps } : {}),
        evidenceIfWrong: evidenceForced || writtenWorking || forecast.spent || ONE_TRY_MODES.includes(forecast.q._practiceMode)
      }, { key: accountId }));
      // Refused before it ran: nothing marked, nothing spent, same key retries.
      if (!marked.ok && marked.code === MARKING_BUSY) return sendMarkerBusy(res);
      let result, evidence, workingNotRead = false;
      if (marked.ok) ({ result, evidence } = marked.value);
      else {
        // MARKING_TOO_COMPLEX: the worker was stopped at its deadline (or
        // died). What it had finished before that is a complete result of the
        // same deterministic code; what it had not finished is unknown, and
        // unknown is never turned into a verdict.
        await recordMarkerKills(db, accountId);
        const answered = marked.partials.find(part => part?.result)?.result;
        // RULE (answer not marked in time) — the entry is UNREADABLE. Exactly
        // like an entry the marker cannot parse: 200, invalid, no try spent,
        // no marks, no step report, nothing about the key — and nothing is
        // written, not even a receipt, so it is no attempt of any kind. (The
        // reply has the shape of every grade reply, `attemptId` included,
        // because the shipped client refuses a reply without one; as for any
        // unreadable entry, that id names no recorded attempt.)
        // RULE (blank answer, working not read in time) — the working WAS the
        // whole entry, so there is no verdict to stand on: unreadable too. It
        // is never recorded as a working-only attempt that earned nothing.
        if (!answered || (answered.invalid === true && body.answer.trim() === '')) {
          return res.status(200).json({ authoritative: true, questionId: qid, submissionId, attemptId: randomUUID(),
            correct: false, invalid: true, resolved: false, tooComplex: true, code: MARKING_TOO_COMPLEX,
            marksEarned: 0, marksPossible: marksPossibleFor(forecast.q),
            triesLeft: 1, feedback: TOO_COMPLEX_MESSAGE, trapWhy: null,
            contentId: opaqueContentId(forecast.q.contentId), serverAcknowledgedAt: now,
            stepReport: null, partial: null });
        }
        // RULE (answer marked in time, working not) — the answer's verdict
        // stands; the working is reported as NOT READ and earns nothing. A
        // right answer has its full marks whatever the working says, so it
        // loses nothing; a wrong answer gets no method marks from lines nobody
        // read. This mirrors what the engine itself does with a line too long
        // to check, and it cannot be used to test an answer for free: the
        // reply depends on the working's cost, never on whether the answer is
        // right, and the try is spent exactly as it would have been.
        result = answered;
        evidence = { stepReport: result.stepReport || null, partial: null };
        workingNotRead = true;
      }

      // ── 2b. The AI line check (Prithagoras only, off unless PRI_FEATURE_AI_LINE_CHECK=1) ──
      // After every mark was computed (the marker above is finished: `result` and `evidence` are what decide the marks) and BEFORE the
      // transaction opens (a provider call is never held inside one). Its result is feedback on lines the engine left open: it is folded
      // into the displayed report below, after the marks and the scheme pay, and no mark reads it. Once per request, whatever the rounds.
      // Never in a sealed context (Rush, Match, Placement, review), never for a question that is not marked this reply.
      if (!aiCheckDone && marked.ok && evidence && !workingNotRead && !result.invalid && working.trim() !== ''
        && aiLineCheckEnabled(env) && ['practice', 'task'].includes(forecast.q._practiceMode || 'practice')
        && !['mcq', 'graph-sketch', 'manual'].includes(forecast.q.answerType)
        && (result.correct === true || writtenWorking || forecast.spent)) {
        aiCheckDone = true;
        const fq = forecast.q;
        const shown = evidence.shownReport ? (evidence.stepReport ? adoptProved(evidence.stepReport, evidence.shownReport) : evidence.shownReport) : evidence.stepReport;
        const key = fq.answerType === 'numeric' && Number.isFinite(Number(fq.answer?.value)) ? { kind: 'numeric', value: Number(fq.answer.value) } : null;
        const submitted = /^\s*[-\u2212]?\d+(?:\.\d+)?\s*$/.test(String(markAnswer ?? '')) ? Number(String(markAnswer).replace('\u2212', '-')) : null;
        // The engine's own award data, computed the way the commit computes it (the same pure functions); the layer only COMPARES its sentences with it.
        let marksData = null;
        try {
          const possible = marksPossibleFor(fq);
          const stamped = typeof fq._methodScheme === 'string';
          const faOnly = fq._marking === FINAL_ANSWER_MARKING;
          const sch = !faOnly && stamped ? schemePay({ q: fq, report: evidence.stepReport || null, topic: evidence.topicTicks ?? null, correct: result.correct === true, marksPossible: possible, env }) : null;
          const counted2 = faOnly || stamped ? { stepReport: evidence.stepReport || null, partial: sch?.paid && !result.correct ? sch.partial : null, ...(stamped && evidence.topicTicks !== undefined ? { topicTicks: evidence.topicTicks } : {}) } : evidence;
          marksData = { awarded: practiceMarksEarned(fq, result, counted2, possible), possible,
            rows: sch?.paid ? sch.items.map(i => ({ text: String(i.text ?? ''), marks: Number(i.marks) || 0, awarded: i.awarded === true, lines: Array.isArray(i.lines) ? i.lines : [], reason: String(i.reason ?? '') })) : null };
        } catch { marksData = null; }
        try {
          aiCheck = await runAiLineCheck({
            question: fq, questionId: qid, working, report: shown, env, marks: marksData,
            reference: [`Answer: ${answerTextFor(fq)}`, ...(Array.isArray(fq.steps) ? fq.steps.slice(0, 14).map(st => `${String(st?.h ?? '')}: ${String(st?.d ?? '')}`) : [])].join('\n'),
            answer: { key, correct: result.correct === true, submitted },
            reserve: () => reserveLineCheck(db, { accountId, env, now })
          });
        } catch { aiCheck = null; }
      }

      // ── 3. Commit ────────────────────────────────────────────────────────
      const outcome = await timePhase('commit', () => db.transaction(async () => {
        // Marking took time on another thread. A student may have signed out,
        // the session may have expired, or a guardian may have withdrawn
        // consent meanwhile: authority is rechecked where the grade commits.
        // A submission that carries its picture also writes a reading receipt,
        // and a receipt is never written for an account whose consent is
        // blocked — /recognize refuses that unconditionally where it commits.
        // So for a picture the consent check here is unconditional too.
        const refused = await authorityAtCommit(db, req, accountId, withPicture ? false : consentBlockedBefore);
        if (refused) return refused;
        // The authoritative read. Whatever it finds decides; the forecast is
        // not consulted except to notice that the marked question changed.
        const state = await gate();
        if (state.status || state.response) return state;
        if (state.sealedJson !== forecast.sealedJson) return { again: true };
        const { q, priorTry, tries, spent, hintLevel, readingProof, helpRows } = state;
      // Only after submission may authored misconception feedback be revealed.
      // Never trust a caller-supplied explanation or make the device infer
      // correctness from a withheld canonical answer.
      const trapProbes = [
        ...(Array.isArray(q.traps) ? q.traps : []),
        ...Object.values(q.answer?.optionTraps || {}).map(why => ({ why }))
      ];
      const optionWhy = !result.correct && q.answerType === 'mcq'
        ? q.answer?.optionTraps?.[Number(body.answer)] : null;
      const marksPossible = marksPossibleFor(q);
      // Working sent without a final answer is an attempt whether or not its
      // lines are right, and spends a try either way. Were only true working
      // an attempt, a false line would be refused for free and each refusal
      // would say "this step is wrong" — an unlimited check of every guess.
      const workingOnly = result.invalid === true && body.answer.trim() === '' && working.trim() !== '';
      const invalid = Boolean(result.invalid && !workingOnly);
      // Invalid input is not a failed mathematical attempt: do not consume a try or close the question.
      // CTO ruling 19 Nov 2026 (ADR-0001 amendment): written working (a picture, or an ink/photo reading) is ONE
      // authoritative attempt: the first Mark my working resolves the question, right or wrong, so the student gets the
      // full marked page. Decided HERE from what the request carries, never from a client flag. Typed and multiple-choice
      // answers keep their two tries. An unreadable final answer returned earlier and recorded nothing.
      const resolved = !invalid && Boolean(result.correct || spent || writtenWorking || ONE_TRY_MODES.includes(q._practiceMode));
      // The working is checked once, and only by the reply that resolves the
      // question — see "What an open question may be told about its working".
      // It was computed in step 2; if this locked read resolves a question the
      // forecast did not expect to resolve, it is computed now and the commit
      // is retried — never guessed, and never skipped.
      if (resolved && !evidence) return { again: true, needEvidence: true };
      // A question sealed final-answer-only (editionBanks.js) earns nothing
      // from its working HERE, where the mark commits, whatever the process's
      // method-mark switch says: its lines are still reported, as feedback.
      // (A question stamped before the mode was known, in a one-try mode, is final-answer only too.)
      const oneTryStamp = typeof q._methodScheme === 'string' && ONE_TRY_MODES.includes(q._practiceMode);
      const finalAnswerOnly = q._marking === FINAL_ANSWER_MARKING || oneTryStamp;
      // A scheme question never reaches the generic method rubric: the scheme pays it or it stays on the final answer. The scheme is paid
      // from the DETERMINISTIC step report of the evidence (the engine's own, before the interpreter's reading is folded in for display):
      // a line only the interpreter ticks can never earn a criterion. Why a scheme did not pay stays on the server (`scheme.reason`).
      const schemeQuestion = typeof q._methodScheme === 'string' && !oneTryStamp;
      const scheme = resolved && !invalid && !finalAnswerOnly && schemeQuestion
        ? schemePay({ q, report: evidence.stepReport || null, topic: evidence.topicTicks ?? null, correct: result.correct === true, marksPossible, env }) : null;
      const counted = resolved && (finalAnswerOnly || schemeQuestion)
        ? { stepReport: evidence.stepReport || null, partial: scheme?.paid && !result.correct ? scheme.partial : null, ...(schemeQuestion && evidence.topicTicks !== undefined ? { topicTicks: evidence.topicTicks } : {}) } : evidence;
      const { stepReport, partial, markingReport } = resolved ? counted : { stepReport: null, partial: null };
      const notRead = resolved && workingNotRead && working.trim() !== '';
      // After the engine's step check, never before it, and rules only (the model arm is unreachable here).
      const lineInterpretation = resolved && !invalid && !notRead
        ? await interpretAfterStepCheck({ question: q, working, stepReport, env }) : null;
      // A question answered BY its working (the answer is the lines) has a
      // marker's verdict that is itself a verdict on the lines.
      const answeredByWorking = q.answerType === 'working' || Boolean(result.stepReport);
      const markerFeedback = String(optionWhy || result.feedback || '').slice(0, 3000);
      // An authored trap for a typed value says WHY a student would write that value ("the sine is 1"). It is shown only when the
      // student's own lines do not already answer it: when the page has verified lines and then a crossed line, the crossed line's own
      // message is what is said (the trap would otherwise contradict correct working, e.g. sin(5π/6) = 1/2 written, then a wrong sum).
      const lineLevel = lineLevelFeedback(stepReport, { resolved, invalid, correct: result.correct === true, optionWhy });
      const answerFeedback = lineLevel || markerFeedback;
      const ownTrap = !result.correct && !lineLevel
        ? trapProbes.find(t => t?.why && String(t.why) === markerFeedback)?.why || null : null;
      // What the marker says about a wrong answer is information about the
      // right one. An authored trap for a typed value can state the answer
      // outright ("… so the least value is 16"); so can "there are 7 solutions
      // — you've given 1" or "that is the transpose"; and the explanation of a
      // wrong multiple-choice option can name the keyed one ("… a polynomial
      // of degree 1 is called linear") or pick it out without naming it ("the
      // direction is right but the sign of the boundary is not"). No filter
      // on the wording can be trusted with that. So while the question is
      // open, for every answer type, the reply says only that the try was
      // wrong: nothing the marker derived from the key, and no misconception.
      // The explanation is kept with the try and comes back with the reply
      // that resolves the question.
      const feedback = resolved || invalid
        ? answerFeedback
        : workingOnly ? OPEN_FEEDBACK.workingOnly
          : working.trim() || answeredByWorking ? OPEN_FEEDBACK.working : '';
      const deferredTrap = priorTry ? JSON.parse(priorTry.response_json).trapWhy || null : null;
      // On resolution: this answer's own trap, or — when this answer is wrong
      // and names none — the first try's. `firstTryTrapWhy` carries the first
      // try's trap whatever this answer was, so a misconception shown on the
      // first try is not lost when the second try is right.
      const trapWhy = !resolved || result.correct ? null : ownTrap || deferredTrap;
      // Blank final answers are not automatically attempts: verified positive
      // method evidence alone makes an otherwise blank response gradable.
      // Unreadable working or an invalid NONBLANK answer still cannot earn
      // marks. This prevents rewarding a mere copy of the question.
      const workingOnlyCredit = workingOnly && Number.isInteger(partial?.awarded) && partial.awarded > 0;
      // A question carrying the Board's scheme is marked by it whether the
      // answer is right or wrong (markerOps.practiceMarksEarned).
      const marksEarned = invalid ? 0 : practiceMarksEarned(q, result, resolved ? counted : null, marksPossible);
      const said = !resolved ? feedback : workingOnlyCredit ? partial.note : workingOnly ? (partial?.note || 'There is no final answer here, and this working does not earn a mark.') : feedback;
      const attemptId = randomUUID();
      // The hint ladder's charge, from the level committed under this lock.
      // `marksEarned` stays the deterministic engine's mark; `creditedMarks`
      // is that mark times the weight the served rungs left.
      const ladder = ladderEvidence(hintLevel, hintsAreFree(env));
      const creditedMarks = Math.round(marksEarned * ladder.markWeight * 100) / 100;
      // What the error notebook may file a wrong resolution under: only what
      // the deterministic engine diagnosed — the authored trap its feedback
      // matched, or a high-confidence Step Check diagnosis. Nothing is
      // inferred, and a slip that names neither is not filed.
      let misconception = null;
      let slipCode = null;
      if (resolved && !result.correct && !invalid) {
        if (trapWhy) misconception = { id: misconceptionIdForTrap(q.subtopic, trapWhy), source: 'trap', label: misconceptionLabel(trapWhy) };
        else {
          const diagnosis = counted?.stepReport?.diagnosis;
          const id = diagnosis && diagnosis.confidence === 'high' && diagnosis.code !== 'counterexample' ? misconceptionIdForDiagnosis(diagnosis) : null;
          if (id) misconception = { id, source: 'step', label: misconceptionLabel(diagnosis.title || '') || null };
          // A topic catalogue's own code (misconceptions/topics), kept beside the
          // ontology id so "the same slip again" can read topic slips too.
          if (diagnosis && typeof diagnosis.topic === 'string' && typeof diagnosis.code === 'string' && /^[a-z0-9._:-]{1,80}$/i.test(diagnosis.code)) slipCode = diagnosis.code;
        }
      }
      const response = { authoritative: true, questionId: qid, submissionId, attemptId,
        correct: result.correct === true, invalid, resolved,
        marksEarned, marksPossible,
        // An open try's reply keeps its fixed, silent shape; the ladder's
        // charge is stated by the reply that resolves the question.
        ...(resolved ? { hintLevel: ladder.hintLevel, markWeight: ladder.markWeight, creditedMarks } : {}),
        triesLeft: resolved ? 0 : 1,
        feedback: said + (notRead ? (said ? ' ' : '') + WORKING_NOT_READ_NOTE : ''), trapWhy,
        ...(notRead ? { workingNotRead: true } : {}),
        ...(resolved && deferredTrap ? { firstTryTrapWhy: deferredTrap } : {}),
        contentId: opaqueContentId(q.contentId), serverAcknowledgedAt: now,
        ...(q._repeat === true ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}),
        // An entry that is not an attempt costs nothing, so it may not return
        // line-by-line verdicts either: they would be a free answer oracle.
        // What the marked page draws: the engine's report with the interpreter's line verdicts folded in (feedback only;
        // `partial` and every mark above were computed from the engine's report alone).
        stepReport: invalid ? null : reportWithInterpretation({ stepReport, lineInterpretation, working }), partial: invalid ? null : partial,
        // The signed scheme's criteria, each tied to the line numbers of the deterministic report that earned it (the page numbers its lines the same way); only when the scheme paid.
        ...(scheme?.paid ? { methodCriteria: { typeId: scheme.typeId, digest: scheme.digest, items: scheme.items } } : {}),
        // Only a paying scheme says so; why one did not pay stays on the server (schemePay's `reason`).
        ...(scheme?.paid ? { methodScheme: { typeId: scheme.typeId, paid: true } } : {}),
        // The report that decided `partial`, only when the displayed one differs (markerOps.stepEvidence): stored with the reply.
        ...(resolved && !invalid && markingReport ? { markingReport } : {}),
        ...(resolved && !invalid && lineInterpretation ? { lineInterpretation } : {}), ...(resolved ? {
          solution: solutionFor(q, result.sketch, scheme),
          // Supplemental aggregate marking: no per-step allocations are invented.
          ...(!invalid ? { markRows: finalAnswerRows(q, markRowsFor(q, {
            marksEarned, marksPossible, creditedMarks, attemptId, submissionId,
            correct: result.correct === true,
            partial, workingNotRead: notRead, resolved
          }), scheme?.paid === true) } : {}),
          // Only a committed resolution may disclose opportunity explanations.
          // Their ontology identity is derived by the client from these
          // server-attested authored distractor explanations, not from an answer key.
          repairOpportunities: [...new Set(trapProbes.map(t => t?.why).filter(Boolean))].slice(0, 40)
        } : {}) };
      // The page also shows the lines Pri can prove true as ticked (markerOps `shownReport`, engine/provedLines.js): feedback only, set on the reply AFTER
      // every mark and the scheme pay above, which read the engine's report (evidence.stepReport) and never this one.
      if (resolved && !invalid && !notRead && evidence && evidence.shownReport) response.stepReport = response.stepReport ? adoptProved(response.stepReport, evidence.shownReport) : evidence.shownReport;
      // A question the marker could not judge line by line says why (`noLineReport.reason`: no-working, multiple-choice, graph-sketch, board-scheme, lines-not-readable), so the page never has to guess.
      if (resolved && !invalid && !notRead && !response.stepReport && evidence && evidence.noLineReport) response.noLineReport = evidence.noLineReport;
      // The AI line check, folded into the DISPLAYED report only (after every mark and the scheme pay: nothing above reads it). A line the engine
      // judged is never touched; AI lines carry `ai` and are labelled by the page. Stored with the reply, so a re-opened page cannot change.
      if (resolved && !invalid && !notRead && aiCheck) {
        const folded = applyAiLineCheck({ report: response.stepReport || null, result: aiCheck, working, marksFinal: { awarded: marksEarned, possible: marksPossible } });
        if (folded) { response.stepReport = folded; delete response.noLineReport; }
      }
      // Everything this reply adds to the account's records goes in ONE
      // statement: the immutable reply, the completion when it resolves, and —
      // for a submission that carried its picture — the receipts /recognize
      // and /confirm would have written (same fields, plus the submission they
      // belong to).
      const records = [];
      if (reading) {
        const providerReceipt = randomUUID();
        const evidenceRow = { questionId: qid, mode, text: reading.text, recognizedAt: reading.recognizedAt,
          providerNeedsConfirmation: reading.needsConfirmation, submissionId,
          studentConfirmed: false, excludedLines: reading.excludedLines, readLines: reading.readLines, floor: reading.floor };
        records.push(['practice-recognition', providerReceipt, JSON.stringify(evidenceRow), digest(evidenceRow)]);
        let receipt = providerReceipt;
        if (reading.corrected) {
          receipt = randomUUID();
          const proof = { questionId: qid, mode, text: body.answer, parentReceipt: providerReceipt,
            correctedByStudent: true, recognizedAt: reading.recognizedAt, submissionId };
          records.push(['practice-recognition', receipt, JSON.stringify(proof), digest(proof)]);
        }
        // What the mark rests on, as /recognize and /confirm reported it: the
        // receipt, whether the student corrected the reading, and whether the
        // read was one this account had already paid for. Never the reading
        // itself: the device showed it already.
        response.reading = { receipt, corrected: reading.corrected, reused: reading.reused,
          studentConfirmed: false, excludedLines: reading.excludedLines, lineStates: reading.lineStates };
      }
      // The original, kept with the mark in this transaction and named in the
      // reply by its digest: the mark is recorded with THIS handwriting. An
      // entry that is not an attempt (invalid) keeps nothing. A page over the
      // account's quota is not kept on the server — the reply says so and the
      // device keeps its copy; the mark is unaffected.
      let keptOriginal = null;
      if (original && !invalid) {
        let read = null;
        if (reading) read = reading.text;
        else if (readingProof) {
          if (readingProof.parentReceipt) {
            const parent = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-recognition' AND key=?", [accountId, readingProof.parentReceipt]);
            try { read = parent ? JSON.parse(parent.response_json).text ?? null : null; } catch { read = null; }
          } else read = typeof readingProof.text === 'string' ? readingProof.text : null;
        }
        const kept = await keepOriginal(db, { accountId, edition, questionId: qid, submissionId, attemptId, parsed: original, now,
          reading: { read, confirmed: body.answer, corrected: reading ? reading.corrected : readingProof?.correctedByStudent === true,
            ...(reading ? { studentConfirmed: false, excludedLines: reading.excludedLines, readLines: reading.readLines } : {}),
            receipt: response.reading?.receipt || (typeof body.transcriptionReceipt === 'string' ? body.transcriptionReceipt : null) } });
        if (kept.saved) keptOriginal = kept.row;
        response.original = kept.saved ? { ...originalProof(kept.row), saved: true } : { sha256: original.sha256, saved: false, reason: kept.reason };
      } else if (original) response.original = { sha256: original.sha256, saved: false, reason: 'not-an-attempt' };
      records.unshift(['practice-grade', idKey, JSON.stringify(response), hash]);
      if (resolved) records.push(['practice-completion', qid, JSON.stringify({ attemptId, submissionId }), hash]);
      // Only `(?,?,?,?,?,?,?)` groups are joined into the statement; every value is bound.
      await db.run('INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES '
        + records.map(() => '(?,?,?,?,?,?,?)').join(','),
      records.flatMap(([scope, key, json, requestDigest]) => [accountId, scope, key, json, requestDigest, now, now + MAX_AGE]));
      if (resolved) {
        await markContentSeen(db, accountId, q, now);
        if (!recordsProgress(q)) return { response };
        // For a resolved attempt progress is committed in the very same DB
        // transaction as its immutable response, with a server-issued ID.
        // The next sequence number of the server's own event stream for this
        // account is taken by the INSERT itself (it was a statement of its
        // own). Safe for the reason it always was: this transaction holds the
        // account's sync lock, so no other writer of this stream can run.
        const cursor = await nextSyncCursor(db, accountId);
        // What the tutor policy offered on this item, if it was asked (helpPlan.js).
        // One read gives the help records and the policy's offers (attemptSupport.js).
        const helpRecords = await helpRecordsFor(db, accountId, qid, q, helpRows);
        const policyAssistance = helpRecords.policyServed;
        // What help this attempt had, from the server's own records of this
        // question (attemptSupport.js): never the device's word.
        const support = deriveSupport({ hintLevel: ladder.hintLevel, records: { ...helpRecords, deviceHelp: body.deviceHelp === true },
          solutionSeen: q._repeat === true, priorTries: tries > 0 ? tries : (spent ? 1 : 0) });
        await db.run(`INSERT INTO learning_events(server_cursor,id,account_id,device_id,device_seq,kind,entity_id,occurred_at,payload_json,created_at)
          SELECT ?,?,?, 'server-grader', COALESCE(MAX(device_seq), 0) + 1, 'graded-attempt',?,?,?,?
          FROM learning_events WHERE account_id=? AND device_id='server-grader'`,
          [cursor, attemptId, accountId, qid, now, JSON.stringify({
            attemptId, submissionId, questionId: qid, correct: response.correct,
            marksEarned: response.marksEarned, marksPossible: response.marksPossible,
            ...(q._repeat === true ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}),
            contentId: response.contentId,
            // The handwriting this mark was given on, by digest (standard #08).
            ...(keptOriginal ? { original: { id: keptOriginal.id, kind: keptOriginal.kind, sha256: keptOriginal.sha256 } } : {}),
            subtopic: q.subtopic || null, difficulty: Number(q.difficulty) || 2,
            dotpoint: typeof q.dotpoint === 'string' ? q.dotpoint : null,
            ...curriculumOf(q),
            mode: q._practiceMode || 'practice', inputMode: mode,
            // The mistake notebook's evidence (engine/mistakeNotebook.js): for
            // a wrong resolution, the student's own first broken line and the
            // examiner's note on it, exactly as the deterministic step check
            // reported them — nothing about the mark changes. A notebook twin
            // names the mistake it retries, so a right answer here fixes it.
            ...(!response.correct && !invalid ? firstErrorOf(stepReport) : {}),
            ...(typeof q._twinOf === 'string' && q._twinOf ? { twinOf: q._twinOf } : {}),
            // Hint rungs are server-committed (`hintLevel`, `hintRungs`,
            // `markWeight`, `creditedMarks`), and so, since support version 2,
            // is the rest of the help this item had (`support`,
            // `supportSources`). `hintsUsed` is the ladder's help units, 0 when
            // no rung was opened.
            hintsUsed: ladder.hintHelpUnits, ...support,
            ...ladder, creditedMarks,
            ...(misconception ? { misconception: misconception.id, misconceptionSource: misconception.source,
              ...(misconception.label ? { misconceptionLabel: misconception.label } : {}) } : {}),
            ...(slipCode ? { slipCode } : {}),
            // An active experiment's arm, the item family and the device-reported
            // time on the item (server/platform/experiments.js). Added after the
            // mark and the credit above are fixed; empty while none is active.
            ...experimentStamp(activeExperiments(env), accountId, { family: generatorOf(q), ms: body.ms ?? null }),
            ...(policyAssistance ? { policyAssistance } : {}),
            // The cause kind was shown before resolution (light assistance, uncharged).
            ...(policyAssistance?.some(x => x.causeShown === true) ? { causeShown: true } : {}),
            createdAt: now,
            serverAcknowledgedAt: now
          }), now, accountId]);
      } else if (!invalid) {
        await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-tries',?,?,?,?,?) ON CONFLICT(account_id,scope,key) DO UPDATE SET response_json=excluded.response_json",
          [accountId, qid, JSON.stringify({ tries: tries + 1, ...(ownTrap ? { trapWhy: ownTrap } : {}) }), hash, now, now + MAX_AGE]);
        if (q._repeat !== true) await markContentTried(db, accountId, q, now);
      }
      return { response };
      }, { accountScope: accountId, lock: syncLockKey(accountId) }));
      if (outcome.again) { evidenceForced = evidenceForced || outcome.needEvidence === true; continue; }
      if (outcome.status) return refuse(outcome);
      // The stored record (and the replay read from it) keeps `markingReport`; the client is told only THAT the displayed
      // report differs from the one that decided the marks, never what the report said.
      return res.status(200).json(clientVisibleGrade(outcome.response));
    }
    // The question kept changing under three attempts to commit one mark.
    // Nothing was written; the same submission key retries safely.
    return sendMarkerBusy(res);
  });

  // ── The error notebook ──────────────────────────────────────────────────
  // Wrong resolutions of THIS account's server-marked practice, filed under
  // the misconception the deterministic engine diagnosed when it committed
  // the mark (`misconception` on the graded-attempt event). A wrong answer the
  // engine named no misconception for is not filed: nothing is inferred here.
  // Each filed entry is a hypothesis about a slip, not a verdict on the
  // student (docs/research/MISCONCEPTION_ERROR_ONTOLOGY_DIAGNOSTIC_EVIDENCE_V7.md §4).
  const NOTEBOOK_SCAN = 1000;
  const NOTEBOOK_GROUPS = 40;
  const NOTEBOOK_ITEMS = 12;
  const NOTEBOOK_MODES = new Set(['practice', 'review', 'task']);
  const serverAttempts = async (accountId, limit) => (await db.all(
    "SELECT id,occurred_at,payload_json FROM learning_events WHERE account_id=? AND device_id='server-grader' AND kind='graded-attempt' ORDER BY server_cursor DESC LIMIT ?",
    [accountId, limit])).map(row => { try { return { id: row.id, at: Number(row.occurred_at), ...JSON.parse(row.payload_json) }; } catch { return null; } }).filter(Boolean);
  const filed = a => a.correct !== true && a.revealed !== true && typeof a.misconception === 'string' && a.misconception &&
    NOTEBOOK_MODES.has(a.mode || 'practice') && typeof a.subtopic === 'string' && a.subtopic;

  // The prompts of this account's resolved questions, by id, in one read per
  // hundred: the student's own history, from this account's escrow, gone once
  // that has expired.
  const promptsOf = async (accountId, ids, now) => {
    const out = new Map();
    const wanted = [...new Set(ids.filter(id => typeof id === 'string' && UUID.test(id)))];
    for (let i = 0; i < wanted.length; i += 100) {
      const chunk = wanted.slice(i, i + 100);
      // Only `?` placeholders are joined into the statement; every value is bound.
      const rows = await db.all("SELECT key,response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND expires_at>? AND key IN (" + chunk.map(() => '?').join(',') + ')',
        [accountId, now, ...chunk]);
      for (const row of rows) {
        try { out.set(row.key, JSON.parse(row.response_json)); } catch { /* unreadable escrow: no prompt */ }
      }
    }
    return out;
  };

  // F7: which bands each JEE chapter can be practised in — counts of official
  // records by recorded working length, never a rank or a score. Readable on
  // every plan (it is what the paywall shows); issuing by band is Premium.
  router.get('/bands', rateLimit(db, 'practice-bands', { limit: 240, windowMs: 3600000 }), async (req, res) => {
    // Official JEE questions belong to the India edition; Prithagoras has no such bank.
    if (banks.curriculum !== 'in') return reject(res, banks.outside.status, banks.outside.code, banks.outside.message);
    const catalog = jeeBandCatalog(PYQ_RECORDS, String(req.query.track || ''));
    if (!catalog) return reject(res, 400, 'PRACTICE_BAND_TRACK_INVALID', 'Choose JEE Main or JEE Advanced.');
    const snapshot = await db.get('SELECT plan,status,current_period_end,grace_until FROM entitlement_snapshots WHERE account_id=?', [req.platformSession.account_id]);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ ...catalog, premium: serverEntitlementCapabilities(snapshot, Date.now()).includes(JEE_BAND_CAPABILITY), capability: JEE_BAND_CAPABILITY });
  });

  // ── The tutor policy's smallest next step (helpPlan.js) ─────────────────
  // One decision of client/src/engine/tutorPolicy.js for THIS account's open
  // question: the escrow, the committed rung level and the account's own
  // server-graded attempts are read here; working lines, when sent, are
  // checked by the same guarded line check as the nudge (one of the
  // question's LINE_CHECKS_PER_QUESTION, charged only for a check that ran).
  // Reads, never writes: no rung is served or charged here and no mark,
  // credit or receipt changes. 404 unless PRI_FEATURE_TUTOR_POLICY=1; while
  // the experiment tutor-first-help-v1 is active its control arm is answered
  // `plan: null` (today's ladder) before anything is checked.
  router.post('/:id/help-plan', rateLimit(db, 'practice-help-plan', { limit: 400, windowMs: 3600000 }), async (req, res) => {
    if (!tutorPolicyServerEnabled(env)) return reject(res, 404, 'NOT_FOUND', 'Not found.');
    const qid = String(req.params.id || '');
    const body = req.body ?? {};
    if (!UUID.test(qid)) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    const invalid = helpPlanBodyError(body);
    if (invalid) return reject(res, 400, 'HELP_PLAN_INVALID', invalid);
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const escrow = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, qid, now]);
    if (!escrow) return reject(res, 404, 'QUESTION_NOT_FOUND', 'This question does not belong to this account.');
    const completed = await db.get("SELECT key FROM idempotency_keys WHERE account_id=? AND scope='practice-completion' AND key=?", [accountId, qid]);
    if (completed) return reject(res, 409, 'QUESTION_ALREADY_GRADED', 'This question has been completed.');
    const q = JSON.parse(escrow.response_json);
    const arm = activeArm(TUTOR_POLICY_EXPERIMENT, accountId, env);
    const base = { authoritative: true, questionId: qid, experiment: arm ? { id: TUTOR_POLICY_EXPERIMENT, arm } : null };
    // A help request is recorded in EVERY arm, control included, before
    // anything else: the experiment's outcome excludes any item on which help
    // was asked for, the same way in both arms (experimentReadout.js).
    if (arm === 'control') {
      await recordPolicyAssistance(accountId, qid, null, now);
      return res.status(200).json({ ...base, plan: null });
    }
    const oneTry = ONE_TRY_MODES.includes(q._practiceMode);
    const lines = Array.isArray(body.lines) ? body.lines.map(l => l.trim()).filter(Boolean) : [];
    // Lines are checked as "Check this line so far" is: one of the question's
    // LINE_CHECKS_PER_QUESTION and one unit of the account's daily tutor
    // allowance (tutor.js), peeked before the check runs and taken only after
    // it ran. With the allowance spent the lines are not checked at all.
    const dailyBucket = `tutor-day:${sha256(accountId).slice(0, 24)}`;
    const dailyLimit = await tutorDailyLimit(db, accountId, env);
    const dailyRow = lines.length ? await db.get('SELECT window_start, count FROM rate_limits WHERE bucket = ?', [dailyBucket]) : null;
    const dailySpent = !!dailyRow && Number(dailyRow.count) >= dailyLimit && now - Number(dailyRow.window_start) < 24 * 60 * 60 * 1000;
    const checkRan = lineCheckFeatureEnabled(env) && !dailySpent;
    const work = !oneTry && lines.length && checkRan && body.recognition !== 'unconfirmed' && body.recognition !== 'low-confidence'
      ? await hintWorkEvidence(accountId, qid, lines, now) : null;
    let lineCheckSpent = false;
    if (work?.charge) {
      const cap = await consumeRateLimit(db, work.capBucket, { limit: LINE_CHECKS_PER_QUESTION, windowMs: LINE_CHECK_WINDOW_MS }, now);
      const daily = cap.allowed ? await consumeRateLimit(db, dailyBucket, { limit: dailyLimit, windowMs: 24 * 60 * 60 * 1000 }, now) : null;
      if (!cap.allowed || !daily.allowed) work.status = 'limit';
      lineCheckSpent = cap.allowed;
    }
    const cause = causeFromWork(work, { recognition: body.recognition || null, linesSent: lines.length > 0, checkRan });
    const { plan } = buildHelpPlan({ q, hintLevel: await hintLevelOf(accountId, qid), attempts: await serverAttempts(accountId, HELP_PLAN_ATTEMPTS),
      cause, body, ladder: ladderAvailable(q), oneTry, now });
    // The help this item was offered (AssistanceEnvelope provenance, PMR §6):
    // the graded attempt carries it, so an attempt helped by the policy is
    // never read as independent evidence. A rung action is recorded too — the
    // rung itself is charged only if the student opens it.
    await recordPolicyAssistance(accountId, qid, plan, now);
    // The envelope stays on the server (its cause class is a diagnosis of open
    // work); the device gets the action, its reason and prompt.
    const { envelope, ...shown } = plan || {};
    return res.status(200).json({ ...base, plan: plan ? shown : null, lineCheckSpent });
  });

  async function recordPolicyAssistance(accountId, qid, plan, now) {
    await db.transaction(async () => {
      const row = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-help-plan' AND key=?", [accountId, qid]);
      let served = [];
      try { served = row ? JSON.parse(row.response_json).served || [] : []; } catch { served = []; }
      // A request answered with no plan (the control arm, or nothing to offer)
      // is recorded as a request: action and level null.
      served = [...served, { action: plan?.action || null, level: plan?.level || null, cause: plan?.envelope?.causeClass || null, ...(plan?.causeShown === true ? { causeShown: true } : {}), at: now }].slice(-16);
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-help-plan',?,?,?,?,?) ON CONFLICT(account_id,scope,key) DO UPDATE SET response_json=excluded.response_json",
        [accountId, qid, JSON.stringify({ served, policyVersion: TUTOR_POLICY_VERSION }), digest({ qid, served: served.length }), now, now + MAX_AGE]);
    }, { accountScope: accountId, lock: syncLockKey(accountId) });
  }

  router.get('/notebook', rateLimit(db, 'practice-notebook', { limit: 240, windowMs: 3600000 }), async (req, res) => {
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const attempts = await serverAttempts(accountId, NOTEBOOK_SCAN);
    // `entries`: the misconception groups builds already installed read. Kept
    // unchanged so a device that has not updated still shows its notebook.
    const groups = new Map();
    for (const a of attempts) {
      if (!filed(a)) continue;
      const g = groups.get(a.misconception) || (groups.size < NOTEBOOK_GROUPS ? groups.set(a.misconception, {
        key: a.misconception, misconception: { id: a.misconception, nameKey: misconceptionById(a.misconception)?.name || null,
          label: a.misconceptionLabel || null, source: a.misconceptionSource || null },
        subtopics: [], count: 0, lastAt: 0, items: [] }).get(a.misconception) : null);
      if (!g) continue;
      g.count++;
      g.lastAt = Math.max(g.lastAt, a.at);
      if (!g.subtopics.includes(a.subtopic)) g.subtopics.push(a.subtopic);
      if (g.items.length < NOTEBOOK_ITEMS) g.items.push({ id: a.id, questionId: a.questionId, subtopic: a.subtopic,
        dotpoint: a.dotpoint || null, difficulty: Number(a.difficulty) || 2, answeredAt: a.at });
    }
    // `notebook`: every wrong resolution, with the first broken line, fixed by
    // a correct twin, on a spaced review schedule — the shared pure engine
    // (engine/mistakeNotebook.js) over the same graded-attempt events. The
    // same on every plan (D19, D22).
    const book = buildNotebook(attempts.map(a => ({ ...a, attemptId: a.attemptId || a.id })), { now });
    const prompts = await promptsOf(accountId, [...[...groups.values()].flatMap(g => g.items.map(i => i.questionId)), ...book.entries.map(e => e.questionId)], now);
    const promptFields = questionId => {
      const q = prompts.get(questionId) || null;
      return { prompt: q ? String(q.prompt || '') : null, canTwin: !!q && !q.multipart && !q.custom };
    };
    for (const g of groups.values()) for (const item of g.items) Object.assign(item, promptFields(item.questionId));
    for (const g of book.groups) if (g.misconception) g.misconception = { ...g.misconception, nameKey: misconceptionById(g.misconception.id)?.name || null };
    for (const item of book.entries) {
      Object.assign(item, promptFields(item.questionId));
      if (item.misconception) item.misconception = { ...item.misconception, nameKey: misconceptionById(item.misconception.id)?.name || null };
    }
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      entries: [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt),
      notebook: { total: book.total, shown: book.shown, dueCount: book.dueCount, nextDueAt: book.nextDueAt,
        groups: book.groups.map(g => ({ key: g.key, subtopic: g.subtopic, misconception: g.misconception, count: g.count, open: g.open, lastAt: g.lastAt,
          items: g.items.map(i => book.entries.find(e => e.id === i.id) || i) })) }
    });
  });

  // The same slip again: the one repeated move in this account's last marked
  // answers per topic (engine/slipPattern.js, deterministic), with up to three
  // of its own mistakes to drill by twin. Account-scoped, graded attempts only.
  router.get('/slip-pattern', rateLimit(db, 'practice-slip-pattern', { limit: 240, windowMs: 3600000 }), async (req, res) => {
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const attempts = (await serverAttempts(accountId, NOTEBOOK_SCAN)).map(a => ({ ...a, attemptId: a.attemptId || a.id }));
    const top = slipPatterns(attempts)[0] || null;
    res.set('Cache-Control', 'no-store');
    if (!top) return res.status(200).json({ pattern: null });
    const byId = new Map(attempts.map(a => [a.attemptId, a]));
    const prompts = await promptsOf(accountId, top.drillFrom.map(id => byId.get(id)?.questionId), now);
    const drill = top.drillFrom.map(id => {
      const q = prompts.get(byId.get(id)?.questionId) || null;
      return { id, canTwin: !!q && !q.multipart && !q.custom };
    });
    return res.status(200).json({ pattern: { subtopic: top.subtopic, misconceptionId: top.misconceptionId, nameKey: top.nameKey, name: top.slipName || null, count: top.count, of: top.of, drill } });
  });

  // A twin: a NEW server-chosen question from the same generator, at the same
  // difficulty, on the same dot point, avoiding the original content, and
  // drawn where it can be to spring the same misconception. It is issued and
  // escrowed like any question and marked like any question. The entry must be
  // one of this account's filed attempts: anything else is 404.
  router.post('/notebook/:attemptId/twin', rateLimit(db, 'practice-twin', { limit: 120, windowMs: 3600000 }), async (req, res) => {
    const attemptId = String(req.params.attemptId || '');
    if (!UUID.test(attemptId)) return reject(res, 404, 'NOTEBOOK_ENTRY_NOT_FOUND', 'This notebook entry does not belong to this account.');
    if (req.body !== undefined && (!plain(req.body) || Object.keys(req.body).length)) {
      return reject(res, 400, 'PRACTICE_ISSUE_INVALID', 'A twin takes no parameters.');
    }
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const row = await db.get("SELECT payload_json FROM learning_events WHERE account_id=? AND id=? AND device_id='server-grader' AND kind='graded-attempt'", [accountId, attemptId]);
    let attempt = null;
    try { attempt = row ? JSON.parse(row.payload_json) : null; } catch { attempt = null; }
    // Every wrong resolution is in the notebook (engine/mistakeNotebook.js),
    // so every one can be retried; one with a diagnosed slip is retried with
    // a form drawn, where it can be, to spring the same slip.
    if (!attempt || !isMistake({ ...attempt, attemptId: attempt.attemptId || attemptId })) return reject(res, 404, 'NOTEBOOK_ENTRY_NOT_FOUND', 'This notebook entry does not belong to this account.');
    const sealed = await db.get("SELECT response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-question' AND key=? AND expires_at>?", [accountId, attempt.questionId, now]);
    if (!sealed) return reject(res, 410, 'NOTEBOOK_TWIN_EXPIRED', 'The original question is no longer held, so no twin can be drawn.');
    const original = JSON.parse(sealed.response_json);
    if (original.multipart || original.custom) return reject(res, 409, 'NOTEBOOK_TWIN_UNAVAILABLE', 'This question has no generated twin.');
    await ensureBanks();
    await ensureQbankFromEnv();
    const generator = typeof original._generator === 'string' ? original._generator : original.subtopic;
    const premiumGap = await premiumContentRefusal(db, { accountId, generator, now });
    if (premiumGap) return refusePremiumContent(res, premiumGap);
    if (!subtopicOfferedIn(editionOffering(env), generator)) return refuseNotOffered(res);
    let chosen;
    try {
      chosen = await chooseQuestionFor(db, accountId, { generator, difficulty: Number(original.difficulty) || 2,
        dotpoint: typeof original.dotpoint === 'string' ? original.dotpoint : undefined,
        avoid: new Set([opaqueContentHash(original.contentHash)]),
        trap: typeof attempt.misconception === 'string' && attempt.misconception ? { owner: original.subtopic, key: attempt.misconception } : null }, now, { banks });
    } catch (error) { if (error?.pickerStore) throw error; return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.'); }
    const q = chosen.q;
    q._practiceMode = 'review';
    q._generator = generator;
    if (!sealForEdition(q, banks)) return reject(res, 422, 'PRACTICE_CONTENT_UNSUPPORTED', 'The requested question form is unavailable.');
    // Sealed with the question: its graded attempt names the mistake it
    // retries, and a right answer fixes that mistake in the notebook.
    q._twinOf = attemptId;
    let repeat = chosen.repeat;
    const evidence = await contentSeenEvidence(db, accountId, q, now);
    if (evidence) { q._repeat = true; repeat = true; if (evidence.ambiguous) q._repeatEvidence = 'legacy'; }
    const trySpent = !repeat && await contentTried(db, accountId, q, now);
    const payload = JSON.stringify(q);
    const id = randomUUID();
    // A twin is a question the account is issued in a capped mode ('review'),
    // so it counts toward the free day like a History repeat (D19: 20
    // questions a day) and is refused at the cap; before this it was issued
    // uncounted, so a wrong answer's twins were an unlimited free supply.
    const outcome = await db.transaction(async () => {
      // (A twin is never dealt a worked-solution question: manualAllowed is false for review. Were one ever, it would use none of the allowance.)
      const counted = q.answerType !== 'manual';
      if (counted) {
        const allowance = await practiceAllowanceVerdict(db, { accountId, now, env, edition });
        if (!allowance.allowed) return { capped: allowance };
      }
      await db.run("INSERT INTO idempotency_keys(account_id,scope,key,response_json,request_digest,created_at,expires_at) VALUES (?,'practice-question',?,?,?,?,?)",
        [accountId, id, payload, digest(payload), now, now + MAX_AGE]);
      if (counted) await recordPracticeIssue(db, { accountId, now, edition });
      return {};
    }, { accountScope: accountId, lock: 'practice-issue:' + accountId });
    if (outcome.capped) return refusePracticeCap(res, outcome.capped, now);
    return res.status(201).json({ question: safeQuestion(id, q, env), accountId: String(accountId),
      twin: { of: attemptId, misconception: attempt.misconception || null, trapDelivered: chosen.trapDelivered === true,
        sameDotpoint: !original.dotpoint || q.dotpoint === original.dotpoint || (q.dotpoints || []).includes(original.dotpoint) },
      ...(repeat ? { repeat: true } : {}), ...(q._repeatEvidence ? { repeatEvidence: q._repeatEvidence } : {}), ...(trySpent ? { triesLeft: 1 } : {}) });
  });

  // ── The spaced review queue, per dot point ──────────────────────────────
  // Derived from this account's server-graded attempts by the shared pure
  // engine (engine/reviewQueue.js): the chapter's FSRS state replayed from the
  // same grades the device uses, and each dot point's own attempts. Nothing
  // is stored: a review done is the next graded attempt.
  router.get('/review-queue', rateLimit(db, 'practice-review-queue', { limit: 240, windowMs: 3600000 }), async (req, res) => {
    const accountId = req.platformSession.account_id;
    const now = Date.now();
    const attempts = (await serverAttempts(accountId, 4000))
      .filter(a => a.mode !== 'placement' && typeof a.subtopic === 'string' && a.subtopic)
      .map(a => ({ subtopic: a.subtopic, dotpoint: a.dotpoint || null, correct: a.correct === true, revealed: a.revealed === true,
        hintsUsed: rungLevelOf(a.hintLevel), difficulty: Number(a.difficulty) || 2, at: a.at }));
    const { ratings, reviews } = reviewStateFromAttempts(attempts);
    const queue = dueDotpoints({ ratings, reviews, now });
    const pick = r => ({ subtopic: r.subtopic, dotpoint: r.dotpoint, attempts: r.attempts, correct: r.correct,
      lastAt: r.lastAt, recall: r.recall, target: r.target, dueAt: r.dueAt, overdueDays: r.overdueDays });
    // The spaced ladder (engine/spacedReview.js): each dot point's interval,
    // grown by a correct recall and shrunk by a miss, from the server's marks.
    const spaced = spacedSchedule(attempts, now);
    const step = r => ({ subtopic: r.subtopic, dotpoint: r.dotpoint, rung: r.rung, intervalDays: r.intervalDays, lastAt: r.lastAt, dueAt: r.dueAt });
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ due: queue.due.map(pick), upcoming: queue.upcoming.map(pick), dueCount: queue.dueCount, counted: queue.counted, at: now,
      spaced: { today: spaced.today.slice(0, 40).map(step), todayCount: spaced.today.length, ladderDays: LADDER_DAYS, missDrop: MISS_DROP } });
  });

  return router;
}

// The same server-owned question choice, public projection and rubric, for the
// examination router (server/platform/exams.js). One implementation, so a
// paper and a practice question can never be chosen or marked by two rules.
export { ensureBanks, chooseQuestion, chooseQuestionFor, stepMetaFor, answerTextFor, safeQuestion, opaqueContentId, opaqueContentHash };
