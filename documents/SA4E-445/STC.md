# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-445 |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates |
| Author | QA Agent |
| Version | 1.56.1 |
| Date | 2026-12-27 |
| Status | Draft (Pending BA Review Gate) |
| Target Commit (`HEAD`) | `b7e0dffd02bc0b454caa610c4e58f766529ba00a` |
| Related STP | [STP.md](STP.md) (`v1.56.1`) |
| Related FSD | [FSD.md](FSD.md) (`v1.56.1`, 9 UCs, 18 BRs, 15 API endpoints, 4 MCP tools) |
| Related TDD | [TDD.md](TDD.md) (`v1.56.1`) |
| Related UI-SPEC | [UI-SPEC.md](UI-SPEC.md) |
| Security Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) (`SA4E-481/SEC-11`, `DELTA-01`..`DELTA-10`) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.1 | 2026-12-27 | QA Agent | Initial 51-case STC covering 6 test levels (PBT, UT, IT, E2E-API, E2E-UI, SIT), commit `b7e0dffd`, all fixes through `HEAD`, `DELTA-01`..`DELTA-10`, `SA4E-481/SEC-11`, and `ConsoleError.ts` `NOT_FOUND → 403` defect. |

---

## Test Case Summary (6 Levels)

| Prefix | Level | Count | Automated | Manual | Tools |
|--------|-------|-------|-----------|--------|-------|
| `PBT-XX` | Property-Based Test | 4 | 4 | 0 | `fast-check` |
| `UT-XX` | Unit Test | 20 | 20 | 0 | `vitest` |
| `IT-XX` | Integration Test | 9 | 9 | 0 | `vitest` + Hono `app.request()` / real SQLite/PG |
| `E2E-API-XX` | REST Endpoint E2E | 8 | 8 | 0 | `vitest` + `fetch` |
| `E2E-UI-XX` | Browser / Webview UI E2E | 6 | 6 | 0 | `Playwright` |
| `SIT-XX` | Manual Exploratory / Visual / Streaming | 4 | 0 | 4 | Browser / VS Code / Docker |
| **Total** | **All 6 Levels** | **51** | **47 (92.2%)** | **4 (7.8%)** | — |

---

## 1. Property-Based Tests (PBT — Automated, `fast-check`)

### PBT-01: `DurableJobStore` `JOB_ID_PATTERN` rejects arbitrary traversal/invalid IDs

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-01 |
| **Level / Type** | PBT — Automated (`fast-check`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-store.pbt.test.ts` |
| **Requirement** | Story 1 (AC-2), UC-01, BR-01 |
| **Preconditions** | Temp workspace root directory created |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate 200 arbitrary strings containing `/`, `\`, `..`, leading `.`, whitespace, or empty strings | `DurableJobStore.fileFor(id)` throws explicit validation error for 100% of generated invalid IDs |
| 2 | Generate 200 valid strings matching `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` | `fileFor(id)` resolves strictly inside `<workspaceRoot>/.pi/jobs/` with basename `${id}.json` |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (e.g., `../escape`, `.hidden`, `a/b`, `a\\b`, `kb-index-2026-12-27T01-00-00`).  
**Postconditions:** No file written outside `.pi/jobs/`.

---

### PBT-02: `isMalformedToolTarget` blocks arbitrary `__`-prefixed, malformed, and meta-tool names

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-02 |
| **Level / Type** | PBT — Automated (`fast-check`) |
| **Priority** | High |
| **File** | `extension/src/pi-agent/extensions/__tests__/bridge-target-policy.pbt.test.ts` |
| **Requirement** | Story 2 (AC-4), UC-03, BR-06 |
| **Preconditions** | `bridge-target-policy.ts` loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate 200 arbitrary strings with `__`, hyphens, spaces, leading digits, empty strings, or exact `find_tools` / `execute_dynamic_tool` | `isMalformedToolTarget(name)` returns `true` for every generated case |
| 2 | Generate valid bare identifiers matching `/^[A-Za-z][A-Za-z0-9_]*$/` excluding `__` and meta-tools | `isMalformedToolTarget(name)` returns `false` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`__proto__`, `code_intel__mem_ingest`, `find_tools`, `execute_dynamic_tool`, `123bad`, `mem_search`).  
**Postconditions:** Zero side effects.

---

### PBT-03: `validateParams` enforces 4,000-char generic cap and 20 MB `content_base64` cap

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-03 |
| **Level / Type** | PBT — Automated (`fast-check`) |
| **Priority** | High |
| **File** | `extension/src/pi-agent/extensions/__tests__/tool-definitions.pbt.test.ts` |
| **Requirement** | Story 3 (AC-2), UC-04, BR-10, `DELTA-02` |
| **Preconditions** | `validateParams` imported from `tool-definitions.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate random non-`content_base64` keys (`file_path`, `type`, `query`) with string length `4001..10000` | `validateParams` rejects with `Field '<k>' exceeds 4000 chars` |
| 2 | Generate `content_base64` strings with length `0..20971520` vs `20971521+` | Lengths `≤ 20,971,520` pass; `> 20,971,520` reject with `Field 'content_base64' exceeds 20971520 chars` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv`.  
**Postconditions:** Stateless validation only.

---

### PBT-04: `chat-jobs-ui.js` `displayStatus(j)` & `esc()` invariants (`b7e0dffd`)

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-04 |
| **Level / Type** | PBT — Automated (`fast-check`) |
| **Priority** | High |
| **File** | `extension/webview-assets/chat/__tests__/chat-jobs-ui.pbt.test.ts` |
| **Requirement** | Story 1 (AC-5), UC-02, UI-SPEC §2.2 & §2.6, commit `b7e0dffd` |
| **Preconditions** | `chat-jobs-ui.js` loaded in jsdom sandbox |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate arbitrary `{ status, succeeded, failed }` combinations | Whenever `status === "completed" && failed > 0`: output is `"failed"` iff `succeeded === 0`, else `"completed with errors"`; for all other statuses output equals `status` |
| 2 | Generate random strings containing `<`, `>`, `&`, `"` for `id`, `reason`, `label`, `lastError` | Rendered HTML contains zero unescaped `<script>` or raw attribute breakouts |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv`.  
**Postconditions:** Clean jsdom container.

---

## 2. Unit Tests (UT — Automated, `vitest`)

### UT-01: Durable job lifecycle transitions & atomic temp+rename with Windows retry

| Attribute | Value |
|-----------|-------|
| **ID** | UT-01 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-store.test.ts` |
| **Requirement** | Story 1 (AC-1, AC-3), UC-01, BR-01, BR-02 |
| **Preconditions** | Temp workspace `.pi/jobs/` directory |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create job `kb-index-2026-12-27T01-00-00` (`queued`) and attempt duplicate `create()` with same ID | First creates `<id>.json` atomically via temp file + `rename`; duplicate `create()` throws error without overwriting |
| 2 | Simulate transient `EPERM`/`EBUSY`/`EACCES` on `fs.rename` for 3 attempts, succeeding on attempt 4 | Retry loop succeeds without data loss; corrupt JSON read throws explicit error |
| 3 | Transition `queued → running → paused → running → completed` and `queued → running → failed` / `cancelled` | Every transition persists valid `status` and updated `updatedAt` |

**Test Data:** `kb-index-2026-12-27T01-00-00`, `corrupt-job.json` (`"{broken"`).  
**Postconditions:** Temp workspace cleaned up.

---

### UT-02: Durable job resume strictly at `job.cursor`; mid-handler abort does not advance cursor

| Attribute | Value |
|-----------|-------|
| **ID** | UT-02 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-runner.test.ts` |
| **Requirement** | Story 1 (AC-1), UC-01, BR-03 |
| **Preconditions** | Job with 5 items (`a.md..e.md`) persisted at `cursor = 2`, `succeeded = 2` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke `runner.resume(jobId)` | Handler executes starting at index `2` (`c.md`), never re-running `a.md` or `b.md` |
| 2 | Trigger `AbortController.abort()` with `intent = 'paused'` mid-handler on item index `3` (`d.md`) | Runner saves `status = 'paused'` and `cursor = 3` (does NOT advance to `4`) |
| 3 | Attempt `resume()` on a `completed` job or unknown `jobId` | Throws explicit error (`is already completed` / `not found`) |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`UT-02`).  
**Postconditions:** Exact processed item sequence is `[c.md, d.md]` before pause.

