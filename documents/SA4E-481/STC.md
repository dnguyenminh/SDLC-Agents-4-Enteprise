# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Ready for Review (Phase 4 — Test Planning) |
| Related STP | `STP-v1.0-SA4E-481.docx` |
| Related BRD | `BRD-v1-SA4E-481.docx` |
| Related FSD | `FSD-v1.1-SA4E-481.docx` |
| Related TDD | `TDD-v1.0-SA4E-481.docx` |
| Related UI Spec | `UI-SPEC-v1.0-SA4E-481.docx` |
| Test Data Directory | `documents/SA4E-481/testdata/*.csv` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | QA Agent | Initial 6-level STC (68 test cases, 62 automated / 91.2%, 6 manual SIT) with concrete CSV test data references and 100% RTM coverage |

---

## Test Case Summary

| Level | ID Range | Count | Automated | Manual | Tools |
|-------|----------|-------|-----------|--------|-------|
| PBT (Property-Based) | PBT-01 to PBT-08 | 8 | 8 | 0 | `fast-check` + `vitest` |
| UT (Unit) | UT-01 to UT-16 | 16 | 16 | 0 | `vitest` |
| IT (Integration) | IT-01 to IT-20 | 20 | 20 | 0 | `vitest` + `makeTempDb()` + `v6-snapshot-fixture.ts` + Hono `app.request()` |
| E2E-API (REST) | E2E-API-01 to E2E-API-08 | 8 | 8 | 0 | `vitest` + `fetch` |
| E2E-UI (Admin Portal) | E2E-UI-01 to E2E-UI-10 | 10 | 10 | 0 | Playwright (`@playwright/test`) |
| SIT (Manual / PG / IDE) | SIT-01 to SIT-06 | 6 | 0 | 6 | Browser / `psql` (`sa4e_db_test`) / VS Code |
| **Total** | — | **68** | **62 (91.2%)** | **6 (8.8%)** | — |

> **Safety Notice:** Automated SQLite tests run exclusively on temporary files via `backend/src/__tests__/sa4e-testkit.ts` `makeTempDb()`. Live PostgreSQL SIT checks run exclusively on **`sa4e_db_test`** — never production DB `sa4e_db`. `backend/src/engine/db/snapshot-retention.ts` is read-only (commit `8ddf70d2`).

---

## 1. Property-Based Tests (PBT — `fast-check`)

### PBT-01: `normalizeRefName()` Idempotency & Exact Case Preservation
| Field | Value |
|-------|-------|
| **ID** | PBT-01 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, BR-13, ADR-01 |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

**Property:** For any generated valid git branch string `r` (mixed case, `/` segments, `-`, `_`, `.`), `normalizeRefName(normalizeRefName(r)) === normalizeRefName(r)`, leading `refs/heads/` is stripped once, `refs/tags/` is preserved, and casing is strictly unchanged. Runs ≥ 100 iterations.

### PBT-02: `validateRefName()` Rejects All Invalid Characters & Overlength Strings
| Field | Value |
|-------|-------|
| **ID** | PBT-02 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, ADR-01, `KB_INVALID_REF_NAME` |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

**Property:** For any generated string containing whitespace, ASCII control chars (`\x00–\x1f`, `\x7f`), `..`, empty string, or length > 255, `validateRefName(s)` deterministically throws/returns `KB_INVALID_REF_NAME` (HTTP `400`).

### PBT-03: `computeRepoKey()` Determinism & Worktree Equivalence
| Field | Value |
|-------|-------|
| **ID** | PBT-03 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 4, UC-04, BR-06, ADR-05 |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

**Property:** For any generated host/org/repo tuple, `computeRepoKey()` produces the exact same `'url:' + sha256(...)` across SSH (`git@host:org/repo`), HTTPS (`https://host/org/repo`), trailing `/`, and `.git` suffix variants, regardless of local worktree filesystem path.

### PBT-04: Default Scope Invariant — Feature Branches Never Land in `SHARED`
| Field | Value |
|-------|-------|
| **ID** | PBT-04 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, BR-01, BR-02, BR-03 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

**Property:** For any generated non-default, non-approved `ref_name`, the resolved default scope is always `'WORKSPACE'`. When requested `scope === 'SHARED'`, the resolver always rejects with `KB_DIRECT_SHARED_INGEST_FORBIDDEN`.

### PBT-05: NULL-Safe Upsert Idempotency Invariant
| Field | Value |
|-------|-------|
| **ID** | PBT-05 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 2, UC-02, BR-04, ADR-02 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

**Property:** For any generated `(projectId | null, refName | null, source)` tuple and sequence of `N` (`1..5`) re-ingests with different contents, row count in `knowledge_entries` for that tuple stays exactly `1` and its content/chunks match the last write.

