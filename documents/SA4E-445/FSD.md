# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates (v1.56.0 — Business Draft)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-445 |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates |
| Author | BA Agent |
| Version | 1.56.0 |
| Date | 2026-12-27 |
| Status | Enriched Draft (BA + TA Technical Enrichment) |
| Related BRD | [BRD.md](BRD.md) |
| Security Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) |
| Cross-References | SA4E-454, SA4E-459, SA4E-479, SA4E-481 (`documents/SA4E-481/`) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | BA Agent | Initial FSD draft reflecting branch `SA4E-445` commit range `664aafe4..6e558084` (verified against live repository files; `extension/package.json` remains `1.56.0`). |
| 1.56.1 | 2026-12-27 | TA Agent | Technical enrichment against `HEAD = 6e558084`: expanded UC-01..UC-09 edge/exception flows (`DELTA-01`..`DELTA-10`, `SA4E-481/SEC-11`), complete 15-endpoint `/api/admin/migrations` + 4 MCP tool contracts, TypeScript pseudocode, verified V10 PG FK indexes & schema alignment, quantified NFRs, and open technical decisions/risks. |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (business draft) specifies the use cases, business rules, data contracts, UI behaviors, security controls, and user-facing error handling for the capabilities delivered on branch `SA4E-445` (v1.56.0). It serves as the functional baseline between `BRD.md` and technical enrichment/architecture reviews.

### 1.2 Scope

Covers all six capability clusters defined in [BRD.md](BRD.md):
- Durable Background Job Runner & `kb_batch_index` + Chat Jobs UI
- MCP Bridge SSE/Accept support, tool discovery merge & fail-closed in-chat approval
- KB inline-content ingest bypass, 20 MB `content_base64` cap, soft-error detection & SHA-256 skip
- Admin Migrations Console (15 routes), async `pg_dump` backups, retention, SHA-256 hashing, DB dropdown confirm, stale backup removal & bounded `v467-vector-drain`
- V10 PostgreSQL FK-covering indexes, global `mcp_servers` decoupling (`project_id` dropped), `WORKSPACE ↔ PROJECT` scope transitions & `SA4E-481` `ref_name` isolation cross-reference
- CI Quality Gates (`test:replay` + `test:boundaries` via `test:gates`)

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| `DurableJobRecord` | Persisted JSON schema storing batch job items, cursor, counters, and error list under `.pi/jobs/<jobId>.json`. |
| `approvalHook` | In-chat Allow/Deny sandbox broker callback used by `execute_dynamic_tool`. |
| `RBAC_MANAGE` | Administrative permission required for all `/api/admin/migrations` endpoints. |
| `ref_name` | Normalized git branch/worktree key isolating RAG chunks/code indexes (`SA4E-481`). |
| SSE | Server-Sent Events (`text/event-stream`), supported by `McpBridge.listTools()`. |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD (`SA4E-445`) | [BRD.md](BRD.md) |
| Branch Isolation BRD (`SA4E-481`) | [../SA4E-481/BRD.md](../SA4E-481/BRD.md) |
| Use Case Diagram | [diagrams/use-case.png](diagrams/use-case.png) |

---

## 2. System Overview

### 2.1 System Context Diagram

![System Context](diagrams/system-context.png)
*[Edit in draw.io](diagrams/system-context.drawio)*

The VS Code extension coordinates user chat interactions, local atomic job persistence (`.pi/jobs/*.json`), and `McpBridge` calls (sending `Accept: application/json, text/event-stream`). The Code-Intel backend serves MCP tools, Admin Migrations endpoints (`/api/admin/migrations`), async `pg_dump` backups (`postgresql-client`), and PostgreSQL/SQLite persistence with V10 FK-covering indexes, global `mcp_servers`, and `SA4E-481` `ref_name` isolation. CI/publish pipelines execute `test:gates` against the extension source tree.

### 2.2 System Architecture

- **Headless Job Engine (`extension/src/pi-workflow/jobs/`)**: Zero UI/vscode imports (enforced by `test:boundaries`), split into models (`durable-job.ts`), atomic persistence (`durable-job-store.ts`), cooperative runner (`durable-job-runner.ts`), and workspace registry (`durable-job-registry.ts`).
- **Chat Jobs UI (`extension/webview-assets/chat/chat-jobs-ui.js`)**: Plain JS sidebar row, live main-chat banner, and Jobs popup subscribed via `chat:jobsRefresh` and `chat:jobAction`.
- **MCP Bridge & Approval Policy (`extension/src/mcp/mcp-bridge.ts`, `extension/src/pi-agent/extensions/bridge-target-policy.ts`)**: Handles Streamable HTTP/SSE discovery, JSON-string payload merge, meta-tool blocking, and 3-verdict approval routing.
- **Backend Admin Migrations Console (`backend/src/server/routes/admin/migrations*.ts`)**: Hono router with 15 routes (5 GET read routes, 10 mutating POST/DELETE routes) backed by shared `JobRunner`, `BackupService`, `VectorDrainExecutor`, and `verifyAuditChain`.
- **CI Quality Gates**: `npm test:replay` (`trajectory-replay.gate.test.ts`) and `npm test:boundaries` (`module-boundaries.gate.test.ts`).

---

## 3. Functional Requirements

### 3.1 Feature: Durable Background Jobs & `kb_batch_index`

**Source:** BRD Story 1 (`86d9cf37`, `4b8811c7`, `6b078d64`, `571c92d5`, `3ded0a20`, `30a18d18`, `654a0c71`, `c529fab3`, `6e558084`)

#### 3.1.1 Use Case UC-01 — Start, Pause, Resume & Cancel `kb_batch_index`

**Actor:** AI Agent / Developer
**Preconditions:** Workspace root is accessible; `mem_ingest_file` is connected via MCP bridge.
**Postconditions:** Job record persisted under `.pi/jobs/<jobId>.json` with accurate counters, `cursor`, and `errors[]`.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Agent | | Invokes `kb_batch_index(action='start', dir='documents', doc_type='REQUIREMENT')`. |
| 2 | | Tool | Collects matching document files (`md/txt/rst/adoc/json/yaml`) and creates `kb-index-<timestamp>` record with `status='queued'`, `cursor=0`. |
| 3 | | Runner | Transitions to `running`, processes items in batches of 10, saving atomically after every item. |
| 4 | | Registry | Emits `DurableJobSummary` to Chat UI listeners after each item. |
| 5 | | Runner | Marks job `completed` when `cursor === total`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | User clicks `Pause` | Registry calls `runner.pause(jobId)` → `AbortController.abort()` with `intent='paused'`. Loop stops at item boundary without advancing unconsumed item's cursor and saves `status='paused'`. |
| AF-2 | User clicks `Resume` | Registry loads persisted job and calls `runner.resume(jobId)` strictly at `job.cursor` without re-running processed items. |
| AF-3 | User clicks `Cancel` on paused/orphaned job | Registry detects `!runner.isRunning(jobId)`, loads record, sets `status='cancelled'`, saves, and emits update (`6e558084`). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | No files match `dir` | Returns message `KB_BATCH_INDEX: no matching document files found...` without creating a job record. |
| EF-2 | 5 consecutive item failures | Circuit breaker pauses the job (`status='paused'`), logs error, and preserves cursor. |
| EF-3 | Unexpected internal error | Runner persists `status='failed'` (best effort) and rethrows. |

<!-- TA enrichment -->
**TA-Identified Additional Alternative / Exception Flows (UC-01):**

| ID | Condition | Steps / Actual Behavior (`HEAD = 6e558084`) | Security / Defect Ref |
|----|-----------|---------------------------------------------|-----------------------|
| AF-4 | `kb_batch_index` called with `action='status'` and omitted `job_id` | Returns `{ ok: true, jobs: DurableJobSummary[] }` sorted newest ID first (`durable-job-registry.ts:88-91`). | Verified |
| EF-4 | Cancel race on paused/orphaned job | `cancelDurableJob()` runs `void rt.store.get(jobId).then(async (rec) => { ... await rt.store.save(rec); })` as an unawaited fire-and-forget chain with no per-`jobId` lock. Concurrent `resumeDurableJobBackground()` can overwrite `status='cancelled'` with `'running'`, and save errors are logged only via `debugError`. | `DELTA-09` (Low, CWE-362) |
| EF-5 | `resumeDurableJobBackground()` called with no registered handler for `job.kind` | Throws `no handler registered for durable job kind '${existing.kind}'` (`durable-job-registry.ts:164`). | Verified |
| EF-6 | `resumeDurableJobBackground()` called on `status='completed'` or unknown `jobId` | Throws `durable job '${jobId}' is already completed` or `not found` (`durable-job-registry.ts:157-158`). | Verified |
| EF-7 | `action='pause'|'resume'|'cancel'` without `job_id` | Returns `{ isError: true, content: [{ text: "KB_BATCH_INDEX_ERROR: job_id is required for action '...'" }] }` (`kb-batch-index-tool.ts:168`). | Verified |
| EF-8 | `mem_ingest_file` disconnected during batch run | `resolveKbDocIngestFn()` throws `mem_ingest_file tool is not connected — connect the code-intel MCP server first` (`kb-batch-index-tool.ts:121`); triggers circuit breaker after 5 consecutive failures. | Verified |

