// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · the written feedback: line explanations, the page note, the mark justification, how to fix it
//
// OWNER INSTRUCTION, 1 December 2026: "build the whole structure where open ai gives the feedback too and detailed feedback".
// Every text field the model returns passes the sanitiser and the anti-hallucination guard (sanitise.js) SENTENCE BY SENTENCE: a sentence that
// carries a number or relation that is not in the page, the question, the worked solution or an engine-computed value is dropped, and so is
// one that contradicts what the engine decided. The engine's verdicts, marks and corrected values are never replaced by the model's.
//
//   explainEngineLines   the model words WHY the engine ticked or crossed a line; the verdict stays the engine's; a contradiction is discarded
//   cleanNote            3 to 6 sentences for the Examiner's note slot; sentences that fail are dropped; nothing left, no note
//   cleanMarkJustification  one sentence per criterion, validated against the engine's award data (a different mark: discarded)
//   verifiedFixSteps     a connected prompt-grounded path or no path; no skipping invalid steps.
//                        Unsupported contracts point to the question's own worked solution.
// Nothing here sets or reads a mark except to COMPARE a sentence with the engine's own award.
// ─────────────────────────────────────────────────────────────────────────────
import { sanitiseComment, hasPositiveWording } from './sanitise.js';
import { connectedCorrection, promptDefinitions, statementCheck } from './veto.js';
import { makeChecker, statementsIn } from './statements.js';
import { MAX_SENTENCE_CHARS } from './schema.js';
import { ruleStatementOf } from '../../../client/src/engine/styleProofs.js';

export const LABEL = 'Feedback written by AI. Marks are set by Pri’s engine.';
const ERRORISH = /(?<!\bno\s)(?<!\bnot\s)(?<!\bwithout\s)(?<!\bany\s)\b(?:error|errors|mistake|mistakes|slip|slips|incorrect|wrong|incorrectly)\b/i;
// The engine cannot certify a whole page, so no sentence may say the page has no error or is all correct.
const WHOLE_PAGE_CLAIM = /\b(?:nothing|no (?:errors?|mistakes?|slips?)|nothing is (?:identified as )?wrong|everything is correct|all (?:the )?(?:lines|working|steps) (?:are|is) correct|no (?:wrong|incorrect) (?:lines?|steps?)|according to the recorded)\b/i;
const sentencesOf = text => String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).map(s => s.trim()).filter(Boolean);

/** The text the engine itself holds for a line (its reason, its diagnosis, its corrected line): numbers in it are the engine's own. */
export function engineTextOf(line) {
  if (!line) return '';
  const d = line.diagnosis || {};
  return [line.note, d.message, d.whatChanged, d.whyWrong, d.corrected, d.check, line.explain?.short, line.explain?.sentence].filter(x => typeof x === 'string').join(' ');
}

/** What the model is told the engine said, per line (short): so a generic engine reason can be put in words. */
export function engineFact(line) {
  const t = engineTextOf(line).replace(/\$/g, '').replace(/\s+/g, ' ').trim();
  return t.slice(0, 200);
}

/**
 * Comments on the lines the engine DECIDED. Returns [{ index, kind: 'engine-explain', comment }].
 * A comment that contradicts the engine (calls an engine tick wrong, an engine cross correct), says "cannot tell", fails the sanitiser, or
 * is the model's reading of a line it was not asked about, is discarded: there is no generic fallback here (the engine's own reason stands).
 */
export function explainEngineLines({ parsed, indices, lines, report, prompt, reference, checker = checkerFor({ lines, report, prompt, reference }) }) {
  const out = [];
  const rl = Array.isArray(report?.lines) ? report.lines : [];
  for (const i of indices) {
    const p = parsed.get(i);
    const e = rl[i];
    if (!p || !e) continue;
    if (e.status === 'ok' && p.verdict !== 'correct') continue;          // the engine's tick is never contradicted
    if (e.status === 'break' && p.verdict !== 'incorrect') continue;     // nor its cross
    // any other line (after the first cross, a restated question, a stated condition): the model's comment on what it does or whether it follows; no verdict is shown
    const clean = sanitiseComment(p.comment, { line: lines[i], above: lines[i - 1] ?? '', prompt, solution: reference, extra: engineTextOf(e), lineCount: lines.length, verify: t => checker.check(t, { upTo: i }) });
    // positive wording only on a line the engine ticked: any other line (a cross, a line after it, a restated question) gets none
    if (clean && (e.status === 'ok' || e.status === 'also' || !hasPositiveWording(clean))) out.push({ index: i, kind: 'engine-explain', comment: clean });
  }
  return out;
}