### PBT-06: Cross-Branch Retrieval Isolation Invariant
| Field | Value |
|-------|-------|
| **ID** | PBT-06 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | Critical |
| **Requirement** | STORY 3, UC-03, BR-05 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retrieval-isolation-testdata.csv` |

**Property:** For any pair of distinct non-NULL refs `R1 !== R2` populated with overlapping keywords, searching with active ref `R1` returns zero entries tagged `R2`.

### PBT-07: Finalize Idempotency Invariant
| Field | Value |
|-------|-------|
| **ID** | PBT-07 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | High |
| **Requirement** | STORY 6, UC-06, BR-08 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

**Property:** For any generated set of `WORKSPACE` and prior `PROJECT` entries tagged `refName`, running `finalizeRef()` a second time with the same payload yields `promoteCount === 0`, `supersedeCount === 0`, `archiveCount === 0`, and identical DB snapshot hash.

### PBT-08: Personal Notes (`ref_name IS NULL`) Invariance
| Field | Value |
|-------|-------|
| **ID** | PBT-08 |
| **Level** | PBT (Automated — `fast-check`) |
| **Priority** | Critical |
| **Requirement** | STORY 6, STORY 7, UC-06, UC-07, BR-12 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

**Property:** Across arbitrary sequences of `finalizeRef()`, `reconcileRefs()`, and `runGraceCleanup()` (even with expired cutoff), every row where `ref_name IS NULL` has identical `id`, `scope`, `content`, `archived`, and `archived_at` before and after.

---

## 2. Unit Tests (UT — `vitest`)

### UT-01: `normalizeRefName()` Strips `refs/heads/` & Preserves Exact Case
| Field | Value |
|-------|-------|
| **ID** | UT-01 |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, BR-13, ADR-01 |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `normalizeRefName('refs/heads/SA4E-445')` | Returns `'SA4E-445'` |
| 2 | Call `normalizeRefName('refs/heads/feature/MyBranch')` | Returns `'feature/MyBranch'` (case preserved) |
| 3 | Call `normalizeRefName('refs/tags/v1.0')` | Returns `'refs/tags/v1.0'` (non-head ref preserved) |
| 4 | Call `normalizeRefName('SA4E-445')` | Returns `'SA4E-445'` (no double strip) |

### UT-02: `validateRefName()` Rejects Invalid Chars & Length > 255
| Field | Value |
|-------|-------|
| **ID** | UT-02 |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, ADR-01, `KB_INVALID_REF_NAME` |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pass `""`, `"feat bad"`, `"feat\nbad"`, `"feat/../main"`, `"a".repeat(256)` | Each throws/returns error code `KB_INVALID_REF_NAME` |
| 2 | Pass `"a".repeat(255)` | Accepted (exact max boundary) |

### UT-03: `isSentinelRef()` Identifies Non-Promotable Refs
| Field | Value |
|-------|-------|
| **ID** | UT-03 |
| **Priority** | High |
| **Requirement** | STORY 4, STORY 6, UC-04, UC-06, ADR-01 |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `isSentinelRef('detached')` and `isSentinelRef('workspace')` | Both return `true` |
| 2 | Call `isSentinelRef('refs/heads/detached')` | Returns `true` after normalization |
| 3 | Call `isSentinelRef('SA4E-445')` | Returns `false` |

### UT-04: `computeRepoKey()` URL Normalization & Local Fallback
| Field | Value |
|-------|-------|
| **ID** | UT-04 |
| **Priority** | High |
| **Requirement** | STORY 4, UC-04, BR-06, ADR-05 |
| **File** | `backend/src/shared/__tests__/git-ref-normalizer.test.ts` |
| **Test Data** | `testdata/ref-names-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute key for `git@github.com:Org/Repo.git` and `https://GITHUB.COM/Org/Repo/` | Identical `'url:' + sha256(...)` output |
| 2 | Compute key with `originUrl = null`, `projectId = 'sa4e'`, `displayName = 'core'` | Returns deterministic `'local:' + sha256('sa4e:core')` |
| 3 | Repeat step 2 with different `projectId = 'other'` | Returns different key (no cross-project collision) |

### UT-05: Default Scope Resolver (`WORKSPACE` vs `PROJECT`)
| Field | Value |
|-------|-------|
| **ID** | UT-05 |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, BR-01, BR-02 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-scope-resolver.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Resolve scope for `ref_name = 'SA4E-445'`, `approved = false` | Returns `'WORKSPACE'` |
| 2 | Resolve scope for `ref_name = 'main'` (in `KB_DEFAULT_BRANCHES`) | Returns `'PROJECT'` |
| 3 | Resolve scope for `ref_name = 'release/1.x'` when `KB_DEFAULT_BRANCHES='main,release/1.x'` | Returns `'PROJECT'` (configurable, not hardcoded) |
| 4 | Resolve scope for `ref_name = 'SA4E-445'`, `approved = true` | Returns `'PROJECT'` |

### UT-06: Direct `SHARED` Scope Ingest Rejected
| Field | Value |
|-------|-------|
| **ID** | UT-06 |
| **Priority** | Critical |
| **Requirement** | STORY 1, UC-01, BR-03, `KB_DIRECT_SHARED_INGEST_FORBIDDEN` |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-scope-resolver.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke ingest scope validation with `scope = 'SHARED'` on branch `SA4E-445` | Rejects with HTTP `400` / `KB_DIRECT_SHARED_INGEST_FORBIDDEN` |
| 2 | Repeat with `scope = 'SHARED'` on `main` | Still rejects with `KB_DIRECT_SHARED_INGEST_FORBIDDEN` |

### UT-07: Explicit `USER` Scope Stores `ref_name = NULL`
| Field | Value |
|-------|-------|
| **ID** | UT-07 |
| **Priority** | Medium |
| **Requirement** | STORY 1, STORY 6, UC-01, BR-12 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-scope-resolver.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke ingest with `scope = 'USER'` while active branch is `SA4E-445` | Effective `scope = 'USER'`, `ref_name = null` (excluded from finalize cleanup) |

