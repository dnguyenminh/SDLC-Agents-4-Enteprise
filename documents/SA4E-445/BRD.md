# Business Requirements Document (BRD)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates (v1.56.0)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-445 |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates (post-`round633` `664aafe4` → `6e558084`) |
| Author | BA Agent |
| Version | 1.56.0 |
| Date | 2026-12-27 |
| Status | Draft |
| Related Tickets | SA4E-454, SA4E-459, SA4E-479, SA4E-481 |
| Branch / Commit Range | `SA4E-445` (`664aafe4..6e558084`) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Senior Business Analyst | Create BRD and business FSD draft from repository commits and linked tickets |
| Peer Reviewer | Solution Architect / Scrum Master | Validate completeness, scope, and cross-ticket traceability |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | BA Agent | Initial BRD reflecting all changes on branch `SA4E-445` after `round633` (`664aafe4`) through `HEAD = 6e558084`, including related commit clusters from `SA4E-454`, `SA4E-459`, `SA4E-479`, and `SA4E-481`. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

This Business Requirements Document defines the business requirements delivered on branch `SA4E-445` for release version `1.56.0` (commit range `664aafe4..6e558084`, without modifying `extension/package.json`). It consolidates six tightly coupled capability areas that improve operational reliability, security governance, ingestion efficiency, database maintainability, and CI quality enforcement across the VS Code extension and the Code-Intel backend:

1. **Durable Background Job Runner & `kb_batch_index` (`86d9cf37`, `4b8811c7`, `6b078d64`, `571c92d5`, `3ded0a20`, `30a18d18`, `654a0c71`, `c529fab3`, `6e558084`)**: Atomic per-item checkpointed batch execution under `.pi/jobs/<jobId>.json` with cooperative pause, cancel (including paused/orphaned jobs), strict resume at `cursor`, circuit-breaker auto-pause, and live Chat UI controls (banner, popup, failed file names, recent errors, `errorGroups`, Clear finished, persisted dismissals).
2. **MCP Bridge, Tool Discovery & In-Chat Approval Governance (`9ba30037`, `784298b5`, `3da00b89`, `0f2681c3`, `53c235e9`, `c3907372`)**: Fail-closed in-chat approval routing for `execute_dynamic_tool`, activation/discovery of `kb_batch_index` and `audit_loc`, JSON-string payload parsing in `find_tools`, rejection of nested discovery meta-tools inside `execute_dynamic_tool`, and Streamable HTTP `Accept` header + `text/event-stream` SSE parsing in `McpBridge.listTools()`.
3. **KB Document Ingest & RAG Chunking Reliability (`be816514`, `27855728`, `b8ea631b`, `ddf02141`, `df392e6e`, `9a025bd6`, `a1684819`)**: Inline-content bypass of server path allowlist (`hasInlineIngestContent`), soft denial / wrapped MCP error detection in `kb_batch_index`, raising `content_base64` limit to `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` (~15 MB raw file), SHA-256 unchanged-file skipping (`skip` counter), and updated agent/tool documentation steering file ingestion to `mem_ingest_file` and `kb_batch_index`.
4. **Admin Migrations Console & Backup Management (`SA4E-479` / `SA4E-459`: `e6f0cce6`, `a86e28c7`, `4061270e`, `8137941e`, `9f53bf79`, `b8f3b6c2`, `f910c57f`, `8ddf70d2`, `f932d352`, `66b89d5f`, `3acd2db1`, `a523cb0f`, `fcac64db`)**: Secure Admin Migrations Console (12 core routes expanded to 15 routes with audit-chain verification, SHA-256 hashing, and stale backup record deletion), async `JobRunner` `pg_dump` backups with live progress/bytes/elapsed time/DB version, `postgresql-client` in production image, backup/snapshot retention policy, DB dropdown apply confirmation with inline errors, missing backup flagging, and bounded `v467-vector-drain` remaining-count reporting.
5. **Database Indexing, Global MCP Decoupling & Branch Isolation (`SA4E-481`: `40fdd5bc`, `d707ba27`, `c78a31c3`, `33c37690`, `06fd92c2`, `336d898d`)**: V10 PostgreSQL FK-covering indexes (10 idempotent indexes), decoupling `mcp_servers` from `project_registry` and dropping `project_id`, `WORKSPACE ↔ PROJECT` scope transitions in `MemoryEngineScopeTools`, and git branch/worktree (`ref_name`) RAG isolation with canonical `010-add-knowledge-chunk-ddl.ts` checksum restored (`ensureRefIsolationSchema` adds `ref_name`). Cross-referenced to `documents/SA4E-481/`.
6. **Automated CI Quality Gates (`0eff22cd`, `eeae2471`, `4b8811c7`)**: Trajectory Replay & Eval Gate (`npm test:replay`) and Module-Boundary Gate (`npm test:boundaries`) wired into CI and publish workflows (`test:gates`).

