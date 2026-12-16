// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · lines about the page's OWN functions and letters, judged against the page's own definitions (1 December 2026)
//
// `Let f(x) = 2x + 6` then `f'(x) = 2`, and `Let u = x^3 and v = x + 5` then `At x = 1: u = 1, v = 6, u' = 3, v' = 1`, are TRUE. They are not claims about the
// question's derivative, and the passes that read u′ = 3 as a function of x (styleProofs, integrationLines) crossed the second one: u′ = 3x² is 3 at x = 1.
// This pass runs FIRST on the displayed report (provedLines.js, and before integrationLines in markerOps.js) and settles such a line from calculusSteps.pageClaims:
// every clause true -> ticked, with the page's own definitions as the reason; a clause provably false (an exact derivative, a value that differs) -> crossed, naming
// the clause; anything undecidable (a name defined twice or never, a number claimed for a changing derivative with no point on the page) -> a note.
// Only open notes are touched. Display only: it returns a copy of the displayed report; no mark moves. Pure, deterministic, answer-blind (the prompt's letters only).
// ─────────────────────────────────────────────────────────────────────────────
import { pageClaims, exponentialPageContext, exponentialPageClaim } from './calculusSteps.js';

const knownOf = prompt => new Set(`${[...String(prompt ?? '').matchAll(/\$([^$]+)\$/g)].map(m => m[1]).join(' ')}`.replace(/\\[a-zA-Z]+/g, ' ').match(/(?<![A-Za-z])[A-Za-z](?![A-Za-z])/g) || []);
const variableOf = prompt => {
  const spans = [...String(prompt ?? '').matchAll(/\$([^$]+)\$/g)].map(m => m[1]).join(' ').replace(/\\[a-zA-Z]+/g, ' ');
  const letters = new Set(spans.match(/(?<![A-Za-z])[A-Za-z](?![A-Za-z])/g) || []);
  return letters.has('x') ? 'x' : letters.has('t') ? 't' : 'x';
};

/** @returns the same report when no line is settled, else a copy with the settled lines in place. `open(line, i)` says a line may take a new mark. */
export function pageClaimLines(q, report, open) {
  if (!report || !Array.isArray(report.lines)) return report;
  const brk = report.lines.findIndex(l => l?.status === 'break');
  const limit = brk >= 0 ? brk : report.lines.length;
  const ctx = { relation: 'derivative', variable: variableOf(q?.prompt), dependent: 'y', canonical: null, prompt: q?.prompt };
  const known = knownOf(q?.prompt);
  const texts = report.lines.map(l => String(l?.text ?? ''));
  const exponential = /^gen:(?:y11|y12|me11|me12)-/.test(String(q?.contentId ?? '')) ? exponentialPageContext(q.prompt) : null;
  let n = 0, exponentialBreak = false;
  const lines = report.lines.map((l, i) => {
    if (!l || exponentialBreak || i >= limit || !open(l, i) || l.unread || l.unreadable || !/=/.test(texts[i])) return l;
    let r = null;
    try { r = pageClaims(texts[i], ctx, texts.slice(0, i), known); } catch { r = null; }
    // The substitution proof depends on all prior context being readable:
    // an unread line may contain its definition or a hidden redefinition.
    if (!r && exponential && !report.lines.slice(0, i).some(p => !p || p.unread || p.unreadable)) {
      try { r = exponentialPageClaim(texts[i], exponential, texts.slice(0, i)); } catch { r = null; }
      if (r?.status === 'break') exponentialBreak = true;
    }
    if (!r) return l;
    if (r.status === 'ok' && r.says) {
      n++;
      return { text: l.text, status: 'ok', state: 'arithmetic', note: `${r.says}.`, valueChain: { rule: 'proved' }, fact: { kind: 'proved', proof: 'substitution-into-derivative', says: r.says, saysSegs: [{ t: 'text', v: r.says }], sentence: `${r.says}.` }, tickClass: 'substitution-into-derivative' };
    }
    if (r.status === 'break' && r.proven) {
      n++;
      const diagnosis = { code: 'derivative-check', title: 'This line does not check out', message: r.note, fix: 'Recheck this value against your own definition.', confidence: 'high' };
      return { text: l.text, status: 'break', state: 'wrong', note: r.note, diagnosis, fact: { kind: 'proved', proof: 'page-claim-false' } };
    }
    // a held note exists only to keep styleProofs and integrationLines (which read the page's u, v, w) from crossing a line they cannot judge; any other line is left exactly as it was
    if (r.status === 'note' && r.note && /(?<![A-Za-z])(?:[uvw]\s*['′=]|d[uvw]\s*\/)/.test(texts[i])) { n++; return { ...l, note: r.note, state: l.state || 'unverified', unverified: true, pageClaimHeld: true }; }
    return l;
  });
  if (!n) return report;
  return { ...report, lines };
}
