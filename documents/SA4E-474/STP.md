# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-474 |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1-SA4E-474.docx |
| Related FSD | FSD-v1.1-SA4E-474.docx |
| Related TDD | TDD-v1-SA4E-474.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | TBA – Senior QA | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from BRD v1.0, FSD v1.1, and TDD v1.0 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the test strategy, scope, schedule, resources, and deliverables for **SA4E-474: Self-Learning Loop** — connecting the existing but dormant self-learning mechanism of the Knowledge Base (KB) in SDLC-Agents-4-Enterprise. The three core tables of the loop (`citations`, `quality_scores`, `kb_promotion_queue`) exist in the schema, the promotion service exists, and the MCP tools for outcome feedback exist, yet all three tables hold 0 rows in production. This test plan ensures that every answer records real citations, every answered entry receives a quality score from real signals, qualifying entries enter a human-reviewed promotion queue, and outcome feedback closes the loop by adjusting quality scores and composite ranking.

### 1.2 Test Objectives

- **Objective 1**: Verify all functional requirements from FSD use cases (UC-001 through UC-006) are implemented correctly
- **Objective 2**: Validate all business rules (BR-CIT-01 to BR-CIT-05, BR-QS-01 to BR-QS-06, BR-PQ-01 to BR-PQ-10, BR-FL-01 to BR-FL-04, BR-MET-01 to BR-MET-04, BR-PII-01 to BR-PII-05) are enforced
- **Objective 3**: Ensure non-functional requirements (performance targets, security, SQLite/PostgreSQL parity) are met
- **Objective 4**: Prove the feedback loop demonstrably changes ranking (AC-H.5) via before/after automated test
- **Objective 5**: Verify zero PII/secret leakage in all loop writes (AC-H.7)
- **Objective 6**: Validate all 9 acceptance criteria (AC-H.1 through AC-H.9) pass with real-run evidence

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-474/BRD.md |
| FSD | documents/SA4E-474/FSD.md |
| TDD | documents/SA4E-474/TDD.md |
| Epic BRD (wave map, traceability, metric M18) | documents/SA4E-459/BRD.md |
| Implementation Plan §3.5.10 + §3.5.11 | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Workstream Status + DB Baseline | documents/KB-RAG-PIPELINE/STATUS.json |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) — scoring invariants, masking idempotence | ✅ Automated | fast-check |
| UT | Unit/edge case tests — CitationRecorder, QualityScorer, LoopMetricsService, QualityFactorStrategy | ✅ Automated | vitest |
| IT | API integration (Hono app in-process) — internal endpoints, promotion scanner, admin service | ✅ Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) — admin endpoints, MCP tools, loop metrics | ✅ Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright) — KB Promotion Queue admin screen, Loop Metrics dashboard | ✅ Automated | Playwright |
| SIT | Manual exploratory / edge cases only — complex UX flows, visual/layout verification | ❌ Manual | Browser (Playwright/manual) |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-001 to UC-006) | Yes |
| Regression Testing | Ensure existing KB features (retrieval, generation, admin) are not broken | Yes |
| Performance Testing | Verify response times per TDD §8.3 targets (citation <500ms, quality <1000ms, scanner <30s) | Yes |
| Security Testing | Verify auth, authorization (admin endpoints), PII/secret masking, data protection | Yes |
| Usability Testing | Verify admin UI screens (promotion queue, metrics dashboard) per FSD UI specs | Yes (E2E-UI) |
| Compatibility Testing | Verify SQLite + PostgreSQL parity on write and review paths (AC-H.8) | Yes (Parity Tests) |

### 2.3 Test Approach

**Risk-Based Prioritization**: Test cases are prioritized by business impact and risk (R-1 through R-10 from BRD §6.1):

### 2.3.1 Test Execution Flow

![Test Execution Flow](diagrams/test-execution-flow.png)
*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

The test execution flow follows a sequential pipeline from PBT through SIT, with defect feedback loops at each level. All automated levels must pass before proceeding to the next level.
- **Critical (Must Pass)**: Citation recording with real evidence (AC-H.1), Quality scoring with varying signals (AC-H.2), Promotion queue with approve/reject (AC-H.3), Feedback loop ranking proof (AC-H.5), PII masking (AC-H.7), SQLite/PostgreSQL parity (AC-H.8)
- **High**: Cooldown enforcement (AC-H.4), Loop metrics (AC-H.6), Alternative/exception flows
- **Medium**: Boundary/negative testing, performance benchmarks, concurrent operations
- **Low**: Regression of unrelated existing features