### 1.2 Out of Scope

- Changing `extension/package.json` version number (remains `1.56.0`).
- Modifying application source code as part of this documentation update.
- Replacing the backend relational databases (PostgreSQL / SQLite) or altering existing backup binary formats (`pg_dump -Fc`).
- Redesigning unrelated Admin UI screens outside the Migrations Console and Backup/MCP sections.
- Serving raw database backup files over HTTP (explicitly prohibited by security design).
- Full physical implementation details of `SA4E-481` branch/worktree isolation UI and APIs (detailed separately in `documents/SA4E-481/`).

### 1.3 Preliminary Requirement

- VS Code Extension host and Code-Intel backend must be running at compatible version `1.56.0`.
- Production container image must include `postgresql-client` (`pg_dump`) for Admin backup trigger operations (`4061270e`).
- Admin Migrations Console requires authenticated Bearer JWT with `RBAC_MANAGE` permission; mutating routes additionally require action header, matching `Origin`, and non-impersonated session.
- Git repository metadata must be readable by the extension proxy for `ref_name` resolution (`SA4E-481`).

---

## 2. Business Requirements

### 2.1 High Level Process Map

The platform supports two main operational workflows plus automated CI governance:

1. **Agent & Developer KB Batch Indexing Flow**: A user or AI agent discovers `kb_batch_index` / `mem_ingest_file` via `find_tools`. Calls routed through `execute_dynamic_tool` pass target policy validation and (when non-allowlisted or mutating) an in-chat approval card that fails closed on denial or headless execution. Once started, `kb_batch_index` persists a durable job under `.pi/jobs/<jobId>.json`, sends full inline base64 payloads (up to 20 MB encoded), skips unchanged files via SHA-256, isolates indexed records by `ref_name`, checkpoints after every item, and emits live updates to the Chat UI banner and Jobs popup where the user can Pause, Resume at exact `cursor`, Cancel (even paused/orphaned jobs), or Clear finished records.
2. **Platform Admin Migrations & Backup Flow**: An administrator authenticates to `/api/admin/migrations`, triggers an async `pg_dump` backup with live byte/elapsed progress and optional SHA-256 verification, runs migration `Plan` / `Verify` (including bounded `v467-vector-drain` remaining-task visibility), confirms `Apply` via the database dropdown dialog (staying open with inline error on failure), audits tamper-evident log chains, and removes stale backup records referencing missing files.
3. **CI Quality Gate Flow**: Every CI/publish run executes `test:gates`, combining the Trajectory Replay & Eval Gate (`test:replay`) and the Module-Boundary Gate (`test:boundaries`).

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

### 2.2 List of User Stories / Use Cases

| # | Story / Use Case / Epic | Priority | Source Ticket |
|---|-------------------------|----------|---------------|
| 1 | As a Developer or AI Agent, I want long-running KB document indexing jobs to checkpoint every item atomically with live Chat UI Pause/Resume/Cancel controls and detailed error grouping so that I never lose progress or blindly re-index files after interruptions. | MUST HAVE | SA4E-445 |
| 2 | As a Developer, I want non-allowlisted or mutating `execute_dynamic_tool` calls to prompt for explicit in-chat approval (failing closed when denied or headless) and `McpBridge.listTools()` to support Streamable HTTP SSE responses so that tool invocation is both secure and reliable. | MUST HAVE | SA4E-445 |
| 3 | As an AI Agent or Developer, I want `mem_ingest_file` and `kb_batch_index` to accept full inline documents up to ~15 MB, bypass server path allowlists for inline payloads, skip unchanged files via SHA-256, and accurately report real MCP failures so that RAG indexing is fast, complete, and honest. | MUST HAVE | SA4E-445 |
| 4 | As a Platform Admin, I want a governed Migrations Console with async `pg_dump` backups, live progress, SHA-256 hashing, retention policies, DB dropdown confirmation, audit-chain verification, stale backup cleanup, and bounded vector-drain visibility so that production schema operations are safe and auditable. | MUST HAVE | SA4E-479, SA4E-459 |
| 5 | As a Platform Engineer, I want V10 PostgreSQL FK-covering indexes, global `mcp_servers` decoupled from `project_registry`, `WORKSPACE ↔ PROJECT` scope transitions, and branch/worktree `ref_name` RAG isolation without breaking migration checksums so that cleanup deletes, MCP admin, and multi-branch indexing operate safely. | MUST HAVE | SA4E-445, SA4E-481 |
| 6 | As a Release Manager, I want deterministic Trajectory Replay and Module-Boundary CI gates wired into `test:gates` so that safety-guard regressions and architecture layering violations fail builds immediately. | MUST HAVE | SA4E-445, SA4E-454 |

