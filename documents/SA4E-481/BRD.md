# Business Requirements Document (BRD)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG indexing by git branch / worktree (ref_name)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (ref_name) |
| Epic | SA4E-459 (Done) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Draft |
| Labels | branch-isolation, rag, sa4e-459 |
| Jira Status | In Progress |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create document from Jira ticket SA4E-481, epic SA4E-459, and binding design comments #12454 / #12455 |
| Peer Reviewer | Scrum Master – SDLC Orchestrator | Review document, confirm scope decisions |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | BA Agent | Initiate document — auto-generated from Jira ticket SA4E-481, epic SA4E-459, binding design comments #12454 and #12455 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

This change request introduces **git branch / worktree (ref_name) isolation** for the RAG (Retrieval-Augmented Generation) knowledge and code indexing pipeline of SDLC-Agents-4-Enterprise.

**Problem statement.** Today, document/KB indexing (tables `knowledge_entries`, `knowledge_chunk`) is scoped only by `(project_id, user_id)` with no discriminator for the git branch, worktree, or ref a document was authored on. Code indexing (`code_index_snapshot`) can create duplicate `repository_id` rows for the same `project_id` and retains snapshots of stale branches. As developers work across multiple branches and worktrees, RAG retrieval mixes old documents and symbols from different branches, producing contradictory answers and degrading answer quality.

**In scope (binding scope decision from Scrum Master):**

1. **Backend (primary scope)** — all of the following:
   - Schema: `ref_name` (nullable, optional) column + supporting index on `knowledge_entries` and `knowledge_chunk`; idempotent DDL (`IF NOT EXISTS`) wired into boot migrations for both PostgreSQL and SQLite.
   - Default scope on ingest: everything produced on a feature branch (BRD, FSD, TDD, UG, ADR, drafts, Temp KB tkb-N, code index) lands in **WORKSPACE** scope tagged with its `ref_name`. Only documents/code on the default/release branch (main/master) — or artifacts that have been approved / gate-passed — land in **PROJECT** scope. Direct ingest into **SHARED** is forbidden; PROJECT→SHARED always goes through human-in-the-loop promotion (suggestion queue + 1-click Admin Approve + audit log + secret/PII check).
   - NULL-safe upsert keyed on `(project_id, ref_name, source_path)` so re-indexing **replaces** the previous version instead of duplicating it.
   - Retrieval filter: prefer entries matching the active `ref_name`, with an explicit, controlled fallback to shared/default-branch entries (ref_name IS NULL) when the active ref has no match — never silently mixing other branches.
   - Canonical `repository_id` dedupe keyed on `(project_id, repo_key)` so branch switches reuse one canonical repository identity.
   - Snapshot retention wiring: obsolete code-index snapshots after a ref is finalized are queued into the existing `runSnapshotRetention()` service (commit 8ddf70d2 — already implemented; wire only, never modify).
   - Single idempotent finalize service: `POST /api/kb/refs/finalize` with payload `{ projectId, refName, mergedInto: "main", commitSha?, dryRun? }`.
   - Authorization model, 3-tier merge verification, and audit trail for finalize operations.
2. **Extension (secondary scope, thin pass-through)** — resolve the active git branch/worktree (`ref_name`) and pass it through to ingest calls (`mem_ingest`, `mem_ingest_file`, `kb_batch_index`), retrieval calls (`mem_search`, `mem_generate`), and code-index requests. Extension `package.json` version stays **1.56.0**; any extension change must pass `npm run test:boundaries`.
3. **Finalize triggers** (all call the same idempotent service): (a) CI/GitHub Actions on PR merge into main/master (primary); (b) Extension/SDLC workflow on release-versioning merge or Jira ticket → Done; (c) Reconciliation safety net (extension reports `activeRefs[]`, or `git merge-base --is-ancestor` check; missing/merged branches get archived with a grace period); (d) Admin UI manual fallback (list of active ref_name groups + dry-run preview + "Promote & Clean" button).

**Business goals (measurable):**

| # | Goal | Success Metric |
|---|------|----------------|
| G1 | Eliminate cross-branch contamination in RAG retrieval | 100% of retrieval evaluation queries on a feature branch return only entries from the same ref_name (or the explicit NULL-fallback set); zero entries from other feature branches in results |
| G2 | Re-index replaces, never duplicates | After N re-ingests of the same `source_path` on the same ref, row count for that `(project_id, ref_name, source_path)` tuple stays at 1 (entries) / 1 chunk-set (chunks); no unbounded growth |
| G3 | One canonical repository identity per repo | After arbitrary branch switches, `SELECT COUNT(*) ... GROUP BY project_id, repo_key HAVING COUNT(DISTINCT repository_id) > 1` returns 0 rows; stale-branch snapshots no longer accumulate |
| G4 | Bounded snapshot storage | Per project, only the newest `keepReady=2` READY snapshots survive retention; active ref index-state pointers are never deleted |
| G5 | Deterministic, idempotent finalize | Calling `POST /api/kb/refs/finalize` twice with the same payload produces identical final DB state (no double-promote, no double-archive); dryRun:true produces zero writes |
| G6 | Full auditability | 100% of finalize operations produce an audit record containing actor, ref_name, mergedInto, verificationSource (git-remote / client-git / manual-override), mergeCommitSha (when available), and promote/supersede/archive counts |

### 1.2 Out of Scope

1. **Bumping the extension version** — `extension/package.json` must remain 1.56.0.
2. **Modifying `backend/src/engine/db/snapshot-retention.ts`** — `runSnapshotRetention()` (commit 8ddf70d2) is already implemented; this ticket only wires it.
3. **Hardcoded branch names, project IDs, or workflow definitions** — default/release branch (main/master) and grace-period values must be configurable, not hardcoded.
4. **Direct SHARED ingest from any branch** — PROJECT→SHARED promotion via human-in-the-loop suggestion queue already exists as a concept; this ticket does not build new SHARED-promotion UI beyond what finalize requires.
5. **Changes to unrelated subsystems** (UI screens other than the Admin finalize fallback, non-RAG modules, frontend webviews beyond pass-through).
6. **Production database manipulation** — all testing happens on SQLite / `sa4e_db_test` / `sa4e_db_uat`; never destructive on production DB `sa4e_db`.

### 1.3 Preliminary Requirement

The following inherited work must be **preserved (not reverted)** and completed before dependent stories can be implemented:

1. **Uncommitted DDL in the working tree** (must be kept and finished):
   - `backend/src/modules/memory/schema/tables.ts` — `ref_name TEXT` added to `knowledge_entries` (SQLite DDL).
   - `backend/src/modules/memory/schema/indexes.ts` — `idx_ke_project_ref` on `knowledge_entries(project_id, ref_name)`.
   - `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` — `ref_name TEXT` added to `knowledge_chunk` (PG CREATE TABLE).
2. **Commit 33c37690** — `fix(SA4E-481): support WORKSPACE scope transitions in promoteEntry/demoteEntry` (already on branch SA4E-445).
3. **Commit 8ddf70d2** — `runSnapshotRetention()` in `backend/src/engine/db/snapshot-retention.ts` (keeps newest `keepReady=2` READY snapshots per project, protects active `repository_ref_index_state` pointers) — exists but not yet wired.
4. **Migration 010 chunk store** — `knowledge_chunk` table is created by migration 010 (CLI-only today); boot-time idempotent ensure must be added for both PG and SQLite.
5. **Branch context** — all work continues on branch `SA4E-445` (per SM directive); no new branch is created.
6. **Test kit** — `backend/src/__tests__/sa4e-testkit.ts` `makeTempDb()` (temp SQLite) is the sanctioned way to write isolation tests without touching real DBs.

