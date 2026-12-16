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

export function savedHistoryFeedback(row) {
  const receipt = row?.serverReceipt, resolution = row?.resolution, replay = resolution?.replay;
  if (!row?.answered || row.discardedAt || row.examId || row.mode === 'exam' || row.payload?.multipart ||
      !text(row.serverQuestionId) || receipt?.authoritative !== true || receipt.resolved !== true ||
      receipt.invalid === true || receipt.revealed === true || receipt.fromServerEvent === true ||
      receipt.questionId !== row.serverQuestionId || !text(receipt.attemptId) ||
      !text(receipt.submissionId) || !Number.isFinite(receipt.serverAcknowledgedAt) ||
      receipt.submissionId !== resolution?.submissionId ||
      typeof resolution.correct !== 'boolean' || resolution.correct !== receipt.correct || !replay) return null;
  // The resolution's replay record proves this was a local committed
  // submission. The server receipt is the authority for its reported text;
  // never prefer a separate replay copy if it was changed or is stale.
  const report = receipt.stepReport;
  const lines = (Array.isArray(report?.lines) ? report.lines : []).flatMap(line => {
    if (!line || !text(line.text)) return [];
    return [{
      text: line.text, kind: savedLineKind(line),
      note: text(line.note),
      diagnosis: text(line.diagnosis?.message)
    }];
  });
  const feedback = text(receipt.feedback);
  if (!feedback && !lines.length) return null;
  // No geometry or line numbers are returned: the source page is not bound to
  // this submission here, and the reading floor may have excluded some lines.
  return {
    feedback, lines,
    excludedLines: Array.isArray(receipt.reading?.excludedLines) && receipt.reading.excludedLines.some(Number.isInteger)
  };
}
