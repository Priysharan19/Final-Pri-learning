// Display-only annotation provenance. This function is never used to mark a
// line, change a mark, or infer geometry from line counts. The caller has
// already verified original bytes equal the picture the reader saw.
const clean = s => typeof s === 'string' ? s.trim() : '';
const goodBox = b => b && [b.x,b.y,b.w,b.h].every(Number.isFinite)
  && b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1 && b.y + b.h <= 1;
const unique = keys => keys.every(Boolean) && new Set(keys).size === keys.length;
function contiguousOffset(haystack, needle) {
  if (!needle.length) return -1;
  const start = haystack.indexOf(needle[0]);
  return start >= 0 && needle.every((key,i) => haystack[start+i] === key) ? start : -1;
}

export function photoAnnotationFor({ original, submissionId, attemptId, report, readLines, submittedLines, floor } = {}) {
  if (original?.saved !== true || original.kind !== 'image' || !/^[0-9a-f]{64}$/.test(original.sha256 || '') ||
      typeof submissionId !== 'string' || !submissionId || typeof attemptId !== 'string' || !attemptId ||
      !Number.isFinite(floor) || !Array.isArray(readLines) || !Array.isArray(submittedLines) || !Array.isArray(report?.lines)) return null;
  // Only exact, ordered, one-to-one text alignment is evidence. An edited,
  // reordered or repeated line is not assigned a page position. Below-floor
  // lines are omitted from the same read sequence before alignment.
  const confident = readLines.filter(l => clean(l?.text) && l.uncertain === false && Number.isFinite(l.confidence) && l.confidence >= floor);
  const readKeys = confident.map(l => clean(l.text));
  const submitted = submittedLines.map(clean).filter(Boolean);
  const reported = report.lines.map(l => clean(l?.text));
  if (!unique(readKeys) || !unique(submitted) || !unique(reported)) return null;
  // Duplicates in the whole read also invalidate alignment, even if one was
  // below the floor: we need one actual place for every reported text.
  if (reported.some(key => readLines.filter(l => clean(l?.text) === key).length !== 1)) return null;
  const submittedAt = contiguousOffset(readKeys, submitted);
  const reportAt = contiguousOffset(submitted, reported);
  if (submittedAt < 0 || reportAt < 0) return null;
  const lines = [];
  for (let i = 0; i < reported.length; i++) {
    const read = confident[submittedAt + reportAt + i];
    if (!goodBox(read.box)) continue;
    const { x,y,w,h } = read.box;
    lines.push({ reportLine: i, box: { x,y,w,h } });
  }
  // A reading box cannot reliably locate two distinct lines when their
  // recognised rectangles overlap substantially; omit each conflicting one.
  const overlap = (a,b) => Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
    * Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  const distinct = lines.filter((a,i) => !lines.some((b,j) => i !== j && overlap(a.box,b.box) >= 0.5 * Math.min(a.box.w*a.box.h,b.box.w*b.box.h)));
  return distinct.length ? { version: 1, source: 'picture-reader', sha256: original.sha256, submissionId, attemptId, lines: distinct } : null;
}