---

## 2. Business Requirements

### 2.1 High Level Process Map

The end-to-end process spans four phases: **(1) Isolated ingest** — every document/KB/code-index artifact is tagged with the active git `ref_name` and lands in WORKSPACE scope when produced on a feature branch, or PROJECT scope when produced on the default/release branch (or approved/gate-passed). **(2) Isolated retrieval** — search/generate requests filter by the caller's active `ref_name`, falling back explicitly to shared (ref_name IS NULL) content only. **(3) Finalize on merge** — when a branch is merged into main/master, one of four triggers invokes the single idempotent finalize service, which promotes WORKSPACE→PROJECT (superseding prior PROJECT rows for the same source), archives leftover WORKSPACE entries tagged with the ref (never touching personal notes with ref_name IS NULL), and queues obsolete code-index snapshots into `runSnapshotRetention()`. **(4) Grace-period cleanup** — archived WORKSPACE rows for merged/deleted branches are hard-deleted after a configurable grace period (e.g., 7 days).

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

### 2.2 List of User Stories / Use Cases

| # | Story / Use Case / Epic | Priority | Source Ticket |
|---|-------------------------|----------|---------------|
| 1 | As a developer working on a feature branch, I want all documents and knowledge entries I ingest to be automatically tagged with my active git ref_name and scoped to WORKSPACE, so that my branch's RAG content never contaminates other branches | MUST HAVE | SA4E-481 |
| 2 | As a developer, I want re-ingesting the same document on the same branch to replace the previous indexed version instead of creating duplicates, so that retrieval never returns stale contradicted copies of my own docs | MUST HAVE | SA4E-481 |
| 3 | As a developer querying RAG from a feature branch, I want retrieval to prefer my branch's entries with an explicit fallback to shared/default-branch content, so that answers are grounded in current-branch context and never mix symbols/docs from unrelated branches | MUST HAVE | SA4E-481 |
| 4 | As a developer switching branches or worktrees, I want code indexing to reuse one canonical repository identity per (project_id, repo_key), so that branch switches do not spawn duplicate repository_id rows or stale snapshots | MUST HAVE | SA4E-481 |
| 5 | As a platform maintainer, I want obsolete code-index snapshots to be cleaned by the existing retention service after a ref is finalized, without ever deleting snapshots that active refs still point to, so that storage stays bounded while live retrieval keeps working | MUST HAVE | SA4E-481 |
| 6 | As a platform maintainer, I want a single idempotent finalize service (POST /api/kb/refs/finalize) that promotes merged-branch WORKSPACE entries to PROJECT, archives the rest, and schedules cleanup after a grace period, so that branch finalization is deterministic and safe to re-run | MUST HAVE | SA4E-481 |
| 7 | As a team member, I want finalize to be triggered automatically by CI on PR merge, by the extension/SDLC workflow on release merge or Jira Done, by a reconciliation safety net, and manually by admins, so that ref cleanup never depends on a single fragile trigger | MUST HAVE | SA4E-481 |
| 8 | As a branch owner, I want to Promote & Clean only my own branches, while admins (KB_MANAGE / RBAC_MANAGE) can finalize any branch including orphaned ones, and everyone else gets 403, so that finalize authority matches ownership without blocking admins | MUST HAVE | SA4E-481 |
| 9 | As an admin finalizing a branch, I want the backend to verify merge status via a 3-tier scheme (Git Remote API, local/extension git evidence, explicit manual override with Unverified badge), so that promotion decisions are evidence-based even when the backend has no disk access to my repo | MUST HAVE | SA4E-481 |
| 10 | As an operator running finalize, I want a mandatory confirm dialog (dry-run preview, merge-status badge, exact promote/supersede/archive counts, required checkbox, typed ref_name when Unverified) plus a full audit record, so that no irreversible cleanup happens by accident | MUST HAVE | SA4E-481 |
| 11 | As an extension user, I want the VS Code extension to resolve my active git branch/worktree and pass ref_name through to ingest, retrieval, and code-index requests without any other behavior change, so that isolation works transparently while the extension stays at version 1.56.0 | SHOULD HAVE | SA4E-481 |

---

### 2.3 Details of User Stories

---

#### Business Flow

**Step 1:** A developer (or agent) works on a feature branch, e.g. `SA4E-445`. The extension (or backend) resolves the active git branch/worktree name as `ref_name` (reusing the `git symbolic-ref HEAD` resolution pattern already present in `snapshot-git-revision.ts`).

**Step 2:** Every document/KB artifact produced on the feature branch (BRD, FSD, TDD, UG, ADR, drafts, Temp KB tkb-N, code index) is ingested with scope **WORKSPACE** and tagged with that `ref_name`. Only content ingested on the default/release branch (main/master) — or artifacts explicitly approved / gate-passed — is ingested as **PROJECT** scope. There is **no direct ingest path into SHARED**; PROJECT→SHARED always flows through the human-in-the-loop suggestion queue (1-click Admin Approve + audit log + secret/PII check).

**Step 3:** Each ingest performs a **NULL-safe upsert** keyed on `(project_id, ref_name, source_path)`. Re-ingesting the same source on the same ref replaces the previous entry/chunk rows instead of inserting duplicates. Because SQL unique indexes do not treat NULL as equal, rows with `ref_name IS NULL` must never rely on the unique index for conflict detection — the upsert logic handles NULL explicitly (check-then-update/insert pattern, matching the existing SQLite insert() behavior in `engine/crud.ts`).

**Step 4:** Retrieval requests (`mem_search`, `mem_generate`, hybrid legs) carry the caller's active `ref_name`. The search filter prefers entries whose `ref_name` matches; when the active ref yields no match for a query segment, retrieval falls back **explicitly** to shared/default-branch entries (`ref_name IS NULL`). Entries belonging to other feature branches are never mixed in.

**Step 5:** Code indexing resolves the canonical repository by `(project_id, repo_key)` — one `repository_id` per repository, reused across branch switches — instead of the current lookup by `(project_id, display_name)` which creates duplicates.

**Step 6:** A merge happens (PR into main/master, release-versioning merge, or Jira ticket → Done). A trigger fires — one of: (a) CI/GitHub Actions (primary), (b) extension/SDLC workflow, (c) reconciliation safety net, (d) admin manual. All triggers call the **same idempotent service** `POST /api/kb/refs/finalize` with payload `{ projectId, refName, mergedInto: "main", commitSha?, dryRun? }`.

**Step 7:** The finalize service (after authorization and merge verification pass, and after the mandatory confirm dialog for interactive runs): promotes WORKSPACE→PROJECT entries for that ref, superseding/archiving previous PROJECT rows for the same source; archives (archived=1) all remaining WORKSPACE entries tagged with that refName — **never touching personal notes with ref_name IS NULL**; queues obsolete code-index snapshots into `runSnapshotRetention()` (commit 8ddf70d2); writes a full audit record (actor, ref_name, mergedInto, verificationSource, mergeCommitSha, counts).