> **TA Note:** `cancelDurableJob` should return `Promise<boolean>` and serialize per-`jobId` mutations inside `WorkspaceRuntime`, re-checking `!rt.runner.isRunning(jobId)` immediately before `rt.store.save(rec)`.

![Sequence - Durable Job](diagrams/sequence-durable-job.png)
*[Edit in draw.io](diagrams/sequence-durable-job.drawio)*

![State Machine - DurableJobStatus](diagrams/state-durable-job.png)
*[Edit in draw.io](diagrams/state-durable-job.drawio)*

#### 3.1.2 Use Case UC-02 — Chat UI Banner, Popup & History Management

**Actor:** Developer / End User
**Preconditions:** Chat panel is open (`workspaceRoot` normalized on Windows).
**Postconditions:** UI reflects live job status, error groups, and dismissed banner state.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User | | Opens Chat panel or clicks sidebar Jobs row (`oc-sb-jobs`). |
| 2 | | UI | Sends `chat:jobsRefresh`; host replies with current `DurableJobSummary[]`. |
| 3 | | UI | Renders progress bar, `cursor/total`, `(ok, skip, fail)`, `errorGroups`, and `recentErrors`. |
| 4 | User | | Clicks `Dismiss` on finished banner or `Clear finished` in popup. |
| 5 | | UI/Host | Persists dismissed IDs in `localStorage` (`oc_dismissed_jobs_v1`) or deletes finished `.json` records from disk. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | `clearAllHistory` triggered | Dismisses finished banners and calls `clearFinishedDurableJobs` to remove finished records. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | `completed` job has `failed > 0` | Display status shows `failed` (if `succeeded === 0`, red bar) or `completed with errors` (amber bar). |

<!-- TA enrichment -->
**TA-Identified Additional Exception Flows (UC-02):**

| ID | Condition | Steps / Actual Behavior |
|----|-----------|-------------------------|
| EF-2 | Corrupt JSON or invalid filename in `.pi/jobs/` during `chat:jobsRefresh` | `listDurableJobs()` rejects explicitly instead of swallowing the error (`BR-01`); UI should surface the error state and instruct user to remove/repair the corrupt file. |
| EF-3 | `errorGroups` exceeds 5 unique reasons or `errors[]` exceeds 10 entries | `summarizeDurableJob()` caps `errorGroups` to top **5** sorted descending by `count`, and `recentErrors` to the last **10** entries reversed (`durable-job-registry.ts:43-47,60-61`). |

---

### 3.2 Feature: MCP Bridge & In-Chat Approval Governance

**Source:** BRD Story 2 (`9ba30037`, `784298b5`, `3da00b89`, `0f2681c3`, `53c235e9`, `c3907372`)

#### 3.2.1 Use Case UC-03 — Route `execute_dynamic_tool` & Discover Tools via SSE

**Actor:** AI Agent / Developer
**Preconditions:** Bridge tools registered; MCP server reachable over Streamable HTTP.
**Postconditions:** Safe tool calls execute; unauthorized/malformed calls fail closed.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Agent | | Calls `find_tools` → `McpBridge.listTools()` sends `Accept: application/json, text/event-stream`. |
| 2 | | Bridge | Parses JSON or `text/event-stream` SSE `data:` line; merges local discoverable tools (`kb_batch_index`, `audit_loc`), including JSON-string payloads. |
| 3 | Agent | | Calls `execute_dynamic_tool(toolName, arguments)`. |
| 4 | | Policy | Validates bare target name (`^[A-Za-z][A-Za-z0-9_]*$`, no `__`, not a discovery meta-tool). |
| 5 | | Policy | If allowlisted & proven read-only, runs immediately; otherwise invokes `approvalHook` card (Allow/Deny). |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | User approves card | Tool executes with supplied `arguments`. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Target is `find_tools` or `execute_dynamic_tool` | Immediately rejected (`isMalformedToolTarget`). |
| EF-2 | User denies or no `approvalHook` (headless) | Fails closed (`denied` or `unavailable`). |

<!-- TA enrichment -->
**TA-Identified Additional Alternative / Exception Flows (UC-03):**

| ID | Condition | Steps / Actual Behavior (`HEAD = 6e558084`) | Security / Defect Ref |
|----|-----------|---------------------------------------------|-----------------------|
| AF-2 | Server returns `application/json` (non-SSE) | `McpBridge.listTools()` checks `ct.includes("text/event-stream") \|\| raw.trimStart().startsWith("event:")`; when false, parses `raw` directly via `JSON.parse(raw)` (`mcp-bridge.ts:154-156`). | Verified (`53c235e9`) |
| EF-3 | Streamable HTTP 406 Not Acceptable | Prevented by sending `Accept: application/json, text/event-stream` (`mcp-bridge.ts:132`). If an older server still returns non-2xx, `if (!response.ok)` throws `HTTP ${response.status}: ${response.statusText}` (`mcp-bridge.ts:147-149`). | Verified |
| EF-4 | Malformed or empty SSE `data:` line | `raw.split(/\r?\n/).find((l) => l.startsWith("data:"))?.slice(5).trim() ?? raw` falls back to `raw`, and `JSON.parse(jsonText)` throws `SyntaxError` (no silent empty array). Note: multi-line SSE frames or multiple `data:` lines only read the first `data:` line. | Verified (`c3907372`) |
| EF-5 | `tools/list` exceeds `10_000ms` timeout | `AbortController` fires `AbortError`, converted to `McpToolTimeoutError("tools/list", 10_000)` (`mcp-bridge.ts:20,168-170`). | Verified |
| EF-6 | `tools/list` returns JSON-RPC `error` object | Throws `MCP error (${data.error.code}): ${data.error.message}` (`mcp-bridge.ts:161-163`). | Verified |
| EF-7 | Direct (non-chained) call when `options?.approvalHook` is omitted | `checkApproval()` in `bridge-execute-handler.ts:53-59` returns `{ approved: true, decision: "auto-approved" }` (fail-**open** in headless/test hosts), inconsistent with fail-closed `resolveChainedApproval()`. | `DELTA-07` (Low, CWE-863) |
| EF-8 | Nested `content_base64` inside `execute_dynamic_tool` `params.arguments` | `validateParams()` (`tool-definitions.ts:115-129`) only inspects top-level `Object.entries(params)`; nested `params.arguments.content_base64` bypasses the `20 MB` cap check. | `DELTA-02` (Medium, CWE-400) |

> **TA Note:** Only the **chained** path (`resolveChainedApproval`) is strictly fail-closed on missing `approvalHook`. Direct calls to mutating tools (`mem_ingest`, `mem_ingest_file`, `mem_ingest_files`) must be updated to fail closed per `DELTA-07`.

---

### 3.3 Feature: KB Ingest & SHA-256 Deduplication

**Source:** BRD Story 3 (`be816514`, `27855728`, `b8ea631b`, `ddf02141`)

#### 3.3.1 Use Case UC-04 — Inline File Ingest with SHA-256 Skip

**Actor:** AI Agent / `kb_batch_index`
**Preconditions:** Local file exists and is readable.
**Postconditions:** New/changed file chunked & stored; unchanged file skipped without re-chunking.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Caller | | Reads file bytes as `content_base64` (up to `20 * 1024 * 1024` chars). |
| 2 | | Backend | Detects `hasInlineIngestContent(a)`, bypasses server disk allowlist, checks NUL byte. |
| 3 | | Backend | Compares SHA-256 of existing `knowledge_entries.content` with raw/guarded text. |
| 4 | | Backend | If changed/new, chunks and stores; if identical, returns `{ status: 'skipped' }`. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Soft denial / wrapped MCP error text | `extractToolFailure()` parses JSON/text envelope and throws real error message instead of faking success. |
| EF-2 | `content_base64` exceeds 20 MB | Rejected by `validateParams()`. |