---

### 2.3 Details of User Stories

#### Business Flow (End-to-End Summary)

**Step 1:** Agent/User calls `find_tools` to discover live local and MCP tools (JSON-string payloads are normalized before merging `kb_batch_index` and `audit_loc`).

**Step 2:** When executing a tool through `execute_dynamic_tool`, the target policy validates the bare tool name, rejects discovery meta-tools (`find_tools`, `execute_dynamic_tool`), executes proven read-only allowlisted tools directly, and routes mutating or non-allowlisted tools to the in-chat approval card (fail-closed if denied or no hook exists).

**Step 3:** `kb_batch_index` starts a durable background job stored atomically in `.pi/jobs/<jobId>.json` (`temp + rename` with Windows retry). For each file, it reads inline base64 content (up to 20,971,520 chars), sends it to `mem_ingest_file`, skips unchanged files via SHA-256, detects soft tool denials/JSON errors, and checkpoints `cursor`, `succeeded`, `skipped`, `failed`, and `errors[]` after every item.

**Step 4:** The headless registry emits live job summaries to the Chat UI sidebar row, main chat banner, and Jobs popup (normalized win32 `workspaceRoot` casing). Users can Pause, Resume at exact `cursor`, Cancel (including paused/orphaned jobs), Dismiss finished banners (persisted in `localStorage`), or Clear finished records.

**Step 5:** Concurrently, Platform Admins operate `/api/admin/migrations` (JWT + `RBAC_MANAGE` + CSRF/Origin/rate-limit guards) to trigger async `pg_dump` backups, compute SHA-256 hashes, run migration plans/verifications (showing remaining pending vector tasks for bounded `v467-vector-drain`), confirm applies via database dropdown, verify audit hash chains, and delete stale backup records.

**Step 6:** During startup and indexing, V10 FK-covering indexes protect parent deletes on PostgreSQL, `mcp_servers` operates globally without `project_id`, `MemoryEngineScopeTools` handles `WORKSPACE ↔ PROJECT` transitions, and `SA4E-481` `ref_name` isolation partitions code/doc RAG while preserving canonical `m010` checksum.

**Step 7:** CI and publish pipelines run `npm test:gates` (`test:replay` + `test:boundaries`) to block regressions before release.

---

#### STORY 1: Durable Background Job Runner & Chat Jobs UI

> As a Developer or AI Agent, I want long-running KB document indexing jobs to checkpoint every item atomically with live Chat UI Pause/Resume/Cancel controls and detailed error grouping so that I never lose progress or blindly re-index files after interruptions.

**Requirement Details:**

1. Persist one `DurableJobRecord` JSON file per job at `<workspaceRoot>/.pi/jobs/<jobId>.json` via `WORKSPACE_DIRS.jobs` using atomic temp-file + `rename` with Windows `EPERM`/`EBUSY`/`EACCES` retry (`86d9cf37`).
2. Enforce strict lifecycle state machine: `queued`, `running`, `paused`, `completed`, `failed`, `cancelled`, with strict resume at `job.cursor` so processed items are never re-run.
3. Checkpoint after every single item, record per-item failures in `errors[]` without swallowing exceptions, and auto-pause via circuit breaker after `DEFAULT_MAX_CONSECUTIVE_FAILURES = 5` consecutive failures (`4b8811c7`).
4. Provide headless `durable-job-registry.ts` emitting `DurableJobSummary` (including `lastError`, `lastErrorItem`, top 10 `recentErrors`, and top 5 `errorGroups`) to listeners (`c529fab3`).
5. Display live job banner in the main chat window and sidebar Jobs popup (`chat-jobs-ui.js`) with Pause, Resume, Cancel (also allowed for paused/orphaned persisted jobs per `6e558084`), Dismiss (persisted under `localStorage` key `oc_dismissed_jobs_v1`), and Clear finished button (`30a18d18`, `654a0c71`).
6. Normalize Windows `workspaceRoot` case and preserve live message sender; pull `chat:jobsRefresh` on UI init and popup open (`3ded0a20`, `571c92d5`).

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `id` | string | Yes | Bare filename token (`^[A-Za-z0-9][A-Za-z0-9._-]*$`) | `kb-index-2026-12-27T01-00-00` |
| `kind` | string | Yes | Job handler type | `kb-doc-index` |
| `status` | enum | Yes | `queued \| running \| paused \| completed \| failed \| cancelled` | `running` |
| `total` | integer | Yes | Total items at creation | `120` |
| `cursor` | integer | Yes | Index of next item to process | `45` |
| `succeeded` | integer | Yes | Count of succeeded items | `30` |
| `skipped` | integer | Yes | Count of unchanged SHA-256 skipped items | `13` |
| `failed` | integer | Yes | Count of failed items | `2` |
| `errorGroups` | array | No | Top 5 grouped error reasons with count | `[{reason: "...", count: 2}]` |
| `recentErrors` | array | No | Last 10 errors reversed with item label | `[{label: "BRD.md", reason: "..."}]` |

