// Browser regression for a bounded format search refusal. The API replies are
// synthetic; this checks the picker and transport, not authored bank coverage.
import assert from 'node:assert/strict';

export async function checkGuestFormatRecovery(browser, origin, edition) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const requests = [];
    await page.route('**/v1/guest/session', route => route.fulfill({ status: 200, json: { csrf: 'synthetic-guest-csrf-value', limit: 5, remaining: 4 } }));
    await page.route('**/v1/guest/question', async route => {
      const request = route.request().postDataJSON();
      requests.push(request);
      if (request.form === 'choice') return route.fulfill({ status: 422, json: { error: { code: 'GUEST_NO_QUESTION', message: 'Synthetic bounded search refusal.' } } });
      return route.fulfill({ status: 201, json: { question: { id: 'synthetic', prompt: 'Calculate $2+3$.', answerType: 'numeric' }, sealed: 'synthetic-ticket', limit: 5, remaining: 3 } });
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    const india = edition === 'priyabhata';
    const forms = india ? '[data-picker-form]' : '[data-pick-form]';
    const begin = india ? '[data-picker-start]' : '[data-guest-begin]';
    const alternative = page.locator('[data-guest-alternative]');
    await page.locator(`${forms}[value="choice"]`).check();
    await page.locator(begin).click();
    await alternative.waitFor({ timeout: 15000 });
    assert.match(await page.locator('[data-guest-problem]').innerText(), /couldn’t find a question of that type/);
    assert.match(await alternative.innerText(), /Try a typed question instead/);
    assert.ok(requests.length > 0 && requests.length <= 4);
    assert.ok(requests.every(r => r.form === 'choice'), 'no automatic format substitution');
    assert.match(await page.locator('[data-guest-left]').innerText(), /4 questions left today/);
    const n = requests.length;
    await page.locator(`${forms}[value="typed"]`).check();
    assert.equal(await alternative.count(), 0, 'a different selection does not display the stale alternative');
    await page.locator(`${forms}[value="choice"]`).check();
    await alternative.click();
    await page.locator('[data-guest-question]').waitFor({ timeout: 15000 });
    assert.equal(requests.length, n + 1);
    assert.equal(requests[n].form, 'typed');
    assert.equal(requests[n].difficulty, requests[0].difficulty);
    assert.equal(requests[n].curriculum, requests[0].curriculum);
    assert.equal(requests[n].like, undefined);
    assert.match(await page.locator('[data-guest-left]').innerText(), /3 questions left today/);
    assert.equal(await alternative.count(), 0);
    console.log(`GUEST FORMAT BROWSER RECOVERY: PASS — ${edition} (synthetic API, explicit same-level alternative)`);
  } finally { await context.close(); }
}
