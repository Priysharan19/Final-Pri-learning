// Display-only projection of the text a resolving server submission already
// returned to this device. It does not consult the question's current answer,
// run a checker, use a first try, or reconstruct a receipt from sync metadata.
const text = value => typeof value === 'string' && value.trim() ? value : null;

function savedLineKind(line) {
  if (line.unreadable === true || line.unread === true || line.state === 'unread' || line.status === 'unread') return 'unread';
  if (line.status === 'break' || line.secondBreak === true || line.state === 'wrong') return 'wrong';
  if (line.status === 'ok' && (line.ecf === true || line.followsFromError === true)) return 'carried';
  if (line.status === 'ok' && line.state === 'arithmetic') return 'arithmetic';
  if (line.context === true || line.state === 'given' || line.state === 'condition') return 'context';
  if (line.status === 'ok' && !['unread', 'unverified', 'incomplete'].includes(line.state)) return 'checked';
  return 'unverified';
}

function committedHistoryReceipt(row) {
  const receipt = row?.serverReceipt, resolution = row?.resolution, replay = resolution?.replay;
  if (!row?.answered || row.discardedAt || row.examId || row.mode === 'exam' || row.payload?.multipart ||
      !text(row.serverQuestionId) || receipt?.authoritative !== true || receipt.resolved !== true ||
      receipt.invalid === true || receipt.revealed === true || receipt.fromServerEvent === true ||
      receipt.questionId !== row.serverQuestionId || !text(receipt.attemptId) ||
      !text(receipt.submissionId) || !Number.isFinite(receipt.serverAcknowledgedAt) ||
      receipt.submissionId !== resolution?.submissionId ||
      typeof resolution.correct !== 'boolean' || resolution.correct !== receipt.correct || !replay) return null;
  return receipt;
}

export function savedHistoryFeedback(row) {
  const receipt = committedHistoryReceipt(row);
  if (!receipt) return null;
  // The resolution's replay record proves this was a local committed
  // submission. The server receipt is the authority for its reported text;
  // never prefer a separate replay copy if it was changed or is stale.
  const report = receipt.stepReport;
  const lines = (Array.isArray(report?.lines) ? report.lines : []).flatMap((line, index) => {
    if (!line || !text(line.text)) return [];
    return [{
      index, text: line.text, kind: savedLineKind(line),
      note: text(line.note),
      diagnosis: text(line.diagnosis?.message)
    }];
  });
  const feedback = text(receipt.feedback);
  if (!feedback && !lines.length) return null;
  // Indices refer only to the recorded report, not inferred page positions.
  return {
    feedback, lines,
    excludedLines: Array.isArray(receipt.reading?.excludedLines) && receipt.reading.excludedLines.some(Number.isInteger)
  };
}

const SHA = /^[0-9a-f]{64}$/;
const MARKS = { checked: 'checked', wrong: 'first-error', carried: 'follows' };
const boxOk = b => b && [b.x,b.y,b.w,b.h].every(Number.isFinite)
  && b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1 && b.y + b.h <= 1;

// Only the original proof carried by this receipt may identify the page.
// Old ink stroke groups are not matched to judged lines by count alone.
export function savedHistoryOriginal(row) {
  const receipt = committedHistoryReceipt(row);
  const original = receipt?.original;
  if (original?.saved !== true || !text(original.id) || !SHA.test(original.sha256 || '') ||
      !['strokes','image'].includes(original.kind)) return null;
  const result = { id: original.id, sha256: original.sha256, kind: original.kind,
    questionId: receipt.questionId, submissionId: receipt.submissionId, attemptId: receipt.attemptId, photoMarkers: [] };
  const annotation = original.annotation;
  if (original.kind !== 'image' || ![1,2].includes(annotation?.version) || (annotation.version === 2 && annotation.questionId !== result.questionId) || annotation.source !== 'picture-reader' ||
      annotation.sha256 !== result.sha256 || annotation.submissionId !== result.submissionId ||
      annotation.attemptId !== result.attemptId || !Array.isArray(annotation.lines)) return result;
  const lines = receipt.stepReport?.lines;
  if (!Array.isArray(lines)) return result;
  const seen = new Set();
  const displayedBreak = lines.findIndex(l => l?.status === 'break');
  const firstBreak = Number.isInteger(receipt.stepReport.firstBreak) && receipt.stepReport.firstBreak === displayedBreak ? displayedBreak : -1;
  for (const item of annotation.lines) {
    if (!Number.isInteger(item?.reportLine) || item.reportLine < 0 || item.reportLine >= lines.length ||
        seen.has(item.reportLine) || !boxOk(item.box)) return { ...result, photoMarkers: [] };
    seen.add(item.reportLine);
    const line = lines[item.reportLine], kind = line && savedLineKind(line);
    const status = line && text(line.text) && (kind !== 'wrong' || item.reportLine === firstBreak) && MARKS[kind];
    if (status) result.photoMarkers.push({ line: item.reportLine, n: item.reportLine + 1, status, text: line.text, box: { ...item.box } });
  }
  return result;
}

// An authenticated original may carry the server's durable version-two
// projection. This helper checks identity again; the viewer also independently
// verifies the original byte digest before drawing any of these markers.
export function storedPhotoMarkers(original) {
  const a = original?.annotation;
  if (original?.kind !== 'image' || a?.version !== 2 || a.source !== 'picture-reader' ||
      !SHA.test(original.sha256 || '') || a.sha256 !== original.sha256 ||
      ![original.questionId,original.submissionId,original.attemptId].every(text) ||
      a.questionId !== original.questionId || a.submissionId !== original.submissionId || a.attemptId !== original.attemptId ||
      !Array.isArray(a.lines) || a.lines.length > 40 ||
      !(a.firstBreak === null || Number.isInteger(a.firstBreak) && a.firstBreak >= 0 && a.firstBreak < 40)) return [];
  const seen = new Set(), markers = [], boxes = [];
  const conflicts = (a,b) => Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
    * Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)) >= 0.5 * Math.min(a.w*a.h,b.w*b.h);
  for (const item of a.lines) {
    if (!Number.isInteger(item?.reportLine) || item.reportLine < 0 || item.reportLine >= 40 || seen.has(item.reportLine) || !boxOk(item.box) ||
        !text(item.report?.text) || item.report.text.length > 400 || boxes.some(box => conflicts(box,item.box)) ||
        a.firstBreak !== null && ((item.reportLine < a.firstBreak && item.report.status === 'break') ||
          (item.reportLine === a.firstBreak && item.report.status !== 'break'))) return [];
    seen.add(item.reportLine);
    boxes.push(item.box);
    const kind = savedLineKind(item.report);
    const status = (kind !== 'wrong' || item.reportLine === a.firstBreak && item.report.status === 'break') && MARKS[kind];
    if (status) markers.push({ line:item.reportLine, n:item.reportLine+1, status, text:item.report.text, box:{ ...item.box } });
  }
  return markers;
}
