// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · Answer checker + Pri Reason safety layer
//
// The mature answer-format checker remains in checker-core.js. This facade keeps
// that API stable while routing mathematical working through Pri Reason.
// ─────────────────────────────────────────────────────────────────────────────

import en from '../i18n/strings.en.js';
import { normalize, parse, evaluate, exprEquivalent, ambiguousReadings, ambiguousForms, spacedExponent, numsClose, variablesOf, withEvaluationBudget, equationHoldsNear } from './expr.js';

// Every sum term and counting-loop turn spent while one answer or one page of
// working is checked comes out of this — see "What an evaluation may cost" in expr.js.
const EVALUATION_BUDGET = 50000;
import { diagnoseStep } from './diagnose.js';
import { assessCalculusLine, assessOnPage, pageClaims, calculusContext, lineProvenFalse, refineDerivativeLine, sideLine, unbracketedReadings } from './calculusSteps.js';
import { diagnoseTopicLine } from './misconceptions/topics/index.js';
import { answerTooLong } from './checker-core.js';
import { changedTerm } from './slips.js';
import { checkGeometry } from './geometryFacts.js';
import { checkProof } from './proofSteps.js';
import { SIDE_LABEL, labelConfirms, proofVerdict } from './proofShape.js';
import {
  assessEquationLine, sameEquationClaim, sameExpressionClaim,
  assessRelationLine, assessDerivativeLine, differentiateAst, parseRelation
} from './reason-v2-safe.js';
import { assessEvaluationLine, assessPointLine } from './reason-v3.js';
import { assessFormulaLine, bareNumbers, chainDiagnosis, cleanLine, evaluateChain, givensLine, isNumberText, labelKey, listsValues, matchesShape, readChain, sameValue, substitutionShapes, valueUnder } from './reason-chain.js';
import { assessRelationChainLine, assessModulusInequalityLine, compareDomainAwareEquationClaims, equationSolutionSet, relateSolutionSets } from './reason-v4.js';
import { assessAreaLine, AREA_STAGE_KINDS } from './reason-area.js';
import { texToPlain } from './texToPlain.js';
import { cleanInput, parseNumericInput, checkAnswer as coreCheckAnswer } from './checker-core.js';
import { lostMarks, ruleKeyFor } from './lost-marks.js';
import { expLogSolutionSet, isExpLogLine, domainAt, domainFreeRoot, sameReducedForm } from './reason-explog.js';
import { stepCheckValueChain } from './valueChain.js';
import { stepCheckVectorChain } from './vectorChain.js';

export { lostMarks, ruleKeyFor };

export { cleanInput, parseNumericInput };

/** The single letters the question itself uses (its function, its parameters): never read as a letter the student defined. */
function pageKnownLetters(prompt, meta) {
  const spans = [...String(prompt || '').matchAll(/\$([^$]+)\$/g)].map(m => m[1]).join(' ');
  return new Set((`${spans} ${meta?.canonical || ''} ${meta?.source || ''}`.replace(/\\[a-zA-Z]+/g, ' ').replace(/\b(?:sin|cos|tan|sec|cosec|csc|cot|ln|log|exp|sqrt|arc[a-z]+)\b/gi, ' ').match(/(?<![A-Za-z])[A-Za-z](?![A-Za-z])/g) || []));
}

function malformedRatioInput(rawInput) {
  const s = cleanInput(rawInput).replace(/\bto\b/gi, ':').replace(/\s+/g, '');
  const hasColon = s.includes(':');
  const hasSlash = s.includes('/');
  if (hasColon && hasSlash) return true;
  if (!hasColon && !hasSlash) return false;
  const parts = s.split(hasColon ? ':' : '/');
  return parts.length !== 2 || parts.some(part => part === '');
}

export function checkAnswer(question, rawInput) {
  return withEvaluationBudget(EVALUATION_BUDGET, () => checkAnswerWithinBudget(question, rawInput));
}
function checkAnswerWithinBudget(question, rawInput) {
  if (question?.answerType === 'working') return checkWorking(question, String(rawInput ?? ''));
  // A sketch's feature set is structured data with its own 8 kB cap (graphFeatures.readFeatureSet).
  if (question?.answerType === 'graph-sketch') return coreCheckAnswer(question, rawInput);
  // A diagram question's parts, each marked by the rule for its kind (geometryFacts.js).
  if (question?.answerType === 'geometry') return checkGeometry(question, rawInput);
  // A proof is never marked automatically: its algebra is checked as evidence for a teacher (proofSteps.js).
  if (question?.answerType === 'proof') return checkProof(question, rawInput);
  const long = answerTooLong(rawInput);
  if (long) return long;
  if (question?.answerType === 'ratio' && malformedRatioInput(rawInput)) {
    return { correct: false, feedback: 'Write the ratio with exactly two parts, like 2 : 3.' };
  }
  return coreCheckAnswer(question, rawInput);
}

const TEXT_SHAPE_CODES = new Set(['operator-swapped', 'one-side-only']);
function expLogText(text, meta) {
  if (typeof text !== 'string' || !meta?.variable) return false;
  try { return isExpLogLine(parse(normalize(text)), meta.variable); } catch { return false; }
}

/**
 * The same root, to floating-point noise. A proved root is computed, not
 * written, so the rounded-decimal band of numsClose (0.973 for ln(7)/2) is
 * not applied: an intermediate line is held to the value, as V1 holds it.
 */
function sameRoot(a, b) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** A root as the student would read it: a whole number when it is one, else ten significant figures. */
function shownRoot(value) {
  const rounded = Math.round(value);
  return Math.abs(value - rounded) <= 1e-9 * Math.max(1, Math.abs(value)) ? rounded : Number(value.toPrecision(10));
}

function uniqueNumeric(values) {
  const out = [];
  for (const v of values || []) {
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    if (!out.some(x => numsClose(x, n, 1e-7))) out.push(n);
  }
  return out;
}

function lostRootDiagnosis(variable, kept, total) {
  return {
    code: 'lost-root',
    title: 'A solution was dropped',
    message: `${variable} = ${kept} is one valid solution, but the original equation has ${total} solutions. This line has thrown at least one away.`,
    fix: 'When an equation branches, keep every branch until each solution has been checked.',
    confidence: 'high'
  };
}

function extraListedRootDiagnosis(variable, value) {
  return {
    code: 'extraneous-solution',
    title: 'An extra solution was introduced',
    message: `${variable} = ${value} is listed here, but it does not solve the original equation.`,
    fix: 'Check every proposed solution in the original equation before keeping it.',
    confidence: 'high'
  };
}

// ── Diagnosis confidence ─────────────────────────────────────────────────────
// Every diagnosis that leaves Step Check says how sure the engine is. `high`
// means exactly one authored move reproduces the student's line, or the line
// was disproved outright against the authored solution; `medium` means more
// than one move fits, or the verdict rests on a counterexample alone. The copy
// a student reads hedges medium ("This looks like …") and states high.
export const DIAGNOSIS_CONFIDENCE = ['high', 'medium'];

function withConfidence(diagnosis) {
  if (!diagnosis || typeof diagnosis !== 'object') return diagnosis;
  const confidence = DIAGNOSIS_CONFIDENCE.includes(diagnosis.confidence) ? diagnosis.confidence : 'medium';
  return diagnosis.confidence === confidence ? diagnosis : { ...diagnosis, confidence };
}

/** The one-line verdict for a broken line, hedged when the diagnosis is not certain. */
export function diagnosisVerdict(diagnosis, lineNumber) {
  const d = withConfidence(diagnosis);
  if (!d || d.code === 'counterexample') return 'There’s a slip in your working. Step Check has marked the line where it breaks.';
  const where = lineNumber ? `: line ${lineNumber} is marked below.` : '.';
  return d.confidence === 'high' ? `${d.title}${where}` : `This looks like: ${d.title}${where}`;
}

// ── Pairs of linear equations (and any system with one authored solution) ───
// A system pins its solution, so every equation a student writes on the way is
// a consequence of it exactly when it holds at that solution — the line can be
// proved or disproved by substitution alone, whichever variable it is in. A
// pair "x = 2, y = 3" and a point "(2, 3)" are read the same way.
function systemDiagnosis(vars, sol, L, R) {
  const fmt = v => Number(Number(v).toPrecision(10));
  return {
    code: 'system-line-false',
    title: 'This line is not true for the solution of the system',
    message: `With ${vars.map(v => `${v} = ${fmt(sol[v])}`).join(' and ')}, the solution of the pair, this line reads ${fmt(L)} = ${fmt(R)}, which is false.`,
    fix: 'Compare it term by term with the line above: a term or a sign changed on the way, or the substitution was made into the wrong equation.',
    confidence: 'high'
  };
}

export function assessSystemLine({ text, meta = null } = {}) {
  const vars = Array.isArray(meta?.variables) && meta.variables.length ? meta.variables : Object.keys(meta?.solution || {});
  const sol = meta?.solution || {};
  if (!vars.length || vars.some(v => !Number.isFinite(Number(sol[v])))) {
    return { status: 'note', trusted: false, note: 'Pri needs the authored solution of the system before it can verify this line.' };
  }
  const env = {};
  for (const v of vars) env[v] = Number(sol[v]);
  const src = String(text || '').trim().replace(/[−–—]/g, '-').replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '');
  if (!src) return { status: 'note', trusted: false, note: 'Skipped: an empty line.' };

  const holds = ast => {
    const L = evaluate(ast.l, env), R = evaluate(ast.r, env);
    if (!Number.isFinite(L) || !Number.isFinite(R)) return null;
    return { same: Math.abs(L - R) <= Math.max(1e-6, Math.abs(L), Math.abs(R)) * 1e-6, L, R };
  };

  // "(2, 3)" — the solution as a point, in the order the variables were named
  if (vars.length === 2 && !src.includes('=')) {
    const assessed = assessPointLine({ text: src, meta: { kind: 'point', x: env[vars[0]], y: env[vars[1]] } });
    if (assessed.status !== 'note') return assessed;
  }
  if (!src.includes('=')) return { status: 'note', trusted: false, note: 'Not checked: this line makes no claim this question’s check can test.' };

  // "x = 2, y = 3" / "x = 2 and y = 3" — every part must hold
  const parts = src.split(/,|;|\band\b/i).map(p => p.trim()).filter(Boolean);
  if (!parts.length) return { status: 'note', trusted: false, note: 'Skipped: I couldn’t read this line safely.' };
  for (const part of parts) {
    let ast;
    try { ast = parse(normalize(part)); } catch { return { status: 'note', trusted: false, note: 'Not checked: this question’s check covers the lines that lead to the answer.' }; }
    if (ast.t !== 'equation') return { status: 'note', trusted: false, note: 'Skipped: this is not an equation.' };
    const h = holds(ast);
    if (!h) return { status: 'note', trusted: false, note: 'Skipped: this line could not be evaluated at the solution.' };
    if (!h.same) {
      const diagnosis = systemDiagnosis(vars, sol, h.L, h.R);
      return { status: 'break', trusted: false, note: diagnosis.message, diagnosis };
    }
  }
  return { status: 'ok', trusted: true };
}

/**
 * Read a natural final solution list before normalize() removes commas.
 * Accepted forms include:
 *   x = 3 or x = -3
 *   x = 3, -3
 *   x = 3; x = -3
 * A single equation is deliberately not handled here.
 */
