// Review evidence is account-wide, unlike the displayed topic table. Resolve
// names from every available curriculum section without changing evidence,
// ordering, or the current table's scope.
export function reviewCurriculumRows(curriculum) {
  return [...(curriculum?.years || []), ...(curriculum?.streams || [])]
    .flatMap(scope => scope.chapters || scope.subtopics || [])
    .filter(row => row.id && (row.name || row.title))
    .map(row => ({ id: row.id, name: row.name || row.title, strand: row.strand, requestable: row.requestable }));
}

export function reviewTopicRow(id, rows, reviewRows) {
  return rows.find(row => row.id === id && row.name)
    || reviewRows.find(row => row.id === id && row.name)
    || null;
}

// India links carry the current track, so a historical topic outside that
// profile's displayed scope can be named but must not offer a wrong-track link.
export function reviewCanPractise(topic, rows, allowOutsideScopeReview = true) {
  if (!topic || (Array.isArray(topic.requestable) && !topic.requestable.length)) return false;
  return allowOutsideScopeReview || rows.some(row => row.id === topic.id);
}

// Component-local bilingual UI copy, following diagrams/kitText.js. This
// label resolves a missing curriculum name; it carries no marking semantics.
export function unknownTopicLabel(language) {
  return language === 'hi' ? 'टॉपिक इस सूची में नहीं है' : 'Topic outside this list';
}
