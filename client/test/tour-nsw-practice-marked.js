// Pri Learning · a Prithagoras NSW student's practice is issued and marked by the server.
//
// The device used to ask every question for the India course, so on a
// Prithagoras server (which issues only NSW) a signed-in NSW student only ever
// got drafts: "opened without a connection to Pri, so it cannot be marked",
// with no Submit. This tour builds the Prithagoras client, serves it from the
// real platform server on PRI_EDITION=prithagoras, signs a student up on the
// card, makes them NSW Year 10, and proves in Chromium:
//   · Practice shows a question the SERVER issued (no draft notice), with Submit;
//   · the issue request named the NSW course;
//   · the right final answer (read from the server's sealed copy at the test's
//     desk) is submitted and the SERVER marks it correct (authoritative).
// The request shape is pinned in Node by practice-course-request-check.mjs.
//
// Usage: node client/test/tour-nsw-practice-marked.js

import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startOnlinePlatform } from './support/online-session.mjs';
import { createVerifiedProfile, switchSyllabus } from './support/verified-onboarding.mjs';

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EDITION = 'prithagoras';
const MAX_SKIPS = 12;
// A Year 10 chapter whose every cell the Prithagoras server issues
// (server/platform/nswBanks.js), so the tour never depends on which chapter the
// device draws. y10-compound is not banked yet: a student there still gets drafts.
// owner decision, 19 Nov 2026: Prithagoras offers Years 11 and 12 only, so this walk is a Year 11 student on a Year 11 subtopic.
const CHAPTER = 'y11-explog';

