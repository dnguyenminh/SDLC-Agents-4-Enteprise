# Software Test Plan (STP)
## SDLC-Agents-4-Enterprise — SA4E-470: Generalized CRAG for KB — Retrieval Evaluator + Query Rewrite + Extended Fallback (Not Pega-Only)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-470.docx |
| Related FSD | FSD-v1.0-SA4E-470.docx |
| Related TDD | TDD-v1.0-SA4E-470.docx |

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

This Software Test Plan (STP) defines the testing strategy, scope, schedule, resources, and deliverables for the **Corrective RAG (CRAG)** subsystem (SA4E-470) in the SDLC-Agents-4-Enterprise platform. The CRAG subsystem adds a retrieval-quality evaluation step that decides whether to accept retrieved context, rewrite the query and retry, or fall back to alternative retrieval sources — all before the generation phase.

The test plan covers all nine acceptance criteria (AC-D.1 through AC-D.9) from the BRD, all functional requirements from the FSD (UC-CRAG-001 through UC-CRAG-004), all business rules, data specifications, integration points, and non-functional requirements.

### 1.2 Test Objectives

- **Verify functional correctness**: All CRAG components (Retrieval Evaluator, Query Rewriter, Fallback Chain) behave per FSD specifications and BRD acceptance criteria
- **Validate business rules enforcement**: All 19 business rules (BR-CRAG-01..10, BR-EVAL-01..06, BR-REWRITE-01..07, BR-FALLBACK-01..09) are correctly implemented
- **Ensure non-functional compliance**: Latency targets, isolation guarantees, audit logging, and security masking requirements are met
- **Validate integration**: CRAG correctly integrates with HybridSearchService (Wave 2), code_intel MCP tools, kb_graph_query, and governed audit logger
- **Verify output contract**: Structured responses replace bare "No knowledge found" strings; "không đủ dữ liệu" responses include reason + sources tried
- **Measure before/after quality**: Automated evaluation harness demonstrates improvement on non-Pega paraphrase questions (AC-D.2, M-470.2)
- **Achieve branch coverage**: Unit + integration tests cover every branch of the corrective path (AC-D.8)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-470/BRD.md |
| FSD | documents/SA4E-470/FSD.md |
| TDD | documents/SA4E-470/TDD.md |
| Implementation Plan | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md §3.5.6 |
| Epic BRD | documents/SA4E-459/BRD.md |
| Wave 2 Dossier (SA4E-461) | documents/SA4E-461/ |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) for heuristic formulas | Automated | fast-check |
| UT | Individual functions/methods (evaluator, rewriter, fallback legs) | Automated | vitest |
| IT | Component interactions: CRAG ↔ HybridSearchService, CRAG ↔ MCP tools, CRAG ↔ Audit | Automated | vitest + Hono `app.request()` |
| E2E-API | Full `mem_search` tool / HTTP endpoint with CRAG trace | Automated | vitest + fetch |
| E2E-UI | VS Code extension mem_search output rendering (if UI changes) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only (visual, timing, UX) | Manual | Browser |

**Rationale for 6-level classification**: This project uses a modern TypeScript stack where E2E-API tests run against a real Hono server via `fetch`, E2E-UI tests use Playwright for browser automation, and IT tests use in-process Hono `app.request()`. Only true manual exploratory tests remain in SIT. This maximizes automation coverage and minimizes manual SIT to visual/UX-only validation.

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-CRAG-001..004) | Yes |
| Regression Testing | Ensure existing Wave 2 hybrid retrieval and Wave 1 security features are not broken | Yes |
| Performance Testing | Verify latency overhead targets (M-470.5: p95 added latency ≤ threshold) | Yes |
| Security Testing | Verify auth, isolation (K3), masking (K6), audit (K7), no new exposure (K5) | Yes |
| Usability Testing | Verify structured response format is consumable by agents/extensions | Yes |
| Compatibility Testing | Verify H6 flag gating works (ON in UAT/Dev, OFF in Prod) | Yes |

