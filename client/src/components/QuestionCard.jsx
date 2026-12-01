// ─────────────────────────────────────────────────────────────────────────────
// The question experience, styled as a full page: marks + live timer up top,
// hint bulbs that trade credit for help, three answer modes (type / write /
// photo), an evaluation card with reasoning, worked solution, final answer and
// a marks criteria table. All marking logic is the verified v3 engine.
// ─────────────────────────────────────────────────────────────────────────────
import { doubtfulSpan } from '../ink/readingShape.js';
import { autoReadEnabled } from '../lib/autoRead.js';
import { confirmedRevision } from '../ink/confirmGate.js';
import { readingJudgement } from '../ink/readingFloor.js';
import { carryPageIntoQuestion, clearMarkOnArrival, markOnArrivalPending } from '../ink/redoCarry.js';
import { applyLineCorrection } from '../ink/readingCorrection.js';
import { photoDraftPayload } from '../local/photoDrafts.js';
import { missingStepsPhrase } from './missingStepsCopy.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { answerToTex } from '../engine/answerTex.js';
import { MathText } from '../lib/latex.jsx';
import { useApp } from '../App.jsx';
import InkCanvas from '../ink/InkCanvas.jsx';
import { flushInkDrafts, readInkDraftExtras } from '../local/inkDrafts.js';
import { sanitizeFigure } from '../lib/sanitize.js';
import { clearDraft, flushDrafts, queueDraft, readDraft, saveDraft } from './drafts.js';
import {
  clearInkDraft, clearPendingSubmission, confirmInkDraftSaved, newSubmissionId, readInkDraft, readPendingSubmission,
  saveInkDraft, savePendingSubmission, submissionContentKey,
  noteSubmissionEdited, recoveryPlan, settleFailedSubmission, submissionToSettleFirst
} from './practiceRecovery.js';
import { READER_PERMISSION, readerPermission } from '../ink/readerPermission.js';
import { cloudReadingEnabled, forgetCloudReads, setReadingQuestion, INK_READER_STATE, noteReaderRefusal, readerBlock, readPhotoWithCloud, resumeReaderNow, takeCloudReadingNotice } from '../ink/cloudReader.js';
import { retryClock, retryWhen } from '../ink/readerFailure.js';
import { preparePhoto } from '../ink/photoRaster.js';
import { buildTranscript, editLine, includedLatex, includedLines, reviveTranscript, unreadablePage, workingOf } from '../photo/transcript.js';
import { proposeFinalAnswer, readsAsWritten, spellUnits } from '../photo/finalAnswer.js';
import { EDITION_ID } from '../brand/edition.js';
import { AU_FINAL_ANSWER_NOTE } from '../i18n/strings.au.js';
import { clearPhotoDraft, confirmPhotoDraftSaved, readPhotoDraft, savePhotoDraft } from '../local/photoDrafts.js';
import { onCloudSessionChange } from '../platform/cloudSession.js';
import QuestionReport from './QuestionReport.jsx';
import BankFigure from './BankFigure.jsx';
import { renderPdfPages, MAX_PDF_INPUT_BYTES } from '../ink/pdfPage.js';
import { intakeImageFile, intakeMessageKey, isPdfFile, claimsHeic, PHOTO_OR_PDF_ACCEPT } from '../ink/photoIntake.js';
import useFileDrop from '../lib/useFileDrop.js';
import { PhotoEmpty, PhotoBusy, PhotoPreview, PhotoFailure, rotateDataUrl } from './PhotoFrame.jsx';
import PriPlot from './PriPlot.jsx';
import { canRetryPhotoReading, readerRefusalAtSubmit, definitiveSubmissionRefusal, draftPersistenceWarning, earlierSubmissionNotice, pdfReceiptWarning, photoEligibleForGrading, photoReadFailure, photoAwaitingOnlineReader, pdfReaderNeedsOnlineDownload } from './photoSubmissionGuard.js';
import { plotSpecFor } from '../engine/plotSpec.js';
import { buildInkOriginal } from '../ink/originalWork.js';
import { attestedGrade, gradingReceiptMismatch, matchingGradeResponse, numericalGradeUnavailable, showCommittedMethodAwardNote } from './authoritativeGrade.js';
import { checkRefusalCopy, legacyDeviceReplay, needsAccountToCheck, refusalForQuestion, refusedCheckState, retryActionFor, serverRevealReceipt, unmarkableNotice } from './checkAccess.js';
import { CheckRefusal, CheckSignIn, SignInChoices } from './CheckRefusal.jsx';
import { awardStepMarks, marksSentenceKey } from '../engine/cbseMarking.js';
import { checkWorkingWithCloud, CLOUD_WORKING_ENGINE, mergeVerdicts, misconceptionProposal, shouldCheckWorking, workingNote } from '../ink/cloudWorking.js';
import { createStrokeSignature } from '../ink/strokeSignature.js';
import { annotationsLive, inkLineVerdicts, photoFingerprint, revisionKey, sameLines, workingEvidence, workingEvidenceCopy, lostMarksForPage } from './attemptEvidence.js';
import { misconceptionById } from '../engine/misconceptions.js';
import { practiceWorkState } from '../platform/workState.js';
import { HINT_RUNGS, RUNG_COST, markWeightAfter } from '../engine/hintLadder.js';
import { hintsFree, walkthroughFixes } from '../platform/edition.js';
import { plainPromptText } from '../lib/plainMath.js';

// The hint ladder's rungs, as catalogue keys.
const RUNG_KEY = { nudge: 'verdict.rung.nudge', method: 'verdict.rung.method', worked: 'verdict.rung.worked', solution: 'verdict.rung.solution' };
import { tLater, translate, useLanguage, useT } from '../i18n/index.js';
import TermGloss from './TermGloss.jsx';
import { blockedInkRecovery, canOpenInkSignIn, inkRecoveryWords } from './signedOutInkRecovery.js';
import './inkAccountRecovery.css';
import { useFormFactor } from '../platform/formFactor.js';
import Icon from './Icon.jsx';
import { EngineComment } from './EngineComment.jsx';
import Working from '../instrument/Working.jsx';
import TypedAnswerFields from './TypedAnswerFields.jsx';
import SketchAnswer from './SketchAnswer.jsx';
import VerifiedMarkBreakdown from './VerifiedMarkBreakdown.jsx';
import { finalAnswerGuidance, moveToWorking, workingAreaMode } from './typedAnswerGuide.js';
import '../workspace.css';
import { tutorFeatureEnabled } from '../tutor/flag.js';
import { asksForInequality } from '../ink/relationSwap.js';
import { finalAnswerStatus, showDiagnoseButton, showLineCheckButton } from '../tutor/diagnoseGate.js';
import { INSTRUMENT_UI, featureEnabled } from '../platform/features.js';
import QuestionHead from '../instrument/QuestionHead.jsx';
import { haptic } from '../platform/native/haptics.js';
import { playSound } from '../lib/sound.js';
import UpgradeNote from '../paywall/UpgradeNote.jsx';
// v1.1 instrument (display only): the s4/s5 header, chips, dial, ladder and footer.
// The step credit itself is main's VerifiedMarkBreakdown (aggregate, no
// line-by-line award; docs/marking/TASK02-PR601-INTEGRATION-HANDOFF.md).
const INSTRUMENT = INSTRUMENT_UI;
// Both chords work (the handler takes Meta or Control), so the chip names both
// rather than guessing the keyboard from the device.
const CHECK_KEY_GLYPH = '⌘/Ctrl ↵';
// True in a production build made with the tutor off (see src/tutor/flag.js).
// A literal test of the build constants, not a helper imported from flag.js:
// the bundler folds only what it can see in this module, and that fold is what
// keeps TutorHelp.jsx out of a dark build entirely (install-budget-check.mjs).
/* global __PRI_FEATURE_TUTOR__, __PRI_PRODUCTION_BUILD__ */
const TUTOR_BUILT_OUT = typeof __PRI_PRODUCTION_BUILD__ === 'boolean' && __PRI_PRODUCTION_BUILD__ && __PRI_FEATURE_TUTOR__ !== true;
// The tutor policy's panel (PRI_FEATURE_TUTOR_POLICY, opt-in everywhere): a
// build made without it folds the lazy import away, so the panel is not built.
/* global __PRI_FEATURE_TUTOR_POLICY__ */
const POLICY_BUILT_OUT = typeof __PRI_FEATURE_TUTOR_POLICY__ === 'boolean' && __PRI_FEATURE_TUTOR_POLICY__ !== true;
const HelpPlan = POLICY_BUILT_OUT ? null : React.lazy(() => import('./HelpPlan.jsx'));

const DIFF_CLASS = { 1: 'tag-d1', 2: 'tag-d2', 3: 'tag-d3', 4: 'tag-d4' };
// Public question metadata may constrain what a single answer glyph can be,
// but it must never disclose or encode the expected answer. Numeric questions
// therefore expose only the ten digit symbols to the one-glyph tie-breaker.
// Multi-glyph grammar/context scoring deliberately ignores this separate field.
const NUMERIC_SINGLE_GLYPH_ALPHABET = Array.from({ length: 10 }, (_, i) => String(i));
const recognitionContextForQuestion = question => question?.answerType === 'numeric'
  ? { answerType: 'numeric', singleGlyphAlphabet: NUMERIC_SINGLE_GLYPH_ALPHABET }
  : null;
// Each key carries the name of the thing it inserts, because "≥" and "√(" are
// read out as punctuation — or not at all — by a screen reader.
const SYMBOLS = [
  ['π', 'sym.pi'], ['√(', 'sym.sqrt'], ['^', 'sym.power'], ['±', 'sym.plusMinus'],
  ['×', 'sym.times'], ['÷', 'sym.divide'], ['≤', 'sym.lte'], ['≥', 'sym.gte'],
  ['≠', 'sym.neq'], ['°', 'sym.degrees'], ['θ', 'sym.theta'], ['(', 'sym.openBracket'],
  [')', 'sym.closeBracket'], ['/', 'sym.dividedBy'], [':', 'sym.ratio']
];
const preferMode = () => {
  const saved = localStorage.getItem('pri-input-mode');
  if (saved) return saved;
  // Touch-first devices write by default (coarse pointer, or no hover: see formFactor.js).
  return (window.matchMedia?.('(pointer: coarse)').matches || window.matchMedia?.('(hover: none)').matches) ? 'write' : 'type';
};

/** Off-screen but spoken — for names and announcements the page shows visually. */
export const SR_ONLY = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
  overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0
};

// ── The writing surface, fetched the first time it is asked for ──────────────
// It arrives as a chunk of its own, so opening the write tab can fail the way
// any fetch can. The in-flight promise is remembered only while it is still
// alive — the moment it rejects it is dropped, because a memo held past a
// rejection leaves the tab dead until the whole app is reloaded.
//
// Dropping the memo is not enough on its own: a module that failed to fetch is
// remembered by the browser itself, so importing the SAME specifier a second
// time replays the stored rejection without a single byte crossing the network.
// A retry loop over one specifier therefore retries nothing. Every attempt below
// asks for a specifier carrying its own query string, which is a URL the
// document has never requested and so a fetch that genuinely happens. They are
// spelled out one per line because a bundler emits a chunk only for a specifier
// it can see; four specifiers is four real attempts, and once they are spent
// only a reload has anything new to try.
// ── The AI tutor panel, fetched only when a student asks for help ─────────────
// A lazy chunk of its own: most questions are answered without it, so nobody
// pays for it at install. If the chunk cannot be fetched the boundary below
// says so and the hint bulbs keep working.
// In a production build with the tutor off the panel is unreachable
// (tutorEnabled below is false on every device), so it is not built at all.
const TutorHelp = TUTOR_BUILT_OUT ? null : React.lazy(() => import('../tutor/TutorHelp.jsx'));
// "What went wrong?" — the diagnosis of judged work, its own lazy chunk on the same terms.
const MistakeDiagnosis = TUTOR_BUILT_OUT ? null : React.lazy(() => import('../tutor/MistakeDiagnosis.jsx'));
// "Why this step?" — a grounded dialogue about one solution step, its own lazy chunk.
const WhyStep = TUTOR_BUILT_OUT ? null : React.lazy(() => import('../tutor/WhyStep.jsx'));
// The live step coach (F1): its requests and per-line verdicts, on demand.
const StepCoachLive = TUTOR_BUILT_OUT ? null : React.lazy(() => import('../tutor/StepCoachLive.jsx'));
// "See why it's wrong": the first break drawn as two graphs. Engine-only (no
// model, no network), feedback only, and its own chunk so the plotting code is
// fetched only when a step report actually has a break. A chunk that cannot
// load (offline, a stale deploy) shows nothing rather than breaking the card.
const MistakeGraph = React.lazy(() => import('./MistakeGraph.jsx').catch(() => ({ default: () => null })));
// Annotated working: each checked line's named rule, numbered against the ink,
// and the evaluation built from the receipt. Engine-only, feedback only, and
// its own chunk; a chunk that cannot load shows the plain step report instead.
const MarkedPage = React.lazy(() => import('./MarkedPage.jsx').catch(() => ({ default: () => null })));
const SchemeTable = React.lazy(() => import('./SchemeTable.jsx').catch(() => ({ default: () => null })));
// A worked-solution question's solution (answerType 'manual'), its own lazy chunk: nothing here marks, scores or stores anything.
const WorkedSolution = React.lazy(() => import('./WorkedSolution.jsx').catch(() => ({ default: () => null })));
const AnnotatedWorkingPart = React.lazy(() => import('./AnnotatedWorking.jsx').catch(() => ({ default: () => null })));

class TutorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { /* nothing about the question or the student is logged */ }
  render() {
    return this.state.failed
      ? <div className="hintbox" role="status">{this.props.fallback}</div>
      : this.props.children;
  }
}

const INK_SOURCES = [
  () => import('../ink/InkAnswer.jsx'),
  () => import('../ink/InkAnswer.jsx?retry=1'),
  () => import('../ink/InkAnswer.jsx?retry=2'),
  () => import('../ink/InkAnswer.jsx?retry=3')
];
const INK_RETRIES = 1;          // spent automatically; the rest belong to the student
const INK_BACKOFF_MS = 350;

let inkModule = null;
let inkPending = null;
let inkSpent = 0;               // module scope: a specifier once asked for stays asked for

const inkExhausted = () => inkSpent >= INK_SOURCES.length;

function fetchInk(retries = INK_RETRIES) {
  if (inkExhausted()) return Promise.reject(new Error('No untried address left for the handwriting engine.'));
  return INK_SOURCES[inkSpent++]().catch(err => {
    if (retries <= 0 || inkExhausted()) throw err;
    return new Promise(done => setTimeout(done, INK_BACKOFF_MS)).then(() => fetchInk(retries - 1));
  });
}

function loadInk() {
  if (inkModule) return Promise.resolve(inkModule);
  if (!inkPending) {
    inkPending = fetchInk().then(
      mod => { inkModule = mod; inkPending = null; return mod; },
      err => { inkPending = null; throw err; }
    );
  }
  return inkPending;
}

// ── exprToLatex, kept off the entry chunk ────────────────────────────────────
// The helper lives in the recogniser, whose graph reaches nn.js and the 798 kB
// of weights behind it. A static import would put all of that in the entry's
// preload list for the sake of one string transform, so it is fetched only when
// something on screen genuinely needs it. In write mode the module is already
// in memory and this resolves in the same tick; a typed answer asks for it only
// once it contains notation the helper would actually rewrite — plain algebra
// like 2x+3 comes out of exprToLatex unchanged, so it previews as written.
const TEX_WORTH = /sqrt|theta|pi|LHS|RHS|sin|cos|tan|sec|csc|cot|ln|log|<=|>=|!=|[\^*/%°±\\]/i;

let latexFn = null;
let latexPending = null;

function loadLatex() {
  if (latexFn) return Promise.resolve(latexFn);
  if (!latexPending) {
    latexPending = import('../ink/recognizer.js').then(
      mod => { latexFn = mod.exprToLatex; latexPending = null; return latexFn; },
      err => { latexPending = null; throw err; }
    );
  }
  return latexPending;
}

// ── Never lose a mark to a misread ───────────────────────────────────────────
// Marking an answer the student got right is the worst thing this app can do:
// it feeds a wrong outcome to the Elo update, the mark predictor and the
// misconception tags at once, and the student has no way to appeal. So no mark
// is awarded or withheld on a reading the engine was unsure of — an uncertain
// answer line becomes a one-tap confirmation instead of a submission.
//
// The thresholds come from the confidence distribution measured over 3,920
// simulated answer lines — the writer model of the holdout suites, run on two
// seeds none of them use, against recognize()'s own minConf and margin:
//
//   glyph confidence < 0.55        catch 22.5% / 15.9% of misreads   cost 4.4% / 4.9%
//   top-2 gap        < 0.15        catch 28.4% / 22.4%               cost 6.5% / 7.1%
//   reading is not well-formed     catch 27.5% / 28.0%               cost 0.0% / 0.0%
//   all three together             catch 56.3% / 49.5%               cost 6.9% / 6.8%
//
// "cost" is the share of correctly-read lines that get the extra tap. 0.55 is
// chosen over anything higher because the curve is flat through it — 0.50 to
// 0.65 buys 4 points of catch for 0.7 of cost — and because it sits just above
// the 0.45 at which the reading panel already draws a glyph as shaky, so the
// glyphs the student sees marked are the same glyphs that ask to be confirmed.
//
// The well-formedness test is free: across all 3,711 correctly-read lines in
// those runs it flagged none, because a correct reading of school maths does
// not come out with a stray '?', an unclosed bracket, a doubled operator or a
// dangling '='.
//
// All three run over the whole reading rather than the answer line alone —
// minConf and margin because that is the scope the engine reports them at, and
// well-formedness because a working question is marked line by line. On a
// multi-line answer that compounds: three lines carry roughly three times one
// line's chance of asking. That is the right direction to err in when every one
// of those lines is worth a mark.
const CONFIRM_CONF = 0.55;
const CONFIRM_MARGIN = 0.15;

// Well-formedness is readingShape.js, shared with the reading chips and list.
// The line index matters: working continues from the line above ("= 27").
/** The first line (not yet confirmed by hand) that cannot be finished maths, with the part to look at. */
function shapeDoubtOf(ink) {
  const lines = ink?.lines || [];
  for (let i = 0; i < lines.length; i++) {
    if (ink?.lineMeta?.[i]?.corrected === true) continue;
    const text = typeof lines[i] === 'string' ? lines[i] : String(lines[i]?.text ?? '');
    const span = doubtfulSpan(text, { continuation: i > 0 });
    if (span) return { line: i, span };
  }
  return null;
}

/** What is doubtful about this reading, or null when it can be trusted. */
function doubtOf(ink) {
  const lines = ink?.lines || [];
  if (!lines.length) return null;
  const weakest = ink.weakest || null;
  const shape = shapeDoubtOf(ink);
  if (shape) return { why: 'shape', weakest, line: shape.line, span: shape.span };
  // The server reader's own flag: a line under its confidence floor. The
  // student corrects it in the reading panel ("I wrote…") or stands behind
  // it; it is never marked from silently.
  const doubtedLine = lines.findIndex(l => typeof l?.doubt === 'string' && l.doubt && l.corrected !== true);
  if (doubtedLine >= 0) return { why: 'glyph', weakest, line: doubtedLine, doubt: lines[doubtedLine].doubt };
  if (ink.needsConfirmation === true) return { why: 'glyph', weakest };
  // The server/provider floor is authoritative for cloud readings. Keep the
  // older local confirmation threshold only as a fallback when no floor was
  // supplied, so a deployment configured at 0.90 cannot be weakened to 0.82
  // (or to this card's historical 0.55) after a line correction.
  const configuredFloor = Number(ink.confidenceFloor);
  const confidenceGate = Number.isFinite(configuredFloor) && configuredFloor >= 0.5 && configuredFloor <= 0.99
    ? configuredFloor
    : CONFIRM_CONF;
  if (typeof ink.minConf === 'number' && ink.minConf < confidenceGate) return { why: 'glyph', weakest };
  if (typeof ink.margin === 'number' && ink.margin < CONFIRM_MARGIN) return { why: 'rival', weakest };
  return null;
}

// The local gateway counts object keys to reject pathological nested payloads.
// Pencil points used to be sent as {x,y}, so a normal full working page could
// exceed that security budget despite being a legitimate answer. Transport each
// point as [x,y]; backend safeStrokes expands it back to the canonical stored
// object shape, so History/replay remains unchanged.
function compactInkStrokes(strokes) {
  return (Array.isArray(strokes) ? strokes : []).map(st => ({
    points: (Array.isArray(st?.points) ? st.points : []).map(p => [
      Math.round(Number(p?.x) || 0), Math.round(Number(p?.y) || 0)
    ])
  }));
}

// The public name of each reason tag a serve can carry. A serve that names its
// tag (the India path does) is labelled from here; one that carries only the
// legacy `reason` keeps the tags it always had.
const REASON_TAG_KEY = {
  'review-due': 'verdict.spacedReview', 'weak-spot': 'verdict.weakSpot', misconception: 'verdict.repeatedSlip',
  'new-ground': 'verdict.newGround', interleave: 'verdict.interleaving'
};

// `diagnostic` turns the card into a placement-check item: the answer goes to
// `diagnostic.submitPath`, it is marked once by the same deterministic marker,
// and nothing that belongs to practice is offered — no hints, no favourite, no
// reveal, no self-marking, no XP or mastery tags. `I don't know` records a miss.
/** How Pri read the page after a wrong first try: the lines it could not read, and the reading on demand, with Edit. */
/**
 * "Pri couldn't read your final answer" says which line it looked at, and offers what it read there as tappable choices
 * (the one reading it found, or both values of a line that states two): nothing is chosen for the student, and a tap is
 * the student's own typed answer. Without a line to name it is the plain sentence.
 */
function FinalAnswerNote({ t, note, onPick, id }) {
  const choices = note?.status === 'ambiguous' ? (note.candidates || []) : (note?.best ? [note.best] : []);
  if (EDITION_ID !== 'prithagoras' || !note?.lineText) return <p className="photo-lines-note" id={id} role="status" data-final-answer-sentence data-final-answer-unreadable="true">{t('mark.finalUnreadable')}</p>;
  return (
    <>
      <p className="photo-lines-note" id={id} role="status" data-final-answer-sentence data-final-answer-unreadable="true" data-final-answer-line={note.lineText}>
        {(choices.length ? AU_FINAL_ANSWER_NOTE.pick : AU_FINAL_ANSWER_NOTE.none)(note.lineText)}
      </p>
      {choices.length > 0 && (
        <div className="final-answer-choices" role="group" aria-label={t('verdict.finalAnswer')} data-final-answer-choices>
          {choices.map(choice => (
            <button key={choice} type="button" className="btn btn-quiet btn-sm" lang="en" data-final-answer-choice={choice} onClick={() => onPick(choice)}>{choice}</button>
          ))}
        </div>
      )}
    </>
  );
}