<!-- TA enrichment -->
**TA-Identified Additional Exception Flows (UC-04):**

| ID | Condition | Steps / Actual Behavior (`HEAD = 6e558084`) | Security / Defect Ref |
|----|-----------|---------------------------------------------|-----------------------|
| EF-3 | Degenerate `content_base64` (e.g., `"===="`) | `hasInlineIngestContent()` checks `a.content_base64.trim().length > 0` (`ingest-file-path.ts:29`), NOT decoded byte length. `"===="` passes, decodes to `""` (`helpers.ts:82`), and falls through to `readWorkspaceText(filePath, workspace)` (`helpers.ts:83`), violating the "never reads disk" invariant (still bounded by `resolvePath`). | `DELTA-06` (Low, CWE-20 / CWE-117) |
| EF-4 | Unvalidated inline `file_path` spoofing / control chars | When `hasInlineIngestContent(a)` is true, `resolveIngestFilePath()` only rejects `\0` and trims (`ingest-file-path.ts:38-40`). Caller can supply arbitrary `file_path` (e.g. another doc's path or `../../etc/passwd`) and `\r`/`\n` chars; persisted verbatim as `source` and passed to `deleteStaleIngestFileData()`, enabling provenance spoofing and unintended stale-entry eviction. | `DELTA-01` (Medium, CWE-20 / CWE-290), `DELTA-06` |
| EF-5 | Concurrent large `content_base64` uploads (~15 MB raw each) | Memory amplification (3×–5× peak heap across JSON parse, transport, `Buffer.from`, chunking/embedding) with no in-flight byte budget or concurrency semaphore. | `DELTA-02` (Medium, CWE-400 / CWE-770) |
| EF-6 | `knowledge_entries` stores guarded/masked content rather than raw | `isIngestFileUnchanged()` (`ingest-file-unchanged.ts:33-38`) computes SHA-256 of `cleanRaw` first; on mismatch, runs `protectIngestText(cleanRaw, '', '')` and compares `sha256Hex(guarded.content)` against `existingHash` before returning `false`. | Verified (`ddf02141`) |

---

### 3.4 Feature: Admin Migrations Console & Backups (`SA4E-479` / `SA4E-459`)

**Source:** BRD Story 4

#### 3.4.1 Use Cases UC-05, UC-06, UC-07 — Migrations, Backups & Audit Verification

| Use Case | Actor | Preconditions | Main Flow Summary | Alt / Exception Flows |
|----------|-------|---------------|-------------------|-----------------------|
| **UC-05** Admin Migrations & Bounded Vector Drain | Platform Admin | JWT + `RBAC_MANAGE` | Call `Plan` → `Verify` → open DB dropdown confirm dialog → `Apply`. For `v467-vector-drain`, logs show remaining pending tasks. | **EF-1:** Apply fails → dialog stays open with inline error (`3acd2db1`). **EF-2:** Lock busy → `JOB_RUNNING`. |
| **UC-06** Async Backup, Retention & SHA-256 | Platform Admin | `postgresql-client` installed | `POST /backup/trigger` offloads `pg_dump -Fc` to `JobRunner`, streams bytes/elapsed/DB version, flushes logs immediately; `POST /backup/hash` computes SHA-256; snapshot retention keeps newest `2` READY snapshots & prunes `BUILDING` > `24h`. | **AF-1:** Active snapshot in `repository_ref_index_state` is protected from pruning. **EF-1:** Missing `pg_dump` fails capability check. |
| **UC-07** Audit Chain & Stale Backup Cleanup | Platform Admin | JWT + `RBAC_MANAGE` | `GET /audit/verify` checks tamper-evident hash chain; UI flags missing backup files; `DELETE /backup/:backupId` deletes stale row and records `BACKUP_DELETE` audit event. | **EF-1:** Unknown `backupId` returns `NOT_FOUND`. |

<!-- TA enrichment -->
**TA-Identified Additional Alternative / Exception Flows (UC-05, UC-06, UC-07):**

| UC | ID | Condition | Actual Behavior (`HEAD = 6e558084`) | Security / Defect Ref |
|----|----|-----------|-------------------------------------|-----------------------|
| UC-05 | EF-3 | Bounded `v467-vector-drain` leaves remaining tasks | `plan()` adds warning `Bounded batch: this run processes up to ${changes} of ${totalPending} pending vector task(s)...`; `apply()` logs `Batch finished: ${done} task(s) processed · ${left} pending vector task(s) remaining` (`VectorDrainExecutor.ts:30-31,51-53`). | Verified (`fcac64db`) |
| UC-06 | EF-2 | Target engine is SQLite on `POST /backup/trigger` | Throws `ConsoleError('TRIGGER_UNAVAILABLE', ...)` → HTTP **409** (`migrations-handlers-backup.ts:83-85`). | Verified |
| UC-06 | EF-3 | `POST /backup/hash` called with empty `fileName` | Throws `ConsoleError('VALIDATION_FAILED', 'fileName is required')` → HTTP **400** (`migrations-handlers-backup.ts:166`). | Verified |
| UC-07 | EF-2 | Audit write fails during `DELETE /backup/:backupId` | `deleteBackupRoute()` calls `svc.backupRepo.delete(backupId)` **before** `svc.audit.record(..., 'BACKUP_DELETE', ...)` (`migrations-handlers-backup.ts:190-194`), violating the audit-first invariant documented in `MigrationAudit.ts:2-4`. | `DELTA-03` (Medium, CWE-778) |
| UC-07 | EF-3 | `DELETE /backup/:backupId` with unknown `backupId` | Throws `ConsoleError('NOT_FOUND', ...)`, **but `NOT_FOUND` is absent from `CONSOLE_ERROR_STATUS`**, so `ConsoleError.status` falls back to `CLI_CODE_STATUS = 403` instead of `404`! | TA Code Verification |
| UC-07 | EF-4 | Cross-database stale backup deletion | `deleteBackupRoute()` does not verify `existing.databaseName === target.database` before deleting (`migrations-handlers-backup.ts:187-196`). | `DELTA-10` (Info, CWE-1109) |

> **TA Note:** `migrations.ts:75` comment still reads *"The eight mutating routes"* (there are now **10**), and `BackupRepository.ts:2-3` still states *"no update or delete path exists"*. Tracked under `DELTA-10`.

#### 3.4.2 Functional API Contract (`/api/admin/migrations`)

> All responses carry `Cache-Control: no-store`. Mutating routes require action header (`x-sa4e-admin-action: migrations`) + matching `Origin` + non-impersonated session + `30/min/user` rate limit.

| Method | Endpoint | Access | Purpose |
|--------|----------|--------|---------|
| `GET` | `/api/admin/migrations` | Read | List migrations & schema status |
| `GET` | `/api/admin/migrations/backup` | Read | Capability probe & backup history |
| `GET` | `/api/admin/migrations/audit/verify` | Read | Verify tamper-evident audit hash chain |
| `GET` | `/api/admin/migrations/jobs/:jobId` | Read | Get job status & progress |
| `GET` | `/api/admin/migrations/jobs/:jobId/events` | Read | Stream job log events |
| `POST` | `/api/admin/migrations/backup/trigger` | Write | Start async `pg_dump -Fc` backup job |
| `POST` | `/api/admin/migrations/backup/hash` | Write | Compute SHA-256 hash of backup file |
| `POST` | `/api/admin/migrations/backup/record` | Write | Verify & record operator-made backup |
| `DELETE` | `/api/admin/migrations/backup/:backupId` | Write | Delete stale backup record (`BACKUP_DELETE`) |
| `POST` | `/api/admin/migrations/jobs/:jobId/cancel` | Write | Cancel active migration/backup job |
| `POST` | `/api/admin/migrations/:id/plan` | Write | Dry-run plan (apply) |
| `POST` | `/api/admin/migrations/:id/verify` | Write | Verify migration postconditions |
| `POST` | `/api/admin/migrations/:id/apply` | Write | Execute migration apply |
| `POST` | `/api/admin/migrations/:id/rollback/plan` | Write | Dry-run plan (rollback) |
| `POST` | `/api/admin/migrations/:id/rollback/apply` | Write | Execute migration rollback |

<!-- TA enrichment -->
#### 3.4.3 Detailed Technical API Contracts (All 15 `/api/admin/migrations` Endpoints)

**Common Headers & Auth Guards (`migrations-auth.ts`):**
- All 15 routes: `Authorization: Bearer <jwt>` + permission `RBAC_MANAGE` (`401 UNAUTHENTICATED`, `403 FORBIDDEN`).
- All 10 mutating routes (`POST` / `DELETE`):
  - `x-sa4e-admin-action: migrations` (missing/mismatch → `403 CSRF_CHECK_FAILED`).
  - `Origin` (if present) must match `Host` header (mismatch → `403 CSRF_CHECK_FAILED`).
  - Non-impersonated session required (`user.impersonating === true` → `403 IMPERSONATION_NOT_ALLOWED`).
  - Rate limit: `30 requests / min / userId` (`429 RATE_LIMITED`).
- All responses include `Cache-Control: no-store` and `Content-Type: application/json` (except SSE events stream).
- Standard error envelope (`migrations-errors.ts`): `{ "error": "<CODE>", "message": "<string>", "details": { ... } }`.

| # | Method & Path | Request Schema / Params | Success Response (`Status` & Schema) | Key Error Codes |
|---|---------------|-------------------------|--------------------------------------|-----------------|
| 1 | `GET /api/admin/migrations` | No body; query/header auth | `200` `ListResponseSchema`: `{ target: { database, engine, pgvector, isProduction }, setting: { allowUiProdMigrations }, migrations: ListRowSchema[], auditPending?, schema?, jobs?, backup?, activeJob? }` | `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `500 INTERNAL`, `503 TARGET_UNKNOWN` |
| 2 | `GET /api/admin/migrations/backup` | No body | `200` `BackupSummarySchema`: `{ canTrigger: boolean, reason: string\|null, latest: BackupRecordViewSchema\|null, backupDir?: string, history?: BackupRecordViewSchema[], availableFiles?: BackupFileInfoSchema[] }` | `401`, `403`, `500 INTERNAL`, `503 TARGET_UNKNOWN` |
| 3 | `GET /api/admin/migrations/audit/verify` | No body | `200` `verifyAuditChain(rows)` result (chain validity, broken entry index/reason) | `401`, `403`, `500 INTERNAL` |
| 4 | `GET /api/admin/migrations/jobs/:jobId` | Path: `jobId` | `200` `JobResponseSchema`: `{ id, migrationId, state, progress: { done: number\|null, total: number\|null }, startedAt, endedAt, logTail: string[] }` | `401`, `403`, `404 NOT_FOUND` |
| 5 | `GET /api/admin/migrations/jobs/:jobId/events` | Path: `jobId` | `200` SSE / event stream of job log lines & progress updates | `401`, `403`, `404 NOT_FOUND` |
| 6 | `POST /api/admin/migrations/backup/trigger` | Body: `{}` (`PlanRequestSchema.strict()`) | `202` `{ jobId: "backup-<uuid>", status: "queued" }` (async `JobRunner`, `kind: 'backup'`) | `400 VALIDATION_FAILED`, `403 CSRF_CHECK_FAILED/IMPERSONATION_NOT_ALLOWED`, `409 JOB_RUNNING/TRIGGER_UNAVAILABLE`, `429 RATE_LIMITED`, `500 AUDIT_FAILED` |
| 7 | `POST /api/admin/migrations/backup/hash` | Body: `{ fileName: string }` (non-empty) | `200` `{ fileName, sha256, sizeBytes }` (streaming SHA-256) | `400 VALIDATION_FAILED`, `403`, `429`, `500 INTERNAL` |
| 8 | `POST /api/admin/migrations/backup/record` | Body: `BackupRecordSchema.strict()`: `{ fileName: /^[A-Za-z0-9._-]+$/ (1..200), sha256: /^[a-f0-9]{64}$/, sizeBytes: int > 0, takenAt: ISO datetime, note?: string (≤200) }` | `200` `{ backupId: string }` (records `BACKUP_RECORD` audit) | `400 VALIDATION_FAILED`, `403`, `422 CHECKSUM_MISMATCH`, `429`, `500 AUDIT_FAILED` |
| 9 | `DELETE /api/admin/migrations/backup/:backupId` | Path: `backupId` (non-empty) | `200` `{ deleted: true, backupId: string }` (records `BACKUP_DELETE` audit — *see `DELTA-03`*) | `400 VALIDATION_FAILED`, `403`, `403*` (`NOT_FOUND` fallback bug — *see TA Note*), `429`, `500 AUDIT_FAILED` |
| 10 | `POST /api/admin/migrations/jobs/:jobId/cancel` | Path: `jobId` | `200` job cancel acknowledgement (records `JOB_CANCEL` audit) | `403`, `404 NOT_FOUND`, `409 NOT_CANCELLABLE`, `429`, `500 AUDIT_FAILED` |
| 11 | `POST /api/admin/migrations/:id/plan` | Path: `id` (`MigrationIdSchema`); Body: `{}` (`PlanRequestSchema.strict()`) | `200` `PlanResponseSchema`: `{ planId: uuid, planHash: sha256, expiresAt: datetime, effects: string[], sql: string[], rowCounts: Record<string, number>, warnings: string[] }` | `400 UNKNOWN_MIGRATION/VALIDATION_FAILED`, `403`, `409 PREREQUISITE_NOT_MET/ENGINE_NOT_SUPPORTED`, `429`, `500 PLAN_FAILED/AUDIT_FAILED` |
| 12 | `POST /api/admin/migrations/:id/verify` | Path: `id`; Body: `{}` (`VerifyRequestSchema.strict()`) | `200` verification result (`ok`, `status`, `report`) | `400 UNKNOWN_MIGRATION/VALIDATION_FAILED`, `403`, `429`, `500 AUDIT_FAILED` |
| 13 | `POST /api/admin/migrations/:id/apply` | Path: `id`; Body: `ApplyRequestSchema.strict()`: `{ planId: uuid, planHash: sha256, confirmDatabase?: string (1..63), backupId?: uuid }` | `202` / `200` started job (`JobResponseSchema` / `{ jobId, status }`) | `400`, `403 PROD_UI_DISABLED`, `409 JOB_RUNNING/PLAN_EXPIRED/PLAN_MISMATCH`, `412 BACKUP_REQUIRED/CONFIRMATION_MISMATCH`, `429`, `500 AUDIT_FAILED` |
| 14 | `POST /api/admin/migrations/:id/rollback/plan` | Path: `id`; Body: `{}` (`PlanRequestSchema.strict()`) | `200` `PlanResponseSchema` | `400`, `403`, `405 ROLLBACK_NOT_SUPPORTED`, `429`, `500 PLAN_FAILED/AUDIT_FAILED` |
| 15 | `POST /api/admin/migrations/:id/rollback/apply` | Path: `id`; Body: `ApplyRequestSchema.strict()` | `202` / `200` rollback job | `400`, `403 PROD_UI_DISABLED`, `405 ROLLBACK_NOT_SUPPORTED`, `409 JOB_RUNNING/PLAN_EXPIRED/PLAN_MISMATCH`, `412 BACKUP_REQUIRED/CONFIRMATION_MISMATCH`, `429`, `500 AUDIT_FAILED` |

**Complete `CONSOLE_ERROR_STATUS` Table (`ConsoleError.ts`):**

| Code | HTTP Status | Trigger |
|------|-------------|---------|
| `UNKNOWN_MIGRATION`, `VALIDATION_FAILED` | `400` | Unknown migration ID or strict Zod validation error |
| `UNAUTHENTICATED` | `401` | Missing/invalid Bearer JWT |
| `FORBIDDEN`, `CSRF_CHECK_FAILED`, `PROD_UI_DISABLED`, `IMPERSONATION_NOT_ALLOWED` | `403` | Missing `RBAC_MANAGE`, CSRF/Origin mismatch, prod UI disabled, impersonation active |
| *(CLI guard codes / unmapped codes like `NOT_FOUND`)* | `403` | Fallback `CLI_CODE_STATUS = 403` |
| `ROLLBACK_NOT_SUPPORTED` | `405` | Forward-only migration rollback requested |
| `PREREQUISITE_NOT_MET`, `ENGINE_NOT_SUPPORTED`, `JOB_RUNNING`, `PLAN_EXPIRED`, `PLAN_MISMATCH`, `NOT_CANCELLABLE`, `TRIGGER_UNAVAILABLE` | `409` | State/lock/engine conflict |
| `BACKUP_REQUIRED`, `CONFIRMATION_MISMATCH` | `412` | Missing backup or DB confirmation mismatch |
| `CHECKSUM_MISMATCH` | `422` | Operator-recorded backup SHA-256 mismatch |
| `RATE_LIMITED` | `429` | Exceeded `30/min/user` mutation quota |
| `AUDIT_FAILED`, `PLAN_FAILED`, `INTERNAL` | `500` | Audit persistence failure, plan error, unhandled exception (sanitized) |
| `TARGET_UNKNOWN`, `LEDGER_UNREADABLE`, `SETTING_UNREADABLE` | `503` | Target DB or ledger unreachable |

> **TA Note:** Adding `NOT_FOUND: 404` to `CONSOLE_ERROR_STATUS` is recommended so `DELETE /api/admin/migrations/backup/:backupId` returns HTTP `404` rather than `403`.

#### 3.4.4 MCP Tool Contracts (`mem_ingest_file`, `kb_batch_index`, `execute_dynamic_tool`, `find_tools`)

| Tool Name | Input Schema | Output Schema | Error / Rejection Conditions |
|-----------|--------------|---------------|------------------------------|
| `mem_ingest_file` | `{ file_path: string (required), content?: string, content_base64?: string (≤ 20,971,520 chars), type?: string, base_dir?: string, workspace_root?: string }` | `{ status: 'ingested' \| 'skipped', ... }` | `Error: file_path required`; `Error: invalid file_path (NUL byte)`; `PATH_REJECTED_*` (disk read only); `Field 'content_base64' exceeds 20971520 chars`; `Field '<k>' exceeds 4000 chars` |
| `kb_batch_index` | `{ action: 'start' \| 'status' \| 'pause' \| 'resume' \| 'cancel', dir?: string (default "documents"), doc_type?: string (default "REQUIREMENT"), extensions?: string[], job_id?: string }` | `start`: `{ ok: true, job: DurableJobSummary, hint: string }`<br>`status`: `{ ok: true, job: DurableJobSummary \| null }` or `{ ok: true, jobs: DurableJobSummary[] }`<br>`pause/cancel`: `{ ok: true, action, jobId }`<br>`resume`: `{ ok: true, action: 'resume', job: DurableJobSummary }` | `KB_BATCH_INDEX: no matching document files found...`; `KB_BATCH_INDEX_ERROR: job_id is required...`; `mem_ingest_file tool is not connected...`; wrapped soft-denial strings via `extractToolFailure()` |
| `execute_dynamic_tool` | `{ tool_name?: string, toolName?: string, arguments?: object }` (legacy `tool_name` supported via `extractInnerTarget`) | Underlying tool output string / JSON envelope | `isMalformedToolTarget()` (empty, non-string, fails `/^[A-Za-z][A-Za-z0-9_]*$/`, contains `__`, or is `find_tools`/`execute_dynamic_tool`); `denied` / `unavailable` on rejected or headless chained approval |
| `find_tools` | `{ query: string, threshold?: number, top_k?: number }` | JSON array (or JSON-string normalized) of merged MCP + local discoverable tools (`kb_batch_index`, `audit_loc`) with `{ name, description, inputSchema }` | Bridge HTTP non-2xx, `McpToolTimeoutError` (10s), JSON-RPC error envelope, malformed SSE/JSON payload |

---

### 3.5 Feature: Global MCP Servers, V10 Indexes, Branch Isolation & CI Gates

**Source:** BRD Stories 5 & 6

| Use Case | Actor | Main Flow Summary | Exception / Cross-Ref |
|----------|-------|-------------------|-----------------------|
| **UC-08** Global MCP Servers & `ref_name` Isolation | Platform Admin / Backend | Manage `mcp_servers` globally (no `project_id` / `project_registry` coupling); apply 10 idempotent V10 PostgreSQL FK indexes at boot; promote/demote entries across `WORKSPACE ↔ PROJECT`; resolve `ref_name` per branch/worktree. | Canonical `010-add-knowledge-chunk-ddl.ts` checksum preserved; `ensureRefIsolationSchema` adds `ref_name`. Full specs in [../SA4E-481/BRD.md](../SA4E-481/BRD.md). |
| **UC-09** CI Quality Gates (`test:gates`) | CI / Publish Pipeline | Runs `npm test:replay` (5 sanitized `.jsonl` fixtures against live guards) and `npm test:boundaries` (5 static layering rules across `extension/src`). | Any guard invariant failure or upward import leak fails the build immediately (empty baseline). |

<!-- TA enrichment -->
**TA-Identified Additional Exception Flows (UC-08, UC-09):**

| UC | ID | Condition | Actual Behavior (`HEAD = 6e558084`) | Security / Defect Ref |
|----|----|-----------|-------------------------------------|-----------------------|
| UC-08 | EF-1 | Legacy DB has duplicate `mcp_servers.name` rows across different projects | `dropMcpServersProjectId()` (`ensure-sa4e-215.ts:63-80`) runs `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_servers_name ON mcp_servers (name)` without pre-checking/deduplicating legacy rows — upgrade boot throws and fails startup. | `DELTA-08` (Low, CWE-755) |
| UC-08 | EF-2 | `promoteEntry(entryId, 'PROJECT')` called without `projectId` | Falls into `else` branch (`MemoryEngineScopeTools.ts:41-44`), setting `scope = 'PROJECT'` while leaving `project_id` unchanged or `NULL`. | `DELTA-05` (Medium, CWE-284 / CWE-639) |
| UC-08 | EF-3 | `promoteEntry` (`WORKSPACE → PROJECT`) contains unmasked secrets/PII | `MemoryEngineScopeTools.ts:21-52` executes UPDATE with **no secret/PII scan or masking gate**, exposing branch-local credentials to all project members. | `SA4E-481 / SEC-11` (High, CWE-200 / CWE-312) |
| UC-08 | EF-4 | `demoteEntry` (`PROJECT → WORKSPACE \| USER`) | Updates `scope` without verifying/setting `user_id` or `ref_name`, and neither method enforces caller authorization internally (`MemoryEngineScopeTools.ts:54-75`). | `DELTA-05` (Medium, CWE-284 / CWE-639) |
| UC-08 | EF-5 | Global `mcp_servers` widened blast radius | Roles with `MCP_ACCESS` and `allowedServers: ['*']` now have instance-wide reach across all MCP servers (`DELTA-04` supersedes `NEW-10`). | `DELTA-04` (Medium, CWE-284) |
| UC-09 | EF-1 | Any new upward import in `extension/src` or stale baseline entry | `npm test:boundaries` fails CI/publish immediately (empty baseline; positive control + stale-baseline honesty test). | Verified |

---

### 3.6 Business Rules Summary

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-01 | Every durable job ID must match `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`; duplicates and corrupt JSON throw explicitly. | `durable-job-store.ts` |
| BR-02 | Durable job records are written atomically (`temp + rename`, Windows retry up to 4 attempts) after every item. | `durable-job-store.ts` |
| BR-03 | Resuming a job starts strictly at `job.cursor`; mid-handler aborts never advance the cursor. | `durable-job-runner.ts` |
| BR-04 | Durable jobs auto-pause after 5 consecutive item failures (`DEFAULT_MAX_CONSECUTIVE_FAILURES`). | `durable-job-registry.ts` |
| BR-05 | `Cancel` works for running jobs cooperatively and marks paused/orphaned persisted jobs `cancelled`. | `6e558084` |
| BR-06 | `execute_dynamic_tool` rejects malformed targets, `__`-prefixed names, and discovery meta-tools immediately. | `bridge-target-policy.ts` |
| BR-07 | Non-allowlisted or mutating tools (`mem_ingest`, `mem_ingest_file`, `mem_ingest_files`) require in-chat approval; missing hook/deny fails closed. | `9ba30037` |
| BR-08 | `McpBridge.listTools()` must send `Accept: application/json, text/event-stream` and parse SSE `data:` payloads. | `53c235e9`, `c3907372` |
| BR-09 | Inline `content` / `content_base64` bypasses server path allowlist (NUL bytes still rejected). | `27855728` |
| BR-10 | `content_base64` parameter cap is `20 * 1024 * 1024` chars; all other string parameters remain capped at `4000` chars. | `b8ea631b` |
| BR-11 | Unchanged files (SHA-256 match against `knowledge_entries.content`) return `{ status: 'skipped' }` and increment `skipped`. | `ddf02141` |
| BR-12 | Soft denials / wrapped JSON MCP error envelopes must fail the batch item rather than record fake success. | `be816514`, `27855728` |
| BR-13 | All `/api/admin/migrations` responses set `Cache-Control: no-store`; mutations enforce CSRF header, `Origin`, no impersonation, and `30/min/user` rate limit. | `migrations.ts` |
| BR-14 | Failed migration apply keeps the confirmation dialog open and displays the inline error. | `3acd2db1` |
| BR-15 | Deleting a stale backup record writes a `BACKUP_DELETE` audit entry. | `a523cb0f` |
| BR-16 | Snapshot retention keeps newest `2` READY snapshots, protects active snapshots in `repository_ref_index_state`, and prunes `BUILDING` > `24h`. | `8ddf70d2` |
| BR-17 | `mcp_servers` has no `project_id` column and does not depend on `project_registry`. | `d707ba27`, `c78a31c3` |
| BR-18 | `010-add-knowledge-chunk-ddl.ts` must keep its canonical checksum; `ref_name` is ensured idempotently by `ensureRefIsolationSchema`. | `336d898d` |

---

## 4. Data Model (Logical View)

| Entity | Key Attributes | Purpose |
|--------|---------------|---------|
| `DurableJobRecord` | `id`, `kind`, `status`, `total`, `cursor`, `succeeded`, `skipped`, `failed`, `items[]`, `errors[]`, `createdAt`, `updatedAt` | Local atomic checkpoint store (`.pi/jobs/<jobId>.json`) |
| `DurableJobSummary` | `id`, `kind`, `status`, `total`, `cursor`, counters, `lastError`, `lastErrorItem`, `recentErrors[]`, `errorGroups[]` | Compact projection emitted to Chat UI |
| `knowledge_entries` | `source`, `project_id`, `content`, `scope`, `ref_name` | SHA-256 unchanged check, `WORKSPACE ↔ PROJECT` transitions, `SA4E-481` isolation |
| `migration_backups` | `backupId`, path, SHA-256, size, created timestamp | Admin backup tracking and stale record removal |
| `code_index_snapshot` | `id`, `project_id`, `status`, `created_at` | Automatic retention policy target |
| `mcp_servers` | Global config (no `project_id`) | Decoupled global MCP server registry |

<!-- TA enrichment -->
### 4.1 Verified Physical Schema & Index Alignment (`HEAD = 6e558084`)

#### 4.1.1 V10 PostgreSQL FK-Covering Indexes (`backend/src/engine/db/migration-v10-fk-indexes-pg.ts`)

Executed sequentially and idempotently (`CREATE INDEX IF NOT EXISTS`) via `applyMigrationV10FkIndexesPg()`:

| # | Index Name | Table | Column(s) |
|---|------------|-------|-----------|
| 1 | `idx_rel_ev_rel_snap` | `relationship_evidence` | `(relationship_id, snapshot_id)` |
| 2 | `idx_rel_ev_occ_snap` | `relationship_evidence` | `(occurrence_id, snapshot_id)` |
| 3 | `idx_sym_rel_from_sym_snap` | `symbol_relationship` | `(from_symbol_id, snapshot_id)` |
| 4 | `idx_sym_rel_to_sym_snap` | `symbol_relationship` | `(to_symbol_id, snapshot_id)` |
| 5 | `idx_code_emb_chunk_id` | `code_embedding` | `(chunk_id)` |
| 6 | `idx_code_chunk_sym_snap` | `code_chunk` | `(symbol_id, snapshot_id)` |
| 7 | `idx_sym_occ_sym_snap` | `symbol_occurrence` | `(symbol_id, snapshot_id)` |
| 8 | `idx_sym_occ_sfr_id` | `symbol_occurrence` | `(sfr_id)` |
| 9 | `idx_code_sym_sfr_id` | `code_symbol` | `(sfr_id)` |
| 10 | `idx_code_chunk_sfr_id` | `code_chunk` | `(sfr_id)` |

#### 4.1.2 `mcp_servers` Global Decoupling (`backend/src/database/schema-registry/ensure-sa4e-215.ts`)

- `dropMcpServersProjectId()` executes on both PostgreSQL and SQLite (checking `PRAGMA table_info(mcp_servers)` on SQLite first):
  - Drops `idx_mcp_servers_project_id` and `idx_mcp_servers_name_project`
  - Executes `ALTER TABLE mcp_servers DROP COLUMN IF EXISTS project_id`
  - Creates `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_servers_name ON mcp_servers (name)`
- **Caveat (`DELTA-08`):** No pre-index duplicate `name` deduplication exists for legacy multi-project databases.

#### 4.1.3 `knowledge_entries` Scope Transitions (`backend/src/modules/memory/engine/MemoryEngineScopeTools.ts`)

- Valid promotion transitions: `WORKSPACE → ['PROJECT']`, `USER → ['PROJECT']`, `PROJECT → ['SHARED']`, `SHARED → []`.
- Valid demotion transitions: `SHARED → ['PROJECT']`, `PROJECT → ['WORKSPACE', 'USER']`, `WORKSPACE → []`, `USER → []`.
- Unset `entry.scope` defaults to `'WORKSPACE'`.
- Logs transition in `consolidation_log (entry_id, from_tier, to_tier, reason)` and `auditLog('PROMOTE' | 'DEMOTE', entryId)`.
- **Security gaps:** Missing secret/PII scan gate (`SA4E-481 / SEC-11`) and optional `projectId` bypass (`DELTA-05`).

#### 4.1.4 Canonical Migration `010-add-knowledge-chunk-ddl.ts` & `SA4E-481` `ref_name`

- Owned tables (`CHUNK_SCHEMA_TABLES`): `knowledge_chunk`, `knowledge_chunk_vector` (`vector(384)` HNSW on PG / `BLOB` on SQLite), `knowledge_quarantine`, `kb_schema_ledger`.
- `CHUNK_MIGRATION_VERSION = 10`, `CHUNK_MIGRATION_NAME = 'add_knowledge_chunk'`, forward-only (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`).
- Canonical SHA-256 ledger checksum is computed strictly over `buildCanonicalVersion10Statements(engine)`: B-22 attribution columns → historical backfill → chunk schema + indexes.
- `ref_name` column/index is **not** embedded in `010-add-knowledge-chunk-ddl.ts`; it is applied idempotently by `ensureRefIsolationSchema` (`336d898d`) so existing DB checksums never break.

