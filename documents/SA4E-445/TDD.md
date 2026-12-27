# Technical Design Document (TDD)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates (v1.56.0)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-445 |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates |
| Author | SA Agent |
| Version | 1.56.1 |
| Date | 2026-12-27 |
| Status | Draft (Verified against `HEAD = 6e558084` + commit `b7e0dffd`) |
| Related BRD | [BRD.md](BRD.md) (`v1.56.0`) |
| Related FSD | [FSD.md](FSD.md) (`v1.56.1`, BA + TA Enriched) |
| Security Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) (Delta Review `DELTA-01`..`DELTA-10` + `SA4E-481/SEC-11`) |
| Cross-References | SA4E-454, SA4E-459, SA4E-479, SA4E-481 ([../SA4E-481/BRD.md](../SA4E-481/BRD.md)) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | Technical design, architecture, API/DB/security contracts, diagram verification |
| Technical Enrichment | TA Agent – Technical Architect | FSD `v1.56.1` code verification, defect discovery (`ConsoleError.ts` `NOT_FOUND`) |
| Security Reviewer | Security Agent | Delta review `DELTA-01`..`DELTA-10` & `SA4E-481/SEC-11` |
| Peer Reviewer | Lead Engineer / Scrum Master | Review design alignment & pre-release remediation gates |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | SA Agent | Initial architecture and 3 draw.io diagrams (`architecture`, `component`, `class-durable-jobs`). |
| 1.56.1 | 2026-12-27 | SA Agent | Completed full TDD aligned to enriched FSD `v1.56.1`, `SECURITY-REPORT.md` delta (`DELTA-01`..`DELTA-10`, `SA4E-481/SEC-11`), commit `b7e0dffd` (`chat-jobs-ui.js`), and TA-discovered `ConsoleError.ts` `NOT_FOUND → 403` defect. |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 1. Introduction

> **Scope Boundary:** This TDD specifies **HOW** the requirements defined in [FSD.md](FSD.md) (`v1.56.1`) are implemented and governed across the VS Code extension and the Code-Intel backend. Functional requirements, user stories, and business rules are authoritative in [BRD.md](BRD.md) and [FSD.md](FSD.md).

### 1.1 Purpose

This document provides the verified technical blueprint for release `1.56.0` on branch `SA4E-445` (commit range `664aafe4..6e558084` plus UI fix commit `b7e0dffd`). It anchors every API contract, database schema/index change, class boundary, security finding, known defect, deployment profile, and CI quality gate directly to repository source files.

### 1.2 Scope

Six cohesive technical capability clusters:

1. **Durable Background Job Engine & Chat Jobs UI** — Atomic per-item checkpointing under `.pi/jobs/<jobId>.json`, cooperative pause/resume/cancel (including paused/orphaned jobs), circuit breaker (`5` consecutive failures), headless registry, and live Chat UI updates including commit `b7e0dffd` (`displayStatus`, `renderErrorGroups`, always showing `recentErrors` alongside `errorGroups`).
2. **MCP Bridge, Discovery & In-Chat Approval Governance** — Streamable HTTP `Accept: application/json, text/event-stream` + SSE parsing, JSON-string payload merge in `find_tools`, meta-tool recursion block, and 3-verdict fail-closed chained approval routing.
3. **KB Document Ingest & RAG Chunking Reliability** — Inline content allowlist bypass (`hasInlineIngestContent`), `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` (~15 MB raw), SHA-256 unchanged-file skip, and soft-denial unwrapping (`extractToolFailure`).
4. **Admin Migrations Console & Backup Management (`SA4E-479` / `SA4E-459`)** — 15 Hono endpoints under `/api/admin/migrations` (5 GET, 10 POST/DELETE), async `JobRunner` `pg_dump -Fc` backups, `postgresql-client` in production image, SHA-256 hashing, retention policies, audit hash-chain verification, stale backup deletion (`BACKUP_DELETE`), and bounded `v467-vector-drain` remaining-count reporting.
5. **Database Indexing, Global MCP Decoupling & Branch Isolation (`SA4E-481`)** — 10 idempotent V10 PostgreSQL FK-covering indexes, dropping `mcp_servers.project_id`, `WORKSPACE ↔ PROJECT` scope transitions in `MemoryEngineScopeTools`, and canonical `010-add-knowledge-chunk-ddl.ts` checksum preserved while `ensureRefIsolationSchema` manages `ref_name`.
6. **Automated CI Quality Gates (`test:gates`)** — Trajectory Replay Gate (`test:replay`) and Module-Boundary Gate (`test:boundaries`) wired into `.github/workflows/ci.yml` and `.github/workflows/publish.yml`.

### 1.3 Technology Stack

| Layer | Technology | Version / Detail |
|-------|-----------|------------------|
| Extension Host | TypeScript / Node.js / VS Code API | `typescript ^5.4.0`, `vscode ^1.85.0`, `esbuild 0.28.2` |
| Chat Jobs Webview | Plain JS / HTML / CSS | `extension/webview-assets/chat/chat-jobs-ui.js` |
| Backend Runtime | TypeScript (ESM) / Node.js | `node 22.23.4`, `hono ^4.13.14`, `@hono/node-server ^2.1.6` |
| MCP SDK | `@modelcontextprotocol/sdk` | Backend `^1.32.1` / Extension `^1.29.0` |
| Relational DB | PostgreSQL (`pgvector`) & SQLite | `@sqlite.org/sqlite-wasm ^3.53.0-build1`, `pg` |
| Backup Tooling | `postgresql-client` (`pg_dump -Fc`) | Installed in `backend/Dockerfile` (`4061270e`) |
| Test / Gate Stack | Vitest, Playwright, ESLint | `vitest 4.1.12` (extension), `vitest` + `playwright` (backend) |

### 1.4 Design Principles

- **Headless Core & Strict Layering**: `pi-workflow/jobs`, `pi-workflow/sandbox`, `config`, and pure model folders contain zero UI/`vscode` imports, enforced automatically by `npm run test:boundaries`.
- **Fail-Closed by Default**: Chained dynamic tool calls without an approval hook or on denial fail closed; invalid job IDs, corrupt JSON, and meta-tool recursion throw explicitly; Admin migrations default `AUTO_MIGRATE_DDL` to OFF.
- **Canonical Migration Immutability**: Existing checksummed migration DDL (`010-add-knowledge-chunk-ddl.ts`) is never mutated in place; additive isolation schema (`ref_name`) lives in idempotent runtime ensure helpers.
- **Auditability & Honest Error Reporting**: Destructive admin operations emit tamper-evident hash-chained audit events (note `DELTA-03` ordering defect below); soft MCP denials are unwrapped rather than silently counted as success.

### 1.5 Constraints

- `extension/package.json` version remains `1.56.0` for this release cycle.
- Backend HTTP listener binds `127.0.0.1:48721` (loopback-only by default — see `HIGH-01` escalation warning if changed).
- Database backup `.dump` files are **never** served over HTTP.
- Diagrams follow project standard: **Draw.io only** (no Mermaid blocks).

### 1.6 References

