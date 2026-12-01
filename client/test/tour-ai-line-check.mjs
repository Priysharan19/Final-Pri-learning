// The teacher-marked page with the AI line check, in a real browser (Prithagoras edition), on two pages whose model text is a REAL provider answer
// (gpt-5.6-terra, captured 1 Dec 2026 by tools/ai-line-check-eval.mjs and replayed through the layer's guard): the owner's product-rule page (the live question,
// 2 marks) and a wrong-answer page (a cross, the AI's explanation of the slip, "How to fix it", the note). WHAT IS SYNTHETIC: the photograph drawn around the lines.
//   node client/test/tour-ai-line-check.mjs [--shots=<dir>]
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const shots = (process.argv.find(a => a.startsWith('--shots=')) || '').slice(8) || process.env.PRI_TOUR_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
let pass = 0; const failures = [];
const ok = (c, l) => { if (c) pass++; else failures.push(l); };
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const CASES = { 'ai-product': fixture('ai-line-check-product-rule'), 'ai-wrong': fixture('ai-line-check-wrong-page') };
const server = await createServer({
  root: CLIENT, configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, proxy: undefined, fs: { strict: false } },
  optimizeDeps: { entries: ['test/support/marked-page-gallery.html'] }
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const url = (c, theme) => `${origin}/test/support/marked-page-gallery.html?case=${c}&source=photo&edition=prithagoras&theme=${theme}&teacher=1`;
const browser = await chromium.launch();
const settle = pg => pg.evaluate(async () => { await document.fonts.ready; await new Promise(r => { const im = document.querySelector('.mp-img'); if (!im || im.complete) r(); else im.addEventListener('load', r, { once: true }); }); await Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))); });
try {
  for (const [name, fx] of Object.entries(CASES)) {
    const lines = fx.stepReport.lines;
    for (const [size, theme, vp] of [['desktop', 'light', { width: 1280, height: 900 }], ['desktop', 'dark', { width: 1280, height: 900 }], ['phone', 'light', { width: 390, height: 844 }]]) {
      const tag = `${name}-${size}-${theme}`;
      const ctx = await browser.newContext({ viewport: vp, colorScheme: theme, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(url(name, theme), { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.mp-t-sheet');
      await page.click('[data-mp-view-option="marked"]');
      await page.waitForSelector('.mp-t-tick');
      await settle(page);
      const got = await page.evaluate(() => {
        const sec = document.querySelector('[data-marked-page]');
        const tick = n => { const b = sec.querySelector(`.mp-t-tick[data-mp-box="${n}"]`); const g = b?.querySelector('.mp-t-glyph'); const p = g?.querySelector('path, circle'); const r = g?.getBoundingClientRect();
          return b ? { kind: g?.getAttribute('class'), status: b.getAttribute('data-mp-status'), w: r?.width, h: r?.height, off: p ? getComputedStyle(p).strokeDashoffset : null, say: sec.querySelector(`[data-mp-say="${n}"]`)?.getAttribute('data-mp-say-plain') ?? null, label: b.getAttribute('aria-label') } : null; };
        const out = {}; for (const b of sec.querySelectorAll('.mp-t-tick')) out[b.getAttribute('data-mp-box')] = tick(b.getAttribute('data-mp-box'));
        return { ticks: out, tally: sec.querySelector('[data-mp-tally]')?.textContent, note: sec.querySelector('[data-mp-examiner-note] p')?.textContent, labels: [...sec.querySelectorAll('[data-mp-ai-label]')].map(e => e.textContent),
          fix: [...sec.querySelectorAll('[data-mp-how-to-fix] li')].map(e => e.textContent), just: [...sec.querySelectorAll('[data-mp-mark-justification] li')].map(e => e.textContent), figure: sec.querySelector('[data-mp-figure]')?.getAttribute('data-mp-figure'),
          rows: [...sec.querySelectorAll('[data-mp-row]')].length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, text: sec.innerText };
      });
      // every judged line carries its glyph: a solid green tick for an engine tick, a dotted purple one for AI-checked, a cross for the engine's cross
      lines.forEach((l, i) => {
        const t = got.ticks[i + 1];
        if (l.status === 'ok') { ok(t && t.status === 'checked' && /is-right/.test(t.kind) && t.w > 8 && t.h > 8 && /^0(px)?$/.test(String(t.off)), `${tag}: engine-ticked line ${i + 1} has its solid tick drawn (${JSON.stringify(t)})`); }
        else if (l.status === 'break') ok(t && t.status === 'first-error' && /is-wrong/.test(t.kind) && t.w > 8, `${tag}: crossed line ${i + 1} has its cross`);
        else if (l.status === 'note' && l.aiComment && !l.ai) ok(t && t.status === 'comment' && /is-comment/.test(t.kind) && t.w > 8, `${tag}: line ${i + 1} (not judged by the engine) has its comment mark`);
        else if (l.ai?.verdict === 'checked') ok(t && t.status === 'ai-checked' && /is-ai/.test(t.kind) && t.w > 8, `${tag}: AI-checked line ${i + 1} has its dotted tick`);
        if (size === 'desktop' && l.status === 'ok' && l.aiComment && !l.explain) ok(t && !/true as written/i.test(t.say || '') && !!t.say && t.say.startsWith(l.aiComment.comment.slice(0, 20)), `${tag}: engine tick ${i + 1} shows the accepted AI explanation on the page, not "True as written" (${t?.say})`);
        if (l.ai?.verdict === 'checked' && size === 'desktop') ok(t && t.say && t.say.startsWith('Checked by AI: ') && t.say.length > 'Checked by AI: '.length + 5, `${tag}: AI-checked line ${i + 1} shows its comment on the page (${t?.say})`);
      });
      ok(got.labels.length === 1 && got.labels[0] === 'Feedback written by AI. Marks are set by Pri’s engine.', `${tag}: the label stands once`);
      ok(!!got.note && got.note === fx.stepReport.aiFeedback.note, `${tag}: the Examiner's note is the AI's`);
      ok(got.overflow <= 0, `${tag}: no sideways scroll (${got.overflow})`);
      if (name === 'ai-product') { ok(got.figure === '2/2', `${tag}: the real question's 2 marks (${got.figure})`); ok(got.rows >= 2 && got.just.length >= 2, `${tag}: the allocation rows and the mark justification (${got.rows}, ${got.just.length})`); }
      if (name === 'ai-wrong') { ok(got.fix.length >= 2 && got.fix.every(s => s.length > 3), `${tag}: How to fix it shows engine-verified steps (${got.fix.length})`); ok(got.just.length >= 1, `${tag}: the mark justification is never empty`); }
      if (shots) {
        await page.screenshot({ path: `${shots}/${tag}-marked.png`, fullPage: true });
        // one popover: the first line with an AI explanation (an engine tick) or the cross
        const at = lines.findIndex(l => l.aiComment) + 1 || lines.findIndex(l => l.status === 'break') + 1;
        if (at && size === 'desktop') { await page.hover(`.mp-t-tick[data-mp-box="${at}"]`); await page.waitForSelector('[data-mp-pop]'); ok(/Explained by AI/.test(await page.innerText('[data-mp-pop]')), `${tag}: the popover for line ${at} carries the AI explanation`); await settle(page); await page.screenshot({ path: `${shots}/${tag}-popover.png`, fullPage: false }); await page.mouse.move(2, 2); }
        await page.click('[data-mp-view-option="detailed"]');
        await page.waitForSelector('[data-mp-list]');
        await settle(page);
        await page.screenshot({ path: `${shots}/${tag}-detailed.png`, fullPage: true });
      }
      await ctx.close();
    }
  }
  // the page while the AI feedback is still loading: the engine's page at once, one quiet line in the panel, no AI text yet
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${url('ai-product', 'light')}&pending=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mp-t-sheet'); await page.click('[data-mp-view-option="marked"]'); await page.waitForSelector('.mp-t-tick'); await settle(page);
    const got = await page.evaluate(() => { const sec = document.querySelector('[data-marked-page]'); return { loading: sec.querySelector('[data-mp-ai-loading]')?.textContent, note: !!sec.querySelector('[data-mp-examiner-note]'), ai: sec.querySelectorAll('.mp-t-glyph.is-ai').length, engine: sec.querySelectorAll('.mp-t-glyph.is-right').length, figure: sec.querySelector('[data-mp-figure]')?.getAttribute('data-mp-figure') }; });
    ok(got.loading === 'AI feedback is being written.' && !got.note && got.ai === 0 && got.engine >= 4 && got.figure === '2/2', `loading: the engine's page and mark at once, a quiet line, no AI text (${JSON.stringify(got)})`);
    if (shots) await page.screenshot({ path: `${shots}/ai-product-desktop-light-loading.png`, fullPage: true });
    await ctx.close();
  }
} finally { await browser.close(); await server.close(); }
if (failures.length) { console.error(failures.join('\n')); console.error(`AI LINE CHECK TOUR: FAIL (${failures.length})`); process.exit(1); }
console.log(`AI LINE CHECK TOUR: PASS — ${pass} checks${shots ? `; screenshots in ${shots}` : ''}`);