function readSolutionList(raw, meta) {
  if (meta?.kind !== 'equation' || !meta.variable || !Array.isArray(meta.solutions)) return null;
  let src = String(raw || '').trim()
    .replace(/[−–—]/g, '-')
    .replace(/^∴\s*/, '')
    .replace(/^(so|hence|then|therefore)\s+/i, '');
  if (!/(\bor\b|,|;)/i.test(src)) return null;
  const variable = String(meta.variable).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lead = new RegExp(`^${variable}\\s*=\\s*`, 'i');
  const parts = src.split(/\bor\b|,|;/i).map(s => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // "x + 3 = 0 or x + 6 = 0" is how NCERT writes the two branches of a factorised
  // quadratic on one line. Each part names its root as directly as "x = -3".
  const branch = new RegExp(`^${variable}\\s*([+-])\\s*(.+?)\\s*=\\s*0$`, 'i');
  const values = [];
  for (let part of parts) {
    part = part.replace(lead, '').trim();
    if (!part) return { values: [], invalid: true };
    if (part.includes('=')) {
      const m = part.match(branch);
      if (!m) return { values: [], invalid: true };
      try { values.push((m[1] === '+' ? -1 : 1) * parseNumericInput(m[2]).value); }
      catch { return { values: [], invalid: true }; }
      continue;
    }
    try { values.push(parseNumericInput(part).value); }
    catch { return { values: [], invalid: true }; }
  }
  return { values: uniqueNumeric(values), invalid: false };
}


// ── An angle written alone is not always a claim about the answer (true-lines-never-crossed) ───────────────────────────
// A worked solution to a trigonometric equation writes angles that are not roots: the reference angle (`sin 45° = √2/2`, so `45°`), the half or full
// turn it adds (`360°`), and the ends of the interval (`0° to 360°`). A line that is only such an angle, or a list of them, is a number in the working:
// it is not crossed as a wrong root. Anything else still is: an angle that is no reference angle of a root, no end of the interval and no whole half
// turn (`50°`, `225°` for sin θ = √2/2 on 180° to 540°, `135°` outside the reference range) is crossed exactly as before.
// A list of angles under a question that asks for lengths (or any quantity but an angle) is a side calculation (`x + 2x + 3x = 180°`, so `30°, 60°, 90°`).
const BARE_ANGLE = /^-?\d+(?:\.\d+)?\s*(?:°|º|˚|\^\s*\{?\s*\\?circ\s*\}?)$/;
const ANGLE_CONTEXT = /°|\\circ|degrees?|radians?|π|\\pi|\\theta|θ|\b(?:sin|cos|tan|sec|csc|cosec|cot)\b|\\(?:sin|cos|tan|sec|csc|cot)\b/i;
const ASKS_ANGLE = /\b(?:find|calculate|determine|state|solve|evaluate|show|what)\b[^.?!]*\bangles?\b/i;
function intervalEnds(prompt) {
  const t = String(prompt || '').replace(/\^\s*\{?\s*\\circ\s*\}?|\\circ|°/g, '').replace(/\s+/g, '');
  const m = /(-?\d+(?:\.\d+)?)(?:\\leq?|\\geq?|≤|≥|<=|<)(?:\\theta|θ|\\alpha|\\beta|[A-Za-z])(?:\\leq?|\\geq?|≤|≥|<=|<)(-?\d+(?:\.\d+)?)/.exec(t);
  return m ? [Number(m[1]), Number(m[2])] : [];
}
/** The values of a line that is only angles (`45°`, `30°, 60°, 90°`), or null when the line is anything else. */
function bareAngleValues(line) {
  const parts = String(line || '').trim().replace(/[−–—]/g, '-').replace(/[.;]$/, '').split(/\bor\b|\band\b|,|;/i).map(x => x.trim()).filter(Boolean);
  if (!parts.length || !parts.every(x => BARE_ANGLE.test(x))) return null;
  return parts.map(x => parseFloat(x));
}
/**
 * The angles an equation in force on the page names: for `x+2x+3x=180°` the values of its left-hand terms at the root, [30, 60, 90]. A line listing
 * exactly these is the angles of the figure (a side calculation), not a list of roots of x. Null when the page has no such equation.
 */
function termsOfEquationInForce(earlier) {
  for (let k = earlier.length - 1; k >= 0; k--) {
    let ast = null;
    try { ast = parse(normalize(String(earlier[k]).replace(/^∴\s*/, '').replace(/[°º˚]/g, ''))); } catch { continue; }
    if (!ast || ast.t !== 'equation') continue;
    const vars = [...variablesOf(ast)].filter(v => v !== 'e');
    if (vars.length !== 1) continue;
    const f = x => evaluate(ast.l, { [vars[0]]: x }) - evaluate(ast.r, { [vars[0]]: x });
    const f0 = f(0), f1 = f(1);
    if (!Number.isFinite(f0) || !Number.isFinite(f1) || Math.abs(f1 - f0) < 1e-12 || Math.abs(f(2) - (2 * f1 - f0)) > 1e-9 * Math.max(1, Math.abs(f1))) continue;   // one linear equation only
    const r = -f0 / (f1 - f0);
    const terms = [];
    const walk = n => { while (n && n.t === 'group') n = n.v; if (n && n.t === 'bin' && n.op === '+') { walk(n.l); walk(n.r); } else terms.push(n); };
    walk(ast.l);
    const vals = terms.map(t => evaluate(t, { [vars[0]]: r }));
    return vals.every(Number.isFinite) ? vals.sort((a, b) => a - b) : null;
  }
  return undefined;
}
/**
 * True when the line is only angles and none of them can be a claim about the roots of the question. Only a LONE angle is ever a working value in a
 * trigonometric question: an angle in a list, or on a line led by `θ =`, is a claimed root and is judged as it always was.
 */
function anglesInTheWorking(line, meta, prompt, earlier = []) {
  const values = bareAngleValues(line);
  if (!values) return false;
  const p = String(prompt || '');
  if (!ANGLE_CONTEXT.test(p) && !ASKS_ANGLE.test(p)) {
    // a question that asks for lengths: a list of angles is the figure's angles, and must be the ones the equation in force gives
    const bound = termsOfEquationInForce(earlier);
    if (bound === undefined) return true;   // no equation binds the angles
    if (bound === null) return false;
    if (values.length === 1) return bound.some(b => Math.abs(b - values[0]) < 1e-6);
    if (bound.length !== values.length) return false;
    const mine = [...values].sort((a, b) => a - b);
    return mine.every((v, k) => Math.abs(v - bound[k]) < 1e-6);
  }
  if (values.length !== 1) return false;
  if (!/°|\\circ|degrees?/i.test(p)) return false;
  const v = values[0];
  const roots = uniqueNumeric(meta?.solutions);
  const ends = intervalEnds(p);
  const mod = (a, n) => ((a % n) + n) % n;
  const near0 = x => Math.abs(x) < 1e-9 || Math.abs(x - 180) < 1e-9;
  // directly after `sin(45°) = √2/2` the lone angle is the reference angle, and only that one: any other value is offered in its place
  const prev = earlier.length ? String(earlier[earlier.length - 1]) : '';
  const stated = /(?:sin|cos|tan)\s*\(\s*(\d+(?:\.\d+)?)\s*°?\s*\)\s*=/i.exec(prev);
  if (stated) return Math.abs(Number(stated[1]) - v) < 1e-9;
  return mod(v, 180) < 1e-9 || ends.some(e => Math.abs(e - v) < 1e-9)
    || (v > 0 && v <= 90 && roots.some(r => near0(mod(r - v, 180)) || near0(mod(r + v, 180))));
}

/**
 * The equation the question poses, in its own spans (`\sin\theta = -\frac{\sqrt3}{2}`), as a parsed equation; null when it states none or
 * more than one. Used only to tell a value that is a root of the question's equation but outside its stated interval from one that is no root.
 */
function promptEquation(prompt) {
  const found = [];
  for (const m of String(prompt || '').matchAll(/\$([^$]+)\$/g)) {
    let plain = ''; try { plain = texToPlain(m[1].replace(/\^\s*\{?\s*\\circ\s*\}?/g, '')) || ''; } catch { plain = ''; }
    if (!plain.includes('=') || /[<>≤≥≠]/.test(plain)) continue;
    let ast = null; try { ast = parse(normalize(plain)); } catch { ast = null; }
    if (ast && ast.t === 'equation') found.push(ast);
  }
  return found.length === 1 ? found[0] : null;
}
/** A degree value the question's own equation holds at: `240°` for sin θ = -√3/2 asked on -180° to 180°. True of the equation, outside the interval. */
function rootOutsideInterval(value, prompt) {
  const p = String(prompt || '');
  if (!/°|\\circ|degrees?/i.test(p) || /radians?|π|\\pi/i.test(p)) return false;
  const ast = promptEquation(p);
  if (!ast) return false;
  const vars = [...variablesOf(ast)].filter(v => v !== 'e');
  if (vars.length !== 1) return false;
  try { return equationHoldsNear(ast, vars[0], value, 0, { degrees: true }); } catch { return false; }
}

// ── A proof's lines (items that state their sides) ──────────────────────────
// A "prove LHS = RHS" item may state its two sides (stepMeta.sides). For such
// an item the target is printed in the prompt, and every expression equal to
// the left-hand side passes the equivalence test, so its lines are read more
// strictly than other working (proofShape.js says why):
//   · every '='-segment of a line is checked, not only the last;
//   · "LHS" / "RHS" stands for the stated side, and a closing "= RHS" counts
//     only directly after a line that already is the right-hand side;
//   · a line that only states the identity (LHS = RHS) is a note, not a step.
// An item without stated sides is read exactly as before.
const hasSides = meta => !!meta?.sides && typeof meta.sides.lhs === 'string' && typeof meta.sides.rhs === 'string';
function statedSide(candidate, meta) {
  const m = SIDE_LABEL.exec(String(candidate ?? ''));
  if (!m || !hasSides(meta)) return candidate;
  return m[1].toLowerCase() === 'l' ? meta.sides.lhs : meta.sides.rhs;
}
const PROOF_SLIP = 'This line is no longer equal to the expression you started with: the slip is here.';
function proofLine(text, cleaned, previousText, meta) {
  const body = cleaned.replace(/^\s*(to\s+prove\s*:?|hence|so|thus|therefore|∴)\s*/i, '').replace(/^\s*=\s*/, '');
  const segments = body.split('=').map(x => x.trim());
  if (segments.some(x => !x)) return { status: 'break', note: PROOF_SLIP };
  const labels = segments.map(x => SIDE_LABEL.test(x));
  if (segments.length >= 2 && labels.every(Boolean)) {
    return { status: 'note', note: 'This line states what is to be proved; the lines of working are what is checked.' };
  }
  const lastIsLabel = labels[labels.length - 1];
  if (lastIsLabel && (segments.length >= 2 || /^\s*=/.test(cleaned)) && !labelConfirms(text, previousText, meta.sides)) {
    const side = /^\s*l/i.test(segments[segments.length - 1]) ? 'left' : 'right';
    return { status: 'break', note: `This line says it has reached the ${side}-hand side, but the expression before it is not yet the ${side}-hand side.` };
  }
  let ambiguous = false;
  // a line the engine cannot read is not a line it can call false
  if (segments.some(seg => !parseExpr(statedSide(seg, meta)))) return { status: 'note', note: 'Not checked: Pri cannot read this line, so it is not marked right or wrong.' };
  for (const seg of segments) {
    if (exprEquivalent(statedSide(seg, meta), meta.canonical, { positiveOnly: meta.positiveOnly })) {
      // `cos2θ` is read as cos(2θ), but a side that is true only under that reading is not ticked: it abstains until every reading is true
      const readings = COEFFICIENT_ARGUMENT.test(seg) ? unbracketedReadings(seg) : null;
      if (readings && readings.some(r => !exprEquivalent(statedSide(r, meta), meta.canonical, { positiveOnly: meta.positiveOnly }))) ambiguous = true;
    } else {
      // `cos2θ` is cos(2θ) or cos(2)·θ: a line false under one reading and true under the other is not crossed (the every-reading rule)
      const readings = unbracketedReadings(seg);
      if (readings && readings.some(r => exprEquivalent(statedSide(r, meta), meta.canonical, { positiveOnly: meta.positiveOnly }))) { ambiguous = true; continue; }
      return { status: 'break', note: PROOF_SLIP };
    }
  }
  if (ambiguous) return { status: 'note', note: 'This function argument can be read two ways (cos 2θ is cos(2θ) or cos(2)·θ), so it is not marked right or wrong. Put the argument in brackets.' };
  return { status: 'ok' };
}
const PROOF_SHAPE_NOTE = {
  start: 'A proof starts from one side of the identity, written as the question gives it.',
  'no-steps': 'A proof needs the steps between the two sides: write the working that turns one side into the other.',
  end: 'The working does not reach the other side of the identity yet.',
  'no-meet': 'The two sides were worked separately but do not reach the same expression.',
  unread: 'Pri could not read this proof as a chain of equal expressions.'
};

export function checkWorking(q, workingText) {
  return withEvaluationBudget(EVALUATION_BUDGET, () => checkWorkingWithinBudget(q, workingText));
}
function checkWorkingWithinBudget(q, workingText) {
  const ans = q.answer;
  const meta = ans.stepMeta;
  let report;
  try { report = stepCheck(meta, workingText); }
  catch { return { correct: false, feedback: 'I couldn’t read that working. Write one step per line.', stepReport: null, validLines: 0 }; }

  const okLines = report.lines.filter(l => l.status === 'ok');
  const parsed = report.lines.filter(l => l.status !== 'note');
  const minLines = ans.minLines || 2;
  if (parsed.length < minLines) {
    return { correct: false, feedback: `Show at least ${minLines} lines of mathematical working. I could only verify ${parsed.length}.`, stepReport: report, validLines: okLines.length };
  }
  if (report.firstBreak !== -1) {
    return { correct: false, feedback: diagnosisVerdict(report.diagnosis, report.firstBreak + 1), stepReport: report, validLines: okLines.length };
  }

  // A student who finishes by substituting their answer back has still finished
  // at the line before it: the check states no new result.
  const lastLine = [...report.lines].reverse().find(l => l.status === 'ok' && !l.check);
  if (!lastLine) return { correct: false, feedback: 'Finish with a line Pri can verify as the final result.', stepReport: report, validLines: 0 };

  let reached = false;
  try {
    const naturalList = readSolutionList(lastLine.text, meta);
    if (naturalList && !naturalList.invalid) {
      const wanted = uniqueNumeric(meta.solutions);
      reached = naturalList.values.length === wanted.length
        && naturalList.values.every(v => wanted.some(s => numsClose(v, s)));
    } else {
      const cleaned = normalize(lastLine.text).replace(/^∴\s*/, '');
      if (ans.final?.kind === 'expr') {
        const cand = statedSide(cleaned.includes('=') ? cleaned.split('=').pop() : cleaned, meta);
        reached = exprEquivalent(cand, ans.final.expr, { positiveOnly: ans.final.positiveOnly, isolatedDomain: true, strictDomain: ans.final.strictDomain === true });
      } else if (meta.kind === 'equation') {
        const re = new RegExp(`${meta.variable}\\s*=`);
        if (re.test(cleaned)) {
          const rhs = cleaned.split('=').pop();
          const vals = uniqueNumeric([parseNumericInput(rhs).value]);
          const wanted = uniqueNumeric(meta.solutions);
          reached = vals.length === wanted.length && vals.every(v => wanted.some(s => numsClose(v, s)));
        }
      } else {
        const cand = cleaned.includes('=') ? cleaned.split('=').pop() : cleaned;
        reached = exprEquivalent(cand, meta.canonical, {});
      }
    }
  } catch { reached = false; }

  // A proof is complete only in the shape of a proof (proofShape.js). For an
  // item that states its sides the shape decides: a chain of checked lines
  // that reaches the other side, written out, or two chains that meet at the
  // same written expression. The last-line test above cannot see a proof
  // worked from the right-hand side towards a left-hand side, or one that
  // meets in the middle, when the right-hand side is a constant (… = 1): the
  // last line still holds the angle. The shape needs every checked line and
  // a written side, so it never credits what the lines do not show.
  if (hasSides(meta)) {
    const verdict = proofVerdict(report.lines.filter(l => l.status === 'ok').map(l => normalize(String(l.text))), meta.sides);
    if (!verdict.ok) return { correct: false, feedback: PROOF_SHAPE_NOTE[verdict.reason] || PROOF_SHAPE_NOTE.unread, stepReport: report, validLines: okLines.length, proofShape: verdict.reason };
    reached = true;
  }
  if (!reached) {
    return { correct: false, feedback: 'Your verified steps do not yet end with the complete result. State every solution or the requested simplified expression on the final line.', stepReport: report, validLines: okLines.length };
  }
  return { correct: true, stepReport: report, validLines: okLines.length };
}

// ── The zero-product branch ──────────────────────────────────────────────────
// "(x + 3)(x + 6) = 0 → x + 3 = 0, x + 6 = 0" is the method NCERT prints. Each
// branch is true of exactly one root by construction, so a checker that
// demands every authored solution satisfy every line calls the taught method a
// mistake and greys out everything after it. A line whose solutions are a
// non-empty proper subset of the authored ones is read as a branch once a
// trusted product-equals-zero line has been shown above it. Nothing is
// forgiven: if the working ends without the branches between them covering
// every root, the first branch becomes the lost-root break it always was.

/** Is this line a product (or a power) set equal to zero? */
function productEqualsZero(ast) {
  if (!ast || ast.t !== 'equation') return false;
  const isZero = (side) => {
    const n = unwrapGroup(side);
    return n && n.t === 'num' && Math.abs(n.v) < 1e-12;
  };
  const isProduct = (side) => {
    const n = unwrapGroup(side);
    if (!n) return false;
    if (n.t === 'neg') return isProduct(n.v);
    return n.t === 'bin' && (n.op === '*' || n.op === '^');
  };
  return (isZero(ast.r) && isProduct(ast.l)) || (isZero(ast.l) && isProduct(ast.r));
}

/** Which of the authored solutions satisfy this line. */
/** How many number literals an expression contains outside a function's brackets (a root's radicand, a power's formula are one operation). */
function numericLeaves(n) {
  if (!n || typeof n !== 'object' || n.t === 'call') return 0;
  if (n.t === 'num') return 1;
  return ['l', 'r', 'v', 'arg'].reduce((a, k) => a + numericLeaves(n[k]), 0);
}

function solutionsSatisfying(ast, meta) {
  const wanted = uniqueNumeric(meta?.solutions);
  if (!ast || ast.t !== 'equation' || !meta?.variable || !wanted.length) return [];
  const held = [];
  for (const sol of wanted) {
    try {
      const env = { [meta.variable]: sol };
      const L = evaluate(ast.l, env);
      const R = evaluate(ast.r, env);
      if (Number.isFinite(L) && Number.isFinite(R)
          && Math.abs(L - R) <= Math.max(1e-6, Math.abs(L), Math.abs(R)) * 1e-6) held.push(sol);
    } catch { /* a branch Pri cannot evaluate is not a branch */ }
  }
  return held;
}

// ── A wrong factorisation is not a branch ────────────────────────────────────
// Under `(x - 3)(x - 5) = 0` the branch rule above reads any line true of
// some of the roots as one branch of the product. `x - 3 = 0` is; so is
// `x^2 - 5x + 6 = 0` under `(x - 1)(x^2 - 5x + 6) = 0`, every root of which is
// a root of the question. `(x - 3)(x - 7) = 0` is true of x = 3 too, but it
// also says x = 7, which solves nothing: it is a different, wrong
// factorisation that happens to share a root, and it was labelled `repeat`
// (issue #510). Such a line is a break. Only a polynomial line of degree two
// or more is examined, and only a real root actually found counts: a line
// Pri cannot read as a polynomial is decided as before.

function extraneousLineRootDiagnosis(variable, value) {
  return {
    code: 'extraneous-solution',
    title: 'An extra solution was introduced',
    message: `This line is also true for ${variable} = ${value}, which does not solve the original equation.`,
    fix: 'Check each factor against the line above: every value a factor gives must solve the original equation.',
    confidence: 'high'
  };
}

/** `node` as a polynomial in `variable`, any part free of it (√3, a fraction) read as its value; null when it is not one. */
function polynomialWithConstants(node, variable) {
  const fold = n => {
    if (!n || typeof n !== 'object' || n.t === 'num' || n.t === 'var') return n;
    if (!variablesOf(n).size) {
      let v;
      try { v = evaluate(n, {}); } catch { return n; }
      return Number.isFinite(v) ? { t: 'num', v } : n;
    }
    if (n.t === 'group' || n.t === 'neg') return { ...n, v: fold(n.v) };
    if (n.t === 'bin') return { ...n, l: fold(n.l), r: fold(n.r) };
    return n;
  };
  return polynomialIn(fold(node), variable);
}

/**
 * A real value, not a root of the question, at which this equation line holds,
 * or null when there is none or Pri cannot tell. Every root of the question is
 * divided out as often as it divides; whatever real root the quotient has is
 * one the line brought in.
 */
function extraneousRootOf(ast, variable, wanted) {
  if (!ast || ast.t !== 'equation' || !variable) return null;
  let p;
  try { p = polynomialWithConstants({ t: 'bin', op: '-', l: ast.l, r: ast.r }, variable); } catch { return null; }
  // Not a polynomial, or of degree below two: a linear line names one value,
  // and the branch rule has already found that it is a root.
  if (!p || p.length < 3 || !p.every(Number.isFinite)) return null;
  for (const w of wanted) {
    while (p.length > 1) {
      const n = p.length - 1;
      const q = new Array(n).fill(0);
      let carry = p[n];
      for (let k = n - 1; k >= 0; k--) { q[k] = carry; carry = p[k] + carry * w; }
      const size = p.reduce((s, c, k) => s + Math.abs(c) * Math.abs(w) ** k, 0);
      if (Math.abs(carry) > 1e-9 + 1e-7 * size) break;
      p = q;
    }
  }
  const degree = p.length - 1;
  if (degree < 1 || numsClose(p[degree], 0, 1e-12)) return null;
  const roots = [];
  if (degree === 1) roots.push(-p[0] / p[1]);
  else if (degree === 2) {
    const [c, b, a] = p;
    const disc = b * b - 4 * a * c;
    if (disc >= -1e-9 * Math.max(1, b * b, Math.abs(4 * a * c))) {
      const s = Math.sqrt(Math.max(0, disc));
      roots.push((-b - s) / (2 * a), (-b + s) / (2 * a));
    }
  } else {
    // Every real root lies within the Cauchy bound; a sign change on a fine
    // grid is bisected. An odd degree always has one. A root that only
    // touches zero is not looked for: that line is decided as before.
    const f = x => p.reduce((s, c, k) => s + c * x ** k, 0);
    const bound = 1 + Math.max(...p.slice(0, -1).map(c => Math.abs(c / p[degree])));
    const N = 4000;
    let x0 = -bound, y0 = f(x0);
    for (let k = 1; k <= N && !roots.length; k++) {
      const x1 = -bound + (2 * bound * k) / N, y1 = f(x1);
      if (y0 === 0) roots.push(x0);
      else if (Math.sign(y0) !== Math.sign(y1)) {
        let a = x0, b = x1;
        for (let j = 0; j < 80; j++) { const m = (a + b) / 2; if (Math.sign(f(m)) === Math.sign(y0)) a = m; else b = m; }
        roots.push((a + b) / 2);
      }
      x0 = x1; y0 = y1;
    }
  }
  const extra = roots.find(r => Number.isFinite(r) && !wanted.some(w => Math.abs(r - w) <= 1e-6 * Math.max(1, Math.abs(w))));
  if (extra === undefined) return null;
  const rounded = Math.round(extra);
  return Math.abs(extra - rounded) <= 1e-9 * Math.max(1, Math.abs(extra)) ? rounded : Number(extra.toPrecision(10));
}

// ── A line about another unknown ─────────────────────────────────────────────
// "Solve 3x + 5y = 5 and 5x − 2y = 29. Find the value of y" is marked against
// y, but the working is in both letters: x = 5 is true, and so is −31x = −155.
// Judged against y alone, a line that never mentions y cannot hold "when
// y = −2", so every one of them was called the first mistake. A true statement
// is never a mistake. A line in a letter the question's own equation does not
// carry is checked at the solution of the system when the question pins one,
// and is otherwise a note: neither a mistake nor credit.

/** The letters in `ast` that are neither the unknown nor in the authored equation. */
function foreignLetters(ast, meta, system = null) {
  if (!ast || meta?.kind !== 'equation' || !meta.variable) return [];
  const own = new Set([meta.variable]);
  for (const text of [meta.source, ...(Array.isArray(meta.sources) ? meta.sources : [])]) {
    if (typeof text !== 'string') continue;
    try { variablesOf(parse(normalize(text)), own); } catch { /* an unreadable source names no letters */ }
  }
  // `e^(2x) = 7`, `e^x = e`, `x = e^2`: on an exponential or logarithmic line,
  // or the unknown set equal to a value, in a question with no second
  // unknown, e is Euler's number, not another letter.
  // Only on a line Pri can then read as one: an exponential or logarithmic
  // equation, or the unknown set equal to a value.
  if (!system && !own.has('e') && (isExpLogLine(ast, meta.variable) || namesValue(ast, meta.variable))) own.add('e');
  return [...variablesOf(ast)].filter(name => !own.has(name));
}


/**
 * A line true of only SOME of the question's roots is a step a marker accepts only when it is plainly a branch: a value
 * (`x = 6`), a factor set equal to zero (`x - 6 = 0`, `2x - 12 = 0`, `0 = x - 6`), or one branch of a square the line above
 * trusted (`x - 3 = 4` under `(x - 3)^2 = 16`). Any other equation that merely has one of the roots (`x - 5 = 1` when 6 is a root)
 * is true of that root and proves nothing about the working: it is a note, never a tick and never a cross.
 */
function isPlainBranch(ast, variable, prev, prevTrusted) {
  if (!ast || ast.t !== 'equation') return false;
  if (namesValue(ast, variable)) return true;
  const zero = side => { const n = unwrapGroup(side); return !!n && n.t === 'num' && Math.abs(n.v) < 1e-12; };
  if (zero(ast.l) !== zero(ast.r)) return true;
  // A multiple of the unknown alone beside a constant (x ln 2 = ln 1, 3x = 12) is the value one step from `x = ...`. An added constant (x - 5 = 1) is not. (Tried requiring a trusted line above: it lost true exponential and logarithmic branch lines written side by side, so it stays as is.)
  try {
    const constant = n => !variablesOf(n).size || [...variablesOf(n)].every(v => v === 'e');
    const multiple = (side, other) => {
      if (!constant(other) || constant(side)) return false;
      const g = x => evaluate(side, { [variable]: x });
      const g0 = g(0), g1 = g(1), g2 = g(2), g3 = g(-3);
      return [g0, g1, g2, g3].every(Number.isFinite) && Math.abs(g0) < 1e-12 && Math.abs(g1) > 1e-12 && Math.abs(g2 - 2 * g1) < 1e-9 * (1 + Math.abs(g1)) && Math.abs(g3 + 3 * g1) < 1e-9 * (1 + Math.abs(g1));
    };
    if (multiple(ast.l, ast.r) || multiple(ast.r, ast.l)) return true;
  } catch { /* not a multiple */ }
  if (prev && prevTrusted && prev.t === 'equation') {
    try {
      const diff = e => x => evaluate(e.l, { [variable]: x }) - evaluate(e.r, { [variable]: x });
      const sum = x => evaluate(ast.l, { [variable]: x }) + evaluate(ast.r, { [variable]: x });
      const dl = diff(ast), dp = diff(prev);
      let ratio = null;
      let used = 0;
      for (const x of [0.37, 1.61, -2.43, 3.29, 5.13, 8.77, -6.91]) {
        const a = dl(x) * sum(x), b = dp(x);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
        if (Math.abs(b) < 1e-9) { if (Math.abs(a) > 1e-9) return false; continue; }
        if (ratio === null) ratio = a / b; else if (Math.abs(a / b - ratio) > 1e-7 * (1 + Math.abs(ratio))) return false;
        used++;
      }
      return used >= 4 && Math.abs(ratio) > 1e-9;
    } catch { return false; }
  }
  return false;
}

/** `x = value`: the unknown alone on one side, nothing but constants (e included) on the other. */
function namesValue(ast, variable) {
  if (!ast || ast.t !== 'equation') return false;
  const alone = side => unwrapGroup(side)?.t === 'var' && unwrapGroup(side).v === variable;
  const constant = side => [...variablesOf(side)].every(n => n === 'e');
  return (alone(ast.l) && constant(ast.r)) || (alone(ast.r) && constant(ast.l));
}

const holdsWithin = (L, R) => Number.isFinite(L) && Number.isFinite(R)
  && Math.abs(L - R) <= Math.max(1e-6, Math.abs(L), Math.abs(R)) * 1e-6;

/**
 * The one point a question's equations pin, when they pin one: the authored
 * value of the unknown, and the single other letter the equations carry, read
 * off one of them and confirmed by a second. Anything less — one equation, a
 * third letter, a disagreement — is no system, and nothing is assumed.
 */
function pinnedSystem(meta, prompt = '') {
  if (meta?.kind !== 'equation' || !meta.variable) return null;
  const roots = uniqueNumeric(meta.solutions);
  if (roots.length !== 1) return null;
  let equations;
  try { equations = questionClaims(meta, prompt).filter(c => c.kind === 'equation'); } catch { return null; }
  const letters = new Set();
  for (const c of equations) variablesOf(c.ast, letters);
  if (!letters.has(meta.variable)) return null;
  letters.delete(meta.variable);
  if (letters.size !== 1) return null;
  const [other] = letters;
  const sides = (c, value) => {
    const env = { [meta.variable]: roots[0], [other]: value };
    return [evaluate(c.ast.l, env), evaluate(c.ast.r, env)];
  };
  let value = null;
  for (const c of equations) {
    if (!variablesOf(c.ast).has(other)) continue;
    let f;
    try { f = [0, 1, 2].map(x => { const [L, R] = sides(c, x); return L - R; }); } catch { continue; }
    if (!f.every(Number.isFinite)) continue;
    const slope = f[1] - f[0];
    if (numsClose(slope, 0) || !numsClose(f[2] - f[1], slope)) continue;   // does not pin it, or not linear in it
    value = -f[0] / slope;
    break;
  }
  if (value === null || !Number.isFinite(value)) return null;
  let confirmed = 0;
  for (const c of equations) {
    let L, R;
    try { [L, R] = sides(c, value); } catch { return null; }
    if (!holdsWithin(L, R)) return null;
    if (variablesOf(c.ast).has(other)) confirmed++;
  }
  if (confirmed < 2) return null;
  return { variables: [meta.variable, other], solution: { [meta.variable]: roots[0], [other]: value } };
}

/** Is this equation true whatever its letters stand for? */
function holdsForEveryValue(ast) {
  const names = [...variablesOf(ast)];
  let seen = 0;
  for (let k = 0; k < UNKNOWN_PROBES.length; k++) {
    const env = {};
    names.forEach((name, i) => { env[name] = UNKNOWN_PROBES[(k + i) % UNKNOWN_PROBES.length] + 0.173 * i; });
    let L, R;
    try { L = evaluate(ast.l, env); R = evaluate(ast.r, env); } catch { continue; }
    if (!Number.isFinite(L) || !Number.isFinite(R)) continue;
    if (!numsClose(L, R)) return false;
    seen++;
  }
  return seen >= 3;
}

/** The verdict on an equation line that carries a letter the question's equation does not. */
function assessOtherUnknownLine(ast, system) {
  if (holdsForEveryValue(ast)) {
    return { status: 'note', note: 'True whatever the letters stand for. It says nothing about this question.' };
  }
  const known = system && [...variablesOf(ast)].every(name => name in system.solution);
  if (!known) {
    return { status: 'note', note: 'This line is about another letter. Pri has nothing in this question to check it against, so it is neither marked wrong nor counted.' };
  }
  let L, R;
  try { L = evaluate(ast.l, system.solution); R = evaluate(ast.r, system.solution); } catch { L = R = NaN; }
  if (!Number.isFinite(L) || !Number.isFinite(R)) {
    return { status: 'note', note: 'Skipped: this line could not be evaluated at the solution.' };
  }
  if (holdsWithin(L, R)) return { status: 'ok' };
  const diagnosis = systemDiagnosis(system.variables, system.solution, L, R);
  return { status: 'break', note: diagnosis.message, diagnosis };
}

// On a differentiation, `y = 26`, `m = 5` and `2m + 1 = 11` say that something
// which does not depend on the variable equals a number: a value of the
// function, a gradient at a point, a letter the student named. Unless the
// derivative is itself a constant, that is not a claim about the derivative,
// and reading it as one calls a true line a broken rule.
function namesAValue(text, meta) {
  const parts = String(text || '').replace(/[−–—]/g, '-').split('=');
  if (parts.length !== 2 || /['′]/.test(parts[0])) return false;
  try {
    const variable = meta?.variable || 'x';
    const named = parse(normalize(parts[0])), value = parse(normalize(parts[1]));
    const bareVariable = unwrapGroup(named)?.t === 'var';     // `x = -3`: where, not what the derivative is
    if (!variablesOf(named).size || (variablesOf(named).has(variable) && !bareVariable)) return false;
    if (variablesOf(value).size || !Number.isFinite(evaluate(value, {}))) return false;
    const derivative = typeof meta?.canonical === 'string'
      ? parse(normalize(meta.canonical))
      : differentiateAst(parse(normalize(meta.source)), variable);
    return [0.37, 1.91, -2.43].some(x => !numsClose(evaluate(derivative, { [variable]: x }), evaluate(derivative, { [variable]: x + 1 })));
  } catch { return false; }
}

// ── How much working is read ─────────────────────────────────────────────────
// Checking a line costs time that grows faster than its length: a line of
// 8000 characters of `(x+1)(x+1)…` took four seconds, on the thread every
// other request waits on. So the engine itself — whoever calls it — reads only
// what a page of working can be:
//   · a line of more than 300 characters is not read;
//   · no more than 100 lines are read;
//   · the lines read are bounded together, by the sum of the squares of their
//     lengths (sixteen lines of 300 characters, or a hundred of 120).
// A line that is not read is returned as a note saying so. It is neither a
// mistake nor credit, and nothing after the budget is spent is credited. The
// bound is on the text, not the clock, so the same working is always marked
// the same way. There is no clock here: a wall-clock backstop turned correct
// lines into "Not checked" whenever the machine was slow, so a student's marks
// depended on server load (C3's report on #692: c10-arithmetic-progressions
// D2 seed 1009 lost two verified lines under CPU load). On the server every
// marking job runs in a worker that is TERMINATED at its deadline and answers
// MARKING_TOO_COMPLEX or MARKING_BUSY (server/platform/markerPool.js) — an
// explicit, retryable outcome, never a silently smaller mark.
export const WORKING_LIMITS = Object.freeze({ lineChars: 200, lines: 100, work: 600000 });
const UNREAD = {
  long: `Not checked: this line is longer than ${WORKING_LIMITS.lineChars} characters. Write one step per line.`,
  many: 'Not checked: this is more working than can be checked. Keep to the steps of your method.',
  // FUNCTION_ARGUMENT_RULE 7 (expr.js): e^2x, sqrt2x, log2x have two conventional readings, so a line with one is never ticked or crossed.
  spaced: 'Not checked: a number follows an exponent after a space (u^4 2 is u^42 or u^4 times 2), so this line can be read two ways and is not marked right or wrong. Write the times sign.',
  brackets: 'Not checked: this can be read two ways (e^2x is e^(2x) or e^2 times x; sqrt2x is sqrt(2x) or sqrt(2) times x; log2x is log(2x) or log base 2 of x), so it is not marked right or wrong. Put the argument in brackets.'
};

// A function name straight before a number and a letter (cos2x, sin 3θ, ln 2x, sin^2 3x): the argument whose reading FUNCTION_ARGUMENT_RULE fixes.
const COEFFICIENT_ARGUMENT = /(?<![a-z])(?:sin|cos|tan|sec|cosec|csc|cot|ln|exp|arcsin|arccos|arctan|asin|acos|atan)\s*(?:\^\s*\d+\s*)?\d+(?:\.\d+)?\s*(?:[a-zθ]|π)(?![a-z(])/i;

// The lines of the page now being read whose two readings (`e^-3x`: e^(-3x) or e^-3 times x) disagree about whether the line is true; set by
// stepCheckWithinBudget, which has judged the page under each reading first. A line the readings agree on is judged as it is written.
let HELD_AMBIGUOUS = null;

/** The note on a line held for its two readings. */
export const AMBIGUOUS_FORM_NOTE = UNREAD.brackets;

/** For each line of working, null when it is to be read, or the note saying why it is not. */
function unreadLines(rawLines) {
  let spent = 0, closed = false;
  return rawLines.map((line, index) => {
    if (line.length > WORKING_LIMITS.lineChars) return UNREAD.long;
    spent += line.length * line.length;
    if (closed || index >= WORKING_LIMITS.lines || spent > WORKING_LIMITS.work) { closed = true; return UNREAD.many; }
    return HELD_AMBIGUOUS !== null && HELD_AMBIGUOUS.has(index) ? UNREAD.brackets : null;
  });
}
const unreadNote = entry => entry;

/**
 * After the first break, every later line is read against the line IMMEDIATELY
 * ABOVE it, not against the question. Equivalent to it: the error is carried
 * forward — a note, not a new break. Disproved against it (a mathematical
 * disproof, never a guess): a second break, flagged `independent` with its own
 * diagnosis. A line that cannot be decided either way is left as it was.
 *
 * (A derivative question is not read this way: each line there is its own
 * claim, "this is the derivative of the source", judged against the source.)
 *
 * Feedback and evidence only: the marks follow the first break and nothing
 * else, so one slip still costs one mark.
 */
function lineVersusPrevious(prevText, text, meta) {
  const strip = s => String(s).trim().replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '');
  const a = strip(prevText), b = strip(text);
  if (meta?.kind === 'inequality') {
    const pa = parseRelation(a), pb = parseRelation(b);
    if (!pa || !pb) return 'unknown';
    const r = assessRelationLine({ text: pb, previous: pa, previousTrusted: true, meta: {} });
    return r.status === 'ok' ? 'same' : r.status === 'break' ? 'different' : 'unknown';
  }
  // A lone "x" between a number or bracket and the next number or bracket is the reader's "×" as often as it is the letter: "2(2x^2 - 4) x 2x". Read as the
  // letter it is a different line, and a "second slip" would be said of a line that is the line above simplified. Not a disproof: unknown.
  if (/[\d)]\s+x\s+[\d(]/i.test(`${a} ${b}`)) return 'unknown';
  const na = normalize(a), nb = normalize(b);
  if (meta?.kind === 'equation') {
    if (!na.includes('=') || !nb.includes('=')) return 'unknown';
    const pa = parse(na), pb = parse(nb);
    if (pa.t !== 'equation' || pb.t !== 'equation') return 'unknown';
    if (foreignLetters(pa, meta).length || foreignLetters(pb, meta).length) return 'unknown';
    const cmp = compareDomainAwareEquationClaims(pa, pb, meta.variable);
    if (cmp.decidable) return cmp.same ? 'same' : 'different';
    return sameEquationClaim(pa, pb, meta.variable) ? 'same' : 'unknown';
  }
  if (meta?.kind === 'expression') {
    const side = s => (s.includes('=') ? s.split('=').pop() : s);
    const ea = side(na), eb = side(nb);
    if (!ea.trim() || !eb.trim()) return 'unknown';
    // Both sides must READ as expressions in the question's own unknown
    // before a difference means anything: prose, units and other letters are
    // not a disproof (exprEquivalent is also false on a parse failure).
    const known = new Set([meta.variable].filter(Boolean));
    for (const src of [meta.canonical, meta.source]) {
      if (typeof src === 'string') { try { for (const v of variablesOf(parse(normalize(src)))) known.add(v); } catch { /* ignore */ } }
    }
    const pa = parse(ea), pb = parse(eb);
    if (pa.t === 'equation' || pb.t === 'equation') return 'unknown';
    for (const node of [pa, pb]) for (const v of variablesOf(node)) if (!known.has(v)) return 'unknown';
    return exprEquivalent(ea, eb) ? 'same' : 'different';
  }
  return 'unknown';
}

function checkLinesAfterBreakAgainstPrevious(out, firstBreak, meta) {
  for (let i = firstBreak + 1; i < out.length; i++) {
    const row = out[i];
    if (row.unread || row.check || row.otherUnknown || row.coversAll || row.branch) continue;
    const prev = out[i - 1];
    if (!prev || prev.unread || (i - 1 !== firstBreak && prev.status === 'note' && prev.note !== 'Follows from the earlier slip.')) continue;
    let verdict;
    try { verdict = lineVersusPrevious(prev.text, row.text, meta); } catch { verdict = 'unknown'; }
    if (verdict === 'different' && (row.status === 'ok' || row.status === 'note')) {
      let diagnosis = null;
      try { diagnosis = diagnoseStep({ prevText: prev.text, brokenText: row.text, meta }); } catch { diagnosis = null; }
      // A flag, not a status: every mark, count and "verified" test reads the
      // status, and the marks policy is unchanged (one slip costs one mark).
      row.secondBreak = true;
      row.independent = true;
      row.note = (diagnosis && diagnosis.message) || 'This line does not follow from the line above it: a second slip.';
      if (diagnosis) row.diagnosis = withConfidence(diagnosis); else delete row.diagnosis;
    }
  }
}

/**
 * The last line of an equation's working must BE the answer. When its complete
 * real solution set can be found and is not exactly the question's — it still
 * allows a root the question rules out, or names a value that is no solution —
 * the row is flagged `incomplete` and says so. A flag, not a status: the line
 * may be a perfectly valid step, and every mark still reads the status. A last
 * line whose own note says it still allows another value is flagged the same way.
 */
/**
 * Owner decision 7 (18 Nov 2026, PR #1054): a value line is a break only when the value is not a root of
 * the original equation; a true root is never marked wrong; a missing root is flagged as incomplete,
 * not as a wrong line. A line the engine broke only for LOSING a root (it is true of some roots, of no
 * value that is not one) becomes an "incomplete" note naming what is missing. No credit is given for
 * the missing part and the final answer is still marked by the answer check.
 */
/** How many times the unknown is written in an expression. */
function variableLeaves(node, variable) {
  if (!node || typeof node !== 'object') return 0;
  if (node.t === 'var') return node.v === variable ? 1 : 0;
  return ['l', 'r', 'v', 'arg', 'base', 'exp'].reduce((n, k) => n + variableLeaves(node[k], variable), 0) + (Array.isArray(node.args) ? node.args.reduce((n, a) => n + variableLeaves(a, variable), 0) : 0);
}
function incompleteNote(variable, wanted, held) {
  const missing = wanted.filter(w => !held.some(h => numsClose(h, w)));
  if (!missing.length) return null;
  const list = missing.map(r => `${variable} = ${shownRoot(r)}`.replace(/-/g, '−'));
  return `${list.join(' and ')} ${list.length > 1 ? 'are' : 'is'} also a solution.`;
}
function downgradeLostRoots(out, meta) {
  if (meta?.kind !== 'equation') return;
  const wanted = uniqueNumeric(meta.solutions);
  out.forEach((row, i) => {
    const code = row.diagnosis?.code;
    if (row.status !== 'break' || (code !== 'lost-root' && code !== 'lost-solution')) return;
    try {
      const ast = parse(normalize(proseCleanOf(row.text)));
      let held;
      if (ast.t === 'equation') {
        held = solutionsSatisfying(ast, meta);
        if (!held.length || extraneousRootOf(ast, meta.variable, wanted) !== null) return;
        // An exponential or logarithmic line: its complete real solution set must be proved, and every
        // value in it must be a root (log x (log x − 3) = 0 also gives x = 1000, which is not).
        if (isExpLogLine(ast, meta.variable)) {
          const sol = expLogSolutionSet(ast, meta.variable, wanted);
          if (!sol || sol.roots.some(r => !wanted.some(w => sameRoot(r, w)))) return;
          held = sol.roots;
        }
      } else return;
      const note = incompleteNote(meta.variable, wanted, held);
      if (!note) return;
      out[i] = { text: row.text, status: 'note', state: 'incomplete', incomplete: true, note };
    } catch { /* stays as it was */ }
  });
}

function flagUnfinishedFinalLine(out, meta, lists = false) {
  if (meta?.kind !== 'equation' || !out.length) return;
  const row = out[out.length - 1];
  if (!row || row.unread || row.check || row.status === 'break') return;
  let incomplete = /would also allow another value|not finished|still to find/.test(String(row.note || ''));
  // A list (`x = 1, 4`, `x = 1 or x = 4`) is read as the solutions it names, never as one number (normalize reads the comma as a thousands
  // separator, so `x = 1, 4` became x = 14 and a complete answer was called unfinished). Prithagoras only (options.candidates).
  let listed = null;
  if (lists && !incomplete) { try { listed = readSolutionList(row.text, meta); } catch { listed = null; } }
  if (listed) {
    if (listed.invalid || !listed.values.length) return;
    const wantedAll = uniqueNumeric(meta.solutions);
    incomplete = listed.values.length !== wantedAll.length || !wantedAll.every(w => listed.values.some(v => numsClose(v, w)));
  } else if (!incomplete) {
    try {
      const wanted = uniqueNumeric(meta.solutions);
      const cleaned = normalize(String(row.text).trim().replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, ''));
      if (cleaned.includes('=') && Array.isArray(meta.solutions)) {
        const ast = parse(cleaned);
        if (ast.t === 'equation' && !foreignLetters(ast, meta).length) {
          const cur = equationSolutionSet(ast, meta.variable);
          if (cur && relateSolutionSets({ kind: 'finite', roots: wanted }, cur) === 'different') incomplete = true;
          else if (cur && relateSolutionSets({ kind: 'finite', roots: wanted }, cur) === 'superset') incomplete = true;
        }
      }
    } catch { /* an unreadable last line is not flagged */ }
  }
  if (incomplete) {
    row.incomplete = true;
    // A step that only follows from the line above (an implied step or one case) is not
    // credited as the finished answer: it is set aside as unverified.
    if (row.implied === true && row.status === 'ok') row.status = 'note';
    if (!row.note) row.note = 'This line is not the answer: it still allows a value that does not solve the question, or leaves out one that does.';
  }
}


// ── A factor of a polynomial is a part of it, and the function under d/dx is the question's own (true-lines-never-crossed) ─────────────
/** The coefficients [c0, c1, ...] of a one-letter polynomial of degree <= 6, or null when the expression is not one. */
function polyCoefficients(text) {
  const ast = parseExpr(text);
  if (!ast) return null;
  const letters = [...variablesOf(ast)].filter(v => v !== 'e');
  if (letters.length !== 1) return null;
  const f = x => { const y = evaluate(ast, { [letters[0]]: x }); if (!Number.isFinite(y)) throw new Error('nf'); return y; };
  try {
    const xs = [0, 1, -1, 2, -2, 3, -3], ys = xs.map(f);
    // Newton divided differences to a degree-6 interpolant, then the probes
    const n = xs.length, c = ys.slice();
    for (let j = 1; j < n; j++) for (let i = n - 1; i >= j; i--) c[i] = (c[i] - c[i - 1]) / (xs[i] - xs[i - j]);
    let poly = [c[n - 1]];
    for (let i = n - 2; i >= 0; i--) { const next = new Array(poly.length + 1).fill(0); poly.forEach((a, k) => { next[k + 1] += a; next[k] -= a * xs[i]; }); next[0] += c[i]; poly = next; }
    const at = x => poly.reduce((acc, a, k) => acc + a * x ** k, 0);
    for (const x of [0.37, -1.3, 2.9, 4.1, -2.6]) if (Math.abs(at(x) - f(x)) > 1e-8 * Math.max(1, Math.abs(f(x)))) return null;
    while (poly.length > 1 && Math.abs(poly[poly.length - 1]) < 1e-9) poly.pop();
    return { letter: letters[0], poly };
  } catch { return null; }
}
/** `text` is a non-constant polynomial that divides `whole` exactly (60 - 2x into 60x - 2x^2): a factor written out of the line, a part of it. */
function isPolynomialFactor(text, whole) {
  const a = polyCoefficients(text), b = polyCoefficients(whole);
  if (!a || !b || a.letter !== b.letter || a.poly.length < 2 || a.poly.length >= b.poly.length) return false;
  const r = b.poly.slice(), d = a.poly, lead = d[d.length - 1];
  for (let k = r.length - 1; k >= d.length - 1; k--) {
    const q = r[k] / lead;
    for (let j = 0; j < d.length; j++) r[k - (d.length - 1) + j] -= q * d[j];
  }
  return r.slice(0, d.length - 1).every(x => Math.abs(x) <= 1e-8 * Math.max(1, ...b.poly.map(Math.abs)));
}

/** Strip the brackets round a whole expression; the top-level quotient `top / bottom` of it, or null. */
function quotientParts(text) {
  let ast = parseExpr(text);
  while (ast && ast.t === 'group') ast = ast.v;
  return ast && ast.t === 'bin' && ast.op === '/' ? { top: ast.l, bottom: ast.r } : null;
}
/**
 * `m` is the multiplier (or divisor) the line above becomes the line below by, on its top and its bottom: `2√(x+1)` between
 * `(√(x+1) − x/(2√(x+1)))/(x+1)` and `(2(x+1) − x)/(2(x+1)^(3/2))`. Proved on both parts, so a slip between two true lines never passes.
 */
function isMultiplierOfNext(m, above, below) {
  const a = quotientParts(above), b = quotientParts(below);
  if (!a || !b || !parseExpr(m)) return false;
  const mul = (x, y) => ({ t: 'bin', op: '*', l: { t: 'group', v: x }, r: { t: 'group', v: y } });
  const M = parseExpr(m);
  try {
    const up = exprEquivalent(b.top, mul(a.top, M)) === true && exprEquivalent(b.bottom, mul(a.bottom, M)) === true;
    const down = exprEquivalent(mul(b.top, M), a.top) === true && exprEquivalent(mul(b.bottom, M), a.bottom) === true;
    return up || down;
  } catch { return false; }
}

/** The `=` parts of a line of working, as expression text. */
function partsOfLine(raw) {
  if (raw === null || raw === undefined) return [];
  return bareExpressionLine(normalize(String(raw).replace(/^∴\s*/, ''))).split('=').map(x => x.trim()).filter(Boolean);
}
/** `m` carries one part of the line above, or of the line below, to the next (or the last part above to the first below). */
function isMultiplierBetween(m, above, below) {
  const a = partsOfLine(above), b = partsOfLine(below);
  const pairs = [];
  for (let k = 0; k + 1 < a.length; k++) pairs.push([a[k], a[k + 1]]);
  for (let k = 0; k + 1 < b.length; k++) pairs.push([b[k], b[k + 1]]);
  if (a.length && b.length) pairs.push([a[a.length - 1], b[0]]);
  return pairs.some(([x, y]) => isMultiplierOfNext(m, x, y));
}
/** The expression a question differentiates or integrates (`d/dx ln(...)`, `∫ ... dx`), as plain text, or null. */
function operandOfPrompt(prompt) {
  const out = [];
  for (const m of String(prompt || '').matchAll(/\$([^$]+)\$/g)) {
    const tex = m[1];
    const d = /\\d?frac\s*\{\s*d\s*\}\s*\{\s*d[a-z]\s*\}\s*(.+?)(?:\s*=|$)/.exec(tex) || /(?:^|[^A-Za-z])(?:\\mathrm\{d\}|d)\s*\/\s*d[a-z]\s*(.+?)(?:\s*=|$)/.exec(tex);
    const body = d ? d[1] : null;
    if (!body) continue;
    let plain = null; try { plain = texToPlain(body.replace(/\\left|\\right/g, '').replace(/\\!/g, '')); } catch { plain = null; }
    if (plain && !plain.includes('=')) out.push(plain);
  }
  return out;
}

/** `x = 4` written on its own: a value line, as opposed to a respelling of one (`x/2 = 3`). */
function statesPlainValue(text, variable) {
  if (typeof text !== 'string' || !variable) return false;
  return new RegExp(`^\\s*${variable}\\s*=\\s*[-+]?\\d+(\\.\\d+)?(/\\d+)?\\s*$`).test(text);
}

// ── Expression lines: what a line may truthfully be said to show ─────────────
// A line is ticked only when it is proved equal to the question's answer (every
// part of a written chain `A = B = C` must agree, a lone label like y or f(x)
// aside). It is crossed only when it CLAIMS to be the same expression as the
// one above it (`A = B` with A equivalent to that line) and B provably is not.
// Everything else (a sub-expression, a side calculation, a line about another
// letter, a line that is a stage not yet the answer) is true or unknowable, and
// a true line is never marked wrong: it is a note, "couldn't verify".
const ANSWER_LABEL = /^(?:ans(?:wer)?|final\s+answer|result|solution)\s*(?:[:=]|\.)\s*/i;
const UNIT_TAIL = /\s*(?:sq\.?\s*units?|units?|square\s+units?|cm\^?[23²³]?|mm\^?[23²³]?|km\^?[23²³]?|metres?|meters?|degrees?|°|%)\s*$/i;
const LABEL_PART = /^(?:[A-Za-z](?:\(\s*[A-Za-z0-9]\s*\))?'?|d[A-Za-z]\/d[A-Za-z])$/;

/** The line without a leading "ans:" label or trailing units (nothing else is touched). */
function bareExpressionLine(cleaned) {
  let text = String(cleaned).replace(ANSWER_LABEL, '');
  const unitless = text.replace(UNIT_TAIL, '');
  if (unitless !== text && /[0-9)]\s*$/.test(unitless)) text = unitless;
  return text.trim();
}

function parseExpr(text) {
  try { const ast = parse(normalize(text)); return ast.t === 'equation' ? null : ast; } catch { return null; }
}

/** The expression a line is held against: the last verified line, else the question's own expression. */
function expressionReference(meta, prompt, out, { lineAbove = false } = {}) {
  const before = [...out].reverse().find(l => l.status === 'ok');
  // A leading "=" continues the line directly above, and only a verified one.
  // Every-reading rule: with nothing above, or only the restated question directly above, the "= …" line still has the
  // question's own expression as the line above (reading a); the caller crosses it only if it is neither that nor the answer.
  if (lineAbove && (!before || out[out.length - 1] !== before)) {
    const above = out[out.length - 1];
    if (above && !(above.status === 'note' && above.restates)) return null;
    if (above) {
      const t = String(above.text).replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '');
      const last = bareExpressionLine(normalize(t)).split('=').pop().trim();
      if (last && parseExpr(last)) return last;
      return null;
    }
  }
  if (before) {
    const t = String(before.text).replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '');
    const last = bareExpressionLine(normalize(t)).split('=').pop().trim();
    if (last && parseExpr(last)) return last;
  }
  if (typeof meta.source === 'string' && parseExpr(meta.source)) return meta.source;
  try {
    const span = [...String(prompt || '').matchAll(/\$([^$]+)\$/g)].map(m => plainTex(m[1])).find(t => /[A-Za-z]/.test(t.replace(/\\|\b(?:sin|cos|tan|ln|log|sqrt|pi)\b/g, '')));
    if (span && !/[=<>≤≥,]/.test(span) && parseExpr(span)) return span;
  } catch { /* no reference */ }
  return null;
}

/**
 * `text` is the product of some, not all, of the top-level FACTORS of `whole`: (x + 1)(x + 2)(x + 3) with the first two
 * multiplied out is x^2 + 3x + 2, a true partial product on the way to the expansion, never a slip.
 */
function isPartialProduct(text, whole) {
  const target = parseExpr(text), tree = parseExpr(whole);
  // Only for algebra: in a chain of numbers every line has the one value, and a factor copied out of a product is not a step of it.
  if (!target || !tree || variablesOf(target).size === 0) return false;
  const factors = [];
  const flatten = node => {
    if (node?.t === 'group' && node.v?.t === 'bin' && node.v.op === '*') return flatten(node.v);
    if (node?.t === 'bin' && node.op === '*') { flatten(node.l); flatten(node.r); } else factors.push(node);
  };
  flatten(tree);
  if (factors.length < 2 || factors.length > 7) return false;
  for (let mask = 1; mask < (1 << factors.length) - 1; mask++) {
    let prod = null;
    factors.forEach((f, k) => { if (mask & (1 << k)) prod = prod ? { t: 'bin', op: '*', l: prod, r: f } : f; });
    try { if (exprEquivalent(target, prod) === true) return true; } catch { /* not comparable */ }
  }
  return false;
}

/**
 * `text` is a TRUE PARTIAL of `whole`: the sum of some, not all, of its top-level terms (the working
 * 4(4x + 2) → 16x + 8 on the way to 4(4x + 2) + 2). Only that shape is a partial; a line that merely equals
 * some part of a quotient or a power is not, so a slip is not excused by coincidence.
 */
/** True when `text` is a + b·t in a single letter t (x, x/2, 2x + 3, 5 - t): degree 1 or 0, so a bare argument or shift. */
function isAffineInOneLetter(text) {
  const ast = parseExpr(text);
  if (!ast) return false;
  const letters = [...variablesOf(ast)].filter(v => v !== 'e');
  if (letters.length !== 1) return false;
  try {
    const at = x => evaluate(ast, { [letters[0]]: x });
    const [a, b, c] = [at(0.7), at(1.9), at(3.1)];
    return [a, b, c].every(Number.isFinite) && Math.abs(c - 2 * b + a) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b), Math.abs(c));
  } catch { return false; }
}

function isPartOf(text, whole) {
  const target = parseExpr(text), tree = parseExpr(whole);
  if (!target || !tree) return false;
  const terms = [];
  const flatten = (node, sign) => {
    if (node?.t === 'group' && (node.v?.t === 'bin' && (node.v.op === '+' || node.v.op === '-')) && terms.length === 0 && sign === 1 && node === tree) return flatten(node.v, sign);
    if (node?.t === 'bin' && (node.op === '+' || node.op === '-')) { flatten(node.l, sign); flatten(node.r, node.op === '-' ? -sign : sign); }
    else terms.push(sign === 1 ? node : { t: 'neg', v: node });
  };
  flatten(tree, 1);
  if (terms.length < 2 || terms.length > 7) return false;
  for (let mask = 1; mask < (1 << terms.length) - 1; mask++) {
    let sum = null;
    terms.forEach((term, k) => { if (mask & (1 << k)) sum = sum ? { t: 'bin', op: '+', l: sum, r: term } : term; });
    try { if (exprEquivalent(target, sum) === true) return true; } catch { /* not comparable */ }
  }
  return false;
}

