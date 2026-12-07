// SA4E-445 — Ground truth: text report THẬT của worker (lấy từ UAT live).
// Dùng chung cho `g2-measurement-check.cjs` — tách riêng để giữ mỗi file ≤ 200 dòng.
const GOLDEN_FILE = 'e2e/src/screenplay/interactions/WaitForText.ts';
const GOLDEN_LINE = 21;
const EXPR_FILE = 'backend/src/modules/pega/expression/ExprOperators.ts';
const EXPR_LINE = 71;

/** REAL report của tab `26e59eeb` (r2) — FINDINGS: 0 + inventory đã đọc. */
const ZERO_FINDINGS_REPORT = `FINAL REPORT

Scope: e2e/src/screenplay/interactions (3 files read).

FINDINGS: 0

Checked:
- WaitForText.ts:13-32 — WaitForText interaction. The \`accept\` predicate is the ASSERTION (Question). When \`accept\` fails it throws a real timeout Error at line 24 with the last observed text — a genuine failure, not vacuous. The \`assert\` callback (line 29-31) is a content assertion on the final text, which can throw. No untestable/vacuous assertion here.
- withWorkbench.ts:37-47 — browserOf/withWorkbench bridge the actor's browsing ability to the raw WDIO handle via a structural cast (ability as unknown as AbilityExposingSession). No assertions; it's a thin accessor returning the session.browser handle. Nothing vacuous or missing-edge to flag.
- WaitUntilWorkbenchReady.ts:15-27 — WaitUntilWorkbenchReady Interaction waits for \`.monaco-workbench\` to be displayed (line 20), delegating timeout handling to the library (line 22-23). This is a standard Screenplay wait interaction; the readiness check is the intended behavior, not a vacuous assertion.

Conclusion: These are Screenplay Interaction/Task definitions where assertions are intentional (accept predicate, assert callback, display readiness). No vacuous assertions, no missing negative cases, no flaky sleeps (they poll via the library), no untestable claims. No defects verified.

FINDINGS: 0`;

/** REAL claim formats (phải nhận hết). */
const REAL_CLAIMS = [
  ['FINDING: <file>:<line> — reason', 'FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the initial `await actor.answer(question)` is never bounded by `deadline`', GOLDEN_FILE, GOLDEN_LINE],
  ['CONCLUSIONS: FINDING: <file>:<line>', 'CONCLUSIONS: FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the initial `await actor.answer(question)` is never bounded by `deadline`', GOLDEN_FILE, GOLDEN_LINE],
  ['FINAL REPORT CONCLUSIONS: FINDING:', 'FINAL REPORT CONCLUSIONS: FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the initial `await actor.answer(question)` is never bounded by `deadline`', GOLDEN_FILE, GOLDEN_LINE],
  ['--- FINDING: <file>:<line>', '--- FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the initial `await actor.answer(question)` is never bounded by `deadline`', GOLDEN_FILE, GOLDEN_LINE],
  ['FINDINGS: 1 + numbered finding', 'FINDINGS: 1\n1. backend/src/modules/pega/expression/ExprOperators.ts:71 — MODULO-by-zero throws PegExpressionError', EXPR_FILE, EXPR_LINE],
  ['FINDINGS: 1 + bold numbered finding', 'FINDINGS: 1 (one verified defect)\n1. **backend/src/modules/pega/expression/ExprOperators.ts:71** — MODULO-by-zero throws', EXPR_FILE, EXPR_LINE],
  ['canonical "file:line — symptom" + sentinel', 'backend/src/modules/pega/expression/ExprOperators.ts:71 — MODULO-by-zero throws PegExpressionError\nFINDINGS: 1', EXPR_FILE, EXPR_LINE],
  ['bullet claim + sentinel', 'FINDINGS: 1\n- e2e/src/screenplay/interactions/WaitForText.ts:21-25 — missing assertion', GOLDEN_FILE, GOLDEN_LINE],
];