---

### UT-03: Durable job fail-per-item recording & circuit breaker auto-pause (5 consecutive failures)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-03 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-runner.test.ts` |
| **Requirement** | Story 1 (AC-6), UC-01 (EF-2), BR-04 |
| **Preconditions** | Job with 8 items; handler fails on items 0..5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run job until consecutive failures reach `DEFAULT_MAX_CONSECUTIVE_FAILURES = 5` | Each failure increments `failed` and appends `{ index, item, reason }` to `errors[]` |
| 2 | Inspect persisted job after item #5 fails | Runner auto-pauses (`status = 'paused'`), preserves cursor, does NOT run items 5..7, and logs circuit-breaker diagnostic |

**Test Data:** 8 items, error `"mem_ingest_file tool is not connected"`.  
**Postconditions:** `failed === 5`, `status === 'paused'`.

---

### UT-04: `cancelDurableJob` cancels paused/orphaned persisted job (`6e558084`) & race note (`DELTA-09`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-04 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-registry.test.ts` |
| **Requirement** | Story 1 (AC-4), UC-01 (AF-3, EF-4), BR-05, `DELTA-09` |
| **Preconditions** | Persisted job on disk with `status = 'paused'`, `runner.isRunning(jobId) === false` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `cancelDurableJob(workspaceRoot, jobId)` | Registry loads record from disk, sets `status = 'cancelled'`, persists atomically, emits summary update |
| 2 | Verify concurrent `cancel` + `resume` gap (`DELTA-09`) | Documents unawaited fire-and-forget chain; verify after fix that `cancel` is serialized and cannot be overwritten by stale `resume` |

**Test Data:** `kb-index-orphaned-01` (`status: 'paused'`, `cursor: 4`, `total: 10`).  
**Postconditions:** Persisted status is `'cancelled'`.

---

### UT-05: `summarizeDurableJob` bounds (`errorGroups` top 5 desc, `recentErrors` last 10 reversed)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-05 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | Medium |
| **File** | `extension/src/pi-workflow/jobs/__tests__/durable-job-registry.test.ts` |
| **Requirement** | Story 1 (AC-5), UC-02 (EF-3) |
| **Preconditions** | Job record containing 15 errors across 7 unique reasons |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `summarizeDurableJob(record)` | `errorGroups.length === 5`, sorted descending by `count` |
| 2 | Inspect `recentErrors` | `recentErrors.length === 10`, ordered newest-first (reversed) with `{ label, reason }` |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`UT-05`).  
**Postconditions:** Original record unmodified.

---

### UT-06: `chat-jobs-ui.js` `displayStatus(j)` (`b7e0dffd`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-06 |
| **Level / Type** | UT — Automated (`vitest` + jsdom) |
| **Priority** | High |
| **File** | `extension/webview-assets/chat/__tests__/chat-jobs-ui.test.ts` |
| **Requirement** | Story 1 (AC-5), UC-02 (EF-1), UI-SPEC §2.2, commit `b7e0dffd` |
| **Preconditions** | `chat-jobs-ui.js` loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass `{ status: "completed", succeeded: 0, failed: 3 }` | `displayStatus(j)` returns `"failed"` in sidebar summary, banner header, and popup card |
| 2 | Pass `{ status: "completed", succeeded: 7, failed: 3 }` | `displayStatus(j)` returns `"completed with errors"` in all 3 views |
| 3 | Pass `{ status: "completed", succeeded: 10, failed: 0 }` and `{ status: "paused", succeeded: 2, failed: 0 }` | Returns `"completed"` and `"paused"` respectively |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`UT-06`).  
**Postconditions:** Clean DOM.

---

### UT-07: `chat-jobs-ui.js` `renderErrorGroups(j)`, popup ALWAYS shows `recentErrors`, & banner `#ef4444` bar (`b7e0dffd`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-07 |
| **Level / Type** | UT — Automated (`vitest` + jsdom) |
| **Priority** | High |
| **File** | `extension/webview-assets/chat/__tests__/chat-jobs-ui.test.ts` |
| **Requirement** | Story 1 (AC-5), UC-02, UI-SPEC §2.2–§2.3, commit `b7e0dffd` |
| **Preconditions** | Job with `status: "completed"`, `succeeded: 0`, `failed: 2`, `errorGroups: [{ count: 2, reason: "Blocked: policy" }]`, `recentErrors: [{ label: "BRD.md", reason: "Blocked: policy" }, { label: "FSD.md", reason: "Blocked: policy" }]`, `lastError: "Blocked: policy"` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Render main chat banner (`#oc-jobs-banner`) | Progress bar `background` is `#ef4444`; subtitle omits duplicate inline `· Failed:`; `renderErrorGroups(j)` displays `<strong>2×</strong> Blocked: policy` in `#f87171` |
| 2 | Render Background Jobs popup card (`#oc-sidebar-popup`) | Popup renders `<strong>2×</strong> Blocked: policy` **AND** immediately below it renders `recentErrors` with `<strong>BRD.md</strong>: Blocked: policy` and `<strong>FSD.md</strong>: Blocked: policy` |
| 3 | Render popup card where both `errorGroups` and `recentErrors` are empty, with `lastError` set | Falls back to displaying `lastError` |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`UT-07`).  
**Postconditions:** Clean DOM.

---

### UT-08: `McpBridge.listTools()` sends `Accept` header (avoids 406) & parses `text/event-stream` SSE

| Attribute | Value |
|-----------|-------|
| **ID** | UT-08 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/mcp/__tests__/mcp-bridge.test.ts` |
| **Requirement** | Story 2 (AC-5), UC-03 (AF-2, EF-3), BR-08 |
| **Preconditions** | Local mock HTTP server asserting headers and returning `Content-Type: text/event-stream` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `bridge.listTools()` | Request header includes `Accept: application/json, text/event-stream` (prevents HTTP 406) |
| 2 | Respond with `event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"mem_search"}]}}\n\n` | Returns `[{ name: "mem_search" }]` cleanly |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-08`).  
**Postconditions:** Mock server closed.

---

### UT-09: `McpBridge.listTools()` handles JSON, malformed SSE, JSON-RPC error & `10_000ms` timeout

