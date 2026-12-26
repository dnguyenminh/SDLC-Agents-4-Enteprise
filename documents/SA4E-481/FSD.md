# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG indexing by git branch / worktree (ref_name)

---

## 1. Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (ref_name) |
| Parent Epic | SA4E-459 (Done) |
| Author | BA Agent |
| Version | 1.1 |
| Date | 2026-12-27 |
| Status | Enriched (Phase 2c — TA technical review complete; ready for SA Phase 3 TDD) |
| Working Branch | `SA4E-445` (continue on existing branch; do not create a new branch) |
| Extension Version Constraint | `extension/package.json` stays `1.56.0` |
| Related BRD | `BRD-v1-SA4E-481.docx` |

### Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | BA Agent | Initial FSD draft derived from BRD v1.0, binding comments #12454/#12455, inherited schema/commits, and memory module inspection |
| 1.1 | 2026-12-27 | TA Agent | Phase 2c technical review & enrichment: verified codebase DDL/CRUD/search/retention, added UC edge cases, complete DEV-ready API contracts (200/400/401/403/404/409/422/500 + Idempotency-Key), 5 pseudocode specs, quantified NFRs, and Open Issues for SA TDD |

### 1.1 Purpose

This Functional Specification Document (FSD) translates the approved business requirements for **SA4E-481** into exact functional specifications — use cases, business rules, logical and physical data specifications (SQLite and PostgreSQL), API contracts, UI behavior for the Admin manual fallback screen and mandatory confirm dialog, error handling, non-functional requirements, and traceability.

It serves as the authoritative specification for:
- **SA Agent** (Phase 3 TDD — physical DDL/migrations, transaction design, API JSON schemas, test plan alignment)
- **DEV Agent** (Phase 5 implementation — backend primary scope + thin extension pass-through)
- **QA Agent** (Phase 4/6 test planning and verification — isolation, NULL-safe upsert, retention protection, authz, idempotency)

### 1.2 Definitions & Acronyms

| Term | Definition |
|------|------------|
| `ref_name` | Nullable git branch or worktree discriminator attached to knowledge entries, chunks, and code-index snapshots. `NULL` represents shared, default-branch, or user-scoped personal content. |
| `WORKSPACE` | Branch-scoped visibility tier for drafts, docs, Temp KB (`tkb-N`), and code index artifacts created on a feature branch. |
| `PROJECT` | Project-wide approved visibility tier for default/release-branch (`main`/`master`) content or promoted/gate-passed artifacts. |
| `SHARED` | Company-wide visibility tier. Direct ingest into `SHARED` is forbidden; reachable only via human-in-the-loop promotion (suggestion queue + Admin Approve + audit + secret/PII check). |
| Finalize | The single idempotent operation (`POST /api/kb/refs/finalize`) that promotes a merged branch's `WORKSPACE` entries to `PROJECT`, supersedes prior `PROJECT` rows for the same source, archives leftover `WORKSPACE` entries, writes an audit record, and queues obsolete code-index snapshots into `runSnapshotRetention()`. |
| Supersede | Marking an earlier `PROJECT` entry for the same source as replaced (`archived = 1`) when a newer entry from a finalized branch is promoted. |
| Canonical `repository_id` | Single repository identity keyed on `(project_id, repo_key)`, reused across branch switches and worktrees instead of `(project_id, display_name)`. |
| `verificationSource` | Audit attribute identifying which tier of merge verification was used: `git-remote`, `client-git`, or `manual-override`. |
| Grace Period | Configurable retention window (default: 7 days) before archived `WORKSPACE` rows of merged/deleted branches are eligible for hard-delete. |
| `dryRun` | Finalize preview mode (`dryRun: true`) that runs full authz and merge verification and returns exact `X / Y / Z` counts with **zero database writes**. |

### 1.3 References

