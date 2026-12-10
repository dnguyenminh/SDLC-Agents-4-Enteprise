/**
 * SA4E-450 (TA review) — the fixtures of the SCOPE fail-safe.
 *
 * WHY a helper: the TA review (F1, F2, F3) measured THREE defects that the
 * first proof did not cover. The fixtures below pin them AND their fail-safe
 * side (a legitimate finding is NEVER downgraded):
 *   - F1 — a heading that carries its OWN citation (a real file, a wrong
 *     range) must be verified as its own claim;
 *   - F2 — a blank line INSIDE a fenced code block must never cut the
 *     evidence in two (an unclosed fence at EOF is evidence too);
 *   - F3 — an incidental mention of a second real file must never blame a
 *     REAL finding (the SUBJECT of the block is the only claim that is).
 */
import { EXPR_EVAL, PEGA_SIM } from './sa4e-450-fixtures.js';

/** The quote that IS in `PegaRuleSimulator.ts` (the cited range 84-87). */
const PEGA_QUOTE = 'const result = this.expressionEvaluator.evaluate(expression, context);';

/** The quote of the F-01 finding (it exists NOWHERE — the fabrication). */
const FABRICATED_QUOTE = 'const tokens = this.tokenize(expression);';

/** The second REAL file of the F3 fixtures (it does NOT hold the quote). */
const DATABASE = 'backend/src/server/routes/database.ts';

/**
 * F2 — the F-01 shape with a BLANK LINE INSIDE the fenced code block.
 *
 * The old splitter cut the block at the blank line ⇒ the fence was broken ⇒
 * the scanner fell back to the INLINE anchor of the prose ⇒ the fabricated
 * fenced code was never judged.
 */
export const F01_BLANK_IN_FENCE = [
  '**#1 — F-01 (CRITICAL) — `PegaRuleSimulator.evaluateExpression` không xử lý null guard**',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  FABRICATED_QUOTE,
  '',
  "if (tokens.length === 0) throw new Error('Empty expression'); // L86-L87",
  '```',
  `- **File/line:** \`${PEGA_SIM}:84-87\``,
  '- **Impact:** Expression evaluation luôn fail khi tokenizer trả về null.',
].join('\n');

/**
 * F2 — the F-01 shape whose fence is NEVER CLOSED (the report ends inside it).
 *
 * The pasted code is still evidence ⇒ it must be judged (never skipped).
 */
export const F01_UNCLOSED_FENCE = [
  '**#1 — F-01 (CRITICAL) — `PegaRuleSimulator.evaluateExpression` không xử lý null guard**',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  FABRICATED_QUOTE,
  "if (tokens.length === 0) throw new Error('Empty expression'); // L86-L87",
].join('\n');

/**
 * F1 — a heading that carries its OWN citation (a REAL file, a WRONG range).
 *
 * The heading claims the defect is at `PegaRuleSimulator.ts:10-20` while the
 * evidence of the finding lives at 84-87 ⇒ the heading's own claim is wrong
 * ⇒ the heading must be downgraded + labelled (the body stays untouched).
 */
export const HEADING_WRONG_RANGE = [
  `### ✅ [CONFIRMED] — F-20: the null guard is missing in \`${PEGA_SIM}:10-20\``,
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  PEGA_QUOTE,
  '```',
].join('\n');

/**
 * F1 — the CONTROL: a heading whose cited file does NOT exist on disk.
 *
 * The missing-file pass owns that verdict (it removes the fabricated finding)
 * ⇒ the heading must not stay CONFIRMED.
 */
export const HEADING_MISSING_FILE = [
  '### ✅ [CONFIRMED] — F-21: the bug is in `backend/src/ghost.ts:10-20`',
  '- **Mô tả:** the cited file does not exist in the workspace.',
].join('\n');

/**
 * F3 — a REAL finding whose PROSE mentions a second REAL file.
 *
 * The mention is incidental (the evidence is backed by the first claim) ⇒ the
 * finding must survive untouched (no downgrade, no label).
 */
export const INCIDENTAL_PROSE = [
  '### ✅ [CONFIRMED] — F-22: a REAL finding that mentions another file',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  PEGA_QUOTE,
  '```',
  `The same pattern also appears in \`${DATABASE}:1-5\`.`,
].join('\n');

/**
 * F3 — a REAL finding whose `**Source:**` line names a second REAL file.
 *
 * The label alone decides NOTHING: the claim is excused because it is not
 * the SUBJECT of the block and the evidence IS backed.
 */
export const INCIDENTAL_SOURCE = [
  '### ✅ [CONFIRMED] — F-23: a REAL finding with a Source line',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **Source:** \`${DATABASE}:1-5\``,
].join('\n');

/**
 * F3 — the MIRROR of the escape (the SUBJECT must be backed).
 *
 * The block names `ExprNodeEvaluator` as the subject of the finding (the
 * heading + the Impact) ⇒ the claim on that file must hold the evidence ⇒
 * it does not ⇒ the block fails (the escape stays closed).
 */
export const SUBJECT_SOURCE_MIRROR = [
  '### ✅ [CONFIRMED] — F-24: evalBinary in ExprNodeEvaluator is wrong',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **Source:** \`${EXPR_EVAL}:101-106\``,
  '- **Impact:** the bug is in ExprNodeEvaluator.',
].join('\n');