### UT-08: `CHUNK_COLUMNS` & `buildChunkParams()` Thread `ref_name`
| Field | Value |
|-------|-------|
| **ID** | UT-08 |
| **Priority** | High |
| **Requirement** | STORY 1, STORY 2, UC-01, UC-02 |
| **File** | `backend/src/modules/memory/chunking/__tests__/chunk-persistence.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect `CHUNK_COLUMNS` | Contains `'ref_name'` |
| 2 | Call `buildChunkParams(chunkWithRef)` with `ref_name = 'SA4E-445'` | Parameter array includes `'SA4E-445'` at `ref_name` index |
| 3 | Call `buildChunkParams(chunkWithoutRef)` | Parameter array includes `null` |

### UT-09: `RefAuthzGuard` Unit Matrix (Owner / Admin / Other / CI)
| Field | Value |
|-------|-------|
| **ID** | UT-09 |
| **Priority** | Critical |
| **Requirement** | STORY 8, UC-08, BR-09, `KB_FINALIZE_FORBIDDEN` |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-authz-guard.test.ts` |
| **Test Data** | `testdata/authz-matrix-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Owner `user-owner` requests `SA4E-445` | Allowed |
| 2 | Admin with `KB_MANAGE` or `RBAC_MANAGE` requests orphaned ref | Allowed |
| 3 | Non-owner `user-other` requests `SA4E-445` | Throws `403 KB_FINALIZE_FORBIDDEN` |
| 4 | CI service token with `KB_MANAGE` requests `SA4E-445` | Allowed (`actor = ci:github-actions`) |

### UT-10: `MergeVerificationService` Tier 1 (`git-remote`)
| Field | Value |
|-------|-------|
| **ID** | UT-10 |
| **Priority** | High |
| **Requirement** | STORY 9, UC-09, BR-10 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-merge-verifier.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stub Git Remote API returning `{ merged: true, mergeCommitSha: '8ddf70d2f1a9c0e3', mergedAt: '2026-12-27T10:00:00Z', prUrl: 'https://github.com/org/repo/pull/481' }` | Returns `mergeStatus: 'merged'`, `verificationSource: 'git-remote'`, and exact evidence fields |

### UT-11: `MergeVerificationService` Tier 1 Timeout / 5xx Fallthrough
| Field | Value |
|-------|-------|
| **ID** | UT-11 |
| **Priority** | High |
| **Requirement** | STORY 9, UC-09, BR-10 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-merge-verifier.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stub Tier 1 throwing timeout (> 5000ms) with valid Tier-2 `evidence: { mergeCheck: 'ancestor', mergeCommitSha: 'abc1234', checkedAt }` | Falls through to `verificationSource: 'client-git'`, `mergeStatus: 'merged'`, `checkedBy: actorId` |
| 2 | Stub Tier 1 returning HTTP `503` with no Tier-2 evidence | Falls through to `verificationSource: 'manual-override'`, `mergeStatus: 'unverified'` |

### UT-12: `MergeVerificationService` Tier 2 `not-ancestor` → `unverified`
| Field | Value |
|-------|-------|
| **ID** | UT-12 |
| **Priority** | High |
| **Requirement** | STORY 9, UC-09, BR-10 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-merge-verifier.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provide `evidence: { mergeCheck: 'not-ancestor', checkedAt: '2026-12-27T10:15:00Z' }` (Tier 1 unavailable) | Returns `mergeStatus: 'unverified'`, `verificationSource: 'manual-override'` (never falsely `'merged'`) |

### UT-13: Extension `git-ref-resolver.ts` Safe Resolution & Fallback
| Field | Value |
|-------|-------|
| **ID** | UT-13 |
| **Priority** | Medium |
| **Requirement** | STORY 11, UC-11, BR-14, BR-15 |
| **File** | `extension/src/proxy/__tests__/git-ref-resolver.test.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stub `git symbolic-ref HEAD` returning `refs/heads/SA4E-445` | Returns `'SA4E-445'` using `shell: false` |
| 2 | Stub detached HEAD error / non-git repo / > 2000ms timeout | Returns `undefined` cleanly without throwing |

### UT-14: Extension `ToolProxy.ts` Pass-Through Injection
| Field | Value |
|-------|-------|
| **ID** | UT-14 |
| **Priority** | Medium |
| **Requirement** | STORY 11, UC-11, BR-14, BR-15 |
| **File** | `extension/src/proxy/__tests__/git-ref-resolver.test.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `injectRefIfSupported()` for `mem_ingest`, `mem_ingest_file`, `kb_batch_index`, `mem_search`, `mem_generate` with active ref `SA4E-445` | Adds `ref_name: 'SA4E-445'` when absent; does not overwrite caller-supplied `ref_name` |
| 2 | Call when `resolveActiveRef()` returns `undefined` | Omits `ref_name` key completely |

### UT-15: Extension Version === `"1.56.0"` & Boundary Gate
| Field | Value |
|-------|-------|
| **ID** | UT-15 |
| **Priority** | High |
| **Requirement** | STORY 11, UC-11, BR-14 |
| **Command** | `cd extension && npm run test:boundaries` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read `extension/package.json` `version` field | Exact string `"1.56.0"` |
| 2 | Run `cd extension && npm run test:boundaries` | Exit code `0`, all boundary assertions pass |

### UT-16: `snapshot-retention.ts` Read-Only Integrity Check
| Field | Value |
|-------|-------|
| **ID** | UT-16 |
| **Priority** | High |
| **Requirement** | STORY 5, UC-05, BR-07, ADR-04 |
| **Command** | `git diff 8ddf70d2 -- backend/src/engine/db/snapshot-retention.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compare `backend/src/engine/db/snapshot-retention.ts` against commit `8ddf70d2` | Empty diff (byte-identical, zero modifications) |

---
## 3. Integration Tests (IT — `vitest` + `makeTempDb()` SQLite + `v6-snapshot-fixture.ts` + Hono `app.request()`)