**Acceptance Criteria:**

1. Killing or pausing a running job persists the exact `cursor` and resumes strictly at that item without re-processing completed items.
2. Invalid job IDs (path traversal, slashes, leading dot) and corrupt JSON files throw explicit errors instead of returning empty defaults.
3. Duplicate job IDs throw an error on `create()` and never overwrite an existing job record.
4. Clicking `Cancel` on a paused or orphaned persisted job marks its status as `cancelled` and updates the Chat UI immediately.
5. Banner displays failed file names and grouped errors when failures occur; `Clear finished` and `clearAllHistory` remove finished job records and dismissed banners.
6. After 5 consecutive item failures, the runner automatically transitions to `paused` and logs a circuit-breaker diagnostic.

**UI Specifications:**

| No. | Name | Type | Required | Description | Note |
|-----|------|------|----------|-------------|------|
| 1 | `oc-jobs-val` | Label | Yes | Sidebar Jobs status summary (`Idle`, `N running · X%`, `N paused · X%`) | Updates live |
| 2 | `oc-jobs-banner` | Banner | No | Main chat window live progress bar with Pause/Resume/Cancel/Dismiss | Hidden when no active/undismissed jobs |
| 3 | `Pause` / `Resume` / `Cancel` | Button | Conditional | Cooperative control actions via `chat:jobAction` | `Cancel` available on active & paused/orphaned jobs |
| 4 | `Clear finished` | Button | Conditional | Deletes `completed`, `failed`, and `cancelled` records | Shown in popup when finished jobs exist |
| 5 | Error Groups / Recent Errors | List | Conditional | Displays `count × reason` and failed file labels | Red `#f87171` highlight |

**Validation Rules:**

- `jobId` must match `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` (no separators, no leading dot, no `..`).
- `completed` jobs cannot be resumed.

**Error Handling:**

- Mid-handler abort (`signal.aborted`): cursor does NOT advance so resume retries the interrupted item.
- Per-item handler error: increments `failed`, appends `{index, item, reason}` to `errors[]`, continues until circuit breaker threshold.
- Unexpected internal error: persists `status = 'failed'` (best effort) and rethrows.

![Sequence - Durable Job](diagrams/sequence-durable-job.png)
*[Edit in draw.io](diagrams/sequence-durable-job.drawio)*

---

#### STORY 2: MCP Bridge, Tool Discovery & In-Chat Approval Governance

> As a Developer, I want non-allowlisted or mutating `execute_dynamic_tool` calls to prompt for explicit in-chat approval (failing closed when denied or headless) and `McpBridge.listTools()` to support Streamable HTTP SSE responses so that tool invocation is both secure and reliable.

**Requirement Details:**

1. Replace the hard static allowlist refusal in `execute_dynamic_tool` with a 3-verdict policy (`bridge-target-policy.ts`, `9ba30037`): malformed → reject immediately; allowlisted & proven read-only → run without prompt; non-allowlisted / mutating / newly added → route through `approvalHook`.
2. Fail closed (`denied` or `unavailable`) when the user denies the approval card or when no `approvalHook` is attached (headless/test runs).
3. Keep `BRIDGE_APPROVAL_TOOLS` aligned for mutating KB writes: `mem_ingest`, `mem_ingest_file`, `mem_ingest_files`.
4. Activate `kb_batch_index` and `audit_loc` in the session allowlist and expose them through `find_tools` local discovery merge (`784298b5`).
5. Parse JSON-string `find_tools` payloads when merging local discoverable tools (`3da00b89`).
6. Reject discovery meta-tools (`find_tools`, `execute_dynamic_tool`) as inner targets of `execute_dynamic_tool` (`0f2681c3`).
7. Update `McpBridge.listTools()` to send `Accept: application/json, text/event-stream` (preventing HTTP 406 fallback) and parse `text/event-stream` SSE `data:` responses (`53c235e9`, `c3907372`).