| Document | Location |
|----------|----------|
| Business Requirements Document | `BRD-v1-SA4E-481.docx` |
| Jira Ticket SA4E-481 (comments #12454, #12455) | Jira (source of truth) |
| Parent Epic SA4E-459 | Jira |
| Snapshot Retention Implementation | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2` — wire only) |
| WORKSPACE Scope Transitions | Commit `33c37690` on branch `SA4E-445` |

---

## 2. Scope & Architecture Overview

### 2.1 Scope Allocation

| Layer | Scope Level | Responsibilities | Constraints |
|-------|-------------|------------------|-------------|
| **Backend** (`backend/src/`) | **Primary** | Boot-time idempotent DDL (`IF NOT EXISTS`) for PostgreSQL & SQLite; `ref_name` threading in ingest/chunk/retrieval paths; default `WORKSPACE` scope rule; deny direct `SHARED` ingest; NULL-safe upsert; retrieval filter with explicit `NULL` fallback; canonical `repository_id` dedupe by `(project_id, repo_key)`; wire-only hook to `runSnapshotRetention()`; single idempotent `POST /api/kb/refs/finalize` service; active-refs list & reconcile endpoint; authorization; 3-tier merge verification; immutable audit record; grace-period cleanup job. | New/modified `.ts` files ≤ 200 lines; no hardcoded branch names, project IDs, or workflow names; do NOT modify `backend/src/engine/db/snapshot-retention.ts`; never destructive on production DB `sa4e_db`. |
| **Extension** (`extension/src/`) | **Secondary (thin pass-through)** | Resolve active git branch/worktree (`ref_name`) and pass it optionally to `mem_ingest`, `mem_ingest_file`, `kb_batch_index`, `mem_search`, `mem_generate`, and code-index requests; report `activeRefs[]` for reconciliation; optionally supply Tier-2 client git evidence (`git merge-base --is-ancestor`). | `extension/package.json` version **MUST stay `1.56.0`**; any extension modification MUST pass `npm run test:boundaries`; omit `ref_name` cleanly if detached HEAD or no git repo. |
| **Branch & Inherited State** | Preserved | Continue on branch `SA4E-445`. Preserve uncommitted DDL in `schema/tables.ts` (`ref_name TEXT` on `knowledge_entries`), `schema/indexes.ts` (`idx_ke_project_ref`), `migrations/010-add-knowledge-chunk-ddl.ts` (`ref_name TEXT` on `knowledge_chunk`), and commit `33c37690`. | Do NOT revert inherited changes; do NOT create a new branch. |

### 2.2 System Context Diagram

![System Context](diagrams/system-context.png)
*[Edit in draw.io](diagrams/system-context.drawio)*

The backend exposes both the ingest/retrieval tool dispatchers (extended with optional `ref_name`) and the new finalize/reconciliation REST endpoints. All four finalize triggers — (a) CI/GitHub Actions, (b) Extension/SDLC workflow on release merge or Jira Done, (c) Reconciliation safety net, and (d) Admin UI manual fallback — converge on the **single idempotent finalize service** (`POST /api/kb/refs/finalize`).

### 2.3 High-Level Architecture Components

| Component | Repository Path (Reference) | Role in SA4E-481 |
|-----------|-----------------------------|------------------|
| Memory Schema & Indexes | `backend/src/modules/memory/schema/tables.ts`, `schema/indexes.ts` | SQLite DDL for `knowledge_entries.ref_name` and `idx_ke_project_ref` (inherited, preserve & finish). |
| Chunk Schema Migration | `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` | PG DDL already includes `ref_name TEXT`; add SQLite parity + boot-time idempotent ensure for both engines. |
| Boot Migrations | `database/migration/pg-schema-ensure.ts`, `database/schema-registry/ensure-postgres-memory.ts`, `engine/db/migration-bootstrap-ensures.ts`, `engine/db/migration-ensures.ts` | Wire idempotent `IF NOT EXISTS` column/table/index ensures on server startup. |
| Memory CRUD Engine | `backend/src/modules/memory/engine/crud.ts` | Thread `ref_name`; replace PG/SQLite upsert key with NULL-safe `(project_id, ref_name, source_path)`. |
| Chunk Persistence | `backend/src/modules/memory/chunking/chunk-persistence.ts` | Include `ref_name` in `CHUNK_COLUMNS` and `insertChunkRows`; replace chunks atomically with parent entry. |
| Dispatchers | `dispatchers/crud-ingest.ts`, `crud-ingest-file.ts`, `search.ts`, `generate.ts`, `ingest-entry-support.ts`, `ingest-file-pipeline.ts` | Accept optional `ref_name`, enforce default `WORKSPACE` scope rule, reject direct `SHARED` ingest. |
| Retrieval Stack | `engine/core.ts`, `engine/hybrid/HybridSearchService.ts`, `legs/VectorLeg.ts`, `engine/MemoryEngineScopeTools.ts` | Filter by active `ref_name` with explicit fallback to `ref_name IS NULL`; preserve `user_id` scoping. |
| Git Revision Pipeline | `engine/pipeline/snapshot-git-revision.ts` | Change `upsertRepository()` dedupe key to `(project_id, repo_key)`; reuse `ensureGitRevision()` for ref resolution. |
| Snapshot Index Bridge | `engine/pipeline/snapshot-index-bridge.ts` | Wire `runSnapshotRetention()` after `publishRefIndexState()` / `buildSnapshotFromIndex()` (wire only). |
| Snapshot Retention | `backend/src/engine/db/snapshot-retention.ts` | **Unchanged** (commit `8ddf70d2`): keeps newest `keepReady=2` READY snapshots per project, protects active `repository_ref_index_state` pointers. |
| Finalize Service (New) | Drafted under memory/kb REST module (path finalized in TDD) | Single idempotent finalize service, authz, 3-tier merge verification, dry-run preview, audit writer, retention caller. |
| Test Kit | `backend/src/__tests__/sa4e-testkit.ts` | `makeTempDb()` temp SQLite factory for isolation, upsert, dedupe, retention, authz, and idempotency tests. |

> **Verification Note:** `.analysis/code-intelligence/project-structure.md` only summarizes the SA4E-85 knowledge module. The memory module paths above were verified directly from `backend/src/modules/memory/` and `backend/src/engine/db/snapshot-retention.ts`. Exact new file locations for the finalize service and Admin UI routes are to be finalized in Phase 3 TDD.

<!-- TA enrichment -->
> **TA Note (Codebase Verification — Phase 2c):** Direct inspection of the working tree confirmed the following exact gaps relative to the target specification:
> - `backend/src/modules/memory/schema/tables.ts` already contains `ref_name TEXT` on `knowledge_entries` (uncommitted inherited DDL) and `owner TEXT DEFAULT NULL`, `user_id TEXT DEFAULT NULL`, `archived INTEGER NOT NULL DEFAULT 0`. `archived_at` is **not** present yet.
> - `backend/src/modules/memory/schema/indexes.ts` already contains `idx_ke_project_ref ON knowledge_entries(project_id, ref_name)` (uncommitted inherited DDL). `migrateProjectId()` establishes the repo's SQLite duplicate-column guard pattern (`try/catch` checking `msg.includes('duplicate column')`).
> - `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` has `ref_name TEXT` in `POSTGRES_CHUNK_SCHEMA_STATEMENTS` **only**; `SQLITE_CHUNK_SCHEMA_STATEMENTS` is missing `ref_name TEXT`, and **neither** engine has `idx_kc_project_ref`. Both engines already enforce `CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED'))`.
> - `backend/src/modules/memory/engine/crud.ts` (`insert()`, L39–118): PG uses `ON CONFLICT (source, project_id) WHERE source IS NOT NULL` (missing `ref_name` and `project_id IS NULL` handling); SQLite uses `WHERE source = ? AND project_id = ?` (missing `ref_name` and using `=` instead of `IS`).
> - `backend/src/modules/memory/chunking/chunk-persistence.ts`: `CHUNK_COLUMNS` and `buildChunkParams()` do **not** include `ref_name` yet.
> - `backend/src/modules/memory/definitions/search.ts`: `mem_search`, `mem_ingest`, and `mem_ingest_file` input schemas do **not** expose `ref_name` yet; `mem_ingest` / `mem_ingest_file` `scope` descriptions still list only `USER, PROJECT, SHARED` (missing `WORKSPACE`).
> - `backend/src/database/migration/pg-schema-ensure.ts` & `backend/src/database/schema-registry/ensure-postgres-memory.ts`: `ensurePostgresMemorySchema()` translates `MEMORY_SCHEMA` with `CREATE TABLE/INDEX IF NOT EXISTS`, which is a no-op on pre-existing PG tables — explicit `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statements are required for existing deployments.
> - `backend/src/engine/pipeline/snapshot-git-revision.ts`: `ensureGitRevision()` returns full git refs (`refs/heads/<branch>`, `refs/heads/detached`, `refs/heads/workspace` for non-git fallback), while `upsertRepository()` still queries `WHERE project_id = ? AND display_name = ?` (no `repo_key` column yet).
> - `backend/src/engine/db/snapshot-retention.ts` (`runSnapshotRetention()`): **read-only / unchanged**. Takes `(db, policy)` with `{ keepReady?, staleBuildingHours?, nowMs?, dryRun? }` — it has **no** `refName` parameter and deletes the full PostgreSQL V6 child→parent FK chain across unreferenced snapshots.

---

## 3. Detailed Use Cases (`UC-01` – `UC-11`)

The following diagrams illustrate the two core runtime interactions and the entry/ref lifecycle referenced by the use cases below.

![Sequence - Ingest & Retrieve](diagrams/sequence-ingest-retrieve.png)
*[Edit in draw.io](diagrams/sequence-ingest-retrieve.drawio)*

![Sequence - Finalize on Merge](diagrams/sequence-finalize.png)
*[Edit in draw.io](diagrams/sequence-finalize.drawio)*

![State - Ref & Scope Lifecycle](diagrams/state-ref-lifecycle.png)
*[Edit in draw.io](diagrams/state-ref-lifecycle.drawio)*

---

### UC-01: Branch-Isolated Document & KB Ingest

- **Maps to:** STORY 1
- **Actors:** Developer / AI Agent, Extension (optional pass-through), Backend Ingest Dispatcher, Memory Engine, DB
- **Preconditions:**
  1. Target `project_id` is known and database boot migrations have ensured `ref_name` on `knowledge_entries` and `knowledge_chunk`.
  2. Caller is authenticated (for HTTP/API paths) or operating within an authorized MCP session.
- **Main Flow:**
  1. Caller invokes `mem_ingest`, `mem_ingest_file`, or `kb_batch_index` with optional `ref_name` and optional requested `scope`.
  2. Backend validates that requested `scope` is not `SHARED` (`BR-03`).
  3. If `ref_name` is omitted, backend resolves it only when git context is explicitly available (reusing `git symbolic-ref HEAD` convention); otherwise `ref_name` remains `NULL`.
  4. Backend determines effective scope (`BR-01`, `BR-02`): if `ref_name` is non-NULL and not in the configured default/release branch set (e.g., `main`/`master`) and the artifact is not marked approved/gate-passed, effective scope is `WORKSPACE`. If on the default/release branch or approved/gate-passed, effective scope is `PROJECT`.
  5. Exact `ref_name` string is stored (no implicit lowercasing/normalization) on both `knowledge_entries` and all generated `knowledge_chunk` rows.
  6. Backend persists the entry and chunks via UC-02 (NULL-safe upsert) and returns `{ entryId, scope, ref_name, chunkCount }`.
- **Alternative Flow:**
  - **AF-01a:** Caller is on a default/release branch (configured, e.g., `main`/`master`) → effective scope is `PROJECT` (`BR-02`).
  - **AF-01b:** Artifact carries explicit approved / gate-passed status → effective scope is `PROJECT` (`BR-02`).
  - **AF-01c:** Legacy caller omits `ref_name` and has no active git context → `ref_name` stored as `NULL`, preserving pre-SA4E-481 backward compatibility (`BR-15`).
- **Exception Flow:**
  - **EF-01a:** Caller explicitly requests `scope = 'SHARED'` on any ingest path → request is rejected with structured error (`400 Bad Request` / `KB_DIRECT_SHARED_INGEST_FORBIDDEN`); zero rows written (`BR-03`).
  - **EF-01b:** Chunk persistence fails after entry insert → transaction rolls back so no partial entry without chunks remains.
- **Postconditions:**
  1. New/updated entry and chunks exist with exact `ref_name` and compliant `scope`.
  2. No cross-branch entry was modified; no direct `SHARED` row was created.

---

### UC-02: NULL-Safe Upsert on Re-Index

- **Maps to:** STORY 2
- **Actors:** Backend Memory Engine, Chunk Persistence Service, DB (PostgreSQL / SQLite)
- **Preconditions:**
  1. UC-01 validated `scope`, `project_id`, `ref_name`, and `source`/`source_path`.
- **Main Flow:**
  1. Engine checks whether `source` (or `source_path`) is non-empty.
  2. Engine performs NULL-safe conflict lookup on `(project_id, ref_name, source_path)` (`BR-04`):
     - **PostgreSQL:** `ON CONFLICT` using a `NULLS NOT DISTINCT` unique index OR explicit pre-check transaction handling `ref_name IS NULL` explicitly.
     - **SQLite:** Explicit `SELECT id ... WHERE source = ? AND project_id IS ? AND ref_name IS ?` (using `IS` for NULL-safe equality) followed by `UPDATE` or `INSERT` inside a single transaction.
  3. If an existing row matches the tuple, the entry row is updated in place (keeping the same `id` or deterministic replacement).
  4. All prior `knowledge_chunk` rows for that entry are deleted and replaced with the newly generated chunks atomically inside the same transaction.
  5. Transaction commits; response indicates whether the operation `created` or `replaced` the entry.
- **Alternative Flow:**
  - **AF-02a:** Same `source_path` exists on `ref_name = 'R1'`, ingest arrives on `ref_name = 'R2'` → treated as distinct key; new row inserted for `R2`, `R1` remains untouched.
  - **AF-02b:** Entry has no `source`/`source_path` (e.g., ad-hoc note) → standard insert without source-key collision.
- **Exception Flow:**
  - **EF-02a:** Unexpected constraint violation on non-NULL tuple → rollback, log tuple + entry id, return structured error (`KB_UPSERT_CONFLICT`).
  - **EF-02b:** Chunk write fails mid-replace → full rollback; previous entry and chunk set remain intact and queryable.
- **Postconditions:**
  1. Exactly **1** row exists in `knowledge_entries` for `(project_id, ref_name, source_path)` (including when `ref_name IS NULL`).
  2. Zero orphaned chunks from the previous version remain.

---

### UC-03: Branch-Isolated Retrieval with Explicit NULL Fallback

- **Maps to:** STORY 3
- **Actors:** Developer / Agent, Extension (optional pass-through), Backend Search/Generate Dispatcher, HybridSearchService, DB
- **Preconditions:**
  1. Caller queries `mem_search` or `mem_generate` with optional `ref_name`.
- **Main Flow:**
  1. Backend resolves caller's active `ref_name` (if omitted, executes legacy shared-content retrieval).
  2. Search filter predicate (`buildSearchFilter` / `MemoryEngineScopeTools`) restricts results to `project_id = P AND archived = 0 AND ref_name = active` while preserving existing `user_id` scoping for personal entries (`BR-05`, `BR-16`).
  3. Hybrid legs (`VectorLeg`, FTS/BM25, chunk search) execute with the same `ref_name` predicate backed by index `idx_ke_project_ref` / `idx_kc_project_ref`.
  4. If the active `ref_name` query returns matching rows, backend returns those rows with `refFallbackUsed = false`.
  5. If the active `ref_name` query returns **zero** matches, backend executes a second explicit query with `ref_name IS NULL` (still preserving `project_id` and `user_id` scoping) and returns those rows with `refFallbackUsed = true` (`BR-05`).
- **Alternative Flow:**
  - **AF-03a:** Legacy caller omits `ref_name` → query runs over shared content (`ref_name IS NULL` / legacy scope rules) without error (`BR-15`).
- **Exception Flow:**
  - **EF-03a:** Both active-ref and NULL-fallback queries return 0 results → return empty result set with `refFallbackUsed = true` (not an error).
  - **EF-03b:** Caller attempts to query another user's private `user_id`-scoped entry via NULL fallback → excluded by `user_id` filter (`BR-16`).
- **Postconditions:**
  1. Zero entries tagged with a different non-NULL `ref_name` appear in the response.
  2. Fallback usage is explicitly observable via `refFallbackUsed` flag and log event.

---

### UC-04: Canonical `repository_id` Deduplication

- **Maps to:** STORY 4
- **Actors:** Code Index Pipeline (`snapshot-git-revision.ts`), DB
- **Preconditions:**
  1. Code indexing is triggered for a repository on branch/worktree `X` or `Y`.
- **Main Flow:**
  1. Pipeline derives a stable `repo_key` (e.g., normalized remote URL hash/slug — never working-directory path alone) for the repository (`BR-06`).
  2. `upsertRepository()` looks up existing repository identity by `(project_id, repo_key)` instead of `(project_id, display_name)`.
  3. If found, pipeline reuses the existing canonical `repository_id`; otherwise it inserts a single new canonical row.
  4. `ensureGitRevision()` resolves `ref_name` via `git symbolic-ref HEAD` and attaches `ref_name` to the `code_index_snapshot` row referencing the canonical `repository_id`.
  5. Idempotent reconciliation migration (for pre-existing duplicate rows) elects one canonical `repository_id` per `(project_id, repo_key)` (latest/authoritative wins) and repoints snapshot and `repository_ref_index_state` references.
- **Alternative Flow:**
  - **AF-04a:** Second worktree of the same repository indexes a different branch → same `repo_key` resolves to the exact same canonical `repository_id`.
  - **AF-04b:** Dedupe migration is re-run → zero duplicates remain; execution is a no-op.
- **Exception Flow:**
  - **EF-04a:** Repository has no configured remote URL → fallback `repo_key` strategy is deterministic within project context and logged (never hardcoded repo name).
- **Postconditions:**
  1. `GROUP BY project_id, repo_key HAVING COUNT(DISTINCT repository_id) > 1` returns 0 rows.
  2. Every snapshot points to a valid canonical `repository_id` and records its own `ref_name`.

---

### UC-05: Post-Index Snapshot Retention Wiring

- **Maps to:** STORY 5
- **Actors:** Snapshot Index Bridge (`snapshot-index-bridge.ts`), Finalize Service, `runSnapshotRetention()` (commit `8ddf70d2`), DB
- **Preconditions:**
  1. A code-index snapshot publication (`publishRefIndexState()` / `buildSnapshotFromIndex()`) or ref finalization (UC-06) has completed.
- **Main Flow:**
  1. Caller invokes the existing `runSnapshotRetention()` function **without modifying** `backend/src/engine/db/snapshot-retention.ts` (`BR-07`).
  2. Retention reads active pointers from `repository_ref_index_state.active_code_index_snapshot_id`.
  3. Retention keeps the newest `keepReady = 2` `READY` snapshots per project, protects every snapshot referenced by an active ref pointer regardless of count, and prunes stale `BUILDING` snapshots (> `staleBuildingHours`, default 24h) and excess unreferenced `READY` snapshots.
  4. Retention logs candidate and deleted snapshot counts.
- **Alternative Flow:**
  - **AF-05a:** More than `keepReady` snapshots exist, but all are referenced by active `repository_ref_index_state` pointers → 0 active-pointer snapshots deleted.
- **Exception Flow:**
  - **EF-05a:** `runSnapshotRetention()` throws an error after index publication → log warning with project/ref context; index publication **still succeeds** (best-effort cleanup, never blocks publishing).
- **Postconditions:**
  1. Obsolete unreferenced snapshots are pruned; active ref index-state pointers remain intact.
  2. `backend/src/engine/db/snapshot-retention.ts` remains byte-identical to commit `8ddf70d2`.

---

### UC-06: Single Idempotent Finalize Service

- **Maps to:** STORY 6
- **Actors:** Any Trigger (CI / Extension / Reconciliation / Admin UI), Finalize Service, Memory Engine, `runSnapshotRetention()`, DB
- **Preconditions:**
  1. Request passes authentication (401 otherwise), authorization (UC-08, 403 otherwise), and merge verification (UC-09).
- **Main Flow:**
  1. Caller invokes `POST /api/kb/refs/finalize` with `{ projectId, refName, mergedInto, commitSha?, dryRun?, override?, evidence? }`.
  2. Service validates `projectId`, `refName`, and `mergedInto` (`BR-08`).
  3. Service computes exact planned actions (`SELECT` only):
     - `promoteCount` (X): `WORKSPACE` entries tagged `refName` (`archived = 0`) eligible to move to `PROJECT`.
     - `supersedeCount` (Y): existing `PROJECT` entries (`archived = 0`) matching the same source that will be archived (`archived = 1`).
     - `archiveCount` (Z): remaining unpromoted `WORKSPACE` entries tagged `refName` (`archived = 0`) to be archived (`archived = 1`).
  4. If `dryRun: true`, service immediately returns `{ dryRun: true, promoteCount, supersedeCount, archiveCount, verificationSource, mergeStatus, evidence }` with **zero database writes**.
  5. If `dryRun: false`, inside a single DB transaction:
     - Supersedes matching prior `PROJECT` rows (`archived = 1`).
     - Promotes eligible `WORKSPACE` entries tagged `refName` to `scope = 'PROJECT'` (preserving `archived = 0`).
     - Archives all remaining `WORKSPACE` entries tagged `refName` (`archived = 1`). **NEVER modifies any row where `ref_name IS NULL`** (`BR-12`).
     - Writes an immutable audit record to `kb_ref_finalize_audit` (`BR-11`).
  6. After transaction commit, service queues obsolete code-index snapshots for `refName` into `runSnapshotRetention()` (best-effort, UC-05).
  7. Service returns `200 OK` with `{ auditId, promoteCount, supersedeCount, archiveCount, verificationSource, override, snapshotRetention }`.
- **Alternative Flow:**
  - **AF-06a:** Finalize called a second time with identical payload → returns `200 OK` with `0 / 0 / 0` counts and unchanged DB state (idempotent).
  - **AF-06b:** `refName` has no `WORKSPACE` entries → succeeds as a no-op (`0 / 0 / 0`).
- **Exception Flow:**
  - **EF-06a:** Unknown `projectId` → `404 Not Found` / structured error; zero side effects.
  - **EF-06b:** Mid-transaction DB failure → full rollback; state remains unchanged; safe to retry.
  - **EF-06c:** Snapshot retention fails post-commit → warning logged; finalize response remains `200 OK` with `snapshotRetention.status = 'warning'`.
- **Postconditions:**
  1. Finalized ref's eligible entries are `PROJECT`; prior `PROJECT` duplicates are superseded; leftover `WORKSPACE` entries are `archived = 1` (awaiting grace-period cleanup).
  2. Zero personal notes (`ref_name IS NULL`) were modified.
  3. One immutable audit record exists in `kb_ref_finalize_audit`.

---

### UC-07: Multi-Trigger Finalize Invocation

- **Maps to:** STORY 7
- **Actors:** CI/GitHub Actions (a), Extension/SDLC Workflow (b), Reconciliation Job (c), Admin UI (d), Finalize Service
- **Preconditions:**
  1. A branch merge, ticket completion, reconciliation sweep, or manual admin action occurs.
- **Main Flow:**
  1. **Trigger (a) — CI / GitHub Actions (primary):** on PR merge into configured default/release branch, CI calls `POST /api/kb/refs/finalize` with `mergedInto`, `commitSha`, and CI auth token.
  2. **Trigger (b) — Extension / SDLC Workflow:** on release-versioning merge or Jira ticket transition to Done, extension invokes `POST /api/kb/refs/finalize` (optionally supplying Tier-2 git evidence).
  3. **Trigger (c) — Reconciliation Safety Net:** extension reports `activeRefs[]` (or backend verifies via Tier-2 evidence) to `POST /api/kb/refs/reconcile`; missing or already-merged refs are delegated to the finalize service with grace period preserved (`BR-12`).
  4. **Trigger (d) — Admin UI Manual Fallback:** admin selects an active ref group from `GET /api/kb/refs/active`, reviews the mandatory confirm dialog (`dryRun: true` preview), and clicks **Promote & Clean**, which calls `POST /api/kb/refs/finalize` (`dryRun: false`).
  5. All four triggers execute the exact same finalize service function (`BR-08`).
- **Alternative Flow:**
  - **AF-07a:** Grace-period cleanup job runs on schedule → hard-deletes `WORKSPACE` rows where `archived = 1`, `ref_name IS NOT NULL`, and `archived_at < now - gracePeriodDays` (default 7 days). Rows still within grace period and all `ref_name IS NULL` rows survive (`BR-12`).
- **Exception Flow:**
  - **EF-07a:** Trigger (a) missed a merge (e.g., manual push) → Trigger (c) reconciliation catches the missing/merged branch on next sweep.
- **Postconditions:**
  1. Only one finalize code path exists in the backend; no trigger duplicates promote/archive logic.

---

### UC-08: Finalize Authorization (Branch Owner vs Admin)

- **Maps to:** STORY 8
- **Actors:** Branch Owner, Admin (`KB_MANAGE` / `RBAC_MANAGE`), Other Authenticated User, Unauthenticated Caller
- **Preconditions:**
  1. Caller invokes `POST /api/kb/refs/finalize` (either `dryRun: true` or `dryRun: false`).
- **Main Flow:**
  1. Auth middleware verifies caller identity (JWT / session / CI service credential).
  2. Backend determines caller permissions (`BR-09`):
     - If caller holds `KB_MANAGE` or `RBAC_MANAGE` permission → **ALLOWED** for any `refName`, including orphaned branches whose owner is unknown or inactive.
     - Else if caller matches the owner of the `WORKSPACE` entries tagged with `refName` (`owner` / `user_id` derived from those rows) → **ALLOWED** for that `refName` only.
     - Else → **DENIED** (`HTTP 403 Forbidden`).
  3. Authorization runs **before** merge verification, dry-run counting, or any DB write.
- **Alternative Flow:**
  - **AF-08a:** Orphaned branch (owner inactive/deleted/NULL) invoked by Admin (`KB_MANAGE`/`RBAC_MANAGE`) → **ALLOWED**.
- **Exception Flow:**
  - **EF-08a:** Unauthenticated request → `HTTP 401 Unauthorized`; zero writes.
  - **EF-08b:** Non-owner without admin permission (including in `dryRun: true` mode) → `HTTP 403 Forbidden` with structured error containing actor id, `ref_name`, and reason; audit-logged as denied; zero writes.
- **Postconditions:**
  1. Unauthorized callers cannot preview (`dryRun`) or execute finalize for refs they do not own.

---

### UC-09: 3-Tier Merge Verification

- **Maps to:** STORY 9
- **Actors:** Finalize Service, Git Remote API (Tier 1), Extension / Client Git Evidence (Tier 2), Operator Override (Tier 3)
- **Preconditions:**
  1. UC-08 authorization succeeded.
  2. Backend never assumes local disk access to the user's git repository (`BR-10`).
- **Main Flow:**
  1. **Tier 1 — Git Remote API (attempted first):** Backend queries configured Git Remote API (GitHub/GitLab) to check whether `refName` is merged into `mergedInto`. If reachable and merged, records `verificationSource = 'git-remote'`, `mergeStatus = 'merged'`, `mergeCommitSha`, `mergedAt`, `prUrl`.
  2. **Tier 2 — Local / Extension Git Evidence (fallback when Tier 1 unavailable or unreachable):** Backend accepts client-supplied evidence `{ mergeCheck: 'ancestor', mergeCommitSha, checkedAt }` produced via `git merge-base --is-ancestor <ref_name> origin/<mergedInto>`. Records `verificationSource = 'client-git'`, `mergeStatus = 'merged'`, `mergeCommitSha`, `checkedAt`, and `checkedBy` (actor id).
  3. **Tier 3 — Explicit Manual Override (offline / no remote / not-ancestor):** If neither Tier 1 nor Tier 2 proves the merge, backend returns `mergeStatus = 'unverified'`. Interactive confirm dialog shows an amber **Unverified** badge and keeps Confirm locked until the operator types the exact `ref_name` and checks the box. Confirm sends `override: true`, and audit records `verificationSource = 'manual-override'` and `override = true`.
- **Alternative Flow:**
  - **AF-09a:** Tier 2 evidence explicitly reports `not-ancestor` → treated as `unverified` (never silently presented as merged); operator must use Tier 3 override flow.
- **Exception Flow:**
  - **EF-09a:** Caller sends `dryRun: false` without verified merge evidence AND without `override: true` → rejected with `HTTP 409 Conflict` (`KB_MERGE_NOT_VERIFIED`).
- **Postconditions:**
  1. Audit record always contains `verificationSource` (`git-remote` | `client-git` | `manual-override`) and applicable evidence fields.

---

### UC-10: Mandatory Confirm Dialog & Audit Trail

- **Maps to:** STORY 10
- **Actors:** Branch Owner or Admin (interactive run), Admin UI Confirm Dialog, Finalize Service, Audit Store
- **Preconditions:**
  1. Operator opens **Promote & Clean** for a selected `ref_name` group.
- **Main Flow:**
  1. **Step 1 (Auto Dry-Run):** Dialog automatically calls `POST /api/kb/refs/finalize` with `dryRun: true` and renders exact preview counts: **X** promoted, **Y** superseded, **Z** archived.
  2. **Step 2 (Verification & Guardrails):** Dialog renders the merge status badge (**Merged** green vs **Unverified** amber), evidence details (`mergeCommitSha`, `mergedAt`, `prUrl`, `checkedBy` when present), and the required confirmation checkbox.
  3. If badge is **Unverified**, dialog additionally displays the exact `ref_name` text input field. Confirm button stays disabled until the checkbox is checked AND the typed value exactly equals `ref_name` (case-sensitive full string match, `BR-11`).
  4. Operator clicks **Confirm** → dialog calls `POST /api/kb/refs/finalize` with `dryRun: false` (plus `override: true` when Unverified).
  5. **Step 3 (Audit):** Backend persists an immutable record in `kb_ref_finalize_audit` containing `actor`, `ref_name`, `mergedInto`, `verificationSource`, `mergeCommitSha`, `override`, `promote_count`, `supersede_count`, `archive_count`, `checked_by`, and `created_at`.
- **Alternative Flow:**
  - **AF-10a:** Operator clicks **Cancel** → dialog closes; zero writes occurred; no "executed" audit record is created (an optional preview/cancelled log entry may be emitted).
- **Exception Flow:**
  - **EF-10a:** Auto dry-run call returns `403` → dialog displays permission denied message and disables Confirm.
  - **EF-10b:** Typed `ref_name` has trailing whitespace or wrong case → treated as mismatch; Confirm remains disabled.
- **Postconditions:**
  1. No interactive finalize can execute without preview, checkbox confirmation, exact ref match when Unverified, and an immutable audit record.

---

### UC-11: Extension Thin Pass-Through

- **Maps to:** STORY 11
- **Actors:** VS Code Extension (`extension/src/`), Backend API
- **Preconditions:**
  1. Workspace is open in VS Code; `extension/package.json` version is `1.56.0`.
- **Main Flow:**
  1. Extension resolves the active git branch / worktree name (`ref_name`) for the current workspace (reusing `git symbolic-ref HEAD` convention).
  2. Extension attaches optional `ref_name` to:
     - Ingest calls: `mem_ingest`, `mem_ingest_file`, `kb_batch_index`
     - Retrieval calls: `mem_search`, `mem_generate`
     - Code-index requests (snapshot / revision publishing).
  3. For Trigger (c) reconciliation, extension sends `activeRefs[]` to the backend.
  4. For Trigger (b) / Tier-2 verification, extension may run `git merge-base --is-ancestor <ref_name> origin/<mergedInto>` locally and pass `{ mergeCheck: 'ancestor', mergeCommitSha, checkedAt }`.
- **Alternative Flow:**
  - **AF-11a:** Workspace has detached HEAD or no git repository → extension omits `ref_name` instead of guessing; backend applies legacy `NULL` semantics.
  - **AF-11b:** Connected backend is an older version ignoring `ref_name` → requests succeed normally (field is additive/optional).
- **Exception Flow:**
  - **EF-11a:** `npm run test:boundaries` fails after an extension edit → change must be fixed before commit/merge.
- **Postconditions:**
  1. `extension/package.json` version remains **exact `1.56.0`**.
  2. `npm run test:boundaries` passes.

<!-- TA enrichment -->
### 3.1 TA Review — Additional Alternative / Exception Flows & Edge Cases (`UC-01` – `UC-11`)

| UC | Type | Scenario / Edge Case | Required Technical Handling |
|----|------|----------------------|-----------------------------|
| **UC-01** | Exception | `ref_name` contains whitespace, control chars, or exceeds 255 chars | Reject with `400 Bad Request` (`KB_INVALID_REF_NAME`). Preserve exact valid git ref casing (BR-13); canonicalize `refs/heads/` prefix consistently (see OI-01). |
| **UC-01** | Alternative | Caller passes explicit `scope: 'USER'` on a feature branch (personal scratch note) | Allow `scope = 'USER'` with `ref_name = NULL` when explicitly requested for personal notes so they remain outside finalize cleanup (BR-12). |
| **UC-02** | Exception | Legacy DB has `project_id IS NULL` with same `source` on SQLite or PG | Current `crud.ts` uses `project_id = ?` (fails on `NULL`). Replace with `IS` (SQLite) and `COALESCE` / `IS NOT DISTINCT FROM` (PG) across **both** `project_id` and `ref_name` (see §6.5.1). |
| **UC-02** | Alternative | Concurrent re-ingest of identical `(project_id, ref_name, source)` on SQLite | Wrap check-then-update/insert + chunk replace in a single `BEGIN IMMEDIATE` transaction (or retry once on `SQLITE_BUSY` / unique error) to eliminate duplicate inserts. |
| **UC-03** | Alternative | `mem_search` routed through CRAG (`cragEnabled`), Hybrid (`isHybridSearchEnabled()`), or `forceLegacy` (chunk schema missing) | Propagate `ref_name` into all three paths in `dispatchers/search.ts` (`searchRouted`), ensuring `VectorLeg`, BM25/FTS, and `graph_fallback` never mix other non-NULL branches. |
| **UC-03** | Edge Case | Active `ref_name` has rows, but all of them are `archived = 1` or filtered out by `type`/`tags` | Treat as 0 active-ref matches and execute explicit `ref_name IS NULL` fallback with `refFallbackUsed = true` (BR-05). Record `ref_name` and `refFallbackUsed` in `search_log` / audit metadata. |
| **UC-04** | Edge Case | Non-git workspace (`ensureGitRevision()` returns `refs/heads/workspace`) or detached HEAD (`refs/heads/detached`) | Keep deterministic `repo_key` fallback scoped to project (never collide different projects); mark snapshot `ref_name` as `refs/heads/detached` / `refs/heads/workspace` so finalize never falsely promotes detached work. |
| **UC-05** | Edge Case | `runSnapshotRetention()` expects V6 snapshot tables (`relationship_evidence`, `code_chunk_fts`, etc.) | When finalizing a branch, update/delete the finalized ref's obsolete pointer in `repository_ref_index_state` **before** calling `runSnapshotRetention(db, policy)` — retention itself accepts no `refName` argument (see OI-04). |
| **UC-06** | Edge Case | Two concurrent `POST /api/kb/refs/finalize` calls arrive for the same `(projectId, refName)` | Serialize via DB transaction + optional `Idempotency-Key` header (see §6.1). Second call observes already-promoted/archived rows and returns `200 OK` with `0 / 0 / 0` counts (no duplicate audit unless a new action executed). |
| **UC-07** | Exception | `POST /api/kb/refs/reconcile` receives an empty `activeRefs: []` payload due to extension bug/misconfiguration | Reject with `422 Unprocessable Entity` (`KB_RECONCILE_EMPTY_REFS`) unless `allowEmptyActiveRefs: true` is explicitly passed by an Admin (`KB_MANAGE`/`RBAC_MANAGE`). Prevents accidental mass-archiving. |
| **UC-08** | Edge Case | CI trigger authenticates via service token (not a human user) | Service token holding `KB_MANAGE` (or dedicated CI scope) is treated as authorized for `triggerSource: 'ci'`, recording the token principal (e.g., `ci:github-actions`) in `kb_ref_finalize_audit.actor`. |
| **UC-09** | Exception | Tier-1 Git Remote API times out (> 5s) or returns HTTP 429/5xx | Do **not** fail finalize immediately; record `tier1Error` in server log and fall through deterministically to Tier 2 (`client-git` evidence if provided) or Tier 3 (`unverified`). |
| **UC-10** | Security | Attempt to mutate or delete rows in `kb_ref_finalize_audit` | Enforce append-only semantics (no UPDATE/DELETE endpoints; optional DB trigger or role restriction in PostgreSQL). |
| **UC-11** | Compatibility | Extension calls `mem_search` / `mem_ingest` / `mem_ingest_file` on a workspace with `git` CLI unavailable or slow (> 2s) | Timeout git resolution cleanly and omit `ref_name`; never block tool invocation or crash the extension host. |

---

## 4. Business Rules Table (`BR-01` – `BR-16`)

| Rule ID | Rule Name | Description | Source |
|---------|-----------|-------------|--------|
| **BR-01** | Default `WORKSPACE` Scope on Feature Branch | Everything produced on a feature branch (BRD, FSD, TDD, UG, ADR, drafts, Temp KB `tkb-N`, code index) MUST default to `scope = 'WORKSPACE'` tagged with the active `ref_name`. | STORY 1, Comment #12454 |
| **BR-02** | `PROJECT` Scope on Default Branch / Approved | Only content authored on the configured default/release branch (e.g., `main`/`master`) or artifacts explicitly approved / gate-passed may land in `scope = 'PROJECT'`. Default branch names MUST be configurable, never hardcoded. | STORY 1, Comment #12454 |
| **BR-03** | Forbid Direct `SHARED` Ingest | Direct ingest into `scope = 'SHARED'` from ANY ingest path is strictly forbidden and MUST be rejected. `PROJECT → SHARED` promotion occurs exclusively via human-in-the-loop suggestion queue + 1-click Admin Approve + audit log + secret/PII check. | STORY 1, Comment #12454 |
| **BR-04** | NULL-Safe Upsert `(project_id, ref_name, source_path)` | Re-ingesting the same source on the same ref MUST replace the previous entry and its chunks atomically (no duplicates). Because SQL unique indexes treat `NULL ≠ NULL`, `ref_name IS NULL` rows MUST be handled explicitly (PG: `NULLS NOT DISTINCT` or pre-check; SQLite: `IS` null-safe check-then-update/insert). | STORY 2 |
| **BR-05** | Explicit `NULL` Fallback on Retrieval | Retrieval filters for `(project_id, ref_name = active)` first. Only when the active ref yields no match does it fall back explicitly to `ref_name IS NULL` (setting `refFallbackUsed = true`). Entries from other non-NULL branches MUST NEVER be mixed in. | STORY 3 |
| **BR-06** | Canonical `repository_id` Dedupe | Repository identity MUST be keyed on `(project_id, repo_key)` (stable across worktrees, never working-dir path alone), reusing a single `repository_id` across branch switches. Dedupe migration MUST be idempotent. | STORY 4 |
| **BR-07** | `runSnapshotRetention()` Wire-Only | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`) MUST be **wired only and never modified**. It keeps newest `keepReady = 2` `READY` snapshots per project and protects active `repository_ref_index_state` pointers. Retention failure is logged as warning and never blocks index publication or finalize commit. | STORY 5, SM directive |
| **BR-08** | Single Idempotent Finalize Service | All 4 triggers — (a) CI/GitHub Actions PR merge, (b) Extension/SDLC workflow (release merge or Jira Done), (c) Reconciliation safety net (`activeRefs[]`), and (d) Admin UI manual fallback — MUST invoke the single idempotent `POST /api/kb/refs/finalize` service. Repeated calls with identical payload yield identical DB state. | STORY 6, STORY 7, Comment #12454 |
| **BR-09** | Finalize Authorization | Branch owner (derived from `WORKSPACE` entries tagged with `ref_name`) may finalize only their own branch. Admin (`KB_MANAGE` or `RBAC_MANAGE`) may finalize any branch including orphaned ones. Everyone else gets **HTTP 403**. Authz is enforced identically in `dryRun: true` and `dryRun: false` modes. | STORY 8, Comment #12455 |
| **BR-10** | 3-Tier Merge Verification | Backend NEVER assumes local disk access to user git repos. Verification order: **Tier 1** Git Remote API (`git-remote`: `merged`, `mergeCommitSha`, `mergedAt`, `prUrl`) → **Tier 2** local/extension git evidence (`client-git`: `{ mergeCheck: 'ancestor', mergeCommitSha, checkedAt }` + `checkedBy`) → **Tier 3** explicit manual override (`manual-override`: `override: true`, amber **Unverified** badge). | STORY 9, Comment #12455 |
| **BR-11** | Mandatory Confirm Dialog, Dry-Run & Audit | Interactive finalize ALWAYS requires the confirm dialog: Step 1 auto-runs `dryRun: true` (zero writes) showing exact X/Y/Z counts; Step 2 shows merge-status badge + required checkbox + exact case-sensitive typed `ref_name` input when Unverified; Step 3 writes immutable audit record (`actor`, `ref_name`, `mergedInto`, `verificationSource`, `mergeCommitSha`, `override`, counts). | STORY 10, Comment #12455 |
| **BR-12** | Grace-Period Cleanup & Personal Note Protection | Finalize archives (`archived = 1`) leftover `WORKSPACE` entries immediately; hard-delete occurs only in a separate scheduled/reconciliation cleanup step after a configurable grace period (default 7 days). **Personal notes (`ref_name IS NULL`) MUST NEVER be archived or deleted by finalize or cleanup.** | STORY 6, STORY 7, Comment #12454 |
| **BR-13** | Exact `ref_name` Storage | `ref_name` strings are stored verbatim (case-sensitive, no implicit normalization or lowercasing). | STORY 1, STORY 9 |
| **BR-14** | Extension Pass-Through Constraints | `extension/package.json` version MUST remain `1.56.0`. Any extension change MUST pass `npm run test:boundaries`. | STORY 11, SM directive |
| **BR-15** | Backward Compatibility | `ref_name` is optional everywhere. Pre-existing rows remain valid with `ref_name IS NULL`. Legacy callers omitting `ref_name` continue working unchanged. | STORY 1, STORY 3, STORY 11 |
| **BR-16** | Preserve `user_id` Isolation | The explicit `NULL` fallback in retrieval (BR-05) MUST continue enforcing existing `user_id` scoping so one user's private notes never leak to another user. | STORY 3 |