### IT-01: Boot-Time `ensureRefIsolationSchema()` Idempotency (SQLite)
| Field | Value |
|-------|-------|
| **ID** | IT-01 |
| **Priority** | High |
| **Requirement** | STORY 1, STORY 2, STORY 4, STORY 6, UC-01, ADR-02, ADR-03, ADR-06 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/pre-seeded-data.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create temp SQLite DB via `makeTempDb()` and invoke `ensureRefIsolationSchema(db)` twice | Second run is a no-op with zero duplicate-column errors |
| 2 | Inspect schema via `PRAGMA table_info` / `sqlite_master` | `knowledge_entries.ref_name`, `knowledge_entries.archived_at`, `knowledge_chunk.ref_name`, `repository.repo_key`, `kb_ref_finalize_audit`, `idx_ke_project_ref`, `idx_kc_project_ref`, `uq_repository_project_repo_key`, `uq_krfa_idempotency_key` all exist |

### IT-02: PostgreSQL DDL & NULL-Safe SQL Contract Verification
| Field | Value |
|-------|-------|
| **ID** | IT-02 |
| **Priority** | High |
| **Requirement** | STORY 1, STORY 2, STORY 6, UC-02, ADR-02, ADR-06 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Capture SQL statements executed by `ensureRefIsolationSchema(pgSpyAdapter)` | Emits `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ref_name TEXT`, `archived_at TIMESTAMPTZ`, `CREATE UNIQUE INDEX IF NOT EXISTS uq_ke_proj_ref_source ON knowledge_entries (COALESCE(project_id, ''), COALESCE(ref_name, ''), source) WHERE source IS NOT NULL`, `idx_kc_project_ref`, and `trg_krfa_immutable` trigger |
| 2 | Capture PG upsert SQL in `crud.ts` | Uses `IS NOT DISTINCT FROM` for both `project_id` and `ref_name` |

### IT-03: Branch-Isolated Ingest Threads `ref_name` & `WORKSPACE` Scope
| Field | Value |
|-------|-------|
| **ID** | IT-03 |
| **Priority** | High |
| **Requirement** | STORY 1, UC-01, BR-01 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest `docs/spec.md` on branch `SA4E-445` into `makeTempDb()` | `knowledge_entries` row has `scope = 'WORKSPACE'`, `ref_name = 'SA4E-445'`; all linked `knowledge_chunk` rows carry `ref_name = 'SA4E-445'` and `scope = 'WORKSPACE'` |

### IT-04: NULL-Safe Upsert Replaces Non-NULL Tuple & Isolates Distinct Refs
| Field | Value |
|-------|-------|
| **ID** | IT-04 |
| **Priority** | High |
| **Requirement** | STORY 2, UC-02, BR-04 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest `('sa4e', 'feature/A', 'docs/a.md')` v1 (2 chunks), then re-ingest v2 (1 chunk) | Still 1 entry row, updated content = v2, exactly 1 chunk row (0 orphan chunks from v1) |
| 2 | Ingest `('sa4e', 'feature/B', 'docs/a.md')` | Creates a 2nd entry row; `feature/A` v2 row and chunks are completely untouched |

### IT-05: NULL-Safe Upsert Handles `ref_name IS NULL` & `project_id IS NULL`
| Field | Value |
|-------|-------|
| **ID** | IT-05 |
| **Priority** | High |
| **Requirement** | STORY 2, UC-02, BR-04, ADR-02 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest `('sa4e', NULL, 'docs/shared.md')` twice with v1 then v2 | Row count for `('sa4e', NULL, 'docs/shared.md')` is `1` with content = v2 |
| 2 | Ingest `(NULL, NULL, 'docs/legacy.md')` twice | Row count is `1` (SQLite `IS` operator handles both NULLs) |

### IT-06: Atomic Rollback on Chunk Persistence Failure
| Field | Value |
|-------|-------|
| **ID** | IT-06 |
| **Priority** | High |
| **Requirement** | STORY 2, UC-02, BR-04 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/ingest-upsert-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed `('sa4e', 'SA4E-445', 'docs/atomic.md')` v1 with 2 chunks | Committed |
| 2 | Re-ingest v2 injecting a failure during `insertChunkRows()` | Transaction rolls back; v1 content and both v1 chunks remain intact |

### IT-07: Retrieval Pass 1 Returns Active Ref Only (`refFallbackUsed: false`)
| Field | Value |
|-------|-------|
| **ID** | IT-07 |
| **Priority** | Critical |
| **Requirement** | STORY 3, UC-03, BR-05 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retrieval-isolation-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed keyword `"isolation-token"` on `feature/A`, `feature/B`, and `NULL` | Seeded |
| 2 | Search `"isolation-token"` with `ref_name = 'feature/A'` | Returns ONLY `feature/A` entry; `refFallbackUsed === false`; zero `feature/B` rows |

### IT-08: Retrieval Pass 2 Explicit `NULL` Fallback (`refFallbackUsed: true`)
| Field | Value |
|-------|-------|
| **ID** | IT-08 |
| **Priority** | High |
| **Requirement** | STORY 3, UC-03, BR-05 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retrieval-isolation-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Search `"shared-only-token"` with `ref_name = 'feature/A'` (no match on A, match on `NULL` and `feature/B`) | Returns ONLY `ref_name IS NULL` entry; `refFallbackUsed === true`; zero `feature/B` rows |
| 2 | Archive all matching rows on `feature/A`, repeat search | Treats archived as 0 matches; falls back to `ref_name IS NULL` with `refFallbackUsed === true` |