// ── the unit of an angle written as a plain number ───────────────────────────────────────────────────────────────────
let PAGE_TRIG_UNIT = 'rad';
// The Australian marker's reading of a page (options.candidates, set for the length of one stepCheck: it is synchronous, like PAGE_TRIG_UNIT).
let AU_READING = false;
/** 'deg' when the question or the page works in degrees, 'rad' when it works in radians (or writes π in an angle), null when it does not say. */
export function trigUnitOf(text) {
  const t = String(text ?? '');
  const deg = /°|\\circ|\bdegrees?\b|\bbearings?\b|\^\s*o\b/i.test(t), rad = /\bradians?\b|π|\bpi\b|\\pi/i.test(t);
  if (deg && rad) return null;
  return deg ? 'deg' : rad ? 'rad' : null;
}
/** `sin(30)` and `tan 45` as degrees: each plain-number argument of a trig function is multiplied by π/180. */
export function degreeForm(text) {
  return String(text)
    .replace(/(?<![a-z])(sin|cos|tan|sec|cosec|csc|cot)(\s*\^\s*-?\d+)?\s*\(\s*([-+]?\d+(?:\.\d+)?)\s*\)/gi, (_, f, pw, n) => `${f}${pw || ''}((${n})*pi/180)`)
    .replace(/(?<![a-z])(sin|cos|tan|sec|cosec|csc|cot)(\s*\^\s*-?\d+)?\s+([-+]?\d+(?:\.\d+)?)(?![\d.])/gi, (_, f, pw, n) => `${f}${pw || ''}((${n})*pi/180)`);
}

