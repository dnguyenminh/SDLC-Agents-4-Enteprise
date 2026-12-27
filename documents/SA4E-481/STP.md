# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Parent Epic | SA4E-459 (Done) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Ready for Review (Phase 4 — Test Planning) |
| Working Branch | `SA4E-445` (continue on existing branch; do not create a new branch) |
| Extension Version Constraint | `extension/package.json` MUST remain `"1.56.0"` |
| Read-Only Constraint | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2` — wire only, DO NOT MODIFY) |
| Related BRD | `BRD-v1-SA4E-481.docx` |
| Related FSD | `FSD-v1.1-SA4E-481.docx` |
| Related TDD | `TDD-v1.0-SA4E-481.docx` |
| Related UI Spec | `UI-SPEC-v1.0-SA4E-481.docx` |
| Related STC | `STC-v1.0-SA4E-481.xlsx` |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – Senior QA Engineer | Create Master Test Plan (STP), Test Cases (STC), CSV test data, and test diagrams |
| Peer Reviewer | BA Agent – Business Analyst | Review business coverage, BR/AC traceability, and scope discipline (Review Gate) |
| Technical Reviewer | Scrum Master – SDLC Orchestrator | Verify quality gates, constraints, and Phase 4 exit readiness |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | QA Agent | Initial Master Test Plan covering 6 test levels (68 test cases, 91.2% automated), RTM 100% coverage across STORY 1–11 / UC-01–11 / BR-01–16 / ADR-01–07, safety constraints, and diagram index |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| BA Agent (Business Coverage Review) | ☐ I agree and confirm the test plan covers all BRD/FSD requirements |
| Scrum Master (Phase 4 Gate) | ☐ I agree and confirm Phase 4 exit criteria are met |

---

## 1. Introduction

### 1.1 Purpose

This Master Software Test Plan (STP) defines the comprehensive testing strategy, scope, environments, test data, risks, metrics, and traceability matrix for **SA4E-481** (*Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)*).

It validates that:
- Document and knowledge base entries (`knowledge_entries`, `knowledge_chunk`) are isolated by `ref_name` with default `WORKSPACE` scope on feature branches, `PROJECT` scope on default/release branches or approved artifacts, and strict rejection of direct `SHARED` ingest.
- Re-indexing uses NULL-safe upsert keyed on `(project_id, ref_name, source)` across both SQLite and PostgreSQL SQL contracts — replacing instead of duplicating.
- Retrieval prefers the active `ref_name`, falls back explicitly to `ref_name IS NULL` (`refFallbackUsed: true`), never mixes unrelated branches, and preserves `user_id` isolation.
- Code indexing reuses one canonical `repository_id` per `(project_id, repo_key)` (worktree-stable) and wires `runSnapshotRetention()` **without modifying** `backend/src/engine/db/snapshot-retention.ts`.
- The single idempotent finalize service (`POST /api/kb/refs/finalize`), reconciliation endpoint (`POST /api/kb/refs/reconcile`), and Admin Portal manual fallback (`backend/src/viewer/admin/`) enforce authorization, 3-tier merge verification, dry-run zero-write previews, immutable append-only audit logs, and personal note protection (`ref_name IS NULL`).
- The VS Code extension remains a thin `ref_name` pass-through at version **`"1.56.0"`** and passes `npm run test:boundaries`.

### 1.2 Test Objectives

1. Verify **100% functional coverage** of `STORY 1–11`, `UC-01–11`, `BR-01–16`, and `ADR-01–07` with zero untestable or out-of-scope cases.
2. Prove **zero cross-branch RAG contamination** and **zero cross-user note leakage** during Pass 1 (active ref) and Pass 2 (`NULL` fallback) retrieval.
3. Prove **NULL-safe upsert & finalize idempotency** via both property-based testing (`fast-check`) and integration tests (`makeTempDb()` SQLite + PG SQL contract checks).
4. Verify **safety guardrails**: zero destructive operations against production DB `sa4e_db`, wire-only retention tests via `v6-snapshot-fixture.ts`, `422` empty-refs guard on `/reconcile`, and mandatory Admin Confirm Dialog (`manual-override` warning + exact case-sensitive `ref_name` check).
5. Maximize test automation (**91.2% automated** across PBT, UT, IT, E2E-API, and E2E-UI), reserving manual SIT only for visual/contrast, keyboard focus trap/a11y, live PG parity, and multi-worktree IDE verification.

### 1.3 References

| Document | Location |
|----------|----------|
| Business Requirements Document (v1.0) | `BRD-v1-SA4E-481.docx` |
| Functional Specification Document (v1.1) | `FSD-v1.1-SA4E-481.docx` |
| Technical Design Document (v1.0) | `TDD-v1.0-SA4E-481.docx` |
| UI Specification — Admin Portal "Promote & Clean" (v1.0) | `UI-SPEC-v1.0-SA4E-481.docx` |
| Software Test Cases (v1.0) | `STC-v1.0-SA4E-481.xlsx` |
| CSV Test Data Directory | `documents/SA4E-481/testdata/*.csv` |
| Snapshot Retention Implementation (READ-ONLY) | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`) |
| Test Harness | `backend/src/__tests__/sa4e-testkit.ts` (`makeTempDb()`) |

---

## 2. Test Strategy

### 2.1 Test Levels (6-Level Pyramid)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| **PBT** | Correctness properties (random inputs: ref normalization, repo key equivalence, upsert idempotency, branch isolation, personal notes invariance) | Automated | `fast-check` + `vitest` |
| **UT** | Unit & edge-case tests (`normalizeRefName`, `validateRefName`, `isSentinelRef`, `computeRepoKey`, scope resolver, `CHUNK_COLUMNS`, `RefAuthzGuard`, `MergeVerificationService`, `git-ref-resolver`, `ToolProxy`, read-only/version checks) | Automated | `vitest` |
| **IT** | Integration tests (temp SQLite via `sa4e-testkit.ts` `makeTempDb()`, V6 snapshot fixture `v6-snapshot-fixture.ts`, PG SQL contract verification, Hono in-process `app.request()`) | Automated | `vitest` + `makeTempDb()` + Hono `app.request()` |
| **E2E-API** | REST endpoint E2E against running backend server (`/api/kb/refs/finalize`, `/api/kb/refs/active`, `/api/kb/refs/reconcile`, full ingest→search→finalize lifecycle) | Automated | `vitest` + `fetch` |
| **E2E-UI** | Browser UI E2E against Admin Portal SPA (`backend/src/viewer/admin/` — Active Refs tab, Mandatory Confirm Dialog, 3-tier badges, `manual-override` typing check, `403` state, safety note) | Automated | Playwright (`@playwright/test`) |
| **SIT** | Manual exploratory, WCAG contrast/responsive visuals, keyboard focus trap/a11y, live PG `sa4e_db_test` parity & retention cascade, real VS Code worktree switching, CI token smoke test | Manual | Browser / psql (`sa4e_db_test`) / VS Code |

### 2.2 Test Cases Summary

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 8 | 8 | 0 |
| UT | 16 | 16 | 0 |
| IT | 20 | 20 | 0 |
| E2E-API | 8 | 8 | 0 |
| E2E-UI | 10 | 10 | 0 |
| SIT | 6 | 0 | 6 |
| **Total** | **68** | **62 (91.2%)** | **6 (8.8%)** |

### 2.3 Test Execution Flow

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

Execution proceeds strictly left-to-right from fastest/cheapest deterministic gates (**PBT → UT → IT**) to full-stack verification (**E2E-API → E2E-UI → SIT**). Any failure opens a defect feedback loop back to DEV, followed by targeted re-test and regression of the impacted level before advancing.

### 2.4 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify all 11 UCs, 16 BRs, and 4 finalize triggers behave per FSD/TDD | Yes |
| Property-Based Testing | Random input invariants for normalization, isolation, upsert, idempotency | Yes |
| Security & Authorization Testing | 401/403 matrix (incl. `dryRun`), `user_id` isolation, append-only audit log, SQL/shell injection safety, direct `SHARED` block | Yes |
| UI/UX & Accessibility Testing | Admin Portal Active Refs list, Confirm Dialog guardrails, WCAG 2.1 AA contrast & focus trap | Yes |
| Compatibility / Boundary Testing | Legacy callers omitting `ref_name`, `extension/package.json` = `"1.56.0"`, `npm run test:boundaries`, PG 12–16 `COALESCE` index | Yes |
| Non-Functional (Performance) | `EXPLAIN QUERY PLAN` index usage on `idx_ke_project_ref` / `idx_kc_project_ref`; finalize/reconcile batch caps | Yes |
| Destructive Prod DB Testing | Any write/drop/truncate on production `sa4e_db` | **NO (FORBIDDEN)** |

### 2.5 Test Approach & Safety Rules

1. **Zero production DB risk:** All automated SQLite tests use isolated temporary files created by `makeTempDb()` (`backend/src/__tests__/sa4e-testkit.ts`). PostgreSQL verification in SIT runs exclusively on **`sa4e_db_test`** (never `sa4e_db`).
2. **Wire-only retention verification:** `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`) is strictly **read-only**. Integration tests provision the V6 FK tables via test-only fixture `backend/src/__tests__/helpers/v6-snapshot-fixture.ts` so `runSnapshotRetention()` runs end-to-end without altering production schema or retention code.
3. **Real routing in IT:** Hono route integration tests invoke `app.request()` against the real route registrar — never bypassing middleware or mocking the SQLite adapter.
4. **External mock boundaries:** Only external services that cannot run locally (GitHub/GitLab Tier-1 Remote API, injected `runSnapshotRetention()` failure simulation) are stubbed/mocked.
5. **Extension constraints:** Automated verification asserts `extension/package.json` version === `"1.56.0"` and executes `cd extension && npm run test:boundaries`.
6. **Admin UI Design Gate:** During Phase 6, QA verifies that DEV ran `design_gate_run` on `backend/src/viewer/admin/` edits (`active-refs-dialogs.js`, `active-refs-page.js`, `index.html`).

### 2.6 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| PBT / UT | Phase 5 backend/extension modules implemented; TypeScript compiles (`npm run build` / `tsc`) |
| IT | PBT & UT passing; `makeTempDb()` + `v6-snapshot-fixture.ts` available; boot schema ensure wired |
| E2E-API | IT passing; backend server running with health check `GET /health` returning `200`; test DB seeded from `testdata/*.csv` |
| E2E-UI | E2E-API passing; Admin Portal SPA serving `Active Refs` tab; Playwright configured |
| SIT | E2E-UI passing; `sa4e_db_test` available for PG parity checks; VS Code test workspace with 2 git worktrees ready |

### 2.7 Exit Criteria

| Level | Exit Criteria |
|-------|---------------|
| PBT / UT | 100% pass (24/24); `extension/package.json` === `"1.56.0"`; `npm run test:boundaries` pass; `snapshot-retention.ts` byte-identical to `8ddf70d2` |
| IT | 100% pass (20/20); real SQLite `makeTempDb()` & Hono `app.request()` used; 0 orphan chunks; 0 NULL-ref mutations |
| E2E-API | 100% pass (8/8); all HTTP status codes (`200/400/401/403/404/409/422`) verified |
| E2E-UI | 100% pass (10/10); zero console errors; screenshots captured for evidence |
| SIT | 100% executed (6/6); 0 Critical defects; 0 Major security/isolation defects; `sa4e_db_test` PG trigger & retention verified |
| Overall Phase 6 | 100% test execution, pass rate ≥ 95% (target 100%), `design_gate_run` PASS evidence confirmed |

---
## 3. Test Scope

### 3.1 Test Coverage Overview

![Test Coverage](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

### 3.2 Features In Scope

| # | Feature / Story | Priority | FSD / TDD Ref | Test Levels |
|---|-----------------|----------|---------------|-------------|
| 1 | Branch-isolated ingest & default `WORKSPACE` scope; deny direct `SHARED` | MUST HAVE | UC-01, BR-01..03, BR-13, BR-15, ADR-01 | PBT, UT, IT, E2E-API, SIT |
| 2 | NULL-safe upsert on `(project_id, ref_name, source)` (SQLite & PG contract) | MUST HAVE | UC-02, BR-04, ADR-02 | PBT, UT, IT, E2E-API, SIT |
| 3 | Branch-isolated retrieval with explicit `NULL` fallback & `user_id` isolation | MUST HAVE | UC-03, BR-05, BR-15, BR-16 | PBT, IT, E2E-API |
| 4 | Canonical `repository_id` dedupe by `(project_id, repo_key)` (worktree-stable) | MUST HAVE | UC-04, BR-06, ADR-05 | PBT, UT, IT, SIT |
| 5 | Post-index `runSnapshotRetention()` wiring (wire-only, active pointers protected) | MUST HAVE | UC-05, BR-07, ADR-04 | UT, IT, SIT |
| 6 | Single idempotent finalize service (`POST /api/kb/refs/finalize`) & grace cleanup | MUST HAVE | UC-06, BR-08, BR-12, ADR-03, ADR-06 | PBT, IT, E2E-API, E2E-UI |
| 7 | Four finalize triggers (CI, Extension, Reconcile `422`/50-cap, Admin UI) | MUST HAVE | UC-07, BR-08, BR-12, ADR-07 | IT, E2E-API, E2E-UI, SIT |
| 8 | Authorization matrix (branch owner vs admin `KB_MANAGE`/`RBAC_MANAGE` vs 403/401) | MUST HAVE | UC-08, BR-09 | UT, IT, E2E-API, E2E-UI, SIT |
| 9 | 3-tier merge verification (`git-remote`, `client-git`, `manual-override`) | MUST HAVE | UC-09, BR-10, BR-13 | UT, IT, E2E-API, E2E-UI |
| 10 | Mandatory Confirm Dialog (auto dry-run, badge, checkbox, exact ref input, audit) | MUST HAVE | UC-10, BR-11, BR-13, UI-SPEC | IT, E2E-UI, SIT |
| 11 | Extension thin pass-through (`1.56.0`, `test:boundaries`, detached HEAD omission) | SHOULD HAVE | UC-11, BR-14, BR-15 | UT, SIT |

### 3.3 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Bumping `extension/package.json` beyond `"1.56.0"` | Explicitly forbidden by SM directive & BR-14 |
| 2 | Modifying `backend/src/engine/db/snapshot-retention.ts` | Already implemented (commit `8ddf70d2`); wire-only (BR-07, ADR-04) |
| 3 | Destructive tests or migrations against production DB `sa4e_db` | Prohibited for data safety; use `makeTempDb()` or `sa4e_db_test` |
| 4 | New UI for `PROJECT → SHARED` promotion queue | Out of scope; existing human-in-the-loop promotion flow is unchanged |
| 5 | Changes to `extension/svelte/*` webviews | Admin Portal fallback lives in `backend/src/viewer/admin/` (UI-SPEC) |
| 6 | Hardcoded branch names, project IDs, or CI workflow names | Prohibited; all defaults are configurable (`KB_DEFAULT_BRANCHES`, etc.) |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL / Target | Database | Purpose |
|-------------|--------------|----------|---------|
| Unit / PBT / IT | Local Node.js 22.x + Vitest | Temp SQLite via `makeTempDb()` + `v6-snapshot-fixture.ts` | Automated PBT, UT, and IT (Hono `app.request()`) |
| E2E-API / E2E-UI | `http://127.0.0.1:9186` (configurable `CODE_INTEL_PORT`) | Temp SQLite / `sa4e_db_test` | REST E2E + Playwright Admin Portal tests |
| SIT (PG Parity) | Local test instance | PostgreSQL `sa4e_db_test` (PG 12–16) | Verify `COALESCE` unique index, `trg_krfa_immutable` trigger, V6 retention cascade |
| Production | **NEVER TARGETED** | `sa4e_db` (**FORBIDDEN**) | Zero destructive testing allowed |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| Chromium (Playwright) | Latest bundled with `@playwright/test ^1.60.0` | Windows / Linux | Yes (E2E-UI) |
| Desktop viewports | `1280×800`, `1024×768`, `390×844` | — | Yes (SIT-01 responsive check) |

### 4.3 Test Data Requirements

All concrete test vectors live in `documents/SA4E-481/testdata/`:

| File | Domain | Coverage |
|------|--------|----------|
| `pre-seeded-data.csv` | Baseline users, projects, branches, personal notes, legacy `NULL`-ref rows, pre-seeded snapshots | All levels |
| `ref-names-testdata.csv` | `normalizeRefName()`, `validateRefName()`, `isSentinelRef()`, `computeRepoKey()` | PBT-01..03, UT-01..04, E2E-API-03 |
| `ingest-upsert-testdata.csv` | Default scope (`WORKSPACE`/`PROJECT`/`USER`), direct `SHARED` reject, NULL-safe upsert, chunk replacement | PBT-04..05, UT-05..08, IT-03..06 |
| `retrieval-isolation-testdata.csv` | Pass 1 exact ref, Pass 2 `NULL` fallback, cross-branch non-leak, `user_id` isolation, Hybrid/CRAG routing | PBT-06, IT-07..10, E2E-API-01 |
| `finalize-payloads-testdata.csv` | `dryRun`, promote/supersede/archive counts, `Idempotency-Key` replay & `409`, 3-tier merge verification, `/reconcile` guards | PBT-07..08, UT-10..12, IT-14..20, E2E-API-05..08 |
| `authz-matrix-testdata.csv` | Unauthenticated `401`, non-owner `403` (incl. `dryRun`), branch owner `200`, admin `KB_MANAGE`/`RBAC_MANAGE`, CI service token | UT-09, IT-17, E2E-API-04, E2E-UI-08 |
| `admin-ui-testdata.csv` | Active Refs list, safety banner, Confirm Dialog 3-tier badges, `manual-override` exact typing check, Cancel/Escape | E2E-UI-01..10, SIT-01..02 |
| `retention-extension-testdata.csv` | `keepReady=2`, active pointer protection, `snapshot-retention.ts` read-only check, `extension/package.json` `1.56.0`, worktrees | UT-13..16, IT-11..13, SIT-03..06 |

### 4.4 External Dependencies & Stubs

| System | Dependency | Mock / Stub Strategy |
|--------|-----------|----------------------|
| Git Remote API (GitHub/GitLab) | Tier-1 merge verification (`5 s` timeout) | Stubbed HTTP server/mock in UT/IT/E2E-API for `merged`, `timeout`, `5xx` cases |
| `runSnapshotRetention()` | Commit `8ddf70d2` (wire-only) | Real function executed against `v6-snapshot-fixture.ts` (SQLite) and `sa4e_db_test` (PG); spy-throw used only in IT-13 for warning path |
| `git` CLI | Extension `git-ref-resolver.ts` | Stubbed `execFile` in UT-13 (branch, detached HEAD, non-git, timeout); real git worktrees in SIT-05 |
| Auth / JWT | `/api/kb/refs/*` bearer auth | Test JWT helper minting Owner, Non-Owner, Admin (`KB_MANAGE`/`RBAC_MANAGE`), and CI service tokens |

---

## 5. Test Schedule

| Phase | Duration | Milestone | Exit Artifact |
|-------|----------|-----------|---------------|
| Phase 4: Test Planning | 1 day | STP + STC + CSVs + Draw.io diagrams complete; BA Review Gate APPROVED | `STP.md`, `STC.md`, `testdata/*.csv`, `diagrams/*.png` |
| Phase 5: Implementation + Unit/IT Dev | 2–3 days | DEV implements code + Vitest suites; `design_gate_run` PASS | Passing PBT, UT, IT |
| Phase 6a: Automated Test Execution | 0.5 day | Run PBT, UT, IT, E2E-API, E2E-UI, `npm run test:boundaries` | Automated execution logs |
| Phase 6b: Manual SIT & PG Parity | 0.5 day | Execute `SIT-01..06` on `sa4e_db_test`, Playwright visuals, real VS Code worktrees | `TEST-REPORT-SA4E-481.md` + `evidence/*.png` |
| Phase 6c: Defect Fix & Retest | 0.5–1 day | Fix any Critical/Major defects; targeted regression | Zero open Critical/Major defects |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| QA Engineer | QA Agent | Author STP/STC/CSV/diagrams; execute Phase 6 verification; audit IT test code against real-DB rules; capture evidence |
| BA Agent | BA Agent | Phase 4 Review Gate — confirm 100% business coverage & BR/AC semantics |
| Developer | DEV Agent | Implement backend/extension/Admin UI code + unit/integration tests; fix defects; keep `snapshot-retention.ts` untouched and `extension/package.json` = `1.56.0` |
| Scrum Master | SM Agent | Orchestrate Phase 4→5→6 gates, track `RUN-LOG.md` & `STATUS.json`, attach exported `.docx`/`.xlsx` to Jira |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Accidental write/delete on production DB `sa4e_db` | Critical | Low | Enforce `makeTempDb()` for all automated tests and `sa4e_db_test` exclusively for PG SIT; double-check `DB_NAME` before running any DDL/retention check |
| 2 | Modifying read-only `snapshot-retention.ts` breaks existing retention contract | High | Low | `UT-16` asserts byte/hash identity against commit `8ddf70d2`; test V6 deletion using test-only `v6-snapshot-fixture.ts` |
| 3 | IT tests silently mock DB instead of using real SQLite `makeTempDb()` | High | Medium | Phase 6 QA code review reads actual IT source code and rejects pure-mock integration tests |
| 4 | PG vs SQLite NULL-safe upsert divergence (`COALESCE` index vs `IS` operator) | High | Medium | `IT-02` asserts PG SQL DDL contract; `SIT-03` runs live upsert & `trg_krfa_immutable` trigger test on PG `sa4e_db_test` |
| 5 | `extension/package.json` accidentally bumped or boundary rules violated | Medium | Low | `UT-15` asserts `version === "1.56.0"` and runs `cd extension && npm run test:boundaries` |
| 6 | Admin UI skips `design_gate_run` or hardcodes `/api/...` absolute URLs | Medium | Medium | `E2E-UI-01..10` run under non-root `basePath`; Phase 6 checks `design_gate_run` PASS evidence |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example in SA4E-481 |
|----------|-----------|---------------------|
| **Critical** | Cross-branch/cross-user data leak, personal note deletion, destructive prod DB query, auth bypass | Retrieval returns `feature/B` row for `feature/A`; finalize archives `ref_name IS NULL`; non-owner runs finalize |
| **Major** | Core feature broken, duplicate rows on upsert, non-idempotent finalize, `snapshot-retention.ts` modified | Re-ingest duplicates `knowledge_entries`; `dryRun: true` writes audit row; `422` missing on empty `/reconcile` |
| **Minor** | UI layout/label mismatch, missing tooltip, non-blocking warning text typo | Wrong badge color or missing `checkedBy` label in evidence box |
| **Trivial** | Cosmetic spacing, minor alignment | Minor padding discrepancy in summary bar |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately (blocks Phase 6 exit) | 4 hours |
| P2 | Must fix before release | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Nice to fix, can defer | Next release |

### 8.3 Defect Lifecycle

`New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed` (or `Reopened → In Progress` if retest fails).

---

## 9. Test Metrics & Reporting

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% (68/68) |
| Automation Rate | Automated / Total × 100% | 91.2% (62/68) |
| Pass Rate | Passed / Executed × 100% | ≥ 95% (target 100%) |
| RTM Coverage | Mapped Requirements / Total Requirements × 100% | **100%** |
| Critical Defect Count | Open Critical defects at exit | **0** |
| Defect Density | Defects / Total Test Cases | ≤ 0.1 |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Phase 4 Planning Package (`STP.md`, `STC.md`, `testdata/*.csv`, `diagrams/*.png`) | End of Phase 4 | BA Agent (review), SM, DEV |
| Phase 6 Automated Test Output (Vitest + Playwright + `test:boundaries`) | Every Phase 6 run | SM, DEV |
| Final Test Execution Report (`TEST-REPORT-SA4E-481.docx` + `evidence/*.png`) | End of Phase 6 | All stakeholders |

---

## 10. Requirements Traceability Matrix (RTM — Summary)

Full per-test-case traceability is maintained in `STC-v1.0-SA4E-481.xlsx` (`STC.md` §7). Summary mapping from `STORY 1–11` → `UC-01–11` → `BR-01–16` → `TC-*`:

| BRD Story | FSD UC | Business Rules | TDD ADRs | Covering Test Cases | Coverage |
|-----------|--------|----------------|----------|---------------------|----------|
| STORY 1 | UC-01 | BR-01, BR-02, BR-03, BR-13, BR-15 | ADR-01 | PBT-01, PBT-02, PBT-04, UT-01, UT-02, UT-05, UT-06, UT-07, UT-08, IT-01, IT-02, IT-03, E2E-API-01, E2E-API-03, SIT-03 | ✅ 100% |
| STORY 2 | UC-02 | BR-04 | ADR-02 | PBT-05, UT-08, IT-01, IT-02, IT-04, IT-05, IT-06, E2E-API-01, SIT-03 | ✅ 100% |
| STORY 3 | UC-03 | BR-05, BR-15, BR-16 | — | PBT-06, IT-07, IT-08, IT-09, IT-10, E2E-API-01 | ✅ 100% |
| STORY 4 | UC-04 | BR-06 | ADR-01, ADR-05 | PBT-03, UT-03, UT-04, IT-01, IT-11, SIT-05 | ✅ 100% |
| STORY 5 | UC-05 | BR-07 | ADR-04 | UT-16, IT-12, IT-13, SIT-04 | ✅ 100% |
| STORY 6 | UC-06 | BR-08, BR-12 | ADR-01, ADR-03, ADR-06 | PBT-07, PBT-08, UT-03, UT-07, IT-01, IT-02, IT-13, IT-14, IT-15, IT-16, IT-18, IT-20, E2E-API-01, E2E-API-03, E2E-API-06, E2E-UI-02, E2E-UI-09, SIT-03 | ✅ 100% |
| STORY 7 | UC-07 | BR-08, BR-12 | ADR-07 | PBT-08, IT-17, IT-20, E2E-API-02, E2E-API-07, E2E-API-08, E2E-UI-01, E2E-UI-03, SIT-06 | ✅ 100% |
| STORY 8 | UC-08 | BR-09 | — | UT-09, IT-17, E2E-API-04, E2E-UI-08, SIT-06 | ✅ 100% |
| STORY 9 | UC-09 | BR-10, BR-13 | — | UT-10, UT-11, UT-12, IT-18, E2E-API-05, E2E-UI-05, E2E-UI-06, E2E-UI-07 | ✅ 100% |
| STORY 10 | UC-10 | BR-11, BR-13 | ADR-06 | IT-15, IT-19, E2E-UI-01, E2E-UI-02, E2E-UI-04, E2E-UI-05, E2E-UI-06, E2E-UI-07, E2E-UI-08, E2E-UI-09, E2E-UI-10, SIT-01, SIT-02 | ✅ 100% |
| STORY 11 | UC-11 | BR-14, BR-15 | — | UT-13, UT-14, UT-15, SIT-05 | ✅ 100% |

**Coverage Summary:** 11/11 Stories (**100%**), 11/11 Use Cases (**100%**), 16/16 Business Rules (**100%**), 7/7 ADRs (**100%**).

---

## 11. Appendix

### 11.1 Glossary

| Term | Definition |
|------|------------|
| `ref_name` | Nullable git branch/worktree discriminator on `knowledge_entries`, `knowledge_chunk`, and `code_index_snapshot`. `NULL` = shared/personal/default-branch content. |
| PBT | Property-Based Testing (`fast-check`) validating mathematical invariants over generated inputs. |
| `makeTempDb()` | Helper in `backend/src/__tests__/sa4e-testkit.ts` creating isolated temporary SQLite databases. |
| `v6-snapshot-fixture.ts` | Test-only helper creating V6 snapshot FK tables so `runSnapshotRetention()` runs end-to-end without editing `snapshot-retention.ts`. |
| RTM | Requirements Traceability Matrix linking `STORY` → `UC` → `BR` → `ADR` → `TC-*`. |

### 11.2 Assumptions

- Test environment has Node.js 22.x, Vitest 4.x, `fast-check`, Playwright Chromium, and optional local PostgreSQL `sa4e_db_test`.
- Backend server exposes `/health` and routes `/api/kb/refs/*` under configured `basePath`.
- `backend/src/engine/db/snapshot-retention.ts` remains byte-identical to commit `8ddf70d2`.
- `extension/package.json` remains `"1.56.0"`.

### 11.3 Diagram Index

| # | Diagram | PNG (Rendered) | Draw.io Source (Editable) |
|---|---------|----------------|---------------------------|
| 1 | Test Execution Flow (6-Level Pipeline & Defect Feedback Loop) | [test-execution-flow.png](diagrams/test-execution-flow.png) | [test-execution-flow.drawio](diagrams/test-execution-flow.drawio) |
| 2 | Test Coverage Overview Matrix (STORY 1–11 × 6 Test Levels) | [test-coverage.png](diagrams/test-coverage.png) | [test-coverage.drawio](diagrams/test-coverage.drawio) |
