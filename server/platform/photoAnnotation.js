// Display-only annotation provenance. This function is never used to mark a
// line, change a mark, or infer geometry from line counts. The caller has
// already verified original bytes equal the picture the reader saw.
const clean = s => typeof s === 'string' ? s.trim() : '';
const goodBox = b => b && [b.x,b.y,b.w,b.h].every(Number.isFinite)
  && b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1 && b.y + b.h <= 1;
const unique = keys => keys.every(Boolean) && new Set(keys).size === keys.length;
const overlap = (a,b) => Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
  * Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const conflicts = (a,b) => overlap(a,b) >= 0.5 * Math.min(a.w*a.h,b.w*b.h);
function contiguousOffset(haystack, needle) {
  if (!needle.length) return -1;
  const start = haystack.indexOf(needle[0]);
  return start >= 0 && needle.every((key,i) => haystack[start+i] === key) ? start : -1;
}

function matchedPhotoAnnotation({ original, submissionId, attemptId, report, readLines, submittedLines, floor } = {}) {
  if (original?.kind !== 'image' || !/^[0-9a-f]{64}$/.test(original.sha256 || '') ||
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
  const distinct = lines.filter((a,i) => !lines.some((b,j) => i !== j && conflicts(a.box,b.box)));
  return distinct.length ? { version: 1, source: 'picture-reader', sha256: original.sha256, submissionId, attemptId, lines: distinct } : null;
}

// Version one remains the same-device receipt format. Version two is the
// durable original's display-only projection; it carries no grade, solution,
// reading transcript or answer, only the exact matched report lines/states.
export function photoAnnotationFor(options = {}) {
  return options.original?.saved === true ? matchedPhotoAnnotation(options) : null;
}
const tiny = value => typeof value === 'string' && value.length <= 32 ? value : null;
const lineText = value => typeof value === 'string' && value.trim() && value.length <= 400;
function reportLineOf(line) {
  if (!lineText(line?.text)) return null;
  return { text: line.text, status: tiny(line.status), state: tiny(line.state),
    unreadable: line.unreadable === true, unread: line.unread === true,
    secondBreak: line.secondBreak === true, ecf: line.ecf === true,
    followsFromError: line.followsFromError === true, context: line.context === true };
}

export function durablePhotoAnnotationFor({ validatedOriginal, questionId, ...options } = {}) {
  if (typeof questionId !== 'string' || !questionId || !Array.isArray(options.report?.lines) || options.report.lines.length > 40) return null;
  // The caller has already parsed and checked the exact same picture bytes.
  // This candidate is only attached to a receipt if the original insert wins.
  const matched = matchedPhotoAnnotation({ ...options, original: validatedOriginal });
  if (!matched) return null;
  const reported = options.report.lines;
  const displayedBreak = reported.findIndex(l => l?.status === 'break');
  const firstBreak = Number.isInteger(options.report.firstBreak) && options.report.firstBreak === displayedBreak && displayedBreak >= 0 ? displayedBreak : null;
  const lines = matched.lines.flatMap(item => {
    const report = reportLineOf(reported[item.reportLine]);
    return report ? [{ ...item, report }] : [];
  });
  return lines.length ? { ...matched, version: 2, questionId, firstBreak, lines } : null;
}

// The original row binds this metadata to the same immutable mark. Reject a
// different identity or malformed projection instead of reconstructing it.
export function boundOriginalAnnotation(row, annotation) {
  if (row?.kind !== 'image' || annotation?.version !== 2 || annotation.source !== 'picture-reader' ||
      annotation.sha256 !== row.sha256 || !/^[0-9a-f]{64}$/.test(row.sha256 || '') || annotation.questionId !== row.question_id ||
      annotation.submissionId !== row.submission_id || annotation.attemptId !== row.attempt_id ||
      ![row.question_id,row.submission_id,row.attempt_id].every(v => typeof v === 'string' && v) ||
      !Array.isArray(annotation.lines) || !annotation.lines.length || annotation.lines.length > 40 ||
      !(annotation.firstBreak === null || Number.isInteger(annotation.firstBreak) && annotation.firstBreak >= 0 && annotation.firstBreak < 40)) return null;
  const seen = new Set(), lines = [];
  for (const item of annotation.lines) {
    if (!Number.isInteger(item?.reportLine) || item.reportLine < 0 || item.reportLine >= 40 || seen.has(item.reportLine) || !goodBox(item.box)) return null;
    const report = reportLineOf(item.report);
    if (!report || lines.some(line => conflicts(line.box,item.box)) ||
        annotation.firstBreak !== null && ((item.reportLine < annotation.firstBreak && report.status === 'break') ||
          (item.reportLine === annotation.firstBreak && report.status !== 'break'))) return null;
    seen.add(item.reportLine);
    const {x,y,w,h} = item.box;
    lines.push({ reportLine:item.reportLine, box:{x,y,w,h}, report });
  }
  return { version:2, source:'picture-reader', sha256:row.sha256, questionId:row.question_id,
    submissionId:row.submission_id, attemptId:row.attempt_id, firstBreak:annotation.firstBreak, lines };
}