---

## 5. Data Specifications (SQLite & PostgreSQL)

> **Inherited DDL Note:** `knowledge_entries.ref_name` (SQLite `schema/tables.ts`), `idx_ke_project_ref` (`schema/indexes.ts`), and `knowledge_chunk.ref_name` (PG `migrations/010-add-knowledge-chunk-ddl.ts`) are already present uncommitted in the working tree and MUST be preserved. All boot-time migrations MUST use idempotent DDL (`IF NOT EXISTS` / duplicate-column guard) for both engines.

### 5.1 Table: `knowledge_entries` (Extended)

| Column | SQLite Type | PostgreSQL Type | Nullable | Default | SA4E-481 Change / Notes |
|--------|-------------|-----------------|----------|---------|-------------------------|
| `id` | `INTEGER PK AUTOINCREMENT` | `SERIAL PK` | No | auto | Existing |
| `project_id` | `TEXT` | `TEXT` | Yes | `NULL` | Existing project discriminator |
| `user_id` | `TEXT` | `TEXT` | Yes | `NULL` | Existing user discriminator (preserved for BR-16) |
| `owner` | `TEXT` | `TEXT` | Yes | `NULL` | Used with `user_id` to resolve branch owner (BR-09) |
| `scope` | `TEXT` | `TEXT` | No | `'USER'` | Values: `USER`, `WORKSPACE`, `PROJECT`, `SHARED` (BR-01..03) |
| `source` | `TEXT` | `TEXT` | Yes | `NULL` | Part of NULL-safe upsert key `(project_id, ref_name, source)` |
| `source_ref` | `TEXT` | `TEXT` | Yes | `NULL` | Existing |
| **`ref_name`** | **`TEXT`** | **`TEXT`** | **Yes** | **`NULL`** | **NEW (inherited in SQLite DDL; add PG boot ensure). Exact git ref; `NULL` = shared/personal/default-branch.** |
| `archived` | `INTEGER` | `INTEGER` / `BOOLEAN` | No | `0` | Existing; set to `1` on supersede/archive by finalize |
| **`archived_at`** | **`TEXT`** | **`TIMESTAMPTZ`** | **Yes** | **`NULL`** | **PROPOSED (TDD to confirm): timestamp when finalize archived a `WORKSPACE` row, used to compute grace-period expiry (BR-12).** |

