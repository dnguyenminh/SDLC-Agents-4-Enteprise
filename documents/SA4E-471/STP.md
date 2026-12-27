# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-471: [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 |
| Title | [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-471.docx |
| Related FSD | FSD-v1.0-SA4E-471.docx |
| Related TDD | TDD-v1.0-SA4E-471.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | BA Agent – Business Analyst | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from BRD, FSD, and TDD |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the testing strategy, scope, resources, schedule, and deliverables for **SA4E-471: KB Doc-Graph** — the Wave 3 story that revives the Knowledge Base document-level graph by:

1. **Backfilling** `knowledge_graph_edges` for all existing entries (34,564 entries) using the existing `extractAndInsertIngestEdges` batch function
2. **Implementing a complete edge lifecycle** — ingest creates edges, entry update refreshes edges, entry delete removes edges
3. **Adding chunk-level edges** carrying `entry_id` + `chunk_id` (gated on SA4E-460 completion)
4. **Enabling configurable multi-hop traversal** (default depth=2, ceiling=3, node cap) using the existing `bfsGraph` engine
5. **Defining canonical relation vocabulary** for "same ticket / same document / same topic" discovery

The KB doc-graph is currently a dead feature: the `knowledge_graph_edges` table holds **0 rows** despite the codebase shipping four edge-creation strategies and a batch backfill function. This test plan ensures all functional requirements from FSD and acceptance criteria from BRD are verified.

### 1.2 Test Objectives

- **Objective 1:** Verify backfill execution (PLAN and APPLY modes) produces edges > 0 with per-strategy logging (AC-E.1)
- **Objective 2:** Validate backfill idempotency — second run produces 0 new edges enforced by unique index (AC-E.2)
- **Objective 3:** Verify complete edge lifecycle: ingest creates, update refreshes, delete removes; zero orphan edges (AC-E.3)
- **Objective 4:** Validate KB multi-hop traversal with configurable depth (default 2, ceiling 3) and node cap enforcement (AC-E.4, AC-E.7)
- **Objective 5:** Confirm "which documents are related to decision Y" query returns ground-truth documents (AC-E.5)
- **Objective 6:** Verify chunk-level edges carry `entry_id` + `chunk_id` after SA4E-460 (AC-E.6)
- **Objective 7:** Ensure SQLite + PostgreSQL parity for all edge operations (AC-E.8)
- **Objective 8:** Execute unit + integration tests with real-run evidence for each AC (AC-E.9)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | BRD-v1.0-SA4E-471.docx |
| FSD | FSD-v1.0-SA4E-471.docx |
| TDD | TDD-v1.0-SA4E-471.docx |
| Implementation Plan | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md §3.5.7 |
| Epic BRD | documents/SA4E-459/BRD.md |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs, edge cases) | Automated | fast-check |
| UT | Unit tests for individual functions (edge extraction, strategies, traversal) | Automated | vitest |
| IT | Integration tests (Hono app in-process) — API routes, DB operations, CLI commands | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) — backfill CLI, admin APIs, lifecycle hooks | Automated | vitest + fetch |
| E2E-UI | N/A — This story is backend-only (no UI) | N/A | N/A |
| SIT | Manual exploratory / edge cases only (CLI dry-run verification, log inspection) | Manual | Browser, CLI, DB client |

**Note:** E2E-UI is not applicable as SA4E-471 is a backend-only story (component = backend per BRD §3.2).

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-001 to UC-005) | Yes |
| Regression Testing | Ensure existing features (ingest, delete, supersession) are not broken | Yes |
| Performance Testing | Verify backfill completes in <30 min, multi-hop adds <100ms, edge refresh <50ms | Yes |
| Security Testing | Verify auth/authorization on admin endpoints, input validation | Yes |
| Usability Testing | N/A — No UI | No |
| Compatibility Testing | SQLite + PostgreSQL parity (AC-E.8) | Yes |

### 2.3 Test Approach

**Risk-based prioritization:**
1. **Critical Path (P1):** Backfill PLAN→APPLY, edge lifecycle (ingest/update/delete), multi-hop depth 1&2, SQLite/PG parity
2. **High Value (P2):** Idempotency, orphan edge detection, cost control (edge cap, node cap), ground-truth query
3. **Medium (P3):** Chunk-level edges (gated on SA4E-460), supersession edges, concurrent backfill rejection
4. **Exploratory (SIT):** CLI UX, log format verification, large corpus behavior

