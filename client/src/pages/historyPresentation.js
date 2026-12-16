// A mark strip is presentation of an existing certified mark, not an award of
// progress. Repeats may be marked while remaining excluded from progress.
export function hasCertifiedHistoryMarks(item) {
  const earned = item?.marksEarned;
  const possible = item?.marksPossible;
  return Number.isInteger(earned) && Number.isInteger(possible)
    && possible > 0 && earned >= 0 && earned <= possible;
}