| Attribute | Value |
|-----------|-------|
| **ID** | UT-09 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | Medium |
| **File** | `extension/src/mcp/__tests__/mcp-bridge.test.ts` |
| **Requirement** | Story 2 (AC-5), UC-03 (EF-4..EF-6), BR-08 |
| **Preconditions** | Mock HTTP server + fake timers |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Return `application/json` valid response | Parsed directly and returns tools array |
| 2 | Return `text/event-stream` with malformed `data: {bad` | Throws `SyntaxError` (never returns silent `[]`) |
| 3 | Return JSON-RPC error `{ error: { code: -32601, message: "Method not found" } }` | Throws `MCP error (-32601): Method not found` |
| 4 | Delay response > `10_000ms` | Rejects with `McpToolTimeoutError("tools/list", 10_000)` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-09`).  
**Postconditions:** Timers restored.

---

### UT-10: `find_tools` merges local discoverable tools (`kb_batch_index`, `audit_loc`) including JSON-string payloads

| Attribute | Value |
|-----------|-------|
| **ID** | UT-10 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-agent/extensions/__tests__/find-tools-merge.test.ts` |
| **Requirement** | Story 2, UC-03, BR-06 |
| **Preconditions** | Mock bridge returning stringified JSON array of MCP tools |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `find_tools({ query: "batch index" })` when bridge returns a JSON-string payload | Payload is parsed and merged with local `kb_batch_index` and `audit_loc` definitions |
| 2 | Verify output contains `{ name, description, inputSchema }` for merged tools | No duplicate entries; valid schema preserved |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-10`).  
**Postconditions:** None.

---

### UT-11: `execute_dynamic_tool` 3-verdict policy & fail-closed chained approval (`DELTA-07`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-11 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-agent/extensions/__tests__/bridge-target-policy.test.ts` |
| **Requirement** | Story 2 (AC-1..AC-4), UC-03 (AF-1, EF-1, EF-2, EF-7), BR-06, BR-07, `DELTA-07` |
| **Preconditions** | `bridge-target-policy.ts` and `bridge-execute-handler.ts` loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `execute_dynamic_tool` with `toolName: "find_tools"` or `"execute_dynamic_tool"` | Rejected immediately by `isMalformedToolTarget` before reaching approval hook |
| 2 | Call allowlisted read-only tool (e.g., `mem_search`) | Executes without prompting approval card |
| 3 | Call chained mutating tool (`mem_ingest_file`) with `approvalHook` absent or returning `false` | Fails closed (`unavailable` / `denied`); tool NOT invoked |
| 4 | Document direct-path `checkApproval` with missing `approvalHook` (`DELTA-07`) | **Known Gap:** direct call currently returns `{ approved: true, decision: "auto-approved" }` — must fail closed after fix |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-11`).  
**Postconditions:** Zero unauthorized calls executed.

---

### UT-12: `mem_ingest_file` `hasInlineIngestContent` bypasses server allowlist + rejects NUL byte

| Attribute | Value |
|-----------|-------|
| **ID** | UT-12 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/dispatchers/__tests__/ingest-file-path.test.ts` |
| **Requirement** | Story 3 (AC-4), UC-04, BR-09 |
| **Preconditions** | Server workspace allowlist configured to `/allowed/root` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `resolveIngestFilePath({ file_path: "C:/external/doc.md", content_base64: "SGVsbG8=" }, "/allowed/root")` | Bypasses server disk allowlist and returns trimmed `filePath` |
| 2 | Call with `file_path: "bad\u0000name.md"` and valid `content_base64` | Rejected with `Error: invalid file_path (NUL byte)` |
| 3 | Call with NO inline content for path outside allowlist | Still rejected by `resolveBaseDirPath` / `resolveLegacyFilePath` (`PATH_REJECTED_*`) |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-12`).  
**Postconditions:** No disk files read outside workspace.

---

### UT-13: `mem_ingest_file` degenerate `"===="` base64 & control-char `file_path` negative test (`DELTA-06`, `DELTA-01`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-13 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | Medium |
| **File** | `backend/src/modules/memory/dispatchers/__tests__/ingest-file-path.test.ts` |
| **Requirement** | Story 3, UC-04 (EF-3, EF-4), `DELTA-06`, `DELTA-01` |
| **Preconditions** | Workspace contains `secret.md` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass `{ file_path: "secret.md", content_base64: "====" }` | **Defect/Security Check (`DELTA-06`):** `trim().length > 0` passes, decodes to `""`, currently falls through to `readWorkspaceText`. Expected post-fix: fail closed (`Error: empty decoded content_base64`) |
| 2 | Pass `{ file_path: "doc.md\r\nInjected", content: "hi" }` | **Defect/Security Check (`DELTA-01`/`DELTA-06`):** control chars (`\r`/`\n`) and traversal segments (`../../etc/passwd`) should be rejected/normalized post-fix |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-13`).  
**Postconditions:** Documented as security remediation gate.

---

### UT-14: `validateParams` `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` & nested bypass (`DELTA-02`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-14 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-agent/extensions/__tests__/tool-definitions.test.ts` |
| **Requirement** | Story 3 (AC-2), UC-04 (EF-2, EF-5), BR-10, `DELTA-02` |
| **Preconditions** | `validateParams` loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass top-level `content_base64` with length `20,971,520` (`20 * 1024 * 1024`) | Accepted |
| 2 | Pass top-level `content_base64` with length `20,971,521` | Rejected with `Field 'content_base64' exceeds 20971520 chars` |
| 3 | Pass top-level `content` (non-base64) with length `4,001` | Rejected with `Field 'content' exceeds 4000 chars` |
| 4 | Pass nested `{ arguments: { content_base64: "A".repeat(20_971_521) } }` | **Defect/Security Check (`DELTA-02`):** currently bypasses top-level `Object.entries(params)`. Expected post-fix: recursive validation rejects it |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-14`).  
**Postconditions:** None.

---

### UT-15: `mem_ingest_file` SHA-256 unchanged-file skip (raw + guarded/masked fallback)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-15 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/dispatchers/__tests__/ingest-file-unchanged.test.ts` |
| **Requirement** | Story 3 (AC-1), UC-04 (EF-6), BR-11 |
| **Preconditions** | Mock `knowledge_entries` row containing SHA-256 hash of raw and guarded text |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass raw content whose SHA-256 matches stored entry | `isIngestFileUnchanged` returns `true` (`{ status: 'skipped' }`), zero re-chunking |
| 2 | Pass raw content whose raw hash mismatches, but `protectIngestText()` guarded hash matches | Returns `true` (`{ status: 'skipped' }`) |
| 3 | Pass modified content | Returns `false` (triggers chunk & store pipeline) |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-15`).  
**Postconditions:** None.

---

### UT-16: `kb_batch_index` `extractToolFailure()` soft-denial unwrapping & `skip` counting

| Attribute | Value |
|-----------|-------|
| **ID** | UT-16 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/session-host/__tests__/kb-batch-index-tool.test.ts` |
| **Requirement** | Story 3 (AC-1, AC-3), UC-04 (EF-1), BR-12 |
| **Preconditions** | `extractToolFailure` and `resolveKbDocIngestFn` imported |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass text envelopes matching each pattern: `Dynamic tool chaining denied`, `Tool call denied`, `Blocked:`, `ERROR`, `PATH_REJECTED_`, `Validation failed`, `Snapshot mismatch` | Returns non-null error string (capped at 240 chars); never treated as success |
| 2 | Pass wrapped JSON `{ content: [{ text: "Blocked: policy" }] }` and `{ success: false, error: "bad" }` | Unwraps and returns real failure reason |
| 3 | Pass `{ status: "skipped" }` response | Returns `'skipped'` so `DurableJobRunner` increments `job.skipped` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-16`).  
**Postconditions:** None.

---

### UT-17: `VectorDrainExecutor` bounded `plan` warning & `apply` log with remaining vector tasks

| Attribute | Value |
|-----------|-------|
| **ID** | UT-17 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/migrations/console/executors/vector/__tests__/VectorDrainExecutor.test.ts` |
| **Requirement** | Story 4 (AC-5), UC-05 (EF-3) |
| **Preconditions** | Mock `runVectorDrain` returning `limit = 50`, `skipped = 120`, `candidates.all = 120` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `executor.plan(ctx)` | `warnings[]` contains `"Bounded batch: this run processes up to 50 of 120 pending vector task(s) (70 will remain for the next run)."` |
| 2 | Call `executor.apply(ctx, sink)` completing `50` tasks with `70` remaining | `sink.log` emits `"Batch finished: 50 task(s) processed · 70 pending vector task(s) remaining"` |
| 3 | Repeat when `left === 0` | `sink.log` emits `"Done: ... · 0 pending remaining (status is now Applied)."` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`UT-17`).  
**Postconditions:** None.

