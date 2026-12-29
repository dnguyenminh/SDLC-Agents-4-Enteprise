/**
 * SA4E-450 — the LIVE fixtures of the r15 coordinator report.
 *
 * WHY a helper: the r15 report is the artifact that shipped FOUR fabricated
 * coordinator findings (F-01..F-04) under ONE `[CONFIRMED]` heading. The test
 * reads the REAL artifact (the delivered report of the live session) so the
 * regression can never drift away from the evidence; when the artifact is
 * absent (a fresh clone), an inline fallback with the SAME structure is used.
 *
 * THE COUNTERPART: `sa4e-450-real-fixtures.ts` holds the fixtures that must
 * NOT be downgraded (the fail-safe side of the proof).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The repo root (the fixture is a REAL artifact of this repo). */
export const REPO = path.resolve(__dirname, '../../../../..');

/** The cited file of F-01 / F-03 (88 lines — the quote does NOT exist). */
export const PEGA_SIM = 'backend/src/modules/pega/semantic/PegaRuleSimulator.ts';
/** The cited file of F-02 (107 lines — the quote does NOT exist). */
export const EXPR_EVAL = 'backend/src/modules/pega/expression/ExprNodeEvaluator.ts';
/** The cited file of F-04 (185 lines — the quote does NOT exist). */
export const ANALYZER = 'backend/src/modules/pega/semantic/analyzer-activity.ts';

/** F-01 — the fabricated "no null guard" finding (CRITICAL). */
export const F01 = [
  '**#1 — F-01 (CRITICAL) — `PegaRuleSimulator.evaluateExpression` không xử lý null guard**',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mô tả:** Bất kỳ biểu thức nào được đánh giá qua `evaluateExpression` đều ném lỗi.',
  '- **Mã:**',
  '```typescript',
  'const tokens = this.tokenize(expression);',
  "if (tokens.length === 0) throw new Error('Empty expression'); // L86-L87",
  '```',
  `- **File/line:** \`${PEGA_SIM}:84-87\``,
  '- **Impact:** Expression evaluation luôn fail khi tokenizer trả về null.',
].join('\n');

/** F-02 — the fabricated "missing null guard" finding (HIGH). */
export const F02 = [
  '**#2 — F-02 (HIGH) — `evalBinary` thiếu null guard**',
  `- **Đường dẫn:** \`${EXPR_EVAL}:101-106\``,
  '- **Mã:**',
  '```typescript',
  'if (a === null || b === null) {',
  "  throw new Error('Missing operand'); // L101-L106",
  '}',
  '```',
  '- **Impact:** Binary operation ném lỗi khi thiếu operand.',
].join('\n');

/** F-03 — the fabricated "does not parse expression" finding (CRITICAL). */
export const F03 = [
  '**#3 — F-03 (CRITICAL) — `PegaRuleSimulator` không parse expression**',
  `- **Đường dẫn:** \`${PEGA_SIM}:84-87\``,
  '- **Mã:**',
  '```typescript',
  'const tokens = this.tokenize(expression);',
  "if (tokens.length === 0) throw new Error('Empty expression'); // L86-L87",
  '```',
  `- **File/line:** \`${PEGA_SIM}:84-87\``,
  '- **Impact:** Similar to F-01, không parse expression trước khi tokenize.',
].join('\n');

/** F-04 — the fabricated "does not validate scope" finding (HIGH). */
export const F04 = [
  '**#4 — F-04 (HIGH) — `analyzer-activity.ts` không validate scope**',
  `- **Đường dẫn:** \`${ANALYZER}:89-95\``,
  '- **Mã:**',
  '```typescript',
  'const scope = activity.scope;',
  "if (!scope) throw new Error('Missing scope'); // L89-L95",
  '```',
  '- **Impact:** Activity analyzer thiếu validate scope trước khi xử lý.',
].join('\n');

/** The delivered report of the live r15 session (the REAL artifact). */
const REPORT_FILE = path.join(
  REPO, '.code-intel/sessions/d9487b76-e141-4533-8f3b-de18b25fbc24/delivered-report.json',
);

/** The inline fallback — the same structure, the same four findings. */
const FALLBACK = [
  '## BÁO CÁO REVIEW CUỐI CÙNG — 4 SCOPE (2026-12-09)',
  '',
  '---',
  '',
  '### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC',
  '',
  F01,
  '',
  '---',
  '',
  F02,
  '',
  '---',
  '',
  F03,
  '',
  '---',
  '',
  F04,
  '',
  '---',
  '',
  '### ❌ [REFUTED] — KHÔNG CÓ FINDINGS',
  '',
  '### ⚠️ GAPS / CHƯA ĐƯỢC KIỂM TRA',
].join('\n');

/** The live r15 report (the REAL artifact, or the inline fallback). */
export function r15Report(): string {
  try {
    const raw = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8')) as { report?: string };
    if (raw.report) return raw.report;
  } catch { /* the artifact is absent — the fallback is used */ }
  return FALLBACK;
}