**Automation First**: 95%+ of test cases are automated across PBT, UT, IT, E2E-API, E2E-UI levels. SIT is reserved for visual/UX validation and complex exploratory scenarios that cannot be automated.

**Real-Run Evidence**: Every test produces executable evidence stored under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/` per AC-H.9 and BRD K8.

**Test Data**: CSV test data files in `documents/SA4E-474/testdata/` provide concrete values for all test scenarios — no "valid data" placeholders.

### 2.4 Test Cases Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 8 | 8 | 0 |
| UT | 42 | 42 | 0 |
| IT | 28 | 28 | 0 |
| E2E-API | 18 | 18 | 0 |
| E2E-UI | 12 | 12 | 0 |
| SIT | 6 | 0 | 6 |
| **Total** | **114** | **108 (95%)** | **6 (5%)** |

### 2.5 Entry Criteria

| Level | Entry Criteria |
|-------|---------------|
| UT | Code compiles (`npm run build`), dependencies installed |
| IT | Unit tests pass, test database (SQLite) available |
| E2E-API | Backend server starts on localhost:3000, health endpoint returns 200, admin JWT obtainable |
| E2E-UI | Backend server running, Playwright browsers installed, admin UI accessible |
| SIT | All automated test levels pass (0 Critical/High defects), test environment stable |
| Parity | Both SQLite (`.code-intel/knowledge.db`) and PostgreSQL (`sa4e_db_uat`) accessible |

### 2.6 Exit Criteria

| Level | Exit Criteria |
|-------|--------------|
| UT | 100% test cases executed, 0 failures, code coverage ≥ 80% on new modules |
| IT | 100% test cases executed, 0 Critical/Major defects |
| E2E-API | 100% test cases executed, all AC-H.1 through AC-H.9 validated |
| E2E-UI | 100% test cases executed, admin UI screens functional per FSD §3.3.5, §3.5.5 |
| SIT | All 6 exploratory scenarios executed, no Critical defects found |
| Parity | All parity test cases pass on both SQLite and PostgreSQL |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Citation Recording (UC-001) | Critical | FSD §3.1, BR-CIT-01 to BR-CIT-05 | Functional, Integration, E2E-API |
| 2 | Quality Scoring (UC-002) | Critical | FSD §3.2, BR-QS-01 to BR-QS-06 | Functional, Integration, E2E-API, PBT |
| 3 | Promotion Queue & Admin Review (UC-003) | Critical | FSD §3.3, BR-PQ-01 to BR-PQ-10 | Functional, Integration, E2E-API, E2E-UI |
| 4 | Feedback Loop & Ranking Integration (UC-004) | Critical | FSD §3.4, BR-FL-01 to BR-FL-04 | Integration, E2E-API |
| 5 | Loop Metrics & Observability (UC-005) | High | FSD §3.5, BR-MET-01 to BR-MET-04 | Functional, E2E-API, E2E-UI |
| 6 | PII/Secret Protection in Loop (UC-006) | Critical | FSD §3.6, BR-PII-01 to BR-PII-05 | Functional, Security, PBT |
| 7 | Database Schema & Indexes | High | TDD §4 | Integration, Parity |
| 8 | API Endpoints (Internal + Admin) | High | TDD §3 | Integration, E2E-API |
| 9 | MCP Tools Integration (mem_outcome, mem_promote) | High | TDD §6.4 | E2E-API |
| 10 | Performance Targets | Medium | TDD §8.3 | Performance |
| 11 | Security (Auth, AuthZ, Data Protection) | High | TDD §7 | Security |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Generation Service (SA4E-462) — prompt engineering, citation generation logic | Separate ticket, dependency prerequisite |
| 2 | Hybrid Retrieval (SA4E-461) — vector search, RRF fusion, retrieval_evidence population | Separate ticket, dependency prerequisite |
| 3 | Embedding model retraining | Out of scope per BRD §3.2 X-2 |
| 4 | Automatic approval without human reviewer | Governance guardrail per BRD §1.5, §3.2 X-1 |
| 5 | Admin notification channels (email, Slack, in-app) | Open issue OI-6 in TDD §14.2 |
| 6 | Chunk identity / chunking logic (SA4E-460) | Separate ticket, indirect dependency |

### 3.3 Test Coverage Matrix

![Test Coverage](diagrams/test-coverage.png)
*[Edit in draw.io](diagrams/test-coverage.drawio)*

The test coverage matrix shows 100% coverage across all 9 user stories, 9 acceptance criteria, 6 use cases, 35 business rules, and 8 error codes. 95% of test cases are automated.

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| Local Dev | http://localhost:3000 | SQLite (`.code-intel/knowledge.db`) | Unit, Integration, E2E-API development |
| Test Stack | http://localhost:3000 | SQLite (temp) / PostgreSQL (test container) | Automated test execution (CI) |
| UAT | TBD | PostgreSQL (`sa4e_db_uat`) | Parity testing, stakeholder demo |
| Prod | N/A | PostgreSQL (`sa4e_db`) | ZERO-WRITE until final deploy approval (BRD K5) |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| Chromium | Latest stable | Windows/Linux/Mac | Yes (Playwright) |
| Firefox | Latest stable | Windows/Linux/Mac | Yes (Playwright) |
| WebKit | Latest stable | macOS | Yes (Playwright) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| Knowledge Entries | 34,564 existing entries + seeded test entries | Production baseline + test fixtures | `npm run db:seed:test` (SQL script in testdata/) |
| Retrieval Evidence | Mapped chunk/file/page for citation source | Agent-persistence module | Seeded via test fixtures |
| Citations | Empty initially (baseline 0) | Test execution | Written by tests |
| Quality Scores | Empty initially (baseline 0) | Test execution | Written by tests |
| Promotion Queue | Empty initially (baseline 0) | Test execution | Written by scanner tests |
| PII/Secret Samples | Email, phone, SSN, API keys, passwords | Test data CSV files | `documents/SA4E-474/testdata/pii-samples.csv` |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|-----------|---------------------|
| Embedding Service | Faithfulness computation (cosine similarity) | Yes — heuristic fallback when flag `faithfulness_embedding=false` |
| MCP Server | `mem_outcome`, `mem_promote` tools | Yes — in-process test dispatcher |
| PostgreSQL | UAT/Prod database | Testcontainers for CI, `sa4e_db_uat` for parity |
| File System | Chunk storage validation | Test fixtures with known chunks |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning (STP/STC) | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved (BA Review Gate) |
| Test Data Preparation | 2026-12-23 | 2026-12-23 | 1 day | Test data CSV + SQL seeds ready |
| Unit Test Development | 2026-12-24 | 2026-12-26 | 3 days | UT pass, coverage ≥ 80% |
| Integration Test Development | 2026-12-27 | 2026-12-29 | 3 days | IT pass on SQLite |
| E2E-API Test Development | 2026-12-30 | 2027-01-02 | 4 days | E2E-API pass, all AC validated |
| E2E-UI Test Development | 2027-01-03 | 2027-01-05 | 3 days | E2E-UI pass, admin screens verified |
| Parity Test Execution | 2027-01-06 | 2027-01-07 | 2 days | SQLite + PostgreSQL parity confirmed |
| Performance Test Execution | 2027-01-08 | 2027-01-08 | 1 day | Targets per TDD §8.3 met |
| SIT Execution | 2027-01-09 | 2027-01-10 | 2 days | SIT sign-off |
| Defect Fix & Retest | 2027-01-11 | 2027-01-13 | 3 days | All Critical/Major fixed |
| Test Report & KB Ingest | 2027-01-14 | 2027-01-14 | 1 day | TEST-REPORT.md, KB ingest complete |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, BA review coordination |
| QA Engineer | QA Agent | Test case design, execution, defect reporting, automation |
| BA | BA Agent | UAT support, acceptance criteria clarification, BA Review Gate |
| Developer | DEV Agent | Bug fixing, unit test coverage, code review |
| DevOps | DevOps Agent | Environment setup, deployment, test containers, CI pipeline |
| SM | SM Agent | Phase coordination, Jira transitions, quality gate enforcement |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Dependencies not done: SA4E-462 (real citations) and SA4E-461 (labelled context) are To Do | High | High (schedule) | Story sequenced in Wave 5 after Phases 2/3; SA must verify dependency closure before DEV start; test with stubbed evidenceIds if needed |
| 2 | Constant / synthetic scores defeat learning purpose (exact defect ticket raised for) | High | Medium | AC-H.2 requires scores from real signals with non-constant test; QA seeds ≥ 2 signal profiles and asserts different scores |
| 3 | Fabricated citations — written without real mappable source | High | Medium | AC-H.1 fabrication check; citation source must come from `retrieval_evidence` / evidenceIds, never from generation text alone |
| 4 | PII / secret leakage into citations, scores, queue reasons or logs | High | Medium | AC-H.7; reuse Wave-1' masking primitives (PiiDetector / CredentialDetector) before any write; test with seeded PII/secret content |
| 5 | Un-censored scope elevation (auto-approve creeping in) | High | Low | `autoApproveToProject` stays false (rules.ts:31); out-of-scope item X-1; admin review flow is only approval path |
| 6 | Queue spam / junk candidates flood admin review queue | Medium | Medium | AC-H.4 junk filtering + cooldown; scan caps at 50, excludes PENDING/APPROVED |
| 7 | SQLite / PostgreSQL divergence in write or review paths | Medium | Medium | AC-H.8 parity suite; DialectHelper used by scan-queue for engine-specific SQL |
| 8 | Scoring adds latency to answer path | Medium | Low | Scoring/citation writes run async and throttled (retag queue pattern); never block answer |
| 9 | Accidental prod writes during testing (violates zero-write directive) | High | Low | All tests on `sa4e_db_uat` / test stack (K5); prod backup + maintenance window rules from DPG apply |
| 10 | Scope creep — rewriting existing primitives instead of wiring them | Medium | Medium | K2 reuse rule; SA design review checks file ownership against ticket's file list |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, prod write violation | Citation writes to prod `sa4e_db`; PII leaked in logs; composite ranking broken |
| Major | Feature not working, workaround exists | Quality score constant; promotion queue not scanning; admin approve fails |
| Minor | UI issue, cosmetic defect, non-blocking bug | Metric card misaligned; log format inconsistent; slow query > threshold |
| Trivial | Typo, minor alignment issue, documentation gap | Misspelling in error message; comment outdated |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately — blocks testing or violates governance | 4 hours |
| P2 | Must fix before release — feature incomplete | 1 business day |
| P3 | Should fix if time permits — quality improvement | 3 business days |
| P4 | Nice to fix, can defer — cosmetic or docs | Next release |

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
| AC Coverage | ACs with passing tests / Total ACs | 100% (9/9) |
| Automation Coverage | Automated Tests / Total Tests | ≥ 95% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during test execution | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of each test level | All stakeholders |
| BA Review Gate Report | After STC completion | BA Agent, SM |
| Final TEST-REPORT.md | End of SIT | All stakeholders, Jira attachment |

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
| AC | Acceptance Criteria |
| BR | Business Rule |
| UC | Use Case |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing |
| E2E-API | End-to-End API Testing |
| E2E-UI | End-to-End UI Testing |

### 10.2 Assumptions

- SA4E-462 delivers real citations with evidenceIds before SA4E-474 test execution begins
- SA4E-461 delivers source-labelled context populating `retrieval_evidence` table
- `CompositeScorer` is extended with `QualityFactorStrategy` per TDD §5.2
- `retrieval_evidence` schema bridge/mapping is implemented per TDD OI-2
- Feature flags default to enabled in test environments
- Test databases are isolated and can be truncated between test suites

### 10.3 Test Data Files (in `documents/SA4E-474/testdata/`)

| File | Description |
|------|-------------|
| `pre-seeded-knowledge-entries.csv` | Baseline KB entries for testing (id, title, scope, access_count, quality_score) |
| `citation-testdata.csv` | Test data for citation recording (valid/invalid evidenceIds, PII samples) |
| `quality-scoring-testdata.csv` | Test data for quality scoring (signal profiles for varying scores) |
| `promotion-queue-testdata.csv` | Test data for promotion scanner (entries meeting 0-4 criteria) |
| `admin-review-testdata.csv` | Test data for admin approve/reject scenarios |
| `pii-secret-samples.csv` | PII/Secret samples for masking tests |
| `parity-testdata.csv` | Test data for SQLite/PostgreSQL parity verification |
| `performance-testdata.csv` | Test data for performance benchmarks |

### 10.4 Evidence Storage

All test execution evidence (screenshots, logs, DB query results) stored at:
`documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/`

Per AC-H.9 and BRD K8 (D44 dossier management at wave level).

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 9 file, 64 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: self-learning/__tests__/self-learning.unit.test.ts; self-learning.integration.test.ts; self-learning.parity.test.ts (PG); admin.self-learning.test.ts; ScopePromotionService.test.ts; admin.config-kbrag-b2.test.ts.

