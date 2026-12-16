// Generic learning sync already carries an original proof on server-created
// grade events. Retain only that proof, never the original work or raw answer.
// The History viewer still fetches the page via the account-authenticated
// original endpoint and checks question/submission/attempt/id/kind + byte SHA.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-zA-Z0-9_-]{8,100}$/;
const SHA = /^[0-9a-f]{64}$/;
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const kindValid = kind => kind === 'strokes' || kind === 'image';

export function originalProofFromGradeEvent(event) {
  const p = event?.payload, original = p?.original;
  if (event?.kind !== 'graded-attempt' || event.deviceId !== 'server-grader' ||
      !matches(ID, event.id) || !matches(ID, event.entityId) ||
      p?.attemptId !== event.id || p.questionId !== event.entityId ||
      typeof p.correct !== 'boolean' || p.revealed === true ||
      !matches(ID,p.submissionId) || !matches(UUID,original?.id) || !matches(SHA,original?.sha256) ||
      !kindValid(original.kind) || (original.kind === 'strokes' ? p.inputMode !== 'ink' : p.inputMode !== 'photo')) return null;
  return { id: original.id, sha256: original.sha256, kind: original.kind,
    questionId: p.questionId, submissionId: p.submissionId, attemptId: p.attemptId };
}

export function originalProofForRestoredAttempt(row, profileId) {
  const proof = row?.restoredOriginalProof;
  if (!row || !profileId || row.pid !== profileId || row.remoteDeviceId !== 'server-grader' ||
      !matches(ID,row.remoteEventId) || !matches(ID,row.questionId) ||
      proof?.attemptId !== row.remoteEventId || proof.questionId !== row.questionId ||
      !matches(UUID,proof.id) || !matches(SHA,proof.sha256) || !matches(ID,proof.submissionId) ||
      !kindValid(proof.kind)) return null;
  return { id: proof.id, sha256: proof.sha256, kind: proof.kind, questionId: proof.questionId,
    submissionId: proof.submissionId, attemptId: proof.attemptId, photoMarkers: [] };
}
