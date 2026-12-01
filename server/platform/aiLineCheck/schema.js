// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the closed answer schema and its strict parser
//
// The model answers in this schema and no other. `parseResponse` keeps an item
// only when every field is exactly the right type and the item has no key
// outside the schema; anything else is DISCARDED (the line then shows what it
// shows today). Nothing here is trusted as a verdict: the parsed items are
// proposals for display, and the engine veto (veto.js) runs before any is shown.
// ─────────────────────────────────────────────────────────────────────────────
import { CLAIM_SCHEMA, guardClaim, isVerbatim, unparseable } from '../lineInterpreter/claims.js';

export const VERDICTS = Object.freeze(['correct', 'incorrect', 'cannot_tell']);
export const MAX_LINES = 40;
export const MAX_COMMENT_CHARS = 200;
export const MAX_SPAN_CHARS = 80;

const ITEM_KEYS = Object.freeze(['index', 'verdict', 'comment', 'wrong_span', 'corrected_rhs', 'claim']);

export const MAX_NOTE_CHARS = 900;
export const MAX_SENTENCE_CHARS = 260;
export const MAX_FIX_STEPS = 6;

export const RESPONSE_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['lines', 'note', 'mark_justification', 'fix_steps'],
  properties: {
    // the page-level feedback (the Examiner's note), then one sentence per criterion, then the shortest correct continuation from the first wrong line
    note: { type: 'string', maxLength: MAX_NOTE_CHARS },
    mark_justification: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false, required: ['criterion', 'sentence'], properties: { criterion: { type: 'integer', minimum: 0, maximum: 7 }, sentence: { type: 'string', maxLength: MAX_SENTENCE_CHARS } } } },
    fix_steps: { type: 'array', maxItems: MAX_FIX_STEPS, items: { type: 'string', maxLength: 160 } },
    lines: {
      type: 'array', maxItems: MAX_LINES,
      items: {
        type: 'object', additionalProperties: false, required: [...ITEM_KEYS],
        properties: {
          index: { type: 'integer', minimum: 0, maximum: MAX_LINES - 1 },
          verdict: { type: 'string', enum: [...VERDICTS] },
          comment: { type: 'string', maxLength: MAX_COMMENT_CHARS },
          wrong_span: { type: 'string', maxLength: MAX_SPAN_CHARS },
          corrected_rhs: { type: 'string', maxLength: MAX_SPAN_CHARS },
          claim: CLAIM_SCHEMA
        }
      }
    }
  }
});

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Parse the model's JSON text against the schema. `asked` is the set of line
 * indices the server asked about; `lines` the working's lines (for the verbatim
 * guard). Returns Map(index -> { verdict, comment, wrongSpan, correctedRhs, claim }).
 * Never throws. An item that is not exactly the schema, names a line that was not
 * asked, repeats a line, or has an unknown verdict is dropped whole.
 */
export function parseResponse(text, { asked, lines }) { return parseFull(text, { asked, lines }).lines; }

const TOP_FULL = ['lines', 'note', 'mark_justification', 'fix_steps'];
/**
 * The whole answer: { lines: Map, note, markJustification: [{criterion, sentence}], fixSteps: [string] }. The top level must be exactly `lines`
 * (the earlier shape) or the four keys of the schema; any other shape gives nothing. Page-level fields are parsed as plain strings here and are
 * NOT trusted: every sentence still goes through the sanitiser and the engine checks (feedback.js).
 */
export function parseFull(text, { asked, lines }) {
  const empty = { lines: new Map(), note: '', markJustification: [], fixSteps: [] };
  let parsed;
  try { parsed = JSON.parse(String(text ?? '')); } catch { return empty; }
  if (!isObject(parsed) || !Array.isArray(parsed.lines)) return empty;
  const keys = Object.keys(parsed);
  const full = keys.length === TOP_FULL.length && TOP_FULL.every(k => keys.includes(k));
  if (!full && !(keys.length === 1 && keys[0] === 'lines')) return empty;
  const out = new Map();
  const allowed = new Set(asked);
  for (const item of parsed.lines.slice(0, MAX_LINES)) {
    if (!isObject(item)) continue;
    const keys = Object.keys(item);
    if (keys.length !== ITEM_KEYS.length || !ITEM_KEYS.every(k => keys.includes(k))) continue;
    if (!Number.isInteger(item.index) || !allowed.has(item.index) || out.has(item.index)) continue;
    if (!VERDICTS.includes(item.verdict)) continue;
    if (typeof item.comment !== 'string' || typeof item.wrong_span !== 'string' || typeof item.corrected_rhs !== 'string') continue;
    const lineText = String(lines[item.index] ?? '');
    const wrongSpan = item.verdict === 'incorrect' && item.wrong_span && item.wrong_span.length <= MAX_SPAN_CHARS && isVerbatim(item.wrong_span, lineText) ? item.wrong_span : '';
    const correctedRhs = item.verdict === 'incorrect' && item.corrected_rhs.length <= MAX_SPAN_CHARS ? item.corrected_rhs.trim() : '';
    // The restated claim goes through the interpreter's own guard (verbatim tokens, whole-line coverage); a refused one is `unparseable`.
    const claim = isObject(item.claim) ? guardClaim(item.claim, lineText) : unparseable('not-an-object');
    out.set(item.index, { verdict: item.verdict, comment: item.comment, wrongSpan, correctedRhs, claim });
  }
  if (!full) return { ...empty, lines: out };
  const note = typeof parsed.note === 'string' && parsed.note.length <= MAX_NOTE_CHARS ? parsed.note : '';
  const markJustification = (Array.isArray(parsed.mark_justification) ? parsed.mark_justification : []).slice(0, 8)
    .filter(m => isObject(m) && Object.keys(m).length === 2 && Number.isInteger(m.criterion) && typeof m.sentence === 'string' && m.sentence.length <= MAX_SENTENCE_CHARS)
    .map(m => ({ criterion: m.criterion, sentence: m.sentence }));
  const fixSteps = (Array.isArray(parsed.fix_steps) ? parsed.fix_steps : []).slice(0, MAX_FIX_STEPS).filter(t => typeof t === 'string' && t.length <= 160 && t.trim());
  return { lines: out, note, markJustification, fixSteps };
}

/** The response schema for a request that asks about exactly `n` lines: one item for each, no more, no fewer (the model may not skip a line). */
export function responseSchemaFor(n) {
  const count = Math.max(0, Math.min(MAX_LINES, Number(n) || 0));
  return { ...RESPONSE_SCHEMA, properties: { ...RESPONSE_SCHEMA.properties, lines: { ...RESPONSE_SCHEMA.properties.lines, minItems: count, maxItems: count } } };
}
