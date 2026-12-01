// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · the marked page, as plain data
//
// The student's own page (their ink or their photo) is the main object. Each judged
// line is outlined where it sits on the page and has ONE short comment beside it,
// level with the line. Everything here comes from results the engine and the line
// interpreter already produced; nothing is decided here and nothing is a mark.
//
//   buildMarkedPage({ model, boxes })   what to draw: header, outlined lines, the one
//                                       collapsed "not checked" card, the aligned list
//   boxesFromInk(strokes, readLines)    line rectangles from the strokes (or null)
//   boxesFromPhoto(lines)               line rectangles from the reader's boxes (or null)
//   alignCards(cards, height)           where each comment sits so it is level with its
//                                       line and never overlaps the one above
//
// Boxes are fractions (0 to 1) of the page, so the same arithmetic serves ink and photo.
// When no geometry is trustworthy the page is not outlined and the comments are an
// ordinary list: nothing is guessed.
// ─────────────────────────────────────────────────────────────────────────────
import { inkBounds } from '../ink/cloudRaster.js';
import { segmentInkLines, plausibleLineMatch } from '../ink/inkLines.js';

/** A card status the page speaks about, with the icon that carries it besides colour. */
export const STATE = Object.freeze({
  checked: { word: 'aw.status.checked', icon: 'check', tone: 'good' },
  condition: { word: 'aw.status.condition', icon: 'dash', tone: 'quiet' },
  'first-error': { word: 'aw.status.firstError', icon: 'alert', tone: 'error' },
  follows: { word: 'aw.status.follows', icon: 'arrowRight', tone: 'partial' },
  incomplete: { word: 'aw.status.incomplete', icon: 'uncertain', tone: 'partial' },
  'not-verified': { word: 'aw.status.notVerified', icon: 'uncertain', tone: 'quiet' },
  unread: { word: 'aw.status.unread', icon: 'uncertain', tone: 'quiet' },
  // An AI model's comment on a line the engine left open (server/platform/aiLineCheck). Never engine-verified, never a mark. The Prithagoras
  // teacher page words these itself; other surfaces fall back to the plain "not verified" word.
  'ai-checked': { word: 'aw.status.notVerified', icon: 'uncertain', tone: 'quiet' },
  'ai-doubt': { word: 'aw.status.notVerified', icon: 'uncertain', tone: 'quiet' }
});
/** The four things the page says about a line, in plain words: right, wrong, unchecked or context. */
export const stateOf = status => (status === 'checked' ? 'right' : status === 'first-error' ? 'wrong' : status === 'condition' ? 'context' : 'unchecked');
export const STATE_WORD = Object.freeze({ right: 'mp.state.right', wrong: 'mp.state.wrong', unchecked: 'mp.state.unchecked', context: 'mp.state.context' });
/** The line shown first: the first cross; else the engine's own first-break index when it gives one; else line 1. */
export const defaultLine = page => page?.firstError ?? page?.firstBreakLine ?? (page?.lines?.[0]?.n ?? null);
export const isQuiet = status => status === 'not-verified' || status === 'unread';

const clamp01 = v => Math.min(1, Math.max(0, v));
const r6 = v => Math.round(v * 1e6) / 1e6;
const finite = v => Number.isFinite(Number(v));
const validBox = b => !!b && ['x', 'y', 'w', 'h'].every(k => finite(b[k])) && b.w > 0 && b.h > 0;

/** "6, 7, 8" as "6 to 8" is the card's business; a plain, comma-separated list of line numbers. */
export const listOf = ns => ns.join(', ');

/**
 * Line rectangles on the student's ink, as fractions of the page the strokes span.
 * Only when the written lines can honestly be matched to the lines the reader returned
 * (same count, proportionate widths): otherwise null and the page is not outlined.
 * @returns {null | { view: {x,y,w,h}, boxes: {x,y,w,h}[] }}  (`view` is in stroke units)
 */
