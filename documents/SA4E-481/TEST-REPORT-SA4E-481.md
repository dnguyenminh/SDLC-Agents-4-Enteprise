# Test Execution Report — SA4E-481

## Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Epic | SA4E-459 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Branch | `SA4E-445` (inherited per project decision — `RUN-LOG.md` entry #5) |
| Executed By | QA Agent |
| Date | 2026-12-27 |
| Environment | Windows / Node.js v24.23.0 / Vitest v4.1.12 / Temp SQLite (`makeTempDb()`) + Hono `app.request()` |
| Related Documents | `BRD-v1-SA4E-481.docx`, `FSD-v1.1-SA4E-481.docx`, `TDD-v1.0-SA4E-481.docx`, `UI-SPEC-v1.0-SA4E-481.docx`, `STP-v1.0-SA4E-481.docx`, `STC-v1.0-SA4E-481.xlsx` |
| Overall Verdict | **⚠️ CONDITIONAL PASS — Automated Suites Green; E2E-UI / Live PG SIT Pending UAT Gate** |
| Re-test Rounds | 0 (Phase 6 verification pass after Phase 5c idempotency replay fix) |

---

## 1. Executive Summary

Phase 6 automated test execution, IT implementation quality verification, code size-limit compliance, preservation constraint checks, and UI design gate evidence review were executed for **SA4E-481** on branch `SA4E-445`. All executed automated suites passed **100% (33/33 tests across 5 test files)**: 22/22 backend tests (PBT + UT + IT + E2E-API via `app.request()`), 7/7 extension `git-ref-resolver` unit tests, and 4/4 extension `module-boundaries` gate tests. All 35 SA4E-481 TypeScript files meet the ≤ 200 lines/file limit (max 195 lines), and all preservation constraints passed.

Because **Playwright E2E-UI (10 TCs)**, **live server E2E-API (`fetch`)**, and **manual SIT (6 TCs, including live PostgreSQL on `sa4e_db_test`)** were not executed in this automated Phase 6 run — and the legacy Admin Portal `index.html` retains pre-existing `design_gate_run` findings tracked under `SA4E-438` — the overall verdict is **⚠️ CONDITIONAL PASS**.

| Scope | Test Files | Total | Passed | Failed | Pass Rate |
|-------|------------|-------|--------|--------|-----------|
| Backend SA4E-481 (PBT + UT + IT + Hono API) | 3 | 22 | 22 | 0 | 100% |
| Extension `git-ref-resolver` (UT) | 1 | 7 | 7 | 0 | 100% |
| Extension `module-boundaries` (Gate) | 1 | 4 | 4 | 0 | 100% |
| **Total Executed (Phase 6)** | **5** | **33** | **33** | **0** | **100%** |
| E2E-UI (Playwright) — Not Run | — | 10 | 0 | 0 | N/A (Pending SIT/UAT) |
| Manual SIT (incl. PG `sa4e_db_test`) — Not Run | — | 6 | 0 | 0 | N/A (Pending SIT/UAT) |

---

## 2. Automated Test Results

### 2.1 Execution Commands & Results

**Backend (run from `backend/`):**
```text
node ..\node_modules\vitest\vitest.mjs run src/__tests__/sa4e-481-ref-normalizer.test.ts src/__tests__/sa4e-481-isolation-upsert.test.ts src/__tests__/sa4e-481-finalize-api.test.ts
```

**Extension (run from `extension/`):**
```text
node ..\node_modules\vitest\vitest.mjs run src/proxy/__tests__/git-ref-resolver.test.ts
node ..\node_modules\vitest\vitest.mjs run src/pi-workflow/__tests__/module-boundaries.gate.test.ts
```

> **Environment Note:** Direct `npm run test:boundaries` invocation was blocked by PowerShell sandbox access (`Access to the path 'npm.ps1' is denied`). The exact target script defined in `extension/package.json` (`vitest run src/pi-workflow/__tests__/module-boundaries.gate.test.ts`) was executed directly via `node ..\node_modules\vitest\vitest.mjs` and passed 4/4.

