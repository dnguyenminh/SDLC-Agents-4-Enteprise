# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-468: [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 |
| Title | [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-468.docx |
| Related FSD | FSD-v1.0-SA4E-468.docx |
| Related TDD | TDD-v1.4-SA4E-468.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | SM Agent – Scrum Master | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — derived from BRD v1.0, FSD v1.0, TDD v1.4 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Test Plan defines the strategy, scope, schedule, resources, and deliverables for testing the **KB Enrichment Backlog Drain + Corpus Visibility Audit** feature (SA4E-468) in the SDLC-Agents-4-Enterprise backend. The ticket addresses four measured problems in the Knowledge Base (KB):

1. **15,372 FAILED enrichment tasks** (100% `CODE_ENRICHMENT`, 96.9% `context_overflow` root cause)
2. **9,377 PENDING tasks** the worker could not clear (9,133 in scope: `TAG_ENRICHMENT` + `CODE_ENRICHMENT`)
3. **No backoff and no dead-letter usage** — transient failures retried immediately, `dead_lettered_at` column never used
4. **82.5% of corpus invisible** — 28,590 of 34,631 `knowledge_entries` are `WORKER_FINDING`, excluded from default search with no deliberate access path

Eight business capabilities resolve these problems while maintaining zero data destruction, backward compatibility, and session isolation.

### 1.2 Test Objectives

- Verify all 8 functional requirements (FR-468-01 through FR-468-08) are implemented correctly per FSD and TDD
- Validate all 10 business rules (BR-468-01 through BR-468-10) are enforced
- Ensure all 12 Jira acceptance criteria (AC-B.1 through AC-B.12) plus TDD extension AC-B.13 are met
- Verify the context overflow root-cause fix (conservative estimator 3.0 chars/token + 15% margin, map-reduce routing, one re-budget)
- Validate dead-letter semantics: no row deletion, `dead_lettered_at` populated, row count invariance (110,590 → 110,590)
- Verify real dedupe on `(entry_id, task_type, content_hash)` with partial unique index and R7 batch
- Validate exponential backoff with jitter (5s → 15min, double-clamped), `next_attempt_at` gate, per-class metrics
- Test bounded drain runner CLI (PLAN/APPLY modes, 3 conditions for APPLY, target guards)
- Verify `include_worker_findings` flag: opt-in, default-off, fail-closed, session isolation preserved
- Validate metrics CLI (`kb:backlog:metrics`) read-only output format and data accuracy
- Ensure 100% requirements traceability (RTM coverage)
- Generate test evidence (screenshots, logs, CSV data) for D44 gate compliance

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-468/BRD.md` |
| FSD | `documents/SA4E-468/FSD.md` |
| TDD | `documents/SA4E-468/TDD.md` (v1.4, commit `5e5024a4`) |
| Wave BRD | `documents/SA4E-467/BRD.md` (commit `04e20d51`) |
| Epic BRD | `documents/SA4E-459/BRD.md` (commit `01ba0538`) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| QA TEST-REPORT | `documents/SA4E-467/TEST-REPORT.md` (commit `747c3222`) |
| Security Review | `documents/SA4E-467/SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (commit `c15ef45f`) |

---

## 2. Test Strategy

### 2.1 Test Levels (6 Levels — MANDATORY)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| **PBT** | Correctness properties (random inputs) — token estimator math, budget guard decisions, backoff curve properties | Automated | fast-check |
| **UT** | Unit/edge case tests — pure functions: `decideDeadLetter`, `computeBackoff`, `computeContentHash`, `parseSearchFilters`, `buildFilterSql`, `validateWorkerFindingsRequest` | Automated | vitest |
| **IT** | Integration tests (Hono app in-process) — repository CRUD, claim flow, drain runner logic, search filters with real DB adapter | Automated | vitest + Hono `app.request()` + test DB |
| **E2E-API** | REST/MCP endpoint E2E (real server) — `mem_search` with/without flag, CLI commands via spawned process | Automated | vitest + fetch / spawned CLI |
| **E2E-UI** | Browser UI E2E (Playwright) — **N/A** for SA4E-468 (CLI + MCP tools only, no UI) | N/A | N/A |
| **SIT** | Manual exploratory / edge cases only — UAT database drain runs, cross-session leak verification, production guard validation | Manual | Browser (Playwright/manual) |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-468-01 through UC-468-08) | Yes |
| Regression Testing | Ensure existing enrichment/TaskWorker/memory features not broken | Yes |
| Performance Testing | Verify `mem_search` p95 < 100ms, drain batch < 60s, metrics < 5s (TDD §8.3) | Yes |
| Security Testing | Verify auth guards, prod target refusal, session isolation, input validation | Yes |
| Usability Testing | CLI output clarity, error message actionability | Yes (SIT) |
| Compatibility Testing | Dual-engine (PostgreSQL + SQLite) migration idempotency | Yes |