**Required Indexes & Constraints:**
- `idx_ke_project_ref` on `knowledge_entries(project_id, ref_name)` (inherited in `schema/indexes.ts`; mirror in PG boot ensure).
- NULL-safe upsert on `(project_id, ref_name, source)` when `source IS NOT NULL` (PG: partial unique index with `NULLS NOT DISTINCT` or explicit transaction pre-check; SQLite: `SELECT ... WHERE source = ? AND project_id IS ? AND ref_name IS ?`).

### 5.2 Table: `knowledge_chunk` (Extended — Migration 010)

| Column | SQLite Type | PostgreSQL Type | Nullable | Default | SA4E-481 Change / Notes |
|--------|-------------|-----------------|----------|---------|-------------------------|
| `id` | `INTEGER PK AUTOINCREMENT` | `SERIAL PK` | No | auto | Existing (migration 010) |
| `entry_id` | `INTEGER FK` | `INTEGER FK` | No | — | `REFERENCES knowledge_entries(id) ON DELETE CASCADE` |
| `source_file_path` | `TEXT` | `TEXT` | No | — | Source document path |
| `project_id` | `TEXT` | `TEXT` | No | — | Existing |
| `scope` | `TEXT` | `TEXT` | No | — | `CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED'))` |
| **`ref_name`** | **`TEXT`** | **`TEXT`** | **Yes** | **`NULL`** | **NEW (inherited in PG DDL; ADD to SQLite DDL + boot ensure for both engines).** |

