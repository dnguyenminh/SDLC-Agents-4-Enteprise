/**
 * SA4E-450 — the fixtures of the CLAIM / REFERENCE model.
 *
 * WHY a helper: the escape that SA4E-450 must close was MEASURED on the live
 * tree — ONE block carried TWO claims (the quote belonged to CLAIM A, CLAIM B
 * pointed at a file that does NOT hold the quote) and the second claim was
 * never checked ⇒ the fabricated finding shipped as CONFIRMED. The fixtures
 * below pin the fix AND its fail-safe side (a reference note is NEVER blamed).
 *
 * THE COUNTERPART: `sa4e-450-real-fixtures.ts` holds the fixtures that must
 * NOT be downgraded (the fail-safe side of the first proof).
 */
import { EXPR_EVAL, PEGA_SIM } from './sa4e-450-fixtures.js';

/** The cited file of the REFERENCE notes (a real file, a real line). */
export const BACKEND_URL = 'extension/src/config/backend-url.ts';

/** The quote that IS in `PegaRuleSimulator.ts` (the cited range 84-87). */
const PEGA_QUOTE = 'const result = this.expressionEvaluator.evaluate(expression, context);';

/** The quote that IS in `backend-url.ts` (the cited line 11). */
const URL_QUOTE = 'export const DEFAULT_BACKEND_URL = "http://127.0.0.1:48721";';

/** A quote that exists NOWHERE (a fabrication). */
const FABRICATED_QUOTE = 'const totallyFabricatedSymbol = this.doesNotExistAtAll(nope);';

/**
 * AC-450-7 — the ESCAPE (the measured defect).
 *
 * The quote belongs to CLAIM A (`Đường dẫn`); CLAIM B (`File/line`) points at
 * a file that does NOT hold the quote ⇒ CLAIM B is UNBACKED ⇒ the block must
 * fail and the label must land on the citation line of CLAIM B.
 */
export const ESCAPE_CLAIM = [
  '### ✅ [CONFIRMED] — F-05: evalBinary in ExprNodeEvaluator is wrong',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **File/line:** \`${EXPR_EVAL}:101-106\``,
  '- **Impact:** the bug is in ExprNodeEvaluator.',
].join('\n');

/**
 * AC-450-7b — a REAL claim + a REFERENCE note (the note is never blamed).
 *
 * The claim keeps its real quote; the note points at another real file ⇒ the
 * block must survive untouched (no check, no downgrade, no label).
 */
export const REF_AFTER_CLAIM = [
  '### ✅ [CONFIRMED] — F-06: a real finding with a note',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **Ghi chú:** \`${BACKEND_URL}:11\``,
].join('\n');

/**
 * AC-450-7d — the REFERENCE stands right BEFORE the fence.
 *
 * The note is the NEAREST citation of the quote ⇒ without the CLAIM/REFERENCE
 * model it would steal the anchor ⇒ the real claim would be blamed (a false
 * downgrade). The claim must keep the anchor.
 */
export const REF_BEFORE_CLAIM = [
  '### ✅ [CONFIRMED] — F-09: the reference must not steal the anchor',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  `- **Ghi chú:** \`${BACKEND_URL}:11\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
].join('\n');

/**
 * AC-450-7c — TWO claims, each with its OWN real quote.
 *
 * Each claim owns the quote of its own file ⇒ no claim is unbacked ⇒ the
 * block must survive untouched (no false downgrade).
 */
export const TWO_REAL_CLAIMS = [
  '### ✅ [CONFIRMED] — F-08: two real claims',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **File/line:** \`${BACKEND_URL}:11\``,
  '```typescript',
  URL_QUOTE,
  '```',
].join('\n');

/**
 * AC-450-7e — the ESCAPE in its other variant (measured by the SM).
 *
 * EVERY citation of the block is a REFERENCE (`Ghi chú:`) and the quote is
 * FABRICATED. Without the fail-closed fallback nobody owned the anchor ⇒ the
 * check was skipped in silence ⇒ the block shipped as `[CONFIRMED]`.
 *
 * The block quotes code ⇒ it MUST have a subject ⇒ every citation of it
 * becomes a claim ⇒ the nearest one owns the anchor ⇒ the quote is checked
 * against the file it cites ⇒ it does NOT exist there ⇒ the block fails.
 */
export const ALL_REFERENCE = [
  '### ✅ [CONFIRMED] — F-07: everything is only a note',
  `- **Ghi chú:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  FABRICATED_QUOTE,
  '```',
  `- **Ghi chú:** \`${EXPR_EVAL}:101-106\``,
].join('\n');

/**
 * AC-450-7f — the FAIL-SAFE of the fallback (the control).
 *
 * The block has only a REFERENCE, but the file it cites DOES hold the quote ⇒
 * the evidence is backed ⇒ the block must survive untouched (no check, no
 * downgrade, no label).
 */
export const NOTE_REAL_QUOTE = [
  '### ✅ [CONFIRMED] — F-10: note whose file HAS the quote',
  `- **Ghi chú:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
].join('\n');

/**
 * AC-450-7g — a block that HAS a claim keeps its note unblamed.
 *
 * The block has a CLAIM (`Đường dẫn`) ⇒ the fallback never applies ⇒ the
 * REFERENCE owns no anchor and is never blamed (the AC-450-6 replay).
 */
export const CLAIM_AND_NOTE = [
  '### ✅ [CONFIRMED] — F-11: a claim with a note',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '```typescript',
  PEGA_QUOTE,
  '```',
  `- **Ghi chú:** \`${BACKEND_URL}:11\``,
].join('\n');