| Document | Location |
|----------|----------|
| BRD (`SA4E-445`) | [BRD.md](BRD.md) |
| FSD (`SA4E-445`, TA Enriched `v1.56.1`) | [FSD.md](FSD.md) |
| Security Assessment (`SA4E-445` Delta) | [SECURITY-REPORT.md](SECURITY-REPORT.md) |
| Branch/Worktree Isolation (`SA4E-481`) | [../SA4E-481/BRD.md](../SA4E-481/BRD.md) |
| Commit `b7e0dffd` | `fix(jobs-ui): always show failed file names alongside grouped error counts` |

---

## 2. System Architecture

### 2.1 Architecture Overview

The system spans four logical zones: (1) the **VS Code Extension Host**, coordinating Chat Jobs UI, headless Durable Job Engine, Session Host tools, and MCP Bridge/Approval policy; (2) the **Code-Intel Backend** (Hono on `127.0.0.1:48721`), exposing `/mcp`, KB ingest/scope engines, and the 15-route Admin Migrations Console; (3) **Persistence & Runtime Dependencies**, combining local atomic `.pi/jobs/<jobId>.json` files, PostgreSQL/SQLite, `pg_dump`, and `MIGRATION_BACKUP_DIR`; and (4) **CI/Publish Quality Gates** (`test:replay` and `test:boundaries`).