**Required Indexes:**
- `idx_kc_project_ref` on `knowledge_chunk(project_id, ref_name)` (PG + SQLite boot ensure).
- Boot-time idempotent ensure of all migration 010 tables (currently CLI-only) for both PG and SQLite.

### 5.3 Table: `code_index_snapshot` & Repository Identity

| Column (Key Fields) | SQLite Type | PostgreSQL Type | Notes |
|---------------------|-------------|-----------------|-------|
| `id` | `TEXT PK` | `TEXT PK` | Snapshot identifier (used by `runSnapshotRetention()`) |
| `project_id` | `TEXT NOT NULL` | `TEXT NOT NULL` | Project scope |
| `repository_id` | `TEXT NOT NULL` | `TEXT NOT NULL` | References canonical repository row keyed by `(project_id, repo_key)` (BR-06) |
| `ref_name` | `TEXT` | `TEXT` | Branch/worktree revision resolved by `ensureGitRevision()` |
| `status` | `TEXT NOT NULL` | `TEXT NOT NULL` | `BUILDING` / `READY` / etc. |
| `created_at` | `TEXT NOT NULL` | `TIMESTAMPTZ NOT NULL` | Used by `runSnapshotRetention()` to sort newest `keepReady = 2` |

**Repository Table Dedupe Key:**
- Add/ensure `repo_key TEXT` scoped uniquely with `project_id`: unique index on `(project_id, repo_key)` so `upsertRepository()` never spawns duplicate `repository_id` values across branch switches or worktrees.

### 5.4 Table: `repository_ref_index_state` (Protected by Retention)

| Column (Key Fields) | Role in SA4E-481 |
|---------------------|------------------|
| `repository_id` | Canonical `repository_id` (updated by dedupe migration if pre-existing duplicates exist) |
| `ref_name` | Active branch/worktree ref |
| `active_code_index_snapshot_id` | **Protected pointer** read by `runSnapshotRetention()` (commit `8ddf70d2`) — referenced snapshot is NEVER deleted |

### 5.5 Table: `kb_ref_finalize_audit` (New — Immutable Audit Record)

| Column | SQLite Type | PostgreSQL Type | Nullable | Description |
|--------|-------------|-----------------|----------|-------------|
| `id` | `INTEGER PK AUTOINCREMENT` | `SERIAL PK` | No | Unique audit record id |
| `project_id` | `TEXT` | `TEXT` | No | Target project |
| `ref_name` | `TEXT` | `TEXT` | No | Finalized branch/worktree |
| `merged_into` | `TEXT` | `TEXT` | No | Target default/release branch (e.g., `main`) |
| `actor` | `TEXT` | `TEXT` | No | Authenticated user or CI principal executing finalize |
| `trigger_source` | `TEXT` | `TEXT` | No | `ci` \| `extension` \| `reconcile` \| `admin-ui` |
| `verification_source` | `TEXT` | `TEXT` | No | `git-remote` \| `client-git` \| `manual-override` |
| `merge_status` | `TEXT` | `TEXT` | No | `merged` \| `unverified` |
| `merge_commit_sha` | `TEXT` | `TEXT` | Yes | Merge commit SHA when available |
| `merged_at` | `TEXT` | `TIMESTAMPTZ` | Yes | Merge timestamp from Tier 1 when available |
| `pr_url` | `TEXT` | `TEXT` | Yes | PR URL from Tier 1 when available |
| `checked_by` | `TEXT` | `TEXT` | Yes | Principal providing Tier-2 client git evidence |
| `override` | `INTEGER` | `BOOLEAN` | No | `1`/`true` when Tier-3 manual override was used; default `0`/`false` |
| `promote_count` | `INTEGER` | `INTEGER` | No | Entries promoted `WORKSPACE → PROJECT` |
| `supersede_count` | `INTEGER` | `INTEGER` | No | Prior `PROJECT` rows superseded (`archived = 1`) |
| `archive_count` | `INTEGER` | `INTEGER` | No | Leftover `WORKSPACE` rows archived (`archived = 1`) |
| `created_at` | `TEXT` | `TIMESTAMPTZ` | No | Immutable UTC creation timestamp |

**Index:** `idx_krfa_project_ref` on `kb_ref_finalize_audit(project_id, ref_name, created_at DESC)`.

<!-- TA enrichment -->
### 5.6 Codebase Alignment Matrix & Boot-Time Migration Requirements

| Table | File(s) Verified | Inherited State (Preserve!) | Required SA4E-481 Changes (DEV / TDD) |
|-------|------------------|-----------------------------|---------------------------------------|
| `knowledge_entries` | `modules/memory/schema/tables.ts`, `modules/memory/schema/indexes.ts`, `database/schema-registry/ensure-postgres-memory.ts` | `ref_name TEXT` and `idx_ke_project_ref` already added (uncommitted). `owner`, `user_id`, `archived` already exist. | Add `archived_at` (OI-03); add PG `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ref_name TEXT` + `CREATE INDEX IF NOT EXISTS idx_ke_project_ref`; add SQLite duplicate-column guard in `applyIdempotentEnsures()`. Replace upsert key `(source, project_id)` with NULL-safe `(project_id, ref_name, source)`. |
| `knowledge_chunk` | `modules/memory/migrations/010-add-knowledge-chunk-ddl.ts`, `modules/memory/chunking/chunk-persistence.ts` | PG DDL has `ref_name TEXT` (uncommitted). Both engines have `WORKSPACE` in `CHECK (scope ...)`. | Add `ref_name TEXT` to `SQLITE_CHUNK_SCHEMA_STATEMENTS`; add `idx_kc_project_ref` to **both** PG and SQLite; wire boot-time idempotent ensure of migration 010 tables; add `ref_name` to `CHUNK_COLUMNS` and `buildChunkParams()`. |
| `code_index_snapshot` & `repository` | `engine/pipeline/snapshot-git-revision.ts`, `engine/pipeline/snapshot-index-bridge.ts` | `ensureGitRevision()` resolves `refName` (`refs/heads/*`). `upsertRepository()` uses `(project_id, display_name)`. | Add `repo_key TEXT` + unique index `(project_id, repo_key)`; update `upsertRepository()` to dedupe on `(project_id, repo_key)`; add idempotent dedupe migration repointing child snapshots & ref states; wire `runSnapshotRetention()` after publish. |
| `repository_ref_index_state` | `engine/db/snapshot-retention.ts` (**READ-ONLY**) | Protects `active_code_index_snapshot_id` from deletion. | No schema change. Repoint `repository_id` during dedupe migration; remove/deactivate obsolete finalized ref pointer before retention if policy requires immediate cleanup (OI-04). |
| `kb_ref_finalize_audit` | New table | Does not exist yet. | Create via boot-time idempotent `CREATE TABLE IF NOT EXISTS` in both PG & SQLite; add optional `idempotency_key TEXT` unique index (partial `WHERE idempotency_key IS NOT NULL`) for safe retries (see §6.1). |

---

## 6. API Specifications (Draft Functional Contracts)

> Exact route mount prefix and JSON schema validators are finalized in Phase 3 TDD.

### 6.1 `POST /api/kb/refs/finalize`

