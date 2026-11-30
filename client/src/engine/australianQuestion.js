// Is this question one of the Prithagoras NSW Years 11-12 questions (a generated form of y11, y12, me11, me12, or a part of the author's bank A11, A12, X11, X12)?
// The display rules added for the student-style pages (exact restated maths, a redefinition of the question's own function, a claim label that is not a title) are for these
// questions only: the India edition's display is exactly what it was.
export const isAustralianQuestion = q => {
  if (!q || typeof q !== 'object') return false;
  if (typeof q._bank === 'string') return /^[AX](?:11|12)-/.test(q._bank);
  return typeof q.contentId === 'string' && /^gen:(?:y11|y12|me11|me12)-/.test(q.contentId);
};
