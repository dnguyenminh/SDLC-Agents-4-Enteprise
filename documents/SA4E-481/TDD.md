# Technical Design Document (TDD)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)

---

## 1. Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Parent Epic | SA4E-459 (Done) |
| Author | SA Agent (Solution Architect) |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Ready for Review (Phase 3 TDD) |
| Working Branch | `SA4E-445` (continue on existing branch; do **not** create a new branch) |
| Extension Version Constraint | `extension/package.json` **MUST remain `"1.56.0"`** |
| Read-Only Constraint | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2` — **wire only, DO NOT MODIFY**) |

### Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | SA Agent | Initial TDD derived from BRD v1.0, FSD v1.1 (with TA enrichment), and direct source code inspection; closes `OI-01`..`OI-07` via ADR-01..ADR-07 |

### 1.1 References

| Document | Reference |
|----------|-----------|
| Business Requirements Document (v1.0) | `BRD-v1-SA4E-481.docx` |
| Functional Specification Document (v1.1) | `FSD-v1.1-SA4E-481.docx` |
| Jira Ticket SA4E-481 (binding comments #12454, #12455) | Jira (source of truth) |
| Parent Epic SA4E-459 | Jira |
| Snapshot Retention Service (read-only) | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`) |
| WORKSPACE Scope Transitions | Commit `33c37690` on branch `SA4E-445` |

### 1.2 Technology Stack & Design Principles

| Layer | Technology | Notes |
|-------|------------|-------|
| Backend Runtime | TypeScript, Node.js, Hono HTTP server | Primary scope (`backend/src/`) |
| Database Engines | SQLite (`sql.js` / temp DB via `makeTempDb()`) & PostgreSQL (PG 12–16+) | Dual-engine parity via `DatabaseAdapter` |
| Extension | TypeScript (VS Code Extension v1.56.0) | Secondary thin pass-through (`extension/src/`); must pass `npm run test:boundaries` |
| Testing | Vitest (`backend/src/__tests__/sa4e-testkit.ts` `makeTempDb()`) | Zero destructive operations on `sa4e_db` |
| Logging | `pino` structured logger | Consistent with existing modules |

**Design Principles:**
- **Single source of truth:** One idempotent finalize service (`RefFinalizeService`) invoked by all four triggers (CI, Extension/SDLC workflow, Reconciliation, Admin UI).
- **Backward compatibility:** `ref_name` is optional everywhere; legacy rows (`ref_name IS NULL`) remain valid and protected.
- **No local disk assumption:** Backend never accesses a developer's local git directory for merge verification.
- **Code quality gates:** Every new or modified `.ts` file ≤ 200 lines; every function ≤ 20 lines where practical; no hardcoded branch names, project IDs, or workflow names.

---

## 2. Architecture Overview

