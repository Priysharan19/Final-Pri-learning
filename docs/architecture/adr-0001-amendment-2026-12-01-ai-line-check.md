# ADR-0001 amendment, 1 December 2026: the AI line check sends the question, the worked solution and the student's lines to the provider, after marking

Status: **decided by the owner (26 and 27 November, 1 December 2026); built behind a switch that is OFF.** It supersedes, for this one purpose, the 22 November 2026 position in
`adr-0001-amendment-2026-11-19-ai-written-comments.md` that "no model writes marking comments". It does not change anything else: handwriting transcription stays answer-blind and
unchanged, a model never sets or changes a mark, and marking stays online-only and server-authoritative.

## What the owner decided

- 26 November 2026: working lines may be sent to the model so that every line can be checked.
- 27 November 2026: "make every line verified, you literally have open ai"; detailed annotated marking; on every question.
- 1 December 2026: "build the whole structure where open ai gives the feedback too and detailed feedback."

## What changes (and what is the departure from the ADR)

ADR-0001 section 6 limits what the reader sends to the provider (the image, at most a symbol list; never the stem text). The line check is a SEPARATE, LATER server call and sends:

1. the question's text (the public prompt);
2. the lines of the student's working, as transcribed or typed;
3. the engine's verdict and short reason per line, and its mark-allocation rows and totals;
4. the question's **worked solution and answer**, as a reference for checking (this is allowed here because this is not transcription, the student has already submitted, and the answer is
   shown to the student once the question resolves; measured: without it the model leaves more lines unchecked and, in one small test, ticked a wrong line the reference would have caught).

Never an image, a name, an email, an identifier, a mark decision or a timestamp. `store: false`. Only for a submitted and marked practice or task answer, only on the Prithagoras
service, never in Rush, Match, placement or review.

## Why this does not break the engine's authority

The model proposes, the engine decides (AGENTS.md). Its text is display only, labelled once as "Feedback written by AI. Marks are set by Pri's engine.", and it passes the engine first:
the veto (an AI "correct" the engine can refute is dropped; a provable line becomes an engine tick with the engine's own reason), the sentence guards (statement verification,
content filter, anti-hallucination), and the engine's award data for any sentence about marks. The reply to the submit does not wait for it and is identical with it on and off.

## Research boundary conditions (recorded, not waived)

`docs/research/MATH_TRUTH_FIRST_BREAK_FORMAL_VERIFICATION_DEEP_DIVE.md` sections 25 to 27: a model may propose and explain; verification precedes language; hallucinated feedback harms.
`V7_RESEARCH_CLAIM_AND_FALSIFIER_LEDGER.md`: a bounded model route earns authority only after prospective false-correct floors on frozen and live benchmarks. The layer is given **no**
authority; its evaluation is synthetic, so no efficacy or accuracy claim is made. The false-correct direction (a wrong line shown AI-checked) is measured separately and is the number to
watch before the switch is turned on.

## Accepted residual risk (product decision, 1 December 2026)

The owner directed on 27 November and 1 December 2026 that OpenAI verify every line. A line the engine cannot evaluate in isolation therefore rests on the model: it is shown as
"AI-checked" with the on-page disclosure, never as engine-verified. The engine veto stops a part of the planted lines (the permanent adversarial suite,
`server/test/ai-line-check-adversarial-check.mjs`, prints the count and lists what remains by kind); a positive comment ("consistent", "correct") appears only on a line that ends
as an engine tick or an accepted AI-checked tick, and a line that ends "not checked" reads "Not checked by the engine." Marks are the engine's alone and are byte-identical with the layer on and off.

A bare-angle trigonometric line with no stated mode (`sin 30 = 0.5`, `sin 30 = -0.988`) is true in one angle mode and false in the other, so the veto leaves it alone unless the
question fixes the mode; such a line can be AI-checked on the model's word. This is part of the accepted residual risk.

## Not decided here

- The Privacy and Terms sentences (drafted for the owner's sign-off, not published) and the consent-sheet wording.
- Whether the existing handwriting off-switch also turns this off.
- Switching it on: a Railway variable the owner sets, after seeing the evaluation.
