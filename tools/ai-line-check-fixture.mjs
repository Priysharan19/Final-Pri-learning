#!/usr/bin/env node
// Builds client/test/fixtures/ai-line-check-product-rule.json from a REAL provider answer captured by tools/ai-line-check-eval.mjs --note:
// the stored model text is replayed through the layer's own code (no provider call), so what the fixture holds is exactly what the guard lets through.
//   node tools/ai-line-check-fixture.mjs <eval --out dir holding note-pages.json> [--id owner:product-rule]
import '../server/test/support/hermetic.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { stepEvidence } from '../server/platform/markerOps.js';
import { adoptProved } from '../client/src/engine/provedLines.js';
import * as AI from '../server/platform/aiLineCheck/index.js';

const dir = process.argv[2];
const id = (process.argv.find(a => a.startsWith('--id=')) || '--id=owner:product-rule').slice(5);
if (!dir) { console.error('usage: node tools/ai-line-check-fixture.mjs <dir> [--id=<page id>]'); process.exit(2); }
const rec = JSON.parse(fs.readFileSync(path.join(dir, 'note-pages.json'), 'utf8')).find(r => r.id === id);
if (!rec) { console.error('no such page'); process.exit(2); }
const Q = { id: 'owner-product-rule', answerType: 'numeric', answer: { value: Number(rec.key) }, prompt: rec.prompt, steps: [] };
const ev = stepEvidence(Q, String(rec.key), rec.lines.join('\n'), { correct: true }, { slipWarnings: true });
const shown = ev.shownReport ? adoptProved(ev.stepReport, ev.shownReport) : ev.stepReport;
const env = { PRI_FEATURE_AI_LINE_CHECK: '1', PRI_EDITION: 'prithagoras', PRI_HANDWRITING_API_KEY: 'k'.repeat(32), PRI_PAID_CALLS_PER_HOUR: '1', PRI_PAID_CALLS_PER_DAY: '1' };
const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ output_text: rec.rawText, usage: rec.stats?.usage || null }), text: async () => '' });
AI.clearCache();
const result = await AI.runAiLineCheck({ question: Q, questionId: 'fixture', working: rec.lines.join('\n'), report: shown, reference: `Answer: ${rec.key}`, answer: { key: { kind: 'numeric', value: Number(rec.key) }, correct: true, submitted: Number(rec.key) }, marks: rec.marks, env, fetchImpl });
const report = AI.applyAiLineCheck({ report: shown, result, working: rec.lines.join('\n'), marksFinal: { awarded: rec.marks.awarded, possible: rec.marks.possible } });
const out = { about: 'The owner\'s product-rule page marked with the AI line check on. The model text is a REAL provider answer (gpt-5.6-terra, captured 1 Dec 2026 by tools/ai-line-check-eval.mjs --note); the report is the engine\'s real output with the layer folded in by the layer\'s own code. The award rows are ILLUSTRATIVE (the evaluation question carries no scheme).',
  lines: rec.lines, stepReport: report };
const to = new URL('../client/test/fixtures/ai-line-check-product-rule.json', import.meta.url);
fs.mkdirSync(new URL('.', to), { recursive: true });
fs.writeFileSync(to, JSON.stringify(out, null, 1) + '\n');
console.log(`fixture written: ${report.lines.length} lines, ${report.lines.filter(l => l.ai).length} AI lines, ${report.lines.filter(l => l.aiComment).length} explained engine lines, note ${report.aiFeedback?.note ? 'yes' : 'no'}, mark sentences ${report.aiFeedback?.markJustification?.length ?? 0}`);
