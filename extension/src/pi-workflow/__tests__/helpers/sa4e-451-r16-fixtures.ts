/**
 * SA4E-451 — the FAITHFUL FIXTURE of the live E2E `preuat-qwen16k-r16`.
 *
 * SOURCE (read-only, byte-for-byte):
 *   `.code-intel/sessions/925b6ff4-df55-43fd-8d80-f682f34d6884/`
 *     worker-findings-index.json
 *     findings/dev-agent-backend-src-modules-pega-expression-files-backend--r2-f5560a1f.md
 *     findings/dev-agent-backend-src-modules-pega-semantic-files-backend-sr-r1-af1a8ca8.md
 *     findings/dev-agent-backend-src-modules-pega-expression-files-backend--r2-9570b9da.md
 *     findings/dev-agent-backend-src-modules-pega-semantic-files-backend-sr-r2-0f161a4a.md
 *
 * WHY A FIXTURE: the `.pi/` folder is gitignored ⇒ the real session cannot
 * be part of the test suite. This file embeds the EXACT measured fields
 * and the EXACT body text of the 4 relevant rows of the real index (the
 * 11-row census) ⇒ the replay is a REPLAY, not a mock-up.
 *
 * THE 4 ROWS:
 *   #656642 — a REVIEW row (`verifier: false`, declared 1, 0 verdict lines);
 *   #656668 — the BUG row (a VERIFIER row, declared 2, CONFIRMED 0 ·
 *             REFUTED 3 · CORRECTED 2 — BOTH corrected lines are denials);
 *   #656677 — a VERIFIER row that is NOT a refutation (2 CORRECTED survive);
 *   #656694 — a VERIFIER row with 0 verdict lines (declared 2).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkerFindingIndexEntry } from '../../session-host/worker-findings-types.js';

/** The EXACT body of the row #656642 (dev-agent-backend-src-modules-pega-semantic-files-backend-sr-r1-af1a8ca8.md). */
export const R16_BODY_656642 = `FINAL REPORT

I reviewed the three in-scope files fully. The strongest candidate defect is in PegaRuleSimulator.ts:86, where \`evaluateExpression\` returns \`result.value.value\` with no null/undefined guarding. This risks a TypeError if \`expressionEvaluator.evaluate()\` returns null, undefined, or a shape other than \`{ value: { value: X } }\` — a reproducible wrong-output/exception symptom at the root-cause line. I could not fully verify the evaluator's return contract (out of scope), so this is a real null-safety gap but partially unverified. I checked analyzer-ui.ts (1-114) and analyzer-declare.ts (1-92) and found no concrete logic/null/edge bugs; the only anomalies (cosmetic "propert(ies)" at analyzer-declare.ts:86, default 'Rule-Connect-REST' at analyzer-ui.ts:61) are not defects.

FINDINGS: 1

FINDINGS: 1`;

/** The EXACT body of the row #656668 (dev-agent-backend-src-modules-pega-expression-files-backend--r2-f5560a1f.md). */
export const R16_BODY_656668 = `Final report below. FINDINGS: 2

Files I ACTUALLY READ this session: PegaExpressionAst.ts (1-92), ExprNodeEvaluator.ts (80-107, 130-143), PegaClipboardContext.ts (1-143). ExprOperators.ts could not be re-read (read was evicted mid-read in my first turn), so F1/F2 are unverified against fresh lines. [SYSTEM-CHECK: read OK]

1. backend/src/modules/pega/expression/ExprOperators.ts:37 — CLAIMED: \`a && b\` where \`a\` is not boolean yields \`undefined\` instead of a boolean. REFUTED based on design — the operator reads operands' \`.boolean\` getter explicitly before applying JS logical operator, so the result is always boolean. (Unverified: could not re-read exact lines 31-58 of ExprOperators.ts; needs re-verification to confirm it uses \`.boolean\`, not raw JS operators.)

2. backend/src/modules/pega/expression/ExprOperators.ts:43,45,47 — CLAIMED: relational/arithmetic call \`.number\` directly and yield NaN when operand is text/null. CORRECTED — \`.number\` is a PegValue getter (PegaExpressionAst.ts:32-39) that returns \`Number(this.value)\` for Text (0 if NaN) and 0 for other types; it never returns undefined, so no NaN/undefined bug. (Note: \`@if\` at PegaExpressionAst.ts:77 does pass \`args[0].boolean\` straight into JS ternary, which could return non-boolean, but that is a separate operator path.)

3. backend/src/modules/pega/expression/ExprNodeEvaluator.ts:104 — REFUTED — empty-string library yields \`@.foo\`, which does not collide with \`@foo\`; the key logic is safe, no bug.

4. backend/src/modules/pega/expression/PegaClipboardContext.ts — CORRECTED/REFUTED — \`findPage\`/\`findPageInTree\` read cleanly, return undefined gracefully, no null-safety defects.

FINDINGS: 2`;

