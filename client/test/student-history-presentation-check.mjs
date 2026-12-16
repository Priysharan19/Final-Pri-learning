import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasCertifiedHistoryMarks } from '../src/pages/historyPresentation.js';
import { historyText } from '../src/pages/historyText.js';
import { reviewCurriculumRows, reviewTopicRow, reviewCanPractise, unknownTopicLabel } from '../src/progress/reviewLabels.js';

const currentRows = [{ id: 'ma12-calc', name: 'Calculus' }];
const curriculum = {
  years: [{ subtopics: currentRows }],
  streams: [{ subtopics: [
    { id: 'me12-calc', name: 'Further Calculus' },
    { id: 'me12-induction', name: 'Proof by Mathematical Induction' }
  ] }, { chapters: [{ id: 'in-test', title: 'Coordinate Geometry' }] }]
};
const labels = reviewCurriculumRows(curriculum);
assert.equal(reviewTopicRow('me12-calc', currentRows, labels).name, 'Further Calculus');
assert.equal(reviewTopicRow('me12-induction', currentRows, labels).name, 'Proof by Mathematical Induction');
assert.equal(reviewTopicRow('in-test', currentRows, labels).name, 'Coordinate Geometry');
assert.equal(reviewTopicRow('ma12-calc', currentRows, labels), currentRows[0]);
assert.equal(reviewTopicRow('removed-id', currentRows, labels), null);
assert.deepEqual(reviewCurriculumRows(null), []);
assert.equal(reviewCanPractise(reviewTopicRow('me12-calc', currentRows, labels), currentRows), true);
assert.equal(reviewCanPractise(reviewTopicRow('in-test', currentRows, labels), currentRows, false), false);
assert.equal(reviewCanPractise(currentRows[0], currentRows, false), true);
assert.equal(reviewCanPractise(null, currentRows), false);
assert.equal(reviewCanPractise({ id: 'offered-later', requestable: [] }, currentRows), false);
assert.equal(hasCertifiedHistoryMarks({ marksEarned: 0, marksPossible: 1 }), true);
assert.equal(hasCertifiedHistoryMarks({ marksEarned: 0, marksPossible: 1, repeat: true }), true);
assert.equal(hasCertifiedHistoryMarks({ marksEarned: 1, marksPossible: 2, repeat: true }), true);
for (const item of [{}, { marksEarned: null, marksPossible: 1 }, { marksEarned: 0, marksPossible: 0 }, { marksEarned: -1, marksPossible: 1 }, { marksEarned: 2, marksPossible: 1 }, { marksEarned: '0', marksPossible: 1 }]) {
  assert.equal(hasCertifiedHistoryMarks(item), false);
}
// Integration contract: both progress pages pass the all-sections labels;
// unknown topics don't become a raw id or a dead practice link.
for (const path of ['ProgressAustralia.jsx', 'IndiaProgress.jsx']) {
  assert.match(readFileSync(new URL('../src/pages/' + path, import.meta.url), 'utf8'), /reviewRows=\{reviewRows\}/);
}
const india = readFileSync(new URL('../src/pages/IndiaProgress.jsx', import.meta.url), 'utf8');
assert.match(india, /allowOutsideScopeReview=\{false\}/);
const au = readFileSync(new URL('../src/pages/ProgressAustralia.jsx', import.meta.url), 'utf8');
assert.match(au, /knownTopicName=\{displayName\}/);
const evidence = readFileSync(new URL('../src/progress/EvidenceProgress.jsx', import.meta.url), 'utf8');
assert.match(evidence, /reviewCanPractise\(topic, rows, allowOutsideScopeReview\) && <button/);
assert.match(evidence, /unknownTopicLabel\(language\)/);
assert.match(evidence, /const \{ t, language \} = useLanguage\(\)/);
assert.equal(unknownTopicLabel('en'), 'Topic outside this list');
assert.equal(unknownTopicLabel('hi'), 'टॉपिक इस सूची में नहीं है');
assert.equal(unknownTopicLabel('unexpected'), unknownTopicLabel('en'));
assert.match(evidence, /canonicalName !== item\.id/);
const history = readFileSync(new URL('../src/pages/History.jsx', import.meta.url), 'utf8');
assert.match(history, /hasCertifiedHistoryMarks\(item\) && <MarkStrip/);
assert.equal((history.match(/historyCopy\.repeatPractice/g) || []).length, 2);
assert.match(history, /const \{ t, language \} = useLanguage\(\)/);
assert.match(history, /const historyCopy = historyText\(language\)/);
assert.equal(historyText('en').repeatPractice, 'Repeat (practice only)');
assert.equal(historyText('hi').repeatPractice, 'दोहराव (केवल अभ्यास)');
assert.equal(historyText('unexpected').repeatPractice, historyText('en').repeatPractice);
assert.doesNotMatch(history, /!item\.repeat &&/);
assert.doesNotMatch(history, /const words = historyText/);
assert.match(history, /const words = normal\(query\)\.trim\(\)\.split/);
assert.equal((history.match(/const historyCopy = historyText\(language\)/g) || []).length, 2);
console.log('PASS: review labels and saved certified mark presentation');