**Automation strategy:** Target >90% automation at UT/IT/E2E-API levels. SIT reserved for manual CLI verification and visual log inspection only. No manual UI testing needed.

![Test Execution Flow](diagrams/test-execution-flow.png)

**Entry/Exit Criteria per Level:**

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Property definitions written | 100+ property tests pass |
| UT | Code compiles | All UT pass, >80% coverage on new code |
| IT | Test DB available (SQLite + PG) | All IT pass on both dialects |
| E2E-API | Server running on test DB | All E2E-API scenarios pass |
| SIT | E2E-API complete, CLI built | Manual CLI PLAN/APPLY verified, no Critical defects |

### 2.4 Test Cases Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 28 | 28 | 0 |
| IT | 18 | 18 | 0 |
| E2E-API | 14 | 14 | 0 |
| E2E-UI | 0 | 0 | 0 |
| SIT | 6 | 0 | 6 |
| **Total** | **78** | **72 (92%)** | **6 (8%)** |

---

## 3. Test Scope

### 3.1 Features In Scope

![Test Coverage](diagrams/test-coverage.png)

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | KB Doc-Graph Backfill (PLAN mode) | High | UC-001, BR-BF-01 to BR-BF-07 | Functional, Integration, E2E-API |
| 2 | KB Doc-Graph Backfill (APPLY mode, first run) | High | UC-001, AC-E.1, AC-E.9 | Functional, Integration, E2E-API |
| 3 | Backfill Idempotency (second run) | High | AC-E.2, BR-BF-04, BR-BF-05 | Functional, Integration, E2E-API |
| 4 | Backfill with project filter | Medium | UC-001 AF-1 | Functional, Integration |
| 5 | Backfill resume from offset | Medium | UC-001 AF-2 | Functional, Integration |
| 6 | Ingest Creates Edges (4 strategies) | High | UC-002, BR-LC-01, AC-E.3 | Functional, Integration, E2E-API |
| 7 | Update Refreshes Edges | High | UC-003, BR-LC-02, BR-LC-07, AC-E.3 | Functional, Integration, E2E-API |
| 8 | Delete Removes Edges | High | UC-004, BR-LC-03, AC-E.3 | Functional, Integration, E2E-API |
| 9 | Orphan Edge Scan | High | BR-LC-04, AC-E.3 | Functional, Integration |
| 10 | Multi-hop Depth=1 (legacy compat) | High | UC-005, BR-MH-01, AC-E.4 | Functional, Integration, E2E-API |
| 11 | Multi-hop Depth=2 (default) | High | UC-005, BR-MH-01, AC-E.4 | Functional, Integration, E2E-API |
| 12 | Multi-hop Depth=3 (ceiling) | Medium | UC-005 AF-2, BR-MH-01 | Functional, Integration |
| 13 | Multi-hop Node Cap Enforcement | High | UC-005, BR-MH-02, BR-MH-03, AC-E.7 | Functional, Integration, E2E-API |
| 14 | Ground-truth Related Docs Query | High | AC-E.5, BR-REL-02 | Functional, Integration, E2E-API |
| 15 | Chunk-level Edges (post-SA4E-460) | Medium | UC-006 (planned), BR-CH-01 to BR-CH-04, AC-E.6 | Integration (gated) |
| 16 | Canonical Relation Vocabulary | High | BR-REL-01 to BR-REL-04 | Functional, Integration |
| 17 | Edge Cap Per Entry (50 default) | High | BR-CC-01, BR-CC-02 | Functional, Integration |
| 18 | SQLite + PostgreSQL Parity | High | BR-PAR-01 to BR-PAR-04, AC-E.8 | Integration (both dialects) |
| 19 | Backfill Error Handling (lock, timeout, OOM) | Medium | UC-001 EF-1 to EF-3 | Functional, Integration |
| 20 | Supersession Edge Lifecycle | Medium | BR-LC-06 | Functional, Integration |
| 21 | Concurrent Backfill Rejection | Medium | TC-018 | Integration, E2E-API |
| 22 | Audit Trail Logging | Medium | FSD §7.3, FSD §9 | Integration, E2E-API |
| 23 | Performance Benchmarks | Medium | FSD §8 | Performance |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Code-graph expansion | Already strong (133K nodes); out of scope per BRD §3.2 |
| 2 | Multi-hop on code path | Code path keeps current `maxDepth` per BRD §3.2 |
| 3 | Vector/semantic leg | Owned by SA4E-461 (hybrid retrieval) |
| 4 | Production writes | Prod `sa4e_db` stays ZERO-WRITE per epic constraint K1 |
| 5 | Release engineering | No version bump, release stays 1.56.0 per K2 |
| 6 | UI/UX testing | Backend-only story — no UI |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | Database | Purpose |
|-------------|----------|---------|
| Local Dev | SQLite (file or :memory:) | UT, IT, PBT — fast feedback |
| Local Dev | PostgreSQL (sa4e-test project) | IT, E2E-API, Parity — dialect verification |
| UAT / sa4e-test | PostgreSQL (sa4e_db_uat) | SIT, Backfill PLAN→APPLY dry-run, Performance |
| CI/CD Pipeline | SQLite + PostgreSQL | Automated test execution on PR |