**Acceptance Criteria:**

1. Allowlisted read-only targets execute without an approval card.
2. Mutating KB write tools (`mem_ingest`, `mem_ingest_file`, `mem_ingest_files`) and non-allowlisted targets prompt the in-chat approval card showing the concrete bare tool name and capped argument summary.
3. Missing `approvalHook` or user `Deny` blocks execution with a fail-closed error.
4. Calling `execute_dynamic_tool` targeting `find_tools`, `execute_dynamic_tool`, empty strings, or `__`-prefixed names is rejected immediately.
5. `McpBridge.listTools()` succeeds against Streamable HTTP servers returning either JSON or `text/event-stream` without triggering HTTP 406.

**Validation Rules:**

- Bare target name must match `/^[A-Za-z][A-Za-z0-9_]*$/`, must not contain `__`, and must not be a discovery meta-tool.

**Error Handling:**

- Malformed/meta-tool target: immediate rejection before reaching approval hook or bridge.
- Bridge HTTP error or invalid SSE payload: throws descriptive error rather than silently returning an empty tool list.

---

#### STORY 3: KB Ingest & RAG Chunking Reliability

> As an AI Agent or Developer, I want `mem_ingest_file` and `kb_batch_index` to accept full inline documents up to ~15 MB, bypass server path allowlists for inline payloads, skip unchanged files via SHA-256, and accurately report real MCP failures so that RAG indexing is fast, complete, and honest.

**Requirement Details:**

1. When callers pass inline `content` or `content_base64` (`hasInlineIngestContent`), bypass server-side disk allowlist checks in `resolveIngestFilePath` while still rejecting NUL bytes (`27855728`).
2. Lift the generic `MAX_STRING_PARAM_LENGTH = 4000` cap specifically for `content_base64` to `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` (~15 MB raw file) so full documents reach backend RAG chunking (`b8ea631b`).
3. Detect soft tool denials and wrapped JSON MCP error envelopes in `kb_batch_index` (`extractToolFailure`) instead of treating error strings as successful ingests (`be816514`, `27855728`).
4. Skip unchanged files via SHA-256 content hash comparison against `knowledge_entries` in `mem_ingest_file` (`ingest-file-unchanged.ts`) and count them under `skipped` in `kb_batch_index` (`ddf02141`).
5. Update tool descriptions and agent instructions (`dev-agent.md`, `sm-agent.md`) to clarify that `mem_ingest` is for short inline notes and steer files/folders toward `mem_ingest_file` and `kb_batch_index` (`df392e6e`, `9a025bd6`, `a1684819`).

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `file_path` | string | Yes | Logical or absolute path (no NUL byte) | `documents/SA4E-445/BRD.md` |
| `content_base64` | string | No | Base64-encoded file bytes (max 20,971,520 chars) | `IyBCdXNpbmVz...` |
| `type` | string | No | KB document type (default `REQUIREMENT`) | `REQUIREMENT` |
| `status` | string | Output | `succeeded` or `skipped` (SHA-256 match) | `skipped` |

**Acceptance Criteria:**

1. Re-indexing an unchanged document returns `{ status: 'skipped' }` and increments `job.skipped` without deleting, re-chunking, or queueing `pending_tasks`.
2. Documents up to ~15 MB encoded in `content_base64` pass `validateParams` while all other string parameters remain capped at 4,000 characters.
3. Wrapped MCP denials matching `Dynamic tool chaining denied`, `Tool call denied`, `Blocked:`, `ERROR`, `PATH_REJECTED_`, `Validation failed`, or `Snapshot mismatch` fail the item and record the reason in `errors[]`.
4. Inline-content requests containing a NUL byte in `file_path` are rejected with `Error: invalid file_path (NUL byte)`.

---

#### STORY 4: Admin Migrations Console & Backup Management (`SA4E-479` / `SA4E-459`)

> As a Platform Admin, I want a governed Migrations Console with async `pg_dump` backups, live progress, SHA-256 hashing, retention policies, DB dropdown confirmation, audit-chain verification, stale backup cleanup, and bounded vector-drain visibility so that production schema operations are safe and auditable.

**Requirement Details:**