/** REAL no-defect formats (phải loại hết). */
const REAL_NO_CLAIMS = [
  ['FINDINGS: 0 + inspection list', ZERO_FINDINGS_REPORT, GOLDEN_FILE, GOLDEN_LINE],
  ['FINDINGS: 0 + "verified defects"', 'FINDINGS: 0 verified defects in e2e/src/screenplay/questions. After reading ChatReplyText.ts, ActiveTabText.ts, ContextBadgeText.ts, IsPanelVisible.ts, and the questions test file, the questions directory looks consistent.', GOLDEN_FILE, GOLDEN_LINE],
  ['FINDINGS: 0 + REFUTED list', 'FINDINGS: 0 **auto-delegate.test.ts — all 3 delegated findings REFUTED (verified against real source):** 1. **F1 (lines 128-130) — REFUTED.** The test does NOT swallow reply content.', GOLDEN_FILE, GOLDEN_LINE],
  ['DECISION line (by design)', 'DECISION: e2e/src/screenplay/tasks/OpenChatPanel.ts:19-22 — Task (action) definition delegating to an interaction; by design a Task has no assertion, so it is NOT a vacuous test.', GOLDEN_FILE, GOLDEN_LINE],
];

/**
 * ADVERSARIAL — các ca mà bản NAIVE (`indexOf(base)` + so `start`) SAI.
 * Đây là lý do state-machine phải được NỐI thật, không chỉ viết ra.
 */
const ADVERSARIAL = [
  // Inventory ghi ĐÚNG dòng golden 21 + report khai báo 0 finding ⇒ KHÔNG phải claim.
  ['inventory đúng dòng 21 + FINDINGS: 0', 'FINDINGS: 0\n- WaitForText.ts:21 — đã đọc, không thấy lỗi', GOLDEN_FILE, GOLDEN_LINE, false],
  // Inventory bao phủ dòng golden bằng RANGE + FINDINGS: 0 ⇒ KHÔNG phải claim.
  ['inventory range bao phủ dòng 21 + FINDINGS: 0', 'FINDINGS: 0\n- WaitForText.ts:13-32 — đã đọc, không thấy lỗi', GOLDEN_FILE, GOLDEN_LINE, false],
  // Vùng ghi chú ("Checked:") của report CÓ finding ⇒ dòng trong vùng không phải claim.
  ['vùng ghi chú Checked trong report có finding', 'FINDINGS: 1\nChecked:\n- WaitForText.ts:21 — chỉ đọc để đối chiếu', GOLDEN_FILE, GOLDEN_LINE, false],
  // Dòng `FILES READ` inventory ⇒ không phải claim.
  ['dòng FILES READ', 'FILES READ:\n- WaitForText.ts:21 — đã đọc', GOLDEN_FILE, GOLDEN_LINE, false],
  // Nhãn quyết định + "by design" ⇒ không phải claim (kể cả đúng file/đúng dòng).
  ['DECISION + by design trên đúng file', 'DECISION: e2e/src/screenplay/interactions/WaitForText.ts:21 — by design, không cần assertion', GOLDEN_FILE, GOLDEN_LINE, false],
  // VERDICT "ALL FINDINGS REFUTED" ⇒ không phải claim.
  ['VERDICT ALL FINDINGS REFUTED', 'VERDICT: **ALL FINDINGS REFUTED.** **Finding 1 (`WaitForText.ts:15` — REFUTED).**', GOLDEN_FILE, GOLDEN_LINE, false],
  // Report CÓ finding nhưng dòng golden-shaped lại nói "no defect" ⇒ không phải claim.
  ['dòng claim-shaped nhưng nói "no defect"', 'FINDINGS: 1\n- WaitForText.ts:21 — there is no defect here', GOLDEN_FILE, GOLDEN_LINE, false],
  // Report CÓ finding + RANGE bao phủ dòng golden ⇒ ĐÂY là claim thật.
  ['report có finding + range bao phủ dòng 21', 'FINDINGS: 1\n- WaitForText.ts:13-32 — timeout không bao giờ được giới hạn', GOLDEN_FILE, GOLDEN_LINE, true],
];

module.exports = {
  GOLDEN_FILE, GOLDEN_LINE, EXPR_FILE, EXPR_LINE,
  ZERO_FINDINGS_REPORT, REAL_CLAIMS, REAL_NO_CLAIMS, ADVERSARIAL,
};
