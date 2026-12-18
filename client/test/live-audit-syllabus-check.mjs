import { CHAPTER_TEXT } from '../src/instrument/chapterText.js';
// SYNTHETIC regression for the live 16 Dec 2026 audit. No student data, no service calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scopeFor, figureFor, chapterTopicActivity, australianFigureFor, inductionCells, binomialWeights } from '../src/instrument/chapters.js';
import { CURRICULUM, STREAM_CURRICULUM, streamSubtopics, scopeForYear, collapseList } from '../src/engine/curriculum.js';
import { plannedMinutesPercent } from '../src/plan/copy.js';
import { normalPdf } from '../src/diagrams/geometry.js';
import ext1Notes from '../src/notes/nsw/notes-nsw-e3-ext1.js';
import ext2Notes from '../src/notes/nsw/notes-nsw-e3-ext2.js';
const source = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const decorate = rows => collapseList(rows).map(row => ({ ...row, requestable: [2], attempts: 3 }));
const curriculum = {
  years: CURRICULUM.map(y => ({ year: y.year, subtopics: decorate(y.subtopics) })),
  streams: Object.keys(STREAM_CURRICULUM).map(key => ({ key, subtopics: decorate(streamSubtopics(key)) }))
};
for (const [year, pathway] of [[10,'advanced'],[11,'standard'],[12,'standard'],[11,'advanced'],[12,'advanced'],[11,'ext1'],[12,'ext1'],[12,'ext2']]) {
  const actual = scopeFor(curriculum, { course:'nsw', year, pathway }).subtopics;
  const expected = collapseList(scopeForYear(year, pathway).own);
  assert.deepEqual(actual.map(r => r.id).sort(), expected.map(r => r.id).sort(), `course ${year} ${pathway}`);
  assert.ok(actual.every(r => r.attempts === 3 && r.requestable[0] === 2), 'original evidence preserved');
}
assert.ok(scopeFor(curriculum, { course:'nsw', year:12, pathway:'ext1' }).subtopics.some(r => /induction/i.test(r.name)), 'global chapter name search can now discover induction');
assert.equal(scopeFor({ years: curriculum.years, streams: [] }, { course:'nsw',year:12,pathway:'standard' }), null, 'no fallback from a missing Standard course to Advanced');
const hidden = { years:[{year:12,subtopics:[{id:'a',requestable:[2]}]}],streams:[{key:'ext1-12',subtopics:[{id:'a',requestable:[3]},{id:'b',requestable:[]},{id:'c',requestable:[4]}]}] };
assert.deepEqual(scopeFor(hidden,{year:12,course:'nsw',pathway:'ext1'}).subtopics.map(r=>r.id), ['a','c'], 'deduplicate and filter empty rows');
const india = { years:[{year:12,subtopics:[{id:'cbse',requestable:[2]}]}],streams:[{track:'jee-main',year:12,subtopics:[{id:'jee',requestable:[3]}]}] };
assert.deepEqual(scopeFor(india,{course:'in',year:12}).subtopics.map(r=>r.id), ['cbse']);
assert.deepEqual(scopeFor(india,{course:'in',year:12,indiaTrack:'jee-main'}).subtopics.map(r=>r.id), ['jee']);
for (const name of ['Random Variables: Practice','Random variables','Normal distribution','Probability density functions']) assert.equal(figureFor(name),'normal',name);
// The Australian preview must use an explicit curricular example, not a
// generic wave inferred from a substring in the chapter name.
for (const [id, expected] of [['me12-induction','induction'],['me12-binomial','binomial'],['y11-explog','exponential'],['y11-quadfunc','parabola'],['y12-stats','normal'],['y12-integration','overview'],['mex-complex','overview'],['not-a-topic','overview'],['toString','overview']]) assert.equal(australianFigureFor(id), expected);
assert.equal(new Set(inductionCells.map(c => `${c.x}:${c.y}`)).size,16);
for (let n=1;n<=4;n++) {
  assert.equal(inductionCells.filter(c => c.layer===n).length,2*n-1);
  assert.equal(inductionCells.filter(c => c.layer<=n).length,n*n);
}
const choose = (n,k) => Array.from({length:k},(_,i)=>(n-i)/(i+1)).reduce((a,b)=>a*b,1);
assert.deepEqual(binomialWeights,Array.from({length:7},(_,k)=>Math.round(choose(6,k))));
assert.equal(binomialWeights.reduce((a,b)=>a+b,0),64);
assert.match(source('instrument/ChapterScope.jsx'), /parabola: x => \(2 \* x \* x - 7 \* x \+ 3\) \/ 3,/);
assert.ok(Math.abs(normalPdf(0) - 1/Math.sqrt(2*Math.PI)) < 1e-12);
assert.ok(normalPdf(1) < normalPdf(0) && normalPdf(-1) === normalPdf(1));
assert.match(source('instrument/ChapterScope.jsx'), /normal: x => Math\.exp\(-x \* x \/ 2\) \/ Math\.sqrt\(2 \* Math\.PI\)/);
assert.match(source('instrument/ChapterScope.jsx'), /normal: 'y = .*sqrt.*pi.*e\^\{-x\^2\/2\}'/);
for (const notes of [ext1Notes, ext2Notes]) {
  const caption = Object.values(notes).flatMap(ch => ch.diagrams).find(d => d.spec.kind === 'sequenceExplorer' && d.spec.step === 2);
  assert.ok(caption);
  assert.match(caption.note, /initial.*(?:a=1|first term)/);
  assert.match(caption.note, /chang(?:e|ing).*\$[ad]/i);
  assert.match(caption.note, /reset/i);
}
assert.match(source('pages/ProgressAustralia.jsx'), /scopeFor\(curriculum, user\)/);
assert.match(source('instrument/IndexPage.jsx'), /rememberScope=\{\x60profile\.\$\{user\.id\}/);
assert.match(source('guest/QuestionPicker.jsx'), /rememberedChoice\(edition, rememberScope\)/);
assert.match(source('hsc/HscPriorities.jsx'), /user\.pathway === 'ext1' && courses\.includes\('extension1'\)/);
assert.equal(plannedMinutesPercent({done:1,total:1,minutesDone:2,minutesPlanned:15,fraction:1}), 13, 'all sessions started is not all time practised');
assert.equal(plannedMinutesPercent({minutesDone:20,minutesPlanned:15}), 100);
assert.equal(plannedMinutesPercent({minutesDone:0,minutesPlanned:0}), 0);
assert.equal(plannedMinutesPercent({minutesDone:-2,minutesPlanned:15}), 0);
assert.match(source('home/PlanCard.jsx'), /plannedMinutesPercent\(progress\)/);
assert.match(source('instrument/CommandBar.jsx'), /setCurriculumState\('loading'\)/);
assert.match(source('instrument/CommandBar.jsx'), /user\?\.pathway, user\?\.indiaTrack/);
assert.match(source('instrument/instrument.css'), /\.btn-primary:disabled[^{}]*[\s\S]*?background: var\(--in-l3\);/);
assert.match(source('guest/QuestionPicker.jsx'), /choice\.form === 'written'.*guest\.signupWritten/);
const en = (await import('../src/i18n/strings.en.js')).default;
const hi = (await import('../src/i18n/strings.hi.js')).default;
assert.match(en['settings.cloudHandwritingCopy'], /A photograph can include whatever is in the frame/);
assert.match(hi['settings.cloudHandwritingCopy'], /फ़ोटो में फ़्रेम की कोई भी चीज़/);
console.log('LIVE AUDIT SYLLABUS: PASS — 8 NSW profiles, India tracks, availability, induction search scope, normal curve, induction captions and profile-specific picker wiring');

import { scopeDraftReplacement, practiceRequestFromQuery } from '../src/lib/practiceLinks.js';
import { historyText } from '../src/pages/historyText.js';
import { weekBudgetNote } from '../src/plan/copy.js';
const draft = { id: 'sample', subtopic: 'y12-stats', difficulty: 1 };
const smart = practiceRequestFromQuery(new URLSearchParams());
scopeDraftReplacement(smart, draft.id, draft);
assert.equal(smart.mode, 'topic');
assert.equal(smart.subtopic, draft.subtopic);
assert.equal(smart.difficulty, 1);
for (const [query, id] of [['subtopic=y12-diff&dotpoint=1',draft.id],['','other']]) {
  const body = practiceRequestFromQuery(new URLSearchParams(query));
  const before = {...body};
  scopeDraftReplacement(body, id, draft);
  assert.deepEqual(body, before);
}
for (const lang of ['en','hi']) {
  const labels = historyText(lang);
  assert.equal(new Set([labels.summary, labels.original, labels.details].filter(Boolean)).size, 3);
  for (const [planned, goal] of [[111,150],[70,60]]) {
    const message = weekBudgetNote(lang, planned, goal, 10);
    assert.match(message, lang === 'hi' ? /चुने गए सप्ताह/ : /selected week/);
    for (const n of [planned, goal, 10]) assert.ok(message.includes(String(n)));
  }
}
assert.equal(source('plan/PlanPage.jsx').split('weekBudgetNote(').length, 2);
assert.equal(source('pages/History.jsx').split('historyCopy.summary').length, 3);
// Both surfaces must use the same established evidence floor. Four attempts
// and even many receipt-only questions are started, not practised.
const topics = { id: 'y12-sample', dotpoints: [
  { id: 'nsw-a', attempts: 1, correct: 1 },
  { id: 'nsw-b', attempts: 4, correct: 4 },
  { id: 'nsw-c', attempts: 5, correct: 0 },
  { id: 'nsw-d', attempts: 0 },
  { id: 'nsw-e', attempts: 0 }
] };
assert.deepEqual(chapterTopicActivity(topics, { dotpoints: { 'nsw-d': { questions: 12 }, '4': { questions: 1 } } }), {
  states: ['started', 'started', 'practised', 'started', 'empty'], total: 5, practised: 1, started: 3
});
assert.deepEqual(chapterTopicActivity({ id: 'cbse-sample', dotpoints: [{ id: 'cbse-sample#0', key: '0', attempts: 0 }, { id: 'cbse-sample#1', key: '1', attempts: 0 }] }, { dotpoints: { '1': { questions: 1 } } }).states, ['empty', 'started']);
assert.deepEqual(chapterTopicActivity({ id: 'legacy', dotpoints: ['a', 'b'] }, { dotpoints: { '0': { questions: 1 } } }).states, ['started', 'empty']);
assert.deepEqual(chapterTopicActivity({}, {}).states, []);
assert.ok(source('instrument/IndexPage.jsx').includes('chapterTopicActivity(c.row, marks[c.row.id])'));
assert.ok(source('instrument/MapPage.jsx').includes('chapterTopicActivity(node.row, node.marks)'));
assert.ok(source('instrument/MapPage.jsx').includes("if (started) return t('inst.tickStarted'"));
assert.ok(source('instrument/MapPage.jsx').includes("if (practised) return t('inst.mapMetaTopics'"));
assert.ok(source('instrument/MapPage.jsx').includes('node.evidence.attempts || Number(node.marks?.questions)'));
assert.ok(source('instrument/IndexPage.jsx').includes('100 * (practised + started)'));
assert.ok(source('pages/NswNotes.jsx').includes("!done ? t('notes.loading') : failed ? null"));
assert.ok(source('components/CloudAccountPanel.jsx').includes('saleAvailable !== null && sellsPremium(saleAvailable)'));
assert.ok(source('pages/SettingsLegacy.jsx').includes('saleAvailable === true && sellsPremium(saleAvailable)'));
assert.ok(source('theme.css').includes('.mcq-opt .mcq-text { flex: 1 1 0%'));
console.log('AU recovery, history, loading, progress and planner regressions passed');

assert.deepEqual(Object.keys(CHAPTER_TEXT.en), Object.keys(CHAPTER_TEXT.hi));
for (const key of Object.keys(CHAPTER_TEXT.en)) {
  assert.ok(CHAPTER_TEXT.en[key].trim() && CHAPTER_TEXT.hi[key].trim(), key);
  assert.deepEqual(CHAPTER_TEXT.en[key].match(/\{\w+\}/g), CHAPTER_TEXT.hi[key].match(/\{\w+\}/g), key);
}

// Every personal task selector consumes the already validated current-course
// scope, and creation fails shut if a previously selected topic left it.
assert.match(source('pages/Tasks.jsx'), /scopeFor\(curriculum, user\)\?\.subtopics/);
assert.match(source('pages/Tasks.jsx'), /form\.subtopics\.every\(id => scopedIds\.has\(id\)\)/);
assert.match(source('pages/Tasks.jsx'), /!india && !selectionInScope/);
assert.match(source('pages/Tasks.jsx'), /aria-pressed=\{form\.subtopics\.includes\(s\.id\)\}/);
assert.match(source('components/QuestionCard.jsx'), /if \(!coverage\.complete\) \{[\s\S]*?return;[\s\S]*?if \(coverage\.singlePage\) \{ decodePhoto/);
assert.match(source('components/QuestionCard.jsx'), /const joined = texts\.join[^;]*;[\s\S]*?pendingPdf\.current = dataURL;/);
console.log('COMPETITIVE PARITY FOUNDATION: PASS — task scope and complete-document grading wiring');
