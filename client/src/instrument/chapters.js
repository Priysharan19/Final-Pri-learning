// Pri Learning · v1.1 instrument interface — chapter identity.
//
// Each chapter of the student's syllabus gets a muted print colour (eight,
// assigned in syllabus order and repeated) and a figure for the Index scope.
// The figure is chosen from the chapter's own name so it shows that chapter's
// mathematics; a chapter the table does not recognise gets the plain function
// plot. The evidence helpers read supplied rows only; they never change marks.

import { offeredChapters } from '../engine/curriculumAvailability.js';
import { PROGRESS_THRESHOLDS, accuracyClaim } from '../engine/progressTruth.js';

export const CHAPTER_COLOURS = ['--in-c2', '--in-c5', '--in-c1', '--in-c4', '--in-c3', '--in-c6', '--in-c7', '--in-c8'];

export const colourFor = index => CHAPTER_COLOURS[((index % CHAPTER_COLOURS.length) + CHAPTER_COLOURS.length) % CHAPTER_COLOURS.length];

// First match wins, so the more specific patterns come first.
const FIGURES = [
  [/quadratic|parabola/i, 'parabola'],
  [/linear equation|pair of linear|simultaneous|straight line/i, 'lines'],
  [/polynomial|cubic|factor theorem/i, 'cubic'],
  [/progression|sequence|series/i, 'progression'],
  [/trigonometr|sine|cosine|height|distance|angle/i, 'unit'],
  [/circle/i, 'circle'],
  [/triangle|similar|congruen|pythagor|geometr|quadrilateral|construction/i, 'triangle'],
  [/coordinate|section formula|distance formula/i, 'coordinate'],
  [/random variable|normal (?:distribution|curve)|probability density/i, 'normal'],
  [/statistic|data|mean|median|mode|probability|chance/i, 'bars'],
  [/real number|rational|irrational|integer|number system|exponent|power|ratio|percent/i, 'numberLine'],
  [/area|volume|surface|mensuration|measure/i, 'area'],
  [/calculus|limit|derivative|differentia|integra/i, 'derivative'],
  [/matri|determinant|vector|3d|three dimensional/i, 'vectors'],
  [/set|relation|function/i, 'cubic']
];

export function figureFor(name = '') {
  for (const [pattern, figure] of FIGURES) if (pattern.test(name)) return figure;
  return 'wave';
}

// AU chapter previews are explicitly selected, not guessed from substrings
// such as "ratio" in integration or "data" in a function-modelling title.
// Where there is no suitable illustration, show a quiet syllabus overview.
const AU_FIGURES = Object.freeze({
  'y11-functions': 'cubic', 'y11-quadfunc': 'parabola', 'y11-polynomials': 'cubic',
  'y11-lines': 'lines', 'ms11-linear': 'lines', 'me11-poly': 'cubic',
  'y11-trigfunc': 'wave', 'y11-trig-ident': 'wave', 'y12-trig-model': 'wave', 'me12-trigeq': 'wave',
  'y11-explog': 'exponential', 'y11-explog-more': 'exponential',
  'y11-diff': 'derivative', 'y12-diff': 'derivative', 'y12-appdiff': 'derivative',
  'y12-stats': 'normal', 'y12-random-var': 'normal', 'ms12-normal': 'normal', 'ms12-normal-exact': 'normal',
  'me12-induction': 'induction', 'me12-binomial': 'binomial'
});
export const australianFigureFor = id => Object.hasOwn(AU_FIGURES, id) ? AU_FIGURES[id] : 'overview';

// Exactly four nested squares: the nth layer contains 2n − 1 cells.
export const inductionCells = Object.freeze(Array.from({ length: 16 }, (_, i) => Object.freeze({ x: i % 4, y: Math.floor(i / 4), layer: Math.max(i % 4, Math.floor(i / 4)) + 1 })));
// Exact numerator counts for six independent fair Bernoulli trials.
export const binomialWeights = Object.freeze([1, 6, 15, 20, 15, 6, 1]);

/**
 * What the Index may say about a chapter, from the evidence the server gave.
 * Accuracy is only stated over enough answers (the same floor Progress uses),
 * so the Index never says "100%" about one right answer.
 */