/** The EXACT body of the row #656677 (dev-agent-backend-src-modules-pega-expression-files-backend--r2-9570b9da.md). */
export const R16_BODY_656677 = `FINAL REPORT

**ExpressionAstBuilder.ts** (read 1-142) — UNVERIFIED (system-check failed: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)) 4 leniency defects: [SYSTEM-CHECK: read OK]

1. ExpressionAstBuilder.ts:43 — \`visitPlaceholderExpr\` does \`ctx.PLACEHOLDER().getText().slice(1, -1)\` with no null/empty guard; empty \`<>\` yields "" and a delimiter-less token like \`"abc"\` silently drops chars. Root cause: unguarded \`.slice(1,-1)\` on arbitrary text with no 2+ char validation. — UNVERIFIED (system-check failed: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)) [SYSTEM-CHECK: read OK]

2. ExpressionAstBuilder.ts:103 — \`visitIndexSel\` uses \`parseInt(raw, 10)\` with no overflow guard; huge INT like \`"99999999999999999999"\` overflows to a wrong subscript index. Root cause: no Safe-Integer/overflow check on the subscript index. — UNVERIFIED (system-check failed: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)) [SYSTEM-CHECK: read OK]

3. ExpressionAstBuilder.ts:118 — \`visitIntConst\` uses \`parseInt(raw, 10)\` with no guard; non-numeric \`"12abc"\` parses to \`12\` and non-numeric input yields \`NaN\`. Root cause: parseInt is lenient (stops at first non-digit) and returns NaN for non-numeric input; no pure-integer validation. — UNVERIFIED (system-check failed: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)) [SYSTEM-CHECK: read OK]

4. ExpressionAstBuilder.ts:126 — \`visitDoubleConst\` uses \`parseFloat(raw)\` with no guard; empty text -> NaN and trailing junk \`"3.14x"\` -> \`3.14\`. Root cause: parseFloat is lenient and returns NaN on empty input; no NaN/validity check. — UNVERIFIED (system-check failed: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)) [SYSTEM-CHECK: read OK]

**PegaExpressionAst.ts** (read 1-126) — findings 5/6/7 assessed:

5. PegaExpressionAst.ts:68-73 — \`@round\` computes \`Math.round(n * factor) / factor\`; for large \`n\`, \`n*factor\` can exceed safe-integer range and lose precision before rounding. — CORRECTED (real but example is an edge case; the primary behavior is standard scale-by-factor rounding, no overflow guard/clamp).

6. PegaExpressionAst.ts:77 — \`@if\` is a direct passthrough (\`args[0].boolean ? args[1] : args[2]\`), no closure-over-date bug. — REFUTED (no date bug).

7. PegaExpressionAst.ts:79 — \`@length\` uses \`.text.length\` (UTF-16 length, not code-point length) — UTF-16 off-by-one for multibyte chars, a minor precision issue, not a logic bug. — CORRECTED (as noted in task, minor).

FINDINGS: 4
[SYSTEM-CHECK UNVERIFIED — cited line does not match the claim: the cited line(s) do not contain \`visitIndexSel\` (found at line(s) 102)]`;

/** The EXACT body of the row #656694 (dev-agent-backend-src-modules-pega-semantic-files-backend-sr-r2-0f161a4a.md). */
export const R16_BODY_656694 = `FINDINGS:

1. PegaRuleSimulator.ts:86 — The \`evaluateExpression\` method returns \`result.value.value\` while the sibling \`evaluateWhenGuard\` in simulator-activity.ts:73 accesses \`whenResult.value.boolean\`. This is a contract-mismatch bug: \`evaluateExpression\` reads property \`value\` instead of \`boolean\`. Since \`when\` guards are the only evaluated expressions in this module, an expression returning a boolean would yield \`undefined\` here rather than the true/falsy guard value — a wrong-output defect at the root-cause line.

2. simulator-activity.ts:73 — Confirms the expected contract is \`whenResult.value.boolean\` (boolean guard), not \`result.value.value\`, corroborating the mismatch above.

FINDINGS: 2`;