### 2.3 Test Approach

**Risk-Based Prioritization**: 
- **Critical (P0)**: AC-D.1, AC-D.2, AC-D.3, AC-D.4, AC-D.5, AC-D.6, AC-D.9 — core CRAG loop
- **High (P1)**: AC-D.7, AC-D.8, all business rules, integration points
- **Medium (P2)**: Non-functional metrics, configuration variations, edge cases
- **Low (P3)**: LLM grader optional paths (heuristic is default per K4)

**Automation First**: All test levels except SIT are fully automated. Target: ≥95% automated coverage. SIT reserved for:
- Visual verification of structured response rendering in VS Code extension
- Timing behavior of blocking overlays during fallback
- Exploratory testing of edge-case query patterns

**Test Data Strategy**: 
- Primary: UAT environment (`sa4e_db_uat`) with seeded KB data
- Evaluation set: ≥30 Vietnamese paraphrase questions with ground truth (shared with SA4E-469, stored in `tests/fixtures/crag-eval-set.json`)
- Negative set: Out-of-scope questions for refusal testing
- Pega regression set: Pega-pattern queries verifying gate removal
- Edge cases: Empty queries, long queries, PII-containing queries (for B-19 masking tests)

**Environment Strategy**:
- Dev: `sa4e_db` (SQLite), H6=ON, CRAG active
- UAT: `sa4e_db_uat` (PostgreSQL), H6=ON, CRAG active — **only writable environment**
- Prod: `sa4e_db` (PostgreSQL), H6=OFF, CRAG inactive (dark launch)

### 2.4 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| UT | Code compiles; dependencies installed; test fixtures available |
| IT | Backend starts; HybridSearchService functional; MCP tools registered; DB accessible |
| E2E-API | Server running on `:3001` (UAT); auth token generatable; health endpoint returns 200 |
| E2E-UI | VS Code extension loads; webview renders; Playwright can connect |
| SIT | UAT environment stable; test data seeded; no Critical/Major defects blocking |

### 2.5 Exit Criteria

