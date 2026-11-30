// The teacher-marked page with the AI line check, in a real browser (Prithagoras edition). WHAT IS REAL: the MarkedPage component and its styles; the model text in the
// fixture (a real provider answer, replayed through the layer's guard) and the engine's own report for the owner's product-rule page. WHAT IS SYNTHETIC: the photograph drawn
// around the lines (a canvas), the award rows (illustrative). No real student.
//   node client/test/tour-ai-line-check.mjs [--shots=<dir>]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const shots = (process.argv.find(a => a.startsWith('--shots=')) || '').slice(8) || process.env.PRI_TOUR_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
let pass = 0; const failures = [];
const ok = (c, l) => { if (c) pass++; else failures.push(l); };
const server = await createServer({
  root: CLIENT, configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, proxy: undefined, fs: { strict: false } },
  optimizeDeps: { entries: ['test/support/marked-page-gallery.html'] }
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const url = theme => `${origin}/test/support/marked-page-gallery.html?case=ai-product&source=photo&edition=prithagoras&theme=${theme}&teacher=1`;
const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark']) {
    for (const [size, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport: vp, colorScheme: theme, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(url(theme), { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.mp-t-sheet');
      await page.click('[data-mp-view-option="marked"]');
      await page.waitForSelector('.mp-t-tick');
      await page.evaluate(() => Promise.all([document.fonts.ready, new Promise(r => { const im = document.querySelector('.mp-img'); if (!im || im.complete) r(); else im.addEventListener('load', r, { once: true }); })]));
      const got = await page.evaluate(() => {
        const sec = document.querySelector('[data-marked-page]');
        const glyph = cls => { const e = sec.querySelector(`.mp-t-glyph.${cls}`); return e ? getComputedStyle(e).color : null; };
        return {
          tally: sec.querySelector('[data-mp-tally]')?.textContent, ai: sec.querySelectorAll('.mp-t-tick[data-mp-status="ai-checked"]').length, engine: sec.querySelectorAll('.mp-t-tick[data-mp-status="checked"]').length,
          note: sec.querySelector('[data-mp-examiner-note] p')?.textContent, label: [...sec.querySelectorAll('[data-mp-ai-label]')].map(e => e.textContent), aiNote: sec.querySelector('[data-mp-ai-note]')?.textContent,
          colours: { engine: glyph('is-right'), ai: glyph('is-ai') }, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        };
      });
      const tag = `${size}-${theme}`;
      ok(/ \(engine\)\. \d+ AI-checked\./.test(got.tally || ''), `${tag}: the tally counts engine and AI lines apart (${got.tally})`);
      ok(got.ai >= 4 && got.engine >= 4, `${tag}: AI ticks and engine ticks are both drawn (${got.ai}, ${got.engine})`);
      ok(got.colours.engine !== got.colours.ai, `${tag}: the AI tick is not the colour of an engine tick`);
      ok(/^Line 4 states the product rule/.test(got.note || ''), `${tag}: the Examiner's note is the AI's`);
      ok(got.label.length === 1 && got.label[0] === 'Feedback written by AI. Marks are set by Pri’s engine.', `${tag}: the label stands once`);
      ok(/AI-checked: the engine could not check this line/.test(got.aiNote || ''), `${tag}: the page says what AI-checked means`);
      ok(got.overflow <= 0, `${tag}: no sideways scroll (${got.overflow})`);
      if (shots) {
        await page.screenshot({ path: `${shots}/ai-marked-${tag}.png`, fullPage: true });
        await page.click('[data-mp-view-option="detailed"]');
        await page.waitForSelector('[data-mp-list] [data-mp-ai-explain]');
        await page.screenshot({ path: `${shots}/ai-detailed-${tag}.png`, fullPage: true });
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); await server.close(); }
if (failures.length) { console.error(failures.join('\n')); console.error(`AI LINE CHECK TOUR: FAIL (${failures.length})`); process.exit(1); }
console.log(`AI LINE CHECK TOUR: PASS — ${pass} checks${shots ? `; screenshots in ${shots}` : ''}`);