Single idempotent finalize endpoint called by all 4 triggers (BR-08).

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `projectId` | `string` | Yes | Target project identifier |
| `refName` | `string` | Yes | Exact branch/worktree name to finalize (case-sensitive) |
| `mergedInto` | `string` | Yes | Target default/release branch (configured; e.g., `"main"`) |
| `commitSha` | `string` | No | Merge commit SHA when known |
| `dryRun` | `boolean` | No | Default `false`. When `true`, returns exact counts with **zero DB writes** |
| `override` | `boolean` | No | Default `false`. Must be `true` to finalize when `mergeStatus = 'unverified'` (Tier 3) |
| `triggerSource` | `string` | No | `ci` \| `extension` \| `reconcile` \| `admin-ui` |
| `evidence` | `object` | No | Optional Tier-2 client git evidence: `{ mergeCheck: "ancestor", mergeCommitSha?: string, checkedAt: string }` |

**Success Response (`200 OK`):**

| Field | Type | Description |
|-------|------|-------------|
| `dryRun` | `boolean` | Echoes execution mode |
| `projectId` | `string` | Target project |
| `refName` | `string` | Finalized ref |
| `mergedInto` | `string` | Target branch |
| `mergeStatus` | `string` | `"merged"` \| `"unverified"` |
| `verificationSource` | `string` | `"git-remote"` \| `"client-git"` \| `"manual-override"` |
| `override` | `boolean` | Whether manual override was applied |
| `promoteCount` | `number` | `X` entries promoted `WORKSPACE → PROJECT` |
| `supersedeCount` | `number` | `Y` prior `PROJECT` rows superseded |
| `archiveCount` | `number` | `Z` leftover `WORKSPACE` rows archived |
| `evidence` | `object` | `{ mergeCommitSha?, mergedAt?, prUrl?, checkedBy? }` |
| `auditId` | `number \| null` | Present when `dryRun: false`; `null` when `dryRun: true` |
| `snapshotRetention` | `object \| null` | `{ status: "ok" \| "warning", deletedSnapshots?: number }` (null in dry-run) |

**Status Codes:** `200 OK`, `400 Bad Request` (invalid payload), `401 Unauthorized`, `403 Forbidden` (not owner and not admin — applies to `dryRun` too), `404 Not Found` (unknown `projectId`), `409 Conflict` (`KB_MERGE_NOT_VERIFIED` when `dryRun: false`, unverified, and `override` not `true`).

<!-- TA enrichment -->
**Request Headers:**

| Header | Required | Description |
|--------|----------|-------------|
| `Authorization` | Yes | `Bearer <jwt>` (user session) or CI service token (`KB_MANAGE` scope) |
| `Content-Type` | Yes | `application/json` |
| `Idempotency-Key` | Recommended | Unique client key (max 128 chars, e.g., UUID or `ci:{repo}:{pr}:{sha}`). When `dryRun: false`, replaying the same key returns the cached `200 OK` result with `idempotentReplay: true` without re-executing mutations or writing a second audit row. |

**Validation Rules (`400` / `422`):**
- `projectId`, `refName`, `mergedInto`: non-empty strings, length `1..255`, no ASCII control characters.
- `refName !== mergedInto` (`422 Unprocessable Entity` — `KB_INVALID_FINALIZE_TARGET` if caller attempts to finalize default branch into itself).
- `evidence.mergeCheck` (when present): enum `"ancestor" | "not-ancestor"`; `evidence.checkedAt`: valid ISO-8601 UTC timestamp.
- `commitSha` (when present): `/^[0-9a-f]{7,40}$/i`.

**Example Request (`POST /api/kb/refs/finalize`):**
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

**Example Success Response (`200 OK`):**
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
  "snapshotRetention": {
    "status": "ok",
    "deletedSnapshots": 2
  }
}
```

**Complete HTTP Status Code Matrix (`POST /api/kb/refs/finalize`):**

| HTTP | Error Code | Condition |
|------|------------|-----------|
| `200` | — | Success (including idempotent no-op `0/0/0`, `dryRun: true`, or post-commit retention warning) |
| `400` | `KB_INVALID_PAYLOAD` | Missing required fields, malformed JSON, invalid `commitSha` / ISO timestamp |
| `401` | `KB_FINALIZE_UNAUTHORIZED` | Missing or invalid auth token |
| `403` | `KB_FINALIZE_FORBIDDEN` | Caller is neither branch owner nor admin (`KB_MANAGE` / `RBAC_MANAGE`) — applies to `dryRun: true` too |
| `404` | `KB_PROJECT_NOT_FOUND` | Unknown `projectId` |
| `409` | `KB_MERGE_NOT_VERIFIED` | `dryRun: false`, merge is `unverified`, and `override !== true` (also returned on `Idempotency-Key` reused with a different request payload hash) |
| `422` | `KB_INVALID_FINALIZE_TARGET` | Semantic violation (e.g., `refName === mergedInto`, or `refName` is a configured default/release branch) |
| `500` | `KB_FINALIZE_INTERNAL_ERROR` | Unexpected DB failure (transaction rolled back; safe to retry) |

### 6.2 `GET /api/kb/refs/active`

Lists active `ref_name` groups for a project to power the Admin UI manual fallback screen (Trigger d) and observability.

| Query Param | Type | Required | Description |
|-------------|------|----------|-------------|
| `projectId` | `string` | Yes | Target project identifier |
| `includeArchived` | `boolean` | No | Default `false`. When `true`, includes refs with only archived rows |
| `limit` | `number` | No | Default `100`, max `500` |

**Response (`200 OK`):**
```json
{
  "projectId": "sa4e",
  "refs": [
    {
      "refName": "SA4E-445",
      "workspaceEntryCount": 14,
      "archivedCount": 2,
      "owner": "user-42",
      "lastUpdatedAt": "2026-12-27T09:50:12Z",
      "activeSnapshotId": "snap-9b1f..."
    }
  ],
  "total": 1
}
```
(Excludes `ref_name IS NULL` personal notes.)

**Status Codes:** `200 OK`, `400 Bad Request` (missing/invalid `projectId` or `limit`), `401 Unauthorized`, `403 Forbidden` (no project access), `404 Not Found` (`KB_PROJECT_NOT_FOUND`), `500 Internal Server Error`.

### 6.3 `POST /api/kb/refs/reconcile`

Reconciliation safety net (Trigger c). Accepts `{ projectId, activeRefs: string[], mergedInto?, dryRun?, allowEmptyActiveRefs? }`. Identifies non-NULL `ref_name` groups missing from `activeRefs[]` or verified as merged, and delegates each to the single finalize service (preserving grace period and `ref_name IS NULL` protection).

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `projectId` | `string` | Yes | Target project identifier |
| `activeRefs` | `string[]` | Yes | Active non-merged branch/worktree refs observed by client/CI |
| `mergedInto` | `string` | No | Target default/release branch (defaults to project's configured default branch) |
| `dryRun` | `boolean` | No | Default `false`. Preview candidates without DB writes |
| `allowEmptyActiveRefs` | `boolean` | No | Default `false`. Must be `true` (and caller must have `KB_MANAGE`/`RBAC_MANAGE`) when `activeRefs` is empty |

**Response (`200 OK`):**
```json
{
  "projectId": "sa4e",
  "dryRun": false,
  "evaluatedRefs": 4,
  "results": [
    { "refName": "feature/old-spike", "status": "finalized", "promoteCount": 0, "supersedeCount": 0, "archiveCount": 5, "auditId": 109 }
  ],
  "skipped": [
    { "refName": "SA4E-445", "reason": "active" }
  ]
}
```

**Status Codes:** `200 OK`, `400 Bad Request` (invalid payload), `401 Unauthorized`, `403 Forbidden` (caller lacks admin or ref ownership), `404 Not Found` (`KB_PROJECT_NOT_FOUND`), `409 Conflict` (candidate unverified without override), `422 Unprocessable Entity` (`KB_RECONCILE_EMPTY_REFS` when `activeRefs` is empty without `allowEmptyActiveRefs: true`), `500 Internal Server Error`.

### 6.4 Pass-Through `ref_name` Parameter on Existing Tools

| Tool / Dispatcher | File Reference | New Optional Param | Behavior |
|-------------------|----------------|--------------------|----------|
| `mem_ingest` | `dispatchers/crud-ingest.ts`, `definitions/search.ts` | `ref_name?: string` | Tags entry + chunks; enforces BR-01..BR-04; update `scope` schema enum/desc to include `WORKSPACE` and note direct `SHARED` is forbidden (`400`/`KB_DIRECT_SHARED_INGEST_FORBIDDEN`) |
| `mem_ingest_file` | `dispatchers/crud-ingest-file.ts`, `definitions/search.ts` | `ref_name?: string` | Tags entry + chunks; enforces BR-01..BR-04; update `scope` schema enum/desc to include `WORKSPACE` and forbid direct `SHARED` |
| `kb_batch_index` | batch ingest dispatcher | `ref_name?: string` | Tags all indexed items; enforces BR-01..BR-04; rejects entire item with structured error if `scope === 'SHARED'` |
| `mem_search` | `dispatchers/search.ts`, `definitions/search.ts` | `ref_name?: string` | Active-ref filter + explicit `NULL` fallback; output/metadata exposes `refFallbackUsed: boolean` |
| `mem_generate` | `dispatchers/generate.ts` | `ref_name?: string` | Uses branch-isolated retrieval stack (UC-03) and propagates `refFallbackUsed` |

<!-- TA enrichment -->
### 6.5 Integration Requirements & Implementation Pseudocode (TypeScript)

#### 6.5.1 NULL-Safe Upsert — SQLite & PostgreSQL (`UC-02`, `BR-04`)

Standard SQL UNIQUE constraints treat `NULL != NULL`. Both engines **must** handle `NULL` on **both** `project_id` and `ref_name`:

```ts
// Pseudocode for MemoryEngineCrud.insert() — backend/src/modules/memory/engine/crud.ts
async function upsertKnowledgeEntry(db: DatabaseAdapter, entry: EntryInput): Promise<number> {
  const refName = entry.ref_name ?? null;
  const projectId = entry.project_id ?? null;
  const hasSource = entry.source != null && entry.source.length > 0;

  if (!hasSource) {
    return insertRow(db, { ...entry, project_id: projectId, ref_name: refName });
  }

  if (db.getEngine() === 'postgresql') {
    // Preferred (PG >= 15): partial unique index with NULLS NOT DISTINCT:
    //   CREATE UNIQUE INDEX IF NOT EXISTS uq_ke_proj_ref_source
    //   ON knowledge_entries (project_id, ref_name, source)
    //   NULLS NOT DISTINCT WHERE source IS NOT NULL;
    // Fallback (PG < 15): COALESCE sentinel unique index:
    //   ON knowledge_entries (COALESCE(project_id, ''), COALESCE(ref_name, ''), source)
    //   WHERE source IS NOT NULL;
    return db.transactionAsync(async () => {
      const existing = await db.getAsync<{ id: number }>(
        `SELECT id FROM knowledge_entries
         WHERE source = $1
           AND project_id IS NOT DISTINCT FROM $2
           AND ref_name   IS NOT DISTINCT FROM $3
         FOR UPDATE`,
        [entry.source, projectId, refName],
      );
      if (existing) {
        await updateEntryRow(db, existing.id, entry, projectId, refName);
        return existing.id;
      }
      return insertRow(db, { ...entry, project_id: projectId, ref_name: refName });
    });
  }

  // SQLite: NULL-safe `IS` operator inside a write transaction
  return db.transactionAsync(async () => {
    const existing = await db.getAsync<{ id: number }>(
      `SELECT id FROM knowledge_entries
       WHERE source = ? AND project_id IS ? AND ref_name IS ?`,
      [entry.source, projectId, refName],
    );
    if (existing) {
      await updateEntryRow(db, existing.id, entry, projectId, refName);
      return existing.id;
    }
    return insertRow(db, { ...entry, project_id: projectId, ref_name: refName });
  });
}
```
> **Note:** Chunk replacement (`deleteChunksForEntry` → `insertChunkRows`) runs inside the **same** transaction so a mid-write failure rolls back both entry and chunks atomically.

#### 6.5.2 Retrieval Preference + Explicit NULL Fallback (`UC-03`, `BR-05`, `BR-16`)

```ts
// Pseudocode for branch-isolated retrieval (shared by legacy, HybridSearchService, CRAG)
async function searchWithRefFallback(
  engine: MemoryEngine,
  query: string,
  scopeCtx: ScopeContext,
  activeRef: string | null,
  opts: SearchOptions,
): Promise<{ results: SearchResult[]; refFallbackUsed: boolean }> {
  // Legacy caller (no activeRef): preserve existing shared/default behavior
  if (activeRef === null) {
    const results = await engine.search(query, { ...opts, scopeCtx, refFilter: { mode: 'legacy' } });
    return { results, refFallbackUsed: false };
  }

  // Pass 1: strict active ref match (NEVER matches other non-NULL branches)
  // SQL predicate: project_id = ? AND archived = 0 AND ref_name = ? (+ user_id scope)
  const branchHits = await engine.search(query, {
    ...opts, scopeCtx, refFilter: { mode: 'exact', refName: activeRef },
  });
  if (branchHits.length > 0) {
    return { results: branchHits, refFallbackUsed: false };
  }

  // Pass 2: explicit fallback ONLY to ref_name IS NULL (preserving user_id isolation)
  // SQL predicate: project_id = ? AND archived = 0 AND ref_name IS NULL (+ user_id scope)
  const fallbackHits = await engine.search(query, {
    ...opts, scopeCtx, refFilter: { mode: 'null-only' },
  });
  return { results: fallbackHits, refFallbackUsed: true };
}
```

#### 6.5.3 3-Tier Merge Verification (`UC-09`, `BR-10`)

```ts
interface MergeVerificationResult {
  mergeStatus: 'merged' | 'unverified';
  verificationSource: 'git-remote' | 'client-git' | 'manual-override';
  mergeCommitSha: string | null;
  mergedAt: string | null;
  prUrl: string | null;
  checkedBy: string | null;
}