### 4.2 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| knowledge_entries | 34,564 entries (baseline 2026-12-15) | Production probe / UAT seed | `npm run db:seed:kb` or pg_dump from UAT |
| knowledge_graph_edges | 0 rows (pre-backfill) | Clean schema | Migration v11 applied (unique index) |
| knowledge_chunks | Empty (pre-SA4E-460) | N/A | N/A — chunk tests gated |
| Ground-truth fixture | Labeled docs for "decision Y" query | Manual curation | `__tests__/fixtures/doc-graph-ground-truth.json` |
| Test project filter data | Entries with project="SA4E", "OTHER" | Seed script | Pre-seeded in test DB |

### 4.3 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|-----------|---------------------|
| SA4E-460 (Chunking) | `knowledge_chunks` table + chunk_id | No — chunk tests gated on SA4E-460 completion |
| SA4E-461 (Hybrid Retrieval) | Consumer of `expandKBGraph` | Yes — mock retrieval caller in tests |
| Code Graph | Separate tables (graph_nodes, graph_edges) | No — independent, not modified |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|------------|----------|----------|-----------|
| Test Planning | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved (BA Review Gate) |
| Test Data Preparation | 2026-12-23 | 2026-12-23 | 1 day | Test DB seeded, ground-truth fixture ready |
| Test Implementation (UT/IT/PBT) | 2026-12-24 | 2026-12-26 | 3 days | All automated tests written |
| Test Implementation (E2E-API) | 2026-12-27 | 2026-12-28 | 2 days | E2E-API scenarios written |
| SIT Execution (Manual) | 2026-12-29 | 2026-12-30 | 2 days | SIT sign-off |
| Defect Fix & Retest | 2026-12-31 | 2027-01-02 | 2 days | All Critical/Major fixed |
| Parity Verification (SQLite + PG) | 2027-01-03 | 2027-01-04 | 2 days | Both dialects pass |
| Go-Live / Evidence Collection | 2027-01-05 | 2027-01-06 | 2 days | Evidence stored, TEST-REPORT complete |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, BA review coordination |
| QA Engineer | QA Agent | Test case design, execution, defect reporting, evidence collection |
| BA | BA Agent | UAT support, acceptance criteria clarification, **Review Gate approval** |
| Developer | DEV Agent | Bug fixing, unit/integration test coverage, code implementation |
| DevOps | DevOps Agent | Environment setup, deployment, DB seeding, backup verification |
| SM | SM Agent | Pipeline coordination, Jira transitions, quality gate enforcement |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Backfill over 34,564 entries locks tables or runs too long | High | Medium | Batched run (page size 1000); PLAN→APPLY CLI gate; validated backup + maintenance window; dry-run on sa4e-test first |
| 2 | Edge explosion — dense corpus produces too many edges per entry | High | Medium | Cap edges per entry (50 default); log edges created per strategy; measure recall/noise |
| 3 | Orphan edges after entry updates/deletes | Medium | High (F5 gap) | Lifecycle sync + tests for all three paths; delete side already exists (F4) |
| 4 | AC-E.6 blocked by SA4E-460 (In Progress) | Medium | Medium | Ship entry-level backfill first; chunk edges gated on SA4E-460 completion |
| 5 | Multi-hop cost/latency blow-up at depth 2–3 | Medium | Medium | Depth ceiling 3 + node cap + cut-branch warning logs; reuse `bfsGraph`; measure before defaulting |
| 6 | SQLite/PostgreSQL divergence (unique index, conflict handling) | Medium | Medium | AC-E.8 parity tests on both engines; SA designs unique-index migration for both dialects |
| 7 | False edges (regex-based strategies) degrade retrieval quality | Medium | Medium | Per-strategy weights + logs; ground-truth test (AC-E.5); measure quality |
| 8 | Unauthorized write to production vector/KB data | High | Low | K1 ZERO-WRITE; UAT/sa4e-test first; DevOps runbook gate; SM approval before prod run |
| 9 | Test data not available on time | High | Medium | Prepare mock data in advance; use seeded test DB |
| 10 | Environment instability (DB connection issues) | Medium | Medium | Dedicated test environment; health checks; retry logic |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, backfill corrupts DB | Unique index missing causes duplicate edges; backfill deletes entries |
| Major | Feature not working, workaround exists | Multi-hop returns wrong neighbors; update doesn't refresh edges |
| Minor | UI issue, cosmetic defect, log format issue | CLI help text typo; log missing field |
| Trivial | Typo, minor alignment issue | Comment typo in test code |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately — blocks testing | 4 hours |
| P2 | Must fix before release | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Nice to fix, can defer | Next release |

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
| Automation Coverage | Automated / Total × 100% | ≥ 90% |
| Parity Pass Rate | Tests passing on both SQLite + PG / Total parity tests | 100% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during SIT/UAT | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of SIT / End of UAT | All stakeholders |
| Evidence Package | End of testing | QA, BA, SM (for Jira attachment) |

