/**
 * SA4E-450 — the fixtures that must NOT be downgraded (the fail-safe side).
 *
 * THE COUNTERPART of `sa4e-450-fixtures.ts`: the live r15 fixtures hold the
 * FABRICATED findings; this file holds the REAL ones and the edge cases:
 *   - a REAL quote (the fenced code IS the cited code);
 *   - a REAL quote that carries the worker's own `// L86` marker;
 *   - a REAL quote that holds a URL (`//` inside a literal — not a comment);
 *   - a REAL quote that holds a regex CHARACTER CLASS (`[\/\\]` — not a comment);
 *   - an ABSENCE claim without fenced code (it stays skipped);
 *   - a scope that mixes a REAL finding with a FABRICATED one;
 *   - PURE PROSE under a confirmed heading (it states no claim).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { F01, PEGA_SIM, REPO } from './sa4e-450-fixtures.js';

/** The lines of a repo file (empty when it cannot be read). */
function linesOf(rel: string): string[] {
  try { return fs.readFileSync(path.join(REPO, rel), 'utf8').split(/\r?\n/); } catch { return []; }
}

/** The file that holds the FILE_LIKE regex (a REAL regex with a character class). */
export const ANCHORS_FILE = 'extension/src/pi-workflow/peer/source-matcher-anchors.ts';

/** The lines of that file. */
const ANCHORS_LINES = linesOf(ANCHORS_FILE);

/** The REAL line of the FILE_LIKE regex (resolved — never a hard-coded number). */
export const REGEX_LINE = Math.max(1, ANCHORS_LINES.findIndex((l) => l.startsWith('const FILE_LIKE')) + 1);

/** The REAL text of that line (the quote must be byte-exact). */
export const REGEX_TEXT = ANCHORS_LINES[REGEX_LINE - 1] ?? '';

/**
 * A REAL finding: the fenced code IS the cited code (the `// L86` marker is the worker's own).
 */
export const REAL_FENCED = [
  '### ✅ [CONFIRMED] — finding that is REAL',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  'evaluateExpression(expression: string, context: PegaClipboardContext): unknown {',
  '  const result = this.expressionEvaluator.evaluate(expression, context);',
  '  return result.value.value; // L86',
  '}',
  '```',
].join('\n');

/** A REAL finding whose quote holds a URL — the `//` of the URL is NOT a comment. */
export const REAL_URL = [
  '### ✅ [CONFIRMED] — URL that is REAL',
  '- **Đường dẫn:** `extension/src/config/backend-url.ts:11`',
  '- **Mã:**',
  '```typescript',
  'export const DEFAULT_BACKEND_URL = "http://127.0.0.1:48721"; // L11',
  '```',
].join('\n');

/**
 * A REAL finding whose ONLY quote carries the worker's own `// L86` marker.
 *
 * The marker is NOT part of the quote ⇒ the stripper must remove it, else the
 * anchor exists nowhere and the REAL finding is flagged as fabricated.
 */
export const REAL_MARKED = [
  '### ✅ [CONFIRMED] — a REAL one-line quote with the worker marker',
  `- **Đường dẫn:** \`${PEGA_SIM}:86\``,
  '- **Mã:**',
  '```typescript',
  'return result.value.value; // L86',
  '```',
].join('\n');

/** A REAL finding whose quote holds a regex CHARACTER CLASS (the `//` is not a comment). */
export const REAL_REGEX = [
  '### ✅ [CONFIRMED] — a REAL quote whose regex holds a character class',
  `- **Đường dẫn:** \`${ANCHORS_FILE}:${REGEX_LINE}\``,
  '- **Mã:**',
  '```typescript',
  `${REGEX_TEXT} // L${REGEX_LINE}`,
  '```',
].join('\n');

/**
 * An ABSENCE claim without any fenced code (it stays skipped — never a verdict).
 *
 * THE REAL T1_F1 of the SA4E-445 T1 report: the cited line 100 is NOT the line
 * of `EnvConfigError` (it is at 20/71/82/…), so the absence wording is the ONLY
 * reason the claim is not a drift ⇒ the rule is load-bearing and testable.
 */
export const ABSENCE = [
  '**1. `e2e/src/__tests__/env.test.ts:100` — missing negative case for invalid IDE value (spec STC step 1 not tested)**',
  '- Symptom: `P2` is the only positive case in the env suite; there is no test asserting that an *unknown* IDE throws `EnvConfigError`.',
  "- Root cause: the spec's negative requirement is unverified by any test.",
].join('\n');

/**
 * S4 — a REAL finding and a FABRICATED one share ONE `[CONFIRMED]` heading.
 *
 * The heading is NOT inside the failing block (a rule separates them) ⇒ only
 * the ANCESTOR rule can downgrade it. The real finding must stay unlabelled.
 */
export const MIXED_SCOPE = [
  '### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC',
  '',
  '**#0 — a REAL finding**',
  '- **Đường dẫn:** `backend/src/server/routes/database.ts:1-5`',
  '',
  '---',
  '',
  F01,
].join('\n');

/**
 * S3 — PURE PROSE under a confirmed heading.
 *
 * The prose states no claim of its own ⇒ it must never be failed with
 * "no file:symbol citation" (a legitimate report is NEVER downgraded).
 */
export const PROSE_SCOPE = [
  '### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC',
  '',
  'Đã kiểm tra toàn bộ phạm vi, không phát hiện vấn đề nào.',
].join('\n');