| Level | Exit Criteria |
|-------|---------------|
| UT | 100% test cases executed; 0 failed; coverage ≥80% on new modules |
| IT | 100% test cases executed; 0 failed; all integration paths verified |
| E2E-API | 100% test cases executed; 0 Critical/Major defects; all AC-D.x verified |
| E2E-UI | 100% test cases executed; 0 Critical/Major defects; response rendering verified |
| SIT | All exploratory scenarios completed; no unresolved Critical/Major defects |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Retrieval Evaluator (heuristic mode) | Critical | UC-CRAG-002, BR-EVAL-01..06 | UT, IT, E2E-API |
| 2 | Retrieval Evaluator (LLM grader mode) | High | UC-CRAG-002 AF-2, BR-EVAL-03..04 | UT, IT |
| 3 | Query Rewriter (heuristic strategies: synonym, decomposition, generalization) | Critical | UC-CRAG-003, BR-REWRITE-01..07 | UT, IT, E2E-API |
| 4 | Query Rewriter (LLM rewrite mode) | High | UC-CRAG-003 AF-1, BR-REWRITE-04 | UT, IT |
| 5 | Fallback Chain (fixed order: KB semantic → code_search → kb_graph_query) | Critical | UC-CRAG-004, BR-FALLBACK-01..09 | UT, IT, E2E-API |
| 6 | Structured Refusal ("không đủ dữ liệu" with reason + sources) | Critical | UC-CRAG-001 EF, BR-CRAG-05 | UT, IT, E2E-API |
| 7 | H6 Flag Gating (CRAG only active when hybrid enabled) | Critical | Constraint K5, BR-CRAG-10 | IT, E2E-API |
| 8 | Project/Scope Isolation (fail-closed on every CRAG leg) | Critical | Constraint K3, BR-CRAG-09, BR-FALLBACK-07 | IT, E2E-API, Security |
| 9 | Audit Logging (all CRAG decisions with actor attribution) | Critical | Constraint K7, BR-CRAG-07, BR-EVAL-05, BR-REWRITE-07, BR-FALLBACK-09 | IT, E2E-API |
| 10 | PII/Secret Masking (B-19) in logs and embeddings | High | Constraint K6, BR-CRAG-08, BR-EVAL-06, BR-REWRITE-06, BR-FALLBACK-08 | UT, IT, Security |
| 11 | Composite Score Tie-Breaker Preserved | High | AC-D.7, BR-CRAG-06 | UT, IT |
| 12 | Configuration (threshold, maxRounds, tokenBudget, feature flags) | High | TDD §4.3, FSD §5.5 | UT, IT |
| 13 | Before/After Evaluation Harness (M-470.1..M-470.7) | Critical | AC-D.9, BRD §2 | E2E-API |
| 14 | Pega-Only Gate Removal Regression | Critical | BRD Appendix B B-3, BR-FALLBACK-03 | IT, E2E-API |
| 15 | Legacy Path Compatibility (H6 OFF) | High | UC-CRAG-001 AF-1 | IT, E2E-API |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Reranker (SA4E-469) | Separate Wave 3 ticket; file boundary K8 |
| 2 | Doc-graph backfill/multi-hop (SA4E-471) | Separate Wave 3 ticket; only reuse kb_graph_query as fallback leg |
| 3 | Generation-side answer policy (SA4E-462) | Wave 4; SA4E-470 only supplies retrieval-side contract |
| 4 | Self-RAG gate (SA4E-472) | Wave 5; out of scope |
| 5 | Agentic RAG changes (MCP tools, loop-guard, CircuitBreaker) | Epic BRD §1.2; frozen |
| 6 | New embedding model, vector schema, chunking | Frozen by Waves 0'/1/2 |
| 7 | Production `sa4e_db` writes | ZERO-WRITE until User approval (Constraint K2) |
| 8 | Release engineering (version bump, tag, merge, push, VSIX) | Version stays 1.56.0 (Constraint K1) |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose | H6 Flag | CRAG Active |
|-------------|-----|----------|---------|---------|-------------|
| Dev | http://localhost:3002 | better-sqlite3 (file) | Developer testing, UT/IT | 1 | Yes |
| UAT | http://localhost:3001 | PostgreSQL (`sa4e_db_uat`) | QA execution, measurement, E2E | 1 | Yes |
| Prod | http://localhost:3000 | PostgreSQL (`sa4e_db`) | Dark launch only | 0 | No |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| Chrome | 120+ | Windows 11 / macOS | Yes (E2E-UI) |
| Edge | 120+ | Windows 11 | Yes (E2E-UI) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| KB Corpus | ≥500 indexed documents/chunks across projects (Pega rules, code, general KB) | `sa4e_db_uat` vector store | `npm run db:seed:uat` + Wave 2 backfill |
| Graph Nodes | ≥1000 Pega rule nodes + edges (label search + 1-hop) | `sa4e_db_uat` graph tables | `npm run graph:backfill:uat` |
| Code Index | TypeScript AST index for code_search/search_symbols | code-intel engine | `npm run code:index` |
| Evaluation Set | ≥30 Vietnamese paraphrase questions with ground truth | `tests/fixtures/crag-eval-set.json` | Authored during wave; shared with SA4E-469 |
| Negative Set | 20 out-of-scope questions for refusal testing | `tests/fixtures/crag-negative-set.json` | Authored during wave |
| Pega Regression Set | 15 Pega-pattern queries for gate removal verification | `tests/fixtures/crag-pega-regression.json` | Derived from Appendix B B-3 patterns |
| Edge Case Set | Empty, long (500 chars), PII-containing queries | `tests/fixtures/crag-edge-cases.json` | Authored during wave |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|-----------|---------------------|
| Vector DB (pgvector) | HybridSearchService legs, KB semantic fallback | Yes — SQLite in Dev; TestContainers in CI |
| Graph DB (PostgreSQL) | kb_graph_query fallback leg | Yes — TestContainers in CI |
| code-intel MCP Server | code_search, search_symbols fallback leg | Yes — In-process dispatcher mock |
| Embedding Service (ONNX) | Query embedding for evaluator | Yes — Hash fallback always available |
| Governed Audit DB | CRAG decision audit logging | Yes — SQLite in Dev; same PG in UAT |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|------------|----------|----------|-----------|
| Test Planning | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved |
| Test Data Preparation | 2026-12-23 | 2026-12-24 | 2 days | Test data ready in UAT |
| UT Execution | 2026-12-23 | 2026-12-25 | 3 days | UT sign-off |
| IT Execution | 2026-12-25 | 2026-12-27 | 3 days | IT sign-off |
| E2E-API Execution | 2026-12-27 | 2026-12-29 | 3 days | E2E-API sign-off |
| E2E-UI Execution | 2026-12-29 | 2026-12-30 | 2 days | E2E-UI sign-off |
| Before/After Measurement (AC-D.2, M-470.2) | 2026-12-30 | 2026-12-31 | 2 days | Evaluation report |
| SIT Exploratory | 2026-12-31 | 2027-01-02 | 2 days | SIT sign-off |
| Defect Fix & Retest | 2027-01-03 | 2027-01-05 | 3 days | All Critical/Major fixed |
| Test Completion Report | 2027-01-06 | 2027-01-06 | 1 day | TEST-REPORT signed |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, sign-off |
| QA Engineer | QA Agent | Test case design, execution (UT/IT/E2E/SIT), defect reporting |
| BA | BA Agent | UAT support, acceptance criteria clarification, AC-D.x sign-off |
| Developer | DEV Agent | Bug fixing, unit test coverage, code review |
| DevOps | DevOps Agent | Environment setup, UAT deployment, DB seeding, config management |
| Security | Security Agent | Security review of CRAG path (isolation, masking, audit, exposure) |