/** `f(x) = x e^(-x)` as the question defines it: { f: { param, ast } }. */
function functionDefinitions(prompt) {
  const out = {};
  for (const m of String(prompt || '').matchAll(/\$([^$]+)\$/g)) {
    let plain = ''; try { plain = plainTex(m[1]) || ''; } catch { plain = ''; }
    const d = /^\s*([A-Za-z])\(\s*([a-z])\s*\)\s*=\s*(.+?)\s*$/.exec(plain);
    const ast = d ? parseExpr(d[3]) : null;
    if (d && ast && !out[d[1]]) out[d[1]] = { param: d[2], ast };
  }
  return out;
}
const NUMBER_ARGUMENT_LABEL = /^([A-Za-z])\(\s*(-?\d+(?:\.\d+)?)\s*\)$/;
/** `f(2)` against the value a line gives it: 'true', 'false', or null when the question does not define f (or the line is not a number). */
function functionValueVerdict(label, tail, functions) {
  const m = NUMBER_ARGUMENT_LABEL.exec(label);
  const def = m && functions ? functions[m[1]] : null;
  if (!def) return null;
  try {
    const have = evaluate(def.ast, { [def.param]: Number(m[2]) });
    const ast = parseExpr(tail);
    if (!ast || variablesOf(ast).size > ([...variablesOf(ast)].includes('e') ? 1 : 0)) return null;
    const want = evaluate(ast, {});
    if (!Number.isFinite(have) || !Number.isFinite(want)) return null;
    return Math.abs(have - want) <= 1e-9 * Math.max(1, Math.abs(have)) ? 'true' : 'false';
  } catch { return null; }
}
function judgeExpressionLine(cleaned, meta, { reference = null, promptSpans = [], knownLetters = null, earlier = [], functions = null, operandsOf = [], later = [] } = {}) {
  const text = bareExpressionLine(cleaned);
  // A trig function of a plain number is worked out in the unit the page states; with none stated, a pair is the same when it is the same in either unit
  const eq = (a, b) => exprEquivalent(a, b, { positiveOnly: meta.positiveOnly }) === true;
  const hasTrigNumber = t => /(?<![a-z])(?:sin|cos|tan|sec|cosec|csc|cot)\s*(?:\^\s*-?\d+\s*)?\(?\s*[-+]?\d/i.test(String(t)) && !/arc/i.test(String(t));
  const same = (a, b) => {
    if (!(hasTrigNumber(a) || hasTrigNumber(b))) return eq(a, b);
    if (PAGE_TRIG_UNIT === 'deg') return eq(degreeForm(a), degreeForm(b));
    if (PAGE_TRIG_UNIT === 'rad') return eq(a, b);
    return eq(a, b) || eq(degreeForm(a), degreeForm(b));
  };
  const parts = text.split('=').map(x => x.trim());
  // A leading "=" continues the line above: `= -12` means `<reference> = -12`.
  const continued = parts[0] === '' && parts.length > 1;
  if (continued) parts[0] = reference || '';
  const unread = { status: 'note', note: 'Not checked: Pri cannot place this line on the way to the answer, so it is not marked right or wrong.' };
  // "= RHS" where the question states no sides concludes with a name that is not an expression (pinned by step-justify-check).
  if (/^(?:RHS|LHS)$/i.test(parts[parts.length - 1]) && !same(parts[parts.length - 1], meta.canonical)) return { status: 'break', note: 'RHS is not an expression you have shown: the question does not give a right-hand side to reach.' };
  // "= 2x⁸" on its own, written as the answer: it is the answer (the same tick the line gets with its '=' dropped).
  if (continued && !reference && parts.length === 2 && parts[1] && same(parts[1], meta.canonical)) return { status: 'ok' };
  if (parts.some(x => !x)) return unread;
  const tail = parts[parts.length - 1];
  const rest = parts.slice(0, -1);
  if (same(tail, meta.canonical)) {
    // A function of a NUMBER on the left (`f(2) = e^(-1)`) is a claim about that value, not a label: it is ticked when the question's own
    // function gives it, crossed when it provably does not, and a note when the question does not say what f is (Prithagoras).
    const valued = AU_READING ? rest.filter(x => NUMBER_ARGUMENT_LABEL.test(x)) : [];
    for (const x of valued) {
      const verdict = functionValueVerdict(x, tail, functions);
      if (verdict === 'false') return { status: 'break', note: `Put the number into the function: ${x} does not come to this value, so this line is false.` };
      if (verdict !== 'true') return unread;
    }
    // Ticked only when the written chain agrees with itself.
    return rest.every(x => valued.includes(x) || LABEL_PART.test(x) || same(x, tail)) ? { status: 'ok' } : unread;
  }
  // A statement between numbers that is false (1 = 2) is a mistake wherever it stands; a rounded
  // decimal (22/7 = 3.14) is not provably false and is left as a note.
  // A trig function of a plain number: the angle is in degrees or in radians. The page says which (a degree sign, "degrees", a bearing; or a
  // radian mark, π), and the line is worked out in THAT unit. Where it does not say, the line is never judged (tan(45) is 1 in degrees).
  const TRIG_OF_NUMBER = /(?<![a-z])(?:sin|cos|tan|sec|cosec|csc|cot)\s*(?:\^\s*-?\d+\s*)?\(?\s*[-+]?\d/i;
  const trigNumber = parts.some(x => TRIG_OF_NUMBER.test(x) && !/arc/i.test(x));
  const valuesIn = unit => parts.map(x => { const a = parseExpr(trigNumber && unit === 'deg' ? degreeForm(x) : x); if (!a || variablesOf(a).size > ([...variablesOf(a)].includes('e') ? 1 : 0)) return null; try { const v = evaluate(a, {}); return Number.isFinite(v) ? v : null; } catch { return null; } });
  // No unit stated: a line true in EITHER unit is not judged; one false in both is false whatever the unit is.
  if (trigNumber && PAGE_TRIG_UNIT === null) {
    const agree = vs => vs.every(v => v !== null) && vs.every(v => Math.abs(v - vs[0]) <= 1e-9 * Math.max(1, Math.abs(vs[0])));
    if (agree(valuesIn('rad')) || agree(valuesIn('deg'))) return unread;
  }
  const constants = parts.map(x => { const a = parseExpr(trigNumber && PAGE_TRIG_UNIT === 'deg' ? degreeForm(x) : x); if (!a || variablesOf(a).size > ([...variablesOf(a)].includes('e') ? 1 : 0)) return null; try { const v = evaluate(a, {}); return Number.isFinite(v) ? v : null; } catch { return null; } });
  if (parts.length > 1 && constants.every(v => v !== null)) {
    const inexact = parts.some(x => /[.%]|pi|sqrt|√|π|e\b|ln|log|sin|cos|tan/i.test(x));
    const differs = constants.some(v => Math.abs(v - constants[0]) > (inexact ? 1e-2 : 1e-9) * Math.max(1, Math.abs(constants[0])));
    if (differs) return { status: 'break', note: 'These two sides are not equal, so this line is false.' };
  }
  // Not the answer: a mistake only where the line says it IS the expression above.
  const allowed = new Set([...variablesOf(parseExpr(meta.canonical) || {}), ...(reference ? variablesOf(parseExpr(reference) || {}) : [])]);
  const sameKind = !continued || (() => { const a = [...variablesOf(parseExpr(tail))].filter(v => v !== 'e').sort().join(), b = [...variablesOf(parseExpr(reference) || {})].filter(v => v !== 'e').sort().join(); return a === b; })();
  // A "= …" line about other letters than the line above (the question's n against the student's p): the line above is no
  // reading of it, so it is judged as the bare line it is. Still crossed only if it is not the answer in the answer's own letters.
  if (continued && reference && !sameKind) {
    // A letter the question and the working above never introduce is not a reading of anything: "= 1 + v²" after a line in x,
    // when only u was set, equals nothing. (Only where the question is known, so a letter it may define is not mistaken.)
    if (knownLetters) {
      const fresh = [...variablesOf(parseExpr(tail) || {})].filter(l => l.length === 1 && l !== 'e' && !knownLetters.has(l));
      if (fresh.length) return { status: 'break', note: `This line uses ${fresh[0]}, which neither the question nor the working above introduces, so it cannot equal the line above.` };
    }
    return judgeExpressionLine(tail, meta, { reference: null, promptSpans });
  }
  // The line above written again (reading a) is true: never crossed.
  if (continued && reference && sameKind && same(tail, reference)) return unread;
  if (rest.length && reference && sameKind && parseExpr(rest[0]) && parseExpr(tail) && same(rest[0], reference)
      && (continued || [...variablesOf(parseExpr(tail))].every(v => allowed.has(v)))) {
    return { status: 'break', note: 'This line is no longer equivalent to the expression you started with: the slip is here.' };
  }
  // A bare line in the answer's own letters that is not the answer: the working is a chain of one
  // expression, so this is the slip. (A line in other letters, or with no letter, is a side
  // calculation and is only ever a note.)
  if (parts.length === 1) {
    const ast = parseExpr(tail), canon = parseExpr(meta.canonical);
    const letters = ast ? [...variablesOf(ast)].filter(v => v !== 'e') : [];
    const canonLetters = canon ? new Set([...variablesOf(canon)]) : new Set();
    // (a numeric answer: every bare numeric line of the chain is that same number)
    if (ast && (letters.length || !canonLetters.size) && letters.every(v => canonLetters.has(v))) {
      // A TRUE PARTIAL result is not a slip: a line equal to a proper part of the expression above (or of
      // the question's own) is that part worked out, so it is "couldn't verify", never a cross.
      if (reference && (isPartOf(tail, reference) || isPartialProduct(tail, reference))) return unread;
      // A bare `x` or `x/2` under a line that is not linear (`y = (x - 1)^2`) is the argument being replaced, a substitution piece (replace x by x/2),
      // not a claim that the whole expression equals it: the page says nothing the engine can prove false.
      // (only with a line above that uses that letter: a lone `= 11p` on a page of its own is a claim about the answer)
      if (isAffineInOneLetter(tail) && !isAffineInOneLetter(reference || meta.canonical) && earlier.some(t => [...variablesOf(parseExpr(tail))].filter(v => v !== 'e').every(v => new RegExp(`(?<![A-Za-z])${v}(?![A-Za-z])`).test(String(t))))) return unread;
      if (promptSpans.some(span => isPartialProduct(tail, span) || isPartOf(tail, span))) return unread;
      // a factor of the answer, written out on its own (`60 - 2x`, the third side, before `A = x(60 - 2x) = 60x - 2x^2`)
      // (only a factor that a LATER line of the page writes in, so a wrong power or coefficient of a derivative is never taken for one)
      if (isPolynomialFactor(tail, meta.canonical) && later.some(l => String(l).replace(/\s+/g, '').includes(String(tail).replace(/\s+/g, '')))) return unread;
      // the function the question differentiates or integrates, rewritten (`d/dx ln(√(x²+4)/x)`, then `½ln(x²+4) − ln x`): true, and not the result
      // the multiplier of the next step (`multiply top and bottom by 2√(x+1)`), proved on the top and the bottom of the lines either side of it
      if (isMultiplierBetween(tail, earlier.length ? earlier[earlier.length - 1] : null, later.length ? later[0] : null)) return unread;
      if (operandsOf.some(o => { try { return same(tail, o); } catch { return false; } })) return unread;
      // A line that only restates something the question writes is not a claim about the answer.
      if (promptSpans.some(span => { try { return same(tail, span); } catch { return false; } })) return unread;
      return { status: 'break', note: 'This line is no longer equivalent to the expression you started with: the slip is here.' };
    }
  }
  return unread;
}

/** One side of the line is a side of the question's own equation: the line factorises or expands what was given. */
function restatesQuestionSide(ast, meta, prompt) {
  try {
    for (const claim of questionClaims(meta, prompt)) {
      if (claim.kind !== 'equation') continue;
      for (const given of [claim.ast.l, claim.ast.r]) for (const mine of [ast.l, ast.r]) {
        if (variablesOf(given).size && exprEquivalent(mine, given) === true) return true;
      }
    }
  } catch { /* nothing restated */ }
  return false;
}
/**
 * One side of the line IS a side of the question's own equation (as a function) and the other side is NOT the question's other side, and the two
 * sides are not equal: `3x^3 - 24x^2 + 27x + 54 = 2(x-6)(x-3)(x+1)` under `... = 0`. It is an equation with the same roots only by accident of
 * the constant, and as a statement (a factorisation) it is false: sharing roots makes it neither true nor a step. Never a tick; a note.
 */
function changesOneSideOfTheQuestion(ast, meta, prompt) {
  try {
    if (!ast || ast.t !== 'equation') return false;
    if (exprEquivalent(ast.l, ast.r) === true) return false;   // a true identity is decided elsewhere
    let changes = false;
    for (const claim of questionClaims(meta, prompt)) {
      if (claim.kind !== 'equation') continue;
      for (const [gl, gr] of [[claim.ast.l, claim.ast.r], [claim.ast.r, claim.ast.l]]) {
        for (const [ml, mr] of [[ast.l, ast.r], [ast.r, ast.l]]) {
          if (!variablesOf(gl).size || exprEquivalent(ml, gl) !== true) continue;
          if (exprEquivalent(mr, gr) === true) return false;     // the question's equation, restated
          if (variablesOf(mr).size) changes = true;     // `S = 0` for a constant other side is an equation to solve, not a claim that two expressions are equal
        }
      }
    }
    return changes;
  } catch { /* undecided: leave it to the checks below */ }
  return false;
}
const SIDE_DEFINITION = /^(?:d?[uvw]'?|d\/d[uvw].*)=|^d[uvw]\/d[xyt]=|^[uvw]'\(?[xyt]?\)?=/i;
// A line about a method step (an integral of another integrand, an arrow, a differentiation check, an
// intermediate with another letter) is not the answer's own chain, so it is never crossed.
const AUXILIARY_CALCULUS = /[∫→]|d\/d[a-z]\s*[(\[a-z0-9]|\b[uvw]\b|\bd[uvw]\b/i;
// Only a line that says "the derivative is …" is a claim the checker can prove false. A bare partial
// result, a side calculation or a leading "=" may be true working that is not yet the answer.
const DERIVATIVE_CLAIM = /^(?:d[a-z]\/d[a-z]|[a-z]'(?:\([a-z]\))?|[a-z]\([a-z]\)')=/i;
const proseCleanOf = line => String(line).trim().replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '').replace(ANSWER_LABEL, '');

// "the least integer k for which …": a search over whole numbers, so a smaller number tried on the way is a trial
const EXTREMUM_PROMPT = /(?=[^]*\b(?:inequality|inequalities|holds?)\b)\b(?:least|greatest|smallest|largest)\s+(?:positive\s+|natural\s+|whole\s+)?(?:integer|whole number|natural number)/i;
function stepCheckSingle(meta, workingText, system = null, { loneBranches = false, calculus = null, named = false, prompt = '', candidates = false } = {}) {
  PAGE_TRIG_UNIT = trigUnitOf(`${prompt}\n${workingText}`);
  const calculusStage = { claimed: false };   // calculusSteps.js: has a line made a claim yet?
  const rawLines = String(workingText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const unread = unreadLines(rawLines);
  const out = [];
  let firstBreak = -1;
  let previousEquation = null;
  let previousEquationTrusted = false;
  let absAnchor = null; // the latest verified absolute-value equation: its cases are valid branches
  let previousRelation = null;
  let previousRelationTrusted = false;
  let branchesOpen = false;
  const branchLines = [];
  // Exponential and logarithmic working (see reason-explog.js). `expLogAnchor`
  // is the latest line whose complete solution set was proved to be exactly
  // the question's; `pendingExtraneous` holds values a later line allows only
  // because it dropped that line's logarithm domain, still to be rejected.
  let expLogAnchor = null;
  let expLogAnchorIndex = -1;
  let expLogChain = false;
  let expLogDecided = false;
  let expLogPrevForm = null;
  let pendingExtraneous = [];
  let pendingIndex = -1;
  // The question's own equation, reduced the same way (from its source or the
  // equation in its prompt), read once when first needed.
  let questionFormsRead = null;
  const questionForms = () => {
    if (questionFormsRead) return questionFormsRead;
    questionFormsRead = [];
    try {
      const wanted = uniqueNumeric(meta?.solutions);
      for (const claim of questionClaims(meta, prompt)) {
        if (claim.kind !== 'equation') continue;
        const form = expLogSolutionSet(claim.ast, meta.variable, wanted);
        // Only a reading of the question that has exactly its solutions (a
        // prompt Pri misreads gives none, and the first-line rule applies).
        if (form && form.roots.length === wanted.length && wanted.every(w => form.roots.some(r => sameRoot(r, w)))) questionFormsRead.push(form);
      }
    } catch { /* a question Pri cannot read gives no form */ }
    return questionFormsRead;
  };

  // Exponential or logarithmic branches being worked (`2^x = 1` names 0).
  // Every later branch line that is not itself one (`x·ln 2 = 0`, `x = 0`) is
  // worked from an open branch and must keep the root of one of them, through
  // any prose, check or other line in between. Branches written one after
  // another (`3^x = 9`, `3^x = 3`) are open together; a value stated as a plain
  // number closes the branch it names, and after lines worked towards
  // branches (`x·ln 3 = ln 9`) it must answer one of those. A branch whose root
  // was stated before it is already answered. Once every open branch is
  // answered, a value may name a root no branch has given yet.
  // A line that keeps none of them is a break only when that is certain: an
  // open branch is still unanswered and no equation line Pri could not read
  // came in between (it may have been a branch). Otherwise it is a note.
  let expLogOpen = [];
  let expLogSteps = [];
  let expLogStated = [];
  let expLogJustBranched = false;
  let expLogUncertain = false;
  const closeExpLogBranches = () => { expLogOpen = []; expLogSteps = []; expLogJustBranched = false; expLogUncertain = false; };
  // The roots that exponential or logarithmic lines after line i give, read
  // ahead once when first needed.
  let expLogAhead = null;
  const laterExpLogRoots = i => {
    if (!expLogAhead) {
      const wanted = uniqueNumeric(meta?.solutions);
      expLogAhead = rawLines.map(text => {
        try {
          const ast = parse(normalize(String(text).replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '')));
          if (ast.t !== 'equation' || !isExpLogLine(ast, meta.variable)) return [];
          return expLogSolutionSet(ast, meta.variable, wanted)?.roots || [];
        } catch { return []; }
      });
    }
    return expLogAhead.slice(i + 1).flat();
  };

  rawLines.forEach((line, i) => {
    const before = out[out.length - 1];
    if (expLogOpen.length && before && before.status === 'note' && !before.check && String(before.text).includes('=')) expLogUncertain = true;
    const skipped = unreadNote(unread[i]);
    if (skipped) { out.push({ text: line, status: 'note', note: skipped, unread: true, ...(skipped === UNREAD.brackets ? { ambiguous: true } : {}) }); return; }
    if (!skipped && spacedExponent(line)) { out.push({ text: line, status: 'note', note: UNREAD.spaced, unread: true, ambiguous: true }); return; }
    let status = 'note';
    let note;
    let lineDiagnosis = null;
    let pageSays = null;
    let restates = false;
    let impliedStep = false;
    let incomplete = false;
    try {
      const listed = readSolutionList(line, meta);
      if (listed) {
        const wanted = uniqueNumeric(meta.solutions);
        if (listed.invalid || !listed.values.length) {
          status = 'note';
          note = 'Skipped: I couldn’t read the solution list safely.';
        } else {
          const extra = listed.values.find(v => !wanted.some(sol => numsClose(v, sol)));
          const missing = wanted.filter(sol => !listed.values.some(v => numsClose(v, sol)));
          const outside = listed.values.filter(v => !wanted.some(sol => numsClose(v, sol)));
          if (extra !== undefined && outside.length && outside.every(v => rootOutsideInterval(v, prompt))) {
            status = 'note';
            note = 'These values solve the equation but lie outside the interval the question asks for: they are not part of the answer, so they are not marked wrong.';
          } else if (extra !== undefined && anglesInTheWorking(line, meta, prompt, rawLines.slice(0, i))) {
            status = 'note';
            note = 'These are angles in the working (a reference angle, a turn or an end of the interval), not a claim about the answer, so they are not marked right or wrong.';
          } else if (extra !== undefined) {
            status = 'break';
            lineDiagnosis = extraListedRootDiagnosis(meta.variable, extra);
            note = lineDiagnosis.message;
          } else if (missing.length || listed.values.length !== wanted.length) {
            // Owner decision 7 (18 Nov 2026): every value named is a root, so this is incomplete, not wrong.
            status = 'note';
            note = incompleteNote(meta.variable, wanted, listed.values);
            incomplete = true;
          } else {
            status = 'ok';
            pendingExtraneous = []; expLogChain = false;
            closeExpLogBranches();
          }
        }
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(incomplete ? { state: 'incomplete', incomplete: true } : {}), ...(status === 'ok' ? { coversAll: true } : {}), ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      const proseClean = proseCleanOf(line);

      // V2 inequalities are parsed before normalize(), because <, >, ≤ and ≥
      // are relations rather than arithmetic tokens in the expression engine.
      if (meta?.kind === 'inequality') {
        const assessed = assessRelationLine({
          text: proseClean,
          previous: previousRelation,
          previousTrusted: previousRelationTrusted,
          meta
        });
        status = assessed.status;
        note = assessed.note;
        lineDiagnosis = assessed.diagnosis || null;
        if (status !== 'break' && assessed.relation) {
          previousRelation = assessed.relation;
          previousRelationTrusted = !!assessed.trusted;
        }
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      if (meta?.kind === 'chained-inequality') {
        const assessed = assessRelationChainLine({ text: proseClean, meta });
        status = assessed.status;
        note = assessed.note;
        lineDiagnosis = assessed.diagnosis || null;
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      if (meta?.kind === 'modulus-inequality') {
        const assessed = assessModulusInequalityLine({ text: proseClean, meta });
        status = assessed.status;
        note = assessed.note;
        lineDiagnosis = assessed.diagnosis || null;
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      // A pair of linear equations (or any system with one authored solution):
      // every line is proved or disproved at the solution point.
      if (meta?.kind === 'system') {
        const assessed = assessSystemLine({ text: proseClean, meta });
        status = assessed.status;
        note = assessed.note;
        lineDiagnosis = assessed.diagnosis || null;
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      // Authored derivative metadata lets Pri verify the mathematical operation,
      // not merely whether the student's final expression happens to match.
      if (meta?.kind === 'derivative') {
        // A self-contained numeric statement that is TRUE (`2 + 3 = 5`) says nothing about the derivative: never crossed for not being one.
        const arithmeticOnly = (() => {
          try {
            const sides = normalize(proseClean).split('=').map(x => x.trim());
            if (sides.length < 2 || sides.some(x => !x)) return false;
            const vals = sides.map(x => { const a = parse(x); return variablesOf(a).size ? NaN : evaluate(a, {}); });
            return vals.every(v => Number.isFinite(v) && Math.abs(v - vals[0]) <= 1e-9 * Math.max(1, Math.abs(v)));
          } catch { return false; }
        })();
        // The derivative of a PART of the function (`u′ = 4`, `dv/dx = 2`, `dy/du = 2u`) is a different quantity from the derivative of the function in the
        // question, and a bare number with no letter in it is a value, not a derivative: neither is crossed for not being the question's derivative.
        const partOfFunction = /^\s*(?:d\s*[uvw]\s*\/\s*d\s*[a-z]|d\s*[a-z]\s*\/\s*d\s*[uvw]|[uvw]\s*['′’‘]|[uvw]\s*['′’‘]?\s*\(\s*[a-z]\s*\)\s*['′’‘])/i.test(String(proseClean).split('=')[0] + '=') && String(proseClean).includes('=');
        const bareConstant = !/[A-Za-z]/.test(String(proseClean)) && !String(proseClean).includes('=');
        const assessed = arithmeticOnly
          ? { status: 'note', note: 'This is a true statement of arithmetic, not a claim about the derivative, so it is not checked as one.' }
          : partOfFunction
          ? { status: 'note', note: 'This is the derivative of a part of the function, not of the whole function in the question, so it is not checked against it.' }
          : bareConstant
          ? { status: 'note', note: 'This gives a value, not a derivative, so it is not checked as one.' }
          : namesAValue(proseClean, meta)
          ? { status: 'note', note: 'This gives a value, not a derivative, so it is not checked as one.' }
          : (named
            // Named slips only for a whole question's own working. A stage of a proof plan keeps
            // reason-v2's diagnosis (its code is part of the plan's contract: pri-reason-v3-check).
            ? refineDerivativeLine(proseClean, meta, assessDerivativeLine({ text: proseClean, meta }), calculusStage)
            : assessDerivativeLine({ text: proseClean, meta }));
        status = assessed.status;
        note = assessed.note;
        lineDiagnosis = assessed.diagnosis || null;
        if (status === 'ok' || status === 'break') calculusStage.claimed = true;
        if (status === 'break' && firstBreak === -1) firstBreak = i;
        out.push({ text: line, status, note, ...(assessed.restates ? { restates: true } : {}), ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
        return;
      }

      const cleaned = normalize(proseClean);

      if (cleaned.includes('±') && meta.kind === 'equation' && cleaned.includes('=')) {
        const branchSols = (variant) => {
          try {
            const ast = parse(variant);
            if (ast.t !== 'equation') return null;
            return uniqueNumeric(meta.solutions).filter(sol => {
              const env = { [meta.variable]: sol };
              const L = evaluate(ast.l, env);
              const R = evaluate(ast.r, env);
              return Number.isFinite(L) && Number.isFinite(R) && Math.abs(L - R) <= Math.max(1e-6, Math.abs(L), Math.abs(R)) * 1e-6;
            });
          } catch { return null; }
        };
        const sp = branchSols(cleaned.replace(/±/g, '+'));
        const sm = branchSols(cleaned.replace(/±/g, '-'));
        if (sp !== null && sm !== null) {
          const wanted = uniqueNumeric(meta.solutions);
          const covered = uniqueNumeric([...sp, ...sm]);
          const ok = sp.length > 0 && sm.length > 0 && covered.length === wanted.length && wanted.every(sol => covered.some(v => numsClose(v, sol)));
          // `x = ±4` where the question has four roots: each branch it names is a root, the
          // others are still to find. That is incomplete, not a wrong line.
          const named = [cleaned.replace(/±/g, '+'), cleaned.replace(/±/g, '-')].map(v => {
            try {
              const a = parse(v);
              const side = n => unwrapGroup(n)?.t === 'var' && unwrapGroup(n).v === meta.variable;
              if (a.t !== 'equation' || !(side(a.l) ? !variablesOf(a.r).size : side(a.r) && !variablesOf(a.l).size)) return null;
              return evaluate(side(a.l) ? a.r : a.l, {});
            } catch { return null; }
          });
          const allNamedAreRoots = named.every(v => v !== null && Number.isFinite(v) && wanted.some(sol => numsClose(v, sol)));
          // A ± line that does not state `letter = number` (cosθ = ±√3/2) cannot be judged against the roots: a note.
          if (!ok && named.some(v => v === null)) {
            out.push({ text: line, status: 'note', note: 'Not checked: Pri cannot tell which values this line gives, so it is not marked right or wrong.' });
            return;
          }
          if (!ok && allNamedAreRoots) {
            out.push({ text: line, status: 'note', note: incompleteNote(meta.variable, wanted, named), state: 'incomplete', incomplete: true });
            return;
          }
          status = ok ? 'ok' : 'break';
          note = ok ? undefined : 'The ± branches do not reproduce the complete solution set. Check the signs or the missing branch.';
          if (!ok) lineDiagnosis = lostRootDiagnosis(meta.variable, covered.join(' or ') || 'this branch', wanted.length);
          if (status === 'break' && firstBreak === -1) firstBreak = i;
          // An accepted ± line has already been proved to reproduce every root.
          out.push({ text: line, status, note, ...(ok ? { coversAll: true } : {}), ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
          return;
        }
      }

      if (meta.kind === 'equation') {
        if (cleaned.includes('=')) {
          const ast = parse(cleaned);
          if (ast.t === 'equation' && foreignLetters(ast, meta, system).length) {
            const assessed = assessOtherUnknownLine(ast, system);
            status = assessed.status;
            note = assessed.note;
            lineDiagnosis = assessed.diagnosis || null;
            if (status === 'break' && firstBreak === -1) firstBreak = i;
            out.push({ text: line, status, note, otherUnknown: true, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
            return;
          }
          if (ast.t === 'equation' && changesOneSideOfTheQuestion(ast, meta, prompt) && solutionsSatisfying(ast, meta).length === uniqueNumeric(meta.solutions).length) {   // (a line that fails at a root is crossed below, as it always was)
            out.push({ text: line, status: 'note', note: 'Not checked: this keeps one side of the question\u2019s equation and changes the other, so it is not the same equation and Pri does not mark it as a step.' });
            return;
          }
          if (ast.t === 'equation') {
            const wantedRoots = uniqueNumeric(meta.solutions);
            // ── Exponential and logarithmic lines (reason-explog.js) ──────────
            // Root consistency: a line is correct when its complete real
            // solution set, on its own domain, is exactly the question's. Once
            // such a line has been shown, every later line is held to the same
            // proof first. Whatever cannot be proved falls through to the
            // checks below, unchanged.
            const expLogLine = isExpLogLine(ast, meta.variable);
            const expLog = wantedRoots.length && (expLogAnchor || expLogLine)
              ? expLogSolutionSet(ast, meta.variable, wantedRoots) : null;
            const expLogCoversAll = !!expLog && wantedRoots.every(w => expLog.roots.some(r => sameRoot(r, w)));
            if (expLogCoversAll) {
              const v = meta.variable;
              const extras = expLog.roots.filter(r => !wantedRoots.some(w => sameRoot(r, w)));
              // The line above was decided here too, so its solution set is
              // exactly the answer plus `pendingExtraneous`. A value this line
              // allows that the line above did not is new.
              const fresh = extras.filter(r => !(expLogChain && pendingExtraneous.some(p => sameRoot(r, p))));
              const freshAbove = expLogChain && previousEquation ? fresh.map(r => domainAt(previousEquation, v, r)) : [];
              if (fresh.length && freshAbove.some(s => s === 'defined')) {
                // The line above is defined there and that value does not solve
                // it: this step brought it in.
                const inside = fresh[freshAbove.indexOf('defined')];
                status = 'break';
                lineDiagnosis = extraneousLineRootDiagnosis(v, shownRoot(inside));
                note = lineDiagnosis.message;
                if (firstBreak === -1) firstBreak = i;
                out.push({ text: line, status, note, diagnosis: lineDiagnosis });
                return;
              }
              // Two lines with the same solutions can still differ in roots
              // that are not solutions (`(2^x − 4)(2^x + 2)` and `(2^x − 4)(2^x + 3)`
              // both give only x = 2). Such a line is credited only when it
              // reduces to the same polynomial as the line above, or, where the
              // working starts, as the question (its source or the equation in
              // its prompt; with neither, only as the very first line).
              // Otherwise it falls through to the checks below.
              const startsAsTheQuestion = () => {
                const forms = questionForms();
                return forms.length ? forms.some(f => sameReducedForm(f, expLog)) : i === 0;
              };
              const hiddenOk = !expLog.hidden
                || (expLogChain && sameReducedForm(expLogPrevForm, expLog))
                || (!expLogDecided && startsAsTheQuestion());
              // A value let in by dropping a logarithm's domain: the line above
              // and the verified log line are both undefined there, and it is a
              // root of the polynomial the line above reduces to before its
              // domain is applied (`ln x + ln(x − 3) = ln 10` allows −2 that
              // way, never −3).
              const freshOutside = fresh.length > 0 && freshAbove.length === fresh.length && freshAbove.every(s => s === 'undefined');
              const domainDrop = freshOutside && expLogAnchor && isExpLogLine(expLogAnchor, v)
                && fresh.every(r => domainFreeRoot(expLogPrevForm, r))
                && fresh.every(r => domainAt(expLogAnchor, v, r) === 'undefined');
              if (freshOutside && !domainDrop && typeof meta.source !== 'string') {
                // Equivalent to the line above on its domain, but not a
                // consequence of it once the domain is dropped (a wrong factor
                // `(x − 5)(x + 3) = 0` straight after `ln x + ln(x − 3) = ln 10`).
                // Neither credit nor a mistake. (With an authored source the
                // established checks below decide it, as they always have.)
                status = 'note';
                note = `True for ${v} = ${wantedRoots.map(shownRoot).join(' or ')}, but it also allows ${fresh.map(r => `${v} = ${shownRoot(r)}`).join(' and ')}, which does not come from the line above. Pri cannot confirm this step, so it is not marked correct.`;
                previousEquation = ast;
                previousEquationTrusted = false;
                expLogChain = false;
                expLogPrevForm = null;
                out.push({ text: line, status, note });
                return;
              }
              if (hiddenOk && !extras.length) {
                status = 'ok';
                previousEquation = ast;
                previousEquationTrusted = true;
                expLogAnchor = ast;
                expLogAnchorIndex = i;
                expLogChain = true;
                expLogDecided = true;
                expLogPrevForm = expLog;
                pendingExtraneous = [];
                closeExpLogBranches();
                if (productEqualsZero(ast)) branchesOpen = true;
                out.push({ text: line, status });
                return;
              }
              if (hiddenOk && extras.length && (domainDrop || (!fresh.length && expLogChain))) {
                // A true consequence of the line above that dropped a
                // logarithm's domain (`ln x + ln(x − 3)` → `ln(x(x − 3))`), or a
                // rearrangement that keeps exactly the values it let in. Each
                // such value is one where the verified line is undefined. A
                // valid step, but the value is still to be rejected; if the
                // working ends before it is, the last such line is not credited.
                status = 'ok';
                note = `True for ${v} = ${wantedRoots.map(shownRoot).join(' or ')}. It also allows ${extras.map(r => `${v} = ${shownRoot(r)}`).join(' and ')}, but line ${expLogAnchorIndex + 1} is undefined there, so that is not a solution: reject it before giving the answer.`;
                previousEquation = ast;
                previousEquationTrusted = false;
                expLogChain = true;
                expLogDecided = true;
                expLogPrevForm = expLog;
                pendingExtraneous = extras;
                pendingIndex = i;
                out.push({ text: line, status, note, extraneousPending: extras.map(shownRoot) });
                return;
              }
            }
            expLogChain = false;
            expLogPrevForm = null;
            // A line of lower degree than the equation — `x - 3 = 4` after
            // `(x - 3)^2 = 16`, one branch of the quadratic formula — names
            // one root and is true of it. It is a branch whether or not a
            // product was written first.
            const names = side => unwrapGroup(side)?.t === 'var' && unwrapGroup(side).v === meta.variable;
            const valued = (names(ast.l) && !variablesOf(ast.r).size) || (names(ast.r) && !variablesOf(ast.l).size) || namesValue(ast, meta.variable);
            // An exponential or logarithmic line that reduces to one linear
            // factor (`e^x = 1`, `2^x = 4`, `ln x = 0`) and whose one solution is
            // proved to be a root of the question names that root, like
            // `x − 3 = 0` does. A product (`(2^x − 1)(2^x + 3) = 0`) never does:
            // it is held to every root, as a polynomial product is.
            // (Prithagoras: and the unknown stands once in the line. `e^(1x) − 3e^x + 2 = 0`, a line that merely collects to a linear
            // factor, is a different equation whose one root happens to be a root of the question, not the branch `e^x = 1`: it falls to the
            // lost-root note below, never a tick.)
            const expLogNames = expLogLine && !!expLog && !expLog.hidden && Array.isArray(expLog.poly) && expLog.poly.length === 2
              && expLog.roots.length === 1 && wantedRoots.some(w => sameRoot(expLog.roots[0], w))
              && (!candidates || variableLeaves(ast, meta.variable) <= 1);
            // (Only where the whole working is read at once: a stage of a plan
            // is checked a line at a time, and one limit is not the pair.)
            const lone = loneBranches && !branchesOpen && wantedRoots.length > 1 && (valued || expLogNames || !!linearState({ kind: 'equation', ast }, meta.variable));
            const held = (branchesOpen || lone) && wantedRoots.length > 1 ? solutionsSatisfying(ast, meta) : [];
            // A branch names roots of the question and nothing else. A line
            // of higher degree that is true of one root but also of a value
            // that solves nothing — `(x - 3)(x - 7) = 0` under
            // `(x - 3)(x - 5) = 0` — is a wrong factorisation, not a branch
            // of the right one (issue #510).
            const partial = held.length > 0 && held.length < wantedRoots.length;
            let extra = partial ? extraneousRootOf(ast, meta.variable, wantedRoots) : null;
            // An exponential or logarithmic branch (`2^x = 4` under
            // `(2^x − 1)(2^x − 4) = 0`) is a branch only when its whole
            // solution set is proved to be roots of the question.
            let expLogBranchUnproved = false;
            if (partial && extra === null && expLogLine) {
              if (!expLog) expLogBranchUnproved = true;
              else {
                const stray = expLog.roots.find(r => !wantedRoots.some(w => sameRoot(r, w)));
                if (stray !== undefined) extra = shownRoot(stray);
              }
            }
            if (extra !== null) {
              status = 'break';
              lineDiagnosis = extraneousLineRootDiagnosis(meta.variable, extra);
              note = lineDiagnosis.message;
              if (firstBreak === -1) firstBreak = i;
              out.push({ text: line, status, note, diagnosis: lineDiagnosis });
              return;
            }
            if (expLogBranchUnproved) {
              status = 'note';
              note = `True for ${meta.variable} = ${held.map(shownRoot).join(' or ')}, but Pri cannot prove that this line allows no other value, so it is not marked correct.`;
              out.push({ text: line, status, note });
              return;
            }
            // Lines worked from the open exponential or logarithmic branches.
            const namesRoot = b => held.some(h => b.roots.some(r => sameRoot(r, h)));
            const plainSide = side => { const n = unwrapGroup(side); return n?.t === 'num' || (n?.t === 'neg' && unwrapGroup(n.v)?.t === 'num'); };
            const plainValue = valued && (plainSide(ast.l) || plainSide(ast.r));
            const fromBranches = partial && !expLogLine && expLogOpen.length > 0;
            const unanswered = expLogOpen.filter(b => !b.closed);
            let workedFrom = null, queued = -1, mismatch = null;
            if (fromBranches) {
              if (plainValue && expLogSteps.length) {
                // A value after lines worked towards branches answers one of them.
                queued = expLogSteps.findIndex(namesRoot);
                if (queued < 0) mismatch = expLogSteps[0];
                else workedFrom = expLogSteps[queued];
              } else {
                workedFrom = expLogOpen.find(namesRoot) || null;
                // Every branch answered: the value may be a root no branch gave yet.
                // Every branch answered: a value may state a root no branch gave
                // yet, unless it comes straight after a branch line it does not
                // follow from — and even then when a later exponential or
                // logarithmic line gives that root (the value written first).
                const statesNewRoot = valued && !unanswered.length
                  && (!expLogJustBranched || held.every(h => laterExpLogRoots(i).some(r => sameRoot(r, h))));
                if (!workedFrom && !statesNewRoot) mismatch = unanswered[0] || expLogOpen[expLogOpen.length - 1];
              }
            }
            if (mismatch && expLogUncertain) {
              status = 'note';
              note = `True for ${meta.variable} = ${held.map(shownRoot).join(' or ')}, but it does not follow from line ${mismatch.index + 1}, so it is not marked correct.`;
              out.push({ text: line, status, note });
              return;
            }
            if (mismatch) {
              // `x = 1` after `3^x = 9`: a root of the question, but not the one
              // that branch gives. Worked from it, it is wrong.
              const from = mismatch;
              status = 'break';
              const r = from.roots[0];
              let reads = '';
              try {
                const env = { [meta.variable]: r };
                reads = ` and it reads ${shownRoot(evaluate(ast.l, env))} = ${shownRoot(evaluate(ast.r, env))}`;
              } catch { reads = ''; }
              lineDiagnosis = {
                code: 'counterexample',
                title: 'This line is no longer true',
                message: `${meta.variable} = ${shownRoot(r)} makes line ${from.index + 1} true; put it into this line${reads}.`,
                fix: 'Compare it term by term with the line above: the change between them is where to look.',
                confidence: 'high'
              };
              note = lineDiagnosis.message;
              if (firstBreak === -1) firstBreak = i;
              out.push({ text: line, status, note, diagnosis: lineDiagnosis });
              return;
            }
            if (partial && !expLogNames && !isPlainBranch(ast, meta.variable, previousEquation, previousEquationTrusted)) {
              status = 'note';
              note = `True for ${meta.variable} = ${held.map(shownRoot).join(' or ')}, but it is not a factor set equal to zero or a value, so it is not marked as a step.`;
              out.push({ text: line, status, note });
              return;
            }
            if (partial) {
              // One branch of a factorisation already shown. It is true of the
              // roots it names; whether the working keeps the rest is settled
              // once every line has been read.
              // A VALUE line (x = 5) under a branch (x - 3 = 0) is a TRUE consequence of the original
              // equation whenever it is one of its roots (CTO ruling on PR #1054, superseding the review's
              // finding 1 at 11df4cf48): listing roots factor by factor is correct mathematics, and breaking
              // a true line is a false rejection. A value that is no root of the question breaks above;
              // completeness is the lost-root rule's job, not this line's.
              status = 'ok';
              // A value line whose right side is a worked-out sum of several numbers (`k = -((-4)^3 + 9(-4)^2 + 24(-4))`) is ticked
              // here on its VALUE alone, so a wrong number inside it that still reaches a root passes. This check holds only the
              // question's prompt, not its solution, so it cannot say the sum follows: it is a note, and the question's own worked
              // solution (engine/solutionMatch.js) ticks it where it states that very line.
              if (valued && numericLeaves(names(ast.l) ? ast.r : ast.l) >= 4) {
                status = 'note';
                note = `True: ${meta.variable} = ${held.map(shownRoot).join(' or ')} is a root. Pri cannot check the working that reaches it from this question alone, so it is not marked as a step.`;
              }
              if (valued) expLogStated.push(...held);
              if (expLogLine && expLog) {
                if (!expLogJustBranched) { expLogOpen = []; expLogSteps = []; expLogUncertain = false; }
                // A branch whose roots were already stated is already answered.
                const answered = expLog.roots.every(r => expLogStated.some(s => sameRoot(r, s)));
                expLogOpen.push({ roots: expLog.roots.slice(), index: i, closed: answered });
                expLogJustBranched = true;
              } else if (fromBranches) {
                expLogJustBranched = false;
                if (plainValue) {
                  if (queued >= 0) expLogSteps.splice(queued, 1);
                  if (workedFrom) workedFrom.closed = true;
                } else if (workedFrom) expLogSteps.push(workedFrom);
              }
              branchLines.push({ index: i, covered: held, lone, expLog: expLogLine, value: !expLogLine && valued, valued });
              out.push({ text: line, status, branch: true });
              return;
            }
            // The common case is a reversible rearrangement of a line already
            // proved correct. Verify that cheaply before invoking counterevidence.
            if (previousEquationTrusted && previousEquation && sameEquationClaim(previousEquation, ast, meta.variable)) {
              status = 'ok';
              previousEquation = ast;
              previousEquationTrusted = true;
              if (productEqualsZero(ast)) branchesOpen = true;
            } else {
              const assessed = assessEquationLine({ ast, previousAst: previousEquation, previousTrusted: previousEquationTrusted, meta, anchorAst: absAnchor });
              if (assessed.status === 'ok' && assessed.trusted && /abs\s*\(/.test(String(line))) absAnchor = ast;
              status = assessed.status;
              note = assessed.note;
              lineDiagnosis = assessed.diagnosis || null;
              impliedStep = assessed.implied === true;
              // A root the question's domain removes is part of correct working ("x = -4, rejected"): a bare claim x = r for a
              // listed `rejected` root is a true statement about the equation, not a slip (checker-core.js holds the same rule).
              if (status === 'break' && Array.isArray(meta.rejected) && ast.l?.t === 'var' && ast.l.v === meta.variable
                  && meta.rejected.some(r => { try { return numsClose(evaluate(ast.r, {}), r); } catch { return false; } })) {
                status = 'ok';
                note = 'This root solves the equation but lies outside the domain: say so, and keep the root that is allowed.';
                lineDiagnosis = null;
              }
              // A true identity that is not a trivial 0 = 0 (a factorisation, an
              // expansion: `x^2 - 1 = (x - 1)(x + 1)`) is a TRUE line. It does not carry the
              // equation forward, so it is not credited, but it is never crossed.
              if (status === 'break' && lineDiagnosis?.code === 'constraint-dropped' && variablesOf(ast.l).size && variablesOf(ast.r).size
                  && String(line).replace(/\s+/g, '') !== String(line).replace(/\s+/g, '').split('=').reverse().join('=')
                  && (restatesQuestionSide(ast, meta, prompt) || /^[A-Za-z]\s*\(\s*-?[\d.]+\s*\)\s*=/.test(String(line).trim())
                    // no equation above it for it to replace: a true statement that works a number out (`k(sin⁻¹(1/2) - 0) = kπ/6`) drops nothing
                    || (!previousEquation && !out.some(l => l && l.status === 'ok')))) {
                status = 'note';
                note = 'True for every value (an identity), so it does not carry the equation forward: Pri neither marks it right nor wrong.';
                lineDiagnosis = null;
              }
              // A mistake is a line that is false for the question. A line
              // that every answer satisfies and that would also let in
              // another value — `a^2 = 4` where the question says a > 0,
              // `n(n - 1) = 20` where n counts things — is true: the
              // question's own conditions decide between its values. Where
              // it is what the student starts from, it is a note, not the
              // point after which nothing is credited. Where it FOLLOWS a
              // verified line with the answer's values and no others
              // (`x = 5` then `x^2 = 25`), the step itself let the extra
              // value in, and that stays the mistake.
              if (status === 'break' && lineDiagnosis?.code === 'extraneous-solution' &&
                  !previousEquationTrusted && typeof meta.source !== 'string' &&
                  solutionsSatisfying(ast, meta).length === uniqueNumeric(meta.solutions).length) {
                status = 'note';
                note = `True for the answer. It would also allow another value of ${meta.variable}, which the question's conditions rule out. Check each value against the question.`;
                lineDiagnosis = null;
              }
              if (assessed.check) {
                // A check of the answer makes no claim to reason from.
                out.push({ text: line, status, note, check: true, ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}) });
                if (status === 'break' && firstBreak === -1) firstBreak = i;
                return;
              }
              if (status !== 'break') {
                previousEquation = ast;
                previousEquationTrusted = !!assessed.trusted;
                if (assessed.trusted && productEqualsZero(ast)) branchesOpen = true;
              }
            }
            // A line proved to have exactly the question's solutions has
            // rejected any value an earlier line was still allowing.
            if (status === 'ok' && previousEquationTrusted) pendingExtraneous = [];
          }
        } else {
          const v = parseNumericInput(cleaned).value;
          const wanted = uniqueNumeric(meta.solutions);
          const near = wanted.some(sol => numsClose(v, sol));
          if (!near && rootOutsideInterval(v, prompt)) {
            status = 'note';
            note = 'This value solves the equation but lies outside the interval the question asks for: it is not part of the answer, so it is not marked wrong.';
          } else if (!near && anglesInTheWorking(line, meta, prompt, rawLines.slice(0, i))) {
            status = 'note';
            note = 'This is an angle in the working (a reference angle, a turn or an end of the interval), not a claim about the answer, so it is not marked right or wrong.';
          } else if (!near) {
            status = 'break';
            note = 'This value doesn’t satisfy the original equation.';
          } else if (wanted.length > 1) {
            // Owner decision 7 (18 Nov 2026): a true root is never marked wrong; a missing root is incomplete.
            status = 'note';
            note = incompleteNote(meta.variable, wanted, [v]);
            incomplete = true;
          } else if (i < rawLines.length - 1) {
            // a bare number that is not the last line and happens to equal the answer is a value in the working (a limit, a substituted number),
            // not the answer: it is not ticked for it
            status = 'note';
            note = 'This is a number in the working, not a claim about the answer, so it is not marked right or wrong.';
          } else {
            status = 'ok';
            pendingExtraneous = []; expLogChain = false;
          }
        }
      } else if (meta.kind === 'expression' && hasSides(meta)) {
        const before = [...out].reverse().find(l => l.status === 'ok');
        const judged = proofLine(line, cleaned, before ? normalize(String(before.text)) : '', meta);
        status = judged.status;
        if (judged.note) note = judged.note;
      } else if (meta.kind === 'expression') {
        // An indefinite integral or a derivative is read as calculus
        // (calculusSteps.js): the question restated is the START, an
        // antiderivative is verified by differentiating it, and a slip is
        // named. A line it cannot read falls through to the old rule below.
        const side = sideLine(line, calculus, out.map(l => String(l.text)));
        // The student's own page: a letter they defined (Let u = 2x + 6) is replaced by its definition, and a line written at the number the page
        // fixed (At x = 1) is also read there. A line true under that reading is never crossed; a letter the page does not define is not provable.
        const own = side ? null : pageClaims(line, { ...calculus, prompt }, out.map(l => String(l.text)), pageKnownLetters(prompt, meta));
        const onPage = side ? null : own ? { ...own, side: true, proofLine: own.proven ? line : null } : assessOnPage(line, { ...calculus, prompt }, meta, calculusStage, out.map(l => String(l.text)), pageKnownLetters(prompt, meta));
        let assessed = side ? { status: side.status, note: side.note, side: true } : onPage || assessCalculusLine(line, calculus, meta, calculusStage);
        pageSays = onPage?.says || null;
        // Every-reading rule for an exponent written as an unbracketed fraction (x^-1/2 is x^(-1/2) or (x^-1)/2) and for a decimal
        // approximation of an exact constant (6.28r for 2πr): neither is provably false, so the line abstains.
        if (assessed && assessed.status === 'break' && !assessed.side && calculus) {
          const unbracketedFractionExponent = /\^\s*-?\s*\d+(?:\.\d+)?\s*\/\s*[\d(a-z]/i.test(String(line));
          const roundedConstant = /(?:π|\bpi\b|\\pi)/i.test(String(meta.canonical || '') + ' ' + String(prompt || '')) && /\d\.\d/.test(String(line));
          if (unbracketedFractionExponent) assessed = { status: 'note', note: 'This exponent can be read two ways (x^-1/2 is x^(-1/2) or x^-1 over 2), so it is not marked wrong. Put the exponent in brackets.' };
          else if (roundedConstant) assessed = { status: 'note', note: 'This uses a rounded value of π, so it is not marked wrong. Keep π exact or say the rounding.' };
        }
        // Every-reading rule for an unbracketed function argument ("2cos 2x" is 2cos(2x) or 2cos(2)·x): the line is crossed only when it
        // is false under every reading; true under either, it abstains.
        if (assessed && assessed.status === 'break' && !assessed.side && calculus) {
          const readings = unbracketedReadings(line);
          if (readings && readings.some(r => { const a = assessCalculusLine(r, calculus, meta, { ...calculusStage }); return !a || a.status !== 'break'; })) {
            assessed = { status: 'note', note: 'This function argument can be read two ways (cos 2x is cos(2x) or cos(2)·x), so it is not marked wrong. Put the argument in brackets.' };
          }
        }
        // The same rule from the other side: `2cos 2x` is read as 2cos(2x) (FUNCTION_ARGUMENT_RULE, expr.js), but a line that is true only under that
        // reading is not ticked: the unbracketed argument is the student's to settle, so it abstains until every reading of it is true.
        if (assessed && assessed.status === 'ok' && !assessed.side && calculus && COEFFICIENT_ARGUMENT.test(String(line))) {
          const readings = unbracketedReadings(line);
          if (readings && readings.some(r => { const a = assessCalculusLine(r, calculus, meta, { ...calculusStage }); return !a || a.status !== 'ok'; })) {
            assessed = { status: 'note', note: 'This function argument can be read two ways (cos 2x is cos(2x) or cos(2)·x), so it is not marked right or wrong. Put the argument in brackets.' };
          }
        }
        // Every-reading rule (CTO ruling): a bare or "= …" line, or a line "∫f dx = F", is crossed only when the engine proves it
        // false under every plausible reading; otherwise it abstains below. A definition of the method (u = …, du = …) never is.
        const squashed = proseClean.replace(/\s+/g, '');
        const onlyIntegralAux = /∫/.test(proseClean) && !/[→]|d\/d[a-z]\s*[(\[a-z0-9]|\b[uvw]\b|\bd[uvw]\b/i.test(proseClean);
        const provenFalse = assessed && assessed.status === 'break' && !SIDE_DEFINITION.test(squashed)
          && (!AUXILIARY_CALCULUS.test(proseClean) || onlyIntegralAux || /^\s*=/.test(String(line).trim()) || DERIVATIVE_CLAIM.test(squashed))
          && (onPage?.atOwnPoint ? true : onPage && onPage.proofLine === null ? false : lineProvenFalse(onPage?.proofLine || line, calculus, out.map(l => String(l.text))));
        if (assessed && assessed.status === 'break' && !assessed.side && !provenFalse && (SIDE_DEFINITION.test(squashed) || AUXILIARY_CALCULUS.test(proseClean) || !DERIVATIVE_CLAIM.test(squashed)
            || calculus?.relation === 'antiderivative')) {   // a derivative claim inside an integral question is about a side function
          // A definition or a side derivative of the method (u = 2x + 2, du = 2x dx, d/du u^4 = 4u^3)
          // is a line about another quantity: it is not the integral or the derivative, so it is
          // not held to it.
          status = 'note';
          // Only a line that IS a definition says so; a line about the method's own letter says that; any other line the engine could not prove (a bare
          // expression, a sentence, the answer line) says only that it was not checked: "defines something" on a final answer was not true of it.
          note = SIDE_DEFINITION.test(squashed)
            ? 'This defines something the method uses, so it is not checked against the answer.'
            : AUXILIARY_CALCULUS.test(proseClean)
              ? 'This is about a quantity the method introduces, not the answer itself, so it is not checked against the answer.'
              : 'Not checked: Pri cannot tell from this line alone whether it is true.';
        } else if (assessed) {
          status = assessed.status;
          note = assessed.note;
          if (assessed.restates) restates = true;
          if (assessed.diagnosis) lineDiagnosis = assessed.diagnosis;
        } else {
          const judged = judgeExpressionLine(cleaned, meta, {
            reference: expressionReference(meta, prompt, out, { lineAbove: /^\s*=/.test(bareExpressionLine(cleaned)) }),
            promptSpans: [...String(prompt || '').matchAll(/\$([^$]+)\$/g)].map(m => { try { return plainTex(m[1]); } catch { return ''; } }).filter(t => t && !/[=<>≤≥,]/.test(t) && parseExpr(t)),
            earlier: rawLines.slice(0, i),
            operandsOf: operandOfPrompt(prompt),
            later: rawLines.slice(i + 1),
            functions: AU_READING ? functionDefinitions(prompt) : null,
            knownLetters: prompt ? new Set((`${[...String(prompt).matchAll(/\$([^$]+)\$/g)].map(m => m[1]).join(' ')} ${meta.canonical || ''} ${meta.source || ''} ${out.map(l => l.text).join(' ')}`.replace(/\\[a-zA-Z]+/g, ' ').match(/[A-Za-z]/g) || [])) : null
          });
          status = judged.status;
          if (judged.note) note = judged.note;
        }
      }
    } catch {
      status = 'note';
      note = 'Not checked: this question’s check covers the lines that lead to the answer.';
    }

    // "Find the least k for which …": the answer is the one value that meets the condition, and a value tried on the way (`k = 1`: it fails) is no
    // claim that k = 1. The derived equation would cross it for differing from the answer; it is a trial, so a note (the last line is the answer's claim).
    if (status === 'break' && meta.kind === 'equation' && i < rawLines.length - 1 && EXTREMUM_PROMPT.test(String(prompt || '').replace(/\$[^$]*\$/g, ' ').replace(/[*_]/g, '')) && /^\s*(?:∴\s*)?[A-Za-z]\s*=\s*-?\d+(?:\.\d+)?\s*$/.test(String(line))) {
      status = 'note';
      note = 'A value tried on the way to the least or greatest one is not a claim that it is the answer, so it is not marked right or wrong.';
      lineDiagnosis = null;
    }
    // `a!=b` is `a ≠ b` or `(a!) = b`: the engine reads a factorial, so a verdict on it says nothing about the inequality the student wrote.
    if ((status === 'break' || status === 'ok') && /!\s*=(?!=)/.test(String(line).replace(/!\s+=/g, ''))) {
      status = 'note';
      note = 'This can be read two ways (a!=b is a ≠ b, or a factorial equal to b), so it is not marked right or wrong. Put a space or use ≠.';
      lineDiagnosis = null;
    }
    // `e^2x` is e^(2x) or (e^2)x: a mismatch under one reading is not a mistake under the other.
    if (status === 'break' && /\^\s*\d+\s*[a-zA-Z]/.test(line) && !ambiguousReadings(line).length) {   // (e^2x itself: stepCheckAmbiguity judged it under both readings)
      status = 'note';
      note = 'This power can be read two ways (e^2x is e^(2x) or (e^2)x), so it is not marked wrong. Put the exponent in brackets.';
      lineDiagnosis = null;
    }
    // A break the check found but could not name: a topic catalogue may name
    // it (misconceptions/topics). The status, the mark and the first break
    // are already decided; only the note becomes specific.
    if (status === 'break' && (!lineDiagnosis || lineDiagnosis.code === 'counterexample')) {
      const named = diagnoseTopicLine({ line, previous: i > 0 ? rawLines[i - 1] : (meta.source ?? null), index: i, meta });
      if (named) { note = named.message; lineDiagnosis = named; }
    }
    if (status === 'break' && firstBreak === -1) firstBreak = i;
    out.push({ text: line, status, note, ...(incomplete ? { state: 'incomplete', incomplete: true } : {}), ...(restates ? { restates: true } : {}), ...(impliedStep ? { implied: true } : {}), ...(lineDiagnosis ? { diagnosis: lineDiagnosis } : {}),
      // a line proved true under the student's own definition or point says so (display only: the status is the engine's, never this)
      ...(status === 'ok' && pageSays ? { fact: { kind: 'proved', proof: 'substitution-into-derivative', says: pageSays, saysSegs: [{ t: 'text', v: pageSays }], sentence: `${pageSays}.` }, tickClass: 'substitution-into-derivative' } : {}) });
  });

  // Branches were allowed on the promise that the working keeps every root.
  // If it does not, the first branch is the line where the root was lost.
  if (branchLines.length) {
    const wanted = uniqueNumeric(meta.solutions);
    const covered = uniqueNumeric(branchLines.flatMap(b => b.covered));
    const listedInFull = out.some(l => l.status === 'ok' && l.coversAll);
    const complete = covered.length === wanted.length && wanted.every(sol => covered.some(v => numsClose(v, sol)));
    if (!listedInFull && !complete && branchLines.every(b => b.lone)) {
      // One branch written alone, with no product before it that promised
      // the rest: a true statement about the root it names, not a mistake.
      // The answer is still incomplete, and the final line is judged on that.
      for (const b of branchLines) {
        out[b.index].note = incompleteNote(meta.variable, wanted, b.covered) || out[b.index].note;
        out[b.index].state = 'incomplete'; out[b.index].incomplete = true;
      }
    } else if (!listedInFull && !complete && (firstBreak === -1 || (branchLines[0].index < firstBreak && out[firstBreak]?.diagnosis?.code !== 'branch-value-mismatch' && (branchLines[0].valued || !statesPlainValue(out[firstBreak]?.text, meta.variable))))) {
      const { index } = branchLines[0];
      const diagnosis = lostRootDiagnosis(meta.variable, covered.join(' or ') || 'this branch', wanted.length);
      out[index] = { text: out[index].text, status: 'break', note: diagnosis.message, diagnosis };
      firstBreak = firstBreak === -1 ? index : Math.min(firstBreak, index);
    }
  }

  // Exponential or logarithmic branches whose values are stated: when the
  // working states values (`x = 0`), the answer is those values. If they miss
  // a root a branch promised (`3^x = 9` never solved), the last stated value
  // carries the note that a root is still to find, as a lone branch does.
  if (firstBreak === -1 && branchLines.some(b => b.expLog) && !out.some(l => l.status === 'ok' && l.coversAll)) {
    const wanted = uniqueNumeric(meta.solutions);
    const values = branchLines.filter(b => b.value);
    const stated = uniqueNumeric(values.flatMap(b => b.covered));
    const complete = wanted.every(sol => stated.some(v => numsClose(v, sol)));
    if (values.length && !complete) {
      const last = values[values.length - 1];
      out[last.index].note = `True for ${meta.variable} = ${stated.map(shownRoot).join(' or ')}; the equation has ${wanted.length} solutions, and the other is still to find.`;
    }
  }

  // A logarithm domain was dropped and the value it let in was never rejected:
  // the working stops short of the answer. The last line that still allows it
  // is a true statement, but it is not credited as a finished solution.
  if (pendingExtraneous.length && pendingIndex >= 0 && firstBreak === -1 && out[pendingIndex]?.status === 'ok') {
    const values = pendingExtraneous.map(r => `${meta.variable} = ${shownRoot(r)}`).join(' and ');
    out[pendingIndex] = {
      ...out[pendingIndex],
      status: 'note',
      note: `True, but not finished: this still allows ${values}, which is not a solution because the original equation is undefined there. Reject it to complete the answer.`,
      diagnosis: withConfidence({ ...extraneousLineRootDiagnosis(meta.variable, pendingExtraneous.map(shownRoot).join(' and ')), fix: 'Check every value against the original equation: a logarithm needs a positive argument, so reject any value that makes one zero or negative.' })
    };
  }

  downgradeLostRoots(out, meta);
  if (firstBreak !== -1 && out[firstBreak]?.status !== 'break') firstBreak = out.findIndex(l => l.status === 'break');
  flagUnfinishedFinalLine(out, meta, candidates);
  if (firstBreak === -1) return { lines: out, firstBreak, diagnosis: null };
  for (let i = firstBreak + 1; i < out.length; i++) {
    if (out[i].status === 'break' || out[i].branch) {
      out[i].status = 'note';
      out[i].note = 'Follows from the earlier slip.';
      delete out[i].diagnosis;
    }
  }
  checkLinesAfterBreakAgainstPrevious(out, firstBreak, meta);

  let prevText = null;
  for (let i = firstBreak - 1; i >= 0; i--) {
    if (out[i].status === 'ok') { prevText = out[i].text; break; }
  }

  let diagnosis = out[firstBreak]?.diagnosis || null;
  if (!diagnosis || diagnosis.code === 'lost-solution' || diagnosis.code === 'system-line-false') {
    try {
      let specific = diagnoseStep({ prevText, brokenText: out[firstBreak].text, meta });
      // Across an exponential or logarithmic step the text-shape readings
      // ("× in place of ^", "only one side changed") describe the symbols, not
      // the mathematics, and mislead. The substitution of the answer is true.
      if (specific && TEXT_SHAPE_CODES.has(specific.code) && [prevText, out[firstBreak].text].some(t => expLogText(t, meta))) {
        specific = diagnoseStep({ prevText: null, brokenText: out[firstBreak].text, meta }) || specific;
      }
      if (specific) diagnosis = specific;
    } catch { /* remain conservative */ }
  }
  // The same topic catalogues name a first break that only reached a bare counterexample (an answer line the
  // per-line pass above never offered them). Status, mark and first break are already decided.
  if (diagnosis && diagnosis.code === 'counterexample') {
    try {
      const named = diagnoseTopicLine({ line: out[firstBreak].text, previous: prevText, index: firstBreak, meta });
      if (named) diagnosis = named;
    } catch { /* keep the counterexample */ }
  }
  if (diagnosis) {
    diagnosis = withConfidence(diagnosis);
    out[firstBreak].diagnosis = diagnosis;
    out[firstBreak].note = diagnosis.message;
  }
  return { lines: out, firstBreak, diagnosis };
}


// ── Pri Reason V3: authored multi-operation proof plans ─────────────────────
// A plan is a list of already-safe verifiers with prerequisites between them.
// A stage cannot be credited before its prerequisites: a later-stage truth
// shown before them is recognised only as a note. This preserves the V1/V2
// prove/disprove/abstain contract while allowing a real solution to move from
// differentiation into solving and substitution.
//
// Stage order (marking-10). By default every stage requires the one before it,
// which is the authored order. A plan may declare that stages are independent
// so any valid order of working is accepted:
//
//   { kind: 'plan', anyOrder: true, stages: [...] }   every stage independent
//   { kind: 'evaluation', ..., independent: true }     this stage needs nothing
//   { kind: 'equation', ..., requires: [0, 2] }        explicit prerequisites
//
// The rule: a line earns credit for a stage only when every stage that stage
// requires has already been verified in the working above it. Stages with no
// requirement between them may appear in either order (solve for x before y or
// y before x; compute the three minors of a determinant in any order). A stage
// that names a prerequisite still cannot be skipped — a substitution stage
// that requires the derivative stage is a note, never credit, until the
// derivative has been shown. Nothing here makes a wrong line right: a line
// that disproves an available stage is a break wherever it appears.

function planClause(line) {
  return String(line || '').split(/(?:=>|⇒|→)/).pop().trim();
}

function derivativeSourceLine(stage, line) {
  if (stage?.kind !== 'derivative' || !stage.source) return false;
  const raw = String(line || '').trim().replace(/[−–—]/g, '-').replace(/^∴\s*/, '');
  let candidate = raw;
  const eq = raw.indexOf('=');
  if (eq >= 0) {
    const lhs = raw.slice(0, eq).trim();
    if (!/^(?:y|f\s*\(\s*x\s*\))$/i.test(lhs)) return false;
    candidate = raw.slice(eq + 1).trim();
  }
  try {
    const a = parse(normalize(candidate));
    const b = parse(normalize(stage.source));
    return a.t !== 'equation' && b.t !== 'equation' && sameExpressionClaim(a, b);
  } catch { return false; }
}

// ── Evaluation stages under a carried slip ───────────────────────────────────
// A stage is judged as authored first. When the working above it has already
// broken on something the stage depends on — a given copied wrongly (`a = 10`),
// a stage this one is declared to build on (the last term under the sum), or
// the formula it substitutes into (`T_n = a + nd`) — the stage is judged again
// with the student's own value, or own formula, put in. A line that is right
// in that world is error carried forward: true of the slip, not of the
// question, and reported `ecf: true`. The report says what is true; the
// rubric's policy (methodMarks, `meta.ecf`) says what it pays — and a
// substitution into a wrong formula (`formula: true`) is never a method step.
function evaluationVariants(stage, ctx, { formulas = true } = {}) {
  const variants = [{ stage, ecf: false }];
  const carried = ctx?.carried || {};
  const subs = stage.substitutions && typeof stage.substitutions === 'object' ? stage.substitutions : {};
  const overrides = Object.fromEntries(Object.keys(subs).filter(k => Object.hasOwn(carried, k)).map(k => [k, carried[k]]));
  // `T_8 = …` after `n = 8` was copied for n = 9: the label the student's own n gives.
  const labels = labelsUnder(stage, overrides);
  if (Object.keys(overrides).length) {
    variants.push({ stage: { ...stage, labels, substitutions: { ...subs, ...overrides }, expected: undefined }, ecf: true });
  }
  const ecf = stage.ecf;
  if (ecf && typeof ecf.source === 'string' && Array.isArray(ecf.bind) && ecf.bind.length &&
      ecf.bind.every(k => Object.hasOwn(carried, k))) {
    const bound = Object.fromEntries(ecf.bind.map(k => [k, carried[k]]));
    variants.push({ stage: { ...stage, labels, source: ecf.source, substitutions: { ...subs, ...overrides, ...bound }, expected: undefined }, ecf: true });
  }
  // The formula the student wrote in place of one this stage substitutes into.
  if (formulas && ctx?.forms?.size) {
    const sources = stageSources(stage);
    for (const [idx, written] of ctx.forms) {
      const forms = Array.isArray(ctx.stages?.[idx]?.forms) ? ctx.stages[idx].forms : [];
      if (!forms.some(form => sources.includes(form?.expr))) continue;
      variants.push({ stage: { ...stage, labels, source: written, substitutions: { ...subs, ...overrides }, expected: undefined }, ecf: true, formula: true });
    }
  }
  return variants;
}

/** The authored expressions an evaluation stage substitutes into. */
function stageSources(stage) {
  return [stage?.source, ...(Array.isArray(stage?.sources) ? stage.sources : [])].filter(s => typeof s === 'string');
}

/**
 * A stage's labels, with those its index letter gives under `values` — the
 * student's own n, carried from a misread (`indexLabels: { letter: 'n',
 * stems: ['T_'] }` and n = 8 add `T_8`). Only a whole number of terms indexes.
 */
function labelsUnder(stage, values) {
  const base = Array.isArray(stage?.labels) ? stage.labels : [];
  const spec = stage?.indexLabels;
  if (!spec || typeof spec.letter !== 'string' || !Array.isArray(spec.stems) || !Object.hasOwn(values || {}, spec.letter)) return base;
  const index = Number(values[spec.letter]);
  if (!Number.isInteger(index) || index < 1) return base;
  return [...base, ...spec.stems.filter(stem => typeof stem === 'string' && stem).map(stem => `${stem}${index}`)];
}

/** The value an evaluation stage (as authored or as varied) stands for, or null. */
function stageValue(stage) {
  try {
    const ast = parse(normalize(String(stage.source)));
    return ast.t === 'equation' ? null : valueUnder(ast, stage.substitutions || {});
  } catch { return null; }
}

/** Does a chain show the substitution of this stage (a segment with the authored shape)? */
function substitutionShown(chain, stage) {
  if (!chain) return false;
  return stageSources(stage).some(source => {
    const shapes = substitutionShapes(source, stage.substitutions || {});
    return chain.segments.some(seg => matchesShape(seg.ast, shapes));
  });
}

/**
 * A stage whose break has an authored trap — the formula applied wrongly in a
 * recognisable way (`a + nd` for `a + (n-1)d`) — names the move when the line
 * shows that shape and reaches that value. Otherwise the verdict stands.
 */
function refineWithTraps(verdict, chain, stage, ctx) {
  if (verdict.status !== 'break' || !chain || !Array.isArray(stage.traps)) return verdict;
  for (const variant of evaluationVariants(stage, ctx, { formulas: false })) {
    for (const trap of stage.traps) {
      if (!trap || typeof trap.source !== 'string') continue;
      const trapped = { ...variant.stage, source: trap.source };
      const value = stageValue(trapped);
      if (value === null || verdict.value === undefined || !sameValue(verdict.value, value)) continue;
      if (!substitutionShown(chain, trapped)) continue;
      const diagnosis = {
        code: 'formula-misapplied',
        title: 'The formula was applied wrongly',
        message: typeof trap.why === 'string' && trap.why ? trap.why : 'The numbers were put into the formula in the wrong places.',
        fix: 'Write the formula out first, then put each given value in its own place.',
        confidence: 'high'
      };
      return { ...verdict, note: diagnosis.message, diagnosis };
    }
  }
  return verdict;
}

/**
 * A broken line that is itself a chain (`T_9 = 9 + 8 × 3 = 35`) is named by
 * the segment that first disagrees with the one before it — the arithmetic
 * that should have been done — rather than by the value the label expected.
 */
function refineWithChain(verdict, chain, ctx) {
  if (verdict.status !== 'break' || !chain || chain.segments.length < 2) return verdict;
  const ev = evaluateChain(chain, { ...(ctx?.givens || {}), ...(ctx?.carried || {}) });
  if (!ev.evaluable || ev.breakAt < 1) return verdict;
  const from = chain.segments[ev.breakAt - 1], to = chain.segments[ev.breakAt];
  const diagnosis = chainDiagnosis(from.text, from.ast, ev.values[ev.breakAt - 1], to.text, ev.values[ev.breakAt]);
  return { ...verdict, note: diagnosis.message, diagnosis };
}

function assessEvaluationStage(stage, line, ctx) {
  const raw = planClause(line);
  const chain = ctx ? readChain(raw, ctx.read) : null;
  // A line Pri could not read as one chain — a word in it (`12 and d` is not
  // 12·a·n·d), or, with no label to anchor it, a number and a letter set
  // apart (`a = 9 d = 3`) — is not judged as a substitution either.
  if (chain && chain.segments.some(seg => !seg.ast || (chain.label === null && seg.ambiguous))) {
    return { status: 'note', trusted: false, note: 'Pri could not read every part of this line, so it is not judged.' };
  }
  // The line as the assessor reads it: label first, even when the student
  // wrote it last (`9 + 8 × 3 = T_9`).
  const clause = chain?.reversed ? chain.clause : ctx ? cleanLine(raw, { letters: ctx.read.letters }) : raw;
  // A derived plan (engine/schemePlans.js) judges a chain of equals as the evaluation only when it is labelled (`y'(0) = ...`, `m = ...`): the
  // numerator `2 - 1 = 1` of an authored true page is a true line on the way, never the value of the gradient. A lone value is still judged.
  // A chain of equals is the value asked for only when it is labelled with one of the stage's labels (`y'(0) = ...`, `m = ...`); a lone value is
  // judged as before. Any other chain (`(x + 4) = 5`, `= 3`, `2 - 1 = 1`) is a true or false line of its own, left to the general line checks
  // (a note here, ticked or crossed by the arithmetic check on its own truth), never the gradient's value.
  if (stage.requireLabel === true && raw.includes('=')) {
    const key = t => String(t).toLowerCase().replace(/^(?:∴|so|hence|then|therefore)\s+/, '').replace(/\s+/g, '').replace(/\([^()]*\)$/, '').replace(/[′’‘]/g, "'");
    const first = key(raw.split('=')[0]);
    if (!(stage.labels || []).some(l => key(l) === first)) {
      return { status: 'note', trusted: false, note: 'This line is not labelled as the value asked for (m, gradient or y′(x)), so it is not checked as that value.' };
    }
  }
  let verdict = null;
  for (const variant of evaluationVariants(stage, ctx)) {
    const v = assessEvaluationLine({ text: clause, meta: variant.stage });
    if (v.status === 'ok') {
      // True of the formula the student wrote above — which is not the right
      // one. Carried forward so it is not blamed twice; never a method step.
      if (variant.formula) {
        return { ...v, ecf: true, credit: false, trusted: false,
          note: 'Follows from the formula written above, which is not the right one.' };
      }
      // The value is right. Is the substitution itself on the line? A plan
      // that asks for substitution evidence gives no stage credit to the
      // value alone (`T_9 = 33`) or to another computation that happens to
      // reach it (`T_9 = 9 × 3 + 6`) — the line is still true.
      if (stage.evidence === 'substitution' && !substitutionShown(chain, variant.stage)) {
        return { ...v, ecf: variant.ecf, credit: false, trusted: false,
          note: 'True, but the substitution into the formula is not shown on this line, so it is not the method step.' };
      }
      return { ...v, ecf: variant.ecf };
    }
    if (!verdict) verdict = v;
  }
  const chained = refineWithChain(verdict, chain, ctx);
  return chained !== verdict ? chained : refineWithTraps(verdict, chain, stage, ctx);
}

const DERIVATIVE_LABEL = /^(?:d\s*[a-z]\s*\/\s*d\s*[a-z]|dydx|d\s*\/\s*d\s*[a-z]\s*\(.*\)|[a-z]\s*['′’‘°]\s*(?:\(\s*[a-z]\s*\))?|[a-z]\s*\(\s*[a-z]\s*\)\s*['′’‘°])$/i;
function assessPlanStage(stage, line, ctx = null) {
  if (!stage || typeof stage !== 'object') {
    return { status: 'note', note: 'This proof stage is not configured safely.', trusted: false };
  }
  if (stage.kind === 'evaluation') return assessEvaluationStage(stage, line, ctx);
  if (stage.kind === 'formula') {
    return assessFormulaLine({ text: planClause(line), meta: { ...stage, givens: ctx?.givens || stage.givens || null, carried: ctx?.carried || null, aliases: ctx?.read?.aliases || stage.aliases || null } });
  }
  if (stage.kind === 'identify') {
    // Completed by the plan's reading of given values, never by this assessor.
    return { status: 'note', trusted: false, note: 'State the values the question gives (for example a = …, d = …, n = …).' };
  }
  if (stage.kind === 'point') return assessPointLine({ text: line, meta: stage });
  if (stage.kind === 'chained-inequality') return assessRelationChainLine({ text: line, meta: stage });
  if (stage.kind === 'modulus-inequality') return assessModulusInequalityLine({ text: line, meta: stage });
  if (AREA_STAGE_KINDS.has(stage.kind)) {
    return assessAreaLine({
      text: line, meta: stage,
      checkEquation: (equationMeta, clause) => stepCheckSingle(equationMeta, clause).lines?.[0]?.status === 'ok'
    });
  }
  if (derivativeSourceLine(stage, line)) {
    return { status: 'note', trusted: false, note: 'Starting function recognised: differentiate it on the next line.' };
  }
  // A derived plan (engine/schemePlans.js) judges a line as a derivative only when it says it is one: `y - 2 = -3(x - 1)` is a true line of a tangent
  // question, not a wrong derivative. An unlabelled line is a note.
  if (stage.kind === 'derivative' && stage.requireLabel === true && !DERIVATIVE_LABEL.test(String(planClause(line)).split('=')[0].replace(/\s+/g, ' ').trim())) {
    return { status: 'note', trusted: false, note: 'This line is not labelled as a derivative (dy/dx, y′ or f′(x)), so it is not checked as one.' };
  }
  // `0, 0` lists values; a derivative is one expression. Not judged, never a
  // mistake — as the evaluation stage abstains on a list (reason-v3.js).
  if (stage.kind === 'derivative' && listsValues(planClause(line))) {
    return { status: 'note', trusted: false, note: 'This line lists several values; Pri reads one value at a time, so it is not judged.' };
  }

  // For an explicit equation inside a proof plan, prefer the direct exact
  // equation proof before the legacy single-line facade. The facade may replace
  // a mathematically certified lost-solution diagnosis with a lower-confidence
  // pedagogical heuristic; the plan must retain the proof-grade diagnosis.
  if (stage.kind === 'equation') {
    const clause = planClause(line)
      .replace(/^∴\s*/, '')
      .replace(/^(so|hence|then|therefore)\s+/i, '');
    try {
      const ast = parse(normalize(clause));
      if (ast.t === 'equation' && foreignLetters(ast, stage).length) {
        return { ...assessOtherUnknownLine(ast, null), trusted: false };
      }
      if (ast.t === 'equation') {
        const exact = assessEquationLine({ ast, meta: stage });
        if (exact.status === 'ok' || exact.status === 'break') return exact;
      }
    } catch { /* fall back to the stable facade */ }
  }

  const checked = stepCheckSingle(stage, stage.kind === 'equation' ? planClause(line) : line);
  const item = checked.lines?.[0];
  if (!item) return { status: 'note', trusted: false, note: 'Pri could not verify this proof stage safely.' };
  return {
    status: item.status,
    note: item.note,
    diagnosis: item.diagnosis || checked.diagnosis || null,
    trusted: item.status === 'ok'
  };
}

/** The prerequisite stages of each stage — the authored order unless the plan says otherwise. */
export function planRequirements(meta) {
  const stages = Array.isArray(meta?.stages) ? meta.stages.filter(Boolean) : [];
  return stages.map((stage, i) => {
    if (Array.isArray(stage?.requires)) {
      return [...new Set(stage.requires.filter(r => Number.isInteger(r) && r >= 0 && r < stages.length && r !== i))];
    }
    if (stage?.independent === true || meta?.anyOrder === true) return [];
    return i === 0 ? [] : [i - 1];
  });
}

/** The letters a stage speaks of: its substitutions, forms, and bound letters. */
function stageLetters(stage) {
  const out = [];
  if (stage?.substitutions && typeof stage.substitutions === 'object') out.push(...Object.keys(stage.substitutions));
  if (Array.isArray(stage?.forms)) for (const form of stage.forms) out.push(...(form?.letters || []));
  if (Array.isArray(stage?.letters)) out.push(...stage.letters);
  if (Array.isArray(stage?.ecf?.bind)) out.push(...stage.ecf.bind);
  return out;
}

const FOLLOWS = 'Follows from the earlier slip.';

// ── Plans that read a page of chained equalities (`chain: true`) ─────────────
// With `chain: true` a plan also reads what a Class 10 page is made of:
//   · `a = 9, d = 3` — the givens copied from the question (meta.givens), each
//     right or wrong (also `a = 9 and d = 3`, `Given a = 9 d = 3`, and a
//     derived letter beside them, `l = 71`). A wrong one is the first break,
//     and its value is carried into every later judgement (error carried
//     forward).
//   · `T_n = a + (n - 1)d = 9 + 8 × 3 = 35` — a formula with its arithmetic on
//     one line: the formula is judged, and so is every number after it.
//   · `= 9 + 24` — a continuation of the line above, each segment checked
//     against what that chain stood at. The first segment that disagrees is
//     the break, named with the arithmetic that should have been done.
//   · `8 × 3 = 24` — arithmetic, or algebra in the givens, true or false on
//     its own. True earns a tick and no credit; false is a break. A line with
//     a word in it (`9 and d`) or a number and a letter set apart (`9 d`) is
//     not read as arithmetic: it is a note, never a break.
//   · `33` — a bare value states, derives nothing: a note; `9, 12, 15` lists.
// A stage's credit (`stage` on the row) goes to the line that proves it; a
// substitution stage with `evidence: 'substitution'` is proved only by a line
// that shows the numbers put into the formula. After a break, lines that are
// true of the question are still `ok`; lines true only of the student's own
// slip are `ok` with `ecf: true`; a line true of neither is a second,
// independent break; a line Pri cannot judge follows from the slip.
function stepCheckPlan(meta, workingText) {
  const rawLines = String(workingText || '').split('\n').map(line => line.trim()).filter(Boolean);
  const stages = Array.isArray(meta?.stages) ? meta.stages.filter(Boolean) : [];
  if (!stages.length) {
    return {
      lines: rawLines.map(text => ({ text, status: 'note', note: 'This proof plan has no authored stages.' })),
      firstBreak: -1, diagnosis: null, completedStages: 0, totalStages: 0
    };
  }

  const requires = planRequirements(meta);
  const chainMode = meta.chain === true;
  const givens = {};
  if (chainMode && meta.givens && typeof meta.givens === 'object') {
    for (const [name, value] of Object.entries(meta.givens)) if (Number.isFinite(Number(value))) givens[name] = Number(value);
  }
  // Letters with a value the page may use that the question does not state
  // (the last term under a sum): evaluable, never a given to copy.
  const derived = {};
  if (chainMode && meta.derived && typeof meta.derived === 'object') {
    for (const [name, value] of Object.entries(meta.derived)) if (Number.isFinite(Number(value))) derived[name] = Number(value);
  }
  const carried = {};
  // The formula a student wrote in place of a formula stage's, by stage index:
  // the substitution below it is read as true of that formula, not blamed twice.
  const forms = new Map();
  const letters = [...new Set([...Object.keys(givens), ...Object.keys(derived), ...stages.flatMap(stageLetters)])];
  const labels = new Set(stages.flatMap(stage => (stage.labels || []).map(labelKey)));
  const aliases = chainMode && meta.aliases && typeof meta.aliases === 'object' ? meta.aliases : null;
  const read = { labels, letters, aliases };
  const known = { ...givens, ...derived };
  const ctx = chainMode ? { carried, forms, stages, givens: known, read } : null;
  const envNow = () => ({ ...known, ...carried });
  const identified = new Set();
  const out = [];
  const completed = new Set();
  let active = 0;
  let firstBreak = -1;
  let diagnosis = null;
  // What the previous line's chain stood at: the student's value, the value in
  // the question's own world, and the segment that said it.
  let chain = null;

  const ready = idx => requires[idx].every(r => completed.has(r));
  const breakHere = (i, row) => {
    if (firstBreak === -1) { firstBreak = i; diagnosis = row.diagnosis || null; } else row.independent = true;
    return row;
  };
  // `authored` is what the chain is true of in the question's own world when
  // the line was judged by an evaluation stage: the stage's value, so that a
  // continuation of a slipped line is read against the slip AND the truth.
  // `src` is the last segment that computes something (not a bare number) and
  // reaches the chain's value: a slip below is measured from it.
  const settleChain = (ch, env, stageIdx = null, authored = null) => {
    const segments = ch?.segments || [];
    const last = segments[segments.length - 1];
    const value = last ? valueUnder(last.ast, env) : null;
    if (value === null) { chain = null; return; }
    const trueValue = authored !== null && authored !== undefined ? authored : valueUnder(last.ast, known);
    const computed = [...segments].reverse().find(seg => !isNumberText(seg.text) && sameValue(valueUnder(seg.ast, env), value));
    chain = { value, trueValue: trueValue === null ? value : trueValue, text: last.text, ast: last.ast, stage: stageIdx,
      src: computed ? { text: computed.text, ast: computed.ast, value } : null };
  };
  const authoredValue = idx => (stages[idx]?.kind === 'evaluation' ? stageValue(stages[idx]) : null);
  /** The evaluation stages that substitute into a formula stage's forms. */
  const substitutesInto = idx => {
    const exprs = (stages[idx]?.forms || []).map(form => form?.expr).filter(Boolean);
    return stages.map((stage, k) => k).filter(k => stages[k].kind === 'evaluation' && stageSources(stages[k]).some(src => exprs.includes(src)));
  };
  /**
   * The letters a stage's value stands for (`yields`), carried when the
   * student slips on it. A formula stage stands for what its substitution
   * yields: `l = a + (n-1)d = 20 + 17 × 3 = 72` slips the last term.
   */
  const yieldsOf = idx => {
    const stage = stages[idx];
    if (!Number.isInteger(idx) || !stage) return [];
    if (Array.isArray(stage.yields)) return stage.yields;
    if (stage.kind === 'formula') return [...new Set(substitutesInto(idx).flatMap(k => stages[k].yields || []))];
    return [];
  };
  const carryYields = (idx, value) => {
    if (!Number.isFinite(value)) return;
    for (const letter of yieldsOf(idx)) carried[letter] = value;
  };
  /** The evaluation stage (ready or done) whose value this chain reaches with the authored shape shown. */
  const stageShown = (ch, value) => {
    if (!ch || value === null) return null;
    for (let idx = 0; idx < stages.length; idx++) {
      const stage = stages[idx];
      if (stage.kind !== 'evaluation' || !(ready(idx) || completed.has(idx))) continue;
      for (const variant of evaluationVariants(stage, ctx, { formulas: false })) {
        const expected = stageValue(variant.stage);
        if (expected === null || !sameValue(value, expected)) continue;
        if (substitutionShown(ch, variant.stage)) return { idx, ecf: variant.ecf };
      }
    }
    return null;
  };
  const credit = (row, idx) => {
    row.stage = idx;
    if (!completed.has(idx)) { completed.add(idx); active = idx; }
    return row;
  };
  /** A formula stage broken by a formula the student wrote: carried forward for the stages that substitute into it. */
  const carryFormula = (idx, verdict) => {
    if (chainMode && stages[idx]?.kind === 'formula' && typeof verdict?.written === 'string' && verdict.written) forms.set(idx, verdict.written);
  };

  /** One step along a chain: the segment's value, and the last segment that computed it. */
  const step = (prev, seg, value) => ({ value, trueValue: prev.trueValue, text: seg.text, ast: seg.ast,
    src: isNumberText(seg.text) ? prev.src : { text: seg.text, ast: seg.ast, value } });

  const unread = unreadLines(rawLines);
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const skipped = unreadNote(unread[i]);
    if (skipped) { out.push({ text: line, status: 'note', note: skipped, unread: true, stage: active, ...(skipped === UNREAD.brackets ? { ambiguous: true } : {}) }); chain = null; continue; }
    if (!skipped && spacedExponent(line)) { out.push({ text: line, status: 'note', note: UNREAD.spaced, unread: true, stage: active, ambiguous: true }); chain = null; continue; }
    if (firstBreak !== -1 && !chainMode) {
      out.push({ text: line, status: 'note', note: FOLLOWS, stage: active });
      continue;
    }
    const after = firstBreak !== -1;
    const env = envNow();
    let ch = null;

    if (chainMode) {
      // ── The givens, copied from the question ──────────────────────────────
      const copied = Object.keys(givens).length ? givensLine(line, givens, { ...read, derived }) : null;
      if (copied) {
        const wrong = copied.clauses.find(c => !c.right);
        if (!wrong) {
          for (const c of copied.clauses) if (!c.derived) identified.add(c.letter);
          const idx = stages.findIndex((s, k) => s.kind === 'identify' && !completed.has(k) && ready(k) &&
            (s.letters || []).length && (s.letters || []).every(l => identified.has(l)));
          const row = { text: line, status: 'ok', given: true, note: 'The given values, as the question states them.' };
          out.push(idx >= 0 ? credit(row, idx) : row);
        } else {
          const whyMap = wrong.derived ? meta.derivedWhy : meta.givensWhy;
          const why = whyMap && typeof whyMap === 'object' ? whyMap[wrong.letter] : null;
          const diag = wrong.derived ? {
            code: 'value-slip',
            title: 'This value does not follow from the question',
            message: typeof why === 'string' && why ? why : `From the question’s values, ${wrong.letter} = ${Number(Number(derived[wrong.letter]).toPrecision(12))}, not ${wrong.text}.`,
            fix: 'Work this value out from the given values, then carry it through the working.',
            confidence: 'high'
          } : {
            code: 'given-misread',
            title: 'A given value was copied wrongly',
            message: typeof why === 'string' && why ? why : `The question gives ${wrong.letter} = ${givens[wrong.letter]}, not ${wrong.text}.`,
            fix: 'Read the values from the question again, then carry them through the working.',
            confidence: 'high'
          };
          out.push(breakHere(i, { text: line, status: 'break', given: true, note: diag.message, diagnosis: diag }));
          for (const c of copied.clauses) if (!c.right && c.value !== null) carried[c.letter] = c.value;
          // The labels the student's own values give (`T_8` after `n = 8`).
          for (const stage of stages) for (const label of labelsUnder(stage, carried)) labels.add(labelKey(label));
        }
        chain = null;
        continue;
      }

      ch = readChain(line, read);
      // ── A line Pri may have misread is judged nowhere ──────────────────────
      // Two statements run together (`… = 33 d = 3`), a number and a word set
      // apart (`= 33 an`), or a part with no value (`35/0`, `sqrt(-4)`): a
      // note — never a tick, never a mistake, never a mark.
      if (ch && ch.segments.some(seg => seg.ambiguous ||
          (seg.ast && (seg.letters || []).every(v => Object.hasOwn(env, v)) && valueUnder(seg.ast, env) === null))) {
        out.push({ text: line, status: 'note', note: 'Pri could not read every part of this line, so it is not judged.' });
        chain = null;
        continue;
      }
      // ── A continuation of the line above (`= 9 + 24`) ─────────────────────
      if (ch?.continuation) {
        if (!chain) { out.push({ text: line, status: 'note', note: 'This continues a line Pri could not read.' }); continue; }
        const ev = evaluateChain(ch, env);
        if (!ev.evaluable) { out.push({ text: line, status: 'note', note: 'Skipped: a letter on this line has no value yet.' }); chain = null; continue; }
        let prev = chain, ecf = false, broke = null;
        for (let k = 0; k < ch.segments.length; k++) {
          const seg = ch.segments[k], v = ev.values[k];
          if (sameValue(v, prev.trueValue)) { prev = step(prev, seg, v); continue; }
          if (sameValue(v, prev.value)) { ecf = true; prev = step(prev, seg, v); continue; }
          // Measured from what computed the chain's value (`9 + 24`), not from
          // a bare restatement of it (`= 33`).
          const from = prev.src && sameValue(prev.src.value, prev.value) ? prev.src : prev;
          const diag = chainDiagnosis(from.text, from.ast, prev.value, seg.text, v);
          broke = breakHere(i, { text: line, status: 'break', note: diag.message, diagnosis: diag });
          // The slipped value stands in for the stage this chain was proving.
          carryYields(chain.stage, v);
          chain = { value: v, trueValue: prev.trueValue, text: seg.text, ast: seg.ast, stage: chain.stage,
            src: isNumberText(seg.text) ? null : { text: seg.text, ast: seg.ast, value: v } };
          break;
        }
        if (broke) { out.push(broke); continue; }
        const row = { text: line, status: 'ok' };
        if (ecf) { row.ecf = true; row.note = 'Correct, carrying the earlier slip forward.'; }
        const shown = stageShown(ch, prev.value);
        if (shown) { credit(row, shown.idx); if (shown.ecf && !row.ecf) { row.ecf = true; row.note = 'Correct, carrying the earlier slip forward.'; } }
        out.push(row);
        // The chain now proves the stage this line was credited to: a slip
        // further down it stands in for that stage's value (its `yields`).
        chain = { value: prev.value, trueValue: prev.trueValue, text: prev.text, ast: prev.ast, stage: shown ? shown.idx : chain.stage, src: prev.src };
        continue;
      }
      // ── A value alone states, it derives nothing ──────────────────────────
      if (ch && ch.label === null && bareNumbers(ch)) {
        out.push({ text: line, status: 'note', note: 'A value stated, not derived. Pri checks the steps that reach it.' });
        chain = null;
        continue;
      }
    }

    // Every verdict on this line is drawn once and kept.
    const verdicts = new Map();
    const assess = idx => {
      if (!verdicts.has(idx)) verdicts.set(idx, assessPlanStage(stages[idx], line, ctx));
      return verdicts.get(idx);
    };
    const open = [];        // not yet verified, prerequisites verified
    const blocked = [];     // not yet verified, a prerequisite still missing
    for (let idx = 0; idx < stages.length; idx++) {
      if (completed.has(idx)) continue;
      (ready(idx) ? open : blocked).push(idx);
    }
    const done = [...completed].sort((a, b) => b - a);   // most recent first
    const proves = idx => assess(idx).status === 'ok' && assess(idx).credit !== false;
    const stamp = (row, verdict) => {
      if (verdict?.ecf) { row.ecf = true; row.note = row.note || 'Correct, carrying the earlier slip forward.'; }
      return row;
    };
    // What a line judged by stage `idx` is worth on the question itself: the
    // evaluation stage's value, or the value of the right formula.
    const truthOf = idx => (Number.isFinite(assess(idx).trueValue) ? assess(idx).trueValue : authoredValue(idx));

    // 1. A line that proves an available stage completes it.
    const proved = open.find(proves);
    if (proved !== undefined) {
      out.push(stamp(credit({ text: line, status: 'ok' }, proved), assess(proved)));
      if (chainMode) settleChain(ch, env, proved, truthOf(proved));
      continue;
    }
    // 1b. A true statement of a stage's value that does not show the step —
    //     or a substitution into the student's own wrong formula.
    const stated = [...open, ...done].find(idx => assess(idx).status === 'ok' && assess(idx).credit === false);
    if (stated !== undefined) {
      const verdict = assess(stated);
      out.push(stamp({ text: line, status: 'ok', note: verdict.note }, verdict));
      if (chainMode) {
        // What continues a carried line is read against the slip AND the truth.
        settleChain(ch, env, null, verdict.ecf ? truthOf(stated) : null);
        // A value reached through the student's own slip stands in for this stage.
        if (verdict.ecf) carryYields(stated, verdict.value);
      }
      continue;
    }

    // 2. Do not falsely call a correct later-stage result an error merely
    //    because its prerequisite working was omitted. It still cannot earn
    //    credit, so it receives a note.
    const later = blocked.find(idx => assess(idx).status === 'ok');
    if (later !== undefined) {
      out.push({
        text: line, status: 'note', stage: active,
        note: 'This matches a later result, but Pri has not yet verified the prerequisite stage, so it cannot receive step credit.'
      });
      if (chainMode) settleChain(ch, env);
      continue;
    }

    // 2b. (chain) A line under no stage's label: arithmetic, or algebra in the
    //     givens, judged on its own truth. `8 × 3 = 24` is true whatever the
    //     stage expected; `9 + 24 = 35` is false wherever it stands.
    //     A line Pri may have misread — a number and a letter set apart
    //     (`a = 9 d = 3`, a lost comma) — is not judged here: never a break.
    if (chainMode && ch && ch.segments.length >= 2 && (ch.label === null || !labels.has(ch.labelKey)) &&
        !ch.segments.some(seg => seg.ambiguous)) {
      const inQuestion = evaluateChain(ch, known);
      const inWorking = evaluateChain(ch, env);
      if (inQuestion.evaluable || inWorking.evaluable) {
        if (inQuestion.evaluable && inQuestion.consistent) {
          const row = { text: line, status: 'ok' };
          const shown = stageShown(ch, inQuestion.values[inQuestion.values.length - 1]);
          if (shown) stamp(credit(row, shown.idx), shown);
          out.push(row);
          settleChain(ch, env, shown ? shown.idx : null);
          continue;
        }
        if (inWorking.evaluable && inWorking.consistent) {
          const row = { text: line, status: 'ok', ecf: true, note: 'Correct, carrying the earlier slip forward.' };
          const shown = stageShown(ch, inWorking.values[inWorking.values.length - 1]);
          if (shown) credit(row, shown.idx);
          out.push(row);
          settleChain(ch, env, shown ? shown.idx : null);
          continue;
        }
        const ev = inWorking.evaluable ? inWorking : inQuestion;
        const at = ev.breakAt;
        const from = ch.segments[at - 1], to = ch.segments[at];
        const diag = chainDiagnosis(from.text, from.ast, ev.values[at - 1], to.text, ev.values[at]);
        out.push(breakHere(i, { text: line, status: 'break', note: diag.message, diagnosis: diag }));
        chain = { value: ev.values[ev.values.length - 1], trueValue: ev.values[0], text: to.text, ast: to.ast, stage: null };
        continue;
      }
    }

    // 3. A line that disproves an available stage is the break.
    const broken = open.find(idx => assess(idx).status === 'break');
    if (broken !== undefined) {
      const verdict = assess(broken);
      active = broken;
      const row = breakHere(i, { text: line, status: 'break', stage: broken, note: verdict.note, ...(verdict.diagnosis ? { diagnosis: verdict.diagnosis } : {}) });
      out.push(row);
      if (chainMode) {
        carryFormula(broken, verdict);
        settleChain(ch, env, broken, truthOf(broken));
        // The value the student reached stands in for this stage from here on.
        if (chain) carryYields(broken, verdict.value);
      }
      continue;
    }

    // 4. Another equivalent form within a stage already verified (for
    //    example the source equation and then x = 2) keeps that stage's credit.
    const again = done.find(proves);
    if (again !== undefined) {
      out.push(stamp({ text: line, status: 'ok', stage: again }, assess(again)));
      if (chainMode) settleChain(ch, env, again, truthOf(again));
      continue;
    }

    // 5. Equation solvers have strong exact solution-set diagnostics. A wrong
    //    root written after the equation stage was verified is a real break,
    //    not an unsupported next operation. (With chains: so is a wrong value
    //    under the label of an evaluation stage already shown, and a wrong
    //    formula under the label of a formula stage already shown.)
    const wrongRoot = done.find(idx => (stages[idx].kind === 'equation' || (chainMode && (stages[idx].kind === 'evaluation' || stages[idx].kind === 'formula'))) && assess(idx).status === 'break');
    if (wrongRoot !== undefined) {
      const verdict = assess(wrongRoot);
      out.push(breakHere(i, { text: line, status: 'break', stage: wrongRoot, note: verdict.note, ...(verdict.diagnosis ? { diagnosis: verdict.diagnosis } : {}) }));
      if (chainMode) {
        carryFormula(wrongRoot, verdict);
        settleChain(ch, env, wrongRoot, truthOf(wrongRoot));
        if (chain) carryYields(wrongRoot, verdict.value);
      }
      continue;
    }

    // 6. Abstain, saying why the nearest stage could not use the line.
    if (after) {
      out.push({ text: line, status: 'note', note: FOLLOWS, stage: active });
      if (chainMode) chain = null;
      continue;
    }
    const unreadable = chainMode && (!ch || ch.segments.some(seg => !seg.ast));
    // `9, 12, 15, …, 33`: the terms listed — several values, not one number.
    const listed = chainMode && !ch && listsValues(cleanLine(line, { letters }));
    // `T_1 = 9` on a question about T_9: a true line, perhaps, but not a step
    // of this method — and not a formula written under the wrong label.
    const foreign = chainMode && ch && ch.label !== null && !labels.has(ch.labelKey);
    const reason = listed ? 'This line lists several values; Pri reads one value at a time, so it is not judged.'
      : unreadable ? 'Pri could not read this line as mathematics, so it is not judged.'
        : foreign ? 'Pri judges the steps this question’s method needs; this line is not one of them, so it is not judged.'
          : [...open, ...done].map(idx => assess(idx).note).find(Boolean);
    out.push({
      text: line, status: 'note', stage: active,
      note: reason || 'Pri could not prove which authored operation this line belongs to.'
    });
    if (chainMode) chain = null;
  }

  if (diagnosis) {
    diagnosis = withConfidence(diagnosis);
    out[firstBreak].diagnosis = diagnosis;
  }
  return {
    lines: out,
    firstBreak,
    diagnosis,
    completedStages: completed.size,
    totalStages: stages.length
  };
}

/**
 * Check working line by line. `options.prompt` is the question as the student
 * saw it: with it, a line about a second unknown is checked against the
 * equations the question gives; without it, such a line is a note.
 */
export function stepCheck(meta, workingText, options = null) {
  return withEvaluationBudget(EVALUATION_BUDGET, () => nameChangedTerm(withCandidates(meta, workingText, options, text => stepCheckWithinBudget(meta, text, options))));
}

// ── A definition, a label or a margin number is not a claim (owner, 20 November 2026) ────────────────────────────
// FEEDBACK LAYER ONLY. `stepCheck` above is what every mark, correctness decision, method mark and board tick reads, and it
// is unchanged. This is applied to the report that is DISPLAYED, after all marks are computed (markerOps.stepEvidence).
// Live: on `Find ∫20x^4 dx` the line `y = 2x(4 - x)` (the student's own name for the curve) was crossed by the
// antiderivative check, and a margin number `16/3` on its own line was crossed. Owner's rule: a definition or side
// formula is never crossed; a bare number is not a claim. A topic checker's CROSS on such a line is therefore a note,
// and the page is judged again as if that line were not there, so the line does not become the one the next is compared
// with. Only a line the checker CROSSED is touched, so a page with no such line is exactly the report it always was.
//   A  `name = expr`, `name(v) = expr`, `name' = expr`, or a word label (`Area = expr`), where the name is not one the
//      question uses (a letter in the prompt's maths, or the meta's own unknown or function name). `x = 5` for an
//      equation in x, and `y = 3x^2` as the answer to "differentiate y = x^3", stay judged.
//   B  a bare number, fraction or surd with no relation sign and no leading `=`.
//   C  plain arithmetic on numbers with NO relation sign at all (`196 + 64 / 260`, a margin sum the reader merged into one line):
//      digits, operators, brackets and spaces only. It states nothing, so it is treated like a bare number.
const A_NOTE = 'Not checked: this line defines or labels something; Pri did not check it against this question.';
const B_NOTE = 'Not checked: a number on its own is not a claim; Pri did not check it against this question.';
const C_NOTE = 'Not checked: a sum on its own is not a claim; Pri did not check it against this question.';
const SIDE_SUM = /^[\d\s.+*\/×÷^()-]+$/;
const BARE_NUMBER = /^-?(?:\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?|\d*\s*√\s*\d+)$/;
const NOT_LABELS = /^(?:ans|answer|solution|sol|result|final|value|so|hence|therefore)$/i;
function namesOfQuestion(meta, prompt) {
  const names = new Set();
  // every letter the check itself uses: its keys (givens), its labels, its expressions
  const walk = (o, depth) => {
    if (o === null || depth > 6) return;
    if (typeof o === 'string') { for (const m of o.replace(/\\[A-Za-z]+/g, ' ').matchAll(/(?<![A-Za-z])([A-Za-z])(?![A-Za-z])/g)) names.add(m[1]); return; }
    if (typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) { if (/^[A-Za-z]$/.test(k)) names.add(k); walk(v, depth + 1); }
  };
  walk(meta, 0);
  for (const span of String(prompt).matchAll(/\$+([^$]+)\$+/g)) {
    const t = span[1].replace(/\\[A-Za-z]+/g, ' ');
    for (const m of t.matchAll(/(?<![A-Za-z])([A-Za-z])(?![A-Za-z])/g)) names.add(m[1]);
  }
  return names;
}
function notAClaim(text, names, words) {
  const t = String(text).trim().replace(/[−–—]/g, '-').replace(/\s*\.\s*$/, '');
  if (BARE_NUMBER.test(t)) return B_NOTE;
  // C: no relation sign of any kind, numbers and arithmetic signs only, at least one digit and one operator.
  if (!/[=<>≤≥≈⇒]/.test(t) && SIDE_SUM.test(t) && /\d/.test(t) && /[+*\/×÷^-]/.test(t.replace(/^-/, ''))) return C_NOTE;
  // …and a bare number however it is written: ((sqrt(2))/2), (1/2), 3π/4. No relation sign, no letter but a constant, and it comes to one value.
  if (!/[=<>≤≥≈⇒]/.test(t) && t.length <= 60 && /[\d√]|sqrt|pi|π/i.test(t)) {
    try { const a = parse(normalize(t)); if (a.t !== 'equation' && ![...variablesOf(a)].some(v => v !== 'e') && Number.isFinite(evaluate(a, {}))) return B_NOTE; } catch { /* not a number */ }
  }
  const m = /^([A-Za-z][A-Za-z ]{0,24}?)(?:\(\s*[a-z]\s*\))?('{0,2})\s*=\s*([^=]+)$/.exec(t);
  if (!m || !m[3].trim()) return null;
  const head = m[1].trim();
  if (head.length === 1) return names ? (names.has(head) ? null : A_NOTE) : null;
  // a word label (`Area = …`) is the student's own unless the question or its check uses that word (`max = 17`, `period = …`)
  return /^[A-Za-z]+$/.test(head) && !NOT_LABELS.test(head) && head.length >= 3 && !(words && words.test(head)) ? A_NOTE : null;
}
/** The displayed report: the topic report with its crossed definitions, labels and bare numbers as notes. One evaluation budget. */
export function claimFreeReport(meta, workingText, options, report) {
  try {
    return withEvaluationBudget(EVALUATION_BUDGET, () => notClaims(meta, workingText, options, report, text => nameChangedTerm(withCandidates(meta, text, options, t => stepCheckWithinBudget(meta, t, options)))));
  } catch { return report; }
}
function notClaims(meta, workingText, options, report, run) {
  if (!report || !Array.isArray(report.lines) || report.lines.every(l => l?.status !== 'break')) return report;
  const original = String(workingText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const same = (rep, texts) => rep && Array.isArray(rep.lines) && rep.lines.length === texts.length && rep.lines.every((l, i) => String(l?.text ?? '').trim() === texts[i]);
  if (!same(report, original)) return report;
  const names = typeof options?.prompt === 'string' ? namesOfQuestion(meta, options.prompt) : null;
  // the words the question and its check use: a label in one of them is the question's, whatever the kind
  const vocabulary = new Set(`${typeof options?.prompt === 'string' ? options.prompt : ''} ${JSON.stringify(meta || {})}`.toLowerCase().match(/[a-z]{3,}/g) || []);
  const usedWords = { test: w => vocabulary.has(String(w).toLowerCase()) || ['value-chain', 'vector-chain', 'plan'].includes(meta?.kind) };
  const removed = new Map();   // original index → note
  let current = report, keep = original.map((_, i) => i);
  for (let round = 0; round < original.length; round++) {
    const at = current.lines.findIndex(l => l?.status === 'break');
    if (at < 0) break;
    const why = notAClaim(current.lines[at].text, names, usedWords);
    if (!why) break;
    removed.set(keep[at], why);
    keep = keep.filter((_, k) => k !== at);
    const next = run(keep.map(i => original[i]).join('\n'));
    if (!same(next, keep.map(i => original[i]))) return report;
    current = next;
  }
  if (!removed.size) return report;
  const lines = original.map((text, i) => ({ text, status: 'note', note: removed.get(i), unverified: true, ...(current.source === 'value-chain' ? { state: 'unverified' } : {}) }));
  keep.forEach((orig, k) => { lines[orig] = current.lines[k]; });
  const firstBreak = lines.findIndex(l => l.status === 'break');
  const out = { ...current, lines, firstBreak };
  if (current.summary && typeof current.summary === 'object') {
    const remap = arr => (Array.isArray(arr) ? arr.map(n => (Number.isInteger(n) ? keep[n - 1] + 1 : n)) : arr);
    const sm = { ...current.summary };
    for (const k of ['given', 'verified', 'arithmetic', 'conditions', 'wrong', 'unverified', 'unread']) if (k in sm) sm[k] = remap(sm[k]);
    if ('total' in sm) sm.total = lines.length;
    if (Array.isArray(sm.unverified)) { sm.unverified = [...sm.unverified, ...removed.keys()].map(n => (removed.has(n) ? n + 1 : n)).sort((a, b) => a - b); sm.unverified = [...new Set(sm.unverified)]; }
    out.summary = sm;
  }
  return out;
}

// ── A candidate root is not a wrong line (Prithagoras, 25 November 2026) ──────────────────────────────────────────
// Live: on `Solve √(x+5) = x − 1` the page `x² − 3x − 4 = 0`, `x = −1`, `x = 4` had its second line crossed ("this line reads
// 4 = −1, which is false"). Squaring both sides is not reversible: x = −1 is a root of the line above and not of the original,
// the candidate the student must write down and then reject. A line stating such a value is TRUE of the derived equation, so it
// is never crossed; it is a note that the value is only a candidate (checked in the original it may fail), and the line that
// rejects it (`reject x = −1`, `x = −1 does not satisfy`, `x ≠ −1`) is ticked. A value that is a root of nothing on the page is
// still crossed, and a rejection of a value that is no candidate is never ticked. The final answer is decided by the answer check
// alone (giving both roots as the answer is still wrong): this pass only reads the lines. Only when `options.candidates` is set
// (the Prithagoras marker); every other caller reads the page exactly as before.
const CANDIDATE_NOTE = (text, several) => `${several ? 'A value on this line' : text} solves the line above without solving the original equation: squaring, clearing a fraction or taking a logarithm can add a value the original does not have. It is only a candidate: put it in the original equation, and reject it if it fails.`;
// A rejection is read only in a CLOSED list of plain forms. Any negation or contrast word left in the line (`is not rejected`, `does not fail`,
// `but it works`, `valid`) makes it a note: a line that may say the opposite is never ticked.
const REJECT_PHRASES = /does\s*n[o'’]t\s+satisfy|do\s*n[o'’]t\s+satisfy|not\s+a\s+(?:valid\s+)?(?:solution|root)|not\s+valid/gi;
const REJECT_WORDS = /\b(?:rejected?|rejecting|extraneous|invalid|fails?)\b/i;
const REJECT_BLOCK = /\b(?:not|no|never|neither|nor|but|however|although|though|yet|still|works?|valid|correct|true|right|satisf\w*|solutions?|roots?|actually|unless|if)\b|n[’']t/i;
const REJECT_WORDS_ALL = /\b(?:rejected?|rejecting|extraneous|invalid|fails?)\b/gi;
const REJECT_FILLER = new Set(['so', 'hence', 'therefore', 'thus', 'is', 'it', 'this', 'that', 'value', 'the', 'a', 'an', 'as', 'since', 'because', 'in', 'on', 'original', 'equation', 'when', 'substituted', 'checked', 'checking', 'check', 'by', 'substitution', 'x', 'y', 't', 'we']);
function plainRejection(tail) {
  const t = String(tail).toLowerCase();
  const phrases = t.match(REJECT_PHRASES);
  const rest = t.replace(REJECT_PHRASES, ' ');
  if (!phrases && !REJECT_WORDS.test(rest)) return false;
  if (REJECT_BLOCK.test(rest)) return false;
  // Closed form: once the rejection itself is taken out, only plain filler may remain. A question mark, or any other word ("or is it",
  // "and accepted", "maybe"), means the line may be hedging or saying the opposite, so it is a note.
  if (/[?]/.test(rest)) return false;
  const left = rest.replace(REJECT_WORDS_ALL, ' ').match(/[a-z]+/g) ?? [];
  return left.every(w => REJECT_FILLER.has(w));
}
function candidateValue(text) {
  const t = String(text).trim();
  // the brackets are taken off only as a pair that wraps the whole value: `(-3)` is -3, and `(-3+√17)/4` keeps its brackets
  const wrapped = /^[(\[](.*)[)\]]$/.exec(t);
  let depth = 0, wraps = !!wrapped;
  if (wrapped) for (let k = 0; k < t.length - 1; k++) { if ('(['.includes(t[k])) depth++; else if (')]'.includes(t[k])) depth--; if (depth === 0) { wraps = false; break; } }
  const forms = [wraps ? wrapped[1].trim() : t.replace(/^[(\[]|[)\]]$/g, '').trim()];
  if (!wraps) forms.unshift(t);
  for (const f of forms) { try { const v = parseNumericInput(f).value; if (Number.isFinite(v)) return v; } catch { /* next form */ } }
  return null;
}
/** The values a line names as roots of the variable: `x = r`, `x = r1 or x = r2`, `x = r1, r2`; null when it is not only that. */
function namedRoots(line, meta) {
  const src = String(line || '').trim().replace(/[−–—]/g, '-').replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, '').replace(/[.;]$/, '');
  if (!src || /[<>≤≥≠]|!=/.test(src)) return null;
  const variable = String(meta.variable).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lead = new RegExp(`^${variable}\\s*=\\s*`, 'i');
  if (!lead.test(src)) return null;
  const parts = src.split(/\bor\b|\band\b|,|;/i).map(t => t.trim()).filter(Boolean);
  const values = [];
  for (const part of parts) {
    let body = part.replace(lead, '').trim();
    const both = body.startsWith('±');   // `x = ±3` names 3 and -3
    if (both) body = body.slice(1).trim();
    else if (body.includes('±')) {
      // `x = (-3 ± √17)/4` names two values, one for each sign: both are read, and the line is only ever read when every one of them is
      if ((body.match(/±/g) || []).length !== 1 || /[a-z]{2,}|=/i.test(body.replace(/sqrt|pi|π|e/gi, ''))) return null;
      const two = [body.replace('±', '+'), body.replace('±', '-')].map(b => { try { const v = parseNumericInput(b.trim()).value; return Number.isFinite(v) ? v : null; } catch { return null; } });
      if (two.some(v => v === null)) return null;
      values.push(...two);
      continue;
    }
    if (!body || /[a-z]{2,}|=/i.test(body.replace(/sqrt|pi|π|e/gi, ''))) return null;
    const v = candidateValue(body);
    if (v === null) return null;
    values.push(v);
    if (both) values.push(-v);
  }
  return values.length ? { values, parts: parts.length } : null;
}
/** The unknown stands in an exponent or an exponential/logarithmic function: both sides can underflow to nothing far out on the number line. */
function growsOrDecays(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.t === 'bin' && node.op === '^' && variablesOf(node.r).size > 0) return true;
  if (node.t === 'call' && /^(?:exp|ln|log)/i.test(String(node.fn ?? node.name ?? ''))) return true;
  return ['l', 'r', 'v', 'arg'].some(k => growsOrDecays(node[k])) || (Array.isArray(node.args) && node.args.some(growsOrDecays));
}
/**
 * Do the two sides of a line agree at r? A RELATIVE test with no absolute floor: at a large negative x both sides of `5^(2x-1) = 5^(3x-6)`
 * are about 0 and an absolute tolerance calls every such x a root. Two exact zeros agree; a side that is zero beside float noise agrees only
 * where no side grows or decays with the unknown.
 */
function holdsAtRoot(ast, variable, r) {
  try {
    const L = evaluate(ast.l, { [variable]: r }), R = evaluate(ast.r, { [variable]: r });
    if (!Number.isFinite(L) || !Number.isFinite(R)) return false;
    const m = Math.max(Math.abs(L), Math.abs(R));
    if (m === 0) return !growsOrDecays(ast.l) && !growsOrDecays(ast.r);
    if (Math.abs(L - R) <= 1e-9 * m) return !(m < 1e-300);
    if (Math.abs(L - R) <= 1e-6 * m && m >= 1e-3) return true;
    if (m < 1e-12 && (L === 0 || R === 0) && !growsOrDecays(ast.l) && !growsOrDecays(ast.r)) return true;
    return false;
  } catch { return false; }
}
/** Is r a root of an earlier, uncrossed line of the page that also holds at every solution of the question (a line derived from it)? */
const PROBES = [0.37, 1.3, 2.9, 5.1, 3.3, 7.7, -0.6, -2.3];
function proportional(f, g) {
  let ratio = null, n = 0;
  for (const p of PROBES) {
    let a, b; try { a = f(p); b = g(p); } catch { continue; }
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) < 1e-9) continue;
    const q = a / b;
    if (ratio === null) ratio = q; else if (Math.abs(q - ratio) > 1e-6 * Math.max(1, Math.abs(ratio))) return false;
    n++;
  }
  return n >= 3 && Math.abs(ratio) > 1e-12;
}
/** Is this equation line the authored derived equation (a multiple of it), or the question's own equation squared (or the question's, multiplied through)? */
function reachedByDerivedStep(meta, ast, ctx) {
  if (!ctx) return false;
  const v = meta.variable;
  const diff = a => x => evaluate(a.l, { [v]: x }) - evaluate(a.r, { [v]: x });
  const f = diff(ast);
  try {
    for (const text of Array.isArray(ctx.authored) ? ctx.authored.slice(0, 30) : []) {
      let a; try { a = parse(normalize(text)); } catch { continue; }
      if (a && a.t === 'equation' && proportional(f, diff(a))) return true;
    }
    for (const claim of questionClaims(meta, ctx.prompt || '')) {
      if (claim.kind !== 'equation') continue;
      const A = claim.ast.l, B = claim.ast.r;
      if (proportional(f, x => evaluate(A, { [v]: x }) ** 2 - evaluate(B, { [v]: x }) ** 2)) return true;
    }
  } catch { /* not derived */ }
  return false;
}
function derivedRootSupport(meta, rows, before, r, ctx = null) {
  const wanted = uniqueNumeric(meta.solutions);
  for (let k = 0; k < before; k++) {
    const row = rows[k];
    if (!row || row.status === 'break' || row.candidate === true) continue;
    let ast;
    try { ast = parse(normalize(String(row.text).replace(/^∴\s*/, '').replace(/^(so|hence|then|therefore)\s+/i, ''))); } catch { continue; }
    if (!ast || ast.t !== 'equation' || ![...variablesOf(ast)].includes(meta.variable)) continue;
    if (!wanted.every(w => holdsAtRoot(ast, meta.variable, w))) continue;
    // a line the page could not judge is no evidence of a non-reversible step: it must be ticked, or be the authored derived equation or the question squared
    if (row.status !== 'ok' && !reachedByDerivedStep(meta, ast, ctx)) continue;
    // an identity (`3x³ + … = 3(x+6)²(x−6)`, true for every value) has every number as a root and supports none
    try { if (exprEquivalent(ast.l, ast.r) === true) continue; } catch { /* not decided: the probes below */ }
    if ([0.37, -1.3, 2.9, 5.1, -4.7].filter(p => holdsAtRoot(ast, meta.variable, p)).length >= 3) continue;
    if (holdsAtRoot(ast, meta.variable, r)) return true;
  }
  return false;
}
const isSolution = (meta, r) => uniqueNumeric(meta.solutions).some(w => numsClose(r, w, Math.max(1e-7, Number(meta.tol) > 0 ? Number(meta.tol) : 0)));
/** The candidate this crossed line is, or null: every value it names is a solution or a root of a derived line above, and one is not a solution. */
function candidateLine(meta, rows, at, ctx = null) {
  const named = namedRoots(rows[at].text, meta);
  if (!named) return null;
  let candidate = false;
  for (const r of named.values) {
    if (isSolution(meta, r)) continue;
    if (!derivedRootSupport(meta, rows, at, r, ctx)) return null;
    candidate = true;
  }
  return candidate ? named : null;
}
/** The value a line REJECTS (`reject x = -1`, `x = -1 does not satisfy`, `x ≠ -1` directly after the candidate, `-1 is extraneous`), or null. */
function rejectedValue(line, meta, previous = null) {
  const src = String(line || '').trim().replace(/[−–—]/g, '-').replace(/^∴\s*/, '').replace(/^(so|hence)\s+/i, '').replace(/[.;]$/, '').trim();
  if (!src || src.length > 90) return null;
  const variable = String(meta.variable).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const num = '(-?\\s*[0-9][0-9./]*|-?\\s*\\(\\s*-?[0-9./]+\\s*\\)|-?\\s*\\(\\s*-?[0-9]+\\s*/\\s*[0-9]+\\s*\\))';
  let m;
  if ((m = new RegExp(`^${variable}\\s*(?:≠|\\\\ne)\\s*${num}$`, 'i').exec(src))) {
    // the symbol alone is read only directly after a line that names the same value as a candidate
    const v = candidateValue(m[1].replace(/\s+/g, ''));
    const before = previous ? namedRoots(previous.text, meta) : null;
    return v !== null && before && before.values.some(x => numsClose(x, v, 1e-9)) ? v : null;
  }
  if ((m = new RegExp(`^reject(?:ing)?\\s+(?:${variable}\\s*=\\s*)?${num}$`, 'i').exec(src))) return candidateValue(m[1].replace(/\s+/g, ''));
  if ((m = new RegExp(`^(?:${variable}\\s*=\\s*)?${num}\\s*(?:\\(|,|:|-)?\\s*(?:is\\s+|are\\s+)?([a-z'’ ]+)\\)?$`, 'i').exec(src)) && plainRejection(m[2])) return candidateValue(m[1].replace(/\s+/g, ''));
  return null;
}
/**
 * The DISPLAYED report with the lines that reject a candidate ticked (`reject x = -1`, `x = -1 does not satisfy`, `x ≠ -1`): a true line, and
 * feedback only: it is added to the page after every mark is computed, so no mark or step of a scheme reads it. A rejection of a value that is a
 * solution, or that no line above has as a root, is left exactly as it was.
 */
export function tickRejections(meta, report, ctx = null) {
  try {
    if (meta?.kind !== 'equation' || !Array.isArray(meta.solutions) || !meta.solutions.length || !report || !Array.isArray(report.lines)) return report;
    let changed = false;
    const rows = report.lines.map((row, i) => {
      if (!row || row.status === 'break' || row.status === 'ok') return row;
      // a question with no unknown named by its step check: the letter the rejecting line names
      const named = meta.variable ? meta : (() => { const m = /^(?:so\s+|hence\s+)?(?:reject(?:ing)?\s+|discard\s+|not\s+)?([a-z])\s*(?:=|≠)/i.exec(String(row.text || '').trim()); return m ? { ...meta, variable: m[1] } : null; })();
      if (!named) return row;
      const r = rejectedValue(row.text, named, report.lines[i - 1] || null);
      if (r === null || isSolution(named, r) || !derivedRootSupport(named, report.lines, i, r, ctx)) return row;
      changed = true;
      const { unverified: _u, unread: _r, incomplete: _i, ...rest } = row;
      return { ...rest, status: 'ok', state: 'verified', note: `Correct: ${named.variable} = ${fmtRootText(r)} solves the line above but not the original equation, so it is rejected.`, rejection: true };
    });
    return changed ? { ...report, lines: rows } : report;
  } catch { return report; }
}
function withCandidates(meta, workingText, options, run) {
  const report = run(workingText);
  if (!options || options.candidates !== true || meta?.kind !== 'equation' || !meta.variable || !Array.isArray(meta.solutions) || !meta.solutions.length) return report;
  if (!report || !Array.isArray(report.lines) || !report.lines.length) return report;
  try {
    const original = String(workingText || '').split('\n').map(l => l.trim()).filter(Boolean);
    const same = (rep, texts) => rep && Array.isArray(rep.lines) && rep.lines.length === texts.length && rep.lines.every((l, i) => String(l?.text ?? '').trim() === texts[i]);
    if (!same(report, original)) return report;
    const removed = new Map();   // original index → { text }
    let keep = original.map((_, i) => i), current = report;
    for (let round = 0; round < 6; round++) {
      const at = current.lines.findIndex(l => l?.status === 'break');
      if (at < 0) break;
      const named = candidateLine(meta, current.lines, at, { authored: options.authored, prompt: options.prompt });
      if (!named) break;
      removed.set(keep[at], named);
      keep = keep.filter((_, k) => k !== at);
      const next = run(keep.map(i => original[i]).join('\n'));
      if (!same(next, keep.map(i => original[i]))) return report;
      current = next;
    }
    if (!removed.size) return report;
    const rows = original.map((text, i) => {
      if (removed.has(i)) {
        const named = removed.get(i);
        return { text, status: 'note', note: CANDIDATE_NOTE(text.replace(/^∴\s*/, ''), named.parts > 1), state: 'unverified', unverified: true, candidate: true };
      }
      return current.lines[keep.indexOf(i)];
    });
    const firstBreak = rows.findIndex(l => l?.status === 'break');
    const out = { ...current, lines: rows, firstBreak };
    if (current.summary && typeof current.summary === 'object') {
      const remap = arr => (Array.isArray(arr) ? arr.map(n => (Number.isInteger(n) && keep[n - 1] !== undefined ? keep[n - 1] + 1 : n)) : arr);
      const sm = { ...current.summary };
      for (const k of ['given', 'verified', 'arithmetic', 'conditions', 'wrong', 'unverified', 'unread']) if (k in sm) sm[k] = remap(sm[k]);
      if ('total' in sm) sm.total = rows.length;
      if (Array.isArray(sm.unverified)) sm.unverified = [...new Set([...sm.unverified, ...[...removed.keys()].map(n => n + 1)])].sort((a, b) => a - b);
      out.summary = sm;
    }
    return out;
  } catch { return report; }
}
const fmtRootText = r => (Number.isInteger(r) ? String(r) : String(Number(r.toPrecision(10))));

/**
 * A break the diagnoser could not name gets the one term that changed since
 * the line above, when exactly one did (audit #10). Feedback only: the
 * status and the first break are unchanged.
 */
function nameChangedTerm(report) {
  if (!report || !Array.isArray(report.lines)) return report;
  let changed = false;
  const lines = report.lines.map((l, i) => {
    // Unnamed, or named only as "one side was changed": say which term.
    const vague = !l?.diagnosis || (l.diagnosis.code === 'one-side-only' && /was changed, but/.test(String(l.note || '')));
    if (l?.status !== 'break' || !vague || i === 0 || report.lines[i - 1]?.status !== 'ok') return l;
    let sentence = null;
    try { sentence = changedTerm(report.lines[i - 1].text, l.text); } catch { sentence = null; }
    if (!sentence) return l;
    changed = true;
    return { ...l, note: l.note ? `${sentence} ${l.note}` : sentence, changedTerm: true };
  });
  return changed ? { ...report, lines } : report;
}
/**
 * An equation's authored solutions as numbers. A solution authored as an exact
 * constant (`"ln(7)/2"`, `"e^2"`) is read as its value; one that is not a
 * constant is left as it was, and is ignored as before.
 */
function numericSolutions(meta) {
  if (meta?.kind !== 'equation' || !Array.isArray(meta.solutions) || !meta.solutions.some(s => typeof s === 'string')) return meta;
  const solutions = meta.solutions.map(s => {
    if (typeof s !== 'string' || Number.isFinite(Number(s))) return s;
    // One value per entry: a list, a ± or a word is not read here.
    if (/[,;±]|\b(or|and)\b|\d\s+[\d.]/i.test(s)) return s;
    try {
      const ast = parse(normalize(s));
      if (ast.t === 'equation' || [...variablesOf(ast)].some(name => name !== 'e')) return s;
      const value = evaluate(ast, {});
      return Number.isFinite(value) ? value : s;
    } catch { return s; }
  });
  return { ...meta, solutions };
}

function stepCheckWithinBudget(meta, workingText, options = null) {
  const before = AU_READING;
  AU_READING = options?.candidates === true;
  try { return stepCheckAmbiguity(meta, workingText, options); } finally { AU_READING = before; }
}
/**
 * FUNCTION_ARGUMENT_RULE 7 for working. A line with `e^2x`, `sqrt2x` or `log2x` is judged as written and again with each such line rewritten as the
 * conventional reading (e^(2x), sqrt(2x), log(2x)):
 *   the same verdict under both ......... that verdict stands (ticked, crossed, or a note);
 *   true as the conventional reading, not as written ... ticked exactly as the bracketed line would be, and its comment says how it was read;
 *   anything else (true as written only, or the readings otherwise disagree) ... held: a note that asks for brackets, which no path ticks or crosses.
 * The page is then judged once more with those changes, so what follows is built on the right lines. An explicit sign (e^2*x) is not ambiguous.
 */
function stepCheckAmbiguity(meta, workingText, options) {
  if (HELD_AMBIGUOUS !== null) return stepCheckRead(meta, workingText, options);
  const lines = String(workingText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const reads = lines.map(l => (l.length > WORKING_LIMITS.lineChars ? [] : ambiguousReadings(l)));
  const at = reads.map((r, i) => (r.length ? i : -1)).filter(i => i >= 0);
  const run = (text, held) => { HELD_AMBIGUOUS = held; try { return stepCheckRead(meta, text, options); } finally { HELD_AMBIGUOUS = null; } };
  if (!at.length || at.length > 12) return run(workingText, new Set());
  const literal = run(workingText, new Set());
  const conventional = run(lines.map((l, i) => (reads[i].length ? reads[i][0] : l)).join('\n'), new Set());
  const read = new Set(), held = new Set();
  for (const i of at) {
    const a = literal.lines?.[i]?.status, c = conventional.lines?.[i]?.status;
    if (a === c) continue;
    if (c === 'ok') read.add(i); else held.add(i);
  }
  if (!read.size && !held.size) return literal;
  const text = lines.map((l, i) => (read.has(i) ? reads[i][0] : l)).join('\n');
  const report = run(text, held);
  if (!read.size || !Array.isArray(report.lines)) return report;
  const out = report.lines.map((l, i) => {
    if (!read.has(i) || !l) return l;
    const f = ambiguousForms(lines[i])[0];
    const why = f ? en['mark.readAsBrackets'].replace('{reading}', f.reading).replace('{literal}', f.literal) : '';
    return { ...l, text: lines[i], read: 'conventional', note: [l.note, why].filter(Boolean).join(' ') };
  });
  return { ...report, lines: out };
}
function stepCheckRead(meta, workingText, options) {
  meta = numericSolutions(meta);
  if (meta?.kind === 'plan') return stepCheckPlan(meta, workingText);
  // A function and one number asked of it (valueChain.js): its own verdicts, no equation to solve.
  if (meta?.kind === 'value-chain') return stepCheckValueChain(meta, workingText, options);
  // Column-vector working (vectorChain.js): the same kind of report, judged from the vectors the question gives.
  if (meta?.kind === 'vector-chain') return stepCheckVectorChain(meta, workingText);
  const prompt = typeof options?.prompt === 'string' ? options.prompt : '';
  let calculus = null;
  try { calculus = calculusContext(meta, prompt); } catch { calculus = null; }
  return stepCheckSingle(meta, workingText, pinnedSystem(meta, prompt), { loneBranches: true, calculus, named: true, prompt, candidates: options?.candidates === true });
}

// ── Method marks (marking-11) ────────────────────────────────────────────────
// One rule for Practice and for exams: a mark for each verified line that
// moves the solution on, capped one below the question's marks (the final mark
// is for the answer). A line that restates the question — the equation or
// expression the prompt gave — earns nothing, and a step written twice is
// counted once.

const TEX_MATH = /\$([^$]+)\$/g;

/** A KaTeX span reduced to what the expression engine reads; null when it cannot be. */
export function plainTex(tex) {
  let s = String(tex || '');
  for (let guard = 0; guard < 6 && /\\d?frac/.test(s); guard++) {
    s = s.replace(/\\d?frac\s*(\{[^{}]*\}|[0-9a-zA-Z])\s*(\{[^{}]*\}|[0-9a-zA-Z])/g, (_, a, b) =>
      `((${a.replace(/^\{|\}$/g, '')})/(${b.replace(/^\{|\}$/g, '')}))`);
  }
  // An exponent in braces is a grouped exponent: 2^{x+1} is 2^(x+1), never 2^x+1.
  for (let guard = 0; guard < 6 && /\^\s*\{/.test(s); guard++) s = s.replace(/\^\s*\{([^{}]*)\}/g, '^($1)');
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\(times|cdot)/g, '*').replace(/\\div/g, '/')
    .replace(/\\le(q|qslant)?\b/g, '<=').replace(/\\ge(q|qslant)?\b/g, '>=')
    .replace(/\\(left|right|,|;|!|quad|qquad|displaystyle)/g, '')
    .replace(/\\pi/g, 'pi')
    .replace(/[{}]/g, '');
  if (/\\[a-zA-Z]+/.test(s)) return null;   // a command the engine has no reading of
  return s.trim();
}

function readClaim(text) {
  if (String(text ?? '').length > WORKING_LIMITS.lineChars) return null;     // not read: see "How much working is read"
  const src = String(text ?? '').trim()
    .replace(/[−–—]/g, '-')
    .replace(/^∴\s*/, '')
    .replace(/^(so|hence|then|therefore)\s+/i, '');
  if (!src) return null;
  const relation = parseRelation(src);
  if (relation) return { kind: 'relation', relation };
  try {
    const ast = parse(normalize(src));
    return ast.t === 'equation' ? { kind: 'equation', ast } : { kind: 'expression', ast };
  } catch { return null; }
}

// ── What counts as restating the question ────────────────────────────────────
// A line restates the question when it is that line written again: the same
// symbols, allowing spacing, unicode notation, an explicit ×, the order of a
// sum or a product, and the two sides of an equation swapped.
//
// It is NOT enough for the line to be logically equivalent to the question.
// Every valid rearrangement of an equation is equivalent to it, so defining
// restatement as equivalence made every correct step a copy of the question:
// "Solve 2x − 7 = −11" with working 2x − 7 = −11 / 2x = −4 / x = −2 earned no
// method marks at all, while the exam path — which counts verified lines —
// awarded two. Restatement is a syntactic test, and only a syntactic one.

function unwrapGroup(node) {
  let out = node;
  while (out && out.t === 'group') out = out.v;
  return out;
}

/** Flatten one commutative operator's chain, rewriting a − b as a + (−b). */
function commutativeParts(node, op, acc = []) {
  const n = unwrapGroup(node);
  if (n && n.t === 'bin' && (n.op === op || (op === '+' && n.op === '-'))) {
    commutativeParts(n.l, op, acc);
    if (n.op === '-') acc.push({ t: 'neg', v: n.r });
    else commutativeParts(n.r, op, acc);
    return acc;
  }
  acc.push(n);
  return acc;
}

/** A canonical rendering of what was written, not of what it means. */
function writtenKey(node) {
  const n = unwrapGroup(node);
  if (!n || typeof n !== 'object') return '?';
  switch (n.t) {
    case 'num': return `#${Number(n.v)}`;
    case 'var': return `v${n.v}`;
    case 'const': return `k${n.v}`;
    case 'neg': {
      const inner = unwrapGroup(n.v);
      if (inner && inner.t === 'num') return `#${-Number(inner.v)}`;
      return `-(${writtenKey(n.v)})`;
    }
    case 'fact': return `!(${writtenKey(n.v)})`;
    case 'call': return `${n.fn}(${(Array.isArray(n.args) ? n.args : [n.arg]).map(writtenKey).join(',')})`;
    case 'bin': {
      if (n.op === '+' || n.op === '-' || n.op === '*') {
        const op = n.op === '-' ? '+' : n.op;
        return `${op}(${commutativeParts(n, op).map(writtenKey).sort().join(',')})`;
      }
      return `${n.op}(${writtenKey(n.l)},${writtenKey(n.r)})`;
    }
    default: return '?';
  }
}

const MIRRORED_RELATION = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' };

/** Is this line the same line, written again? */
function sameWrittenClaim(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  try {
    if (a.kind === 'relation') {
      const [al, ar] = [writtenKey(a.relation.l), writtenKey(a.relation.r)];
      const [bl, br] = [writtenKey(b.relation.l), writtenKey(b.relation.r)];
      if (a.relation.op === b.relation.op) return al === bl && ar === br;
      return MIRRORED_RELATION[a.relation.op] === b.relation.op && al === br && ar === bl;
    }
    if (a.kind === 'equation') {
      const [al, ar] = [writtenKey(a.ast.l), writtenKey(a.ast.r)];
      const [bl, br] = [writtenKey(b.ast.l), writtenKey(b.ast.r)];
      return (al === bl && ar === br) || (al === br && ar === bl);
    }
    if (a.kind === 'text') return String(a.text).trim() === String(b.text).trim();
    return writtenKey(a.ast) === writtenKey(b.ast);
  } catch { return false; }
}

/** The claims a question hands the student: authored sources and the maths spans of the prompt. */
export function questionClaims(meta, prompt = '') {
  const texts = [];
  if (meta && typeof meta === 'object') {
    if (typeof meta.source === 'string') texts.push(meta.source);
    if (Array.isArray(meta.sources)) texts.push(...meta.sources.filter(s => typeof s === 'string'));
    if (Array.isArray(meta.stages)) {
      for (const stage of meta.stages) {
        if (stage && typeof stage.source === 'string' && stage.kind !== 'derivative' && stage.kind !== 'evaluation') texts.push(stage.source);
      }
    }
  }
  for (const m of String(prompt || '').matchAll(TEX_MATH)) {
    const plain = plainTex(m[1]);
    // An expression task hands the student an expression; a relation task a relation.
    if (plain && (/[=<>≤≥]/.test(plain) || meta?.kind === 'expression')) texts.push(plain);
  }
  return texts.map(readClaim).filter(Boolean);
}

/** Does this line of working merely restate the question? */
export function restatesQuestion(line, meta, prompt = '') {
  const claim = readClaim(line);
  if (!claim) return false;
  return questionClaims(meta, prompt).some(c => sameWrittenClaim(claim, c));
}

/**
 * Normalise ONLY arithmetic identities, not full algebraic equivalence.
 *
 * Solving an equation normally preserves its solution set. Treating every
 * equivalent equation as a duplicate would erase legitimate method marks for
 * subtraction, distribution, fraction clearing and alternate solution paths.
 * These four identities do not change the written mathematical state at all:
 * +0, -0, *1 and /1. Keep all other transformations visible to the rubric.
 */
function withoutNeutralArithmetic(node) {
  const n = unwrapGroup(node);
  if (!n || typeof n !== 'object') return n;
  // A sub-expression with no unknown in it that is exactly 0 or 1 (`2^0`,
  // `sqrt(1)`, `3-3`) is the literal it equals; anything else is left as written.
  const fixed = constantValue(n);
  if (fixed === 0 || fixed === 1) return { t: 'num', v: fixed };
  if (n.t === 'neg') return { ...n, v: withoutNeutralArithmetic(n.v) };
  if (n.t === 'call') {
    return Array.isArray(n.args)
      ? (() => { const args = n.args.map(withoutNeutralArithmetic); const call = { ...n, args }; Object.defineProperty(call, 'arg', { value: args[0], enumerable: false, writable: true, configurable: true }); return call; })()
      : { ...n, arg: withoutNeutralArithmetic(n.arg) };
  }
  if (n.t !== 'bin') return n;
  const l = withoutNeutralArithmetic(n.l);
  const r = withoutNeutralArithmetic(n.r);
  const isNumber = (part, value) => literalValue(part) === value;
  if (n.op === '+' && isNumber(r, 0)) return l;
  if (n.op === '+' && isNumber(l, 0)) return r;
  if (n.op === '-' && isNumber(r, 0)) return l;
  if (n.op === '*' && isNumber(r, 1)) return l;
  if (n.op === '*' && isNumber(l, 1)) return r;
  if (n.op === '/' && isNumber(r, 1)) return l;
  if (n.op === '^' && isNumber(r, 1)) return l;
  return cancelInsertedPairs({ ...n, l, r });
}

const literalValue = node => {
  const p = unwrapGroup(node);
  if (p?.t === 'num') return Number(p.v);
  if (p?.t === 'neg') {
    const v = unwrapGroup(p.v);
    if (v?.t === 'num') return -Number(v.v);
  }
  return null;
};

function constantValue(node) {
  try {
    if (variablesOf(node).size) return null;
    const value = evaluate(node, {});
    return Number.isFinite(value) ? (numsClose(value, 0) ? 0 : numsClose(value, 1) ? 1 : value) : null;
  } catch { return null; }
}

/**
 * `+1-1`, `+x-x` and `*2/2`, `*m/m` are the same non-step as `+0` and `*1`,
 * spelt with two terms instead of one. Inside one sum, a term is removed only
 * together with its own exact negative; inside one product, a factor only with
 * the identical divisor. Every other term and factor stays exactly as written,
 * so collecting, expanding, factorising and evaluating remain visible.
 */
function cancelInsertedPairs(node) {
  const sameWritten = (x, y) => { try { return writtenKey(x) === writtenKey(y); } catch { return false; } };
  if (node.op === '+' || node.op === '-') {
    const terms = [];
    const walk = (part, sign) => {
      const p = unwrapGroup(part);
      if (p?.t === 'bin' && (p.op === '+' || p.op === '-')) {
        walk(p.l, sign); walk(p.r, p.op === '-' ? -sign : sign);
      } else if (p?.t === 'neg') walk(p.v, -sign);
      else terms.push({ sign, node: p });
    };
    walk(node, 1);
    let cancelled = false;
    // Several literals that together add nothing (`+2-1-1`).
    const literals = terms.filter(t => literalValue(t.node) !== null);
    for (let size = literals.length; size >= 2 && !cancelled; size--) {
      const tail = literals.slice(literals.length - size);
      if (tail.reduce((sum, t) => sum + t.sign * literalValue(t.node), 0) === 0 &&
          tail.every(t => literalValue(t.node) !== 0)) {
        for (const t of tail) terms[terms.indexOf(t)] = null;
        cancelled = true;
      }
    }
    for (let i = 0; i < terms.length; i++) {
      if (!terms[i] || literalValue(terms[i].node) === 0) continue;
      for (let j = i + 1; j < terms.length; j++) {
        if (terms[j] && terms[j].sign === -terms[i].sign && sameWritten(terms[i].node, terms[j].node)) {
          terms[i] = terms[j] = null; cancelled = true; break;
        }
      }
    }
    if (!cancelled) return node;
    const kept = terms.filter(Boolean);
    if (!kept.length) return { t: 'num', v: 0 };
    let acc = kept[0].sign < 0 ? { t: 'neg', v: kept[0].node } : kept[0].node;
    for (const term of kept.slice(1)) acc = { t: 'bin', op: term.sign < 0 ? '-' : '+', l: acc, r: term.node };
    return acc;
  }
  if (node.op === '*' || node.op === '/') {
    const factors = [];
    const walk = (part, power) => {
      const p = unwrapGroup(part);
      if (p?.t === 'bin' && (p.op === '*' || p.op === '/')) {
        walk(p.l, power); walk(p.r, p.op === '/' ? -power : power);
      } else factors.push({ power, node: p });
    };
    walk(node, 1);
    let cancelled = false;
    for (let i = 0; i < factors.length; i++) {
      if (!factors[i]) continue;
      const lit = literalValue(factors[i].node);
      if (lit === 0 || lit === 1) continue;
      for (let j = i + 1; j < factors.length; j++) {
        if (factors[j] && factors[j].power === -factors[i].power && sameWritten(factors[i].node, factors[j].node)) {
          factors[i] = factors[j] = null; cancelled = true; break;
        }
      }
    }
    if (!cancelled) return node;
    const top = factors.filter(f => f && f.power > 0), bottom = factors.filter(f => f && f.power < 0);
    let acc = top.length ? top[0].node : { t: 'num', v: 1 };
    for (const f of top.slice(1)) acc = { t: 'bin', op: '*', l: acc, r: f.node };
    for (const f of bottom) acc = { t: 'bin', op: '/', l: acc, r: f.node };
    return acc;
  }
  return node;
}

const symbolCount = node => {
  const n = unwrapGroup(node);
  if (!n || typeof n !== 'object') return 0;
  if (n.t === 'neg' || n.t === 'fact') return 1 + symbolCount(n.v);
  if (n.t === 'call') return 1 + (Array.isArray(n.args) ? n.args : [n.arg]).reduce((t, x) => t + symbolCount(x), 0);
  if (n.t === 'bin') return 1 + symbolCount(n.l) + symbolCount(n.r);
  return 1;
};
const claimSides = c => c?.kind === 'equation' ? [c.ast.l, c.ast.r]
  : c?.kind === 'relation' ? [c.relation.l, c.relation.r]
  : c?.kind === 'expression' ? [c.ast] : null;

/**
 * Is `line` the reference written again? Exactly the same line always is. So
 * is the reference with identities padded into it (`+0`, `*1`, `^1`, `+1-1`,
 * `+x-x`, `*m/m`, `+2^0-1`) — on an equation, an inequality or an expression.
 * A line that is the same once identities are removed but is written SHORTER
 * than the reference has evaluated or collected something, and is a step.
 */
/** One spelling for a written line: TeX relations, minus signs, braces and spacing set aside. */
function lineTextKey(text) {
  return normalize(cleanLine(String(text ?? '')))
    .replace(/\\le(?:q|slant)?\b|⩽/g, '≤').replace(/\\ge(?:q|slant)?\b|⩾/g, '≥')
    .replace(/<=/g, '≤').replace(/>=/g, '≥')
    .replace(/[−–—]/g, '-').replace(/[\s{}]/g, '');
}

function methodProgressDuplicate(line, reference) {
  if (sameWrittenClaim(line, reference)) return true;
  const ls = claimSides(line), rs = claimSides(reference);
  if (!ls || !rs || line.kind !== reference.kind) return false;
  const strip = c => c.kind === 'relation'
    ? { ...c, relation: { ...c.relation, l: withoutNeutralArithmetic(c.relation.l), r: withoutNeutralArithmetic(c.relation.r) } }
    : c.kind === 'equation'
      ? { ...c, ast: { ...c.ast, l: withoutNeutralArithmetic(c.ast.l), r: withoutNeutralArithmetic(c.ast.r) } }
      : { ...c, ast: withoutNeutralArithmetic(c.ast) };
  let same = false;
  try { same = sameWrittenClaim(strip(line), strip(reference)); } catch { same = false; }
  if (!same) return false;
  const size = sides => sides.reduce((t, side) => t + symbolCount(side), 0);
  return size(ls) >= size(rs);
}

/**
 * Is this student line the given scheme line, as written? The same symbols,
 * allowing spacing, unicode notation, the order of a sum or a product, the two
 * sides swapped and identities padded in (`+0`, `*1`). NOT mere equivalence:
 * every correct line of a one-unknown linear equation is equivalent to every
 * other, so equivalence would let any correct line — `x = 3` written four
 * times — stand for any value point (boardScheme.js, D25 review of #844).
 */
export function writtenAsLine(studentText, schemeText) {
  const a = readClaim(studentText), b = readClaim(schemeText);
  if (!a || !b || a.kind !== b.kind) return false;
  if (sameWrittenClaim(a, b)) return true;
  const strip = c => c.kind === 'relation'
    ? { ...c, relation: { ...c.relation, l: withoutNeutralArithmetic(c.relation.l), r: withoutNeutralArithmetic(c.relation.r) } }
    : c.kind === 'equation'
      ? { ...c, ast: { ...c.ast, l: withoutNeutralArithmetic(c.ast.l), r: withoutNeutralArithmetic(c.ast.r) } }
      : { ...c, ast: withoutNeutralArithmetic(c.ast) };
  try { return sameWrittenClaim(strip(a), strip(b)); } catch { return false; }
}

/** Is this line only the final value (`x = 3`)? An answer claim, never a working point. */
export function statesOnlyFinalAnswer(text, meta) {
  const claim = readClaim(text);
  return !!claim && isolatedFinalAnswer(claim, meta);
}

/** An isolated final value is an answer claim, not a new method step. */
function isolatedFinalAnswer(claim, meta) {
  if (meta?.kind !== 'equation' || claim?.kind !== 'equation') return false;
  const solutions = uniqueNumeric(meta.solutions);
  if (solutions.length !== 1) return false;
  const l = withoutNeutralArithmetic(claim.ast.l);
  const r = withoutNeutralArithmetic(claim.ast.r);
  const isVariable = node => unwrapGroup(node)?.t === 'var'
    && unwrapGroup(node).v === meta.variable;
  const other = isVariable(l) ? r : isVariable(r) ? l : null;
  if (!other) return false;
  try {
    const value = evaluate(other, {});
    return Number.isFinite(value) && numsClose(value, solutions[0]);
  } catch { return false; }
}

/**
 * A single straightforward linear operation can transform a *shown* authored
 * equation directly into its root, without an intermediate line:
 *   2t = t - 3 -> t = -3          (subtract t)
 *   x + 2 = 4 -> x = 2           (subtract 2)
 *   3x = 6 -> x = 2              (divide by 3)
 * This is ONE verified method step, not an extra award for saying the answer.
 * Arbitrary solutions, e.g. 6m+15=7m+29 -> m=-14, demand more than one
 * operation and must show genuine intermediate progress for method credit.
 *
 * The calculation only recognises exact affine arithmetic from a single
 * variable; unsupported/nonlinear/domain-sensitive equations fail closed.
 */
function oneStepLinearRoot(meta, originals) {
  if (meta?.kind !== 'equation' || !meta.variable || uniqueNumeric(meta.solutions).length !== 1) return false;
  const linear = node => affineSide(node, meta.variable);
  for (const source of originals) {
    if (source?.kind !== 'equation') continue;
    const l = linear(source.ast.l), r = linear(source.ast.r);
    if (!l || !r || ![l.a,l.b,r.a,r.b].every(Number.isFinite)) continue;
    const a = l.a - r.a, b = r.b - l.b;
    if (!a || !numsClose(b / a, Number(meta.solutions[0]))) continue;
    // One step: remove a variable term when the other side's coefficient
    // becomes 1 and one side has no constant to also collect.
    const subtractVariable = Math.abs(a) === 1 && (l.b === 0 || r.b === 0);
    // Or operate once on an already isolated single variable: subtract a
    // constant, or divide a single coefficient (not BOTH).
    const singleSide = (l.a === 0) !== (r.a === 0);
    const singleOperation = singleSide &&
      (Math.abs(a) === 1 || (l.b === 0 && r.b === 0));
    if (subtractVariable || singleOperation) return true;
  }
  return false;
}

/** `a·v + b` for one side of an equation, or null when the side is not affine in v. */
function affineSide(node, variable) {
  const n = unwrapGroup(node);
  if (!n) return null;
  if (n.t === 'num') return { a: 0, b: Number(n.v) };
  if (n.t === 'var') return n.v === variable ? { a: 1, b: 0 } : null;
  if (n.t === 'neg') {
    const v = affineSide(n.v, variable);
    return v ? { a: -v.a, b: -v.b } : null;
  }
  if (n.t !== 'bin') return null;
  const l = affineSide(n.l, variable), r = affineSide(n.r, variable);
  if (!l || !r) return null;
  if (n.op === '+') return { a: l.a + r.a, b: l.b + r.b };
  if (n.op === '-') return { a: l.a - r.a, b: l.b - r.b };
  if (n.op === '*') {
    if (l.a && r.a) return null;
    return { a: l.a * r.b + l.b * r.a, b: l.b * r.b };
  }
  if (n.op === '/' && r.a === 0 && r.b !== 0) return { a: l.a / r.b, b: l.b / r.b };
  return null;
}

/**
 * Where a written linear equation stands on the way to `v = root`.
 *
 * Every equivalent equation has the same solution set, so equivalence cannot
 * tell a step from a restatement. What a step changes is how much isolating
 * is still to do. Each side is read as written (a·v + b, never moved across
 * the equals sign), and the state is ordered by:
 *   left  — isolating moves still owed: the variable's coefficient is not 1
 *           (a coefficient of 1 counts as done only once the variable is gone
 *           from the other side — in `3m+12=m+8` the lone `m` is not isolated),
 *           a constant still sits beside the variable, the variable still
 *           appears on the other side;
 *   fractional — coefficients that are not whole numbers (clearing them is a step);
 *   written — undistributed brackets, then additive terms, then symbols, which
 *           orders two lines whose sides are already the same (expanding,
 *           collecting and evaluating are steps; padding is not).
 * Adding the same number to both sides, doubling both sides, or inserting
 * `+1-1` / `*2/2` leaves all of these where they were.
 */
function linearState(claim, variable) {
  const written = claim?.kind === 'equation' || claim?.kind === 'relation' ? claimSides(claim) : null;
  if (!written || !variable) return null;
  const l = affineSide(written[0], variable), r = affineSide(written[1], variable);
  if (!l || !r || ![l.a, l.b, r.a, r.b].every(Number.isFinite)) return null;
  if (numsClose(l.a, r.a)) return null;
  // Moves still owed, counted the same whichever side the student collects on:
  // the unknown on both sides (three: collecting it can leave a constant and a
  // coefficient to clear, and scaling the equation before collecting is not a move); each constant that still has to move (both of
  // them while the unknown is on both sides, the one beside it afterwards);
  // and a net coefficient that still has to be divided out.
  const zero = x => numsClose(x, 0);
  const both = !zero(l.a) && !zero(r.a);
  const own = zero(r.a) ? l : r;
  const left = both
    ? 3 + (zero(l.b) ? 0 : 1) + (zero(r.b) ? 0 : 1)
    : (zero(own.b) ? 0 : 1) + (numsClose(own.a, 1) ? 0 : 1);
  const whole = x => numsClose(x, Math.round(x));
  let brackets = 0, terms = 0, symbols = 0;
  const walk = node => {
    const n = unwrapGroup(node);
    if (!n || typeof n !== 'object') return;
    symbols++;
    if (n.t === 'neg') return walk(n.v);
    if (n.t !== 'bin') return;
    if (n.op === '+' || n.op === '-') terms++;
    if (n.op === '*' || n.op === '/') {
      for (const side of [n.l, n.r]) {
        const inner = unwrapGroup(side);
        if (inner?.t === 'bin' && (inner.op === '+' || inner.op === '-')) brackets++;
      }
    }
    walk(n.l); walk(n.r);
  };
  walk(written[0]); walk(written[1]);
  return {
    sides: [l.a, l.b, r.a, r.b],
    left,
    fractional: [l.a, l.b, r.a, r.b].filter(x => !whole(x)).length,
    written: [brackets, terms, symbols],
    size: [symbolCount(written[0]), symbolCount(written[1])]
  };
}

/** Are the sides `f` the sides `g` (as written, or swapped) all multiplied by one number other than 1? */
function scaledSides(f, g) {
  const [a, b, c, d] = g;
  return [[a, b, c, d], [c, d, a, b]].some(ref => {
    const pivot = ref.findIndex(v => !numsClose(v, 0));
    if (pivot < 0 || numsClose(f[pivot], 0)) return false;
    const k = f[pivot] / ref[pivot];
    return !numsClose(k, 1) && ref.every((v, i) => numsClose(f[i], v * k));
  });
}

/** Is `f` the equation `g` with the same amount added to, or the same factor applied to, both sides — each side written longer? */
function announcedOnBothSides(f, g) {
  const [a, b, c, d] = g.sides;
  return [[[a, b, c, d], g.size], [[c, d, a, b], [g.size[1], g.size[0]]]].some(([ref, size]) => {
    if (!(f.size[0] > size[0] && f.size[1] > size[1])) return false;
    const shifted = numsClose(f.sides[0] - ref[0], f.sides[2] - ref[2]) && numsClose(f.sides[1] - ref[1], f.sides[3] - ref[3]);
    return shifted || scaledSides(f.sides, ref);
  });
}

/** Is linear state `f` strictly further on than `g`? */
function linearStateAdvances(f, g) {
  // Scaling both sides isolates nothing, so it is a step only once it has been
  // carried out: `x + 2 = 3x` from `6x + 12 = 18x`, `x + 2 = 8` from
  // `x/2 + 1 = 4`. Wrapping each side in a bracket and writing the factor
  // beside it — `(4x + 10)/2 = (-2x + 46)/2`, `2(0.4f - 0.7) = 2(0.1f - 2.5)` —
  // announces the operation without doing it.
  const carriedOut = f.written[0] <= g.written[0];
  const same = (x, y) => x.every((v, i) => numsClose(v, y[i]));
  // The same holds where the scaling also brings a coefficient to 1, which
  // reads as one move fewer owed: `(2y - 12)/2 = (-22)/2` — and
  // `(2y - 12)/2 = -11`, where only the bare number was worked out — is
  // `2y - 12 = -22` with the division still to do on the side that carries
  // the unknown.
  if (!carriedOut && scaledSides(f.sides, g.sides)) return false;
  // One thing done to both sides and written beside each — `2x - 7 + 7 =
  // -11 + 7`, `6m + 11 - 3m = 3m + 20 - 3m` — is the reference with the
  // operation announced: each side is the reference's side and more. The step
  // is the line that carries it out (`2x = -4`), which is no longer than what
  // it came from on at least one side.
  if (announcedOnBothSides(f, g)) return false;
  // Nor is a line a step while it is written in more terms than what it comes
  // from: `6m + 11 - (3m + 20) = 0` and `6m + 11 - (3m + 20) + 1 = 1` have
  // moved everything and collected nothing. Moving a term across, expanding a
  // bracket and clearing a fraction leave the count where it was or lower.
  if (f.written[1] > g.written[1]) return false;
  if (f.left < g.left) return true;
  if (f.left > g.left) return false;
  if (f.fractional < g.fractional && carriedOut) return true;
  // Dividing a whole-number equation through by a common factor.
  if (!f.fractional && !g.fractional && carriedOut) {
    const pivot = g.sides.findIndex((v, i) => !numsClose(v, 0) && !numsClose(f.sides[i], 0));
    const k = pivot < 0 ? 0 : g.sides[pivot] / f.sides[pivot];
    if (Number.isInteger(Math.round(k)) && numsClose(k, Math.round(k)) && Math.abs(k) > 1 &&
        same(g.sides, f.sides.map(v => v * k))) return true;
  }
  const [a, b, c, d] = g.sides;
  if (!same(f.sides, g.sides) && !same(f.sides, [c, d, a, b])) return false;
  for (let i = 0; i < f.written.length; i++) {
    if (f.written[i] !== g.written[i]) return f.written[i] < g.written[i];
  }
  return false;
}

/**
 * Is `line` the equation `reference` with one thing done to both sides — the
 * same expression added to both (any h(x): a number, `m^2`, `sin x`, a term
 * moved across), or both multiplied or divided by the same thing (any g(x),
 * including `(L)/(R) = 1` and, where a side is zero, any multiple of the other
 * side)? Checked numerically at fixed points, either way round. Such a line
 * has the reference's solutions by construction: it can be written without
 * solving anything. It can be a real step where the equation is not linear
 * (moving a constant across, completing the square, clearing a denominator),
 * but repeating it is never a second one.
 * Returns 'same' when both sides are unchanged as functions.
 */
function rescalesBothSides(line, reference, variable) {
  if (line?.kind !== 'equation' || reference?.kind !== 'equation' || !variable) return false;
  const at = (node, x) => evaluate(node, { [variable]: x });
  let image = false;
  try {
    for (const [left, right] of [[line.ast.l, line.ast.r], [line.ast.r, line.ast.l]]) {
      let same = true, shifted = true, scaled = true, seen = 0;
      for (const x of [0.37, 1.91, -2.43, 5.13, 0.83]) {
        const [ll, lr, gl, gr] = [at(left, x), at(right, x), at(reference.ast.l, x), at(reference.ast.r, x)];
        if (![ll, lr, gl, gr].every(Number.isFinite)) continue;
        seen++;
        // The same h(x) added to both sides; the same g(x) applied to both
        // (cross-multiplied, so a side that is zero stays zero).
        if (!numsClose(ll - gl, lr - gr)) shifted = false;
        if (!numsClose(ll - gl, 0) || !numsClose(lr - gr, 0)) same = false;
        if (!numsClose(ll * gr, lr * gl)) scaled = false;
      }
      if (seen < 3) continue;
      if (same) return 'same';
      if (shifted || scaled) image = true;
    }
  } catch { return false; }
  return image;
}

// Does this line say anything about the unknown? Not when it holds for every
// value of the unknown.
const UNKNOWN_PROBES = [1.37, -2.11, 5.03, 0.29];

// ── Working with no letter in it ─────────────────────────────────────────────
// `3 + 4 = 7` is true on every question ever set, so a true sum cannot earn a
// method mark for being true: any amount of it would fill the marks. Nor can
// it earn one for being built from the numbers the question prints: a handful
// of small numbers folds into the answer in many ways that are not the method
// (`6/3 = 2; 60 - 4 = 56; 56/2 = 28; 22 - 28 = -6` "solves" a pair of
// equations), and nothing in a sum says which fold the student meant. No
// general rule tells arithmetic that is the method from arithmetic that
// happens to land, so none is applied: where a method is arithmetic (a
// gradient from two points, a z-score), its marks need an authored plan for
// that question (`meta.kind === 'plan'`), which says which quantities the
// method computes.
//
// One letter-free line is working, because the question itself authors it —
// a check of a root. The line is the question's own equation in the unknown
// alone with a root put in for the unknown. It may be written out (`4(6) + 10 = -2(6) + 46`) or,
// when the unknown stands on both sides of the equation so that neither
// side's value is printed in the question, with each term of both sides
// worked out (`24 + 10 = -12 + 46`; not `24 + 10 = 34`, which shows one side
// only). When one side of the question is a bare number, only the written-out
// form counts: `-4 - 7 = -11` reaches a number the question shows, and so
// does every other sum that comes to -11.

/** Is `line` the tree `given` with each letter replaced, consistently, by a number? */
function substitutedInto(given, line, bound) {
  const g = unwrapGroup(given);
  if (g?.t === 'var') {
    let value;
    try { value = evaluate(line, {}); } catch { return false; }
    if (!Number.isFinite(value) || variablesOf(line).size) return false;
    if (bound.has(g.v) && !numsClose(bound.get(g.v), value)) return false;
    bound.set(g.v, value);
    return true;
  }
  const l = unwrapGroup(line);
  if (!g || !l || typeof g !== 'object' || typeof l !== 'object') return false;
  if (g.t !== l.t || g.op !== l.op || g.fn !== l.fn) return false;
  if (g.t === 'num') return numsClose(g.v, l.v);
  for (const key of new Set([...Object.keys(g), ...Object.keys(l)])) {
    const a = g[key], b = l[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      if (!a.every((item, i) => substitutedInto(item, b[i], bound))) return false;
    } else if ((a && typeof a === 'object') || (b && typeof b === 'object')) {
      if (!substitutedInto(a, b, bound)) return false;
    } else if (key === 'v' && a !== b) return false;
  }
  return true;
}

/** The terms of a sum, in the order written, each with its sign folded in. */
function additiveTerms(node, sign = 1, acc = []) {
  const n = unwrapGroup(node);
  if (n?.t === 'bin' && (n.op === '+' || n.op === '-')) {
    additiveTerms(n.l, sign, acc);
    additiveTerms(n.r, n.op === '-' ? -sign : sign, acc);
  } else acc.push({ sign, node: n });
  return acc;
}

/** Is `side` the question's `given` side with every term worked out at `root`? */
function evaluatedSide(given, side, variable, root) {
  const want = additiveTerms(given), got = additiveTerms(side);
  try {
    const values = terms => terms.map(t => t.sign * evaluate(t.node, { [variable]: root }));
    const w = values(want);
    if (!w.every(Number.isFinite)) return false;
    if (got.length !== want.length) return false;
    const g = values(got);
    return g.every((v, i) => Number.isFinite(v) && numsClose(v, w[i]));
  } catch { return false; }
}

// `y = p(x)` and `f(x) = 3x + 1` name a function; the engine reads a letter
// against a bracket as a product. Such a line is not a formula to put numbers
// into: `2*3 = 6` would be "p = 2, x = 3, y = 6".
function appliesLetter(node) {
  const n = node && typeof node === 'object' ? node : null;
  if (!n) return false;
  if (n.t === 'bin' && n.op === '*' && n.l?.t === 'var' && n.r?.t === 'group') return true;
  // A call with several arguments names its first one twice; follow `args` then.
  return (Array.isArray(n.args) ? ['l', 'r', 'v'] : ['l', 'r', 'v', 'arg']).some(key => appliesLetter(n[key]))
    || (Array.isArray(n.args) && n.args.some(appliesLetter));
}

/**
 * The root a letter-free line checks, or null when it is not a check of one.
 */
function checkedRoot(claim, given, meta) {
  if (claim?.kind !== 'equation') return null;
  const variable = meta.variable;
  const roots = uniqueNumeric(meta.solutions);
  const [l, r] = claimSides(claim);
  for (const g of given) {
    if (g?.kind !== 'equation') continue;
    const [gl, gr] = claimSides(g);
    const letters = variablesOf(g.ast);
    // An equation in the unknown alone. A formula in several letters
    // (`y = 2x - 8`, find y when x = 3) is not checked this way: with only
    // two or three numbers in the question, a page of every sum they make
    // contains `2(3) - 8 = -2` without the student having chosen it.
    if (letters.size !== 1 || !letters.has(variable) || appliesLetter(g.ast)) continue;
    for (const [a, b] of [[gl, gr], [gr, gl]]) {
      const bound = new Map();
      if (substitutedInto(a, l, bound) && substitutedInto(b, r, bound) && bound.size === 1) {
        const root = roots.find(x => numsClose(x, bound.get(variable)));
        if (root !== undefined) return root;
      }
      // Each term worked out: only where the unknown stands on both sides,
      // so neither side's value is printed.
      if (!variablesOf(gl).has(variable) || !variablesOf(gr).has(variable)) continue;
      for (const root of roots) {
        if (evaluatedSide(a, l, variable, root) && evaluatedSide(b, r, variable, root)) return root;
      }
    }
  }
  return null;
}

// ── The stages of solving an equation that is not linear ─────────────────────
// Anything can be done to both sides of an equation without solving it, so on
// an equation that is not linear a line earns only as a recognised stage of
// solving it, defined by how the line is built and never by how long the
// question happened to be:
//   standard    everything on one side, equal to 0, written as a polynomial
//               with its like terms collected (`x^2 - 5x + 6 = 0`);
//   expanded    a bracketed question multiplied out, each side collected;
//   cleared     a question with the unknown in a denominator or under a root,
//               written as a polynomial equation;
//   grouped     a quadratic's middle term split with the pair that factorises
//               it, or the common factor taken out of each half;
//   factorised  a product of factors of lower degree, equal to 0;
//   square      a completed square, `(x + a)^2 = b`.
// Each earns once. A line of lower degree (`x - 3 = 4`, `x - 2 = 0`) is linear
// and is marked as linear working. Everything else — the same thing added to
// or applied to both sides, terms moved back and forth, a multiple — is the
// equation written again.

/** The coefficients of a polynomial in `variable`, lowest power first; null when it is not one. */
function polynomialIn(node, variable) {
  const n = unwrapGroup(node);
  if (!n || typeof n !== 'object') return null;
  const trim = p => { while (p.length > 1 && numsClose(p[p.length - 1], 0)) p.pop(); return p; };
  if (n.t === 'num') return [Number(n.v)];
  if (n.t === 'var') return n.v === variable ? [0, 1] : null;
  if (n.t === 'neg') { const p = polynomialIn(n.v, variable); return p && p.map(c => -c); }
  if (n.t !== 'bin') return null;
  const a = polynomialIn(n.l, variable);
  if (!a) return null;
  if (n.op === '^') {
    const k = literalValue(unwrapGroup(n.r));
    if (!Number.isInteger(k) || k < 0 || k > 8) return null;
    let out = [1];
    for (let i = 0; i < k; i++) {
      const next = Array(out.length + a.length - 1).fill(0);
      out.forEach((x, p) => a.forEach((y, q) => { next[p + q] += x * y; }));
      out = next;
      if (out.length > 13) return null;
    }
    return out.length > 13 ? null : trim(out);
  }
  const b = polynomialIn(n.r, variable);
  if (!b) return null;
  if (n.op === '+' || n.op === '-') {
    const sign = n.op === '-' ? -1 : 1;
    return trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0) + sign * (b[i] || 0)));
  }
  if (n.op === '*') {
    if (a.length + b.length > 14) return null;
    const out = Array(a.length + b.length - 1).fill(0);
    a.forEach((x, i) => b.forEach((y, j) => { out[i + j] += x * y; }));
    return trim(out);
  }
  if (n.op === '/' && b.length === 1 && !numsClose(b[0], 0)) return a.map(c => c / b[0]);
  return null;
}

const samePolynomial = (p, q) => p.length === q.length && p.every((c, i) => numsClose(c, q[i]));

/** One side written as a polynomial with its like terms collected: no brackets, no power twice. */
function collectedSide(side, variable) {
  const degrees = new Set();
  for (const term of additiveTerms(side)) {
    const p = polynomialIn(term.node, variable);
    if (!p || p.filter(c => !numsClose(c, 0)).length !== 1) return false;       // one monomial, not zero
    let sums = false, letters = 0;
    JSON.stringify(term.node, (k, v) => {
      if (v && v.t === 'bin' && (v.op === '+' || v.op === '-')) sums = true;
      if (v && v.t === 'var') letters++;
      return v;
    });
    if (sums || letters > 1 || degrees.has(p.length - 1)) return false;
    degrees.add(p.length - 1);
  }
  return true;
}

/** The factors of a product, a power counted as its base repeated. */
function productFactors(node, acc = []) {
  const n = unwrapGroup(node);
  if (n?.t === 'bin' && n.op === '*') { productFactors(n.l, acc); productFactors(n.r, acc); }
  else if (n?.t === 'bin' && n.op === '^' && Number.isInteger(literalValue(unwrapGroup(n.r))) && literalValue(unwrapGroup(n.r)) >= 2 && literalValue(unwrapGroup(n.r)) <= 8) {
    for (let i = 0; i < literalValue(unwrapGroup(n.r)); i++) acc.push(n.l);
  } else if (n?.t === 'neg') productFactors(n.v, acc);
  else acc.push(n);
  return acc;
}

/**
 * A quadratic on the way to its factors: the middle term split with the pair
 * that factorises it (`x^2 + 8x - 4x - 32`: 8 + (-4) is b, 8 × (-4) is a·c),
 * or the common factor taken out of each half (`x(x + 8) - 4(x + 8)`). Neither
 * can be written without finding the factor pair.
 */
/** The two coefficients a middle term was split into (`x^2 + 8x - 4x - 32`: [-4, 8]), or null. */
function middleTermSplit(side, variable) {
  const terms = additiveTerms(side).map(term => ({ ...term, poly: polynomialIn(term.node, variable) }));
  // Four monomials: one square, two in the unknown, one constant.
  if (terms.length !== 4 || terms.some(term => !term.poly || term.poly.filter(x => !numsClose(x, 0)).length !== 1)) return null;
  const linear = terms.filter(term => term.poly.length === 2).map(term => term.sign * term.poly[1]);
  if (linear.length !== 2 || terms.filter(term => term.poly.length === 3).length !== 1 || terms.filter(term => term.poly.length === 1).length !== 1) return null;
  return linear.sort((x, y) => x - y);
}
function groupedQuadratic(side, variable, poly) {
  const [c, , a] = poly;
  const split = middleTermSplit(side, variable);
  if (split) return numsClose(split[0] * split[1], a * c) && !numsClose(split[0], 0) && !numsClose(split[1], 0);
  const terms = additiveTerms(side).map(term => ({ ...term, poly: polynomialIn(term.node, variable) }));
  if (terms.some(term => !term.poly)) return false;
  // Two products sharing a linear factor.
  if (terms.length === 2) {
    const [first, second] = terms.map(term => productFactors(term.node).filter(f => { const n = unwrapGroup(f); return n?.t === 'bin' && (n.op === '+' || n.op === '-') && polynomialIn(f, variable)?.length === 2; }).map(f => polynomialIn(f, variable)));
    return first.some(p => second.some(q => samePolynomial(p, q) || samePolynomial(p, q.map(x => -x))));
  }
  return false;
}
/** What the equation `claim` is in itself: 'standard', 'factorised', 'grouped', 'square', 'collected' or null. */
function equationForm(claim, variable) {
  if (claim?.kind !== 'equation') return null;
  const [l, r] = claimSides(claim);
  const pl = polynomialIn(l, variable), pr = polynomialIn(r, variable);
  const zero = side => literalValue(unwrapGroup(side)) === 0;
  for (const [side, other, poly] of [[l, r, pl], [r, l, pr]]) {
    if (zero(other) && poly && poly.length >= 3) {
      if (collectedSide(side, variable)) return 'standard';
      const factors = productFactors(side).map(f => polynomialIn(f, variable));
      const real = factors.filter(p => p && p.length >= 2);
      if (factors.every(Boolean) && real.length >= 2 && real.every(p => p.length < poly.length)) return 'factorised';
      if (poly.length === 3 && groupedQuadratic(side, variable, poly)) return 'grouped';
    }
    // (x + a)^2 = b, with or without a number in front.
    if (!variablesOf(other).size) {
      const core = productFactors(side).filter(f => { const p = polynomialIn(f, variable); return !(p && p.length === 1); });
      if (core.length === 2 && JSON.stringify(unwrapGroup(core[0])) === JSON.stringify(unwrapGroup(core[1])) && polynomialIn(core[0], variable)?.length === 2 &&
          unwrapGroup(core[0])?.t === 'bin') return 'square';
    }
  }
  if (pl && pr && Math.max(pl.length, pr.length) >= 3 && collectedSide(l, variable) && collectedSide(r, variable)) return 'collected';
  return null;
}

/** Is the number under a square root in `value` the discriminant of a quadratic among `references`? */
function usesDiscriminant(value, references, variable) {
  const under = [];
  JSON.stringify(value, (k, v) => {
    if (v && v.t === 'call' && /^sqrt$/i.test(String(v.fn || v.name || ''))) under.push(v.arg ?? (Array.isArray(v.args) ? v.args[0] : null));
    return v;
  });
  if (!under.length) return false;
  const discriminants = [];
  for (const c of references) {
    if (c?.kind !== 'equation') continue;
    const [l, r] = claimSides(c);
    const pl = polynomialIn(l, variable), pr = polynomialIn(r, variable);
    // An equation in the unknown — or a polynomial the question names
    // (`p(x) = x^2 + 11x + 30`, `y = x^2 - 6x + 8`), whose zeroes are asked for.
    const p = pl && pr ? polynomialIn({ t: 'bin', op: '-', l, r }, variable) : pl && pl.length === 3 ? pl : pr && pr.length === 3 ? pr : null;
    if (p && p.length === 3) discriminants.push(p[1] * p[1] - 4 * p[2] * p[0]);
  }
  return under.some(node => {
    let d;
    try { d = evaluate(node, {}); } catch { return false; }
    return Number.isFinite(d) && discriminants.some(x => numsClose(x, d));
  });
}

/**
 * The stage of solving that `claim` is, given the equations the question
 * gives in the unknown alone; null when it is none.
 */
function solvingStage(claim, variable, givenOwn) {
  const form = equationForm(claim, variable);
  if (!form) return null;
  const givenForms = givenOwn.map(c => equationForm(c, variable));
  const residual = c => {
    const [l, r] = claimSides(c);
    const pl = polynomialIn(l, variable), pr = polynomialIn(r, variable);
    return pl && pr ? polynomialIn({ t: 'bin', op: '-', l, r }, variable) : null;
  };
  if (form === 'standard') {
    if (!givenForms.includes('standard')) return 'standard';
    // The question is already in standard form: only dividing a common factor out of it is a step.
    const mine = residual(claim);
    return givenOwn.some((c, i) => {
      const theirs = givenForms[i] === 'standard' ? residual(c) : null;
      if (!mine || !theirs || mine.length !== theirs.length) return false;
      const k = theirs[theirs.length - 1] / mine[mine.length - 1];
      return Number.isInteger(Math.round(k)) && numsClose(k, Math.round(k)) && Math.abs(k) > 1 && samePolynomial(theirs, mine.map(c2 => c2 * k)) &&
        mine.every(c2 => numsClose(c2, Math.round(c2)));
    }) ? 'standard' : null;
  }
  if (form === 'factorised') return givenForms.includes('factorised') ? null : 'factorised';
  if (form === 'grouped') return givenForms.includes('grouped') || givenForms.includes('factorised') ? null : 'grouped';
  if (form === 'square') return givenForms.includes('square') ? null : 'square';
  // Each side collected, but not yet standard form.
  const mine = residual(claim);
  if (!mine) return null;
  // A question with the unknown in a denominator or under a root, cleared.
  if (givenOwn.length && givenOwn.every(c => !residual(c))) return 'cleared';
  // A bracketed question multiplied out: the same two sides, without the brackets.
  const bracketed = c => { const f = equationForm(c, variable); return f !== 'standard' && f !== 'collected'; };
  if (givenOwn.some(c => bracketed(c) && rescalesBothSides(claim, c, variable) === 'same')) return 'expanded';
  return null;
}

/** The one value a line that is linear in `variable` alone pins it to; null when it is not such a line. */
function statedRootOf(claim, variable) {
  if (claim?.kind !== 'equation') return null;
  const names = variablesOf(claim.ast);
  if (names.size !== 1 || !names.has(variable)) return null;
  const [l, r] = claimSides(claim);
  const lone = side => unwrapGroup(side)?.t === 'var' && unwrapGroup(side).v === variable;
  try {
    if (lone(l) && !variablesOf(r).size) { const v = evaluate(r, {}); return Number.isFinite(v) ? v : null; }
    if (lone(r) && !variablesOf(l).size) { const v = evaluate(l, {}); return Number.isFinite(v) ? v : null; }
  } catch { return null; }
  const state = linearState(claim, variable);
  if (!state) return null;
  const [a, b, c, d] = state.sides;
  const value = (d - b) / (a - c);
  return Number.isFinite(value) ? value : null;
}

/**
 * Is `claim` — an equation in one letter of a pair — what elimination leaves:
 * a sum of whole multiples of the question's two-letter equations (each
 * equation taken as written, or with its common factor divided out)?
 */
function eliminatedFromGiven(claim, given, letters) {
  if (claim?.kind !== 'equation' || !Array.isArray(letters) || letters.length !== 2) return false;
  const [p, q] = letters;
  const coefficients = c => {
    const names = variablesOf(c.ast);
    if (![...names].every(n => n === p || n === q)) return null;
    const f = (x, y) => evaluate(c.ast.l, { [p]: x, [q]: y }) - evaluate(c.ast.r, { [p]: x, [q]: y });
    try {
      const k = f(0, 0), a = f(1, 0) - k, b = f(0, 1) - k;
      if (![a, b, k].every(Number.isFinite) || !numsClose(f(2, 3), 2 * a + 3 * b + k)) return null;
      return [a, b, k];
    } catch { return null; }
  };
  const line = coefficients(claim);
  if (!line) return false;
  const whole = x => numsClose(x, Math.round(x));
  const gcd = (x, y) => { x = Math.abs(Math.round(x)); y = Math.abs(Math.round(y)); while (y) [x, y] = [y, x % y]; return x || 1; };
  const system = given.filter(c => c.kind === 'equation' && variablesOf(c.ast).has(p) && variablesOf(c.ast).has(q)).map(coefficients).filter(Boolean);
  for (let i = 0; i < system.length; i++) for (let j = i + 1; j < system.length; j++) {
    const [a1, b1, k1] = system[i], [a2, b2, k2] = system[j];
    const det = a1 * b2 - a2 * b1;
    if (numsClose(det, 0)) continue;
    // line = s·(first) + t·(second)
    const s2 = (line[0] * b2 - line[1] * a2) / det, t2 = (a1 * line[1] - b1 * line[0]) / det;
    if (!numsClose(s2 * k1 + t2 * k2, line[2])) continue;
    const g1 = [a1, b1, k1].every(whole) ? gcd(gcd(a1, b1), k1) : 1, g2 = [a2, b2, k2].every(whole) ? gcd(gcd(a2, b2), k2) : 1;
    if (whole(s2 * g1) && whole(t2 * g2)) return true;
  }
  return false;
}

/** Is this line the answer itself — the solved inequality, or the expression as the answer writes it? */
function statesTheAnswer(claim, meta, unknown) {
  try {
    if (claim.kind === 'relation' && unknown && typeof meta.canonical === 'string') {
      const lone = side => unwrapGroup(side)?.t === 'var' && unwrapGroup(side).v === unknown;
      const { l, r } = claim.relation;
      return (lone(l) && !variablesOf(r).size) || (lone(r) && !variablesOf(l).size);
    }
    if (meta.kind === 'expression' && typeof meta.canonical === 'string') {
      const answer = readClaim(meta.canonical);
      const written = claim.kind === 'equation' ? { kind: 'expression', ast: claim.ast.r } : claim;
      return !!answer && written.kind === 'expression' && sameWrittenClaim(written, answer);
    }
    // A derivative is checked as "is this the derivative": every verified line
    // is the answer in some form. Written as simply as the answer, it is the
    // answer; written with the rule still showing (`-9 * 2x`), it is working.
    if (meta.kind === 'derivative' && typeof meta.canonical === 'string') {
      const answer = readClaim(meta.canonical);
      const written = claim.kind === 'equation' ? claim.ast.r : claim.kind === 'expression' ? claim.ast : null;
      return !!answer && !!written && answer.kind === 'expression' && symbolCount(written) <= symbolCount(answer.ast);
    }
  } catch { /* unreadable: not the answer */ }
  return false;
}

/** Does an equation in the unknown alone hold whatever the unknown is? */
function silentOnUnknown(claim, variable) {
  const sides = claimSides(claim);
  if (!sides) return false;
  const names = new Set();
  for (const side of sides) variablesOf(side, names);
  if (claim.kind !== 'equation' || names.size !== 1 || !names.has(variable)) return false;
  let seen = 0;
  for (const x of UNKNOWN_PROBES) {
    let l, r;
    try { l = evaluate(sides[0], { [variable]: x }); r = evaluate(sides[1], { [variable]: x }); } catch { continue; }
    if (!Number.isFinite(l) || !Number.isFinite(r)) continue;
    if (!numsClose(l, r)) return false;
    seen++;
  }
  return seen >= 3;
}

/**
 * Is `claim` one of the question's own equations rearranged to make a letter
 * its subject (`y = 10 - x` from `x + y = 10`)? Tested as functions, not at
 * the solution alone: with the subject's expression put in for that letter,
 * the given equation must hold whatever the other letters are.
 */
function subjectOfGiven(claim, given) {
  if (claim?.kind !== 'equation') return false;
  const [cl, cr] = claimSides(claim).map(unwrapGroup);
  for (const [subject, expression] of [[cl, cr], [cr, cl]]) {
    if (subject?.t !== 'var' || variablesOf(expression).has(subject.v)) continue;
    const free = [...variablesOf(expression)];
    if (!free.length) continue;
    for (const g of given) {
      if (g?.kind !== 'equation') continue;
      const letters = variablesOf(g.ast);
      if (!letters.has(subject.v) || ![...letters].every(name => name === subject.v || free.includes(name))) continue;
      let seen = 0, holds = true;
      for (let k = 0; k < UNKNOWN_PROBES.length && holds; k++) {
        const env = {};
        free.forEach((name, i) => { env[name] = UNKNOWN_PROBES[(k + i) % UNKNOWN_PROBES.length] + 0.173 * i; });
        try {
          env[subject.v] = evaluate(expression, env);
          const L = evaluate(g.ast.l, env), R = evaluate(g.ast.r, env);
          if (![env[subject.v], L, R].every(Number.isFinite)) continue;
          if (!numsClose(L, R)) holds = false;
          seen++;
        } catch { /* a probe the expression is undefined at says nothing */ }
      }
      if (holds && seen >= 3) return true;
    }
  }
  return false;
}

const letterFree = claim => {
  const sides = claimSides(claim);
  return !!sides && sides.every(side => variablesOf(side).size === 0);
};

/**
 * Method marks for a wrong final answer, from the student's working.
 * Returns null when nothing in the working could be verified; otherwise
 * { okLines, progressLines, awarded, note, report }.
 */
/** `x = x`, `0 = 0`, `2(x+1) = 2(x+1)`: both sides written identically. */
function tautology(text) {
  const parts = String(text ?? '').replace(/[−–—]/g, '-').replace(/\s+/g, '').split('=');
  return parts.length >= 2 && parts.every(p => p && p === parts[0]);
}
function canonicalHasLetter(meta) {
  try { return variablesOf(parse(String(meta.canonical ?? ''))).size > 0; } catch { return false; }
}

export function methodMarks(input = {}) {
  return withEvaluationBudget(EVALUATION_BUDGET, () => methodMarksWithinBudget(input));
}
function methodMarksWithinBudget({ meta, working, marks, prompt = '', report = null } = {}) {
  if (!meta || working == null || !String(working).trim()) return null;
  // Value-chain lines are verdict ticks only: no examiner has signed a method rubric for them.
  if (meta.kind === 'value-chain' || meta.kind === 'vector-chain') return null;
  let rep = report;
  if (!rep) {
    try { rep = stepCheck(meta, String(working), { prompt }); } catch { return null; }
  }
  const given = questionClaims(meta, prompt);
  // A report made without the prompt could not check a line about another
  // unknown against the question's system. The prompt is here, so it is
  // checked now: a line that holds at the system's solution is verified.
  const system = pinnedSystem(meta, prompt);
  const allLines = (rep?.lines || []).map(l => {
    if (l.status !== 'note' || !l.otherUnknown || !system) return l;
    const claim = readClaim(l.text);
    if (claim?.kind !== 'equation') return l;
    return assessOtherUnknownLine(claim.ast, system).status === 'ok' ? { ...l, status: 'ok' } : l;
  });
  const okLines = allLines.filter(l => l.status === 'ok');
  if (!okLines.length) return null;
  const counted = [];
  const creditedStages = new Set();
  const checkedRoots = [];
  const otherFound = new Set();      // the other unknowns whose value has already earned its mark
  let restated = 0;
  let shownAuthoredEquation = false;
  const solvedStages = new Set();    // the stages of a non-linear solution already credited
  let isolatedOther = false;
  const total = Math.max(1, Number(marks) || 1);
  const cap = Math.max(0, total - 1);
  // Working is a derivation, not a list of guesses.
  //  · On an equation or an inequality, nothing after the first mistake earns:
  //    what follows a false line is built on it or is another attempt at the
  //    same thing. Marks earned before the mistake stay earned. On an
  //    inequality a relation that has not the question's solutions is the
  //    mistake, whether the checker could name the fault or not. (Not on an
  //    expression or a derivative, where an honest side line — `u = x^2`,
  //    `y = 2x + c` — is "not the answer" without being wrong.)
  //  · Three or more lines of one shape with different numbers in them —
  //    `v = 3`, `v = 4`, `v = 5`; `2v > 6`, `2v > 8`, `2v > 10`; `A = 1/3`,
  //    `A = 2/3`, `A = 1` — are a sweep of candidates, and none of them earns,
  //    wherever the true one stands. The shape is the line as written with its
  //    numbers blanked out. Two are a slip and its correction, which the first
  //    rule settles. This holds for every kind of question.
  //  · A check of a root earns once, and not beside a letter-free line that
  //    is false: one true substitution among false ones is the one that
  //    happened to balance.
  const relational = meta.kind === 'inequality' || meta.kind === 'chained-inequality' || meta.kind === 'modulus-inequality';
  const firstBreak = meta.kind === 'equation' ? allLines.findIndex(l => l.status === 'break')
    : relational ? allLines.findIndex(l => l.status === 'break' || (l.status !== 'ok' && readClaim(l.text)?.kind === 'relation'))
      : -1;
  // More values than the equation has roots, and at least three.
  const sweepSize = Math.max(3, uniqueNumeric(meta.solutions).length + 1);
  const contradicted = new Set();
  let falseArithmetic = false;
  const shapes = new Map();
  {
    allLines.forEach((l, index) => {
      const text = String(l.text ?? '').replace(/[−–—]/g, '-').replace(/\s+/g, '');
      const c = readClaim(l.text);
      if (c?.kind === 'equation' && !variablesOf(c.ast).size) {
        try {
          const L = evaluate(c.ast.l, {}), R = evaluate(c.ast.r, {});
          if (Number.isFinite(L) && Number.isFinite(R) && !holdsWithin(L, R)) falseArithmetic = true;
        } catch { /* unreadable arithmetic says nothing */ }
        return;
      }
      if (!/[a-zA-Z]/.test(text) || !/\d/.test(text)) return;
      // The shape is the line as written with its numbers blanked out.
      const numbers = text.match(/\d+(?:\.\d+)?/g).join(',');
      const key = text.replace(/\d+(?:\.\d+)?/g, '#');
      const seen = shapes.get(key) || { values: new Set(), lines: [] };
      seen.values.add(numbers);
      seen.lines.push(index);
      shapes.set(key, seen);
    });
    // The middle term split more than one way is a search for the pair, not
    // the pair found: every split of `bx` adds back to `bx`, so a wrong one
    // is never false, and only one of them factorises. None of them earns.
    if (meta.variable) {
      const splits = new Map();
      allLines.forEach((l, index) => {
        const c = readClaim(l.text);
        if (c?.kind !== 'equation') return;
        for (const side of claimSides(c)) {
          const pair = middleTermSplit(side, meta.variable);
          if (pair) { const key = pair.map(x => x.toFixed(6)).join(','); splits.set(key, [...(splits.get(key) || []), index]); }
        }
      });
      if (splits.size > 1) for (const lines of splits.values()) for (const index of lines) contradicted.add(index);
    }
  }
  // Does the question hand over an equation that is linear in the unknown
  // alone? Then every step towards the answer is linear in it too.
  // An inequality's meta names no unknown; it is the one letter of its source.
  const unknown = meta.variable || (() => {
    if (!relational || typeof meta.source !== 'string') return null;
    const letters = [...new Set(meta.source.match(/[a-zA-Z]/g) || [])];
    return letters.length === 1 ? letters[0] : null;
  })();
  const linearQuestion = !!unknown && given.some(c => !!linearState(c, unknown));
  // The question's own equations in the unknown alone, and whether stated
  // roots are to be read as such: a polynomial equation of degree two or
  // more, or any equation with several roots.
  const givenOwnAll = meta.kind === 'equation' && meta.variable ? given.filter(c => {
    if (c.kind !== 'equation') return false;
    const names = variablesOf(c.ast);
    return names.size === 1 && names.has(meta.variable);
  }) : [];
  const degreeOf = c => {
    const [l, r] = claimSides(c);
    const pl = polynomialIn(l, meta.variable), pr = polynomialIn(r, meta.variable);
    return pl && pr ? polynomialIn({ t: 'bin', op: '-', l, r }, meta.variable).length - 1 : -1;
  };
  const statedRoots = meta.kind === 'equation' && !!meta.variable && !linearQuestion &&
    (uniqueNumeric(meta.solutions).length > 1 || givenOwnAll.some(c => degreeOf(c) >= 2));
  const givenSolved = givenOwnAll.some(c => ['factorised', 'square'].includes(equationForm(c, meta.variable)));
  const rootsRead = [];
  // Stated roots are one shape whatever their spelling: a working that gives
  // the unknown two or more different values, not all of them roots, is a
  // list of candidates, and none of its stated roots earns.
  // The first false line is not one of the candidates. It is where the working
  // broke — a slip, or the wrong final answer written under the working — and
  // it already earns nothing and stops everything after it. Counting it here
  // took the marks back from roots read off correctly ABOVE it: factorise,
  // `x = 2`, `x = -3`, then a slip `x = 5`, fell from three marks to one. A
  // second wrong value after the break is still a list of candidates.
  let rootSweep = false;
  if (statedRoots) {
    const wanted = uniqueNumeric(meta.solutions);
    const values = [];
    for (const l of allLines) {
      if (l.status === 'break') continue;
      const c = readClaim(l.text);
      const v = c?.kind === 'equation' ? statedRootOf(c, meta.variable) : null;
      if (v !== null && !values.some(x => numsClose(x, v))) values.push(v);
    }
    rootSweep = values.length >= 2 && values.some(v => !wanted.some(w => numsClose(w, v)));
  }
  // The sweep of one shape, decided here because it needs to know what a root
  // of the question is. Where roots are read off, the first false line is,
  // again, not one of the candidates when it is the only thing wrong with its
  // shape. Roots of one sign are written in one shape, so both roots read off
  // and then one slip made three values of `x = #` and voided the two roots
  // above the slip: `(x-3)(x-5) = 0`, `x = 3`, `x = 5`, then `x = 7`, fell from
  // three marks to one, where the same working on roots of opposite sign
  // (`x = 2`, `x = -3` are two shapes) kept all three. The slip is set aside
  // only when
  //  · every other line of the shape states a root of the question — is true,
  //    that is, and not merely unrefuted: a factorisation that shares one root
  //    with the question is not — so a second wrong value is still a list of
  //    candidates; and
  //  · what is left is itself too few to be a sweep, so a slip can never
  //    rescue a sweep it was added to.
  // Setting it aside credits nothing: each root left standing still has to be
  // read off something solved, once, and nothing after the slip earns.
  // It is not done on a linear equation. There a line that pins the unknown
  // (`x + 1 = 6`) stands as far on as the answer, so letting two of them stand
  // beside a slip would leave every genuine step written after them a
  // `repeat`: the sweep rule voiding them is what lets those steps earn.
  {
    const wanted = uniqueNumeric(meta.solutions);
    const statesRoot = index => {
      if (!statedRoots) return false;
      const c = readClaim(allLines[index].text);
      const v = c?.kind === 'equation' ? statedRootOf(c, meta.variable) : null;
      return v !== null && wanted.some(w => numsClose(w, v));
    };
    const numbersOf = index => String(allLines[index].text ?? '').replace(/[−–—]/g, '-').replace(/\s+/g, '').match(/\d+(?:\.\d+)?/g).join(',');
    for (const seen of shapes.values()) {
      if (seen.values.size < sweepSize) continue;
      if (statedRoots && firstBreak >= 0 && seen.lines.includes(firstBreak)) {
        const rest = seen.lines.filter(index => index !== firstBreak);
        if (rest.every(statesRoot) && new Set(rest.map(numbersOf)).size < sweepSize) continue;
      }
      for (const index of seen.lines) contradicted.add(index);
    }
  }
  // On a plan: its stages (as stepCheckPlan indexes them), and whether any
  // primary stage of the method — a formula or its substitution, not a
  // supporting stage and not the givens recognised (`identify`) — was
  // verified anywhere on the page under the rubric's carry-forward policy.
  const planStages = meta.kind === 'plan' && Array.isArray(meta.stages) ? meta.stages.filter(Boolean) : [];
  const primaryShown = allLines.some(l => l.status === 'ok' && Number.isInteger(l.stage) && planStages[l.stage] &&
    planStages[l.stage].supporting !== true && planStages[l.stage].kind !== 'identify' && (l.ecf !== true || meta.ecf === 'method'));
  // The per-line mark vector: one entry per written line, in order, saying
  // what that line earned and why. Its marks always sum to `awarded`, so a
  // multi-line answer can show the examiner's tick (or its absence) per line.
  const vector = allLines.map((l, index) => {
    const row = { index, text: String(l.text ?? ''), status: l.status, mark: 0, reason: l.status === 'ok' ? 'progress' : l.status };
    if (l.status !== 'ok') return row;
    if (firstBreak >= 0 && index > firstBreak) { row.reason = 'after-mistake'; return row; }
    if (contradicted.has(index)) { row.reason = 'contradicted'; return row; }
    const claim = readClaim(l.text);
    const credit = () => {
      counted.push(claim || { kind: 'text', text: String(l.text).trim(), key: lineTextKey(l.text) });
      if (counted.length <= cap) row.mark = 1; else row.reason = 'cap';
      return row;
    };
    if (claim && given.some(c => methodProgressDuplicate(claim, c))) {
      restated++;
      if (claim.kind === 'equation') shownAuthoredEquation = true;
      row.reason = 'restated'; return row;
    }
    if (claim && counted.some(c => methodProgressDuplicate(claim, c))) { row.reason = 'repeat'; return row; }
    // A line the claim reader cannot hold as one relation (a chained
    // inequality, `-16 ≤ 4x ≤ 0`) is credited by its text, so its copy is
    // caught by its text: written twice it is shown once, and earns once (#680
    // reconciliation sweep: the same chain written three times earned 2 of 3).
    if (!claim) {
      const key = lineTextKey(l.text);
      if (counted.some(c => c.kind === 'text' && c.key === key)) { row.reason = 'repeat'; return row; }
    }
    // A line whose two sides are written the same (`x = x`, `0 = 0`) is true
    // of everything and moves nothing on, on any kind of question.
    if (claim?.kind === 'equation' && tautology(l.text)) { row.reason = 'unrelated'; return row; }
    // Simplifying an expression in a letter is work on that expression. A line
    // with no letter in it (`10 - 10 = 0`, `2 + 2 = 4`) is arithmetic beside
    // the method — it used to earn a mark whenever the simplified answer was
    // 0, because `0 = 0` "reached" it.
    if ((meta.kind === 'expression' || meta.kind === 'derivative') && claim && letterFree(claim) && canonicalHasLetter(meta)) {
      row.reason = 'unrelated'; return row;
    }
    // A verified line in another unknown of the question's system. Finding the
    // other unknown is part of solving the pair, and it earns at most two
    // marks, each once:
    //  · making one letter the subject of one of the question's own equations
    //    (the first move of substitution). A line in both letters that is not
    //    a rearrangement of an equation the question gives has eliminated
    //    nothing, however true it is at the solution;
    //  · reaching the other unknown: the first verified line in that letter
    //    alone. Every such line says the same one thing — what that letter is
    //    — so `6y = 12`, `3y = 6`, `y = 2` is one finding written three ways,
    //    not three steps. A bare value with no working before it is a
    //    statement, not a derivation.
    const foreign = claim?.kind === 'equation' ? foreignLetters(claim.ast, meta) : [];
    if (foreign.length) {
      const names = [...variablesOf(claim.ast)];
      if (names.length !== 1) {
        if (isolatedOther || !subjectOfGiven(claim, given)) { row.reason = 'other-unknown'; return row; }
        isolatedOther = true;
        return credit();
      }
      const state = linearState(claim, names[0]);
      if (!state) { row.reason = 'other-unknown'; return row; }
      // A value the question itself prints for that letter (`x = 5`) is not found
      // by writing it another way (`x - 5 = 0`).
      if (given.map(c => linearState(c, names[0])).filter(Boolean).some(g => !linearStateAdvances(state, g))) { row.reason = 'restated'; return row; }
      if (otherFound.has(names[0])) { row.reason = 'repeat'; return row; }
      if (state.left === 0 && !counted.length) { row.reason = 'other-unknown'; return row; }
      // With nothing before it, a line in that letter alone must be what
      // eliminating leaves — whole multiples of the question's equations
      // added together. `2x = -14` on `6x + 3y = -60`, `4x - y = -22` is not:
      // it is the value of x doubled, as bare as `x = -7`.
      if (!counted.length && system && !eliminatedFromGiven(claim, given, system.variables)) { row.reason = 'other-unknown'; return row; }
      otherFound.add(names[0]);
      return credit();
    }
    // A final answer in a different spelling is still the same final answer,
    // not two independently demonstrated method criteria. This applies only
    // to single-root equations; branch and multi-root work retain their
    // separately authored verification.
    if (claim && isolatedFinalAnswer(claim, meta)) {
      // An unsupported statement of the final answer is not a derivation.
      // After a genuine preceding method step, however, the first isolated
      // root can complete an authored step criterion exactly once. Retelling
      // that same root as +0, *1 or another arithmetic spelling earns nothing.
      if (!counted.length && !(shownAuthoredEquation && oneStepLinearRoot(meta, given))) {
        row.reason = 'final-answer'; return row;
      }
      if (counted.length >= cap) { row.reason = 'cap'; return row; }
      if (counted.some(c => isolatedFinalAnswer(c, meta))) { row.reason = 'repeat'; return row; }
    }
    // A stated root. On a polynomial equation of degree two or more, a line
    // that is linear in the unknown pins it to one value, however it is
    // spelt: `x = 4`, `x - 4 = 0`, `2x = 8`, `8 = 2x`, `x/2 = 2`, `-x = -4`.
    // It is a root read off, and earns as one: only after the equation has
    // been solved — a factorisation, a completed square or the formula is
    // credited, or the question is itself given in one of those forms — and
    // once for each root. With nothing solved before it, it is a statement.
    // The quadratic formula with the equation's own discriminant under the
    // root is itself a stage of solving, once.
    // A verified `±` line gives every root at once (`x = (-15 ± 1)/2`): the
    // formula applied. The roots written out after it are read off it.
    if (statedRoots && !claim && l.coversAll === true && /±/.test(String(l.text))) {
      solvedStages.add('formula');
      row.stage = 'formula';
      return credit();
    }
    if (statedRoots && claim?.kind === 'equation') {
      const [vl, vr] = claimSides(claim);
      const lone = side => unwrapGroup(side)?.t === 'var' && unwrapGroup(side).v === meta.variable;
      const value = lone(vl) && !variablesOf(vr).size ? vr : lone(vr) && !variablesOf(vl).size ? vl : null;
      if (value && usesDiscriminant(value, [...given, ...counted], meta.variable)) {
        if (solvedStages.has('formula')) { row.reason = 'repeat'; return row; }
        solvedStages.add('formula');
        row.stage = 'formula';
        return credit();
      }
      const pinned = statedRootOf(claim, meta.variable);
      if (pinned !== null) {
        if (rootSweep) { row.reason = 'contradicted'; return row; }
        const solved = ['factorised', 'square', 'formula'].some(stage => solvedStages.has(stage)) || givenSolved;
        if (!solved) { row.reason = 'final-answer'; return row; }
        if (rootsRead.some(x => numsClose(x, pinned))) { row.reason = 'repeat'; return row; }
        rootsRead.push(pinned);
        row.stage = 'root';
        return credit();
      }
    }
    if (meta.kind === 'equation' && meta.variable && claim) {
      // Solving an equation is work on its unknown. A line that is true
      // whatever the unknown is (x + 1 = 1 + x) moves nothing on.
      if (silentOnUnknown(claim, meta.variable)) { row.reason = 'unrelated'; return row; }
      // A line with no letter in it earns a mark only as a check of a root —
      // see "Working with no letter in it". True arithmetic is not a method.
      if (letterFree(claim)) {
        const root = checkedRoot(claim, given, meta);
        if (root === null) { row.reason = 'unrelated'; return row; }
        if (falseArithmetic) { row.reason = 'contradicted'; return row; }
        if (checkedRoots.length) { row.reason = 'repeat'; return row; }
        checkedRoots.push(root);
        return credit();
      }
    }
    // On a plan, a line earns only as the proof of a stage. A true line that
    // proves none — a given copied from the question, arithmetic beside the
    // method, a value stated — is verified and earns nothing. A line true only
    // of the student's own earlier slip (`ecf`) earns its stage when the
    // rubric carries errors forward (`meta.ecf === 'method'`), never otherwise.
    // A supporting stage — the last term on the way to a sum — earns only
    // beside the method it supports: with no primary stage verified on the
    // page, the last term alone is the answer to a different question.
    if (meta.kind === 'plan') {
      if (!Number.isInteger(l.stage)) { row.reason = l.given ? 'restated' : l.ecf === true ? 'after-mistake' : 'unrelated'; return row; }
      if (l.ecf === true && meta.ecf !== 'method') { row.reason = 'after-mistake'; return row; }
      if (planStages[l.stage]?.supporting === true && !primaryShown) { row.reason = 'supporting'; return row; }
    }
    // An evidence plan (creditPerStage) carries one mark per verified stage:
    // a second line inside a stage already credited is the same criterion
    // shown again, however differently it is written.
    if (meta.kind === 'plan' && meta.creditPerStage === true && Number.isInteger(l.stage)) {
      if (creditedStages.has(l.stage)) { row.reason = 'repeat'; return row; }
      creditedStages.add(l.stage);
    }
    // A linear equation line earns a mark only when it stands further on than
    // the question and every line already credited. Equations that are not
    // linear in the unknown keep the written-duplicate rule above.
    // On an equation, a line that is not an equation (a bare `7`) states a
    // value; it derives nothing.
    if (meta.kind === 'equation' && claim && claim.kind === 'expression') { row.reason = 'final-answer'; return row; }
    // The answer itself, written with nothing before it, is a statement: the
    // inequality solved (`x > 6`) or the expression in its final form.
    // (Written under the question's own line it is the one step of a one-step
    // question, as `x = 2` is under `3x = 6`.)
    if (!counted.length && !restated && claim && statesTheAnswer(claim, meta, unknown)) { row.reason = 'final-answer'; return row; }
    const state = unknown ? linearState(claim, unknown) : null;
    // The same for the asked unknown of a pair: `y + 6 = 0` with nothing
    // before it is the answer stated, not y found by elimination.
    if (state && system && claim?.kind === 'equation' && !counted.length && !eliminatedFromGiven(claim, given, system.variables)) {
      row.reason = 'final-answer'; return row;
    }
    if (state) {
      const before = [...given, ...counted].map(c => linearState(c, unknown)).filter(Boolean);
      if (before.some(g => !linearStateAdvances(state, g))) { row.reason = 'repeat'; return row; }
    } else if (meta.kind === 'equation' && meta.variable && claim?.kind === 'equation') {
      // A line that is not linear in the unknown.
      // On a linear equation it moves nothing on: `L + m^2 = R + m^2`,
      // `(L)/(R) = 1`, `(L)^3 = (R)^3` are the question dressed up.
      if (linearQuestion) { row.reason = 'restated'; return row; }
      // Otherwise it earns as a recognised stage of solving — see "The stages
      // of solving an equation that is not linear" — and each stage once.
      const givenOwn = given.filter(c => {
        if (c.kind !== 'equation') return false;
        const names = variablesOf(c.ast);
        return names.size === 1 && names.has(meta.variable);
      });
      const stage = solvingStage(claim, meta.variable, givenOwn);
      if (!stage) { row.reason = 'restated'; return row; }
      if (solvedStages.has(stage)) { row.reason = 'repeat'; return row; }
      solvedStages.add(stage);
      row.stage = stage;
    }
    return credit();
  });
  // Rewriting the equation — expanding it, clearing it, putting it in standard
  // form — can be done without knowing how to solve it. With nothing solved
  // after it (no factorisation, square, formula, root or line of lower
  // degree), all the rewriting together is one mark.
  if (meta.kind === 'equation') {
    const REWRITING = ['expanded', 'cleared', 'standard'];
    const marked = vector.filter(row => row.mark > 0);
    const rewritten = marked.filter(row => REWRITING.includes(row.stage));
    if (rewritten.length > 1 && marked.length === rewritten.length) {
      for (const row of rewritten.slice(1)) { row.mark = 0; row.reason = 'rewriting'; counted.pop(); }
    }
  }
  const progress = counted.length;
  const awarded = Math.min(cap, progress);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const note = awarded > 0
    ? `${plural(awarded, 'mark')} for correct working: the final answer was wrong, but ${plural(progress, 'line')} of your working moved the solution on.`
    : restated
      ? 'No method marks: the lines that check out only restate the question. Marks come from steps that move the solution on.'
      : 'No method marks: correct working earns marks only when it moves the solution on, and this question carries a single mark for the answer.';
  // Where each mark not awarded went (ledger 3.6): explanation only, never credit.
  const lost = lostMarks(vector, allLines, meta);
  return { okLines: okLines.length, progressLines: progress, restatedLines: restated, awarded, note, lines: vector, lost, report: rep };
}
