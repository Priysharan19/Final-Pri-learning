#!/usr/bin/env node
// CI SUITE SHARDS — runs one shard of the root `npm test` chain so the
// "Suites, coverage and accuracy gates" check can fan out across runners
// without dropping or duplicating a suite.
//
// The root package.json `test` script stays the single source of truth: it
// must remain a plain `npm run <name> && npm run <name> …` chain, and this
// tool refuses to shard anything else. Every name is assigned to exactly one
// shard by a deterministic longest-first balance over measured CI seconds
// (unknown names weigh DEFAULT_WEIGHT, so a new suite is still run). Inside a
// shard the names keep their `npm test` order and stop at the first failure,
// exactly as the `&&` chain does.
//
//   node tools/ci-suite-shard.mjs --list --of=6
//   node tools/ci-suite-shard.mjs --shard=2 --of=6 --manifest=suite-shard-2.json
//   node tools/ci-suite-shard.mjs --verify --of=6 suite-shard-*.json
//
// --verify is the aggregate's proof: the manifests together name every suite
// of the CURRENT `test` script exactly once, each completed with exit 0.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Seconds per suite measured on CI: the per-suite wall time of every `npm run` in the four shard logs of
// run 45902568482 (main 98367e93e, ubuntu-24.04), 4583 s in all. Used only to balance shards; they never
// decide whether a suite runs. A suite missing here weighs DEFAULT_WEIGHT, so a new one is still run.
const WEIGHTS = {
  'test:method-marks:scheme': 349,
  'test:nsw:banks': 344,
  'test:method-marks:drafts': 253,
  'test:marking:mutation:s': 203,
  'test:first:wrong:step': 173,
  'test:annotation:coverage': 166,
  'test:india:hardest': 163,
  'test:marking:mutation:b': 160,
  'test:marking:mutation:g': 148,
  'test:india:forms:extra': 147,
  'test:holdout3': 144,
  'test:line-interpreter': 143,
  'test:holdout2': 139,
  'test:ink': 106,
  'test:engine': 99,
  'test:marker:later': 96,
  'test:content:cert': 96,
  'test:hints:leak': 95,
  'test:holdout': 91,
  'test:marker:tolerance': 84,
  'test:marking:certification': 73,
  'test:marker:false-positive': 69,
  'test:context': 68,
  'test:page:proofs3:mutation': 67,
  'test:method-marks:ready': 66,
  'test:india:difficulty': 64,
  'test:hard': 60,
  'test:every:reading': 57,
  'test:prompts:answers': 56,
  'test:india:exams': 54,
  'test:lines': 52,
  'test:india:distinct': 51,
  'test:marker:policy': 45,
  'test:line-commentary': 43,
  'test:misconceptions': 35,
  'test:marker:equivalence': 28,
  'test:marking:dossier': 23,
  'test:function:argument': 20,
  'test:engine:regex': 19,
  'test:content:honesty': 18,
  'test:entitlements': 16,
  'test:marker:forms': 16,
  'test:prompts:variables': 16,
  'test:backend': 15,
  'test:feedback': 14,
  'test:contracts': 14,
  'test:living': 12,
  'test:exam:session': 12,
  'test:india:adaptive': 11,
  'test:calculus': 11,
  'test:marker:progress': 10,
  'test:india': 10,
  'test:nsw:exams': 10,
  'test:jee': 10,
  'test:map': 10,
  'test:marker:rubrics': 9,
  'test:marker:correct': 9,
  'test:india:pyq': 9,
  'test:qbank:isolation:plant': 9,
  'test:editions': 8,
  'test:variants': 8,
  'test:india:native': 8,
  'test:progress:truth': 7,
  'test:diagrams': 7,
  'test:marking:mutation:m': 7,
  // measured locally (1 Dec 2026): the stored production-reader pages through the marker, about 4 s
  'test:real:photo:defects': 4,
  // measured locally (1 Dec 2026): the page-proofs4 mutation scan is about 45 s there (the proofs3 scan is 62 s local and 67 s on CI)
  'test:page:proofs4:mutation': 50,
  'test:page:proofs4': 7,
  // measured locally (1 Dec 2026): the style-pages check about 4 s plus the 2,224-page corpus check about 8 s; the restated-mutation scan about 30 s
  'test:student:style': 14,
  'test:restated:mutation': 32,
  'test:submission': 5,
  'test:marker:ap': 5,
  'test:security': 5,
  'test:marker:step14': 5,
  'test:i18n': 5,
  'test:online:check': 4,
  'test:budget': 4,
  'test:error-reports': 4,
  'test:library:ui': 4,
  'test:restore:fidelity': 4,
  'test:jee:gate': 4,
  'test:placement': 3,
  'test:author:approvals': 3,
  'test:notes:nsw': 3,
  'test:india:surfaces': 3,
  'test:deploy': 3,
  'test:fresh': 3,
  'test:progress:board': 2,
  'test:smart': 2,
  'test:submission:sync': 2,
  'test:practice:course': 2,
  'test:typed:working': 2,
  'test:qbank:manual': 2,
  'test:tutor:policy': 2,
  'test:photo:intake': 2,
  'test:hsc': 2,
  'test:marked:page': 2,
  'test:first-run': 2,
  'test:india:forms': 2,
  'test:one-login': 2,
  'test:tutor:ui': 2,
  'test:latex': 2,
  'test:smart:trig-functions': 2,
  'test:desk:clock': 2,
  'test:notes': 1,
  'test:diagnose': 1,
  'test:landing': 1,
  'test:ios:bundles': 1,
  'test:release:prep': 1,
  'test:qbank:diagrams': 1,
  'test:india:identity': 1,
  'test:ink:release-gate': 1,
  'test:badinput': 1,
  'test:attempt:support': 1,
  'test:math-a11y': 1,
  'test:account:withdraw': 1,
  'test:site': 1,
  'test:audit-floor': 1,
  'test:notes:e3': 1,
  'test:legal': 1,
  'test:onboarding:scope': 1,
  'test:desk:ui': 1,
  'test:ink:hybrid': 1,
  'test:editions:client': 1,
  'test:ink:bridge': 1,
  'test:qbank:import': 1,
  'test:parent:ui': 1,
  'test:mfa:ui': 1,
  'test:stepcheck:explog': 1,
  'test:step-coach': 1,
  'test:nsw:curriculum': 1,
  'test:sync:issued': 1,
  'test:smart:polynomial-lines': 1,
  'test:page:proofs3': 1,
  'test:marker:lost': 1,
  'test:ncert:class9:blind': 1,
  'test:ncert:rational': 1,
  'test:ncert:linear': 1,
  'test:ncert:class9': 1,
  'test:native:apple-sign-in': 1,
  'test:ink:interaction': 1,
  'test:predictor': 1,
  'test:handwriting:cloud': 1,
  'test:jee:complex:blind': 1,
  'test:exam:handwriting': 1,
  'test:guest:boundary': 1,
  'test:marker:method': 1,
  'test:board:scheme': 1,
  'test:truthful-feedback': 1,
  'test:forms:diagrams': 1,
  'test:browser-run': 1,
  'test:ink:personal': 1,
  'test:working': 1,
  'test:exports': 1,
  'test:dream': 1,
  'test:qbank:isolation': 1,
  'test:interface:decisions': 1,
  'test:ink:gate-c-tools': 1,
  'test:smart:number-series-finance': 1,
  'test:marker:parse-fixes': 1,
  'test:marker:working': 1,
  'test:ncert:class8:rest': 1,
  'test:confirm:reading': 1,
  'test:reason': 1,
  'test:account:delete-link': 1,
  'test:pdf': 1,
  'test:sync:ack': 1,
  'test:marker:solution-sets': 1,
  'test:reason:v2': 1,
  'test:marker:ineq-regions': 1,
  'test:cbse:blind': 1,
  'test:reminders': 1,
  'test:reason:v3': 1,
  'test:levels': 1,
  'test:reason:curriculum': 1,
  'test:guardian:au': 1,
  'test:photo:no-device-ocr': 1,
  'test:plan': 1,
  'test:marker:derivative-forms': 1,
  'test:account:sign-out-everywhere': 1,
  'test:haptics': 1,
  'test:photo:cloud': 1,
  'test:reason:v4': 1,
  'test:account:export': 1,
  'test:streak': 1,
  'test:cbse:marking': 1,
  'test:readme': 1,
  'test:account:set-password': 1,
  'test:focus:push': 1,
  'test:ink:permission': 1,
  'test:ink:corpus': 1,
  'test:adaptive:sim': 1,
  'test:drafts:background': 1,
  'test:misconceptions:targeting': 1,
  'test:text-size': 1,
  'test:explain': 1,
  'test:plot': 1,
  'test:marker:verified': 1,
  'test:photo:practise': 1,
  'test:ink:stability': 1,
  'test:ink:doubts': 1,
  'test:sounds': 1,
  'test:india:weights': 1,
  'test:auto:read': 1,
  'test:ios:archive-gate': 1,
  'test:ios:status-bar': 1,
  'test:working:cloud': 1,
  'test:insights': 1,
  'test:ink:arbitration': 1,
  'test:exam:analysis': 1,
  'test:reading:floor': 1,
  'test:mcq:distinct': 1,
  'test:outbox': 1,
  'test:simulator:fleet': 1,
  'test:palette:form': 1,
  'test:progress:evidence': 1,
  'test:desk:import': 1,
  'test:ink:collector': 1,
  'test:instrument:plot': 1,
  'test:apple:not-on-sale': 1,
  'test:gateway': 1,
  'test:native:staging-journey': 1,
  'test:ink:structure': 1,
  'test:aurora': 1,
  'test:ink:feedback': 1,
  'test:ink:sets': 1,
  'test:ink:strip-blind': 1,
  'test:writing-hand': 1,
  'test:working:evidence': 1,
  // new in the student-style PR (1 Dec 2026), estimated on this scale from local runs (35 s and 50 s) at the ratio the neighbouring marking suites show:
  'test:student:style': 110,
  'test:restated:mutation': 130
};
const DEFAULT_WEIGHT = 3;

