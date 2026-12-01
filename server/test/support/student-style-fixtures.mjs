// The owner's fifth photographed page (27 November 2026): the product rule, as the production reader wrote it. Reader text only (no photo, nothing personal).
// The question is generated (the owner's own is not stored): seed 8's Differentiation Rules question with the prompt and key of the page; the derived step plan is re-derived from it.
import { withSchemePlan } from '../../../client/src/engine/schemePlans.js';
export const PRODUCT_RULE_PAGE = ['Use the product rule to find the gradient of y = (4x−3)(2x+1)', 'at the point where x = −1.', 'Let u = 4x − 3, v = 2x + 1', 'dy/dx = u′v + uv′', '= 4(2x+1) + (4x−3)(2)', '= 8x + 4 + 8x − 6', '= 16x − 2', 'At x = −1:', 'dy/dx = 16(−1) − 2', '= −16 − 2', '= −18', 'Gradient = −18'];
export const PRODUCT_RULE_PROMPT = 'Use the product rule to find the gradient of $y = (4x - 3)(2x + 1)$ at the point where $x = -1$.';
export function productRuleQuestion(G) {
  const { stepcheck: _drop, ...rest } = G.generateQuestion('y12-diff', 2, 8);
  return withSchemePlan({ ...rest, prompt: PRODUCT_RULE_PROMPT, answer: { value: -18 } }, 'y12-diff');
}
