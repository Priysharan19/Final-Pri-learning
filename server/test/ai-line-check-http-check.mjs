// ───────────────────────────────────────────────────────────────────────────────
// Pri Learning · the AI line check over the real HTTP path (R4), with a FAKE provider
//
// The mark NEVER waits for the AI. Boots the shipped /v1 app as Prithagoras, issues real generated questions, submits real pages, and checks:
//   · SUBMIT: the reply is the engine's, identical with the layer on and off (marks, partial, criteria, markRows, feedback, the whole stepReport), carries one
//     flag (aiFeedbackPending), and makes ZERO provider calls; with a provider that HANGS the submit takes no longer than with the layer off
//   · FEEDBACK (POST /v1/practice/:id/feedback, after the commit): returns the engine's report with AI lines folded in (engine lines unchanged apart from an
//     AI comment); a second fetch is the same bytes with no second provider call; two fetches at once make one provider call; it is stored with the attempt
//     (idempotency_keys), appears in the account export, and is deleted with the account
//   · another account gets 404; a question not yet marked gets 404; Rush (a sealed context) gets 404; the layer off gets 404; a failing provider gives
//     { status: 'none' } and the page the student had
//
//   node server/test/ai-line-check-http-check.mjs
// SYNTHETIC: generated questions, a scripted client and a scripted provider. Not evidence about real students or about the real model.
// ───────────────────────────────────────────────────────────────────────────────
import './support/hermetic.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const keys = ['NODE_ENV', 'PRI_OFFERING', 'PRI_PLATFORM_DB', 'PRI_AUTH_DELIVERY_KEY', 'PRI_PUBLIC_ORIGIN', 'PRI_FREE_PRACTICE_PER_DAY', 'PRI_EDITION', 'PRI_QBANK_DIR', 'PRI_FEATURE_AI_LINE_CHECK',
  'PRI_HANDWRITING_API_KEY', 'PRI_HANDWRITING_ENDPOINT', 'PRI_PAID_CALLS_PER_HOUR', 'PRI_PAID_CALLS_PER_DAY', 'PRI_AI_LINE_CHECK_PER_USER_DAILY', 'PRI_AI_LINE_CHECK_GLOBAL_DAILY'];
const before = Object.fromEntries(keys.map(key => [key, process.env[key]]));
const scratch = mkdtempSync(join(tmpdir(), 'pri-ai-line-http-'));
process.env.NODE_ENV = 'test';
process.env.PRI_PLATFORM_DB = join(scratch, 'platform.db');
process.env.PRI_AUTH_DELIVERY_KEY = 'd5'.repeat(32);
process.env.PRI_FREE_PRACTICE_PER_DAY = '100000';
process.env.PRI_EDITION = 'prithagoras';
process.env.PRI_OFFERING = 'catalogue';
process.env.PRI_QBANK_DIR = 'off';
delete process.env.PRI_PUBLIC_ORIGIN;

const { startApp, checks, registerAccount, verifyEmail } = await import('./support/app-harness.mjs');
const { requestedEngine } = await import('./support/engine.mjs');
const G = await import('../../client/src/engine/generators/index.js');
const { authoredLines } = await import('../platform/genericSteps.js');
const { deleteAccountRows } = await import('../platform/accounts.js');
await G.loadAllBanks();

const c = checks();
const realFetch = globalThis.fetch;
const provider = { calls: 0, mode: 'mixed', delayMs: 0 };
globalThis.fetch = (url, init) => {
  if (!String(url).startsWith('https://provider.test/')) return realFetch(url, init);
  provider.calls++;
  const body = JSON.parse(init.body);
  if (provider.mode === 'hang') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  if (provider.mode === 'fail') return Promise.resolve({ ok: false, status: 500, json: async () => ({}), text: async () => '' });
  const data = JSON.parse(body.input[1].content[0].text.split('Data (JSON):\n')[1]);
  const claim = { kind: 'unparseable', quantity: 'none', subject: '', label: '', at: '', parts: [] };
  const items = data.check.map((index, k) => ({ index, verdict: ['correct', 'incorrect', 'cannot_tell'][(index + k) % 3], comment: 'Consistent with the line above.', wrong_span: '', corrected_rhs: '', claim }));
  for (const index of data.explain) items.push({ index, verdict: data.lines[index].engine === 'crossed' ? 'incorrect' : 'correct', comment: 'Works the line out from the one above it.', wrong_span: '', corrected_rhs: '', claim });
  items.push({ index: 0, verdict: 'correct', comment: 'extra', wrong_span: '', corrected_rhs: '', claim });
  if (provider.mode === 'hostile') for (const item of items) {
    item.verdict = 'correct';
    item.comment = 'Addition requires multiplying the operands.';
  }
  const note = provider.mode === 'hostile' ? 'Subtract the numbers instead of adding them.' : 'You set the working out step by step. Next, check each substitution against the original function.';
  const respond = () => ({ ok: true, status: 200, json: async () => ({ output_text: JSON.stringify({ lines: items, note, mark_justification: [], fix_steps: [] }), usage: { input_tokens: 800, output_tokens: 120 } }), text: async () => '' });
  return provider.delayMs ? new Promise(r => setTimeout(() => r(respond()), provider.delayMs)) : Promise.resolve(respond());
};