export function chapterEvidence(row, accuracyClaim, floor) {
  const attempts = Number(row?.attempts || row?.evidence?.attempts || 0);
  const correct = Number(row?.correct || row?.evidence?.correct || 0);
  const claim = accuracyClaim(correct, attempts, floor);
  // The ring shows mastery only where accuracy may be stated, so it never
  // implies a level the floor withholds.
  const mastery = claim.enough ? Math.max(0, Math.min(100, Number(row?.mastery || 0))) : 0;
  return { attempts, correct, accuracy: claim.enough ? claim.value : null, mastery };
}

/** Identical topic evidence for Index ticks, coverage and Map labels. Receipts
 * prove a topic has started, not that it meets the learning-evidence floor.
 * Only the India ordinal is an alternate receipt key; never attach a receipt
 * to an unrelated NSW dot point by its position. */
export function chapterTopicActivity(row, marks) {
  const topics = Array.isArray(row?.dotpoints) ? row.dotpoints : [];
  const seen = marks?.dotpoints || {};
  const states = topics.map((dp, i) => {
    const object = dp && typeof dp === 'object';
    const ev = object ? chapterEvidence(dp, accuracyClaim, PROGRESS_THRESHOLDS.chapterAccuracy) : null;
    if (ev && ev.accuracy != null && ev.attempts >= PROGRESS_THRESHOLDS.chapterPractised) return 'practised';
    const id = object && dp.id != null ? String(dp.id) : null;
    const ordinal = String(i);
    const indiaOrdinal = object && dp.key != null && id === `${row.id}#${dp.key}` ? String(dp.key) : null;
    const keys = id === null ? [ordinal] : indiaOrdinal === null ? [id] : [id, indiaOrdinal];
    const receipt = keys.some(key => Number(seen[key]?.questions) > 0);
    return (ev?.attempts || 0) > 0 || receipt ? 'started' : 'empty';
  });
  return { states, total: states.length, practised: states.filter(s => s === 'practised').length, started: states.filter(s => s === 'started').length };
}

/**
 * The student's own syllabus within /curriculum: their CBSE class, or their JEE
 * stream, or their NSW year. A chapter with no question at any level is left
 * out (owner decision 2026-11-18): the Index, the Map, the command bar, the
 * report head and History all draw only what can be practised.
 */
const OFFERED = new WeakMap();
function offeredScope(scope) {
  if (!scope) return null;
  if (!OFFERED.has(scope)) {
    const out = { ...scope };
    if (Array.isArray(scope.chapters)) out.chapters = offeredChapters(scope.chapters);
    if (Array.isArray(scope.subtopics)) out.subtopics = offeredChapters(scope.subtopics);
    OFFERED.set(scope, out);
  }
  return OFFERED.get(scope);
}
export function scopeFor(curriculum, user) {
  if (!curriculum || !user) return null;
  const year = Number(user.year);
  const core = (curriculum.years || []).find(s => Number(s.year) === year) || null;
  if (!isIndian(user)) {
    // Mirror engine/curriculum.js scopeForYear, retaining the actual decorated
    // response rows (availability and evidence), not introducing a second bank.
    const streams = curriculum.streams || [];
    const stream = key => streams.find(s => s.key === key) || null;
    if (year >= 11 && user.pathway === 'standard') return offeredScope(stream(`standard-${year}`));
    if (year >= 11 && (user.pathway === 'ext1' || user.pathway === 'ext2')) {
      const sections = [core, stream(`ext1-${year}`), ...(user.pathway === 'ext2' && year === 12 ? [stream('ext2-12')] : [])].filter(Boolean);
      if (!sections.length) return null;
      const byId = new Map();
      for (const section of sections) for (const row of offeredScope(section).subtopics || []) {
        if (!byId.has(row.id)) byId.set(row.id, row);
      }
      return { ...sections[0], year, subtopics: [...byId.values()] };
    }
    return offeredScope(core);
  }
  const track = user.indiaTrack || 'cbse';
  if (track === 'cbse') return offeredScope(core);
  return offeredScope((curriculum.streams || []).find(s => s.track === track && (s.year == null || Number(s.year) === Number(user.year)))
    || (curriculum.streams || []).find(s => s.track === track)
    || null);
}

/** The track a practice link carries: an Indian track, or none outside India. */
export const practiceTrack = user => user?.indiaTrack || (isIndian(user) ? 'cbse' : null);

function isIndian(user) { return user?.course === 'in' || user?.country === 'in'; }