### IT-09: `user_id` Isolation Preserved on NULL Fallback & Legacy Callers
| Field | Value |
|-------|-------|
| **ID** | IT-09 |
| **Priority** | Critical |
| **Requirement** | STORY 3, UC-03, BR-15, BR-16 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retrieval-isolation-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed User B private note (`scope='USER'`, `user_id='user-b'`, `ref_name=NULL`) | Seeded |
| 2 | User A searches with `ref_name='feature/A'` triggering Pass 2 fallback | User B's private note is NOT returned |
| 3 | Legacy caller searches without `ref_name` | Executes legacy shared retrieval with `refFallbackUsed === false` |

### IT-10: Routed Search Propagation (Legacy / Hybrid / CRAG) & Index Plan
| Field | Value |
|-------|-------|
| **ID** | IT-10 |
| **Priority** | High |
| **Requirement** | STORY 3, UC-03, BR-05, FSD §9.1 NFR |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retrieval-isolation-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke `searchRouted()` across Legacy, Hybrid, and CRAG flags with `ref_name='feature/A'` | All three paths filter strictly by `feature/A` (never mixing `feature/B`) |
| 2 | Run `EXPLAIN QUERY PLAN SELECT id FROM knowledge_entries WHERE project_id = ? AND ref_name = ?` | Plan uses `idx_ke_project_ref` (no full-table scan) |

### IT-11: Canonical `repository_id` Dedupe & Idempotent Migration
| Field | Value |
|-------|-------|
| **ID** | IT-11 |
| **Priority** | High |
| **Requirement** | STORY 4, UC-04, BR-06, ADR-05 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-isolation.it.test.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `upsertRepository()` for branch `SA4E-445` and then worktree branch `feature/X` sharing same `originUrl` | Both return the exact same `repository_id`; duplicate count query returns `0` rows |
| 2 | Pre-seed 2 duplicate `repository` rows with same `(project_id, repo_key)` and run dedupe migration twice | One canonical row remains, child snapshot pointers repointed, 2nd run is a no-op |

### IT-12: `runSnapshotRetention()` Wired via `v6-snapshot-fixture.ts`
| Field | Value |
|-------|-------|
| **ID** | IT-12 |
| **Priority** | High |
| **Requirement** | STORY 5, UC-05, BR-07, ADR-04 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provision temp SQLite DB with `v6-snapshot-fixture.ts` and insert 5 `READY` snapshots (2 referenced by `repository_ref_index_state`, 3 older unreferenced) | Seeded |
| 2 | Invoke `runSnapshotRetention(db, { keepReady: 2, staleBuildingHours: 24 })` | Active-pointer snapshots are **preserved**; excess unreferenced obsolete snapshots are deleted |

### IT-13: Best-Effort Retention Failure Does Not Roll Back Publish or Finalize
| Field | Value |
|-------|-------|
| **ID** | IT-13 |
| **Priority** | High |
| **Requirement** | STORY 5, STORY 6, UC-05, UC-06, BR-07, ADR-04 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/retention-extension-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate `runSnapshotRetention()` throwing an error after finalize commit | Finalize returns `200 OK` with `snapshotRetention: { status: 'warning' }`; KB promotions & audit row remain committed |

### IT-14: Finalize Promotes `WORKSPACE → PROJECT`, Supersedes, Archives & Spares `NULL`
| Field | Value |
|-------|-------|
| **ID** | IT-14 |
| **Priority** | Critical |
| **Requirement** | STORY 6, UC-06, BR-08, BR-12, ADR-03 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed `SA4E-445` with 2 promotable `WORKSPACE` entries (1 matching existing `PROJECT` source), 1 leftover `WORKSPACE` entry, and 2 personal notes (`ref_name IS NULL`) | Seeded |
| 2 | Call `POST /api/kb/refs/finalize` (`dryRun: false`) via Hono `app.request()` | Prior `PROJECT` row has `archived = 1, archived_at != NULL`; promoted rows have `scope = 'PROJECT'`; leftover row has `archived = 1, archived_at != NULL`; both `ref_name IS NULL` rows are untouched |

### IT-15: Finalize `dryRun: true` Exact Counts & Zero Writes
| Field | Value |
|-------|-------|
| **ID** | IT-15 |
| **Priority** | High |
| **Requirement** | STORY 6, STORY 10, UC-06, UC-10, BR-11 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Snapshot DB row hashes before calling `POST /api/kb/refs/finalize` with `dryRun: true` | Baseline captured |
| 2 | Execute `dryRun: true` | Returns `200 OK`, exact `promoteCount`, `supersedeCount`, `archiveCount`, `obsoleteSnapshotCount`, `auditId: null`, `snapshotRetention: null`; DB row hashes unchanged |

### IT-16: Finalize Idempotency & `Idempotency-Key` Replay / `409` Conflict
| Field | Value |
|-------|-------|
| **ID** | IT-16 |
| **Priority** | High |
| **Requirement** | STORY 6, UC-06, BR-08, ADR-06, `KB_IDEMPOTENCY_KEY_CONFLICT` |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call finalize with `Idempotency-Key: idem-001` | Returns `200 OK`, `idempotentReplay: false`, writes 1 audit row |
| 2 | Replay identical request + `Idempotency-Key: idem-001` | Returns `200 OK`, `idempotentReplay: true`, still only 1 audit row |
| 3 | Call with `Idempotency-Key: idem-001` and different `refName` | Returns `409 KB_IDEMPOTENCY_KEY_CONFLICT` |
| 4 | Call finalize again with NO key on already-finalized ref | Returns `200 OK` with `0 / 0 / 0` counts |

