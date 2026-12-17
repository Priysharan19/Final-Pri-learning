// Real browser and isolated server; synthetic student and scripted reader.
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { startOnlinePlatform } from './support/online-session.mjs';
import { createVerifiedProfile, switchSyllabus } from './support/verified-onboarding.mjs';

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = join(CLIENT, '..', 'server', 'content', 'papers', 'nsw-ext1');
const EDITION = 'prithagoras';
const SHOTS = process.env.PRI_TOUR_SHOTS || mkdtempSync(join(tmpdir(), 'pri-paper-shots-'));
mkdirSync(SHOTS, { recursive: true });
const en = (await import('../src/i18n/strings.en.js')).default;


let pass = 0;
const failures = [];
const check = (name, condition, detail = '') => {
  if (condition) pass++; else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${condition ? '✓' : '✗'} ${name}${condition || !detail ? '' : ` — ${detail}`}`);
};

/** A real, decodable greyscale PNG with a few dark strokes (so the page's own photo re-encoder and the reader's size guards run). */
function png(width, height) {
  const raw = Buffer.alloc((width + 1) * height, 255);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width + 1)] = 0;
    if (y % 40 > 30) for (let x = 20; x < width - 20; x += 1) raw[y * (width + 1) + 1 + x] = 20;
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function build() {
  const out = mkdtempSync(join(tmpdir(), 'pri-paper-sitting-'));
  const vite = join(CLIENT, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: CLIENT, encoding: 'utf8', env: { ...process.env, PRI_EDITION: EDITION } });
  if (result.status !== 0 || !existsSync(join(out, 'index.html'))) throw new Error(`the ${EDITION} build failed:\n${result.stdout || ''}${result.stderr || ''}`);
  return out;
}

async function unnamedControls(page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  await cdp.detach();
  const ROLES = new Set(['button', 'textbox', 'link', 'combobox', 'checkbox', 'radio', 'switch', 'tab', 'menuitem']);
  return nodes.filter(n => !n.ignored && ROLES.has(n.role?.value)).filter(n => !(n.name?.value || '').trim() || !/[\p{L}\p{N}]/u.test(n.name.value)).map(n => `${n.role.value}:${(n.name?.value || '').slice(0, 30)}`);
}

async function setProfile(platform, page, { year, pathway }) {
  await page.goto(`${platform.origin}/settings`, { waitUntil: 'domcontentloaded' });
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Profile Information' }) });
  await card.waitFor({ timeout: 30000 });
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('#set-year').waitFor({ timeout: 15000 });
  await page.locator('#set-year').selectOption(String(year));
  if (pathway) await card.locator('.pathway-pick', { hasText: pathway }).first().click();
  await card.getByRole('button', { name: 'Save changes' }).click();
  await page.locator('#set-year').waitFor({ state: 'detached', timeout: 15000 });
}


// Valid two-page PDF with distinct visible contents. The PDF.js renderer is
// real. The second oversized MediaBox reproduces a partial-raster failure.
function pdf(oversized=false) {
  const a='BT /F1 24 Tf 60 700 Td (Working page one) Tj ET';
  const b='BT /F1 24 Tf 60 700 Td (Working page two) Tj ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 '+(oversized?'100000':'842')+'] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...[a,b].map(x=>'<< /Length '+x.length+' >>\nstream\n'+x+'\nendstream')
  ];
  let file='%PDF-1.4\n';const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(file.length);file+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
  const xref=file.length;
  file+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(file,'ascii');
}
let dist=null, platform=null, browser=null;
try {
  dist=build();
  platform=await startOnlinePlatform({dist,allowSeededPractice:true,env:{PRI_EDITION:EDITION}});
  browser=await chromium.launch();
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  const page=await ctx.newPage();
  const wire=[];
  page.on('request',r=>{if(r.method()==='POST'&&/\/v1\/(handwriting\/transcribe|papers\/attempts\/.*\/(original|submit))$/.test(new URL(r.url()).pathname)) wire.push({path:new URL(r.url()).pathname,body:r.postDataJSON()});});
  await page.goto(platform.origin,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.auth-wrap, .shell',{timeout:30000});
  await createVerifiedProfile(page,platform,{name:'Batch Fixture',year:12,fromPicker:await page.getByTestId('picker-create-account').count()>0});
  await switchSyllabus(page,platform,{course:'nsw',year:12});
  await setProfile(platform,page,{year:12,pathway:'Extension 1'});
  await page.goto(platform.origin+'/exams',{waitUntil:'domcontentloaded'});
  await page.locator('[data-ext1-sit="ext1-2027-p01"]').click({timeout:30000});
  await page.locator('[data-paper-sitting]').waitFor({timeout:30000});
  await page.locator('[data-paper-answer="q11a-iii"] [data-final-answer]').fill('162*sqrt(58)-1044');
  await page.locator('[data-batch-open]').click();
  const batch=page.locator('[data-paper-batch]');
  await batch.waitFor({timeout:30000});
  const file=page.locator('[data-batch-file]');
  await file.setInputFiles({name:'partial.pdf',mimeType:'application/pdf',buffer:pdf(true)});
  await page.locator('[data-batch-error]').waitFor({timeout:30000});
  check('partial PDF refuses the whole batch before any reading or grading',/whole PDF could not be opened/.test(await page.locator('[data-batch-error]').innerText())&&wire.length===0&&await page.locator('[data-batch-page]').count()===0);
  await file.setInputFiles([{name:'one.png',mimeType:'image/png',buffer:png(640,360)},{name:'two.png',mimeType:'image/png',buffer:png(600,380)}]);
  await page.waitForFunction(()=>document.querySelectorAll('[data-batch-page]').length===2);
  check('multiple photos use the same local-only page mapper',await page.locator('[data-batch-page] img').count()===2&&wire.length===0);
  const oldPhoto=await page.locator('[data-batch-page="1"] img').getAttribute('src');
  await file.setInputFiles({name:'work.pdf',mimeType:'application/pdf',buffer:pdf()});
  await page.waitForFunction(old=>document.querySelectorAll('[data-batch-page]').length===2&&document.querySelector('[data-batch-page="1"] img')?.getAttribute('src')!==old&&!document.querySelector('[data-batch-map="1"]')?.disabled,oldPhoto);
  const p1=page.locator('[data-batch-page="1"]'), p2=page.locator('[data-batch-page="2"]');
  const a=p1.locator('img'), b=p2.locator('img');
  const images=[await a.getAttribute('src'),await b.getAttribute('src')];
  check('two distinct ordered preview images, no provider request',images.every(x=>x?.startsWith('data:image/jpeg'))&&images[0]!==images[1]&&wire.length===0);
  const m1=p1.locator('select'),m2=p2.locator('select'),confirm=page.locator('[data-batch-confirm]');
  check('already answered and multiple-choice parts are excluded',await m1.locator('option[value="q11a-iii"],option[value="q1"]').count()===0);
  check('empty mapping and ordinary paper submission disabled',await confirm.isDisabled()&&await page.locator('[data-paper-submit]').isDisabled());
  await m1.selectOption('q12b-iii');
  // React state commits after selectOption's input event; inspect the actual
  // option property (Playwright's isDisabled is defined for interactive
  // elements and does not consistently report the disabled OPTION property).
  await page.waitForFunction(()=>document.querySelector('[data-batch-map="2"] option[value="q12b-iii"]')?.disabled===true);
  check('duplicate assignment disabled and incomplete mapping cannot confirm',await m2.locator('option[value="q12b-iii"]').evaluate(o=>o.disabled)&&await confirm.isDisabled());
  await m2.selectOption('q14b-ii');
  await page.waitForFunction(()=>document.querySelector('[data-batch-confirm]')?.disabled===false);
  check('complete distinct mapping may confirm without reading',await confirm.isEnabled()&&wire.length===0);
  await page.locator('[data-batch-draft="saved"]').waitFor({timeout:15000});
  const beforeReload=wire.length;
  // The app warns on leaving unfinished work. Accept the browser's reload
  // confirmation here, as an authorised synthetic user.
  page.once('dialog',d=>d.accept());
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-paper-batch]').waitFor({timeout:30000});
  check('sealed draft restores both exact preview bytes and destination choices without reading',await a.getAttribute('src')===images[0]&&await b.getAttribute('src')===images[1]&&await m1.inputValue()==='q12b-iii'&&await m2.inputValue()==='q14b-ii'&&wire.length===beforeReload);
  check('restored mapping requires explicit confirmation and paper submit remains disabled',await confirm.isEnabled()&&await page.locator('[data-paper-submit]').isDisabled());
  await confirm.click();
  check('confirmed mapping locks destinations and shows explicit read actions',await page.locator('[data-batch-map]').count()===0&&await page.locator('[data-batch-read]').count()===2&&wire.length===0);
  check('at 390px the preview workflow does not overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  check('batch controls have accessible names',(await unnamedControls(page)).length===0,JSON.stringify(await unnamedControls(page)));
  platform.reader.text='4*sqrt(3)+2*pi/3-8';platform.reader.confidence=.95;
  await p1.locator('[data-batch-read]').click();
  await page.locator('[data-reader-permission="accept"]').click({timeout:10000}).catch(()=>{});
  await p1.locator('[data-batch-text]').waitFor({timeout:30000});
  check('first reader receives precisely the first displayed raster',wire.filter(r=>r.path.endsWith('/transcribe')).length===1&&wire.find(r=>r.path.endsWith('/transcribe'))?.body?.image===images[0]);
  check('reading is presented for confirmation, not a mark',await p1.locator('[data-batch-text]').inputValue()==='4*sqrt(3)+2*pi/3-8'&&!wire.some(r=>r.path.endsWith('/submit')));
  await p1.locator('[data-batch-keep]').click();
  await p1.locator('[data-batch-kept]').waitFor({timeout:30000});
  check('first original is bound to exact destination and preview',wire.some(r=>r.path.endsWith('/q12b-iii/original')&&r.body.image===images[0]));
  platform.reader.text='1/((2*m-1)*nCr(2*m-2,m-1))';
  await p2.locator('[data-batch-read]').click();
  await p2.locator('[data-batch-text]').waitFor({timeout:30000});
  check('second page reads independently with its own bytes',wire.filter(r=>r.path.endsWith('/transcribe')).length===2&&wire.filter(r=>r.path.endsWith('/transcribe'))[1].body.image===images[1]);
  await p2.locator('[data-batch-keep]').click();
  await p2.locator('[data-batch-kept]').waitFor({timeout:30000});
  check('second original is bound to its different part; still no grade',wire.some(r=>r.path.endsWith('/q14b-ii/original')&&r.body.image===images[1])&&!wire.some(r=>r.path.endsWith('/submit')));
  await page.locator('[data-batch-close]').click();
  await page.locator('[data-paper-batch]').waitFor({state:'detached',timeout:15000});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-paper-sitting]').waitFor({timeout:30000});
  check('reload retains the typed answer and both kept photo parts',await page.locator('[data-paper-answer="q11a-iii"] [data-final-answer]').inputValue()==='162*sqrt(58)-1044'&&await page.locator('[data-paper-answer="q12b-iii"] [data-paper-mode="photo"]').getAttribute('aria-selected')==='true'&&await page.locator('[data-paper-answer="q14b-ii"] [data-paper-mode="photo"]').getAttribute('aria-selected')==='true');
  await page.locator('[data-paper-submit]').click();
  await page.locator('[data-paper-confirm-submit]').click();
  await page.locator('[data-paper-result]').waitFor({timeout:30000});
  check('existing authoritative submit marks both mapped parts correctly',await page.locator('[data-paper-part="q12b-iii"] [data-paper-verdict="correct"]').count()===1&&await page.locator('[data-paper-part="q14b-ii"] [data-paper-verdict="correct"]').count()===1);
  check('exactly one submission and two originals; no additional provider access',wire.filter(r=>r.path.endsWith('/submit')).length===1&&wire.filter(r=>r.path.endsWith('/original')).length===2&&platform.reader.requests.length===2&&platform.reader.refused.length===0);
} catch(e){failures.push(e.message.split('\n')[0]);console.error(e);}
finally { await browser?.close().catch(()=>{});await platform?.close?.().catch(()=>{});if(dist)rmSync(dist,{recursive:true,force:true});}
if(failures.length){console.error(failures.join('\n'));process.exit(1);}
console.log('PAPER BATCH TOUR: PASS '+pass+'/'+pass+' [SYNTHETIC student and reader; real PDF renderer and marker]');