| Test Suite | File | Tests | Passed | Failed | Duration | Status |
|------------|------|-------|--------|--------|----------|--------|
| Backend Ref Normalizer (PBT + UT) | `backend/src/__tests__/sa4e-481-ref-normalizer.test.ts` | 8 | 8 | 0 | 37ms | ✅ PASS |
| Backend Isolation & Upsert (PBT + UT + IT) | `backend/src/__tests__/sa4e-481-isolation-upsert.test.ts` | 6 | 6 | 0 | (incl. in 4.41s) | ✅ PASS |
| Backend Finalize API & Retention (IT + Hono API) | `backend/src/__tests__/sa4e-481-finalize-api.test.ts` | 8 | 8 | 0 | 589ms | ✅ PASS |
| **Backend Subtotal** | **3 files** | **22** | **22** | **0** | **4.41s** | **✅ PASS** |
| Extension Git Ref Resolver (UT) | `extension/src/proxy/__tests__/git-ref-resolver.test.ts` | 7 | 7 | 0 | 415ms | ✅ PASS |
| Extension Module Boundaries (Gate) | `extension/src/pi-workflow/__tests__/module-boundaries.gate.test.ts` | 4 | 4 | 0 | 748ms | ✅ PASS |
| **Extension Subtotal** | **2 files** | **11** | **11** | **0** | **1.16s** | **✅ PASS** |

### 2.2 Detailed Test Coverage Verified