1. Expose governed Admin Migrations Console routes under `/api/admin/migrations` (12 original endpoints in `e6f0cce6`, expanded to 15 endpoints with `GET /audit/verify`, `POST /backup/hash`, and `DELETE /backup/:backupId`). Every response carries `Cache-Control: no-store`.
2. Enforce JWT Bearer + `RBAC_MANAGE` on all routes; mutating routes additionally enforce CSRF action header, matching `Origin`, no impersonation, and rate limit (`30/min/user`).
3. Offload `POST /backup/trigger` to async `JobRunner` running `pg_dump -Fc` (requiring `postgresql-client` installed in `backend/Dockerfile`, `4061270e`), flushing first and buffered job log lines immediately, and streaming live progress, bytes written, elapsed time, and DB version (`a86e28c7`, `9f53bf79`, `b8f3b6c2`, `f910c57f`).
4. Provide backup directory/history/file-picker UI, backup retention, and automatic `code_index_snapshot` retention policy keeping newest `keepReady` READY snapshots (default `2`), protecting active snapshots referenced by `repository_ref_index_state`, and pruning stale `BUILDING` snapshots older than `staleBuildingHours` (default `24h`) (`8ddf70d2`).
5. Add `Compute SHA-256` button and `POST /api/admin/migrations/backup/hash` endpoint (`f932d352`).
6. Use a database dropdown selector in the migration apply confirmation dialog (`66b89d5f`), keep the dialog open with inline error on failed apply (`3acd2db1`), mark missing backup files and allow deleting stale backup records with `BACKUP_DELETE` audit action (`a523cb0f`).
7. Show remaining pending `VECTOR_EMBEDDING` task counts after bounded `v467-vector-drain` `plan` and `apply` runs (`fcac64db`).
8. Provide `GET /api/admin/migrations/audit/verify` to verify tamper-evident audit hash chains (`a86e28c7`).

**Acceptance Criteria:**

1. Unauthenticated requests, non-`RBAC_MANAGE` users, impersonated mutations, missing action headers, or mismatched `Origin` headers are rejected.
2. Triggering a backup streams live progress, bytes, elapsed time, and DB version into the Job Logs dialog, keeping finished job logs visible.
3. Failed migration apply keeps the confirmation dialog open and renders the inline error message without losing context.
4. Missing backup files are clearly flagged in the UI; deleting a stale record emits a `BACKUP_DELETE` audit entry and removes the DB row.
5. `v467-vector-drain` plan warnings and apply completion logs explicitly state how many pending vector tasks remain.
6. Snapshot retention never deletes snapshots referenced by `repository_ref_index_state.active_code_index_snapshot_id`.

---

#### STORY 5: Database Indexes, Global MCP Decoupling & Branch Isolation (`SA4E-481`)

> As a Platform Engineer, I want V10 PostgreSQL FK-covering indexes, global `mcp_servers` decoupled from `project_registry`, `WORKSPACE ↔ PROJECT` scope transitions, and branch/worktree `ref_name` RAG isolation without breaking migration checksums so that cleanup deletes, MCP admin, and multi-branch indexing operate safely.

**Requirement Details:**

1. Apply 10 idempotent V10 PostgreSQL FK-covering indexes (`migration-v10-fk-indexes-pg.ts`, `40fdd5bc`) across `relationship_evidence`, `symbol_relationship`, `code_embedding`, `code_chunk`, and `symbol_occurrence` to prevent 30+ minute sequential-scan cleanup deletes.
2. Decouple `mcp_servers` from `project_registry` so MCP servers are stored and managed globally, dropping the `project_id` column across schema, boot migration, repository, routes, and tests (`d707ba27`, `c78a31c3`).
3. Support `WORKSPACE ↔ PROJECT` transitions in `MemoryEngineScopeTools.promoteEntry()` and `demoteEntry()` (defaulting unset scope to `WORKSPACE`) (`33c37690`).
4. Cross-reference `SA4E-481` (`06fd92c2`): isolate code and document RAG indexing by git branch/worktree (`ref_name`). Restore canonical checksum of `010-add-knowledge-chunk-ddl.ts` by delegating `ref_name` column/index creation to `ensureRefIsolationSchema` (`336d898d`). See `documents/SA4E-481/` for full branch-isolation requirements and design.

**Acceptance Criteria:**

1. All 10 V10 PostgreSQL indexes execute idempotently via `CREATE INDEX IF NOT EXISTS`.
2. Admin and MCP CRUD endpoints create, list, get, update, and delete MCP servers globally without requiring `project_id` or `project_registry` rows.
3. Promoting a `WORKSPACE` entry to `PROJECT` (with `projectId`) and demoting a `PROJECT` entry to `WORKSPACE` both succeed.
4. `010-add-knowledge-chunk-ddl.ts` retains its canonical checksum while `ensureRefIsolationSchema` provides `ref_name` isolation.