export function boxesFromInk(strokes, readLines) {
  const list = Array.isArray(strokes) ? strokes : [];
  if (!list.length) return null;
  const bounds = inkBounds(list);
  if (!bounds) return null;
  const segs = segmentInkLines(list);
  if (!plausibleLineMatch(readLines, segs)) return null;
  const pad = Math.max(12, 0.04 * Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY));
  const view = { x: bounds.minX - pad, y: bounds.minY - pad, w: bounds.maxX - bounds.minX + 2 * pad, h: bounds.maxY - bounds.minY + 2 * pad };
  const gap = Math.max(2, 0.01 * view.h);
  const boxes = segs.map(s => ({
    x: clamp01((s.box.x - gap - view.x) / view.w), y: clamp01((s.box.y - gap - view.y) / view.h),
    w: Math.min(1, (s.box.w + 2 * gap) / view.w), h: Math.min(1, (s.box.h + 2 * gap) / view.h)
  }));
  return { view, boxes };
}

/**
 * Line rectangles on a photo, from the reader's own `box` per line. Used only when every
 * line has one and they run top to bottom in reading order; otherwise null (a list).
 */
export function boxesFromPhoto(lines) {
  const list = Array.isArray(lines) ? lines : [];
  if (!list.length) return null;
  const boxes = list.map(l => (validBox(l?.box) ? { x: clamp01(l.box.x), y: clamp01(l.box.y), w: r6(Math.min(1 - clamp01(l.box.x), l.box.w)), h: r6(Math.min(1 - clamp01(l.box.y), l.box.h)) } : null));
  if (boxes.some(b => !b)) return null;
  for (let i = 1; i < boxes.length; i += 1) if (boxes[i].y + boxes[i].h / 2 < boxes[i - 1].y + boxes[i - 1].h / 2) return null;
  return { view: null, boxes };
}

/**
 * A photo's marker for one line: a short bar at the left edge of the reader's box, centred on the box's vertical middle.
 * The reader's box is its own estimate (it can sit about a line's height off the writing), so a photo is never drawn with a
 * tight outline; it is marked where the line is believed to start. Ink keeps its measured boxes.
 */
export const MARKER_HEIGHT = 0.03;
export function markerOf(box) {
  const cy = box.y + box.h / 2;
  const h = Math.min(MARKER_HEIGHT, 1);
  return { x: box.x, y: clamp01(Math.min(cy - h / 2, 1 - h)), w: 0, h };
}

/**
 * Where each comment sits. `cards` are { id, y (the line's centre, 0 to 1 of the page), h (px) }.
 * A card is level with its line and never closer than `gap` to the card above; a run of
 * cards that would run off the bottom is pulled up together, but never above its own line's
 * neighbour. Pure and deterministic.
 * @returns {{ id, top }[]}  top in px, in the order given
 */
