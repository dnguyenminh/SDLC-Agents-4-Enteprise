# Software Test Plan (STP)
## SDLC-Agents-4-Enterprise — SA4E-469: [P1] KB Reranker — Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-469` |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-469.docx |
| Related FSD | FSD-v1.0-SA4E-469.docx |
| Related TDD | TDD-v1.0-SA4E-469.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | BA Agent – Business Analyst | Review document (BA approval required per Review Gate) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from BRD, FSD, and TDD |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| BA Agent | ☐ I agree and confirm the test plan in this STP |
| SM / Release Owner | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Test Plan defines the comprehensive testing strategy for **SA4E-469 KB Reranker**, which inserts a cross-encoder semantic reranking stage after the existing Reciprocal Rank Fusion (RRF) in the KB document retrieval path. The reranker rescores the top-50 fused candidates using an ONNX MiniLM cross-encoder and returns the top-10 semantically ordered results.

The test plan covers:
- Functional correctness of the rerank stage integration with the Wave 2 hybrid pipeline
- All degradation/fallback scenarios (model missing, load error, timeout, cache hit)
- Offline benchmark harness with ≥30 Vietnamese paraphrase questions
- Performance validation (p95 latency ≤ 500ms threshold)
- Log/cache hygiene (no sensitive content)
- Regression protection for existing code paths (`search_symbols`, `get_curated_context`)

### 1.2 Test Objectives