#### 4.1.5 `DurableJobSummary` Projection (`extension/src/pi-workflow/jobs/durable-job-registry.ts`)

```typescript
interface DurableJobSummary {
  id: string; kind: string; status: DurableJobStatus;
  total: number; cursor: number; succeeded: number; skipped: number; failed: number;
  errorCount: number; lastError?: string; lastErrorItem?: string;
  recentErrors?: Array<{ label: string; reason: string }>; // last 10, reversed
  errorGroups?: Array<{ reason: string; count: number }>;  // top 5, count desc
  createdAt: string; updatedAt: string;
}
```

---

## 5. Integration Specifications

| System / Interface | Direction | Format | Frequency | Purpose |
|--------------------|-----------|--------|-----------|---------|
| `McpBridge` → Code-Intel `/mcp` | Bidirectional | JSON-RPC / SSE (`text/event-stream`) | On-demand | Tool discovery (`listTools`) and tool execution |
| `kb_batch_index` → `mem_ingest_file` | Outbound | Inline JSON + `content_base64` (≤20 MB) | Per file in batch | Reliable RAG document ingestion |
| Admin Backend → `pg_dump` | Outbound | CLI (`pg_dump -Fc`) | On-demand | Async PostgreSQL backup with live progress |
| Extension → Git Worktree | Inbound | Git ref string | On index/search | Resolve `ref_name` (`SA4E-481`) |