/** The sentence checker for a page: quotes may come from the lines, the question, the worked solution and the engine's own reasons. */
export function checkerFor({ lines, report, prompt, reference, rows = null }) {
  const quotable = `${(report?.lines || []).map(engineTextOf).join('\n')}\n${(rows || []).map(r => `${r.text} ${r.reason ?? ''}`).join('\n')}`;
  return makeChecker({ lines, prompt, reference, quotable });
}

const pageContext = ({ lines, report, prompt, reference, marks, checker = null }) => ({
  verify: checker ? s => checker.check(s) : undefined,
  line: lines.join('\n'), above: '', prompt, solution: reference, lineCount: lines.length,
  extra: `${(report?.lines || []).map(engineTextOf).join(' ')} ${marks ? `${marks.awarded} ${marks.possible}` : ''}`
});

// What the note may not say: praise, hedges, "the student", headings as a nit, anything about marks (the mark-justification section is where marks are said).
const NOTE_BANNED = /\b(?:the student|perhaps|possibly|seems?|appears? to|might|may have|arguably|it is possible|great|well done|excellent|good job|nice|fine|headings?|omitted?|marks?)\b/i;

// A sentence that names the engine's first error line, or calls a line the first error, may say only what the engine itself says about it.
const STOP_WORDS = new Set(['this', 'that', 'there', 'their', 'with', 'from', 'have', 'been', 'were', 'than', 'then', 'when', 'what', 'which', 'line', 'lines', 'first', 'error', 'mistake', 'step', 'wrong', 'value', 'because', 'where', 'does', 'into', 'also', 'here', 'should', 'would', 'could', 'about', 'after', 'before', 'while', 'only', 'your', 'they', 'them', 'these', 'those']);
const wordsOf = t => (String(t).toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !STOP_WORDS.has(w));
const numbersIn = t => (String(t).replace(/[−‒–—]/g, '-').match(/\d+(?:\.\d+)?/g) || []).map(Number);
const NAMES_FIRST_ERROR = /\bfirst\s+(?:error|mistake|slip|wrong|incorrect)|\bwhere\s+(?:it|the\s+(?:working|page))\s+first\b/i;
/** The sentence cut down to the clauses the engine's own text supports, or null when too little is left. null engineText: only the structural clauses stay. */
export function trimToEngine(sentence, { engineText = '', lineText = '' } = {}) {
  const parts = String(sentence).split(/(,\s+|;\s+|\s+(?:and|so|because|which|but|since|meaning|showing)\s+)/i);
  const eNums = new Set([...numbersIn(engineText), ...numbersIn(lineText)]);
  const eWords = new Set(wordsOf(engineText));
  const squashed = engineText.replace(/[\s$]+/g, '').toLowerCase();
  let out = '', cut = false;
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i].trim().replace(/[.!?]+$/, '');
    if (!text) continue;
    let supported = false;
    if (/\bline\s+\d+\b/i.test(text) || NAMES_FIRST_ERROR.test(text)) supported = true;
    else if (squashed && squashed.includes(text.replace(/[\s$]+/g, '').toLowerCase())) supported = true;
    else {
      const nums = numbersIn(text), words = wordsOf(text);
      const overlap = words.filter(w => eWords.has(w)).length;
      supported = nums.every(n => eNums.has(n)) && (nums.length > 0 || (words.length > 0 && overlap >= Math.ceil(words.length / 2)));
    }
    if (!supported) { cut = true; break; }                  // the sentence stops at the first clause the engine does not support
    out += (out ? parts[i - 1] : '') + text;
  }
  if (!cut) return String(sentence);
  return out.split(/\s+/).length >= 5 ? `${out.replace(/[\s,;]+$/, '')}.` : null;
}

