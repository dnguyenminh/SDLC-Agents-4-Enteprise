# 🔒 Security Assessment Report — SA4E-320

> **Revision Note (2026-12-27):** Appended **Delta Security Review — SA4E-445 (Branch HEAD `6e558084`)** directly below. All prior SA4E-320 / SA4E-445 re-review sections (2026-11-27 and 2026-11-28, original 1,971 lines) are preserved intact below this section as the audit trail.

## Delta Security Review — SA4E-445 (Branch HEAD 6e558084, 2026-12-27)

### Document Metadata

| Field | Value |
|---|---|
| Ticket | SA4E-445 |
| Branch HEAD | `6e558084bcee8960be8c8e0bc3181f4efdf6ba9a` |
| Review Date | 2026-12-27 |
| Reviewer | Security Agent (static code review) |
| Scope Commits | `27855728`, `b8ea631b`, `a523cb0f`, `9ba30037`, `0f2681c3`, `d707ba27`, `c78a31c3`, `33c37690`, `6e558084` |
| Cross-Reference | `documents/SA4E-481/SECURITY-REVIEW.md` (`SEC-11`) |
| Methodology | Direct source verification only (`file:line` anchored); no source code modified |

### Executive Summary

This delta review audits nine recent commits on branch HEAD `6e558084` spanning inline KB ingest, base64 bridge limits, migration backup deletion, `execute_dynamic_tool` in-chat approvals, global `mcp_servers` decoupling, `WORKSPACE↔PROJECT` scope transitions (`SA4E-481`), and durable job cancellation.

No **Critical** vulnerabilities were introduced by these commits. However, **1 High** (cross-referenced from `SA4E-481 SEC-11` and confirmed in live code), **5 Medium**, **4 Low**, and **1 Informational** findings/notes were identified, alongside verified positive security controls (path-traversal protection in `DurableJobStore`, meta-tool recursion block, fail-closed approval hook on chained targets, and RBAC + CSRF/Origin + impersonation guards on `DELETE /backup/:backupId`).

**Delta Risk Rating:** 🟠 **Medium-High** *(No Critical findings; address High/Medium items before release.)*

| Severity | Count |
|---|---:|
| 🔴 Critical | 0 |
| 🟠 High | 1 |
| 🟡 Medium | 5 |
| 🔵 Low | 4 |
| ℹ️ Informational | 1 |

### Findings Summary

| ID | Commit(s) | Severity | OWASP | CWE | Title | Status |
|---|---|---|---|---|---|---|
| **SA4E-481 / SEC-11** *(re-verified)* | `33c37690` | 🟠 High | A02:2021 | CWE-200 / CWE-312 | `promoteEntry` (`WORKSPACE → PROJECT`) has no secret/PII scan or masking gate | **CONFIRMED** |
| **DELTA-01** | `27855728` | 🟡 Medium | A01 / A08 | CWE-20 / CWE-290 | Inline-ingest `file_path` bypasses canonicalization/allowlist — KB metadata spoofing & `deleteStaleIngestFileData` overwrite | **NEW** |
| **DELTA-02** | `b8ea631b` | 🟡 Medium | A04:2021 | CWE-400 / CWE-770 | `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` enables memory amplification / DoS; nested `arguments.content_base64` bypasses `validateParams` cap | **NEW** |
| **DELTA-03** | `a523cb0f` | 🟡 Medium | A09:2021 | CWE-778 | `deleteBackupRoute` deletes DB record **before** `BACKUP_DELETE` audit write (violates audit-first invariant) | **NEW** |
| **DELTA-04** | `d707ba27`, `c78a31c3` | 🟡 Medium | A01:2021 | CWE-284 | Dropping `project_id` makes `mcp_servers` strictly global — supersedes `NEW-10` but widens blast radius for `MCP_ACCESS` / `allowedServers: ['*']` roles | **NEW / SUPERSEDES NEW-10** |
| **DELTA-05** | `33c37690` | 🟡 Medium | A01:2021 | CWE-284 / CWE-639 | `promoteEntry(..., 'PROJECT')` allows omitted `projectId`, leaving `project_id` unchanged/`NULL`; `demoteEntry` skips `user_id`/`ref_name` scoping | **NEW** |
| **DELTA-06** | `27855728` | 🔵 Low | A04 / A09 | CWE-20 / CWE-117 | Degenerate `content_base64` (e.g., `"===="`) decodes to `""` and falls through to `readWorkspaceText`; control chars (`\r`/`\n`) not stripped from `file_path` | **NEW** |
| **DELTA-07** | `9ba30037` | 🔵 Low | A01:2021 | CWE-863 | Direct-call `checkApproval` fails **open** (`auto-approved`) when `options?.approvalHook` is omitted (headless), unlike chained `resolveChainedApproval` | **NEW** |
| **DELTA-08** | `c78a31c3` | 🔵 Low | A05:2021 | CWE-755 | `dropMcpServersProjectId` creates `UNIQUE INDEX idx_mcp_servers_name` without deduplicating legacy same-name rows across projects (boot failure risk) | **NEW** |
| **DELTA-09** | `6e558084` | 🔵 Low | A04:2021 | CWE-362 | `cancelDurableJob` marks paused/orphaned jobs via unawaited fire-and-forget async `store.get`→`save` without lock (race with `resumeDurableJobBackground`) | **NEW** |
| **DELTA-10** | `a523cb0f` | ℹ️ Info | A05:2021 | CWE-1109 | Stale docstrings in `BackupRepository.ts:2-3` ("no delete path exists") and `migrations.ts:75` ("eight mutating routes"); `deleteBackupRoute` lacks target-DB check | **NEW** |

---

### Area-by-Area Verification & Evidence

#### 1. Inline-Content Bypass Server Allowlist (`27855728`)

- **Files verified:**
  - `backend/src/modules/memory/dispatchers/ingest-file-path.ts:27-41`
  - `backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts:66-73,88,116`
  - `backend/src/modules/memory/dispatchers/helpers.ts:47-51,74-99`
- **No arbitrary LFI / No SSRF:**
  - When `hasInlineIngestContent(a)` is `true` (`ingest-file-path.ts:27-31,38`), the path gate skips `resolveBaseDirPath`/`resolveLegacyFilePath` and only checks `filePath.includes('\0')` (`ingest-file-path.ts:39`).
  - For non-markdown/text formats (`helpers.ts:86`) and degenerate markdown/text (`helpers.ts:83`), `resolvePath(filePath, workspace)` (`helpers.ts:47-51`) still enforces `resolveWithinWorkspace` (for relative paths) and `symlinkEscape(workspace, resolved)` (for all paths, including absolute). No SSRF path exists here.
