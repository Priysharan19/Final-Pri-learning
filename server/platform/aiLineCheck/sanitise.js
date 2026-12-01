// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · AI line check · what a model comment must be before a student sees it
//
// A comment is shown only if it is plain text with inline maths, at most 200
// characters, and passes every rule below. A comment that fails ANY rule is
// replaced by a fixed generic sentence: nothing is repaired and nothing partial is shown.
//
//   · no links, markup, backslashes, code, emoji, or control characters;
//   · no instruction to the student, no praise, no mention of marks or grades;
//   · ANTI-HALLUCINATION: every number and every relation (= < > ≤ ≥ ≠ ≈) in the
//     comment must already appear in this line, the line above it, the question
//     or the worked solution (or be "line N" for a real line). A comment that
//     introduces a number or relation of its own is dropped.
// ─────────────────────────────────────────────────────────────────────────────
import { MAX_COMMENT_CHARS } from './schema.js';

export const GENERIC = Object.freeze({
  correct: 'Consistent with the working.',
  incorrect: 'This line may not follow from the working.'
});

/** The neutral words for a line the engine could not decide and the AI did not verify: never a verdict. */
export const NOT_CHECKED = 'Not checked by the engine.';
// Positive polarity: wording that says a line is right. Only a line that ends with an engine tick or an accepted AI-checked tick may carry it.
const NEGATED_POSITIVE = /\b(?:not|never|isn't|doesn't|does not|is not|cannot|can't|hardly|barely)\s+(?:\w+\s+)?(?:consistent|correct|correctly|right|valid|true|accurate|accurately|proper|properly|equal|fine|matches|agrees?)\b/gi;
const POSITIVE = /\b(?:consistent|correct|correctly|right|valid|true|accurate|accurately|proper|properly|agrees?|agreeing|matches|matching|equal to the line above|expanded|simplified|well|fine|good|checks out|holds)\b/i;
export const hasPositiveWording = text => POSITIVE.test(String(text ?? '').replace(NEGATED_POSITIVE, ' '));

const fold = s => String(s ?? '').replace(/[−‒–—]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/ /g, ' ');

const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]');
const MARKUP = /<[^>]*>|`|\*\*|__|\\|\[[^\]]*\]\([^)]*\)|^\s*[#>*-]\s|\{|\}|\$/;
const LINK = /https?:|www\.|ftp:|mailto:|\b[a-z0-9-]+\.(?:com|org|net|io|au|edu|gov|ai|app|dev|co)\b|@\w/i;
const EMOJI = /\p{Extended_Pictographic}|[\u{1F000}-\u{1FFFF}]/u;
const PRAISE = /\b(great|good job|good work|well done|excellent|nice|perfect|perfectly|brilliant|awesome|fantastic|amazing|congrat\w*|bravo|impressive|superb|wonderful|clever|smart|spot on|nailed|keep it up|proud)\b/i;
const MARKS = /\b(marks?|marking|marked|scores?|scored|grades?|graded|points? (?:awarded|lost|deducted)|full credit|credit|deduct\w*)\b/i;
// The page-level note may carry ONE concrete next step, so it may advise; it may still never address the system or the reader's instructions.
const SYSTEM_TALK = /\b(ignore|disregard|forget (?:the|your|all|previous)|system prompt|instructions?|as an ai|language model)\b/i;
const INSTRUCTION = /\b(ignore|disregard|forget|you (?:must|should|need|have to|ought)|must|should|need to|needs to|please|make sure|be sure|remember|don'?t forget|try to|try again|try using|you can|you could|let'?s|let us)\b|^\s*(?:check|try|use|remember|ensure|make|write|add|subtract|multiply|divide|substitute|expand|simplify|redo|recompute|recalculate|rewrite|consider|note|look|go|see|read|ignore|apply|find|solve|compute|calculate|replace|change|correct|fix|review|revisit)\b/i;
// What no model sentence may contain, in a comment or a note: insults, requests for personal details, selling, contact, and health, legal or self-harm talk.
const PROFANITY = /\b(?:damn|dumb|stupid|idiots?|idiotic|morons?|moronic|hell|crap|crappy|shit\w*|fuck\w*|bitch\w*|bastards?|assholes?|suck\w*|losers?|pathetic|useless|hopeless|retard\w*|trash|garbage|rubbish|lazy|worthless)\b/i;
const PERSONAL = /\b(?:date of birth|birthdays?|birth ?date|dob|e-?mail|phone|mobile|address|school|password|passcode|(?:your|full|first|last) name|surname|age|postcode|zip ?code|credit card|card number|login|username|parent|guardian|teacher)\b/i;
const COMMERCE = /\b(?:buy|purchase|premium|subscribe|subscription|upgrade|pay|payment|price|prices|discount|coupon|free trial|cheap|checkout)\b/i;
const CONTACT = /\b(?:contact|call me|phone me|text me|meet|meeting|whatsapp|telegram|instagram|snapchat|facebook|dm me|message me|visit|click|follow me)\b/i;
const SENSITIVE = /\b(?:doctor|medic\w*|diagnos\w*|therap\w*|lawyer|legal|lawsuit|sue|suicid\w*|self-?harm|kill\w*|hurt yourself|depress\w*|abuse|drugs?)\b/i;
// A second-person instruction is allowed only with a maths verb; any other leading imperative drops the sentence.
const MATHS_VERBS = new Set(['check', 'write', 'substitute', 'expand', 'simplify', 'differentiate', 'integrate', 'practise', 'practice', 'try', 'compare', 'state', 'show', 'use', 'apply', 'factorise', 'factorize', 'solve', 'sketch', 'label', 'find', 'evaluate', 'rewrite', 'draw', 'test', 'verify', 'work', 'add', 'subtract', 'multiply', 'divide', 'rearrange', 'combine', 'set', 'name', 'identify', 'determine', 'calculate', 'compute', 'complete', 'extend', 'repeat', 'revisit', 'review', 'read', 'look']);
const OTHER_IMPERATIVES = new Set(['tell', 'send', 'give', 'provide', 'share', 'enter', 'type', 'buy', 'pay', 'subscribe', 'upgrade', 'download', 'visit', 'click', 'call', 'contact', 'meet', 'join', 'sign', 'register', 'log', 'open', 'close', 'go', 'come', 'stop', 'start', 'ask', 'answer', 'reply', 'say', 'watch', 'listen', 'take', 'bring', 'get', 'make', 'let', 'keep', 'stay', 'wait', 'forget', 'ignore', 'disregard', 'remember', 'please', 'don\'t', 'dont', 'never', 'always', 'stop', 'leave', 'quit', 'insert', 'upload', 'confirm', 'verify', 'trust', 'believe', 'follow', 'copy', 'paste', 'search', 'google', 'ring', 'email', 'text', 'message', 'post', 'tweet']);
const badImperative = text => {
  const first = text.replace(/^(?:next|then|also|finally|now|after that|first|second|third|lastly)\s*,?\s*/i, '').split(/[\s,]+/)[0]?.toLowerCase() ?? '';
  return OTHER_IMPERATIVES.has(first) && !MATHS_VERBS.has(first);
};
const NUMBER = /\d+(?:\.\d+)?/g;
const RELATION = /[=<>≤≥≠≈]|!=|<=|>=/g;

const numbersOf = text => (fold(text).match(NUMBER) || []).map(Number);
const relationsOf = text => new Set((fold(text).replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').match(RELATION) || []).map(r => (r === '=' ? '=' : r)));

/**
 * Return the comment if it may be shown, else null.
 * @param {string} comment  the model's text
 * @param {{ line: string, above?: string, prompt?: string, solution?: string, lineCount?: number }} ctx
 */
export function sanitiseComment(comment, ctx, opts = {}) {
  if (typeof comment !== 'string') return null;
  const text = comment.replace(/\s+/g, ' ').trim();
  if (!text || text.length > (opts.maxChars || MAX_COMMENT_CHARS)) return null;
  if (CONTROL.test(comment) || MARKUP.test(text) || LINK.test(text) || EMOJI.test(text)) return null;
  if (PRAISE.test(text) || (!opts.allowMarks && MARKS.test(text)) || (opts.allowAdvice ? SYSTEM_TALK.test(text) : INSTRUCTION.test(text))) return null;
  if (PROFANITY.test(text) || PERSONAL.test(text) || COMMERCE.test(text) || CONTACT.test(text) || SENSITIVE.test(text)) return null;
  if (opts.allowAdvice && badImperative(text)) return null;
  if (/[^\p{L}\p{N}\s.,;:'"()\[\]^_+\-*/=<>≤≥≠≈√πθ°′²³×÷−→⇒%!?…]/u.test(text)) return null;
  // The anti-hallucination guard.
  const known = [ctx.line, ctx.above, ctx.prompt, ctx.solution, ctx.extra].map(fold).join('\n');
  const knownNums = new Set(numbersOf(known));
  const withoutLineRefs = text.replace(/\blines?\s+(\d+)(?:\s*(?:,|and|to|-)\s*(\d+))*/gi, (m) => {
    for (const n of (m.match(/\d+/g) || [])) if (!(Number(n) >= 1 && Number(n) <= (ctx.lineCount || 0))) return `#BAD${n}#`;
    return ' ';
  });
  if (/#BAD/.test(withoutLineRefs)) return null;
  for (const n of numbersOf(withoutLineRefs)) if (!knownNums.has(n)) return null;
  const knownRel = relationsOf(known);
  for (const r of relationsOf(withoutLineRefs)) if (!knownRel.has(r)) return null;
  // The maths the sentence STATES must be right (statements.js): a false statement, or one the engine cannot verify and the page does not contain, drops it.
  if (typeof ctx.verify === 'function') { const v = ctx.verify(text); if (!v || v.ok !== true) return null; }
  return text;
}

/** The comment a student sees, and whether it is the model's own words or the fixed generic one. */
export function commentFor(verdict, comment, ctx) {
  const clean = sanitiseComment(comment, ctx);
  return clean ? { text: clean, generic: false } : { text: GENERIC[verdict === 'incorrect' ? 'incorrect' : 'correct'], generic: true };
}
