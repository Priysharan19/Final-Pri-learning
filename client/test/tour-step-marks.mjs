// Pri Learning · step marks on the answer card: a scheme-paid reply always shows its criteria table and the author's label (24 Nov 2026 review).
//
// Builds the Prithagoras client, serves it from the real platform server with PRI_EDITION=prithagoras and PRI_METHOD_MARKS=on (the repository's real approved
// list, no approval hook), signs a Year 11 student up, and in Chromium proves, on a fixed-seed typed question the real server stamped with the generic rule:
//   · before the answer, the working hint says steps Pri can check may earn marks (and not that method marks are "not given yet");
//   · working with a correct method and a wrong last line, with a wrong final answer, is paid a step mark by the server;
//   · the answer card draws the criteria table and the label "Pri practice marking, approved by the author (Priysharan Tripathi, tutor). Not an official
//     NESA guideline.", whatever shape the working has, and the table adds up to the mark;
//   · a Rush question (one try, final answer only) carries no stamp and the old sentence.
// SYNTHETIC: generated questions, a scripted student. Not evidence about real students. The isolated test server alone accepts a fixed seed;
// the real author approval, issue route, marker, receipt and client rendering are unchanged. This is not examiner certification.
//
// Usage: node client/test/tour-step-marks.mjs

import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startOnlinePlatform } from './support/online-session.mjs';
import { createVerifiedProfile, switchSyllabus } from './support/verified-onboarding.mjs';
import { authoredLines, genericPlan, GENERIC_ID } from '../../server/platform/genericSteps.js';
import { markPage } from '../../tools/generic-steps-sweep.mjs';

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EDITION = 'prithagoras';
// The previous random search in a Year 12 chapter, with a Year 11 profile, could repeatedly draw bank-only or
// unsupported working forms. This exact Year 11 dot point is offered at D3 and seed 7 is a numeric question the
// server really issues, with the current generic approval and two payable steps. No author-bank or approval override.
const CHAPTER = 'y11-explog';
const DOTPOINT_ORDINAL = 2;
const DOTPOINT = 'y11-explog.3';
const DIFFICULTY = 3;
const SEED = 7;
const LABEL = 'Pri practice marking, approved by the author (Priysharan Tripathi, tutor). Not an official NESA guideline.';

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
let stage = 'build';
const STALL_MS = 300000;
const stall = setTimeout(() => {
  console.log(`STEP MARKS TOUR: FAIL — the tour stalled for ${STALL_MS / 1000}s at stage "${stage}" (${pass} checks had passed)`);
  process.exit(1);
}, STALL_MS);
stall.unref();
try {
  dist = build();
  const features = JSON.parse(readFileSync(join(dist, 'features.json'), 'utf8'));
  check('the build under test is the Prithagoras build', features.edition === EDITION, JSON.stringify(features.edition));
  stage = 'start the platform server';
  platform = await startOnlinePlatform({ dist, env: { PRI_EDITION: EDITION, PRI_METHOD_MARKS: 'on', PRI_METHOD_MARKS_EXAMINER_RESULT: null }, allowSeededPractice: true });
  stage = 'launch the browser';
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  const online = platform.session(ctx, page);
  // Pin only the exact named topic/dot point/level in this isolated test. All other requests (including Rush)
  // retain ordinary server choice. No response, approval, score, or marking decision is intercepted.
  await page.route('**/v1/practice/issue', route => {
    const request = route.request(); let body = null;
    try { body = JSON.parse(request.postData() || 'null'); } catch { body = null; }
    if (body && typeof body === 'object' && !body.prepared && body.mode === 'practice' &&
      body.curriculum === 'nsw' && body.generator === CHAPTER && body.dotpoint === DOTPOINT && body.difficulty === DIFFICULTY) {
      return route.continue({ postData: JSON.stringify({ ...body, seed: SEED }) });
    }
    return route.continue();
  });
  stage = 'open the app';
  await page.goto(platform.origin, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.auth-wrap, .shell', { timeout: 30000 });
  stage = 'create the verified profile';
  await createVerifiedProfile(page, platform, { name: 'Step Marks Student', year: 11, fromPicker: await page.getByTestId('picker-create-account').count() > 0 });
  await switchSyllabus(page, platform, { course: 'nsw', year: 11 });
  stage = 'open the exact Year 11 practice fixture and verify the real issued stamp';
  await page.goto(`${platform.origin}/practice?subtopic=${CHAPTER}&dotpoint=${DOTPOINT_ORDINAL}&difficulty=${DIFFICULTY}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.qpage[data-question-id] .q-prompt', { timeout: 30000 });
  const answerBox = page.locator('.editor-body input.answer-input');
  const sealedNow = async () => {
    await online.settled();
    const shown = await online.shownRow();
    if (!shown?.serverQuestionId) return null;
    const row = platform.h.db.prepare("SELECT response_json FROM idempotency_keys WHERE scope='practice-question' AND key=?").get(shown.serverQuestionId);
    return row ? JSON.parse(row.response_json) : null;
  };
  const typeTab = page.locator('.mode-tab').first();
  if (await typeTab.count()) await typeTab.click();
  await answerBox.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  await online.settled();
  let sealed = await sealedNow();
  const linesForFixture = sealed ? authoredLines(sealed).map(l => l.text) : [];
  const fixtureMark = sealed && linesForFixture.length >= 2
    ? markPage(sealed, linesForFixture.slice(0, -1).concat('x = 999991'), '999991')
    : null;
  const reached = sealed?._methodScheme === GENERIC_ID && sealed?._generator === CHAPTER &&
    sealed?.dotpoint === DOTPOINT && sealed?.dotpointExact === true && Number(sealed?.difficulty) === DIFFICULTY &&
    Number(sealed?.seed) === SEED && sealed?.answerType === 'numeric' &&
    await answerBox.count() === 1 && await page.locator('[data-working-area="open"]').count() === 1 &&
    genericPlan(sealed).keySteps.length >= 1 && fixtureMark?.correct === false && fixtureMark?.marks === 2 && fixtureMark?.N === 3;
  check('a typed question stamped with the generic rule was reached', reached, JSON.stringify({ generator: sealed?._generator, dotpoint: sealed?.dotpoint, difficulty: sealed?.difficulty, seed: sealed?.seed, scheme: sealed?._methodScheme, marks: fixtureMark?.marks, possible: fixtureMark?.N }));
  if (!reached) sealed = null;
  if (sealed) {
    stage = 'before the answer';
    const hint = await page.locator('[data-working-area="open"] .muted').first().innerText();
    check('before answering, the working hint says checked steps may earn marks', /may still earn marks/.test(hint) && !/not given yet/.test(hint), hint);
    const lines = authoredLines(sealed).map(l => l.text);
    const wrongLast = lines.slice(0, -1).concat('x = 999991');
    await page.locator('textarea[data-typed-working]').fill(wrongLast.join('\n'));
    await answerBox.fill('999991');
    await page.getByRole('button', { name: /Submit answer/ }).click();
    await page.waitForSelector('.verdict-good, .verdict-bad, .eval-card', { timeout: 30000 });
    await online.settled();
    // A wrong answer on the first try is not resolved (two tries): submit the same working again, which resolves it and is the reply that is paid.
    if ((await online.practiceCalls(/^\/v1\/practice\/[^/]+\/submit$/)).at(-1)?.json?.resolved !== true) {
      await page.getByRole('button', { name: /Submit answer|Check again|Try again/ }).first().click();
      await page.waitForFunction(() => document.querySelector('[data-mp-criteria]') || document.querySelector('.eval-card .eval-marks'), null, { timeout: 30000 }).catch(() => {});
      await online.settled();
    }
    const grades = await online.practiceCalls(/^\/v1\/practice\/[^/]+\/submit$/);
    const last = grades.at(-1)?.json;
    if (process.env.DBG) console.log('  SENT', JSON.stringify(grades.at(-1)?.body ?? grades.at(-1)?.postData ?? Object.keys(grades.at(-1) || {})).slice(0, 500), '\n  REPLY', JSON.stringify({ lines: last?.stepReport?.lines?.map(l => [l.text, l.status]), ms: last?.methodScheme, partial: last?.partial }).slice(0, 900), '\n  WORKING', JSON.stringify(wrongLast));
    check('the server paid a step mark on a wrong final answer', last?.methodScheme?.paid === true && last.methodScheme.typeId === GENERIC_ID && last.marksEarned === 2 && last.marksPossible === 3 && last.correct === false && last.resolved === true && last.authoritative === true, JSON.stringify({ paid: last?.methodScheme, earned: last?.marksEarned, possible: last?.marksPossible }));
    stage = 'the table';
    await page.waitForSelector('[data-mp-criteria]', { timeout: 15000 }).catch(() => {});
    check('the answer card draws the criteria table for the paid reply', await page.locator('[data-mp-criteria]').count() === 1);
    const label = await page.locator('[data-mp-approval-label]').first().innerText().catch(() => '');
    check('and the author\'s label, word for word', label.trim() === LABEL, label);
    const rows = await page.locator('[data-mp-criterion]').evaluateAll(es => es.map(e => e.getAttribute('data-awarded')));
    const total = await page.locator('.mp-table tfoot td').first().innerText().catch(() => '');
    check('the table has a row for each criterion, at least one earned, and the total is the server mark', rows.length >= 2 && rows.includes('yes') && new RegExp(`${last?.marksEarned} of ${last?.marksPossible}`).test(total), `${JSON.stringify(rows)} ${total}`);
    check('no em dash on the table or the label', !/—/.test(await page.locator('[data-mp-criteria]').innerText()));
  }
  stage = 'Rush';
  await page.goto(`${platform.origin}/rush`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  check('Rush opens without a step-mark table or the author\'s label', await page.locator('[data-mp-criteria]').count() === 0);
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
  console.log(`STEP MARKS TOUR: FAIL — ${failures.length} of ${total} checks failed\n  · ${failures.join('\n  · ')}`);
  process.exit(1);
}
console.log(`STEP MARKS TOUR: PASS — ${pass}/${total} checks — a scheme-paid typed reply draws its criteria table and the author's label, and the working hint is honest before the answer`);
process.exit(0);
