// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · plan copy — the catalogue keys the plan surfaces share.
// ─────────────────────────────────────────────────────────────────────────────
import { practiceHref } from '../lib/practiceLinks.js';

export const SESSION_TYPE_KEYS = Object.freeze({
  review: 'plan.type.review', learn: 'plan.type.learn', practise: 'plan.type.practise', mock: 'plan.type.mock'
});

/** The translated "why" for one session. Dates are shown in the profile's locale. */
export function reasonText(t, session, formatDate = v => v) {
  const r = session?.reason;
  if (!r?.key) return '';
  const vars = { ...(r.vars || {}) };
  if (vars.date) vars.date = formatDate(vars.date);
  return t(r.key, vars);
}

/** Where a session starts: topic practice for a chapter, the exam room for a mock. */
export function sessionHref(session, user) {
  if (!session) return '/practice';
  if (session.type === 'mock') return '/exams';
  const track = user?.course === 'in' ? (user.indiaTrack || 'cbse') : null;
  return practiceHref({ subtopic: session.subtopic, track });
}

// A minute progress bar must not read 100% just because every session has
// been started. Session-start counts stay displayed separately; no learning
// evidence or planning decision is changed here.
export function plannedMinutesPercent(progress) {
  const planned = Number(progress?.minutesPlanned);
  const done = Number(progress?.minutesDone);
  return Number.isFinite(planned) && planned > 0 && Number.isFinite(done)
    ? Math.round(100 * Math.max(0, Math.min(planned, done)) / planned) : 0;
}

// Local presentation copy, separate from the marking engine's catalogues.
export function weekBudgetNote(language, planned, goal, minimum) {
  return language === 'hi'
    ? `चुने गए सप्ताह में ${goal} मिनट के लक्ष्य के लिए ${planned} मिनट निर्धारित हैं। दैनिक सीमा और कम से कम ${minimum} मिनट के सत्र के कारण समय बदल सकता है।`
    : `Scheduled ${planned} min for the selected week against a goal of ${goal} min. Daily limits and the minimum session of ${minimum} min can change the total.`;
}