async function verifyMerge(req: FinalizeRequest, actorId: string): Promise<MergeVerificationResult> {
  // Tier 1: Git Remote API (5s timeout, no local disk access)
  const remote = await tryGitRemoteVerify(req.projectId, req.refName, req.mergedInto, { timeoutMs: 5000 });
  if (remote?.merged === true) {
    return {
      mergeStatus: 'merged', verificationSource: 'git-remote',
      mergeCommitSha: remote.mergeCommitSha ?? null, mergedAt: remote.mergedAt ?? null,
      prUrl: remote.prUrl ?? null, checkedBy: null,
    };
  }

  // Tier 2: Client/Extension git evidence (`git merge-base --is-ancestor`)
  if (req.evidence?.mergeCheck === 'ancestor') {
    return {
      mergeStatus: 'merged', verificationSource: 'client-git',
      mergeCommitSha: req.evidence.mergeCommitSha ?? req.commitSha ?? null,
      mergedAt: null, prUrl: null, checkedBy: actorId,
    };
  }

  // Tier 3: Unverified — UI shows amber warning banner + requires exact ref_name input + checkbox
  return {
    mergeStatus: 'unverified', verificationSource: 'manual-override',
    mergeCommitSha: req.commitSha ?? null, mergedAt: null, prUrl: null, checkedBy: actorId,
  };
}
```

#### 6.5.4 Idempotent Finalize Transaction & Post-Commit Retention Hook (`UC-06`, `BR-07`, `BR-08`, `BR-12`)

```ts
async function finalizeRef(db: DatabaseAdapter, req: FinalizeRequest, actor: AuthPrincipal) {
  // 1. Authz FIRST (applies identically to dryRun: true and dryRun: false)
  await assertFinalizeAuthorized(db, req.projectId, req.refName, actor);

  // 2. Idempotency-Key replay check (when dryRun: false and header present)
  if (!req.dryRun && req.idempotencyKey) {
    const replay = await findFinalizeByIdempotencyKey(db, req.idempotencyKey, req.payloadHash);
    if (replay) return { ...replay, idempotentReplay: true };
  }

  // 3. 3-tier merge verification
  const verification = await verifyMerge(req, actor.id);

  // 4. Compute exact X / Y / Z counts (SELECT only)
  const plan = await computeFinalizePlan(db, req.projectId, req.refName);
  if (req.dryRun) {
    return { dryRun: true, ...plan, ...verification, auditId: null, snapshotRetention: null };
  }

  if (verification.mergeStatus === 'unverified' && req.override !== true) {
    throw new HttpError(409, 'KB_MERGE_NOT_VERIFIED', 'Branch merge could not be verified.');
  }

  // 5. Single atomic transaction: supersede -> promote -> archive -> audit (NEVER touch ref_name IS NULL)
  const auditId = await db.transactionAsync(async () => {
    const y = await supersedeMatchingProjectEntries(db, req.projectId, plan.promoteSources);
    const x = await promoteWorkspaceEntriesToProject(db, req.projectId, req.refName, plan.promoteIds);
    const z = await archiveRemainingWorkspaceEntries(db, req.projectId, req.refName); // WHERE ref_name = ? AND scope = 'WORKSPACE' AND archived = 0
    return insertFinalizeAudit(db, {
      projectId: req.projectId, refName: req.refName, mergedInto: req.mergedInto,
      actor: actor.id, triggerSource: req.triggerSource ?? 'api',
      verificationSource: verification.verificationSource, mergeStatus: verification.mergeStatus,
      mergeCommitSha: verification.mergeCommitSha, mergedAt: verification.mergedAt,
      prUrl: verification.prUrl, checkedBy: verification.checkedBy,
      override: Boolean(req.override), promoteCount: x, supersedeCount: y, archiveCount: z,
      idempotencyKey: req.idempotencyKey ?? null,
    });
  });

  // 6. Post-commit best-effort snapshot retention hook (wire only — NEVER modify snapshot-retention.ts)
  let snapshotRetention: { status: 'ok' | 'warning'; deletedSnapshots?: number } = { status: 'ok', deletedSnapshots: 0 };
  try {
    const res = await runSnapshotRetention(db);
    snapshotRetention = { status: 'ok', deletedSnapshots: res.deletedSnapshots };
  } catch (err) {
    logger.warn({ err, projectId: req.projectId, refName: req.refName }, 'snapshot retention failed post-finalize');
    snapshotRetention = { status: 'warning' };
  }

  return { dryRun: false, idempotentReplay: false, ...plan, ...verification, auditId, snapshotRetention };
}
```

#### 6.5.5 Boot-Time Idempotent Schema Ensure (`SQLite` & `PostgreSQL`)

```ts
// Called inside applyIdempotentEnsures() (SQLite/engine) and ensurePostgresIndexSchema() (PG)
async function ensureRefIsolationSchema(db: DatabaseAdapter): Promise<void> {
  if (db.getEngine() === 'postgresql') {
    await db.execAsync('ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS ref_name TEXT');
    await db.execAsync('ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ DEFAULT NULL');
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name)');
    await db.execAsync('ALTER TABLE knowledge_chunk ADD COLUMN IF NOT EXISTS ref_name TEXT');
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)');
    await db.execAsync(POSTGRES_FINALIZE_AUDIT_DDL); // CREATE TABLE IF NOT EXISTS kb_ref_finalize_audit ...
    return;
  }

  // SQLite: duplicate-column guard matching migrateProjectId() convention
  await addColumnIfMissingSqlite(db, 'knowledge_entries', 'ref_name TEXT');
  await addColumnIfMissingSqlite(db, 'knowledge_entries', 'archived_at TEXT DEFAULT NULL');
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name)');
  await addColumnIfMissingSqlite(db, 'knowledge_chunk', 'ref_name TEXT');
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)');
  await db.execAsync(SQLITE_FINALIZE_AUDIT_DDL);
}