// A finite rule vocabulary; model prose is never a certificate that a rule
// is applicable. For named-rule sentences, render a server-owned factual
// description of the question's instruction or a recognised written formula.
const RULE_IDS = Object.freeze(['product','quotient','chain','power']);
function ruleEvidenceSentence(sentence,{prompt,lines,report}) {
  if (!/\b(?:rule|theorem|identity|formula)\b/i.test(sentence)) return undefined;
  const ids=RULE_IDS.filter(id=>new RegExp('\\b'+id+'\\s+rule\\b','i').test(sentence));
  if (ids.length!==1) return null;
  const id=ids[0], name=id+' rule';
  const asked=new RegExp('\\b(?:use|apply|using)\\s+(?:the\\s+)?'+id+'\\s+rule\\b','i').test(String(prompt??''));
  const at=lines.findIndex((t,i)=>{
    try {
      if (ruleStatementOf(t)?.kind!==id) return false;
      const r=report?.lines?.[i];
      return asked || (r?.status==='ok' && r?.tickClass==='rule-statement');
    } catch { return false; }
  });
  if(at>=0) return 'You state the '+name+' on line '+(at+1)+'.';
  return asked?'The question asks you to use the '+name+'.':null;
}

/** The Examiner's note: the sentences that pass, at most six, or null. `firstBreakLine` is 1-based or null (the engine's first cross). */
export function cleanNote({ note, lines, report, prompt, reference, marks, firstBreakLine, doubtLines = [], checker = checkerFor({ lines, report, prompt, reference }) }) {
  const ctx = pageContext({ lines, report, prompt, reference, marks, checker });
  const defs = promptDefinitions(prompt);
  const kept = [];
  for (const s of sentencesOf(note)) {
    if (NOTE_BANNED.test(s)) continue;
    // maths the sentence states is checked by the engine against the question's own definition: refuted drops the sentence, proved lets its numbers stand
    let refuted = false, proved = '';
    for (const st of statementsIn(s)) {
      const verdict = statementCheck(st, defs);
      if (verdict === 'refuted') refuted = true; else if (verdict === 'proved') proved += ` ${st}`;
    }
    if (refuted) continue;
    const clean = sanitiseComment(s, proved ? { ...ctx, extra: `${ctx.extra}${proved}` } : ctx, { allowAdvice: true, maxChars: MAX_SENTENCE_CHARS });
    if (!clean || WHOLE_PAGE_CLAIM.test(clean)) continue;
    const ruleSentence=ruleEvidenceSentence(clean,{prompt,lines,report});
    if (ruleSentence!==undefined) {
      if (ruleSentence && !kept.includes(ruleSentence)) kept.push(ruleSentence);
      if (kept.length===6) break;
      continue;
    }
    // line numbers it names must be real lines; the one it calls an error must be the engine's first cross
    const named = [...clean.matchAll(/\bline\s+(\d+)/gi)].map(m => Number(m[1]));
    if (named.some(n => n < 1 || n > lines.length)) continue;
    if (ERRORISH.test(clean)) {
      if (!firstBreakLine && !doubtLines.length) continue;                                    // the engine found nothing wrong: no sentence may say there is
      if (firstBreakLine && named.length && !named.includes(firstBreakLine) && !named.every(n => n > firstBreakLine)) continue;
    }
    let said = clean;
    if (firstBreakLine && (named.includes(firstBreakLine) || NAMES_FIRST_ERROR.test(clean))) {
      const trimmed = trimToEngine(clean, { engineText: engineTextOf(report?.lines?.[firstBreakLine - 1]), lineText: lines[firstBreakLine - 1] ?? '' });
      if (!trimmed) continue;
      said = trimmed;
    }
    kept.push(said);
    if (kept.length === 6) break;
  }
  return kept.length ? kept.join(' ') : null;
}

/**
 * The mark justification is rendered exclusively from immutable engine award data.
 * Model wording cannot certify an award or a loss. With no criteria the totals are said.
 */