---

#### STORY 6: Automated CI Quality Gates (`test:gates`)

> As a Release Manager, I want deterministic Trajectory Replay and Module-Boundary CI gates wired into `test:gates` so that safety-guard regressions and architecture layering violations fail builds immediately.

**Requirement Details:**

1. Add Trajectory Replay & Eval Gate (`npm test:replay`, `0eff22cd`): replays sanitized `.jsonl` failure fixtures through live guards (`withinScope` win32 case/slashes, read-only peer gate, `execute_dynamic_tool` approval routing, `ResultRepeatDedupe`, `SandboxSyntaxGuard`, sandbox policy stderr) and requires 100% invariant pass.
2. Add Module-Boundary Gate (`npm test:boundaries`, `eeae2471`): deterministic static import scanner enforcing 5 layering rules across `extension/src` (comments stripped, `__tests__` ignored): `config` foundation; `pi-workflow/jobs` headless; `pi-workflow/sandbox` isolation; `session-host/models` and `peer/models` pure schemas (no `vscode`/`chat-panel`/`webview`). Measured clean at 1,682 files / 0 violations with empty baseline.
3. Wire `test:gates` into `.github/workflows/ci.yml` and `.github/workflows/publish.yml` (`4b8811c7`).

**Acceptance Criteria:**

1. `npm test:replay` passes all 5 committed `.jsonl` trajectory fixtures with 100% invariant compliance and reports exact failing event index + reason on regression.
2. `npm test:boundaries` fails immediately on any new upward import leak (empty baseline, positive control + stale-baseline honesty test).
3. Both CI and publish workflows execute `test:gates` before completing.

---

## 3. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| `postgresql-client` (`pg_dump`) | Infrastructure | SA4E-479 | Installed in `backend/Dockerfile` for admin backup trigger (`4061270e`) |
| Code-Intel MCP Server | System | SA4E-445 | Must be connected for `kb_batch_index` to invoke `mem_ingest_file` |
| Git CLI / Worktree metadata | System | SA4E-481 | Used by `git-ref-resolver.ts` to resolve `ref_name` |
| PostgreSQL / SQLite | System | SA4E-445, SA4E-459, SA4E-481 | Target databases for V10 FK indexes, migrations console, snapshot retention, and ref isolation |
| `documents/SA4E-481/` | Documentation | SA4E-481 | Authoritative specification for git branch/worktree RAG isolation |

---

## 4. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Developer / End User | IDE Extension Users | Approve dynamic tool calls, monitor/control durable batch jobs | `SA4E-445` |
| Platform Admin | Ops / Admin Team | Operate Migrations Console, backups, retention, audit verification | `SA4E-479`, `SA4E-459` |
| Solution Architect | SA Team | Review FSD enrichment, V10 indexes, MCP decoupling, and `SA4E-481` checksum design | `SA4E-445`, `SA4E-481` |
| QA / Release Manager | QA & CI/CD | Enforce `test:gates` (`test:replay` + `test:boundaries`) and regression verification | `SA4E-445`, `SA4E-454` |

---

## 5. Risks and Assumptions

### 5.1 Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Large `content_base64` payloads (up to 20 MB) increase memory pressure during batch runs | Medium | Medium | Sequential per-item processing with `DEFAULT_BATCH_SIZE = 10` checkpoints and SHA-256 skip for unchanged files |
| Dead MCP bridge causes mass failures across thousands of batch items | High | Medium | Circuit breaker auto-pauses after `5` consecutive item failures; error groups surface root cause in Chat UI |
| Concurrent migration apply and backup trigger collide on DB locks | High | Low | Both run under the shared `JobRunner` lock; conflicting calls receive `JOB_RUNNING` |
| Deleting active `code_index_snapshot` rows breaks branch search | High | Low | Retention policy explicitly protects snapshots referenced by `repository_ref_index_state.active_code_index_snapshot_id` |
| Modifying canonical migration DDL (`010-add-knowledge-chunk-ddl.ts`) breaks existing DB checksums | High | Medium | Canonical DDL restored (`336d898d`); `ref_name` applied via idempotent `ensureRefIsolationSchema` |

### 5.2 Assumptions

- Version `1.56.0` remains unchanged in `extension/package.json` during this documentation release.
- Local `.pi/jobs/` directory is writable by the VS Code extension process.
- Admin Migrations Console operators possess valid JWTs with `RBAC_MANAGE` privileges.
- `kb_batch_index` executes locally in the extension host and reads files directly from disk before sending inline `content_base64` to the backend.