async function addColumnIfMissingSqlite(db: DatabaseAdapter, table: string, columnDef: string): Promise<void> {
  try {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('duplicate column')) throw err;
  }
}
```

---

## 7. UI Specifications (Admin Fallback & Mandatory Confirm Dialog)

> **Note:** Phase 2b (`ui-agent`) may produce polished wireframes/mockups if requested. The table below specifies the required functional elements and behavior per Story 7(d) and Story 10.

### 7.1 Screen: Admin Active Refs List ("Promote & Clean")

| No. | Element | Type | Required | Behavior | Validation |
|-----|---------|------|----------|----------|------------|
| 1 | Project selector | Dropdown | Yes | Filters `GET /api/kb/refs/active?projectId=...` | Non-empty `projectId` |
| 2 | Active Refs table | Table | Auto | Columns: `ref_name`, `WORKSPACE entries`, `Archived`, `Owner`, `Last updated`, `Snapshot`, `Action` | Excludes `ref_name IS NULL` personal notes |
| 3 | "Promote & Clean" button (per row) | Button | Yes | Opens Mandatory Confirm Dialog (§7.2) for selected `ref_name` | Enabled only for branch owner or admin (`KB_MANAGE`/`RBAC_MANAGE`) |
| 4 | Empty state | Text | Auto | Displays "No active feature-branch refs for this project" when list is empty | — |

### 7.2 Modal: Mandatory Finalize Confirm Dialog

| No. | Element | Type | Required | Behavior | Validation |
|-----|---------|------|----------|----------|------------|
| 1 | Dry-run preview panel | Read-only summary | Auto | On dialog open, auto-calls `POST /api/kb/refs/finalize` with `dryRun: true`; renders exact counts: **X** promote, **Y** supersede, **Z** archive | Blocks Confirm until preview succeeds |
| 2 | Merge status badge | Badge | Auto | Green **Merged** (`git-remote` / `client-git`) or Amber **Unverified** (`manual-override` required) | Derived from server verification response |
| 3 | Evidence details | Label group | No | Displays `verificationSource`, `mergeCommitSha`, `mergedAt`, `prUrl`, `checkedBy` when available | Read-only |
| 4 | Unverified warning banner | Alert (amber) | Conditional | Shown only when badge = **Unverified**; explains that merge could not be verified automatically | — |
| 5 | Confirm checkbox | Checkbox | Yes | "I confirm this branch has been merged into `<mergedInto>`" | Must be checked to enable Confirm |
| 6 | Typed `ref_name` input | Text Input | Conditional | Shown and required **only** when badge = **Unverified** | Exact case-sensitive match (`input === refName`, no trim) |
| 7 | Confirm button | Primary Button | Yes | Calls `POST /api/kb/refs/finalize` (`dryRun: false`, `override: true` if Unverified); shows spinner during request; displays audit summary on success | Disabled until preview loaded AND checkbox checked AND (if Unverified) exact `ref_name` typed |
| 8 | Cancel button | Secondary Button | Yes | Closes dialog without any write | Always enabled |

---

## 8. Error Handling & Edge Cases

| Code / Scenario | HTTP / Level | User-Facing Message | System Behavior |
|-----------------|-------------|---------------------|-----------------|
| `KB_DIRECT_SHARED_INGEST_FORBIDDEN` | `400` / Error | "Direct ingest into SHARED scope is not allowed. Ingest to WORKSPACE/PROJECT and use the promotion queue." | Rejects request before DB write (BR-03). |
| `KB_UPSERT_CONFLICT` | `409` / Error | "Failed to replace existing entry for this source and branch." | Transaction rolled back; logs entry id + `(project_id, ref_name, source)`. |
| `KB_FINALIZE_UNAUTHORIZED` | `401` / Error | "Authentication required." | Rejects before authz/dry-run/write. |
| `KB_FINALIZE_FORBIDDEN` | `403` / Error | "You do not have permission to finalize this branch." | Enforced for both `dryRun: true` and `dryRun: false`; logs actor + `ref_name` + reason (BR-09). |
| `KB_PROJECT_NOT_FOUND` | `404` / Error | "Project not found." | No side effects. |
| `KB_MERGE_NOT_VERIFIED` | `409` / Warning | "Branch merge could not be verified. Confirm with override to proceed." | Returned when `dryRun: false`, merge is unverified, and `override !== true` (BR-10). |
| Retention failure post-publish / post-finalize | `200` / Warning | "Index/finalize succeeded; snapshot cleanup will retry later." | Logs warning; never rolls back committed finalize or published index (BR-07). |
| Detached HEAD / no git repo in extension | N/A / Info | Silent fallback | Extension omits `ref_name`; backend applies legacy `NULL` semantics (BR-15). |
| Finalize on ref with 0 `WORKSPACE` rows | `200` / Info | "Nothing to promote or archive (0 changes)." | Idempotent no-op. |
| Personal notes (`ref_name IS NULL`) during finalize/cleanup | N/A / Safety | Never shown in Active Refs list | Explicitly excluded from all finalize `UPDATE`/`DELETE` predicates (BR-12). |
| Pre-existing duplicate `repository_id` rows | N/A / Migration | Logged once during reconciliation | Idempotent migration picks canonical row and repoints children (BR-06). |
| Concurrent re-ingest of same `(P, R, S)` | N/A / DB | Transparent to caller | Serialized/atomic upsert; final state is 1 row + 1 chunk set (BR-04). |

---

## 9. Non-Functional Requirements & Traceability Matrix

### 9.1 Non-Functional Requirements

| Category | Target / Requirement | Verification Method |
|----------|----------------------|---------------------|
| Backward Compatibility | `ref_name` optional everywhere; legacy rows (`ref_name IS NULL`) continue working | Temp SQLite tests omitting `ref_name` |
| Idempotency | All boot DDL (`IF NOT EXISTS`) and `POST /api/kb/refs/finalize` safe to re-run; `dryRun: true` performs 0 writes | Double-run tests asserting identical DB state / row counts |
| Data Safety | Testing restricted to SQLite (`makeTempDb()`), `sa4e_db_test`, `sa4e_db_uat`; never destructive on `sa4e_db` | Code review + CI test harness |
| Performance | Ref-scoped retrieval uses `idx_ke_project_ref` / `idx_kc_project_ref` (no full-table scan for ref filter) | `EXPLAIN QUERY PLAN` / `EXPLAIN` check in QA |
| Code Quality | New/modified `.ts` files ≤ 200 lines; no hardcoded branch names, project IDs, or workflow names | Code review + static check |
| Boundary Compliance | `extension/package.json` = `1.56.0`; `npm run test:boundaries` passes | Automated test gate |
| Auditability | 100% of executed finalize operations write an immutable `kb_ref_finalize_audit` record | Integration test asserting audit row fields |
| Security | Authz enforced before dry-run/write; no local git directory reads on backend; `user_id` isolation preserved on fallback | Authz matrix + cross-user leakage test |

<!-- TA enrichment -->
**Quantified SLA & Bounds Targets (TA Enrichment):**

| Metric | Target | Notes |
|--------|--------|-------|
| `mem_search` ref-filtered overhead (index hit) | `< 15 ms` p95 added latency (lexical); `< 300 ms` p95 total (hybrid 3-leg) | Measured with `idx_ke_project_ref` / `idx_kc_project_ref` on 50k entries |
| `GET /api/kb/refs/active` | `< 200 ms` p95 (up to 500 refs/project) | Uses `idx_ke_project_ref` grouping; excludes `ref_name IS NULL` |
| `POST /api/kb/refs/finalize` (`dryRun: true`) | `< 500 ms` p95 (excl. Tier-1 remote call) | SELECT-only count query |
| `POST /api/kb/refs/finalize` (`dryRun: false`) | `< 2,000 ms` p95 for ≤ 1,000 entries; transaction timeout `10 s` | Single atomic transaction; post-commit retention runs best-effort |
| Tier-1 Git Remote API timeout | `5,000 ms` hard timeout (1 retry on network reset, no retry on 4xx) | On timeout, falls through to Tier 2 or Tier 3 (`unverified`) |
| `POST /api/kb/refs/reconcile` throughput | Max `50` candidate refs per request | Prevents long-running HTTP requests; remaining refs processed on next sweep |
| Retention bounds (`runSnapshotRetention`) | `keepReady = 2` READY snapshots/project; `staleBuildingHours = 24 h` | Active `repository_ref_index_state` pointers always protected |
| Archived `WORKSPACE` grace period | Default `7 days` (configurable, min `1 day`) | Hard-delete runs in scheduled/reconciliation cleanup only |
| `Idempotency-Key` retention window | `24 h` minimum | Stored on `kb_ref_finalize_audit.idempotency_key` |

### 9.2 Traceability Matrix (`STORY → UC → BR`)

| BRD Story | Priority | FSD Use Case | Business Rules | Primary Diagram |
|-----------|----------|--------------|----------------|-----------------|
| STORY 1 | MUST HAVE | UC-01 | BR-01, BR-02, BR-03, BR-13, BR-15 | `sequence-ingest-retrieve.png`, `state-ref-lifecycle.png` |
| STORY 2 | MUST HAVE | UC-02 | BR-04 | `sequence-ingest-retrieve.png`, `state-ref-lifecycle.png` |
| STORY 3 | MUST HAVE | UC-03 | BR-05, BR-15, BR-16 | `sequence-ingest-retrieve.png` |
| STORY 4 | MUST HAVE | UC-04 | BR-06 | `system-context.png` |
| STORY 5 | MUST HAVE | UC-05 | BR-07 | `system-context.png`, `sequence-finalize.png` |
| STORY 6 | MUST HAVE | UC-06 | BR-08, BR-12 | `sequence-finalize.png`, `state-ref-lifecycle.png` |
| STORY 7 | MUST HAVE | UC-07 | BR-08, BR-12 | `system-context.png`, `sequence-finalize.png` |
| STORY 8 | MUST HAVE | UC-08 | BR-09 | `sequence-finalize.png` |
| STORY 9 | MUST HAVE | UC-09 | BR-10, BR-13 | `sequence-finalize.png` |
| STORY 10 | MUST HAVE | UC-10 | BR-11, BR-13 | `sequence-finalize.png` |
| STORY 11 | SHOULD HAVE | UC-11 | BR-14, BR-15 | `system-context.png`, `sequence-ingest-retrieve.png` |

---

## 10. Appendix

### 10.1 Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | System Context — Branch / Worktree RAG Isolation | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) |
| 2 | Sequence — Branch-Isolated Ingest & Retrieval | [sequence-ingest-retrieve.png](diagrams/sequence-ingest-retrieve.png) | [sequence-ingest-retrieve.drawio](diagrams/sequence-ingest-retrieve.drawio) |
| 3 | Sequence — Finalize on Merge (Authz, 3-Tier Verify, Dry-Run, Confirm & Audit) | [sequence-finalize.png](diagrams/sequence-finalize.png) | [sequence-finalize.drawio](diagrams/sequence-finalize.drawio) |
| 4 | State Diagram — Ref & Knowledge Entry Scope Lifecycle | [state-ref-lifecycle.png](diagrams/state-ref-lifecycle.png) | [state-ref-lifecycle.drawio](diagrams/state-ref-lifecycle.drawio) |

### 10.2 Change Log from BRD

- Added proposed `archived_at` column on `knowledge_entries` (Section 5.1) to track grace-period expiration deterministically without relying on `updated_at`. To be confirmed in Phase 3 TDD.
- Formalized `kb_ref_finalize_audit` schema (Section 5.5) and `GET /api/kb/refs/active` / `POST /api/kb/refs/reconcile` draft endpoints (Sections 6.2–6.3) to support Triggers (c) and (d).
- Formalized `KB_MERGE_NOT_VERIFIED` (`409`) response when `dryRun: false` is called on an unverified ref without `override: true`.
- Removed duplicate Mermaid blocks from BRD §2.1 to comply with the project **Draw.io Only** rule.

<!-- TA enrichment -->
### 10.3 Open Issues & Technical Decisions for SA (Phase 3 TDD)

| ID | Issue / Decision | Options / TA Recommendation | Owner | Target Phase / Date |
|----|------------------|-----------------------------|-------|---------------------|
| **OI-01** | `ref_name` format mismatch: `snapshot-git-revision.ts` returns `refs/heads/SA4E-445`, whereas BRD/FSD examples use `SA4E-445`. | **Recommend:** Store short branch name without `refs/heads/` in `knowledge_entries` & `knowledge_chunk` **or** standardize on full ref everywhere, with a single shared helper in `backend/src/shared/`. Must keep exact casing (BR-13). | SA Agent | Phase 3 TDD (before Phase 5) |
| **OI-02** | PostgreSQL NULL-safe unique index strategy depends on server PG version. | **Recommend:** Check PG version in TDD: use `NULLS NOT DISTINCT` (PG ≥ 15) or `COALESCE(project_id, ''), COALESCE(ref_name, ''), source` partial unique index (works on all PG versions). | SA Agent | Phase 3 TDD |
| **OI-03** | Confirm proposed `archived_at` column on `knowledge_entries` (§5.1). | **Recommend:** Approve `archived_at` (`TEXT` / `TIMESTAMPTZ`) so grace-period cleanup (BR-12) never conflates unrelated `updated_at` edits with finalize archive time. | SA Agent | Phase 3 TDD |
| **OI-04** | `runSnapshotRetention()` takes no `refName` argument and executes `DELETE` statements across V6 PostgreSQL tables (e.g., `relationship_evidence`, `code_chunk_fts`). | **Confirm:** (a) How finalize deactivates the finalized ref's `repository_ref_index_state` row before calling `runSnapshotRetention(db)`; (b) whether `makeTempDb()` SQLite tests include V6 snapshot tables so retention tests run end-to-end without modifying `snapshot-retention.ts`. | SA Agent | Phase 3 TDD |
| **OI-05** | `repo_key` derivation when a repository has no `remote.origin.url` configured. | **Recommend:** `sha256(normalizeRemoteUrl(originUrl))` when remote exists; fallback `sha256(projectId + ':' + displayName)` (never absolute local path alone, to stay worktree-stable). | SA Agent | Phase 3 TDD |
| **OI-06** | `kb_ref_finalize_audit` immutability enforcement & `idempotency_key` unique index. | **Recommend:** Add partial unique index `uq_krfa_idempotency_key ON kb_ref_finalize_audit(idempotency_key) WHERE idempotency_key IS NOT NULL` and verify no UPDATE/DELETE API exists. | SA Agent | Phase 3 TDD |
| **OI-07** | `POST /api/kb/refs/reconcile` empty `activeRefs[]` guard & batch cap (`50` refs). | **Recommend:** Confirm `422 KB_RECONCILE_EMPTY_REFS` default guard and `allowEmptyActiveRefs` admin-only override. | SA Agent | Phase 3 TDD |