export function suiteChain() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const script = String(pkg.scripts?.test || '');
  const parts = script.split('&&').map(s => s.trim());
  const names = parts.map(part => {
    const m = part.match(/^npm run ([A-Za-z0-9:_.-]+)$/);
    if (!m) throw new Error(`package.json "test" is no longer a plain "npm run <name>" chain (saw "${part}"); update tools/ci-suite-shard.mjs before sharding it`);
    return m[1];
  });
  if (!names.length) throw new Error('package.json "test" names no suite');
  if (new Set(names).size !== names.length) throw new Error('package.json "test" names a suite twice');
  return names;
}

export function plan(of) {
  const names = suiteChain();
  const load = Array.from({ length: of }, () => 0);
  const owner = new Map();
  const ordered = names.map((name, i) => ({ name, i, w: WEIGHTS[name] ?? DEFAULT_WEIGHT }))
    .sort((a, b) => b.w - a.w || a.i - b.i);
  for (const { name, w } of ordered) {
    let best = 0;
    for (let s = 1; s < of; s += 1) if (load[s] < load[best]) best = s;
    owner.set(name, best + 1);
    load[best] += w;
  }
  const shards = Array.from({ length: of }, (_, s) => ({
    shard: s + 1,
    seconds: load[s],
    names: names.filter(name => owner.get(name) === s + 1)
  }));
  return { names, shards };
}