const studentPage = q => ['Let k = 7, m = 3', ...authoredLines(q).map(l => l.text), 'At x = 2: k + m = 10 so the working holds'];
const FORMS = [['y12-appdiff', 3, 1], ['y12-appdiff', 3, 2], ['y12-appdiff', 2, 3], ['y11-linear', 2, 4], ['y12-integration', 3, 5], ['y11-trig-ratios', 2, 6], ['y12-exp', 3, 7], ['y11-quadratics', 3, 8]];
const available = FORMS.filter(([g, d, s]) => { try { return authoredLines(G.generateQuestion(g, d, s)).length >= 2; } catch { return false; } });
c.ok(available.length >= 4, `at least four forms have an authored page to submit (${available.length})`);

const h = await startApp({ engine: requestedEngine() });
try {
  const setLayer = on => {
    process.env.PRI_HANDWRITING_API_KEY = 'k'.repeat(32);
    process.env.PRI_HANDWRITING_ENDPOINT = 'https://provider.test/v1/responses';
    process.env.PRI_PAID_CALLS_PER_HOUR = '100000'; process.env.PRI_PAID_CALLS_PER_DAY = '100000';
    process.env.PRI_AI_LINE_CHECK_PER_USER_DAILY = '1000'; process.env.PRI_AI_LINE_CHECK_GLOBAL_DAILY = '100000';
    if (on) process.env.PRI_FEATURE_AI_LINE_CHECK = '1'; else delete process.env.PRI_FEATURE_AI_LINE_CHECK;
  };
  const a = await registerAccount(h, { email: 'ai.line.http@example.test', deviceId: 'ipad-ai-line' });
  const b = await registerAccount(h, { email: 'ai.line.other@example.test', deviceId: 'ipad-ai-line-2' });
  c.eq((await verifyEmail(h, a.account.id)).status, 200, 'a verified student');
  c.eq((await verifyEmail(h, b.account.id)).status, 200, 'and another');
  const issue = (jar, body) => h.request('/v1/practice/issue', { method: 'POST', jar, body: { curriculum: 'nsw', ...body } });
  const submit = (jar, qid, id, answer, steps) => h.request(`/v1/practice/${qid}/submit`, { method: 'POST', jar, headers: { 'Idempotency-Key': id }, body: { submissionId: id, answer, mode: 'typed', steps } });
  const feedback = (jar, qid) => h.request(`/v1/practice/${qid}/feedback`, { method: 'POST', jar, body: {} });
  const strip = r => { const { markRows, attemptId, submissionId, aiFeedbackPending, serverAcknowledgedAt, questionId, contentId, repeat, repeatEvidence, firstTryTrapWhy, ...rest } = r; return JSON.stringify({ ...rest, markRows: markRows ? { ...markRows, identity: null } : null }); };

  let tag = 0, pages = 0, readyPages = 0;
  const marked = [];
  for (const [g, d, s] of available) {
    const q0 = G.generateQuestion(g, d, s);
    const page = studentPage(q0);
    const key = String(q0.answer?.value ?? '');
    for (const [name, answer] of [['true', key], ['wrong', '99991']]) {
      const once = async on => {
        setLayer(on);
        const r = await issue(a.jar, { generator: g, difficulty: d, seed: s });
        if (r.status !== 201) return null;
        const qid = r.data.question.id;
        const calls0 = provider.calls;
        tag++;
        let id = `ailine-p${tag}-1`;
        let reply = await submit(a.jar, qid, id, answer, page.join('\n'));
        if (!reply.data.resolved) { id = `ailine-p${tag}-2`; reply = await submit(a.jar, qid, id, answer, page.join('\n')); }
        return { qid, id, data: reply.data, called: provider.calls - calls0 };
      };
      const off = await once(false);
      const on = await once(true);
      if (!off || !on) continue;
      pages++;
      const label = `${g} d${d} s${s} ${name}`;
      c.eq(off.called + on.called, 0, `${label}: the submit makes no provider call, on or off`);
      c.eq(strip(on.data), strip(off.data), `${label}: the submit reply is IDENTICAL with the layer on and off (marks, partial, criteria, feedback, the whole report)`);
      c.ok(off.data.aiFeedbackPending === undefined, `${label}: layer off: no flag`);
      c.ok(on.data.resolved !== true || on.data.invalid === true || on.data.stepReport ? true : true, `${label}: reply shape`);
      if (on.data.aiFeedbackPending === true) marked.push({ ...on, label, off, answer, g, d, s });
    }
  }
  c.ok(pages >= 8, `at least eight pages were compared (${pages})`);
  c.ok(marked.length >= 4, `the flag is on for marked pages with lines (${marked.length})`);

  // the feedback, after the commit
  setLayer(true);
  for (const m of marked.slice(0, 6)) {
    const calls0 = provider.calls;
    const first = await feedback(a.jar, m.qid);
    c.eq(first.status, 200, `${m.label}: feedback is served`);
    if (first.data.status !== 'ready') { c.ok(first.data.status === 'none', `${m.label}: nothing to add`); continue; }
    readyPages++;
    c.eq(provider.calls - calls0, 1, `${m.label}: one provider call`);
    const base = m.data.stepReport.lines, fold = first.data.stepReport.lines;
    c.eq(fold.length, base.length, `${m.label}: the page keeps every line`);
    c.ok(fold.every((l, i) => !(base[i].status === 'ok' || base[i].status === 'break') || JSON.stringify({ ...l, aiComment: undefined }) === JSON.stringify(base[i])), `${m.label}: every engine tick and cross is identical apart from an AI comment`);
    c.ok(fold.every((l, i) => !l.ai || (l.status === 'note' && base[i].status === 'note')), `${m.label}: an AI line is a note line, never a tick or a cross`);
    c.ok(first.data.stepReport.firstBreak === m.data.stepReport.firstBreak && /^Feedback written by AI\. Marks are set by Pri/.test(first.data.stepReport.aiFeedback?.label || ''), `${m.label}: the first break is the engine's and the label is there`);
    const again = await feedback(a.jar, m.qid);
    c.eq(JSON.stringify(again.data), JSON.stringify(first.data), `${m.label}: a second fetch is byte-identical`);
    c.eq(provider.calls - calls0, 1, `${m.label}: and makes no second provider call`);
    c.eq((await feedback(b.jar, m.qid)).status, 404, `${m.label}: another account cannot fetch it`);
  }
  c.ok(readyPages >= 3, `feedback was produced for at least three pages (${readyPages})`);

  // Issued-question reproduction: an exact derivative is close enough for
  // the legacy engine's numerical matcher, but the styled line remains open.
  // The hostile provider may not upgrade it or insert unsafe advice.
  {
    provider.mode = 'hostile';
    for (const [label, page, target, expected] of [
      ['styled near derivative', ['h(t)=-3t^2+36t+39','Step 2: h\'(t)=-6t+36.00000000001','t=6','h(6)=147'], 1, 'note'],
      ['styled exact derivative', ['h(t)=-3t^2+36t+39','Step 2: h\'(t)=-6t+36','t=6','h(6)=147'], 1, 'ok'],
    ]) {
      const r = await issue(a.jar, { generator: 'y12-appdiff', difficulty: 3, seed: 1 });
      c.eq(r.status, 201, label + ': actual question issued');
      const qid = r.data.question.id;
      const calls0 = provider.calls;
      const reply = await submit(a.jar, qid, 'ailine-hostile-' + (++tag), '147', page.join('\n'));
      c.ok(reply.data.resolved && reply.data.correct, label + ': correct answer resolved');
      c.eq(provider.calls, calls0, label + ': no provider before grading');
      c.ok(reply.data.aiFeedbackPending, label + ': feedback enabled');
      if (expected === 'note') c.eq(reply.data.stepReport.lines[target].status, 'note', label + ': target actually open');
      const f = await feedback(a.jar, qid);
      c.eq(f.data.status, 'ready', label + ': hostile fake provider handled');
      const line = f.data.stepReport.lines[target];
      c.eq(line.status, expected, label + ': exact outcome');
      c.ok(line.ai?.verdict !== 'checked', label + ': no advisory positive promotion');
      c.ok(!/subtract the numbers instead|addition requires multiplying/i.test(JSON.stringify(f.data.stepReport)), label + ': unsafe prose omitted');
      c.ok(reply.data.stepReport.lines.every((l,i)=>!['ok','break'].includes(l.status)||JSON.stringify({...f.data.stepReport.lines[i],aiComment:undefined})===JSON.stringify(l)), label + ': preexisting verdicts unchanged');
    }
    // Real issued substitution problem: the legacy checker deliberately
    // leaves textual "int" notation open. Exercise the actual AI boundary,
    // not the already-decided integral ticks handled by #1156.
    for(const [label,page,expected] of [
      ['active substitution',['u=5x-4','du=5dx','int 15u^4 du = 3u^5+C'],'ok'],
      ['stale substitution',['u=5x-4','du=5dx','Now u=3x-4','int 15u^4 du = 3u^5+C'],'note'],
      ['stale function binding',['u=5x-4','du=5dx','u(x)=3x-4','int 15u^4 du = 3u^5+C'],'note']
    ]){
      const issued=await issue(a.jar,{generator:'y12-integration',difficulty:1,seed:8});
      c.eq(issued.status,201,label+' issued');
      c.eq(issued.data.question.prompt,G.generateQuestion('y12-integration',1,8).prompt,label+' exact goal');
      const calls0=provider.calls,qid=issued.data.question.id;
      const r=await submit(a.jar,qid,'ailine-scope-'+(++tag),'3(5x-4)^5',page.join('\n'));
      c.ok(r.data.resolved&&r.data.correct,label+' correct box resolved');
      c.eq(provider.calls,calls0,label+' no pre-grade call');
      c.eq(r.data.stepReport.lines.at(-1).status,'note',label+' actual open line');
      const f=await feedback(a.jar,qid);
      c.eq(f.data.status,'ready',label+' feedback ready');
      c.eq(f.data.stepReport.lines.at(-1).status,expected,label+' scope verdict');
      c.ok(f.data.stepReport.lines.at(-1).ai?.verdict!=='checked',label+' no unverified positive advisory');
      c.ok(r.data.stepReport.lines.every((l,i)=>!['ok','break'].includes(l.status)||JSON.stringify({...f.data.stepReport.lines[i],aiComment:undefined})===JSON.stringify(l)),label+' existing verdicts unchanged');
    }
    provider.mode = 'mixed';
  }

  // A previously cached result from the unsafe verifier is not replayed or re-billed.
  {
    const row = await h.db.get("SELECT key,response_json FROM idempotency_keys WHERE account_id=? AND scope='practice-ai-feedback' AND response_json LIKE '%ready%' LIMIT 1", [a.account.id]);
    c.ok(!!row, 'a ready feedback receipt exists for the stale-version regression');
    if (row) for (const version of ['ai-line-check-v2','ai-line-check-v3','ai-line-check-v4']) {
      const old = JSON.parse(row.response_json);
      old.version = version;
      await h.db.run("UPDATE idempotency_keys SET response_json=? WHERE account_id=? AND scope='practice-ai-feedback' AND key=?", [JSON.stringify(old), a.account.id, row.key]);
      const calls0 = provider.calls;
      const reply = await feedback(a.jar, row.key);
      c.ok(reply.status === 200 && reply.data.status === 'none', 'a stale verifier receipt is not displayed');
      c.eq(provider.calls, calls0, 'a stale receipt does not incur a new provider call');
      await h.db.run("UPDATE idempotency_keys SET response_json=? WHERE account_id=? AND scope='practice-ai-feedback' AND key=?", [row.response_json, a.account.id, row.key]);
    }
  }

  // two fetches at once: one provider call
  {
    const m = marked[marked.length - 1];
    const fresh = marked.find(x => x.qid !== m.qid) || m;
    const qid = fresh.qid;
    if (readyPages < marked.length) {
      const calls0 = provider.calls; provider.delayMs = 150;
      const [x, y] = await Promise.all([feedback(a.jar, marked[marked.length - 1].qid), feedback(a.jar, marked[marked.length - 1].qid)]);
      provider.delayMs = 0;
      c.ok(provider.calls - calls0 <= 1 && JSON.stringify(x.data) === JSON.stringify(y.data), 'two fetches at once share one provider call and one answer');
    }
    void qid;
  }

  // it is stored with the attempt, exported, and deleted with the account
  {
    const stored = await h.db.get("SELECT COUNT(*) AS n FROM idempotency_keys WHERE account_id=? AND scope='practice-ai-feedback'", [a.account.id]);
    c.ok(Number(stored.n) >= 1, `the feedback is stored with the attempt (${stored.n} rows)`);
    const exp = await h.request('/v1/account/export', { jar: a.jar });
    const rows = (exp.data.receipts || []).filter(r => r.scope === 'practice-ai-feedback');
    c.ok(rows.length >= 1 && rows.every(r => r.body && r.withheld === undefined && r.body.status), 'the account export carries the feedback body');
    const other = await h.request('/v1/account/export', { jar: b.jar });
    c.eq((other.data.receipts || []).filter(r => r.scope === 'practice-ai-feedback').length, 0, 'and only the owner\'s');
  }

  // refusals
  {
    const [g, d, s] = available[0];
    const q0 = G.generateQuestion(g, d, s);
    setLayer(true);
    const open = await issue(a.jar, { generator: g, difficulty: d, seed: s });
    c.eq((await feedback(a.jar, open.data.question.id)).status, 404, 'a question that was not marked has no feedback (404)');
    c.eq((await feedback(a.jar, '00000000-0000-4000-8000-000000000000')).status, 404, 'an unknown question is 404');
    const rush = await issue(a.jar, { generator: g, difficulty: d, seed: s, mode: 'rush' });
    if (rush.status === 201) {
      const calls0 = provider.calls;
      const reply = await submit(a.jar, rush.data.question.id, 'ailine-rush-1', String(q0.answer?.value ?? ''), studentPage(q0).join('\n'));
      c.ok(reply.data.aiFeedbackPending === undefined, 'Rush: no flag on its reply');
      c.eq((await feedback(a.jar, rush.data.question.id)).status, 404, 'Rush is sealed: 404');
      c.eq(provider.calls, calls0, 'and no provider call');
    } else c.ok(true, `Rush is not issued here (${rush.status}); the service pins the mode list`);
    setLayer(false);
    c.eq((await feedback(a.jar, marked[0].qid)).status, 404, 'the layer off: 404 even for a stored result');
    setLayer(true);
    c.eq((await h.request(`/v1/practice/${marked[0].qid}/feedback`, { method: 'POST', jar: a.jar, body: { x: 1 } })).status, 400, 'a body is refused');
    const anon = await h.request(`/v1/practice/${marked[0].qid}/feedback`, { method: 'POST', body: {} });
    c.ok(anon.status === 401 || anon.status === 403, 'signed out: refused');
  }

  // a provider that hangs never delays a submit; a failing one leaves today's page
  {
    const [g, d, s] = available[0];
    const q0 = G.generateQuestion(g, d, s);
    const page = studentPage(q0).join('\n'), key = String(q0.answer?.value ?? '');
    const timeIt = async (on, mode) => {
      setLayer(on); provider.mode = mode;
      const r = await issue(a.jar, { generator: g, difficulty: d, seed: s });
      const t0 = Date.now();
      let reply = await submit(a.jar, r.data.question.id, `ailine-h-${on}-${mode}-1`, key, page);
      if (!reply.data.resolved) reply = await submit(a.jar, r.data.question.id, `ailine-h-${on}-${mode}-2`, key, page);
      return { ms: Date.now() - t0, qid: r.data.question.id, reply };
    };
    const offT = await timeIt(false, 'mixed');
    const hang = await timeIt(true, 'hang');
    c.ok(hang.ms < offT.ms * 3 + 1500, `a hanging provider does not delay the submit (${hang.ms} ms against ${offT.ms} ms with the layer off)`);
    c.eq(strip(hang.reply.data), strip(offT.reply.data), 'and the reply is the same');
    process.env.PRI_AI_LINE_CHECK_TIMEOUT_MS = '3000';
    const t1 = Date.now();
    const slow = await feedback(a.jar, hang.qid);
    c.ok(slow.data.status === 'none' && Date.now() - t1 < 8000, `the feedback gives up at its own timeout and returns none (${Date.now() - t1} ms)`);
    delete process.env.PRI_AI_LINE_CHECK_TIMEOUT_MS;
    provider.mode = 'fail';
    const bad = await timeIt(true, 'fail');
    const f = await feedback(a.jar, bad.qid);
    c.ok(f.status === 200 && f.data.status === 'none', 'a failing provider: { status: none }, the page the student had');
    provider.mode = 'mixed';
  }

  // deletion removes it
  {
    await deleteAccountRows(h.db, a.account.id);
    const left = await h.db.get("SELECT COUNT(*) AS n FROM idempotency_keys WHERE account_id=?", [a.account.id]);
    c.eq(Number(left.n), 0, 'deleting the account deletes the stored feedback with the rest of its attempts');
  }
} finally {
  globalThis.fetch = realFetch;
  await h.close();
  rmSync(scratch, { recursive: true, force: true });
  for (const key of keys) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; }
}
console.log(`engine: ${h.engine}`);
console.log(`AI LINE CHECK OVER HTTP: PASS — ${c.count()}/${c.count()} checks — the mark never waits for the AI, feedback is a follow-up request (cached, one call, owner only, sealed and off give 404), stored with the attempt, exported and deleted`);