/** The body of each fixture row (by KB id). */
export const R16_BODIES: Record<number, string> = {
  656642: R16_BODY_656642,
  656668: R16_BODY_656668,
  656677: R16_BODY_656677,
  656694: R16_BODY_656694,
};

/** The 4 index rows of the real r16 session (the MEASURED fields). */
export function r16Rows(): WorkerFindingIndexEntry[] {
  return [
    {"kbId":656642,"role":"dev-agent","scope":"dev-agent → backend/src/modules/pega/semantic#files=backend/src/modules/pega/semantic/analyzer-ui.ts,backend/src/modules/pega/semantic/PegaRuleSimulator.ts,backend/src/modules/pega/semantic/analyzer-declare.ts","round":1,"verifier":false,"chars":816,"createdAt":"2026-12-10T13:53:04.014Z","workerTabId":"af1a8ca8-1d28-4179-bf6d-8ec8a52baf1b","taskKbId":656620,"verifiedCount":0,"declaredCount":1,"verified":true},
    {"kbId":656668,"role":"dev-agent","scope":"dev-agent → backend/src/modules/pega/expression#files=backend/src/modules/pega/expression/ExprNodeEvaluator.ts,backend/src/modules/pega/expression/PegaClipboardContext.ts,backend/src/modules/pega/expression/ExprOperators.ts (verify)","round":2,"verifier":true,"chars":1675,"createdAt":"2026-12-10T13:57:02.832Z","workerTabId":"f5560a1f-60f8-4b5d-9300-d4633c20d52c","taskKbId":656644,"verifiedCount":0,"declaredCount":2,"verified":true},
    {"kbId":656677,"role":"dev-agent","scope":"dev-agent → backend/src/modules/pega/expression#files=backend/src/modules/pega/expression/ExpressionAstBuilder.ts,backend/src/modules/pega/expression/PegaExpressionAst.ts (verify)","round":2,"verifier":true,"chars":2698,"createdAt":"2026-12-10T13:57:57.205Z","workerTabId":"9570b9da-d987-447a-9040-0c96070c7c0a","taskKbId":656643,"verifiedCount":0,"declaredCount":4,"verified":false,"systemCheck":"[SYSTEM-CHECK UNVERIFIED — cited line does not match the claim: the cited line(s) do not contain `visitIndexSel` (found at line(s) 102)]"},
    {"kbId":656694,"role":"dev-agent","scope":"dev-agent → backend/src/modules/pega/semantic#files=backend/src/modules/pega/semantic/analyzer-ui.ts,backend/src/modules/pega/semantic/PegaRuleSimulator.ts,backend/src/modules/pega/semantic/analyzer-declare.ts (verify)","round":2,"verifier":true,"chars":705,"createdAt":"2026-12-10T13:59:30.576Z","workerTabId":"0f161a4a-eab6-4f2b-822b-6d3c53732189","taskKbId":656669,"verifiedCount":0,"declaredCount":2,"verified":true},
  ];
}

/**
 * Write the fixture bodies + the index rows into a REAL session layout
 * (`.code-intel/sessions/<tab>/…`) — the guard reads the same files the host reads.
 *
 * @param root - The workspace root
 * @param tab - The session tab id
 * @param rows - The index rows to write
 */
export function writeR16Session(
  root: string,
  tab: string,
  rows: readonly WorkerFindingIndexEntry[],
): WorkerFindingIndexEntry[] {
  const dir = path.join(root, '.code-intel', 'sessions', tab, 'findings');
  fs.mkdirSync(dir, { recursive: true });
  const withPaths = rows.map((row) => {
    const file = path.join(dir, `r16-${row.kbId}.md`);
    fs.writeFileSync(file, R16_BODIES[row.kbId!] ?? '', 'utf8');
    return { ...row, localPath: file };
  });
  const sessionDir = path.join(root, '.code-intel', 'sessions', tab);
  fs.writeFileSync(
    path.join(sessionDir, 'worker-findings-index.json'),
    JSON.stringify({ entries: withPaths }, null, 2),
    'utf8',
  );
  return withPaths;
}