**Tools**:
- Test Management: GitHub Issues + Markdown documents (STP/STC/TEST-REPORT)
- Bug Tracking: GitHub Issues (linked to Jira via SM)
- Automation Framework: vitest (UT/IT/E2E-API), Playwright (E2E-UI), fast-check (PBT)
- CI/CD: GitHub Actions (run on PR + scheduled)

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Wave 2 hybrid path unstable (H6 flag, Lot 2, C4, C8 OPEN) | High | Medium | Entry condition E1: SM confirms measurement path before evidence run; TEST-REPORT states explicitly which path measured |
| 2 | File overlap in Wave 3 (dispatchers/graph-fallback.ts, search.ts) | High | Medium | Constraint K8: SM assigns one owner per file per lot; RUN-LOG coordination; explicit pathspec commits |
| 3 | LLM grader cost/latency burst (Wave 0' R7 lesson) | High | Medium | Constraint K4: heuristic default; LLM optional + budgeted (2s timeout, 200 tokens); bounded rounds (3) + token budget (500) |
| 4 | Rewrite leaks secrets or bypasses scope | High | Low | Constraints K3+K6: project predicate re-bind on every variant; B-19 masking before log/embed; Security review |
| 5 | Output-contract break (removing bare "No knowledge found") | Medium | Medium | Constraint K11: structured envelope in FSD/TDD with SM approval; backward-compatibility decision explicit; tool description synced |
| 6 | Over-correction/mislabeling (weak results returned as relevant) | Medium | Medium | AC-D.6: below-threshold labelled "không đủ dữ liệu"; fallback results carry source label + score; never guess |
| 7 | Stale plan paths mislead design (K10) | Medium | High | SA re-anchored in TDD; BRD Appendix B N-1 documents discrepancy |
| 8 | Zero-write discipline violation (O-1 incident pattern) | High | Low | Constraint K2 + Wave-1 C2: controlled CLI + ledger only; UAT-only writes; `npm run db:backup` before DB ops |
| 9 | Test data not ready in UAT | High | Medium | Dedicated seeding scripts; DevOps prepares 2 days before QA execution |
| 10 | Evaluation set ground truth incomplete | High | Medium | Shared with SA4E-469; authored during wave; ≥30 questions minimum |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, cross-tenant result, silent empty result | CRAG returns bare "No knowledge found"; cross-tenant data leaked |
| Major | Feature not working, workaround exists, AC not met | Evaluator always PASS; fallback order wrong; structured refusal missing |
| Minor | UI issue, cosmetic defect, log format incorrect | CRAG trace missing in response when includeMetadata=true |
| Trivial | Typo, minor alignment, non-functional comment | Variable naming inconsistency in test file |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately (blocks testing) | 4 hours |
| P2 | Must fix before release | 1 business day |
| P3 | Should fix if time permits | 3 business days |
| P4 | Nice to fix, can defer | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                      → Reopened → In Progress
```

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
| Automation Coverage | Automated Test Cases / Total Test Cases | ≥ 95% |
| Requirements Coverage | Covered Requirements / Total Requirements | 100% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during SIT/UAT | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of SIT / End of UAT | All stakeholders |
| Before/After Evaluation Report | Post-measurement | SM, PO, BA |

---

## 10. Test Levels Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 85 | 85 | 0 |
| IT | 42 | 42 | 0 |
| E2E-API | 28 | 28 | 0 |
| E2E-UI | 8 | 8 | 0 |
| SIT | 15 | 0 | 15 |
| **Total** | **190** | **175 (92%)** | **15 (8%)** |

---

## 11. Test Cases Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 85 | 85 | 0 |
| IT | 42 | 42 | 0 |
| E2E-API | 28 | 28 | 0 |
| E2E-UI | 8 | 8 | 0 |
| SIT | 15 | 0 | 15 |
| **Total** | **190** | **175 (92%)** | **15 (8%)** |

---

## 12. Appendix

### Glossary

| Term | Definition |
|------|------------|
| CRAG | Corrective Retrieval-Augmented Generation |
| RRF | Reciprocal Rank Fusion |
| H6 | Wave-1 non-exposure discipline flag |
| D44 | User decision: 1 wave = 1 SDLC dossier with AC → doc → test → evidence traceability |
| ZERO-WRITE | Production `sa4e_db` not written until User approval |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing (in-process Hono) |
| E2E-API | End-to-End API Testing (real server + fetch) |
| E2E-UI | End-to-End UI Testing (Playwright) |
| SIT | System Integration Testing (manual exploratory) |

### Assumptions

- User grants final deploy approval before any prod vector/KB write
- SA4E-461 hybrid contract (RRF output, source labels, degrade handling, structured refusal) is stable input for evaluator
- Evaluation set (≥30 Vietnamese paraphrase questions with ground truth) is authored during wave and stored in repository
- Token budget, context budget, and rate limit remain configuration values owned by platform team
- Jira ticket details reconciled by SM before sign-off

### Diagrams

![CRAG Architecture](diagrams/crag-architecture.png)
![CRAG Business Flow](diagrams/crag-business-flow.png)
![CRAG Component](diagrams/crag-component.png)
![CRAG Sequence](diagrams/crag-sequence.png)
![CRAG Deployment](diagrams/crag-deployment.png)
![CRAG Data Model](diagrams/crag-data-model.png)
![CRAG System Context](diagrams/crag-system-context.png)
![CRAG Use Case](diagrams/crag-use-case.png)

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 4 file, 24 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: crag/__tests__/crag-branches.test.ts; crag-search.it.test.ts; crag-eval.test.ts; crag-pg.test.ts (PG).

