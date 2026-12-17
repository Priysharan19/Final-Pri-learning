import { playSound } from '../lib/sound.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageLink from '../components/PageLink.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { INSTRUMENT_UI } from '../platform/features.js';
import { pastPapersEnabled } from '../engine/pastPapers.js';
import { cloud, cloudAvailable } from '../platform/cloudTransport.js';
import { onCloudSessionChange } from '../platform/cloudSession.js';
import {
  assignmentProgressSummary, assignmentQuestionTarget, assignmentSessionFromSubmission
} from '../platform/assignmentProgress.js';
import QuestionCard, { SR_ONLY } from '../components/QuestionCard.jsx';
import RecentAttempts from '../components/RecentAttempts.jsx';
import { markTourSeen, tourSeen } from '../lib/firstRunTour.js';
const PracticeTour = React.lazy(() => import('../components/PracticeTour.jsx'));   // on demand: seen once per account
import PriExplain from '../components/PriExplain.jsx';
import FreeCapNotice from '../components/FreeCapNotice.jsx';
import { clearInkDraft, clearPendingSubmission, pendingSubmissionQuestionId, readPendingSubmission } from '../components/practiceRecovery.js';
import { tLater, useT, useTx } from '../i18n/index.js';
import Icon from '../components/Icon.jsx';
import { isContentEmpty, servable, contentEmptySignal } from '../lib/contentServe.js';
import { practiceHref, practiceRequestFromQuery } from '../lib/practiceLinks.js';
import { queueTelemetry } from '../platform/telemetry.js';
import { consumeSessionReceipt } from './practiceSessionReceipt.js';
import { shouldReloadPracticeOnCloudSignIn } from './practiceCloudRecovery.js';
import { BRAND } from '../brand/edition.js';
import Working from '../instrument/Working.jsx';
import { difficultyPair } from '../lib/difficultyText.js';
import DotpointPicker, { DotpointChip } from '../components/DotpointPicker.jsx';
import { useAnnounce } from '../examShell/useAnnounce.js';
import { chapterRowOf, dotpointChoices, readDotpointParam, withDotpoint } from '../lib/practiceDotpoints.js';
import { requestOnEntry } from '../engine/curriculum.js';

// Reuse the existing verified account flow; never create a parallel practice login.
const PracticeAccountRecovery = React.lazy(() => import('../components/CloudAccountPanel.jsx'));

const EMPTY_SESSION = Object.freeze({ answered: 0, correct: 0, xp: 0 });

// A device may change local profiles while this route remains mounted.
// Keep every in-memory question, photo, transcript and recovery ref scoped to
// its owning profile. A cloud session refresh for the SAME local profile must
// not remount the card or discard a Photo awaiting account recovery.
export default function Practice() {
  const { user } = useApp();
  return <ProfilePractice key={String(user?.id ?? 'no-profile')} />;
}