### 2.3 Test Approach

**Risk-based prioritization** focused on:
1. **Critical path**: Error classification → Root-cause fix → Dead-letter → Dedupe → Backoff → Drain → Visibility → Metrics
2. **Data safety**: Zero deletion (BR-468-01), row count invariance, UAT-first (BR-468-09)
3. **Security**: Prod guard (3 conditions), session isolation (BR-468-05), fail-closed validation
4. **Correctness**: Classification accuracy (6 groups covering 100%), dedupe effectiveness (23505 proof), backoff curve compliance

**Automation-first**: Maximize E2E-API and IT automation. SIT reserved for:
- UAT database provisioning and drain runs (require human gate approval)
- Cross-session leak verification with real multi-session data
- Production guard validation (manual verification of env var conditions)
- Visual verification of CLI output formatting

### 2.4 Entry/Exit Criteria per Level

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Property definitions written, fast-check installed | All properties pass 1000+ iterations |
| UT | Source code compiles, test files exist | 100% unit tests pass, coverage ≥ 80% on pure functions |
| IT | Test DB available (SQLite in-memory / PostgreSQL test container), migrations applied | 100% integration tests pass, all repository methods covered |
| E2E-API | Backend server running on test port, UAT DB accessible, JWT tokens available | 100% E2E-API tests pass, all CLI commands and MCP tools verified |
| E2E-UI | N/A | N/A |
| SIT | UAT DB provisioned with prod dump, migration 009 applied, CLI aliases registered | All SIT scenarios executed, evidence captured, QA sign-off |

### 2.5 Test Cases Summary (6 Levels)

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 8 | 8 | 0 |
| UT | 52 | 52 | 0 |
| IT | 28 | 28 | 0 |
| E2E-API | 18 | 18 | 0 |
| E2E-UI | 0 | 0 | 0 |
| SIT | 12 | 0 | 12 |
| **Total** | **118** | **106 (90%)** | **12 (10%)** |

### 2.6 E2E Automation Coverage Classification

Per the mandatory classification rules, SIT scenarios that can be automated are promoted to E2E-API or E2E-UI:

| Scenario Type | Classified As | Rationale |
|---------------|---------------|-----------|
| CLI command execution (plan/apply/metrics/hash) | **E2E-API** | Spawned process, deterministic output |
| `mem_search` MCP tool calls with various flags | **E2E-API** | Real server, no browser needed |
| Authentication/authorization (prod guard, session isolation) | **E2E-API** | API-level checks sufficient |
| CRUD operations on `pending_tasks` | **E2E-API** | Database operations via API |
| Error response validation (400, 403, 500) | **E2E-API** | Status codes and body verification |
| UAT database provisioning | **SIT** | Requires pg_restore, manual verification |
| Cross-session leak test (multi-session data) | **SIT** | Complex data setup, human judgment |
| CLI output visual formatting | **SIT** | Visual verification needed |
| Production guard with 3 env conditions | **SIT** | Requires real prod-like env setup |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Error Classification Report (FR-468-01) | Critical | UC-468-01, BR-468-02, BR-468-03 | Functional, E2E-API, IT |
| 2 | Context Overflow Root-Cause Fix (FR-468-02) | Critical | UC-468-02, BR-468-03, BR-468-06 | Functional, PBT, UT, IT |
| 3 | Dead-Letter Semantics — No Row Deletion (FR-468-03) | Critical | UC-468-03, BR-468-01, BR-468-06 | Functional, IT, E2E-API |
| 4 | Real Dedupe on `(entry_id, task_type, content_hash)` (FR-468-04) | Critical | UC-468-04, BR-468-01, BR-468-04 | Functional, PBT, UT, IT, E2E-API |
| 5 | Exponential Backoff + Dead-Letter + Per-Class Metrics (FR-468-05) | Critical | UC-468-05, BR-468-05, BR-468-06 | Functional, PBT, UT, IT, E2E-API |
| 6 | Bounded Drain Runner (FR-468-06) | Critical | UC-468-06, BR-468-06, BR-468-08, BR-468-09, BR-468-10 | Functional, IT, E2E-API, SIT |
| 7 | Corpus Visibility — `include_worker_findings` Flag (FR-468-07) | Critical | UC-468-07, BR-468-04, BR-468-05, BR-468-07 | Functional, UT, IT, E2E-API, SIT |
| 8 | Metrics CLI — `kb:backlog:metrics` (FR-468-08) | High | UC-468-08, BR-468-08 | Functional, E2E-API |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | `VECTOR_EMBEDDING` tasks (244 rows) | Owned by SA4E-467 (C-7, BR-468-10) |
| 2 | Enabling `WORKER_FINDING` by default globally | Requires separate SM approval (R9 constraint 3, BR-468-07) |
| 3 | Search ranking / RRF | SA4E-461 (Wave 2) |
| 4 | Reranker, CRAG, chunking | SA4E-469 / SA4E-470 / SA4E-460 (separate tickets) |
| 5 | Changes to `extension/src/pi-workflow/**` (writer side) | 468 only changes read side (C-6) |
| 6 | HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` | DEFERRED by design — no caller (AC-B.12) |
| 7 | "Claim + process" drain runner | NOT IMPLEMENTED (TDD §19, backlog item F-M2) |
| 8 | Release engineering (version bump, tag, merge, push, VSIX) | Jira DoD / C-4 |

### 3.3 Test Coverage Diagram

Test Coverage Matrix is available as draw.io source: `diagrams/test-coverage.drawio`
PNG export pending (draw.io CLI issue with this specific file — see `diagrams/test-execution-flow.png` for reference style).

### 3.4 Test Execution Flow Diagram

![Test Execution Flow](diagrams/test-execution-flow.png)

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| DEV (Local) | `http://localhost:3000` | SQLite (`.code-intel/knowledge.db`) | Unit/Integration test development |
| Test (CI) | N/A (in-process) | SQLite in-memory / PostgreSQL test container | Automated UT/IT/E2E-API |
| UAT | Internal (prod Postgres instance) | `sa4e_db_uat` (PG 16.13 + pgvector 0.8.2, `pg_restore` of prod) | SIT drain runs, manual verification |
| PROD | N/A (guarded) | `sa4e_db` (PG 16.13 + pgvector 0.8.2) | Production — ZERO WRITE until Wave 6 Go-Live |

### 4.2 Runtime Requirements