---

## 6. Processing Logic Summary

- **Durable Batch Loop**: Iterates in batches of `10`, checks `signal.aborted` and `circuitBroken` (`5` consecutive failures), executes handler, increments `succeeded` / `skipped` / `failed`, advances `cursor` only if consumed, and checkpoints atomically.
- **V10 FK Indexes**: Executes 10 idempotent `CREATE INDEX IF NOT EXISTS` statements sequentially at bootstrap.
- **Vector Drain**: `VectorDrainExecutor` plans and applies bounded batches of `VECTOR_EMBEDDING` tasks, explicitly logging remaining pending tasks after each run.

<!-- TA enrichment -->
### 6.1 Pseudocode — `kb_batch_index` (SHA-256 Skip, Error Unwrapping & Durable Checkpoint)

```typescript
// extension/src/pi-workflow/session-host/kb-batch-index-tool.ts
const FAILURE_TEXT_RE = /^(Dynamic tool chaining denied|Tool call denied|Blocked:|ERROR\b|PATH_REJECTED_|Validation failed|Snapshot mismatch)/i;

function extractToolFailure(res: unknown): string | null {
  if (!res || typeof res !== 'object') return 'empty tool response';
  const r = res as { isError?: boolean; details?: Record<string, unknown>; content?: Array<{ text?: string }> };
  const text = (r.content ?? []).map((c) => c.text ?? '').join(' ').trim();
  if (r.isError) return text || 'tool returned isError';
  if (r.details?.success === false || r.details?.error) return text || String(r.details.error ?? 'tool failed');
  if (FAILURE_TEXT_RE.test(text)) return text.slice(0, 240);
  if (text.startsWith('{')) {
    const parsed = safeJsonParse(text);
    if (parsed?.isError === true || parsed?.success === false || parsed?.error) {
      return String(parsed.error ?? parsed.message ?? text).slice(0, 240);
    }
    const inner = Array.isArray(parsed?.content) ? parsed.content.map((c) => c?.text ?? '').join(' ').trim() : '';
    if (FAILURE_TEXT_RE.test(inner)) return inner.slice(0, 240);
  }
  return null;
}

function resolveKbDocIngestFn(bridgeTools: AgentTool[]): KbDocIngestFn {
  return async (absPath, docType, signal) => {
    if (signal.aborted) throw new Error('aborted');
    const args: Record<string, unknown> = { file_path: absPath, type: docType };
    if (fs.existsSync(absPath)) args.content_base64 = fs.readFileSync(absPath).toString('base64');

    const res = direct
      ? await direct.execute(`kb-batch-${Date.now()}`, args, signal)
      : await dynamic.execute(`kb-batch-${Date.now()}`, { toolName: 'mem_ingest_file', arguments: args }, signal);

    const err = extractToolFailure(res);
    if (err) throw new Error(err);                       // triggers item failure + circuit breaker after 5 consecutive
    return isSkippedResult(res) ? 'skipped' : 'succeeded'; // DurableJobRunner increments skipped/succeeded & checkpoints
  };
}
```