![Architecture Diagram](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

> **PNG Export Note:** `architecture.drawio`, `component.drawio`, and `class-durable-jobs.drawio` passed XML validation (bare `<mxGraphModel>`, 0 `<mxfile>`, 0 self-closing edges) and manual coordinate overlap inspection. CLI PNG export requires user approval for unsandboxed `draw.io.exe` (see Section 13 Diagram Index for status).

### 2.2 Component Diagram

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

| Component | Responsibility | Location |
|-----------|---------------|----------|
| Chat Jobs UI | Sidebar summary row, main chat live progress banner, Jobs popup, Pause/Resume/Cancel/Dismiss/Clear finished (`b7e0dffd`) | `extension/webview-assets/chat/chat-jobs-ui.js` |
| Durable Job Engine | Headless atomic store, cooperative runner, circuit breaker, workspace registry, `kb-doc-index` handler | `extension/src/pi-workflow/jobs/*` |
| Session Host & Tools | `kb_batch_index` tool wrapper, soft-error unwrap, in-chat approval card hook (`bridge-tool-approval.ts`) | `extension/src/pi-workflow/session-host/*` |
| MCP Bridge & Policy | Streamable HTTP JSON/SSE `listTools()`, 3-verdict target policy, `validateParams` (`20 MB` `content_base64` cap) | `extension/src/mcp/mcp-bridge.ts`, `extension/src/pi-agent/extensions/*` |
| Admin Migrations Console | 15 governed Hono routes (`RBAC_MANAGE`, CSRF, Origin, no impersonation, rate limit, `Cache-Control: no-store`) | `backend/src/server/routes/admin/migrations*.ts` |
| Backup & Audit Subsystem | Async `pg_dump -Fc`, streaming SHA-256 hash, backup repository, hash-chained `MigrationAudit` (`BACKUP_DELETE`) | `backend/src/modules/memory/migrations/console/{backup,audit}/*` |
| VectorDrainExecutor | Bounded `v467-vector-drain` batch planner/executor with advisory lock and remaining pending count | `backend/src/modules/memory/migrations/console/executors/vector/VectorDrainExecutor.ts` |
| KB Ingest & Scope Engine | Inline content allowlist bypass, SHA-256 unchanged check, `WORKSPACE ↔ PROJECT` scope transitions | `backend/src/modules/memory/{dispatchers,engine}/*` |
| Schema & Migration Layer | V10 10 FK indexes, `dropMcpServersProjectId`, canonical `010-add-knowledge-chunk-ddl.ts` + `ensureRefIsolationSchema` | `backend/src/engine/db/*`, `backend/src/database/schema-registry/*` |

### 2.3 Deployment Architecture

- **VS Code Extension**: Runs inside the developer's IDE host process; persists durable job checkpoints under `<workspaceRoot>/.pi/jobs/<jobId>.json` (normalized win32 casing).
- **Code-Intel Backend Container / Process**: Runs Node.js `22.23.4` serving Hono on `127.0.0.1:48721`. Production Docker image (`backend/Dockerfile`) installs `postgresql-client` (`4061270e`) so `pg_dump -Fc` is available to the async `JobRunner`.
- **Database**: PostgreSQL (with `pgvector` HNSW) for production/UAT or SQLite WASM for local/embedded mode.
- **Backup Storage**: Local directory configured by `MIGRATION_BACKUP_DIR` (`*.dump` files never exposed over HTTP).
- **CI/CD**: GitHub Actions (`.github/workflows/ci.yml`, `.github/workflows/publish.yml`) execute `npm run test:gates` (`test:replay` + `test:boundaries`).

### 2.4 Communication Patterns

| From | To | Protocol | Pattern | Description |
|------|----|----------|---------|-------------|
| Chat Jobs UI | Extension Host | VS Code Webview IPC | Async Event | `chat:jobsRefresh`, `chat:jobAction`, live `DurableJobSummary[]` pushes |
| Durable Job Engine | Local Disk | Node `fs/promises` | Sync-per-item | Atomic temp-file + `rename` with Windows `EPERM`/`EBUSY`/`EACCES` retry (up to 4) |
| Extension `McpBridge` | Backend `/mcp` | HTTP POST + JSON-RPC / SSE | Sync / Stream | Sends `Accept: application/json, text/event-stream`; `10s` `listTools`, `60s` `callTool` |
| `kb_batch_index` | `mem_ingest_file` | MCP Tool Call | Sequential Batch | Inline `content_base64` (up to `20 MB`), batch checkpoint size `10` |
| Admin UI | `/api/admin/migrations` | HTTP REST + SSE | Sync / Stream | Bearer JWT + `RBAC_MANAGE`, mutating CSRF/Origin guards, job log event stream |
| `BackupTrigger` | `pg_dump -Fc` | Child Process (`spawn`) | Async (`JobRunner`) | Passes `PGPASSWORD` in child env only; streams progress, bytes, elapsed time, DB version |

---

## 3. API Design

> **Prerequisite:** Functional API contracts are specified in [FSD.md](FSD.md) §3.4.2–§3.4.4. This section provides the authoritative technical implementation details.

### 3.1 Admin Migrations Console (`/api/admin/migrations`) — 15 Endpoints

**Common Security Guards (`backend/src/server/routes/admin/migrations-auth.ts`):**

| Guard | Applies To | Header / Check | Failure Response |
|-------|------------|----------------|------------------|
| Bearer JWT | All 15 routes | `Authorization: Bearer <jwt>` | `401 UNAUTHENTICATED` |
| RBAC Permission | All 15 routes | Permission `RBAC_MANAGE` | `403 FORBIDDEN` |
| CSRF Action Header | 10 mutating routes (`POST`/`DELETE`) | `x-sa4e-admin-action: migrations` | `403 CSRF_CHECK_FAILED` |
| Same-Origin Check | 10 mutating routes | `Origin` (if present) host matches `Host` | `403 CSRF_CHECK_FAILED` |
| No Impersonation | 10 mutating routes | `user.impersonating !== true` | `403 IMPERSONATION_NOT_ALLOWED` |
| Rate Limit | 10 mutating routes | `30 requests / min / userId` | `429 RATE_LIMITED` |
| Cache Control | All 15 routes | `Cache-Control: no-store` | Always set |

**Standard Error Envelope (`migrations-errors.ts`):**

```json
{
  "error": "VALIDATION_FAILED",
  "message": "fileName is required",
  "details": {}
}
```

**Complete Route Matrix (5 GET Read + 10 Mutating POST/DELETE):**

| # | Method | Path | Request Body / Params | Success (`Status` & Payload) | Key Error Codes |
|---|--------|------|----------------------|------------------------------|-----------------|
| 1 | `GET` | `/api/admin/migrations` | — | `200` `{ target: { database, engine, pgvector, isProduction }, setting: { allowUiProdMigrations }, migrations[], auditPending?, schema?, jobs?, backup?, activeJob? }` | `401`, `403`, `500 INTERNAL`, `503 TARGET_UNKNOWN` |
| 2 | `GET` | `/api/admin/migrations/backup` | — | `200` `{ canTrigger, reason, latest, backupDir?, history?, availableFiles? }` | `401`, `403`, `500`, `503 TARGET_UNKNOWN` |
| 3 | `GET` | `/api/admin/migrations/audit/verify` | — | `200` `verifyAuditChain(rows)` (validity, broken index/reason) | `401`, `403`, `500 INTERNAL` |
| 4 | `GET` | `/api/admin/migrations/jobs/:jobId` | Path: `jobId` | `200` `{ id, migrationId, state, progress: { done, total }, startedAt, endedAt, logTail[] }` | `401`, `403`, `404 NOT_FOUND` |
| 5 | `GET` | `/api/admin/migrations/jobs/:jobId/events` | Path: `jobId` | `200` `text/event-stream` job log lines & progress events | `401`, `403`, `404 NOT_FOUND` |
| 6 | `POST` | `/api/admin/migrations/backup/trigger` | `{}` (strict) | `202` `{ jobId: "backup-<uuid>", status: "queued" }` | `400`, `403`, `409 JOB_RUNNING/TRIGGER_UNAVAILABLE`, `429`, `500 AUDIT_FAILED` |
| 7 | `POST` | `/api/admin/migrations/backup/hash` | `{ fileName: string }` (non-empty) | `200` `{ fileName, sha256, sizeBytes }` | `400 VALIDATION_FAILED`, `403`, `429`, `500 INTERNAL` |
| 8 | `POST` | `/api/admin/migrations/backup/record` | `{ fileName: /^[A-Za-z0-9._-]+$/, sha256: /^[a-f0-9]{64}$/, sizeBytes: int>0, takenAt: ISO, note?: string≤200 }` | `200` `{ backupId }` (`BACKUP_RECORD` audit) | `400`, `403`, `422 CHECKSUM_MISMATCH`, `429`, `500 AUDIT_FAILED` |
| 9 | `DELETE` | `/api/admin/migrations/backup/:backupId` | Path: `backupId` | `200` `{ deleted: true, backupId }` (`BACKUP_DELETE` audit — *see `DELTA-03`*) | `400`, `403`, **`403*` (`NOT_FOUND` defect — §5.4)**, `429`, `500 AUDIT_FAILED` |
| 10 | `POST` | `/api/admin/migrations/jobs/:jobId/cancel` | Path: `jobId` | `200` cancel ack (`JOB_CANCEL` audit) | `403`, `404 NOT_FOUND`, `409 NOT_CANCELLABLE`, `429`, `500 AUDIT_FAILED` |
| 11 | `POST` | `/api/admin/migrations/:id/plan` | Path: `id`; Body: `{}` | `200` `{ planId, planHash, expiresAt, effects[], sql[], rowCounts, warnings[] }` | `400 UNKNOWN_MIGRATION`, `403`, `409 PREREQUISITE_NOT_MET/ENGINE_NOT_SUPPORTED`, `429`, `500 PLAN_FAILED/AUDIT_FAILED` |
| 12 | `POST` | `/api/admin/migrations/:id/verify` | Path: `id`; Body: `{}` | `200` `{ ok, status, report }` | `400`, `403`, `429`, `500 AUDIT_FAILED` |
| 13 | `POST` | `/api/admin/migrations/:id/apply` | Path: `id`; Body: `{ planId: uuid, planHash: sha256, confirmDatabase?: string(1..63), backupId?: uuid }` | `202` / `200` started job payload | `400`, `403 PROD_UI_DISABLED`, `409 JOB_RUNNING/PLAN_EXPIRED/PLAN_MISMATCH`, `412 BACKUP_REQUIRED/CONFIRMATION_MISMATCH`, `429`, `500 AUDIT_FAILED` |
| 14 | `POST` | `/api/admin/migrations/:id/rollback/plan` | Path: `id`; Body: `{}` | `200` `PlanResponseSchema` | `400`, `403`, `405 ROLLBACK_NOT_SUPPORTED`, `429`, `500 PLAN_FAILED/AUDIT_FAILED` |
| 15 | `POST` | `/api/admin/migrations/:id/rollback/apply` | Path: `id`; Body: `ApplyRequestSchema` | `202` / `200` rollback job | `400`, `403 PROD_UI_DISABLED`, `405 ROLLBACK_NOT_SUPPORTED`, `409`, `412`, `429`, `500 AUDIT_FAILED` |

> **Example — `DELETE /api/admin/migrations/backup/:backupId` (200 OK):**
> ```json
> { "deleted": true, "backupId": "bkp-20261227-001" }
> ```
> **Docstring Drift (`DELTA-10`):** `migrations.ts:75` still comments *"The eight mutating routes"* (actual count is **10**).

### 3.2 `CONSOLE_ERROR_STATUS` Mapping (`ConsoleError.ts`)

| Error Code | HTTP Status | Trigger |
|------------|-------------|---------|
| `UNKNOWN_MIGRATION`, `VALIDATION_FAILED` | `400` | Invalid migration ID or strict Zod failure |
| `UNAUTHENTICATED` | `401` | Missing/expired/invalid JWT |
| `FORBIDDEN`, `CSRF_CHECK_FAILED`, `PROD_UI_DISABLED`, `IMPERSONATION_NOT_ALLOWED` | `403` | Authz/CSRF/Origin/prod-UI/impersonation guard failed |
| *(Unmapped codes, including `NOT_FOUND` in `deleteBackupRoute`)* | **`403`** | **Known Defect:** `CLI_CODE_STATUS = 403` fallback (see §5.4) |
| `ROLLBACK_NOT_SUPPORTED` | `405` | Forward-only migration rollback requested |
| `PREREQUISITE_NOT_MET`, `ENGINE_NOT_SUPPORTED`, `JOB_RUNNING`, `PLAN_EXPIRED`, `PLAN_MISMATCH`, `NOT_CANCELLABLE`, `TRIGGER_UNAVAILABLE` | `409` | Lock/state/engine conflict (e.g., SQLite backup trigger) |
| `BACKUP_REQUIRED`, `CONFIRMATION_MISMATCH` | `412` | Missing backup or DB name confirmation mismatch |
| `CHECKSUM_MISMATCH` | `422` | Operator backup SHA-256 mismatch |
| `RATE_LIMITED` | `429` | Exceeded `30 req/min/user` |
| `AUDIT_FAILED`, `PLAN_FAILED`, `INTERNAL` | `500` | Audit write error, plan failure, sanitized unhandled error |
| `TARGET_UNKNOWN`, `LEDGER_UNREADABLE`, `SETTING_UNREADABLE` | `503` | Target DB or ledger unreachable |

### 3.3 MCP Tool Contracts (4 Governed Tools)

| Tool | Input Schema | Success Output | Rejection / Error Conditions |
|------|--------------|----------------|------------------------------|
| `mem_ingest_file` | `{ file_path: string (req), content?: string, content_base64?: string (≤20,971,520 chars), type?: string, base_dir?: string, workspace_root?: string }` | `{ status: 'ingested' \| 'skipped', ... }` | `Error: file_path required`; `Error: invalid file_path (NUL byte)`; `PATH_REJECTED_*` (disk reads); `Field 'content_base64' exceeds 20971520 chars`; `Field '<k>' exceeds 4000 chars` |
| `kb_batch_index` | `{ action: 'start'\|'status'\|'pause'\|'resume'\|'cancel', dir?: string="documents", doc_type?: string="REQUIREMENT", extensions?: string[], job_id?: string }` | `start`: `{ ok: true, job: DurableJobSummary, hint }`<br>`status`: `{ ok: true, job \| jobs }`<br>`pause/cancel`: `{ ok: true, action, jobId }`<br>`resume`: `{ ok: true, action: 'resume', job }` | No matching files; missing `job_id` for control actions; `mem_ingest_file` disconnected; soft-denial envelopes caught by `extractToolFailure()` |
| `execute_dynamic_tool` | `{ tool_name?: string, toolName?: string, arguments?: object }` | Underlying tool response | `isMalformedToolTarget()` (fails `/^[A-Za-z][A-Za-z0-9_]*$/`, `__` prefix, or `find_tools`/`execute_dynamic_tool`); `denied` / `unavailable` on chained approval failure |
| `find_tools` | `{ query: string, threshold?: number, top_k?: number }` | Merged MCP + local discoverable tools (`kb_batch_index`, `audit_loc`), JSON-string normalized | HTTP non-2xx, `McpToolTimeoutError` (`10_000ms`), JSON-RPC error, malformed SSE/JSON payload |

---

## 4. Database Design

> **Verification Note:** Physical schema and index details below were verified directly against live repository DDL and migration source files at `HEAD = 6e558084` (no live DB MCP connection was used in this SA pass).

### 4.1 V10 PostgreSQL FK-Covering Indexes

File: `backend/src/engine/db/migration-v10-fk-indexes-pg.ts` (`applyMigrationV10FkIndexesPg()`).
Executed sequentially and idempotently via `CREATE INDEX IF NOT EXISTS` to eliminate 30+ minute sequential-scan deletes on parent cleanup:

```sql
CREATE INDEX IF NOT EXISTS idx_rel_ev_rel_snap       ON relationship_evidence (relationship_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_rel_ev_occ_snap       ON relationship_evidence (occurrence_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_rel_from_sym_snap ON symbol_relationship   (from_symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_rel_to_sym_snap   ON symbol_relationship   (to_symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_code_emb_chunk_id     ON code_embedding        (chunk_id);
CREATE INDEX IF NOT EXISTS idx_code_chunk_sym_snap   ON code_chunk            (symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_occ_sym_snap      ON symbol_occurrence     (symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_occ_sfr_id        ON symbol_occurrence     (sfr_id);
CREATE INDEX IF NOT EXISTS idx_code_sym_sfr_id       ON code_symbol           (sfr_id);
CREATE INDEX IF NOT EXISTS idx_code_chunk_sfr_id     ON code_chunk            (sfr_id);
```

### 4.2 `mcp_servers` Global Decoupling (`project_id` Dropped)

File: `backend/src/database/schema-registry/ensure-sa4e-215.ts` (`dropMcpServersProjectId()`). Runs on PostgreSQL and SQLite (SQLite inspects `PRAGMA table_info(mcp_servers)` first):

```sql
DROP INDEX IF EXISTS idx_mcp_servers_project_id;
DROP INDEX IF EXISTS idx_mcp_servers_name_project;
ALTER TABLE mcp_servers DROP COLUMN IF EXISTS project_id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_servers_name ON mcp_servers (name);
```

- **Impact:** Removes coupling to `project_registry`; MCP server CRUD routes operate globally.
- **Upgrade Risk (`DELTA-08` — Low, CWE-755):** Legacy databases containing duplicate `mcp_servers.name` rows across distinct `project_id` values will fail startup at `CREATE UNIQUE INDEX`. **Action:** Add a pre-index duplicate detection/disambiguation step before index creation.

### 4.3 Canonical Migration `010-add-knowledge-chunk-ddl.ts` & `SA4E-481` `ref_name` Isolation

- **Canonical Checksum Preserved (`336d898d`):** `010-add-knowledge-chunk-ddl.ts` defines `CHUNK_MIGRATION_VERSION = 10` (`add_knowledge_chunk`, forward-only: `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`) and owns `knowledge_chunk`, `knowledge_chunk_vector` (`vector(384)` HNSW on PG / `BLOB` on SQLite), `knowledge_quarantine`, and `kb_schema_ledger`.
- Its SHA-256 ledger checksum is computed strictly over `buildCanonicalVersion10Statements(engine)` (B-22 attribution columns → historical backfill → chunk schema + indexes).
- **`SA4E-481` Cross-Reference:** Branch/worktree `ref_name` column and index DDL are **intentionally excluded** from `010-add-knowledge-chunk-ddl.ts` and applied idempotently by `ensureRefIsolationSchema` so existing DB migration checksums remain valid. Full specification: [../SA4E-481/BRD.md](../SA4E-481/BRD.md).

### 4.4 `knowledge_entries` Scope Transitions (`MemoryEngineScopeTools.ts`)

| Operation | Allowed Transitions | Audit / Log Side Effects |
|-----------|--------------------|--------------------------|
| `promoteEntry` | `WORKSPACE → PROJECT`, `USER → PROJECT`, `PROJECT → SHARED` | Inserts `consolidation_log (entry_id, from_tier, to_tier, reason)` + `auditLog('PROMOTE', entryId)` |
| `demoteEntry` | `SHARED → PROJECT`, `PROJECT → WORKSPACE \| USER` | Inserts `consolidation_log` + `auditLog('DEMOTE', entryId)` |

- Unset `entry.scope` defaults to `'WORKSPACE'`.
- **Security Gaps:** Missing secret/PII scan gate (`SA4E-481 / SEC-11`, High) and optional `projectId` bypass (`DELTA-05`, Medium). See §7.1.

### 4.5 Backup & Snapshot Retention Tables

- **`migration_backups`**: Stores `backup_id`, `database_name`, file name, `sha256`, `size_bytes`, `taken_at`, `note`. `BackupRepository.delete(backupId)` executes parameterized `DELETE ... WHERE backup_id = ?` and **never deletes disk files**. (Update stale comment in `BackupRepository.ts:2-3` per `DELTA-10`.)
- **`code_index_snapshot` retention (`8ddf70d2`)**: Retains newest `keepReady = 2` `READY` snapshots, explicitly protects active snapshots referenced by `repository_ref_index_state.active_code_index_snapshot_id`, and prunes stale `BUILDING` snapshots older than `staleBuildingHours = 24`.

### 4.6 Local Durable Job Schema (`.pi/jobs/<jobId>.json`)

Validated by `JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/` (`durable-job-store.ts:17`). Atomic write uses same-directory temp file + `rename` with up to 4 retries for Windows `EPERM`/`EBUSY`/`EACCES`.

```json
{
  "id": "kb-index-2026-12-27T01-00-00",
  "kind": "kb-doc-index",
  "status": "running",
  "total": 120,
  "cursor": 45,
  "succeeded": 30,
  "skipped": 13,
  "failed": 2,
  "items": [{ "relPath": "documents/SA4E-445/BRD.md", "docType": "REQUIREMENT" }],
  "errors": [{ "index": 12, "item": { "relPath": "bad.md", "docType": "REQUIREMENT" }, "reason": "Blocked: ..." }],
  "createdAt": "2026-12-27T01:00:00.000Z",
  "updatedAt": "2026-12-27T01:01:12.000Z"
}
```

---

## 5. Class / Module Design

### 5.1 Durable Job Engine Class Diagram

![Class Diagram - Durable Jobs](diagrams/class-durable-jobs.png)
*[Edit in draw.io](diagrams/class-durable-jobs.drawio)*

### 5.2 Key Module & Package Structure

```text
extension/
├── src/
│   ├── config/harness-constants.ts              # WORKSPACE_DIRS.jobs (foundation layer)
│   ├── mcp/mcp-bridge.ts                        # Accept: JSON+SSE, listTools() 10s, callTool() 60s
│   ├── pi-agent/extensions/
│   │   ├── bridge-target-policy.ts              # 3-verdict policy, meta-tool block, fail-closed chained
│   │   ├── bridge-execute-handler.ts            # Direct/chained approval dispatch (DELTA-07)
│   │   └── tool-definitions.ts                  # MAX_BASE64_PARAM_LENGTH = 20 MB (DELTA-02)
│   └── pi-workflow/
│       ├── jobs/                                # HEADLESS (zero UI/vscode/peer imports)
│       │   ├── durable-job.ts                   # DurableJobRecord, DurableItemError, status union
│       │   ├── durable-job-store.ts             # Atomic temp+rename, JOB_ID_PATTERN
│       │   ├── durable-job-runner.ts            # Cooperative AbortController, circuit breaker (5)
│       │   ├── durable-job-registry.ts          # Headless pub/sub, summarizeDurableJob (DELTA-09)
│       │   └── kb-doc-index-job.ts              # collectKbDocItems, createKbDocIndexHandler
│       ├── session-host/
│       │   ├── kb-batch-index-tool.ts           # extractToolFailure, resolveKbDocIngestFn
│       │   └── bridge-tool-approval.ts          # In-chat Allow/Deny card (120-char arg preview)
│       └── __tests__/
│           ├── trajectory-replay.gate.test.ts   # CI gate: 5 sanitized .jsonl fixtures
│           └── module-boundaries.gate.test.ts   # CI gate: 5 static layering rules (1,682 files)
└── webview-assets/chat/chat-jobs-ui.js          # Sidebar, live banner, popup, errorGroups (b7e0dffd)

backend/src/
├── bootstrap/auto-migrate-ddl.ts                # AUTO_MIGRATE_DDL (default OFF)
├── database/schema-registry/ensure-sa4e-215.ts  # dropMcpServersProjectId (DELTA-08)
├── engine/db/migration-v10-fk-indexes-pg.ts     # 10 idempotent PG FK-covering indexes
├── modules/memory/
│   ├── dispatchers/
│   │   ├── ingest-file-path.ts                  # hasInlineIngestContent, resolveIngestFilePath (DELTA-01/06)
│   │   ├── ingest-file-unchanged.ts             # SHA-256 skip (raw then guarded fallback)
│   │   └── ingest-file-pipeline.ts              # Pipeline + deleteStaleIngestFileData
│   ├── engine/MemoryEngineScopeTools.ts         # promoteEntry/demoteEntry (SEC-11, DELTA-05)
│   └── migrations/
│       ├── 010-add-knowledge-chunk-ddl.ts       # Canonical v10 checksum preserved
│       └── console/
│           ├── backup/{BackupService,BackupTrigger,BackupRepository}.ts
│           ├── audit/{MigrationAudit,verifyAuditChain}.ts
│           ├── errors/ConsoleError.ts           # Missing NOT_FOUND mapping (403 bug!)
│           └── executors/vector/VectorDrainExecutor.ts
└── server/routes/admin/
    ├── migrations.ts                            # 15 routes, Cache-Control: no-store, 30/min limit
    ├── migrations-auth.ts                       # JWT, RBAC_MANAGE, CSRF, Origin, no impersonation
    └── migrations-handlers-{backup,plan,apply}.ts
```

### 5.3 Chat Jobs UI Update — Commit `b7e0dffd` (`chat-jobs-ui.js`)

Commit `b7e0dffd` (`fix(jobs-ui): always show failed file names alongside grouped error counts`) refined failure visibility in `extension/webview-assets/chat/chat-jobs-ui.js`:

1. **`displayStatus(j)`**: Returns `"failed"` when `j.status === "completed" && j.failed > 0 && j.succeeded === 0`; returns `"completed with errors"` when `j.status === "completed" && j.failed > 0 && j.succeeded > 0`; otherwise returns `j.status`. Applied consistently to `summaryText()`, popup job cards, and main chat banner.
2. **`renderErrorGroups(j)`**: Renders each `{ count, reason }` entry in `j.errorGroups` as `<strong>{count}×</strong> {reason}` in red (`#f87171`).
3. **Always render `recentErrors` alongside `errorGroups`**: Previously `recentErrors` was hidden or replaced when `errorGroups` existed; now `errHtml = renderErrorGroups(j)` and `recentErrors` (showing `<strong>{label}</strong>: {reason}` for each failed file) is appended immediately below it. `lastError` only renders as a fallback when both `errorGroups` and `recentErrors` are empty.
4. **Banner color & deduplication**: Banner progress bar uses `#ef4444` (red) for both `failed` and `completed` with `succeeded === 0 && failed > 0`; suppresses redundant inline `lastError` in the banner subtitle whenever `errorGroups.length > 0` and displays `renderErrorGroups(j)` underneath.

### 5.4 Error Handling & Known Defects

| Defect / Exception | Current Behavior | Expected Behavior | Severity / Tracking |
|--------------------|------------------|-------------------|---------------------|
| **`ConsoleError('NOT_FOUND', ...)` in `deleteBackupRoute`** *(TA Discovery)* | `NOT_FOUND` is **missing** from `CONSOLE_ERROR_STATUS` (`ConsoleError.ts`), so `ConsoleError.status` falls back to `CLI_CODE_STATUS = 403` | Add `NOT_FOUND: 404` to `CONSOLE_ERROR_STATUS` so `DELETE /api/admin/migrations/backup/:backupId` returns HTTP `404` | **Follow-up Defect** (Low/Medium API correctness) |
| **`deleteBackupRoute` audit-write ordering** (`migrations-handlers-backup.ts:190-194`) | Calls `backupRepo.delete(backupId)` **before** `audit.record(..., 'BACKUP_DELETE', ...)` | Verify `backupRepo.get(backupId)`, write `BACKUP_DELETE` audit record first, then delete row | `DELTA-03` (Medium, CWE-778) |
| **Direct `checkApproval` fail-open** (`bridge-execute-handler.ts:56`) | Returns `{ approved: true, decision: 'auto-approved' }` when `options?.approvalHook` is absent | Fail closed (`denied`) for mutating tools when hook is absent | `DELTA-07` (Low, CWE-863) |
| **Unawaited `cancelDurableJob` on paused/orphaned jobs** (`durable-job-registry.ts:145-150`) | Fire-and-forget `void rt.store.get().then(save)` without per-`jobId` lock | Return `Promise<boolean>`, serialize per-`jobId`, re-check `!rt.runner.isRunning(jobId)` before save | `DELTA-09` (Low, CWE-362) |
| **Degenerate `content_base64` fallback** (`ingest-file-path.ts:29`, `helpers.ts:82-83`) | `"===="` passes `trim().length > 0`, decodes to `""`, falls through to `readWorkspaceText` | Validate decoded byte length > 0 and fail closed | `DELTA-06` (Low, CWE-20) |

---

## 6. Integration Design

### 6.1 Integration Matrix

| Integration | Protocol | Timeout / Retry | Key Contract |
|-------------|----------|-----------------|--------------|
| `McpBridge.listTools()` → `/mcp` | HTTP POST + JSON-RPC / SSE | `10,000 ms` abort timeout (`McpToolTimeoutError`) | Sends `Accept: application/json, text/event-stream` (avoids HTTP 406); parses `text/event-stream` `data:` line or raw JSON |
| `kb_batch_index` → `mem_ingest_file` | MCP Tool Call (`callTool`) | `60,000 ms` timeout; circuit breaker after `5` consecutive item failures | Sends inline `content_base64` (up to `20,971,520` chars); unwraps soft denials via `extractToolFailure()`; counts SHA-256 hits as `skipped` |
| `BackupTrigger` → `pg_dump -Fc` | Child process (`spawn`) via `JobRunner` | Shared `JobRunner` lock (`409 JOB_RUNNING` on conflict) | Passes `PGPASSWORD` via child env only; streams live progress, bytes written, elapsed time, and DB version |
| Extension → Git Worktree (`SA4E-481`) | Local Git metadata | Sync | Resolves normalized `ref_name` (strips `refs/heads/`, preserves case) |

### 6.2 Durable Job Execution Sequence

![Sequence - Durable Job](diagrams/sequence-durable-job.png)
*[Edit in draw.io](diagrams/sequence-durable-job.drawio)*

![State Machine - DurableJobStatus](diagrams/state-durable-job.png)
*[Edit in draw.io](diagrams/state-durable-job.drawio)*

---

## 7. Security Design

### 7.1 Delta Security Findings Matrix (`HEAD = 6e558084` + `SA4E-481/SEC-11`)

Source: [SECURITY-REPORT.md](SECURITY-REPORT.md) (Delta Risk Rating: **Medium-High**, 0 Critical / 1 High / 5 Medium / 4 Low / 1 Info).

| ID | Severity | CWE | Location | Finding | Required Remediation |
|----|----------|-----|----------|---------|----------------------|
| **SA4E-481 / SEC-11** | High | CWE-200 / CWE-312 | `MemoryEngineScopeTools.ts:21-52` | `promoteEntry` (`WORKSPACE → PROJECT`) has **no secret/PII scan or masking gate** | Enforce mandatory secret/PII scan & masking gate before updating `scope = 'PROJECT'` |
| **DELTA-01** | Medium | CWE-20 / CWE-290 | `ingest-file-path.ts:38-41`, `ingest-file-pipeline.ts:88,116` | Inline `file_path` bypasses canonicalization/allowlist (KB spoofing & `deleteStaleIngestFileData` eviction) | Reject `[\x00-\x1f\x7f]` & traversal segments, or tag inline provenance separately |
| **DELTA-02** | Medium | CWE-400 / CWE-770 | `tool-definitions.ts:108-126` | `20 MB` `content_base64` memory amplification (3×–5× peak heap); nested `params.arguments.content_base64` bypasses `validateParams` | Add concurrency/in-flight byte budget (e.g., max 1–2 uploads / 32 MB) and recursive validation |
| **DELTA-03** | Medium | CWE-778 | `migrations-handlers-backup.ts:190-194` | `deleteBackupRoute` deletes DB row **before** `BACKUP_DELETE` audit write | Verify row exists, write `BACKUP_DELETE` audit first, then call `backupRepo.delete()` |
| **DELTA-04** | Medium | CWE-284 | `ensure-sa4e-215.ts`, `mcp-crud-*.ts` | Global `mcp_servers` (post-`project_id` drop) widens blast radius for `allowedServers: ['*']` (*supersedes `NEW-10`*) | Audit role `allowedServers` grants; avoid `'*'` for non-admin roles |
| **DELTA-05** | Medium | CWE-284 / CWE-639 | `MemoryEngineScopeTools.ts:35-75` | `promoteEntry(..., 'PROJECT')` allows omitted `projectId` (`NULL` leak); `demoteEntry` skips `user_id`/`ref_name` scoping | Reject missing/empty `projectId` on promotion to `PROJECT`; enforce ownership context on demotion to `USER` |
| **DELTA-06** | Low | CWE-20 / CWE-117 | `ingest-file-path.ts:29`, `helpers.ts:82-83` | Degenerate `content_base64` (`"===="`) falls through to `readWorkspaceText`; `\r`/`\n` not stripped | Check decoded byte length > 0 and fail closed; strip/reject control chars |
| **DELTA-07** | Low | CWE-863 | `bridge-execute-handler.ts:56` | Direct-call `checkApproval` fails **open** when `options?.approvalHook` is absent | Fail closed (`denied`) when `bridgeRequiresApproval(toolName)` is true and hook is absent |
| **DELTA-08** | Low | CWE-755 | `ensure-sa4e-215.ts:63-80` | `CREATE UNIQUE INDEX idx_mcp_servers_name` lacks pre-dedupe for legacy multi-project duplicate names | Pre-check/disambiguate duplicate `name` rows before creating unique index |
| **DELTA-09** | Low | CWE-362 | `durable-job-registry.ts:145-150` | Unawaited fire-and-forget `cancelDurableJob` races with `resumeDurableJobBackground` | Return `Promise<boolean>`, serialize per-`jobId`, re-check `!isRunning(jobId)` before save |
| **DELTA-10** | Info | CWE-1109 | `BackupRepository.ts:2-3`, `migrations.ts:75`, `migrations-handlers-backup.ts` | Stale docstrings; `deleteBackupRoute` lacks target-DB check (`existing.databaseName === target.database`) | Update comments, add target-DB check, and fix `NOT_FOUND → 404` in `ConsoleError.ts` |

### 7.2 Verified Positive Security Controls

- **Path traversal blocked** in `DurableJobStore.fileFor(jobId)` via `JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/`.
- **Recursive meta-tool chaining blocked** (`0f2681c3`): `find_tools` and `execute_dynamic_tool` rejected as inner targets.
- **Chained approval fails closed** (`9ba30037`): `resolveChainedApproval()` returns `'unavailable'` when no hook exists; UI card caps arg previews at `120` chars.
- **Admin Migrations Console hardened**: JWT + `RBAC_MANAGE`, CSRF header, same-Origin check, impersonation refusal, `30/min/user` rate limit, `Cache-Control: no-store`.
- **No backup file HTTP serving**: `BackupRepository.delete()` removes DB rows only via parameterized SQL.

### 7.3 Prior Baseline Cross-Reference (Out of Delta Scope)

From `SECURITY-REPORT.md` baseline (2026-11-27): `HIGH-01` (unauthenticated loopback `/api/mcp-servers/*` write — **escalates to Critical 9.8 if backend ever binds off `127.0.0.1`**), `MED-01` (FastAPI CORS wildcard + credentials), `MED-02` (child MCP inherits full `process.env`), `LOW-01` (`SameSite=Lax` cookie), `INFO-01` (crash guard keeps Node process alive).

---

## 8. Performance & Scalability (NFRs)

| Dimension | Target / Configuration | Mechanism / File |
|-----------|------------------------|------------------|
| Durable Job Checkpointing | Every **1 item**; batch size **10**; rename retry up to **4 attempts** | `durable-job-store.ts`, `durable-job-registry.ts` |
| Circuit Breaker | Auto-pause after **5** consecutive failures | `DEFAULT_MAX_CONSECUTIVE_FAILURES = 5` |
| Parameter Caps | Generic string **4,000 chars**; `content_base64` **20,971,520 chars** (~15 MB raw) | `tool-definitions.ts:108-110` |
| MCP Timeouts | `listTools()` **10,000 ms**; `callTool()` **60,000 ms** | `mcp-bridge.ts:17,20` |
| Admin Mutation Rate Limit | **30 req / min / user** | `migrations.ts:5` |
| Snapshot Retention | Keep newest **2** `READY`; prune `BUILDING` > **24h** | `code_index_snapshot` policy (`8ddf70d2`) |
| V10 PG Delete Performance | Eliminates 30+ min sequential-scan cleanup deletes | 10 FK-covering indexes (`migration-v10-fk-indexes-pg.ts`) |
| Incremental KB Indexing | **0** re-chunks / **0** queued embeddings for unchanged files | SHA-256 check (`ingest-file-unchanged.ts`) |
| UI Error Projection Bounds | Last **10** `recentErrors` (reversed); top **5** `errorGroups` (count desc) | `durable-job-registry.ts:43-61` |
| Approval Arg Preview Cap | **120 chars** per value | `bridge-tool-approval.ts:20` |

---

## 9. Monitoring & Observability

- **Structured Job Telemetry**: `DurableJobSummary` emits `status`, `cursor/total`, `succeeded`, `skipped`, `failed`, `lastError`, `lastErrorItem`, `recentErrors[]`, and `errorGroups[]` to Chat UI listeners on every item transition.
- **Admin Audit Hash Chain**: `MigrationAudit` writes tamper-evident chained entries (`BACKUP_RECORD`, `BACKUP_DELETE`, `JOB_CANCEL`, `PLAN`, `APPLY`, `ROLLBACK`); verifiable via `GET /api/admin/migrations/audit/verify`.
- **Live Backup & Vector Drain Progress**: `GET /api/admin/migrations/jobs/:jobId/events` streams immediate buffered log lines, bytes written, elapsed time, DB version (`pg_dump`), and remaining pending `VECTOR_EMBEDDING` counts (`v467-vector-drain`).
- **Health Checks**: Existing backend health endpoint (`/health` / `/api/health`) and loopback listener check on `127.0.0.1:48721`.

---

## 10. Deployment Considerations

### 10.1 Environment Configuration & Feature Flags

| Variable / Setting | Default | Description |
|--------------------|---------|-------------|
| `AUTO_MIGRATE_DDL` | `OFF` (fail-closed) | Enables DDL-only auto-migration at bootstrap (`bootstrap/auto-migrate-ddl.ts`) |
| `MIGRATION_BACKUP_DIR` | Required for backup ops | Local directory storing `pg_dump -Fc` `*.dump` files (never served over HTTP) |
| `allowUiProdMigrations` | `false` | Admin setting gating prod migration apply from UI (`403 PROD_UI_DISABLED` when false) |
| `postgresql-client` | Installed in `backend/Dockerfile` | Required for `POST /api/admin/migrations/backup/trigger` (`4061270e`) |

### 10.2 Rollback Strategy

- **Durable Jobs / Chat UI**: Extension rollback leaves `.pi/jobs/*.json` intact; jobs remain readable/deletable plain JSON.
- **V10 FK Indexes**: Additive `CREATE INDEX IF NOT EXISTS`; safe to keep or drop individually without data loss.
- **`mcp_servers` `project_id` drop**: Schema migration requires DB backup before upgrade on legacy multi-project DBs (check duplicate `name` rows per `DELTA-08`).
- **Migrations Console**: Forward-only migrations (`ROLLBACK_NOT_SUPPORTED`) require restore from verified `pg_dump -Fc` backup.

### 10.3 Runtime Profile (for UG Evidence)

| Attribute | Value |
|-----------|-------|
| Backend Start Command | `cd backend && npm run dev` (dev) or `node dist/index.js` (prod) |
| Extension Dev Build | `cd extension && npm run esbuild` / `npm run compile` |
| Backend Port / Host | `127.0.0.1:48721` (loopback-only) |
| Reuse / Detection Check | Probe `http://127.0.0.1:48721/health` or `GET /api/admin/migrations` (expect `401`/`200`, never start duplicate instance) |
| Local State / Config | `<workspaceRoot>/.pi/jobs/*.json`; `MIGRATION_BACKUP_DIR` |
| Freshness Check | Confirm `extension/webview-assets/chat/chat-jobs-ui.js` contains `displayStatus` and `renderErrorGroups` (`b7e0dffd`); confirm `GET /api/admin/migrations/audit/verify` responds |

### 10.4 Screen Inventory (for UG Evidence)

| Screen / Endpoint | Route / Location | Deliverable Type |
|-------------------|------------------|------------------|
| Chat Jobs Banner & Popup | VS Code `sdlcChatPanel` → `oc-sb-jobs` / `oc-jobs-banner` | Webview UI |
| Admin Migrations Console | `/api/admin/migrations` (Admin UI Migrations tab) | Web UI + REST API |
| Backup Trigger / History / Hash | `/api/admin/migrations/backup` (`trigger`, `hash`, `record`, `DELETE /:backupId`) | Web UI + REST API |
| CI Quality Gates | `npm run test:gates` in `extension/` | CLI Transcript |

### 10.5 Feature Verification Points

- **Durable Jobs (`b7e0dffd`)**: Trigger `kb_batch_index`, confirm `oc-jobs-banner` shows `displayStatus`, `errorGroups`, and failed file names (`recentErrors`) simultaneously; test Pause → Resume at `cursor` → Cancel paused/orphaned job → Clear finished.
- **Admin Migrations**: Verify `GET /api/admin/migrations/audit/verify` returns valid hash chain, `POST /backup/trigger` streams bytes/elapsed/DB version, failed apply keeps confirm dialog open with inline error, and stale backup removal records `BACKUP_DELETE`.
- **CI Gates**: Run `cd extension && npm run test:gates` — verify 5 `.jsonl` replay fixtures pass and 0 boundary violations across 1,682 files.

---

## 11. Testing Strategy & CI Quality Gates

### 11.1 Framework & Structure

- **Extension (`extension/package.json`)**: `vitest 4.1.12` (TypeScript)
  - `npm run test:replay` → `vitest run src/pi-workflow/__tests__/trajectory-replay.gate.test.ts`
  - `npm run test:boundaries` → `vitest run src/pi-workflow/__tests__/module-boundaries.gate.test.ts`
  - `npm run test:gates` → `npm run test:replay && npm run test:boundaries` (wired into `.github/workflows/ci.yml` & `publish.yml`)
- **Backend (`backend/package.json`)**: `vitest` (unit, integration, contract, e2e-api) + `playwright` (e2e-ui)

### 11.2 CI Gate Guarantees

| Gate | Scope | Current Baseline | Failure Behavior |
|------|-------|------------------|------------------|
| **`test:replay`** | 5 sanitized `.jsonl` failure fixtures replayed against live guards (`withinScope`, read-only peer gate, `execute_dynamic_tool` approval, `ResultRepeatDedupe`, `SandboxSyntaxGuard`, sandbox policy stderr) | **100% invariant pass** | Reports exact failing event index & reason; blocks CI/publish |
| **`test:boundaries`** | Static import scanner (comments stripped, `__tests__` ignored) enforcing 5 rules across `extension/src`: `config` foundation; `pi-workflow/jobs` headless; `pi-workflow/sandbox` isolated; `session-host/models` & `peer/models` pure | **1,682 files · 0 violations** (empty baseline) | Fails immediately on any upward import leak or stale baseline entry |

### 11.3 Verification Matrix

| ID | Test Focus | Type | Expected Result |
|----|------------|------|-----------------|
| T-01 | Pause/reload/resume durable job at `cursor` | Unit / Integration | Zero re-processed items; resumes strictly at `cursor` |
| T-02 | `Cancel` on paused/orphaned job + `b7e0dffd` UI rendering | Unit / UI | Status persists as `cancelled`; `errorGroups` + `recentErrors` both shown |
| T-03 | `execute_dynamic_tool` meta-tool & headless chained call | Unit / Replay | Immediate rejection / fail-closed `denied`/`unavailable` |
| T-04 | `McpBridge.listTools()` SSE `text/event-stream` response | Unit | Parses `data:` line cleanly without HTTP 406 |
| T-05 | Inline `content_base64` >4KB ≤20MB + SHA-256 skip | Unit / Integration | Large doc accepted; unchanged doc returns `skipped` |
| T-06 | `DELETE /backup/:backupId` missing ID & audit ordering | Integration | Tracked defects: currently `403` (fix to `404`), audit-after-delete (fix per `DELTA-03`) |
| T-07 | `v467-vector-drain` bounded `plan` & `apply` | Integration | Logs exact remaining pending `VECTOR_EMBEDDING` task count |
| T-08 | `npm run test:gates` | CI Gate | Both `test:replay` and `test:boundaries` exit 0 |

---

## 12. Implementation Checklist / File Inventory

> Reference inventory for SA4E-445 (`664aafe4..6e558084` + `b7e0dffd`) — **no application source code was modified during this TDD task**.

- [x] `extension/src/pi-workflow/jobs/{durable-job,durable-job-store,durable-job-runner,durable-job-registry,kb-doc-index-job}.ts`
- [x] `extension/src/pi-workflow/session-host/{kb-batch-index-tool,bridge-tool-approval}.ts`
- [x] `extension/webview-assets/chat/chat-jobs-ui.js` (includes commit `b7e0dffd`)
- [x] `extension/src/mcp/mcp-bridge.ts`
- [x] `extension/src/pi-agent/extensions/{bridge-target-policy,bridge-execute-handler,tool-definitions}.ts`
- [x] `extension/src/pi-workflow/__tests__/{trajectory-replay,module-boundaries}.gate.test.ts`
- [x] `.github/workflows/{ci,publish}.yml` (`test:gates`)
- [x] `backend/Dockerfile` (`postgresql-client`)
- [x] `backend/src/server/routes/admin/migrations{,-auth,-handlers-backup,-handlers-plan,-handlers-apply}.ts`
- [x] `backend/src/modules/memory/migrations/console/{backup/*,audit/*,errors/ConsoleError.ts,executors/vector/VectorDrainExecutor.ts}`
- [x] `backend/src/modules/memory/dispatchers/{ingest-file-path,ingest-file-unchanged,ingest-file-pipeline}.ts`
- [x] `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts`
- [x] `backend/src/engine/db/migration-v10-fk-indexes-pg.ts`
- [x] `backend/src/database/schema-registry/ensure-sa4e-215.ts`
- [x] `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` (canonical checksum restored; `ref_name` delegated to `ensureRefIsolationSchema`)
- [ ] **Pre-release Security & Defect Fixes:** `SA4E-481/SEC-11`, `DELTA-01`..`DELTA-05`, `ConsoleError.ts` `NOT_FOUND: 404`, `DELTA-06`..`DELTA-10`

---

## 13. Appendix

### 13.1 Glossary

| Term | Definition |
|------|------------|
| Circuit Breaker (Jobs) | Auto-pause after `5` consecutive per-item failures in `DurableJobRunner` |
| Soft Denial | Denial/error text wrapped inside a successful MCP response envelope, caught by `extractToolFailure()` |
| `ref_name` | Normalized git branch/worktree identifier isolating RAG data (`SA4E-481`) |
| `v467-vector-drain` | Bounded migration executor draining pending `VECTOR_EMBEDDING` tasks |
| `test:gates` | Combined CI command running `test:replay` and `test:boundaries` |

### 13.2 Diagram Index

| # | Diagram | Source (editable) | PNG Status | Section |
|---|---------|-------------------|------------|---------|
| 1 | System Architecture Overview | [architecture.drawio](diagrams/architecture.drawio) | Pending CLI export (sandbox timed out; XML & geometry verified) | §2.1 |
| 2 | Component & Module Layering | [component.drawio](diagrams/component.drawio) | Pending CLI export (sandbox timed out; XML & geometry verified) | §2.2 |
| 3 | Durable Job Engine Class Diagram | [class-durable-jobs.drawio](diagrams/class-durable-jobs.drawio) | Pending CLI export (sandbox timed out; XML & geometry verified) | §5.1 |
| 4 | Sequence: Durable Job Lifecycle | [sequence-durable-job.drawio](diagrams/sequence-durable-job.drawio) | [sequence-durable-job.png](diagrams/sequence-durable-job.png) | §6.2 |
| 5 | State Machine: `DurableJobStatus` | [state-durable-job.drawio](diagrams/state-durable-job.drawio) | [state-durable-job.png](diagrams/state-durable-job.png) | §6.2 |
| 6 | End-to-End Business Flow | [business-flow.drawio](diagrams/business-flow.drawio) | [business-flow.png](diagrams/business-flow.png) | BRD/FSD |
| 7 | Use Case Diagram | [use-case.drawio](diagrams/use-case.drawio) | [use-case.png](diagrams/use-case.png) | BRD/FSD |
| 8 | System Context Diagram | [system-context.drawio](diagrams/system-context.drawio) | [system-context.png](diagrams/system-context.png) | FSD |