export function alignCards(cards, height, { gap = 8 } = {}) {
  const H = Math.max(1, Number(height) || 1);
  const order = cards.map((c, i) => ({ ...c, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const tops = new Array(cards.length).fill(0);
  let floor = 0;
  for (const c of order) {
    const want = clamp01(c.y) * H - c.h / 2;
    const top = Math.max(want, floor, 0);
    tops[c.i] = Math.round(top);
    floor = top + c.h + gap;
  }
  return cards.map((c, i) => ({ id: c.id, top: tops[i] }));
}

/**
 * Everything the marked page draws.
 * @param {object} input
 *   model  buildAnnotatedWorking()'s result: cards[{ n, status, ... }], marks, allChecked, summary
 *   boxes  null, or one { x, y, w, h } (fractions) per card, in card order
 *   markReady  false when the page is not a marked result: no mark is shown (never a zero)
 */
export function buildMarkedPage({ model, boxes = null, markReady = true } = {}) {
  const cards = Array.isArray(model?.cards) ? model.cards : [];
  if (!cards.length) return null;
  const aligned = Array.isArray(boxes) && boxes.length === cards.length && boxes.every(validBox);
  const total = cards.length;
  // A stated condition is nothing to check, so it is not counted as a checked line (the engine's own count).
  const checked = cards.filter(c => c.status === 'checked').length;
  const first = cards.find(c => c.status === 'first-error') || null;
  const notFinished = cards.filter(c => c.status === 'incomplete').map(c => c.n);
  const quiet = cards.filter(c => isQuiet(c.status)).map(c => c.n);
  const stated = cards.filter(c => c.stated === true).length;
  const everyLine = !stated && !first && !quiet.length && !notFinished.length && cards.every(c => c.status === 'checked') && model.allChecked !== false && model.onlyArithmetic !== true && model.mixedAll !== true;

  // AI lines (server/platform/aiLineCheck) are counted by their own words on the teacher page (tallyOf), never as right and never as wrong; here they are not "not checked" either.
  const counts = { right: checked, wrong: first ? 1 : 0, unchecked: cards.filter(c => c.status !== 'checked' && c.status !== 'condition' && c.status !== 'first-error' && c.status !== 'ai-checked' && c.status !== 'ai-doubt').length };
  // The mark is the server's, copied as it is; a page that is not a marked result shows none.
  const markOf = markReady && model.marks && Number.isFinite(Number(model.marks.awarded)) && Number(model.marks.possible) > 0
    ? { awarded: Number(model.marks.awarded), possible: Number(model.marks.possible) } : null;
  const finalWrong = !!markOf && markOf.awarded === 0;
  // "Correct up to line N" is said only when every line above the cross is a tick or a stated condition: never over an unchecked line.
  const cleanAbove = first ? cards.filter(c => c.n < first.n).every(c => c.status === 'checked' || c.status === 'condition') : false;
  const parts = [];
  if (everyLine && !finalWrong) parts.push({ key: 'mp.head.every', vars: { total } });
  else if (!finalWrong && model.onlyArithmetic === true && !first && !quiet.length && !notFinished.length) parts.push({ key: 'mp.head.arithmetic', vars: { total } });
  else if (!finalWrong && model.mixedAll === true && !first && !quiet.length && !notFinished.length) parts.push({ key: 'mp.head.mixedAll', vars: { total } });
  else {
    // Where first, in words; then three separate counts. An unchecked line is never called wrong or right, and a zero part is left out.
    if (first) parts.push(first.n > 1 && cleanAbove ? { key: 'mp.sum.upTo', vars: { n: first.n - 1, m: first.n } } : { key: 'mp.sum.firstError', vars: { n: first.n } });
    else if (finalWrong) parts.push(counts.right > 0 ? { key: 'mp.sum.finalWrongChecked' } : { key: 'mp.sum.finalWrongNone' });
    if (counts.right) parts.push({ key: 'mp.sum.right', vars: { count: counts.right }, count: true });
    if (counts.wrong) parts.push({ key: 'mp.sum.wrong', vars: { count: counts.wrong }, count: true });
    if (counts.unchecked) parts.push({ key: 'mp.sum.unchecked', vars: { count: counts.unchecked }, count: true });
    if (stated) parts.push({ key: 'au.stated', au: true, vars: { count: stated }, count: true });  // Prithagoras wording (i18n/strings.au.js), no catalogue key
  }
  const mark = markOf;

  const judged = cards.map((card, i) => ({ n: card.n, index: i, card, status: card.status, box: aligned ? boxes[i] : null, collapsed: isQuiet(card.status) }));
  return {
    header: { parts, mark, everyLine, counts, finalWrong, stated },
    lines: judged,
    // Lines Pri could not read as maths are ONE card, not one each.
    // `unread`: the lines Pri could not read at all (the reading floor), a subset of `lines`; they get their own sentence.
    collapsed: quiet.length ? { lines: quiet, count: quiet.length, list: listOf(quiet), unread: cards.filter(c => c.status === 'unread').map(c => c.n), reason: model.unverified?.reason || null } : null,
    aligned,
    aiFeedback: model.aiFeedback ?? null,
    firstError: first ? first.n : null,
    // The engine's own index of the first break (0-based line index), when its report carries one.
    firstBreakLine: Number.isInteger(model.firstBreakIndex) && model.firstBreakIndex >= 0 && model.firstBreakIndex < cards.length ? model.firstBreakIndex + 1 : null
  };
}

/** The cards the comments column lists: every judged line that speaks, and the one collapsed card. */
export function commentItems(page) {
  if (!page) return [];
  const out = [];
  let collapsedAt = -1;
  page.lines.forEach((l, i) => {
    if (!l.collapsed) { out.push({ id: `l${l.n}`, kind: 'line', line: l, y: l.box ? l.box.y + l.box.h / 2 : null }); return; }
    if (collapsedAt < 0) {
      collapsedAt = out.length;
      out.push({ id: 'collapsed', kind: 'collapsed', lines: page.collapsed.lines, unread: page.collapsed.unread || [], y: null, boxes: [] });
    }
    const item = out[collapsedAt];
    if (l.box) item.boxes.push(l.box);
  });
  // the collapsed card sits level with the first line it speaks about
  for (const item of out) {
    if (item.kind === 'collapsed' && item.boxes.length) item.y = Math.min(...item.boxes.map(b => b.y + b.h / 2));
  }
  return out;
}