- **OBJ-1**: Verify all 14 Functional Requirements (FR-01 to FR-14) from FSD are implemented correctly
- **OBJ-2**: Validate all 14 Business Rules (FR-BR-01 to FR-BR-14) are enforced
- **OBJ-3**: Ensure all 8 Acceptance Criteria (AC-C.1 to AC-C.8) from BRD are met with measurable evidence
- **OBJ-4**: Verify degrade-with-warning fallback never returns HTTP 500, never loses results
- **OBJ-5**: Confirm benchmark harness runs offline, produces gate verdicts for all AC
- **OBJ-6**: Validate log/cache hygiene — no query text, passage content, or PII in logs or cache
- **OBJ-7**: Ensure zero regression on Wave 2 code paths (`search_symbols`, `get_curated_context`)
- **OBJ-8**: Verify p95 rerank latency stays within the SM+QA-agreed threshold (500ms)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-469/BRD.md` (v1.0, 2026-12-22) |
| FSD | `documents/SA4E-469/FSD.md` (v1.0, 2026-12-22) |
| TDD | `documents/SA4E-469/TDD.md` (v1.0, 2026-12-22) |
| Epic BRD | `documents/SA4E-459/BRD.md` |
| Wave 2 Dossier | `documents/SA4E-461/` |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) for cache, scoring, window sizing | Automated | fast-check |
| UT | Unit/edge case tests for RerankerService, RerankCacheService, RerankStage | Automated | vitest |
| IT | Integration tests: HybridSearchService + RerankStage, fallback paths, audit logging | Automated | vitest + Hono `app.request()` |
| E2E-API | CLI benchmark harness execution, end-to-end measurement reports | Automated | vitest + fetch / CLI invocation |
| E2E-UI | N/A — no UI component in this ticket | N/A | N/A |
| SIT | Manual exploratory / edge cases only (CLI benchmark run, log inspection) | Manual | Terminal, browser (log viewer) |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify rerank stage, fallback, cache, benchmark per FSD use cases | Yes |
| Regression Testing | Ensure `search_symbols` / `get_curated_context` unchanged (AC-C.6) | Yes |
| Performance Testing | p95 rerank latency ≤ 500ms, benchmark metrics (NDCG@10, recall@10, MRR) | Yes |
| Security Testing | Log/cache hygiene scan (AC-C.7), no sensitive data leakage | Yes |
| Usability Testing | N/A — no UI | No |
| Compatibility Testing | Node.js 22.23.4, ONNX Runtime CPU, transformers.js 4.3.1 | Yes |

### 2.3 Test Approach

**Risk-based prioritization:**
- **Critical (P0)**: FR-04 (fallback), FR-07 (latency), FR-09 (offline), AC-C.2/3/4/5 gates
- **High (P1)**: FR-01/02/03 (core rerank), FR-05 (cache), FR-06/08 (logging, benchmark), FR-10/11/12 (regression, schema, disable flag)
- **Medium (P2)**: FR-13/14 (batch, quantization), FR-BR-05/06/08/09/10/11/12/13/14 (business rules)
- **Low (P3)**: Configuration validation, edge cases

**Automation first:** All PBT, UT, IT, E2E-API tests automated. SIT limited to manual exploratory (CLI benchmark verification, log inspection for hygiene).

**Offline-only execution:** All tests run without network access. Model pre-cached in repo/CI artefact.

### Test Execution Flow

![Test Execution Flow](diagrams/test-execution-flow.png)

### 2.4 Entry/Exit Criteria per Level

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Test files exist, fast-check available | All property tests pass |
| UT | Code compiles, dependencies installed | 100% UT pass, coverage ≥ 80% on reranker modules |
| IT | Test DB (SQLite) available, model cached | 100% IT pass, all fallback paths verified |
| E2E-API | Benchmark fixture ≥30 Qs, model cached | Benchmark runs, all 8 gates produce PASS/FAIL with evidence |
| SIT | CLI accessible, evidence dir writable | Manual benchmark run matches automated results, log hygiene verified |

### 2.5 E2E Automation Coverage — SIT → E2E Classification

| Scenario Type | Classify As | Rationale |
|---------------|-------------|-----------|
| Benchmark harness CLI execution | E2E-API | Deterministic, CLI-driven, no browser needed |
| Fallback injection (model missing, timeout) | IT | In-process, testable via dependency injection |
| Cache hit/miss verification | IT | In-memory cache, testable via service API |
| Audit log content verification | IT | Structured logging, testable via log capture |
| Log hygiene scan (no sensitive content) | E2E-API | Log file analysis, automatable |
| Code path regression (`search_symbols`, `get_curated_context`) | IT | Existing test suites, run in-process |
| Manual CLI benchmark run for evidence | SIT | Visual verification of report output |
| Cross-encoder model load warmup timing | IT | Measurable in-process |

**Goal: 0 manual SIT tests for core functionality — only visual/report verification remains manual.**

### 2.6 Test Cases Summary (Planned)

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 6 | 6 | 0 |
| UT | 22 | 22 | 0 |
| IT | 18 | 18 | 0 |
| E2E-API | 5 | 5 | 0 |
| SIT | 3 | 0 | 3 |
| **Total** | **54** | **51 (94%)** | **3 (6%)** |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | KB Document Reranking (UC-RERANK-001) | Critical | UC-RERANK-001, FR-01..04, FR-11, FR-13..14 | Functional, Integration, Performance |
| 2 | Offline Benchmark Harness (UC-RERANK-002) | Critical | UC-RERANK-002, FR-08, FR-09 | E2E-API, Performance |
| 3 | Degrade-with-Warning Fallback | Critical | FR-04, ALT-01..04, FR-BR-03 | Integration, Functional |
| 4 | Query-Hash Cache (TTL, LRU) | High | FR-05, FR-BR-05 | Unit, Integration |
| 5 | Audit Logging (scores, latency, cache hit, no PII) | High | FR-06, FR-BR-06, FR-BR-07 | Integration, Security |
| 6 | Latency Budget Enforcement (p95 ≤ 500ms) | Critical | FR-07, FR-BR-14, AC-C.4 | Performance, E2E-API |
| 7 | Configuration & Disable Flag | High | FR-12, FR-BR-11 | Integration, Unit |
| 8 | Code Path Regression Protection | Critical | FR-10, FR-BR-01, AC-C.6 | Regression, Integration |
| 9 | Cross-Encoder Model Loading (ONNX pattern) | High | FR-02, FR-BR-10 | Unit, Integration |
| 10 | Benchmark Gate Validation (NDCG@10 +10%, recall@10 -2%) | Critical | FR-08, FR-BR-08, FR-BR-09, AC-C.1..3 | E2E-API |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Rerank on code path (`search_symbols`, `get_curated_context`) | Explicitly out of scope per BRD X1, AC-C.6 |
| 2 | Query rewrite / CRAG | Dedicated story SA4E-470 (Wave 3 parallel) |
| 3 | RRF fusion replacement | Governed constant RRF_K=60, out of scope X3 |
| 4 | Doc-graph backfill / multi-hop | Story SA4E-471 (Wave 3 parallel) |
| 5 | New DB schema / migrations | No persisted state added (BRD X6) |
| 6 | Production writes to `sa4e_db` | Epic constraint K2 — ZERO-WRITE |
| 7 | Version bump / tag / merge / push / VSIX | Epic constraint K1 — version stays 1.56.0 |
| 8 | New user-facing UI | No UI in ticket scope (BRD X5) |
| 9 | GPU/ONNX CUDA execution | CPU-only inference (CON-02) |

![Test Coverage Matrix](diagrams/test-coverage.png)

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL / Path | Database | Purpose |
|-------------|------------|----------|---------|
| Local Dev | `http://localhost:3000` (Hono) | SQLite (`sa4e_db_test`) | Unit, Integration, E2E-API |
| CI Pipeline | GitHub Actions / local `npm test` | SQLite (ephemeral) | Automated test execution |
| Benchmark | `npm run benchmark:reranker` | SQLite (pinned corpus snapshot) | Performance, gate validation |
| UAT | N/A (no UI) | N/A | N/A |