---

### UT-18: `MemoryEngineScopeTools` `WORKSPACE ↔ PROJECT` transitions + negative tests (`DELTA-05`, `SA4E-481/SEC-11`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-18 |
| **Level / Type** | UT — Automated (`vitest`) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/engine/__tests__/MemoryEngineScopeTools.test.ts` |
| **Requirement** | Story 5 (AC-3), UC-08 (EF-2, EF-3, EF-4), `DELTA-05`, `SA4E-481/SEC-11` |
| **Preconditions** | In-memory engine fixture with `WORKSPACE` and `PROJECT` entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Promote unset-scope entry (defaults to `WORKSPACE`) to `'PROJECT'` with `projectId: 'proj-1'` | Succeeds, updates `scope = 'PROJECT'`, inserts `consolidation_log` + `auditLog('PROMOTE')` |
| 2 | Demote `'PROJECT'` entry back to `'WORKSPACE'` | Succeeds, updates `scope = 'WORKSPACE'`, logs `'DEMOTE'` |
| 3 | **Negative (`DELTA-05`):** Call `promoteEntry(id, 'PROJECT')` with omitted `projectId` | Currently sets `scope = 'PROJECT'` leaving `project_id = NULL`. Expected post-fix: reject/return `false` |
| 4 | **Negative (`SA4E-481/SEC-11`):** Promote `WORKSPACE` entry containing `sk-live-secret123` to `'PROJECT'` | Currently updates `scope` with NO secret/PII scan. Expected post-fix: scan/mask gate blocks or masks secret before promoting |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-18`).  
**Postconditions:** Tracked as pre-release High/Medium security gates.

---

### UT-19: CI Gate `npm test:boundaries` (5 static layering rules across `extension/src`)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-19 |
| **Level / Type** | UT — Automated (`vitest`, CI Gate) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/__tests__/module-boundaries.gate.test.ts` |
| **Requirement** | Story 6 (AC-2), UC-09 (EF-1) |
| **Preconditions** | Run `cd extension && npm run test:boundaries` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Scan live `extension/src/` (comments stripped, `__tests__` & `*.test.ts` ignored) | All 5 layers populated (`config`, `pi-workflow/jobs`, `pi-workflow/sandbox`, `session-host/models`, `peer/models`); **0 violations** against empty baseline |
| 2 | Verify built-in positive control & stale-baseline honesty check | Scanner catches synthetic upward import leak and exits 0 on live clean tree |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`UT-19`).  
**Postconditions:** Process exits 0.

---

### UT-20: CI Gate `npm test:replay` (5 sanitized `.jsonl` fixtures)

| Attribute | Value |
|-----------|-------|
| **ID** | UT-20 |
| **Level / Type** | UT — Automated (`vitest`, CI Gate) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/__tests__/trajectory-replay.gate.test.ts` |
| **Requirement** | Story 6 (AC-1), UC-09 |
| **Preconditions** | Run `cd extension && npm run test:replay` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Replay all 5 fixtures (`win32-scope-case-and-slashes.jsonl`, `read-only-peer-send.jsonl`, `dynamic-tool-approval.jsonl`, `repeated-mem-search-loop.jsonl`, `sandbox-win32-shim-and-syntax.jsonl`) | 100% invariant pass; `failed === 0`; `passed + skipped === results.length` |
| 2 | Load malformed JSONL line `{"type":"scope"}\n` | Throws error matching `/type|toolName/` |

**Test Data:** `extension/src/pi-workflow/__tests__/fixtures/trajectories/*.jsonl`.  
**Postconditions:** Process exits 0.

---

## 3. Integration Tests (IT — Automated, `vitest` + Hono `app.request()` / Real DB)

### IT-01: `kb_batch_index` full durable lifecycle (checkpoint, pause, resume, cancel paused/orphaned, clearFinished)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-01 |
| **Level / Type** | IT — Automated (`vitest` + real filesystem) |
| **Priority** | High |
| **File** | `extension/src/pi-workflow/jobs/__tests__/kb-batch-index.it.test.ts` |
| **Requirement** | Story 1 (AC-1..AC-5), UC-01, BR-01..BR-05 |
| **Preconditions** | Temp workspace with 6 `.md` files under `documents/`; stubbed MCP ingest fn |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `kb_batch_index({ action: 'start', dir: 'documents' })` | Creates `.pi/jobs/<jobId>.json` and starts processing items |
| 2 | Pause after item 2, reload registry from disk, resume | Resumes strictly at `cursor = 2`; never re-processes items 0..1 |
| 3 | Pause again, simulate reload (orphaned), call `cancel`, then `clearFinished` | Record transitions to `cancelled` then deleted by `clearFinished` |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`IT-01`).  
**Postconditions:** Temp `.pi/jobs/` empty.

---

### IT-02: `mem_ingest_file` + `kb_batch_index` inline base64 end-to-end with SHA-256 skip & soft-denial