| Component | Version | Notes |
|-----------|---------|-------|
| Node.js | 20 LTS | Backend runtime |
| TypeScript | 5.6+ | Compilation target |
| Vitest | 2.x | Test framework |
| fast-check | Latest | Property-based testing |
| PostgreSQL | 16.13 | UAT/Prod engine (pgvector 0.8.2) |
| SQLite | 3.45+ | DEV/Test engine (WAL mode) |
| Docker Compose | 2.x | Test containers (if used) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| `pending_tasks` baseline | 15,372 FAILED CODE_ENRICHMENT (6 error classes), 9,133 PENDING (TAG+CODE) | UAT DB (`pg_restore` of prod dump) | `npm run db:uat:provision` |
| `knowledge_entries` corpus | 34,631 entries (28,590 WORKER_FINDING, 27,958 TEMP_KB, 143 WORKER_VERDICT, 5,439 searchable) | UAT DB | Same as above |
| Multi-session test data | 2+ sessions with WORKER_FINDING entries for leak test (IM-3) | Synthetic insert via `mem_ingest` | Test setup scripts |
| Duplicate-live tasks | Rows with same `(entry_id, task_type, payload)` for dedupe testing | Synthetic insert | `kb:backlog:hash:plan` test data |
| Error text samples | 6 representative error strings for classification testing | Prod measurement (TDD §2.4) | Hardcoded in test fixtures |
| Content hash test vectors | Canonical JSON payloads with known sha256 hashes | Recipe A (TDD §3.4) | Hardcoded in test fixtures |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| OpenAI API | LLM provider for enrichment (context_overflow simulation) | **Yes** — Mock server in integration tests; real API in E2E-API |
| PostgreSQL (prod instance) | UAT database `sa4e_db_uat` | **No** — Real database required for SIT |
| VS Code Extension | `mem_ingest` writer (pi-workflow) | **No** — Not in 468 scope (C-6) |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|------------|----------|----------|-----------|
| Test Planning (this doc) | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved |
| Test Data Preparation | 2026-12-23 | 2026-12-23 | 1 day | UAT DB provisioned, test fixtures ready |
| Automated Test Execution (PBT+UT+IT+E2E-API) | 2026-12-24 | 2026-12-24 | 1 day | 106 automated tests pass |
| SIT Execution (Manual) | 2026-12-25 | 2026-12-26 | 2 days | UAT drain runs, evidence captured |
| Defect Fix & Retest | 2026-12-27 | 2026-12-28 | 2 days | All Critical/Major fixed |
| BA Review Gate | 2026-12-29 | 2026-12-29 | 1 day | BA verdict = APPROVED |
| Final Sign-off & Jira Attach | 2026-12-30 | 2026-12-30 | 1 day | DOCX exported, attached to Jira |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, KB ingestion |
| QA Engineer | QA Agent | Test case design, execution, defect reporting, evidence capture |
| BA | BA Agent | UAT support, acceptance criteria clarification, **BA review gate** |
| Developer | DEV Agent | Bug fixing, unit test coverage, implementation review |
| DevOps | DevOps Agent | UAT provisioning (`db:uat:*`), environment setup, DPG/RLN |
| SM | SM Agent | Gate decisions (PLAN→APPLY), threshold approval (Q-1), Jira transitions |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Moving baseline — backlog self-generates with ingest rate | High | High | Threshold approach (BR-468-07): steady-state target on point-in-time snapshot with timestamp |
| 2 | Prod re-queue of 14,886 overflow rows unproven (worker UAT not run) | High | Medium | Knob `context_overflow` default OFF ⇒ 0 LLM calls; D18 — restart new build before any prod re-queue |
| 3 | Session isolation leak — opening WORKER_FINDING could expose cross-session data | High | Low | Fail-closed validation (prefixless rejected before SQL); mandatory session-shaped prefix; leak test IM-3 |
| 4 | Pressure to "green numbers" by deleting failed rows | High | Medium | BR-468-01 — no DELETE introduced; dead-letter retains every row; row-count invariance (AC-B.13.5) |
| 5 | npm flag-swallowing (INCIDENT #2) — `db:uat:reset` ran APPLY and wiped UAT | High | Realised | CLI standard (C-10): aliases primary, PLAN default, APPLY 3 conditions, mode header self-proof |
| 6 | UAT and prod share same Postgres instance — mis-targeted write could hit prod | High | Medium | Hard target guard: default UAT; prod refused unless 3 conditions met; every script prints mode header |
| 7 | Default-on of WORKER_FINDING without impact measurement | Medium | Medium | R9 constraint 3: default-on stays CLOSED until impact measured + SM approves |
| 8 | Spec-to-code drift — TDD §19 said NOT IMPLEMENTED after feature shipped | Medium | Realised | SA re-verification protocol: read shipped source + re-run protecting tests independently |
| 9 | Migration in boot path (O-1 / SEC-467-01 MAJOR) — startup-ensure applied 009 to prod | High | Realised | Corrective action C2 = Wave 1 entry: move 009 out of boot path + ledger + fail health check |
| 10 | Enrichment quality regression from over-truncation | Medium | Low | F-4 measurement plan (50-symbol sample); large symbols routed to map-reduce, not truncated |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| **Critical** | System crash, data loss, security breach, prod data corruption | Row deletion in `pending_tasks`, prod write without guards, session leak |
| **Major** | Feature not working, workaround exists, data integrity issue | Drain runner dead-letters wrong class, dedupe index not blocking, backoff not applied |
| **Minor** | UI issue, cosmetic defect, non-blocking functional gap | CLI output formatting, error message clarity, missing metric counter |
| **Trivial** | Typo, minor alignment, documentation mismatch | Spelling in CLI help, log formatting |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| **P1** | Must fix immediately — blocks testing or production | 4 hours |
| **P2** | Must fix before release — functional failure | 1 business day |
| **P3** | Should fix if time permits — degradation | 3 business days |
| **P4** | Nice to fix, can defer — enhancement | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                      → Reopened → In Progress
```

---

## 9. Test Metrics & Reporting

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% |
| Pass Rate | Passed / Executed × 100% | ≥ 95% |
| Defect Density | Defects / Test Cases | ≤ 0.1 |
| Critical Defect Count | Count of Critical severity | 0 |
| Defect Fix Rate | Fixed / Total Defects × 100% | ≥ 90% |
| Requirements Coverage | Covered Requirements / Total Requirements × 100% | 100% |
| Automation Coverage | Automated Tests / Total Tests × 100% | ≥ 90% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during SIT/UAT | Project team |
| Defect Summary | Daily | Dev team + SM |
| Test Completion Report | End of SIT | All stakeholders |
| BA Review Report | After BA gate | SM + QA |

---

## 10. Appendix

### 10.1 Glossary

| Term | Definition |
|------|------------|
| SIT | System Integration Testing |
| UAT | User Acceptance Testing |
| STP | Software Test Plan |
| STC | Software Test Cases |
| RTM | Requirements Traceability Matrix |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing |
| E2E-API | End-to-End API Testing |
| E2E-UI | End-to-End UI Testing |
| `WORKER_FINDING` | KB entry type written by pi-workflow workers; hidden from default search |
| `context_overflow` | OpenAI 400 error: prompt exceeds context window (32,768 tokens) |
| Dead-letter | FAILED task marked with `dead_lettered_at`; row retained, never deleted |
| `content_hash` | sha256 of canonically re-serialized task payload; dedupe key component |
| R7 batch | Batch that resolves duplicate-live rows, backfills `content_hash`, makes index effective |
| PLAN / APPLY | Safe-by-default CLI modes: PLAN = read-only; APPLY = writes, 3 conditions |
| UAT (`sa4e_db_uat`) | Dedicated database inside prod Postgres, seeded with full `pg_restore` of prod |
| D44 | User decision: 1 wave = 1 dossier with AC → doc → test → evidence traceability |
| O-1 | Governance incident: migration 009 applied to prod by startup-ensure boot path |
| R9 | SM/User decision: WORKER_FINDING display-policy change with 4 binding constraints |
| Knob (`context_overflow`) | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` env switch (default OFF ⇒ 0 LLM calls) |

### 10.2 Assumptions

- The char-based conservative estimator (3.0 chars/token + 15% margin) reduces but cannot eliminate overflow — defence in depth required (A-1)
- `sa4e_db_uat` inside prod Postgres gives true engine parity (PG 16.13 + pgvector 0.8.2) (A-2)
- The queue is live — every count is a snapshot, not an invariant (A-3)
- Worker capacity and arrival rate on UAT are representative for threshold proposal (A-4)
- The `error` text column (not `error_message`) is the source of truth for classification (A-5)
- No new runtime dependency introduced (Node built-ins only) (A-6)
- Migration 009 is additive only, idempotent on both PostgreSQL and SQLite (C-8)

---

*End of STP — SA4E-468 v1.0 (2026-12-22)*

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 39 file, 268 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: M/task-queue/__tests__/* (PendingTaskRepository.dedupe, corpus-metrics, backlog-drain, dead-letter*, backoff); migrations/__tests__/009-pending-task-backlog.dedupe.test.ts; __tests__/IncludeWorkerFindings.*; WorkerFindingFilters.it.test.ts; database DialectHelper.pg.it D34.

