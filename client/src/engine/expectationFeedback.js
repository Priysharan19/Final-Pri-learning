// Display-only exact proof for an explicitly given finite mean and affine expectation.
// It does not read the answer key, change marks, infer missing bindings, or cross a line.
import { sameFraction } from './exact.js';
import { boundedProof, polynomialText, polyEqual, polyAtExact, rationalText } from './exactPolynomial.js';

const tidy = s => String(s ?? '').replace(/[−–]/g, '-').replace(/[×·]/g, '*').trim();
const numeric = /^[-+]?\d{1,8}(?:\.\d{1,8})?$/;
const expr = /^[\dXz+*/().\s-]+$/;
const readPoly = (s, v) => expr.test(s) ? polynomialText(s, v) : null;

function goalOf(prompt) {
  const p = tidy(prompt).replace(/\$([^$]+)\$/g, '$1');
  if (p.length > 240 || p.includes('$')) return null;
  const direct = /^[Gg]iven(?: that)?\s+E\(X\)\s*=\s*([-+]?\d{1,8}(?:\.\d{1,8})?)\s*,\s*[Ff]ind\s+E\(([^()]+)\)\.?$/.exec(p);
  // Current NSW generated affine-mean question; the variance is irrelevant.
  const alias = /^A random variable X has E\(X\)\s*=\s*([-+]?\d{1,8}(?:\.\d{1,8})?) and \\text\{Var\}\(X\)\s*=\s*\d{1,8}(?:\.\d{1,8})?\. Let Y\s*=\s*([^.!?]+)\. Find E\(Y\)\.$/.exec(p);
  const m = direct || alias;
  if (!m || !numeric.test(m[1])) return null;
  const mean = rationalText(m[1]), target = readPoly(m[2], 'X');
  if (!mean || !target || target.length !== 2 || target[1].n === 0n) return null;
  return { mean, target, value: polyAtExact(target, mean), alias: !!alias };
}

export function expectationFeedback(q, report, working, opts = {}) {
  if (q?.answerType !== 'numeric' || q._methodScheme || Array.isArray(q.boardScheme) ||
      !Array.isArray(report?.lines) || typeof working !== 'string' || opts.latex?.length || opts.gaps?.length) return report;
  return boundedProof(() => {
    const goal = goalOf(q.prompt);
    if (!goal) return report;
    const originals = working.split('\n').map(s => s.trim());
    if (originals.length > 20 || originals.some(s => !s || s.length > 160) ||
        originals.length !== report.lines.length || report.lines.some((l,i) => l?.text !== originals[i])) return report;
    const lines = report.lines.slice();
    let changed = false, inGoal = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.status === 'break' || l.unread || l.unreadable || l.ambiguous || l.candidate || l.context ||
          l.pageClaimHeld || l.state === 'unread' || l.read === 'conventional' || l.followsFromError) break;
      const t = tidy(l.text);
      const given = /^E\(X\)\s*=\s*(.+)$/.exec(t);
      const target = /^E\(([^()]+)\)\s*=\s*(.+)$/.exec(t);
      const continuation = /^=\s*(.+)$/.exec(t);
      let state, note;
      if (given && !inGoal && i === 0 && numeric.test(given[1].trim()) &&
          sameFraction(rationalText(given[1]), goal.mean)) {
        state = 'given'; note = 'Restates the expected value given in the question.';
      } else if (target && (goal.alias && target[1] === 'Y' || polyEqual(readPoly(target[1], 'X'),goal.target))) {
        const rhs = target[2];
        // E(X) is a single symbolic mean, never a product of E and X.
        const symbolic = rhs.replace(/E\(X\)/g, 'z');
        if (rhs.includes('E(X)') && !rhs.includes('z') && polyEqual(readPoly(symbolic, 'z'), goal.target)) {
          state = 'verified'; note = 'Linearity of expectation: multiply the given mean by the coefficient and add the constant.';
        } else if (expr.test(rhs) && !/[Xz]/.test(rhs)) {
          const value = rationalText(rhs);
          if (value && sameFraction(value, goal.value)) {
            state = 'verified'; note = 'This equals the affine expectation calculated from the given mean.';
          }
        }
        if (state) inGoal = true;
      } else if (continuation && inGoal && expr.test(continuation[1]) && !/[Xz]/.test(continuation[1])) {
        const value = rationalText(continuation[1]);
        if (value && sameFraction(value,goal.value)) {
          state = 'verified'; note = 'This is the exact value of the expectation from the preceding verified work.';
        }
      }
      // Unknown or contradictory work terminates this proof, even when a later
      // value happens to equal the goal. Other independent engine ticks stand.
      if (!state) break;
      if (l.status === 'note' && (l.state === undefined || l.state === 'unverified') && !l.restates) {
        lines[i] = { text:l.text, status:'ok', state, note, ...(state === 'given' ? { restates:true } : {}), fact:{kind:'proved',proof:'affine-expectation'} };
        changed = true;
      }
    }
    return changed ? {...report,lines} : report;
  }) ?? report;
}