let pass = 0;
const failures = [];
const check = (name, condition, detail = '') => {
  if (condition) pass++; else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${condition ? '✓' : '✗'} ${name}${condition || !detail ? '' : ` — ${detail}`}`);
};

function build() {
  const out = mkdtempSync(join(tmpdir(), 'pri-nsw-practice-'));
  const vite = join(CLIENT, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: CLIENT, encoding: 'utf8', env: { ...process.env, PRI_EDITION: EDITION } });
  if (result.status !== 0 || !existsSync(join(out, 'index.html'))) throw new Error(`the ${EDITION} build failed:\n${result.stdout || ''}${result.stderr || ''}`);
  return out;
}

let dist = null;
let platform = null;
let browser = null;
// A hang is a failure that names where it stopped, never a silent 20-minute
// shard timeout (two CI runs of 18 Nov 2026 stopped after the first check with
// no output). The stage is updated as the tour moves on.
let stage = 'build';
const STALL_MS = 240000;
const stall = setTimeout(() => {
  console.log(`NSW PRACTICE MARKED TOUR: FAIL — the tour stalled for ${STALL_MS / 1000}s at stage "${stage}" (${pass} checks had passed)`);
  process.exit(1);
}, STALL_MS);
stall.unref();
try {
  dist = build();
  const features = JSON.parse(readFileSync(join(dist, 'features.json'), 'utf8'));
  check('the build under test is the Prithagoras build', features.edition === EDITION, JSON.stringify(features.edition));
  stage = 'start the platform server';
  platform = await startOnlinePlatform({ dist, env: { PRI_EDITION: EDITION } });
  stage = 'launch the browser';
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  const online = platform.session(ctx, page);
  const issueBodies = [];
  const issueRequests = [];
  // An issue request the browser itself cancelled (the onboarding pre-fetch cut
  // off by the navigation to /practice) never reached a server verdict: it has
  // no response to await, and awaiting one waits for ever.
  const cancelled = new Set();
  page.on('requestfailed', request => {
    if (/abort|cancel/i.test(request.failure()?.errorText || '')) cancelled.add(request);
  });
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/practice/issue') {
      issueRequests.push(request);
      try { issueBodies.push(JSON.parse(request.postData() || '{}')); } catch { issueBodies.push(null); }
    }
  });

  stage = 'open the app';
  await page.goto(platform.origin, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.auth-wrap, .shell', { timeout: 30000 });
  stage = 'create the verified profile';
  await createVerifiedProfile(page, platform, { name: 'NSW Practice Student', year: 11, fromPicker: await page.getByTestId('picker-create-account').count() > 0 });
  stage = 'switch the syllabus';
  await switchSyllabus(page, platform, { course: 'nsw', year: 11 });
  // Since E3 a Prithagoras sign-up is an NSW profile from the start, so EVERY
  // issue request this page makes names NSW and the server issues every one.
  // (Counting only from the switch missed the run where the first question was
  // issued before it and resumed after: no new request, an empty list.)

  stage = 'open practice and find an issued typed question';
  await page.goto(`${platform.origin}/practice?subtopic=${CHAPTER}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.qpage[data-question-id] .q-prompt', { timeout: 30000 });
  const answerBox = page.locator('.editor-body input.answer-input');
  let known = null;
  for (let skips = 0; skips <= MAX_SKIPS; skips++) {
    const typeTab = page.locator('.mode-tab').first();
    if (await typeTab.count()) await typeTab.click();
    await online.settled();
    if (await answerBox.count() === 1) {
      const k = await online.answerOf();
      if (k.kind === 'text' && k.text !== null) { known = k; break; }
      if (k.kind === 'unissued') break;
    }
    const leaving = await page.locator('.qpage[data-question-id]').getAttribute('data-question-id');
    await page.locator('.ctx-next').first().click();
    await page.waitForFunction(id => {
      const el = document.querySelector('.qpage[data-question-id]');
      return el && el.getAttribute('data-question-id') !== id && el.querySelector('.q-prompt');
    }, leaving, { timeout: 30000 });
  }

  await online.settled();
  // Prithagoras begins with an NSW profile. Capture *all* its issue
  // requests, including the one pre-fetched during onboarding, and await
  // completed replies rather than racing an async page.on('response') handler.
  stage = 'await the issue replies';
  const within = (promise, label) => Promise.race([promise,
    new Promise(resolve => setTimeout(() => resolve({ timedOut: label }), 8000).unref())]);
  const answered = issueRequests.filter(request => !cancelled.has(request));
  const nswReplies = await Promise.all(answered.map(async request => {
    const response = await within(request.response(), 'response');
    if (response?.timedOut) return { status: null, code: 'NO_RESPONSE_IN_8S' };
    if (!response) return { status: null, code: 'NO_RESPONSE' };
    const failure = await within(response.finished(), 'finished');
    if (failure?.timedOut) return { status: null, code: 'RESPONSE_NOT_FINISHED_IN_30S' };
    let body = null;
    try { body = await response.json(); } catch { /* status remains authoritative */ }
    return { status: failure ? null : response.status(),
      code: failure ? String(failure) : (body?.error?.code || body?.code || null),
      generator: (() => { try { return JSON.parse(request.postData()).generator; } catch { return null; } })()
    };
  }));
  // A request the browser abandoned without a `requestfailed` event (the
  // onboarding pre-fetch, superseded when the profile's course settled) never
  // gets a response. It is superseded, not a wrong reply, when a later issue
  // request was answered. Every request that DID get a response is still held
  // to 201, and at least one answered request must be for the asked chapter
  // (the onboarding pre-fetch legitimately asks for the profile's first chapter).
  const responded = nswReplies.filter(r => r.status !== null || !/^NO_RESPONSE/.test(String(r.code)));
  const superseded = nswReplies.length - responded.length;
  if (superseded) console.log(`  note: ${superseded} issue request(s) never answered and superseded by a later one`);
  check(`the server issued what the NSW profile asked for (${CHAPTER})`,
    responded.length > 0 && responded.every(r => r.status === 201) && responded.some(r => r.generator === CHAPTER), JSON.stringify(nswReplies));
  stage = 'read the shown question and submit';
  const shown = await online.shownRow();
  check('practice shows a question the server issued, not a draft', shown?.checkState === 'issued', JSON.stringify(shown));
  check('no "cannot be marked" draft notice is on the card', !/cannot be marked/i.test(await page.locator('.qpage').innerText()));
  check('every issue request named the NSW course', issueBodies.length > 0 && issueBodies.every(b => b?.curriculum === 'nsw'), JSON.stringify(issueBodies.map(b => b?.curriculum)));
  const submit = page.getByRole('button', { name: /Submit answer/ });
  check('Submit is offered', await submit.count() === 1);
  check('a typed question the server issued was reached', !!known, 'no issued typed question within the bounded search');

  if (known) {
    await answerBox.fill(String(known.text));
    await submit.click();
    await page.waitForSelector('.verdict-good, .verdict-bad, .eval-card', { timeout: 30000 });
    const grades = await online.practiceCalls(/^\/v1\/practice\/[^/]+\/submit$/);
    const last = grades.at(-1);
    check('the answer was marked by the server (authoritative) and correct', last?.status === 200 && last.json?.authoritative === true && last.json.correct === true,
      JSON.stringify(last ? { status: last.status, authoritative: last.json?.authoritative, correct: last.json?.correct } : null));
    const verdict = await page.evaluate(() => [...document.querySelectorAll('.verdict-good, .verdict-bad, .eval-card, .verdict')]
      .filter(el => el.getClientRects().length > 0).map(el => `${el.className}: ${el.innerText}`).join(' | ').replace(/\s+/g, ' '));
    check('the card shows the server\'s verdict: correct', /correct/i.test(verdict) && !/incorrect|not quite/i.test(verdict), verdict.slice(0, 160));
  }
  // A marked script should open, give a clear failure if the local record
  // temporarily cannot be read, then recover without changing its mark.
  // This is the isolated synthetic browser/database above, never staging.
  if (known) {
    stage = 'history detail and recovery';
    await page.goto(`${platform.origin}/review`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hist-row', { timeout: 30000 });
    const row = page.locator('.hist-row').first();
    const id = await row.getAttribute('data-question-id');
    const main = row.locator('.hist-main');
    const marks = await row.locator('[data-mark-strip]').getAttribute('data-mark-strip');
    await main.click();
    await row.locator('[data-history-detail-state="ready"]').waitFor({ timeout: 15000 });
    check('the marked script opens with its recorded detail and mark', await main.getAttribute('aria-expanded') === 'true' && !!marks && await row.locator('[data-mark-strip]').getAttribute('data-mark-strip') === marks);
    await main.click();
    // Remove only the synthetic question between the list read and detail read;
    // restore the exact same record in finally, including if an assertion fails.
    const saved = await page.evaluate(async id => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('pri-learning'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      try {
        const tx = db.transaction('questions', 'readwrite');
        const store = tx.objectStore('questions');
        return await new Promise((resolve, reject) => {
          const r = store.get(id); let record;
          r.onsuccess = () => { record = r.result; if (record) store.delete(id); };
          tx.oncomplete = () => resolve(record || null);
          tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    }, id);
    if (!saved) throw new Error('the synthetic local question was not available to test recovery');
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await main.click();
      await row.locator('[data-history-detail-state="error"]').waitFor({ timeout: 15000 });
      check('the missing detail has a visible explanation and a retry control, not a dead click', await row.getByRole('alert').isVisible() && await row.locator('[data-history-detail-retry]').isVisible() && await main.getAttribute('aria-expanded') === 'true');
      check('the detail error leaves the certified mark visible and the mobile page within its width', await row.locator('[data-mark-strip]').getAttribute('data-mark-strip') === marks && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    } finally {
      await page.evaluate(async record => {
        const db = await new Promise((resolve, reject) => { const r = indexedDB.open('pri-learning'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
        try { await new Promise((resolve, reject) => { const tx = db.transaction('questions', 'readwrite'); tx.objectStore('questions').put(record); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); }); }
        finally { db.close(); }
      }, saved);
    }
    await row.locator('[data-history-detail-retry]').click();
    await row.locator('[data-history-detail-state="ready"]').waitFor({ timeout: 15000 });
    check('retry reopens the restored detail without changing marks and retains row focus', await row.locator('[data-mark-strip]').getAttribute('data-mark-strip') === marks && await main.evaluate(e => e === document.activeElement));
    await main.click();
    check('the recovered detail can close normally', await main.getAttribute('aria-expanded') === 'false' && await row.locator('[data-history-detail-state]').count() === 0);
    await page.setViewportSize({ width: 1180, height: 820 });
  }
  // The Exams page for this NSW Year 11 student, nswExams off (this build has no PRI_FEATURE_NSW_EXAMS): it offers the generator and the
  // practice sets, and not the generic "Sit a practice paper" card, whose Start the Prithagoras server refuses (QA sweep, 22 Nov 2026).
  stage = 'the Exams page';
  await page.goto(`${platform.origin}/exams`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-practice-set-sit], .card-title', { timeout: 30000 });
  const examsText = await page.locator('main').innerText();
  check('Exams offers "Make your own paper" and the paper generator', /Make your own paper/i.test(examsText) && await page.getByRole('button', { name: /Open the paper generator/i }).count() === 1);
  check('Exams lists the exam-style practice sets with a Sit button each', await page.locator('[data-practice-set-sit]').count() >= 1, String(await page.locator('[data-practice-set-sit]').count()));
  check('Exams has no generic "Sit a practice paper" card and no Start practice paper button', !/Sit a practice paper/i.test(examsText) && await page.getByRole('button', { name: /Start practice paper/i }).count() === 0);
} catch (err) {
  failures.push(`the tour stopped: ${String(err.stack || err.message).split('\n').slice(0, 4).join(' | ')}`);
} finally {
  clearTimeout(stall);
  await browser?.close().catch(() => {});
  await platform?.close?.().catch?.(() => {});
  if (dist) rmSync(dist, { recursive: true, force: true });
}

const total = pass + failures.length;
if (failures.length) {
  console.log(`NSW PRACTICE MARKED TOUR: FAIL — ${failures.length} of ${total} checks failed\n  · ${failures.join('\n  · ')}`);
  process.exit(1);
}
console.log(`NSW PRACTICE MARKED TOUR: PASS — ${pass}/${total} checks — a Prithagoras NSW Year 11 student is issued a question by the server, Submit is offered, and the server marks the answer`);
process.exit(0);