export function markJustificationOf({ rows, marks }) {
  const plain = t => String(t ?? '').replace(/\$/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
  const s = n => (n === 1 ? '' : 's');
  if (Array.isArray(rows) && rows.length) {
    return rows.map((r, i) => {
      const at = Array.isArray(r.lines) && r.lines.length ? ` (line${r.lines.length > 1 ? 's' : ''} ${r.lines.join(' and ')})` : '';
      const what = plain(r.text);
      const why = r.reason ? ` ${plain(r.reason)}.` : '';
      return { criterion: i, sentence: r.awarded ? `${r.marks} mark${s(r.marks)}: ${what}${at}.${why}` : `0 of ${r.marks} mark${s(r.marks)}: ${what}.${why || ' Not earned.'}`, source: 'engine' };
    });
  }
  if (marks && Number.isFinite(marks.awarded) && marks.possible > 0) {
    return [{ criterion: 0, sentence: marks.awarded >= marks.possible ? `${marks.awarded} of ${marks.possible} mark${s(marks.possible)}: the final answer is correct.` : marks.awarded > 0 ? `${marks.awarded} of ${marks.possible} marks: the final answer is not correct, so only part of the working was credited.` : `0 of ${marks.possible} mark${s(marks.possible)}: the final answer is not correct.`, source: 'engine' }];
  }
  return [];
}

const MARK_N = /(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?)\s*)?marks?\b/gi;
/**
 * rows: the engine's award data [{ text, marks, awarded, lines: [1-based] }]. A sentence is kept for a criterion only if it passes the sanitiser (marks may
 * be named here), says nothing the engine's award contradicts (the number of marks, earned or lost) and names only that criterion's lines.
 */
export function cleanMarkJustification({ items, rows, lines, report, prompt, reference, marks, checker = checkerFor({ lines, report, prompt, reference, rows }) }) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const ctx = pageContext({ lines, report, prompt, reference, marks, checker });
  ctx.extra += ` ${rows.map(r => `${r.text} ${r.marks} ${r.lines?.join(' ') ?? ''}`).join(' ')}`;
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const row = rows[it.criterion];
    if (!row || seen.has(it.criterion)) continue;
    const clean = sanitiseComment(it.sentence, ctx, { allowMarks: true, allowAdvice: true, maxChars: MAX_SENTENCE_CHARS });
    if (!clean) continue;
    let bad = false;
    for (const m of clean.matchAll(MARK_N)) {
      const a = Number(m[1]), b = m[2] === undefined ? null : Number(m[2]);
      if (b !== null ? !(a === (row.awarded ? row.marks : 0) && b === row.marks) : !(a === row.marks || a === (row.awarded ? row.marks : 0))) bad = true;
    }
    for (const m of clean.matchAll(/\b(\d+)\s+of\s+(\d+)\b/g)) if (!(Number(m[1]) === (row.awarded ? row.marks : 0) && Number(m[2]) === row.marks)) bad = true;
    if (row.awarded && /\b(?:lost|not awarded|no mark|missed|was not earned|not earned)\b/i.test(clean)) bad = true;
    if (!row.awarded && !/\b(?:not earned|not awarded|not given|lost|0\s+of\s+\d+|0\s*\/\s*\d+)\b/i.test(clean)) bad = true;
    const lineRefs = [...clean.matchAll(/\blines?\s+(\d+)/gi)].map(m => Number(m[1]));
    if (lineRefs.some(n => n < 1 || n > lines.length)) bad = true;
    // a sentence about a criterion may name only the lines the engine tied to it (when it tied any)
    if (Array.isArray(row.lines) && row.lines.length && lineRefs.some(n => !row.lines.includes(n))) bad = true;
    if (!bad) { seen.add(it.criterion); out.push({ criterion: it.criterion, sentence: clean }); }
  }
  return out;
}

/**
 * A complete connected correction, or null. Never skip a failed step or
 * present an unsupported endpoint contract as a verified derivation.
 */
export function verifiedFixSteps({ steps, lines, wrongIndex, prompt, key = null }) {
  return connectedCorrection({ steps, lines, wrongIndex, prompt, key });
}