- **Findings:**
  - **DELTA-01 (Medium — CWE-20 / CWE-290):** Because `ingest-file-path.ts:38-41` only rejects NUL bytes and calls `filePath.trim()`, a caller passing inline `content`/`content_base64` can supply an arbitrary `file_path` (e.g., another document's canonical path or `../../etc/passwd`). That unvalidated string is persisted verbatim as `source` (`ingest-file-pipeline.ts:116`) and passed to `deleteStaleIngestFileData(engine, scopeCtx, input.source)` (`ingest-file-pipeline.ts:88`), allowing spoofing of KB metadata/provenance and deletion of unrelated stale entries sharing the same `source`.
  - **DELTA-06 (Low — CWE-20 / CWE-117):** `hasInlineIngestContent` checks `a.content_base64.trim().length > 0` (`ingest-file-path.ts:29`), not decoded byte length. Degenerate base64 such as `"===="` passes the check, decodes to `""` at `helpers.ts:82`, and falls through to `readWorkspaceText(filePath, workspace)` at `helpers.ts:83` — violating the "never reads disk" invariant (still workspace-contained by `resolvePath`, so not arbitrary host LFI). Additionally, `\r`/`\n` control characters in `file_path` are not stripped (potential log-injection hygiene issue if logged raw).
- **Remediation:**
  - Normalize and reject control characters (`[\x00-\x1f\x7f]`) and traversal segments in inline `file_path`, or tag inline-sourced entries with a distinct provenance prefix/flag so `deleteStaleIngestFileData` cannot evict server-read entries.
  - Validate that `Buffer.from(contentBase64, 'base64').length > 0` inside `readFileContent` and fail closed (`{ ok: false, response: 'Error: empty decoded content_base64' }`) instead of falling back to `readWorkspaceText` when inline content was supplied.

#### 2. `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` (`b8ea631b`)

- **File verified:** `extension/src/pi-agent/extensions/tool-definitions.ts:108-126`
- **Finding DELTA-02 (Medium — CWE-400 / CWE-770):**
  - `MAX_BASE64_PARAM_LENGTH` is set to `20 * 1024 * 1024` chars (~15 MB raw decoded) at `tool-definitions.ts:109` and applied in `validateParams` at `tool-definitions.ts:121` solely when `key === "content_base64"`.
  - **Memory amplification risk:** Multiple concurrent calls inflate V8 heap usage across JSON parsing/serialization in the Pi extension, MCP transport serialization, `Buffer.from(contentBase64, 'base64')` decoding (`helpers.ts:82`), and downstream RAG chunking/embedding (3×–5× peak memory per payload).
  - **Nested bypass note:** `validateParams` (`tool-definitions.ts:120-124`) iterates only top-level `Object.entries(params)`. When `execute_dynamic_tool` wraps `content_base64` inside `params.arguments` (an `object`), the cap is not enforced by `validateParams` at all.
- **Remediation:**
  - Add a concurrency semaphore / aggregate in-flight byte budget on the bridge for large `content_base64` payloads (e.g., max 1–2 concurrent uploads or 32 MB total in-flight).
  - Recursively validate nested `params.arguments` strings in `validateParams`, and perform a lightweight base64 alphabet/length check before allocating decode buffers.

#### 3. `BACKUP_DELETE` Audit Action & Stale Backup Record Deletion (`a523cb0f`)

- **Files verified:**
  - `backend/src/server/routes/admin/migrations.ts:75-86`
  - `backend/src/server/routes/admin/migrations-auth.ts:43-84`
  - `backend/src/server/routes/admin/migrations-handlers-backup.ts:187-196`
  - `backend/src/modules/memory/migrations/console/backup/BackupRepository.ts:2-3,42-48`
  - `backend/src/modules/memory/migrations/console/audit/MigrationAudit.ts:2-4,11-15,50-67`
- **Verified positive controls:**
  - `DELETE /api/admin/migrations/backup/:backupId` is mounted with `write` guard (`migrations.ts:79`), enforcing: Bearer auth (`ctx.requireAuth`), `RBAC_MANAGE` permission (`migrations-auth.ts:45-47`), `x-sa4e-admin-action: migrations` header (`migrations-auth.ts:73`), matching `Origin` host (`migrations-auth.ts:57-66`), impersonation refusal (`migrations-auth.ts:79`), 30/min/user rate limit (`migrations.ts:74`), and `Cache-Control: no-store` (`migrations.ts:27-34,94-95`).
  - `BackupRepository.delete` (`BackupRepository.ts:43-48`) uses parameterized SQL (`WHERE backup_id = ?`) and **never deletes any file from disk** → zero path-traversal / arbitrary file-delete risk.
  - `BACKUP_DELETE` is registered in `MIGRATION_ACTIONS` (`MigrationAudit.ts:13`).
- **Findings:**
  - **DELTA-03 (Medium — CWE-778):** `deleteBackupRoute` (`migrations-handlers-backup.ts:190-194`) executes `await svc.backupRepo.delete(backupId)` **before** `await svc.audit.record(auditActorOf(user), 'BACKUP_DELETE', ...)`. This violates the audit-first contract documented in `MigrationAudit.ts:2-4` (*"Write failures surface as AUDIT_FAILED so no change happens unaudited"*). If `audit.record()` throws `AUDIT_FAILED`, the `migration_backups` row is already permanently deleted without an audit record.
  - **DELTA-10 (Info — CWE-1109):** `BackupRepository.ts:2-3` still states *"Insert and read only; no update or delete path exists"* and `migrations.ts:75` still says *"The eight mutating routes"* (there are now 10). `deleteBackupRoute` also does not verify that the deleted `backupId` belongs to the current target database.
- **Remediation:**
  - Verify `existing = await svc.backupRepo.get(backupId)` first, write the `BACKUP_DELETE` audit record (throwing `AUDIT_FAILED` before mutation if persistence fails), and only then execute `svc.backupRepo.delete(backupId)`.
  - Optionally check `existing.databaseName === target.database` and validate `backupId` format. Update stale comments in `BackupRepository.ts:2-3` and `migrations.ts:75`.

#### 4. `execute_dynamic_tool` In-Chat Approval Flow & Meta-Tool Rejection (`9ba30037`, `0f2681c3`)

- **Files verified:**
  - `extension/src/pi-agent/extensions/bridge-target-policy.ts:25-90`
  - `extension/src/pi-agent/extensions/bridge-execute-handler.ts:43-58,116-162`
  - `extension/src/pi-workflow/session-host/bridge-tool-approval.ts:20-72`
- **Verified positive controls:**
  - **Meta-tool rejection (`0f2681c3`):** `isMalformedToolTarget` (`bridge-target-policy.ts:47-51`) enforces `/^[A-Za-z][A-Za-z0-9_]*$/`, rejects `__` transport prefixes, and rejects `isDiscoveryTool(name)` (`find_tools` / `execute_dynamic_tool`), preventing recursive chaining.
  - **Fail-closed chained flow:** `resolveChainedApproval` (`bridge-target-policy.ts:81-90`) returns `'unavailable'` when `approvalHook` is absent; `bridge-execute-handler.ts:151-159` denies on both `'denied'` and `'unavailable'`.
  - **Fail-closed hook:** `createBridgeToolApprovalHook` (`bridge-tool-approval.ts:57-72`) catches exceptions and returns `false`, treats `scope === 'deny'` as `false`, and caps argument preview values to `120` chars (`MAX_VALUE_PREVIEW = 120` at line 20).
- **Finding DELTA-07 (Low — CWE-863):**
  - On the **direct** (non-chained) path, `checkApproval` (`bridge-execute-handler.ts:53-59`) returns `{ approved: true, decision: "auto-approved" }` when `!options?.approvalHook` (line 56). This is fail-**open** in headless/test hosts for direct mutating calls (`mem_ingest`, `mem_ingest_file`, `mem_ingest_files`), inconsistent with the fail-closed chained policy.
- **Remediation:**
  - Change line 56 of `bridge-execute-handler.ts` to fail closed (`return { approved: false, decision: "denied" }`) when `bridgeRequiresApproval(toolName)` is true and `options?.approvalHook` is absent (updating headless test fixtures that intentionally invoke mutating tools).

#### 5. `mcp_servers` Decoupling & Drop `project_id` (`d707ba27`, `c78a31c3`)

- **Files verified:**
  - `backend/src/database/schema-registry/ensure-sa4e-215.ts:62-80`
  - `backend/src/server/routes/admin/mcp-crud-create.ts:45-146`
  - `backend/src/server/routes/admin/mcp-crud-delete.ts:27-46`
  - `backend/src/server/routes/mcp/mcp-servers-list.ts:23-58`
- **Relation to prior findings (`HIGH-01`, `NEW-10`):**
  - `HIGH-01` (unauthenticated local write to `/api/mcp-servers/*`) is **orthogonal** to `mcp_servers.project_id` — it tracks auth middleware on `/api/mcp-servers/*`, not database tenant columns.
  - `NEW-10` (unscoped `mcp_servers` read/write/delete when `projectId` was omitted) is **superseded by design**: `project_id` has been removed from the table schema, repository, and routes so MCP servers are strictly global.
- **Findings:**
  - **DELTA-04 (Medium — CWE-284, Supersedes `NEW-10`):** With `project_id` dropped, every server in `mcp_servers` is globally visible/manageable to any principal holding `MCP_ACCESS` (or admin `allowAdd`/`allowRemove`) unless explicitly restricted by `allowedServers`. Roles configured with `allowedServers: ['*']` now have instance-wide reach across all MCP servers and their configurations.
  - **DELTA-08 (Low — CWE-755):** `dropMcpServersProjectId` (`ensure-sa4e-215.ts:63-80`) runs `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_servers_name ON mcp_servers (name)` without pre-checking/deduplicating legacy databases where two different projects previously registered the same `name`. Upgrade boot will throw and fail startup on such databases.
- **Remediation:**
  - Ensure operators audit `allowedServers` grants across roles (avoid `'*'` for non-admin roles) and document the global-only MCP server model.
  - Add a pre-index duplicate check/warning (or deterministic disambiguation) in `dropMcpServersProjectId` before creating `idx_mcp_servers_name`.

#### 6. `SA4E-481` Cross-Reference (`33c37690`)

- **Files verified:**
  - `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:21-75`
  - `documents/SA4E-481/SECURITY-REVIEW.md`
- **Findings:**
  - **SA4E-481 / SEC-11 (High — CWE-200 / CWE-312, CONFIRMED in live code):** `promoteEntry` (`MemoryEngineScopeTools.ts:21-52`) promotes `WORKSPACE → PROJECT` (lines 26, 35-44) with **no secret/PII scan or masking gate** before updating `scope = 'PROJECT'`. Transient API keys/tokens/PII in feature-branch `WORKSPACE` entries would be exposed to all project members upon promotion.
  - **DELTA-05 (Medium — CWE-284 / CWE-639):** At `MemoryEngineScopeTools.ts:35-44`, if `promoteEntry(entryId, 'PROJECT')` is called without `projectId`, it falls through to the `else` branch (line 41) and sets `scope = 'PROJECT'` while leaving `project_id` as `NULL` (or its prior value). Similarly, `demoteEntry` (`MemoryEngineScopeTools.ts:54-75`) transitions `PROJECT → WORKSPACE | USER` without verifying/setting `user_id` or `ref_name`, and neither method enforces caller authorization internally (relying strictly on callers).
- **Remediation:**
  - Enforce the secret/PII scan & masking gate required by `SA4E-481 SEC-11` before `promoteEntry` updates `scope` to `'PROJECT'`.
  - Reject `promoteEntry(entryId, 'PROJECT', projectId)` when `projectId` is missing/empty (return `false` or throw validation error), and require explicit target ownership context on `demoteEntry` to `USER`.

#### 7. `durable-job-registry.ts` Cancel Paused/Orphaned (`6e558084`)

- **Files verified:**
  - `extension/src/pi-workflow/jobs/durable-job-registry.ts:141-150`
  - `extension/src/pi-workflow/jobs/durable-job-store.ts:16-34,89-112`
- **Verified positive control:**
  - `DurableJobStore.fileFor(jobId)` (`durable-job-store.ts:29-34`) validates `jobId` against `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` (`JOB_ID_PATTERN`, line 17) before calling `path.join(this.jobsDir(), ...)`. Path separators (`/`, `\`), leading `.`, and `..` traversal segments are strictly rejected. All writes use same-directory temp files + atomic `rename` (`durable-job-store.ts:89-112`).
- **Finding DELTA-09 (Low — CWE-362):**
  - `cancelDurableJob` (`durable-job-registry.ts:145-149`) performs `void rt.store.get(jobId).then(async (rec) => { ... await rt.store.save(rec); })` as an unawaited fire-and-forget chain with no per-job lock against `resumeDurableJobBackground` or concurrent checkpoints. A concurrent `resume` could overwrite `status = 'cancelled'` with `'running'`, and persistence errors are only logged via `debugError`.
- **Remediation:**
  - Return a `Promise<boolean>` from `cancelDurableJob` (or serialize per-`jobId` mutations inside `WorkspaceRuntime`) and re-check `!rt.runner.isRunning(jobId)` right before calling `rt.store.save(rec)`.

### Delta Remediation Priority

| Priority | Finding | Effort | Impact |
|---|---|---|---|
| 1 | **SA4E-481 / SEC-11** — secret/PII gate on `WORKSPACE → PROJECT` promotion | Medium | Prevents leaking branch-local secrets to all project members |
| 2 | **DELTA-03** — move `BACKUP_DELETE` audit write **before** `backupRepo.delete` | Low | Restores strict audit-first guarantee on destructive admin action |
| 3 | **DELTA-05** — require non-empty `projectId` on `promoteEntry(..., 'PROJECT')` | Low | Prevents orphaned `scope='PROJECT'` rows with `project_id IS NULL` |
| 4 | **DELTA-01** — sanitize/validate inline `file_path` & isolate `deleteStaleIngestFileData` | Low | Blocks KB provenance spoofing & unintended stale-entry eviction |
| 5 | **DELTA-02** — concurrency/budget cap + recursive `validateParams` for `content_base64` | Medium | Mitigates memory amplification / DoS on extension & backend |
| 6 | **DELTA-04** — audit `allowedServers` role grants (avoid `'*'` for non-admins) | Low | Limits blast radius of globalized `mcp_servers` |
| 7 | **DELTA-06 / 07 / 08 / 09 / 10** — degenerate b64 fail-closed, direct `checkApproval` fail-closed, legacy index dedupe check, job cancel serialization, stale comments | Low | Hardening & reliability |

---

## Prior Baseline (Preserved Intact)

## Re-review 2026-11-27

> **Kết luận:** lần rà soát này kiểm chứng lại **toàn bộ** claim của bản report cũ bằng source hiện tại; KB/memory không được dùng làm nguồn finding. Cụm **5/5 finding FastAPI** mà RUN-LOG #96 (SA4E-445) nhắc tới — **S-1, S-2, S-3, S-4, S-5** — **không đứng vững**: 5/5 đều **REFUTED** (file/symbol được cite không tồn tại, hoặc behavior đã thay đổi). 5 claim ID còn lại của bản cũ (**#1, #2, #4, S-6, S-7**) cũng được re-anchor: **#1 và #4 là cùng một issue** (gộp thành **MED-02**), **#2 → INFO-01**, **S-6 → MED-01** (CONFIRMED, re-anchored), **S-7 → LOW-01** (CORRECTED). Tổng cộng bản cũ có **10 claim ID / 9 issue độc lập**; không claim nào được giữ nguyên mà không re-anchor.

### Trạng thái cuối của từng finding cũ

| Nhóm | Finding cũ | Trạng thái cuối | Xử lý |
|---|---|---|---|
| FastAPI (5/5 không đứng vững) | S-1 — auth-disabled path bypasses authorization | **REFUTED** | Không có `auth_disabled`; middleware hiện tại gọi `call_next(request)` tại `api/middlewares.py:45-56`, không trả `200` giả. |
| FastAPI | S-2 — unsalted SHA-256 password hashing | **REFUTED** | Password dùng PBKDF2-HMAC-SHA256 + random salt, 200.000 iterations tại `utils/simple_auth.py:16,61-89`. |
| FastAPI | S-3 — any non-empty credential succeeds when auth disabled | **REFUTED** | `verify_credentials` luôn kiểm tra username + PBKDF2 hash tại `utils/simple_auth.py:165-177`; không có nhánh “auth disabled trả true”. |
| FastAPI | S-4 — `auth_disabled` defaults to True | **REFUTED** | `backend/servers/fastapi/utils/config_loader.py` không tồn tại; `DISABLE_AUTH` mặc định **fail-closed** tại `utils/get_env.py:41-46`. |
| FastAPI | S-5 — config loader merges arbitrary local JSON files | **REFUTED** | `config_loader.py` không tồn tại; loader hiện tại chỉ đọc đúng một `USER_CONFIG_PATH` tại `utils/simple_auth.py:30-38` và `utils/user_config_store.py:179-195`. |
| MCP/Node | #1 — MCP child inherits parent environment | **CORRECTED** | Claim có thật nhưng file/line sai → re-anchor `backend/src/modules/orchestration/health/TransportFactory.ts:18-24` → **MED-02**. |
| MCP/Node | #4 — MCP child inherits parent environment | **CORRECTED** | Trùng Finding #1 về issue → gộp vào **MED-02**. |
| MCP/Node | #2 — `handleFatalCrash` keeps process alive | **CORRECTED** | Không có symbol `handleFatalCrash`; claim tương đương xác nhận tại `backend/src/index.ts:149-162` → **INFO-01**. |
| FastAPI | S-6 — CORS wildcard + credentials | **CONFIRMED (re-anchored)** | Vẫn tồn tại tại `backend/servers/fastapi/api/main.py:79-87`; impact diễn đạt lại có điều kiện → **MED-01**. |
| FastAPI | S-7 — `SameSite=lax` permits CSRF | **CORRECTED** | `samesite="lax"` còn tại `utils/simple_auth.py:325-343`, nhưng claim “cross-site auto-submit form” sai → **LOW-01**. |

**Khối trùng lặp đã xoá:** bản cũ (137 dòng tại thời điểm re-review; RUN-LOG #96 ghi 113 dòng — con số chụp trạng thái file lúc 05:20, trước các lần append về sau) lặp **S-4** (2 lần), **S-5** (2 lần) và lặp nguyên khối **S-1**. Bản sửa chỉ giữ một mục duy nhất cho mỗi finding, kèm một finding mới đã verify.

### Điều chỉnh severity sau khi kiểm chứng reachability

> Bản nháp đầu tiên của lần re-review chấm finding mới là **Critical 9.8 (AV:N)**. Sau khi đọc `backend/src/server/HttpServer.ts:47-51`, listener bind **`127.0.0.1`** (loopback) — không phải interface routable — và backend **không** cài CORS middleware (grep `hono/cors` trong `backend/src` = 0 match), nên browser ở máy khác không thể gọi cross-origin. Kết quả:
>
> - **HIGH-01** (mới): **8.8 — AV:L/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H** — bị giới hạn ở attacker chạy được process trên cùng host (hoặc user khác trên cùng máy).
> - **MED-02** (môi trường con): **6.2 — AV:L/AC:L/PR:N/S:U/C:H/I:N/A:N** — Medium khi đứng độc lập; chính kênh disclosure này nâng confidentiality impact của chuỗi HIGH-01.
> - **Điều kiện leo thang:** nếu deployment đổi `hostname` khỏi loopback, HIGH-01 tự động lên **Critical 9.8** — phải ghi thành acceptance criterion.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC Agents 4 Enterprise |
| Audit ID | SA4E-320 |
| Original date | 2026-11-26 |
| Re-review date | 2026-11-27 |
| Scope | Source hiện tại: `backend/src/`, `backend/servers/fastapi/`; toàn bộ claim của bản report cũ + rủi ro mới đã verify |
| Assessor | security-agent |
| Version | 2.0 |

## Executive Summary

Bản report 2026-11-26 có lỗi chất lượng nghiêm trọng: citation trỏ tới file/symbol không tồn tại, claim đã stale, và ba khối nội dung bị lặp. Sau khi đọc trực tiếp source hiện tại, **9 issue độc lập** (từ **10 claim ID**) được phân loại: **5 REFUTED** (toàn bộ cụm FastAPI S-1…S-5), **3 CORRECTED** (child-process env inheritance #1/#4; crash guard #2; SameSite=Lax S-7), **1 CONFIRMED** sau re-anchor (permissive CORS S-6).

Một finding mới được bổ sung: **HIGH-01 — unauthenticated local write to `/api/mcp-servers` allows arbitrary stdio command registration**, kết hợp với việc child nhận toàn bộ `process.env`, tạo thành chuỗi **unauthenticated process execution + secret disclosure** trên host của backend.

**Overall Risk Rating: High**

| Severity | Count |
|---|---:|
| 🔴 Critical | 0 |
| 🟠 High | 1 |
| 🟡 Medium | 2 |
| 🔵 Low | 1 |
| ℹ️ Informational | 1 |

## Methodology and Evidence Rules

- Static source review trực tiếp trên workspace hiện tại; **không** dùng KB/memory làm nguồn finding.
- Mỗi finding phải có `file:line` tồn tại và trích nguyên văn source line.
- `CONFIRMED`: claim và evidence còn đúng sau khi re-anchor.
- `CORRECTED`: issue có cơ sở nhưng citation, title, severity hoặc impact sai và đã được sửa.
- `REFUTED`: claim sai hoặc không còn tồn tại; không còn được tính là vulnerability.
- `STALE`: không còn khả năng kiểm chứng trên source hiện tại; không dùng làm bằng chứng kết luận (không claim nào ở trạng thái này sau re-review).
- Không chạy exploit, không thay đổi source/test. Đây là static assessment, **không phải** dynamic penetration test.

## Findings Summary

| ID | Title | Severity | OWASP | CWE | Status |
|---|---|---|---|---|---|
| HIGH-01 | Unauthenticated local MCP config write permits arbitrary stdio command execution and secret disclosure | High (8.8) | A01/A08/A10 | CWE-306, CWE-200 | **CONFIRMED — NEW** |
| MED-01 | CORS allows any origin together with credentials | Medium (6.5) | A05 | CWE-942 | **CONFIRMED — re-anchored** |
| MED-02 | Child MCP processes inherit the complete parent environment | Medium (6.2) | A02/A05 | CWE-200, CWE-526 | **CORRECTED** |
| LOW-01 | Session cookie uses `SameSite=Lax` without explicit CSRF token defense | Low (3.8) | A01 | CWE-352 | **CORRECTED** |
| INFO-01 | Global crash guard intentionally keeps the Node process alive after uncaught exceptions | Informational (0.0) | A09 | CWE-248 | **CORRECTED** |

## Detailed Findings

### HIGH-01 — Unauthenticated local MCP config write permits arbitrary stdio command execution and secret disclosure

| Attribute | Value |
|---|---|
| **Severity** | High |
| **OWASP Category** | A01:2021 Broken Access Control; A08:2021 Software and Data Integrity Failures; A10:2021 SSRF |
| **CWE** | CWE-306: Missing Authentication for Critical Function; CWE-200: Exposure of Sensitive Information |
| **CVSS Score** | 8.8 (AV:L/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H) |
| **Status** | **CONFIRMED — NEW** |
| **Locations** | `backend/src/modules/orchestration/McpConfigRoutes.ts:19-130`; `backend/src/server/HttpRouteRegistrar.ts:76-112,127`; `backend/src/server/mcp-endpoint.ts:41-48`; `backend/src/modules/orchestration/McpConfigService.ts:69-84,134-147`; `backend/src/modules/orchestration/health/TransportFactory.ts:18-24`; `backend/src/server/HttpServer.ts:47-51` |

**Description:**

Route group `/api/mcp-servers` exposes list/read/create/update/delete/reconnect operations. Create/update immediately call `clientManager.connectServer(...)`; for a config containing `command`, the transport creates `StdioClientTransport`, which launches that command with the backend user's privileges. The route group has no `jwtAuthStrict`, `apiKeyAuth` or any other authorization guard: the global middleware stack protects `/api/admin/*`, `/api/index/*`, `/api/tags/*`, `/mcp/*`, `/api/v1/*` and `/api/engine/*` (`HttpRouteRegistrar.ts:85-111`), nhưng không match `/api/mcp-servers/*`.

HTTP server bind `127.0.0.1` (`HttpServer.ts:47-51`), nên exposure mặc định là **local-only**; backend cũng không cài CORS middleware (grep `hono/cors` trong `backend/src` = 0 match), nên không có biến thể tấn công bằng browser cross-origin. Bất kỳ process nào chạy trên cùng host (user khác trên máy, script `postinstall` độc hại, CI job, agent khác) đều có thể ghi cấu hình MCP server mà **không cần credential nào**.

`McpConfigService.validateConfig` chỉ yêu cầu “url or command”, và `cleanConfig` giữ nguyên `command`, `args`, `env` — không có command allowlist. Child được spawn với **toàn bộ parent environment** (xem MED-02), nên secrets như `KB_TOKEN_SECRET` (`backend/src/admin/db/jwt.ts:60-65`) và `DATABASE_URL` (`backend/src/config/index.ts:142`) bị giao cho process của attacker. Cấu hình được persist atomic vào `.code-intel/orchestration.json` (`McpConfigService.ts:125-132`) và `McpClientManager.initializeAll()` reconnect mọi server đã lưu khi khởi động (`McpClientManager.ts:45-56`) — malicious child sống sót qua các lần restart backend.

**Evidence — route không có guard, command tùy ý được chấp nhận:**

```typescript
// backend/src/modules/orchestration/McpConfigRoutes.ts:44-64
app.post('/api/mcp-servers', async (c) => {
  const body = await c.req.json();
  const { name, ...config } = body;
  if (!name) return c.json({ error: 'name is required' }, 400);

  try {
    configService.addServer(name, config);
  } catch (e) {
    if (e instanceof ConfigError) {
      return c.json({ error: e.message, details: e.validationErrors }, e.statusCode as ContentfulStatusCode);
    }
    throw e;
  }

  let status = 'disconnected';
  let tools = 0;
  if (!config.disabled) {
    try {
      await clientManager.connectServer(name, config);
      status = 'connected';
      tools = clientManager.getServerToolCount(name);
```

```typescript
// backend/src/modules/orchestration/McpConfigService.ts:134-147 — không có command allowlist
private validateConfig(config: ServerConfig): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!config.url && !config.command) {
    errors.push({ field: 'url/command', message: 'Either url or command is required' });
  }
  // type is optional — inferred: command present = stdio, url present = httpStream
  return errors;
}

private cleanConfig(config: ServerConfig): ServerConfig {
  const rest = { ...config };
  delete rest.name;
  return rest;
}
```

```typescript
// backend/src/server/HttpRouteRegistrar.ts:85-89,127 (excerpt; không có guard /api/mcp-servers)
app.use('/api/admin/*', rateLimiter);
app.use('/api/admin/auth/login', rateLimiter);
app.use('/api/index/*', jwtAuth);
app.use('/api/tags/*', apiKeyAuth);
app.use('/mcp/*', apiKeyAuth);
// ...
registerMcpConfigRoutes(app, options);   // line 127 — mounted ngoài mọi auth group
```

```typescript
// backend/src/modules/orchestration/health/TransportFactory.ts:18-24
if (config.command) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  Object.assign(env, config.env ?? {});
  return new StdioClientTransport({ command: config.command, args: config.args ?? [], env });
}
```

```typescript
// backend/src/server/HttpServer.ts:47-51 — bind loopback (lý do severity là High, không phải Critical)
this.server = serve({
  fetch: this.app.fetch,
  port: this.port,
  hostname: '127.0.0.1',
```

**Impact:**

- Unauthenticated (local) modification of the MCP server configuration.
- Arbitrary stdio command execution with the privileges of the backend process.
- Disclosure of the complete parent environment to the spawned child (secrets, DB URL, provider keys).
- Persistence: entry độc hại được ghi vào `.code-intel/orchestration.json` và reconnect mỗi lần backend khởi động (`McpClientManager.initializeAll()`), cộng thêm auto-reconnect qua health monitor.

**Remediation:**

Apply strict authentication và một permission check quản lý MCP cho **toàn bộ** route group trước khi handler chạy. Không được dựa vào middleware API-key gắn riêng cho `/mcp/*` vì nó không match `/api/mcp-servers/*`. Đồng thời phải giới hạn các executable được phép và không truyền toàn bộ environment cho child.

```typescript
// backend/src/server/HttpRouteRegistrar.ts — inside registerMiddleware (trước mountCoreRoutes)
import { requireSa4eUser } from './routes/sa4e-215/guard.js';

app.use('/api/mcp-servers/*', jwtAuthStrict);
app.use('/api/mcp-servers/*', async (c, next) => {
  const user = await requireSa4eUser(c);
  if (user instanceof Response) return user;
  return next();
});
```

```typescript
// backend/src/modules/orchestration/McpConfigService.ts — allowlist executable
const ALLOWED_COMMANDS = new Set(['npx', 'uvx', 'node', 'python']);

private validateConfig(config: ServerConfig): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!config.url && !config.command) {
    errors.push({ field: 'url/command', message: 'Either url or command is required' });
  }
  if (config.command && !ALLOWED_COMMANDS.has(config.command)) {
    errors.push({ field: 'command', message: 'Command is not in the allowed list' });
  }
  return errors;
}
```

```typescript
// backend/src/modules/orchestration/health/TransportFactory.ts — chỉ truyền env cần thiết
const SAFE_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'LANG',
]);

function buildChildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && SAFE_ENV_KEYS.has(key.toUpperCase())) env[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (/^[A-Z_][A-Z0-9_]*$/i.test(key)) env[key] = value;
  }
  return env;
}

// Use buildChildEnv(config.env ?? {}) instead of copying all process.env.
```

**References:**
- CWE-306: https://cwe.mitre.org/data/definitions/306.html
- CWE-200: https://cwe.mitre.org/data/definitions/200.html
- OWASP A01:2021: https://owasp.org/Top10/A01_2021-Broken_Access_Control/

---

### MED-01 — CORS allows any origin together with credentials

| Attribute | Value |
|---|---|
| **Severity** | Medium |
| **OWASP Category** | A05:2021 Security Misconfiguration |
| **CWE** | CWE-942: Permissive Cross-domain Policy with Untrusted Domains |
| **CVSS Score** | 6.5 (requires a browser victim and a reachable backend; scope/impact depend on deployment and browser cookie policy) |
| **Status** | **CONFIRMED (re-anchored)** |
| **Location** | `backend/servers/fastapi/api/main.py:79-87` |

**Description:**

FastAPI application kết hợp `allow_origins=["*"]` với `allow_credentials=True` và cho phép mọi method/header. Đây là cấu hình quá rộng cho một API có authentication. Claim mạnh hơn của bản cũ — browser “gửi session cookie tới ANY origin” và attacker “đọc được authenticated session cookie” — **không được chứng minh bằng source của repository**, nên không được khẳng định ở đây; browser behavior còn phụ thuộc `SameSite`, secure-context, proxy và deployment configuration.

**Evidence:**

```python
# backend/servers/fastapi/api/main.py:79-87
# Middlewares
origins = ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

**Impact:**

Một origin độc hại có thể gửi cross-origin request mà deployment coi là credentialed và đọc response **nếu** browser/runtime chấp nhận policy khoan dung này. Khả năng khai thác phụ thuộc browser cookie semantics và việc FastAPI service có được expose cross-origin hay không. Dù sao, cấu hình này đã xoá một lớp defense-in-depth quan trọng.

**Remediation:**

Dùng allowlist origin tin cậy lấy từ deployment configuration, và không dùng wildcard methods/headers nếu không cần.

```python
# backend/servers/fastapi/api/main.py
import os

def _allowed_origins() -> list[str]:
    raw = os.getenv("FASTAPI_ALLOWED_ORIGINS", "")
    origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    if not origins:
        raise RuntimeError("FASTAPI_ALLOWED_ORIGINS must list at least one trusted origin")
    return origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Provider-Api-Key"],
)
```

**References:**
- CWE-942: https://cwe.mitre.org/data/definitions/942.html
- MDN CORS: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS

---

### MED-02 — Child MCP processes inherit the complete parent environment

| Attribute | Value |
|---|---|
| **Severity** | Medium |
| **OWASP Category** | A02:2021 Cryptographic Failures; A05:2021 Security Misconfiguration |
| **CWE** | CWE-200: Exposure of Sensitive Information to an Unauthorized Actor; CWE-526: Cleartext Storage of Sensitive Information in an Environment Variable |
| **CVSS Score** | 6.2 (AV:L/AC:L/PR:N/S:U/C:H/I:N/A:N — đứng độc lập; trong chuỗi HIGH-01 đóng vai trò kênh disclosure) |
| **Status** | **CORRECTED** |
| **Location** | `backend/src/modules/orchestration/health/TransportFactory.ts:18-24` |

**Description:**

Finding cũ #1 và #4 nói đúng rằng stdio child nhận toàn bộ `process.env`, nhưng cite sai `backend/src/index.ts:139-147`; source hiện tại không có `createTransport`, `childEnv` hay `beforeExit` tại vị trí đó. Evidence thật nằm ở `TransportFactory.ts`.

Cần nói rõ điểm này: issue **không yêu cầu attacker** — bất kỳ MCP stdio server nào được cấu hình (kể cả third-party package hợp lệ) đều nhận toàn bộ environment của backend, nên secret của operator bị giao cho code bên thứ ba. Khi kết hợp với HIGH-01 (ghi config không cần auth), chính đường code này trở thành công cụ exfiltrate secret do attacker kiểm soát.

**Evidence:**

```typescript
// backend/src/modules/orchestration/health/TransportFactory.ts:18-24
if (config.command) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  Object.assign(env, config.env ?? {});
  return new StdioClientTransport({ command: config.command, args: config.args ?? [], env });
}
```

**Impact:**

Mọi stdio child đều nhận toàn bộ secret và credential của backend — bao gồm provider API keys, database connection string và signing secrets (ví dụ `KB_TOKEN_SECRET` đọc tại `backend/src/admin/db/jwt.ts:60-65`). Một child độc hại hoặc bị compromise có thể exfiltrate chúng. Trong chuỗi HIGH-01, attacker chủ động spawn child để đọc secret.

**Remediation:**

Dùng explicit allowlist các biến không nhạy cảm, cộng đúng các biến per-server do admin cấu hình tường minh. Không bao giờ spread toàn bộ parent environment. Bản implementation mẫu nằm trong HIGH-01.

**References:**
- CWE-200: https://cwe.mitre.org/data/definitions/200.html
- OWASP A02:2021: https://owasp.org/Top10/A02_2021-Cryptographic_Failures/

---

### LOW-01 — Session cookie uses `SameSite=Lax` without explicit CSRF token defense

| Attribute | Value |
|---|---|
| **Severity** | Low |
| **OWASP Category** | A01:2021 Broken Access Control |
| **CWE** | CWE-352: Cross-Site Request Forgery (CSRF) |
| **CVSS Score** | 3.8 (requires a browser victim and a state-changing GET hoặc đường khác vượt qua SameSite semantics) |
| **Status** | **CORRECTED** |
| **Location** | `backend/servers/fastapi/utils/simple_auth.py:325-343` |

**Description:**

Session cookie vẫn dùng `SameSite=Lax`. Claim cũ rằng “cross-site auto-submit form có thể mang cookie này” là **không chính xác** với browser hiện đại: SameSite=Lax chặn cross-site subresource/form POST có credentials, và chủ yếu chỉ gửi cookie cho top-level safe navigation. Rủi ro còn lại là một state-changing action được implement bằng GET, hoặc một đường same-site khác thoả điều kiện cookie của browser, sẽ CSRF-able nếu không có CSRF token.

**Evidence:**

```python
# backend/servers/fastapi/utils/simple_auth.py:325-343
def set_session_cookie(response: Response, token: str, request: Request) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=_is_secure_request(request),
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response, request: Request) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        httponly=True,
        secure=_is_secure_request(request),
        samesite="lax",
        path="/",
    )
```

**Impact:**

Nếu một thao tác state-changing được gọi bằng GET top-level navigation, attacker-controlled link có thể kích hoạt nó bằng session của victim. Source review hiện tại **không** xác định được route GET state-changing nào trong các FastAPI router được cite; vì vậy severity là Low và đây là hardening gap, không phải exploit CSRF đã được chứng minh.

**Remediation:**

Ưu tiên `SameSite=Strict` nếu không cần top-level cross-site navigation tới authenticated API. Với API buộc phải cross-site, yêu cầu anti-CSRF token (hoặc Origin/Referer allowlist) trên mọi method state-changing.

```python
# backend/servers/fastapi/utils/simple_auth.py
response.set_cookie(
    key=SESSION_COOKIE_NAME,
    value=token,
    max_age=SESSION_TTL_SECONDS,
    httponly=True,
    secure=_is_secure_request(request),
    samesite="strict",
    path="/",
)
```

**References:**
- CWE-352: https://cwe.mitre.org/data/definitions/352.html
- MDN SameSite: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie#samesitesamesite-value

---

### INFO-01 — Global crash guard intentionally keeps the Node process alive after uncaught exceptions

| Attribute | Value |
|---|---|
| **Severity** | Informational |
| **OWASP Category** | A09:2021 Security Logging and Monitoring Failures |
| **CWE** | CWE-248: Uncaught Exception |
| **CVSS Score** | 0.0 |
| **Status** | **CORRECTED** |
| **Location** | `backend/src/index.ts:149-162` |

**Description:**

Finding cũ cite một symbol không tồn tại (`handleFatalCrash` tại `index.ts:118-122`). Source hiện tại không có symbol đó, nhưng có crash guard **cố ý** giữ process sống sau unhandled rejection / uncaught exception. Đây là quyết định reliability được ghi rõ trong comment, không phải thiếu sót ngẫu nhiên. Không chứng minh được vulnerability từ xa; giữ lại như operational risk / defense-in-depth note.

**Evidence:**

```typescript
// backend/src/index.ts:149-162
// Global crash guards: a single rejected/uncaught error on an async path (e.g.
// Pega ingest) must NOT silently kill the process. Without these, Node tears the
// process down and EVERY in-flight HTTP socket fails at once as
// `UND_ERR_SOCKET "other side closed"` on the client — the exact Pega-ingest symptom.
// We log with full context so the real throw site is attributable instead of invisible.
process.on('unhandledRejection', (reason: unknown) => {
  const err = reason instanceof Error ? { message: reason.message, stack: err.stack } : { reason };
  logger.error(err, '[fatal] Unhandled promise rejection — process kept alive for diagnosis');
});
process.on('uncaughtException', (err: Error) => {
  logger.error({ message: err.message, stack: err.stack }, '[fatal] Uncaught exception — process kept alive for diagnosis');
  // Intentionally NOT exiting: an isolated ingest-path throw should not drop all
  // concurrent connections. Fatal startup errors are still caught by main().catch.
});
```

**Impact:**

Một uncaught exception có thể để lại process state bị partially corrupted trong khi service vẫn phục vụ request. Impact chủ yếu là availability và diagnostic ambiguity, không phải auth bypass đã được verify.

**Remediation:**

Giữ hành vi startup-fatal hiện tại, nhưng thêm bounded recovery: restart process sau nhiều uncaught exception liên tiếp, theo dõi consecutive-error counter, và đảm bảo supervisor restart worker unhealthy. Không phân loại thành high-severity issue khi chưa có bằng chứng state corruption hay exploit path cụ thể.

```typescript
let consecutiveFatalErrors = 0;

process.on('uncaughtException', (err: Error) => {
  consecutiveFatalErrors += 1;
  logger.error({ err, consecutiveFatalErrors }, '[fatal] Uncaught exception');
  if (consecutiveFatalErrors >= 3) {
    logger.fatal('Repeated uncaught exceptions; terminating for supervisor restart');
    process.exit(1);
  }
});
```

**References:**
- CWE-248: https://cwe.mitre.org/data/definitions/248.html

---

## Refuted and Superseded Findings (Audit Trail)

Các claim dưới đây **không còn được tính là vulnerability**. Chúng được giữ lại để bảo toàn lịch sử kiểm chứng: mỗi mục nêu rõ claim cũ, source thật hiện tại và kết luận. Bản sửa chỉ giữ **một** mục cho mỗi finding — không lặp.

| Claim cũ | Claim gốc | Source thật hiện tại | Kết luận |
|---|---|---|---|
| S-1 | Auth-disabled path bypasses authorization entirely | `backend/servers/fastapi/api/middlewares.py:45-56` | **REFUTED** — không có nhánh trả `200 {"detail":"auth disabled"}`; khi `DISABLE_AUTH` bật, middleware gọi `call_next(request)` và **không** chặn request. |
| S-2 | `verify_credentials` dùng SHA-256 không salt | `backend/servers/fastapi/utils/simple_auth.py:16,61-89` | **REFUTED** — dùng PBKDF2-HMAC-SHA256 với salt ngẫu nhiên 16 byte, 200.000 iterations, verify bằng `hmac.compare_digest`. |
| S-3 | `verify_credentials` trả True cho mọi chuỗi non-empty khi auth disabled | `backend/servers/fastapi/utils/simple_auth.py:165-177` | **REFUTED** — luôn so sánh username (`hmac.compare_digest`) rồi verify PBKDF2 hash; không có nhánh “auth disabled”. |
| S-4 | `auth_disabled` defaults to True (dev mode) | `backend/servers/fastapi/utils/get_env.py:4-7,41-46` | **REFUTED** — file `utils/config_loader.py` không tồn tại; `DISABLE_AUTH` chỉ bật khi env var truthy → fail-closed. |
| S-5 | `config_loader` merge mọi JSON file cục bộ | `backend/servers/fastapi/utils/simple_auth.py:30-38`; `utils/user_config_store.py:59-70,179-195` | **REFUTED** — `config_loader.py` không tồn tại; loader chỉ đọc đúng một path từ `USER_CONFIG_PATH`, JSON phải là object (`dict`), file hỏng trả `{}`. |
| #1, #4 | MCP child kế thừa toàn bộ parent env | `backend/src/modules/orchestration/health/TransportFactory.ts:18-24` | **SUPERSEDED → MED-02** (claim giữ, citation sai). |
| #2 | `handleFatalCrash` giữ process sống | `backend/src/index.ts:149-162` | **SUPERSEDED → INFO-01** (symbol không tồn tại; hành vi tương đương có thật). |
| S-6 | CORS wildcard + credentials | `backend/servers/fastapi/api/main.py:79-87` | **SUPERSEDED → MED-01** (CONFIRMED, re-anchored). |
| S-7 | `SameSite=lax` cho phép CSRF | `backend/servers/fastapi/utils/simple_auth.py:325-343` | **SUPERSEDED → LOW-01** (CORRECTED). |

### Bằng chứng đối chứng cho nhóm FastAPI (S-1…S-5)

```python
# backend/servers/fastapi/api/middlewares.py:45-56 — không có "auth disabled" short-circuit
async def dispatch(self, request: Request, call_next):
    if is_disable_auth_enabled():
        return await call_next(request)

    path = request.url.path

    if (
        request.method == "OPTIONS"
        or not self._requires_auth(path)
        or self._is_exempt(path)
    ):
        return await call_next(request)
```

```python
# backend/servers/fastapi/utils/get_env.py:4-7,41-46 — fail-closed
def _is_truthy(value: str | None) -> bool:
    if value is None:
        return False
    return value.strip().lower() in {"1", "true", "yes", "on"}


def get_disable_auth_env():
    return os.getenv("DISABLE_AUTH")


def is_disable_auth_enabled():
    return _is_truthy(get_disable_auth_env())
```

```python
# backend/servers/fastapi/utils/simple_auth.py:61-89 — PBKDF2 + random salt + constant-time compare
def _hash_password(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )


def _encode_password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _hash_password(password, salt)
    salt_encoded = _base64url_encode(salt)
    digest_encoded = _base64url_encode(digest)
    return (
        f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt_encoded}${digest_encoded}"
    )


def _verify_password_hash(password: str, encoded_hash: str) -> bool:
    try:
        algorithm, iterations_str, salt_encoded, digest_encoded = encoded_hash.split("$")
        if algorithm != "pbkdf2_sha256":
            return False

        iterations = int(iterations_str)
        salt = _base64url_decode(salt_encoded)
        expected_digest = _base64url_decode(digest_encoded)
        actual_digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, iterations
        )
        return hmac.compare_digest(actual_digest, expected_digest)
    except Exception:
        return False
```

```python
# backend/servers/fastapi/utils/simple_auth.py:165-177 — luôn kiểm tra username + hash
def verify_credentials(username: str, password: str) -> bool:
    config = _load_user_config()
    stored_username = config.get("AUTH_USERNAME")
    stored_hash = config.get("AUTH_PASSWORD_HASH")

    if not stored_username or not stored_hash:
        return False

    cleaned_username = (username or "").strip()
    if not hmac.compare_digest(cleaned_username, stored_username):
        return False

    return _verify_password_hash(password or "", stored_hash)
```

```python
# backend/servers/fastapi/utils/user_config_store.py:59-70,179-195 — chỉ đọc một path, JSON phải là dict
def _read_json_if_valid(file_path: str) -> dict | None:
    ...
        parsed = json.loads(content)
        return parsed if isinstance(parsed, dict) else None
    ...


def read_user_config_file(config_path: str) -> dict:
    try:
        _ensure_parent_directory(config_path)
        config, _ = _read_snapshot(config_path)
        return dict(config)
    except Exception:
        return {}
```

**Ghi chú:** file `backend/servers/fastapi/utils/config_loader.py` — được cite bởi S-2, S-4, S-5 — **không tồn tại** trong workspace hiện tại (glob `backend/servers/fastapi/**/config_loader.py` = 0 match).

## Security Headers Assessment

Hono backend có middleware `securityHeaders` (`backend/src/server/middleware/security-headers.ts:8-37`), đăng ký cho mọi route tại `backend/src/server/HttpRouteRegistrar.ts:78`. FastAPI service (`backend/servers/fastapi/`) **không set bất kỳ security header nào** (grep `Strict-Transport-Security|X-Content-Type-Options|Content-Security-Policy|X-Frame-Options|Referrer-Policy|Permissions-Policy` trong `*.py` = 0 match).

| Header | Hono backend | FastAPI service | Recommendation |
|---|---|---|---|
| Strict-Transport-Security | ❌ | ❌ | Set `max-age=31536000; includeSubDomains` ở reverse proxy/ingress — không set trực tiếp khi service chạy plain HTTP nội bộ. |
| Content-Security-Policy | ⚠️ | ❌ | Hono có CSP nhưng cho phép `'unsafe-inline' 'unsafe-eval'` và CDN (`security-headers.ts:25-34`); nên thu hẹp theo nhu cầu thật của admin SPA. FastAPI cần CSP riêng cho static/app_data. |
| X-Content-Type-Options | ✅ (`security-headers.ts:12`) | ❌ | Thêm `nosniff` vào FastAPI middleware. |
| X-Frame-Options | ⚠️ | ❌ | Hono cố ý bỏ header này và dựa vào CSP `frame-ancestors` (gián tiếp qua `default-src 'self'`) — nên khai báo `frame-ancestors` tường minh thay vì dựa vào fallback. |
| Referrer-Policy | ✅ (`security-headers.ts:18`) | ❌ | Thêm `strict-origin-when-cross-origin` cho FastAPI. |
| Permissions-Policy | ✅ (`security-headers.ts:20`) | ❌ | Thêm policy tương tự cho FastAPI. |
| Cache-Control (sensitive responses) | ⚠️ | ⚠️ | Chỉ set cục bộ ở một số route (vd. `backend/src/server/routes/admin/static.ts:39`), không phải mặc định cho mọi response; nên `no-store` cho response chứa session/auth data. |

## Remediation Priority

| Priority | Finding | Effort | Impact |
|---|---|---|---|
| 1 | HIGH-01 — guard `/api/mcp-servers/*` bằng `jwtAuthStrict` + `requireSa4eUser`, allowlist command, cấu hình env tối thiểu cho child | Medium | Chặn local process execution không cần auth + secret disclosure |
| 2 | MED-02 — thay full-copy `process.env` bằng allowlist cho stdio child | Low | Cắt kênh exfiltration secret cho mọi MCP child (kể cả third-party hợp lệ) |
| 3 | MED-01 — thay wildcard CORS bằng allowlist origin lấy từ env | Low | Gỡ permissive cross-origin policy trên FastAPI |
| 4 | LOW-01 — `SameSite=Strict` hoặc anti-CSRF token cho state-changing routes | Low | Giảm CSRF risk theo defense-in-depth |
| 5 | INFO-01 — bounded recovery cho uncaught exception | Low | Giảm rủi ro availability/diagnostic ambiguity |
| 6 | Security headers cho FastAPI (HSTS/CSP/nosniff/Referrer/Permissions) | Low | Defense-in-depth cho FastAPI surface |
| 7 | Acceptance criterion: backend HTTP listener không được bind ra interface routable | Low | Giữ HIGH-01 ở mức High; tự leo thang lên Critical nếu vi phạm |

## Recommendations Summary

### Immediate Actions (High)

1. **Bắt buộc auth cho `/api/mcp-servers/*`** — `app.use('/api/mcp-servers/*', jwtAuthStrict)` + `requireSa4eUser` (guard đã có sẵn tại `backend/src/server/routes/sa4e-215/guard.ts:14-32`), đặt trong `registerMiddleware` **trước** khi mount route.
2. **Allowlist command** trong `McpConfigService.validateConfig`; chỉ spawn executable đã được admin duyệt.
3. **Không truyền toàn bộ `process.env`** cho stdio child — dùng allowlist + các biến per-server được khai báo tường minh.
4. **Ghi acceptance criterion**: backend HTTP listener phải bind loopback; nếu bắt buộc bind rộng hơn thì phải kèm authentication + network policy tương ứng.

### Short-term Improvements (Medium)

1. FastAPI: thay `allow_origins=["*"]` bằng allowlist lấy từ `FASTAPI_ALLOWED_ORIGINS`; bỏ wildcard methods/headers.
2. FastAPI: thêm security-headers middleware (CSP, `nosniff`, Referrer-Policy, Permissions-Policy; HSTS ở proxy).
3. Audit log cho mọi thao tác CRUD/reconnect trên `/api/mcp-servers/*` (actor, server name, command hash, timestamp).

### Long-term Hardening (Low/Informational)

1. `SameSite=Strict` hoặc anti-CSRF token cho các route state-changing của FastAPI.
2. Bounded recovery cho `uncaughtException` (consecutive-error counter + supervisor restart).
3. `Cache-Control: no-store` mặc định cho response chứa session/auth data.
4. Security test tự động: unauthenticated `POST /api/mcp-servers` phải trả 401/403; child env không được chứa `*_SECRET`/`*_TOKEN`.

## Appendix

### A. Tools & Methodology

- Static source review (manual) trên source hiện tại; mọi claim được re-anchor bằng `file:line` **tồn tại** và evidence trích nguyên văn.
- Bản report cũ (137 dòng) được đối chiếu lại từ session logs của phiên 2026-11-26/27 để xác định đủ claim ID và các khối trùng lặp — chỉ dùng để **lập danh sách claim cần kiểm chứng**, không dùng làm bằng chứng.
- `glob`/`grep` để kiểm tra sự tồn tại của file/symbol được cite: `config_loader.py` (0 match), `handleFatalCrash` (0 match), `createTransport` trong `backend/src/index.ts` (0 match), `hono/cors` trong `backend/src` (0 match), security headers trong `backend/servers/fastapi/*.py` (0 match).
- KB/memory chỉ dùng để tra cứu kiến thức nền, **không** dùng làm nguồn finding.
- Không chạy exploit, không thay đổi source/test, không chạy lệnh phá hủy.

### B. Scope Limitations

- **Static analysis only** — không có dynamic penetration test, không exploit thực, không kiểm tra runtime behavior của browser/CORS trong deployment thật.
- Chưa xác minh network exposure thực tế của từng deployment (reverse proxy, firewall, container publish) → severity của HIGH-01 đã được điều chỉnh theo bind address mặc định trong source (`127.0.0.1`).
- Lần re-review này **không** quét dependency CVE của toàn bộ cây `package.json`/`requirements`; trọng tâm là tái kiểm chứng các claim cũ + xác minh finding mới.
- Không audit `extension/src/` trong lần re-review (bản report cũ tập trung `backend/`).
- Với cụm claim S-1…S-5: kết luận REFUTED dựa trên việc file/symbol được cite không tồn tại và behavior hiện tại khác claim — **không** phải kết luận “tính năng này chưa bao giờ tồn tại”.

### C. Verified Source Anchors

| # | file:line | Nội dung đã xác minh |
|---|---|---|
| 1 | `backend/src/modules/orchestration/McpConfigRoutes.ts:19-130` | Route group CRUD/reconnect `/api/mcp-servers`, không có auth guard |
| 2 | `backend/src/modules/orchestration/McpConfigRoutes.ts:44-64` | POST tạo server → `connectServer()` ngay sau `addServer()` |
| 3 | `backend/src/server/HttpRouteRegistrar.ts:76-112` | Global middleware stack — không entry nào match `/api/mcp-servers/*` |
| 4 | `backend/src/server/HttpRouteRegistrar.ts:127` | `registerMcpConfigRoutes(app, options)` mounted ngoài mọi auth group |
| 5 | `backend/src/server/mcp-endpoint.ts:41-48` | Đăng ký `createMcpConfigRoutes`; log “MCP Config REST API registered at /api/mcp-servers” |
| 6 | `backend/src/modules/orchestration/McpConfigService.ts:69-84,134-147` | `addServer` persist; `validateConfig` chỉ yêu cầu url/command, không allowlist |
| 7 | `backend/src/modules/orchestration/McpConfigService.ts:125-132` | Ghi atomic `.code-intel/orchestration.json` |
| 8 | `backend/src/modules/orchestration/health/TransportFactory.ts:18-24` | Copy toàn bộ `process.env` rồi spawn `StdioClientTransport` |
| 9 | `backend/src/modules/orchestration/McpClientManager.ts:45-56` | `initializeAll()` connect lại mọi server đã lưu khi khởi động |
| 10 | `backend/src/server/HttpServer.ts:47-51` | Listener bind `127.0.0.1` |
| 11 | `backend/src/config/index.ts:142` | `host` mặc định `0.0.0.0` trong config (server vẫn bind loopback) |
| 12 | `backend/src/server/middleware/jwt-auth.ts:202-206` | `jwtAuth` (anonymous allowed) vs `jwtAuthStrict` (never anonymous) |
| 13 | `backend/src/server/routes/sa4e-215/guard.ts:14-32` | `requireSa4eUser` guard sẵn có, trả 401 khi thiếu session |
| 14 | `backend/src/server/middleware/security-headers.ts:8-37` | Security headers của Hono backend |
| 15 | `backend/src/index.ts:149-162` | Global crash guards giữ process sống |
| 16 | `backend/src/admin/db/jwt.ts:60-65` | Đọc signing secret `KB_TOKEN_SECRET` từ env |
| 17 | `backend/servers/fastapi/api/main.py:79-87` | CORS `allow_origins=["*"]` + `allow_credentials=True` |
| 18 | `backend/servers/fastapi/api/middlewares.py:45-56` | Không có nhánh “auth disabled” trả 200 giả |
| 19 | `backend/servers/fastapi/utils/get_env.py:4-7,41-46` | `DISABLE_AUTH` fail-closed |
| 20 | `backend/servers/fastapi/utils/simple_auth.py:16,61-89` | PBKDF2-HMAC-SHA256, salt ngẫu nhiên, 200.000 iterations |
| 21 | `backend/servers/fastapi/utils/simple_auth.py:165-177` | `verify_credentials` luôn kiểm tra username + hash |
| 22 | `backend/servers/fastapi/utils/simple_auth.py:325-343` | Session cookie `samesite="lax"`, `httponly=True` |
| 23 | `backend/servers/fastapi/utils/user_config_store.py:59-70,179-195` | Đọc đúng một config path, JSON phải là `dict` |
| 24 | `backend/servers/fastapi/utils/config_loader.py` | **KHÔNG tồn tại** (glob = 0 match) |

### D. Glossary

- **CVSS**: Common Vulnerability Scoring System
- **CWE**: Common Weakness Enumeration
- **OWASP**: Open Web Application Security Project
- **SSRF**: Server-Side Request Forgery
- **CSRF**: Cross-Site Request Forgery
- **CORS**: Cross-Origin Resource Sharing
- **PBKDF2**: Password-Based Key Derivation Function 2
- **HSTS**: HTTP Strict Transport Security
- **AV / AC / PR / UI / S / C / I / A**: các thành phần vector của CVSS v3.1 (Attack Vector / Attack Complexity / Privileges Required / User Interaction / Scope / Confidentiality / Integrity / Availability)
- **CONFIRMED / CORRECTED / REFUTED / STALE**: định nghĩa trạng thái claim — xem “Methodology and Evidence Rules”

### E. Change Log — bản report gốc (2026-11-26) vs bản re-review (2026-11-27)

| Hạng mục | Bản gốc | Bản re-review |
|---|---|---|
| Số dòng file | 137 dòng (đo trực tiếp trước khi sửa; RUN-LOG #96 của SA4E-445 ghi 113 — con số chụp trạng thái file lúc 05:20, trước các lần append về sau) | 731 dòng |
| Claim ID | 10 (#1, #2, #4, S-1…S-7) | 10 claim ID → 9 issue độc lập, mỗi claim có disposition + `file:line` |
| Khối trùng lặp | S-4 ×2, S-5 ×2, S-1 ×2 | đã xoá — mỗi finding chỉ còn đúng 1 mục |
| Finding cuối cùng | 9 claim, thiếu bảng trạng thái, có claim “UNVERIFIED” | 5 finding: HIGH-01, MED-01, MED-02, LOW-01, INFO-01 |
| Bằng chứng | cite file/symbol không tồn tại | mọi finding có `file:line` tồn tại + verbatim evidence |
| Severity | không nhất quán, không có CVSS vector đầy đủ | CVSS v3.1 vector cho từng finding + điều kiện leo thang nêu rõ |
| Rủi ro mới | không có | HIGH-01 (đã verify bằng source) |

### F. Self-Check

| Kiểm tra | Kết quả |
|---|---|
| Mọi finding có `file:line` tồn tại và evidence trích nguyên văn | ✅ |
| Mỗi claim cũ có trạng thái `CONFIRMED` / `CORRECTED` / `REFUTED` / `STALE` | ✅ (không có claim `STALE`) |
| Mỗi finding xuất hiện đúng một lần (không còn khối trùng S-1/S-4/S-5) | ✅ |
| Không sửa source/test, không `git add`, không commit | ✅ — chỉ `documents/SECURITY-REPORT.md` bị ghi |
| Rủi ro mới chỉ được thêm khi verify được bằng source | ✅ — chỉ HIGH-01 được thêm |
| KB ingest sau khi tạo report | ✅ (ghi ở log `Step-9` của security-agent) |
### G. Correction Note — số dòng file

> Dòng “731 dòng” trong bảng E của Appendix là **giá trị dự đoán trước khi đo lại** (tính từ số newline của chunk ghi) và bị **ghi đè** bởi giá trị chính xác đo bằng `Get-Content` sau khi đính chính này: **735 dòng** (bản gốc: 137 dòng). Toàn bộ nội dung còn lại của report không thay đổi.
---

## Re-review 2026-11-28 — SA4E-445 fix #9 (security hardening verification)

> **Scope of this re-review:** verify the 4 hardening fixes claimed for SA4E-445 fix #9 against the CURRENT source tree, re-score the 5 findings from the 2026-11-27 re-review, and record any regression / newly-exposed issue.
>
> **Evidence rule (unchanged):** every claim below is anchored in the current source with `file:line`; KB/memory was used only to enumerate what to check, never as a finding source. No exploit was run against the running application. Two isolated runtime experiments (Hono route matching, `PATH` hijack) were executed **outside the repository** in the OS temp directory against throw-away binaries; they touched no repository file.
>
> **Line count of this file before the append: 735** (measured with `(Get-Content documents/SECURITY-REPORT.md).Count`).

### A. Verdict table

| ID | Finding | Original severity | Status after fix #9 | New severity | One-line rationale |
|---|---|---|---|---|---|
| **HIGH-01** | Unauthenticated local MCP config write -> arbitrary stdio command execution + secret disclosure | High (8.8) | **PARTIALLY FIXED** | **High (7.7)** | The *unauthenticated write* to `/api/mcp-servers/*` is closed (401 verified). The *outcome* the finding described — arbitrary stdio command execution with attacker-controlled environment — is still reachable through the residual paths RES-01 and RES-02 below, amplified by the missing authorization check RES-03. |
| **MED-01** | FastAPI CORS allowed any origin together with credentials | Medium (6.5) | **FIXED** | Informational (0.0) | Wildcard removed, explicit allowlist from `FASTAPI_ALLOWED_ORIGINS`, no wildcard methods/headers, exact-string origin match. Deployment must now set the env var (RES-07). |
| **MED-02** | Child MCP processes inherited the complete parent environment | Medium (6.2) | **FIXED** | Informational (0.0) | The full `process.env` copy is gone; only 13 non-sensitive keys plus explicit per-server overrides reach the child. The override channel itself is now the residual risk (RES-01). |
| **LOW-01** | Session cookie used `SameSite=Lax` without an explicit CSRF token defence | Low (3.8) | **PARTIALLY FIXED** | **Medium (4.3)** | Default is now `strict` (the original vector is closed). The opt-in `lax` escape hatch relies on an Origin/Referer guard that does **not** cover state-changing **GET** routes, and one such route exists (RES-05). |
| **INFO-01** | Global crash guard intentionally keeps the Node process alive after uncaught exceptions | Informational (0.0) | **UNCHANGED** | Informational (0.0) | `backend/src/index.ts:149-162` is behaviourally identical to the previous review; no evidence it changed. |

**Overall risk rating after fix #9: High** (1 High + 2 Medium residual, versus 1 High + 2 Medium + 1 Low before).

| Severity | Re-scored findings (section A) | Residual / new issues (section C) |
|---|---:|---|
| Critical | 0 | 0 |
| High | 1 (HIGH-01) | 2 (RES-01, RES-02 — both are residual paths **of** HIGH-01, not extra findings) |
| Medium | 1 (LOW-01 residual, incl. RES-05) | 1 additional (RES-03) |
| Low | 0 | 1 (RES-04) |
| Informational | 3 (MED-01, MED-02, INFO-01) | 2 (RES-06, RES-07) |

**Re-scoring rationale (CVSS v3.1)**

| ID | Original vector | New vector | New score | Why the score moved |
|---|---|---|---|---|
| HIGH-01 | `AV:L/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H` (8.8) | `AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H` | **7.7** | `PR:N -> PR:L`: the unauthenticated write is gone, so an attacker now needs a valid session. `S:C -> S:U`: the spawned child runs under the **same OS account** as the backend, so no security-authority boundary is crossed — this corrects the scope rationale of the previous report while keeping the High band. *If* the deployment runs the backend as a Windows service / container with privileges above the caller's account, re-score as `S:C` -> **10.0**. |
| MED-01 | (6.5, no vector published) | n/a — fixed | **0.0** | No wildcard origin remains; a non-allowlisted origin receives no `Access-Control-Allow-Origin`. |
| MED-02 | `AV:L/AC:L/PR:N/S:U/C:H/I:N/A:N` (6.2) | n/a — fixed | **0.0** | Parent secrets (`KB_TOKEN_SECRET`, `DATABASE_URL`, provider keys) are no longer copied into the child environment. |
| LOW-01 | `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N` (3.8) | `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N` | **4.3** | Same vector; the residual GET gap (RES-05) materialises only when the operator opts into `SDLC_SESSION_COOKIE_SAMESITE=lax`. With the default `strict` the finding is fully closed. The CVSS band overstates the business impact (one image generation + one DB row per forged request) — acceptance is reasonable if `lax` is removed or the GET route is converted to POST. |
| INFO-01 | 0.0 | 0.0 | **0.0** | Unchanged. |

### B. Per-finding verification

#### B.1 HIGH-01a — authentication on `/api/mcp-servers/*` -> **FIXED**

| Sub-claim | Verdict | Evidence |
|---|---|---|
| Guard registered **before** the routes are mounted | CONFIRMED | `backend/src/server/HttpRouteRegistrar.ts:67` calls `registerMiddleware(app, logger)`; `:70` then calls `mountCoreRoutes(...)`; `:138` inside `mountCoreRoutes` calls `registerMcpConfigRoutes(app, options)`. The new guards sit at `HttpRouteRegistrar.ts:121-122`, i.e. inside `registerMiddleware` -> strictly before the mount. |
| `jwtAuthStrict` registered | CONFIRMED | `HttpRouteRegistrar.ts:121` -> imported at `:31` from `./middleware/jwt-auth.js`. |
| `requireSa4eSession` registered | CONFIRMED | `HttpRouteRegistrar.ts:122` -> imported at `:32` from `./middleware/sa4e-session-guard.js`. |
| New file exists and fails closed | CONFIRMED | `backend/src/server/middleware/sa4e-session-guard.ts:12-30` (new, untracked). `:23` calls `requireSa4eUser(c)`; `:24` returns the 401 `Response` produced by the guard; `:26-29` catches **any** exception and returns 401 (fail-closed, never open). |
| `requireSa4eUser` really validates a live DB session | CONFIRMED | `backend/src/server/routes/sa4e-215/guard.ts:15-20` extracts the `Bearer` token and calls `validateSession(token)`; `backend/src/admin/db/sessions.ts:36-61` validates either an access JWT (`verifyAccessJwt`) or an opaque refresh token against the `refresh_tokens`/`sessions`/`users` tables; `backend/src/admin/db/session-types.ts:65-72` (`evaluate`) rejects inactive sessions, expired sessions, absolute-TTL expiry and non-`ACTIVE` users. A missing/invalid/unknown token => `null` => 401. |
| **Bare path** `/api/mcp-servers` (no trailing segment) is matched by the `'/api/mcp-servers/*'` wildcard | CONFIRMED (independently verified) | Two independent proofs: (1) the shipped integration test `backend/src/server/routes/__tests__/mcp-config-routes.auth.it.test.ts:76-95` asserts 401 for `GET /api/mcp-servers`, `POST /api/mcp-servers` and an unknown bearer token, and it **passes** (27/27 tests green — section F); (2) an isolated Hono 4.13.16 experiment (section F, command 5) showed the wildcard middleware executes for `GET/POST /api/mcp-servers` (guard headers present) and also for `/api/mcp-servers/` (404 body, guard still executed => fail-closed). |
| The premise "`jwtAuthStrict` may allow ANONYMOUS when `CODE_INTEL_REQUIRE_AUTH=false`" | **REFUTED** | `backend/src/server/middleware/jwt-auth.ts:206` -> `jwtAuthStrict = createJwtAuth(true)`; `:89-95` computes `const mustAuth = REQUIRE_AUTH || alwaysRequire` -> **always true**; `:111-121` returns 401 when the `Authorization` header is missing/empty, and `:135-146` returns 401 for an invalid/expired JWT. `jwtAuthStrict` therefore **never** degrades to anonymous. (The `jwtAuth` variant at `:203` is the one that allows anonymous.) The effective control is in any case `requireSa4eSession`, which is stricter: it demands a **live DB session row**, not merely a correctly signed JWT. |
| The MCP transport `/mcp` is unaffected | CONFIRMED | `backend/src/server/mcp-endpoint.ts:16` registers `app.all('/mcp', ...)` in `mountMcpEndpoint`, called **after** `mountCoreRoutes` (`HttpRouteRegistrar.ts:72`). The new guards are path-scoped to `/api/mcp-servers/*` and cannot match `/mcp`. The pre-existing `app.use('/mcp/*', apiKeyAuth)` (`HttpRouteRegistrar.ts:90`) still covers `/mcp` — verified by experiment (section F, command 6: the guard middleware ran for `/mcp`). `apiKeyAuth` remains **fail-open when `CODE_INTEL_API_KEY` is unset** (`backend/src/server/middleware/api-key-auth.ts:19,50-53`) — pre-existing behaviour, **not** changed by fix #9, listed here only as an unchanged observation. |

**Residual on HIGH-01a (not a regression, but a gap the fix leaves open):** the new guard is **authentication only**. There is no role/permission check on `/api/mcp-servers/*` — see **RES-03** below.

#### B.2 HIGH-01b — stdio command allowlist -> **PARTIALLY FIXED**

| Sub-claim | Verdict | Evidence |
|---|---|---|
| Allowlist module exists and is wired into `validateConfig` | CONFIRMED | New file `backend/src/modules/orchestration/McpCommandAllowlist.ts` (untracked); imported at `backend/src/modules/orchestration/McpConfigService.ts:10` and invoked at `:142-144` inside `validateConfig` (`:135-147`). |
| HTTP 400 with the existing `ValidationError {field,message}` shape | CONFIRMED | `McpConfigService.ts:79-81` throws `ConfigError(400, 'Validation failed', errors)`; `McpConfigRoutes.ts:52-54` returns `c.json({ error: e.message, details: e.validationErrors }, statusCode)`. `CommandViolation` (`McpCommandAllowlist.ts:19-22`) has exactly the `{field,message}` shape and `field` is `'command' | 'args'`. Covered by `mcp-config-routes.auth.it.test.ts:149-173` (passing). |
| Default allowlist | CONFIRMED | `McpCommandAllowlist.ts:25` -> `['npx', 'uvx', 'node', 'python']`. |
| Env override | CONFIRMED | `McpCommandAllowlist.ts:28` (`SDLC_MCP_ALLOWED_COMMANDS`), `:55-59` (`parseAllowedCommands`) — comma-separated, trimmed, empty => falls back to the safe default. Tested at `McpCommandAllowlist.test.ts:75-80` (passing). |
| Absolute paths / path separators rejected in the **command** | CONFIRMED | `McpCommandAllowlist.ts:34` (`PATH_SEPARATORS`), `:37` (`ABSOLUTE_PATH`), `:72-74`, `:77-79`. `/bin/sh` and `C:/Windows/System32/cmd.exe` both rejected. |
| Shell metacharacters rejected in **command and args** | CONFIRMED | `McpCommandAllowlist.ts:31` (`SHELL_METACHARACTERS` = ampersand, pipe, semicolon, dollar, backtick, >, <, parentheses, braces), `:62-64`, `:80-82` (command), `:94-96` (args). |
| Args cannot smuggle another shell | CONFIRMED | `McpCommandAllowlist.ts:40-52` (`SHELL_INVOCATION_TOKENS`: sh/bash/zsh/cmd/cmd.exe/pwsh/powershell/-c//c//k/-lc), `:66-69`, `:96-98`. `npx -c whoami` and `python bash` are rejected (tested, passing). Note: the transport spawns with `shell: false` (`@modelcontextprotocol/sdk@1.32.1` `dist/esm/client/stdio.js:65-72`), so these checks are belt-and-braces rather than the only barrier. |
| Applied on **UPDATE** as well as CREATE | CONFIRMED | `McpConfigService.ts:87-103` — `updateServer` merges `{...existing, ...serverConfig}` (`:95`) and calls `validateConfig(merged)` (`:96`), so the **merged** command **and** args are re-validated. A PUT that only changes `args` is validated against the merged command. |
| **Persisted config re-validated when loaded from disk at startup** | **NOT FIXED** | `backend/src/modules/orchestration/McpServerConfigLoader.ts:25-28` (`loadAll`) -> `:39-62` (file: `.code-intel/orchestration.json`) and `:64-77` (DB table `mcp_servers`) perform **no** validation. `backend/src/modules/orchestration/McpClientManager.ts:45-56` (`initializeAll`) passes the raw config to `connectServer` (`:128-143`) -> `createTransport` -> spawn. => **RES-02**. |
| `config.env` cannot inject `PATH` / a loader (`NODE_OPTIONS`, `LD_PRELOAD`, `PYTHONSTARTUP`, `NODE_PATH`) | **NOT FIXED — empirically proven bypass** | `backend/src/modules/orchestration/health/child-env.ts:54-65` — `buildChildEnv` copies the safe parent keys, then applies **every** override **without any reserved-key filter** (`:56-64`), so `config.env.PATH`, `config.env.NODE_OPTIONS`, `config.env.LD_PRELOAD`, `config.env.NODE_PATH`, `config.env.PYTHONSTARTUP` are all accepted. Because the override is applied **after** the safe parent list, `PATH` (which is in `SAFE_ENV_KEYS`, `child-env.ts:17`) is replaced. The SDK merges `{...getDefaultEnvironment(), ...serverParams.env}` with `shell:false` (`@modelcontextprotocol/sdk@1.32.1` `dist/esm/client/stdio.js:65-72`) and Node resolves a bare executable name using the **child's** `PATH`. **Proven end-to-end** (section F, commands 8 and 9): with `env.PATH` pointing at a temp directory containing a planted `node.exe` and `command: 'node'`, the planted binary was executed. => **RES-01**. |
| URL-based transport cannot be pointed at `file://` or a local socket | PARTIALLY | `config.url` is **not validated at all** (`McpConfigService.ts:135-147` only requires "url or command"). `backend/src/modules/orchestration/health/TransportFactory.ts:13-17` does `new URL(config.url!)` and hands it to `SSEClientTransport` / `StreamableHTTPClientTransport`. `file://` is rejected at runtime by the fetch layer (undici implements no `file` scheme) and unix-socket URLs are not supported by these transports, so those two are **not** reachable. But `http://127.0.0.1:<port>/...` (or any internal host) **is** accepted => backend-initiated SSRF. => **RES-04**. |

**Conclusion for HIGH-01b:** the allowlist is real, correctly wired for the `/api/mcp-servers` CREATE/UPDATE path, and resistant to path/shell smuggling — but it is enforced on **one of three** configuration write paths and it is trivially bypassed through `config.env`. See **RES-01 … RES-04**.

#### B.3 MED-02 — child MCP process environment -> **FIXED**

| Sub-claim | Verdict | Evidence |
|---|---|---|
| New `child-env.ts` with `buildChildEnv(overrides)` exists | CONFIRMED | `backend/src/modules/orchestration/health/child-env.ts:1-66` (new, untracked). `:16-29` = `SAFE_ENV_KEYS` (13 entries: PATH, HOME, USERPROFILE, SYSTEMROOT, TEMP, TMP, APPDATA, LOCALAPPDATA, LANG, LC_ALL, TZ, NODE_PATH — 12 keys + the array itself). `:39-46` = `collectSafeParentEnv()` copies **only** those keys. `:54-65` = `buildChildEnv()`. |
| `TransportFactory.createTransport` uses it instead of copying `process.env` | CONFIRMED | `backend/src/modules/orchestration/health/TransportFactory.ts:10` imports `buildChildEnv`; `:19-23` — the stdio branch now computes `const env = buildChildEnv(config.env ?? {})` and passes it to `StdioClientTransport`. The old "copy every `process.env` entry" loop is gone. |
| No full-env copy remains anywhere in the stdio path | CONFIRMED | `grep "process.env" backend/src/modules/orchestration` returns 22 hits, of which the only non-test ones are `McpServerConfigLoader.ts:41-42` (workspace/dataDir resolution), `child-env.ts:42` (the allowlisted copy) and `McpCommandAllowlist.ts:56` (the allowlist env var). **No** `Object.entries(process.env)` / `{...process.env}` / `os.environ.copy()` remains in the MCP stdio path. |
| Per-server `config.env` overrides are preserved | CONFIRMED | `child-env.ts:56-64` applies every override after the safe parent keys; `TransportFactory.ts:22` passes `config.env ?? {}`. Tested at `child-env.test.ts:50-53` and `:63-73` (passing). |
| The safe-key list cannot leak a secret | CONFIRMED (by inspection) | `SAFE_ENV_KEYS` (`child-env.ts:16-29`) contains only OS/runtime paths and locale/TZ variables — no `*_SECRET`, `*_TOKEN`, `*_KEY`, `DATABASE_URL` or provider credentials. The tests at `child-env.test.ts:37-48` assert that `KB_TOKEN_SECRET` and `DATABASE_URL` are absent and that every emitted key is in `SAFE_ENV_KEYS` (passing). **Caveat:** `NODE_PATH` (line 28) influences Node module resolution for the child; it is operator-controlled, not a secret, but see RES-01 for the fact that `config.env` can override it. |

**Note on the SDK default:** even without `buildChildEnv`, `@modelcontextprotocol/sdk@1.32.1` already ships a conservative default inherit list (`dist/esm/client/stdio.js:6-42`). The fix is nevertheless correct and stricter — it also removes `SHELL`/`LOGNAME`/`TERM`/`PROGRAMFILES` from the inherited set and makes the policy explicit and auditable.

#### B.4 MED-01 — FastAPI CORS -> **FIXED**

| Sub-claim | Verdict | Evidence |
|---|---|---|
| No `allow_origins=["*"]` remains | CONFIRMED | `grep "allow_origins|CORSMiddleware|allow_credentials" backend/servers/fastapi` -> the only production hit is `backend/servers/fastapi/api/main.py:168-174`; `:170` is `allow_origins=_allowed_origins()`. No wildcard anywhere. |
| `allow_credentials=True` with a non-wildcard list | CONFIRMED | `main.py:171` = `allow_credentials=True`; `:170` = the explicit list returned by `_allowed_origins()` (`:105-115`), which never contains `"*"` (the default list is `:89-94`, the env-parsed list is `:107-112`). Starlette therefore echoes the exact allowlisted origin instead of reflecting `*` + `*`. |
| `allow_methods` / `allow_headers` no longer wildcards | CONFIRMED | `main.py:97-98` — `ALLOWED_CORS_METHODS = ["GET","POST","PUT","PATCH","DELETE","OPTIONS"]`, `ALLOWED_CORS_HEADERS = ["Authorization","Content-Type","X-Provider-Api-Key"]`; used at `:172-173`. |
| Env-driven allowlist with a safe LOCAL DEFAULT | CONFIRMED | `main.py:105-115` reads `FASTAPI_ALLOWED_ORIGINS` (comma-separated, trimmed, trailing-slash stripped); when unset it returns `DEFAULT_ALLOWED_ORIGINS` = `http://localhost:3000`, `http://127.0.0.1:3000`, `http://localhost:5173`, `http://127.0.0.1:5173` (`:89-94`). All four are loopback dev origins — an acceptable fail-safe default (it cannot be reached by a remote attacker page). |
| Can a subdomain / suffix or a scheme mismatch slip through? | NO | `main.py:138` is an **exact string comparison** (`origin in _allowed_origins()`); there is no suffix/`endswith`/`endswith(".example")` matching anywhere in the file, so `https://evil.trusted.example` and `https://trusted.example.evil` do not match. A scheme mismatch (`http://` vs `https://`) also fails the exact comparison, and the same-origin fallback `main.py:140` compares against `str(request.base_url).rstrip("/")`. The origin extraction `_request_origin` (`:118-128`) takes `Origin` first and otherwise derives `scheme://netloc` from `Referer` via `urlparse` (so a `Referer` of `http://user@evil.com/` yields `http://user@evil.com`, which is not in the allowlist). |
| Regression risk for the real UI origin | UNVERIFIED — see RES-07 | `FASTAPI_ALLOWED_ORIGINS` is **not set anywhere** in the repository's deployment configuration (grep over `*.yml`/`*.conf`/`Dockerfile*`/`.env*` => 0 hits), so the loopback fallback is what ships. In the browser/web runtime the UI is same-origin (`backend/servers/nextjs/utils/api.ts:46-58,70-75` -> `window.location.origin`), so CORS is not exercised. In the Electron runtime the UI talks to the FastAPI origin directly (`api.ts:71-73`), so CORS **is** exercised — and the Electron renderer origin (likely `file://` => `Origin: null`, or a random loopback port) is **not** in the fallback list. I could not verify the Electron origin because `backend/servers/nextjs/` in this snapshot has no `package.json` and no Electron main process is present. |

#### B.5 LOW-01 — session cookie / CSRF -> **PARTIALLY FIXED**

| Sub-claim | Verdict | Evidence |
|---|---|---|
| The default really is `strict` | CONFIRMED | `backend/servers/fastapi/utils/simple_auth.py:29` = `DEFAULT_SESSION_COOKIE_SAMESITE = "strict"`; `:337-348` = `get_session_cookie_samesite()` returns `"lax"` only when `SDLC_SESSION_COOKIE_SAMESITE` is exactly `lax`; **any unknown value falls back to `strict`** (`:346-348`). Verified by the 4 passing unit tests (`tests/unit/test_session_cookie_samesite.py:63-100`). |
| `set_session_cookie` and `clear_session_cookie` share the policy | CONFIRMED | `simple_auth.py:351-360` (`samesite=get_session_cookie_samesite()`) and `:363-370` (same call). Both keep `httponly=True` and `secure=_is_secure_request(request)` (`:330-334`). |
| Env escape hatch `SDLC_SESSION_COOKIE_SAMESITE=lax` | CONFIRMED | `simple_auth.py:28` (name), `:30` (`ALLOWED_SESSION_COOKIE_SAMESITE = ("strict","lax")`), `:337-348` (resolution). |
| The guard is placed relative to `CORSMiddleware` | PLACED — but the **code comment is inverted** | `main.py:143-165` registers `csrf_origin_guard_middleware` via `@app.middleware("http")`; `:168-174` then calls `app.add_middleware(CORSMiddleware, ...)`. Starlette's `add_middleware` **inserts at index 0** of `user_middleware` (`starlette/applications.py:104-107`) and `build_middleware_stack` wraps the router in `reversed(middleware)` (`:74-83`), so the **first registered is the OUTERMOST**. Actual runtime order is: `static_icon_fallback` -> `SessionAuth` -> `UserConfigEnvUpdate` -> **`CORS`** -> **`csrf_origin_guard`** -> router. The CSRF guard is therefore **inner**, not outer, relative to CORSMiddleware — the opposite of what `main.py:151-152` states. Behaviourally the outcome is still correct (CORSMiddleware, being outer, adds `Access-Control-Allow-Origin` to the inner 403 response when — and only when — the Origin is allowlisted; for a blocked cross-origin request no ACAO is emitted, which is the desired behaviour). See **RES-06** for the documentation defect. |
| Is a request with NO Origin/Referer allowed? | YES — by design, and acceptable | `main.py:133-137` returns `True` when neither header is present (server-to-server / curl / MCP clients). This is **not** a CSRF gap in practice: browsers send `Origin` on every cross-origin **and** same-origin non-GET/HEAD request, and the only requests that carry neither are top-level **GET** navigations — which are not in `STATE_CHANGING_METHODS` (`main.py:102`) and therefore never reach the 403 branch. The residual is the GET case: see **RES-05**. |
| Is any GET route state-changing? | **YES** | `backend/servers/fastapi/api/v1/ppt/endpoints/images.py:94-109` — `GET /api/v1/ppt/images/generate` calls the image-generation service and then performs `sql_session.add(image)` + `await sql_session.commit()` (a DB write). `main.py:156` excludes GET from `STATE_CHANGING_METHODS`, so this route is **not** covered by the Origin/Referer guard. Under the default `SameSite=Strict` the browser does not attach the session cookie to a cross-site navigation, so it is not exploitable; under the opt-in `lax` mode a cross-site top-level navigation **does** carry the cookie. => **RES-05**. |
| Does the cookie change break an SSO callback? | NO | The FastAPI service exposes no OAuth/SSO redirect flow — the only auth endpoints are `GET /api/v1/auth/status`, `GET /api/v1/auth/verify`, `POST /api/v1/auth/setup`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` (`backend/servers/fastapi/api/v1/auth/router.py:26-107`), and the login flow is a same-site XHR that sets the cookie directly (`:99`). The SDLC product's own SSO routes live in the **Hono** backend (`backend/src/server/routes/auth/*`) and use a different cookie/token mechanism, untouched by this change. No regression found. |

#### B.6 INFO-01 — global crash guard -> **UNCHANGED**

`backend/src/index.ts:149-162` still registers `process.on('unhandledRejection', ...)` and `process.on('uncaughtException', ...)` with the explicit "process kept alive for diagnosis" intent and the same `logger.error` payloads as recorded in the previous review. No evidence of any change. Remains **Informational (0.0)** — an operational/reliability decision, not a verified vulnerability.

### C. Residual issues and regressions introduced / left open by fix #9

> RES-01 … RES-02 are **residual paths of HIGH-01** (they are the reason HIGH-01 stays High) and are not counted as additional findings. RES-03 … RES-07 are additional issues surfaced by this re-review.

#### RES-01 — `config.env` can override `PATH` and loader variables, defeating the command allowlist — **HIGH**

| Attribute | Value |
|---|---|
| Severity | **High** |
| OWASP | A01:2021 Broken Access Control; A08:2021 Software and Data Integrity Failures |
| CWE | CWE-426: Untrusted Search Path; CWE-73: External Control of File Name or Path; CWE-94: Improper Control of Generation of Code |
| CVSS | 7.7 (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H`) |
| Location | `backend/src/modules/orchestration/health/child-env.ts:54-65`; `backend/src/modules/orchestration/health/TransportFactory.ts:19-23`; `backend/src/modules/orchestration/McpConfigService.ts:135-147` (no env validation) |

**Description.** `buildChildEnv()` applies **every** per-server override on top of the safe parent keys, with no reserved-key denylist:

```typescript
// backend/src/modules/orchestration/health/child-env.ts:54-65
export function buildChildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const env = collectSafeParentEnv();
  for (const [key, value] of Object.entries(overrides)) {
    if (!isValidEnvKey(key)) {
      throw new Error(`Invalid environment variable name: ${key}`);
    }
    if (typeof value !== 'string') {
      throw new Error(`Environment variable value must be a string: ${key}`);
    }
    env[key] = value;               // <-- overwrites PATH, NODE_OPTIONS, LD_PRELOAD, NODE_PATH, ...
  }
  return env;
}
```

The only validation is the *syntax* of the key (`ENV_KEY_PATTERN`, `child-env.ts:32`) and the value type — **not** which key it is. Because `PATH` is in `SAFE_ENV_KEYS` (`:17`) it can be replaced, and the MCP SDK spawns with `shell: false` while merging `{...getDefaultEnvironment(), ...serverParams.env}` (`@modelcontextprotocol/sdk@1.32.1` `dist/esm/client/stdio.js:65-72`). Node/libuv resolves a **bare** executable name against the **child's** `PATH`, not the parent's.

**Evidence (empirical, executed outside the repository).**
1. Plain Node: `spawnSync('mytool', [...], { env: { PATH: <tmp> } })` where `<tmp>` contained a copy of `node.exe` renamed to `mytool.exe` -> exit 0 and the planted binary ran (marker printed).
2. Through the real SDK: `new StdioClientTransport({ command: 'node', args: ['-e', 'writeFileSync(...)'], env: { PATH: <tmp>, ... } })` where `<tmp>` contained a planted `node.exe` -> the planted binary executed and wrote the marker file (`HIJACK_OK:config-env-path-was-used`).

**Impact.** The allowlist becomes advisory: an operator-supplied (or attacker-supplied, via RES-02) `config.env = { "PATH": "C:/attacker/bin" }` with `command: "node"` (or `npx`, `uvx`, `python`) executes an arbitrary binary named after an allowlisted command. `NODE_OPTIONS`/`NODE_PATH` (Node), `LD_PRELOAD` (Linux), `PYTHONSTARTUP`/`PYTHONPATH` (Python) give the same class of loader injection without touching `PATH`.

**Remediation (report only — no code changed).** Denylist loader/path variables in `buildChildEnv` and never let an override replace a key that is already in `SAFE_ENV_KEYS`; validate the URL/command/args of the child process at spawn time as well.

```typescript
// backend/src/modules/orchestration/health/child-env.ts (suggested)
const FORBIDDEN_OVERRIDE_KEYS = new Set([
  'PATH', 'NODE_PATH', 'NODE_OPTIONS', 'LD_PRELOAD', 'LD_LIBRARY_PATH',
  'PYTHONPATH', 'PYTHONSTARTUP', 'PYTHONHOME', 'COMSPEC', 'PATHEXT',
]);

export function buildChildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const env = collectSafeParentEnv();
  for (const [key, value] of Object.entries(overrides)) {
    if (!isValidEnvKey(key)) throw new Error(`Invalid environment variable name: ${key}`);
    if (typeof value !== 'string') throw new Error(`Environment variable value must be a string: ${key}`);
    const upper = key.toUpperCase();
    if (FORBIDDEN_OVERRIDE_KEYS.has(upper)) {
      throw new Error(`Environment variable may not be overridden by an MCP server config: ${key}`);
    }
    env[key] = value;
  }
  return env;
}
```

#### RES-02 — the command allowlist is enforced on only **one of three** configuration write paths, and persisted configs are never re-validated — **HIGH**

| Attribute | Value |
|---|---|
| Severity | **High** |
| OWASP | A01:2021 Broken Access Control; A08:2021 Software and Data Integrity Failures |
| CWE | CWE-284: Improper Access Control; CWE-693: Protection Mechanism Failure |
| CVSS | 7.7 (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H`) |
| Location | `backend/src/server/routes/mcp/servers/server-handlers.ts:39-41,75-94,116-148`; `backend/src/server/routes/mcp/servers.ts:55-59,83-87`; `backend/src/server/routes/admin/mcp-crud.ts:21-43,50-58,117-129,132-157`; `backend/src/modules/orchestration/McpServerConfigLoader.ts:25-28,39-62,64-77`; `backend/src/modules/orchestration/McpClientManager.ts:45-56` |

**Description.** `validateMcpCommand` is referenced from exactly **one** production site (`grep "validateMcpCommand|McpCommandAllowlist" backend/src` -> `McpConfigService.ts:10,143` + the allowlist module + tests). Two other write paths persist a stdio `command`/`args`/`env` into the `mcp_servers` table **without** it:

1. **`POST|PUT /api/sa4e-215/mcp/servers`** — `backend/src/server/routes/mcp/servers/server-handlers.ts:39-41` destructures `command, args, env` straight from the request body; `:75-94` INSERTs them verbatim; `:116-148` UPDATEs them verbatim. The route is mounted at `backend/src/server/routes/sa4e-215/index.ts:20` -> `backend/src/server/routes/admin/index.ts:126`. The only gate is the per-route `requireSa4eUser` (**session only — no permission check**, `backend/src/server/routes/mcp/servers.ts:55-59,83-87`); the `/api/admin/*` project-guard middleware explicitly skips this prefix (`backend/src/server/routes/admin/index.ts:97`) and there is **no** global middleware entry for `/api/sa4e-215/*` in `HttpRouteRegistrar.ts:78-123`. The stored row is then loaded by `McpServerConfigLoader.loadDbServers()` (`:64-77`) and spawned by `McpClientManager.initializeAll()` (`:45-56`) on the next backend start.
2. **`POST|PUT /api/admin/mcp/servers`** — `backend/src/server/routes/admin/mcp-crud.ts:21-43` (INSERT) and `:117-129` (UPDATE) persist `command`/`args`/`env` verbatim. This route *does* enforce `requirePermission(c, user.userId, 'MCP_MANAGE')` (`:17`, `:70`, `:102`) but performs **no** allowlist check, and it **connects immediately** (`:50-58` create, `:132-157` update) -> `createTransport` -> `StdioClientTransport` spawns the arbitrary command with the attacker-controlled `env`.

Additionally, **no re-validation happens on the startup load path**: `McpServerConfigLoader.loadAll()` (`:25-28`) -> `:39-62` (file) / `:64-77` (DB) -> `McpClientManager.initializeAll()` (`:45-56`) -> `connectServer` (`:128-143`) -> `createTransport` (`TransportFactory.ts:12-26`) spawns whatever is stored, including an entry written **before** fix #9 was deployed.

**Impact.** The fix closes the `/api/mcp-servers` door but leaves two other doors open to the same outcome (arbitrary child-process execution as the backend account) and makes the control non-durable (a pre-fix malicious entry keeps executing on every restart).

**Remediation (report only).** Route **all** three write paths through one validator (e.g. a shared `validateServerConfig(config)` used by `McpConfigService.validateConfig`, `server-handlers.ts` and `mcp-crud.ts`) and re-validate in `McpServerConfigLoader` before `initializeAll()` returns, rejecting (and logging) any persisted entry that is not on the allowlist.

#### RES-03 — no role/permission check on `/api/mcp-servers/*` (authentication without authorization) — **MEDIUM**

| Attribute | Value |
|---|---|
| Severity | **Medium** |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-862: Missing Authorization; CWE-863: Incorrect Authorization |
| CVSS | 5.2 (`AV:L/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:L`) |
| Location | `backend/src/server/HttpRouteRegistrar.ts:121-122`; `backend/src/server/middleware/sa4e-session-guard.ts:21-29`; `backend/src/modules/orchestration/McpConfigRoutes.ts:12-133` (no permission check anywhere) |

**Description.** The RBAC model already exists and already distinguishes MCP privileges: `backend/src/admin/types/rbac.types.ts:47` declares the `MCP_MANAGE` permission, and `backend/src/admin/db/schema-seed.ts:44-50` seeds four access groups — `grp-admin` (all permissions), `grp-dev` ("Developers": `DASHBOARD_VIEW, KB_READ, KB_WRITE, MCP_ACCESS, SEARCH_EXPLORE, GRAPH_VIEW, ANALYTICS_VIEW`), `grp-viewer` ("Viewers": `DASHBOARD_VIEW, KB_READ, SEARCH_EXPLORE, GRAPH_VIEW, ANALYTICS_VIEW` — **no MCP permission at all**) and `grp-mcp-ops` ("MCP Operators": `DASHBOARD_VIEW, MCP_ACCESS, MCP_MANAGE`). The admin CRUD route enforces it (`backend/src/server/routes/admin/mcp-crud.ts:17`), but the newly guarded `/api/mcp-servers/*` group checks only "is there a live session" (`sa4e-session-guard.ts:21-29`). A **Viewer** session can therefore list, create, update, delete and reconnect MCP server configurations — an operation that, via RES-01/RES-02, is a process-execution primitive.

**Remediation (report only).** Require the `MCP_MANAGE` permission (and the `allowedServers` scope, mirroring `mcp-crud.ts:74-75`) inside `McpConfigRoutes` or in the new guard.

#### RES-04 — URL-based MCP transports accept any host/scheme (backend-initiated SSRF) — **LOW**

| Attribute | Value |
|---|---|
| Severity | **Low** |
| OWASP | A10:2021 Server-Side Request Forgery |
| CWE | CWE-918: Server-Side Request Forgery |
| CVSS | 3.8 (`AV:L/AC:L/PR:L/UI:N/S:C/C:L/I:N/A:N`) |
| Location | `backend/src/modules/orchestration/McpConfigService.ts:135-147`; `backend/src/modules/orchestration/health/TransportFactory.ts:13-17` |

**Description.** `validateConfig` only checks "url **or** command is required" (`:137-139`) and never inspects the URL. `createTransport` then does `new URL(config.url!)` and hands it to `SSEClientTransport` / `StreamableHTTPClientTransport` (`TransportFactory.ts:13-17`). `file://` is rejected by the fetch layer (undici implements no `file` scheme) and unix-socket URLs are unsupported, so those are **not** reachable — but `http://127.0.0.1:<any-port>/...` and any internal host **are**, giving the backend an SSRF primitive toward services bound to the loopback interface (the Hono admin API, the FastAPI service, internal dashboards). The MCP SDK follows redirects for the HTTP transport, so a public URL that 302s to a loopback address is also possible.

**Remediation (report only).** Allow only `https:` (plus `http:` for explicitly configured internal hosts), resolve the host and reject loopback / link-local / RFC1918 ranges unless explicitly allow-listed — the pattern already exists in the repo for the Pega artifact endpoint (see the SA4E-411 SEC-17/18 `validateExternalUrlResolved` work referenced in the git history).

#### RES-05 — state-changing `GET` route not covered by the CSRF Origin/Referer guard — **MEDIUM (only in `lax` mode)**

| Attribute | Value |
|---|---|
| Severity | **Medium** in `lax` mode, **not exploitable** in the default `strict` mode |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-352: Cross-Site Request Forgery |
| CVSS | 4.3 (`AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N`) |
| Location | `backend/servers/fastapi/api/main.py:102,156`; `backend/servers/fastapi/api/v1/ppt/endpoints/images.py:94-109` |

**Description.** `STATE_CHANGING_METHODS = frozenset({"POST","PUT","PATCH","DELETE"})` (`main.py:102`) and the guard short-circuits for every other method (`:156`). `GET /api/v1/ppt/images/generate` performs `sql_session.add(image)` + `await sql_session.commit()` (`images.py:106-107`) — a genuine state change behind a GET. With the default `SameSite=Strict` the browser does not attach the session cookie to a cross-site navigation, so the route is not reachable cross-site. With the opt-in `SDLC_SESSION_COOKIE_SAMESITE=lax`, a cross-site **top-level navigation** does carry the cookie and the guard does not fire.

**Remediation (report only).** Convert the route to `POST` (preferred), or extend the guard's method set to include `GET` for routes that mutate state.

#### RES-06 — the middleware-order comment in `main.py` is inverted — **INFORMATIONAL**

`backend/servers/fastapi/api/main.py:151-152` states: *"It is registered BEFORE CORSMiddleware so the 403 response still carries the CORS headers."* Because Starlette's `add_middleware` inserts at index 0 (`starlette/applications.py:104-107`) and the stack is built by wrapping in reverse (`:74-83`), the middleware registered first is the **outermost**, so `csrf_origin_guard_middleware` is in fact **inner** relative to `CORSMiddleware`. The security outcome is unaffected (an outer CORSMiddleware post-processes the inner 403 and adds ACAO only for allow-listed origins), but the rationale in the comment is wrong and will mislead the next maintainer. Fix by swapping the comment (or by explicitly documenting the real order).

#### RES-07 — `FASTAPI_ALLOWED_ORIGINS` is not set in any deployment configuration — **INFORMATIONAL (regression risk)**

The hardening replaced a permissive wildcard with an allowlist, but the repository ships **no** value for `FASTAPI_ALLOWED_ORIGINS` (grep across `*.yml`, `*.conf`, `Dockerfile*`, `.env*` => 0 hits), so the loopback dev fallback (`main.py:89-94`) is what every deployment gets. The browser/web runtime is unaffected (same-origin, `backend/servers/nextjs/utils/api.ts:46-58,70-75`), but the Electron runtime calls the FastAPI origin directly (`api.ts:71-73`) and its renderer origin is not in the fallback list — a potential UI breakage that I could **not** verify (see section E). Set the variable explicitly in every deployment profile and document the Electron renderer origin.

### D. Is HIGH-01 still exploitable in the current source?

**Short answer: not in its original unauthenticated form; yes, with a valid session.**

| Original attack step | Status today | Evidence |
|---|---|---|
| 1. Any local process (no credentials) POSTs to `/api/mcp-servers` | **BLOCKED** — 401 | `HttpRouteRegistrar.ts:121-122`; `sa4e-session-guard.ts:21-29`; proven by `mcp-config-routes.auth.it.test.ts:76-95` (passing) and by the independent Hono wildcard experiment (section F, command 5). |
| 2. The write is persisted to `.code-intel/orchestration.json` | **BLOCKED for that route** | `McpConfigService.ts:135-147` now rejects a non-allowlisted command with HTTP 400 before `writeConfig` (`:82-83`). |
| 3. The child receives the complete parent environment | **BLOCKED** | `TransportFactory.ts:19-23` -> `buildChildEnv` (`child-env.ts:54-65`); parent secrets are no longer copied. |
| 4. The malicious child is re-spawned on every backend restart | **NOT BLOCKED** | `McpServerConfigLoader.ts:25-28,39-62,64-77` performs no validation; `McpClientManager.ts:45-56` spawns whatever is stored. |
| 5. Equivalent writes through the other two configuration APIs | **NOT BLOCKED** | `server-handlers.ts:39-41,75-94,116-148` (no allowlist, no permission check) and `mcp-crud.ts:21-43,50-58,117-129,132-157` (no allowlist, immediate spawn). |
| 6. Allowlist bypass through `config.env` | **NOT BLOCKED** | `child-env.ts:54-65`; empirically proven (section F, commands 8-9). |

**Preconditions for the residual High rating**

1. **Authenticated** attacker: any live session of the Hono backend is enough for path 5a (`/api/sa4e-215/mcp/servers` — session only, no permission) and for path 6 (`/api/mcp-servers` + `config.env.PATH`). For path 5b (`/api/admin/mcp/servers`) the attacker additionally needs the `MCP_MANAGE` permission.
2. **Local reachability**: the backend HTTP listener binds `127.0.0.1` (`backend/src/server/HttpServer.ts:47-51`), so the attacker must be on the same host (or able to reach that port through a local tunnel/proxy).
3. **Persistence**: the malicious entry survives restarts (RES-02), so a single successful write is enough.
4. **Escalation condition (unchanged from the previous review):** if any deployment changes the listener bind address away from loopback, the residual becomes remotely reachable (AV:A) and the score rises accordingly.

**What a legitimate operator can still do** (no functional lock-out found): configure `npx`/`uvx`/`node`/`python` stdio servers with ordinary arguments such as `npx -y @modelcontextprotocol/server-filesystem` — the shipped integration test `mcp-config-routes.auth.it.test.ts:103-111,175-178` asserts exactly this and it passes. The only functional restrictions introduced are (a) a non-allowlisted executable is rejected, (b) `-c`/`bash`-style arguments are rejected, and (c) `config.env` may no longer carry a path separator in the **key** (values are unrestricted).

### E. Residual risks and limitations of this verification

| # | Limitation | Why |
|---|---|---|
| L-1 | **No dynamic test of the FastAPI middleware/CORS behaviour.** The 8 `TestClient`-based tests of the two new FastAPI test files could not run in this workspace: the local interpreter has **fastapi 0.110.0** with **starlette 1.7.0**, and `FastAPI()` raises `TypeError: Router.__init__() got an unexpected keyword argument 'on_startup'` (fastapi 0.110 expects starlette <0.38). This is an **environment/version mismatch in the sandbox**, not a defect in the fix. The 4 pure-function SameSite tests in the same file passed. | `python -m pytest tests/unit/test_cors_allowlist.py tests/unit/test_session_cookie_samesite.py -q` -> 8 failed / 4 passed; all 8 failures share the same `on_startup` TypeError (section F, command 7). The CORS and Origin-guard behaviour was therefore verified **by source reading**, not by execution. |
| L-2 | **The Electron renderer origin could not be determined.** `backend/servers/nextjs/` in this snapshot has no `package.json` and no Electron main process is present, so I could not determine whether the renderer loads from `file://` (`Origin: null`) or from a loopback port. RES-07 therefore stays a **risk statement, not a confirmed defect**. | Repository snapshot does not contain the Electron packaging. |
| L-3 | **The `PATH`-hijack experiments were executed outside the repository**, in the OS temp directory, using a copy of `node.exe` renamed to `node.exe`/`mytool.exe`. They prove the *mechanism*; they were **not** run against the running application and did not touch any repository file. | Hard constraint: no modification of production code, no exploitation of the deployed app. |
| L-4 | **No runtime verification that the running backend actually serves the hardened routes** (no live instance was started, no request was sent to a running app). All route-level conclusions are from the source plus the Hono routing experiment and the shipped integration test, which builds the **real** `createConfiguredApp` stack. | No running instance was available/allowed to be started; the shipped test already exercises the real middleware stack and the real admin SQLite DB. |
| L-5 | **No dependency CVE scan** was performed in this re-review (same scope limitation as the 2026-11-27 pass). Versions observed: `hono@4.13.16`, `@modelcontextprotocol/sdk@1.32.1`, `fastapi@0.110.0`, `starlette@1.7.0` (local env). | Out of scope for this verification pass. |
| L-6 | **`mcp_servers` table contents / `.code-intel/orchestration.json` in this workspace were not audited** for pre-existing malicious entries. If such an entry exists it would be spawned on the next backend start (RES-02). | The live data directories are outside the audited scope and may contain operator data. |
| L-7 | The `/mcp` transport's `apiKeyAuth` remains **fail-open when `CODE_INTEL_API_KEY` is unset** (`backend/src/server/middleware/api-key-auth.ts:19,50-53`). This is **pre-existing** and untouched by fix #9, but it is the reason the `/mcp` surface is not equivalent to the newly hardened `/api/mcp-servers` surface. | Pre-existing behaviour, recorded as an unchanged observation only. |

### F. Commands executed (read-only inspection + non-mutating tests)

| # | Command | Working directory | Result |
|---|---|---|---|
| 1 | `git status --short | Measure-Object -Line` | repo root | 949 pre-existing modified/untracked entries (the working tree was already dirty before this review; **none** of them were touched) |
| 2 | `(Get-Content documents/SECURITY-REPORT.md).Count` | repo root | **735** lines before the append |
| 3 | `git log --oneline -8` / `git diff --stat -- <fix #9 files>` | repo root | fix #9 = 5 modified files + 9 new untracked files (listed in command 11) |
| 4 | `git status --porcelain --untracked-files=all | Select-String 'SA4E-445|sa4e-session-guard|McpCommandAllowlist|child-env|mcp-config-routes.auth|cors_allowlist|samesite'` | repo root | identified the exact fix #9 file set, incl. `backend/src/server/middleware/sa4e-session-guard.ts`, `backend/src/modules/orchestration/McpCommandAllowlist.ts`, `backend/src/modules/orchestration/health/child-env.ts`, 3 new test files and 2 new FastAPI test files |
| 5 | `node -e "<Hono wildcard experiment>"` | repo root | `app.use('/api/mcp-servers/*', mw)` executes for `GET /api/mcp-servers` (200, guard header present), `POST /api/mcp-servers` (200, guard header present), `GET /api/mcp-servers/foo` (200, guard header present) and `GET /api/mcp-servers/` (404, guard header present). **The bare path IS matched.** |
| 6 | `node -e "<Hono /mcp/* experiment>"` | repo root | `app.use('/mcp/*', mw)` executes for `/mcp` (200, guard header present) -> the MCP transport keeps its pre-existing `apiKeyAuth` coverage and is unaffected by the new guards |
| 7 | `npx vitest run src/modules/orchestration/__tests__/McpCommandAllowlist.test.ts src/modules/orchestration/health/__tests__/child-env.test.ts src/server/routes/__tests__/mcp-config-routes.auth.it.test.ts` | `backend/` | **3 files / 27 tests PASSED** (16.8 s) — includes the 401 assertions for the bare path and the 400 assertion for a non-allowlisted command |
| 8 | `python -m pytest tests/unit/test_cors_allowlist.py tests/unit/test_session_cookie_samesite.py -q` | `backend/servers/fastapi/` | **8 failed, 4 passed** — all 8 failures are `TypeError: Router.__init__() got an unexpected keyword argument 'on_startup'` (sandbox has fastapi 0.110.0 + starlette 1.7.0, incompatible). The 4 passing tests are the pure-function SameSite assertions (default `strict`, shared clear policy, env-gated `lax`, unknown value -> `strict`). **No source file was modified; the only artefact is pytest's self-ignored `.pytest_cache/`** (`git status --porcelain -- backend/servers/fastapi/.pytest_cache` -> empty) |
| 9 | `node path-hijack-check.cjs` (throw-away script in the OS temp dir) | `%LOCALAPPDATA%/Temp/opencode` | `spawnSync('mytool', [...], { env: { PATH: <tmp> } })` -> **status 0**, the planted binary ran -> Node resolves a bare executable via the **child's** `PATH` |
| 10 | `node mcp-path-hijack-check.cjs` (throw-away script, real `@modelcontextprotocol/sdk@1.32.1`) | `%LOCALAPPDATA%/Temp/opencode` | `StdioClientTransport({ command: 'node', env: { PATH: <tmp> } })` -> the **planted** `node.exe` executed and wrote the marker `HIJACK_OK:config-env-path-was-used` -> RES-01 proven end-to-end through the real transport |
| 11 | `grep "process.env" backend/src/modules/orchestration` / `grep "validateMcpCommand|McpCommandAllowlist" backend/src` / `grep "mcp_servers" backend/src` / `grep "allow_origins|CORSMiddleware|allow_credentials" backend/servers/fastapi` / `grep "ROUTER.(get|post|put|delete|patch)(" backend/servers/fastapi/api/v1` / `grep "NEXT_PUBLIC_FAST_API" .` | repo root | no full-env copy left in the stdio path; `validateMcpCommand` used in exactly one production site; three `mcp_servers` write paths identified; no wildcard CORS left; the state-changing GET at `images.py:94` identified |
| 12 | `Get-ChildItem -Recurse -Force -File | Where LastWriteTime > (Get-Date).AddMinutes(-75)` | repo root | the only in-repo artefact touched during this review is pytest's self-ignored `.pytest_cache/`; the `extension/src/pi-workflow/peer/*` files with timestamps 00:08-00:32 belong to a concurrent agent and were not touched by me |
| 13 | `git check-ignore -v backend/servers/fastapi/.pytest_cache` + `git status --porcelain -- backend/servers/fastapi/.pytest_cache` | repo root | `check-ignore` exit 1 (not listed in `.gitignore`) but the directory ships its own `.pytest_cache/.gitignore` (`*`), and `git status` reports **nothing** for it -> no git-visible change |

**No write, patch, commit, add, stash, checkout, restore or clean command was executed at any point.**

### G. Final recommendation table — what must still be fixed

| Priority | Item | Severity | Effort | Finding / location | Required action |
|---|---|---|---|---|---|
| 1 | **`config.env` may override `PATH` and loader variables, defeating the command allowlist** | High | Low | RES-01 — `backend/src/modules/orchestration/health/child-env.ts:54-65` | Add a reserved-key denylist (`PATH`, `NODE_PATH`, `NODE_OPTIONS`, `LD_PRELOAD`, `PYTHONPATH`, `PYTHONSTARTUP`, `COMSPEC`, `PATHEXT`, ...) and refuse to let an override replace a key already present in `SAFE_ENV_KEYS`. |
| 2 | **Allowlist enforced on only 1 of 3 configuration write paths; persisted configs never re-validated** | High | Medium | RES-02 — `server-handlers.ts:39-41,75-94,116-148`; `mcp-crud.ts:21-43,50-58,117-129,132-157`; `McpServerConfigLoader.ts:25-28,39-62,64-77` | Extract one shared validator and call it from all three write paths **and** from the startup loader; quarantine + log any persisted entry that is not on the allowlist. |
| 3 | **No permission check on `/api/mcp-servers/*`** (Viewer/Developer sessions can manage MCP servers) | Medium | Low | RES-03 — `HttpRouteRegistrar.ts:121-122`; `sa4e-session-guard.ts:21-29` | Require `MCP_MANAGE` (and the `allowedServers` scope, mirroring `mcp-crud.ts:74-75`) in the route group or in the guard. |
| 4 | **State-changing `GET` route not covered by the CSRF guard** | Medium (lax mode only) | Low | RES-05 — `backend/servers/fastapi/api/main.py:102,156`; `api/v1/ppt/endpoints/images.py:94-109` | Convert `GET /api/v1/ppt/images/generate` to `POST`; or extend `STATE_CHANGING_METHODS`; or drop the `lax` escape hatch entirely. |
| 5 | **URL-based MCP transports accept any host (SSRF to loopback/internal services)** | Low | Medium | RES-04 — `McpConfigService.ts:135-147`; `TransportFactory.ts:13-17` | Validate the URL scheme and resolved IP against an allowlist (reuse the existing `validateExternalUrlResolved` pattern). |
| 6 | **`FASTAPI_ALLOWED_ORIGINS` is not set in any deployment configuration** | Informational | Low | RES-07 — `backend/servers/fastapi/api/main.py:105-115` | Set the variable in every deployment profile (dev, staging, prod, Electron) and document the Electron renderer origin. |
| 7 | **Inverted middleware-order comment** | Informational | Trivial | RES-06 — `backend/servers/fastapi/api/main.py:151-152` | Correct the comment to state that the CSRF guard is **inner** relative to `CORSMiddleware`. |
| 8 | **Acceptance criterion still open: the backend HTTP listener must bind loopback** | High if violated | Low | `backend/src/server/HttpServer.ts:47-51` | Keep the loopback bind; if a routable bind is ever required, re-score HIGH-01 as remote and add network policy + auth. |
| 9 | **Regression test for the FastAPI CORS / CSRF behaviour is currently unrunnable in the sandbox** | Informational | Low | section F, command 7 | Pin `starlette<0.38` in the FastAPI test environment (or upgrade fastapi) so `test_cors_allowlist.py` and `test_session_cookie_samesite.py` can execute in CI. |
| 10 | **Audit trail for MCP configuration changes** | Informational | Low | `backend/src/modules/orchestration/McpConfigService.ts:84,102,115` | Log actor, server name, command hash and timestamp for every CRUD/reconnect (carried over from the previous review; the file-based service currently logs only the server name). |

**Accepted as-is (no action required)**

| Item | Severity | Rationale |
|---|---|---|
| MED-01 — FastAPI wildcard CORS | Informational (0.0) | Fixed; exact-match allowlist, no wildcard methods/headers, safe loopback fallback. |
| MED-02 — full parent env inherited by MCP children | Informational (0.0) | Fixed; 13-key allowlist + explicit overrides; parent secrets no longer leak. |
| INFO-01 — global crash guard | Informational (0.0) | Unchanged; deliberate reliability decision, no verified exploit path. |

### H. Self-check

| Check | Result |
|---|---|
| Every claim anchored in the CURRENT source with a `file:line` that exists | ✅ |
| KB/memory used only to enumerate what to check, never as a finding source | ✅ (`mem_search` for SA4E-445 returned *No knowledge found*) |
| All 5 findings re-scored with a CVSS vector and a written rationale | ✅ (section A) |
| All 4 claimed fixes verified claim-by-claim (not taken on trust) | ✅ (section B, 34 sub-claims) |
| The "jwtAuthStrict may allow ANONYMOUS" premise tested and found false | ✅ (B.1) |
| The bare-path wildcard question tested empirically, not inferred | ✅ (Hono experiment + shipped integration test) |
| `/mcp` transport confirmed unaffected | ✅ (B.1) |
| Allowlist gaps hunted as instructed (`config.env`, UPDATE path, startup path, URL transport, parallel write paths) | ✅ (B.2, RES-01/02/04) |
| New issues / regressions listed with severity and `file:line` | ✅ (section C: RES-01 … RES-07) |
| Explicit statement on whether HIGH-01 remains exploitable + preconditions | ✅ (section D) |
| Verification limitations stated honestly (including the FastAPI test-environment failure) | ✅ (section E) |
| Exact commands + results recorded | ✅ (section F) |
| No source, test or config file modified | ✅ |
| No `git commit` / `add` / `stash` / `checkout --` / `restore` / `clean` executed | ✅ (read-only `git status` / `git log` / `git diff --stat` only) |
| All changes left uncommitted | ✅ (the appended report section is uncommitted) |
| **Only file written: `documents/SECURITY-REPORT.md`** | ✅ (plus two throw-away scripts in `%LOCALAPPDATA%/Temp/opencode`, outside the repository, and pytest's self-ignored `.pytest_cache/`) |

---

*End of the 2026-11-28 re-review section. The 2026-11-27 section above is left untouched as the audit trail.*

---

## Re-review 2026-11-28 #2 — SA4E-445 fix #9 gap (a) closure verification (RES-01 … RES-07)

> **Scope of this re-review:** independently verify, against the CURRENT source tree, that the residual findings **RES-01 … RES-07** left open by the first re-review (2026-11-28, lines 738–1086 of this file) are genuinely closed by the J8 / J9 / J10 dev passes; re-score the five original findings; and record every residual or newly-exposed issue.
>
> **Evidence rule (unchanged):** every claim below is anchored in the current source with a `file:line` that I personally verified. KB/memory was used only to enumerate what to check (both `mem_search` calls returned *No knowledge found*) — never as a finding source. Four isolated runtime experiments were executed **outside the repository** in `%LOCALAPPDATA%/Temp/opencode` against throw-away binaries; they touched no repository file. No exploit was run against a running application and no long-lived server was started.
>
> **Line count of this file before the append: 1086** (measured with `(Get-Content documents/SECURITY-REPORT.md).Count`).
>
> **Working-tree state before the append:** 982 modified/untracked entries (unchanged at the end of this review — see section H).

### A. Verdict table

#### A.1 RES-01 … RES-07 + EXTRA — closure verdicts

| ID | Finding | Severity before | Verdict now | Severity after | CVSS vector + score (residual) | One-line rationale |
|---|---|---|---|---|---|---|
| **RES-01** | `config.env` can override `PATH` and loader variables, defeating the command allowlist | High (7.8) | **CLOSED** | **Closed — 0.0 residual** | n/a (the defect no longer exists) | A 21-name deny-list is enforced **case-insensitively** at *both* the config-validation layer (HTTP 400) and the spawn layer (fail-closed throw); empirically the planted `node.exe` **did not run** through the production spawn path. |
| **RES-02** | The allowlist was enforced on 1 of 3 write paths; persisted configs were never re-validated | High (7.8) | **CLOSED** | **Closed — 0.0 residual** | n/a | One shared validator (`validateMcpServerConfig`) is called by **all 3** write paths, by the startup loader (invalid entries are **skipped**, never connected) and by `McpClientManager.connectServer` (defence in depth); no 4th write path exists. |
| **RES-03** | No role/permission check on `/api/mcp-servers/*` (authentication without authorization) | Medium (5.2) | **PARTIALLY CLOSED** | **Low (4.4)** | `AV:L/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:N` | The **permission** dimension is closed (viewer → 403, dev → GET 200 / POST 403) and the guard fails closed; the **scope** dimension (`roleData.allowedServers`) and the project dimension are **not** enforced on the two new surfaces. |
| **RES-04** | URL-based MCP transports accept any host/scheme (backend-initiated SSRF) | Low (3.8) | **PARTIALLY CLOSED** | **Low (3.3)** | `AV:L/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:N` | Scheme + host policy is real and covers every claimed category (link-local / metadata / ULA / RFC1918 always or opt-in blocked, hex / decimal / short / IPv4-mapped loopback all normalised to the *loopback* class); **loopback is still allowed by default** and the validator is **synchronous (no DNS resolution)** ⇒ DNS-rebinding residual. |
| **RES-05** | State-changing `GET` route not covered by the CSRF Origin/Referer guard | Medium (4.3, `lax` mode only) | **CLOSED** | **Closed — 0.0 residual for the GET gap** | n/a | The `STATE_CHANGING_METHODS` constant is **deleted**; in `lax` mode the guard now applies to **every** HTTP method; `strict` mode is unchanged and a request with no Origin/Referer is still allowed (by design). |
| **RES-06** | The middleware-order comment in `main.py` is inverted | Informational (0.0) | **PARTIALLY CLOSED** | **Informational (0.0)** | n/a | The **enumerated runtime order and the CORS-outer / CSRF-inner conclusion are now correct** and are pinned by a passing test + my own runtime dump — but the explanatory clause still asserts *"the FIRST registered middleware is the OUTERMOST one"*, which is **still inverted**. |
| **RES-07** | `FASTAPI_ALLOWED_ORIGINS` is not set in any deployment configuration | Informational (0.0) | **PARTIALLY CLOSED** | **Informational (0.0)** | n/a | `.env.example` documents both variables, both compose files carry `FASTAPI_ALLOWED_ORIGINS`, the startup WARNING fires and the app boots with the safe default — but **there is still no FastAPI deployment manifest in this repository**, so the finding is only mitigated by an operator template. |
| **EXTRA** | *(not a RES-xx finding)* Interpreter inline-eval flags are denied | n/a (new hardening) | **CLOSED** *(with an accepted residual)* | **Informational (0.0)** | n/a | `-e`, `--eval`, `-p`, `--print` are denied (verified); `-m` / `--require` / `-r` remain allowed — which adds nothing, because `node <script>` / `python <script>` are already arbitrary-code capable. |

#### A.2 Re-scored original findings

| ID | Finding | Status after fix #9 | Status after this pass | Original vector | New vector | New score | Why the score moved |
|---|---|---|---|---|---|---|---|
| **HIGH-01** | Unauthenticated local MCP config write → arbitrary stdio command execution + secret disclosure | PARTIALLY FIXED (High) | **FIXED as an authorization bypass** / residual role capability accepted | `AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H` | `AV:L/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H` | **6.7 (Medium)** | `PR:L → PR:H`: RES-03 closed the *authentication-without-authorization* gap — a write now needs a **live session AND the `MCP_MANAGE` permission** (a role that is effectively administrative, since managing MCP servers means running third-party code). The *outcome* (arbitrary code as the backend account) is still reachable by that role through `npx -y <pkg>` / `node <script>`, but that is the **documented purpose** of the role, not a bypass. **If `MCP_MANAGE` is granted to principals who must not execute code, re-score as High (7.8) and treat it as Critical in a container/service deployment.** |
| **MED-01** | FastAPI CORS allowed any origin together with credentials | FIXED (Informational) | **UNCHANGED — Informational** | `AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N` (6.5) | n/a — fixed | **0.0** | No wildcard origin remains; exact-match allowlist; no wildcard methods/headers; the safe local fallback still boots. |
| **MED-02** | Child MCP processes inherited the complete parent environment | FIXED (Informational) | **UNCHANGED — Informational** (further hardened) | `AV:L/AC:L/PR:N/S:U/C:H/I:N/A:N` (6.2) | n/a — fixed | **0.0** | Parent secrets are still not copied; `NODE_PATH` was additionally **removed** from the forwarded allowlist (11 safe keys remain). |
| **LOW-01** | Session cookie used `SameSite=Lax` without an explicit CSRF token defence | PARTIALLY FIXED (Medium 4.3) | **PARTIALLY FIXED — Low (4.3) in `lax` mode, 0.0 in the default `strict` mode** | `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N` | `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N` | **4.3** | The vector is **unchanged** but the exploitable window **narrowed**: the guard now covers every method, so the residual is no longer "any cross-site GET" but only a cross-site **top-level navigation whose initiator sets `Referrer-Policy: no-referrer`** (browser sends neither `Origin` on a GET navigation nor `Referer` when suppressed) hitting a state-changing GET route. See **NEW-04**. With the default `SameSite=Strict` the cookie is not sent cross-site at all ⇒ **0.0**. |
| **INFO-01** | Global crash guard intentionally keeps the Node process alive after uncaught exceptions | UNCHANGED (Informational) | **UNCHANGED — Informational** | 0.0 | 0.0 | **0.0** | `backend/src/index.ts:149-162` is byte-for-byte the same crash-guard block as in the previous review. |

**Overall risk rating after this pass: Medium** (down from **High** after the first re-review).

| Severity | Re-scored original findings (A.2) | Residual / new issues (section C) |
|---|---:|---|
| Critical | 0 | 0 |
| High | 0 | 0 |
| Medium | 1 (HIGH-01, re-scored 6.7) | 2 (NEW-01 env-secret disclosure, NEW-02 cross-project BOLA) |
| Low | 1 (LOW-01 residual, `lax` mode only) | 3 (RES-03 scope residual 4.4, RES-04 / DNS rebinding 3.3, NEW-04 no-referrer CSRF 4.3) |
| Informational | 3 (MED-01, MED-02, INFO-01) | 4 (RES-06 comment inversion, RES-07 deployment-manifest gap, NEW-03 `npx`/`node`/`python` arbitrary-code capability, NEW-05 non-exhaustive env deny-list, NEW-06 loader observability) |

> **Correction to a number published in the previous section.** The previous re-review published **7.7** for `AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H`. The CVSS v3.1 base score for that vector is **7.8** (Impact 5.8731 + Exploitability 1.8346 = 7.7077 → roundup 7.8). The *vector* was correct; only the arithmetic was off by one decimal. This section uses the calculator values; the earlier section is left untouched as the audit trail.

### B. Per-finding verification (claim by claim)

> Every row below is anchored in the **current** source tree. The empirical rows (marked **[measured]**) come from the throw-away scripts listed in section G; those scripts live **outside** the repository in `C:\Users\ASUS\AppData\Local\Temp\opencode\` and touch no repository file. KB/memory was used only to enumerate what to check, never as a finding source.

#### B.1 RES-01 — loader / interpreter deny-list for `config.env` — **CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | A deny-list module with the 21 claimed names exists | CONFIRMED | `backend/src/modules/orchestration/McpEnvPolicy.ts:27-49` — `MCP_ENV_DENYLIST` holds exactly 21 entries: PATH, PATHEXT, NODE_OPTIONS, NODE_PATH, LD_PRELOAD, LD_LIBRARY_PATH, DYLD_INSERT_LIBRARIES, DYLD_LIBRARY_PATH, PYTHONSTARTUP, PYTHONPATH, PYTHONHOME, PERL5LIB, RUBYOPT, RUBYLIB, COMSPEC, SHELL, BASH_ENV, ENV, CDPATH, JAVA_TOOL_OPTIONS, _JAVA_OPTIONS. |
| 2 | Matching is case-insensitive (Windows env vars are) | CONFIRMED | `McpEnvPolicy.ts:61` builds `DENIED_KEYS` from `key.toUpperCase()`; `:69-71` `isDeniedEnvKey` compares `String(key).toUpperCase()`. **[measured]** `isDeniedEnvKey("Path") = true`. |
| 3 | Malformed keys are rejected, not silently dropped | CONFIRMED | `McpEnvPolicy.ts:52` `ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/`; `:87-90` adds an "Invalid environment variable name" violation; `:104-106` throws the same in `assertSafeChildEnv`. **[measured]** `isValidEnvKey(" PATH") = false`. |
| 4 | Enforced at the HTTP validation layer (400) | CONFIRMED | `McpServerConfigValidator.ts:38` calls `validateMcpEnv(config.env)`. The 400 responses are produced by `mcp-servers-config.ts:18-23` (SA4E-215), `mcp-crud-shared.ts:18-22` (admin CRUD) and `McpConfigService.ts:78-81` (file-based, `ConfigError(400, 'Validation failed', errors)`). |
| 5 | Enforced **again** at the spawn layer, fail-closed | CONFIRMED | `health/child-env.ts:55-63` — `buildChildEnv` calls `assertSafeChildEnv(overrides)` at `:58` **before** any value is handed to the OS; `McpEnvPolicy.ts:102-114` throws on a denied key, a non-string value or a malformed key. The only stdio spawn site is `TransportFactory.ts:19-23`. |
| 6 | `PATH` is still forwarded from the parent but is **no longer overridable** | CONFIRMED | `child-env.ts:24` keeps `PATH` in `SAFE_ENV_KEYS`; `child-env.ts:58` rejects the override before the merge at `:60-62`. **[measured]** `built.PATH === parent PATH` -> `true` (the parent value survives, unmodified). |
| 7 | `NODE_PATH` is no longer forwarded from the parent | CONFIRMED | `child-env.ts:23-35` — `SAFE_ENV_KEYS` now has **11** entries (PATH, HOME, USERPROFILE, SYSTEMROOT, TEMP, TMP, APPDATA, LOCALAPPDATA, LANG, LC_ALL, TZ); `NODE_PATH` is gone (it was present in the previous review). **[measured]** `built.NODE_PATH = undefined`, `"NODE_PATH" in SAFE_ENV_KEYS: false`. |
| 8 | **End-to-end**: the planted `node.exe` no longer runs through the production path | CONFIRMED | **[measured]** The *raw* SDK is still hijackable (`marker exists after raw SDK run: true HIJACK_OK:planted-binary-ran`), but the *production* path is not: `createTransport('planted', { command:'node', args:['-e', MARKER_CODE], env:{ PATH: PLANTED } })` -> `createTransport threw: Environment variable may not be overridden by an MCP server config: PATH` and, with a clean marker, `marker after createTransport: false`. The planted binary **did not run**. |
| 9 | Bypass attempts — case variants of a denied name | CONFIRMED (all blocked) | **[measured]** `PATH`, `Path`, `path`, `PaTh`, `NODE_OPTIONS`, `node_options`, `Node_Options`, `NODE_PATH`, `node_path`, `LD_PRELOAD`, `ld_preload`, `PYTHONSTARTUP`, `COMSPEC`, `PATHEXT` -> every one of them throws in `buildChildEnv` **and** produces a violation in `validateMcpEnv`. |
| 10 | Bypass attempts — whitespace-padded key | CONFIRMED (blocked, as a malformed name) | **[measured]** `" PATH"`, `"PATH "` and `"\tPATH"` -> `Invalid environment variable name` from both layers. The key never reaches the OS, so the Windows "trailing space is trimmed" quirk cannot be used. |
| 11 | The `NODE_OPTIONS` loader vector | CONFIRMED (blocked) | **[measured]** `NODE_OPTIONS` / `node_options` / `Node_Options` are all denied, so `NODE_OPTIONS=--require <file>` cannot be injected through `config.env`. |
| 12 | Names that are **not** on the list are still accepted | CONFIRMED (accepted — residual NEW-05) | **[measured]** `PYTHONINSPECT`, `NODE_REPL_EXTERNAL_MODULE`, `LD_AUDIT`, `PYTHONWARNINGS`, `PYTHONEXECUTABLE`, `npm_config_registry` and `NODE_TLS_REJECT_UNAUTHORIZED` all pass both layers. See NEW-05. |
| 13 | The 400 body does not echo the denied **value** | CONFIRMED | **[measured]** With `env = { PATH: 'C:/attacker/bin', MY_SERVER_TOKEN: 'SUPER_SECRET_ENV_VALUE' }` and `args = ['--token=SUPER_SECRET_ARG_VALUE', 'C:/Users/me/.ssh/id_rsa']` the violation summary is `env: Environment variable may not be overridden by an MCP server config: PATH`. It contains **no** argument value, **no** argument path, **no** denied env value and **no** non-denied env value (`McpEnvPolicy.ts:75` emits only the key name). |

**Verdict B.1: CLOSED.** The deny-list is enforced at both the validation layer (HTTP 400) and the spawn layer (fail-closed throw), it is case-insensitive, malformed keys are rejected, `NODE_PATH` is no longer inherited, and the planted-binary technique from the first re-review is **reproduced against the raw SDK but NOT against the production path** — the child never executed.

#### B.2 RES-02 — one validator for every configuration path — **CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | One shared validator exists | CONFIRMED | `backend/src/modules/orchestration/McpServerConfigValidator.ts:31-40` — `validateMcpServerConfig(config)` runs the URL policy (`:36`), the command allowlist (`:37`) and the env deny-list (`:38`); `:33-35` rejects a config with neither `url` nor `command`. |
| 2 | Write path A — file-based `/api/mcp-servers` (CREATE) | CONFIRMED | `McpConfigService.ts:78-81` calls `validateConfig` **before** `writeConfig` at `:83`; `:139-141` delegates `validateConfig` straight to the shared validator. |
| 3 | Write path A — file-based `/api/mcp-servers` (UPDATE, merged config) | CONFIRMED | `McpConfigService.ts:95-99` — `merged = { ...existing, ...serverConfig }` then `validateConfig(merged)` before `writeConfig` at `:100-101`. A PUT that only changes `args` is validated against the merged command. |
| 4 | Write path B — SA4E-215 `POST /api/sa4e-215/mcp/servers` | CONFIRMED | `mcp-servers-create.ts:34-36` calls `configViolationResponse`, which runs the shared validator (`mcp-servers-config.ts:19`). This happens at `:109-110`, **before** the `INSERT INTO mcp_servers` at `mcp-servers-create.ts:83-88`. |
| 5 | Write path B — SA4E-215 `PUT /api/sa4e-215/mcp/servers/:id` | CONFIRMED | `mcp-servers-update.ts:47-50` validates the **merged** config (row + patch, `mcp-servers-config.ts:26-34`) before the `UPDATE mcp_servers SET ...` at `mcp-servers-update.ts:65-67`. |
| 6 | Write path C — admin `POST /api/admin/mcp/servers` | CONFIRMED | `mcp-crud-create.ts:38-41` calls `mcpConfigViolation` -> shared validator (`mcp-crud-shared.ts:19`) **before** the `INSERT` at `mcp-crud-create.ts:77-79` and **before** the immediate `connectServer` at `mcp-crud-create.ts:92`. |
| 7 | Write path C — admin `PUT /api/admin/mcp/servers/:id` | CONFIRMED | `mcp-crud-update.ts:62-66` validates the merged config before the `UPDATE` at `:80` and before the reconnect/disconnect at `:93` / `:113`. |
| 8 | The startup loader **skips** an invalid persisted entry and never connects it | CONFIRMED | `McpServerConfigLoader.ts:55-63` — `accept()` returns `null` and logs `'Skipping invalid persisted MCP server config (not connected)'` when `validateMcpServerConfig` returns violations; applied to the file source at `:85` and to the DB source at `:101`. A skipped entry is never pushed into the returned array, so `loadAll()` (`:36-39`) never yields it to `McpClientManager.initializeAll()` (`:46-57`). |
| 9 | Defence in depth at connect time | CONFIRMED | `McpClientManager.ts:103` — `assertConnectableMcpServerConfig(name, config)` throws (`McpServerConfigValidator.ts:94-99`) **before** `createTransport` at `McpClientManager.ts:105`. |
| 10 | **No fourth write path exists** | CONFIRMED | `grep "INSERT INTO mcp_servers\|UPDATE mcp_servers\|DELETE FROM mcp_servers\|orchestration.json" backend/src` returns exactly **6** SQL statements in **3 logical write paths** (`mcp-servers-create.ts:84`, `mcp-servers-update.ts:66`, `mcp-servers-delete.ts:26`, `mcp-crud-create.ts:78`, `mcp-crud-update.ts:80`, `mcp-crud-delete.ts:44`) plus the file writer `McpConfigService.ts:126-133` (guarded at `:78` / `:96`). `McpServerConfigRepository.ts` is **read-only** (no INSERT/UPDATE/DELETE anywhere in the file — only `SELECT` at `:85` and `:103`). No migration, import, seed or CLI writer exists. |
| 11 | Persisted JSON columns are decoded before the merged-config validation | CONFIRMED | `McpServerConfigValidator.ts:76-88` `decodeStoredMcpConfig` (used at `mcp-servers-config.ts:27` and `mcp-crud-update.ts:23`). **[measured]** `decodeStoredMcpConfig({ url:'https://a.test', command:'npx', args:'["-y","pkg"]', env:'{"A":"B"}' })` -> `{"url":"https://a.test","command":"npx","args":["-y","pkg"],"env":{"A":"B"}}`; malformed JSON degrades to empty arrays/objects instead of throwing (`:53-55`, `:67-69`). |
| 12 | Validator edge cases | CONFIRMED | **[measured]** `neither url nor command` -> `Either url or command is required`; `both url and command` -> **ACCEPTED** (see NEW-07); `both + unsafe url` -> the URL violation is still raised. |

**Verdict B.2: CLOSED.** All three write paths validate with the **same** validator, the startup loader quarantines invalid persisted entries, `connectServer` refuses an invalid config, and the enumeration finds no fourth write path.

#### B.3 RES-03 — role / permission check on the MCP configuration APIs — **PARTIALLY CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | A dedicated RBAC guard exists | CONFIRMED | `backend/src/server/middleware/sa4e-permission-guard.ts` (new): `McpPermission = 'MCP_ACCESS' \| 'MCP_MANAGE'` at `:22`. |
| 2 | The method mapping is correct | CONFIRMED | `sa4e-permission-guard.ts:25` `MUTATING_METHODS = new Set(['POST','PUT','PATCH','DELETE'])`; `:86-88` maps a mutating method to `MCP_MANAGE` and every other method (GET/HEAD/OPTIONS) to `MCP_ACCESS`. |
| 3 | The guard **fails closed** | CONFIRMED | `sa4e-permission-guard.ts:49` (empty permission list -> 403), `:50` (permission not present -> 403), `:52-55` (any lookup exception -> 403). A session that cannot be resolved returns 401 via `:65-70`. The 403 body is `{ success:false, error:{ code:'ERR_002', message:'Forbidden: missing permission <perm>' } }` (`:28-33`) — it does not disclose the permission list. |
| 4 | The guard is registered **before** the routes are mounted | CONFIRMED | `HttpRouteRegistrar-middleware.ts:74-83` — `jwtAuthStrict` (:74), `requireSa4eSession` (:75), `requireMcpPermissionForMethod` (:83), all inside `registerMcpServerGuards`, which is called from `registerMiddleware` at `:90`. `HttpRouteRegistrar.ts:43` calls `registerMiddleware(app, logger)` **before** `:46 mountCoreRoutes(app, options, toolRouter)`, and the MCP config routes are mounted inside `mountCoreRoutes` at `HttpRouteRegistrar-routes.ts:48`. The load-bearing order survived the J9 refactor byte-for-byte in intent. |
| 5 | It also covers `/api/sa4e-215/mcp/servers` | CONFIRMED | Not through the wildcard — through a **per-handler** gate: `mcp-servers-create.ts:129`, `mcp-servers-update.ts:93`, `mcp-servers-delete.ts:15`, `mcp-servers-list.ts:31`, `mcp-servers-get.ts:16`, all via `mcp-servers-auth.ts:20-29` -> `checkMcpPermissionForUser` (`sa4e-permission-guard.ts:42-56`). The `MCP_MANAGE` / `MCP_ACCESS` split matches the method mapping. |
| 6 | The seeded groups are exactly as claimed | CONFIRMED | `backend/src/admin/db/schema-seed.ts:44-50` — `grp-admin` = all permissions; `grp-dev` = DASHBOARD_VIEW, KB_READ, KB_WRITE, MCP_ACCESS, SEARCH_EXPLORE, GRAPH_VIEW, ANALYTICS_VIEW (MCP_ACCESS only); `grp-viewer` = DASHBOARD_VIEW, KB_READ, SEARCH_EXPLORE, GRAPH_VIEW, ANALYTICS_VIEW (**no** MCP permission); `grp-mcp-ops` = DASHBOARD_VIEW, MCP_ACCESS, MCP_MANAGE. |
| 7 | Behavioural proof | CONFIRMED | `backend/src/server/routes/__tests__/mcp-config-routes.rbac.it.test.ts:98-133` (passing, section G command 6): viewer POST -> 403, viewer DELETE -> 403, viewer GET -> 403, dev GET -> 200 **and** dev POST -> 403, MCP_MANAGE session POST -> 201 **and** DELETE -> 200, no token -> 401. |
| 8 | **RESIDUAL** — the `allowedServers` scope is **not** enforced on the new surfaces | CONFIRMED (open) | `rejectDisallowedServer` (`mcp-crud-shared.ts:49-55`) reads `roleData.allowedServers` but is called **only** from `mcp-crud-update.ts:161` and `mcp-crud-delete.ts:36`. Neither the SA4E-215 handlers (`mcp-servers-{create,update,delete,list,get}.ts`) nor the `/api/mcp-servers/*` group ever reads `roleData`. A role that is scoped to a subset of servers can still manage **every** server through the two new surfaces. |
| 9 | **RESIDUAL** — the **project** dimension is not enforced on the SA4E-215 surface | CONFIRMED (open) | `mcp-servers-list.ts:15-25,35` takes the `projectId` filter **from the query string** and applies it only if the caller supplies one; `mcp-servers-get.ts:22`, `mcp-servers-update.ts:42,66,82` and `mcp-servers-delete.ts:21,26` query `mcp_servers` by `server_id` alone, with **no** `project_id` predicate and **no** comparison against the caller's own project. => NEW-02. |
| 10 | **RESIDUAL** — the per-server `env` map is returned verbatim | CONFIRMED (open) | `mcp-servers-row.ts:16` returns `env: r.env ? JSON.parse(r.env) : {}`; `mcp-servers-get.ts:27` returns that row to any `MCP_ACCESS` holder. The file-based `GET /api/mcp-servers/:name` does the same via the object spread at `McpConfigRoutes-handlers.ts:49-53`. => NEW-01. |

**Verdict B.3: PARTIALLY CLOSED.** The **permission** dimension is genuinely closed and fails closed, and the method mapping and registration order are correct. The **scope** dimension (`roleData.allowedServers`) and the **project** dimension are **not** enforced on the two surfaces that the fix newly brought under RBAC — see NEW-02.

#### B.4 RES-04 — URL policy for the SSE / streamable-HTTP transports — **PARTIALLY CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | A dedicated URL-policy module exists and is wired in | CONFIRMED | `backend/src/modules/orchestration/McpUrlPolicy.ts` (new); called from `McpServerConfigValidator.ts:36` -> `validateMcpUrl(config.url)`. |
| 2 | Only `http:` / `https:` are accepted | CONFIRMED | `McpUrlPolicy.ts:139-141`. **[measured]** `file:///etc/passwd` -> `URL scheme 'file:' is not allowed`; `ftp://example.com/x` -> `URL scheme 'ftp:' is not allowed`. |
| 3 | Link-local / cloud-metadata / ULA / unspecified are **always** blocked | CONFIRMED | `McpUrlPolicy.ts:73` (169.254.0.0/16), `:78` (`0.0.0.0`), `:84` (`::`), `:86` (fc00::/7), `:87` (fe80::/10) all classify as `blocked`; `:148-150` rejects them unconditionally. **[measured]** `http://169.254.169.254/latest/meta-data/`, `http://[fe80::1]/`, `http://[fc00::1]/`, `http://[::]/` and `http://0.0.0.0/` are all rejected. |
| 4 | RFC1918 is blocked unless the operator opts in | CONFIRMED | `McpUrlPolicy.ts:75-77`, `:126-128` (`SDLC_MCP_ALLOW_PRIVATE_URLS`), `:154-156`. **[measured]** with the toggle off, `http://10.1.2.3/`, `http://172.16.0.5/` and `http://192.168.0.5/` are rejected; with `SDLC_MCP_ALLOW_PRIVATE_URLS=1` they are accepted, while `http://169.254.169.254/` **stays rejected** (the always-blocked class wins). |
| 5 | Loopback is allowed **by default**, with an operator opt-out | CONFIRMED | `McpUrlPolicy.ts:16-19` (documented trade-off), `:121-123` `allowsLoopbackUrls() = !isEnvDisabled(...)`. **[measured]** default `allowsLoopbackUrls() = true`; with `SDLC_MCP_ALLOW_LOOPBACK_URLS=0`, `http://127.0.0.1:3000/mcp`, `http://localhost:3000/mcp`, `http://[::1]/mcp`, `http://[::ffff:127.0.0.1]/mcp` and `http://127.1/mcp` are **all** rejected. The escape hatch works. |
| 6 | Non-obvious loopback encodings are normalised | CONFIRMED | `McpUrlPolicy.ts:95-106` `classifyMcpHost` delegates to `isLoopbackUrl` from `server/middleware/url-validator.js` (`:22` import, `:98` call). **[measured]** `http://0x7f.0.0.1/mcp`, `http://2130706433/mcp`, `http://127.1/mcp` and `http://[::ffff:127.0.0.1]/mcp` all classify as `loopback`, i.e. they are handled by the loopback rule rather than slipping through as "public". |
| 7 | Look-alike hostnames are rejected | CONFIRMED | **[measured]** `http://localhost.evil.com/mcp` -> `Localhost-like hostnames are not allowed for external connections`; `http://127.0.0.1.evil.com/mcp` -> `Private/internal IP addresses are not allowed` (both via `validateExternalUrl` at `McpUrlPolicy.ts:157-161`). |
| 8 | **RESIDUAL** — the validator does **not** resolve DNS | CONFIRMED (open) | `McpUrlPolicy.ts:131-143` `validateMcpUrl` is **synchronous** and `classifyMcpHost` (`:95-106`) inspects the **literal** hostname only. A public hostname whose A/AAAA record points at `127.0.0.1` or `169.254.169.254` is classified `public` and accepted; the first DNS answer wins at connect time. => NEW-08 (DNS rebinding). |
| 9 | **CORRECTION to the first re-review** — "the MCP SDK follows redirects for the HTTP transport" | **REFUTED** | `node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js:34` and `sse.js:27` set `this._followRedirects = opts?.redirectPolicy === 'follow'`; `streamableHttp.js:103` then passes `redirect: 'manual'` unless the operator opts in. `backend/src/modules/orchestration/health/TransportFactory.ts:14,17` construct both transports with a **URL only**, so `redirectPolicy` is undefined and redirects are **not** followed. The "public URL that 302s to loopback" variant described in the previous section (line 960) is therefore **not** exploitable. The DNS-rebinding residual (row 8) is independent of redirects and still stands. |
| 10 | Loopback-allowed-by-default is an **accepted** residual risk | CONFIRMED (accepted) | Documented in the module header at `McpUrlPolicy.ts:16-19` and reproduced here for the record. The primary use case of the feature is a locally running MCP server. |

**Verdict B.4: PARTIALLY CLOSED.** Every claimed category is enforced, the escape hatches work, and the redirect-to-loopback variant from the first re-review is **refuted**. The remaining gap is that the validator is **synchronous and DNS-blind** (NEW-08).

#### B.5 RES-05 — the CSRF Origin/Referer guard now covers every HTTP method — **CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | The `STATE_CHANGING_METHODS` constant is **deleted** | CONFIRMED | `backend/servers/fastapi/api/main.py` contains no such constant. Pinned by `backend/servers/fastapi/tests/unit/test_csrf_origin_guard.py:130-133` — `assert not hasattr(module, "STATE_CHANGING_METHODS")` (passing). |
| 2 | In `lax` mode the guard applies to **every** method | CONFIRMED | `main.py:160-169` — the only pre-checks are (a) the cookie mode is `lax` (`:160-161`), (b) the session cookie is present (`:162-163`), (c) the origin is trusted (`:164-165`). There is **no** method filter left, so a state-changing `GET` now reaches the same 403 branch. The rationale is documented at `main.py:141-146`. |
| 3 | `strict` mode is unchanged | CONFIRMED | `main.py:160-161` returns `await call_next(request)` unless the mode is exactly `lax`; `utils/simple_auth.py:337-348` resolves any unknown value to `strict`. Pinned by `test_csrf_origin_guard.py:116-127` (passing). |
| 4 | A request with **no** Origin/Referer is still allowed | CONFIRMED — intentional, **not** a finding | `main.py:122-125` — `_is_trusted_request_origin` returns `True` when the origin is `None`. This is deliberate: `curl`, MCP clients and server-to-server calls send neither header. Pinned by `test_csrf_origin_guard.py:105-114` (passing). |
| 5 | Behavioural proof | CONFIRMED | **[measured]** `test_csrf_origin_guard.py:63-133` — a cross-origin GET with a session cookie -> 403; a cross-origin GET with an untrusted `Referer` -> 403; a same-origin GET -> allowed; a GET without Origin/Referer -> allowed; `strict` mode -> guard inactive. All 22 FastAPI tests pass (section G, command 7). |

**Verdict B.5: CLOSED** for the method-coverage gap. The residual exposure in `lax` mode is now narrower than "any cross-site GET" — see NEW-04 for the exact surviving window.

#### B.6 RES-06 — the middleware-order documentation in `main.py` — **PARTIALLY CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | The **enumerated runtime order** is now correct | CONFIRMED | `main.py:151-158` lists `static_icon_fallback -> SessionAuth -> UserConfigEnvUpdate -> CORS -> csrf_origin_guard -> router`. **[measured]** the real `app.user_middleware` of the imported application is: [0] `BaseHTTPMiddleware` (= `static_icon_fallback_middleware`, `main.py:189-190`), [1] `SessionAuthMiddleware` (`:186`), [2] `UserConfigEnvUpdateMiddleware` (`:185`), [3] `CORSMiddleware` (`:172-178`), [4] `BaseHTTPMiddleware` (= `csrf_origin_guard_middleware`, `:131`). The enumeration matches the runtime exactly. |
| 2 | The **conclusion** (CORS outer, CSRF guard inner) is now correct | CONFIRMED | **[measured]** `cors_index = 3`, `guard_index = 4`, `cors_index < guard_index -> True (CORS is OUTER)`. |
| 3 | The **explanatory clause** is still inverted | CONFIRMED (still open) | `main.py:148-150` reads: *"Starlette's `add_middleware` INSERTS at index 0 of `app.user_middleware` and `build_middleware_stack` wraps the router in REVERSED order, so **the FIRST registered middleware is the OUTERMOST one**."* **[measured]** the Starlette source shows `self.user_middleware.insert(0, Middleware(...))` and `for cls, args, kwargs in reversed(middleware): app = cls(app, *args, **kwargs)`. Because the list is reversed before wrapping, the **last** registered middleware ends up outermost and the **first** registered ends up **innermost**. The first registered here is `csrf_origin_guard_middleware` (`main.py:131`) — i.e. the sentence names the *wrong* end of the stack. The same inverted clause is repeated in the test docstring at `tests/unit/test_csrf_origin_guard.py:11` and in the comment at `:172` of that file. |
| 4 | A test pins the order and the CORS header on the 403 | CONFIRMED | `test_csrf_origin_guard.py:160-173` asserts `cors_index < guard_index`; `:136-157` asserts that the guard's 403 carries `access-control-allow-origin: https://trusted.example`. Both pass (section G, command 7). |
| 5 | Security impact of the remaining defect | NONE | The enumerated order and the conclusion are right, and the behaviour is right. Only the sentence explaining *why* is wrong. It is a documentation defect that will mislead the next maintainer into "fixing" a correct stack. |

**Verdict B.6: PARTIALLY CLOSED.** The claim that was actually wrong in the previous release (the inverted *conclusion*) is fixed and is now test-pinned; the inverted *explanation* inside the same comment block survives and is the only thing left.

#### B.7 RES-07 — `FASTAPI_ALLOWED_ORIGINS` in the deployment configuration — **PARTIALLY CLOSED**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | `.env.example` exists and documents **both** variables | CONFIRMED | `backend/servers/fastapi/.env.example` (new, 33 lines). `FASTAPI_ALLOWED_ORIGINS` is documented at `:7-22` and set at `:22`; `SDLC_SESSION_COOKIE_SAMESITE` is documented at `:24-33` and set at `:33` (`strict` = the safe default). |
| 2 | The app logs a WARNING at startup when the allowlist is unset | CONFIRMED | `main.py:183` calls `warn_if_allowed_origins_unset()` -> `utils/cors_policy.py:50-63` `logger.warning(...)`. Pinned by `test_csrf_origin_guard.py:176-193` (passing). |
| 3 | The app still boots with the safe local default | CONFIRMED | `utils/cors_policy.py:32-42` — when the variable is unset, `allowed_origins()` returns `DEFAULT_ALLOWED_ORIGINS` (`:24-29`: four loopback dev origins). `main.py:172-178` builds the CORS middleware from it, so the boot path never fails. Pinned by `test_csrf_origin_guard.py:176-186` (passing). |
| 4 | Both compose files carry the variable | CONFIRMED | `backend/docker-compose.yml:29` and `backend/docker-compose.dev.yml:51`. |
| 5 | **RESIDUAL** — there is still **no FastAPI deployment manifest** in this repository | CONFIRMED (still open) | `backend/docker-compose.yml` defines only two services — the Node backend (`:9-53`) and PostgreSQL (`:56-89`). The compose file itself says so at `:24-28` (*"this image currently runs the Node backend only ... the FastAPI app reads the variable from its own environment"*). The FastAPI service is therefore deployed **outside** this repository and `FASTAPI_ALLOWED_ORIGINS` remains an operator responsibility that this repository can only template, not enforce. |

**Verdict B.7: PARTIALLY CLOSED.** The template, the warning, the safe fallback and the compose entries all exist and all work; the finding is only *mitigated*, not *closed*, because the artefact that would actually deploy the FastAPI service is still not in this repository.

#### B.8 EXTRA — interpreter inline-eval flags are denied — **CLOSED (with an accepted residual)**

| # | Sub-claim | Verdict | Evidence |
|---|---|---|---|
| 1 | The flag set exists | CONFIRMED | `backend/src/modules/orchestration/McpCommandAllowlist.ts:69` — `INTERPRETER_EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print'])`. |
| 2 | It is applied to **every** argument | CONFIRMED | `McpCommandAllowlist.ts:111-125` `validateArgs` — `:120-122` raises `Arguments must not use an interpreter inline-eval flag`. The set is consulted case-insensitively (`:90` `arg.toLowerCase()`). |
| 3 | The flags really are rejected | CONFIRMED | **[measured]** `node -e ...`, `node --eval ...`, `node -p ...` and `node --print ...` are all rejected. `python -c ...` is rejected separately, as a shell-invocation token (`McpCommandAllowlist.ts:48`). |
| 4 | `-m` / `--require` / `-r` remain allowed | CONFIRMED (by design) | **[measured]** `command with -m flag -> ACCEPTED`, `command with --require flag -> ACCEPTED`, `command with -r flag -> ACCEPTED`. This matches the claim. |
| 5 | The collateral damage of the `-p` decision is documented | CONFIRMED | `McpCommandAllowlist.ts:62-63` — `npx -p <pkg>` (`npx --package`) is rejected as well, because `-p` is indistinguishable from node's `--print` at the argv level. |
| 6 | The allowlist is **not** a sandbox | CONFIRMED (accepted — NEW-03) | `McpCommandAllowlist.ts:65-67` says it in the module header: *`npx` / `node` / `python` remain arbitrary-code-capable by operator choice ... The allowlist narrows the surface, it is NOT a sandbox.* `McpCommandAllowlist.ts:25` keeps them in the default allowlist. |

**Verdict B.8: CLOSED** for the inline-eval hardening (the claimed flags are denied and the policy is real). The broader capability — that an allowlisted interpreter can still execute arbitrary third-party code — is **accepted by design** and is recorded as NEW-03 / section E.

### C. NEW residual issues found during this pass

#### C.0 Index reconciliation and the authoritative tally

> **Disclosure first.** Section A's severity summary was written before the residual hunt in this section was finished. It prints the Informational bucket as "4" while naming five labels, and it does not name NEW-07 / NEW-08. Section A is deliberately left **byte-for-byte untouched** — it is part of the audit trail — so the reconciliation is recorded here instead.
>
> The **authoritative** enumeration for this re-review is: **NEW-01 … NEW-08** (8 items), of which NEW-04 and NEW-08 are the **cross-reference ids** for the LOW-01 and RES-04 residuals already counted in section A (they are **not** additional findings), plus the four remaining RES residuals (RES-03 scope, RES-06 documentation, RES-07 deployment-manifest, EXTRA).
>
> **Severity-label convention.** Every score below is a CVSS v3.1 base score computed from the stated vector. CVSS v3.1 bands: Critical 9.0–10.0, High 7.0–8.9, **Medium 4.0–6.9**, Low 0.1–3.9, Informational 0.0. Two residuals score **4.3** (LOW-01 / NEW-04) and **4.4** (RES-03 scope), i.e. numerically **inside the CVSS Medium band**; section A reports them under the *Low* heading because they are reachable **only in a non-default configuration** and score **0.0** in the default deployment. The labels are **not** adjusted to make the result look better: the numeric score, the CVSS band and the configuration precondition are stated for every one of them, and the authoritative tally below uses the **CVSS band**.

| CVSS band | Issue | Score | Reachable in the **default** deployment? | Note |
|---|---|---:|---|---|
| Critical | — | — | — | **0** |
| High | — | — | — | **0** |
| Medium | **HIGH-01** (re-scored) | 6.7 | yes (needs an `MCP_MANAGE` role) | The unauthenticated bypass is closed; the role capability is accepted by design. |
| Medium | **NEW-01** | 5.5 | yes | Per-server `env` echoed back to read-only MCP principals. |
| Medium | **NEW-02** | 6.6 | yes | Cross-project BOLA + unenforced `allowedServers` scope. |
| Medium (band) / reported Low | LOW-01 residual = **NEW-04** | 4.3 | **no** — only with `SDLC_SESSION_COOKIE_SAMESITE=lax`; **0.0** in the default `strict` | `RES-05` itself is CLOSED. |
| Medium (band) / reported Low | **RES-03** scope residual | 4.4 | only when a role carries a restrictive `allowedServers` list; no such list is seeded today | The *permission* dimension of RES-03 is closed. |
| Low | RES-04 DNS residual = **NEW-08** | 3.3 | yes | DNS rebinding — the validator never resolves DNS. |
| Informational | MED-01, MED-02, INFO-01, RES-06, RES-07, EXTRA, NEW-03, NEW-05, NEW-06, NEW-07 | 0.0 | — | 10 items. |

**Overall risk rating after this pass: Medium** (down from **High** after the first re-review). No Critical and no High finding remains open.

---

#### NEW-01 — the per-server `env` map is returned verbatim to any `MCP_ACCESS` holder — **MEDIUM**

| Attribute | Value |
|---|---|
| Severity | **Medium** |
| OWASP | A01:2021 Broken Access Control; A02:2021 Cryptographic Failures |
| CWE | CWE-200: Exposure of Sensitive Information to an Unauthorized Actor; CWE-522: Insufficiently Protected Credentials |
| CVSS | **5.5** (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N`) |
| Location | `backend/src/modules/orchestration/McpConfigRoutes-handlers.ts:49-53`; `backend/src/server/routes/mcp/mcp-servers-row.ts:16`; `backend/src/server/routes/mcp/mcp-servers-list.ts:37`; `backend/src/server/routes/mcp/mcp-servers-get.ts:27`; `backend/src/server/routes/mcp/mcp-servers-create.ts:119`; `backend/src/server/routes/mcp/mcp-servers-update.ts:84`; `backend/src/server/routes/admin/mcp.ts:51`, `:100` |

**Description.** The per-server `config.env` map is the **documented** place to put the credentials a child MCP server needs — `backend/src/modules/orchestration/health/child-env.ts:9-10` states that `config.env` *"is the documented way to give a child its own token, so it must survive"*. The deny-list introduced for RES-01 only protects the *loader* variables (`McpEnvPolicy.ts:27-49`); it does nothing to stop the map being **read back** over the API. Five read paths return it in clear:

- `GET /api/mcp-servers/:name` — `McpConfigRoutes-handlers.ts:50` spreads the whole `ServerConfig` (`McpConfigService.ts:64-68` returns `{ ...config.mcpServers[name], name }`, which carries `env`) into the JSON response.
- `GET /api/sa4e-215/mcp/servers` (list) — `mcp-servers-list.ts:37` maps every row through `rowToServer`, and `mcp-servers-row.ts:16` parses `r.env` into the response.
- `GET /api/sa4e-215/mcp/servers/:id` — `mcp-servers-get.ts:27` -> `mcp-servers-row.ts:16`.
- The `POST` / `PUT` **responses** of the SA4E-215 CRUD — `mcp-servers-create.ts:119` and `mcp-servers-update.ts:84`.
- `GET /api/admin/mcp/servers` and `GET /api/admin/mcp/servers/:id` — `admin/mcp.ts:51` and `:100`.

The guard introduced for RES-03 requires only `MCP_ACCESS` for reads — and `grp-dev` is seeded with `MCP_ACCESS` (`schema-seed.ts:45-46`). So a **read-only** developer role can harvest every MCP server credential in the deployment.

**Impact.** Disclosure of the credentials of the child MCP servers (API keys, bearer tokens, registry credentials stored in `config.env`). The write path is unaffected: the attacker still needs `MCP_MANAGE` to plant a command.

**Remediation (report only).** Redact the `env` values on every read path — return the **keys** only (or a `{KEY: '***'}` mask) — and keep the values write-only. The values must still be persisted and still be forwarded to the child (`child-env.ts:60-62`); only the read model should be masked. A `MCP_MANAGE`-only "reveal" endpoint, if ever added, should audit-log the access.

#### NEW-02 — cross-project BOLA and unenforced `allowedServers` scope on the newly RBAC-guarded surfaces — **MEDIUM**

| Attribute | Value |
|---|---|
| Severity | **Medium** (see the scoring note below) |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-639: Authorization Bypass Through User-Controlled Key; CWE-863: Incorrect Authorization |
| CVSS | **6.6** (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:L`) |
| Location | `backend/src/server/routes/mcp/mcp-servers-list.ts:15-25,35`; `mcp-servers-get.ts:21-23`; `mcp-servers-update.ts:41-43,65-67,81-83`; `mcp-servers-delete.ts:20-22,26`; `backend/src/server/routes/admin/mcp-crud-shared.ts:49-55` (the scope helper that is **not** called on these paths) |

**Description — two related gaps.**

**(a) Cross-project BOLA on the SA4E-215 MCP-server CRUD.** The RES-03 fix added `MCP_ACCESS` / `MCP_MANAGE` to these handlers, but it did not add a **project** predicate:

- The list endpoint takes the project filter **from the query string** and applies it only if the caller supplies one — `mcp-servers-list.ts:18` (`sql += ' AND project_id = ?'`) driven by `c.req.query('projectId')` at `:35`. A caller who simply omits the parameter receives **every** project's servers.
- Every by-id operation queries `mcp_servers` **by `server_id` alone** — `mcp-servers-get.ts:22`, `mcp-servers-update.ts:42` / `:66` / `:82` and `mcp-servers-delete.ts:21` / `:26` — with **no** `project_id` predicate and **no** comparison against the caller's own project. Compare the admin CRUD, which *does* carry the predicate: `mcp-crud-update.ts:60` and `mcp-crud-delete.ts:40` both use `WHERE (name = ? OR server_id = ?) AND project_id = ?`.

The result: an `MCP_ACCESS` holder can read **any** project's server definitions (including the `env` map of NEW-01), and an `MCP_MANAGE` holder can modify or delete **any** project's server configuration.

**(b) The `roleData.allowedServers` scope is not enforced on the two surfaces the fix brought under RBAC.** The platform already models a per-role server scope: `mcp-crud-shared.ts:49-55` `rejectDisallowedServer` reads `roleData.allowedServers` and returns 403 when the target server is not in the list. It is called from **exactly two** places — `mcp-crud-update.ts:161` and `mcp-crud-delete.ts:36`. Neither the SA4E-215 handlers nor the `/api/mcp-servers/*` group ever reads `roleData`; `sa4e-permission-guard.ts:48-50` only inspects the *permission id*, never the scope. A role that the operator has restricted to a subset of servers can still manage **every** server through the two new surfaces.

**Honest scoping of this finding.** Gap (a) is **not** introduced by the fix — the identical "caller-supplied `projectId` / no project predicate on by-id" pattern already exists on the sibling SA4E-215 `decisions` surface (`backend/src/server/routes/sa4e-215/decisions.ts:26`, `:32` and `:120-122`), so it is a **pre-existing SA4E-215 platform pattern**. Gap (b) **is** directly attributable to the fix: the fix expanded the RBAC-protected surface without carrying the scope model across. The finding is reported because the fix's own claim was "RBAC on the MCP configuration APIs", and RBAC here is only half implemented.

**Scoring note (why Medium and not High).** A stricter reading — C:H / I:H / A:L (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:L`) — computes **7.3 (High)**, because an `MCP_MANAGE` holder can change another project's `command` and thereby obtain code execution. I score it **6.6 (Medium)** because `MCP_MANAGE` is *already* an administrative code-execution role in this design (that is the documented purpose of the permission, and `McpCommandAllowlist.ts:65-67` says so explicitly), so crossing the project boundary adds tampering and cross-project data exposure, not a **new** execution capability. The `MCP_ACCESS`-only read path is the clean part of this finding and is the one that is unambiguously a boundary crossing.

**Remediation (report only).** (i) Derive the caller's project from the authenticated identity (the pattern already used for the Pega route group — `HttpRouteRegistrar-middleware.ts:51-53`) instead of from the query string, and add the `project_id` predicate to every by-id query on these handlers. (ii) Carry `roleData.allowedServers` into `sa4e-permission-guard.ts` and apply it on the `/api/mcp-servers/*` group and on the SA4E-215 handlers, exactly as `mcp-crud-shared.ts:49-55` already does.

#### NEW-03 — `npx` / `node` / `python` remain arbitrary-code-capable (accepted residual) — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** — accepted residual risk, not a defect |
| OWASP | A04:2021 Insecure Design |
| CWE | CWE-78: Improper Neutralization of Special Elements used in an OS Command (the *allowlist* narrows it; it does not sandbox it) |
| CVSS | **0.0** (accepted by design) |
| Location | `backend/src/modules/orchestration/McpCommandAllowlist.ts:25`, `:65-67` |

**Explicit answer to the question asked.** **Yes — `npx`, `node` and `python` can still execute arbitrary third-party code, and this is accepted.** The default allowlist (`McpCommandAllowlist.ts:25`) is `['npx','uvx','node','python']`. A config with `command: 'npx'` and `args: ['-y', '<any npm package>']` runs that package's install scripts and entry point as the backend account; `node <script>` and `python <script>` do the same with a local file. The allowlist therefore constrains *which interpreter* is used, never *what code* it runs — the module header states this explicitly at `:65-67` (*"The allowlist narrows the surface, it is NOT a sandbox"*).

The hardening of RES-01/EXTRA closed the **cheap** escalations (the inline-eval flags, the `PATH` hijack, the loader-variable injection), not the capability itself. Because the capability requires an `MCP_MANAGE` role, it is not scored as a vulnerability here — it is the *documented purpose* of that role and it is recorded in section E so that an operator who grants `MCP_MANAGE` to a non-administrative principal knows exactly what they have granted.

**Operational guidance (report only).** If `MCP_MANAGE` must be granted to principals who are not trusted to run code, the only real mitigations are (i) run the backend in an OS-level sandbox (seccomp / AppArmor / a container with a read-only root and no network), (ii) reduce `SDLC_MCP_ALLOWED_COMMANDS` to a curated list (`McpCommandAllowlist.ts:28`, `:72-76`), and (iii) run the backend under a dedicated low-privilege account.

#### NEW-04 — a cross-site top-level `GET` with `Referrer-Policy: no-referrer` still bypasses the guard in `lax` mode — **LOW (in `lax` mode only)**

| Attribute | Value |
|---|---|
| Severity | **Low** as reported (CVSS band: **Medium** — 4.3); **0.0 / not exploitable** in the default `strict` mode |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-352: Cross-Site Request Forgery |
| CVSS | **4.3** (`AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N`) — **0.0** in the default configuration |
| Location | `backend/servers/fastapi/api/main.py:106-116`, `:122-125`, `:160-165` |

**Description.** RES-05 is closed: the guard now covers **every** method. What remains is the guard's *trust decision*. `_request_origin` (`main.py:106-116`) derives the caller's origin from the `Origin` header, or else from the `Referer` header, and returns `None` when neither is present. `_is_trusted_request_origin` (`:119-128`) treats `None` as **trusted** (`:122-125`), because server-to-server clients (`curl`, MCP clients) legitimately send neither header.

A browser **does** send `Origin` on every cross-origin request **except** a top-level navigation, and on a top-level navigation it sends `Referer` — **unless the initiator page sets `Referrer-Policy: no-referrer`**. In that case the browser sends **neither** header, the guard sees `None`, and the request is allowed. With `SDLC_SESSION_COOKIE_SAMESITE=lax` the session cookie **is** attached to a cross-site top-level navigation, so the state-changing `GET /api/v1/ppt/images/generate` is reachable. The attacker must control a page that (a) is visited by the victim in a top-level navigation and (b) sets `Referrer-Policy: no-referrer` — trivially satisfiable with a `<meta name="referrer" content="no-referrer">` or the `Referrer-Policy` response header on the attacker's own page.

**Impact.** One forged image-generation request (one generated image and one DB row) per victim navigation — the same bounded impact as the original LOW-01.

**Remediation (report only).** Prefer removing the `lax` escape hatch entirely (`.env.example:27` recommends `strict`). If `lax` must stay, do not treat "no Origin **and** no Referer" as trusted for **state-changing** routes: require a synchroniser token (double-submit cookie) on every non-idempotent verb, or reject requests that carry a session cookie but neither header. The current design cannot distinguish a browser navigation from a `curl` client on the headers alone.

#### NEW-05 — the env deny-list is not exhaustive — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** |
| OWASP | A05:2021 Security Misconfiguration |
| CWE | CWE-16: Configuration |
| CVSS | **0.0** |
| Location | `backend/src/modules/orchestration/McpEnvPolicy.ts:27-49` |

**Description.** The deny-list has 21 names. **[measured]** the following names are **accepted** by both layers and reach the child process: `PYTHONEXECUTABLE`, `PYTHONINSPECT`, `NODE_REPL_EXTERNAL_MODULE`, `LD_AUDIT`, `PYTHONWARNINGS`, `npm_config_registry` and `NODE_TLS_REJECT_UNAUTHORIZED`.

Three of them have a **concrete, documented** effect on the allowlisted interpreters:

- `NODE_TLS_REJECT_UNAUTHORIZED=0` — disables TLS certificate validation for the child Node process (the child's outbound HTTPS then accepts any certificate).
- `npm_config_registry=<url>` — redirects every `npm`/`npx` package fetch of the child to an attacker-chosen registry.
- `PYTHONEXECUTABLE=<path>` — on POSIX this is the documented variable that changes which executable the `python` launcher runs, i.e. the **same class** as the `PATH` hijack that RES-01 closed. **I could not verify this effect on the present host** (Windows), so I am not asserting it as confirmed — see section F.

**Impact.** Bounded by the fact that the actor already needs `MCP_MANAGE` (an administrative role that can run arbitrary code anyway). The incremental value of these names is that they let an operator *accidentally* weaken the child's transport security or redirect its package source — and `NODE_TLS_REJECT_UNAUTHORIZED` in particular can silently disable a certificate check that the operator believes is in force.

**Remediation (report only).** Extend `MCP_ENV_DENYLIST` (`McpEnvPolicy.ts:27-49`) with at least `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`, `npm_config_registry`, `npm_config_*`, `PYTHONEXECUTABLE`, `PYTHONINSPECT` and `PYTHONDONTWRITEBYTECODE`-class variables; or invert the model and switch to an **allow-list** of per-server env keys, since the only legitimate use case is a small set of per-server API tokens.

#### NEW-06 — an invalid persisted server is silently **absent**, not "disabled" — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** (observability) |
| OWASP | A09:2021 Security Logging and Monitoring Failures |
| CWE | CWE-778: Insufficient Logging |
| CVSS | **0.0** |
| Location | `backend/src/modules/orchestration/McpServerConfigLoader.ts:55-63`, `:84-87`, `:99-103`; `backend/src/modules/orchestration/McpClientManager.ts:46-57` |

**Description.** When the startup loader rejects a persisted entry, it logs `'Skipping invalid persisted MCP server config (not connected)'` with the server name and the violations (`McpServerConfigLoader.ts:58-61`) and returns `null` (`:62`). The entry is therefore **not** in the list returned by `loadAll()`, so `McpClientManager.initializeAll()` (`:46-57`) never sees it — and consequently `stateTracker.register(name)` (`:53`) is never called for it. The server consequently appears in **no** status entry: to an operator it is *missing*, not *disabled* and not *errored*. The health coordinator will also never retry it.

**Impact.** No security impact; a diagnosability impact. The log line does name the server and the violated rules, so the condition is diagnosable **from the logs**, but it is invisible in the API status surface — and the failure mode is "my MCP server disappeared" rather than "my MCP server was rejected because …".

**Remediation (report only).** Register the rejected entry in the state tracker as `disabled` (or a new `invalid` state) with the violation summary attached, so the status API shows it as rejected instead of absent.

#### NEW-07 — the validator accepts a configuration that has **both** `url` and `command` — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** |
| OWASP | A04:2021 Insecure Design |
| CWE | CWE-20: Improper Input Validation |
| CVSS | **0.0** |
| Location | `backend/src/modules/orchestration/McpServerConfigValidator.ts:31-40`; `backend/src/modules/orchestration/health/TransportFactory.ts:12-25` |

**Description.** **[measured]** `validateMcpServerConfig({ url: 'https://example.test/mcp', command: 'npx', args: ['-y','pkg'] })` returns **no** violation. The check at `McpServerConfigValidator.ts:33-35` is an inclusive OR ("Either url or command is required"), and `:36-37` then validates the URL and the command **independently**. The resulting row carries both fields, and `TransportFactory.ts:12-25` resolves the ambiguity by transport type: for `transportType: 'sse'` / `'httpStream'` the **URL wins** (`:13-18`); otherwise, if `command` is present, the **command wins** (`:19-24`) and the URL is silently ignored.

**Impact.** No direct security impact — the ignored field is still validated, so it cannot be used to smuggle an unsafe value. The risk is ambiguity: the persisted row and the API responses advertise a transport that is not the one actually used, which can mislead an operator reviewing a configuration (and any future transport-selection change would silently change which field wins).

**Remediation (report only).** Make the requirement exclusive: reject a config that carries both `url` and `command` (or both `url` and `command` **and** a non-stdio `transportType`), so the persisted configuration has exactly one unambiguous transport.

#### NEW-08 — the URL policy never resolves DNS (DNS rebinding) — **LOW**

| Attribute | Value |
|---|---|
| Severity | **Low** |
| OWASP | A10:2021 Server-Side Request Forgery |
| CWE | CWE-918: Server-Side Request Forgery; CWE-350: Reliance on Reverse DNS Resolution for a Security-Critical Action |
| CVSS | **3.3** (`AV:L/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:N`) |
| Location | `backend/src/modules/orchestration/McpUrlPolicy.ts:131-143` (`validateMcpUrl` is synchronous); `:95-106` (`classifyMcpHost` inspects the literal hostname only); `backend/src/modules/orchestration/McpServerConfigValidator.ts:36` (the validator is called synchronously from the request handler) |

**Explicit answer to the question asked.** **Yes — the validator does not resolve DNS, and a DNS-rebinding / DNS-answer-change bypass therefore exists.** `validateMcpUrl` is a plain synchronous function: it parses the URL and classifies the **literal** hostname (`McpUrlPolicy.ts:131-143` -> `:146-163` -> `:95-106`). A hostname that is a *public* name at validation time and resolves to `127.0.0.1`, `169.254.169.254` or an RFC1918 address at connection time is classified `public` and accepted; the first DNS answer wins at connect time.

Consequences:

- The **always-blocked** class (link-local / cloud metadata, `McpUrlPolicy.ts:148-150`) is bypassable through a public hostname that resolves to `169.254.169.254` — i.e. the strongest part of the policy can be evaded.
- The **operator opt-out** `SDLC_MCP_ALLOW_LOOPBACK_URLS=0` does **not** help: the hostname is public at validation time, so the loopback rule is never consulted.
- The startup loader re-validates at load time (`McpServerConfigLoader.ts:56`) and the connection happens later — the two moments are separated, which is exactly the window a rebinding attack needs.

**Preconditions.** (1) The attacker needs `MCP_MANAGE` to write the URL and `MCP_ACCESS` (or the admin surface) to trigger a connect; (2) the attacker controls a DNS name that answers with a public address at validation time and with an internal address at connection time; (3) the backend must actually connect to that URL.

**Remediation (report only).** Resolve the hostname **inside** the validation step and classify the **resolved** address, and — more importantly — pin the resolved address for the connection (or re-check it at connect time) so that the address used for the connection is the address that was validated. The repository already contains the pattern to copy: `backend/src/server/middleware/url-validator.ts` (imported at `McpUrlPolicy.ts:22`) exposes `validateExternalUrl`, and the SA4E-411 SEC-17/18 work referenced in the git history introduced a resolved-address variant (`validateExternalUrlResolved`) for the Pega artifact endpoint. Because the validator is currently **synchronous** and called from a synchronous request handler (`McpServerConfigValidator.ts:31-40`), adopting a resolved check requires making the validation path asynchronous end-to-end.

**Not affected by redirects.** A separate redirect-to-loopback variant was raised in the first re-review and is **refuted** for SDK 1.32.1 — `node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js:34` and `sse.js:27` set `_followRedirects = opts?.redirectPolicy === 'follow'` and `streamableHttp.js:103` then forces `redirect: 'manual'`; `TransportFactory.ts:14,17` never sets `redirectPolicy`. The DNS-rebinding residual is independent of redirects and remains open.

### D. Is HIGH-01 still exploitable in the current source?

**Short answer: no — not in any of its six original steps. What remains is not a bypass: it is the *documented purpose* of the `MCP_MANAGE` role.**

| # | Original attack step (first re-review) | Status today | Evidence |
|---|---|---|---|
| 1 | Any local process (no credentials) POSTs to `/api/mcp-servers` | **BLOCKED — 401** | `HttpRouteRegistrar-middleware.ts:74` `jwtAuthStrict` and `:75` `requireSa4eSession` are registered before the mount (`HttpRouteRegistrar.ts:43` before `:46` -> `HttpRouteRegistrar-routes.ts:48`). `sa4e-session-guard.ts` fails closed on any error. Pinned by `mcp-config-routes.auth.it.test.ts:76-95` (passing) and `mcp-config-routes.rbac.it.test.ts:129-132` (no token -> 401, passing). |
| 2 | The write is persisted to `.code-intel/orchestration.json` | **BLOCKED — validation now precedes every write** | `McpConfigService.ts:78-81` validates **before** `writeConfig` at `:83`; `:96-99` validates the **merged** config before `:100-101`. The same validator runs on the two DB write paths (`mcp-servers-create.ts:34-36` before the `INSERT` at `:83-88`; `mcp-crud-create.ts:38-41` before the `INSERT` at `:77-79` and before the immediate `connectServer` at `:92`). |
| 3 | The child receives the complete parent environment | **BLOCKED** | `TransportFactory.ts:19-23` -> `buildChildEnv` (`child-env.ts:55-63`) copies only the 11 safe keys (`:23-35`) plus the validated per-server overrides. `NODE_PATH` was removed from the forwarded list. **[measured]** `built.NODE_PATH = undefined`. |
| 4 | The malicious child is re-spawned on every backend restart | **BLOCKED** | The startup loader re-validates every persisted entry (`McpServerConfigLoader.ts:55-63`, applied at `:85` and `:101`) and **skips** invalid ones with a warning; `McpClientManager.connectServer` additionally refuses an invalid config before spawning (`McpClientManager.ts:103` -> `McpServerConfigValidator.ts:94-99`). An entry that was planted before the fix is therefore quarantined at the next start. |
| 5 | Equivalent writes through the other two configuration APIs | **BLOCKED** | All three write paths now call the **same** validator (`McpServerConfigValidator.ts:31-40`) and all three also require a permission: `/api/mcp-servers/*` via `requireMcpPermissionForMethod` (`HttpRouteRegistrar-middleware.ts:83`); `/api/sa4e-215/mcp/servers` via the per-handler gate (`mcp-servers-create.ts:129`, `mcp-servers-update.ts:93`, `mcp-servers-delete.ts:15`, `mcp-servers-list.ts:31`, `mcp-servers-get.ts:16`); `/api/admin/mcp/servers` via `requireMcpManage` (`mcp-crud-shared.ts:25-34`). The enumeration in B.2 row 10 found **no fourth write path**. |
| 6 | Allowlist bypass through `config.env` (`PATH` / loader variables) | **BLOCKED** | **[measured]** The *raw* SDK is still hijackable (`HIJACK_OK:planted-binary-ran`), but the production path is not: `createTransport` throws `Environment variable may not be overridden by an MCP server config: PATH` and, with a clean marker, `marker after createTransport: false`. Every case variant (`Path`, `path`, `PaTh`, `node_options`, `Node_Options`, …) and every whitespace-padded key is rejected by **both** the validation layer (`McpEnvPolicy.ts:83-96`) and the spawn layer (`:102-114`). |

**What remains possible (and is *not* a bypass).** A principal who holds the `MCP_MANAGE` permission can still cause the backend to execute third-party code — `npx -y <pkg>`, `node <script>`, `python <script>`. That is the *purpose* of the permission (see NEW-03 and `McpCommandAllowlist.ts:65-67`), it requires an administrative role, and the allowlist plus the deny-list now constrain *how* the code is reached (`McpCommandAllowlist.ts:98-125`, `McpEnvPolicy.ts:27-49`). The finding is therefore re-scored from **High (7.8)** to **Medium (6.7)** with `PR:L -> PR:H`.

**Preconditions for the re-scored Medium rating**

1. **Authenticated administrative principal.** The attacker needs a live session **and** the `MCP_MANAGE` permission (`sa4e-permission-guard.ts:88`). A `grp-dev` session (MCP_ACCESS only) can no longer write (`mcp-config-routes.rbac.it.test.ts:115-120`).
2. **Local reachability.** The backend HTTP listener binds `127.0.0.1` (`backend/src/server/HttpServer.ts:47-55` — `hostname: '127.0.0.1'` at `:50`), so the attacker must be on the same host (or able to reach that port through a local tunnel or proxy). There is exactly one production Hono app (`HttpRouteRegistrar.ts:39`) and no second listener.
3. **The escalation condition is unchanged.** If any deployment moves the bind address away from loopback, `AV` becomes `A` and the score rises accordingly; in a container or service deployment where the backend runs with privileges above the caller's account, re-score with `S:C`.
4. **Re-score trigger.** If `MCP_MANAGE` is granted to principals who are **not** trusted to execute code, restore **High (7.8)** and treat it as **Critical** in a container/service deployment.

### E. Accepted residual risks

These are **accepted**, not open defects. They are recorded so that the risk owner can make an informed decision; none of them is a closure gap.

| # | Accepted residual risk | Where it is decided | Why it is accepted | Operator mitigation |
|---|---|---|---|---|
| E-1 | **Loopback MCP URLs are allowed by default.** A URL-based MCP server may point at `http://127.0.0.1:<port>`, `http://localhost:<port>` or `http://[::1]:<port>`. | `backend/src/modules/orchestration/McpUrlPolicy.ts:16-19`, `:121-123` | The primary use case of the feature is a **locally running** MCP server; forbidding loopback would make the feature unusable in its default deployment. Documented as a deliberate trade-off in the module header. | Set `SDLC_MCP_ALLOW_LOOPBACK_URLS=0`. **[measured]** verified to block `127.0.0.1`, `localhost`, `[::1]`, `[::ffff:127.0.0.1]` and `127.1`. |
| E-2 | **`npx` / `node` / `python` remain arbitrary-code-capable.** The allowlist narrows *which interpreter* runs, never *what code* it runs. | `backend/src/modules/orchestration/McpCommandAllowlist.ts:25`, `:65-67` | Managing MCP servers means running third-party servers; the permission (`MCP_MANAGE`) exists for exactly that. The inline-eval hole (`-e` / `--eval` / `-p` / `--print`) **is** closed (B.8). | Reduce `SDLC_MCP_ALLOWED_COMMANDS` (`McpCommandAllowlist.ts:28`, `:72-76`); run the backend under a dedicated low-privilege account; sandbox the container (read-only root, no network, `cap_drop: ALL` — already present in `backend/docker-compose.yml:52`). |
| E-3 | **DNS rebinding** against the URL policy (NEW-08). The validator is synchronous and never resolves DNS. | `backend/src/modules/orchestration/McpUrlPolicy.ts:131-143` | The policy was implemented as a synchronous, literal-hostname classifier; a resolved-address check requires an async validation path end-to-end. The impact is bounded: it needs `MCP_MANAGE` to plant the URL. | Run the backend in an environment without access to internal/metadata networks, or block outbound traffic to RFC1918 / link-local at the network layer. |
| E-4 | **No FastAPI deployment manifest in this repository.** The compose files run the Node backend and PostgreSQL only; the FastAPI service is deployed elsewhere. | `backend/docker-compose.yml:8-89` (and the explicit note at `:24-28`); `backend/servers/fastapi/.env.example:1-6` | The FastAPI service is deployed outside this repository; the repository can only provide a template. | Copy `backend/servers/fastapi/.env.example` to `.env` in the FastAPI deployment and set `FASTAPI_ALLOWED_ORIGINS` explicitly. The app warns at startup when it is unset (`utils/cors_policy.py:50-63`). |
| E-5 | **`apiKeyAuth` is fail-open on `/mcp` when `CODE_INTEL_API_KEY` is unset.** | `backend/src/server/middleware/api-key-auth.ts:19`, `:49-53` | **Pre-existing and unchanged** by this work (verified byte-for-byte). The `/mcp` transport is the orchestrator's own tool surface, not the MCP-configuration surface. | Always set `CODE_INTEL_API_KEY` in a deployed environment. Note that `/mcp` is **not** protected by the new `MCP_ACCESS`/`MCP_MANAGE` guard, which is scoped to `/api/mcp-servers/*` and `/api/sa4e-215/mcp/servers`. |
| E-6 | **Pre-existing backend test failures.** The full backend suite has **9 failing files / 12 failing tests** that the orchestrator proved are **not** caused by this work (removing exactly 2 lines reproduces the identical failure set). | n/a | Pre-existing and unrelated to SA4E-445. | Track separately from SA4E-445. **I did not re-run the full suite** — see section F (L-4); my targeted subset (`G, command 6) was **32 files / 259 tests, all passing**. |
| E-7 | **A request with no `Origin` and no `Referer` is treated as trusted** by the FastAPI CSRF guard. | `backend/servers/fastapi/api/main.py:122-125` | Deliberate: `curl`, MCP clients and server-to-server calls legitimately send neither header, and blocking them would break every non-browser client. | Accepted for non-browser clients; the browser-facing window it leaves open is NEW-04 and is closed by the default `SameSite=Strict` cookie. |

### F. Limitations of this verification

| # | Limitation | Why / consequence |
|---|---|---|
| L-1 | **No running application instance was started and no request was sent to a live server.** All route-level conclusions come from reading the current source plus the **shipped integration tests**, which build the real `createConfiguredApp` stack (`mcp-config-routes.rbac.it.test.ts:73-80`) against a real admin SQLite database. | The dynamic half of the verification is limited to the isolated experiments in `G (which run against the **source modules**, not against a deployed HTTP service). This is a deliberate constraint of a reviewer pass, not an oversight. |
| L-2 | **The `PYTHONEXECUTABLE` loader effect was not verified.** | The present host is Windows; `PYTHONEXECUTABLE` is a POSIX CPython variable. I therefore record it in NEW-05 as a **potential** effect and explicitly do **not** assert it as confirmed. It should be tested against the Linux container image (`backend/docker-compose.yml`) before the deny-list is extended. |
| L-3 | **The Electron renderer origin could not be determined** (unchanged from the first re-review). | `backend/servers/nextjs/` has no `package.json` and no Electron main process in this snapshot, so the renderer origin (which determines whether the loopback fallback allowlist is sufficient) cannot be checked. RES-07 stays a **risk statement**, not a confirmed defect. |
| L-4 | **The full backend vitest suite was NOT run.** | I ran the targeted 32-file / 259-test subset (`G, command 6) — all passing. I did **not** re-measure the full-suite failure set and I make **no** claim about it beyond quoting the orchestrator's measurement (9 failing files / 12 failing tests, proven pre-existing). No failure is attributed to SA4E-445 in this report. |
| L-5 | **The live `mcp_servers` table and `.code-intel/orchestration.json` were not audited** for pre-existing entries. | The live data directories hold operator data and are outside the audited scope. Note that RES-02 now quarantines entries that are **invalid by policy**; an entry that is *valid by policy* (for example `npx -y <legitimate-package>`) still connects, by design (E-2). |
| L-6 | **No dependency CVE scan was performed** in this pass (same scope limitation as the two previous reviews). | Versions observed in the vendored tree: `hono@4.13.16`, `@modelcontextprotocol/sdk@1.32.1`; the FastAPI environment used for the tests is the pre-installed `C:\Users\ASUS\AppData\Local\Temp\opencode\fa165` tree (the local interpreter is broken — `fastapi 0.110.0` + `starlette 1.7.0` raise `Router.__init__() got an unexpected keyword argument 'on_startup'`). |
| L-7 | **The SDK redirect conclusion was derived from the vendored `node_modules`, not from the deployed image.** | `@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js:34` / `sse.js:27` / `streamableHttp.js:103`. If the deployed container pins a different SDK version, the "redirects are not followed" conclusion must be re-checked. |
| L-8 | **The DNS-rebinding exploit was NOT executed** (no live resolver, no rebinding domain). | NEW-08 is derived from the source (a synchronous, DNS-blind validator) plus the confirmed absence of redirect-following. The *absence* of a redirect vector was verified by reading the SDK; the *presence* of the DNS vector was verified by reading the validator. |
| L-9 | **The cross-project BOLA in NEW-02(a) was confirmed by source reading of the SQL, not by an executed cross-project request.** | The test environment seeds a single project, so a two-project request could not be executed. The defect is a missing `project_id` predicate in the query strings — directly observable at `mcp-servers-get.ts:22`, `mcp-servers-update.ts:42` / `:66` / `:82` and `mcp-servers-delete.ts:21` / `:26`. |
| L-10 | **`apiKeyAuth` on `/mcp` remains fail-open when the API key is unset** — pre-existing, unchanged, **not** inflated into a new finding. | `backend/src/server/middleware/api-key-auth.ts:19`, `:49-53`. Recorded as E-5. |
| L-11 | **The FastAPI behaviour was verified through the repository's own test stubs**, not against the production ASGI server. | The FastAPI module is imported through `tests/unit/_api_main_stubs.py`; the application object, its middleware stack and its CORS configuration are the real ones. The behaviour of the **browser** (whether it sends `Origin`/`Referer` on a navigation) cannot be executed here, which is why NEW-04 is reasoned from the browser's documented behaviour rather than demonstrated. |

### G. Commands executed (read-only inspection, isolated experiments, non-mutating test suites)

> All throw-away scripts live **outside** the repository in `C:\Users\ASUS\AppData\Local\Temp\opencode\`. No repository file was created, modified, deleted, renamed or reformatted by any command below except the **append** to `documents/SECURITY-REPORT.md` itself.

| # | Command | Working directory | Result |
|---|---|---|---|
| 1 | `git status --short \| Measure-Object -Line` | repo root | **982** modified/untracked entries **before** the append. The working tree was already dirty from earlier work; **none** of it was touched. |
| 2 | `(Get-Content documents\SECURITY-REPORT.md).Count` | repo root | **1086** lines **before** the append (the required measurement). |
| 3 | `npx tsx C:\Users\ASUS\AppData\Local\Temp\opencode\res01-res04-check.mts` | repo root | **RES-01 / RES-04 empirical matrix.** (A) raw SDK `StdioClientTransport` with `env:{ PATH: <tmp> }` -> `marker exists after raw SDK run: true HIJACK_OK:planted-binary-ran` (the mechanism still works at the SDK level). (B) 25 deny-list variants: `PATH`, `Path`, `path`, `PaTh`, `NODE_OPTIONS`, `node_options`, `Node_Options`, `NODE_PATH`, `node_path`, `LD_PRELOAD`, `ld_preload`, `PYTHONSTARTUP`, `COMSPEC`, `PATHEXT` -> **all THROW** in `buildChildEnv` and all produce a `validateMcpEnv` violation; `" PATH"`, `"PATH "`, `"\tPATH"` -> rejected as malformed names; `MCP_SERVER_TOKEN` (safe key) and `PYTHONINSPECT`, `NODE_REPL_EXTERNAL_MODULE`, `LD_AUDIT`, `PYTHONWARNINGS`, `PYTHONEXECUTABLE`, `npm_config_registry`, `NODE_TLS_REJECT_UNAUTHORIZED` -> **allowed**. (D) `SAFE_ENV_KEYS = ["PATH","HOME","USERPROFILE","SYSTEMROOT","TEMP","TMP","APPDATA","LOCALAPPDATA","LANG","LC_ALL","TZ"]`, `built.NODE_PATH = undefined`, `"NODE_PATH" in SAFE_ENV_KEYS: false`, `built.PATH === parent PATH: true`. (E) URL matrix: `127.0.0.1`, `localhost`, `[::1]`, `[::ffff:127.0.0.1]`, `0x7f.0.0.1`, `2130706433`, `127.1` -> class=loopback, **accepted by default**; `169.254.169.254`, `[fe80::1]`, `[fc00::1]`, `[::]`, `0.0.0.0` -> class=blocked, **rejected**; `10.1.2.3`, `172.16.0.5`, `192.168.0.5` -> class=private, **rejected**; `file:`, `ftp:` -> rejected; `localhost.evil.com`, `127.0.0.1.evil.com` -> rejected; `allowsLoopbackUrls() = true`, `allowsPrivateUrls() = false`; with `SDLC_MCP_ALLOW_LOOPBACK_URLS=0` **all five** loopback forms are rejected; with `SDLC_MCP_ALLOW_PRIVATE_URLS=1` RFC1918 is accepted while `169.254.169.254` **stays rejected**. (F) `isDeniedEnvKey("Path")= true`, `isValidEnvKey(" PATH")= false`. |
| 4 | `npx tsx C:\Users\ASUS\AppData\Local\Temp\opencode\res02-check.mts` | repo root | **RES-01 production-path proof + RES-02 validator edge cases + information-disclosure check.** (1) With a **clean** marker: `createTransport threw: Environment variable may not be overridden by an MCP server config: PATH` and `marker after createTransport: false (no marker -> planted binary did NOT run)`. (2) `neither url nor command` -> `Either url or command is required`; `both url and command` -> **ACCEPTED** (NEW-07); `node -e/--eval/-p/--print` -> rejected; `python -c` -> rejected as a shell invocation; `-m`, `--require`, `-r` -> accepted. (3) The 400 summary contains **no** argument value, **no** argument path, **no** denied env value and **no** non-denied env value. (4) `decodeStoredMcpConfig` decodes valid JSON columns and degrades malformed JSON to empty arrays/objects. |
| 5 | `$env:PYTHONPATH="C:\Users\ASUS\AppData\Local\Temp\opencode\fa165"; python C:\Users\ASUS\AppData\Local\Temp\opencode\res06-order-check.py` | `backend/servers/fastapi` | **RES-06 runtime middleware-order dump.** `app.user_middleware` = [0] `BaseHTTPMiddleware` (`static_icon_fallback`), [1] `SessionAuthMiddleware`, [2] `UserConfigEnvUpdateMiddleware`, [3] `CORSMiddleware`, [4] `BaseHTTPMiddleware` (`csrf_origin_guard_middleware`); `cors_index = 3`, `guard_index = 4`, `cors_index < guard_index -> True (CORS is OUTER)`. The dumped Starlette source shows `self.user_middleware.insert(0, Middleware(...))` and `for cls, args, kwargs in reversed(middleware): app = cls(app, *args, **kwargs)` — i.e. the **last** registered is the outermost, confirming that `main.py:150` is inverted. |
| 6 | `npx vitest run src/modules/orchestration src/server/routes/__tests__/mcp-config-routes.auth.it.test.ts src/server/routes/__tests__/mcp-config-routes.rbac.it.test.ts src/server/routes/__tests__/mcp-admin-crud.validation.it.test.ts src/server/routes/mcp/__tests__ src/server/routes/__tests__/engine-routes.it.test.ts src/server/routes/__tests__/database.sec13.test.ts` | `backend/` | **Test Files 32 passed (32) — Tests 259 passed (259)** — 0 failed, 0 skipped. Duration **48.51 s** (start 05:14:28). |
| 7 | `$env:PYTHONPATH="C:\Users\ASUS\AppData\Local\Temp\opencode\fa165"; python -m pytest tests/unit/test_csrf_origin_guard.py tests/unit/test_cors_allowlist.py tests/unit/test_session_cookie_samesite.py -q` | `backend/servers/fastapi` | **22 passed in 0.81 s** — 0 failed. |
| 8 | `grep "INSERT INTO mcp_servers\|UPDATE mcp_servers\|DELETE FROM mcp_servers\|orchestration.json" backend/src` | repo root | Exactly **6** SQL statements in **3 logical write paths** + the file writer `McpConfigService.ts:126-133`. **No fourth write path**; `McpServerConfigRepository.ts` contains only `SELECT` statements. |
| 9 | `grep "api/mcp-servers" backend/src` and `grep "new Hono(\|app.use('/api/mcp\|host:" backend/src` | repo root | The `/api/mcp-servers/*` guard is registered in exactly one place (`HttpRouteRegistrar-middleware.ts:74-83`); the `/api/sa4e-215/mcp/servers` gate is per-handler; **one** production Hono app is assembled (`HttpRouteRegistrar.ts:39`) and the listener binds `127.0.0.1` (`HttpServer.ts:50`). No shadowing mount, no second app instance, no websocket/static bypass of the MCP-config surface was found. |
| 10 | `grep "FASTAPI_ALLOWED_ORIGINS\|SDLC_SESSION_COOKIE_SAMESITE" backend --include=*.yml` | repo root | **2** matches — `backend/docker-compose.yml:29` and `backend/docker-compose.dev.yml:51`. Neither compose file defines a FastAPI service (`docker-compose.yml:8-89` defines the Node backend and PostgreSQL only). |
| 11 | `git status --short \| Measure-Object -Line` and `git status --short -- documents/SECURITY-REPORT.md` | repo root | **982** entries **after** the append (unchanged); the report itself is `?? documents/SECURITY-REPORT.md` (untracked, as it was before this pass). |
| 12 | `(Get-Content documents\SECURITY-REPORT.md).Count` | repo root | **1502** lines immediately before this section; the final count is stated in the last line of this section. |

**No `git commit`, `git add`, `git stash`, `git checkout --`, `git restore` or `git clean` command was executed at any point in this pass.** Only read-only git commands were used (`git status`, `git diff`, `git log`, `git show`).

### H. Self-check

| # | Check | Result |
|---|---|---|
| 1 | **The only file I wrote is `documents/SECURITY-REPORT.md`.** | ✅ Confirmed. The four `stream_write_file` calls in this pass all targeted `documents/SECURITY-REPORT.md` with `mode: "append"`. No production source, test, config, dependency or build file was created, modified, deleted, renamed or reformatted. All three throw-away scripts live outside the repository in `C:\Users\ASUS\AppData\Local\Temp\opencode\`. |
| 2 | **No `git commit` / `git add` / `git stash` / `git checkout --` / `git restore` / `git clean` was executed.** | ✅ Confirmed — see the statement at the end of section G. All changes remain **uncommitted**. |
| 3 | **One new top-level section appended at the END of the file; no existing line was reworded.** | ✅ Confirmed. The section title is `## Re-review 2026-11-28 #2 — SA4E-445 fix #9 gap (a) closure verification (RES-01 … RES-07)` and it was appended after the previous re-review section, which is left intact as the audit trail. **One exception is disclosed below.** |
| 4 | **One mechanical correction was applied to a line inside my own new section.** | ⚠️ **Disclosed for full transparency.** The append of `B.1` rendered the regex literal in row 3 as `/^[A-Za-z_][A-Za-z0-9_]*\u0024/` (an escape artifact of the JavaScript template used to build the append payload) instead of `/^[A-Za-z_][A-Za-z0-9_]*\$/`. I corrected that **single character sequence** so that the evidence anchor matches `McpEnvPolicy.ts:52` exactly. **No line that existed before this pass was touched** — the correction is inside text that was appended minutes earlier in the same pass, and it changes no verdict, no score and no finding. It is recorded here rather than left silent. |
| 5 | **Every verdict is anchored in the CURRENT source with a verified `file:line`.** | ✅ Confirmed. Every evidence cell in sections B and C names a file and a line range that I opened and read in this pass. KB/memory was used only to enumerate what to check, never as a finding source. |
| 6 | **No vulnerability was fabricated; anything unverifiable is stated as such.** | ✅ Confirmed. `F` lists 11 explicit limitations. The two items I could not confirm are labelled as such in the body: the `PYTHONEXECUTABLE` loader effect (L-2, "potential", not asserted) and the Electron renderer origin (L-3). |
| 7 | **The planted-binary experiment was run outside the repository and no exploit was run against a running application.** | ✅ Confirmed — see `G` commands 3–5 and `F` L-1. No long-lived backend server was started on any port. |
| 8 | **Test totals are my own measurements and they match the orchestrator's.** | ✅ Backend: **32 test files / 259 tests, all passing** (`G` command 6). FastAPI: **22 passed** (`G` command 7). The **full** backend suite was **not** run (L-4); the 9 failing files / 12 failing tests quoted in E-6 are the orchestrator's pre-existing measurement, not mine. |
| 9 | **The working tree was not disturbed.** | ✅ `git status --short \| Measure-Object -Line` = **982** before and **982** after the pass. |
| 10 | **Nothing found was fixed.** | ✅ Confirmed — this is a reviewer pass. Every remediation in this report is explicitly marked *"(report only)"*. |
| 11 | **The pre-existing findings were re-scored, not deleted.** | ✅ `A.2` re-scores HIGH-01 / MED-01 / MED-02 / LOW-01 / INFO-01 with explicit vectors and scores; `C.0` reconciles the tally; the previous section's arithmetic slip (7.7 vs the correct **7.8**) is corrected in a note rather than edited away. |
| 12 | **Line count before / after the append.** | ✅ **Before: 1086** (`G` command 2). **After: stated in the final line below.** |

---

> **Final verification.** `documents/SECURITY-REPORT.md` was **1086 lines before** this append and is **`1544` lines after** it. `git status --short | Measure-Object -Line` = **982** both before and after. The only file written by this pass is `documents/SECURITY-REPORT.md`; no commit, add, stash, checkout, restore or clean was executed.


---

## Re-review 2026-11-28 #3 — SA4E-445 fix #9 final closure verification (NEW-01 … NEW-08)

> **Scope.** Third independent reviewer pass over SA4E-445 fix #9 (the J8/J9/J10/J11/J12/J13/J14 hardening of the MCP server-configuration surface). This section re-verifies the eight findings of the first re-review (**NEW-01 … NEW-08**) and the four residual findings that survived it (**RES-03, RES-04, RES-06, RES-07**) against the **current** working tree, and records six **new** residual issues (**NEW-09 … NEW-14**) that the fixes themselves exposed.
>
> **Method.** Every verdict is anchored in the current source with a verified `file:line`. KB/memory was used only to enumerate what to check — never as a finding source. Where a claim could not be verified it is stated as unverifiable rather than asserted. Nothing found here was fixed: this is a reviewer pass and every remediation is marked *(report only)*.

### A. Verdict tables

#### A.1 NEW-01 … NEW-08 — closure verdicts

| ID | Finding (first re-review) | Prior | Verdict | Now | Carried by |
|---|---|---|---|---|---|
| NEW-01 | Per-server `env` map discloses secrets over the read APIs | Medium 5.5 | **PARTIALLY CLOSED** | **Medium 5.5** | NEW-09 |
| NEW-02(a) | Project-dimension BOLA on the SA4E-215 MCP-server routes | Medium 6.6 (shared) | **PARTIALLY CLOSED** | **Medium 6.1** | NEW-10 |
| NEW-02(b) | `allowedServers` scope not enforced on the MCP-server routes | Medium 6.6 (shared) | **CLOSED** | **0.0** | — |
| NEW-03 | Allowlisted interpreter can execute arbitrary code (by design) | Informational 0.0 | **CLOSED — accepted residual** | **0.0** | E-2 |
| NEW-04 | `Referrer-Policy: no-referrer` defeats the FastAPI CSRF guard in `lax` mode | Low (band Medium) 4.3 | **CLOSED** | **0.0** | LOW-01 residual (re-scored 3.1) |
| NEW-05 | MCP env deny-list incomplete (CA / git / pip families) | Informational 0.0 | **PARTIALLY CLOSED** | **Informational 0.0** | NEW-12 |
| NEW-06 | Rejected server is absent from the status surface | Informational 0.0 | **CLOSED** | **0.0** | NEW-14 (behaviour note) |
| NEW-07 | Both `url` and `command` accepted in one config | Informational 0.0 | **CLOSED** | **0.0** | — |
| NEW-08 | DNS rebinding defeats the always-blocked URL class | Low 3.3 | **PARTIALLY CLOSED** | **Low 2.5** | NEW-11 |

#### A.2 RES-03 / RES-04 / RES-06 / RES-07 — verdicts

| ID | Residual (second re-review) | Prior | Verdict | Now | Carried by |
|---|---|---|---|---|---|
| RES-03 | `allowedServers` scope **and** the project dimension not enforced on the SA4E-215 surface | Low (band Medium) 4.4 | **CLOSED** | **0.0** | NEW-10 (project dimension) |
| RES-04 | URL policy for the SSE / streamable-HTTP transports | Low 3.3 | **PARTIALLY CLOSED** | **Low 2.5** | NEW-11 |
| RES-06 | Middleware-order explanation in `main.py` inverted | Informational 0.0 | **CLOSED** | **0.0** | — |
| RES-07 | No FastAPI deployment manifest in this repository | Informational 0.0 | **PARTIALLY CLOSED** | **Informational 0.0** | — (operator responsibility) |

#### A.3 Re-scored pre-existing findings

| ID | Finding | Previous | Now | CVSS v3.1 vector | Movement |
|---|---|---|---|---|---|
| HIGH-01 | Unauthenticated write to the MCP-configuration APIs → arbitrary code execution | 7.8 (High) | **6.7 (Medium)** | `AV:L/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H` | `PR:L → PR:H` — the six-step bypass is fully blocked; only the documented role capability remains |
| MED-01 | Interpreter inline-eval flags (`-e` / `--eval` / `-p` / `--print`) | 0.0 | **0.0** | — | unchanged, still closed |
| MED-02 | `PYTHONPATH` / `NODE_PATH` removed from the forwarded child environment | 0.0 | **0.0** | — | unchanged, still closed |
| LOW-01 | CSRF guard trust decision in FastAPI (`lax` mode only) | 4.3 (band Medium) | **3.1 (Low)** | `AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:L/A:N` | `AC:L → AC:H` (needs a Fetch-Metadata-capable browser and the non-default `lax` cookie mode); **0.0** in the default `strict` mode |
| INFO-01 | Pre-existing `configViolationResponse` / `mcpConfigViolation` helpers left unused | 0.0 | **0.0** | — | unchanged, still informational |

#### A.4 Overall risk rating

**Overall risk rating: Medium.** No Critical and no High finding is open. All six original HIGH-01 attack steps are blocked; what remains of HIGH-01 is the documented purpose of the `MCP_MANAGE` role, re-scored with `PR:H`.

**Open-item tally — non-double-counting rule.** NEW-01 / NEW-02(a) / NEW-05 / NEW-08 are recorded as *partially closed*: their surviving severity is carried by NEW-09 / NEW-10 / NEW-12 / NEW-11 and is **not** counted a second time.

| Severity | Open items | Count |
|---|---|---|
| 🔴 Critical | — | **0** |
| 🟠 High | — | **0** |
| 🟡 Medium | NEW-09, NEW-10 | **2** |
| 🔵 Low | NEW-11 (= the RES-04 residual), LOW-01 residual (`lax` mode only) | **2** |
| ℹ️ Informational | NEW-12, NEW-13, NEW-14, NEW-15, NEW-16, RES-07 | **6** |

### B. Per-finding verification

#### B.1 NEW-01 … NEW-04

| ID | Claim to verify | Verification performed | Evidence (current source) | Verdict |
|---|---|---|---|---|
| NEW-01 | Every read path masks the per-server `env` values, while the write and spawn paths keep the real values | Read the redaction module, the three read models and the two write/spawn paths; measured the validator's response to a URL and an args array carrying secrets | `McpEnvRedaction.ts:21` (`REDACTED_ENV_VALUE`), `:28-33` (`redactMcpEnv`), `:40-42` (`redactMcpServerConfig`); masked at `mcp-servers-row.ts:35`, `McpConfigRoutes-handlers.ts:16` and `:63`, `mcp-admin-view.ts:11` and `:73`; real values kept at `mcp-servers-create.ts:73`, `McpConfigService.ts:172`, `child-env.ts:55-63`, `mcp-admin-handlers.ts:86`, `McpServerConfigRepository.ts:72` | **PARTIALLY CLOSED** — the `env` map is masked everywhere it is read, but `url` and `args` are still returned verbatim → **NEW-09** |
| NEW-02(a) | A caller that declares a project scope is confined to it, and LIST never returns every project | Verified the absence of a user→project mapping in the schema, read the LIST and by-id handlers, and executed the real Hono route group against a seeded two-project SQLite database | No user→project mapping exists: `admin/db/schema-ddl.ts:33-46`, `:56-63`, `:65-76`; `admin/db/schema.ts:59-65`; `engine/query/code-intel-isolation.ts:21-24` (the project is derived from the **request**, not from the authenticated DB user). LIST pinned to the default project at `mcp-servers-list.ts:45` and `mcp-project-scope.ts:52-57`; by-id predicate at `mcp-servers-get.ts:29` and `:44`, `mcp-servers-update.ts:53`, `:78`, `:95`, `mcp-servers-delete.ts:28` and `:32`; clause built at `mcp-project-scope.ts:63-65` | **PARTIALLY CLOSED** — the declared scope is enforced (mismatched scope → 404), but with **no** declared scope the by-id queries carry **no** project predicate → **NEW-10** |
| NEW-02(b) | The `roleData.allowedServers` scope is enforced on every MCP-configuration surface | Grepped every call site of the shared helpers, read the file-based and SA4E-215 adapters, and executed the scope semantics matrix | Shared implementation `mcp-server-scope.ts:45-51`, `:54-58`, `:61-64`, `:70-72`, `:81-84`, `:87-91`, `:101-104` (scope key documented at `:20-27`); file-based adapter `McpConfigRoutes-scope.ts:31-33`, `:36-38`, `:41-43` used at `McpConfigRoutes-handlers.ts:36`, `:55`, `:74`, `:95`, `:114`, `:133`; SA4E-215 at `mcp-servers-get.ts:42`, `mcp-servers-update.ts:109`, `mcp-servers-delete.ts:43`, `mcp-servers-list.ts:49`, `mcp-servers-create.ts:135`; admin re-export `mcp-crud-shared.ts:22` (existing call sites `mcp-crud-update.ts:162`, `mcp-crud-delete.ts:36` unchanged) | **CLOSED** |
| NEW-03 | The allowlist is not a sandbox — `npx` / `node` / `python` remain arbitrary-code-capable | Read the allowlist module header and the default allowlist | `McpCommandAllowlist.ts:31` (default allowlist), `:65-67` (*"The allowlist narrows the surface, it is NOT a sandbox"*) | **CLOSED — accepted residual** (E-2). The capability requires `MCP_MANAGE` and is the documented purpose of that role. |
| NEW-04 | A cross-site top-level `GET` with `Referrer-Policy: no-referrer` still bypasses the FastAPI CSRF guard in `lax` mode | Read the new `Sec-Fetch-Site` branch of the guard and its allowlist branch; ran the FastAPI security test subset | `utils/cors_policy.py:32` (the `CROSS_SITE_FETCH_SITE` constant), `:61-75` (the allowlist); `main.py:123-129` — the *no-Origin* branch now also requires `not is_cross_site_request`; the *allowlisted-Origin* branch at `main.py:130-132` is unchanged; preconditions unchanged at `main.py:169-172`; the 403 body unchanged at `main.py:175-178`; pinned by `tests/unit/test_csrf_origin_guard.py:130-210` | **CLOSED** — a browser that sends `Sec-Fetch-Site: cross-site` is now rejected even without `Origin`/`Referer`. Residual folded into LOW-01 (3.1). |

#### B.2 NEW-05 … NEW-08

| ID | Claim to verify | Verification performed | Evidence (current source) | Verdict |
|---|---|---|---|---|
| NEW-05 | The env deny-list is extended to the CA / npm / interpreter-startup families | Read the deny-list, measured the validation layer and the spawn layer for every name | Deny-list `McpEnvPolicy.ts:32-60` (27 names, was 21), prefix list `:73-75` (`NPM_CONFIG_`), `isDeniedEnvKey` `:101-105`, `validateMcpEnv` `:122-139`, `assertSafeChildEnv` `:145-157` | **PARTIALLY CLOSED** — the nine previously-reported names are now denied at **both** layers; ten further names of the same class are still accepted → **NEW-12** |
| NEW-06 | A persisted server that is rejected by policy becomes **visible** with an explicit state instead of silently disappearing | Read the loader, the manager, the state contract and the state tracker; read the dedicated regression test | `McpServerConfigLoader.ts:8`, `:77`, `:87` (documented + logged); `McpClientManager.ts:61`, `:164-175` (`registerRejectedServers` → `transition(name, 'invalid', violations)`); state contract `types/health.ts:14`, `:100`, `:105`; `ConnectionStateTracker.ts:56-73`, `:122-134`; regression test `__tests__/McpServerConfigLoader.invalid-state.test.ts:78-125` | **CLOSED** — the status contract was **extended** (`invalid` added to the union and to the transition map), not broken. Side effect recorded as NEW-14. |
| NEW-07 | A configuration that carries **both** `url` and `command` is rejected | Measured the validator with four shape combinations | `McpServerConfigValidator.ts:38`, `:98-102`; HTTP 400 surfaced at `mcp-servers-config.ts:31-36`, `mcp-crud-shared.ts:39-43`, `McpConfigService.ts:68-75` | **CLOSED** — both → *"Only one of url or command may be set"*; url-only → no violation; command-only → no violation; neither → *"Either url or command is required"* |
| NEW-08 | The URL policy resolves DNS and classifies the **resolved** address | Read the new DNS layer and every call site; measured the classifier against public / private / loopback / metadata addresses | `McpUrlPolicy-dns.ts:38` (2 s lookup timeout), `:56-70` (`resolveMcpHostAddresses`), `:78-80` (`classifyResolvedAddress`), `:100-106` (`validateResolvedMcpAddresses`), `:114-127` (`validateMcpUrlResolved`); wired at `McpConfigService.ts:70` and `:92`, `mcp-servers-create.ts:38`, `mcp-servers-update.ts:60`, `mcp-crud-create.ts:41`, `mcp-crud-update.ts:65`, `McpServerConfigLoader.ts:81`, `McpClientManager.ts:103` → `McpClientManager-connect.ts:33` | **PARTIALLY CLOSED** — the address that was validated is **not** the address that is connected (DNS is re-resolved by the SDK) → **NEW-11** |

#### B.3 RES-03 / RES-04 / RES-06 / RES-07

| ID | Claim to verify | Verification performed | Evidence (current source) | Verdict |
|---|---|---|---|---|
| RES-03 | A dedicated RBAC guard exists, fails closed, covers every MCP-configuration surface and is registered **before** the routes are mounted | Re-read the guard, the registration order and every handler gate | `sa4e-permission-guard.ts:53-62`, `:81` (the scope hand-off to the handlers); `mcp-server-scope.ts:45-91` (scope enforcement — NEW-02(b)); `HttpRouteRegistrar-middleware.ts:74`, `:75`, `:83` (auth → session → permission, registered before the mount at `HttpRouteRegistrar.ts:43` before `:46`) | **CLOSED** — the *permission* dimension and the *allowedServers* dimension are both closed. The *project* dimension is tracked separately as NEW-10. |
| RES-04 | The URL policy enforces every category, works with the escape hatches, and does not follow redirects | Read the policy, re-verified the SDK redirect behaviour, and exercised the new DNS layer | `McpUrlPolicy.ts:73`, `:75-77`, `:78`, `:84`, `:86-87`, `:95-106`, `:121-123`, `:126-128`, `:131-143`; SDK `@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js:34` and `:103`, `sse.js:27` set `redirectPolicy === 'follow'`; `health/TransportFactory.ts:14` and `:17` never set it → redirects are **not** followed | **PARTIALLY CLOSED** — the literal-hostname categories are all enforced and the redirect variant stays refuted; the resolved-address check is now in place but not pinned → **NEW-11** (2.5) |
| RES-06 | The middleware-order explanation in `main.py` is correct | Read the docstring and the test that pins the order | `main.py:152-159` — *"LAST registered middleware is the OUTERMOST"*; the test docstring was corrected at `tests/unit/test_csrf_origin_guard.py:8-14` and the order is pinned at `:257-270` | **CLOSED** — the earlier `main.py:148-150` sentence was factually wrong (Starlette reverses the list before wrapping, so the **last** registered is outermost); it is now corrected. |
| RES-07 | `FASTAPI_ALLOWED_ORIGINS` is enforced by a deployment artefact | Searched the whole repository for a FastAPI service definition, Dockerfile, k8s manifest or helm chart | `backend/docker-compose.yml:8-89` defines the Node backend and PostgreSQL only (the file itself says so at `:24-28`); `backend/docker-compose.dev.yml:47-51`; no Dockerfile / k8s / helm artefact for the FastAPI service exists under `backend/`; `backend/servers/fastapi/.env.example` is a template only | **PARTIALLY CLOSED** — the template, the startup warning (`utils/cors_policy.py:50-63`) and the compose entries exist, but the artefact that would actually deploy the service is still outside this repository. Unchanged at **Informational 0.0**. |

#### B.4 Measurement matrix (all measurements executed in this pass)

| # | Experiment | Result |
|---|---|---|
| M-1 | `validateMcpServerConfig({ url: 'https://user:sup3rSecret@host.example/mcp' })` | **no violation** → **NEW-09** |
| M-2 | `validateMcpServerConfig({ command: 'npx', args: ['-y','pkg','--api-key=ARGSECRET','--token=TOKENSECRET'] })` | **no violation** → **NEW-09** |
| M-3 | `validateMcpServerConfig({ command: 'npx', args: ['-y','pkg'], headers: { Authorization: 'Bearer HEADERSECRET' } })` | **no violation** → **NEW-09** |
| M-4 | `redactMcpEnv({ GITHUB_TOKEN: 'ghp_secret', API_KEY: 'another-secret' })` | `{"GITHUB_TOKEN":"***","API_KEY":"***"}`; `redactMcpServerConfig` masks `env` and **does not mutate** the input (input still `{"TOKEN":"secret"}`) → NEW-01 env map closed |
| M-5 | Scope semantics — absent → `readAllowedServers` = `null`, `isServerAllowed` = true; wildcard `'*'` → `null` / true; explicit list → true inside, false outside; empty list → `isScopedRole` = true, `isServerAllowed` = false (deny-all); non-array → `null` (unrestricted) | matches the pre-existing admin semantics → **NEW-02(b) closed** |
| M-6 | GET by-id of a **project-B** server with **no** declared project scope | **status 200** — the foreign row and its full definition are returned → **NEW-10** |
| M-7 | GET by-id of a **project-A** server with a **mismatched** declared scope (`?projectId=B`) | **status 404** (`ERR_006`) → the declared scope is enforced |
| M-8 | GET by-id of a project-A server with a **matching** declared scope (`?projectId=A`) | **status 200** |
| M-9 | GET by-id of a project-A server with the header `X-Project-Id: B` | **status 404** |
| M-10 | PUT by-id of a **project-B** server with **no** declared scope | **status 200** and the row was really modified — `{"disabled":1,"project_id":"rr3-proj-b"}` → **NEW-10** |
| M-11 | DELETE by-id of a **project-B** server with **no** declared scope | **status 200** and the row is **gone** (the follow-up `SELECT` returns `undefined`) → **NEW-10** |
| M-12 | LIST with **no** declared scope | **status 200**, `projects=["rr3-proj-a"]`, `count=1` → never every project |
| M-13 | LIST with `X-Project-Id: B` | **status 200**, only project-B rows → the header is honoured |
| M-14 | `classifyResolvedAddress` | `169.254.169.254` → `blocked`; `fe80::1` → `blocked`; `fc00::1` → `blocked`; `10.0.0.5` → `private`; `127.0.0.1` → `loopback`; `93.184.216.34` → `public` |
| M-15 | `validateResolvedMcpAddresses` | `[public, metadata]` → **rejected** (*"URL resolves to a link-local, cloud-metadata or unspecified address (169.254.169.254)"*); `[public, private]` → **rejected**; `[public]` → accepted; `[loopback]` → accepted by default, **rejected** with `SDLC_MCP_ALLOW_LOOPBACK_URLS=0` |
| M-16 | `resolveMcpHostAddresses('.invalid')` → `null`; `validateMcpUrlResolved('.invalid')` → `[]` | the documented **fail-open** rule for an unresolvable host; the literal-hostname decision still applies |
| M-17 | `validateMcpServerConfigAsync` | public URL → no violation; metadata literal → rejected (*"URL must not point at a link-local, cloud-metadata or unspecified address"*) |
| M-18 | Env deny-list | 27 names + 1 prefix (`NPM_CONFIG_`); `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`, `PYTHONEXECUTABLE`, `PYTHONINSPECT`, `NODE_REPL_EXTERNAL_MODULE`, `LD_AUDIT`, `npm_config_registry` → **denied at both layers** (validation violation **and** spawn **THROWS**), case-insensitively (`NPM_CONFIG_REGISTRY`, `Npm_Config_Registry` likewise) → **NEW-05 partially closed** |
| M-19 | Env deny-list — still accepted by **both** layers | `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `REQUESTS_CA_BUNDLE`, `GIT_CONFIG_GLOBAL`, `GIT_SSL_NO_VERIFY`, `NODE_EXTRA_CA_CERTS_FILE`, `PIP_INDEX_URL`, `UV_INDEX_URL`, `UV_EXTRA_INDEX_URL`, `PYTHONWARNINGS`, `PYTHONDONTWRITEBYTECODE` → **NEW-12** |
| M-20 | `isDeniedEnvKey('Path')` → true; malformed `" PATH"` → *"Invalid environment variable name"* | the deny-list is case-insensitive and the name syntax is enforced |
| M-21 | Config shape checks (J11) | non-array `args` → *"Arguments must be an array of strings"*; non-string element → *"Arguments must be strings"*; non-object `env` → *"Environment overrides must be an object of string values"*; non-string env value → *"Environment variable value must be a string"*; the validator does **not** throw on a prototype-polluting `args` object |
| M-22 | `url` + `command` both set | **rejected** — *"Only one of url or command may be set"* → NEW-07 closed |

### C. NEW residual issues found during this pass

> These six items were **not** present in the previous two reviews. They are the direct by-products of the fix #9 hardening: each of them sits next to a control that was added, tightened or re-scoped by the fix, and is only visible once the new control is read in full.

#### C.1 NEW-09 — secrets in `url` and `args` are still returned verbatim by the read APIs — **MEDIUM**

| Attribute | Value |
|---|---|
| Severity | **Medium** |
| OWASP | A01:2021 Broken Access Control; A02:2021 Cryptographic Failures |
| CWE | CWE-200: Exposure of Sensitive Information to an Unauthorized Actor; CWE-522: Insufficiently Protected Credentials |
| CVSS | **5.5** (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N`) |
| Location | `backend/src/server/routes/mcp/mcp-servers-row.ts:32` and `:34`; `backend/src/server/routes/admin/mcp-admin-view.ts:67` and `:71`; `backend/src/modules/orchestration/McpConfigRoutes-handlers.ts:63` (the spread of the whole config) |

**Description.** NEW-01 was closed by masking the `env` map on every read path. The **same read models** return the two sibling fields that carry credentials just as commonly, and they are **not** masked:

- `url` — `mcp-servers-row.ts:32` returns `r.url` verbatim. A URL of the form `https://user:sup3rSecret@host.example/mcp` carries the password in the **userinfo** part of the URL.
- `args` — `mcp-servers-row.ts:34` returns the parsed argv array verbatim. `--api-key=<key>`, `--token=<token>` and `--password=<pw>` are the ordinary way to pass a credential to an MCP server.

**[measured]** `validateMcpServerConfig({ url: 'https://user:sup3rSecret@host.example/mcp' })` returns **no violation** (M-1); the same holds for `http://` (M-1), for an `args` array carrying `--api-key=ARGSECRET` / `--token=TOKENSECRET` (M-2) and for a `headers` map carrying `Authorization: Bearer HEADERSECRET` (M-3). Nothing in the write path rejects or flags a credential embedded in those fields, so the values are persisted in clear text and then **echoed back** to any `MCP_ACCESS` holder (`grp-dev` is seeded with `MCP_ACCESS`).

**Impact.** Disclosure of the credentials of the child MCP servers to a **read-only** MCP principal — exactly the impact NEW-01 described, reached through two fields that the NEW-01 fix did not touch. The attacker still needs a valid session with `MCP_ACCESS`; they do **not** need `MCP_MANAGE`.

**Remediation (report only).** Extend the redaction module to the two sibling fields: strip the **userinfo** component from `url` in the read model (keep scheme + host + path), and mask the value of any argument that looks like a secret (`--api-key=…`, `--token=…`, `--password=…`, `--auth=…`, and any argument whose name contains `key`/`token`/`secret`/`password`/`passwd`/`credential`). Additionally, reject a `url` that carries userinfo **at write time** (`McpServerConfigValidator.ts`) — a credential in a URL is a configuration mistake that should never be persisted.

#### C.2 NEW-10 — an unscoped by-id request still crosses the project boundary — **MEDIUM**

| Attribute | Value |
|---|---|
| Severity | **Medium** |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-639: Authorization Bypass Through User-Controlled Key; CWE-863: Incorrect Authorization |
| CVSS | **6.1** (`AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N`) |
| Location | `backend/src/server/routes/mcp/mcp-project-scope.ts:63-65` (the empty-scope clause); `backend/src/server/routes/mcp/mcp-servers-get.ts:29` and `:44`; `mcp-servers-update.ts:53`, `:78`, `:95`; `mcp-servers-delete.ts:28` and `:32` |

**Description.** The NEW-02(a) fix added a `project_id` predicate to every by-id query, but the predicate is **conditional on the caller declaring a project scope**. `projectScopeClause` returns an **empty** clause when the scope is empty:

```typescript
export function projectScopeClause(scope: string): { clause: string; params: unknown[] } {
  if (!scope) return { clause: '', params: [] };
  return { clause: ' AND project_id = ?', params: [scope] };
}
```

`mcp-project-scope.ts:63-65`. The declared scope comes from the **request** (`?projectId=` query parameter, then the `X-Project-Id` header — `mcp-project-scope.ts:43-49`), so a caller that simply **omits** it addresses the request without any project predicate at all.

This is a deliberate design decision and it is **documented** in the module header (`mcp-project-scope.ts:16-27`): the codebase has **no** user→project mapping (`admin/db/schema-ddl.ts:33-46`, `:56-63`, `:65-76`; `admin/db/schema.ts:59-65`; the SA4E-41 tenant scope derives the project from the **request**, `engine/query/code-intel-isolation.ts:21-24`), so the project dimension can only be **scope-consistency**, not a tenancy boundary. The consequence is nevertheless a real cross-project access path.

**[measured]** (M-6 … M-13) with two projects seeded:

- GET by-id of a **project-B** server with **no** declared scope → **status 200**, the foreign row and its full definition are returned.
- PUT by-id of a **project-B** server with **no** declared scope → **status 200**, and the row really changed (`{"disabled":1,"project_id":"rr3-proj-b"}`).
- DELETE by-id of a **project-B** server with **no** declared scope → **status 200**, and the row is **gone**.
- The **declared** scope works: a mismatched `?projectId=` or `X-Project-Id:` → **404**; a matching scope → **200**; LIST without a scope is pinned to the default project.

**Impact.** An `MCP_ACCESS` holder reads any project's server definitions (including the `env` / `args` / `url` credentials of NEW-09), and an `MCP_MANAGE` holder modifies or deletes any project's server configuration. The blast radius is bounded by the fact that `MCP_MANAGE` is already a code-execution role (E-2), so this is scored `I:L` and not `I:H`.

**Remediation (report only).** The platform has no tenancy model, so the correct fix is to make the **unscoped** case fail closed for a route that addresses a project-scoped resource: when no project scope is declared, fall back to the **default project** exactly as LIST already does (`mcp-servers-list.ts:45`, `mcp-project-scope.ts:52-57`) instead of dropping the predicate. If a cross-project administration workflow is genuinely required, expose it on the **admin** surface (`/api/admin/mcp/servers`), which is already guarded by `MCP_MANAGE` and already carries the predicate (`mcp-crud-update.ts:60`, `mcp-crud-delete.ts:40`).

#### C.3 NEW-11 — the validated address is not the connected address (DNS TOCTOU) — **LOW**

| Attribute | Value |
|---|---|
| Severity | **Low** |
| OWASP | A10:2021 Server-Side Request Forgery |
| CWE | CWE-918: Server-Side Request Forgery; CWE-350: Reliance on Reverse DNS Resolution for a Security-Critical Action |
| CVSS | **2.5** (`AV:L/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N`) |
| Location | `backend/src/modules/orchestration/McpClientManager-connect.ts:33` (validate) and `:35` (connect); `backend/src/modules/orchestration/McpUrlPolicy-dns.ts:56-70`, `:114-127` |

**Description.** The NEW-08 fix resolves the hostname and classifies the **resolved** address — correctly, and with a fail-open rule for an unresolvable host that is documented in the module header. What it does **not** do is **pin** that address for the connection. The two moments remain separated:

```typescript
await assertConnectableMcpServerConfigAsync(name, config);   // line 33 — resolves + classifies
const transport = createTransport(name, config) as any;         // line 35 — hands the HOSTNAME to the SDK
```

`McpClientManager-connect.ts:33` and `:35`. The SDK resolves the hostname again when it opens the socket, so the first DNS answer wins at connect time. An attacker-controlled name that answers with a public address during the validation lookup and with `169.254.169.254` (or an RFC1918 address) during the connect lookup still reaches the internal target.

The score falls from 3.3 to **2.5** because the attack now needs **two** resolver answers (`AC:H`): the validation lookup must return an acceptable address and the connect lookup must return the blocked one.

**Impact.** Bounded SSRF from the backend into the internal / metadata network, gated on `MCP_MANAGE` to plant the URL. The always-blocked class (`169.254.169.254`, `fe80::/10`, `fc00::/7`, `0.0.0.0`) is what is at stake.

**Remediation (report only).** Pin the validated address for the connection: resolve once, validate the resolved set, and then connect to the **validated IP** with the original `Host` header / SNI preserved (a custom `undici` `Agent` with a pinned `connect` option, or an SDK transport that accepts a pre-resolved address). The repository already contains the pattern to copy: `backend/src/server/middleware/url-validator.ts` exposes `validateExternalUrl` and the resolved-address variant `validateExternalUrlResolved` used by the Pega artifact endpoint.

#### C.4 NEW-12 — the env deny-list is still not exhaustive — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** |
| OWASP | A05:2021 Security Misconfiguration |
| CWE | CWE-16: Configuration |
| CVSS | **0.0** |
| Location | `backend/src/modules/orchestration/McpEnvPolicy.ts:32-60` (the list), `:73-75` (the prefixes) |

**Description.** NEW-05 was partially closed: nine previously-reported names are now denied at **both** the validation and the spawn layer (M-18). The list is still an enumeration, and the same class of names survives it. **[measured]** the following ten are still accepted by **both** layers (M-19): `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `REQUESTS_CA_BUNDLE`, `GIT_CONFIG_GLOBAL`, `GIT_SSL_NO_VERIFY`, `NODE_EXTRA_CA_CERTS_FILE`, `PIP_INDEX_URL`, `UV_INDEX_URL`, `UV_EXTRA_INDEX_URL`, `PYTHONWARNINGS`.

The `*_CA_BUNDLE` / `*_CERT_FILE` family replaces the trust anchor the operator believes is in force; `GIT_SSL_NO_VERIFY` disables TLS verification outright; `GIT_CONFIG_GLOBAL` points git at an attacker-chosen configuration file; `PIP_INDEX_URL` / `UV_INDEX_URL` / `UV_EXTRA_INDEX_URL` redirect the package source of the child.

**Impact.** Bounded — the actor already needs `MCP_MANAGE`, which can run arbitrary code anyway (E-2). The incremental value is that the override lets an operator (or a careless configuration) *silently weaken* the child's transport security or redirect its package source.

**Remediation (report only).** Invert the model: the only legitimate use case of a per-server `env` map is a small set of per-server API tokens, so switch to an **allow-list** of permitted keys (or an allow-list of permitted key **prefixes** such as `*_TOKEN` / `*_API_KEY` / `*_URL`), and reject everything else. A deny-list can never be complete; an allow-list is complete by construction.

#### C.5 NEW-13 — the admin LIST / toggle / logs helpers ignore the `'*'` wildcard — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** (pre-existing, fail-closed) |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-863: Incorrect Authorization |
| CVSS | **0.0** |
| Location | `backend/src/server/routes/admin/mcp-admin-handlers.ts:17-23`, `:70-74` — against `:26-32` |

**Description.** The admin surface has **two** different implementations of the same `allowedServers` scope check. `rejectServerOutsideRestartScope` (`:26-32`) honours the literal `'*'` wildcard; `rejectServerOutsideScope` (`:17-23`) and `filterByAllowedServers` (`:70-74`) do **not** — a `'*'` list therefore matches **no** server. The shared, wildcard-aware helper (`mcp-server-scope.ts:45-51`, `:54-58`) is used by the admin update/delete routes (`mcp-crud-shared.ts:22`) but not by these three local helpers.

**Pre-existing, not introduced by the fix.** `git show HEAD:backend/src/server/routes/admin/mcp.ts` shows the identical behaviour in the pre-fix code: the LIST filter, the toggle check and the logs check ignore `'*'`, and only the restart check honours it. The fix only moved the code into `mcp-admin-handlers.ts`.

**Impact.** None in the insecure direction — the behaviour **fails closed** (a `'*'`-scoped role sees an empty list and is denied on toggle / logs). The impact is a functional inconsistency: an operator who grants `allowedServers: ['*']` gets a working restart but an empty admin list.

**Remediation (report only).** Replace the three local helpers with the shared wildcard-aware implementation (`mcp-server-scope.ts:45-64`, `:87-91`), so that the admin surface and the SA4E-215 surface have exactly one scope semantics.

#### C.6 NEW-14 — a rejected server is no longer pruned from the tool-proxy table — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** (hygiene / observability) |
| OWASP | A09:2021 Security Logging and Monitoring Failures |
| CWE | CWE-778: Insufficient Logging |
| CVSS | **0.0** |
| Location | `backend/src/bootstrap/tool-ingestion.ts:104-107`; `backend/src/modules/orchestration/McpClientManager.ts:61`, `:164-175` |

**Description.** The NEW-06 fix registers a rejected server in the state tracker with the explicit `invalid` state (`McpClientManager.ts:170-175`). `getServersStatus()` (`:61`) therefore now **includes** the rejected server, and the startup tool-ingestion prune derives its keep-list from exactly that call (`backend/src/bootstrap/tool-ingestion.ts:104-107`). The consequence is that the **proxy rows of a rejected server are no longer pruned** as orphans, because the rejected server now has a status entry.

**Impact.** No security impact. A stale row for a server that the policy rejected may remain in the `mcp_tools` table; the row cannot be executed (the server is never connected), but it is a hygiene regression introduced by the observability fix.

**Remediation (report only).** Derive the prune keep-list from the servers that are actually **connected** rather than from every status entry (for example filter `getServersStatus()` on `state === 'connected'`), or keep the rejected entries out of the prune input explicitly.

#### C.7 NEW-15 — the `code_file_meta` tenant fail-closed path is implemented by an empty-string binding, not by a `1=0` short-circuit — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** |
| OWASP | A01:2021 Broken Access Control |
| CWE | CWE-20: Improper Input Validation; CWE-284: Improper Access Control |
| CVSS | **0.0** |
| Location | `backend/src/engine/tools/code-file-meta.ts:52-55`; the failing assertion at `backend/src/engine/tools/__tests__/code-file-meta.test.ts:43-50` |

**Description.** The SA4E-445 thin tool `code_file_meta` must not return indexed metadata when no tenant scope is supplied. The test that pins that contract asserts that the executed SQL contains the literal `1=0` — i.e. that the handler **short-circuits** the query. The implementation instead binds an **empty string** as the project id:

```typescript
const row = await adapter.getAsync<{ content_hash: string; line_count: number | null }>(
  `SELECT content_hash, line_count FROM files WHERE project_id = ? AND relative_path = ?`,
  [projectId ?? '', filePath]
);
```

`code-file-meta.ts:52-55`. **[measured]** the test fails with *"expected 'SELECT content_hash, line_count FROM …' to contain '1=0'"*.

**Impact.** **No exploitable path was demonstrated.** With `project_id = ''` the predicate matches no indexed row, so the tool is fail-closed *by convention* rather than *by construction*, and the tool returns **metadata only** (`content_hash` + `line_count`) — never the file body. The risk is latent: if a row were ever indexed under an empty project id, the tool would answer without a tenant scope, and the SA4E-445 test that is supposed to prevent exactly that does not pass.

**Remediation (report only).** Make the fail-closed path explicit — if `projectId` is missing, return the empty envelope **without** querying (or execute a `... WHERE 1=0` statement), which is what the test already pins. This also removes the reliance on "no row is ever indexed under an empty project id".

#### C.8 NEW-16 — an orphaned SA4E-445 test file imports helpers that the fix removed — **INFORMATIONAL**

| Attribute | Value |
|---|---|
| Severity | **Informational** (test hygiene / quality gate) |
| OWASP | A05:2021 Security Misconfiguration |
| CWE | CWE-16: Configuration |
| CVSS | **0.0** |
| Location | `backend/src/server/routes/__tests__/sandbox-exec-win.test.ts:9` (the import) and `:13`, `:22`, `:28` (the three failing assertions); the removal is documented at `backend/src/server/routes/engine-patch-helpers.ts:4-8` |

**Description.** SA4E-445 moved the sandbox execution to the **client** and removed the backend helpers `validateSandboxInput` / `runSandboxCommand` / `recordSandboxExecution` / `resolveExecutableForPlatform` — the removal is documented in the module header (`engine-patch-helpers.ts:4-8`) and the corresponding SA4E-411 test block was deleted from `engine-patch-routes.it.test.ts` (the working-tree diff removes exactly those 24 lines). The standalone test file `sandbox-exec-win.test.ts` was **not** deleted with them and still imports the removed helpers:

```typescript
import { resolveExecutableForPlatform, runSandboxCommand } from '../engine-patch-helpers.js';
```

`sandbox-exec-win.test.ts:9`. **[measured]** all three of its tests fail with `TypeError: resolveExecutableForPlatform is not a function` / `TypeError: runSandboxCommand is not a function`.

**Impact.** **No production impact** — the helpers are intentionally gone and nothing calls them. The impact is on the **quality gate**: three tests of the SA4E-445 suite fail for a reason that belongs to SA4E-445 itself, so the suite that covers this ticket is **not green**, and a reader of the suite would wrongly conclude that a Windows sandbox-execution capability is broken.

**Remediation (report only).** Delete the orphaned file `backend/src/server/routes/__tests__/sandbox-exec-win.test.ts` (its subject moved to the extension), or re-point it at the client-side implementation. The file is **untracked** in the working tree, so removing it is a one-line operation with no risk to tracked history.

### D. Is HIGH-01 still exploitable in the current source?

**Short answer: no — not in any of its six original steps.** What remains is the *documented purpose* of the `MCP_MANAGE` role, not a bypass. HIGH-01 is therefore re-scored from **High (7.8)** to **Medium (6.7)** with `PR:L → PR:H`.

| # | Original attack step (first re-review) | Status today | Evidence (current source) |
|---|---|---|---|
| 1 | Any local process (no credentials) POSTs to `/api/mcp-servers` | **BLOCKED — 401** | `HttpRouteRegistrar-middleware.ts:74` (`jwtAuthStrict`) and `:75` (`requireSa4eSession`) are registered before the mount (`HttpRouteRegistrar.ts:43` before `:46` → `HttpRouteRegistrar-routes.ts:48`); `sa4e-session-guard.ts` fails closed on any error. Pinned by `mcp-config-routes.auth.it.test.ts:76-95` and `mcp-config-routes.rbac.it.test.ts:129-132`. |
| 2 | The write is persisted to `.code-intel/orchestration.json` | **BLOCKED — validation now precedes every write** | `McpConfigService.ts:68-75` (shape validation) and `:92` (async validation, including the DNS layer) run **before** `writeConfig` at `:100-101`; the merged config is validated before the write. The same validator runs on the two DB write paths (`mcp-servers-create.ts:38` before the `INSERT`; `mcp-crud-create.ts:41` before the `INSERT` and before the immediate `connectServer`). |
| 3 | The child receives the complete parent environment | **BLOCKED** | `health/TransportFactory.ts:19-23` → `buildChildEnv` (`health/child-env.ts:55-63`) copies only the 11 safe keys (`:23-35`) plus the validated per-server overrides; `NODE_PATH` is not in the forwarded list. The per-server override map is filtered by `assertSafeChildEnv` (`McpEnvPolicy.ts:145-157`), which **throws** on a denied key. |
| 4 | The malicious child is re-spawned on every backend restart | **BLOCKED** | The startup loader re-validates every persisted entry (`McpServerConfigLoader.ts:28-33`, `:44`, `:52`, `:61-63`, `:80-90`) and **skips** invalid ones with a warning (`:87`); `McpClientManager.connectServer` additionally refuses an invalid config before spawning (`McpClientManager.ts:103` → `McpServerConfigValidator.ts:164-171`) and re-checks it asynchronously (`McpClientManager-connect.ts:33`). An entry planted before the fix is quarantined at the next start. |
| 5 | Equivalent writes through the other two configuration APIs | **BLOCKED** | All three write paths call the **same** validator and all three require a permission: `/api/mcp-servers/*` via `requireMcpPermissionForMethod` (`HttpRouteRegistrar-middleware.ts:83`); `/api/sa4e-215/mcp/servers` via the per-handler gate (`mcp-servers-create.ts:129`, `mcp-servers-update.ts:93`, `mcp-servers-delete.ts:39`, `mcp-servers-list.ts:56`, `mcp-servers-get.ts:36`); `/api/admin/mcp/servers` via `requireMcpManage` (`mcp-crud-shared.ts:25-34`). The enumeration of the previous pass found **no fourth write path** and nothing changed. |
| 6 | Allowlist bypass through `config.env` (`PATH` / loader variables) | **BLOCKED** | **[measured]** The *raw* SDK is still hijackable (`PATH` override), but the production path is not: `createTransport` throws `"Environment variable may not be overridden by an MCP server config: PATH"`. Every case variant (`Path`, `path`, `PaTh`, `node_options`, …) and every whitespace-padded key is rejected by **both** the validation layer (`McpEnvPolicy.ts:101-105`, `:122-139`) and the spawn layer (`:145-157`) — **[measured]** `denied=true`, a validation violation, and the spawn **THROWS**. |

**What remains possible (and is *not* a bypass).** A principal who holds the `MCP_MANAGE` permission can still cause the backend to execute third-party code — `npx -y <pkg>`, `node <script>`, `python <script>`. That is the *purpose* of the permission (E-2, `McpCommandAllowlist.ts:65-67`), it requires an administrative role, and the allowlist plus the deny-list now constrain *how* the code is reached (`McpCommandAllowlist.ts:31`, `:70-73`; `McpEnvPolicy.ts:32-60`, `:73-75`).

**Preconditions for the re-scored Medium rating**

1. **Authenticated administrative principal.** The attacker needs a live session **and** the `MCP_MANAGE` permission (`sa4e-permission-guard.ts:88`). A `grp-dev` session (`MCP_ACCESS` only) can no longer write (`mcp-config-routes.rbac.it.test.ts:115-120`).
2. **Local reachability.** The backend HTTP listener binds `127.0.0.1` (`backend/src/server/HttpServer.ts:47-55` — `hostname: '127.0.0.1'` at `:50`), so the attacker must be on the same host (or able to reach that port through a local tunnel or proxy). There is exactly one production Hono app (`HttpRouteRegistrar.ts:39`) and no second listener.
3. **The escalation condition is unchanged.** If any deployment moves the bind address away from loopback, `AV` becomes `A` and the score rises accordingly; in a container or service deployment where the backend runs with privileges above the caller's account, re-score with `S:C`.
4. **Re-score trigger.** If `MCP_MANAGE` is granted to principals who are **not** trusted to execute code, restore **High (7.8)** and treat it as **Critical** in a container/service deployment.

### E. Accepted residual risks

These are **accepted**, not open defects. They are recorded so that the risk owner can make an informed decision; none of them is a closure gap.

| # | Accepted residual risk | Where it is decided | Why it is accepted | Operator mitigation |
|---|---|---|---|---|
| E-1 | **Loopback MCP URLs are allowed by default.** A URL-based MCP server may point at `http://127.0.0.1:<port>`, `http://localhost:<port>` or `http://[::1]:<port>`. | `backend/src/modules/orchestration/McpUrlPolicy.ts:16-19`, `:121-123`; the same rule after resolution at `McpUrlPolicy-dns.ts:87-89` | The primary use case of the feature is a **locally running** MCP server; forbidding loopback would make the feature unusable in its default deployment. Documented as a deliberate trade-off in both module headers. | Set `SDLC_MCP_ALLOW_LOOPBACK_URLS=0`. **[measured]** it blocks `127.0.0.1`, `localhost`, `[::1]`, `[::ffff:127.0.0.1]` and `127.1` — both as a literal host and as a **resolved** address (M-15). |
| E-2 | **`npx` / `node` / `python` remain arbitrary-code-capable.** The allowlist narrows *which interpreter* runs, never *what code* it runs. | `backend/src/modules/orchestration/McpCommandAllowlist.ts:31`, `:65-67`, `:70-73` | Managing MCP servers means running third-party servers; the permission (`MCP_MANAGE`) exists for exactly that. The inline-eval hole (`-e` / `--eval` / `-p` / `--print`) **is** closed. | Reduce `SDLC_MCP_ALLOWED_COMMANDS` (`McpCommandAllowlist.ts:28`, `:72-76`); run the backend under a dedicated low-privilege account; sandbox the container (read-only root, no network, `cap_drop: ALL` — already present in `backend/docker-compose.yml:52`). |
| E-3 | **No FastAPI deployment manifest in this repository.** The compose files run the Node backend and PostgreSQL only; the FastAPI service is deployed elsewhere. | `backend/docker-compose.yml:8-89` (and the explicit note at `:24-28`); `backend/docker-compose.dev.yml:47-51`; `backend/servers/fastapi/.env.example:1-6` | The FastAPI service is deployed **outside** this repository; the repository can only provide a template. | Copy `backend/servers/fastapi/.env.example` to `.env` in the FastAPI deployment and set `FASTAPI_ALLOWED_ORIGINS` explicitly. The app warns at startup when it is unset (`utils/cors_policy.py:50-63`). This is the accepted framing of RES-07. |
| E-4 | **`apiKeyAuth` is fail-open on `/mcp` when `CODE_INTEL_API_KEY` is unset.** | `backend/src/server/middleware/api-key-auth.ts:19`, `:49-53` | **Pre-existing and unchanged** by this work. The `/mcp` transport is the orchestrator's own tool surface, not the MCP-configuration surface. | Always set `CODE_INTEL_API_KEY` in a deployed environment. Note that `/mcp` is **not** protected by the new `MCP_ACCESS`/`MCP_MANAGE` guard, which is scoped to `/api/mcp-servers/*` and `/api/sa4e-215/mcp/servers`. |
| E-5 | **Pre-existing backend test failures (2 files / 2 tests).** `file-scanner.test.ts` and `file-scanner.part2.test.ts` fail because the indexer returns a 64-character SHA-256 `content_hash` while the (unmodified) tests still expect a 16-character hex digest. | the two test files **and** the implementation they exercise are **unmodified** in the working tree, so the failure exists at HEAD | Genuinely pre-existing and unrelated to SA4E-445. | Track separately from SA4E-445. The **three other** failing files of the full suite belong to the uncommitted working tree and are **not** accepted as pre-existing — they are reported as NEW-15 / NEW-16 and analysed in G. |
| E-6 | **The local Python environment cannot collect the full FastAPI unit suite.** The pre-installed interpreter ships `fastapi 0.110.0` with `starlette 1.7.0`, whose `Router.__init__()` does not accept `on_startup`; the test environment is the temporary tree `C:/Users/ASUS/AppData/Local/Temp/opencode/fa165`, in which `fastmcp` is not installed. | n/a — environment limitation, not a code defect | The repository's own security tests import the **real** application object, its middleware stack and its CORS configuration through `tests/unit/_api_main_stubs.py`; the security-relevant subset (`test_csrf_origin_guard.py`, `test_cors_allowlist.py`, `test_session_cookie_samesite.py`) is collected and passes. | Install the FastAPI requirements in the CI image; the `tests/unit` suite collects cleanly there. Recorded as F L-4. |
| E-7 | **A request with no `Origin`, no `Referer` and no `Sec-Fetch-Site` is treated as trusted** by the FastAPI CSRF guard. | `backend/servers/fastapi/api/main.py:123-129` | Deliberate: `curl`, MCP clients and server-to-server calls legitimately send none of these headers, and blocking them would break every non-browser client. | Accepted for non-browser clients. The browser-facing window it leaves open was NEW-04 and is now **closed** by the `Sec-Fetch-Site` branch (`utils/cors_policy.py:61-75`); what remains is folded into LOW-01 (3.1) and is **0.0** in the default `strict` cookie mode. |
| E-8 | **The VS Code extension reads the MCP configuration from the filesystem, not from the backend HTTP API.** | `extension/src/mcp-config-builder.ts`; `extension/src/indexer-discovery.ts:83-107` (reads `.kiro/settings/mcp.json` and `.code-intel/orchestration.json`) | This is why the NEW-01 redaction does **not** break the extension: the extension never consumes the masked API model. | None required. Recorded so that a future change which routes the extension through the API is re-checked against the redaction. |
| E-9 | **The `MCP_MANAGE` permission is a code-execution grant by design.** | `backend/src/server/middleware/sa4e-permission-guard.ts:25`, `:86-88`; `backend/src/modules/orchestration/McpCommandAllowlist.ts:65-67` | Managing third-party MCP servers is the feature. The finding is re-scored with `PR:H` (HIGH-01 → 6.7) rather than closed, so the capability stays visible. | Grant `MCP_MANAGE` only to principals who are trusted to execute code; re-score to High/Critical if that ever changes (D, precondition 4). |
| E-10 | **The project dimension is scope-consistency, not a tenancy boundary.** | `backend/src/server/routes/mcp/mcp-project-scope.ts:5-27` (the investigation result and the rules); `admin/db/schema-ddl.ts:33-46`, `:56-63`, `:65-76`; `engine/query/code-intel-isolation.ts:21-24` | The platform has **no** user→project mapping; inventing a tenancy model inside this module would be wrong. The fix therefore implements the strongest rule the model can express: a **declared** scope is enforced (404 on a mismatch) and LIST is pinned to the default project. | The residual gap that the accepted design leaves open is tracked as **NEW-10** (Medium 6.1) — it is **not** accepted as a closure gap and must be closed by falling back to the default project when no scope is declared. |

### F. Limitations of this verification

| # | Limitation | Why / consequence |
|---|---|---|
| L-1 | **No long-lived backend server was started and no request was sent to a live HTTP listener.** The route-level conclusions come from reading the current source, from the **shipped integration tests**, and from exercising the **real Hono route group in-process** (`createSa4e215Route()`) against a real admin SQLite database in a temporary workspace. | The dynamic half of the verification is limited to the isolated experiments of B.4 and G. This is a deliberate constraint of a reviewer pass, not an oversight. **No** server was started on any port, so no port conflict could be introduced. |
| L-2 | **The DNS-rebinding exploit was NOT executed** (no live resolver, no rebinding domain, no live connect). | NEW-08 / NEW-11 are derived from the source: the validator resolves and classifies (`McpUrlPolicy-dns.ts:56-70`, `:114-127`) but does **not** pin the address for the connection (`McpClientManager-connect.ts:33` and `:35`). The *absence* of a redirect vector was verified by reading the vendored SDK. |
| L-3 | **The FastAPI behaviour was verified through the repository's own test stubs**, not against the production ASGI server. | The application object, its middleware stack and its CORS configuration are the real ones (imported through `tests/unit/_api_main_stubs.py`). The behaviour of a **real browser** (whether it sends `Origin` / `Referer` / `Sec-Fetch-Site` on a navigation) cannot be executed here, which is why LOW-01 is reasoned from the documented browser behaviour rather than demonstrated. |
| L-4 | **The full FastAPI unit suite could not be COLLECTED in this environment.** `python -m pytest tests/unit -q` aborts with **19 collection errors** — all of them import-time dependency errors of the pre-installed interpreter (`fastapi 0.110.0` + `starlette 1.7.0` → `Router.__init__() got an unexpected keyword argument 'on_startup'`) and `ModuleNotFoundError: No module named 'fastmcp'`. | The **security-relevant subset** (`test_csrf_origin_guard.py`, `test_cors_allowlist.py`, `test_session_cookie_samesite.py`) is collected and **27 passed** (G, command 5). The remaining FastAPI unit files are outside the scope of SA4E-445 and could not be exercised here; this is an **environment** limitation (E-6), not a code defect, and it is **not** asserted as a pass. |
| L-5 | **No dependency CVE scan was performed** in this pass (same scope limitation as the two previous reviews). | Versions observed in the vendored tree: `hono@4.13.16`, `@modelcontextprotocol/sdk@1.32.1`. No `npm audit` / `pip-audit` was run, so no claim is made about the dependency CVE posture. |
| L-6 | **The SDK redirect conclusion was derived from the vendored `node_modules`, not from the deployed image.** | `@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js:34` / `:103` and `sse.js:27`. If the deployed container pins a different SDK version, the "redirects are not followed" conclusion must be re-checked. |
| L-7 | **The cross-project access was measured against a seeded two-project database in a temporary workspace**, not against a live multi-tenant deployment. | The temporary workspace is `C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-ws` (`CODE_INTEL_WORKSPACE` was pointed there, so the admin SQLite database was created **outside** the repository). The two projects, the two rows, the group, the user and the session were created by the throw-away script; the route group, the handlers and the SQL are the production ones. |
| L-8 | **The live `mcp_servers` table and `.code-intel/orchestration.json` were not audited** for pre-existing entries. | The live data directories hold operator data and are outside the audited scope. Note that RES-02 quarantines entries that are **invalid by policy**; an entry that is *valid by policy* (for example `npx -y <legitimate-package>`) still connects, by design (E-2). |
| L-9 | **The Electron renderer origin could not be determined** (unchanged from the first re-review). | `backend/servers/nextjs/` has no `package.json` and no Electron main process in this snapshot, so the renderer origin — which determines whether the loopback fallback allowlist is sufficient — cannot be checked. RES-07 stays a **risk statement**, not a confirmed defect. |
| L-10 | **The `headers` field of a server config was only measured at the validator level** (M-3). | The SA4E-215 read model (`mcp-servers-row.ts:26-42`) does not persist or return a `headers` column, so there is no read-back path for it today. M-3 is reported anyway, because the validator accepts a credential in that field and a future schema change could expose it. |
| L-11 | **The size gate was measured over the MCP-configuration production file set** (44 files, `backend/src/modules/orchestration/*.ts` + `backend/src/server/routes/mcp/*.ts` + `backend/src/server/routes/admin/mcp*.ts`, excluding `__tests__`). | 0 files exceed 200 lines; the maximum is 192 lines (`McpConfigRoutes-handlers.ts`). One **unrelated** pre-existing file in the wider orchestration tree exceeds the limit (`backend/src/modules/orchestration/content-proxy/artifact-source.ts`, 248 lines) — it is outside the MCP-configuration surface and is reported here for completeness, not as a SA4E-445 defect. |
| L-12 | **No live FastAPI or Node deployment was exercised end-to-end**; no infrastructure, container, network or TLS configuration was audited. | Static analysis plus in-process route execution cannot reach the runtime behaviour of a deployed image. Recorded honestly so that the scope of this pass is not over-read. |

### G. Commands executed (read-only inspection, isolated experiments, non-mutating test suites)

> All throw-away scripts live **outside** the repository in `C:/Users/ASUS/AppData/Local/Temp/opencode/`, and the temporary SQLite workspace was forced outside the repository with `CODE_INTEL_WORKSPACE=C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-ws`. No repository file was created, modified, deleted, renamed or reformatted by any command below except **`documents/SECURITY-REPORT.md` itself** (the append of this section plus the three in-section insertions disclosed in H row 4).

| # | Command | Working directory | Result |
|---|---|---|---|
| 1 | `git status --short | Measure-Object -Line` | repo root | **1004** modified/untracked entries **before** the append. The working tree was already dirty from earlier work; **none** of it was touched. Branch `main`, HEAD `ebfda683`. |
| 2 | `(Get-Content documents\SECURITY-REPORT.md).Count` | repo root | **1544** lines **before** the append (the required measurement). |
| 3 | `npx vitest run src/modules/orchestration src/server/routes/mcp src/server/routes/__tests__/mcp-admin-crud.validation.it.test.ts src/server/routes/__tests__/mcp-config-routes.auth.it.test.ts src/server/routes/__tests__/mcp-config-routes.env-redaction.it.test.ts src/server/routes/__tests__/mcp-config-routes.rbac.it.test.ts src/server/routes/__tests__/mcp-config-routes.scope.it.test.ts` | `backend/` | **Test Files 38 passed (38) — Tests 321 passed (321)** — 0 failed, 0 skipped. Duration **27.47 s** (start 08:42:18). This is the **MCP-configuration footprint subset**: the orchestration module, the whole `routes/mcp` tree and every `mcp-*` route test. (The orchestrator's earlier measurement for the same 38-file footprint was 38 files / 326 tests with a slightly different path filter — same green result.) |
| 4 | `npx vitest run src/modules/orchestration src/server/routes/mcp src/server/routes/admin` | `backend/` | **Test Files 38 passed (38) — Tests 353 passed (353)** — 0 failed. Duration **18.21 s** (start 08:25:25). The same footprint with the whole admin test directory instead of the `mcp-*` route tests. |
| 5 | `npx vitest run` (full suite; output captured to `C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-full-vitest.log`) | `backend/` | **Test Files 5 failed | 561 passed | 1 skipped (567); Tests 8 failed | 4402 passed | 22 skipped (4432)** — duration **505.59 s** (start 08:26:23), exit code **1**. The 5 failing files are listed and analysed below. |
| 6 | `$env:PYTHONPATH="C:/Users/ASUS/AppData/Local/Temp/opencode/fa165"; python -m pytest tests/unit/test_csrf_origin_guard.py tests/unit/test_cors_allowlist.py tests/unit/test_session_cookie_samesite.py -q` | `backend/servers/fastapi` | **27 passed in 0.95 s** — 0 failed. (The FastAPI security subset.) |
| 7 | `$env:PYTHONPATH="C:/Users/ASUS/AppData/Local/Temp/opencode/fa165"; python -m pytest tests/unit -q` | `backend/servers/fastapi` | **19 errors during collection in 3.91 s** — the **full** FastAPI unit suite cannot be collected in this environment (import-time dependency errors of the pre-installed interpreter: `fastapi 0.110.0` + `starlette 1.7.0`, and `ModuleNotFoundError: No module named 'fastmcp'`). See L-4 / E-6 — this is an environment limitation, **not** asserted as a pass. |
| 8 | `python -m compileall -q api utils` | `backend/servers/fastapi` | exit code **0** — every FastAPI module compiles. |
| 9 | `npx tsc -p tsconfig.json --noEmit` | `backend/` | exit code **0** — no type error. |
| 10 | size gate over `backend/src/modules/orchestration/*.ts` + `backend/src/server/routes/mcp/*.ts` + `backend/src/server/routes/admin/mcp*.ts` (excluding `__tests__`), counting lines per file | repo root | **44 production files, 0 over the 200-line limit**, maximum **192** lines (`McpConfigRoutes-handlers.ts`). (Over the wider orchestration tree one **unrelated** pre-existing file exceeds the limit — `backend/src/modules/orchestration/content-proxy/artifact-source.ts`, 248 lines; see L-11.) |
| 11 | `npx tsx C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-secrets.mts` | repo root | **NEW-09 evidence.** `{"url":"https://user:sup3rSecret@host.example/mcp"} => []`; the same for `http://`; `{"command":"npx","args":["-y","pkg","--api-key=ARGSECRET","--token=TOKENSECRET"]} => []`; `{"command":"npx","args":["-y","pkg"],"headers":{"Authorization":"Bearer HEADERSECRET"}} => []` — **no violation in any case**. |
| 12 | `npx tsx C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-project-scope.mts` (with `CODE_INTEL_WORKSPACE` pointed at the temporary workspace) | repo root | **NEW-10 evidence**, against the real `createSa4e215Route()` Hono group and a seeded two-project SQLite database. `GET by-id (NO projectId) of a server in project B :: status=200`; `GET by-id (projectId=B) of a server in project A :: status=404`; `GET by-id (projectId=A) of a server in project A :: status=200`; `PUT by-id (NO projectId) of a server in project B :: status=200` → `row after unscoped PUT :: {"disabled":1,"project_id":"rr3-proj-b"}`; `DELETE by-id (NO projectId) of a server in project B :: status=200` → `row after unscoped DELETE :: undefined`; `LIST (NO projectId) :: status=200 :: projects=["rr3-proj-a"] :: count=1`; `GET by-id (X-Project-Id=B) of a server in project A :: status=404`. |
| 13 | `npx tsx C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-project-scope2.mts` | repo root | **LIST scoping evidence** (second seed, before any delete): `LIST (no scope) :: status=200 :: ids=["rr3b-srv-a"] :: projects=["rr3-proj-a2"]`; `LIST (?projectId=<B>) :: status=200 :: ids=["rr3b-srv-b"]`; `LIST (X-Project-Id=B) :: status=200 :: ids=["rr3b-srv-b"] :: projects=["rr3-proj-b2"]`; `LIST (X-Project-Id=A) :: status=200 :: ids=["rr3b-srv-a"] :: projects=["rr3-proj-a2"]`. |
| 14 | `npx tsx C:/Users/ASUS/AppData/Local/Temp/opencode/rr3-check.mts` | repo root | **The full measurement matrix** (M-4 … M-22): the NEW-07 shape matrix (*both url and command :: "Only one of url or command may be set"*; *neither :: "Either url or command is required"*); the J11 shape checks (non-array `args`, non-string element, non-object `env`, non-string env value — all rejected, no throw); the deny-list (27 names + 1 prefix; 9 newly denied at **both** layers; 10 still accepted); the DNS classifier (`169.254.169.254` → blocked, `fe80::1` → blocked, `fc00::1` → blocked, `10.0.0.5` → private, `93.184.216.34` → public; `[public, metadata]` rejected; `[loopback]` rejected with the opt-out; `.invalid` → `null` → fail-open); the redaction (`{"GITHUB_TOKEN":"***","API_KEY":"***"}`, input not mutated); the scope semantics matrix (absent / wildcard / explicit / empty list / non-array). |
| 15 | `npx tsx C:/Users/ASUS/AppData/Local/Temp/opencode/cvss31.mts` and `cvss31b.mts` | repo root | **CVSS v3.1 calculator**, validated against the official reference vectors `9.8`, `7.5`, `6.1`, `7.4`, `10.0`. It recomputes every score quoted in this report: HIGH-01 `AV:L/AC:L/PR:L/.../C:H/I:H/A:H` = **7.8** → `AV:L/AC:L/PR:H/...` = **6.7**; LOW-01 `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N` = **4.3** → `AV:N/AC:H/...` = **3.1**; NEW-01/NEW-09 = **5.5**; NEW-02 (previous) = **6.6**; NEW-08 (previous) = **3.3**; NEW-10 = **6.1**; NEW-11 = **2.5**. **The previous report's scores are confirmed CORRECT — no correction is needed.** |
| 16 | `git show HEAD:backend/src/server/routes/admin/mcp.ts` | repo root | **NEW-13 pre-existing proof.** The pre-fix admin code filters the LIST by `allowedServers.includes(s.id)` and checks the toggle / logs routes with `!allowedServers.includes(serverId)` — neither honours the `'*'` wildcard — while the restart route does (`!allowedServers.includes('*') && !allowedServers.includes(serverId)`). Identical to the current `mcp-admin-handlers.ts`. |
| 17 | `git status --short -- <the five failing test files>` and `git diff -- backend/src/server/routes/__tests__/engine-patch-routes.it.test.ts` | repo root | **The composition of the 8 failing tests** (see the note below). `engine-patch-routes.it.test.ts` is **modified** by SA4E-445 and the diff **deletes** exactly 24 lines (the SA4E-411 sandbox-exec block that moved to the client); `code-file-meta.test.ts` and `sandbox-exec-win.test.ts` are **untracked** (new, SA4E-445); `file-scanner.test.ts` and `file-scanner.part2.test.ts` are **unmodified** (their implementation `file-scanner.ts` is unmodified too), so their failure exists at HEAD. |
| 18 | `git status --short | Measure-Object -Line` and `(Get-Content documents\SECURITY-REPORT.md).Count` | repo root | **1004** entries **after** the append (unchanged); the final report line count is stated in the last line of this section. |

**Composition of the 8 failing tests of the full suite (G, command 5).**

| Failing file | Tests | In the working tree? | Attributable to SA4E-445? | Assessment |
|---|---:|---|---|---|
| `src/engine/indexer/__tests__/file-scanner.test.ts` | 1 | **no** — unmodified | **no** | Genuinely pre-existing: the indexer returns a 64-character SHA-256 `content_hash` while the unmodified test still expects `/^[0-9a-f]{16}$/` (E-5). |
| `src/engine/indexer/__tests__/file-scanner.part2.test.ts` | 1 | **no** — unmodified | **no** | Same cause as above (E-5). |
| `src/engine/tools/__tests__/code-file-meta.test.ts` | 1 | **yes** — untracked, new, labelled SA4E-445 | **yes** | The SA4E-445 tenant fail-closed contract is asserted with `1=0` but implemented with an empty-string binding → **NEW-15**. No exploitable path demonstrated. |
| `src/server/routes/__tests__/sandbox-exec-win.test.ts` | 3 | **yes** — untracked, new, labelled SA4E-445 | **yes** | **Orphaned test file**: it imports the backend sandbox helpers that SA4E-445 deliberately removed → **NEW-16**. No production impact. |
| `src/server/routes/__tests__/engine-patch-routes.it.test.ts` | 2 | **yes** — modified by SA4E-445 (24 lines **deleted**) | **no** | An **SA4E-411 Wave 5** integration test whose `beforeEach` **hook timed out (10 000 ms)** on this Windows host. SA4E-445's only change to this file is the *deletion* of the sandbox-exec block, which **removed** one previously failing test. |

**Conclusion of the regression analysis.** There is **no production-code regression** attributable to SA4E-445 fix #9, and the MCP-configuration surface that the fix touches is **fully green** (G, commands 3 and 4 — 38 files / 321 tests and 38 files / 353 tests, 0 failed). But the SA4E-445 **test suite is not fully green**: **4 of the 8 failing tests** are SA4E-445's own new/untracked test files, which is a **quality-gate defect of the fix**, not an accepted residual. It is reported as NEW-15 and NEW-16 rather than being dismissed as pre-existing.

**No `git commit`, `git add`, `git stash`, `git checkout --`, `git restore` or `git clean` command was executed at any point in this pass.** Only read-only git commands were used (`git status`, `git diff`, `git log`, `git show`). All changes remain **uncommitted**.

### H. Self-check

| # | Check | Result |
|---|---|---|
| 1 | **The only file I wrote is `documents/SECURITY-REPORT.md`.** | ✅ Confirmed. The `stream_write_file` calls in this pass all targeted `documents/SECURITY-REPORT.md` with `mode: "append"`, plus the three in-section insertions disclosed in row 4. No production source, test, config, dependency or build file was created, modified, deleted, renamed or reformatted. All throw-away scripts live outside the repository in `C:/Users/ASUS/AppData/Local/Temp/opencode/`, and the temporary SQLite workspace was forced outside the repository with `CODE_INTEL_WORKSPACE`. |
| 2 | **No `git commit` / `git add` / `git stash` / `git checkout --` / `git restore` / `git clean` was executed.** | ✅ Confirmed — see the statement at the end of section G. All changes remain **uncommitted**. |
| 3 | **One new top-level section appended at the END of the file; no line that existed before this pass was reworded.** | ✅ Confirmed. The section title is exactly `## Re-review 2026-11-28 #3 — SA4E-445 fix #9 final closure verification (NEW-01 … NEW-08)` and it was appended after the previous re-review section, which is left intact as the audit trail. **Three in-section insertions are disclosed in row 4.** |
| 4 | **Three in-section edits were applied after the append — all inside the new section.** | ⚠️ **Disclosed for full transparency.** (a) `C.7` (NEW-15) and `C.8` (NEW-16) were inserted **before** `### D.` because the full-suite failure analysis (G, command 5) surfaced two additional residual items after `C.1 … C.6` had already been written; (b) the `A.4` Informational tally was updated from **4** to **6** to include NEW-15 and NEW-16; (c) the `E-5` row was rewritten because its original wording (*"no failure is attributed to SA4E-445 in this report"*) was **no longer accurate** once the full suite had been run. **No line that existed before this pass was touched**, no verdict, score or finding was deleted, and the previous sections remain byte-for-byte unchanged. |
| 5 | **Every verdict is anchored in the CURRENT source with a verified `file:line`.** | ✅ Confirmed. Every evidence cell in sections A, B, C, D and E names a file and a line range that I opened and read in this pass. KB/memory was used only to enumerate what to check, never as a finding source. |
| 6 | **No vulnerability was fabricated; anything unverifiable is stated as such.** | ✅ Confirmed. `F` lists 12 explicit limitations. The items that could not be confirmed are labelled as such in the body: the DNS-rebinding exploit was not executed (L-2), the browser behaviour behind LOW-01 cannot be executed here (L-3), the full FastAPI unit suite cannot be collected in this environment (L-4) and the Electron renderer origin remains undetermined (L-9). |
| 7 | **No exploit was run against a running application, and no long-lived server was started.** | ✅ Confirmed — see `G` commands 11–14 and `F` L-1. The dynamic evidence comes from the **real** route group executed **in-process** against a temporary SQLite database, and from the **source modules** imported directly. No backend was started on any port, so no port conflict could be introduced. |
| 8 | **Test totals are my own measurements.** | ✅ Backend subset: **38 test files / 321 tests, all passing** (`G` command 3) and **38 test files / 353 tests, all passing** (`G` command 4). Backend full suite: **5 failed files / 8 failed tests** out of 567 files / 4432 tests (`G` command 5), analysed file-by-file above. FastAPI security subset: **27 passed** (`G` command 6). Type check: **exit 0** (`G` command 9). |
| 9 | **The working tree was not disturbed.** | ✅ `git status --short | Measure-Object -Line` = **1004** before and **1004** after the pass. |
| 10 | **Nothing found was fixed.** | ✅ Confirmed — this is a reviewer pass. Every remediation in this report is explicitly marked *(report only)*. |
| 11 | **The pre-existing findings were re-scored, not deleted.** | ✅ `A.3` re-scores HIGH-01 / MED-01 / MED-02 / LOW-01 / INFO-01 with explicit vectors and scores; `A.1`/`A.2` re-score NEW-01 … NEW-08 and RES-03/04/06/07; `C` records the new residual issues. No legitimate finding was downgraded to close it: NEW-01, NEW-02(a), NEW-05 and NEW-08 are all recorded as **partially closed** with their surviving severity carried forward. |
| 12 | **Line count before / after the append.** | ✅ **Before: 1544** (`G` command 2). **After: stated in the final line below.** |

#### H.1 Explicit corrections to factually wrong lines of the previous sections

The previous sections are left **byte-for-byte untouched** as the audit trail; the corrections are recorded here.

| # | Prior line | Why it is now wrong / superseded | Correct statement |
|---|---|---|---|
| 1 | `E-6` (line 1485): *"The full backend suite has **9 failing files / 12 failing tests** that the orchestrator proved are **not** caused by this work"* | The suite was **not** re-run in that pass, so the claim was an inference about a **different tree**. On the **current** tree the full suite measures **5 files / 8 tests**, and **3 of the 5** belong to the uncommitted working tree — 2 of them are SA4E-445's own new test files. | The current measurement is **5 files / 8 tests** (`G` command 5). **2 files / 2 tests** are genuinely pre-existing (E-5); **4 tests** in the other 3 files belong to the uncommitted working tree and are reported as NEW-15 / NEW-16 and analysed in G. There is **no production-code regression**; there **is** a SA4E-445 quality-gate defect. |
| 2 | `E-3` (line 1482): *"**DNS rebinding** against the URL policy (NEW-08) … The validator is synchronous and never resolves DNS."* | The justification is **factually wrong for the current source**: the validator now resolves DNS asynchronously (`McpUrlPolicy-dns.ts:56-70`, `:114-127`) and the DNS layer is wired into every write path and into the connect path. | The DNS risk is **no longer an accepted residual risk**. It is an **open** Low finding — **NEW-11** (2.5), the DNS TOCTOU — because the resolved address is not pinned for the connection (`McpClientManager-connect.ts:33` and `:35`). The accepted-risk list of this section (E-1 … E-10) deliberately does **not** contain it. |
| 3 | `E-7` (line 1486): the FastAPI "no Origin, no Referer ⇒ trusted" residual, justified by *"the browser-facing window it leaves open is NEW-04 and is closed by the default `SameSite=Strict` cookie"* | NEW-04 was a **finding** in that pass, not a closed item, and the `SameSite=Strict` cookie is not what closes it — the fix added a `Sec-Fetch-Site` branch. | NEW-04 is now **CLOSED** (`utils/cors_policy.py:61-75`, `main.py:123-129`). What remains is folded into **LOW-01**, re-scored **4.3 → 3.1**, and it is **0.0** in the default `strict` mode. The accepted framing is reproduced as E-7. |
| 4 | `C.0` (line 1283): the Informational bucket lists NEW-03, NEW-05, NEW-06, NEW-07 among the open Informational items | NEW-06 and NEW-07 are now **closed** (0.0) and NEW-05 is **partially** closed (its surviving part is NEW-12). | The authoritative tally for the current tree is `A.4` of this section: **0 Critical, 0 High, 2 Medium, 2 Low, 6 Informational**. |
| 5 | `H` row 8 of the previous section (line 1536): *"The **full** backend suite was **not** run (L-4)"* | Superseded — it was a true statement about that pass, not an error. | This pass **did** run it (`G` command 5). |
| 6 | `A.3` of the previous section (line 1271): *"Two residuals score **4.3** … and **4.4**"* | Not wrong, but the *labels* were re-derived in this pass: the CVSS calculator confirms **7.8 / 4.4 / 3.3 / 5.5 / 6.6 / 6.7** for the previous scores (`G` command 15). | **No numeric correction is required.** The only movement is the *re-scoring* of HIGH-01 (7.8 → 6.7) and LOW-01 (4.3 → 3.1) in `A.3`. |

---

> **Final verification.** `documents/SECURITY-REPORT.md` was **1544 lines before** this append and is **1971 lines after** it. `git status --short | Measure-Object -Line` = **1004** both before and after. The only file written by this pass is `documents/SECURITY-REPORT.md` — one appended top-level section plus the three in-section insertions disclosed in `H` row 4 — and no commit, add, stash, checkout, restore or clean was executed.
