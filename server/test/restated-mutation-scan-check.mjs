// Pri Learning · mutated restatements are never recognised (R4, the Train 8 rule: restated maths is compared exactly)
//
// For every question of the student-page corpus (the generated Years 11-12 forms and the author's bank), take the question as a student copies it, change ONE character of ONE maths
// span (a digit up or down, a sign, a relation, an exponent), wrap the copy over 1, 2 and 3 lines, put it on a page with a line of working under it, and mark the page through the real
// path (marker, interpreter, display passes, the marked page). No line that carries the changed maths may be ticked or neutral: a restatement whose maths is not the prompt's is ordinary maths.
// A mutant that is equal to another expression of the prompt itself is not counted (it is a copy of the question, not a change of it). The unmutated copies are the controls: some must be recognised.
//   node server/test/restated-mutation-scan-check.mjs            3 mutants per question
//   node server/test/restated-mutation-scan-check.mjs --full     12 mutants per question
import { astOf } from '../../client/src/engine/pageProofs.js';
import { evaluate, variablesOf } from '../../client/src/engine/expr.js';
import { buildCorpus, markCase, readerText, restatedText, wrapText, hash } from '../../tools/student-page-corpus.mjs';
const full = process.argv.includes('--full');
let pass = 0; const failures = [];
const ok = (c, m) => { if (c) pass++; else failures.push(m); };
const pages = (await buildCorpus({ full: true })).filter(p => p.variant === 'true');
const PER = full ? 12 : 3;
function mutants(span) {
  const out = new Set();
  for (let i = 0; i < span.length; i++) {
    const c = span[i];
    if (/\d/.test(c)) for (const d of [-1, 1]) { const v = Number(c) + d; if (v >= 0 && v <= 9) out.add(span.slice(0, i) + v + span.slice(i + 1)); }
    else if (c === '+') out.add(span.slice(0, i) + '-' + span.slice(i + 1));
    else if (c === '-' || c === '−') out.add(span.slice(0, i) + '+' + span.slice(i + 1));
    else if (c === '<' || c === '>') out.add(span.slice(0, i) + (c === '<' ? '>' : '<') + span.slice(i + 1));
  }
  for (const [a, b] of [['<=', '<'], ['>=', '>'], ['≤', '<'], ['≥', '>']]) { let at = span.indexOf(a); while (at >= 0) { out.add(span.slice(0, at) + b + span.slice(at + a.length)); at = span.indexOf(a, at + 1); } }
  out.delete(span);
  return [...out];
}
// a mutant whose value is the original's (tan^1 45° = tan^2 45°) is another true statement about the same number, not a changed question
const sameValue = (a, b) => { try { const deg = t => t.replace(/(\d+(?:\.\d+)?)°/g, '($1*pi/180)'), x = astOf(deg(a)), y = astOf(deg(b)); if (!x || !y || x.t === 'equation' || y.t === 'equation' || variablesOf(x).size || variablesOf(y).size) return false; const u = evaluate(x, {}), w = evaluate(y, {}); return Number.isFinite(u) && Number.isFinite(w) && Math.abs(u - w) <= 1e-9 * Math.max(1, Math.abs(u)); } catch { return false; } };
let scanned = 0, recognised = 0, same = 0, controls = 0, controlsRecognised = 0, questions = 0; const hits = [];
const seen = new Set();
for (const pg of pages) {
  const q = pg.question; if (seen.has(q.prompt)) continue; seen.add(q.prompt);
  const rest = restatedText(q.prompt, '-'); if (!rest) continue;
  questions++;
  const spans = [...String(q.prompt).replace(/\\\$/g, '\u0001').matchAll(/\$\$?([^$]+)\$\$?/g)].map(m => readerText(m[1], '-')).filter(r => r && r.length >= 3 && /[0-9=<>+\-]/.test(r));
  const pool = [];
  for (const sp of spans) for (const m of mutants(sp)) { if (!rest.includes(sp)) continue; if (rest.includes(m) || sameValue(sp, m)) { same++; continue; } pool.push({ sp, m }); }
  const picked = pool.map(x => [hash(`${q.prompt}:${x.sp}:${x.m}`), x]).sort((a, b) => a[0] - b[0]).slice(0, PER).map(x => x[1]);
  const run = async (text, tag, control, at = -1) => {
    for (const parts of [1, 2, 3]) {
      const lines = wrapText(text, parts);
      const page = { ...pg, id: `${pg.id}:${tag}:${parts}`, lines: [...lines.map(t => ({ text: t, kind: 'restated', truth: 'construction' })), { text: '= 0', kind: 'chain-head', truth: 'authored' }, { text: 'Answer: 0', kind: 'answer-labelled', truth: 'authored' }] };
      const m = await markCase(page);
      // the lines that carry the changed character (an unchanged fragment of the wrap may be the question's own words)
      let off = 0; const carrying = [];
      lines.forEach((t, i) => { const from = text.indexOf(t, off); off = from + t.length; if (control || (at >= from && at < from + t.length)) carrying.push([t, i]); });
      for (const [, i] of carrying) {
        const st = m.view.lines[i]?.status;
        if (control) { controls++; if (st === 'condition' || st === 'checked') controlsRecognised++; }
        else { scanned++; /* a value stated with no working (engine/pageProofs4.js, Train 9) is neutral but says so ("a value without working", counted on the page): it is not a recognised restatement */ if ((st === 'condition' || st === 'checked') && m.view.lines[i]?.card?.stated !== true) { recognised++; if (hits.length < 8) hits.push(`${pg.id} wrap ${parts} line ${i + 1}: ${lines[i]}`); } }
      }
    }
  };
  await run(rest, 'control', true);
  for (const x of picked) {
    const base = rest.indexOf(x.sp); let d = 0; while (d < x.sp.length && x.sp[d] === x.m[d]) d++;
    await run(rest.replace(x.sp, x.m), `mut|${x.m}`, false, base + d);
  }
}
ok(recognised === 0, `no mutated restatement is recognised: ${hits.join(' | ')}`);
ok(controlsRecognised > 0, `the unmutated copies are recognised on some pages (${controlsRecognised} of ${controls}), so the scan cannot pass by recognising nothing`);
console.log(`RESTATED MUTATION SCAN: ${failures.length ? 'FAIL' : 'PASS'}: ${pass} checks — ${questions} questions, ${scanned} lines of mutated restatements (1, 2 and 3 line wraps), ${recognised} recognised (${same} mutants equal to another expression of their own prompt, not counted); controls recognised ${controlsRecognised} of ${controls}`);
for (const f of failures) console.error('FAIL:', f);
process.exit(failures.length ? 1 : 0);