| Attribute | Value |
|-----------|-------|
| **ID** | IT-02 |
| **Level / Type** | IT — Automated (`vitest` + real SQLite KB) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/__tests__/ingest-batch-skip.it.test.ts` |
| **Requirement** | Story 3 (AC-1, AC-3), UC-04, BR-09, BR-11, BR-12 |
| **Preconditions** | Real temp SQLite KB database |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest `BRD.md` inline via `content_base64` | Returns `ingested`; chunks stored in DB |
| 2 | Re-ingest identical `BRD.md` | Returns `{ status: 'skipped' }`; `kb_batch_index` increments `skipped`, zero new chunks/tasks |
| 3 | Inject soft-denial `"Blocked: policy"` response for `bad.md` | Item fails and records reason in `errors[]` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`IT-02`).  
**Postconditions:** Clean DB.

---

### IT-03: V10 PostgreSQL FK-covering indexes (`applyMigrationV10FkIndexesPg`) — 10 indexes idempotent

| Attribute | Value |
|-----------|-------|
| **ID** | IT-03 |
| **Level / Type** | IT — Automated (`vitest` + real PostgreSQL) |
| **Priority** | High |
| **File** | `backend/src/engine/db/__tests__/migration-v10-fk-indexes-pg.it.test.ts` |
| **Requirement** | Story 5 (AC-1), UC-08 |
| **Preconditions** | PostgreSQL test DB with code-intel schema |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `applyMigrationV10FkIndexesPg()` twice sequentially | Both executions succeed idempotently (`CREATE INDEX IF NOT EXISTS`) |
| 2 | Query `pg_indexes` | All 10 indexes present: `idx_rel_ev_rel_snap`, `idx_rel_ev_occ_snap`, `idx_sym_rel_from_sym_snap`, `idx_sym_rel_to_sym_snap`, `idx_code_emb_chunk_id`, `idx_code_chunk_sym_snap`, `idx_sym_occ_sym_snap`, `idx_sym_occ_sfr_id`, `idx_code_sym_sfr_id`, `idx_code_chunk_sfr_id` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`IT-03`).  
**Postconditions:** All 10 indexes verified.

---

### IT-04: `dropMcpServersProjectId` (`mcp_servers` decoupling) & duplicate-name risk (`DELTA-08`)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-04 |
| **Level / Type** | IT — Automated (`vitest` + real SQLite/PG) |
| **Priority** | High |
| **File** | `backend/src/database/schema-registry/__tests__/ensure-sa4e-215.it.test.ts` |
| **Requirement** | Story 5 (AC-2), UC-08 (EF-1), BR-17, `DELTA-08` |
| **Preconditions** | Legacy DB table `mcp_servers` with `project_id` column |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `dropMcpServersProjectId()` on clean unique-name DB | Drops `idx_mcp_servers_project_id`, `idx_mcp_servers_name_project`, removes `project_id` column, creates unique `idx_mcp_servers_name` |
| 2 | **Negative (`DELTA-08`):** Seed two rows with same `name` and different `project_id` before running migration | Verifies current boot failure at `CREATE UNIQUE INDEX`; expected post-fix: pre-index dedupe/warning handles gracefully |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`IT-04`).  
**Postconditions:** Clean DB.

---

### IT-05: Canonical `010-add-knowledge-chunk-ddl.ts` checksum preserved + `ensureRefIsolationSchema`

| Attribute | Value |
|-----------|-------|
| **ID** | IT-05 |
| **Level / Type** | IT — Automated (`vitest` + real SQLite/PG) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/migrations/__tests__/canonical-m010-checksum.it.test.ts` |
| **Requirement** | Story 5 (AC-4), UC-08, BR-18 |
| **Preconditions** | Fresh SQLite/PG database |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute SHA-256 of `buildCanonicalVersion10Statements(engine)` | Matches canonical baseline checksum (contains zero `ref_name` DDL) |
| 2 | Run `ensureRefIsolationSchema()` twice | Idempotently adds `ref_name` column/index without altering `kb_schema_ledger` checksum for `m010` |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`IT-05`).  
**Postconditions:** Clean DB.

---

### IT-06: `code_index_snapshot` retention policy (keep 2 `READY`, protect active, prune `BUILDING` > 24h)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-06 |
| **Level / Type** | IT — Automated (`vitest` + real DB) |
| **Priority** | High |
| **File** | `backend/src/modules/memory/migrations/console/backup/__tests__/snapshot-retention.it.test.ts` |
| **Requirement** | Story 4 (AC-6), UC-06 (AF-1), BR-16 |
| **Preconditions** | DB seeded with 4 `READY` snapshots (oldest referenced by `repository_ref_index_state.active_code_index_snapshot_id`) and 2 `BUILDING` snapshots (`30h` old & `2h` old) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute retention sweep (`keepReady = 2`, `staleBuildingHours = 24`) | Newest 2 `READY` kept; oldest active `READY` **protected**; unreferenced middle `READY` pruned; `30h` `BUILDING` pruned; `2h` `BUILDING` kept |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`IT-06`).  
**Postconditions:** Active snapshot row intact.

---

### IT-07: `BackupRepository.delete` + `BACKUP_DELETE` audit ordering (`DELTA-03`)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-07 |
| **Level / Type** | IT — Automated (`vitest` + Hono `app.request()` + real DB) |
| **Priority** | High |
| **File** | `backend/src/server/routes/admin/__tests__/migrations-backup-delete.it.test.ts` |
| **Requirement** | Story 4 (AC-4), UC-07 (EF-2), BR-15, `DELTA-03` |
| **Preconditions** | Seeded `migration_backups` row `bkp-stale-001` (file missing on disk) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `DELETE /api/admin/migrations/backup/bkp-stale-001` with valid admin JWT & CSRF header | Row removed from `migration_backups`; disk untouched; `BACKUP_DELETE` audit row created |
| 2 | **Defect Check (`DELTA-03`):** Force `audit.record()` to throw `AUDIT_FAILED` | Currently row IS deleted before audit write. Expected post-fix: `audit.record()` executes **before** `backupRepo.delete()` so row remains intact on `AUDIT_FAILED` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`IT-07`).  
**Postconditions:** Clean DB.

---

### IT-08: `VectorDrainExecutor` bounded batch execution against real DB queue

| Attribute | Value |
|-----------|-------|
| **ID** | IT-08 |
| **Level / Type** | IT — Automated (`vitest` + real DB) |
| **Priority** | Medium |
| **File** | `backend/src/modules/memory/migrations/console/executors/vector/__tests__/VectorDrainExecutor.it.test.ts` |
| **Requirement** | Story 4 (AC-5), UC-05 |
| **Preconditions** | Real `pending_tasks` seeded with 15 `VECTOR_EMBEDDING` rows; batch limit `10` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `plan()` then `apply()` | Processes `10` tasks; logs `5` pending vector tasks remaining |
| 2 | Run second `plan()` → `apply()` | Processes remaining `5` tasks; logs `0` pending remaining (`Applied`) |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`IT-08`).  
**Postconditions:** 0 pending tasks.

---

### IT-09: `GET /api/admin/migrations/audit/verify` hash-chain verification

| Attribute | Value |
|-----------|-------|
| **ID** | IT-09 |
| **Level / Type** | IT — Automated (`vitest` + Hono `app.request()` + real DB) |
| **Priority** | High |
| **File** | `backend/src/server/routes/admin/__tests__/migrations-audit-verify.it.test.ts` |
| **Requirement** | Story 4, UC-07 |
| **Preconditions** | Seeded 3-entry chained audit log |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /api/admin/migrations/audit/verify` on intact chain | HTTP `200`, chain valid (`ok: true`) |
| 2 | Tamper payload of entry #2 directly in DB, re-call endpoint | HTTP `200`, reports broken chain with failing entry index/reason |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`IT-09`).  
**Postconditions:** Clean DB.

---

## 4. E2E-API Tests (Automated, `vitest` + `fetch` against real server)

### E2E-API-01: Admin Migrations auth, RBAC, CSRF, Origin, impersonation, rate-limit & `Cache-Control: no-store`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-01 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations-guards.e2e.test.ts` |
| **Requirement** | Story 4 (AC-1), UC-05..UC-07, BR-13 |
| **Preconditions** | Real server running on `http://127.0.0.1:48721` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /api/admin/migrations` without JWT / with `READER` JWT | Returns `401 UNAUTHENTICATED` / `403 FORBIDDEN`; all responses carry `Cache-Control: no-store` |
| 2 | Call mutating route missing `x-sa4e-admin-action: migrations`, mismatched `Origin`, or impersonated JWT | Returns `403 CSRF_CHECK_FAILED` / `403 CSRF_CHECK_FAILED` / `403 IMPERSONATION_NOT_ALLOWED` |
| 3 | Send 31 mutating requests in < 60s as same admin user | Request #31 returns `429 RATE_LIMITED` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-01`).  
**Postconditions:** Rate-limit window reset.