### 4.2 Runtime Requirements

| Requirement | Specification |
|-------------|---------------|
| Node.js | 22.23.4 (ESM) |
| ONNX Runtime | CPU execution provider via transformers.js 4.3.1 |
| Model Cache | Pre-cached at `./.onnx-cache` or `KB_ONNX_CACHE_DIR` |
| Test Framework | vitest 4.1.9 |
| Property Testing | fast-check |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| KB Corpus | Pinned snapshot of `knowledge_entries` + `knowledge_chunk_vector` | Wave 2 test fixture | `npm run db:test:seed` |
| Benchmark Fixture | ≥30 Vietnamese paraphrase questions + ground truth | `benchmark/fixtures/reranker-vi-paraphrase-v1.json` | Committed to repo, reviewed by BA/SM |
| Model Artefact | ONNX MiniLM cross-encoder (q8 quantized) | `Xenova/ms-marco-MiniLM-L6-v2` | Pre-cached in repo/CI artefact |
| Test Queries | Various Vietnamese queries for unit/integration tests | Hardcoded in test files | Defined per test case |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| Hugging Face Hub | Model download (ONNX) | **No** — model must be pre-cached; tests run offline |
| PostgreSQL (prod) | Vector search | **Yes** — SQLite test DB via `DatabaseAdapter` |
| File System | Model cache dir, benchmark output | **Yes** — temp dirs in tests |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning (this document) | 2026-12-22 | 2026-12-22 | 1 day | STP + STC drafted |
| BA Review Gate | 2026-12-22 | 2026-12-23 | 1 day | BA approval (Review Gate) |
| Test Case Finalization | 2026-12-23 | 2026-12-23 | 0.5 day | STC finalized |
| Test Data / Fixture Prep | 2026-12-23 | 2026-12-23 | 0.5 day | Fixture ≥30 Qs committed |
| Automated Test Execution (PBT+UT+IT+E2E-API) | 2026-12-23 | 2026-12-24 | 1 day | All automated tests pass |
| Manual SIT Execution | 2026-12-24 | 2026-12-24 | 0.5 day | CLI benchmark verified, log hygiene confirmed |
| Defect Fix & Retest | 2026-12-24 | 2026-12-25 | 1 day | All Critical/Major fixed |
| TEST-REPORT Generation | 2026-12-25 | 2026-12-25 | 0.5 day | Evidence reports + AC sign-off |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, BA gate coordination |
| QA Engineer | QA Agent | Test case design, execution, defect reporting, evidence collection |
| BA | BA Agent | BRD/FSD clarification, AC traceability review, fixture review |
| Developer | DEV Agent | Bug fixing, unit test coverage, implementation per TDD |
| DevOps | DevOps Agent | Model cache artefact (repo/CI), benchmark CI integration |
| Security | Security Agent | Log/cache hygiene review (AC-C.7), SECURITY-REVIEW |

### Tools