function arg(name) {
  const hit = process.argv.slice(2).find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

const of = Number(arg('of'));
if (!Number.isInteger(of) || of < 1) {
  console.error('usage: --of=<shards> with --list | --shard=<n> [--manifest=file] | --verify <manifest…>');
  process.exit(2);
}

if (process.argv.includes('--list')) {
  for (const s of plan(of).shards) console.log(`shard ${s.shard}/${of} ~${s.seconds}s: ${s.names.join(' ')}`);
  process.exit(0);
}

if (process.argv.includes('--verify')) {
  const files = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const { names } = plan(of);
  const seen = new Map();
  const problems = [];
  const shardsSeen = new Set();
  for (const file of files) {
    const m = JSON.parse(readFileSync(file, 'utf8'));
    if (m.of !== of) problems.push(`${file}: written for ${m.of} shards, expected ${of}`);
    if (shardsSeen.has(m.shard)) problems.push(`${file}: shard ${m.shard} reported twice`);
    shardsSeen.add(m.shard);
    if (m.status !== 0) problems.push(`${file}: shard ${m.shard} exited ${m.status}`);
    for (const done of m.completed || []) {
      seen.set(done, (seen.get(done) || 0) + 1);
    }
  }
  for (let s = 1; s <= of; s += 1) if (!shardsSeen.has(s)) problems.push(`shard ${s}/${of} left no manifest`);
  for (const name of names) {
    const n = seen.get(name) || 0;
    if (n !== 1) problems.push(`${name} completed ${n} times across the shards (must be exactly 1)`);
  }
  for (const name of seen.keys()) if (!names.includes(name)) problems.push(`${name} ran but is not in package.json "test"`);
  if (problems.length) {
    for (const p of problems) console.error(`  ✗ ${p}`);
    console.error(`SUITE SHARDS: FAIL — ${problems.length} problem(s) across ${files.length} manifests`);
    process.exit(1);
  }
  console.log(`SUITE SHARDS: PASS — ${names.length}/${names.length} suites of npm test completed exactly once across ${of} shards`);
  process.exit(0);
}

const shard = Number(arg('shard'));
if (!Number.isInteger(shard) || shard < 1 || shard > of) {
  console.error(`--shard must be 1..${of}`);
  process.exit(2);
}
const mine = plan(of).shards[shard - 1].names;
const manifest = arg('manifest');
const completed = [];
let status = 0;
console.log(`SUITE SHARD ${shard}/${of}: ${mine.join(' ')}`);
for (const name of mine) {
  const run = spawnSync('npm', ['run', name], { cwd: ROOT, stdio: 'inherit' });
  if (run.status !== 0) {
    status = run.status ?? 1;
    console.error(`SUITE SHARD ${shard}/${of}: ${name} failed (exit ${status}); later suites in this shard did not run`);
    break;
  }
  completed.push(name);
}
if (manifest) writeFileSync(manifest, `${JSON.stringify({ shard, of, status, completed }, null, 2)}\n`);
process.exit(status);