---

### E2E-API-02: `GET /api/admin/migrations` & `GET /api/admin/migrations/backup` contract

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-02 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations-read.e2e.test.ts` |
| **Requirement** | Story 4, UC-05, UC-06, BR-13 |
| **Preconditions** | Valid `RBAC_MANAGE` JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `GET /api/admin/migrations` | HTTP `200` with `target`, `setting.allowUiProdMigrations`, `migrations[]`, `Cache-Control: no-store` |
| 2 | `GET /api/admin/migrations/backup` | HTTP `200` with `canTrigger`, `reason`, `latest`, `backupDir`, `history[]`, `availableFiles[]` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-02`).  
**Postconditions:** None.

---

### E2E-API-03: `POST /api/admin/migrations/backup/trigger` async `pg_dump` job & SQLite 409

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-03 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations-backup.e2e.test.ts` |
| **Requirement** | Story 4 (AC-2), UC-06 (EF-2) |
| **Preconditions** | Valid `RBAC_MANAGE` JWT + CSRF header |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | On PostgreSQL target: `POST /api/admin/migrations/backup/trigger` with `{}` | HTTP `202` `{ jobId: "backup-...", status: "queued" }`; `GET /jobs/:jobId/events` streams live progress/bytes/elapsed/DB version |
| 2 | Trigger second backup while job running | HTTP `409 JOB_RUNNING` |
| 3 | On SQLite target: `POST /api/admin/migrations/backup/trigger` | HTTP `409 TRIGGER_UNAVAILABLE` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-03`).  
**Postconditions:** Job finishes cleanly.

---

### E2E-API-04: `POST /api/admin/migrations/backup/hash` SHA-256 & empty `fileName`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-04 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | Medium |
| **File** | `backend/tests/e2e/admin-migrations-backup.e2e.test.ts` |
| **Requirement** | Story 4, UC-06 (EF-3) |
| **Preconditions** | `test-backup.dump` exists in `MIGRATION_BACKUP_DIR` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /api/admin/migrations/backup/hash` with `{ fileName: "test-backup.dump" }` | HTTP `200` returning exact 64-hex `sha256` and `sizeBytes` |
| 2 | `POST /api/admin/migrations/backup/hash` with `{ fileName: "" }` | HTTP `400 VALIDATION_FAILED` (`fileName is required`) |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-04`).  
**Postconditions:** None.

---

### E2E-API-05: `POST /api/admin/migrations/backup/record` valid & `CHECKSUM_MISMATCH`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-05 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | Medium |
| **File** | `backend/tests/e2e/admin-migrations-backup.e2e.test.ts` |
| **Requirement** | Story 4, UC-06 |
| **Preconditions** | `test-backup.dump` present in `MIGRATION_BACKUP_DIR` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /api/admin/migrations/backup/record` with matching SHA-256 | HTTP `200` `{ backupId }` and `BACKUP_RECORD` audit entry |
| 2 | Repeat with tampered `sha256` (`"0".repeat(64)`) | HTTP `422 CHECKSUM_MISMATCH` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-05`).  
**Postconditions:** Test record cleaned up.

---

### E2E-API-06: `DELETE /api/admin/migrations/backup/:backupId` & **`NOT_FOUND` returns 403 bug**

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-06 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations-backup.e2e.test.ts` |
| **Requirement** | Story 4 (AC-4), UC-07 (EF-1, EF-3, EF-4), BR-15, `DELTA-10` |
| **Preconditions** | Seeded stale backup record `bkp-stale-002` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `DELETE /api/admin/migrations/backup/bkp-stale-002` | HTTP `200` `{ deleted: true, backupId: "bkp-stale-002" }`; `BACKUP_DELETE` audit logged |
| 2 | `DELETE /api/admin/migrations/backup/nonexistent-id` | **KNOWN BUG (`ConsoleError.ts`):** `NOT_FOUND` is unmapped in `CONSOLE_ERROR_STATUS`, so server currently returns HTTP **`403`** instead of **`404`**. Assert bug is fixed to `404` before release |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-06`).  
**Postconditions:** Record removed.

---

### E2E-API-07: Migration `plan`, `verify`, `apply`, `rollback/plan`, `rollback/apply`, & `jobs/:id/cancel`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-07 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations-lifecycle.e2e.test.ts` |
| **Requirement** | Story 4, UC-05, BR-13, BR-14 |
| **Preconditions** | Valid `RBAC_MANAGE` JWT + CSRF header |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /api/admin/migrations/:id/plan` then `verify` | `200` with `planId`, `planHash`, `expiresAt`, `warnings[]` |
| 2 | `POST /api/admin/migrations/:id/apply` on prod target without backup | `412 BACKUP_REQUIRED` (or `403 PROD_UI_DISABLED` if disabled) |
| 3 | `POST /api/admin/migrations/010-add-knowledge-chunk/rollback/plan` | `405 ROLLBACK_NOT_SUPPORTED` |
| 4 | `POST /api/admin/migrations/jobs/:jobId/cancel` on active job | `200` cancel ack + `JOB_CANCEL` audit entry |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-API-07`).  
**Postconditions:** No unintended schema drift.

---

### E2E-API-08: Global `/api/mcp-servers` & admin MCP CRUD without `project_id` (`DELTA-04`)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-08 |
| **Level / Type** | E2E-API — Automated (`vitest` + `fetch`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/mcp-servers-global.e2e.test.ts` |
| **Requirement** | Story 5 (AC-2), UC-08 (EF-5), BR-17, `DELTA-04` |
| **Preconditions** | Empty `project_registry`; admin JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create, list, update, delete MCP server without passing `project_id` | All CRUD operations succeed globally without `project_registry` rows |
| 2 | Query list with non-admin role having `allowedServers: ['*']` (`DELTA-04`) | Confirms global blast radius — verify operators restrict `allowedServers` to explicit server names |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`E2E-API-08`).  
**Postconditions:** Test MCP server deleted.

---

## 5. E2E-UI Tests (Automated, `Playwright`)

### E2E-UI-01: Chat Jobs UI banner & popup render `b7e0dffd` (`displayStatus`, `errorGroups`, `recentErrors`, `#ef4444`)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-01 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/chat-jobs-ui.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses `backend/tests/e2e/setup/` helpers |
| **Requirement** | Story 1 (AC-5), UC-02, UI-SPEC §2.2–§2.3, commit `b7e0dffd` |
| **Preconditions** | Webview fixture serving `chat-jobs-ui.js` with `status: "completed"`, `succeeded: 0`, `failed: 2`, `errorGroups`, `recentErrors` |

**Playwright:**
```ts
test("b7e0dffd: renders failed status, #ef4444 bar, errorGroups AND recentErrors", async ({ page }) => {
  await page.goto("/fixtures/chat-jobs.html?case=all-failed");
  await expect(page.locator("#oc-jobs-banner")).toContainText("failed");
  await expect(page.locator("#oc-jobs-banner")).toContainText("2×");
  await page.click("#oc-sb-jobs");
  await expect(page.locator("#oc-popup-content")).toContainText("2×");
  await expect(page.locator("#oc-popup-content")).toContainText("BRD.md");
  await expect(page.locator("#oc-popup-content")).toContainText("FSD.md");
});
```

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`E2E-UI-01`).  
**Postconditions:** None.