| Purpose | Tool |
|---------|------|
| Test Management | STC.md + TEST-REPORT.csv (this repo) |
| Bug Tracking | Jira (via MCP) |
| Automation Framework | vitest, fast-check, Playwright (if needed) |
| CI/CD | GitHub Actions / npm scripts |
| Evidence Storage | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Cross-encoder model not in ONNX cache / cannot fetch offline | High | Medium | Pre-DEV spike to verify model availability; cache as repo/CI artefact; fallback path tested regardless (R-W3-01) |
| 2 | NDCG@10 gain < 10% relative → AC-C.2 fails | Medium | Medium | Measure on reviewed fixture first; tune window/q8/batch before gate; record reason+proposal if short (R-W3-02, BR-W3-09) |
| 3 | p95 latency overrun (CPU cross-encoder scoring 50 pairs) | Medium | Medium | Bounded window (top-50), q8 quantization, batch=16, cache; threshold agreed with QA before DEV (R-W3-03, Q1) |
| 4 | Regression on code path (`search_symbols`, `get_curated_context`) | High | Low | Hook is KB-path-only; RRF/composite unchanged; existing suites in gate (AC-C.6, R-W3-04) |
| 5 | Wave 2 gates not fully closed when Wave 3 opens | Medium | Medium | SM gates Wave 3 entry; rerank seam additive, disableable via fallback (R-W3-05, K8) |
| 6 | Sensitive data leaks through logs or query-hash cache | Medium | Low | Log only scores+timestamps+query hash; cache key is hash; log-hygiene scan in test (R-W3-06, AC-C.7) |
| 7 | Weak benchmark (bad ground truth, non-reproducible) | Medium | Medium | Fixture reviewed by BA/SM before gate; deterministic ordering; same fixture/corpus/engine (R-W3-07) |
| 8 | Ordering conflict with existing composite score | Medium | Medium | TDD states exact composition; Wave 2 behaviour as fallback (R-W3-08, Q4) |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, fallback returns 500, results lost | Reranker throws unhandled exception, model missing → 500 |
| Major | Feature not working, workaround exists | Fallback returns RRF order but no warning log; benchmark harness fails to run |
| Minor | UI issue, cosmetic defect, non-blocking | Log format slightly off; cache TTL not exact |
| Trivial | Typo, minor alignment issue | Variable naming inconsistency |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately — blocks gate | 4 hours |
| P2 | Must fix before release — degrades quality | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Nice to fix, can defer | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                      → Reopened → In Progress
```

### 8.4 Gate-Specific Defect Handling

- **AC-C.2 (NDCG gate) failure**: Not a defect — record reason + proposal per BR-W3-09, never lower assertion
- **AC-C.5 (fallback) failure**: Critical — blocks release
- **AC-C.7 (log hygiene) finding**: Major — must fix before release
- **AC-C.8 (offline) failure**: Critical — network access in tests is blocking

---

## 9. Test Metrics

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| Test Execution Rate | Executed / Total × 100% | 100% |
| Pass Rate | Passed / Executed × 100% | ≥ 95% |
| Defect Density | Defects / Test Cases | ≤ 0.1 |
| Critical Defect Count | Count of Critical severity | 0 |
| Defect Fix Rate | Fixed / Total Defects × 100% | ≥ 90% |
| Gate Pass Rate | Gates Passed / Total Gates (8) | 100% (or documented exception for AC-C.2) |
| Automation Coverage | Automated Tests / Total Tests | ≥ 90% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during execution | Project team |
| Defect Summary | Daily | Dev team + PM |
| Benchmark Gate Report | Per benchmark run | All stakeholders |
| Test Completion Report | End of testing | All stakeholders |
| BA Review Gate Verdict | Once (after STC review) | SM, BA, QA |

---

## 10. Appendix

### Glossary

| Term | Definition |
|------|------------|
| RRF | Reciprocal Rank Fusion — governed merge of BM25/vector/graph legs (RRF_K = 60) |
| Cross-encoder | Reranking model scoring (query, passage) pair jointly |
| NDCG@10 | Normalized Discounted Cumulative Gain at rank 10 |
| recall@10 | Share of 10 expected ground-truth hits returned in top 10 |
| MRR | Mean Reciprocal Rank — average of 1/rank of first relevant hit |
| Degrade-with-warning | Fallback: on model failure, keep RRF order + log warning — never fail request |
| Query hash | SHA-256(normalizedQuery + modelId + configHash) — cache key, no sensitive data |
| SIT | System Integration Testing |
| E2E-API | End-to-end API/CLI testing (automated) |
| PBT | Property-Based Testing |

### Assumptions

- Wave 2 `HybridSearchService` at `backend/src/modules/memory/engine/hybrid/` is stable
- A multilingual MiniLM cross-encoder compatible with transformers.js ONNX pipeline exists and is pre-cached
- No new DB schema needed; reranker adds no persisted state
- Benchmark fixture (≥30 VI paraphrase Qs) can be curated and reviewed before gate
- The numeric p95 latency threshold (500ms) is agreed by SM+QA before DEV (Q1)
- Parallel Wave 3 stories (SA4E-470, SA4E-471) don't modify the fusion stage

---

*End of STP — SA4E-469 v1.0 (2026-12-22) — QA Agent.*

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 4 file, 30 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: rerank/__tests__/rerank-stage.test.ts; rerank-hybrid.it.test.ts; rerank-pg.test.ts (PG); server/routes/__tests__/admin.config-kbrag-b1.test.ts.