### 6.2 Pseudocode — `McpBridge.listTools()` (Accept Header + SSE Parsing)

```typescript
// extension/src/mcp/mcp-bridge.ts
async listTools(): Promise<McpToolDefinition[]> {
  if (!this.isAvailable() || !this.mcpManager.port) throw new McpServerNotRunningError();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`http://127.0.0.1:${this.mcpManager.port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream', // prevents HTTP 406 on Streamable HTTP servers
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/list', params: {} }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

    const raw = await response.text();
    const ct = response.headers.get('content-type') ?? '';
    const jsonText = (ct.includes('text/event-stream') || raw.trimStart().startsWith('event:'))
      ? (raw.split(/\r?\n/).find((l) => l.startsWith('data:'))?.slice(5).trim() ?? raw)
      : raw;
    const data = JSON.parse(jsonText);
    if (data.error) throw new Error(`MCP error (${data.error.code}): ${data.error.message}`);
    return data.result?.tools ?? [];
  } catch (err) {
    clearTimeout(timeout);
    if ((err as Error).name === 'AbortError') throw new McpToolTimeoutError('tools/list', 10_000);
    throw err;
  }
}
```

### 6.3 Pseudocode — `VectorDrainExecutor` Remaining Counts

```typescript
// backend/src/modules/memory/migrations/console/executors/vector/VectorDrainExecutor.ts
async plan(ctx: ExecContext): Promise<PlanEffects> {
  const { conn, engine } = await vectorPreflight(ctx, false);
  const report = await runVectorDrain(conn, { apply: false, engine, options: resolveDrainOptions(ctx.env, process.cwd()) });
  const changes = Math.min(Number(report.limit), Number(report.skipped));
  const totalPending = Number(report.candidates?.all ?? changes);
  const warnings = [...(report.warnings ?? [])];
  if (totalPending > changes && changes > 0) {
    warnings.push(`Bounded batch: this run processes up to ${changes} of ${totalPending} pending vector task(s) (${totalPending - changes} will remain for the next run).`);
  }
  return buildEffects({
    statements: changes > 0 ? [`EMBED up to ${changes} of ${totalPending} pending VECTOR_EMBEDDING task(s) (scope ${report.scope})`, 'REINDEX idx_kv_embedding_hnsw; ANALYZE knowledge_vectors'] : [],
    changes, report, warnings,
  });
}