### IT-17: Finalize Authz Matrix via Hono `app.request()`
| Field | Value |
|-------|-------|
| **ID** | IT-17 |
| **Priority** | Critical |
| **Requirement** | STORY 7, STORY 8, UC-07, UC-08, BR-09, `KB_FINALIZE_UNAUTHORIZED`, `KB_FINALIZE_FORBIDDEN` |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/authz-matrix-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | No token | `401 KB_FINALIZE_UNAUTHORIZED` |
| 2 | Non-owner (`dryRun: true` and `dryRun: false`) | `403 KB_FINALIZE_FORBIDDEN` (zero writes) |
| 3 | Branch owner on own ref | `200 OK` |
| 4 | Admin (`KB_MANAGE` / `RBAC_MANAGE`) on orphaned ref | `200 OK` |
| 5 | CI service token (`KB_MANAGE`, `triggerSource: 'ci'`) | `200 OK`, `kb_ref_finalize_audit.actor = 'ci:github-actions'` |

### IT-18: Finalize Error Semantics (`404` / `409` / `422`)
| Field | Value |
|-------|-------|
| **ID** | IT-18 |
| **Priority** | High |
| **Requirement** | STORY 6, STORY 9, UC-06, UC-09, BR-10, ADR-01 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Unknown `projectId` | `404 KB_PROJECT_NOT_FOUND` |
| 2 | Unverified merge, `dryRun: false`, `override: false` | `409 KB_MERGE_NOT_VERIFIED` |
| 3 | `refName === 'main'` (`mergedInto: 'main'`) or sentinel `refName: 'detached'` / `'workspace'` | `422 KB_INVALID_FINALIZE_TARGET` |

### IT-19: `kb_ref_finalize_audit` Append-Only & Complete Fields
| Field | Value |
|-------|-------|
| **ID** | IT-19 |
| **Priority** | High |
| **Requirement** | STORY 10, UC-10, BR-11, ADR-06 |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-finalize.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute finalize with Tier-3 `override: true` | Audit row records `actor`, `ref_name`, `merged_into`, `verification_source='manual-override'`, `merge_status='unverified'`, `override=1`, `promote_count`, `supersede_count`, `archive_count`, `created_at` |
| 2 | Inspect `kb-refs-routes.ts` & `RefFinalizeRepository` | Zero `UPDATE`/`DELETE` routes or methods exist for `kb_ref_finalize_audit` |