function OpenTryReading({ t, texOf, lines, unread, onCorrect }) {
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  return (
    <div className="open-try-reading" data-open-try-reading>
      {unread.length > 0 && (
        <p className="photo-lines-note" role="status" data-mp-unread={unread.join(',')}>{t('mp.unread', { count: unread.length, list: unread.join(', ') })} {t('mp.unreadHow')}</p>
      )}
      <button type="button" className="mp-link" data-mp-see-page aria-expanded={open} onClick={() => setOpen(v => !v)}>{t(open ? 'mp.hidePage' : 'mp.seePage')}</button>
      {open && (
        <ol className="open-try-lines">
          {lines.map((text, i) => (
            <li key={i} data-mp-reading={i + 1} data-text={text}>
              {editing?.line === i ? (
                <form onSubmit={e => { e.preventDefault(); const c = String(editing.text || '').trim(); if (c) { setEditing(null); onCorrect?.(i, c); } }}>
                  <input autoFocus value={editing.text} aria-label={t('mp.editLabel', { n: i + 1 })} data-mp-edit-input={i + 1} onChange={e => setEditing({ line: i, text: e.target.value })} />
                  <button type="submit" className="btn btn-primary btn-sm" data-mp-mark-again>{t('mp.markAgain')}</button>
                </form>
              ) : (
                <>
                  <MathText text={`$${texOf(text)}$`} />{' '}
                  {onCorrect && <button type="button" className="mp-link" data-mp-edit-line={i + 1} onClick={() => setEditing({ line: i, text })}>{t('mp.edit')}</button>}
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function QuestionCard({ question, why, reason, reasonTag = null, onResolved, onNext, onRedo, onReplace = null, compact = false, diagnostic = null, sessionIndex = null, sessionLength = null, sessionAnswered = 0, belowWork = null }) {
  const { celebrate, refreshUser, refreshDue, refreshRecent, toast, user } = useApp();
  const t = useT();
  const [answer, setAnswer] = useState('');
  const [mcqSel, setMcqSel] = useState(null);
  // Handwriting kept from before a reload brings the card back to the pen. It
  // lives in the profile's sealed IndexedDB store and is looked for
  // asynchronously: undefined while that happens, then the strokes or null.
  // The ink surface mounts only once the answer is in, so a kept page is
  // always the page it starts from.
  const [restoredInk, setRestoredInk] = useState(undefined);
  // Kept with the page: the transcript the student was shown (and corrected)
  // and a final answer they typed over the proposal. Restored with the ink so
  // a reload neither reads the page again nor brings back an overridden answer.
  const [restoredReading, setRestoredReading] = useState(null);
  const restoredAnswerRef = useRef(null);
  const inkExtrasRef = useRef({});
  // A graph-sketch answer is a form of features, never ink or a photo: it is always the typed surface.
  const [mode, setMode] = useState(() => (question.answerType === 'graph-sketch' ? 'type' : preferMode()));       // 'type' | 'write' | 'photo'
  const [inkResult, setInkResult] = useState(null);
  // The ink surface owns the truth about whether recognition was attempted.
  // A blocker before the reader runs must never be labelled bad handwriting.
  const [inkReaderState, setInkReaderState] = useState({ kind: INK_READER_STATE.IDLE });
  const [inkHasStrokes, setInkHasStrokes] = useState(false);
  // The hint ladder (engine/hintLadder.js): the rungs opened on this card,
  // each { rung, text }, and the level the server has committed so far.
  const [hints, setHints] = useState([]);
  const inkControlRef = useRef(null);
  const [hintLevel, setHintLevel] = useState(question.hintLevel || 0);
  // The last rung is the whole solution: like Show solution it takes two presses.
  const [solutionRungArmed, setSolutionRungArmed] = useState(false);
  const [showTutor, setShowTutor] = useState(false);
  // The diagnosis panel is keyed by the attempt it explains; a new attempt closes it.
  const [diagnoseFor, setDiagnoseFor] = useState(null);
  const [whyStep, setWhyStep] = useState(null);
  const [lineCheck, setLineCheck] = useState(null);
  const [lineCheckBusy, setLineCheckBusy] = useState(false);
  const [tutorUsed, setTutorUsed] = useState(question.tutorLevel || 0);
  const { language } = useLanguage();
  // Dark by default (src/tutor/flag.js): off, the card offers only the hints.
  const tutorEnabled = useMemo(() => tutorFeatureEnabled(), []);
  const tutorPolicyOn = useMemo(() => !!HelpPlan && featureEnabled('tutorPolicy'), []);
  const [working, setWorking] = useState('');
  const [showWorking, setShowWorking] = useState(false);
  const [showScribble, setShowScribble] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [showSyms, setShowSyms] = useState(false);
  const [bookmarked, setBookmarked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [state, setState] = useState({ phase: 'answering' });
  // The server's worked solution for this question, and the lines of working it was asked about (a worked-solution question only).
  const [workedRes, setWorkedRes] = useState(null);
  const [workedLines, setWorkedLines] = useState([]);
  // Submit found that the server no longer holds the read of this page (it
  // was read long ago). Submit never buys a read: the student is asked to
  // press Read again, and the ink, the transcript and the typed answer stay.
  const [inkExpiredCount, setInkExpiredCount] = useState(0);
  const [inkReadExpired, setInkReadExpired] = useState(false);
  const [photoReadExpired, setPhotoReadExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [photoSignInOpen, setPhotoSignInOpen] = useState(false);
  const [inkSignInOpen, setInkSignInOpen] = useState(false);
  const [photoReattachRequired, setPhotoReattachRequired] = useState(false);
  const [photoAuthEpoch, setPhotoAuthEpoch] = useState(0);
  const photoReadGeneration = useRef(0);
  // Keep an original multi-page PDF in component memory only while the user
  // needs an authenticated retry. A thumbnail cannot reconstruct every page.
  const pendingPdf = useRef(null);
  const [pdfUnread, setPdfUnread] = useState(null);
  // Number of rendered PDF pages, not count of successfully read pages. A
  // multi-page transcript is not evidence that the server saw every page.
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [photoOCR, setPhotoOCR] = useState({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
  // 'opening' | 'converting' while a chosen file is being turned into a photo (a HEIC takes a moment).
  const [photoIntake, setPhotoIntake] = useState(null);
  // The final-answer field is shown only when it is needed; "Change" opens it.
  const [answerOpen, setAnswerOpen] = useState(false);
  // The lines read from the photo (photo/transcript.js): the reader's text,
  // the student's edits, and which lines are part of this answer.
  const [photoLines, setPhotoLines] = useState(null);
  // What the final-answer proposal said: { status, line?, candidates? }.
  const [photoNote, setPhotoNote] = useState(null);
  // 'proposed' while the field holds the proposal, 'student' once they typed.
  const [photoAnswerSource, setPhotoAnswerSource] = useState(null);
  const [photoRestored, setPhotoRestored] = useState(false);
  // The server's read receipt for the photo on the card (and the text it
  // covers), kept with the draft and presented at Submit.
  const [photoAttested, setPhotoAttested] = useState(null);
  // A PDF that has been attached and not yet read (it has no thumbnail until
  // its pages are rendered, which happens when the student asks for the read).
  const [heldPdf, setHeldPdf] = useState(false);
  // A read is asked for THIS issued question: the server binds its receipt to it.
  useEffect(() => {
    setReadingQuestion(question.serverQuestionId || null);
    return () => setReadingQuestion(null);
  }, [question.serverQuestionId]);
  const photoSaveRevision = useRef(0);
  const [photoSaveTick, setPhotoSaveTick] = useState(0);
  // One quiet line, once per device, the first time a photo is read on the
  // server for a student who never chose either way in Settings.
  const [cloudNotice, setCloudNotice] = useState(false);
  const [inkPhase, setInkPhase] = useState(() => (inkModule ? 'ready' : 'idle'));   // idle | loading | ready | failed
  const [inkTry, setInkTry] = useState(0);
  const [toTex, setToTex] = useState(() => latexFn);
  // The student pressed Mark my working before the page was read: it is read, then marked, under one "Marking...".
  const [markWanted, setMarkWanted] = useState(false);
  // The final answer line could not be read (said by the card before sending, or by the server's FINAL_ANSWER_UNREADABLE).
  const [finalUnreadable, setFinalUnreadable] = useState(false);
  const startRef = useRef(Date.now());
  // ── One tap, one submission (§09) ──────────────────────────────────────────
  // `busy` is React state and lands a render late, so two taps inside one frame
  // both saw it false and both posted. The ref is set synchronously.
  const inFlightRef = useRef(false);
  // A relaunch replay of an earlier typed or photo submission is in flight
  // (Relaunch recovery below). The page stays writable meanwhile: ink is the
  // student's new work, not the submission being checked (#627). (An ink
  // replay is the page itself, and stays frozen while it is checked.)
  const [replaying, setReplaying] = useState(false);
  const replayingRef = useRef(false);
  // Strokes reported while a submission was in flight, reported again when it
  // settles — for the question they were written on, never another.
  const deferredInkRef = useRef(null);   // { questionId, strokes }
  const onInkStrokesRef = useRef(null);
  const questionIdRef = useRef(String(question.id));
  questionIdRef.current = String(question.id);
  // A submission that has not had a definitive answer: an identical retry
  // reuses its idempotency key, so a timeout followed by a second tap is still
  // one attempt.
  const pendingRef = useRef(null);
  // The submission whose verdict is on screen, and the ink lines it carried.
  // Every late, asynchronous result (cloud working check, misconception
  // proposal) is bound to it and dropped if it names anything else.
  const attemptRef = useRef(null);
  const [attempt, setAttempt] = useState(null);
  // Whether the submission on screen (being marked, retried or resolved) was
  // handwritten: every handwritten verdict says who read it and who marked it.
  const [attemptViaInk, setAttemptViaInk] = useState(false);
  // ── The judged revision ────────────────────────────────────────────────────
  // What the last GRADED submission was made from: its id, the answer the
  // student confirmed (which is what the server marked), the lines that went
  // as working, and the revision of the page at the press. Every annotation
  // on the card — the verdict card, the marks on the ink, the per-line notes,
  // the spoken sentence — is of this revision and of nothing else. Once the
  // page moves on (a stroke, an erase, a clear, a corrected reading, another
  // answer, another input mode) the annotations are withdrawn at once and
  // stay withdrawn until the NEW revision has itself been graded.
  const [judged, setJudged] = useState(null);
  const [judgedStale, setJudgedStale] = useState(false);
  // The content of the ink on the page (not a reading of it).
  const [inkSignature, setInkSignature] = useState(null);
  // The reading a submission was made from is frozen while it is marked and
  // after it is resolved: a reading that settles late cannot rewrite it.
  const inkFrozenRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const inputRef = useRef(null);
  const toolsRef = useRef(null);
  const scribbleRef = useRef(null);
  const photoInputRef = useRef(null);
  const promptRef = useRef(null);
  const peekRef = useRef(null);
  // What the status line is allowed to say about the student's work:
  // null (nothing to report) | 'saving' | 'saved' | 'failed'.
  const [saveState, setSaveState] = useState(null);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [peek, setPeek] = useState(false);
  const [peekOpen, setPeekOpen] = useState(false);
  const inkSaveTimer = useRef(null);
  // The most recent pen-lift owns the save indicator. A previous asynchronous
  // IDB acknowledgement must never overwrite the status of newer strokes.
  const inkSaveRevision = useRef(0);
  // The newest strokes on the page. Leaving write mode unmounts the canvas;
  // coming back must restore this, never the draft the card was mounted with.
  const latestInk = useRef(null);
  const typedSaveTimer = useRef(null);

  useEffect(() => {
    const draft = readDraft('question', question.id);
    setAnswer(draft?.typed || ''); setMcqSel(null); setInkResult(null); setInkReaderState({ kind: INK_READER_STATE.IDLE }); setInkHasStrokes(false); setHints([]); setHintLevel(question.hintLevel || 0); setSolutionRungArmed(false);
    setShowTutor(false); setDiagnoseFor(null); setWhyStep(null); setLineCheck(null); setTutorUsed(question.tutorLevel || 0);
    setWorking(draft?.working || ''); setShowWorking(!!draft?.working);
    setState({ phase: 'answering' }); setBusy(false);
    // An old photo must never follow the student into a new question.
    photoReadGeneration.current += 1;
    pendingPdf.current = null;
    setPhoto(null); setPhotoSignInOpen(false); setInkSignInOpen(false); setPhotoReattachRequired(false); setBookmarked(false); setReportOpen(false);
    setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
    setPhotoLines(null); setPhotoNote(null); setPhotoAnswerSource(null); setPhotoRestored(false);
    ++photoSaveRevision.current;
    setMarkWanted(false); setFinalUnreadable(false); setPdfUnread(null); setPdfPageCount(0); setAttemptViaInk(false);
    setJudged(null); setJudgedStale(false); setInkSignature(null);
    setSaveState(draft?.typed || draft?.working ? 'saved' : null);
    latestInk.current = null;
    deferredInkRef.current = null;
    ++inkSaveRevision.current;
    setPeekOpen(false);
    startRef.current = Date.now();
    if (mode === 'type') setTimeout(() => inputRef.current?.focus(), 60);
  }, [question.id]); // eslint-disable-line

  // The kept page, if there is one, before the pen is offered.
  useEffect(() => {
    let live = true;
    setRestoredInk(undefined);
    setRestoredReading(null);
    restoredAnswerRef.current = null;
    inkExtrasRef.current = {};
    Promise.resolve().then(() => flushInkDrafts()).then(async () => [await readInkDraft(question.id), await readInkDraftExtras(question.id).catch(() => ({}))]).then(
      ([kept, extras]) => {
        if (!live) return;
        if (kept?.length && extras?.reading) {
          setRestoredReading(extras.reading);
          inkExtrasRef.current = { ...extras };
          if (typeof extras.answer === 'string') restoredAnswerRef.current = { answer: extras.answer, text: String(extras.reading.reading?.text ?? '') };
        }
        setRestoredInk(kept || null);
        if (kept?.length) {
          // readInkDraft can return a pending in-memory queue row. A read at
          // mount therefore proves the page can be restored, NOT that this
          // pen revision has completed a sealed IndexedDB commit. Let the Ink
          // surface's initial onStrokes event requeue/read back the exact
          // restored strokes before claiming Saved or enabling sign-in.
          setMode('write');
          setSaveState('saving');
        }
      },
      () => { if (live) setRestoredInk(null); }
    );
    return () => { live = false; };
  }, [question.id]);

  const resolved = state.phase === 'resolved';
  const res = state.res;

  const isMcq = question.answerType === 'mcq';
  // Whether this copy of the question can ever be marked (checkAccess.js).
  const unmarkable = useMemo(() => (diagnostic ? null : unmarkableNotice(question)), [diagnostic, question.checkState, question.subtopic]);
  // A worked-solution question (his show-that, prove, explain, sketch and unkeyed "find" questions): no key, so nothing marks it. The student writes or
  // types working if they wish and presses for his worked solution; no mark is awarded, stored or shown as earned. Its working area is the working-only one.
  const worked = question.answerType === 'manual';
  const isWorking = question.answerType === 'working' || worked;
  const isSketch = question.answerType === 'graph-sketch';
  const totalMarks = question.criteria?.length || 1;
  // A question that carries method marks keeps its working area open, so
  // working typed there is always part of the submission.
  const workingOpen = showWorking || (!isMcq && !isWorking && workingAreaMode(question, totalMarks) === 'open');
  // Each opened tutor level is charged like a hint (backend resolve()). Once a
  // rung is open, a correct answer is worth the ladder's mark weight — the
  // same table the server charged (engine/hintLadder.js).
  const ladderOffered = !diagnostic && question.hintLadder > 0;
  // A worked-solution question offers his hints only: its solution is not a rung (it ends nothing and marks nothing), and a rung he gave no hint for is not shown.
  const ladderRungs = worked ? HINT_RUNGS.slice(0, Math.min(3, Number(question.hintsAvailable) || 0)) : HINT_RUNGS;
  const nextRung = ladderOffered ? (ladderRungs[hintLevel] || null) : null;
  const helpUsed = hintLevel + tutorUsed;
  const rungLevelUsed = Math.min(HINT_RUNGS.length, hintLevel);
  // Owner decision, 19 Nov 2026 (Prithagoras): hints are free. No percentage is
  // shown or taken; the full solution still ends the attempt.
  const HINTS_FREE = hintsFree();
  const credit = HINTS_FREE
    ? (hintLevel >= HINT_RUNGS.length ? 0 : 1)
    : hintLevel > 0
      ? Math.min(markWeightAfter(hintLevel), Math.max(0.55, 1 - 0.15 * tutorUsed))
      : Math.max(0.55, 1 - 0.15 * tutorUsed);
  const rungOpenText = (n, rung) => (HINTS_FREE
    ? t('verdict.rungLabelFree', { n, rung: t(RUNG_KEY[rung]) })
    : t('verdict.rungLabel', { n, rung: t(RUNG_KEY[rung]), percent: Math.round(markWeightAfter(n) * 100) }));
  const rungCostText = rung => (rung === 'solution' ? t('inst.rungEnds') : HINTS_FREE ? '' : t('inst.rungCost', { percent: Math.round(RUNG_COST[rung] * 100) }));
  const writeMode = mode === 'write';
  const recognitionContext = useMemo(
    () => recognitionContextForQuestion(question),
    [question.answerType]
  );
  // What the final-answer proposal for a photographed page may know of the
  // question: the kind of answer its field takes. Public, and used only on
  // the device after the page has been read; the reader is never sent it.
  const publicAnswerShape = useMemo(
    // askedPrompt is the public question text: it only names the quantity a conclusion sentence may state ("Find k"), never an answer.
    () => ({ answerType: question.answerType, answerSuffix: question.answerSuffix, askedPrompt: question.prompt }),
    [question.answerType, question.answerSuffix, question.prompt]
  );


  // A photo of paper working is read only by Pri's server reader (owner
  // decision: the on-device readers are not good enough to mark from). The
  // text lands in an editable box and is never submitted on the reader's word
  // alone; when the server cannot read it the student is told the real reason.
  const readOnePage = useCallback(async (dataURL) => {
    let cloudOutcome = null;
    if (cloudReadingEnabled(user)) {
      cloudOutcome = await readPhotoWithCloud(dataURL, { user });
      if (cloudOutcome && !cloudOutcome.error && !cloudOutcome.reason) {
        const text = String(cloudOutcome.transcription.text || '').trim();
        // A blurred or cropped page comes back as lines of "[illegible]" at
        // near-zero confidence: that is a photo to retake, not working.
        if (unreadablePage(cloudOutcome.transcription)) return null;
        if (text) return { attested: cloudOutcome.attested || null, text, transcription: cloudOutcome.transcription, confidence: cloudOutcome.transcription.confidence, engine: cloudOutcome.transcription.engine };
      }
    }
    // The photo itself was the problem: say so. Anything else is a read that
    // did not happen, and the student is told the actual reason (a session,
    // this account's allowance, the service's reading limit, a reader that is
    // not answering) with what they can do about it.
    if (cloudOutcome && ['unreadable', 'empty'].includes(cloudOutcome.reason)) return null;
    const block = readerBlock(user, { outcome: cloudOutcome });
    return { blocked: block.key, block };
  }, [user]);

  // The reading goes onto the card as lines. Which of them belong to this
  // question, and what the final answer is, are proposed here from the PUBLIC
  // question on screen; the student sees every line and can change both.
  const proposeFrom = useCallback((transcript) => {
    if (isWorking || isMcq) return { status: 'not-applicable' };
    // A line the reader was unsure of is never judged and never the final answer (reading floor, 19 Nov 2026): the answer is
    // taken only from lines it was sure of, and when the LAST line is one it was not sure of there is no answer to take.
    const unsure = l => l.check === true && l.edited !== true;
    const kept = (transcript?.lines || []).filter(l => !l.excluded && String(l.text).trim());
    if (kept.length && unsure(kept[kept.length - 1])) return { status: 'none' };
    return proposeFinalAnswer(includedLines({ ...transcript, lines: (transcript?.lines || []).filter(l => !unsure(l)) }), publicAnswerShape);
  }, [isWorking, isMcq, publicAnswerShape]);
  const showReading = useCallback((transcription) => {
    const transcript = buildTranscript(transcription, { prompt: question.prompt, answerType: question.answerType });
    const proposal = proposeFrom(transcript);
    setPhotoLines(transcript);
    setWorking(workingOf(transcript));
    if (isWorking) setShowWorking(true);
    else {
      // Never a sentence in the answer field: the proposal, or nothing.
      setAnswer(proposal.status === 'proposed' ? proposal.answer : '');
      setPhotoAnswerSource(proposal.status === 'proposed' ? 'proposed' : null);
    }
    setPhotoNote(proposal);
    setPhotoRestored(false);
    return transcript;
  }, [question.prompt, question.answerType, isWorking, proposeFrom]);

  const decodePhoto = useCallback(async (dataURL) => {
    if (!dataURL) return;
    pendingPdf.current = null;
    // A new single photo must also clear an earlier multi-page PDF warning.
    setPdfUnread(null);
    setPdfPageCount(0);
    // Even a rejected, signed-out replacement invalidates an older in-flight
    // provider response; authentication state cannot revive the old image.
    const generation = ++photoReadGeneration.current;
    if (!cloudReadingEnabled(user)) {
      const block = readerBlock(user);
      setPhotoOCR({
        phase: 'unavailable', text: '', confidence: 0, engine: null,
        error: tLater(block.key), blockedKey: block.key, block
      });
      return;
    }
    setPhotoOCR({ phase: 'reading', text: '', confidence: 0, error: '', engine: null });
    const page = await readOnePage(dataURL).catch(photoReadFailure);
    if (!mountedRef.current || generation !== photoReadGeneration.current) return;
    if (page?.blocked) {
      setPhotoLines(null); setPhotoNote(null);
      setPhotoOCR({
        phase: 'unavailable', text: '', confidence: 0, engine: null,
        error: tLater(page.blocked), blockedKey: page.blocked, block: page.block || null
      });
      return;
    }
    if (!page) {
      // An explicit reading problem with a retry: never a verdict on the work.
      setPhotoLines(null); setPhotoNote(null);
      setPhotoOCR({
        phase: 'failed', text: '', confidence: 0, engine: null,
        error: tLater('verdict.photoUnreadable'), unreadable: true
      });
      return;
    }
    const transcript = showReading(page.transcription);
    setPhotoAttested(page.attested || null);
    if (String(page.engine || '').startsWith('cloud') && takeCloudReadingNotice(user)) setCloudNotice(true);
    setPhotoSignInOpen(false);
    setPhotoOCR({ phase: 'done', text: workingOf(transcript), confidence: Number(page.confidence || 0), error: '', engine: page.engine });
  }, [user, readOnePage, showReading]);

  // Successful cloud authentication is announced by the existing account
  // service, not guessed from a device-local profile. Retry only the same
  // on-screen image, once per session change; the provider and guardian gate
  // remain authoritative. Do not queue private photos in localStorage.
  useEffect(() => onCloudSessionChange(event => {
    if (event?.detail?.connected === true &&
        String(event.detail.localProfileId) === String(user?.id)) {
      setPhotoAuthEpoch(n => n + 1);
      // The account this check was waiting for is here. The question, the
      // typed answer, the working, the ink and the photo have not moved; the
      // student presses Submit again, under the same submission key.
      setState(s => (s.phase === 'retry' && s.res?.refusal === 'sign-in' ? { phase: 'answering' } : s));
      setInkSignInOpen(false);
    }
  }), [user?.id]);
  useEffect(() => {
    if (!photo || photoOCR.phase !== 'unavailable' ||
        photoOCR.blockedKey !== 'verdict.photoReadingSignIn' ||
        !cloudReadingEnabled(user)) return;
    // Signed in: the photo can be read now. It is NOT read by this — a read is
    // a paid operation the student asks for. The sign-in notice goes and
    // "Read my photo" is there to be pressed.
    photoReadGeneration.current += 1;
    setPhotoSignInOpen(false);
    setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
  // Intentional: only a verified profile/session transition clears the notice,
  // never a failing OCR state update or repeated render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.cloudLinked, photoAuthEpoch]);

  // A scanned PDF becomes pages, and the pages become the same thing a photo
  // already is. More than one page of working is joined in order, because a
  // student who scanned two sides of a page wrote one solution across them.
  const decodePdf = useCallback(async (dataURL) => {
    if (!dataURL) return;
    // A PDF may render and read several pages asynchronously. Every await is
    // scoped to this attachment, never to the next question or a replacement.
    const generation = ++photoReadGeneration.current;
    const stale = () => !mountedRef.current || generation !== photoReadGeneration.current;
    pendingPdf.current = dataURL;
    setPdfUnread(null);
    setPdfPageCount(0);
    setPhotoOCR({ phase: 'reading', text: '', confidence: 0, error: '', engine: null });
    let result = { pages: [], reason: 'unreadable' };
    try { result = await renderPdfPages(dataURL); } catch { /* reported below */ }
    if (stale()) return;
    const pages = result.pages || [];
    setPdfPageCount(pages.length);
    if (!pages.length) {
      pendingPdf.current = null;
      setPhotoOCR({
        phase: 'failed', text: '', confidence: 0, engine: null,
        // The real reason, never a guess: too large, too many pages, locked,
        // damaged, too slow, or the PDF reader could not be loaded.
        error: result.reason === 'renderer-unavailable'
          ? pdfReaderNeedsOnlineDownload(language)
          : tLater(PDF_REASON_KEY[result.reason] || 'verdict.pdfUnopenable')
      });
      return;
    }
    setPhoto(pages[0].dataUrl);
    // Pages beyond the ones read are never quietly dropped: say so, and the
    // grading guard (photoEligibleForGrading) holds the receipt back.
    if ((result.totalPages || 0) > pages.length) setPdfUnread({ unread: result.totalPages - pages.length, total: result.totalPages });
    if (pages.length === 1) { decodePhoto(pages[0].dataUrl); return; }
    if (!cloudReadingEnabled(user)) {
      const block = readerBlock(user);
      setPhotoOCR({ phase: 'unavailable', text: '', confidence: 0, engine: null,
        error: tLater(block.key), blockedKey: block.key, block });
      return;
    }

    const texts = [];
    const readLines = [];
    let worst = 1;
    let engine = null;
    let unread = 0;
    for (const page of pages) {
      // The same ladder decodePhoto uses. Reading each page with the server
      // reader alone meant a student who had not switched it on saw "nothing
      // could be read" on a device that could have read it perfectly well.
      const page1 = await readOnePage(page.dataUrl).catch(photoReadFailure);
      if (stale()) return;
      if (page1?.blocked) {
        setPhotoOCR({ phase: 'unavailable', text: '', confidence: 0, engine: null,
          error: tLater(page1.blocked), blockedKey: page1.blocked, block: page1.block || null });
        return;
      }
      if (!page1) { unread += 1; continue; }
      if (page1.text) texts.push(page1.text);
      readLines.push(...(page1.transcription?.lines || []).map((line, i) => (i === 0 && readLines.length ? { ...line, gapBefore: true } : line)));
      worst = Math.min(worst, Number(page1.confidence || 0));
      engine = page1.engine || engine;
    }
    if (!texts.length) {
      pendingPdf.current = null;
      setPhotoOCR({
        phase: 'failed', text: '', confidence: 0, engine: null,
        error: tLater('verdict.pdfNothingRead')
      });
      return;
    }
    if (unread > 0) {
      // Presenting two of three pages as the whole of the working would submit
      // an answer the student never wrote.
      toast(<span>{t('verdict.pdfPagesUnread', { unread, total: pages.length })}</span>);
      setPdfUnread({ unread, total: pages.length });
    }
    const joined = texts.join('\n');
    pendingPdf.current = null;
    showReading({ lines: readLines.length ? readLines : joined.split('\n').map(text => ({ text })) });
    setPhotoOCR({ phase: 'done', text: joined, confidence: worst, error: '', engine: engine || 'cloud-pdf' });
  }, [decodePhoto, readOnePage, showReading, t]);

  // Attaching is not asking for a read (owner decision). A photo or PDF that
  // has just been attached is shown and kept on the device; it is sent to the
  // AI reading service only when the student presses "Read my photo" — never
  // by attaching, replacing, reloading, signing in or reconnecting. Replacing
  // the photo has already dropped the previous reading (the attach handler
  // clears it), so the new one needs its own deliberate read. When reading is
  // not available to this account the reason is shown exactly as before;
  // that path sends nothing.
  const holdAttachment = useCallback((dataURL, kind) => {
    if (!cloudReadingEnabled(user)) { if (kind === 'pdf') void decodePdf(dataURL); else void decodePhoto(dataURL); return; }
    photoReadGeneration.current += 1;
    pendingPdf.current = kind === 'pdf' ? dataURL : null;
    setHeldPdf(kind === 'pdf');
    setPdfUnread(null); setPdfPageCount(0);
    setPhotoLines(null); setPhotoNote(null); setPhotoAttested(null);
    setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
  }, [user, decodePhoto, decodePdf]);

  // One way in for every file: the picker, a drop on the card, a paste. The
  // same validation and the same messages whichever door it came through.
  // Invalidating the previous reading is synchronous: a FileReader or a HEIC
  // conversion may finish much later, and until then an old phase='done' would
  // otherwise leave the previous transcript submittable against the new bytes.
  const takeFile = useCallback((file) => {
    if (!file) return;
    const generation = ++photoReadGeneration.current;
    const live = () => mountedRef.current && generation === photoReadGeneration.current;
    pendingPdf.current = null;
    setPhoto(null);
    setPdfUnread(null);
    setPdfPageCount(0);
    setPhotoSignInOpen(false);
    setPhotoLines(null); setPhotoNote(null); setPhotoAnswerSource(null); setPhotoRestored(false); setPhotoAttested(null); setHeldPdf(false);
    setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
    setPhotoIntake(null);
    attachPhoto(file,
      data => { if (live()) setPhoto(data); },
      data => { if (live()) { setPhotoIntake(null); holdAttachment(data, 'photo'); } },
      data => { if (live()) { setPhotoIntake(null); holdAttachment(data, 'pdf'); } },
      message => { if (live()) { setPhotoIntake(null); setPhotoOCR({ phase: 'failed', text: '', confidence: 0, engine: null, error: message }); } },
      kind => { if (live()) setPhotoIntake(kind); });
  }, [holdAttachment]);

  // Paste a photo straight in. On a laptop this is how a student moves a shot
  // from their phone: AirDrop or a screenshot, then ⌘V.
  useEffect(() => {
    if (mode !== 'photo' || resolved) return;
    const onPaste = (event) => {
      const item = [...(event.clipboardData?.items || [])].find(i => i.type?.startsWith('image/'));
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      event.preventDefault();
      takeFile(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [mode, resolved, takeFile]);

  // Drop a photo, a HEIC or a PDF anywhere on the card while in Photo mode.
  const [dropNote, setDropNote] = useState(null);
  const drop = useFileDrop({
    enabled: mode === 'photo' && !resolved && !isMcq,
    onFile: (file, { extra }) => { setDropNote(extra > 0 ? 'photo.dropOnlyOne' : null); takeFile(file); }
  });

  // ── A photographed page, kept where a reload cannot reach it ───────────────
  // The picture, the lines as read and as corrected, which lines are part of
  // the answer, and the answer in the field go to the profile's sealed
  // IndexedDB store (local/photoDrafts.js) on every change. "Saved" is said
  // only after exactly this state has been read back through a fresh
  // connection; a refused or unconfirmed write is said as a failed save.
  useEffect(() => {
    if (mode !== 'photo' || !photo || resolved || attemptRef.current || pendingPdf.current || pdfPageCount > 1) return undefined;
    const revision = ++photoSaveRevision.current;
    const read = photoOCR.phase === 'done' && !!photoLines;
    const snapshot = {
      photo, transcript: read ? photoLines : null, answer: read && !isWorking ? answer : '',
      answerSource: read ? photoAnswerSource : null, engine: read ? photoOCR.engine : null, confidence: read ? photoOCR.confidence : null,
      attested: read ? photoAttested : null
    };
    const meta = { label: question.subtopicName };
    const live = () => mountedRef.current && !attemptRef.current && photoSaveRevision.current === revision;
    setSaveState('saving');
    const timer = setTimeout(async () => {
      let state = snapshot;
      if (!savePhotoDraft(question.id, state, meta)) {
        // A camera original too large to keep: keep the picture as it is sent
        // to the reader instead. If even that cannot be kept, say so.
        const smaller = await preparePhoto(photo).catch(() => null);
        state = smaller?.dataUrl ? { ...snapshot, photo: smaller.dataUrl, reduced: true } : null;
        if (!state || !savePhotoDraft(question.id, state, meta)) { if (live()) setSaveState('failed'); return; }
      }
      const outcome = await confirmPhotoDraftSaved(question.id, state).catch(() => ({ saved: false, reason: 'read' }));
      if (!live() || outcome.reason === 'superseded') return;
      setSaveState(outcome.saved ? 'saved' : 'failed');
    }, 350);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, photo, photoLines, answer, photoAnswerSource, photoAttested, photoOCR.phase, pdfPageCount, resolved, question.id, photoSaveTick]);

  // The kept page comes back after a reload: the same picture, the same lines
  // with the student's corrections and exclusions, the same answer. A page
  // that was kept before it could be read (signed out, offline, the reader
  // refusing) is read now.
  useEffect(() => {
    let live = true;
    readPhotoDraft(question.id).then(kept => {
      if (!live || !mountedRef.current || !kept || attemptRef.current) return;
      const generation = ++photoReadGeneration.current;
      setMode('photo');
      setPhoto(kept.photo);
      const transcript = reviveTranscript(kept.transcript);
      // Kept before it could be read (signed out, offline, a refusal): it comes
      // back as it was — unread — with "Read my photo" beside it. A restore
      // never sends a read.
      if (!transcript) { setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null }); return; }
      setPhotoLines(transcript);
      setPhotoAttested(kept.attested || null);
      setWorking(workingOf(transcript));
      if (question.answerType === 'working') setShowWorking(true);
      else { setAnswer(kept.answer || ''); setPhotoAnswerSource(kept.answerSource); }
      // The note about where the answer came from is recomputed; the answer
      // in the field is the one that was kept, never a fresh guess.
      setPhotoNote(kept.answerSource === 'student' ? null : proposeFrom(transcript));
      setPhotoOCR({ phase: 'done', text: workingOf(transcript), confidence: Number(kept.confidence || 0), error: '', engine: kept.engine });
      setPhotoRestored(true);
    }, () => {});
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);
  useEffect(() => { if (resolved) void clearPhotoDraft(question.id); }, [resolved, question.id]);

  useEffect(() => {
    if (!writeMode) return;
    if (inkModule) { setInkPhase('ready'); return; }
    let live = true;
    setInkPhase('loading');
    loadInk().then(
      () => { if (live) setInkPhase('ready'); },
      () => { if (live) setInkPhase('failed'); }
    );
    return () => { live = false; };
  }, [writeMode, inkTry]);

  const InkAnswer = inkPhase === 'ready' ? inkModule?.default : null;
  const inkStuck = inkPhase === 'failed' && inkExhausted();
  // The recogniser is 0.9 MB and is deliberately not in the install precache:
  // a phone with no stylus should not pay for it before its student has ever
  // asked to write. That makes "this is the first time you have opened the
  // write tab and you are offline" a real, ordinary case, and a different one
  // from "something went wrong" — the student can fix the first by finding a
  // signal for a moment, and nothing by retrying the second. Same distinction
  // pdfPage.js draws for the PDF renderer, and for the same reason.
  const inkNeedsNetwork = inkPhase === 'failed' && typeof navigator !== 'undefined' && navigator.onLine === false;

  const figure = useMemo(() => sanitizeFigure(question.figure), [question.figure]);

  // A graph, when the question states a function outright. plotSpecFor declines
  // far more often than it offers, because a wrong graph teaches a wrong thing;
  // where it declines there is simply no graph.
  const plotSpec = useMemo(() => {
    // A sketch question shows its own marked sketch (SketchAnswer), not a second, generically windowed graph.
    if (!res?.solution || question.answerType === 'graph-sketch') return null;
    try {
      return plotSpecFor({
        prompt: question.prompt,
        solutionText: res.solution.solutionText,
        steps: res.solution.steps,
        subtopic: question.subtopic,
        chapterId: question.chapterId
      });
    } catch { return null; }
  }, [question.prompt, question.subtopic, question.chapterId, question.answerType, res]);

  // The recogniser is only fetched once something on screen needs its LaTeX.
  // Outside write mode the only strings that reach texOf are these two.
  const wantsTex = !isMcq && (writeMode || TEX_WORTH.test(answer) || TEX_WORTH.test(working));
  useEffect(() => {
    if (!wantsTex || toTex) return;
    let live = true;
    loadLatex().then(fn => { if (live) setToTex(() => fn); }, () => { });
    return () => { live = false; };
  }, [wantsTex, toTex]);

  const texOf = useCallback((s) => {
    const raw = String(s ?? '');
    if (!toTex) return raw.replace(/\\/g, '');
    try { return toTex(raw); } catch { return raw.replace(/\\/g, ''); }
  }, [toTex]);

  const typedPreview = useMemo(() => {
    const a = answer.trim();
    if (!a || /^[\d\s.]+$/.test(a)) return null;
    if (!toTex) return TEX_WORTH.test(a) ? null : a;
    try { return toTex(a); } catch { return null; }
  }, [answer, toTex]);

  // ── Work in progress, written where a crash cannot reach it ────────────────
  // React state is gone the instant a render throws, so the typed answer and
  // working go to the draft store as they are typed — coalesced, so a burst of
  // keystrokes is one write — and are cleared the moment the attempt is marked.
  // Ink strokes stay out on purpose: the store is for JSON-small records.
  const stash = (typed, wk) => {
    if (resolved) return;
    if (typedSaveTimer.current) clearTimeout(typedSaveTimer.current);
    if (!String(typed).trim() && !String(wk).trim()) { clearDraft('question', question.id); setSaveState(null); return; }
    const meta = { label: question.subtopicName, note: t('verdict.answerInProgress'), path: diagnostic ? '/placement' : '/practice' };
    // queueDraft is the crash-safe path (flushed on pagehide); the timed
    // saveDraft below is the same write made synchronously so the status line
    // reports what the write actually returned rather than assuming it.
    queueDraft('question', question.id, { typed, working: wk }, meta);
    setSaveState('saving');
    typedSaveTimer.current = setTimeout(() => {
      typedSaveTimer.current = null;
      // Once the answer is marked its draft has been cleared on purpose; this
      // late write must not put it back.
      if (attemptRef.current) return;
      setSaveState(saveDraft('question', question.id, { typed, working: wk }, meta) ? 'saved' : 'failed');
    }, 450);
  };
  // The student changed what they would submit. A pending record for this
  // question was written for the answer as it was pressed: one that was never
  // sent is dropped, one whose outcome is unknown is flagged so no relaunch
  // sends it by itself (practiceRecovery.js noteSubmissionEdited). `key` is
  // the content now on screen, or null when it is not known yet (new ink).
  // "Save again": the same write, asked for by the student after it failed.
  // The work never left the page; this only tries the device store once more.
  const retrySave = () => {
    if (resolved || busy) return;
    // Handwriting is saved again from the actual strokes on the page, never
    // from blank data; anything else on screen is the typed draft.
    if (mode === 'write' && !isMcq) { if (latestInk.current?.length && onInkStrokes) onInkStrokes(latestInk.current); }
    else if (mode === 'photo' && photo) setPhotoSaveTick(n => n + 1);
    else stash(answer, working);
  };
  const noteEdited = (key) => {
    // Also while the request is in flight (the fields stay editable): if it
    // then times out, the record must already say that what is on screen is
    // no longer what was sent.
    if (diagnostic || attemptRef.current || !pendingRef.current) return;
    const kept = noteSubmissionEdited(question.id, key, { label: question.subtopicName });
    if (!kept) pendingRef.current = null;
  };
  // What Submit would send for typed work, exactly as submit() builds it.
  const typedContentKey = (ans, wk) => (isWorking
    ? submissionContentKey(wk, undefined)
    : submissionContentKey(ans, (workingOpen || mode === 'photo') && String(wk).trim() ? wk : undefined));
  const editAnswer = (v) => { setAnswer(v); stash(v, working); if (!writeMode) noteEdited(typedContentKey(v, working)); };
  const editWorking = (v) => { setWorking(v); stash(answer, v); if (!writeMode) noteEdited(typedContentKey(answer, v)); };
  const chooseOption = (i) => { setMcqSel(i); noteEdited(submissionContentKey(i, undefined)); };
  // Photo mode: a change to the lines (an edit, a line left out or brought
  // back) is a change to the working that would be submitted. The answer
  // follows the lines only while it is still the proposal; once the student
  // has typed their own it is theirs.
  const changePhotoLines = (next) => {
    if (resolved || !next) return;
    const wk = workingOf(next);
    let ans = answer;
    setPhotoLines(next);
    setWorking(wk);
    setPhotoRestored(false);
    if (!isWorking && photoAnswerSource !== 'student') {
      const proposal = proposeFrom(next);
      ans = proposal.status === 'proposed' ? proposal.answer : '';
      setAnswer(ans);
      setPhotoAnswerSource(proposal.status === 'proposed' ? 'proposed' : null);
      setPhotoNote(proposal);
    }
    setPhotoOCR(v => ({ ...v, text: wk }));
    noteEdited(typedContentKey(ans, wk));
  };
  const editPhotoAnswer = (v) => {
    setAnswer(v);
    setPhotoAnswerSource(String(v).trim() ? 'student' : null);
    if (String(v).trim()) setPhotoNote(null);
    setPhotoRestored(false);
    noteEdited(typedContentKey(v, working));
  };
  /** The photo is taken off the page: nothing of it stays on screen or on the device. */
  const dropPhoto = () => {
    photoReadGeneration.current += 1;
    ++photoSaveRevision.current;
    pendingPdf.current = null;
    setPdfUnread(null); setPdfPageCount(0); setPhoto(null); setPhotoSignInOpen(false); setHeldPdf(false);
    setPhotoLines(null); setPhotoNote(null); setPhotoAnswerSource(null); setPhotoRestored(false); setPhotoAttested(null);
    setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
    setSaveState(null);
    void clearPhotoDraft(question.id);
  };
  const photoInUse = mode === 'photo' && !!photo && !!photoLines && photoOCR.phase === 'done';
  // One file input serves both ways in; "Take a photo" asks the phone for its
  // camera first (capture), "Choose" never does (iOS would hide the library).
  const chooseFile = (camera) => {
    const input = photoInputRef.current;
    if (!input) return;
    if (camera) input.setAttribute('capture', 'environment'); else input.removeAttribute('capture');
    input.click();
  };
  // A quarter turn for a page photographed sideways. Offered before a reading
  // exists; a rotated page is a new page, so it is held, not read, until asked.
  const rotatePhoto = async () => {
    if (!photo || pendingPdf.current) return;
    try {
      const turned = await rotateDataUrl(photo);
      photoReadGeneration.current += 1;
      setPhotoSignInOpen(false);
      setPhotoLines(null); setPhotoNote(null); setPhotoAnswerSource(null); setPhotoRestored(false); setPhotoAttested(null);
      setPhotoOCR({ phase: 'idle', text: '', confidence: 0, error: '', engine: null });
      setPhoto(turned);
      holdAttachment(turned, 'photo');
    } catch { /* the page stays as it was */ }
  };
  // The state of the photo frame, for the page's own styling and the tours.
  const photoFrameState = photoIntake ? 'busy'
    : !photo && !heldPdf && photoOCR.phase === 'idle' ? 'empty'
      : photoOCR.phase === 'failed' || photoOCR.phase === 'unavailable' ? 'failed'
        : photoOCR.phase === 'reading' ? 'reading'
          : photoOCR.phase === 'done' ? 'read' : 'attached';
  // The final-answer field appears only when it is needed: nothing in the
  // working states the answer, two candidates, the student already typed, or
  // they pressed Change.
  const photoFieldShown = mode !== 'photo' || (photoOCR.phase === 'done' && !!photoLines
    && (answerOpen || photoAnswerSource === 'student' || !String(answer).trim()));

  useEffect(() => {
    if (!resolved) return;
    if (typedSaveTimer.current) { clearTimeout(typedSaveTimer.current); typedSaveTimer.current = null; }
    clearDraft('question', question.id);
  }, [resolved, question.id]);

  // ── Handwriting in progress ────────────────────────────────────────────────
  // Ink is kept in the profile-scoped recovery store (practiceRecovery.js) the
  // moment the pen lifts. The status line says "saved" only after the record
  // has been read back from the store, never on the strength of having asked.
  // The page's signature folded incrementally (exactly strokeSignature()).
  const inkSignatureOf = useRef(null);
  if (!inkSignatureOf.current) inkSignatureOf.current = createStrokeSignature();
  const onInkStrokes = useCallback((strokes) => {
    // The page's content, whatever else is going on: an annotation of an
    // earlier revision must not outlive a single new stroke.
    setInkSignature(Array.isArray(strokes) && strokes.length ? inkSignatureOf.current(strokes) : null);
    if (inFlightRef.current) {
      deferredInkRef.current = { questionId: String(question.id), strokes };
      // Written during a relaunch replay: kept on disk now, whatever the
      // replay's answer (edit detection waits for the replay to settle).
      if (replayingRef.current) { setInkHasStrokes(Array.isArray(strokes) && strokes.length > 0); saveInk(strokes); flushInkSave(); }
      return;
    }
    if (attemptRef.current) return;
    // New pen strokes after a submission was pressed are an edit of it. The
    // first report after a mount is the kept page being restored, not an edit.
    // (Ink drawn over a typed or photo submission is an edit from the first stroke.)
    if (pendingRef.current && !diagnostic && (latestInk.current || (pendingRef.current.sourceMode !== 'ink' && strokes?.length)) &&
        JSON.stringify(compactInkStrokes(latestInk.current || [])) !== JSON.stringify(compactInkStrokes(strokes || []))) {
      if (!noteSubmissionEdited(question.id, null, { label: question.subtopicName })) pendingRef.current = null;
    }
    latestInk.current = strokes;
    setInkHasStrokes(Array.isArray(strokes) && strokes.length > 0);
    saveInk(strokes);
  }, [question.id, question.subtopicName]); // eslint-disable-line react-hooks/exhaustive-deps
  onInkStrokesRef.current = onInkStrokes;
  /**
   * Keep the page: the strokes, and with them the transcript and typed answer
   * of the moment (inkExtrasRef). "Saved" is said only after exactly that has
   * been read back through a FRESH IndexedDB connection — never from the
   * write queue, never from the handle that wrote it. A refused write, a
   * missing row or a different page is a failed save, said as one, with the
   * strokes still on the canvas and a retry. Saving never reads the page.
   */
  // The write is trailing-debounced (the page is compacted and sealed once the
  // pen has rested a moment, not at every pen-up), and flushed at once when the
  // page goes away, the card unmounts, or the page was cleared.
  const inkPendingSave = useRef(null);
  const inkDebounce = useRef(null);
  const flushInkSave = () => {
    if (inkDebounce.current) { clearTimeout(inkDebounce.current); inkDebounce.current = null; }
    const pending = inkPendingSave.current;
    if (!pending) return;
    inkPendingSave.current = null;
    // A page written on another question than the one now showing is kept
    // under its own id, state-free; this card's status line is not about it.
    if (String(pending.questionId) !== String(question.id)) {
      saveInkDraft(pending.questionId, pending.strokes, { label: question.subtopicName, ...inkExtrasRef.current });
      void flushInkDrafts();
      return;
    }
    writeInk(pending.strokes);
  };
  const saveInk = (strokes) => {
    inkPendingSave.current = { strokes, questionId: question.id };
    if (!Array.isArray(strokes) || !strokes.length) { flushInkSave(); return; }
    if (!inkDebounce.current) inkDebounce.current = setTimeout(() => { inkDebounce.current = null; flushInkSave(); }, 300);
  };
  const flushInkSaveRef = useRef(flushInkSave);
  flushInkSaveRef.current = flushInkSave;
  useEffect(() => {
    const now = () => flushInkSaveRef.current();
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', hidden);
      // Leaving the card keeps the page: write what is pending, state-free.
      const pending = inkPendingSave.current;
      if (inkDebounce.current) clearTimeout(inkDebounce.current);
      inkPendingSave.current = null;
      if (pending?.strokes?.length) { saveInkDraft(pending.questionId, pending.strokes, { label: question.subtopicName, ...inkExtrasRef.current }); void flushInkDrafts(); }
    };
  }, [question.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const writeInk = (strokes) => {
    if (inkSaveTimer.current) { clearTimeout(inkSaveTimer.current); inkSaveTimer.current = null; }
    const revision = ++inkSaveRevision.current;
    const extras = { ...inkExtrasRef.current };
    // saveInkDraft queues *sealed IndexedDB*, not drafts.js localStorage.
    // Its boolean acknowledges only acceptance into a write queue, not disk.
    if (!saveInkDraft(question.id, strokes, { label: question.subtopicName, ...extras })) { setSaveState('failed'); return; }
    if (!Array.isArray(strokes) || !strokes.length) { setSaveState(null); return; }
    setSaveState('saving');
    inkSaveTimer.current = setTimeout(() => {
      inkSaveTimer.current = null;
      confirmInkDraftSaved(question.id, strokes, extras).then(
        outcome => {
          if (!mountedRef.current || attemptRef.current || inkSaveRevision.current !== revision) return;
          // Newer strokes are already queued: their own readback will answer.
          if (outcome.reason === 'superseded') return;
          setSaveState(outcome.saved ? 'saved' : 'failed');
        },
        () => {
          if (mountedRef.current && !attemptRef.current && inkSaveRevision.current === revision) setSaveState('failed');
        }
      );
    }, 700);
  };
  useEffect(() => () => { ++inkSaveRevision.current; if (inkSaveTimer.current) clearTimeout(inkSaveTimer.current); }, []);
  useEffect(() => () => { if (typedSaveTimer.current) clearTimeout(typedSaveTimer.current); }, []);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // ── The question, recalled while working far down the page ────────────────
  useEffect(() => {
    const el = promptRef.current;
    if (!el || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(([entry]) => setPeek(!entry.isIntersecting && entry.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [question.id]);
  useEffect(() => {
    if (!peekOpen) return;
    peekRef.current?.querySelector('button')?.focus();
    const onKey = e => { if (e.key === 'Escape') setPeekOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [peekOpen]);
  // Owner walk-through, 19 Nov 2026: powers keep their meaning ("9x²", not "9x2") — lib/plainMath.js.
  const plainPrompt = useMemo(() => (walkthroughFixes() ? plainPromptText(question.prompt) : String(question.prompt || '')
    .replace(/\$\$?([^$]*)\$\$?/g, (_, m) => m.replace(/\\[a-zA-Z]+/g, ' ').replace(/[{}^_]/g, ''))
    .replace(/\s+/g, ' ').trim()), [question.prompt]);
  // A page of paper sized to the device: a phone gets a shorter first sheet so
  // the action bar and the question are never pushed off-screen.
  const [, setViewportKey] = useState(0);
  useEffect(() => {
    const onResize = () => setViewportKey(k => k + 1);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('orientationchange', onResize); window.removeEventListener('resize', onResize); };
  }, []);
  // One sheet of the notebook. Read from the form-factor hook, which follows
  // the window, so the sheet is the same height however the window got to its
  // size (it used to depend on whether something else happened to re-render).
  const viewport = useFormFactor();
  const inkPageHeight = !viewport.width ? 420
    : viewport.width <= 760 ? 340
      : viewport.height > viewport.width ? Math.min(640, Math.round(viewport.height * 0.48)) : 420;

  const reading = inkResult?.answerLine || '';
  // ── The final answer inside handwritten working ────────────────────────────
  // A student ends their working with "38.5 - 24.5 = 14" or "∴ n = 24". The
  // last line is then not an answer the field's parser reads, and sending it
  // verbatim was refused as unreadable (owner case A3, the same failure as
  // Photo's "least value ⇒ 6"). A last line that already reads as an answer
  // of this question's type is sent exactly as it always was. Otherwise the
  // answer is PROPOSED from the lines by the same pure, key-less module Photo
  // uses, shown in an editable field, and never substituted silently; with two
  // candidates or none there is no guess and the student types it.
  // Which read lines the reading floor lets through (owner decision 19 Nov 2026): a line read below the reader's
  // floor, flagged uncertain or blank is never judged and never feeds the final answer.
  const floorJudgement = useMemo(() => readingJudgement(inkResult), [inkResult]);
  const inkLastLineIsAnswer = useMemo(
    () => !!reading && floorJudgement.lastJudged && readsAsWritten(reading, publicAnswerShape),
    [reading, floorJudgement, publicAnswerShape]
  );
  // The reading on screen is of EARLIER writing (the ink changed after it was
  // read). It stays visible, labelled; nothing of it is proposed or sent.
  const inkStale = inkResult?.stale === true;
  const inkReadable = !!inkResult?.lines?.length && !inkStale;
  const inkProposal = useMemo(() => {
    if (!writeMode || isMcq || isWorking || !inkResult?.lines?.length || inkStale || inkLastLineIsAnswer) return null;
    if (!floorJudgement.lastJudged) return null;
    return proposeFinalAnswer(inkResult.lines.filter((_, i) => floorJudgement.judged[i]), publicAnswerShape);
  }, [writeMode, isMcq, isWorking, inkResult, inkStale, inkLastLineIsAnswer, floorJudgement, publicAnswerShape]);
  // What the student typed over the proposal; null while the field follows it.
  const [inkAnswerEdit, setInkAnswerEdit] = useState(null);
  useEffect(() => {
    if (inkFrozenRef.current) return;
    // A new reading starts from its own proposal — except the reading that was
    // restored with the page, which comes back with the answer the student
    // had typed over it. An overridden proposal never returns after a reload.
    const kept = restoredAnswerRef.current;
    if (kept && inkResult?.text !== undefined && kept.text === inkResult.text) { restoredAnswerRef.current = null; setInkAnswerEdit(kept.answer); return; }
    if (inkResult?.text !== undefined) setInkAnswerEdit(null);
  }, [inkResult?.text, question.id]);
  // The transcript and the typed answer are part of the page that is kept.
  const inkKeptKey = inkResult?.kept ? `${inkResult.kept.signature}|${inkResult.text}|${inkResult.corrected === true}` : '';
  useEffect(() => {
    const next = { ...(inkResult?.kept ? { reading: inkResult.kept } : {}), ...(inkAnswerEdit !== null && inkResult?.kept ? { answer: inkAnswerEdit } : {}) };
    if (JSON.stringify(next) === JSON.stringify(inkExtrasRef.current)) return;
    // Nothing read yet on this mount: what was restored with the page stands.
    if (!inkResult?.kept && inkExtrasRef.current.reading && !inkResult) return;
    inkExtrasRef.current = next;
    if (resolved || inFlightRef.current || attemptRef.current || !writeMode) return;
    // Written at once, not on the coalescing timer: a transcript is the one
    // thing on the page that cost a paid read to produce.
    if (latestInk.current?.length) { saveInk(latestInk.current); flushInkSave(); void flushInkDrafts(); }
  }, [inkKeptKey, inkAnswerEdit]); // eslint-disable-line react-hooks/exhaustive-deps
  const inkAnswer = inkAnswerEdit !== null ? inkAnswerEdit
    : !floorJudgement.lastJudged ? ''
      : !inkProposal ? reading
        : inkProposal.status === 'proposed' ? inkProposal.answer : '';
  // The final answer is the student's own typed text (not read from the page).
  const inkAnswerTyped = inkAnswerEdit !== null && String(inkAnswerEdit).trim() !== '';
  // Pri could not read the final answer line: below the floor, absent, or not stated in a way that can be taken
  // from the lines. The student is asked to rewrite that line or type it (one sentence, one box).
  const inkFinalUnreadable = writeMode && !isMcq && !isWorking && !!inkResult?.lines?.length && !inkStale && !inkAnswerTyped
    && (!floorJudgement.lastJudged || (!inkLastLineIsAnswer && inkProposal?.status !== 'proposed'));
  // A read photo or PDF: the lines the reader found. Nothing is confirmed by the student before marking
  // (owner decision, 19 Nov 2026): a line the reader was unsure of is never judged (reading floor).
  const photoKey = photoInUse ? JSON.stringify((photoLines.lines || []).filter(l => !l.excluded).map(l => String(l.text))) : '';
  const readingId = writeMode ? reading : photoKey;
  // The page as it stands now. Submit records it; a graded result is shown as
  // a result of what is on screen only while this has not changed since.
  const photoIdentity = useMemo(() => photoFingerprint(photo), [photo]);
  const currentRevision = revisionKey({
    questionId: question.id, mode: isMcq ? 'mcq' : mode, inkSignature, inkStale,
    transcript: inkResult?.text ?? '', inkAnswer: isWorking ? '' : inkAnswer,
    answer, working, choice: isMcq ? mcqSel : null, photoIdentity, photoLines
  });
  // The same, for a result that lands outside a render (a relaunch replay).
  const screenRef = useRef(null);
  screenRef.current = {
    revision: currentRevision, write: writeMode, lines: inkResult?.lines || null, inkStale,
    inkAnswer: isWorking ? '' : inkAnswer, answer, working, choice: isMcq ? mcqSel : null
  };
  // On a phone the question, the mode switch and the ink toolbar leave room
  // for only part of the sheet above the action bar. Choosing Write scrolls
  // just far enough to show the whole sheet, so the question stays as visible
  // as it can. The sheet wins over the mode switch: on a short phone (iPhone
  // SE) the switch scrolls up under the bars rather than the sheet's foot
  // staying under the action bar. The sheet's own top never goes under them.
  const revealWritingArea = (attempt = 0) => {
    if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 760px)').matches) return;
    const tools = toolsRef.current;
    const sheet = tools?.parentElement?.querySelector('.editor-shell');
    if (!tools || !sheet) return;
    // The ink surface is still loading: measure it once it is there.
    if (sheet.querySelector('.skeleton')) {
      if (attempt < 12) setTimeout(() => revealWritingArea(attempt + 1), 150);
      return;
    }
    const barTop = tools.parentElement.querySelector('.ws-actions')?.getBoundingClientRect().top ?? window.innerHeight;
    const headBottom = (document.querySelector('.ws-bar')?.getBoundingClientRect().bottom ?? 0) + 48;
    const box = sheet.getBoundingClientRect();
    const needed = box.bottom - barTop + 8;
    const room = box.top - headBottom;
    const by = Math.min(needed, room);
    if (by <= 0) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: by, behavior: reduce ? 'auto' : 'smooth' });
  };

  const flipMode = (m) => {
    if (m !== mode) { haptic('selection'); playSound('tick'); }
    setMode(m);
    // Explicitly changing to typing abandons the Photo provenance. A later
    // typed submission receives a fresh idempotency key, never the pending
    // Photo key from an uncertain server acknowledgement.
    if (photoReattachRequired && m === 'type') {
      pendingRef.current = null;
      clearPendingSubmission(question.id);
      setPhotoReattachRequired(false);
    }
    localStorage.setItem('pri-input-mode', m);
    // Leaving Photo: the status line stops speaking for the photo draft. What
    // is in the typed fields is saved as typed work, and said so only once
    // that write has returned.
    if (mode === 'photo' && m !== 'photo') {
      ++photoSaveRevision.current;
      if (m === 'type' && !resolved) stash(answer, working); else setSaveState(null);
    }
    if (m === 'type') setTimeout(() => inputRef.current?.focus(), 60);
    if (m === 'write') setTimeout(() => revealWritingArea(), 60);
    if (m === 'photo' && !photo) setTimeout(() => photoInputRef.current?.click(), 120);
  };

  const insertSym = (s) => {
    const el = inputRef.current;
    const cur = isWorking ? working : answer;
    const st = el?.selectionStart ?? cur.length, en = el?.selectionEnd ?? cur.length;
    const next = cur.slice(0, st) + s + cur.slice(en);
    if (isWorking) editWorking(next); else editAnswer(next);
    if (el) requestAnimationFrame(() => { el.focus(); el.setSelectionRange(st + s.length, st + s.length); });
  };

  // The reading used is recorded with the submission: nothing was confirmed by the student (owner decision, 19 Nov 2026).
  const confirmedRef = useRef(null);
  useEffect(() => { confirmedRef.current = null; setFinalUnreadable(false); }, [inkResult?.text, inkSignature, photoKey, question.id]);

  // Every submit control leads here.
  const originalBuildRef = useRef(false);
  async function submit() {
    if (inFlightRef.current || busy || resolved) return;
    // A question that can never be marked is not sent to be marked.
    if (unmarkable) return;
    // A stale answer left over from another attachment is not evidence that
    // the NEW photo was recognised. Never let Submit race its cloud reading or
    // quietly grade only the readable subset of a multi-page PDF.
    if (!photoEligibleForGrading({ mode, photo, ocrPhase: photoOCR.phase,
      unreadPages: pdfUnread, pdfPageCount, reattachRequired: photoReattachRequired })) return;
    let given, steps, viaInk = false, ink, lines = null;
    if (isMcq) {
      given = mcqSel;
      if (given === null) return;
    } else if (isWorking) {
      if (writeMode) {
        if (!inkResult?.lines?.length || inkStale) return;
        // No line of the working was read well enough to be judged: say so, send nothing, spend nothing.
        if (!floorJudgement.judged.some(Boolean)) { setFinalUnreadable(true); return; }
        given = inkResult.lines.join('\n');
        steps = undefined;
        viaInk = true;
        lines = inkResult.lines.slice();
        ink = { strokes: compactInkStrokes(inkResult.strokes), recognized: inkResult.text, engine: inkResult.engine || null, attested: inkResult.attested || null };
      } else {
        given = working;
        if (!given.trim()) return;
      }
    } else if (writeMode) {
      // Never a transcript or a proposed answer that no longer matches the ink.
      if (!inkResult?.answerLine || inkStale) return;
      // The final answer line could not be read: say so here, send nothing, spend nothing.
      if (!String(inkAnswer).trim()) { setFinalUnreadable(true); return; }
      // The last line as written when it is itself an answer; otherwise the
      // answer shown in the field (the proposal, or what the student typed).
      // Either way the recognised lines go as working, and an answer that is
      // not the receipt's own text is confirmed by the student through
      // /recognition/:receipt/confirm — the same path as a hand-corrected line.
      given = String(inkAnswer).trim();
      // Every line as read, in page order, so the server can name the ones its reading floor leaves out.
      steps = inkResult.lines.length > 1 || inkProposal ? inkResult.lines.join('\n') : undefined;
      viaInk = true;
      lines = inkResult.lines.slice();
      ink = { strokes: compactInkStrokes(inkResult.strokes), recognized: inkResult.text, engine: inkResult.engine || null, attested: inkResult.attested || null };
    } else {
      given = answer;
      // Pri could not read the final answer: say so, send nothing, spend nothing.
      if (String(given).trim() === '') { if (mode === 'photo') setFinalUnreadable(true); return; }
      steps = (workingOpen || mode === 'photo') && working.trim() ? working : undefined;
    }
    // A unit written in a notation the marker does not read ("12 m s⁻¹") is sent in the one it does ("12 m/s"). Nothing else changes.
    if (!isMcq && !isWorking) given = spellUnits(given, publicAnswerShape);
    // The student's own page goes with the answer, to be kept with the mark
    // (standard #08): the pen samples as written, never the reading. Built
    // from the full strokes, before they are compacted for the device's
    // history, and before the pending record is written (nothing awaits
    // between that write and the send). A page too large to keep stays on this device.
    // Hashing takes a moment: a second press meanwhile is the same press.
    if (ink && inkResult) {
      if (originalBuildRef.current) return;
      originalBuildRef.current = true;
      try { ink.original = await buildInkOriginal(inkResult).catch(() => null); } finally { originalBuildRef.current = false; }
    }
    // D17: a photo the student did not allow to be read (declined, or never
    // asked) never leaves the device with the answer — "Type instead" sends
    // the typed answer alone.
    const sentPhoto = photo && readerPermission(user) === READER_PERMISSION.ACCEPTED ? photo : undefined;
    const sourceMode = viaInk ? 'ink' : (mode === 'photo' && sentPhoto ? 'photo' : 'typed');
    // The reading this submission was made from, recorded as NOT confirmed by the student (owner decision 19 Nov 2026).
    if (viaInk || sentPhoto) confirmedRef.current = confirmedRevision({ reading: readingId, signature: writeMode ? inkSignature : null, text: writeMode ? inkResult?.text : photoKey, edited: writeMode ? (inkResult?.lines || []).some(l => l?.corrected === true) : (photoLines?.lines || []).some(l => l.edited) });
    // A final answer the student typed themselves (never read from the page) is theirs even when it equals an unread line.
    const answerTyped = (viaInk && !isWorking && inkAnswerTyped) || (!viaInk && !!sentPhoto && !isWorking && photoAnswerSource === 'student');
    // The same answer through a different input authority is NOT a replay of
    // the same request. Never reuse a Photo idempotency key as a typed grade.
    const contentKey = submissionContentKey(given, steps);
    // An earlier press whose outcome is unknown, for an answer the student has
    // since changed: it may have been marked and spent the first try. It is
    // settled first, under its own key, and its result shown; the changed
    // answer goes with the next press (practiceRecovery: submissionToSettleFirst).
    const earlier = diagnostic ? null : submissionToSettleFirst(question.id, contentKey, sourceMode);
    if (earlier) {
      pendingRef.current = { submissionId: earlier.submissionId, contentKey: submissionContentKey(earlier.answer, earlier.steps), sourceMode: earlier.sourceMode, ms: earlier.ms };
      await deliver({ answer: earlier.answer, ms: earlier.ms, steps: earlier.steps, viaInk: earlier.viaInk, submissionId: earlier.submissionId },
        { lines: earlier.lines, recovering: true, earlierAnswer: isMcq ? '' : earlier.answer, sourceMode: earlier.sourceMode });
      return;
    }
    const replay = pendingRef.current?.contentKey === contentKey && pendingRef.current?.sourceMode === sourceMode;
    const submissionId = replay ? pendingRef.current.submissionId : newSubmissionId();
    // Preserve the original timer alongside the idempotency key: a retry made
    // seconds later cannot become a different server request under one key.
    const ms = replay && Number.isFinite(pendingRef.current.ms)
      ? pendingRef.current.ms : Date.now() - startRef.current;
    pendingRef.current = { submissionId, contentKey, sourceMode, ms };
    // The typed draft goes to disk now too (a keystroke is otherwise written a
    // moment later): relaunch recovery replays a submission only while the
    // kept draft still says what was submitted.
    flushDrafts();
    // On disk before the request leaves: a relaunch replays it under this key.
    // A placement answer is not replayed through practice on relaunch: the
    // placement session itself resumes at this exact question.
    if (!diagnostic && !savePendingSubmission(question.id,
      { submissionId, answer: String(given), steps, viaInk, sourceMode, ms, lines, confirmed: viaInk ? confirmedRef.current : null },
      { label: question.subtopicName })) {
      // Without durable idempotency identity, a response lost after COMMIT
      // cannot be recovered safely. Do not send the answer and then pretend
      // this browser has a crash-safe retry.
      pendingRef.current = null;
      setState({ phase: 'retry', res: {
        invalid: true, technical: true,
        feedback: draftPersistenceWarning(language)
      } });
      return;
    }
    const scribbleStrokes = scribbleRef.current && !scribbleRef.current.isEmpty()
      ? compactInkStrokes(scribbleRef.current.getStrokes())
      : undefined;
    await deliver({ answer: String(given), ms, steps, viaInk, ink, photo: sentPhoto, ...(sentPhoto && photoAttested ? { photoAttested } : {}), ...(answerTyped ? { answerTyped: true } : {}), scribble: scribbleStrokes, submissionId }, { lines, sourceMode, revision: currentRevision });
  }

  /**
   * Send one submission and settle the card on its definitive answer. Used by
   * a tap and by relaunch recovery alike, so both take the same path.
   */
  async function deliver(body, { lines = null, recovering = false, earlierAnswer = null, sourceMode = null, revision = null } = {}) {
    // What this submission was made from. A recovered one (relaunch, or an
    // earlier press settled first) names no revision of this page: its result
    // is shown as a result of that earlier submission, never pinned on the ink.
    const workingLines = Array.isArray(lines) ? lines
      : (typeof body.steps === 'string' && body.steps.trim() ? body.steps.split('\n').map(l => l.trim()).filter(Boolean) : null);
    const submitted = {
      questionId: String(question.id), submissionId: body.submissionId || null,
      answer: String(body.answer ?? ''), lines: workingLines, viaInk: body.viaInk === true,
      sourceMode: sourceMode || (body.viaInk === true ? 'ink' : 'typed'),
      hasWorking: isWorking ? Array.isArray(workingLines) && workingLines.length > 0 : typeof body.steps === 'string' && body.steps.trim() !== '',
      revision
    };
    // A relaunch replay is sent only while the kept work still says what was
    // submitted. Its result is a result of the page on screen exactly when the
    // page, as it stands when the result lands, IS that submission — the same
    // lines and the same answer. Otherwise it stays the earlier attempt's.
    const landOnScreen = () => {
      if (!recovering || earlierAnswer !== null) return;
      const now = screenRef.current;
      if (!now) return;
      const same = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
      const matches = submitted.viaInk
        ? now.write && !now.inkStale && sameLines(submitted.lines, now.lines) && (isWorking || same(now.inkAnswer, submitted.answer))
        : isMcq ? now.choice !== null && same(now.choice, submitted.answer)
          : !now.write && same(isWorking ? now.working : now.answer, submitted.answer) && (isWorking || !body.steps || same(now.working, body.steps));
      if (matches) submitted.revision = now.revision;
    };
    inFlightRef.current = true;
    inkFrozenRef.current = !recovering || inkFrozenRef.current;
    setBusy(true);
    setAttemptViaInk(body.viaInk === true);
    try {
      const r = diagnostic
        // A diagnostic keeps no ink, photo or scribble: only the reading the
        // student submitted is marked, and only its outcome is stored.
        ? await api.post(diagnostic.submitPath, { answer: body.answer, ms: body.ms, steps: body.steps, viaInk: body.viaInk })
        : await api.post(`/practice/${question.id}/submit`, body);
      // After unmount a stale response may still commit on the server, but
      // must not modify another profile's pending state or trigger onResolved.
      if (!mountedRef.current) return;
      if (!diagnostic && recovering && legacyDeviceReplay(r)) {
        // A row an older version of the app marked on this device. That is
        // history (a finished one is in History), not a check of anything on
        // this card, so no verdict, marks or solution are shown from it. An
        // unfinished one stays open: Submit now goes to the server.
        pendingRef.current = null;
        clearPendingSubmission(question.id);
        inkFrozenRef.current = false;
        if (r.resolved === true) onNext?.();
        return;
      }
      // A placement answer is marked by the server too: a resolved result that
      // is not the server's is not a result.
      if (diagnostic && r?.resolved && r.authoritative !== true) throw new Error(gradingReceiptMismatch(language));
      if (!diagnostic && !matchingGradeResponse(r, question.id, body.submissionId)) {
        // Only a matched server receipt is a practice result. Never clear the
        // durable idempotency record on a wrong-question, old-attempt or
        // device-shaped (authoritative: false) response.
        throw new Error(gradingReceiptMismatch(language));
      }
      pendingRef.current = null;
      clearPendingSubmission(question.id);
      const live = true;
      if (r.resolved) {
        clearInkDraft(question.id);
        const bound = { questionId: String(question.id), submissionId: r.submissionId || body.submissionId, attemptId: r.attemptId || null, lines: Array.isArray(lines) ? lines : null, viaInk: body.viaInk === true };
        attemptRef.current = bound;
        if (live) {
          setAttempt(bound);
          setJudged(submitted); setJudgedStale(false);
          setState({ phase: 'resolved', res: earlierAnswer === null ? r : { ...r, earlierAnswer } });
          if (!diagnostic) {
            if (!r.replayed) { celebrate(r); haptic('confirm'); playSound(r.correct === true ? 'correct' : 'lookAgain'); }
            refreshUser(); refreshDue(); refreshRecent?.();
          }
          setSaveState(null);
        }
        // The attempt is recorded whether or not this card is still on screen,
        // so the session still counts it — exactly once, because the pending
        // record that could replay it is already gone.
        onResolved?.(r);
      } else {
        inkFrozenRef.current = false;
        if (live) {
          landOnScreen();
          setJudged(submitted); setJudgedStale(false);
          setState({ phase: 'retry', res: earlierAnswer === null ? r : { ...r, earlierAnswer } });
        }
      }
    } catch (e) {
      if (!mountedRef.current) return;
      // A refusal (4xx) is a definitive answer. Anything else — a fault, a
      // timeout — is not: the pending record stays, so an identical retry or a
      // relaunch reuses the same key and still lands as one attempt.
      // A refusal that proves nothing was marked — no session, an account not
      // yet eligible, a question that could not be bound, a reading that
      // failed, a device that knows it is offline — HOLDS the submission: the
      // answer waits for the student to press Submit again, and a later visit
      // to this question must not send it for them and spend a try.
      // (A placement answer keeps no pending record: its session resumes.)
      const fate = diagnostic
        ? (definitiveSubmissionRefusal(e) ? 'cleared' : 'in-flight')
        : settleFailedSubmission(question.id, e, { definitive: definitiveSubmissionRefusal(e), meta: { label: question.subtopicName } });
      if (fate === 'cleared') pendingRef.current = null;
      inkFrozenRef.current = false;
      // The page was read too long ago for the server to still hold that read.
      // Nothing was marked, no try was used and nothing was paid for: the
      // transcript is marked as needing "Read again", and everything is kept.
      if (!recovering && (e?.readerFailure?.code === 'RECOGNITION_READ_EXPIRED' || e?.code === 'RECOGNITION_READ_EXPIRED')) {
        forgetCloudReads();
        if (body.viaInk === true) { setInkReadExpired(true); setInkExpiredCount(n => n + 1); } else setPhotoReadExpired(true);
        setState({ phase: 'answering' });
        return;
      }
      if (recovering && e?.status === 409 && e?.code !== 'QUESTION_DISCARDED') {
        // Answered elsewhere under another submission: nothing here to recover.
        if (mountedRef.current) onNext?.();
        return;
      }
      // Not a marking outcome: the submission itself did not go through. The
      // work is still on screen and still in its draft. A 409 is different:
      // the question was already finished (another tab, a skipped question),
      // and asking the student to submit again would be untrue.
      // A refused check (no account, no connection, account not eligible, or
      // a question the server would not issue) marked nothing and spent
      // nothing; the card names the reason and offers the way through it.
      // The reading that comes before marking was refused for a reason of the
      // reader's own (the service's reading limit, this account's allowance,
      // a reader that did not answer): said as that, never as "reconnect",
      // and never as a verdict. Nothing was marked and no try was used.
      // The server could not read the final answer line (its reading floor): nothing was recorded, no try was spent, the
      // page and the reading are kept. The student rewrites that line or types the answer.
      if (e?.code === 'FINAL_ANSWER_UNREADABLE') {
        pendingRef.current = null;
        clearPendingSubmission(question.id);
        setFinalUnreadable(true);
        setState({ phase: 'answering' });
        return;
      }
      const readerRefusal = readerRefusalAtSubmit(e);
      if (readerRefusal) {
        noteReaderRefusal(readerRefusal);
        setState({ phase: 'retry', res: { feedback: '', invalid: true, technical: true, via: 'submit',
          readerBlock: readerBlock(user, { outcome: { error: readerRefusal } }), viaInk: body.viaInk === true } });
        return;
      }
      refuseCheck(e, 'submit');
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
      const deferred = deferredInkRef.current;
      deferredInkRef.current = null;
      if (deferred && mountedRef.current && deferred.questionId === questionIdRef.current) onInkStrokesRef.current?.(deferred.strokes);
    }
  }

  /** The submit, reveal or walkthrough did not go through; say why, mark nothing. */
  function refuseCheck(e, via) {
    if (!mountedRef.current) return;
    setState(refusedCheckState(e, via, { diagnostic: !!diagnostic }));
  }

  // ── Relaunch recovery ──────────────────────────────────────────────────────
  // A submission still marked in flight when this question mounts was cut off
  // by the app going away. It is replayed under its own key: the backend hands
  // back the verdict it already recorded, or marks it now if the first delivery
  // never landed. One attempt either way, and the student sees which.
  useEffect(() => {
    if (diagnostic) return;
    const pending = readPendingSubmission(question.id);
    if (!pending) return;
    pendingRef.current = { submissionId: pending.submissionId, contentKey: submissionContentKey(pending.answer, pending.steps), sourceMode: pending.sourceMode, ms: pending.ms };
    // Only a submission the student pressed Submit on, whose outcome is
    // unknown and which is still what is on screen, is sent again here. A
    // held one (never sent), one edited since, a Photo and a record of unknown
    // provenance put the work back and wait for the student's own Submit.
    const plan = recoveryPlan(pending, { typedDraft: readDraft('question', question.id), workingIsAnswer: question.answerType === 'working' });
    if (plan.action !== 'replay') {
      if (plan.mode) setMode(plan.mode);
      if (plan.fill) { setAnswer(pending.answer); setWorking(pending.steps || ''); }
      // The image is never written to a plaintext draft: ask for it again.
      if (plan.reattach) setPhotoReattachRequired(true);
      return;
    }
    if (!pending.viaInk) { replayingRef.current = true; setReplaying(true); }
    (pending.viaInk ? Promise.resolve().then(() => readInkDraft(question.id)).catch(() => null) : Promise.resolve(null)).then(kept => {
      return deliver({
        answer: pending.answer, ms: pending.ms, steps: pending.steps, viaInk: pending.viaInk,
        ink: kept ? { strokes: compactInkStrokes(kept), recognized: (pending.lines || []).join('\n') || null, engine: null } : undefined,
        submissionId: pending.submissionId
      }, { lines: pending.lines, recovering: true, sourceMode: pending.sourceMode });
    }).catch(() => { }).finally(() => { replayingRef.current = false; if (mountedRef.current) setReplaying(false); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** The ink surface reports here. Frozen while marking and after the verdict. */
  // A handwriting read that has just finished (not one restored on mount).
  const prevReaderKind = useRef(inkReaderState.kind);
  useEffect(() => {
    if (prevReaderKind.current === INK_READER_STATE.READING && inkReaderState.kind === INK_READER_STATE.READ_SUCCESS) playSound('read');
    prevReaderKind.current = inkReaderState.kind;
  }, [inkReaderState.kind]);

  const onInkRecognized = useCallback((r) => {
    if (inkFrozenRef.current) return;
    setInkResult(r);
    // A reading of the page as it stands (the student read it again) is current.
    if (r?.stale !== true) setInkReadExpired(false);
    // Recovery: the page restored after a relaunch is read once, for display
    // beside the verdict, and then frozen like any submitted reading.
    if ((inFlightRef.current && !replayingRef.current) || attemptRef.current) inkFrozenRef.current = true;
  }, []);

  // Ink that waited for the reader (offline, signed out, reader down) is READ
  // as soon as the reader is there, and shown. It is not sent to be marked:
  // the student was told it would be read, checks the reading, and presses
  // Submit. Nothing spends a try without that press.

  // The next rung of the ladder, served and charged by the server. The last
  // rung is the whole solution: it ends the question as a reveal, so it takes
  // a second deliberate press, exactly like Show solution.
  async function getHint() {
    if (!nextRung || resolved || busy || inFlightRef.current) return;
    if (nextRung === 'solution') {
      if (!solutionRungArmed) { setSolutionRungArmed(true); return; }
      setSolutionRungArmed(false);
      inFlightRef.current = true;
      const wasFrozen = inkFrozenRef.current;
      inkFrozenRef.current = true;
      setBusy(true);
      try {
        const r = await api.post(`/practice/${question.id}/hint`, { rung: 'solution', ms: Date.now() - startRef.current });
        if (!mountedRef.current) return;
        if (!serverRevealReceipt(r)) throw new Error(gradingReceiptMismatch(language));
        setHintLevel(HINT_RUNGS.length);
        settleReveal(r);
      } catch (e) {
        inkFrozenRef.current = wasFrozen;
        refuseCheck(e, 'reveal');
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
      return;
    }
    try {
      const r = await api.post(`/practice/${question.id}/hint`, { rung: nextRung });
      if (!mountedRef.current) return;
      // A rung the server emptied (it would have stated the answer) is shown as passed over, with nothing to read and nothing charged.
      if (r.charged === false) { setHintLevel(l => Math.max(l, HINT_RUNGS.indexOf(r.rung || nextRung) + 1)); return; }
      setHints(h => (h.some(x => x.rung === r.rung) ? h : [...h, { rung: r.rung || nextRung, text: r.hint || null }]));
      setHintLevel(l => Math.max(l, Number(r.level) || 0));
    } catch (e) { refuseCheck(e, 'hint'); }
  }

  // H opens the next rung, when focus is not in a field.
  const getHintRef = useRef(getHint);
  getHintRef.current = getHint;
  useEffect(() => {
    if (!ladderOffered) return undefined;
    const onKey = e => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'h' && e.key !== 'H')) return;
      const el = e.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      e.preventDefault();
      getHintRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ladderOffered, question.id]);
  useEffect(() => {
    if (!solutionRungArmed) return undefined;
    const disarm = setTimeout(() => setSolutionRungArmed(false), 5000);
    return () => clearTimeout(disarm);
  }, [solutionRungArmed]);

  // Showing the solution ends the attempt with no marks, so it takes two
  // deliberate presses: a slip of the Pencil beside Submit cannot do it.
  const [revealArmed, setRevealArmed] = useState(false);
  useEffect(() => {
    if (!revealArmed) return;
    const disarm = setTimeout(() => setRevealArmed(false), 5000);
    return () => clearTimeout(disarm);
  }, [revealArmed]);

  // ── A question that cannot be marked ───────────────────────────────────────
  // Opened with no connection (a draft), by an earlier version, or prepared
  // too long ago. Asking for one that can be marked never costs the work on
  // this one by itself: with something typed, written or attached it takes a
  // second, deliberate press, and the question is replaced only when a
  // markable one has actually arrived.
  const [replaceArmed, setReplaceArmed] = useState(false);
  const [replaceNote, setReplaceNote] = useState(false);
  useEffect(() => { setReplaceArmed(false); setReplaceNote(false); }, [question.id]);
  const hasWork = !!(String(answer).trim() || String(working).trim() || inkHasStrokes || photo || mcqSel !== null);
  async function replaceQuestion() {
    if (inFlightRef.current || busy || resolved) return;
    if (hasWork && !replaceArmed) { setReplaceNote(false); setReplaceArmed(true); return; }
    setReplaceArmed(false);
    if (!onReplace) { onNext?.(); return; }
    inFlightRef.current = true;
    setBusy(true);
    try {
      const outcome = await onReplace();
      if (mountedRef.current && outcome !== 'replaced') setReplaceNote(true);
    } catch {
      if (mountedRef.current) setReplaceNote(true);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function dontKnow() {
    if (inFlightRef.current || busy || resolved || !diagnostic) return;
    inFlightRef.current = true;
    setBusy(true);
    try {
      const r = await api.post(diagnostic.submitPath, { skip: true, ms: Date.now() - startRef.current });
      if (!mountedRef.current) return;
      // Skipping shows the solution, which is the server's to show.
      if (r?.authoritative !== true || r.resolved !== true) throw new Error(gradingReceiptMismatch(language));
      setJudged(null); setJudgedStale(false);
      setState({ phase: 'resolved', res: r });
      onResolved?.(r);
    } catch (e) {
      // A refused skip is a refused check like any other: it names its reason
      // and offers the sign-in or the retry, and nothing was recorded.
      refuseCheck(e, 'skip');
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  /**
   * The server's committed reveal settles the question: no marks, the solution
   * shown. Show solution and the tutor's level-3 walkthrough both end here.
   */
  function settleReveal(r) {
    // Revealing settles the question, so nothing kept for it may replay.
    pendingRef.current = null;
    clearPendingSubmission(question.id);
    clearInkDraft(question.id);
    inkFrozenRef.current = true;
    attemptRef.current = { questionId: String(question.id), attemptId: r.attemptId, submissionId: null, lines: null, revealed: true };
    if (mountedRef.current) {
      // A reveal is not a marked submission: nothing of an earlier try is shown as its result.
      setJudged(null); setJudgedStale(false);
      setAttempt(attemptRef.current);
      setState({ phase: 'resolved', res: r });
      celebrate(r); refreshUser(); refreshDue(); refreshRecent?.();
      setSaveState(null);
    }
    onResolved?.(r);
  }

  // `confirmed` is true only for a retry of a reveal the student already
  // confirmed with two presses; a click passes its event, which is not that.
  async function reveal(confirmed = false) {
    // A worked-solution question is never revealed as a miss: its Retry asks for the solution again (showWorked).
    if (worked) { await showWorked(); return; }
    if (inFlightRef.current || busy || resolved) return;
    if (confirmed !== true && !revealArmed) { setRevealArmed(true); return; }
    setRevealArmed(false);
    inFlightRef.current = true;
    const wasFrozen = inkFrozenRef.current;
    inkFrozenRef.current = true;
    setBusy(true);
    try {
      const r = await api.post(`/practice/${question.id}/reveal`, { ms: Date.now() - startRef.current });
      // A late reveal may commit on the original server question, but must not
      // clear the current profile's draft or navigate away from another card.
      if (!mountedRef.current) return;
      // The solution is the server's to show: only its own committed reveal
      // receipt opens it. A device-shaped result is not one.
      if (!serverRevealReceipt(r)) throw new Error(gradingReceiptMismatch(language));
      settleReveal(r);
    } catch (e) {
      // Nothing was revealed and nothing was spent. The working is untouched.
      inkFrozenRef.current = wasFrozen;
      refuseCheck(e, 'reveal');
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  // A worked-solution question: ask the server for his solution. Nothing is submitted and nothing is marked; the working the student wrote is sent only
  // so the server can tick the lines that hold (when it may), and nothing of it is kept as an answer.
  async function showWorked() {
    if (inFlightRef.current || busy || workedRes) return;
    inFlightRef.current = true;
    const wasFrozen = inkFrozenRef.current;
    inkFrozenRef.current = true;
    setBusy(true);
    try {
      const lines = (writeMode ? (inkResult?.lines || []).map(l => String(typeof l === 'string' ? l : l?.text ?? '')) : mode === 'photo' ? (photoLines?.lines || []).filter(l => !l.excluded).map(l => String(l.text ?? '')) : working.split('\n'))
        .map(l => l.trim()).filter(Boolean).slice(0, 40).map(l => l.slice(0, 400));
      const r = await api.post(`/practice/${question.id}/solution`, lines.length ? { lines } : {});
      if (!mountedRef.current) return;
      // Only the server's own receipt for this question opens it, and it must say it is a worked solution (never a verdict).
      if (r?.authoritative !== true || r.worked !== true || r.resolved !== true || 'correct' in r || 'marksEarned' in r) throw new Error(gradingReceiptMismatch(language));
      pendingRef.current = null;
      clearPendingSubmission(question.id);
      clearInkDraft(question.id);
      setWorkedLines(lines);
      setWorkedRes(r);
      setState({ phase: 'answering' });   // a refusal that was on screen is over
      refreshRecent?.();
    } catch (e) {
      // Nothing was shown and nothing was spent. The working is untouched.
      inkFrozenRef.current = wasFrozen;
      refuseCheck(e, 'reveal');
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function toggleBookmark() {
    try {
      const r = await api.post(`/history/${question.id}/bookmark`, {});
      setBookmarked(r.bookmarked);
      toast(r.bookmarked ? t('verdict.savedToFavorites') : t('verdict.removedFromFavorites'), 2200);
    } catch { toast(t('verdict.favoriteNeedsAnswer'), 3200); }
  }

  const verdictGood = resolved && res.correct;
  const activeReport = state.res?.stepReport;
  // ── Whose result this is ──────────────────────────────────────────────────
  // A graded "not yet" (a wrong first try, or an entry the engine could not
  // read) is a result of the judged revision. It is shown as a result of what
  // is on the page only while the page is still that revision.
  const gradedRetry = state.phase === 'retry' && !state.res?.technical && !state.res?.conflict;
  const revisionMoved = gradedRetry && !!judged && judged.revision !== currentRevision;
  useEffect(() => { if (revisionMoved) setJudgedStale(true); }, [revisionMoved]);
  const judgedLive = !gradedRetry || annotationsLive({ judged, currentKey: currentRevision, latched: judgedStale || !judged });
  // The previous attempt's result, said as that and as nothing more. (A typed
  // entry the engine could not read keeps its own guidance, which already
  // lasts only while that same text is in the field.)
  const previousAttempt = gradedRetry && !judgedLive && !(state.res?.invalid && judged?.sourceMode === 'typed');
  // Teacher-style pin: per-line marks on the student's own ink — only what the
  // server established about the lines that were submitted (attemptEvidence.js).
  // A line is ✓ or ✗ from the server's step report of exactly those lines; the
  // last line carries the verdict on the answer only when the answer that was
  // submitted IS that line. A right final answer says nothing about the lines
  // above it, and a reading the student did not submit is never marked.
  const verdictOutcome = !writeMode ? null
    : gradedRetry && !state.res?.invalid ? 'retry-wrong'
      : resolved && !res?.revealed && !res?.invalid ? (res?.correct ? 'resolved-correct' : 'resolved-wrong') : null;
  const localLineVerdicts = useMemo(() => {
    const base = inkLineVerdicts({
      outcome: verdictOutcome, res: state.res, submitted: judged, shownLines: inkResult?.lines || [],
      live: judgedLive && inkResult?.stale !== true, answeredByWorking: isWorking
    });
    if (!base) return null;
    return base.map(v => (v.noteKind ? {
      status: v.status,
      note: v.noteKind === 'conclude' && res?.solution?.answerText
        ? `this line should conclude ${String(res.solution.answerText)}`
        : 'this line doesn’t reach the right answer. Rework it'
    } : v));
  }, [verdictOutcome, state.res, judged, inkResult, judgedLive, isWorking, res]);

  // ── A second read of the working ───────────────────────────────────────────
  // Asked for only when the answer is wrong and the on-device checker could not
  // say which line broke. That is the case where the app would otherwise have
  // nothing to offer but "try again", which a student staring at six lines of
  // their own algebra does not need to hear.
  //
  // It is feedback, not marking. The mark above has already been decided by the
  // deterministic engine and does not move when this arrives.
  const [cloudCheckFor, setCloudCheckFor] = useState(null);   // { submissionId, result }
  const [cloudPending, setCloudPending] = useState(false);
  const cloudCheckRef = useRef(null);
  const cloudCheckAbortRef = useRef(null);
  useEffect(() => { setCloudCheckFor(null); setCloudPending(false); }, [question?.id]);
  // The request belongs to the attempt, not to the render that sent it, so it
  // is cancelled only when the card goes away.
  useEffect(() => () => { cloudCheckAbortRef.current?.abort?.(); }, []);
  useEffect(() => {
    if (!writeMode || !resolved) return;
    // The lines checked are the lines that were submitted and marked — not
    // whatever the ink surface reads now.
    const bound = attempt;
    const lines = bound?.lines || [];
    if (!bound?.submissionId || !lines.length) return;
    if (!shouldCheckWorking({
      correct: res?.correct, invalid: res?.invalid, revealed: res?.revealed,
      lines, localReport: activeReport
    })) return;

    const key = `${question?.id}:${bound.submissionId}`;
    if (cloudCheckRef.current === key) return;              // already asked for this attempt
    cloudCheckRef.current = key;

    // No per-render cleanup here. Resolving refreshes the user, which re-runs
    // this effect; a cleanup that aborted the request on that re-run, followed
    // by the "already asked" guard above, meant the answer was thrown away and
    // never asked for again — the working note almost never appeared.
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    cloudCheckAbortRef.current = controller;
    checkWorkingWithCloud(lines, {
      user,
      prompt: question?.prompt || '',
      signal: controller?.signal
    }).then(result => {
      // Dropped unless the card is still up and still showing this attempt.
      if (!mountedRef.current || controller?.signal?.aborted) return;
      if (!result || result.error) return;
      if (attemptRef.current?.submissionId !== bound.submissionId) return;
      setCloudCheckFor({ submissionId: bound.submissionId, result });
    }).catch(() => { })
      // The status line says "Looking at your method" only while this request
      // is genuinely in flight for the attempt on screen.
      .finally(() => { if (mountedRef.current && attemptRef.current?.submissionId === bound.submissionId) setCloudPending(false); });
    setCloudPending(cloudReadingEnabled(user));
  }, [writeMode, resolved, res?.correct, res?.invalid, res?.revealed, attempt, activeReport, user, question?.id, question?.prompt]);

  const cloudCheck = cloudCheckFor && attempt?.submissionId && cloudCheckFor.submissionId === attempt.submissionId
    ? cloudCheckFor.result : null;

  // ── The live step coach (F1) ────────────────────────────────────────────────
  // While the attempt is open, each FINISHED line the reader has read is
  // checked by the server against the worked steps: a tick with the step it
  // reached, "doesn't follow from the line above" on the first break under a
  // verified line, or nothing. A final-answer line gets only "Press Check".
  // No value and no mark: Check alone marks. On only where the server says so
  // (its switch and the account's Premium), so this asks the backend once.
  // Its state and requests live in tutor/StepCoachLive.jsx, a lazy chunk;
  // a tutor-off production build folds all of this away.
  const [coachOn, setCoachOn] = useState(false);
  const [liveCoach, setLiveCoach] = useState(null);   // { verdicts, final }
  useEffect(() => {
    if (TUTOR_BUILT_OUT || !writeMode) return undefined;
    let live = true;
    api.get('/tutor/step-coach').then(r => { if (live) setCoachOn(r?.on === true); }).catch(() => { });
    return () => { live = false; };
  }, [writeMode]);
  useEffect(() => { setLiveCoach(null); }, [question?.id]);
  const coaching = !TUTOR_BUILT_OUT && coachOn && writeMode && !resolved;
  const liveLineVerdicts = coaching ? liveCoach?.verdicts || null : null;
  const liveCoachFinal = coaching && !!liveCoach?.final;

  const lineVerdicts = useMemo(() => {
    // The live coach speaks only while nothing has been submitted for marking.
    if (!localLineVerdicts && !resolved && liveLineVerdicts) return liveLineVerdicts;
    // The second read was of the submitted lines: it is drawn only on them.
    const ofShown = resolved && sameLines(judged?.lines, inkResult?.lines) && inkResult?.stale !== true;
    const merged = mergeVerdicts(localLineVerdicts, ofShown ? cloudCheck : null, { lineCount: inkResult?.lines?.length || 0 });
    if (!merged) return null;
    // A tick is the engine's. The second read is a model's opinion: where it
    // says the working breaks is shown, hedged, as before; where it finds
    // nothing wrong it earns no tick on the page.
    const out = merged.map(v => (!v || (v.status === 'ok' && v.source === CLOUD_WORKING_ENGINE) ? { status: 'unknown' } : v));
    return out.some(v => v.status !== 'unknown' && v.status !== 'note') ? out : null;
  }, [localLineVerdicts, cloudCheck, inkResult, judged, resolved, liveLineVerdicts]);
  // What the server established about the working that was submitted, for a
  // reading-based submission (handwriting or a photo), where the lines came
  // from a reader and may not be what the student wrote.
  const workEvidence = useMemo(
    () => (resolved && judged && judged.sourceMode !== 'typed' ? workingEvidence({ res, submitted: judged }) : null),
    [resolved, res, judged]
  );
  const workEvidenceCopy = workingEvidenceCopy(workEvidence, { correct: res?.correct === true });
  const cloudWorkingNote = useMemo(() => workingNote(cloudCheck), [cloudCheck]);

  // The misconception the cloud check proposed, as the deterministic engine
  // judged it: 'confirmed' (recorded in learner state) or 'possible' (shown,
  // hedged, never recorded). The backend decides; this only displays. The
  // proposal names the submission it came from, and the backend ignores one
  // that is not the submission of record.
  const [cloudMisconception, setCloudMisconception] = useState(null);
  useEffect(() => { setCloudMisconception(null); }, [question?.id]);
  useEffect(() => {
    const sid = cloudCheckFor?.submissionId;
    if (!cloudCheck || !sid || attemptRef.current?.submissionId !== sid || !question?.id) return;
    const proposal = misconceptionProposal(cloudCheck, attemptRef.current?.lines || []);
    if (!proposal) return;
    let live = true;
    api.post(`/practice/${question.id}/misconception`, { ...proposal.body, submissionId: sid })
      .then(r => {
        const named = r?.status ? misconceptionById(r.id) : null;
        if (live && named && attemptRef.current?.submissionId === sid) {
          setCloudMisconception({ status: r.status, named, line: proposal.displayLine });
        }
      })
      .catch(() => { });
    return () => { live = false; };
  }, [cloudCheck, cloudCheckFor, question?.id]);

  // ── The board's own arithmetic ─────────────────────────────────────────────
  // CBSE marks per step: formula, substitution, final answer with units. A
  // student whose method is sound and whose arithmetic slipped keeps most of
  // the marks, and a student who wrote only the answer forfeits the rest. Every
  // Indian student is told this and almost none get to practise it, because the
  // teacher who would read their working has twenty-six other children.
  const boardAward = useMemo(() => {
    // A server-attested result owns the marking decision, including method
    // credit. Never overlay it with a competing device-generated award.
    if (!resolved || res?.invalid || res?.revealed || res?.authoritative === true) return null;
    const lines = writeMode ? (inkResult?.lines || []) : String(working || '').split(/\n+/);
    const shown = lines.map(l => String(l || '').trim()).filter(Boolean);
    try {
      return awardStepMarks({
        question: { ...question, marks: totalMarks, steps: res?.solution?.steps || question.steps },
        workingLines: shown,
        stepReport: activeReport,
        answerText: writeMode ? (inkAnswer || '') : String(answer || ''),
        correct: !!res?.correct
      });
    } catch { return null; }
  }, [resolved, res, writeMode, inkResult, working, answer, question, totalMarks, activeReport]);

  // Teacher comments panel — one card per marked step, like a margin column.
  const inkComments = useMemo(() => {
    if (!writeMode || !lineVerdicts || !inkResult?.lines?.length) return null;
    const cards = [];
    lineVerdicts.forEach((v, i) => {
      const text = inkResult.lines[i];
      if (!text) return;
      if (v.status === 'ok') {
        cards.push({
          kind: 'good', line: i + 1,
          text: v.note || (i === 0 ? t('verdict.lineValidStart') : t('verdict.lineChecksOut')), engine: !!v.note
        });
      } else if (v.status === 'break' || v.status === 'wrong') {
        cards.push({ kind: 'bad', line: i + 1, text: v.note || t('verdict.lineBreaks'), engine: !!v.note });
      }
    });
    return cards.length ? cards : null;
  }, [writeMode, lineVerdicts, inkResult, t]);
  // Handwriting or a photo is marked on one press, as soon as there is ink or a photo (owner decision, 19 Nov 2026): the
  // reading happens silently, and a press made before it has finished waits for it under "Marking...".
  const hasPageToMark = writeMode ? inkHasStrokes : mode === 'photo' ? (!!photo || heldPdf) : false;
  const canSubmit = isMcq ? mcqSel !== null
    : isWorking ? (writeMode ? inkHasStrokes : mode === 'photo' ? hasPageToMark : !!working.trim())
      : (writeMode || mode === 'photo') ? hasPageToMark : !!answer.trim();
  // Reader refused by authentication is not a handwriting error or a
  // server-issued grading receipt. Keep original ink and its verified local
  // save state separate; never unlock Submit with a guessed transcript.
  const inkAccountBlocked = blockedInkRecovery({ readerState: inkReaderState, mode, inkHasStrokes, resolved });
  const inkSignInReady = canOpenInkSignIn({ readerState: inkReaderState, mode, inkHasStrokes, resolved, saveState });
  const inkRecoveryCopy = inkRecoveryWords(language);
  // The device holds an account link and the server still answered "sign in":
  // the session has ended. That is said as "sign in again", never as a reader
  // that is not answering and never as "you need an account".
  const sessionEnded = user?.cloudLinked === true;

  // Client checkboxes are a reflection exercise, never grading authority.
  // When the server supplies an explicit awarded-mark count, use it only if
  // bounded by the question's total. Partial method feedback by itself does
  // not certify that marks were committed to the student's account.
  const serverAuthoritative = res?.authoritative === true;
  // Correctness and diagnostic partial feedback are not numerical awards.
  const committedGrade = resolved ? attestedGrade(res, question.id, attempt) : null;
  // Marks are shown only from a matched server receipt. A placement answer is
  // marked by the server as right or wrong and its reply states no marks, so
  // its verdict is shown without a marks figure rather than with a claim that
  // marks are missing.
  const shownGrade = committedGrade;
  // The annotated panel reads only what the marked attempt already holds: the
  // step report, the lines that were checked, the receipt and the released
  // solution. It never marks: the receipt's marks are passed through as-is.
  // "Marked again · attempt n": the distinct server submissions this card has
  // seen marked, for this question only.
  const markedSubmissions = useRef({ id: null, seen: new Set() });
  if (markedSubmissions.current.id !== question?.id) markedSubmissions.current = { id: question?.id, seen: new Set() };
  const markedId = (resolved ? res?.submissionId : state.res?.submissionId);
  if (typeof markedId === 'string' && markedId && (resolved || gradedRetry)) markedSubmissions.current.seen.add(markedId);
  const markedCount = markedSubmissions.current.seen.size;
  // The AI line check's follow-up (server/platform/aiLineCheck): the marked page is shown FIRST; when the reply says feedback may follow, it is asked for here,
  // after the page is on screen, and folded in when it arrives. A refusal or a failure removes the "being written" line and leaves the page as it was.
  const [aiFb, setAiFb] = useState({ id: null, status: 'idle', stepReport: null });
  const aiFbId = resolved && res?.aiFeedbackPending === true && typeof res.submissionId === 'string' ? `${question?.id}:${res.submissionId}` : null;
  useEffect(() => {
    if (!aiFbId) { setAiFb(prev => (prev.status === 'idle' ? prev : { id: null, status: 'idle', stepReport: null })); return undefined; }
    let live = true;
    setAiFb({ id: aiFbId, status: 'loading', stepReport: null });
    api.post(`/practice/${encodeURIComponent(question.id)}/feedback`, {})
      .then(r => { if (live) setAiFb(r?.status === 'ready' && r.stepReport ? { id: aiFbId, status: 'ready', stepReport: r.stepReport } : { id: aiFbId, status: 'none', stepReport: null }); })
      .catch(() => { if (live) setAiFb({ id: aiFbId, status: 'none', stepReport: null }); });
    return () => { live = false; };
  }, [aiFbId]);   // eslint-disable-line react-hooks/exhaustive-deps
  const aiLoading = !!aiFbId && aiFb.id === aiFbId && aiFb.status === 'loading';
  const aiReport = aiFbId && aiFb.id === aiFbId && aiFb.status === 'ready' ? aiFb.stepReport : null;
  const awInput = useMemo(() => {
    if (!resolved || previousAttempt || !res || res.revealed || res.invalid || !Array.isArray(res.stepReport?.lines) || res.stepReport.lines.length < 2) return null;
    const lines = writeMode ? (judged?.lines || inkResult?.lines || []) : String(working || '').split('\n').filter(Boolean);
    // The lines the server's reading floor left out come back as "couldn't read" and were never checked: put them back in
    // page order (their text is the reading's, for the on-demand view) so the marked page shows them as not checked.
    const excluded = Array.isArray(res.reading?.excludedLines) ? res.reading.excludedLines.filter(Number.isInteger) : [];
    // the AI follow-up, when it has arrived, is the engine's own report with AI lines folded in (same lines, same verdicts)
    const baseReport = aiReport && Array.isArray(aiReport.lines) && aiReport.lines.length === res.stepReport.lines.length ? aiReport : res.stepReport;
    let stepReport = baseReport, readStates = null;
    if (excluded.length) {
      const total = baseReport.lines.length + excluded.length;
      let k = 0;
      stepReport = { ...baseReport, lines: Array.from({ length: total }, (_, i) => (excluded.includes(i)
        ? { text: String(typeof lines[i] === 'string' ? lines[i] : lines[i]?.text ?? ''), status: 'unread', state: 'unread', unreadable: true }
        : baseReport.lines[k++])) };
      readStates = stepReport.lines.map((_, i) => (excluded.includes(i) ? 'cant' : 'read'));
    }
    return {
      lines, stepReport, ...(readStates ? { readStates } : {}), solution: res.solution || null, source: writeMode ? 'handwriting' : 'typed', page: (writeMode || mode === 'photo') && walkthroughFixes(),
      receipt: shownGrade ? { awarded: shownGrade.awarded, possible: shownGrade.possible, id: typeof res.submissionId === 'string' ? res.submissionId : null } : null,
      attempt: markedCount
    };
  }, [resolved, previousAttempt, res, writeMode, mode, judged, inkResult, working, shownGrade, markedCount, aiReport]);
  const [awModel, setAwModel] = useState(null);
  useEffect(() => { if (!awInput) setAwModel(null); }, [awInput]);
  // The marked page: the student's own page with each judged line outlined and one comment per
  // line beside it. Only for a marked result with a step report of at least two lines; any other
  // result keeps the views it had.
  const markedOn = !!awInput && resolved && !res?.revealed && !res?.invalid;
  const photoPageOn = markedOn && mode === 'photo' && !!photo && !!photoLines?.lines?.length;
  const inkPageOn = markedOn && writeMode;
  const photoPageLines = photoPageOn ? photoLines.lines.filter(l => !l.excluded && String(l.text).trim()) : null;
  // How Pri read each line, for the on-demand view on the marked page (never shown before marking), and the
  // correction that marks the page again: the same question issued again (Redo) with the corrected page carried in.
  const pageReading = markedOn ? { lines: (writeMode ? (judged?.lines || inkResult?.lines || []) : includedLines(photoLines || { lines: [] })).map(l => (typeof l === 'string' ? l : String(l?.text ?? ''))) } : null;
  // A photographed line keeps the reader's own TeX (when it passed the safe-TeX gate) beside its text, so the marked page can set the
  // line as it was written. Display only; the lines themselves, and what is marked, are unchanged.
  if (pageReading && !writeMode) { const tex = includedLatex(photoLines || { lines: [] }); pageReading.lines = pageReading.lines.map((text, i) => (tex[i] ? { text, latex: tex[i] } : text)); }
  const correctReadLine = (i, text) => {
    if (!onRedo || busy || !markedOn) return;
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (writeMode) {
      const kept = inkResult?.kept;
      const strokes = latestInk.current || [];
      if (!kept?.reading || !strokes.length) return;
      const corrected = applyLineCorrection(kept.reading, i, clean);
      if (corrected === kept.reading) return;
      onRedo(newId => carryPageIntoQuestion(newId, { ink: { strokes, reading: { signature: kept.signature, reading: corrected } }, label: question.subtopicName }));
    } else if (mode === 'photo' && photoLines?.lines) {
      const at = photoLines.lines.map((_, j) => j).filter(j => !photoLines.lines[j].excluded && String(photoLines.lines[j].text).trim())[i];
      if (at === undefined) return;
      const next = editLine(photoLines, at, clean);
      const proposal = proposeFrom(next);
      onRedo(newId => carryPageIntoQuestion(newId, { label: question.subtopicName, photo: { state: photoDraftPayload({
        photo, transcript: next, answer: proposal.status === 'proposed' ? proposal.answer : '', answerSource: proposal.status === 'proposed' ? 'proposed' : null,
        engine: photoOCR.engine, confidence: photoOCR.confidence, attested: photoAttested }) } }));
    }
  };
  // The selected-line panel on the marked page is the explanation of a cross: no second "What went wrong" panel repeats it.
  const crossShown = markedOn && !!awInput?.stepReport?.lines?.some(l => l?.status === 'break' || l?.state === 'wrong');
  const instrumentScore = INSTRUMENT && !!shownGrade && Number.isFinite(Number(shownGrade.awarded))
    && Number(shownGrade.possible) > 0 && Number(shownGrade.awarded) >= 0 && Number(shownGrade.awarded) <= Number(shownGrade.possible);

  const firstBad = inkComments?.find(c => c.kind === 'bad') || null;
  // One message after a wrong answer with a marked line: that line is where it went wrong. The server's
  // "checked when this question is finished" note would contradict it, so it is not shown beside it.
  const markedLineFix = !!(state.res?.stepReport?.lines?.some(l => l.status === 'break') || firstBad);
  // The verdict lands in the middle of a long page. Spoken as one sentence, a
  // screen reader hears whether the answer was right without hunting for it.
  const verdictSpeech = useMemo(() => {
    if (state.phase === 'retry') {
      const refused = checkRefusalCopy(state.res?.refusal);
      if (refused) return `${t(refused.contextKey)} ${t(refused.hintKey)}`;
      // The page has moved on: nothing is announced as a verdict on it.
      if (previousAttempt) return `${t(state.res?.invalid ? 'verdict.previousAttemptUnread' : 'verdict.previousAttemptWrong')} ${t('verdict.newWorkNotChecked')}`;
      return state.res?.invalid
        ? t('verdict.speechUnreadable', { feedback: state.res.feedback || '' })
        : t('verdict.speechRetry', { feedback: (markedLineFix && /checked when this question is finished/.test(String(state.res?.feedback || ''))) ? '' : (state.res?.feedback || t('verdict.oneMoreGo')) });
    }
    if (!resolved) return '';
    const marks = shownGrade
      ? t('verdict.speechMarks', { count: shownGrade.possible,
          earned: shownGrade.awarded, total: shownGrade.possible }) : '';
    if (res.revealed) return marks ? t('verdict.speechRevealed', { marks }) : t('verdict.revealed');
    if (verdictGood) return marks ? t('verdict.speechCorrect', { marks }) : t('verdict.correct');
    return (marks ? t('verdict.speechIncorrect', { marks }) : t('verdict.notThisTime'))
      + (res.solution?.answerText ? t('verdict.speechExpected', { answer: res.solution.answerText }) : '');
  }, [state.phase, state.res, resolved, res, verdictGood, shownGrade?.awarded, shownGrade?.possible, previousAttempt, markedLineFix, t]);

  // Walk-through fix, 19 Nov 2026 (Prithagoras): a "Not quite", offline or server-fault card, and its Try again button,
  // come into view above the sticky action bar rather than beneath it (workspace.css keeps the bar's height clear).
  useEffect(() => {
    if (!walkthroughFixes() || (state.phase !== 'retry' && !resolved)) return undefined;
    const id = requestAnimationFrame(() => document.querySelector('.qpage.ws .verdict')?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(id);
  }, [state.phase, state.res, resolved]);

  // A new question opens at its top: after a marked card was scrolled to, "Next question" left the page part-way down, the first line
  // under the sticky header (launch QA 26 Nov 2026). Prithagoras only, like the fix above; the first question of a page is not scrolled.
  const openedQuestion = useRef(null);
  useEffect(() => {
    const was = openedQuestion.current;
    openedQuestion.current = question?.id ?? null;
    if (!walkthroughFixes() || was === null || was === openedQuestion.current || typeof window === 'undefined') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [question?.id]);

  const answerLines = isMcq ? [] : writeMode
    ? (inkResult?.lines || [])
    : isWorking ? working.split('\n').filter(Boolean)
      : [...(workingOpen && working ? working.split('\n').filter(Boolean) : []), answer].filter(Boolean);

  // ── Layout: a handwriting or full-working question gets the split
  // workspace (question beside a large page); a short answer or a choice stays
  // one calm column, because a big empty page beside a one-line answer is
  // furniture.
  const split = !isMcq && (writeMode || isWorking);
  const invalidRetry = state.phase === 'retry' && state.res?.invalid && !state.res?.technical;
  const technicalRetry = state.phase === 'retry' && state.res?.technical;
  // Why the last check was refused (sign in, reconnect, an account step, or a
  // question the server would not issue), when that is what happened.
  const checkRefused = technicalRetry && !state.res?.conflict && checkRefusalCopy(state.res?.refusal)
    ? refusalForQuestion(state.res.refusal, diagnostic ? null : question) : null;
  // Signing in never leaves the question, but a handwritten page is linked to
  // an account only after its sealed save has been read back.
  const checkSignInReady = !(writeMode && inkHasStrokes) || saveState === 'saved';
  // Said before Submit is pressed, not discovered by pressing it: checking
  // needs a Pri account. Hidden where the page already shows a sign-in for
  // this same reason (the ink or photo reader's, or a refused check's).
  const accountNeeded = !diagnostic && !resolved && !unmarkable && needsAccountToCheck(user)
    && checkRefused !== 'sign-in'
    && !(inkAccountBlocked && inkReaderState?.blocker === 'ink.waitingSignIn')
    && !(mode === 'photo' && photoOCR.phase === 'unavailable' && photoOCR.blockedKey === 'verdict.photoReadingSignIn');
  // The text the engine last refused as unreadable. Guidance about it lasts
  // only while that same text is still in the field.
  const [rejectedAnswer, setRejectedAnswer] = useState(null);
  useEffect(() => {
    if (invalidRetry && !writeMode && !isMcq && !isWorking) setRejectedAnswer(answer);
    else if (state.phase !== 'retry') setRejectedAnswer(null);
  }, [state]); // eslint-disable-line
  const answerGuidance = isMcq || isWorking || writeMode ? null : finalAnswerGuidance({
    question, answer, totalMarks, rejected: rejectedAnswer !== null && rejectedAnswer === answer
  });

  // ── What the status line may truthfully say ────────────────────────────────
  // It reports only what this device actually knows: a local write that
  // returned, a check that is running, a write that failed. It never says
  // "synced" or "uploaded", because the practice path never claims either.
  const statusState = busy ? 'working'
    : cloudPending ? 'working'
      : saveState === 'failed' ? 'failed'
        : saveState === 'saving' ? 'working'
          : resolved ? 'saved'
            : saveState === 'saved' ? (offline ? 'offline' : 'saved')
              : 'idle';
  // Only a genuine completed read with no usable transcription may ask the
  // student to rewrite. Account/network/readiness blocks are explained above.
  const inkUnread = writeMode && !isMcq && inkHasStrokes
    && inkReaderState?.kind === INK_READER_STATE.READ_FAILED
    && (isWorking ? !inkResult?.lines?.length : !inkResult?.answerLine);
  // Waiting for an account, and nothing else: the work is here, it has not
  // been read, and the sign-in beside it is the way forward.
  const inkWaitingSignIn = inkAccountBlocked && inkReaderState?.blocker === 'ink.waitingSignIn';
  const photoWaitingSignIn = mode === 'photo' && !isMcq && !!photo && !resolved
    && photoOCR.phase === 'unavailable' && photoOCR.blockedKey === 'verdict.photoReadingSignIn';
  // The reader cannot read this work right now, and why: the service's usage
  // limit (or this account's allowance or rate limit), or a reader that is not
  // there. Neither says anything about whether the work is saved — that is
  // the status line's own, separate, readback-proven statement.
  const LIMIT_BLOCKS = /^(ink\.waiting|verdict\.photoReading)(Capacity|Allowance|RateLimited)(Until)?$/;
  const inkBlockKey = writeMode && !isMcq && inkHasStrokes && !resolved
    && [INK_READER_STATE.READER_UNAVAILABLE, INK_READER_STATE.NETWORK_ERROR].includes(inkReaderState?.kind) ? String(inkReaderState.blocker || 'ink.waitingServiceDown') : null;
  const photoBlockKey = mode === 'photo' && !isMcq && !!photo && !resolved && photoOCR.phase === 'unavailable' && !photoWaitingSignIn
    ? String(photoOCR.blockedKey || 'verdict.photoReadingServiceDown') : null;
  const submitBlockKey = state.phase === 'retry' && state.res?.readerBlock ? String(state.res.readerBlock.key) : null;
  const readerLimit = [inkBlockKey, photoBlockKey, submitBlockKey].some(k => k && LIMIT_BLOCKS.test(k));
  const readerDown = !readerLimit && [inkBlockKey, photoBlockKey, submitBlockKey].some(Boolean);
  // Written (or photographed) and kept, not yet read as it now stands: the
  // student's own "Read my answer" is the next step, and nothing is marked
  // until they have seen the reading.
  const awaitingReading = !resolved && !isMcq && (
    (writeMode && inkHasStrokes && !inkReadable && inkReaderState?.kind !== INK_READER_STATE.READING && !inkAccountBlocked && !inkBlockKey && inkReaderState?.kind !== INK_READER_STATE.READ_FAILED)
    || (mode === 'photo' && !!photo && photoOCR.phase === 'idle'));
  // Why Submit is not available, said beside it — never a dead button.
  const autoReadOn = !resolved && autoReadEnabled();
  const touchDevice = (() => { try { return !!globalThis.matchMedia?.('(pointer: coarse)')?.matches; } catch { return false; } })();
  // Why Mark is not available is never "read it first": reading is silent and one press waits for it.
  const submitReasonKey = null;
  // ONE state for the student's work, so the page can never say two things
  // about it at once. In order: a save that failed outranks everything but a
  // check in flight; "waiting for sign-in" is said for handwriting only once
  // the page is proven saved; "read" only when a reading is on screen.
  const workState = busy ? 'checking'
    : resolved ? 'submitted'
      : saveState === 'failed' ? 'save-failed'
        : saveState === 'saving' ? 'saving'
          : (inkWaitingSignIn && saveState === 'saved') || photoWaitingSignIn ? 'waiting-sign-in'
            : readerLimit ? 'usage-limit'
            : readerDown ? 'reader-unavailable'
            : awaitingReading ? 'awaiting-reading'
            : writeMode && !isMcq && inkReaderState?.kind === INK_READER_STATE.READING ? 'reading'
              : inkUnread ? 'read-failed'
                : (writeMode && !isMcq && inkReadable && !!(isWorking ? inkResult?.lines?.length : inkResult?.answerLine)) || (mode === 'photo' && !!photo && photoOCR.phase === 'done') ? 'read'
                  : saveState === 'saved' ? 'saved'
                    // A photo on the page that could not be kept on the device.
                    : mode === 'photo' && !!photo && !isMcq ? 'unsaved'
                    : 'idle';
  // One vocabulary for the work's state (platform/workState.js): the label is the state's, never the card's own.
  const vocab = practiceWorkState({
    busy, cloudPending, resolved, serverAuthoritative, saveState, offline, inkUnread,
    inkWaitingSignIn, photoWaitingSignIn, readerLimit, readerDown, awaitingReading,
    reading: writeMode && !isMcq && inkReaderState?.kind === INK_READER_STATE.READING,
    readOnScreen: workState === 'read',
    photoSaved: mode === 'photo' && !!photo
  });
  const statusText = resolved && serverAuthoritative ? t(verdictGood ? 'verdict.correct' : res?.revealed ? 'verdict.revealed' : 'verdict.notThisTime')
    : vocab.key ? t(vocab.key)
      : (writeMode && !isMcq ? t('verdict.statusWriteHint') : '');

  // ── The one dominant next move ─────────────────────────────────────────────
  // Stale ink + Submit: the same read as "Read again" (same server reader, consent and online gates,
  // answer-blind), shown to the student. Nothing is sent: the reading must be seen first, and a
  // second Submit sends it only if the ink is unchanged since that read (inkStale is false then).
  // A reader that is already known to be blocked (signed out, a limit, the service down) has its own
  // reason and action beside the work, so Submit waits there instead of being a press that cannot read.
  // One press (owner decision, 19 Nov 2026): if the page has been read, mark it; otherwise read it (silently) and mark
  // it when the reading lands. Nothing is shown of the reading before the mark.
  const markFiredRef = useRef(false);
  function pressMark() {
    if (busy || inFlightRef.current || resolved) return;
    if (writeMode) {
      if (inkReadable) { void submit(); return; }
      markFiredRef.current = false;
      setMarkWanted(true);
      if (inkReaderState?.kind !== INK_READER_STATE.READING) {
        // A prompt the student closes (or declines) sends nothing, so Mark my working must stop waiting and be pressable again.
        Promise.resolve(inkControlRef.current?.read?.()).then(outcome => { if (outcome === 'not-permitted') setMarkWanted(false); }, () => {});
      }
      return;
    }
    if (photoInUse) { void submit(); return; }
    if (photoOCR.phase === 'idle' && photo) {
      markFiredRef.current = false;
      setMarkWanted(true);
      if (pendingPdf.current) void decodePdf(pendingPdf.current); else void decodePhoto(photo);
      return;
    }
    if (photoOCR.phase === 'reading') { markFiredRef.current = false; setMarkWanted(true); }
  }
  // A page carried in from a correction on the marked page is marked on arrival (ink/redoCarry.js).
  useEffect(() => {
    if (resolved || busy || inFlightRef.current || !markOnArrivalPending(question.id)) return;
    if ((writeMode && inkReadable) || photoInUse) { clearMarkOnArrival(question.id); pressMark(); }
  });
  useEffect(() => {
    if (!markWanted || markFiredRef.current) return;
    if (writeMode) {
      if (inkReadable) { markFiredRef.current = true; setMarkWanted(false); void submit(); return; }
      // A read that cannot happen (refused, failed, blocked) ends the wait: its own reason is on the page.
      if (inkAccountBlocked || inkBlockKey || [INK_READER_STATE.READ_FAILED, INK_READER_STATE.READER_UNAVAILABLE, INK_READER_STATE.NETWORK_ERROR, INK_READER_STATE.ACCOUNT_ACTION_REQUIRED].includes(inkReaderState?.kind)) setMarkWanted(false);
    } else if (mode === 'photo') {
      if (photoInUse) { markFiredRef.current = true; setMarkWanted(false); void submit(); return; }
      if (['failed', 'unavailable'].includes(photoOCR.phase)) setMarkWanted(false);
    } else setMarkWanted(false);
  });
  const primary = worked && !unmarkable && !resolved && !state.res?.conflict
    // A worked-solution question: one press shows his solution (there is nothing to submit); afterwards the way on is the next question.
    ? (workedRes ? { label: t('practice.nextQuestion'), run: () => onNext?.(), disabled: false }
      : { label: t(busy ? 'worked.showing' : 'worked.show'), run: showWorked, disabled: busy })
    : resolved || state.res?.conflict
    ? { label: t('practice.nextQuestion'), run: () => onNext?.(), disabled: false }
    : unmarkable
      // The way forward on a question that cannot be marked is a question
      // that can — never a Submit that is bound to be refused. A teacher's
      // own question has no such replacement, so it offers none.
      ? (unmarkable.replace ? { label: t(replaceArmed ? 'check.draftConfirmAction' : 'check.draftAction'), run: replaceQuestion, disabled: busy } : null)
    : (writeMode || mode === 'photo') && !isMcq
      // One press marks the page; one quiet "Marking..." covers the silent read and the mark.
      ? { label: t(busy || markWanted ? 'verdict.marking' : 'verdict.markMyWorking'), run: pressMark, disabled: busy || markWanted || !canSubmit }
      : {
          label: t(busy ? 'verdict.marking' : 'verdict.submit'),
          run: () => submit(), disabled: busy || !canSubmit
        };

  // v1.1 instrument: ⌘↵ / Ctrl+↵ presses the primary action while it is a
  // check (never Next; on a doubted reading it does not confirm; on an unremarkable one the reading is on screen beside the button). No other
  // shortcut in the app uses a modifier with Enter; Enter alone keeps its
  // field behaviour.
  const instrumentCheckKey = INSTRUMENT && !!primary && !resolved && !state.res?.conflict && !unmarkable && !workedRes;
  const checkKeyRef = useRef(null);
  checkKeyRef.current = instrumentCheckKey && !primary.disabled ? primary.run : null;
  useEffect(() => {
    if (!INSTRUMENT || diagnostic) return undefined;
    const onKey = e => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const run = checkKeyRef.current;
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [diagnostic]);

  const solutionBody = res?.solution?.steps ? (
    <div className="solution-block">
      {plotSpec && (
        <div className="q-plot" style={{ margin: '4px 0 14px' }}>
          <PriPlot spec={plotSpec} progress={1} reduceMotion />
        </div>
      )}
      <div className="steps">
        {res.solution.steps.map((s, i) => (
          <div className="step" key={i}>
            <span className="step-n">{i + 1}</span>
            <div>
              {/* The worked solution is content, in the content's language, like the prompt above. */}
              <div className="step-h" lang="en"><MathText text={s.h} /></div>
              <div className="step-d" lang="en"><MathText text={s.d} /></div>
              {/* "Why this step?" — a grounded dialogue about this step; tutor on only, after resolution. */}
              {WhyStep && tutorEnabled && !diagnostic && resolved && (
                <button type="button" className="btn btn-ghost btn-sm no-print" data-why-step={i} aria-expanded={whyStep === i}
                  onClick={() => setWhyStep(v => (v === i ? null : i))}>{t('tutor.why.button')}</button>
              )}
              {WhyStep && whyStep === i && tutorEnabled && resolved && (
                <TutorBoundary fallback={t('tutor.unavailable')}>
                  <React.Suspense fallback={<div className="hintbox" role="status"><Working pending />{t('tutor.why.asking')}</div>}>
                    <WhyStep questionId={question.id} stepIndex={i} locale={language === 'hi' ? 'hi' : 'en'} onClose={() => setWhyStep(null)} />
                  </React.Suspense>
                </TutorBoundary>
              )}
            </div>
          </div>
        ))}
      </div>
      {res.solution.answerText && !isSketch && (
        <div className="final-answer">
          <div className="sc-label" style={{ marginBottom: 8 }}>{t('verdict.finalAnswer')}</div>
          <MathText text={answerToTex(res.solution.answerText)} />
        </div>
      )}
      {/* What the marks are for, as the server's receipt states it. Read-only:
          the marks themselves are the server's, shown above. */}
      {Array.isArray(res.solution.criteria) && res.solution.criteria.length > 0 && (
        <table className="criteria-table" style={{ marginTop: 14 }}>
          <thead>
            <tr><th style={{ width: '100%', textAlign: 'center' }}>{t('verdict.criteria')}</th><th>{t('verdict.marksColumn')}</th></tr>
          </thead>
          <tbody>
            {res.solution.criteria.map((c, i) => (
              <tr key={i}>
                <td><span><span className="crit-bullet">•</span><MathText text={c.text} /></span></td>
                <td>{c.mark}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  ) : null;

  // Once submitted, the bar shows the answer the attempt was marked on; a
  // reading that lands later can redraw the panel but never this line.
  // It is the answer the student CONFIRMED and the server marked — never the
  // last line of the reader's transcript, which may be something else (a
  // misread page whose answer was typed into the Final answer field). While
  // the page has moved on from the judged revision, the bar goes back to
  // showing what Submit would send now.
  const judgedShown = !!judged && judged.viaInk && (resolved || (gradedRetry && judgedLive));
  const boundLines = judgedShown && judged.lines?.length ? judged.lines : null;
  // The score card prints "Your answer" itself once a typed-answer question is marked from ink (not for working, not after a reveal): the bar then does not repeat it.
  const cardShowsAnswer = !!judged?.viaInk && !isWorking && !res?.revealed && String(judged?.answer ?? '').trim() !== '';
  const shownAnswerLine = judgedShown
    ? (isWorking ? (boundLines ? boundLines[boundLines.length - 1] : '') : judged.answer)
    // owner decision, 19 Nov 2026: the reading is not shown before marking, whichever path (auto read, Try again) it arrived by
    : '';
  // The reader's transcript ends in something other than the marked answer.
  const transcriptDiffers = !!judged && judged.viaInk && !isWorking && !!judged.lines?.length
    && String(judged.lines[judged.lines.length - 1]).trim() !== String(judged.answer).trim();
  const otherComments = (inkComments || []).filter(c => c !== firstBad && c.kind !== 'good');

  // Phone (≤ 560 px): the ladder folds into one row after the writing surface;
  // the full ladder (and any opened hint) is read in a bottom sheet.
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 560px)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 560px)');
    if (!mq) return undefined;
    const on = () => setNarrow(mq.matches);
    on(); mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const [hintSheet, setHintSheet] = useState(false);
  const hintSheetRef = useRef(null);
  const sheetOpener = useRef(null);
  const ladderShown = !!(INSTRUMENT && ladderOffered && (!resolved || hints.length > 0));
  const narrowLadder = narrow && ladderShown;
  const hintCountSeen = useRef(hints.length);
  useEffect(() => {
    // A rung opened from the row shows its text in the sheet.
    if (narrowLadder && hints.length > hintCountSeen.current) { sheetOpener.current = document.activeElement; setHintSheet(true); }
    hintCountSeen.current = hints.length;
  }, [hints.length, narrowLadder]);
  const closeHintSheet = () => { setHintSheet(false); const el = sheetOpener.current; sheetOpener.current = null; setTimeout(() => el?.focus?.(), 0); };
  useEffect(() => {
    if (!hintSheet) return undefined;
    const node = hintSheetRef.current;
    node?.querySelector('[data-hint-sheet-close]')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeHintSheet(); return; }
      if (e.key !== 'Tab' || !node) return;
      const f = [...node.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [hintSheet]);
  const sheetTouchY = useRef(null);
  const renderLadder = (inSheet = false) => (
          <section className={`hints-block in-ladder${inSheet ? ' in-sheet' : ''}`} aria-label={t('verdict.hints')} data-hint-ladder={`${hintLevel}/${ladderRungs.length}`}>
            <div className="hints-block-title">{t('inst.ladderHead', { used: rungLevelUsed, total: ladderRungs.length })}</div>
            {ladderRungs.map((rung, i) => {
              const cost = rungCostText(rung);
              const shown = hints.find(h => h.rung === rung);
              if (shown) {
                return (
                  <div className="hintbox in-rung is-open" key={rung} data-hint-shown={rung}>
                    <span className="h-n">{t(RUNG_KEY[rung])}<small className="in-rung-cost">{cost}</small></span>
                    {shown.text ? <MathText text={shown.text} /> : <span className="muted">{t('verdict.rungThin')}</span>}
                  </div>
                );
              }
              if (!resolved && rung === nextRung) {
                const label = rung === 'solution'
                  ? (solutionRungArmed ? t('verdict.rungSolutionConfirm') : t('verdict.rungSolutionTitle'))
                  : rungOpenText(i + 1, rung);
                return (
                  <button type="button" className={`in-rung is-next${solutionRungArmed && rung === 'solution' ? ' is-armed' : ''}`} key={rung}
                    data-hint-rung-open={rung} disabled={busy} aria-label={label} onClick={getHint}>
                    <span className="in-rung-k" aria-hidden="true">{i + 1}</span>
                    <b>{solutionRungArmed && rung === 'solution' ? t('verdict.rungSolutionConfirmShort') : t(RUNG_KEY[rung])}</b>
                    <small>{cost}</small>
                  </button>
                );
              }
              return (
                <div className={`in-rung ${i < hintLevel ? 'is-used' : 'is-locked'}`} key={rung} data-hint-rung-locked={i < hintLevel ? undefined : rung}>
                  <span className="in-rung-k" aria-hidden="true">{i + 1}</span>
                  <b>{t(RUNG_KEY[rung])}</b>
                  <small>{cost}</small>
                  {i >= hintLevel && <span className="sr-only"> {t('inst.rungLocked')}</span>}
                </div>
              );
            })}
            {!HINTS_FREE && !resolved && hintLevel > 0 && <div className="hints-block-title">{t('verdict.markWeightLeft', { percent: Math.round(credit * 100) })}</div>}
          </section>
  );

  return (
    <div className={`qpage ws ${split ? 'ws-split' : 'ws-single'}`} data-phase={state.phase} data-has-work={hasWork ? 'true' : undefined} data-mode={isMcq ? 'mcq' : mode} data-question-id={question.id}>
      {/* ── The question: the page's reference object ── */}
      <section className="ws-context" aria-label={t('verdict.questionRegion')}>
        <div className="q-topmeta">
          {!serverAuthoritative && !worked && <span className="q-marks">{t('verdict.marksAvailable', { count: totalMarks, n: totalMarks })}</span>}
          {/* The topic chip is where a student meets the name of what they are
              being asked, so it is the first place worth pairing. The question
              itself below is untouched: it will be in English in the exam hall. */}
          <span className="tag" lang="en"><TermGloss text={question.subtopicName} /></span>
          <span className={`tag ${DIFF_CLASS[question.difficulty] || ''}`}>{/^D\d/.test(String(question.diffLabel || '')) && Number(question.difficulty) >= 1 && Number(question.difficulty) <= 4 ? t(`difficulty.${Number(question.difficulty)}`) : String(question.diffLabel || '').replace(/^D\d+\s*[·.:-]?\s*/, '')}</span>
          {resolved && !diagnostic && (
            <span className="tag tag-marked" data-q-marked>
              <Icon name="check" size={12} />{t('mp.marked')}{Number(shownGrade?.possible) > 0 ? ` · ${t('examRoom.marksCount', { count: Number(shownGrade.possible), n: Number(shownGrade.possible) })}` : ''}
            </span>
          )}
          {reasonTag && REASON_TAG_KEY[reasonTag] && <span className="tag tag-brand" data-reason-tag={reasonTag}>{t(REASON_TAG_KEY[reasonTag])}</span>}
          {!reasonTag && reason === 'review' && <span className="tag tag-brand">{t('verdict.spacedReview')}</span>}
          {!reasonTag && reason === 'weak-spot' && <span className="tag tag-brand">{t('verdict.weakSpot')}</span>}
          {!reasonTag && reason === 'new-ground' && <span className="tag tag-brand">{t('verdict.newGround')}</span>}
          {reason === 'task' && <span className="tag tag-brand">{t('verdict.task')}</span>}
          {/* Practice is untimed on screen: time on task is still measured for the
              marker, but a running clock is pressure, not information. (The
              v1.1 instrument design shows one, owner-approved; display only.) */}
          {INSTRUMENT && !diagnostic && (
            <QuestionHead index={sessionIndex} length={sessionLength} answered={sessionAnswered}
              startedAt={startRef.current} stopped={resolved} />
          )}
        </div>
        {/* A practice question's marks are the server's alone to state, so the
            card promises no credit figure for it. */}
        {helpUsed > 0 && !resolved && diagnostic && (
          HINTS_FREE ? null : <p className="q-credit">{t('verdict.creditAvailable', { percent: Math.round(credit * 100), marks: Math.round(totalMarks * credit * 10) / 10 })}</p>
        )}

        {/* Question content is English by design under any interface language;
            lang="en" tells a screen reader on a Hindi page to switch voice. */}
        <div ref={promptRef} lang="en">
          <MathText block className="q-prompt" text={question.prompt} />
        </div>
        {/* Said BEFORE the student starts: this one is shown, not marked. */}
        {worked && !workedRes && <p className="q-worked-note" data-worked-notice>{t('worked.notice')}</p>}
        {figure && <div className="q-figure" dangerouslySetInnerHTML={{ __html: figure }} />}
        {question.diagram && <BankFigure serverQuestionId={question.serverQuestionId} diagram={question.diagram} />}
        {showWhy && why && <p className="q-why">{why}</p>}
        {reportOpen && question.serverQuestionId && (
          <QuestionReport questionId={question.serverQuestionId} onClose={() => setReportOpen(false)}
            onSent={() => { setReportOpen(false); toast(t('report.thanks'), 3200); }} />
        )}

        {/* The tutor policy's smallest next step (engine/tutorPolicy.js), above
            the ladder; a rung it suggests is opened by getHint, as the rung is. */}
        {HelpPlan && tutorPolicyOn && ladderOffered && !resolved && !diagnostic && (
          <React.Suspense fallback={null}>
            <HelpPlan key={question.id} questionId={question.id} nextRung={nextRung} busy={busy} onOpenRung={getHint}
              lines={writeMode && !inkStale ? (inkResult?.lines || []).map(l => String(typeof l === 'string' ? l : l?.text ?? '').trim()).filter(Boolean).slice(0, 40) : null}
              recognition={writeMode && !inkStale && inkResult?.lines?.length ? (doubtOf(inkResult) ? 'unconfirmed' : 'confirmed') : null} />
          </React.Suspense>
        )}
        {INSTRUMENT && ladderOffered && (!resolved || hints.length > 0) ? (
          // v1.1 instrument: every rung of the ladder, the locked ones closed.
          // Each states the charge the server's table makes (engine/hintLadder.js);
          // opening the next rung is getHint(), exactly as the toolbar's bulb.
          narrowLadder ? null : renderLadder()
        ) : hints.length > 0 && (
          <div className="hints-block">
            <div className="hints-block-title">{t('verdict.hints')}</div>
            {hints.map(h => (
              <div className="hintbox" key={h.rung} data-hint-shown={h.rung}>
                <span className="h-n">{t(RUNG_KEY[h.rung])}</span>
                {h.text ? <MathText text={h.text} /> : <span className="muted">{t('verdict.rungThin')}</span>}
              </div>
            ))}
            {!HINTS_FREE && !resolved && <div className="hints-block-title">{t('verdict.markWeightLeft', { percent: Math.round(credit * 100) })}</div>}
          </div>
        )}

        {/* After marking, the worked method sits beside the student's own
            working: a comparison of two methods, not a verdict sheet. A
            correct answer keeps it folded — a different route is not a
            correction. */}
        {split && resolved && solutionBody && (verdictGood ? (
          <details className="solution-panel">
            <summary><Icon name="compare" size={16} />{t('verdict.anotherMethod')}</summary>
            {solutionBody}
          </details>
        ) : (
          <section className="solution-panel" aria-label={t('verdict.workedSolution')}>
            <div className="solution-panel-title">{t('verdict.workedSolution')}</div>
            {solutionBody}
          </section>
        ))}
      </section>

      {/* ── The student's work: the surface everything else attaches to ── */}
      <section className="ws-work" aria-label={t('verdict.workRegion')}>
        <div className={`ws-qpeek no-print${peek ? ' is-on' : ''}`} aria-hidden={!peek}>
          <span className="ws-qpeek-text">{plainPrompt}</span>
          <button type="button" className="btn btn-quiet btn-sm" tabIndex={peek ? 0 : -1} onClick={() => setPeekOpen(true)}>{t('verdict.showQuestion')}</button>
        </div>

        <div className="ws-tools no-print" ref={toolsRef}>
          {!isMcq && !isSketch && (
            <div className="mode-tabs seg" role="group" data-tour="modes" aria-label={t('verdict.answerModes')}>
              <button type="button" className={`mode-tab ${mode === 'type' ? 'on' : ''}`} aria-pressed={mode === 'type'} title={t('verdict.modeTypeTitle')}
                aria-label={t('verdict.modeTypeLabel')} onClick={() => flipMode('type')}><Icon name="type" size={16} />{t('verdict.modeType')}</button>
              <button type="button" className={`mode-tab ${mode === 'write' ? 'on' : ''}`} aria-pressed={mode === 'write'} title={t('verdict.modeWriteTitle')}
                aria-label={t('verdict.modeWriteLabel')} onClick={() => flipMode('write')}><Icon name="pen" size={16} />{t('verdict.modeWrite')}</button>
              <button type="button" className={`mode-tab ${mode === 'photo' ? 'on' : ''}`} aria-pressed={mode === 'photo'} title={t('verdict.modePhotoTitle')}
                aria-label={t('verdict.modePhotoLabel')} onClick={() => flipMode('photo')}><Icon name="photo" size={16} />{t('verdict.modePhoto')}</button>
            </div>
          )}
          <div className="ws-tools-end">
            {/* The hint ladder: one control, naming the next rung and what
                it leaves. nudge → method → worked step → full solution. */}
            {/* Under the instrument the footer's Hint is this control (same hook, label and arming). */}
            {!INSTRUMENT && ladderOffered && !resolved && nextRung && (() => {
              const label = nextRung === 'solution'
                ? (solutionRungArmed ? t('verdict.rungSolutionConfirm') : t('verdict.rungSolutionTitle'))
                : rungOpenText(hintLevel + 1, nextRung);
              return (
                <button type="button" className={`icon-btn hint-bulb${solutionRungArmed ? ' on' : ''}`} disabled={busy}
                  data-hint-rung={nextRung} title={label} aria-label={label} aria-keyshortcuts="H" onClick={getHint}>
                  <Icon name="hint" /><span>{solutionRungArmed ? t('verdict.rungSolutionConfirmShort') : t(RUNG_KEY[nextRung])}</span>
                  <span className="hint-left">{nextRung === 'solution' ? t('verdict.rungEndsShort') : HINTS_FREE ? null : t('verdict.markWeightShort', { percent: Math.round(markWeightAfter(hintLevel + 1) * 100) })}</span>
                </button>
              );
            })()}
            {!resolved && (
              <button type="button" className={`icon-btn q-rail-btn ${showScribble ? 'on' : ''}`} aria-pressed={showScribble}
                title={t('verdict.scribblePad')} aria-label={t('verdict.scribblePad')} onClick={() => setShowScribble(s => !s)}><Icon name="scratch" /></button>
            )}
            {why && (
              <button type="button" className={`icon-btn q-rail-btn ${showWhy ? 'on' : ''}`} aria-pressed={showWhy}
                title={t('verdict.whyThis')} aria-label={t('verdict.whyThis')} onClick={() => setShowWhy(s => !s)}><Icon name="info" /></button>
            )}
            {!diagnostic && (
              <button type="button" className={`icon-btn q-rail-btn ${bookmarked ? 'on' : ''}`} aria-pressed={bookmarked}
                title={t('verdict.favorite')} aria-label={t('verdict.favoriteThis')} onClick={toggleBookmark}><Icon name="bookmark" /></button>
            )}
            {!diagnostic && question.serverQuestionId && (
              <button type="button" className={`icon-btn q-rail-btn ${reportOpen ? 'on' : ''}`} aria-expanded={reportOpen} data-report-question
                title={t('report.open')} aria-label={t('report.open')} onClick={() => setReportOpen(o => !o)}><Icon name="flag" /></button>
            )}
          </div>
        </div>

        {/* ── answering surface ── */}
        {isMcq ? (
          <div className="mcq" role="group" aria-label={t('verdict.options')}>
            {question.mcqOptions.map((opt, i) => {
              let cls = 'mcq-opt';
              let mark = null;
              if (!resolved && mcqSel === i) cls += ' sel';
              if (resolved) {
                if (opt === res.solution?.answerText) { cls += ' right'; mark = t('verdict.correctOption'); }
                else if (mcqSel === i && !res.correct) { cls += ' wrong'; mark = t('verdict.yourChoice'); }
              }
              return (
                <button key={i} className={cls} disabled={resolved} aria-pressed={!resolved ? mcqSel === i : undefined} onClick={() => chooseOption(i)}>
                  <span className="mcq-key">{'ABCD'[i]}</span>
                  <span lang="en" className="mcq-text"><MathText text={opt} /></span>
                  {mark && <span className="mcq-mark">{mark}</span>}
                </button>
              );
            })}
          </div>
        ) : isSketch ? (
          <div className={`editor-shell${resolved ? ' ink-disabled' : ''}`} data-sketch-shell>
            <SketchAnswer question={question} value={answer} onChange={editAnswer} onSubmit={submit} disabled={resolved}
              result={resolved ? res?.solution?.sketch || null : null} inputRef={inputRef} />
          </div>
        ) : mode !== 'write' ? (
          <div className={`editor-shell ${resolved ? 'ink-disabled' : ''}${drop.dragging ? ' is-dropping' : ''}`} data-photo-drop={mode === 'photo' ? (drop.dragging ? 'active' : 'ready') : undefined} {...drop.bind}>
            {/* Tools for writing an answer: gone once there is nothing left to write. */}
            {!resolved && mode !== 'photo' && (
              <div className="editor-toolbar">
                <button className={`editor-tool ${showSyms ? 'on' : ''}`} title={t('verdict.symbolPalette')} aria-label={t('verdict.symbolPalette')} aria-pressed={showSyms} onClick={() => setShowSyms(s => !s)}>Σ</button>
                <span className="editor-hint">{t(isWorking ? 'verdict.editorHintWorking' : 'verdict.editorHintType')}</span>
                <span style={{ flex: 1 }} />
                {question.answerSuffix && <span className="answer-suffix">{t('verdict.answerIn', { unit: question.answerSuffix })}</span>}
              </div>
            )}
            {showSyms && !resolved && mode !== 'photo' && (
              <div className="sym-palette">
                {SYMBOLS.map(([sym, nameKey]) => (
                  <button key={sym} className="sym-key" aria-label={t('verdict.insertSymbol', { name: t(nameKey) })} onClick={() => insertSym(sym)}>{sym}</button>
                ))}
              </div>
            )}
            <div className="editor-body">
              {mode === 'photo' && (
                <div className="photo-answer" data-photo-answer data-photo-state={photoFrameState}>
                  {/* No `capture` attribute on the main input: on iOS it forces the camera open and removes
                      the photo-library option, which is the wrong way round. "Take a photo" is its own input. */}
                  <input ref={photoInputRef} type="file" accept={PHOTO_OR_PDF_ACCEPT} style={{ display: 'none' }} data-photo-file
                    onChange={e => {
                      // Cancelled file pickers keep the previously read image.
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setDropNote(null); setAnswerOpen(false);
                      takeFile(file);
                    }} />

                  {photoIntake
                    ? <PhotoBusy t={t} kind={photoIntake} />
                    : !photo && !heldPdf && photoOCR.phase === 'idle'
                      ? <PhotoEmpty t={t} touch={touchDevice} dragging={drop.dragging}
                          onChoose={() => chooseFile(false)} onCapture={() => chooseFile(true)} />
                      : !photo && !heldPdf && !pendingPdf.current && photoOCR.phase === 'failed'
                        ? <PhotoFailure t={t} reasonAttr={photoOCR.unreadable ? 'unreadable' : 'failed'}
                            onChooseAnother={() => chooseFile(false)} onType={() => flipMode('type')}>{photoOCR.error}</PhotoFailure>
                        : (
                          <div className={`photo-attach pf-attached${photoOCR.phase === 'done' && photoLines ? ' is-read' : ''}`}>
                            {/* A PDF sets no preview until its pages render, and the whole
                                status block used to live inside the photo branch — so every
                                PDF failure message was unreachable and the screen simply did
                                not move. After a reading, the page is shown by the reading itself. */}
                            {!photoPageOn && (
                              <PhotoPreview t={t} src={photo} busy={photoOCR.phase === 'reading'} canChange={!resolved}
                                canRotate={!!photo && !pendingPdf.current && !heldPdf && photoOCR.phase !== 'reading' && photoOCR.phase !== 'done'}
                                removeLabel={t(photo ? 'verdict.removePhoto' : 'verdict.removeAttachment')}
                                onRotate={rotatePhoto} onReplace={() => chooseFile(false)} onRemove={dropPhoto} />
                            )}
                            <div className="pf-status" role="status" aria-live="polite">
                          {photoOCR.phase === 'reading' && (
                            <span className="muted"><Working pending={photoOCR.phase === 'reading'} label={t('verdict.marking')} /></span>
                          )}
                          {photoOCR.phase === 'done' && (
                            <>
                              {photoReadExpired && !resolved && (
                                <div data-photo-read-expired role="status" style={{ marginBottom: 8 }}>
                                  <p style={{ fontSize: 13, margin: '0 0 6px' }}>{t('photo.readExpired')}</p>
                                  <button type="button" className="btn btn-primary btn-sm" data-photo-read-again
                                    onClick={() => { setPhotoReadExpired(false); if (pendingPdf.current) void decodePdf(pendingPdf.current); else if (photo) void decodePhoto(photo); }}>
                                    {t('ink.readAgain')}
                                  </button>
                                </div>
                              )}
                              {photoRestored && <div className="muted" data-photo-restored style={{ fontSize: 12.5 }}>{t('photo.restored')}</div>}
                              {pdfUnread && <div className="verdict-body" style={{ marginTop: 6 }}>{t('verdict.pdfPagesUnread', pdfUnread)}</div>}
                              {pdfPageCount > 1 && (
                                <div className="verdict-body" data-pdf-receipt-blocked role="alert" style={{ marginTop: 6 }}>
                                  {pdfReceiptWarning(language, pdfPageCount)}
                                </div>
                              )}
                              {/* The one place the reading's provenance is said, quietly. */}
                              {!photoPageOn && <details className="pf-how" data-photo-how>
                                <summary>{t('photo.how.title')}</summary>
                                <p>{String(photoOCR.engine || '').startsWith('cloud') ? t('photo.how.server') : t('verdict.decodedOnDevice')} {t('verdict.photoReadOnServerNotice')}</p>
                              </details>}
                            </>
                          )}
                           {(photoOCR.phase === 'failed' || photoOCR.phase === 'unavailable') && (
                             photoOCR.phase === 'unavailable' && photoOCR.blockedKey === 'verdict.photoReadingSignIn' && sessionEnded
                               ? <span className="verdict-body" data-photo-session-ended>{t('check.sessionEnded')}</span>
                               : <span className="verdict-body" data-photo-reading-problem={photoOCR.block?.kind || (photoOCR.unreadable ? 'unreadable' : 'failed')}>
                                   {photoOCR.blockedKey ? t(photoOCR.blockedKey, { time: retryClock(photoOCR.block?.retryAt, language, user), when: retryWhen(photoOCR.block?.retryAt, language, user) }) : photoOCR.error}
                                 </span>
                           )}
                          {/* A reading problem is never a verdict: it comes with a retry
                              that sends one new read, and typing stays one tap away. */}
                          {/* Not offered for a photo that WAS read and could not be made
                              out: the server keeps that reading for the same picture, so
                              sending it again changes nothing. The way forward there is a
                              better photo (✕, then attach) or typing. */}
                          {(photoOCR.phase === 'unavailable' && canRetryPhotoReading(photoOCR.blockedKey, !!photo, !!pendingPdf.current, photoOCR.block)) && (
                              <div style={{ marginTop: 8 }}>
                                <button type="button" className="btn btn-ghost btn-sm" data-photo-retry-reading
                                  onClick={() => {
                                    resumeReaderNow();
                                    if (pendingPdf.current) void decodePdf(pendingPdf.current);
                                    else if (photo) void decodePhoto(photo);
                                  }}>
                                  {t('common.tryAgain')}
                                </button>
                              </div>
                            )}
                          {(photoOCR.phase === 'failed' || (photoOCR.phase === 'unavailable' && photoOCR.blockedKey !== 'verdict.photoReadingSignIn')) && !resolved && (
                            <div className="pf-actions" style={{ marginTop: 10 }}>
                              <button type="button" className="btn btn-primary btn-sm" data-photo-choose-another onClick={() => chooseFile(false)}>{t('photo.chooseAnother')}</button>
                              <button type="button" className="btn btn-ghost btn-sm" data-type-instead onClick={() => flipMode('type')}>{t('verdict.typeInstead')}</button>
                            </div>
                          )}
                          {photoOCR.phase === 'unavailable' && photoOCR.blockedKey === 'verdict.photoReadingSignIn' && (
                            <div style={{ marginTop: 10 }}>
                              <button className="btn btn-primary" type="button" data-photo-sign-in
                                aria-expanded={photoSignInOpen} onClick={() => setPhotoSignInOpen(v => !v)}>
                                {sessionEnded ? t('check.signInAgainAction') : t('check.signInAction')}
                              </button>
                              <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                                {photoAwaitingOnlineReader(language)}
                              </p>
                            </div>
                          )}
                          {/* One press of Mark my working reads the photo and marks it (owner decision, 19 Nov 2026). */}
                          {photoOCR.phase === 'idle' && !(cloudReadingEnabled(user) && !offline && !resolved) && <span className="muted">{photoAwaitingOnlineReader(language)}</span>}
                          {photoOCR.phase === 'idle' && heldPdf && cloudReadingEnabled(user) && !offline && !resolved && <p className="muted" style={{ fontSize: 12, marginTop: 4 }} data-photo-pdf-cost>{t('photo.readPdfHint')}</p>}
                        </div>
                          </div>
                        )}
                  {dropNote && <p className="pf-hint muted" role="status">{t(dropNote)}</p>}
                  {drop.dragging && photoOCR.phase !== 'idle' && <p className="pf-dropping" role="status">{t('photo.dropActive')}</p>}
                </div>
              )}
              {photoPageOn && (
                <React.Suspense fallback={null}>
                  <MarkedPage input={awInput} howRead={`${String(photoOCR.engine || '').startsWith('cloud') ? t('photo.how.server') : t('verdict.decodedOnDevice')} ${t('verdict.photoReadOnServerNotice')}`} source={{ kind: 'photo', src: photo, lines: photoPageLines }} texOf={texOf} scoreShown={instrumentScore} stepMarks={res?.methodScheme?.paid === true} reading={pageReading} onCorrect={onRedo ? correctReadLine : null} aiPending={aiLoading} />
                </React.Suspense>
              )}
              {photoSignInOpen && photoOCR.blockedKey === 'verdict.photoReadingSignIn' && (
                /* The same two ways in as the handwriting sign-in: the account
                   panel and a phone or email code. The photo, the question and
                   anything typed stay mounted around it. */
                <div data-photo-account-recovery>
                  <SignInChoices user={user} refreshUser={refreshUser} onDone={() => setPhotoSignInOpen(false)} />
                </div>
              )}
              {isWorking && photoInUse ? null : isWorking ? (
                <textarea
                  ref={inputRef}
                  className="working-input"
                  aria-label={t('verdict.workingAria')}
                  style={{ background: 'none', border: 'none', color: 'var(--ink)' }}
                  placeholder={question.inputHint || t('verdict.workingPlaceholder')}
                  value={working} disabled={resolved}
                  onChange={e => editWorking(e.target.value)}
                  rows={6}
                />
              ) : (mode === 'photo' && !photoFieldShown) ? null : (
                <>
                {mode === 'photo' && photoOCR.phase === 'done' && !String(answer).trim() && !resolved && (
                  <FinalAnswerNote t={t} note={photoNote} onPick={editPhotoAnswer} />
                )}
                <TypedAnswerFields
                  question={question} totalMarks={totalMarks} inputRef={inputRef} stepMarks={question.stepMarks === true}
                  answer={answer} working={working} onAnswer={photoInUse ? editPhotoAnswer : editAnswer} onWorking={editWorking} onSubmit={submit}
                  previewTex={typedPreview} resolved={resolved} offerWorking={mode === 'type'}
                  showWorking={showWorking} onToggleWorking={() => setShowWorking(v => !v)}
                  guidance={answerGuidance}
                  onMoveToWorking={() => {
                    // Nothing typed is dropped: the text leaves the final-answer
                    // field only by arriving in the working, and both are
                    // written to the draft in the same step.
                    const moved = moveToWorking(answer, working);
                    setAnswer(moved.answer); setWorking(moved.working); setShowWorking(true);
                    stash(moved.answer, moved.working);
                    setTimeout(() => inputRef.current?.focus(), 60);
                  }}
                />
                </>
              )}
            </div>
          </div>
        ) : (
          <>
          {inkPageOn && (
            <React.Suspense fallback={null}>
              <MarkedPage input={awInput} source={{ kind: 'ink', strokes: latestInk.current || restoredInk || [] }} texOf={texOf} scoreShown={instrumentScore} stepMarks={res?.methodScheme?.paid === true} reading={pageReading} onCorrect={onRedo ? correctReadLine : null} aiPending={aiLoading} />
            </React.Suspense>
          )}
          <div className={`ink-row${awModel && !inkPageOn ? ' aw-row' : ''}`} hidden={inkPageOn || undefined}>
            {/* data-marked starts the reading sweep (theme.css): it appears only
                when the deterministic engine has actually marked this page. */}
            <div className={`editor-shell${inkAccountBlocked ? ' ink-account-waiting' : ''}${inkReaderState?.blocker === 'ink.waitingSignIn' && inkAccountBlocked ? ' ink-account-signin' : ''}`}
              data-marked={(resolved && !res?.revealed) || (gradedRetry && judgedLive && !state.res?.invalid) ? 'yes' : undefined}>
              {InkAnswer && restoredInk !== undefined && (
                <InkAnswer feedback autoRead={!resolved} liveRead={coachOn && !resolved} promptAsksInequality={asksForInequality(question.prompt)} onRecognized={onInkRecognized} onReaderState={setInkReaderState} showReading={false} height={inkPageHeight} lineVerdicts={lineVerdicts}
                  lineMarkers={awModel && writeMode && awModel.cards.length === (inkResult?.lines?.length || 0) ? awModel.cards.map(c => c.n) : null}
                  disabled={resolved || (busy && !replaying)} checkingEarlier={replaying && !resolved}
                  focusSymbol={null} recognitionContext={recognitionContext}
                  initialStrokes={latestInk.current || restoredInk || null} onStrokes={onInkStrokes}
                  initialReading={inkExtrasRef.current.reading || restoredReading || null}
                  readExpired={inkExpiredCount}
                  controlRef={inkControlRef}
                  draftSaved={saveState === 'saved'} />
              )}
              {/* The answer taken from handwritten working: shown, editable,
                  and only ever sent by the student's own Submit. */}
              {finalUnreadable && !resolved && isWorking && (
                <p className="photo-lines-note" role="status" data-working-unreadable>{t('mark.workingUnreadable')}</p>
              )}
              {(inkFinalUnreadable || finalUnreadable || inkAnswerTyped) && !resolved && !isWorking && (
                <div className="ink-final-answer" data-ink-answer-proposal={inkAnswerTyped ? 'student' : 'unreadable'} data-final-answer-unreadable={inkFinalUnreadable || finalUnreadable ? 'true' : undefined}>
                  <FinalAnswerNote t={t} note={inkProposal} id={`ink-final-note-${question.id}`}
                    onPick={value => { setInkAnswerEdit(value); setFinalUnreadable(false); noteEdited(submissionContentKey(String(value).trim(), inkResult.lines.join('\n'))); }} />
                  <label className="sc-label" style={{ display: 'block' }} htmlFor={`ink-final-${question.id}`}>{t('verdict.finalAnswer')}</label>
                  <div className="answer-row">
                    {question.answerPrefix && <span className="answer-prefix" lang="en"><MathText text={question.answerPrefix} /></span>}
                    <input id={`ink-final-${question.id}`} className="answer-input" data-ink-final-answer
                      aria-describedby={`ink-final-note-${question.id}`}
                      value={inkAnswerEdit ?? ''} disabled={busy}
                      onChange={e => { setInkAnswerEdit(e.target.value); setFinalUnreadable(false); noteEdited(submissionContentKey(String(e.target.value).trim(), inkResult.lines.join('\n'))); }}
                      autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text" enterKeyHint="go" />
                    {question.answerSuffix && <span className="answer-suffix" lang="en">{question.answerSuffix}</span>}
                  </div>
                </div>
              )}
              {/* The reader cannot read right now (a limit, an outage, no
                  connection). The writing stays; typing is one tap away and
                  is checked like any typed answer. */}
              {!resolved && inkHasStrokes && !inkAccountBlocked
                && [INK_READER_STATE.READER_UNAVAILABLE, INK_READER_STATE.NETWORK_ERROR].includes(inkReaderState?.kind) && (
                <div className="ink-status-action">
                  <button type="button" className="btn btn-quiet btn-sm" data-type-instead onClick={() => flipMode('type')}>{t('verdict.typeInstead')}</button>
                </div>
              )}
              {inkAccountBlocked && (
                <div className="ink-account-recovery" data-ink-account-recovery role="group" aria-label={inkRecoveryCopy.action}>
                  {/* The generic reader sentence is hidden while an account
                      action is pending (it carries an unverified save claim),
                      so the blocker itself is named here. */}
                  {inkRecoveryCopy.blocker[inkReaderState?.blocker] && (
                    <p data-ink-blocker-reason={inkReaderState.blocker}>{inkRecoveryCopy.blocker[inkReaderState.blocker]}</p>
                  )}
                  {inkReaderState?.blocker === 'ink.waitingSignIn' && sessionEnded && (
                    <p data-ink-session-ended>{t('check.sessionEnded')}</p>
                  )}
                  <p role="status" aria-live="polite">{inkRecoveryCopy.detail}</p>
                  {inkReaderState?.blocker === 'ink.waitingSignIn' && (
                    <>
                      <button type="button" className="btn btn-primary" data-ink-sign-in
                        disabled={!inkSignInReady} aria-expanded={inkSignInOpen}
                        onClick={() => setInkSignInOpen(v => !v)}>
                        {sessionEnded ? t('check.signInAgainAction') : inkRecoveryCopy.action}
                      </button>
                      {!inkSignInReady && <p className="muted" role="status">{inkRecoveryCopy.saveFirst}</p>}
                      {inkSignInOpen && inkSignInReady && (
                        /* The one sign-in card, in place. The strokes, the
                           question and the reading stay mounted around it. */
                        <SignInChoices user={user} refreshUser={refreshUser} saved={saveState === 'saved'}
                          onDone={() => setInkSignInOpen(false)} />
                      )}
                    </>
                  )}
                </div>
              )}
              {inkPhase === 'failed' && (
                <div className="editor-body">
                  <div className="verdict verdict-technical" role="alert">
                    <span className="verdict-ico"><Icon name="alert" /></span>
                    {/* Three outcomes, not two. "You are offline and this needs one
                        download" is a different thing from "it would not load", and
                        only one of them is the student's to act on. */}
                    <div>
                      {inkNeedsNetwork ? (
                        <><div className="verdict-title">{t('verdict.inkNeedsDownloadTitle')}</div><div className="verdict-body">{t('verdict.inkNeedsDownloadBody')}</div></>
                      ) : (
                        <><div className="verdict-title">{t('verdict.inkFailedTitle')}</div><div className="verdict-body">{t(inkStuck ? 'verdict.inkFailedStuck' : 'verdict.inkFailedRetry')}</div></>
                      )}
                    </div>
                  </div>
                  <div className="row" style={{ marginTop: 12 }}>
                    {inkStuck
                      ? <button className="btn btn-ghost btn-sm" onClick={() => window.location.reload()}>{t('verdict.reloadApp')}</button>
                      : <button className="btn btn-ghost btn-sm" onClick={() => setInkTry(n => n + 1)}>{t('common.tryAgain')}</button>}
                    <button className="btn btn-quiet btn-sm" onClick={() => flipMode('type')}>{t('verdict.typeInstead')}</button>
                  </div>
                </div>
              )}
              {(inkPhase === 'idle' || inkPhase === 'loading') && (
                <div className="editor-body">
                  <div className="skeleton" style={{ height: inkPageHeight }} />
                  <p className="muted" role="status" style={{ marginTop: 10 }}>{t('verdict.warmingUp')}</p>
                </div>
              )}
            </div>
            {awInput && writeMode && awModel && !inkPageOn && (
              <React.Suspense fallback={null}>
                <AnnotatedWorkingPart part="comments" input={awInput} />
              </React.Suspense>
            )}
          </div>
          </>
        )}

        {/* Scratch: rough work that is kept with the attempt but never marked. */}
        {showScribble && !resolved && (
          <div className="scratch">
            <div className="scratch-head">
              <span className="scratch-title">{t('verdict.scratch')}</span>
              <span className="scratch-tag">{t('verdict.scratchNotMarked')}</span>
              <span className="scratch-note">{t('verdict.scratchNote')}</span>
              <span style={{ flex: 1 }} />
              <button className="icon-btn" aria-label={t('verdict.undoScribble')} onClick={() => scribbleRef.current?.undo()}><Icon name="undo" /></button>
              <button className="icon-btn" aria-label={t('verdict.clearScribble')} onClick={() => scribbleRef.current?.clear()}><Icon name="clear" /></button>
            </div>
            <InkCanvas ref={scribbleRef} height={200} guides={false} ariaLabel={t('verdict.scribblePad')} />
          </div>
        )}

        {/* AI tutor: three levels of help, lazy-loaded on first use. It sits with
            the work it is about, and never during a placement check. */}
        {!resolved && tutorEnabled && !diagnostic && (
          <div className="tutor-launch-row no-print">
            <button type="button" className={`btn btn-ghost btn-sm tutor-launch ${showTutor ? 'on' : ''}`}
              aria-expanded={showTutor} aria-label={t('tutor.helpLabel')} data-tutor-launch
              onClick={() => setShowTutor(v => !v)}>
              {t('tutor.help')}
            </button>
            {/* Help and "What went wrong?" are one row of quiet actions. */}
            {showDiagnoseButton({ tutorEnabled, diagnostic, resolved, res: state.res, gradedRetry }) && !crossShown && MistakeDiagnosis && (() => {
              const key = String(attempt?.submissionId || judged?.revision || question.id);
              return (
                <button type="button" className={`btn btn-ghost btn-sm tutor-launch ${diagnoseFor === key ? 'on' : ''}`}
                  aria-expanded={diagnoseFor === key} data-tutor-diagnose
                  onClick={() => setDiagnoseFor(diagnoseFor === key ? null : key)}>
                  {t('tutor.diagnose.button')}
                </button>
              );
            })()}
            {tutorUsed > 0 && <span className="muted" style={{ marginLeft: 8, fontSize: 13 }}>{t('tutor.helpUsed', { count: tutorUsed, n: tutorUsed })}</span>}
          </div>
        )}
        {showTutor && !resolved && tutorEnabled && !diagnostic && TutorHelp && (
          <TutorBoundary fallback={t('tutor.unavailable')}>
            <React.Suspense fallback={<div className="hintbox" role="status"><Working pending />{t('tutor.asking')}</div>}>
              <TutorHelp
                question={{ ...question, tutorLevel: tutorUsed }}
                work={{
                  lines: (isWorking || workingOpen) && working ? working.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 40).map(l => l.slice(0, 400)) : [],
                  typed: isMcq ? '' : String(answer || '').slice(0, 300)
                }}
                locale={language === 'hi' ? 'hi' : 'en'}
                onUsed={level => setTutorUsed(u => Math.max(u, level))}
                startedAt={startRef.current}
                onResolved={r => {
                  // Level 3 ends the question like Reveal, and only as the
                  // server's own committed reveal.
                  if (serverRevealReceipt(r)) settleReveal(r);
                  else refuseCheck(new Error(gradingReceiptMismatch(language)), 'tutor');
                }}
                onRefused={e => refuseCheck(e, 'tutor')}
                onClose={() => setShowTutor(false)}
              />
            </React.Suspense>
          </TutorBoundary>
        )}

        {/* "What went wrong?" — where a wrong line or answer is shown, and only
            with the tutor on. It explains the engine's verdict; the mark above
            is the engine's and does not move (src/tutor/diagnoseGate.js). */}
        {showDiagnoseButton({ tutorEnabled, diagnostic, resolved, res: state.res, gradedRetry }) && !crossShown && MistakeDiagnosis && (() => {
          const attemptKey = String(attempt?.submissionId || judged?.revision || question.id);
          const judgedLines = (attempt?.lines?.length ? attempt.lines : judged?.lines) || [];
          const lines = (judgedLines.length ? judgedLines : (working ? working.split('\n') : []))
            .map(l => String(typeof l === 'string' ? l : l?.text ?? '').trim()).filter(Boolean).slice(0, 40).map(l => l.slice(0, 400));
          const open = diagnoseFor === attemptKey;
          return (
            <>
              {!(!resolved && tutorEnabled && !diagnostic) && (
                <div className="tutor-launch-row no-print">
                  <button type="button" className={`btn btn-ghost btn-sm tutor-launch ${open ? 'on' : ''}`}
                    aria-expanded={open} data-tutor-diagnose
                    onClick={() => setDiagnoseFor(open ? null : attemptKey)}>
                    {t('tutor.diagnose.button')}
                  </button>
                </div>
              )}
              {open && (
                <TutorBoundary fallback={t('tutor.unavailable')}>
                  <React.Suspense fallback={<div className="hintbox" role="status"><Working pending />{t('tutor.diagnose.asking')}</div>}>
                    <MistakeDiagnosis
                      questionId={question.id}
                      work={{ lines, typed: isMcq ? '' : String(answer || '').slice(0, 300) }}
                      finalAnswer={finalAnswerStatus(state.res)}
                      lineInput={awInput}
                      locale={language === 'hi' ? 'hi' : 'en'}
                      onUsed={level => setTutorUsed(u => Math.max(u, level))}
                      onClose={() => setDiagnoseFor(null)}
                    />
                  </React.Suspense>
                </TutorBoundary>
              )}
            </>
          );
        })()}

        <div style={SR_ONLY} role="status" aria-live="polite" aria-atomic="true">{verdictSpeech}</div>

        {/* ── Feedback, attached to the work ── */}
        {/* A result recovered for an earlier press: say which answer it is for. */}
        {typeof state.res?.earlierAnswer === 'string' && !state.res?.technical && (
          <div className="verdict-next" role="status" data-earlier-submission>{earlierSubmissionNotice(language, state.res.earlierAnswer, resolved)}</div>
        )}
        {state.phase === 'retry' && (
          <div className={`verdict ${previousAttempt ? 'verdict-previous' : technicalRetry ? 'verdict-technical' : invalidRetry ? 'verdict-bad verdict-unsure' : 'verdict-bad'}`}
            data-verdict-of={previousAttempt ? 'previous-attempt' : gradedRetry ? 'this-page' : undefined}>
            <span className="verdict-ico">
              <Icon name={previousAttempt ? 'clock' : technicalRetry ? 'alert' : invalidRetry ? 'uncertain' : 'correction'} />
              {/* The state is said in words, not only by the icon's colour. */}
              {technicalRetry && <span className="sr-only">{t('verdict.notCheckedLabel')}</span>}
            </span>
            <div>
              {checkRefused ? (
                /* An unchecked submission: the reason and the way through it.
                   No verdict, marks, XP or solution exist for it. */
                <CheckRefusal kind={checkRefused} user={user} refreshUser={refreshUser}
                  signInReady={checkSignInReady} signInWaitText={inkRecoveryCopy.saveFirst} busy={busy}
                  onRetry={retryActionFor(state.res.via) === 'reveal' ? () => reveal(true)
                    : retryActionFor(state.res.via) === 'skip' ? () => dontKnow()
                    : retryActionFor(state.res.via) === 'submit' ? () => submit() : null}
                  onRestart={diagnostic?.onRestart || null}
                  nextLabel={replaceArmed ? t('check.draftConfirmAction') : null}
                  onNext={checkRefused === 'new-question' && !diagnostic ? replaceQuestion : onNext ? () => onNext() : null} />
              ) : state.res?.readerBlock ? (
                /* The page was not read, so it was not checked: the reader's
                   own reason, when it lifts, and the two ways forward. */
                <div data-reader-block={state.res.readerBlock.kind}>
                  <div className="verdict-title">{t('verdict.readerNotCheckedTitle')}</div>
                  <div className="verdict-body">
                    {t(state.res.viaInk ? state.res.readerBlock.inkKey : state.res.readerBlock.key, { time: retryClock(state.res.readerBlock.retryAt, language, user), when: retryWhen(state.res.readerBlock.retryAt, language, user) })}{' '}
                    <span className="muted">{t('verdict.readerNotCheckedNote')}</span>
                  </div>
                  <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {state.res.readerBlock.manualRetry && (
                      <button type="button" className="btn btn-ghost btn-sm" data-reader-retry disabled={busy}
                        onClick={() => { resumeReaderNow(); submit(); }}>{t('common.tryAgain')}</button>
                    )}
                    <button type="button" className="btn btn-quiet btn-sm" data-type-instead onClick={() => { setState({ phase: 'answering' }); flipMode('type'); }}>{t('verdict.typeInstead')}</button>
                  </div>
                  {/* Today's marked-work allowance is used: a value moment. The
                      placement check is onboarding, so it never offers. */}
                  {state.res.readerBlock.kind === 'allowance' && <UpgradeNote moment="marked-work-allowance" context={{ signUp: !!diagnostic }} />}
                </div>
              ) : previousAttempt ? (
                /* The page has changed since this was marked. The earlier
                   result is kept, said as the earlier attempt's, and nothing
                   on the page now is described as checked. */
                <>
                  {/* One sentence, placed with the result (owner, 18 Nov 2026). */}
                  <div className="verdict-body" data-new-work-unchecked>{t(state.res?.invalid ? 'verdict.previousAttemptUnreadOne' : 'verdict.previousAttemptOne')}</div>
                </>
              ) : (
                <>
                  <div className="verdict-title">{state.res?.conflict ? t('verdict.alreadyFinishedTitle') : t(technicalRetry ? 'verdict.notSubmittedTitle' : invalidRetry ? 'verdict.unreadable' : 'verdict.notQuite')}</div>
                  <div className="verdict-body">
                    {state.res?.conflict
                      ? <span className="muted">{state.res.feedback}</span>
                      : technicalRetry
                      ? <>{t('verdict.workIsSafe')} <span className="muted">{state.res.feedback}</span></>
                      : invalidRetry && answerGuidance
                      ? <span data-final-answer-verdict>{t(answerGuidance.titleKey)} {t(answerGuidance.bodyKey)}{answerGuidance.workingKey ? ' ' + t(answerGuidance.workingKey) : ''}</span>
                      : markedLineFix && /checked when this question is finished/.test(String(state.res.feedback || '')) ? null
                      : <MathText text={state.res.feedback || t('verdict.oneMoreGo')} />}
                  </div>
                  {/* CTO ruling 19 Nov 2026: after EVERY submit the page speaks. A wrong first try carries no per-line verdict (the server
                      withholds it: a line's verdict would test a candidate answer), but it does say which lines were not read, and how Pri
                      read the page is on demand, with a correction that is marked again as the second try. */}
                  {gradedRetry && !state.res?.invalid && !technicalRetry && Array.isArray(judged?.lines) && judged.lines.length > 0 && state.res?.reading && (
                    <OpenTryReading t={t} texOf={texOf} lines={judged.lines.map(l => (typeof l === 'string' ? l : String(l?.text ?? '')))}
                      unread={(state.res.reading.excludedLines || []).map(i => i + 1)}
                      onCorrect={writeMode && !busy ? (i, text) => { inkControlRef.current?.correct?.(i, text); setTimeout(() => pressMark(), 0); } : null} />
                  )}
                </>
              )}
              {attemptViaInk && !checkRefused && !previousAttempt && <div className="eval-provenance" data-provenance="handwriting" style={{ padding: '6px 0 0', border: 0 }}>{t('verdict.readByAiMarkedByEngine')}</div>}
              {!previousAttempt && state.res?.authoritative !== true && state.res?.partial &&
                <div className="muted" style={{ marginTop: 6, fontSize: 13.5 }}>{state.res.partial.note}</div>}
              {!previousAttempt && state.res?.authoritative !== true && state.res?.partial && <LostMarks lost={state.res.partial.lost} res={state.res} t={t} />}
              {!previousAttempt && state.res.stepReport && <StepReport report={state.res.stepReport} />}
              {!previousAttempt && !checkRefused && !state.res?.readerBlock && <div className="verdict-next">{state.res?.conflict ? t('verdict.nextAfterConflict') : t(technicalRetry ? 'verdict.nextTechnical' : invalidRetry ? 'verdict.nextUnreadable'
                : markedLineFix ? 'verdict.nextFix' : 'verdict.nextTryAgain')}</div>}
            </div>
          </div>
        )}

        {firstBad && !awModel && (
          <div className="ink-comments">
            <div className="ink-comment bad">
              <div className="ic-head">{t('verdict.lookHere')}<span className="ic-line">{t('verdict.onLine', { n: firstBad.line })}</span></div>
              {firstBad.engine ? <EngineComment text={firstBad.text} /> : firstBad.text}
            </div>
            {cloudWorkingNote && (
              <div className={`ink-comment ${cloudWorkingNote.tone === 'break' ? 'bad' : 'note'}`}>
                <div className="ic-head">{t(cloudWorkingNote.tone === 'break' ? 'verdict.whereItBreaks' : cloudWorkingNote.tone === 'maybe' ? 'verdict.possibly' : 'verdict.yourAlgebra')}</div>
                {cloudWorkingNote.text}
                {cloudMisconception && (
                  <div className="diagnosis-named" data-misconception={cloudMisconception.named.id} data-status={cloudMisconception.status}>
                    <b>{t(cloudMisconception.status === 'confirmed' ? 'verdict.lineMisconception' : 'verdict.possibleMisconception',
                      { n: cloudMisconception.line, name: t(cloudMisconception.named.name) })}</b>
                    <div>{t(cloudMisconception.named.explain)}</div>
                  </div>
                )}
              </div>
            )}
            {otherComments.length > 0 && (
              <details className="ink-comments-more">
                <summary>{t('verdict.moreNotes', { count: otherComments.length, n: otherComments.length })}</summary>
                {otherComments.map((c, i) => (
                  <div key={i} className={`ink-comment ${c.kind}`} style={{ marginTop: 8 }}>
                    <div className="ic-head">{t('verdict.mistake')}<span className="ic-line">{t('verdict.onLine', { n: c.line })}</span></div>
                    {c.engine ? <EngineComment text={c.text} /> : c.text}
                  </div>
                ))}
              </details>
            )}
          </div>
        )}
        {(!firstBad || awModel) && cloudWorkingNote && (
          <div className="ink-comments">
            <div className={`ink-comment ${cloudWorkingNote.tone === 'break' ? 'bad' : 'note'}`}>
              <div className="ic-head">{t(cloudWorkingNote.tone === 'break' ? 'verdict.whereItBreaks' : cloudWorkingNote.tone === 'maybe' ? 'verdict.possibly' : 'verdict.yourAlgebra')}</div>
              {cloudWorkingNote.text}
              {cloudMisconception && (
                <div className="diagnosis-named" data-misconception={cloudMisconception.named.id} data-status={cloudMisconception.status}>
                  <b>{t(cloudMisconception.status === 'confirmed' ? 'verdict.lineMisconception' : 'verdict.possibleMisconception',
                    { n: cloudMisconception.line, name: t(cloudMisconception.named.name) })}</b>
                  <div>{t(cloudMisconception.named.explain)}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {resolved && (
          <>
            {answerLines.length > 0 && mode === 'photo' && !isMcq && (
              <div className="your-answer">
                <div className="sc-label">{t('verdict.yourAnswer')}</div>
                {answerLines.map((l, i) => (
                  <div className="ya-line" key={i}><MathText text={`$${texOf(l)}$`} /></div>
                ))}
                {photo && <div className="photo-thumb" style={{ marginTop: 8 }}><img src={photo} alt={t('verdict.attachedWorking')} /></div>}
              </div>
            )}

            <div className={`eval-card${instrumentScore ? ' in-has-score' : ''}`} data-outcome={verdictGood ? 'correct' : res.revealed ? 'revealed' : 'incorrect'}>
              {/* v1.1 instrument: the score card (design s4 .score). A visual
                  duplicate of the head below, which stays for assistive tech:
                  the figure is the server's receipt, nothing else. */}
              {instrumentScore && (
                <div className="in-score" aria-hidden="true" data-score-dial={`${shownGrade.awarded}/${shownGrade.possible}`}>
                  <span className="in-dial">
                    <svg viewBox="0 0 68 68" focusable="false">
                      <circle cx="34" cy="34" r="29" fill="none" className="in-dial-tr" strokeWidth="5" />
                      <circle cx="34" cy="34" r="29" fill="none" className="in-dial-v" strokeWidth="5" strokeLinecap="round"
                        pathLength="100" strokeDasharray="100 100" strokeDashoffset={100 - Math.round((shownGrade.awarded / shownGrade.possible) * 100)} />
                    </svg>
                    <b>{shownGrade.awarded}/{shownGrade.possible}<small>{t('inst.dialMarks')}</small></b>
                  </span>
                  <span className="in-score-s1">{t(verdictGood ? 'verdict.correct' : res.revealed ? 'verdict.revealed' : 'verdict.notThisTime')}</span>
                  <span className="in-score-s2">
                    {t('inst.scoreSub')}
                    {helpUsed > 0 && <> · {t('verifiedMarks.beforeHints')}</>}
                  </span>
                </div>
              )}
              {/* With the score card above, the head is not drawn twice: it stays in the markup for the layout tests but is hidden from sight (CSS) and from assistive tech, which hear the one announcement in the status line. */}
              <div className="eval-head" aria-hidden={instrumentScore ? 'true' : undefined}>
                <span className="eval-title">
                  <Icon name={verdictGood ? 'check' : 'correction'} />
                  {t(verdictGood ? 'verdict.correct' : res.revealed ? 'verdict.revealed' : 'verdict.notThisTime')}
                </span>
                <span className="eval-marks">
                  {shownGrade
                    ? t('verdict.marksOutOf', { earned: shownGrade.awarded, total: shownGrade.possible })
                    : diagnostic && serverAuthoritative ? null
                    : <span data-grade-unavailable>{numericalGradeUnavailable(language)}</span>}
                  {shownGrade && helpUsed > 0 && <small> · {t('verifiedMarks.beforeHints')}</small>}
                </span>
              </div>
              <div className="eval-body">
                {res.feedback && !verdictGood && <div><MathText text={res.feedback} /></div>}
                {res.partial && !verdictGood &&
                  (!serverAuthoritative || showCommittedMethodAwardNote(res, committedGrade)) &&
                  <div className="muted" style={{ marginTop: 6, fontSize: 13.5 }}>{res.partial.note}</div>}
                {res.partial && !verdictGood &&
                  (!serverAuthoritative || showCommittedMethodAwardNote(res, committedGrade)) &&
                  <LostMarks lost={res.partial.lost} res={res} t={t} />}
                {/* The answer that was marked is the one the student confirmed. */}
                {judged?.viaInk && !isWorking && !res.revealed && String(judged.answer).trim() !== '' && (
                  <div data-submitted-answer={judged.answer}>
                    {t('verdict.yourAnswerIs')} <b><MathText text={`$${texOf(judged.answer)}$`} /></b>
                    {transcriptDiffers && <div className="muted" data-transcript-not-answer style={{ fontSize: 13.5 }}>{t('verdict.transcriptNotAnswer')}</div>}
                  </div>
                )}
                {/* Said only from the server's step report of the lines that
                    were submitted. A right answer is never evidence about the
                    working: with no report, the working was not checked. */}
                {workEvidenceCopy && (
                  <div data-working-evidence={workEvidence.kind}>{t(workEvidenceCopy.key, workEvidenceCopy.vars)}</div>
                )}
                {/* Which steps of the worked solution are nowhere on the page (the server's finding; feedback only). */}
                {workEvidence && !verdictGood && Array.isArray(res?.stepReport?.missing) && res.stepReport.missing.length > 0 && (
                  <div data-working-missing={res.stepReport.missing.length}>{t('verdict.workingMissing', { count: res.stepReport.missing.length, n: res.stepReport.missing.length, steps: missingStepsPhrase(res.stepReport.missing, t, language) })}</div>
                )}
                {!verdictGood && res.solution && !isSketch && (
                  <div className="eval-expected">{t('verdict.expected')} <b><MathText text={answerToTex(res.solution.answerText)} /></b></div>
                )}
                {awInput && (
                  <React.Suspense fallback={null}>
                    <AnnotatedWorkingPart part={writeMode || photoPageOn ? 'evaluation' : 'both'} input={awInput} onModel={setAwModel} />
                  </React.Suspense>
                )}
                {/* A scheme-paid reply (the author-approved scheme or the generic rule) always shows its criteria table and label, whatever the working's shape:
                    typed, ink or photo. The table is drawn only if it is approved at its digest and adds up to the server's mark (criteriaTableModel.js). */}
                {res.methodScheme?.paid === true && res.methodCriteria && !res.revealed && (
                  <React.Suspense fallback={null}>
                    <SchemeTable criteria={res.methodCriteria} mark={{ awarded: res.marksEarned, possible: res.marksPossible }} report={res.stepReport} />
                  </React.Suspense>
                )}
                {res.stepReport && !awModel && <StepReport report={res.stepReport} instrument={INSTRUMENT} correctAnswer={!verdictGood && !res.revealed ? res.solution?.answerText : null} />}
                {/* Only display the matched server receipt after resolution. */}
                {serverAuthoritative && shownGrade && <VerifiedMarkBreakdown result={res} grade={shownGrade} />}
                {boardAward && (
                  <div className="board-award" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--hairline)' }}>
                    {/* The header above already states the total. It is repeated here
                        only when there is more than one step to add up. */}
                    <div className="spread" style={{ alignItems: 'baseline' }}>
                      <span className="sc-label" style={{ margin: 0 }}>{t('verdict.markedStepByStep')}</span>
                      {boardAward.rows.length > 1 && <b style={{ fontVariantNumeric: 'tabular-nums' }}>{boardAward.awarded} / {boardAward.total}</b>}
                    </div>
                    {boardAward.rows.map((row, i) => (
                      <div key={i} className="set-row" style={{ paddingTop: 5, paddingBottom: 5 }}>
                        <span className="set-k" style={{ fontWeight: 400 }}>
                          <span aria-hidden="true" style={{ marginRight: 7, color: row.earned === row.outOf ? 'var(--good)' : 'var(--correction)' }}>
                            <Icon name={row.earned === row.outOf ? 'check' : 'correction'} size={14} />
                          </span>
                          {row.labelKey ? t(row.labelKey) : row.label}
                          {row.why && <span className="muted" style={{ display: 'block', fontSize: 12, marginTop: 2, marginLeft: 20 }}>{row.whyKey ? t(row.whyKey, { unit: '', ...(row.whyVars || {}), rule: row.whyVars?.ruleKey ? t(row.whyVars.ruleKey) : '' }) : row.why}</span>}
                        </span>
                        <span className="set-v" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          <span className="sr-only">{t('verdict.rowMarks', { earned: row.earned, total: row.outOf })} </span>{row.earned}/{row.outOf}
                        </span>
                      </div>
                    ))}
                    <p style={{ marginTop: 8, fontSize: 13 }}>{(() => {
                      const line = marksSentenceKey(boardAward);
                      return line ? t(line.key, { awarded: line.vars.awarded, total: line.vars.total, count: line.vars.count, n: line.vars.n }) : null;
                    })()}</p>
                    <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>{t('verdict.boardStyleNote')}</p>
                  </div>
                )}
              </div>
              {diagnostic && <p className="muted" style={{ margin: '0 18px', fontSize: 12.5 }}>{t('placement.cardNote')}</p>}
              {/* A repeat is marked like any answer but earns nothing; said
                  here so the missing XP is not a mystery. */}
              {!diagnostic && res.repeat === true && (
                <p className="muted" data-repeat-note style={{ margin: '0 18px 12px', fontSize: 12.5 }}>{t('verdict.repeatNote')}</p>
              )}
              {/* Only legacy device-graded results may claim on-device marking.
                  Online grade receipts must not be mislabeled to the learner. */}
              {!serverAuthoritative && (
                <div className="eval-disclaimer" style={{ paddingBottom: attemptViaInk ? 4 : 12 }}>{t('verdict.markedOnDevice')}</div>
              )}
              {attemptViaInk && <div className="eval-provenance" data-provenance="handwriting" style={{ border: 0 }}>{t('verdict.readByAiMarkedByEngine')}</div>}
            </div>

            {!split && solutionBody && (verdictGood ? (
              <details className="solution-panel">
                <summary><Icon name="compare" size={16} />{t('verdict.anotherMethod')}</summary>
                {solutionBody}
              </details>
            ) : (
              <section className="solution-panel" aria-label={t('verdict.workedSolution')}>
                <div className="solution-panel-title">{t('verdict.workedSolution')}</div>
                {solutionBody}
              </section>
            ))}

          </>
        )}

        {!resolved && (unmarkable || replaceArmed || replaceNote) && (
          <div className="ink-account-recovery" data-check-unmarkable={unmarkable?.kind || 'expired'} role="group"
            aria-label={t('check.newQuestionTitle')} style={{ margin: '12px 0 0' }}>
            {/* Said before the student invests work: this copy of the question
                was never the server's, so it cannot be marked — and what can. */}
            {unmarkable && <p>{t(unmarkable.bodyKey)}</p>}
            {replaceArmed && <p role="status" data-check-replace-confirm>{t('check.draftConfirm')}</p>}
            {replaceNote && !replaceArmed && <p role="status" data-check-replace-note>{t('check.draftStillUnmarkable')}</p>}
          </div>
        )}

        {accountNeeded && (
          <div className="ink-account-recovery" data-check-needs-account role="group"
            aria-label={t('check.signInAction')} style={{ margin: '12px 0 0' }}>
            <p>{t('check.needsAccount')}</p>
            <CheckSignIn user={user} refreshUser={refreshUser}
              ready={checkSignInReady} waitText={inkRecoveryCopy.saveFirst} />
          </div>
        )}

        {narrowLadder && (
          <div className="in-hintrow no-print" data-hint-row="">
            <div className="in-hintrow-head">
              <span className="in-meter" aria-hidden="true">{ladderRungs.map((r, i) => <i key={r} className={i < hintLevel ? 'is-used' : undefined} />)}</span>
              <span className="in-hintrow-label">{t('inst.ladderHead', { used: rungLevelUsed, total: ladderRungs.length })}</span>
              <button type="button" className="btn btn-quiet in-hintrow-all" 
                onClick={(e) => { sheetOpener.current = e.currentTarget; setHintSheet(true); }}>{t('inst.allHints')}</button>
            </div>
            {!resolved && nextRung && (() => {
              const i = HINT_RUNGS.indexOf(nextRung);
              const solution = nextRung === 'solution';
              const label = solution
                ? (solutionRungArmed ? t('verdict.rungSolutionConfirm') : t('verdict.rungSolutionTitle'))
                : rungOpenText(i + 1, nextRung);
              const cost = rungCostText(nextRung);
              return (
                <button type="button" className="btn btn-ghost in-hintrow-next"
                  data-hint-rung-open={nextRung} disabled={busy} aria-label={label} onClick={getHint}>
                  <b>{solution && solutionRungArmed ? t('verdict.rungSolutionConfirmShort') : t(RUNG_KEY[nextRung])}</b>
                  <small>{cost}</small>
                </button>
              );
            })()}
          </div>
        )}
        {narrowLadder && hintSheet && (
          <>
            <button type="button" className="in-hintsheet-scrim" aria-label={t('nav.close')} tabIndex={-1} onClick={closeHintSheet} />
            <div className="in-hintsheet" ref={hintSheetRef} role="dialog" aria-modal="true" aria-label={t('verdict.hints')}
              onTouchStart={(e) => { sheetTouchY.current = e.touches[0].clientY; }}
              onTouchEnd={(e) => { if (e.changedTouches[0].clientY - sheetTouchY.current > 60 && e.currentTarget.scrollTop < 1) closeHintSheet(); }}>
              {renderLadder(true)}
              <button type="button" className="btn btn-quiet in-hintsheet-close" data-hint-sheet-close onClick={closeHintSheet}>{t('nav.close')}</button>
            </div>
          </>
        )}

        {/* A worked-solution question's solution: his steps and what a marker looks for, as information. No mark, no tick box, nothing stored. */}
        {worked && workedRes && (
          <React.Suspense fallback={null}>
            <WorkedSolution res={workedRes} lines={workedLines} />
          </React.Suspense>
        )}

        {/* Page furniture the host adds under the work (Practice's recent attempts): above the action bar, so the bar stays the last thing on the page. */}
        {belowWork}

        {/* ── One obvious next move; everything else stays reachable and quiet ── */}
        <div className="ws-actions editor-foot no-print">
          <span className="status-line" data-state={statusState} data-work-state={workState} data-work-vocab={vocab.state || undefined} role="status" aria-live="polite">
            {statusState !== 'idle' && <span className="status-mark" aria-hidden="true"><Working pending={statusState === 'working'} />{statusState !== 'working' && <span className="dot" />}</span>}
            {writeMode && shownAnswerLine && !inkStale && !cloudPending && !(resolved && cardShowsAnswer) && saveState !== 'failed' && saveState !== 'saving'
              ? <span className="ws-answer-preview muted">{t('verdict.yourAnswerIs')} <MathText text={`$${texOf(String(shownAnswerLine).replace(/^\s*[=≈]\s*/, ''))}$`} /></span>
              : resolved && serverAuthoritative && statusText
                /* The verdict word is already on the page in the score card; the live region still announces it, once, to a screen reader. */
                ? <span className="sr-only" data-verdict-announcement>{statusText}{instrumentScore ? ` ${t('verdict.marksOutOf', { earned: shownGrade.awarded, total: shownGrade.possible })}` : ''}</span>
                : statusText}
            {/* Handwriting is read only by the server reader (#316); say so where the work is submitted. */}
            {writeMode && !isMcq && (
              <span className="ws-read-by">{String(inkResult?.engine || '').startsWith('cloud') ? t('verdict.inkReadByServer') : autoReadOn ? t('ink.footerAuto') : t('verdict.inkReadByServerPending')}</span>
            )}
          </span>
          {INSTRUMENT && writeMode && !resolved && touchDevice && (
            <span className="in-wbar-note" aria-hidden="true">{t('inst.wbarNote')}</span>
          )}
          {/* "Check this line so far": the server's Step Check of the lines read,
              naming a step of the method — never a value, never a mark. Help,
              charged like a tutor level; two per question; tutor on only. */}
          {showLineCheckButton({ tutorEnabled, diagnostic, writeMode, resolved, hasLines: !!inkResult?.lines?.length && !inkStale, checksLeft: lineCheck?.checksLeft ?? 2 }) && (
            <span className="ws-line-check no-print">
              <button type="button" className="btn btn-ghost btn-sm" data-line-check disabled={lineCheckBusy}
                onClick={async () => {
                  setLineCheckBusy(true);
                  try {
                    const lines = (inkResult?.lines || []).map(l => String(typeof l === 'string' ? l : l?.text ?? '').trim()).filter(Boolean).slice(0, 40);
                    const r = await api.post(`/practice/${question.id}/tutor/line-check`, { lines, locale: language === 'hi' ? 'hi' : 'en' });
                    if (Number.isInteger(r?.tutorLevel)) setTutorUsed(u => Math.max(u, r.tutorLevel));
                    setLineCheck({ message: r?.lineCheck?.message || null, key: 'tutor.lineCheck.unavailable', status: r?.lineCheck?.status || 'none', checksLeft: r?.checksLeft ?? lineCheck?.checksLeft ?? 2 });
                  } catch (e) {
                    setLineCheck({ message: null, key: e?.code === 'LINE_CHECK_LIMIT' ? 'tutor.lineCheck.limit' : 'tutor.lineCheck.unavailable', status: 'none', checksLeft: e?.code === 'LINE_CHECK_LIMIT' ? 0 : (lineCheck?.checksLeft ?? 2) });
                  } finally { setLineCheckBusy(false); }
                }}>
                <Working pending={lineCheckBusy} />{lineCheckBusy ? t('tutor.lineCheck.asking') : t('tutor.lineCheck.button')}
              </button>
            </span>
          )}
          {StepCoachLive && coaching && (
            <React.Suspense fallback={null}>
              <StepCoachLive questionId={question.id} inkResult={inkResult} onChange={setLiveCoach} />
            </React.Suspense>
          )}
          {writeMode && liveCoachFinal && (
            <span className="ws-line-check-result muted" role="status" data-step-coach-final>{t('ink.coachPressCheck')}</span>
          )}
          {writeMode && !resolved && (lineCheck?.message || lineCheck?.key) && (
            <span className="ws-line-check-result muted" role="status" data-line-check-status={lineCheck.status}>{lineCheck.message || t(lineCheck.key)}</span>
          )}
          {submitReasonKey && (
            <span className="ws-submit-reason muted" id={`submit-reason-${question.id}`} role="status" data-submit-reason={submitReasonKey}>{t(submitReasonKey)}</span>
          )}
          <div className="ws-actions-btns">
            {/* A save that failed is said as one and can be tried again here,
                whatever the input mode. The work itself is still on the page. */}
            {workState === 'save-failed' && (
              <button type="button" className="btn btn-quiet" data-save-retry data-ink-save-retry={writeMode ? '' : undefined}
                onClick={retrySave}>{t('verdict.saveRetry')}</button>
            )}
            {/* v1.1 instrument footer (design s4 .wbar): Hint opens the next
                rung (getHint, as H and the bulb do); Reset is the page's Clear,
                which the toolbar can still undo. */}
            {INSTRUMENT && ladderOffered && nextRung && !resolved && (
              (() => {
                // The last rung reveals the solution (no marks): it says so, and
                // its second press reads as a confirmation, exactly as the bulb.
                const solution = nextRung === 'solution';
                const label = solution
                  ? (solutionRungArmed ? t('verdict.rungSolutionConfirm') : t('verdict.rungSolutionTitle'))
                  : rungOpenText(hintLevel + 1, nextRung);
                return (
                  <button type="button" className={`btn btn-quiet hint-bulb in-wbar-hint${solution && solutionRungArmed ? ' on is-armed' : ''}`}
                    data-wbar-hint={nextRung} data-hint-rung={nextRung} data-armed={solution && solutionRungArmed ? 'true' : undefined}
                    disabled={busy} title={label} aria-label={label} aria-keyshortcuts="H" onClick={getHint}>
                    <Icon name="hint" size={16} />
                    {solution ? (solutionRungArmed ? t('verdict.rungSolutionConfirmShort') : t(RUNG_KEY.solution)) : t('inst.hint')}
                  </button>
                );
              })()
            )}
            {INSTRUMENT && writeMode && !resolved && inkHasStrokes && (
              <button type="button" className="btn btn-quiet in-wbar-reset" data-wbar-reset disabled={busy}
                aria-label={t('ink.clearLabel')} onClick={() => inkControlRef.current?.clear?.()}>{t('inst.reset')}</button>
            )}
            {!resolved && diagnostic && (
              <button className="btn btn-quiet" onClick={dontKnow} disabled={busy}>{t('placement.dontKnow')}</button>
            )}
            {/* On a wide screen the footer Hint on the last rung and "Show solution" do the same thing (the server reveals the solution and spends the attempt, after a second press), so only the rung is offered then; it names the reveal. On a phone "Show solution" lives under More and stays. */}
            {!resolved && !diagnostic && !unmarkable && !worked && !(INSTRUMENT && ladderOffered && nextRung === 'solution' && !narrow) && (() => {
              const showBtn = (
                <button className={`btn ${revealArmed ? 'btn-ghost' : 'btn-quiet'}`} onClick={reveal} disabled={busy} aria-live="polite">
                  {revealArmed ? t('verdict.showSolutionConfirm') : t('verdict.showSolution')}
                </button>
              );
              // Phone: Show solution leaves the action row for "More"; its two-press confirmation is unchanged.
              return narrow ? (
                <details className="ws-more" open={revealArmed || undefined}>
                  <summary className="btn btn-quiet">{t('nav.more')}</summary>
                  <div className="ws-more-menu">{showBtn}</div>
                </details>
              ) : showBtn;
            })()}
            {resolved && !diagnostic && <button className="btn btn-quiet redo-chip" onClick={() => onRedo ? onRedo() : onNext?.()}>{t('verdict.redoQuestion')}</button>}
            {/* A placement answer is advanced by the placement page itself. */}
            {replaceArmed && !resolved && (
              <button type="button" className="btn btn-quiet" data-check-replace-cancel onClick={() => setReplaceArmed(false)}>{t('check.draftKeep')}</button>
            )}
            {!(diagnostic && resolved) && primary && (
              <button className="btn btn-primary" data-tour="submit" data-primary-action={unmarkable ? 'replace' : undefined} onClick={primary.run} disabled={primary.disabled} aria-busy={busy || undefined}
                aria-describedby={submitReasonKey ? `submit-reason-${question.id}` : undefined}
                aria-keyshortcuts={instrumentCheckKey ? 'Meta+Enter Control+Enter' : undefined}>
                {instrumentCheckKey && <Icon name="scan" size={16} />}
                {primary.label}
                {instrumentCheckKey && <kbd className="in-kbd" aria-hidden="true">{CHECK_KEY_GLYPH}</kbd>}
              </button>
            )}
          </div>
        </div>
      </section>

      {peekOpen && (
        <>
          <button type="button" className="sheet-scrim" aria-label={t('nav.close')} onClick={() => setPeekOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={t('verdict.questionRegion')} ref={peekRef}>
            <MathText block text={question.prompt} />
            {figure && <div className="q-figure" dangerouslySetInnerHTML={{ __html: figure }} />}
            {question.diagram && <BankFigure serverQuestionId={question.serverQuestionId} diagram={question.diagram} />}
            <div className="sheet-actions"><button className="btn btn-primary" onClick={() => setPeekOpen(false)}>{t('verdict.backToWork')}</button></div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Where the marks went (ledger 3.6): one line per lost mark, naming the line
 * and the rule it broke, rendered from the catalogue keys the server's marker
 * sent so a Hindi-medium student reads it in Hindi. It explains the server's
 * award; it never computes one. Only known key namespaces render.
 */
const LOST_KEY = /^marks\.lost\.[a-zA-Z]+$/;
const RULE_KEY = /^(?:marks\.rule\.[a-zA-Z]+|misconception\.[a-zA-Z]+\.name)$/;
function LostMarks({ lost, res = null, t }) {
  const page = lostMarksForPage({ lost, stepReport: res?.stepReport, markingReportDiffers: res?.markingReportDiffers === true });
  const rows = page.rows.filter(l => l && LOST_KEY.test(String(l.key)));
  if (!rows.length && !page.fromCheckable) return null;
  return (
    <ul className="lost-marks muted" style={{ marginTop: 6, paddingLeft: 18, fontSize: 13 }} aria-label={t('marks.lost.heading')}>
      {page.fromCheckable && <li data-lost-key="marks.lost.fromCheckable">{t('marks.lost.fromCheckable')}</li>}
      {rows.map((l, i) => (
        <li key={i} data-lost-line={l.line} data-lost-key={l.key}>{t(l.key, { ...(l.vars || {}), rule: RULE_KEY.test(String(l.ruleKey)) ? t(l.ruleKey) : '' })}</li>
      ))}
    </ul>
  );
}

function StepReport({ report, instrument = false, correctAnswer = null }) {
  const t = useT();
  if (!report?.lines?.length) return null;
  // The first meaningful break leads, with its diagnosis. Every other line is
  // one tap away rather than competing with it for attention. "Look here" is
  // the FIRST mistake only; a later line that is false on its own is marked as
  // also wrong, and a line that is right on the student's own earlier value
  // (error carried forward) keeps its tick and says so.
  const first = report.lines.findIndex(l => l.status === 'break');
  // The graph compares the first break with the line directly above it, and
  // only when Step Check accepted that line as a step of the working: not a
  // substitution check (`check`), not one branch of a factorisation (`branch`),
  // and with nothing skipped or unread in between — so "this step" is one step.
  const above = first > 0 ? report.lines[first - 1] : null;
  const beforeFirst = above && above.status === 'ok' && above.check !== true && above.branch !== true
    && typeof above.text === 'string' ? above.text : null;
  const line = (l, i) => (
    <React.Fragment key={i}>
      <div className={`stepcheck-line sc-${l.status}${l.status === 'ok' && l.ecf === true ? ' sc-ecf' : ''}`}
        data-stepcheck-line={i} data-stepcheck-status={l.status} data-stepcheck-ecf={l.status === 'ok' && l.ecf === true ? 'true' : undefined}>
        {/* v1.1 instrument: the path's numbered key, coloured from the engine's own status. */}
        {instrument && <span className={`in-step-k is-${l.status === 'ok' ? 'g' : l.status === 'break' ? 's' : 'n'}`} aria-hidden="true" data-step-badge={l.status}>{i + 1}</span>}
        <span aria-hidden="true">{l.status === 'ok' ? '✓' : l.status === 'break' ? '✗' : '·'}</span>
        <span>{l.text}</span>
        {l.status === 'break' && <b style={{ fontFamily: 'var(--font)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{t(i === first ? 'verdict.mistakeIsHere' : 'verdict.alsoWrong')}</b>}
        {l.secondBreak === true && l.status !== 'break' && <b style={{ fontFamily: 'var(--font)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{t('verdict.alsoWrong')}</b>}
        {l.status === 'ok' && l.ecf === true && <b style={{ fontFamily: 'var(--font)', fontSize: 12.5, whiteSpace: 'nowrap' }}>{t('verdict.carriedForward')}</b>}
        {l.note && !l.diagnosis && <span style={{ fontFamily: 'var(--font)', fontWeight: 400, fontSize: 12.5 }}>: <EngineComment text={l.note} /></span>}
      </div>
      {l.diagnosis && <Diagnosis d={l.diagnosis} line={i + 1} />}
      {i === first && typeof beforeFirst === 'string' && typeof l.text === 'string' && (
        <React.Suspense fallback={null}>
          <MistakeGraph prevText={beforeFirst} brokenText={l.text} />
        </React.Suspense>
      )}
      {/* Your line beside the correct one — only at the first break, only
          when that break is the final line (the answer), and only from the
          resolved reply's own answer, which this card already shows. The
          engine does not state a correct value for a line mid-working. */}
      {instrument && i === first && i === report.lines.length - 1 && typeof correctAnswer === 'string' && correctAnswer.trim() !== '' && (
        <div className="in-cmp" data-step-compare>
          <div className="in-cmp-yours"><small>{t('inst.yourLine')}</small><span className="in-cmp-e">{l.text}</span></div>
          <span className="in-cmp-arrow" aria-hidden="true">↵</span>
          <div className="in-cmp-right"><small>{t('inst.correctLine')}</small><MathText text={answerToTex(correctAnswer)} /></div>
        </div>
      )}
    </React.Fragment>
  );
  if (first < 0) {
    return (
      <div className="stepcheck">
        <div className="muted" style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t('verdict.stepCheck')}</div>
        {report.lines.map(line)}
      </div>
    );
  }
  return (
    <div className="stepcheck">
      <div className="muted" style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t('verdict.stepCheck')}</div>
      {line(report.lines[first], first)}
      {report.lines.length > 1 && (
        <details className="stepcheck-more">
          <summary>{t('verdict.showEveryLine', { count: report.lines.length, n: report.lines.length })}</summary>
          {report.lines.map((l, i) => (i === first ? null : line(l, i)))}
        </details>
      )}
    </div>
  );
}

/**
 * The mistake by name. Marking the line is where every other marker stops;
 * this card says which move was made, and the rule that move breaks — so the
 * student leaves with something to change rather than something to re-read.
 */
function Diagnosis({ d, line }) {
  // `t` was once read here without being declared, so the first diagnosis
  // card a student earned threw a ReferenceError instead of rendering.
  const t = useT();
  if (!d) return null;
  // A diagnosis the engine could pin to exactly one move is stated; one where
  // more than one move reproduces the line, or that rests on a counterexample
  // alone, is hedged — the student should weigh it, not obey it.
  const hedged = d.confidence !== 'high';
  // The misconception by its stable ontology name, in the student's language:
  // "Line 3: Sign not changed when a term crossed the =". The engine's own
  // sentence about this line's numbers stays underneath it.
  const named = misconceptionById(d.code);
  const nameLine = named && named.recordable && Number.isInteger(line)
    ? t(hedged ? 'verdict.possibleMisconception' : 'verdict.lineMisconception', { n: line, name: t(named.name) })
    : null;
  return (
    <div className="diagnosis-card" data-confidence={d.confidence || 'medium'} data-misconception={nameLine ? named.id : undefined}>
      <div className="diagnosis-label">{t(d.code === 'counterexample' ? 'verdict.whyItFails' : hedged ? 'verdict.thisLooksLike' : 'verdict.whatWentWrong')}</div>
      {nameLine
        ? <div className="diagnosis-title">{nameLine}</div>
        : <div className="diagnosis-title">{hedged && d.code !== 'counterexample' ? t('verdict.thisLooksLikeTitle', { title: d.title }) : d.title}</div>}
      <div className="diagnosis-body"><EngineComment text={d.message} /></div>
      {nameLine ? <div className="diagnosis-fix">{t(named.explain)}</div> : (d.fix && <div className="diagnosis-fix">{d.fix}</div>)}
    </div>
  );
}

const PDF_REASON_KEY = {
  'too-large': 'verdict.pdfTooLarge', locked: 'verdict.pdfLocked', corrupt: 'verdict.pdfCorrupt', timeout: 'verdict.pdfTimeout'
};

async function attachPhoto(f, setPhoto, onReady, onPdf, onFailed, onWorking) {
  if (!f) return;
  const failed = key => onFailed?.(translate(key));
  // A scanner app hands back a PDF, not a photo. FileReader can reject or
  // abort even after the picker succeeded (device eviction, file permissions).
  // Never strand the student indefinitely in the "Reading…" state.
  if (isPdfFile(f)) {
    if (f.size > MAX_PDF_INPUT_BYTES) { failed('verdict.pdfTooLarge'); return; }
    onWorking?.('opening');
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result || '');
      if (!data.startsWith('data:')) { failed('verdict.pdfUnopenable'); return; }
      onPdf?.(data);
    };
    reader.onerror = reader.onabort = () => failed('verdict.pdfUnopenable');
    try { reader.readAsDataURL(f); } catch { failed('verdict.pdfUnopenable'); }
    return;
  }
  // Every other file goes through the one photo door (ink/photoIntake.js):
  // JPEG, PNG, WebP, AVIF and HEIC/HEIF (converted on the device where the
  // browser cannot open it), EXIF orientation applied, scaled to the upload size.
  onWorking?.(claimsHeic(f) ? 'converting' : 'opening');
  try {
    const out = await intakeImageFile(f);
    setPhoto(out.dataUrl);
    onReady?.(out.dataUrl);
  } catch (error) {
    failed(intakeMessageKey(error));
  }
}