async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
  const { conn, engine } = await vectorPreflight(ctx, true);
  const report = await withVectorLock(ctx, () => runVectorDrain(conn, { apply: true, engine, options, signal: ctx.signal, onBatch: (c, l) => sink.progress(c, l) }));
  const done = Number(report.completed) + Number(report.deadLettered);
  const left = (await drainState(ctx)).candidates.all;
  sink.log(left === 0
    ? `Done: ${done} task(s) processed · 0 pending remaining (status is now Applied).`
    : `Batch finished: ${done} task(s) processed · ${left} pending vector task(s) remaining — run Plan → Apply again to continue draining.`);
  return { changes: done, cancelled: ctx.signal.aborted, report };
}
```

### 6.4 Pseudocode — `hasInlineIngestContent` & `resolveIngestFilePath`

```typescript
// backend/src/modules/memory/dispatchers/ingest-file-path.ts
function hasInlineIngestContent(a: Record<string, unknown>): boolean {
  const hasText = typeof a.content === 'string' && a.content.trim().length > 0;
  const hasB64 = typeof a.content_base64 === 'string' && a.content_base64.trim().length > 0;
  // TA Note (DELTA-06): validate decoded byte length > 0 inside readFileContent to prevent degenerate "====" fallback.
  return hasText || hasB64;
}