function ProfilePractice() {
  const { user } = useApp();
  const t = useT();
  const tx = useTx();
  const navigate = useNavigate();
  // A natural stopping point: the session that carries today's count across
  // the student's own daily goal says so, once, and offers a way to finish.
  const [sessionDone, setSessionDone] = useState(null);
  const sessionDoneShown = useRef(false);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // A link or saved state that names a `-forms` generator lands on the topic's one entry (engine/curriculum.js).
  const { subtopic, dotpoint: entryDotpoint } = requestOnEntry(params.get('subtopic'), params.get('dotpoint'));
  const dotpoint = entryDotpoint === undefined ? params.get('dotpoint') : String(entryDotpoint);
  // The address names the topic's one entry: an old `-forms` link is rewritten in place (no history entry).
  useEffect(() => {
    if (!params.get('subtopic') || (subtopic === params.get('subtopic') && dotpoint === params.get('dotpoint'))) return;
    const next = new URLSearchParams(params);
    next.set('subtopic', subtopic);
    if (dotpoint != null && dotpoint !== '') next.set('dotpoint', dotpoint);
    setParams(next, { replace: true });
  }, [params, subtopic, dotpoint, setParams]);
  const difficulty = params.get('difficulty');
  const track = params.get('track');
  const taskId = params.get('task');
  // "Past papers only": the PYQ filter Indian students ask for by name. It is a
  // filter, not a preference — when the archive has no past-paper question for
  // the chapter the request is refused with a reason rather than quietly
  // serving an authored one, so the label on the card is always true.
  const pyqOnly = params.get('pyq') === '1';
  // The filter is offered only while past papers are switched on (decision
  // D23: off until a rights opinion exists). An old link with pyq=1 is still
  // read, and the server's refusal then explains itself.
  const pastPapersOn = pastPapersEnabled();
  const assignmentClassId = params.get('classId');
  const assignmentId = params.get('assignment');
  const assignmentMode = !!assignmentClassId && !!assignmentId;
  const [assignmentContext, setAssignmentContext] = useState(null);
  const [assignmentError, setAssignmentError] = useState('');
  const assignmentSubmitted = useRef(false);
  const assignmentTargetReached = useRef(false);
  const assignmentSync = useRef(Promise.resolve());
  const [serve, setServe] = useState(null);
  // The dot points of the topic in the URL, from the same GET /curriculum the home
  // page reads. Offered for the Australian edition only; Indian chapters keep their own path.
  const [chapterRow, setChapterRow] = useState(null);
  useEffect(() => {
    setChapterRow(null);
    if (!subtopic || taskId || assignmentMode || user?.course === 'in') return undefined;
    let live = true;
    api.get('/curriculum').then(c => { if (live) setChapterRow(chapterRowOf(c, subtopic)); }).catch(() => { });
    return () => { live = false; };
  }, [subtopic, taskId, assignmentMode, user?.course]);
  // First visit: the four-note tour, for a signed-in account that has not seen it.
  const [tourOn, setTourOn] = useState(false);
  const penDown = useRef(false);
  useEffect(() => {
    const down = e => { if (e.target?.closest?.('.ink-wrap')) penDown.current = true; };
    const up = () => { penDown.current = false; };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true); };
  }, []);
  const tourReady = !!serve && !assignmentMode && user?.cloudLinked === true;
  useEffect(() => {
    if (!tourReady || tourSeen(user.id)) return undefined;
    const timer = setTimeout(() => {
      // Never interrupt someone who has started an answer: typed text, ink on the
      // page, a pen stroke in progress, or a photo attached. (The empty answer
      // box is focused on arrival, so focus alone says nothing.)
      // A short window (a phone on its side) has no room for a note beside the work.
      if (window.innerHeight < 500) return;
      if (document.querySelector('.qpage[data-has-work="true"]') || penDown.current) return;
      const a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && String(a.value || '') !== '') return;
      if (a?.isContentEditable && String(a.textContent || '').trim() !== '') return;
      setTourOn(true);
    }, 600);
    return () => clearTimeout(timer);
  }, [tourReady, user?.id]);
  const closeTour = useCallback(seen => { if (seen) markTourSeen(user.id); setTourOn(false); }, [user?.id]);
  // v1.1 instrument: the question's number within this visit to Practice
  // (each distinct question shown counts once). Display only.
  const shownCount = useRef({ id: null, n: 0 });
  const currentQuestionRef = useRef(null);
  const handedRef = useRef(location.state?.serve || null);   // a retry handed over from History
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [accountRecoveryOpen, setAccountRecoveryOpen] = useState(false);
  const [pyqAlternatives, setPyqAlternatives] = useState([]);
  // A named difficulty with no authored form: the refusal's own detail — the
  // level asked for and the levels that exist — so the student can choose.
  const [difficultyGap, setDifficultyGap] = useState(null);
  const [capped, setCapped] = useState(null);
  const [session, setSession] = useState({ ...EMPTY_SESSION });
  const sessionRef = useRef({ ...EMPTY_SESSION });
  const seenSessionAttempts = useRef(new Set());
  const loading = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // An empty path is a deliberate state, not an error to retry: it is shown
  // once, with a way out, and reported as a low-cardinality signal.
  // Read through a ref so the request callbacks below do not change identity
  // (and re-request) when the language or profile label changes.
  const emptyContext = useRef({});
  emptyContext.current = { t, track: track || user.indiaTrack || null, grade: user.year };
  const noteEmpty = useCallback((code) => {
    const { track: tr, grade } = emptyContext.current;
    const signal = contentEmptySignal({ code, track: tr, grade });
    try { queueTelemetry(signal.type, signal.options); } catch { /* best effort */ }
    try { console.warn('[pri-content] practice path served no question', signal.options.metadata); } catch { /* no console */ }
  }, []);

  const replaceSession = useCallback((next) => {
    const value = { answered: next.answered || 0, correct: next.correct || 0, xp: next.xp || 0 };
    sessionRef.current = value;
    setSession(value);
  }, []);

  useEffect(() => {
    let live = true;
    assignmentSubmitted.current = false;
    assignmentTargetReached.current = false;
    assignmentSync.current = Promise.resolve();
    setAssignmentContext(null);
    setAssignmentError('');
    setServe(null);
    replaceSession(EMPTY_SESSION);
    if (!assignmentMode) return () => { live = false; };
    if (!cloudAvailable()) {
      setAssignmentError(tLater('assignment.needsCloud'));
      return () => { live = false; };
    }

    (async () => {
      const result = await cloud.assignmentDetails(assignmentClassId, assignmentId);
      if (!live) return;
      const assignment = result?.assignment;
      if (!assignment) throw new Error(t('assignment.notFound'));

      const target = assignmentQuestionTarget(assignment.specification);
      const state = assignment.submission?.state || null;
      let restored = assignmentSessionFromSubmission(assignment.submission, target);
      let nextAssignment = assignment;

      if (state === 'submitted') {
        assignmentSubmitted.current = true;
        assignmentTargetReached.current = true;
      } else if (state === 'started') {
        assignmentTargetReached.current = restored.answered >= target;
      } else {
        // New and teacher-returned assignments begin a fresh revision attempt.
        // Teacher feedback remains attached to the assignment, while aggregate
        // completion counters restart intentionally for the new attempt.
        restored = { ...EMPTY_SESSION };
        const summary = assignmentProgressSummary(restored, target);
        await cloud.updateSubmission(assignmentClassId, assignmentId, { state: 'started', summary });
        if (!live) return;
        nextAssignment = {
          ...assignment,
          submission: {
            ...(assignment.submission || {}),
            state: 'started',
            summary,
            submittedAt: null,
            updatedAt: Date.now()
          }
        };
      }

      if (!live) return;
      replaceSession(restored);
      setAssignmentContext(nextAssignment);
    })().catch(err => {
      if (!live) return;
      setAssignmentError(err.message || tLater('assignment.couldNotOpen'));
    });
    return () => { live = false; };
  }, [assignmentMode, assignmentClassId, assignmentId, replaceSession]);

  useEffect(() => { currentQuestionRef.current = serve?.question?.id || null; }, [serve]);

  const load = useCallback(async (options = null) => {
    if (loading.current) return;
    if (assignmentMode) {
      const contextMatches = assignmentContext &&
        String(assignmentContext.id) === String(assignmentId) &&
        String(assignmentContext.classId) === String(assignmentClassId);
      if (!contextMatches || assignmentTargetReached.current) return;
    }
    if (handedRef.current) {
      const handed = handedRef.current;
      handedRef.current = null;
      setServe(handed);
      return;
    }
    loading.current = true;
    setError('');
    setErrorCode('');
    setPyqAlternatives([]);
    setDifficultyGap(null);
    setCapped(null);
    try {
      // Reload/restart resumes unfinished work. Pressing the explicit Next
      // control is different: the student chose to skip, so record a safe
      // discard before serving a fresh question. A resolved row returns 409
      // here and is already safe to move past.
      // Leaving a question that cannot be marked (an offline draft) for one
      // that can is different again: the draft is given up only once a
      // markable question has actually arrived, never on the way to asking.
      const replacing = options?.replaceUnmarkable === true && !assignmentMode ? currentQuestionRef.current : null;
      if (options?.fresh === true && currentQuestionRef.current && !assignmentMode && !replacing) {
        const leaving = currentQuestionRef.current;
        // A submission still being marked is not abandoned by moving on: the
        // card finishes it, and the discard below waits for it in the backend.
        try { await api.post(`/practice/${leaving}/discard`, {}); }
        catch (e) { if (e?.status !== 409) throw e; }
        if (!readPendingSubmission(leaving)) clearInkDraft(leaving);
      }
      const assignmentSpec = assignmentContext?.specification || {};
      const assignmentSubtopic = assignmentSpec.subtopic ? String(assignmentSpec.subtopic) : null;
      const assignmentTrack = assignmentSpec.track ? String(assignmentSpec.track) : null;
      const assignmentDifficulty = Number.isFinite(Number(assignmentSpec.difficulty)) ? Number(assignmentSpec.difficulty) : null;
      // A level the student chose after a DIFFICULTY_UNAVAILABLE refusal is in
      // the URL; it stands in for the level a task or assignment named.
      const chosenLevel = difficulty != null && difficulty !== '' && Number.isFinite(Number(difficulty)) ? Number(difficulty) : null;
      const body = taskId ? { taskId, ...(chosenLevel != null ? { difficulty: chosenLevel } : {}) }
        : assignmentMode && assignmentSubtopic ? {
            mode: 'topic', subtopic: assignmentSubtopic,
            track: assignmentTrack || undefined,
            difficulty: chosenLevel ?? assignmentDifficulty ?? undefined
          }
          : assignmentMode ? {
              mode: 'smart', track: assignmentTrack || undefined,
              difficulty: chosenLevel ?? assignmentDifficulty ?? undefined
            }
          : practiceRequestFromQuery(params);
      if (replacing && !taskId && options.draft?.id === replacing && options.draft.subtopic && options.draft.subtopic !== 'custom' && body.mode === 'smart') {
        body.mode = 'topic';
        body.subtopic = options.draft.subtopic;
        body.track = options.draft.indiaTrack || body.track;
        body.difficulty = options.draft.difficulty ?? body.difficulty;
      }
      // Real local practice resumes the exact unresolved question after reload,
      // background termination or a duplicate Next request. Cloud assignments
      // manage their own session contract and are intentionally left alone.
      if (!assignmentMode || taskId) body.resume = options?.fresh !== true;
      // A submission the app was killed in the middle of comes back first, so
      // its card can replay it and show the one verdict it produced (§09).
      const pendingQuestionId = body.resume === true ? pendingSubmissionQuestionId() : null;
      if (pendingQuestionId) body.pendingQuestionId = pendingQuestionId;
      const r = await api.post('/practice/next', body);
      if (!alive.current) return; // A former profile cannot restore this question.
      // Not served back means there is nothing left to recover (skipped, or
      // gone); a record that can never replay must not be sent forever.
      if (pendingQuestionId && r?.question?.id !== pendingQuestionId) clearPendingSubmission(pendingQuestionId);
      if (replacing) {
        const state = servable(r) ? r.question.checkState : 'draft';
        if (state === 'draft' || state === 'legacy') {
          // Still no markable question. The one just made is empty and is put
          // aside; the question the student was working on stays as it was.
          if (r?.question?.id && r.question.id !== replacing) {
            await api.post(`/practice/${r.question.id}/discard`, {}).catch(() => undefined);
          }
          return 'still-unmarkable';
        }
        try { await api.post(`/practice/${replacing}/discard`, {}); }
        catch (e) { if (e?.status !== 409) throw e; }
        if (!readPendingSubmission(replacing)) clearInkDraft(replacing);
        setServe(r);
        return 'replaced';
      }
      if (!servable(r)) throw Object.assign(new Error(emptyContext.current.t('practice.emptyTitle')), { code: 'CONTENT_EMPTY' });
      setServe(r);
    } catch (e) {
      if (!alive.current) return;
      // Asking for a markable question failed: nothing was replaced, and the
      // card says so beside the work that is still on it.
      if (options?.replaceUnmarkable === true && currentQuestionRef.current) return 'still-unmarkable';
      // A free-tier refusal is not a fault: it is the end of today's free
      // questions, and it is explained rather than shown as an error string.
      // Nothing was served in answer to this request — and a question Next
      // just left has been discarded on the device — so nothing stays on
      // screen beneath the notice to be worked or submitted (#537).
      if (e?.code === 'FREE_CAP_REACHED' || e?.code === 'FREE_EXAM_CAP_REACHED') { setServe(null); setCapped(e); }
      else {
        if (isContentEmpty(e?.code)) noteEmpty(e.code);
        setError(e.message); setErrorCode(e?.status === 401 ? 'AUTH_REQUIRED' : (e?.code || ''));
        setPyqAlternatives(e?.code === 'INDIA_PYQ_UNAVAILABLE' && Array.isArray(e?.detail?.alternatives) ? e.detail.alternatives : []);
        if (e?.code === 'DIFFICULTY_UNAVAILABLE') {
          // Nothing was served, and nothing is shown in its place but the choice.
          setServe(null);
          setDifficultyGap({
            requested: Number(e?.detail?.difficultyRequested) || null,
            available: (Array.isArray(e?.detail?.available) ? e.detail.available : []).map(a => Number(a?.difficulty)).filter(d => Number.isInteger(d) && d >= 1 && d <= 4),
            dotpoint: e?.detail?.dotpoint != null
          });
        }
      }
    }
    finally { loading.current = false; }
  }, [subtopic, dotpoint, difficulty, taskId, track, pyqOnly, assignmentMode, assignmentContext, assignmentClassId, assignmentId, noteEmpty]);

  // After the existing account panel verifies the SAME local profile, retry
  // the untouched topic/dotpoint/difficulty request. An event from a different
  // student must never open this student's question or recover their work.
  useEffect(() => onCloudSessionChange(event => {
    if (event?.detail?.connected !== true ||
        String(event.detail.localProfileId) !== String(user?.id)) return;
    setAccountRecoveryOpen(false);
    // Signing in while a student is writing must not re-issue a question or
    // replace the mounted Ink canvas with another question ID. InkAnswer has
    // its own same-profile session listener which retries recognition after
    // the verified cloud-account transition. Only an empty Practice surface
    // needs initial question issuance after sign-in.
    if (shouldReloadPracticeOnCloudSignIn(event, user?.id, currentQuestionRef.current)) void load();
  }), [load, user?.id]);

  const setPyqOnly = useCallback((on) => {
    const next = new URLSearchParams(params);
    if (on) next.set('pyq', '1'); else next.delete('pyq');
    setParams(next);
  }, [params, setParams]);

  useEffect(() => {
    setServe(null);
    if (!assignmentMode) replaceSession(EMPTY_SESSION);
    load();
  }, [load, assignmentMode, replaceSession]);

  useEffect(() => {
    if (serve?.question?.subtopicName) document.title = `${serve.question.subtopicName} · ${BRAND}`;
    return () => { document.title = BRAND; };
  }, [serve]);

  const assignmentTarget = assignmentContext ? assignmentQuestionTarget(assignmentContext.specification) : 0;

  const syncAssignmentProgress = useCallback((nextSession) => {
    if (!assignmentMode || !assignmentContext || assignmentSubmitted.current) return Promise.resolve();
    const complete = nextSession.answered >= assignmentTarget;
    const summary = assignmentProgressSummary(nextSession, assignmentTarget);
    if (complete) {
      assignmentTargetReached.current = true;
      setServe(null);
    }

    // Recover the queue after a transient failure before appending the next
    // aggregate update. A failed early update must never poison every later
    // submission attempt in the session.
    assignmentSync.current = assignmentSync.current
      .catch(() => undefined)
      .then(() => cloud.updateSubmission(assignmentClassId, assignmentId, {
        state: complete ? 'submitted' : 'started', summary
      }))
      .then(() => {
        if (complete) {
          assignmentSubmitted.current = true;
          setAssignmentContext(current => current ? {
            ...current,
            submission: { ...(current.submission || {}), state: 'submitted', summary, submittedAt: Date.now() }
          } : current);
        }
        setAssignmentError('');
      })
      .catch(err => {
        setAssignmentError(tLater('practice.assignmentSyncFailed', { reason: err.message || tLater('practice.cloudUnavailable') }));
      });
    return assignmentSync.current;
  }, [assignmentMode, assignmentContext, assignmentClassId, assignmentId, assignmentTarget, t]);

  const onResolved = res => {
    // A network acknowledgement from a removed account's card cannot change
    // this student's session or send an assignment summary under a new login.
    if (!alive.current || !consumeSessionReceipt(res, seenSessionAttempts.current)) return;
    const goal = Math.max(1, Number(user.dailyGoal) || 10);
    const before = Math.max(0, Number(user.today?.questions) || 0);
    if (!assignmentMode && !sessionDoneShown.current && before < goal && before + 1 >= goal) {
      sessionDoneShown.current = true;
      setSessionDone({ goal });
      playSound('setDone');
    }
    const current = sessionRef.current;
    const next = {
      answered: current.answered + 1,
      correct: current.correct + (res.correct ? 1 : 0),
      xp: current.xp + (res.xp || 0)
    };
    replaceSession(next);
    syncAssignmentProgress(next);
  };

  const retryAssignmentSubmission = () => {
    if (!assignmentMode || !assignmentContext || assignmentSubmitted.current) return;
    syncAssignmentProgress(sessionRef.current);
  };

  // `carry` (optional): the student corrected a line on the marked page. The same question is issued again and the
  // corrected page goes with it (ink/redoCarry.js), but only when it really is the same question.
  const redo = async carry => {
    if (assignmentTargetReached.current || !serve?.question) return;
    try {
      const r = await api.post(`/history/${serve.question.id}/retry`, { variant: 'same' });
      if (typeof carry === 'function' && r?.variant === 'same' && r?.question?.id) await carry(r.question.id).catch(() => {});
      setServe(r);
    } catch { load(); setServe(null); }
  };

  const loadSimilar = useCallback(async () => {
    if (assignmentTargetReached.current) return;
    const q = serve?.question;
    if (!q?.subtopic || q.subtopic === 'custom') return;
    if (loading.current) return;
    loading.current = true;
    setError('');
    setErrorCode('');
    setCapped(null);
    // Clear the resolved question before generation starts. Otherwise closing
    // Pri Explain briefly exposes the stale evaluation card while the fresh
    // transfer question is being created, which makes the hand-off feel like
    // nothing happened and can invite a duplicate tap.
    setServe(null);
    try {
      const r = await api.post('/practice/next', {
        mode: 'topic',
        subtopic: q.subtopic,
        track: q.indiaTrack || track || undefined,
        difficulty: q.difficulty,
      });
      if (!servable(r)) throw Object.assign(new Error(emptyContext.current.t('practice.emptyTitle')), { code: 'CONTENT_EMPTY' });
      setServe(r);
    } catch (e) {
      if (isContentEmpty(e?.code)) noteEmpty(e.code);
      setError(e.message); setErrorCode(e?.code || '');
    }
    finally { loading.current = false; }
  }, [serve, track, noteEmpty]);

  const course = (user.courseLabel || 'Mathematics').replace(/^(?:Year|Class) \d+\s*·\s*/, '');
  const metaLine = `${t(user.course === 'in' ? 'common.classNumber' : 'common.yearNumber', { n: serve?.question?.year ?? user.year })} · ${serve?.question?.indiaTrack ? (user.indiaTrackName || course) : course}`;
  const heading = assignmentContext?.title
    || serve?.question?.subtopicName
    || t(taskId ? 'practice.taskPractice' : subtopic ? 'practice.topicPractice' : 'practice.smartPractice');
  const assignmentCompleteLocally = !!assignmentContext && assignmentTargetReached.current;
  // The dot point in the URL, and whether the question on the page really belongs to it.
  // A label is only ever worn by a question the server delivered from that dot point.
  const dotpointRead = chapterRow && dotpoint != null ? readDotpointParam(chapterRow, dotpoint) : null;
  const activeDotpoint = dotpointRead?.choice || null;
  const servedDotpoint = activeDotpoint && serve && (serve.dotpoint === activeDotpoint.id || serve.question?.dotpoint === activeDotpoint.id)
    ? activeDotpoint : null;
  const { announce: announceDotpoint, region: dotpointRegion } = useAnnounce();
  // One way to change the dot point: write the URL (every other filter kept) and say it aloud.
  const chooseDotpoint = ordinal => {
    setParams(withDotpoint(params, ordinal));
    const next = ordinal == null ? null : dotpointChoices(chapterRow).find(c => c.ordinal === ordinal);
    announceDotpoint(next ? t('practice.dotpointAnnounce', { text: next.text }) : t('practice.dotpointAnnounceAll'));
  };
  const allDotpoints = () => chooseDotpoint(null);
  const showAllDotpoints = dotpoint != null && !taskId && !assignmentMode;

  const exitBar = (
    <button type="button" className="icon-btn ws-exit" data-tour="topic" onClick={() => navigate('/')} aria-label={t('practice.leave')}>
      <Icon name="back" /><span>{t(INSTRUMENT_UI ? 'inst.tabIndex' : 'nav.home')}</span>
    </button>
  );

  if (assignmentMode && assignmentError && !assignmentContext) {
    return (
      <div className="ws-page">
        <header className="ws-bar">{exitBar}</header>
        <div className="ws-notices">
          <h1 style={SR_ONLY}>{t('assignment.title')}</h1>
          <p className="error-box">{assignmentError}</p>
          <div><button className="btn btn-ghost" onClick={() => setParams({})}>{t('assignment.leave')}</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="ws-page">
      {/* the question itself is the page's visual title; this names it for a reader */}
      <h1 style={SR_ONLY}>{t('practice.heading', { name: heading })}</h1>

      <header className="ws-bar no-print">
        {exitBar}
        <div className="ws-bar-title">
          <span className="ctx-pill-name">
            {heading}
          </span>
          <span className="ctx-pill-meta">
            {metaLine}
            {servedDotpoint && <span data-served-dotpoint lang="en">{` · ${t('practice.dotpointChip', { text: servedDotpoint.text })}`}</span>}
            {session.answered > 0 && t('practice.sessionScore', { correct: session.correct, answered: session.answered, xp: session.xp })}
            {serve?.nextUp?.name && (
              <span data-next-up={serve.nextUp.subtopic}>
                {tx('practice.nextUp', { name: <span lang="en">{serve.nextUp.name}</span> })}
              </span>
            )}
          </span>
        </div>
        <div className="ws-bar-end">
          {pastPapersOn && user.course === 'in' && !assignmentMode && !taskId && (
            <button type="button" className="icon-btn ws-filter" aria-pressed={pyqOnly}
              title={t('practice.pyqOnlyTitle')} onClick={() => setPyqOnly(!pyqOnly)}>
              {t(pyqOnly ? 'practice.pyqOnlyLabelOn' : 'practice.pyqOnlyLabel')}
            </button>
          )}
          {(subtopic || taskId || difficulty || pyqOnly || assignmentMode) && (
            <button className="icon-btn ws-clear" title={t(assignmentMode ? 'assignment.leaveShort' : 'practice.clearFilters')}
              onClick={() => setParams({})}><Icon name="close" /><span>{t(assignmentMode ? 'assignment.leaveShort' : 'practice.clearShort')}</span></button>
          )}
          {!assignmentCompleteLocally && (
            <button className="ctx-next" title={t('practice.nextQuestion')} aria-label={t('practice.nextQuestion')} onClick={() => load({ fresh: true })}>
              <span className="ctx-next-label">{t('practice.next')}</span><Icon name="next" />
            </button>
          )}
        </div>
      </header>

      <div className="ws-notices">
        {subtopic && !taskId && !assignmentMode && chapterRow && (
          <>
            <DotpointPicker row={chapterRow} value={dotpoint} onChange={chooseDotpoint} />
            {dotpointRegion}
          </>
        )}
        {assignmentContext && <div className="card ws-assignment">
          <div className="spread" style={{ gap: 12, alignItems: 'flex-start' }}>
            <div>
              <strong>{assignmentContext.title}</strong>
              <div className="muted">{assignmentContext.className} · {t('assignment.completed', { done: session.answered, total: assignmentTarget })}</div>
              {assignmentContext.specification?.instructions && <p style={{ margin: '8px 0 0' }}>{String(assignmentContext.specification.instructions)}</p>}
            </div>
            <span className={`tag ${assignmentSubmitted.current ? 'tag-brand' : ''}`}>
              {t(assignmentSubmitted.current ? 'assignment.submitted' : assignmentCompleteLocally ? 'assignment.readyToSubmit' : 'assignment.tag')}
            </span>
          </div>
          {assignmentContext.submission?.feedback && <div className="notice" style={{ marginTop: 10 }}>
            <strong>{t('assignment.teacherFeedback')}</strong>
            <div style={{ marginTop: 4 }}>{assignmentContext.submission.feedback.note || t('assignment.returnedForRevision')}</div>
          </div>}
          {assignmentError && <div className="notice error" role="alert" style={{ marginTop: 10 }}>{assignmentError}</div>}
          {assignmentSubmitted.current && <div className="notice success" role="status" style={{ marginTop: 10 }}>
            {t('assignment.submittedNote')}
          </div>}
          {assignmentCompleteLocally && !assignmentSubmitted.current && <div className="notice" role="status" style={{ marginTop: 10 }}>
            {t('assignment.targetReached')}
            <div style={{ marginTop: 8 }}><button className="btn btn-primary btn-sm" onClick={retryAssignmentSubmission}>{t('assignment.retrySubmission')}</button></div>
          </div>}
        </div>}

        {/* PYQ filter. Indian students work through past papers as the central
            study ritual, so the filter stays one tap away in the bar; on, every
            question served is a real question from a published paper, and a
            chapter the archive cannot serve says so. */}
        {/* On a phone the bar's filter and clear controls are hidden (theme.css
            ≤760px) and this row stands in for them, so it must appear in every
            case the bar's clear button would: a task, an assignment or a
            non-India student with a subtopic filter must still be able to
            clear or leave without going back to Home. The PYQ toggle stays
            India-only. */}
        {((user.course === 'in' && !assignmentMode && !taskId) || subtopic || taskId || difficulty || pyqOnly || assignmentMode) && (
          <div className="row ws-filter-inline" style={{ gap: 8 }}>
            {pastPapersOn && user.course === 'in' && !assignmentMode && !taskId && (
              <button type="button" className="icon-btn ws-filter" aria-pressed={pyqOnly}
                title={t('practice.pyqOnlyTitle')} onClick={() => setPyqOnly(!pyqOnly)}>
                {t(pyqOnly ? 'practice.pyqOnlyLabelOn' : 'practice.pyqOnlyLabel')}
              </button>
            )}
            {(subtopic || taskId || difficulty || pyqOnly || assignmentMode) && (
              <button type="button" className="icon-btn" data-testid="ws-filter-inline-clear" title={t(assignmentMode ? 'assignment.leaveShort' : 'practice.clearFilters')} onClick={() => setParams({})}><Icon name="close" />{t(assignmentMode ? 'assignment.leaveShort' : 'practice.clearShort')}</button>
            )}
            {subtopic && !taskId && !assignmentMode && <DotpointChip phone active={activeDotpoint} onClear={allDotpoints} />}
          </div>
        )}
        {pyqOnly && <p className="muted">{t('practice.pyqOnlyNote')}</p>}

        {capped && <FreeCapNotice gate={capped} onRetry={load} profile={user} />}

        {/* No question exists for this exact selection: an empty state with a way
            forward, not a failure. */}
        {error && !capped && isContentEmpty(errorCode) && (
          <div className="notice" role="status">
            <strong>{t('practice.emptyTitle')}</strong>
            <p className="muted" style={{ margin: '4px 0 10px' }}>{t('practice.emptyBody')}</p>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              {showAllDotpoints && <button type="button" className="btn btn-primary btn-sm" data-dotpoint-all onClick={allDotpoints}>{t('practice.dotpointAll')}</button>}
              <PageLink className={`btn ${showAllDotpoints ? 'btn-quiet' : 'btn-primary'} btn-sm`} to="/">{t('practice.emptyChooseTopic')}</PageLink>
              {(subtopic || dotpoint != null) && !taskId && !assignmentMode && (
                <button className="btn btn-quiet btn-sm" onClick={() => setParams(new URLSearchParams())}>{t('practice.emptySmart')}</button>
              )}
            </div>
          </div>
        )}

        {/* The level asked for has no questions for this selection. Nothing is
            served in its place: the page names the level, lists the levels that
            do exist, and waits for the student to choose one (issue #408). */}
        {error && !capped && errorCode === 'DIFFICULTY_UNAVAILABLE' && difficultyGap && (
          <div className="notice" role="status" data-difficulty-unavailable
            data-difficulty-requested={difficultyGap.requested || ''}>
            <strong>{t(difficultyGap.dotpoint ? 'practice.levelUnavailableDotpoint' : 'practice.levelUnavailableTopic', {
              requested: difficultyGap.requested ? difficultyPair(difficultyGap.requested, t) : ''
            })}</strong>
            <p className="muted" style={{ margin: '4px 0 10px' }}>
              {t(difficultyGap.available.length ? 'practice.levelUnavailableChoose' : 'practice.levelUnavailableNone')}
            </p>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              {difficultyGap.available.map(d => (
                <button key={d} type="button" className="btn btn-primary btn-sm" data-difficulty-choice={d}
                  onClick={() => { const next = new URLSearchParams(params); next.set('difficulty', String(d)); setParams(next); }}>
                  {t('practice.levelPractiseAt', { level: difficultyPair(d, t) })}
                </button>
              ))}
              {difficultyGap.dotpoint && showAllDotpoints && (
                <button type="button" className="btn btn-primary btn-sm" data-dotpoint-all onClick={allDotpoints}>{t('practice.dotpointAll')}</button>
              )}
              {difficulty != null && !taskId && !assignmentMode && (
                <button type="button" className="btn btn-quiet btn-sm" data-difficulty-choice="adaptive"
                  onClick={() => { const next = new URLSearchParams(params); next.delete('difficulty'); setParams(next); }}>
                  {t('practice.levelLetPriChoose')}
                </button>
              )}
              <PageLink className="btn btn-quiet btn-sm" to="/">{t('practice.emptyChooseTopic')}</PageLink>
            </div>
          </div>
        )}

        {error && !capped && errorCode !== 'DIFFICULTY_UNAVAILABLE' && !isContentEmpty(errorCode) && (
          <div className="verdict verdict-technical" role="alert" data-practice-error={errorCode || 'error'}>
            <span className="verdict-ico"><Icon name="alert" /></span>
            <div>
              <div className="verdict-title">{errorCode === 'INDIA_PYQ_UNAVAILABLE' ? t('practice.pyqEmptyTitle') : t('practice.couldNotLoad')}</div>
              <div className="verdict-body">{error}</div>
              {errorCode === 'INDIA_PYQ_UNAVAILABLE' && pyqAlternatives.length > 0 && (
                // The nearest chapters whose archive does hold past papers. Each is
                // a past-papers-only link, so the filter's claim stays true.
                <div data-pyq-alternatives style={{ marginTop: 10 }}>
                  <p className="muted" style={{ margin: '0 0 8px' }}>{t('practice.pyqNearestTitle')}</p>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {pyqAlternatives.map(alt => (
                      <PageLink key={alt.subtopic} className="btn btn-ghost btn-sm"
                        to={practiceHref({ subtopic: alt.subtopic, track: track || null, pyq: true })}>
                        {t('practice.pyqNearestCta', { name: alt.name })}
                      </PageLink>
                    ))}
                  </div>
                </div>
              )}
              {errorCode === 'AUTH_REQUIRED' && cloudAvailable() && (
                <div data-practice-auth-recovery style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-primary btn-sm"
                    data-testid="practice-sign-in" aria-expanded={accountRecoveryOpen}
                    onClick={() => setAccountRecoveryOpen(open => !open)}>
                    {t('login.cloudSignIn')}
                  </button>
                  {accountRecoveryOpen && (
                    <React.Suspense fallback={<p role="status">{t('cloud.stateChecking')}</p>}>
                      <PracticeAccountRecovery />
                    </React.Suspense>
                  )}
                </div>
              )}
              <div style={{ marginTop: 10 }}>
                {errorCode === 'INDIA_PYQ_UNAVAILABLE'
                  ? <button className={`btn ${pyqAlternatives.length ? 'btn-quiet' : 'btn-primary'} btn-sm`} onClick={() => setPyqOnly(false)}>{t('practice.pyqFilterOff')}</button>
                  : <button className="btn btn-primary btn-sm" onClick={load}>{t('common.tryAgain')}</button>}
              </div>
            </div>
          </div>
        )}

        {serve && serve.repeat && !assignmentCompleteLocally && (
          <div className="notice" role="note">{t('practice.repeatNote')}</div>
        )}

        {serve?.question?.pyq && !assignmentCompleteLocally && (
          <div className="notice" role="note">
            <strong>{t('practice.pyqBadge')}</strong> · {serve.question.pyqSource}
            {serve.question.pyqArchive?.citations?.length > 0 && (
              <div className="muted" style={{ marginTop: 4 }}>
                {t('practice.pyqTranscribedFrom')} {serve.question.pyqArchive.citations.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i > 0 && ' · '}
                    <a href={c.archivedAt || c.url} target="_blank" rel="noreferrer noopener">{c.title}</a>
                  </React.Fragment>
                ))}. {serve.question.pyqArchive.stepsAuthorship}
              </div>
            )}
          </div>
        )}

        {sessionDone && (
          <section className="session-done" aria-labelledby="session-done-title">
            <h2 id="session-done-title">{t('practice.goalReachedTitle', { count: sessionDone.goal, n: sessionDone.goal })}</h2>
            <p>{t('practice.goalReachedBody', { correct: session.correct, answered: session.answered })}</p>
            <div className="session-done-actions">
              <button className="btn btn-primary" onClick={() => navigate('/')}>{t('practice.doneForToday')}</button>
              <button className="btn btn-ghost" onClick={() => setSessionDone(null)}>{t('practice.keepGoing')}</button>
            </div>
          </section>
        )}
      </div>

      {!serve && !error && !capped && !assignmentCompleteLocally && (
        <div className="qpage ws ws-single" aria-busy="true">
          <div className="ws-context">
            <div className="skeleton" style={{ height: 14, width: 180, marginBottom: 22 }} />
            <div className="skeleton" style={{ height: 22, marginBottom: 10 }} />
            <div className="skeleton" style={{ height: 22, width: '70%' }} />
          </div>
          <p className="muted" role="status" style={{ textAlign: 'center' }}><Working pending={!serve && !error} size={24} /><span>{t('practice.loading')}</span></p>
        </div>
      )}

      {serve && !assignmentCompleteLocally && (
        <>
          {(() => {
            if (shownCount.current.id !== serve.question.id) shownCount.current = { id: serve.question.id, n: shownCount.current.n + 1 };
            return null;
          })()}
          <QuestionCard
            key={`${user.id}:${serve.question.id}`}
            sessionIndex={shownCount.current.n}
            sessionLength={assignmentMode && Number.isInteger(assignmentTarget) && assignmentTarget > 0 ? assignmentTarget : null}
            sessionAnswered={session.answered}
            question={serve.question}
            reason={serve.reason}
            reasonTag={serve.reasonTag || null}
            why={serve.why}
            onResolved={onResolved}
            onNext={() => load({ fresh: true })}
            onReplace={assignmentMode ? null : () => load({ fresh: true, replaceUnmarkable: true, draft: serve.question })}
            onRedo={redo}
            belowWork={assignmentMode ? null : <RecentAttempts subtopic={serve.question.subtopic} onServe={setServe} />}
          />
          <PriExplain
            key={`explain-${user.id}:${serve.question.id}`}
            questionId={serve.question.id}
            questionPrompt={serve.question.prompt}
            questionFigure={serve.question.figure}
            studentContext={{
              year: serve.question.year ?? user.year,
              course: user.course,
              pathway: user.pathway,
              indiaTrack: serve.question.indiaTrack || user.indiaTrack,
              difficulty: serve.question.difficulty,
              subtopic: serve.question.subtopicName,
              dotpoint: serve.question.dotpointText,
              reason: serve.reason,
              session,
            }}
            onTrySimilar={serve.question.subtopic && serve.question.subtopic !== 'custom' ? loadSimilar : undefined}
          />
          {tourOn && <React.Suspense fallback={null}><PracticeTour onClose={closeTour} /></React.Suspense>}
        </>
      )}
    </div>
  );
}