---

### E2E-UI-02: Chat Jobs UI Pause / Resume / Cancel paused-orphaned / Clear finished / Dismiss on `clearAllHistory`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-02 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/chat-jobs-ui.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses `backend/tests/e2e/setup/` helpers |
| **Requirement** | Story 1 (AC-4, AC-5), UC-02 (AF-1), BR-05 |
| **Preconditions** | Webview fixture loaded with 1 `running`, 1 `paused` (orphaned), and 1 `completed` job |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click `Pause`, `Resume`, then `Cancel` on paused/orphaned job | Emits `chat:jobAction` messages with matching `action` and `jobId` |
| 2 | Click `×` (Dismiss) on completed banner & reload | `localStorage["oc_dismissed_jobs_v1"]` persists dismissed ID; banner stays hidden |
| 3 | Trigger `Clear finished` and `S.clearAllHistory()` | Sends `chat:jobAction { action: "clearFinished" }`; popup shows `"No durable background jobs yet."` |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`E2E-UI-02`).  
**Postconditions:** Clean `localStorage`.

---

### E2E-UI-03: Admin Migrations `ConfirmDialog` database dropdown selector (`66b89d5f`)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-03 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses admin login helper in `backend/tests/e2e/setup/` |
| **Requirement** | Story 4, UC-05, UI-SPEC §3.2.D |
| **Preconditions** | Logged in as `RBAC_MANAGE` admin; migration planned |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click `Apply…` to open `ConfirmDialog` | Renders `<select class="input">` with default `"— Select database —"`; `Confirm apply` is **disabled** |
| 2 | Select `{target.database} ({target.engine})` | `Confirm apply` becomes **enabled** |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-UI-03`).  
**Postconditions:** Modal closed cleanly.

---

### E2E-UI-04: Admin Migrations `ConfirmDialog` stays open with inline `ErrorBox` on failed apply (`3acd2db1`)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-04 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses admin login helper |
| **Requirement** | Story 4 (AC-3), UC-05 (EF-1), BR-14, UI-SPEC §3.2.D |
| **Preconditions** | `POST /migrations/:id/apply` returns `412 BACKUP_REQUIRED` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Select target DB and click `Confirm apply` | `ConfirmDialog` **stays open**; inline `[role="alert"]` `ErrorBox` displays `BACKUP_REQUIRED` message |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-UI-04`).  
**Postconditions:** User retains dialog context.

---

### E2E-UI-05: Admin Migrations `BackupPanel` missing badge, stale deletion & `BackupDialog` `Compute SHA-256`

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-05 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses admin login helper |
| **Requirement** | Story 4 (AC-4), UC-06, UC-07, BR-15, UI-SPEC §3.2.A & §3.2.E |
| **Preconditions** | 1 recorded backup missing from disk; 1 available `.dump` file on disk |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open Admin Migrations page | Missing backup row displays yellow `<span class="badge badge-yellow">missing</span>` |
| 2 | Click `Remove` and accept `window.confirm` | Calls `DELETE /migrations/backup/:backupId` and removes row on reload |
| 3 | Open `BackupDialog`, pick available file, click `Compute SHA-256` | Auto-fills `fileName`/`sizeBytes`/`takenAt`; populates 64-hex `sha256` (or inline `#dc2626` `hashErr` on failure) |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-UI-05`).  
**Postconditions:** Clean backup table.

---

### E2E-UI-06: Admin Migrations `JobPanel` live `pg_dump` progress & `PlanPanel` bounded `v467-vector-drain` warning

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-UI-06 |
| **Level / Type** | E2E-UI — Automated (`Playwright`) |
| **Priority** | High |
| **File** | `backend/tests/e2e/admin-migrations.ui.e2e.test.ts` |
| **Steps / Reuses** | Reuses admin login helper |
| **Requirement** | Story 4 (AC-2, AC-5), UC-05, UC-06, UI-SPEC §3.2.B |
| **Preconditions** | Seeded `VECTOR_EMBEDDING` backlog & mock/live `pg_dump` job |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click `Plan` on `v467-vector-drain` | `PlanPanel` shows yellow warning badge with bounded batch count & remaining pending tasks |
| 2 | Trigger backup and observe `JobPanel` polling (`1500ms`) | Displays progress bar, `Step:` latest line (PG version, MB written, elapsed seconds), and `<pre>` `logTail` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`E2E-UI-06`).  
**Postconditions:** Terminal job logs remain visible until `Close`.

---

## 6. Manual SIT Tests (Manual — Exploratory / Visual / Streaming)

### SIT-01: Live VS Code Chat panel visual contrast & narrow-width layout (`b7e0dffd`)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-01 |
| **Level / Type** | SIT — Manual (Visual / Accessibility) |
| **Priority** | Medium |
| **Requirement** | Story 1, UC-02, UI-SPEC §2.6 & §4, commit `b7e0dffd` |
| **Preconditions** | VS Code Extension Host running with Dark+ and Light+ themes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger a batch job where `succeeded === 0 && failed > 0` | Visually confirm `#ef4444` red progress bar, `#f87171` error text contrast, and readable `errorGroups` + `recentErrors` list |
| 2 | Resize sidebar narrower than `768px` | Buttons wrap cleanly without clipping; `recentErrors` scrolls vertically (`max-height: 110px`) |

**Test Data:** `testdata/durable-jobs-and-ui-testdata.csv` (`SIT-01`).  
**Postconditions:** Capture screenshot at `evidence/SIT-01-chat-jobs-visual.png`.

---

### SIT-02: Interactive in-chat approval card UX (`bridge-tool-approval.ts`)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-02 |
| **Level / Type** | SIT — Manual (UX / Timing) |
| **Priority** | High |
| **Requirement** | Story 2 (AC-2, AC-3), UC-03, BR-07 |
| **Preconditions** | Interactive chat session connected to Code-Intel MCP server |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ask agent to call `execute_dynamic_tool` for `mem_ingest_file` with a 300-char argument value | Approval card displays bare tool name and truncates arg preview to `120` chars |
| 2 | Click `Deny`, then retry and click `Allow` | `Deny` blocks execution with clear denial message; `Allow` proceeds once |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`SIT-02`).  
**Postconditions:** Capture screenshot at `evidence/SIT-02-approval-card.png`.

---

### SIT-03: Real `pg_dump` Docker container streaming (`postgresql-client`)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-03 |
| **Level / Type** | SIT — Manual (Infrastructure / Streaming) |
| **Priority** | High |
| **Requirement** | Story 4 (AC-2), UC-06 |
| **Preconditions** | Backend container built from `backend/Dockerfile` (`4061270e`) connected to live PostgreSQL |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click `Create backup` in Admin Migrations UI | `pg_dump -Fc` runs inside container, streaming live PG version, table count, MB written, and elapsed seconds into `JobPanel` |
| 2 | Verify `*.dump` file exists in `MIGRATION_BACKUP_DIR` and is NOT served over HTTP | File exists on disk; HTTP GET returns `404` |