| File | Verified Scenarios / STC References |
|------|-------------------------------------|
| `sa4e-481-ref-normalizer.test.ts` | UT-01 (`refs/heads/` stripping, `refs/tags/` preserved, exact case), UT-02 (invalid chars, leading `-`, `..`, length 255/256), UT-03 (`isSentinelRef` for `detached`/`workspace`), `isDefaultBranch` + `KB_DEFAULT_BRANCHES`, UT-04 (`computeRepoKey` SSH/HTTPS + local fallback), PBT-01 (idempotency ×100), PBT-02 (invalid chars ×100 & len>255 ×50), PBT-03 (SSH/HTTPS invariance ×100) |
| `sa4e-481-isolation-upsert.test.ts` | UT-05 (`resolveIngestScope` WORKSPACE/PROJECT/USER + `KB_DEFAULT_BRANCHES`), PBT-04/UT-06 (case-insensitive direct `SHARED` rejection ×50), PBT-05 (NULL-safe upsert replace-not-duplicate for `(sa4e, SA4E-445)`, `(sa4e, null)`, `(null, null)`), cross-branch separation for identical `source`, idempotent double invocation of `ensureRefIsolationSchema`, PBT-06 (branch A sees A + NULL fallback, never leaks branch B or other user's private `USER` note) |
| `sa4e-481-finalize-api.test.ts` | `GET /api/kb/refs/active` (401 without JWT, `projectEntryCount`, `mergeVerificationStatus`), `POST /api/kb/refs/finalize` (`dryRun` zero-write + `obsoleteSnapshotCount` + `maskedOnPromoteCount`), execute promote/supersede/archive + NULL note protection + `Idempotency-Key` replay + 409 `KB_IDEMPOTENCY_KEY_CONFLICT` + append-only trigger rejection on `UPDATE`/`DELETE`, SEC-01 403 for non-owner and multi-owner branches + admin bypass, 3-tier verification (stale client-git 409 + `manual-override`), `reconcile` 422 empty `activeRefs` + batch cap 50, `RefGraceCleanupService` deletes only expired archived `WORKSPACE` non-NULL rows, unique `repo_key` per project + `runSnapshotRetention()` wiring |
| `git-ref-resolver.test.ts` | `normalizeRefName` valid/invalid, `resolveActiveRef` (`shell: false`, 2s timeout), detached/error/timeout returns `undefined`, `checkAncestorEvidence` pass/fail, `injectRefIfSupported` injects only on 5 supported tools without overwriting explicit `ref_name` |
| `module-boundaries.gate.test.ts` | 4/4 architectural boundary assertions pass |

---

## 3. IT Test Implementation Quality Review (vs. `STC-v1.0-SA4E-481.xlsx`)

| Check | STC Requirement | Actual Implementation | Result |
|-------|-----------------|-----------------------|--------|
| Real SQLite DB | Use `makeTempDb()` — no mocked DB | All IT suites call `makeTempDb()` and close in `afterEach` | ✅ PASS |
| V6 FK Fixture | Use `v6-snapshot-fixture.ts` | `createV6SnapshotTables`, `seedSnapshot`, `seedRefPointer`, `countSnapshots` used with real FK constraints | ✅ PASS |
| Real Hono Routing | Use Hono `app.request()` | `sa4e-481-finalize-api.test.ts` mounts `createKbRefsRoutes` on `new Hono()` and executes real `app.request()` with signed HS256 JWTs | ✅ PASS |
| No All-Mock IT Tests | Zero `vi.mock()` / `jest.mock()` on local DB/HTTP | Regex scan across all 4 SA4E-481 test files + fixture returned **0 matches** for `vi.mock(` / `jest.mock(` | ✅ PASS |
| Acceptable External Stub | External paid/remote Git APIs may be stubbed | Only `GitRemoteVerifier` interface is injected in `sa4e-481-finalize-api.test.ts` | ✅ PASS |

**Quality Note (Expected stderr):** `sa4e-481-finalize-api.test.ts` logged `SQLITE_CONSTRAINT_UNIQUE` on `INSERT INTO repository (id, project_id, display_name, repo_key)` — this is the intentional assertion verifying `repo_key` uniqueness enforcement.

---

## 4. Preservation Constraints & Line-Count Audit

### 4.1 Preservation Constraints

| Constraint | Verification | Status |
|------------|--------------|--------|
| `extension/package.json` version === `"1.56.0"` | Parsed JSON version: `"1.56.0"` | ✅ PASS |
| `backend/src/engine/db/snapshot-retention.ts` unmodified | `git diff --stat -- backend/src/engine/db/snapshot-retention.ts` returned empty | ✅ PASS |
| No destructive test against production DB `sa4e_db` | Scan for `sa4e_db|PGHOST|DATABASE_URL|postgresql://` across all SA4E-481 tests returned **0 matches** | ✅ PASS |
| No source code modified / no commit / no push / no tag in Phase 6 | QA executed read-only checks + report generation only | ✅ PASS |

### 4.2 Line-Count Audit (Limit: ≤ 200 lines/file)

**Result: 35/35 TypeScript files ≤ 200 lines (0 violations).**

| File | Lines | Status |
|------|-------|--------|
| `backend/src/shared/git-ref-normalizer.ts` | 105 | ✅ OK |
| `backend/src/engine/pipeline/snapshot-git-revision.ts` | 187 | ✅ OK |
| `backend/src/engine/pipeline/snapshot-index-bridge.ts` | 166 | ✅ OK |
| `backend/src/modules/memory/engine/crud-upsert.ts` | 88 | ✅ OK |
| `backend/src/modules/memory/engine/crud.ts` | 119 | ✅ OK |
| `backend/src/modules/memory/models.ts` | 133 | ✅ OK |
| `backend/src/modules/memory/search-filters.ts` | 194 | ✅ OK |
| `backend/src/modules/memory/engine/search-filter-sql.ts` | 168 | ✅ OK |
| `backend/src/modules/memory/schema/tables.ts` | 158 | ✅ OK |
| `backend/src/modules/memory/schema/indexes.ts` | 55 | ✅ OK |
| `backend/src/modules/memory/definitions/search.ts` | 80 | ✅ OK |
| `backend/src/modules/memory/dispatchers/search.ts` | 149 | ✅ OK |
| `backend/src/modules/memory/dispatchers/crud-ingest.ts` | 134 | ✅ OK |
| `backend/src/modules/memory/dispatchers/helpers.ts` | 99 | ✅ OK |
| `backend/src/modules/memory/dispatchers/ingest-entry-support.ts` | 129 | ✅ OK |
| `backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts` | 195 | ✅ OK |
| `backend/src/modules/memory/refs/ref-authz-guard.ts` | 130 | ✅ OK |
| `backend/src/modules/memory/refs/ref-finalize-helpers.ts` | 57 | ✅ OK |
| `backend/src/modules/memory/refs/ref-finalize-repo.ts` | 194 | ✅ OK |
| `backend/src/modules/memory/refs/ref-finalize-service.ts` | 158 | ✅ OK |
| `backend/src/modules/memory/refs/ref-grace-cleanup.ts` | 47 | ✅ OK |
| `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts` | 140 | ✅ OK |
| `backend/src/modules/memory/refs/ref-merge-verifier.ts` | 129 | ✅ OK |
| `backend/src/modules/memory/refs/ref-models.ts` | 141 | ✅ OK |
| `backend/src/modules/memory/refs/ref-reconcile-service.ts` | 77 | ✅ OK |
| `backend/src/server/routes/kb-refs-routes.ts` | 145 | ✅ OK |
| `backend/src/server/HttpRouteRegistrar-routes.ts` | 150 | ✅ OK |
| `backend/src/__tests__/sa4e-481-ref-normalizer.test.ts` | 125 | ✅ OK |
| `backend/src/__tests__/sa4e-481-isolation-upsert.test.ts` | 151 | ✅ OK |
| `backend/src/__tests__/sa4e-481-finalize-api.test.ts` | 179 | ✅ OK |
| `backend/src/__tests__/helpers/v6-snapshot-fixture.ts` | 83 | ✅ OK |
| `extension/src/proxy/git-ref-resolver.ts` | 122 | ✅ OK |
| `extension/src/proxy/__tests__/git-ref-resolver.test.ts` | 71 | ✅ OK |
| `extension/src/proxy/ToolProxy.ts` | 90 | ✅ OK |
| `extension/src/indexer-http.ts` | 134 | ✅ OK |

---

## 5. UI Design Gate Evidence (`design_gate_run` — Phase 5b)

| Field | Value |
|-------|-------|
| Tool | `design_gate_run` |
| Run ID | `run_1798317473320_2ir1gw6o` |
| Target | `backend/src/viewer/admin/index.html` (legacy Admin Portal host page) |
| Score | `0.5` |
| Pass / Fail | `pass: false` |
| Remediation Done | `A3` fixed at line 80 of `backend/src/viewer/admin/index.html` during Phase 5b |
| Justification | Remaining failures are pre-existing legacy shell issues outside SA4E-481 scope, justified and tracked under follow-up ticket **`SA4E-438`** per UI Design Gate policy |

---

## 6. Test Metrics & Open Items

| Metric | Target | Actual | Status |
|--------|--------|--------|--------|
| Executed Automated Pass Rate | 100% | 100% (33/33) | ✅ Met |
| Backend SA4E-481 Suites | 3/3 pass | 3/3 pass (22/22) | ✅ Met |
| Extension SA4E-481 + Boundary Gate | 2/2 pass | 2/2 pass (11/11) | ✅ Met |
| IT Quality (Real DB + Hono, No All-Mock) | 100% compliant | 100% compliant | ✅ Met |
| File Line-Count Limit (≤ 200 LOC) | 0 violations | 0 violations (35/35) | ✅ Met |
| Preservation Constraints | 3/3 pass | 3/3 pass | ✅ Met |
| Critical / Major Defects Open | 0 | 0 | ✅ Met |
| STC E2E-UI / Manual SIT Coverage | Completed pre-release | Not yet run (10 E2E-UI + 6 SIT) | ⚠️ Pending UAT/SIT |

### Open Follow-Ups (Non-Blocking for Phase 6 Automated Gate)
1. **Live SIT / PostgreSQL (`sa4e_db_test`)** — Execute STC SIT-01..06 including real PostgreSQL DDL/index migration verification on `sa4e_db_test` (never `sa4e_db`).
2. **Playwright E2E-UI** — Execute Admin Portal Active Refs & Confirm Dialog UI tests (E2E-UI-01..10) against a running server.
3. **Legacy Design Gate Follow-Up** — Track remaining `index.html` findings from `run_1798317473320_2ir1gw6o` under **`SA4E-438`**.

---

## 7. Evidence Summary

- Backend vitest run: `3 passed (3)`, `22 passed (22)`, duration `4.41s`.
- Extension `git-ref-resolver.test.ts`: `1 passed (1)`, `7 passed (7)`, duration `415ms`.
- Extension `module-boundaries.gate.test.ts`: `1 passed (1)`, `4 passed (4)`, duration `748ms`.
- `extension/package.json` version: `1.56.0`.
- `git diff --stat -- backend/src/engine/db/snapshot-retention.ts`: empty.
- UI design gate: `run_1798317473320_2ir1gw6o` (score `0.5`, `pass: false`, `A3` fixed line 80, justified under `SA4E-438`).

---

## Appendix A: Re-test History

| Round | Date | Summary | Result |
|-------|------|---------|--------|
| Phase 5c (prior) | 2026-12-27 | Initial automated test creation; fixed idempotency replay bug in `ref-finalize-service.ts` (`+2/-1` lines) | 22/22 backend PASS |
| Phase 6 (this report) | 2026-12-27 | Independent QA re-execution of backend + extension suites, IT quality review, line-count & constraint verification, design gate review | 33/33 executed PASS — ⚠️ CONDITIONAL PASS |