![System Architecture](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

### 2.1 Scope Allocation

| Layer | Scope | Key Responsibilities | Hard Constraints |
|-------|-------|----------------------|------------------|
| **Backend (`backend/src/`)** | Primary | Boot-time idempotent DDL (PG + SQLite); `ref_name` threading in ingest/chunk/retrieval; default `WORKSPACE` scope rule; reject direct `SHARED` ingest; NULL-safe upsert; explicit `NULL` fallback on retrieval; canonical `repository_id` dedupe via `(project_id, repo_key)`; wire-only hook to `runSnapshotRetention()`; `RefFinalizeService` + `RefAuthzGuard` + `MergeVerificationService` + `RefReconcileService` + `RefGraceCleanupService`; REST endpoints under `/api/kb/refs/*`. | Files ≤ 200 lines; **DO NOT modify `snapshot-retention.ts`**; no hardcoded branch/project/workflow names. |
| **Extension (`extension/src/`)** | Secondary (thin pass-through) | `git-ref-resolver.ts` resolves active git branch/worktree (`2 s` timeout, `shell: false`) and optional Tier-2 `git merge-base --is-ancestor` evidence; `ToolProxy.ts` injects optional `ref_name` into `mem_ingest`, `mem_ingest_file`, `kb_batch_index`, `mem_search`, `mem_generate`. | **`extension/package.json` stays `"1.56.0"`**; `npm run test:boundaries` MUST pass; omit `ref_name` on detached HEAD or non-git workspace. |
| **Inherited Uncommitted DDL** | Preserved | `schema/tables.ts` (`knowledge_entries.ref_name`), `schema/indexes.ts` (`idx_ke_project_ref`), `migrations/010-add-knowledge-chunk-ddl.ts` (PG `knowledge_chunk.ref_name`), commit `33c37690`. | Preserve — do **not** revert. |

### 2.2 End-to-End Request Flows

1. **Ingest Flow (`UC-01`, `UC-02`):** Caller → `ToolProxy` (attaches optional `ref_name`) → Memory Dispatcher validates `scope !== 'SHARED'` (`400 KB_DIRECT_SHARED_INGEST_FORBIDDEN`) → `normalizeRefName()` → resolves default scope (`WORKSPACE` on feature branch, `PROJECT` on configured default branch or approved artifact) → `MemoryEngineCrud.insert()` runs NULL-safe upsert on `(project_id, ref_name, source)` inside a single transaction → `replaceChunksTx()` deletes old chunks and writes new chunks with `ref_name`.
2. **Retrieval Flow (`UC-03`):** Caller → `searchRouted()` (propagated across Legacy, Hybrid 3-leg, and CRAG paths) → Pass 1 queries `ref_name = active` (preserving `project_id`, `archived = 0`, and `user_id` isolation). If 0 hits → Pass 2 queries `ref_name IS NULL` explicitly and returns `refFallbackUsed: true`.
3. **Code Index Flow (`UC-04`, `UC-05`):** `snapshot-git-revision.ts` computes deterministic `repo_key` → `upsertRepository()` dedupes on `(project_id, repo_key)` → `snapshot-index-bridge.ts` publishes `repository_ref_index_state` → best-effort call to `runSnapshotRetention(db)`.
4. **Finalize Flow (`UC-06`–`UC-10`):** Any trigger (`ci` | `extension` | `reconcile` | `admin-ui`) → `POST /api/kb/refs/finalize` → AuthN (`401`) → `RefAuthzGuard` (`403`, runs before `dryRun`) → `Idempotency-Key` replay check → `MergeVerificationService` (Tier 1 → Tier 2 → Tier 3) → `computePlan()` (`dryRun: true` returns immediately with 0 writes) → Atomic TX (supersede prior `PROJECT` → promote `WORKSPACE → PROJECT` → archive leftover `WORKSPACE` with `archived_at` → insert immutable `kb_ref_finalize_audit`) → post-commit detach `repository_ref_index_state` pointer → best-effort `runSnapshotRetention(db)`.

---

## 3. Architectural Decisions (ADR) — Resolution of FSD Open Issues (`OI-01`..`OI-07`)

All seven Open Issues raised in FSD v1.1 §10.3 are **decisively closed** below:

| ADR | FSD OI | Decision | Choice & Rationale | Impact / Verification |
|-----|--------|----------|--------------------|-----------------------|
| **ADR-01** | `OI-01` | Canonical `ref_name` format | **Shared `normalizeRefName()` helper strips leading `refs/heads/` and preserves exact case** (`backend/src/shared/git-ref-normalizer.ts`). Example: `refs/heads/SA4E-445` → `SA4E-445`; `refs/heads/feature/Foo` → `feature/Foo`; `refs/tags/v1.0` stays `refs/tags/v1.0`. Reject empty, whitespace, ASCII control chars, `..`, or length > 255 (`400 KB_INVALID_REF_NAME`). Sentinel values `detached` and `workspace` are marked non-promotable via `isSentinelRef()`. | Used consistently by ingest, chunking, retrieval, finalize API, and `repository_ref_index_state` pointer matching. |
| **ADR-02** | `OI-02` | PostgreSQL NULL-safe unique index | **`COALESCE` sentinel partial unique index** on ALL PostgreSQL versions (PG 12/13/14/15/16+): `CREATE UNIQUE INDEX IF NOT EXISTS uq_ke_proj_ref_source ON knowledge_entries (COALESCE(project_id, ''), COALESCE(ref_name, ''), source) WHERE source IS NOT NULL`. Chosen over PG ≥ 15 `NULLS NOT DISTINCT` to avoid engine-version branching and runtime DDL failures on older PG servers. Empty strings for `project_id`/`ref_name` are coerced to `null` at normalization time so `''` and `NULL` never collide. Upsert SQL also uses `IS NOT DISTINCT FROM` (PG) / `IS` (SQLite) inside `transactionAsync()`. | Zero PG version checks needed; deterministic parity with SQLite. |
| **ADR-03** | `OI-03` | `archived_at` column on `knowledge_entries` | **Approved.** Add `archived_at TEXT DEFAULT NULL` (SQLite) and `archived_at TIMESTAMPTZ DEFAULT NULL` (PG) to `knowledge_entries` via boot-time idempotent ensure. Set exclusively when finalize archives leftover `WORKSPACE` rows (or supersedes `PROJECT` rows). Grace-period cleanup filters on `archived_at < cutoff`, never on `updated_at`. | Eliminates accidental hard-deletes caused by unrelated metadata edits. |
| **ADR-04** | `OI-04` | `runSnapshotRetention()` wiring contract | **Do NOT modify `backend/src/engine/db/snapshot-retention.ts`.** Contract: (1) On finalize (`dryRun: false`), **after** KB TX commit, delete the finalized ref's pointer from `repository_ref_index_state` matching both `refName` and `refs/heads/${refName}`, **then** invoke `runSnapshotRetention(db, { keepReady: 2, staleBuildingHours: 24 })` inside a best-effort `try/catch` (logs warning on failure, never rolls back finalize). (2) On `snapshot-index-bridge.ts`, invoke `runSnapshotRetention(db)` inside `try/catch` right after `publishRefIndexState()`. (3) For SQLite `makeTempDb()` tests, add test-only fixture `backend/src/__tests__/helpers/v6-snapshot-fixture.ts` creating the V6 FK tables referenced by `deleteSnapshotTree()` so retention tests run end-to-end without altering `snapshot-retention.ts` or production `SCHEMA_V1`. | `snapshot-retention.ts` stays byte-identical to commit `8ddf70d2`. |
| **ADR-05** | `OI-05` | `repo_key` fallback when `remote.origin.url` is absent | **Deterministic SHA-256 hash:** If `originUrl` is present → `'url:' + sha256(normalizeRemoteUrl(originUrl))` (lowercases host, strips `.git` and trailing `/`, normalizes SSH `git@host:org/repo` ↔ HTTPS `https://host/org/repo`). If `originUrl` is absent → fallback `'local:' + sha256(projectId + ':' + displayName)`. Never derives from absolute filesystem path alone so worktrees reuse the same canonical `repository_id`. | Backed by unique index `uq_repository_project_repo_key ON repository(project_id, repo_key)`. |
| **ADR-06** | `OI-06` | `kb_ref_finalize_audit` immutability & `idempotency_key` | **Append-only table + partial unique index:** Add `idempotency_key TEXT` and `payload_hash TEXT` columns. Create partial unique index `uq_krfa_idempotency_key ON kb_ref_finalize_audit(idempotency_key) WHERE idempotency_key IS NOT NULL` (PG + SQLite). Expose zero `UPDATE`/`DELETE` endpoints or repository methods. On PG, install `BEFORE UPDATE OR DELETE` trigger raising an exception (`kb_ref_finalize_audit is append-only`). Replaying an existing `Idempotency-Key` with a different `payload_hash` returns `409 KB_IDEMPOTENCY_KEY_CONFLICT`. | Guarantees strict audit immutability and safe client retries. |
| **ADR-07** | `OI-07` | `/reconcile` empty-refs guard & batch cap | **Enforce `422 KB_RECONCILE_EMPTY_REFS` and `MAX_RECONCILE_BATCH = 50`.** If `activeRefs.length === 0` and `allowEmptyActiveRefs !== true`, reject with `422`. Setting `allowEmptyActiveRefs: true` requires Admin permission (`KB_MANAGE` or `RBAC_MANAGE`), otherwise `403`. Process at most 50 candidate refs per request; return `{ truncated: true, remainingCount }` when more candidates remain. | Prevents accidental mass-archiving from buggy/empty client payloads and bounds HTTP latency. |

---

## 4. Database / Schema Design

### 4.1 Preserved Uncommitted Inherited DDL

The following existing uncommitted working-tree changes **MUST be preserved** (never reverted):
- `backend/src/modules/memory/schema/tables.ts` — `ref_name TEXT` on `knowledge_entries`.
- `backend/src/modules/memory/schema/indexes.ts` — `idx_ke_project_ref ON knowledge_entries(project_id, ref_name)`.
- `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` — `ref_name TEXT` on `POSTGRES_CHUNK_SCHEMA_STATEMENTS`.

### 4.2 DDL Additions — SQLite & PostgreSQL

#### `knowledge_entries` (extended)
```sql
-- SQLite (schema/tables.ts + boot ensure duplicate-column guard)
ALTER TABLE knowledge_entries ADD COLUMN ref_name TEXT;
ALTER TABLE knowledge_entries ADD COLUMN archived_at TEXT DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name);

-- PostgreSQL (boot ensure in pg-schema-ensure.ts / ref-isolation-schema-ensure.ts)
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS ref_name TEXT;
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ke_proj_ref_source
  ON knowledge_entries (COALESCE(project_id, ''), COALESCE(ref_name, ''), source)
  WHERE source IS NOT NULL;
```
> **Migration Note (PG):** Before creating `uq_ke_proj_ref_source` on an existing DB, boot ensure checks for legacy duplicates (same `(COALESCE(project_id,''), COALESCE(ref_name,''), source)`) and logs a non-fatal warning rather than crashing server startup. Existing `idx_ke_source_project_unique` is dropped only after `uq_ke_proj_ref_source` succeeds.

#### `knowledge_chunk` (Migration 010 parity)
```sql
-- Add ref_name TEXT to SQLITE_CHUNK_SCHEMA_STATEMENTS (already in POSTGRES_CHUNK_SCHEMA_STATEMENTS)
-- Add index to BOTH engines in 010-add-knowledge-chunk-ddl.ts + boot ensure:
CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name);

-- Boot-time column ensures for pre-existing tables:
-- PG:     ALTER TABLE knowledge_chunk ADD COLUMN IF NOT EXISTS ref_name TEXT;
-- SQLite: addColumnIfMissingSqlite(db, 'knowledge_chunk', 'ref_name TEXT');
```

#### `repository` (canonical dedupe — `ADR-05`)
```sql
-- PG:
ALTER TABLE repository ADD COLUMN IF NOT EXISTS repo_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_repository_project_repo_key
  ON repository(project_id, repo_key) WHERE repo_key IS NOT NULL;

-- SQLite:
-- addColumnIfMissingSqlite(db, 'repository', 'repo_key TEXT');
CREATE UNIQUE INDEX IF NOT EXISTS uq_repository_project_repo_key
  ON repository(project_id, repo_key) WHERE repo_key IS NOT NULL;
```
**Idempotent Dedupe Migration:**
1. Backfill `repo_key` for every row where `repo_key IS NULL` using `computeRepoKey(project_id, display_name, origin_url)`.
2. For any `(project_id, repo_key)` with `COUNT(*) > 1`, elect canonical `id` (most recent snapshot / earliest `created_at` tie-breaker).
3. Repoint `code_index_snapshot.repository_id`, `git_commit.repository_id`, `git_ref.repository_id`, and `repository_ref_index_state.repository_id` to canonical `id`.
4. Delete redundant duplicate `repository` rows (safe to re-run — second pass is a no-op).

#### `kb_ref_finalize_audit` (new — append-only, `ADR-06`)
```sql
-- PostgreSQL
CREATE TABLE IF NOT EXISTS kb_ref_finalize_audit (
  id SERIAL PRIMARY KEY,
  project_id TEXT NOT NULL,
  ref_name TEXT NOT NULL,
  merged_into TEXT NOT NULL,
  actor TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  verification_source TEXT NOT NULL CHECK (verification_source IN ('git-remote', 'client-git', 'manual-override')),
  merge_status TEXT NOT NULL CHECK (merge_status IN ('merged', 'unverified')),
  merge_commit_sha TEXT,
  merged_at TIMESTAMPTZ,
  pr_url TEXT,
  checked_by TEXT,
  override BOOLEAN NOT NULL DEFAULT FALSE,
  promote_count INTEGER NOT NULL DEFAULT 0,
  supersede_count INTEGER NOT NULL DEFAULT 0,
  archive_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT,
  payload_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_krfa_project_ref
  ON kb_ref_finalize_audit(project_id, ref_name, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_krfa_idempotency_key
  ON kb_ref_finalize_audit(idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Append-only guard trigger (PostgreSQL)
CREATE OR REPLACE FUNCTION deny_krfa_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'kb_ref_finalize_audit is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_krfa_immutable ON kb_ref_finalize_audit;
CREATE TRIGGER trg_krfa_immutable
  BEFORE UPDATE OR DELETE ON kb_ref_finalize_audit
  FOR EACH ROW EXECUTE FUNCTION deny_krfa_mutation();
```
SQLite parity uses `INTEGER PRIMARY KEY AUTOINCREMENT`, `override INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL DEFAULT (datetime('now'))`, and the exact same two indexes (`idx_krfa_project_ref`, `uq_krfa_idempotency_key`).

### 4.3 Boot-Time Idempotent Schema Ensure

Create `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts` exposing `ensureRefIsolationSchema(db: DatabaseAdapter)`:
- Wired into `applyIdempotentEnsures()` (`backend/src/engine/db/migration-bootstrap-ensures.ts`) for **SQLite** (runs before versioned-migration early return).
- Wired into `ensurePostgresIndexSchema()` (`backend/src/database/migration/pg-schema-ensure.ts`) for **PostgreSQL**.
- Calls `buildChunkSchemaStatements(engine)` from `010-add-knowledge-chunk-ddl.ts` idempotently so fresh DBs do not depend on CLI-only migration 010.

### 4.4 Key Query Patterns & Indexing

| Operation | Query Predicate | Supporting Index |
|-----------|-----------------|------------------|
| Active-ref search (Pass 1) | `WHERE project_id = ? AND archived = 0 AND ref_name = ?` (+ `user_id` scope) | `idx_ke_project_ref` / `idx_kc_project_ref` |
| NULL fallback search (Pass 2) | `WHERE project_id = ? AND archived = 0 AND ref_name IS NULL` (+ `user_id` scope) | `idx_ke_project_ref` / `idx_kc_project_ref` |
| NULL-safe upsert (SQLite) | `SELECT id FROM knowledge_entries WHERE source = ? AND project_id IS ? AND ref_name IS ?` | `idx_ke_source` + `idx_ke_project_ref` |
| NULL-safe upsert (PG) | `SELECT id FROM knowledge_entries WHERE source = $1 AND project_id IS NOT DISTINCT FROM $2 AND ref_name IS NOT DISTINCT FROM $3 FOR UPDATE` | `uq_ke_proj_ref_source` |
| Active refs listing | `WHERE project_id = ? AND ref_name IS NOT NULL GROUP BY ref_name` | `idx_ke_project_ref` |
| Grace-period cleanup | `DELETE FROM knowledge_entries WHERE scope = 'WORKSPACE' AND archived = 1 AND ref_name IS NOT NULL AND archived_at < ?` | `idx_ke_archived` + `idx_ke_project_ref` |

---

## 5. API Design

### 5.1 `POST /api/kb/refs/finalize`

Single idempotent endpoint invoked by all 4 triggers (`ci`, `extension`, `reconcile`, `admin-ui`).

- **Headers:** `Authorization: Bearer <jwt|service-token>` (required), `Content-Type: application/json`, `Idempotency-Key: <string ≤128>` (recommended for `dryRun: false`).
- **Request Body:**
```json
{
  "projectId": "sa4e",
  "refName": "SA4E-445",
  "mergedInto": "main",
  "commitSha": "8ddf70d2f1a9c0e3",
  "dryRun": false,
  "override": false,
  "triggerSource": "extension",
  "evidence": {
    "mergeCheck": "ancestor",
    "mergeCommitSha": "8ddf70d2f1a9c0e3",
    "checkedAt": "2026-12-27T10:15:00Z"
  }
}
```
- **Validation Rules:** `refName` normalized via `normalizeRefName()`; reject sentinel refs (`detached`, `workspace`) or `refName === mergedInto` or default branch target with `422 KB_INVALID_FINALIZE_TARGET`; `commitSha` matches `/^[0-9a-f]{7,40}$/i`; `evidence.checkedAt` valid ISO-8601 UTC.
- **Success Response (`200 OK`):**
```json
{
  "dryRun": false,
  "idempotentReplay": false,
  "projectId": "sa4e",
  "refName": "SA4E-445",
  "mergedInto": "main",
  "mergeStatus": "merged",
  "verificationSource": "client-git",
  "override": false,
  "promoteCount": 14,
  "supersedeCount": 3,
  "archiveCount": 9,
  "evidence": {
    "mergeCommitSha": "8ddf70d2f1a9c0e3",
    "mergedAt": null,
    "prUrl": null,
    "checkedBy": "user-42"
  },
  "auditId": 108,
  "snapshotRetention": { "status": "ok", "deletedSnapshots": 2 }
}
```
- **Status Codes:** `200`, `400 KB_INVALID_PAYLOAD` / `KB_INVALID_REF_NAME`, `401 KB_FINALIZE_UNAUTHORIZED`, `403 KB_FINALIZE_FORBIDDEN`, `404 KB_PROJECT_NOT_FOUND`, `409 KB_MERGE_NOT_VERIFIED` / `KB_IDEMPOTENCY_KEY_CONFLICT`, `422 KB_INVALID_FINALIZE_TARGET`, `500 KB_FINALIZE_INTERNAL_ERROR`.

### 5.2 `GET /api/kb/refs/active`

Query params: `projectId` (required), `includeArchived?: boolean` (default `false`), `limit?: number` (default `100`, max `500`). Excludes `ref_name IS NULL`.
- **Response (`200 OK`):** `{ projectId, refs: [{ refName, workspaceEntryCount, archivedCount, owner, lastUpdatedAt, activeSnapshotId }], total }`.
- **Status Codes:** `200`, `400`, `401`, `403`, `404`, `500`.

### 5.3 `POST /api/kb/refs/reconcile`

Request body: `{ projectId, activeRefs: string[], mergedInto?, dryRun?, allowEmptyActiveRefs? }`.
- **Guard (`ADR-07`):** Empty `activeRefs` without `allowEmptyActiveRefs: true` returns `422 KB_RECONCILE_EMPTY_REFS`. `allowEmptyActiveRefs: true` without admin permission returns `403`. Processes max **50** candidate refs/request.
- **Response (`200 OK`):** `{ projectId, dryRun, evaluatedRefs, truncated, remainingCount, results: [...], skipped: [...] }`.
- **Status Codes:** `200`, `400`, `401`, `403`, `404`, `409`, `422`, `500`.

### 5.4 Pass-Through Parameters on Existing Tools

| Tool | File | New Optional Param | Behavioral Change |
|------|------|--------------------|-------------------|
| `mem_ingest` | `definitions/search.ts`, `dispatchers/crud-ingest.ts` | `ref_name?: string` | Update `scope` enum/desc to include `WORKSPACE`; reject `scope === 'SHARED'` (`400 KB_DIRECT_SHARED_INGEST_FORBIDDEN`). |
| `mem_ingest_file` | `definitions/search.ts`, `dispatchers/crud-ingest-file.ts` | `ref_name?: string` | Same scope rule + thread `ref_name` to entry & chunks. |
| `kb_batch_index` | batch ingest dispatcher | `ref_name?: string` | Same scope rule + per-item structured error on `SHARED`. |
| `mem_search` | `definitions/search.ts`, `dispatchers/search.ts` | `ref_name?: string` | Propagate across Legacy, Hybrid, CRAG; return `refFallbackUsed`. |
| `mem_generate` | `dispatchers/generate.ts` | `ref_name?: string` | Uses branch-isolated retrieval stack; propagates `refFallbackUsed`. |

---

### 5.5 Admin Portal Integration Addendum (from `UI-SPEC.md`)

- **Canonical Route Prefix:** All callers — CI, Extension, Reconciliation, and Admin Portal (`backend/src/viewer/admin/`, plain JS + `React.createElement` following `migrations-page.js` / `migrations-dialogs.js`, **not** `extension/svelte/`) — use **`{basePath}/api/kb/refs/*`** directly. No duplicate `/api/admin/kb/refs/*` proxy route is created.
- **Additive Optional Fields for Admin UI:**
  - `GET /api/kb/refs/active` items include optional `projectEntryCount?: number` and `mergeVerificationStatus?: 'merged' | 'unverified' | 'unknown'` so the Active Refs table renders the `PROJECT` column and status badge without N+1 requests.
  - `POST /api/kb/refs/finalize` (`dryRun: true`) includes optional `obsoleteSnapshotCount?: number` (count of unreferenced snapshots belonging to the ref computed read-only via `selectPrunableSnapshotIds()`) to show the `N` snapshots queued for cleanup inside the Confirm Dialog.

---

## 6. Class / Module Design (≤ 200 lines/file, ≤ 20 lines/function)

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

![Class Diagram](diagrams/class-diagram.png)
*[Edit in draw.io](diagrams/class-diagram.drawio)*

### 6.1 Module Responsibilities & File-Size Budget

| Module Path | Status | Est. LOC | Single Responsibility |
|-------------|--------|----------|-----------------------|
| `backend/src/shared/git-ref-normalizer.ts` | NEW | ~90 | `normalizeRefName()`, `validateRefName()`, `isSentinelRef()`, `computeRepoKey()` |
| `backend/src/modules/memory/refs/ref-models.ts` | NEW | ~95 | DTOs (`FinalizeRequest`, `FinalizeResult`, `ActiveRefItem`, `MergeVerificationResult`, `ReconcileRequest`, `ReconcileResult`), error codes |
| `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts` | NEW | ~150 | Boot-time idempotent PG + SQLite ensure (`ref_name`, `archived_at`, `idx_ke_project_ref`, `idx_kc_project_ref`, `uq_ke_proj_ref_source`, `repository.repo_key`, `kb_ref_finalize_audit`) |
| `backend/src/modules/memory/refs/ref-authz-guard.ts` | NEW | ~110 | `RefAuthzGuard`: owner vs admin (`KB_MANAGE`/`RBAC_MANAGE`) + CI service token; runs BEFORE `dryRun` |
| `backend/src/modules/memory/refs/ref-merge-verifier.ts` | NEW | ~150 | `MergeVerificationService`: Tier 1 Git Remote API (5s timeout) → Tier 2 `client-git` ancestor → Tier 3 `manual-override` |
| `backend/src/modules/memory/refs/ref-finalize-repo.ts` | NEW | ~170 | `RefFinalizeRepository`: `computePlan()`, `supersedeProjectRows()`, `promoteWorkspaceRows()`, `archiveRemaining()` (always `ref_name IS NOT NULL`), `insertAudit()`, `findByIdempotencyKey()`, `detachRefIndexPointer()` |
| `backend/src/modules/memory/refs/ref-finalize-service.ts` | NEW | ~180 | `RefFinalizeService`: single idempotent orchestrator + `dryRun` + best-effort `runSnapshotRetention()` hook + `listActive()` |
| `backend/src/modules/memory/refs/ref-reconcile-service.ts` | NEW | ~140 | `RefReconcileService`: empty `activeRefs[]` guard (`422`), admin override, cap 50 refs/request, delegates to `RefFinalizeService` |
| `backend/src/modules/memory/refs/ref-grace-cleanup.ts` | NEW | ~110 | `RefGraceCleanupService`: scheduled hard-delete of archived `WORKSPACE` rows older than configurable grace period (default 7 days); never deletes `ref_name IS NULL` |
| `backend/src/server/routes/kb-refs-routes.ts` | NEW | ~160 | Hono route handlers for `POST /api/kb/refs/finalize`, `GET /api/kb/refs/active`, `POST /api/kb/refs/reconcile` |
| `backend/src/modules/memory/engine/crud.ts` | MOD | ≤ 198 | NULL-safe upsert on `(project_id, ref_name, source)` inside `transactionAsync()` |
| `backend/src/modules/memory/chunking/chunk-persistence.ts` | MOD | ~85 | Add `ref_name` to `CHUNK_COLUMNS` and `buildChunkParams()` |
| `backend/src/modules/memory/definitions/search.ts` | MOD | ~95 | Expose `ref_name?` on `mem_search`, `mem_ingest`, `mem_ingest_file`; include `WORKSPACE` in `scope` description |
| `backend/src/modules/memory/dispatchers/search.ts` | MOD | ~150 | Thread `ref_name` through Legacy, Hybrid, CRAG; expose `refFallbackUsed` |
| `backend/src/modules/memory/schema/tables.ts` | MOD | ~160 | Preserve `ref_name TEXT`; add `archived_at TEXT DEFAULT NULL` |
| `backend/src/modules/memory/schema/indexes.ts` | MOD | ~60 | Preserve `idx_ke_project_ref` |
| `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` | MOD | ~145 | Preserve PG `ref_name TEXT`; add SQLite `ref_name TEXT`; add `idx_kc_project_ref` to BOTH engines |
| `backend/src/engine/db/migration-bootstrap-ensures.ts` | MOD | ~85 | Call `ensureRefIsolationSchema(db)` inside `applyIdempotentEnsures()` |
| `backend/src/database/migration/pg-schema-ensure.ts` | MOD | ~170 | Call `ensureRefIsolationSchema(adapter)` inside `ensurePostgresIndexSchema()` |
| `backend/src/engine/pipeline/snapshot-git-revision.ts` | MOD | ~185 | Compute `repo_key` via `computeRepoKey()`; update `upsertRepository()` to dedupe on `(project_id, repo_key)` |
| `backend/src/engine/pipeline/snapshot-index-bridge.ts` | MOD | ~175 | Wire best-effort `runSnapshotRetention(db)` after `publishRefIndexState()` |
| `extension/src/proxy/git-ref-resolver.ts` | NEW | ~100 | `resolveActiveRef()` (`git symbolic-ref HEAD`, `2 s` timeout, `shell: false`), `checkAncestorEvidence()` |
| `extension/src/proxy/ToolProxy.ts` | MOD | ~105 | Inject optional `ref_name` via `injectRefIfSupported()` on ingest/search/generate tool calls |

> **Hard Constraint Check:** `backend/src/engine/db/snapshot-retention.ts` is **NOT** in the modify list (commit `8ddf70d2` — READ-ONLY). `extension/package.json` is **NOT** in the modify list (stays `"1.56.0"`).

### 6.2 Design Patterns Used

- **Repository Pattern:** `RefFinalizeRepository` isolates all SQLite/PostgreSQL dialect SQL from service orchestration.
- **Guard Clause Pattern:** `RefAuthzGuard` fails closed (`401`/`403`) before merge verification, `dryRun` counting, or DB writes.
- **Strategy / Chain of Responsibility:** `MergeVerificationService` evaluates Tier 1 (`git-remote`) → Tier 2 (`client-git`) → Tier 3 (`manual-override`).
- **Best-Effort Side-Effect Pattern:** `runSnapshotRetention()` runs after transaction commit inside `try/catch` so cleanup failures never fail or roll back finalize/publish.

---

## 7. Error Handling & Edge Cases

| Code | HTTP | Condition | System Behavior |
|------|------|-----------|-----------------|
| `KB_DIRECT_SHARED_INGEST_FORBIDDEN` | `400` | Caller requests `scope = 'SHARED'` on ingest | Rejected before DB write; zero rows created. |
| `KB_INVALID_REF_NAME` | `400` | Empty, whitespace, control chars, `..`, or > 255 chars | Rejected by `validateRefName()`. |
| `KB_INVALID_PAYLOAD` | `400` | Missing required fields or malformed `commitSha` / ISO timestamp | Rejected by route schema validator. |
| `KB_FINALIZE_UNAUTHORIZED` | `401` | Missing/invalid bearer token | Rejected before authz or `dryRun`. |
| `KB_FINALIZE_FORBIDDEN` | `403` | Not branch owner and no `KB_MANAGE`/`RBAC_MANAGE` (incl. `dryRun: true`) | Logged with actor + `ref_name` + reason; zero writes. |
| `KB_PROJECT_NOT_FOUND` | `404` | Unknown `projectId` | Zero side effects. |
| `KB_MERGE_NOT_VERIFIED` | `409` | `dryRun: false`, `mergeStatus = 'unverified'`, `override !== true` | Client must display Unverified confirm flow. |
| `KB_IDEMPOTENCY_KEY_CONFLICT` | `409` | Reused `Idempotency-Key` with different `payload_hash` | Prevents accidental cross-branch replay. |
| `KB_INVALID_FINALIZE_TARGET` | `422` | `refName === mergedInto`, sentinel ref (`detached`/`workspace`), or default branch | Rejected before mutation. |
| `KB_RECONCILE_EMPTY_REFS` | `422` | Empty `activeRefs: []` without admin `allowEmptyActiveRefs: true` | Protects against mass-archiving. |
| `KB_FINALIZE_INTERNAL_ERROR` | `500` | Unexpected DB failure mid-transaction | Full rollback; safe to retry idempotently. |
| Retention failure post-commit | `200` | `runSnapshotRetention()` throws | Warning logged; response returns `snapshotRetention: { status: 'warning' }`. |

**Additional Edge Cases:**
- **Legacy `project_id IS NULL` rows:** Handled via `IS` (SQLite) and `IS NOT DISTINCT FROM` (PG) in upsert lookup.
- **Personal notes (`ref_name IS NULL`):** Excluded from `GET /api/kb/refs/active`, finalize `UPDATE`s, and grace-period cleanup `DELETE`s.
- **Concurrent finalize calls:** Serialized in DB transaction + `uq_krfa_idempotency_key`; second call returns `200 OK` with `0/0/0` counts.
- **Detached HEAD / missing `git` CLI in Extension:** `git-ref-resolver.ts` times out at 2 s and returns `undefined`; `ToolProxy` omits `ref_name` cleanly.

---

## 8. Security Design

| Control | Implementation |
|---------|----------------|
| **Authentication** | Bearer JWT (human session) or scoped CI service token on all `/api/kb/refs/*` routes (`401` on missing/invalid). |
| **Authorization (RBAC + Ownership)** | `RefAuthzGuard` enforces Branch Owner (derived from `WORKSPACE` rows' `owner`/`user_id`) vs Admin (`KB_MANAGE` / `RBAC_MANAGE`). Orphaned branches require Admin. Identical enforcement for `dryRun: true` and `dryRun: false`. |
| **CI Service Token** | Scoped token carrying `KB_MANAGE` sets `trigger_source = 'ci'` and records principal (e.g., `ci:github-actions`) in `kb_ref_finalize_audit.actor`. |
| **Immutable Audit Log** | Append-only `kb_ref_finalize_audit` (`BEFORE UPDATE OR DELETE` trigger on PG, no mutation endpoints/methods anywhere) + partial unique index on `idempotency_key`. |
| **SQL Injection Safety** | 100% parameterized queries (`?` / `$1`). Dynamic identifiers never interpolated from user input. |
| **Git Command Safety** | Extension & backend git calls use `execFile`/`spawn` with `shell: false`, strict argument arrays, and hard timeouts (`2 s` ext / `5 s` remote API). |
| **Secret / PII Protection** | Direct `SHARED` ingest is blocked; `PROJECT → SHARED` requires human-in-the-loop promotion + existing secret/PII masking (`maskSearchResults()` and `CHUNK_COLUMNS` `masked = 1`). |
| **Cross-User Isolation** | `NULL` fallback in Pass 2 preserves existing `user_id` scoping so private notes never leak across users. |
| **Mass-Archive & UX Guardrails** | `422 KB_RECONCILE_EMPTY_REFS` default guard on `/reconcile`; mandatory Admin Confirm Dialog (auto `dryRun`, required checkbox, exact case-sensitive typed `ref_name` when Unverified). |

---

## 9. Deployment, Runtime Profile & Screen Inventory

### 9.1 Environment Configuration (No Hardcoded Values)

| Variable | Default | Purpose |
|----------|---------|---------|
| `KB_DEFAULT_BRANCHES` | `main,master` | Comma-separated default/release branches eligible for `PROJECT` scope |
| `KB_REF_GRACE_PERIOD_DAYS` | `7` | Days before archived `WORKSPACE` rows (`ref_name IS NOT NULL`) are eligible for hard-delete |
| `KB_GIT_REMOTE_TIMEOUT_MS` | `5000` | Tier-1 Git Remote API verification timeout |
| `KB_RECONCILE_MAX_BATCH` | `50` | Max candidate refs processed per `POST /api/kb/refs/reconcile` call |

### 9.2 Runtime Profile (for UG Evidence)

- **Backend Start Command:** Resolved from `backend/package.json` (`npm run dev` / `npx tsx src/index.ts`), default port `9186` (or `CODE_INTEL_PORT`).
- **Health Endpoint:** `GET /health` (reuse existing running instance if healthy; check `ref_name` endpoints respond before restarting).
- **Feature Verification Points:**
  1. `GET /api/kb/refs/active?projectId=<id>` returns `200` with `refs[]` array.
  2. `POST /api/kb/refs/finalize` with `{ dryRun: true }` returns `200` with `promoteCount`, `supersedeCount`, `archiveCount`, `auditId: null`.
  3. Admin Portal page under `backend/src/viewer/admin/` displays Active Refs table and Mandatory Confirm Dialog.

### 9.3 Screen Inventory

| Screen / Endpoint | Path / Route | Owner |
|-------------------|--------------|-------|
| Admin Active Refs List ("Promote & Clean") | `backend/src/viewer/admin/` (Active Refs tab) | Admin Portal |
| Mandatory Finalize Confirm Dialog | Modal opened from Active Refs row | Admin Portal |
| Finalize API | `POST {basePath}/api/kb/refs/finalize` | Backend REST |
| Active Refs API | `GET {basePath}/api/kb/refs/active` | Backend REST |
| Reconcile API | `POST {basePath}/api/kb/refs/reconcile` | Backend REST |

---

## 10. E2E & Integration Test Architecture

### 10.1 Framework & Test Kit

- **Framework:** Vitest (TypeScript)
- **Database Harness:** `backend/src/__tests__/sa4e-testkit.ts` `makeTempDb()` (isolated temp SQLite file — **never** touches `sa4e_db`).
- **V6 Retention Fixture (New Test Helper):** `backend/src/__tests__/helpers/v6-snapshot-fixture.ts` provisions the V6 snapshot FK tables (`repository`, `repository_ref_index_state`, `code_index_snapshot`, `embedding_set`, `code_embedding`, `code_chunk_fts`, `code_chunk`, `relationship_evidence`, `symbol_relationship`, `symbol_occurrence_resolution`, `symbol_occurrence`, `dependency_resolution_snapshot`, `code_symbol`, `code_module`) so `runSnapshotRetention()` executes end-to-end without modifying `snapshot-retention.ts`.
- **Boundary Gate (Extension):** `cd extension && npm run test:boundaries` (`src/pi-workflow/__tests__/module-boundaries.gate.test.ts`).

### 10.2 Planned Test Suites

| Test File | Scope | Key Assertions |
|-----------|-------|----------------|
| `backend/src/shared/__tests__/git-ref-normalizer.test.ts` | Unit | `refs/heads/` stripping, exact case, invalid chars, sentinel refs, `computeRepoKey()` URL vs local fallback |
| `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` | Integration (`makeTempDb()`) | Branch ingest (`WORKSPACE` default, deny `SHARED`), NULL-safe upsert (non-NULL & NULL refs), Pass 1 / Pass 2 `refFallbackUsed`, `user_id` isolation |
| `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` | Integration (`makeTempDb()` + V6 fixture) | Authz matrix (401/403 incl. `dryRun`), 3-tier verification, `dryRun: true` zero writes, idempotent double-call (`0/0/0`), `Idempotency-Key` replay & `409` conflict, `ref_name IS NULL` untouched, grace-period cleanup, retention pointer protection |
| `backend/src/modules/memory/refs/__tests__/ref-reconcile.it.test.ts` | Integration | `422 KB_RECONCILE_EMPTY_REFS`, admin `allowEmptyActiveRefs`, batch cap 50 |
| `extension/src/proxy/__tests__/git-ref-resolver.test.ts` | Unit | Branch resolution, detached HEAD omission, 2 s timeout, `test:boundaries` pass |

---

## 11. Implementation Checklist (Files to Create / Modify)

> **CRITICAL REMINDERS FOR DEV AGENT:**
> - **DO NOT modify `backend/src/engine/db/snapshot-retention.ts`** (commit `8ddf70d2` — wire only).
> - **DO NOT bump `extension/package.json`** (version MUST remain `"1.56.0"`).
> - **DO NOT revert** uncommitted DDL in `tables.ts`, `indexes.ts`, `010-add-knowledge-chunk-ddl.ts`.
> - Stay on branch **`SA4E-445`**. Keep every new/modified `.ts` file **≤ 200 lines**.

### 11.1 Backend — Files to Create

- [ ] `backend/src/shared/git-ref-normalizer.ts` (~90 LOC) — `ADR-01`, `ADR-05`
- [ ] `backend/src/modules/memory/refs/ref-models.ts` (~95 LOC)
- [ ] `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts` (~150 LOC) — `ADR-02`, `ADR-03`, `ADR-06`
- [ ] `backend/src/modules/memory/refs/ref-authz-guard.ts` (~110 LOC)
- [ ] `backend/src/modules/memory/refs/ref-merge-verifier.ts` (~150 LOC)
- [ ] `backend/src/modules/memory/refs/ref-finalize-repo.ts` (~170 LOC) — `ADR-04`, `ADR-06`
- [ ] `backend/src/modules/memory/refs/ref-finalize-service.ts` (~180 LOC) — `ADR-04`
- [ ] `backend/src/modules/memory/refs/ref-reconcile-service.ts` (~140 LOC) — `ADR-07`
- [ ] `backend/src/modules/memory/refs/ref-grace-cleanup.ts` (~110 LOC) — `ADR-03`
- [ ] `backend/src/server/routes/kb-refs-routes.ts` (~160 LOC)

### 11.2 Backend — Files to Modify

- [ ] `backend/src/modules/memory/schema/tables.ts` (≤ 160 LOC) — preserve `ref_name TEXT`, add `archived_at TEXT DEFAULT NULL`
- [ ] `backend/src/modules/memory/schema/indexes.ts` (≤ 60 LOC) — preserve `idx_ke_project_ref`
- [ ] `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` (≤ 145 LOC) — preserve PG `ref_name TEXT`, add SQLite `ref_name TEXT`, add `idx_kc_project_ref` to both engines
- [ ] `backend/src/modules/memory/engine/crud.ts` (≤ 198 LOC) — NULL-safe upsert on `(project_id, ref_name, source)`
- [ ] `backend/src/modules/memory/chunking/chunk-persistence.ts` (≤ 85 LOC) — add `ref_name` to `CHUNK_COLUMNS` and `buildChunkParams()`
- [ ] `backend/src/modules/memory/definitions/search.ts` (≤ 95 LOC) — add `ref_name?`, update `scope` description with `WORKSPACE`
- [ ] `backend/src/modules/memory/dispatchers/search.ts` (≤ 150 LOC) — propagate `ref_name` across Legacy / Hybrid / CRAG + `refFallbackUsed`
- [ ] `backend/src/modules/memory/dispatchers/crud-ingest.ts`, `crud-ingest-file.ts`, `generate.ts` (each ≤ 200 LOC) — default `WORKSPACE`, deny `SHARED`, thread `ref_name`
- [ ] `backend/src/engine/db/migration-bootstrap-ensures.ts` (≤ 85 LOC) — call `ensureRefIsolationSchema(db)`
- [ ] `backend/src/database/migration/pg-schema-ensure.ts` (≤ 170 LOC) — call `ensureRefIsolationSchema(adapter)`
- [ ] `backend/src/engine/pipeline/snapshot-git-revision.ts` (≤ 185 LOC) — `repo_key` dedupe in `upsertRepository()`
- [ ] `backend/src/engine/pipeline/snapshot-index-bridge.ts` (≤ 175 LOC) — wire best-effort `runSnapshotRetention(db)`
- [ ] `backend/src/server/HttpRouteRegistrar-routes.ts` — mount `kb-refs-routes.ts`

### 11.3 Extension — Thin Pass-Through (Keep `extension/package.json` = `"1.56.0"`)

- [ ] `extension/src/proxy/git-ref-resolver.ts` (~100 LOC) [NEW]
- [ ] `extension/src/proxy/ToolProxy.ts` (≤ 105 LOC) [MOD]
- [ ] Verify `cd extension && npm run test:boundaries` passes and `extension/package.json` version is still `"1.56.0"`.

### 11.4 Tests (`makeTempDb()` SQLite)

- [ ] `backend/src/__tests__/helpers/v6-snapshot-fixture.ts` (~140 LOC) [NEW]
- [ ] `backend/src/shared/__tests__/git-ref-normalizer.test.ts` (~110 LOC) [NEW]
- [ ] `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` (~190 LOC) [NEW]
- [ ] `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` (~195 LOC) [NEW]
- [ ] `backend/src/modules/memory/refs/__tests__/ref-reconcile.it.test.ts` (~130 LOC) [NEW]
- [ ] `extension/src/proxy/__tests__/git-ref-resolver.test.ts` (~100 LOC) [NEW]

### 11.5 Read-Only / Do Not Touch

- [ ] **DO NOT MODIFY** `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`)
- [ ] **DO NOT BUMP** `extension/package.json` (must stay `"1.56.0"`)
- [ ] **DO NOT RUN** destructive operations on production DB `sa4e_db`

---

## 12. Appendix: Diagram Index

| # | Diagram | PNG (Rendered) | Draw.io Source (Editable) |
|---|---------|----------------|---------------------------|
| 1 | System Architecture — Branch / Worktree RAG Isolation | [architecture.png](diagrams/architecture.png) | [architecture.drawio](diagrams/architecture.drawio) |
| 2 | Component Diagram — Module Layout (≤ 200 lines/file) | [component.png](diagrams/component.png) | [component.drawio](diagrams/component.drawio) |
| 3 | Class & Interface Diagram — Core Services & DTOs | [class-diagram.png](diagrams/class-diagram.png) | [class-diagram.drawio](diagrams/class-diagram.drawio) |