**Test Data:** `testdata/admin-migrations-backup-testdata.csv` (`SIT-03`).  
**Postconditions:** Capture screenshot at `evidence/SIT-03-pg-dump-live.png`.

---

### SIT-04: Multi-branch/worktree `SA4E-481` `ref_name` sanity check

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-04 |
| **Level / Type** | SIT — Manual (Multi-Worktree Exploratory) |
| **Priority** | Medium |
| **Requirement** | Story 5 (AC-4), UC-08, BR-18 |
| **Preconditions** | Git repo with two branches/worktrees (`main` and `feature/sa4e-445-check`) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index a branch-specific file on `feature/sa4e-445-check` and switch query to `main` | `ref_name` isolates branch draft from `main`; `kb_schema_ledger` checksum for `010-add-knowledge-chunk-ddl.ts` remains canonical |

**Test Data:** `testdata/mcp-and-kb-ingest-testdata.csv` (`SIT-04`).  
**Postconditions:** Record terminal transcript at `evidence/SIT-04-ref-isolation.txt`.

---

## 7. Security Delta & Known Defect Quick-Index

| Finding / Defect | Severity | Covered By | Current Status |
|------------------|----------|------------|----------------|
| `SA4E-481 / SEC-11` (no secret/PII gate on `WORKSPACE → PROJECT`) | High | UT-18 | Confirmed — pre-release fix required |
| `DELTA-01` (inline `file_path` spoofing / `deleteStaleIngestFileData`) | Medium | UT-13 | Confirmed — pre-release fix required |
| `DELTA-02` (20 MB `content_base64` memory amp + nested `arguments` bypass) | Medium | PBT-03, UT-14 | Confirmed — pre-release fix required |
| `DELTA-03` (`deleteBackupRoute` deletes before `BACKUP_DELETE` audit write) | Medium | IT-07 | Confirmed — pre-release fix required |
| `DELTA-04` (global `mcp_servers` widened blast radius) | Medium | E2E-API-08 | Confirmed — audit `allowedServers` grants |
| `DELTA-05` (`promoteEntry` omitted `projectId` / `demoteEntry` scope) | Medium | UT-18 | Confirmed — pre-release fix required |
| `DELTA-06` (degenerate `"===="` b64 fallback + `\r`/`\n` in `file_path`) | Low | UT-13 | Confirmed — next sprint |
| `DELTA-07` (direct `checkApproval` fail-open when hook absent) | Low | UT-11 | Confirmed — next sprint |
| `DELTA-08` (`dropMcpServersProjectId` legacy duplicate `name` crash) | Low | IT-04 | Confirmed — next sprint |
| `DELTA-09` (unawaited `cancelDurableJob` race with `resume`) | Low | UT-04 | Confirmed — next sprint |
| `DELTA-10` (stale docstrings + missing target-DB check) | Info | E2E-API-06 | Confirmed — next sprint |
| `ConsoleError.ts` missing `NOT_FOUND → 404` (returns `403`) | Medium | E2E-API-06 | Confirmed — fix before release |

---

## 8. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| Story 1: Durable Background Jobs & UI (`b7e0dffd`) | BRD §2.3 | PBT-01, PBT-04, UT-01..UT-07, IT-01, E2E-UI-01..02, SIT-01 | ✅ |
| Story 2: MCP Bridge, Discovery & Approval | BRD §2.3 | PBT-02, UT-08..UT-11, SIT-02 | ✅ |
| Story 3: KB Ingest & SHA-256 Deduplication | BRD §2.3 | PBT-03, UT-12..UT-16, IT-02 | ✅ |
| Story 4: Admin Migrations & Backups | BRD §2.3 | UT-17, IT-06..IT-09, E2E-API-01..07, E2E-UI-03..06, SIT-03 | ✅ |
| Story 5: DB Indexes, Global MCP & Isolation | BRD §2.3 | UT-18, IT-03..IT-05, E2E-API-08, SIT-04 | ✅ |
| Story 6: Automated CI Quality Gates | BRD §2.3 | UT-19, UT-20 | ✅ |
| UC-01: Start/Pause/Resume/Cancel `kb_batch_index` | FSD §3.1.1 | PBT-01, UT-01..UT-04, IT-01 | ✅ |
| UC-02: Chat UI Banner, Popup & History (`b7e0dffd`) | FSD §3.1.2 | PBT-04, UT-05..UT-07, E2E-UI-01..02, SIT-01 | ✅ |
| UC-03: Route `execute_dynamic_tool` & SSE Discovery | FSD §3.2.1 | PBT-02, UT-08..UT-11, SIT-02 | ✅ |
| UC-04: Inline File Ingest & SHA-256 Skip | FSD §3.3.1 | PBT-03, UT-12..UT-16, IT-02 | ✅ |
| UC-05: Admin Migrations & Bounded Vector Drain | FSD §3.4.1 | UT-17, IT-08, E2E-API-01..02, E2E-API-07, E2E-UI-03..04, E2E-UI-06 | ✅ |
| UC-06: Async Backup, Retention & SHA-256 | FSD §3.4.1 | IT-06, E2E-API-02..05, E2E-UI-05..06, SIT-03 | ✅ |
| UC-07: Audit Chain & Stale Backup Cleanup | FSD §3.4.1 | IT-07, IT-09, E2E-API-06, E2E-UI-05 | ✅ |
| UC-08: Global MCP, V10 Indexes & `ref_name` | FSD §3.5 | UT-18, IT-03..IT-05, E2E-API-08, SIT-04 | ✅ |
| UC-09: CI Quality Gates (`test:gates`) | FSD §3.5 | UT-19, UT-20 | ✅ |
| BR-01..BR-05 (Durable Jobs) | FSD §3.6 | PBT-01, UT-01..UT-04, IT-01, E2E-UI-02 | ✅ |
| BR-06..BR-08 (MCP Governance & SSE) | FSD §3.6 | PBT-02, UT-08..UT-11, SIT-02 | ✅ |
| BR-09..BR-12 (KB Ingest & Soft Denials) | FSD §3.6 | PBT-03, UT-12..UT-16, IT-02 | ✅ |
| BR-13..BR-16 (Admin Migrations & Retention) | FSD §3.6 | IT-06..IT-07, E2E-API-01, E2E-API-06..07, E2E-UI-04..05 | ✅ |
| BR-17..BR-18 (`mcp_servers` & `m010` Checksum) | FSD §3.6 | IT-04, IT-05, E2E-API-08, SIT-04 | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| BRD User Stories | 6 | 6 | **100%** |
| FSD Use Cases (`UC-01`..`UC-09`) | 9 | 9 | **100%** |
| FSD Business Rules (`BR-01`..`BR-18`) | 18 | 18 | **100%** |
| Admin API Endpoints (`/api/admin/migrations`) | 15 | 15 | **100%** |
| Governed MCP Tools | 4 | 4 | **100%** |
| Security Delta Findings (`DELTA-01`..`10` + `SEC-11`) | 11 | 11 | **100%** |
| **Overall** | **63** | **63** | **100%** |