---

## 10. Appendix

### 10.1 Glossary

| Term | Definition |
|------|------------|
| SIT | System Integration Testing |
| UAT | User Acceptance Testing |
| STP | Software Test Plan |
| STC | Software Test Cases |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing |
| E2E-API | End-to-End API Testing |
| AC | Acceptance Criteria (from BRD) |
| UC | Use Case (from FSD) |
| BR | Business Rule (from FSD) |
| ZERO-WRITE | Prod DB read-only for vector/KB data |
| PLAN→APPLY | CLI pattern: dry-run → SM gate → approved apply |

### 10.2 Assumptions

- The entry-level backfill does **not** wait for SA4E-460; only chunk-level edges (AC-E.6) wait for it
- The existing `bfsGraph` traversal engine is reused for KB multi-hop; no traversal rewrite
- The code path keeps its current `maxDepth` (explicitly out of scope)
- Wave 3 uses one shared document set (D44); this story BRD feeds the set
- This story is backend-only (component = backend) ⇒ no UG requirement
- Measured baseline numbers (34,564 entries / 0 edges) come from 2026-12-15 prod probe; backfill runbook must re-probe live counts before applying

### 10.3 Test Data Files

Test data CSV files are located at `documents/SA4E-471/testdata/`:
- `pre-seeded-entries.csv` — Baseline knowledge_entries for testing
- `backfill-testdata.csv` — Backfill scenario test data (PLAN, APPLY, idempotency, filter, offset)
- `lifecycle-testdata.csv` — Edge lifecycle test data (ingest, update, delete, orphan scan)
- `multi-hop-testdata.csv` — Multi-hop traversal test data (depth 1, 2, 3, node cap, ground truth)
- `parity-testdata.csv` — SQLite/PostgreSQL parity test data
- `edge-cap-testdata.csv` — Edge cap per entry test data
- `error-handling-testdata.csv` — Error scenario test data (lock, timeout, OOM, unique index missing)
- `supersession-testdata.csv` — Supersession edge lifecycle test data
- `audit-log-testdata.csv` — Audit trail verification test data

Each CSV includes `test_case_id` column mapping to STC test cases for traceability.

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 7 file, 36 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: doc-graph/__tests__/doc-graph-lifecycle.test.ts; doc-graph-backfill.test.ts; doc-graph-multi-hop.test.ts; doc-graph-pg.test.ts (PG); migrations/__tests__/011-kb-graph-unique-index.test.ts.