### IT-20: `/reconcile` Empty Guard (`422`), Batch Cap (`50`), & Grace-Period Cleanup
| Field | Value |
|-------|-------|
| **ID** | IT-20 |
| **Priority** | High |
| **Requirement** | STORY 6, STORY 7, UC-07, BR-08, BR-12, ADR-03, ADR-07, `KB_RECONCILE_EMPTY_REFS` |
| **File** | `backend/src/modules/memory/refs/__tests__/ref-reconcile.it.test.ts` |
| **Test Data** | `testdata/finalize-payloads-testdata.csv` |

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /api/kb/refs/reconcile` with `activeRefs: []` | `422 KB_RECONCILE_EMPTY_REFS` |
| 2 | Non-admin passes `allowEmptyActiveRefs: true` | `403 KB_FINALIZE_FORBIDDEN` |
| 3 | Seed 60 stale refs and reconcile with valid `activeRefs` | Processes max 50 (`truncated: true`, `remainingCount: 10`) |
| 4 | Run `RefGraceCleanupService` with `gracePeriodDays = 7` | Deletes `WORKSPACE` rows with `archived=1 AND ref_name IS NOT NULL AND archived_at < cutoff`; spares rows within grace period AND spares all `ref_name IS NULL` rows |

---

## 4. End-to-End API Tests (E2E-API — `vitest` + `fetch`)

| ID | Priority | File | Traces To | Scenario & Expected Result |
|----|----------|------|-----------|----------------------------|
| **E2E-API-01** | Critical | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 1–3, 6; UC-01–03, 06 | Full HTTP lifecycle: ingest `feature/A` → search `feature/A` (isolated) → search `feature/B` (no leak) → fallback `NULL` (`refFallbackUsed: true`) → finalize `dryRun: true` → finalize `dryRun: false` → entry retrievable in `PROJECT` |
| **E2E-API-02** | High | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 7; UC-07; BR-12 | `GET /api/kb/refs/active?projectId=sa4e` returns `200` with `workspaceEntryCount`, `projectEntryCount`, `archivedCount`, `owner`, `mergeVerificationStatus`; excludes `ref_name IS NULL` |
| **E2E-API-03** | High | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 1, 6; UC-01, 06; ADR-01 | `POST /api/kb/refs/finalize` with `refName: 'refs/heads/SA4E-445'` normalizes to `'SA4E-445'`; invalid chars or 256-char ref returns `400 KB_INVALID_REF_NAME` |
| **E2E-API-04** | Critical | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 8; UC-08; BR-09 | AuthN/AuthZ E2E over HTTP: `401` missing token, `403` non-owner (`dryRun: true` & `false`), `200` owner, `200` admin on orphaned ref |
| **E2E-API-05** | High | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 9; UC-09; BR-10 | Tier-2 `client-git` ancestor evidence records `verificationSource: 'client-git'` + `checkedBy`; Tier-3 `override: true` records `manual-override` |
| **E2E-API-06** | High | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 6; UC-06; BR-08; ADR-06 | `Idempotency-Key` replay returns `200` with `idempotentReplay: true`; different payload with same key returns `409 KB_IDEMPOTENCY_KEY_CONFLICT` |
| **E2E-API-07** | High | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 7; UC-07; ADR-07 | `POST /api/kb/refs/reconcile` rejects empty `activeRefs: []` with `422` and enforces `50`-ref batch cap |
| **E2E-API-08** | Medium | `backend/tests/e2e/kb-refs.e2e.test.ts` | STORY 7; UC-07; BR-08 | All 4 `triggerSource` values (`ci`, `extension`, `reconcile`, `admin-ui`) hit `/api/kb/refs/finalize` and persist `trigger_source` in audit |

*(Test Data: `testdata/ref-names-testdata.csv`, `testdata/finalize-payloads-testdata.csv`, `testdata/authz-matrix-testdata.csv`, `testdata/retrieval-isolation-testdata.csv`)*

---

## 5. End-to-End UI Tests (E2E-UI — Playwright, Admin Portal `backend/src/viewer/admin/`)

All E2E-UI tests live in `backend/tests/e2e/active-refs.ui.e2e.test.ts` and reuse existing Admin Portal Playwright login/navigation helpers where available (`Reuses: adminLogin, navigateToKBManagement`).

| ID | Priority | UI-SPEC / Req | Playwright Test Scenario & Expected Assertion |
|----|----------|---------------|-----------------------------------------------|
| **E2E-UI-01** | High | `AR-01..AR-06`; STORY 7, 10 | Open `KB Management → Active Refs` tab; assert table renders `ref_name`, `WORKSPACE`, `PROJECT`, `Last updated`, `Merge Verify`, and excludes `ref_name IS NULL` |
| **E2E-UI-02** | High | `AR-05`, `CD-06`; BR-12 | Assert safety banner and dialog safety note display exact text `"Personal notes (ref_name IS NULL) are never touched."` |
| **E2E-UI-03** | Medium | `AR-03`, `AR-04`, `AR-09`; UC-07 | Filter input narrows rows by `ref_name`/`owner`; toggling `Include archived` refetches with `includeArchived=true`; unmatched query renders empty state |
| **E2E-UI-04** | High | `CD-01`, `CD-02`; STORY 10, BR-11 | Click `"Promote & Clean"` → modal opens, auto-calls `dryRun: true`, renders `X / Y / Z / N` KPI tiles; Confirm stays disabled while preview loads |
| **E2E-UI-05** | High | `CD-03`, `CD-07`, `CD-10`; BR-10, 11 | Tier 1 (`git-remote`): green `.badge-green` (`✔ git-remote · Verified`), warning banner & typed ref input hidden; checking box enables blue `.btn-primary` Confirm |
| **E2E-UI-06** | High | `CD-03`, `CD-05`, `CD-07`; BR-10, 11 | Tier 2 (`client-git`): yellow `.badge-yellow` (`◐ client-git · Client Evidence`) and `checkedBy` visible in evidence box; checking box enables Confirm |
| **E2E-UI-07** | Critical | `CD-03`, `CD-04`, `CD-08`, `CD-10`; BR-10, 11 | Tier 3 (`manual-override` / Unverified): red `.badge-red` + danger warning banner + exact `ref_name` input visible; typing `"SA4E-445 "` (trailing space) or `"sa4e-445"` (wrong case) keeps red `.btn-danger` disabled; exact `"SA4E-445"` + checkbox enables Confirm |
| **E2E-UI-08** | Critical | `AR-08`, `DIALOG_FORBIDDEN`; BR-09 | Non-owner sees disabled `"Promote & Clean"` button with permission tooltip; simulated `403` on `dryRun` displays `.modal-error` alert and locks Confirm |
| **E2E-UI-09** | High | `DIALOG_SUCCESS`; STORY 6, 10 | Click Confirm → sends `POST {basePath}/api/kb/refs/finalize` with `Idempotency-Key` header; displays `auditId`, executed counts, `snapshotRetention.status`, and refreshes table |
| **E2E-UI-10** | Medium | `CD-09`; STORY 10, BR-11 | Click Cancel or press `Escape` → modal closes, zero `dryRun: false` request sent, reopening resets checkbox & typed input |

*(Test Data: `testdata/admin-ui-testdata.csv`)*

---

## 6. System Integration Tests (SIT — Manual Exploratory / Visual / PG Parity)

| ID | Priority | Requirement | Manual Procedure & Expected Result |
|----|----------|-------------|------------------------------------|
| **SIT-01** | Medium | STORY 10, UI-SPEC §2, §8, §9 | Visually inspect Active Refs table & Confirm Dialog at `1280×800`, `1024×768`, and `390×844`; verify badge color + icon + text pairing and WCAG 2.1 AA contrast (≥ 4.5:1) |
| **SIT-02** | Medium | STORY 10, UI-SPEC §8 | Verify modal `role="dialog"`, `aria-modal="true"`, `Tab`/`Shift+Tab` focus trap, focus restoration to triggering `"Promote & Clean"` button on close, and `role="alert"` announcement |
| **SIT-03** | Critical | STORY 1, 2, 6; ADR-02, ADR-06 | On **PostgreSQL `sa4e_db_test` (NEVER `sa4e_db`)**: run boot migration twice, verify `uq_ke_proj_ref_source` NULL-safe upsert, and confirm `UPDATE`/`DELETE` on `kb_ref_finalize_audit` throws `'kb_ref_finalize_audit is append-only'` |
| **SIT-04** | High | STORY 5, UC-05, BR-07 | On **PostgreSQL `sa4e_db_test`**: execute `runSnapshotRetention()` with 5 `READY` snapshots and 2 active `repository_ref_index_state` pointers; verify V6 FK cascade deletes only obsolete snapshots |
| **SIT-05** | Medium | STORY 4, 11; UC-04, 11; BR-14 | Open real VS Code workspace with 2 git worktrees (`SA4E-445` and another branch) + detached HEAD checkout; verify `ToolProxy` sends distinct `ref_name` and omits it on detached HEAD; verify single canonical `repository_id` |
| **SIT-06** | Medium | STORY 7, 8; UC-07, 08 | Run GitHub Actions CI trigger dry-run smoke test calling `POST /api/kb/refs/finalize` with scoped CI token; verify `200 OK` and `actor = 'ci:github-actions'` in audit record |

*(Test Data: `testdata/pre-seeded-data.csv`, `testdata/admin-ui-testdata.csv`, `testdata/retention-extension-testdata.csv`)*

---

## 7. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| **STORY 1 / UC-01** | BRD §2.3, FSD §3 | PBT-01, PBT-02, PBT-04, UT-01, UT-02, UT-05, UT-06, UT-07, UT-08, IT-01, IT-02, IT-03, E2E-API-01, E2E-API-03, SIT-03 | ✅ |
| **STORY 2 / UC-02** | BRD §2.3, FSD §3 | PBT-05, UT-08, IT-01, IT-02, IT-04, IT-05, IT-06, E2E-API-01, SIT-03 | ✅ |
| **STORY 3 / UC-03** | BRD §2.3, FSD §3 | PBT-06, IT-07, IT-08, IT-09, IT-10, E2E-API-01 | ✅ |
| **STORY 4 / UC-04** | BRD §2.3, FSD §3 | PBT-03, UT-03, UT-04, IT-01, IT-11, SIT-05 | ✅ |
| **STORY 5 / UC-05** | BRD §2.3, FSD §3 | UT-16, IT-12, IT-13, SIT-04 | ✅ |
| **STORY 6 / UC-06** | BRD §2.3, FSD §3 | PBT-07, PBT-08, UT-03, UT-07, IT-01, IT-02, IT-13, IT-14, IT-15, IT-16, IT-18, IT-20, E2E-API-01, E2E-API-03, E2E-API-06, E2E-UI-02, E2E-UI-09, SIT-03 | ✅ |
| **STORY 7 / UC-07** | BRD §2.3, FSD §3 | PBT-08, IT-17, IT-20, E2E-API-02, E2E-API-07, E2E-API-08, E2E-UI-01, E2E-UI-03, SIT-06 | ✅ |
| **STORY 8 / UC-08** | BRD §2.3, FSD §3 | UT-09, IT-17, E2E-API-04, E2E-UI-08, SIT-06 | ✅ |
| **STORY 9 / UC-09** | BRD §2.3, FSD §3 | UT-10, UT-11, UT-12, IT-18, E2E-API-05, E2E-UI-05, E2E-UI-06, E2E-UI-07 | ✅ |
| **STORY 10 / UC-10** | BRD §2.3, FSD §3 | IT-15, IT-19, E2E-UI-01, E2E-UI-02, E2E-UI-04, E2E-UI-05, E2E-UI-06, E2E-UI-07, E2E-UI-08, E2E-UI-09, E2E-UI-10, SIT-01, SIT-02 | ✅ |
| **STORY 11 / UC-11** | BRD §2.3, FSD §3 | UT-13, UT-14, UT-15, SIT-05 | ✅ |
| **BR-01..BR-03** | FSD §4 | PBT-04, UT-05, UT-06, IT-03, E2E-API-01 | ✅ |
| **BR-04** | FSD §4 | PBT-05, IT-02, IT-04, IT-05, IT-06, SIT-03 | ✅ |
| **BR-05, BR-16** | FSD §4 | PBT-06, IT-07, IT-08, IT-09, IT-10, E2E-API-01 | ✅ |
| **BR-06** | FSD §4 | PBT-03, UT-04, IT-11, SIT-05 | ✅ |
| **BR-07** | FSD §4 | UT-16, IT-12, IT-13, SIT-04 | ✅ |
| **BR-08** | FSD §4 | PBT-07, IT-14, IT-16, IT-20, E2E-API-06, E2E-API-08 | ✅ |
| **BR-09** | FSD §4 | UT-09, IT-17, E2E-API-04, E2E-UI-08, SIT-06 | ✅ |
| **BR-10** | FSD §4 | UT-10, UT-11, UT-12, IT-18, E2E-API-05, E2E-UI-05, E2E-UI-06, E2E-UI-07 | ✅ |
| **BR-11** | FSD §4 | IT-15, IT-19, E2E-UI-04, E2E-UI-05, E2E-UI-06, E2E-UI-07, E2E-UI-09, E2E-UI-10 | ✅ |
| **BR-12** | FSD §4 | PBT-08, UT-07, IT-14, IT-20, E2E-API-02, E2E-UI-02 | ✅ |
| **BR-13** | FSD §4 | PBT-01, UT-01, E2E-UI-07 | ✅ |
| **BR-14** | FSD §4 | UT-13, UT-14, UT-15, SIT-05 | ✅ |
| **BR-15** | FSD §4 | UT-13, UT-14, IT-09 | ✅ |
| **ADR-01..ADR-07** | TDD §3 | PBT-01..03, PBT-05, UT-01..04, UT-16, IT-01..02, IT-05, IT-11..12, IT-14, IT-16, IT-18..20, E2E-API-03, E2E-API-06..07, SIT-03 | ✅ |
| **Error Codes (`400/401/403/404/409/422`)** | FSD §6, TDD §7 | PBT-02, UT-02, UT-06, UT-09, IT-16, IT-17, IT-18, IT-20, E2E-API-03, E2E-API-04, E2E-API-06, E2E-API-07, E2E-UI-08 | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| BRD Stories | 11 | 11 | **100%** |
| FSD Use Cases | 11 | 11 | **100%** |
| Business Rules | 16 | 16 | **100%** |
| TDD ADRs | 7 | 7 | **100%** |
| Error Codes | 10 | 10 | **100%** |
| **Overall** | **55** | **55** | **100%** |