function resolveIngestFilePath(a: Record<string, unknown>, workspace: string, pathResolver?: MultiWorktreePathResolver) {
  const filePath = a.file_path as string;
  if (!filePath || typeof filePath !== 'string') return { filePath: '', effectiveRoot: workspace, error: 'Error: file_path required' };
  if (hasInlineIngestContent(a)) {
    if (filePath.includes('\0')) return { filePath: '', effectiveRoot: workspace, error: 'Error: invalid file_path (NUL byte)' };
    // TA Note (DELTA-01 / DELTA-06): reject control chars [\x00-\x1f\x7f] & traversal segments, or tag inline provenance.
    return { filePath: filePath.trim(), effectiveRoot: workspace };
  }
  if (hasBaseDirArg(a)) return resolveBaseDirPath(a, filePath, workspace, pathResolver);
  return resolveLegacyFilePath(filePath, workspace, pathResolver);
}
```

---

## 7. Security Requirements

| Role | Permissions | Features |
|------|-------------|----------|
| Developer / End User | Approve/Deny dynamic calls, control local jobs | Chat Jobs UI, `approvalHook` cards |
| Platform Admin | `RBAC_MANAGE` (non-impersonated for mutations) | All 15 `/api/admin/migrations` endpoints |
| CI Pipeline | Read-only repo scan & replay | `npm test:gates` |

- Backup files are never served over HTTP.
- All Admin Migrations responses carry `Cache-Control: no-store`.
- Audit logs support tamper-evident chain verification (`GET /audit/verify`) and log `BACKUP_DELETE`.

---

## 8. Non-Functional Requirements

| Category | Business Requirement | Acceptance Criteria |
|----------|---------------------|---------------------|
| Durability | Zero lost progress across pause/reload | Atomic temp+rename writes after every item; exact `cursor` resume |
| Performance | Avoid sequential-scan delete locks & redundant chunking | 10 V10 FK indexes active; SHA-256 skips unchanged docs |
| Security | Fail-closed tool & admin governance | Denied/headless calls blocked; all mutating admin routes guarded |
| Quality | Zero architecture drift or guard regression | `test:boundaries` = 0 violations (empty baseline); `test:replay` = 100% pass |

<!-- TA enrichment -->
### 8.1 Quantified Non-Functional Targets (`HEAD = 6e558084`)

| Metric | Quantified Target | Basis / Enforcement |
|--------|-------------------|---------------------|
| Durable job batch size & checkpoint | Checkpoint every **1 item**; batch size **10**; atomic rename retry up to **4 attempts** | `durable-job-store.ts`, `durable-job-registry.ts` |
| Durable job circuit breaker | Auto-pause after **5** consecutive item failures (`DEFAULT_MAX_CONSECUTIVE_FAILURES = 5`) | `durable-job-registry.ts:26` |
| `McpBridge` timeouts | `callTool()` **60,000 ms**; `listTools()` **10,000 ms** | `mcp-bridge.ts:17,20` |
| Parameter length caps | Generic string **4,000 chars**; `content_base64` **20,971,520 chars** (~15 MB raw) | `tool-definitions.ts:108-110` |
| Approval card argument preview | Capped at **120 chars** per value | `bridge-tool-approval.ts:20` |
| Admin mutation rate limit | **30 req / min / user**; responses carry `Cache-Control: no-store` | `migrations.ts:5,27-34` |
| Snapshot retention policy | Keep newest **2** `READY` snapshots; prune `BUILDING` older than **24h** | `BRD.md` Story 4 (`8ddf70d2`) |
| V10 PG FK indexes | **10** idempotent indexes eliminating 30+ min sequential-scan deletes | `migration-v10-fk-indexes-pg.ts` |
| `test:boundaries` static gate | **0** violations across **1,682** files (empty baseline) | `module-boundaries.gate.test.ts` |
| `test:replay` trajectory gate | **100%** pass across **5** sanitized `.jsonl` fixtures | `trajectory-replay.gate.test.ts` |
| UI error summary bounds | Last **10** `recentErrors` (reversed); top **5** `errorGroups` (count desc) | `durable-job-registry.ts:46,60` |

---

## 9. Error Handling (User-Facing)

| Scenario | Severity | User Message / Behavior | Recovery |
|----------|----------|-------------------------|----------|
| Invalid/corrupt durable job file | Critical | Throws explicit error naming bad ID or corrupt JSON | Remove or repair `.pi/jobs/<jobId>.json` |
| 5 consecutive batch failures | Warning | Banner pauses job & shows `errorGroups` + failed file labels | Fix root cause (e.g. reconnect MCP), click `Resume` |
| Denied / headless `execute_dynamic_tool` | Warning | Fails closed with denial/unavailable error | Retry with user approval in interactive chat |
| Failed migration apply | Critical | Confirm dialog stays open with inline error | Resolve error, re-verify, retry |
| Missing backup file on disk | Warning | UI flags record as missing | Delete stale record via trash/remove action |

---

## 10. Testing Considerations

| ID | Scenario | Expected Output | Priority |
|----|----------|-----------------|----------|
| TC-01 | Pause, reload, and resume durable job at cursor | Never re-runs processed items; finishes remaining items | High |
| TC-02 | Cancel paused/orphaned job from Chat UI | Status persists as `cancelled` and UI updates | High |
| TC-03 | `execute_dynamic_tool` targeting `find_tools` or headless mutating tool | Rejected immediately / fails closed | High |
| TC-04 | `McpBridge.listTools()` receives `text/event-stream` SSE | Parses `data:` JSON cleanly without 406 fallback | High |
| TC-05 | Re-index unchanged file via `kb_batch_index` | Returns `skipped`, increments `skip`, no re-chunking | High |
| TC-06 | `content_base64` > 4000 chars and ≤ 20 MB | Accepted by `validateParams`; other fields > 4000 rejected | High |
| TC-07 | Failed migration apply in Admin UI | Confirm dialog stays open showing inline error | High |
| TC-08 | Delete stale backup record | Row removed; `BACKUP_DELETE` audit entry recorded | Medium |
| TC-09 | `npm test:gates` (`test:replay` + `test:boundaries`) | 100% replay pass; 0 boundary violations | High |

---

## 11. Appendix

### Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | End-to-End Business Flow | [business-flow.png](diagrams/business-flow.png) | [business-flow.drawio](diagrams/business-flow.drawio) |
| 2 | Use Case Diagram | [use-case.png](diagrams/use-case.png) | [use-case.drawio](diagrams/use-case.drawio) |
| 3 | System Context Diagram | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) |
| 4 | Sequence: Durable Job Lifecycle | [sequence-durable-job.png](diagrams/sequence-durable-job.png) | [sequence-durable-job.drawio](diagrams/sequence-durable-job.drawio) |
| 5 | State Machine: `DurableJobStatus` | [state-durable-job.png](diagrams/state-durable-job.png) | [state-durable-job.drawio](diagrams/state-durable-job.drawio) |

### Change Log from BRD

- Added explicit note that Admin Migrations Console grew from 12 original routes (`e6f0cce6`) to **15** total routes after adding `GET /audit/verify`, `POST /backup/hash`, and `DELETE /backup/:backupId`.
- Documented `SA4E-481` cross-reference explicitly rather than duplicating its full branch-isolation specification.

<!-- TA enrichment -->
### Open Technical Decisions & Risks (Remediation Tracker from `SECURITY-REPORT.md`)

| ID | Severity | Issue Summary | Remediation Action | Owner | Target |
|----|----------|---------------|--------------------|-------|--------|
| `SA4E-481 / SEC-11` | High | `promoteEntry` (`WORKSPACE → PROJECT`) lacks secret/PII scan or masking gate (`MemoryEngineScopeTools.ts:21-52`) | Add mandatory secret/PII scan & masking gate before updating `scope = 'PROJECT'` | DEV / Security | Pre-release |
| `DELTA-03` | Medium | `deleteBackupRoute` deletes DB row **before** `BACKUP_DELETE` audit write (`migrations-handlers-backup.ts:190-194`) | Move `audit.record(..., 'BACKUP_DELETE', ...)` **before** `backupRepo.delete(backupId)` | DEV | Pre-release |
| `DELTA-05` | Medium | `promoteEntry(..., 'PROJECT')` allows omitted `projectId`; `demoteEntry` skips `user_id`/`ref_name` scoping (`MemoryEngineScopeTools.ts:35-75`) | Reject missing/empty `projectId` on promotion to `PROJECT`; enforce explicit ownership on demotion to `USER` | DEV | Pre-release |
| `DELTA-01` | Medium | Inline-ingest `file_path` bypasses canonicalization/allowlist (`ingest-file-path.ts:38-41`) | Reject control chars & traversal segments; isolate inline provenance from `deleteStaleIngestFileData` | DEV | Pre-release |
| `DELTA-02` | Medium | `20 MB` `content_base64` memory amplification + nested `params.arguments.content_base64` bypasses `validateParams` (`tool-definitions.ts:108-126`) | Add aggregate in-flight byte budget / concurrency cap; validate nested `params.arguments` recursively | DEV | Pre-release |
| `DELTA-04` | Medium | Global `mcp_servers` (post-`project_id` drop) widens blast radius for `allowedServers: ['*']` roles (supersedes `NEW-10`) | Audit role `allowedServers` grants; avoid `'*'` for non-admin roles | DevOps / Admin | Pre-release |
| `DELTA-06` | Low | Degenerate `content_base64` (`"===="`) falls through to `readWorkspaceText`; `\r`/`\n` not stripped (`ingest-file-path.ts:29`, `helpers.ts:82-83`) | Verify decoded byte length > 0 and fail closed; strip/reject control chars in `file_path` | DEV | Next Sprint |
| `DELTA-07` | Low | Direct-call `checkApproval` fails **open** when `options?.approvalHook` is omitted (`bridge-execute-handler.ts:56`) | Fail closed (`denied`) when `bridgeRequiresApproval(toolName)` is true and hook is absent | DEV | Next Sprint |
| `DELTA-08` | Low | `dropMcpServersProjectId` creates `UNIQUE INDEX idx_mcp_servers_name` without deduplicating legacy same-name rows (`ensure-sa4e-215.ts:63-80`) | Add pre-index duplicate detection / deterministic disambiguation before creating unique index | DEV | Next Sprint |
| `DELTA-09` | Low | `cancelDurableJob` marks paused/orphaned jobs via unawaited fire-and-forget async write (`durable-job-registry.ts:145-150`) | Return `Promise<boolean>`, serialize per-`jobId` mutations, re-check `!isRunning()` before save | DEV | Next Sprint |
| `DELTA-10` | Info | Stale comments (`BackupRepository.ts:2-3`, `migrations.ts:75`); `deleteBackupRoute` lacks target-DB check; `NOT_FOUND` maps to HTTP `403` (`ConsoleError.ts`) | Update comments; check `existing.databaseName === target.database`; add `NOT_FOUND: 404` to `CONSOLE_ERROR_STATUS` | DEV | Next Sprint |