---

## 6. Non-Functional Requirements

| Category | Requirement | Details |
|----------|-------------|---------|
| Durability & Reliability | Crash-safe per-item checkpointing | Atomic temp + rename writes under `.pi/jobs/<jobId>.json` with Windows `EPERM`/`EBUSY`/`EACCES` retry (up to 4 retries) |
| Security | Fail-closed tool & admin governance | `execute_dynamic_tool` fails closed without hook/on denial; Admin routes enforce JWT, `RBAC_MANAGE`, CSRF action header, `Origin`, no impersonation, `Cache-Control: no-store`, and `30/min/user` rate limit |
| Performance | Fast parent-table deletes & incremental indexing | 10 V10 PostgreSQL FK-covering indexes eliminate sequential-scan deletes; SHA-256 skips unchanged docs without re-chunking |
| Scalability | Large document & bounded drain handling | `content_base64` cap raised to `20 MB` (~15 MB raw); `v467-vector-drain` executes in bounded batches reporting remaining count |
| Maintainability | Clean layering & replayable safety invariants | `test:boundaries` enforces 5 static rules across 1,682 files with empty baseline; `test:replay` validates 5 sanitized `.jsonl` trajectories |
| Observability | Tamper-evident audit & live job telemetry | Audit hash-chain verify endpoint; `BACKUP_DELETE` audit event; live `pg_dump` progress/bytes/elapsed/DB version; Chat UI error groups |

---

## 7. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-445 | Durable job runner, MCP governance, KB ingest reliability, CI quality gates (`v1.56.0`) | In Progress | Epic/Feature | Main ticket |
| SA4E-454 | Harness v2 Anti-Hallucination & Replay Foundation | Related | Feature | Feeds replay/eval gate context |
| SA4E-459 | Backup Dir/History/File-Picker UI, Retention & SHA-256 Hashing | Related | Feature | Included in `SA4E-445` branch range |
| SA4E-479 | Admin Migrations Console Routes, Async `pg_dump` Backup & Audit Chain | Related | Feature | Included in `SA4E-445` branch range |
| SA4E-481 | Isolate Code & Document RAG Indexing by Git Branch / Worktree (`ref_name`) | In Progress | Feature | Cross-ref: `documents/SA4E-481/` |

---

## 8. Appendix

### Glossary

| Term | Definition |
|------|------------|
| Durable Job | A background batch job persisted atomically to `.pi/jobs/<jobId>.json` that survives reloads and resumes at exact `cursor`. |
| Circuit Breaker (Jobs) | Auto-pause safeguard triggered after 5 consecutive per-item failures (`DEFAULT_MAX_CONSECUTIVE_FAILURES`). |
| Soft Denial | An error message returned inside a successful MCP response envelope text (e.g., `Blocked:`, `Tool call denied`) rather than `isError: true`. |
| `ref_name` | Normalized git branch/worktree identifier used for RAG isolation under `SA4E-481`. |
| `v467-vector-drain` | Bounded migration executor draining pending `VECTOR_EMBEDDING` tasks in controllable batches. |
| `test:gates` | Combined CI script executing `test:replay` and `test:boundaries`. |

### Reference Documents

| Document | Link / Location |
|----------|-----------------|
| FSD Draft (`SA4E-445`) | [FSD.md](FSD.md) |
| Branch Isolation Docs (`SA4E-481`) | [../SA4E-481/BRD.md](../SA4E-481/BRD.md) |
| BRD Template | [../templates/BRD-TEMPLATE.md](../templates/BRD-TEMPLATE.md) |
| FSD Template | [../templates/FSD-TEMPLATE.md](../templates/FSD-TEMPLATE.md) |

### Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | End-to-End Business Flow | [business-flow.png](diagrams/business-flow.png) | [business-flow.drawio](diagrams/business-flow.drawio) |
| 2 | Use Case Diagram | [use-case.png](diagrams/use-case.png) | [use-case.drawio](diagrams/use-case.drawio) |
| 3 | System Context Diagram | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) |
| 4 | Sequence: Durable Job Lifecycle | [sequence-durable-job.png](diagrams/sequence-durable-job.png) | [sequence-durable-job.drawio](diagrams/sequence-durable-job.drawio) |
| 5 | State Machine: `DurableJobStatus` | [state-durable-job.png](diagrams/state-durable-job.png) | [state-durable-job.drawio](diagrams/state-durable-job.drawio) |