**Step 8:** After a configurable grace period (e.g., 7 days), archived WORKSPACE rows belonging to merged/deleted branches are hard-deleted. Snapshots still referenced by active `repository_ref_index_state` pointers are protected by retention and never deleted.

> **Note:** The backend must never assume local disk access to a user's git repository — merge verification uses the 3-tier scheme in Story 9. Finalize must be idempotent: repeated calls with the same payload produce the same final state, and `dryRun:true` performs zero writes.

---

#### STORY 1: Branch-isolated document & KB ingest with default WORKSPACE scope

> As a developer working on a feature branch, I want all documents and knowledge entries I ingest to be automatically tagged with my active git ref_name and scoped to WORKSPACE, so that my branch's RAG content never contaminates other branches.

**Requirement Details:**

1. Every ingest operation (`mem_ingest`, `mem_ingest_file`, `kb_batch_index`) accepts an optional `ref_name`. When omitted, the system resolves it from the active git branch/worktree (default-scope resolution, reusing the `git symbolic-ref HEAD` pattern from `engine/pipeline/snapshot-git-revision.ts`).
2. Default scope rule (binding, comment #12454): everything produced on a feature branch — BRD, FSD, TDD, UG, ADR, drafts, Temp KB entries (tkb-N), code index — is ingested as **WORKSPACE** scope tagged with its `ref_name`.
3. Only documents/code on the default/release branch (main/master), or artifacts that have been approved / gate-passed, are ingested as **PROJECT** scope.
4. There is no direct ingest into **SHARED**. PROJECT→SHARED is always human-in-the-loop: suggestion queue + 1-click Admin Approve + audit log + secret/PII check (existing mechanism; must not be bypassed by any new path).
5. Schema change: `ref_name` nullable column added to `knowledge_entries` and `knowledge_chunk`, with index `idx_ke_project_ref` on `knowledge_entries(project_id, ref_name)` and equivalent on `knowledge_chunk`.
6. The ingest insert path (`backend/src/modules/memory/engine/crud.ts` `insert()` ~L39, callers `dispatchers/ingest-entry-support.ts`, `dispatchers/ingest-file-pipeline.ts`) and the chunk persistence path (`backend/src/modules/memory/chunking/chunk-persistence.ts` `insertChunkRows`, `CHUNK_COLUMNS`) must thread `ref_name` through end-to-end.

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| ref_name | TEXT (nullable) | No | Git branch / worktree discriminator; NULL = shared / personal-notes / default-branch content | `SA4E-445`, `feature/rag-isolation`, `main` |
| scope | TEXT | Yes | Existing visibility scope; new value semantics WORKSPACE / PROJECT / SHARED | `WORKSPACE` |
| project_id | TEXT | Yes | Existing project discriminator (unchanged) | `sa4e` |
| archived | INTEGER/BOOL | Yes | Existing archive flag; set to 1 by finalize for leftover WORKSPACE rows | `1` |

**Acceptance Criteria:**

1. Given an ingest call on a feature branch with an active ref, When the entry is stored, Then `knowledge_entries.ref_name` equals the resolved ref_name and scope is WORKSPACE.
2. Given an ingest call on the default/release branch (main/master), When the entry is stored, Then scope is PROJECT (no WORKSPACE tagging for default-branch content).
3. Given an ingest attempt targeting SHARED scope directly from any ingest path, Then the system rejects it (SHARED only reachable via human-in-the-loop promotion).
4. Given the schema migration runs, Then `ref_name` exists and is nullable on both `knowledge_entries` and `knowledge_chunk` on both PostgreSQL and SQLite, and the index `(project_id, ref_name)` exists on both.
5. Given existing rows created before this change, Then they remain valid with `ref_name IS NULL` and behave as shared/default-branch content (backward compatible).

**Validation Rules:**

- `ref_name` is optional everywhere; no caller breaks when it is absent (backward compatibility is a hard constraint).
- ref_name values are never normalized/lowercased implicitly — exact git ref string is stored.
- No hardcoded branch names, project IDs, or workflow names in code; default-branch set (main/master) and grace period are configuration.

---

#### STORY 2: Re-index replaces previous version (NULL-safe upsert)

> As a developer, I want re-ingesting the same document on the same branch to replace the previous indexed version instead of creating duplicates, so that retrieval never returns stale contradicted copies of my own docs.

**Requirement Details:**

1. Upsert key is `(project_id, ref_name, source_path)` (source/source_path semantics per existing insert path). Re-ingesting the same source on the same ref **replaces** (updates) the existing entry and its chunk rows — it does not insert a second row.
2. **NULL-safety (critical):** SQL unique indexes do not treat NULL = NULL. Rows with `ref_name IS NULL` can never be detected as conflicts by a unique index alone. The upsert must handle NULL explicitly — e.g., PG: `ON CONFLICT` with a NULLS NOT DISTINCT unique index or an explicit pre-check; SQLite: the existing check-then-update/insert pattern from `crud.ts insert()`. Both backends must produce identical semantics.
3. Chunk rows for a replaced entry are deleted/replaced atomically with the entry update (no orphan chunks from the old version).
4. Applies to `knowledge_entries` and `knowledge_chunk` uniformly.

**Acceptance Criteria:**

1. Given an entry already exists for `(P, R, S)`, When the same source is ingested again on the same ref, Then exactly one entry row exists for that tuple and its content/chunks reflect the new version.
2. Given an entry exists with `ref_name IS NULL` for `(P, NULL, S)`, When the same source is ingested again without a ref, Then it is updated in place — no duplicate row is created (NULL does not self-conflict).
3. Given entries exist for `(P, R1, S)` and `(P, R2, S)` (two different refs), When either is re-ingested, Then the other ref's row is untouched (per-ref isolation of the upsert key).
4. Given an entry is replaced, Then no chunk rows from the previous version remain queryable for that source.
5. Given concurrent re-ingests of the same tuple, Then the final state is exactly one row with the latest content (no duplicates, no lost update).

**Error Handling:**

- Upsert conflict on a non-NULL tuple that violates an unexpected constraint: log with entry id + tuple, return structured error to caller; never silently drop the ingest.
- Chunk persistence failure mid-replace: transaction rolls back so the entry and its chunks stay consistent with the previous version.

---

#### STORY 3: Retrieval prefers active ref with explicit NULL fallback

> As a developer querying RAG from a feature branch, I want retrieval to prefer my branch's entries with an explicit fallback to shared/default-branch content, so that answers are grounded in current-branch context and never mix symbols/docs from unrelated branches.

**Requirement Details:**

1. Retrieval operations (`mem_search`, `mem_generate`, hybrid legs `VectorLeg`/`HybridSearchService`, scope predicate in `engine/MemoryEngineScopeTools.ts`, `engine/core.ts search()` + `buildSearchFilter`) accept the caller's active `ref_name`.
2. Filter semantics: return entries matching `(project_id, ref_name = active)` first; when the active ref has no match, fall back **explicitly** to `ref_name IS NULL` (shared/default-branch) entries. The fallback is deterministic and logged/observable — not a silent merge.
3. Entries tagged with a **different** ref_name are never returned for a query running under a different active ref. Cross-branch mixing is the defect this story eliminates.
4. Personal notes (`user_id`-scoped, ref_name IS NULL semantics preserved) keep current behavior — the fallback set must not leak one user's private notes to another (existing user_id scoping is preserved).

**Acceptance Criteria:**

1. Given entries tagged `feature/A` and `feature/B` exist, When a search runs with active ref `feature/A`, Then results contain only `feature/A` entries (plus NULL-fallback when A has no match), and zero `feature/B` entries.
2. Given the active ref has no matching entries for a query, When search runs, Then results fall back to ref_name IS NULL entries and the response indicates the fallback was used.
3. Given an entry was ingested without a ref (NULL) on the default branch, When a feature-branch query finds no ref match, Then that entry is retrievable via fallback.
4. Given ref_name is absent from the request (legacy caller), Then behavior is identical to pre-change retrieval over shared content (backward compatible).

---

#### STORY 4: Canonical repository_id dedupe by (project_id, repo_key)

> As a developer switching branches or worktrees, I want code indexing to reuse one canonical repository identity per (project_id, repo_key), so that branch switches do not spawn duplicate repository_id rows or stale snapshots.

**Requirement Details:**

1. Current defect: `engine/pipeline/snapshot-git-revision.ts` `upsertRepository()` looks up by `(project_id, display_name)`, which can create duplicate `repository_id` rows for the same project, and stale-branch snapshots are retained.
2. New behavior: repository identity is keyed on `(project_id, repo_key)` — one canonical `repository_id` per repository, reused across branch switches and worktrees.
3. `ensureGitRevision()` (which resolves refName via `git symbolic-ref HEAD`) is reused/extended so the resolved ref_name flows into snapshot metadata without duplicating repository rows.
4. Dedupe is backward-compatible: existing duplicate rows are reconciled to the canonical one (latest/authoritative wins) via idempotent migration logic — never destructive to production DB.

**Acceptance Criteria:**

1. Given code indexing runs on branch X then branch Y of the same repo, Then exactly one `repository_id` exists for that `(project_id, repo_key)` and both runs reference it.
2. Given a pre-existing duplicate repository row for the same `(project_id, repo_key)`, After the dedupe migration runs, Then one canonical row remains and references are consistent (no orphan snapshot pointers).
3. Given snapshots exist for multiple refs of the same repository, Then snapshot rows reference the canonical repository_id and carry their own ref_name discriminator.
4. Given the dedupe migration runs twice, Then the second run is a no-op (idempotent).

**Validation Rules:**

- repo_key derivation must be stable across worktrees of the same repository (e.g., remote URL based), never derived from the working-directory path alone.
- No hardcoded repository names or project IDs.

---

#### STORY 5: Post-index snapshot retention — bounded storage, active refs protected

> As a platform maintainer, I want obsolete code-index snapshots to be cleaned by the existing retention service after a ref is finalized, without ever deleting snapshots that active refs still point to, so that storage stays bounded while live retrieval keeps working.

**Requirement Details:**

1. `backend/src/engine/db/snapshot-retention.ts` `runSnapshotRetention()` already exists (commit 8ddf70d2): it keeps the newest `keepReady=2` READY snapshots per project and protects snapshots referenced by active `repository_ref_index_state` pointers. **This ticket only wires it — it must NOT modify the file.**
2. Wiring point: `engine/pipeline/snapshot-index-bridge.ts` `publishRefIndexState()` / `buildSnapshotFromIndex()` — after publishing ref index state, obsolete snapshots are queued into `runSnapshotRetention()`.
3. Finalize also queues obsolete code-index snapshots of the finalized ref into retention (Story 6).
4. Retention must never delete a snapshot that an active ref's index-state pointer still references, even if more than `keepReady` snapshots exist.

**Acceptance Criteria:**

1. Given 5 READY snapshots exist for a project with only 2 active refs, After retention runs, Then the newest 2 per active ref survive and obsolete ones are removed.
2. Given a snapshot is referenced by an active `repository_ref_index_state` pointer, After retention runs, Then that snapshot is preserved regardless of count.
3. Given finalize completes for a ref, Then that ref's obsolete snapshots are queued for retention (verified via snapshot count before/after in a temp SQLite DB).
4. Given `runSnapshotRetention()` file content, Then it is byte-identical to commit 8ddf70d2's implementation (no modifications in this ticket).

**Error Handling:**

- Retention failure after publish: log a warning; indexing result is still considered successful (retention is best-effort cleanup, never blocks index publication).

---

#### STORY 6: Single idempotent finalize service (WORKSPACE→PROJECT→SHARED lifecycle)

> As a platform maintainer, I want a single idempotent finalize service (POST /api/kb/refs/finalize) that promotes merged-branch WORKSPACE entries to PROJECT, archives the rest, and schedules cleanup after a grace period, so that branch finalization is deterministic and safe to re-run.

**Requirement Details:**

1. Endpoint: `POST /api/kb/refs/finalize`, payload `{ projectId, refName, mergedInto: "main", commitSha?, dryRun? }`. One service, called by all four triggers (Story 7).
2. Promotion: entries tagged `refName` in WORKSPACE scope are promoted to **PROJECT** scope; previous PROJECT rows for the same source are superseded/archived (same replace-not-duplicate semantics as Story 2, across scopes).
3. Archival: all remaining WORKSPACE entries tagged with `refName` are archived immediately (`archived=1`). **Personal notes with `ref_name IS NULL` are never touched** by any finalize operation.
4. Snapshots: obsolete code-index snapshots for the finalized ref are queued into `runSnapshotRetention()`.
5. Hard-delete: archived WORKSPACE rows of merged/deleted branches are hard-deleted after a configurable grace period (e.g., 7 days) — implemented as a scheduled/reconciliation step, never inline with the promote call.
6. Idempotency: calling finalize twice with the same payload yields identical final DB state (no double-promote, no double-archive, no orphan rows). `dryRun:true` returns exact planned counts (X promote, Y supersede, Z archive) with **zero writes**.
7. Scope lifecycle enforced end-to-end: WORKSPACE → PROJECT → SHARED, where SHARED is only reachable via human-in-the-loop approval (Story 1 rule 4).

**Data Fields (request payload):**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| projectId | string | Yes | Target project | `sa4e` |
| refName | string | Yes | Branch/worktree being finalized | `SA4E-445` |
| mergedInto | string | Yes | Target default/release branch | `main` |
| commitSha | string | No | Merge commit when known | `8ddf70d2...` |
| dryRun | boolean | No | Preview mode; default false | `true` |

**Acceptance Criteria:**

1. Given WORKSPACE entries tagged `R` and older PROJECT entries for the same sources, When finalize runs with `dryRun:false`, Then the R entries become PROJECT, the older PROJECT rows for those sources are superseded/archived, and counts match the dry-run preview.
2. Given WORKSPACE entries tagged `R` that were never approved for promotion, When finalize runs, Then they are archived (archived=1), not deleted inline.
3. Given personal notes with `ref_name IS NULL` exist for any user in the project, When finalize runs for any ref, Then zero NULL-ref rows are modified.
4. Given finalize is called twice with the identical payload, Then the second call reports zero remaining changes and the DB state is unchanged.
5. Given `dryRun:true`, Then the response contains exact counts (X promote, Y supersede, Z archive) and the database is provably unchanged (row hashes/counters identical before/after).
6. Given archived rows older than the grace period for a merged branch, When the cleanup step runs, Then they are hard-deleted; rows within the grace period survive.

**Error Handling:**

- Finalize fails mid-transaction: rollback; state remains as before; retry is safe (idempotent).
- refName with no WORKSPACE entries: finalize succeeds as a no-op with zero counts (not an error).
- Unknown projectId: structured 4xx error; no side effects.

---

#### STORY 7: Four finalize triggers, all calling the same idempotent service

> As a team member, I want finalize to be triggered automatically by CI on PR merge, by the extension/SDLC workflow on release merge or Jira Done, by a reconciliation safety net, and manually by admins, so that ref cleanup never depends on a single fragile trigger.

**Requirement Details:**

1. **Trigger (a) — CI / GitHub Actions (primary):** on PR merge into main/master, CI calls `POST /api/kb/refs/finalize`. No hardcoded workflow names in backend code.
2. **Trigger (b) — Extension / SDLC workflow:** on release-versioning merge, or when a Jira ticket transitions to Done, the extension calls the same endpoint.
3. **Trigger (c) — Reconciliation safety net:** the extension reports `activeRefs[]` (or the backend verifies via `git merge-base --is-ancestor` evidence); refs that are missing or already merged get archived with the grace period preserved. This catches branches whose merge was never observed by triggers (a)/(b).
4. **Trigger (d) — Admin UI manual fallback:** Admin UI lists active ref_name groups, offers a dry-run preview, and a "Promote & Clean" button that invokes the same service.
5. All four triggers are thin callers of the single service from Story 6 — no duplicated finalize logic anywhere.

**Acceptance Criteria:**

1. Given a PR merges into main/master and CI is configured, When the CI step runs, Then finalize is invoked for the merged ref with mergedInto=main and the merge commit sha when available.
2. Given a Jira ticket moves to Done via the SDLC workflow, When the workflow completes, Then finalize is invoked for the associated ref.
3. Given a branch was merged without CI observing it (missed trigger), When the reconciliation safety net runs, Then the ref is detected as merged/missing and archived per Story 6 rules (grace period intact).
4. Given an admin opens the ref management UI, Then active ref_name groups are listed with entry counts, a dry-run preview shows planned counts, and "Promote & Clean" executes finalize for the selected ref.
5. Given any trigger, Then exactly one code path implements finalize semantics (verified by code review: all triggers call the same service function).

---

#### STORY 8: Authorization — branch owner vs admin

> As a branch owner, I want to Promote & Clean only my own branches, while admins (KB_MANAGE / RBAC_MANAGE) can finalize any branch including orphaned ones, and everyone else gets 403, so that finalize authority matches ownership without blocking admins.

**Requirement Details:**

1. **Branch owner** — the user who owns the WORKSPACE entries of that ref_name — may run Promote & Clean for their own branch.
2. **Admin** — holder of `KB_MANAGE` or `RBAC_MANAGE` permission — may finalize **any** branch, including orphaned branches whose owner is unknown or inactive.
3. Any other user invoking finalize for a ref they neither own nor have admin rights on receives **HTTP 403** with a structured error; no side effects.
4. Ownership is determined from the WORKSPACE entries tagged with the ref_name (owner of those entries = branch owner); no separate ownership table is required for this ticket.
5. Authorization is checked **before** any promote/archive write, including in dryRun mode (dryRun respects the same authz).

**Acceptance Criteria:**

1. Given user U owns WORKSPACE entries tagged `R`, When U calls finalize for `R`, Then the call succeeds (or previews correctly with dryRun).
2. Given admin A (KB_MANAGE) calls finalize for any ref `R2` owned by another user, Then the call succeeds, including for orphaned refs.
3. Given user U2 (no ownership, no admin) calls finalize for `R`, Then the response is 403 and the database is unchanged.
4. Given an unauthenticated request, Then the response is 401 and the database is unchanged.
5. Given the authz check runs in dryRun mode, Then an unauthorized user still gets 403 (dryRun does not bypass authz).

**Error Handling:**

- 403 response includes: actor id, ref_name attempted, reason (not owner, no admin permission) — logged for audit but not leaked beyond what the caller may see.

---

#### STORY 9: 3-tier merge verification

> As an admin finalizing a branch, I want the backend to verify merge status via a 3-tier scheme (Git Remote API, local/extension git evidence, explicit manual override with Unverified badge), so that promotion decisions are evidence-based even when the backend has no disk access to my repo.

**Requirement Details:**

1. **Hard constraint:** the backend never assumes local disk access to a user's git repository. Verification is tiered; each tier records its evidence source.
2. **Tier 1 — Git Remote API (strongest):** the backend itself verifies the merge status into main/master against the remote (e.g., GitHub/GitLab API): returns `merged`, `mergeCommitSha`, `mergedAt`, `prUrl`.
3. **Tier 2 — Local/Extension git evidence:** used when the backend can access the repo, OR when the extension supplies evidence from the client: `git merge-base --is-ancestor <ref_name> origin/main` result packaged as `{ mergeCheck: "ancestor", mergeCommitSha, checkedAt }`. Evidence and `checkedBy` are stored in the audit log.
4. **Tier 3 — Explicit override (offline / no remote):** the UI shows an **"Unverified"** badge; the user must type the exact ref_name to unlock the Confirm button; the finalize call carries `override: true`; the audit record marks `override: true` and verificationSource `manual-override`.
5. Verification result feeds the confirm dialog (Story 10) and the audit record; the tier used is always recorded (`verificationSource`: `git-remote` | `client-git` | `manual-override`).

**Acceptance Criteria:**

1. Given the branch is merged and the remote API is reachable, When finalize/verify runs, Then Tier 1 evidence (merged=true, mergeCommitSha, mergedAt, prUrl) is recorded and the dialog shows the "Merged" badge.
2. Given the remote is unreachable but the extension provides `{ mergeCheck: "ancestor", mergeCommitSha, checkedAt }`, When verify runs, Then Tier 2 evidence + checkedBy are stored in the audit log and the dialog shows the "Merged" badge with source client-git.
3. Given no remote and no client evidence, When the operator proceeds, Then the dialog shows "Unverified", Confirm stays locked until the typed ref_name exactly matches, and the audit record contains override:true + verificationSource=manual-override.
4. Given a ref_name that is NOT an ancestor of origin/main (Tier 2 evidence says not-ancestor), When the operator attempts finalize, Then the system does not silently present it as merged; the Unverified/override path with explicit confirmation applies.
5. Given the backend has no disk access to the user's repo (remote scenario), Then no code path attempts to read the user's local git directory.

**Validation Rules:**

- Tier ordering is fixed: Tier 1 attempted first; Tier 2 when Tier 1 unavailable or backend lacks repo access; Tier 3 only as explicit operator action.
- Typed ref_name match is exact (case-sensitive, full string) — no partial/trim-only matching for the unlock condition beyond exact equality.

---

#### STORY 10: Mandatory confirm dialog with dry-run preview and full audit

> As an operator running finalize, I want a mandatory confirm dialog (dry-run preview, merge-status badge, exact promote/supersede/archive counts, required checkbox, typed ref_name when Unverified) plus a full audit record, so that no irreversible cleanup happens by accident.

**Requirement Details:**

1. The confirm dialog is **always mandatory** — for both branch owners and admins (no silent/auto-confirm path exists for interactive runs; automated triggers use the service API directly with their own evidence, per Story 7).
2. **Step 1:** the dialog auto-runs `POST /api/kb/refs/finalize` with `dryRun:true` and displays the preview.
3. **Step 2:** displays the merge status badge (**Merged** vs **Unverified**, per Story 9 tier used) and the exact counts — **X** entries promoted to PROJECT, **Y** PROJECT rows superseded, **Z** WORKSPACE entries archived — plus a **required checkbox** confirming the branch has been merged into main/master. When the status is Unverified, the operator must additionally type the exact ref_name to unlock Confirm.
4. **Step 3 (audit):** every finalize execution records: actor, ref_name, mergedInto, verificationSource (`git-remote` | `client-git` | `manual-override`), mergeCommitSha (when available), and the promote/supersede/archive counts. Audit records are immutable and queryable.
5. Confirm without checking the box (or without typed ref_name when Unverified) is impossible — the Confirm button stays disabled.

**UI Specifications:**

| No. | Name | Type | Required | Description | Note |
|-----|------|------|----------|-------------|------|
| 1 | Ref group selector | Dropdown/List | Yes | Active ref_name groups with entry counts (Admin UI fallback) | Story 7 trigger (d) |
| 2 | Dry-run preview panel | Label/Table | Auto | X promote / Y supersede / Z archive counts from dryRun:true call | Step 1, read-only |
| 3 | Merge status badge | Badge | Auto | "Merged" (green) or "Unverified" (amber) per verification tier | Step 2 |
| 4 | Merge evidence details | Label group | No | mergeCommitSha, mergedAt, prUrl, checkedBy when available | Tier 1/2 output |
| 5 | Confirm checkbox | Checkbox | Yes | "I confirm this branch has been merged into main/master" | Must be checked to enable Confirm |
| 6 | Typed ref_name input | Input | Conditional | Exact ref_name text; only shown/required when badge = Unverified | Exact match unlocks Confirm |
| 7 | Confirm button | Button | Yes | Disabled until checkbox (and typed ref_name if Unverified) satisfied | Executes finalize dryRun:false |
| 8 | Cancel button | Button | Yes | Aborts without any write | — |

**Acceptance Criteria:**

1. Given the dialog is opened for any ref, When it loads, Then a dryRun:true call has been made and preview counts are displayed before any Confirm is possible.
2. Given the checkbox is unchecked, Then the Confirm button is disabled.
3. Given the badge shows Unverified and the typed text does not exactly match ref_name, Then Confirm remains disabled; on exact match it enables.
4. Given finalize completes, Then an audit record exists with actor, ref_name, mergedInto, verificationSource, mergeCommitSha (if known), and counts matching what the dialog displayed.
5. Given the dialog is cancelled, Then no writes occurred and no audit "executed" record is created (a "cancelled/previewed" event may be logged).

---

#### STORY 11: Extension thin pass-through (secondary scope)

> As an extension user, I want the VS Code extension to resolve my active git branch/worktree and pass ref_name through to ingest, retrieval, and code-index requests without any other behavior change, so that isolation works transparently while the extension stays at version 1.56.0.

**Requirement Details:**

1. The extension resolves the **active git branch/worktree** (ref_name) for the current workspace and passes it through — as an additional optional field — to:
   - Ingest: `mem_ingest`, `mem_ingest_file`, `kb_batch_index`
   - Retrieval: `mem_search`, `mem_generate`
   - Code-index requests (snapshot/revision publishing).
2. The extension also reports `activeRefs[]` for the reconciliation safety net (Story 7 trigger c) and can supply Tier-2 git merge evidence (Story 9: `git merge-base --is-ancestor <ref_name> origin/main` → `{ mergeCheck, mergeCommitSha, checkedAt }`).
3. **Constraints (binding):** `extension/package.json` version remains **1.56.0** (no bump); any extension change must pass `npm run test:boundaries`; the pass-through adds no new user-facing features or screens beyond the Admin finalize fallback UI hooks needed by Story 7(d)/Story 10.
4. If the extension cannot resolve a ref (detached HEAD, no git repo), it sends no ref_name (request stays backward compatible) rather than guessing.

**Acceptance Criteria:**

1. Given the extension runs in a workspace on branch `R`, When any ingest/retrieval/code-index request is sent, Then the request carries `ref_name = R` (or the resolved worktree ref).
2. Given `extension/package.json`, Then the version field is exactly `1.56.0` after all changes.
3. Given any extension file was modified, Then `npm run test:boundaries` passes.
4. Given the workspace has no git repository, Then requests are sent without ref_name and the backend applies default (NULL) semantics without error.
5. Given the backend is an older version that ignores ref_name, Then extension requests still succeed (field is additive/optional).

---

## 3. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| Snapshot retention service | Internal (existing code) | N/A (commit 8ddf70d2) | `backend/src/engine/db/snapshot-retention.ts` `runSnapshotRetention()` — keeps newest keepReady=2 READY snapshots/project, protects active `repository_ref_index_state` pointers. **Wire only, never modify.** |
| WORKSPACE scope transitions | Internal (existing commit) | SA4E-481 (commit 33c37690) | `promoteEntry`/`demoteEntry` already support WORKSPACE scope transitions — on branch SA4E-445. Must not be reverted. |
| Migration 010 chunk store | Internal (existing migration) | SA4E-481 | `backend/src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` creates `knowledge_chunk` (PG, CLI-only today; now also carries ref_name). Boot-time idempotent ensure must be added for PG + SQLite. |
| Inherited uncommitted DDL | Internal (working tree) | SA4E-481 | `schema/tables.ts` (+ref_name TEXT knowledge_entries, SQLite), `schema/indexes.ts` (+idx_ke_project_ref), migration 010 (+ref_name knowledge_chunk, PG). **Preserve, finish, never revert.** |
| Boot migration frameworks | Internal | N/A | PG: `database/migration/pg-schema-ensure.ts` + `database/schema-registry/ensure-postgres-memory.ts`; SQLite: `engine/db/migrations.ts` → `engine/db/migration-bootstrap-ensures.ts` + `engine/db/migration-ensures.ts` (idempotent column-add pattern). |
| Ingest insert path | Internal | N/A | `engine/crud.ts` `insert()` (~L39) — PG `ON CONFLICT (source, project_id)`, SQLite check-then-update/insert. Callers: `dispatchers/ingest-entry-support.ts`, `dispatchers/ingest-file-pipeline.ts`. |
| Chunk persistence | Internal | N/A | `chunking/chunk-persistence.ts` `insertChunkRows`, `CHUNK_COLUMNS`. |
| Dispatcher registry | Internal | N/A | `dispatchers/dispatcher.ts` `HANDLER_REGISTRY`; `crud-ingest.ts` (mem_ingest), `crud-ingest-file.ts` (mem_ingest_file), `search.ts` (mem_search), `generate.ts` (mem_generate). |
| Retrieval stack | Internal | N/A | `engine/core.ts` `search()` + `buildSearchFilter`; `engine/hybrid/HybridSearchService.ts` + `legs/VectorLeg.ts`; scope predicate `engine/MemoryEngineScopeTools.ts`. |
| Git revision pipeline | Internal | N/A | `engine/pipeline/snapshot-git-revision.ts` `upsertRepository()` (current duplicate source), `ensureGitRevision()` (refName resolution via `git symbolic-ref HEAD` — reusable for ingest default); `engine/pipeline/snapshot-index-bridge.ts` `publishRefIndexState()`, `buildSnapshotFromIndex()` (retention hook point). |
| Test kit | Internal | N/A | `backend/src/__tests__/sa4e-testkit.ts` `makeTempDb()` (temp SQLite) — sanctioned for isolation tests. |
| Extension boundary test | Tooling | N/A | `npm run test:boundaries` — mandatory gate if any extension file is touched. |
| Jira workflow transition hook | External | SA4E-459 (Epic, Done) | Trigger (b): Jira ticket → Done invokes finalize via extension/SDLC workflow. |
| CI platform (GitHub Actions) | External | N/A | Trigger (a): PR merge into main/master. Workflow configuration is external to backend code (no hardcoded workflow names in backend). |

---

## 4. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Product Owner / Epic Sponsor | SA4E-459 epic stakeholders | Accept branch-isolation outcome for the RAG pipeline | Epic SA4E-459 (Done) |
| Scrum Master | SDLC Orchestrator (SM) | Scope decisions (backend primary / extension secondary; branch SA4E-445; no version bump), pipeline coordination | SM binding decisions, STATUS.json |
| BA Agent | Business Analyst | BRD (this document), later test-case review | Phase 1 assignment |
| Dev Agent | Backend/Extension Developer | Implementation of backend schema/ingest/retrieval/finalize + extension pass-through | Phase 5 |
| QA Agent | QA Engineer | Isolation, upsert, dedupe, retention-safety, finalize idempotency, authz tests | Phase 4/6 |
| SA Agent | Solution Architect | TDD derived from BRD/FSD | Phase 3 |
| Admin users (KB_MANAGE / RBAC_MANAGE) | Platform administrators | Approve PROJECT→SHARED, orphaned-branch finalize, manual Promote & Clean | Comment #12455 |
| Developers / agent operators | End users of RAG ingest & retrieval | Produce branch-scoped content; run finalize via triggers | Ticket problem statement |

> Note: Jira assignee/reporter names were not retrievable in this session beyond the embedded ticket data; stakeholder roles above are derived from the ticket, epic, binding comments, and SM scope decisions. To be confirmed against the live Jira record if needed.

---

## 5. Risks and Assumptions

### 5.1 Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| NULL ref_name breaks unique-index upsert assumptions (NULL ≠ NULL in SQL) → silent duplicates for shared/personal content | High | High | Explicit NULL-safe upsert logic per backend (Story 2); dedicated tests for NULL-tuple replace-not-duplicate; never rely on unique index alone for NULL rows |
| Retention wiring deletes a snapshot an active ref still points to → retrieval outage for that ref | High | Medium | Retention already protects active `repository_ref_index_state` pointers (commit 8ddf70d2); add regression test asserting pointer-protected snapshots survive; wire-only, no modification of the retention file |
| Finalize runs on an unmerged branch → PROJECT polluted with unfinished branch content | High | Medium | 3-tier merge verification (Story 9) + mandatory confirm dialog with checkbox and Unverified override path (Story 10) + audit trail; automated triggers only fire on observed merges (CI PR merge, release merge, Jira Done) |
| Inherited uncommitted DDL lost or reverted during parallel work | Medium | Medium | DDL files listed in STATUS.json inherited section; preserve-and-finish rule; verify `git status` before each commit touching schema files |
| Grace-period hard-delete removes data an operator still needs | Medium | Low | Configurable grace period (e.g., 7 days); archived=1 is reversible until hard-delete; never touches ref_name IS NULL rows |
| Extension pass-through breaks boundary tests or bumps version accidentally | Medium | Low | Binding constraint: version stays 1.56.0; `npm run test:boundaries` gate on any extension change (Story 11 AC) |
| Retrieval fallback leaks cross-user private content via NULL-ref shared set | High | Low | Preserve existing user_id scoping alongside ref_name filter (Story 3 rule 4); QA test for cross-user leakage |
| Migration on existing production DB fails or is non-idempotent | High | Low | Idempotent DDL (`IF NOT EXISTS`) wired into boot migrations PG+SQLite; testing restricted to SQLite/`sa4e_db_test`/`sa4e_db_uat`; never destructive on `sa4e_db` |
| Hardcoded branch names/IDs creep into code during implementation | Medium | Medium | Binding scope constraint; code review + boundary tests reject hardcoded workflow/branch/project constants |
| Duplicate repository rows already in DBs confuse canonical dedupe | Medium | Medium | Idempotent reconciliation migration (latest/authoritative wins), tested on temp SQLite via `makeTempDb()`; second run is a no-op (Story 4 AC 4) |

### 5.2 Assumptions

- The default/release branch set is `main`/`master` and is **configurable** (never hardcoded); same for the grace period (default 7 days).
- Branch ownership can be derived from WORKSPACE entries tagged with the ref_name (owner of those entries); no new ownership registry is needed for this ticket.
- The existing human-in-the-loop PROJECT→SHARED suggestion queue (Admin Approve + audit + secret/PII check) is operational and is reused, not rebuilt.
- CI (GitHub Actions) can be configured by DevOps to call the finalize endpoint on PR merge; the backend itself contains no workflow definitions.
- The extension's git resolution (`git symbolic-ref HEAD` pattern) is available in supported workspaces; when unavailable, requests omit ref_name (backward-compatible default).
- `runSnapshotRetention()` semantics (keepReady=2, pointer protection) are accepted as-is from commit 8ddf70d2.
- Work continues on branch `SA4E-445`; no separate SA4E-481 branch is created (SM directive).

---

## 6. Non-Functional Requirements

| Category | Requirement | Details |
|----------|-------------|---------|
| Backward Compatibility | `ref_name` is optional everywhere | Every existing caller (ingest, retrieval, code-index, legacy extension versions) continues to work unchanged when ref_name is absent; pre-existing rows keep `ref_name IS NULL` semantics |
| Idempotency | All DDL and finalize operations are idempotent | DDL uses `IF NOT EXISTS` and is wired into boot migrations for PG **and** SQLite; finalize repeated calls produce identical state; dryRun performs zero writes |
| Data Safety | Never destructive to production DB | All testing on SQLite / `sa4e_db_test` / `sa4e_db_uat`; no destructive operations against `sa4e_db`; hard-delete only after grace period and only for archived WORKSPACE rows of merged/deleted branches |
| Code Quality | Files ≤ 200 lines | New/modified `.ts` files must respect the 200-line limit (project code standard); no hardcoded branch names, project IDs, or workflow names |
| Performance | Index-backed ref filtering | Index `(project_id, ref_name)` on `knowledge_entries` (`idx_ke_project_ref`) and equivalent on `knowledge_chunk`; retrieval filter must use the index (no full-table scans for ref-scoped queries); finalize transaction bounded by per-ref row counts |
| Auditability | Full audit trail for finalize | Every finalize execution records actor, ref_name, mergedInto, verificationSource (git-remote / client-git / manual-override), mergeCommitSha, promote/supersede/archive counts; Tier-2 evidence stores `checkedBy`; override records `override: true`; records immutable and queryable |
| Security | Authorization + content checks | Finalize authz: branch owner or admin (KB_MANAGE/RBAC_MANAGE), else 403; PROJECT→SHARED requires human approval with secret/PII check; no direct SHARED ingest; backend never reads users' local git directories |
| Maintainability | Single finalize implementation | One idempotent service behind all four triggers; retention file wired, not modified (`snapshot-retention.ts` untouched); extension stays a thin pass-through at version 1.56.0 |
| Testability | Isolation provable via temp DBs | All new behavior testable with `makeTempDb()` (temp SQLite) — isolation, replace-not-duplicate, canonical repo id, retention safety, finalize idempotency, authz matrix |

---

## 7. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-481 | Isolate Code & Document RAG indexing by git branch / worktree (ref_name) | In Progress | Story | Main ticket |
| SA4E-459 | Parent epic (branch isolation / RAG program) | Done | Epic | Main ticket belongs to epic |
| SA4E-445 | Branch context — all SA4E-481 work lives on this branch (incl. commit 33c37690) | N/A (working branch) | Branch | SM directive: continue on SA4E-445, do not create new branch |

> Linked-issue graph beyond the above was not retrievable in this session (Jira access not required for the embedded ticket data). To be confirmed if SM requests full link traversal.

---

## 8. Appendix

### 8.1 Binding Design Comments (source of truth)

- **Comment #12454 (binding):** default scope on ingest (WORKSPACE for feature-branch artifacts; PROJECT for default/release branch or approved/gate-passed; no direct SHARED ingest); single idempotent finalize service `POST /api/kb/refs/finalize` with payload `{ projectId, refName, mergedInto: "main", commitSha?, dryRun? }`; promote/supersede/archive semantics; never touch personal notes (ref_name IS NULL); queue obsolete snapshots into `runSnapshotRetention()` (commit 8ddf70d2); hard-delete after grace period (e.g., 7 days); four triggers (CI primary, extension/SDLC workflow, reconciliation safety net with `activeRefs[]` / `git merge-base --is-ancestor`, Admin UI manual fallback with dry-run preview + "Promote & Clean"); backend = schema/upsert/retrieval-filter/repo-dedupe/finalize/retention-wiring, extension = thin pass-through; `npm run test:boundaries` if extension touched; keep version 1.56.0.
- **Comment #12455 (addendum, binding):** authorization (branch owner / admin KB_MANAGE|RBAC_MANAGE / else 403); 3-tier merge verification (Tier 1 Git Remote API → merged, mergeCommitSha, mergedAt, prUrl; Tier 2 local/extension evidence `{ mergeCheck: "ancestor", mergeCommitSha, checkedAt }` with checkedBy in audit; Tier 3 explicit override → "Unverified" badge + exact typed ref_name + audit override:true); mandatory confirm dialog (Step 1 dryRun:true auto-run; Step 2 badge + exact counts X/Y/Z + required checkbox + typed ref_name when Unverified; Step 3 audit actor, ref_name, mergedInto, verificationSource, mergeCommitSha, counts).

### 8.2 SM Scope Decisions (binding)

- Backend is the **primary** scope; extension thin pass-through is **secondary** (small); keep `extension/package.json` = 1.56.0; extension changes must pass `npm run test:boundaries`.
- Continue on branch `SA4E-445`; no new branch.
- No hardcoded branch names / project IDs / workflows; new/modified `.ts` files ≤ 200 lines; backward-compatible (ref_name optional everywhere); idempotent DDL (`IF NOT EXISTS`) wired into boot migrations PG+SQLite; never destructive to production DB `sa4e_db` (test on SQLite / `sa4e_db_test` / `sa4e_db_uat`); `backend/src/engine/db/snapshot-retention.ts` already exists — wire only, do not modify.

### 8.3 Inherited State (do not redo, do not revert)

| Item | State |
|------|-------|
| `schema/tables.ts` — ref_name TEXT on knowledge_entries (SQLite DDL) | Uncommitted in working tree — preserve |
| `schema/indexes.ts` — idx_ke_project_ref | Uncommitted in working tree — preserve |
| `migrations/010-add-knowledge-chunk-ddl.ts` — ref_name on knowledge_chunk (PG) | Uncommitted in working tree — preserve |
| Commit 33c37690 — WORKSPACE scope transitions in promoteEntry/demoteEntry | Committed on SA4E-445 — do not revert |
| Ingest threading, NULL-safe upsert, retrieval filter, repo dedupe, retention wiring, finalize endpoint, tests | Not started — this ticket's remaining work |

### 8.4 Glossary

| Term | Definition |
|------|------------|
| ref_name | Git branch or worktree discriminator attached to knowledge entries, chunks, and code-index snapshots; NULL means shared/default-branch/personal content |
| WORKSPACE / PROJECT / SHARED | Knowledge scope tiers: WORKSPACE = branch-scoped draft content; PROJECT = project-wide approved content; SHARED = company-wide content reachable only via human-in-the-loop promotion |
| Finalize | The idempotent service operation (`POST /api/kb/refs/finalize`) that promotes a merged branch's WORKSPACE entries to PROJECT, archives the rest, and schedules snapshot retention + grace-period cleanup |
| Supersede | Marking a previous PROJECT row for the same source as replaced by a newly promoted entry (replace-not-duplicate across scopes) |
| Canonical repository_id | The single `repository_id` per `(project_id, repo_key)`, reused across branch switches and worktrees |
| runSnapshotRetention() | Existing retention service (commit 8ddf70d2) keeping newest keepReady=2 READY snapshots per project while protecting active ref index-state pointers |
| Grace period | Configurable window (e.g., 7 days) after which archived WORKSPACE rows of merged/deleted branches are hard-deleted |
| Dry run | `dryRun:true` mode of finalize returning exact planned counts (X promote / Y supersede / Z archive) with zero writes |
| 3-tier merge verification | Tier 1 Git Remote API, Tier 2 local/extension git evidence (`git merge-base --is-ancestor`), Tier 3 explicit manual override with Unverified badge |
| Verification source | Audit field recording which tier proved the merge: `git-remote`, `client-git`, or `manual-override` |
| Temp KB (tkb-N) | Temporary knowledge-base artifacts produced during SDLC runs; always WORKSPACE-scoped on feature branches |
| makeTempDb() | Test-kit helper (`backend/src/__tests__/sa4e-testkit.ts`) creating an isolated temp SQLite DB for tests |

### 8.5 Reference Documents

| Document | Link / Location |
|----------|-----------------|
| Jira ticket SA4E-481 (+ comments #12454, #12455) | Jira (source of truth) |
| Epic SA4E-459 | Jira |
| Ticket STATUS / RUN-LOG | `documents/SA4E-481/STATUS.json`, `documents/SA4E-481/RUN-LOG.md` |
| Codebase map (ingest/retrieval/pipeline files) | Embedded in task briefing; key paths listed in Section 3 Dependencies |
| Snapshot retention implementation | `backend/src/engine/db/snapshot-retention.ts` (commit 8ddf70d2) |
| WORKSPACE transitions commit | Commit 33c37690 on branch SA4E-445 |
