// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · reading order of a two-column page, restored from the reader's own line boxes
//
// 27 Nov 2026 (real reader output for the owner's stationary-points page). The page has a second column beside the working ("d²y/dx² = 24x - 72",
// "At x = 0: d²y/dx² = -72 < 0", "(local maximum)", ...). The reader returned the lines in the order it met them going down the page, one left line then
// one right line, so "(local maximum)" followed "Stationary points when dy/dx = 0:" and lost the line it comments on; two lines became "not checked".
//
// Conservative by design (independent review of PR #1140): the reader's order is changed ONLY when all of these hold, from the reader's own boxes
// (normalised 0 to 1; no prompt change, no key, no model, answer-blind):
//   1. exactly two columns: lines at or right of a gutter x are a column of three or more lines (three of them at least 0.15 of the page wide), the left
//      column has three or more lines in the same band, and the left-edges of the band's lines make exactly two clusters of three or more lines
//      (a three-column table is not two columns);
//   2. a clear gap for the whole shared height: no line of the band reaches within 0.03 of the gutter;
//   3. it is not a table: fewer than 60 % of the left lines have a right line on the same baseline (a table's rows align pairwise, row after row; the
//      reader already reads a table row by row);
//   4. the reader's order is demonstrably interleaved: inside the band it alternates between the columns at least twice.
// Otherwise the input is returned as it came (the same array).
//
// When applied the result is a complete partition of the band. Lines that reach across the gutter stay where their position puts them and split the page
// into bands, top to bottom; the band that holds the two columns is read as every left-column line (top to bottom) and then every right-column line, in the
// places those lines already held. No line is left between the other column's lines. A short parenthetical line is the line below its parent in its own
// column, so it follows the line directly above it there. Idempotent and total: any input it cannot judge comes back untouched.
// ─────────────────────────────────────────────────────────────────────────────

// The implementation is in handwritingProvider.js (that file imports nothing, by rule); this module is the name the tests and other callers import.
export { restoreReadingOrder, findGutter } from './handwritingProvider.js';
