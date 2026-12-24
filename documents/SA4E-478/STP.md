# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-478: KB Web Ingest (AC1.8) — Allowlist Domain Crawl → Markdown + Provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-478 |
| Title | [P2] KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-478.docx |
| Related FSD | FSD-v1.0-SA4E-478.docx |
| Related TDD | TDD-v1.0-SA4E-478.docx |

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
| 1.0 | 2026-12-22 | QA Agent | Initiate document — generated from BRD, FSD, and TDD |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the comprehensive testing strategy for **SA4E-478: KB Web Ingest**, the dedicated story that delivers controlled web page ingestion into the Knowledge Base. The feature fetches web pages from an **SM-approved domain allowlist**, converts them to **markdown**, and ingests them as governed KB entries carrying full **provenance** (`URL`, `fetched_at`, `content_hash`, `source`, trust tier `web`, `actor`).

This STP covers all functional requirements (FR-01 through FR-10), business rules (BR-01 through BR-18), acceptance criteria (AC1.8 and sub-criteria AC1.8.1 through AC1.8.8), error handling, security requirements (SSRF/redirect protection), and non-functional requirements from the BRD, FSD, and TDD documents.

### 1.2 Test Objectives

- **Objective 1**: Verify all functional requirements from FSD §2.1 (FR-01 through FR-10) are implemented correctly per acceptance criteria
- **Objective 2**: Validate all business rules from FSD §5 (BR-01 through BR-18) are enforced at the correct enforcement points
- **Objective 3**: Ensure SSRF/redirect safety (FR-04, BR-02 through BR-05) blocks all private/link-local/metadata/reserved IPs and bounds redirect chains
- **Objective 4**: Verify fetch lifecycle enforcement (FR-05, BR-06, BR-16, BR-17) with explicit failure on limit breaches — no partial/silent ingest
- **Objective 5**: Confirm Wave 1 hardening reuse (FR-06, BR-09 through BR-11) — B-19 masking, AC4.4 quarantine+trust tier, B-22 actor audit, AC4.6 isolation
- **Objective 6**: Validate provenance contract (FR-03, FR-08, BR-08, BR-12 through BR-14) — non-null fields, idempotent re-fetch, supersede logic, FK cleanup order
- **Objective 7**: Verify mass-insert detection (FR-07, BR-15) — >50 entries/source/5min triggers audit alert (non-blocking)
- **Objective 8**: Ensure allowlist management (FR-09, BR-18) and history query (FR-10) work with proper authorization
- **Objective 9**: Produce real-run evidence for all ACs per UG Evidence Policy (reserved test ID `T-AC1.8-DEDICATED`)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-478/BRD.md` v1.0 |
| FSD | `documents/SA4E-478/FSD.md` v1.0 |
| TDD | `documents/SA4E-478/TDD.md` v1.0 |
| UG Evidence Policy | `.opencode/rules/sdlc/ug-evidence.md` |
| Wave 1 BRD (AC1.8 decision) | `documents/SA4E-460/BRD.md` §1.2.2 |
| Implementation Plan (gap A6) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §2.3 |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs for URL parsing, content_hash, allowlist matching) | Automated | fast-check |
| UT | Unit/edge case tests for individual services (AllowlistGate, SafeFetcher, HtmlToMarkdownConverter, ProvenanceManager, MassInsertDetector) | Automated | vitest |
| IT | API integration (Hono app in-process) — full pipeline with real DB (SQLite), real services | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) — web ingest, allowlist CRUD, history query | Automated | vitest + fetch |
| E2E-UI | N/A — no user-facing UI (CLI/API driven only) | N/A | N/A |
| SIT | Manual exploratory / edge cases only (visual timing, complex UX flows, security penetration) | Manual | Browser, curl, Postman |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases and business rules | Yes |
| Regression Testing | Ensure existing Wave 1 features (SA4E-460, SA4E-463, SA4E-467) are not broken | Yes |
| Security Testing | Verify SSRF/redirect protection, auth/authorization, data protection | Yes |
| Performance Testing | Verify fetch timeout, size limits, retry behavior under load | Yes |
| Usability Testing | N/A — no UI | No |
| Compatibility Testing | Dual-engine parity (PostgreSQL UAT ≡ SQLite test) | Yes |

### 2.3 Test Approach

**Risk-Based Prioritization**: 
- **P0 (Blocking)**: FR-01, FR-02, FR-03, FR-04, FR-05 — core ingest path + security
- **P0 (Security)**: FR-06 — hardening reuse
- **P1**: FR-07, FR-08 — data integrity + observability
- **P1**: FR-09 — admin allowlist management
- **P2**: FR-10 — history query

**Automation First**: All test levels except SIT are automated. SIT is reserved for manual exploratory testing, visual timing verification, and security penetration testing that cannot be automated.

**Dual-Engine Parity**: All integration and E2E-API tests MUST pass on both PostgreSQL (UAT) and SQLite (test). Test suites run against both databases in CI.

**Real Evidence**: Per UG Evidence Policy, all test executions must run against the actual running build (not mocks). Screenshots/logs captured from real server at `localhost:3000`.

### 2.4 Entry/Exit Criteria per Level

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Property definitions written, fast-check configured | 100% properties pass, no shrinking failures |
| UT | Service modules implemented, test files created | 100% unit tests pass, ≥90% line coverage per service |
| IT | Hono app starts, SQLite DB migrated, all services wired | 100% integration tests pass on SQLite, all FRs covered |
| E2E-API | Backend server running on localhost:3000, PostgreSQL UAT migrated, allowlist seeded | 100% E2E-API tests pass on PostgreSQL, real evidence captured |
| SIT | E2E-API pass, test data prepared, server running | Manual exploratory completed, no Critical/Major findings, evidence recorded |

### 2.5 E2E Automation Coverage (Minimize Manual SIT)

| Scenario Type | Classification | Rationale |
|---------------|----------------|-----------|
| Allowlist gate reject (non-allowlisted domain) | **E2E-API** | Deterministic API check, no browser needed |
| Allowlisted URL full ingest pipeline | **E2E-API** | Full pipeline verifiable via API response + DB query |
| Provenance fields non-null verification | **E2E-API** | Direct DB/API query, no UI |
| SSRF blocks private IP (169.254.169.254) | **E2E-API** | Security check at API level sufficient |
| Redirect chain exceeded (>5 hops) | **E2E-API** | API-level verification |
| DNS rebinding protection | **E2E-API** | Requires controlled DNS, better at API level |
| Fetch timeout / size / content-type limits | **E2E-API** | Limits enforced at fetch layer, API verifiable |
| HTML → markdown conversion | **E2E-API** | Output verifiable via API/DB |
| B-19 masking (PII/credential) | **E2E-API** | Verify masked content in chunks via API/DB |
| Quarantine + trust_tier=web | **E2E-API** | DB state verification |
| Actor audit log entries | **E2E-API** | Query audit_log table |
| Project isolation (AC4.6) | **E2E-API** | Cross-project access attempt via API |
| Idempotent re-fetch (same hash → unchanged) | **E2E-API** | Two API calls, compare results |
| Idempotent re-fetch (changed hash → superseded) | **E2E-API** | Two API calls with different content, verify status |
| Mass-insert detection (>50/5min) | **E2E-API** | Batch API calls, query audit_log |
| Allowlist CRUD (admin only) | **E2E-API** | Auth + API verification |
| Role auth (sm/admin vs project member) | **E2E-API** | JWT role verification |
| History query with filters | **E2E-API** | Query params verification |
| Blocking overlay timing (fetch + conversion) | **SIT** (manual) | Visual timing hard to automate |
| Complex JS-heavy page behavior | **SIT** (manual) | Out of scope (static fetch only) |
| Visual/layout of CLI output | **SIT** (manual) | Human judgment needed |

**Goal**: 0 manual SIT test cases for functional verification — only visual/UX/timing tests remain manual.

### 2.6 Test Cases Summary (Estimated)

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 85 | 85 | 0 |
| IT | 42 | 42 | 0 |
| E2E-API | 38 | 38 | 0 |
| E2E-UI | 0 | 0 | 0 |
| SIT | 8 | 0 | 8 |
| **Total** | **185** | **177 (96%)** | **8 (4%)** |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Domain Allowlist Gate (FR-01) | P0 | FR-01, BR-01, AC1.8.1 | E2E-API, IT, UT |
| 2 | Allowlisted URL Fetch + Markdown + Ingest (FR-02) | P0 | FR-02, AC1.8.2 | E2E-API, IT |
| 3 | Complete Provenance Contract (FR-03) | P0 | FR-03, BR-08, AC1.8.3 | E2E-API, IT |
| 4 | SSRF/Redirect Safety (FR-04) | P0 | FR-04, BR-02..BR-05, AC1.8.4 | E2E-API, IT, UT |
| 5 | Fetch Lifecycle Enforcement (FR-05) | P0 | FR-05, BR-06, BR-16, BR-17, AC1.8.5 | E2E-API, IT, UT |
| 6 | Wave 1 Hardening Reuse (FR-06) | P0 | FR-06, BR-09..BR-11, AC1.8.6 | E2E-API, IT |
| 7 | Mass-Insert Detection (FR-07) | P1 | FR-07, BR-15, AC1.8.7 | E2E-API, IT |
| 8 | Idempotent Re-Fetch (FR-08) | P1 | FR-08, BR-12..BR-14, AC1.8.8 | E2E-API, IT |
| 9 | Allowlist Management API (FR-09) | P1 | FR-09, BR-18 | E2E-API, IT |
| 10 | Ingest History Query (FR-10) | P2 | FR-10 | E2E-API, IT |
| 11 | Dual-Engine Parity (C8) | P0 | C8, TDD §4.4 | IT (both DBs) |
| 12 | Migration Governance (C6) | P1 | C6, TDD §4.3 | SIT (manual verify) |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | General-purpose open-web crawling | BRD §3.2 — allowlist only |
| 2 | Jira/Confluence attachment expansion | BRD §3.2 — no AC, Wave 1 boundary |
| 3 | Multimodal/image ingest and OCR | BRD §3.2 — SA4E-473 |
| 4 | Generation/citations (SA4E-462) | BRD §3.2 — later wave |
| 5 | Reranking/CRAG/doc-graph | BRD §3.2 — later wave |
| 6 | New vector stores/embedding models | BRD §3.2 — reuse Wave 1 primitives |
| 7 | Production `sa4e_db` writes | BRD K1, K5 — UAT only, version freeze 1.56.0 |
| 8 | User-facing UI | BRD §3.2 — CLI/API driven |
| 9 | JavaScript rendering / headless browsing | BRD Q1 default, FSD C7 — static fetch only |
| 10 | Authenticated/private web sources (cookies/tokens) | BRD Q4 — out of scope unless SM adds AC |

### 3.3 Test Coverage Diagram

![Test Coverage](diagrams/test-coverage.png)

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| Test (CI) | N/A (in-process) | SQLite (better-sqlite3) | UT, IT, PBT — dual-engine parity |
| UAT | `http://localhost:3000` | PostgreSQL 16.13 + pgvector 0.8.2 (`sa4e_db_uat`) | E2E-API, SIT, real evidence |
| Production | N/A | `sa4e_db` | Zero-write until User approval |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| N/A | N/A | N/A | No (API-only) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| Allowlist entries | 5-10 domains (e.g., `example.com`, `docs.github.com`, `developer.mozilla.org`) | SM-approved catalogue | Seeded via admin API before test run |
| Test project | Project with known `projectId` for isolation tests | Test DB seed | `INSERT INTO projects` via migration |
| JWT tokens | Valid tokens for `project_member`, `sm`, `admin` roles | Auth service | Generated via test helper |
| Mock web server | Controllable HTTP server for fetch tests | Test harness | `msw` or `http.Server` in test setup |
| Fetch responses | HTML samples (valid, large, JS-heavy, redirect chains, error codes) | Test fixtures | Static files in `test/fixtures/web/` |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| Allowlisted web sources | HTTP/HTTPS fetch targets | **Yes** — controllable mock server in tests |
| PostgreSQL (UAT) | Vector store + KB tables | **No** — real UAT DB required for E2E-API |
| SQLite (Test) | Dual-engine parity | **Yes** — in-process better-sqlite3 |
| ONNX Embedding | 384-dim embeddings | **Yes** — `HashEmbeddingBackend` for fast tests |
| DNS resolver | IP resolution for SSRF tests | **Yes** — mocked in SafeFetcher tests |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|------------|----------|----------|-----------|
| Test Planning (STP/STC/RTM) | 2026-12-22 | 2026-12-22 | 1 day | STP + STC + RTM approved (BA Review Gate) |
| Test Data Preparation | 2026-12-23 | 2026-12-23 | 1 day | Test data CSVs, mock server, fixtures ready |
| UT/PBT Development | 2026-12-24 | 2026-12-26 | 3 days | 100% UT/PBT pass |
| IT Development | 2026-12-27 | 2026-12-29 | 3 days | 100% IT pass on SQLite |
| E2E-API Development | 2026-12-30 | 2027-01-02 | 4 days | 100% E2E-API pass on PostgreSQL UAT |
| SIT Execution | 2027-01-03 | 2027-01-04 | 2 days | Manual exploratory complete |
| Defect Fix & Retest | 2027-01-05 | 2027-01-07 | 3 days | All Critical/Major fixed |
| Test Report & Sign-off | 2027-01-08 | 2027-01-08 | 1 day | TEST-REPORT + BA approval |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, STC review |
| QA Engineer | QA Agent | Test case design, execution (automated + manual), defect reporting |
| BA | BA Agent | UAT support, AC clarification, **BA Review Gate approval** |
| Developer | DEV Agent | Bug fixing, unit/integration test implementation, code review |
| DevOps | DevOps Agent | Environment setup, UAT deployment, DB migration |
| Security | Security Agent | SSRF/redirect penetration testing, hardening review |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | SM allowlist catalogue not approved (E1) — blocks all testing | Critical | High | Escalate to SM; use temporary test allowlist for development only |
| 2 | SSRF/redirect tests require real network / DNS control | High | Medium | Use mock HTTP server with configurable redirects/DNS; document limitations |
| 3 | Dual-engine parity failures (PostgreSQL vs SQLite) | High | Medium | Run IT suite on both DBs in CI; fix divergences immediately |
| 4 | Wave 1 hardening primitives (SA4E-463) not compatible | Critical | Low | SA validation in TDD; integration test with real primitives |
| 5 | ONNX embedding slow in tests | Medium | Medium | Use `HashEmbeddingBackend` (deterministic, fast) for UT/IT; ONNX for E2E |
| 6 | Migration ledger (C2) not applied correctly on UAT | High | Low | DevOps applies migration via controlled gate; QA verifies ledger entry |
| 7 | Real evidence capture fails (server not running, stale build) | Medium | Medium | Pre-test checklist: verify server health, feature freshness per UG Evidence Policy |
| 8 | Test data CSVs incomplete → gaps in STC coverage | Medium | Low | Generate CSVs from STC systematically; verify RTM 100% coverage |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach (SSRF bypass), production blocker | Private IP fetch succeeds, duplicate entries created |
| Major | Feature not working per AC, workaround exists | Allowlist gate allows non-allowlisted domain, provenance missing fields |
| Minor | UI issue, cosmetic defect, non-blocking API deviation | History query returns wrong sort order, typo in error message |
| Trivial | Typo, minor alignment, documentation mismatch | Comment outdated, variable name inconsistent |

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

### 8.4 Defect Reporting

All defects logged in Jira with:
- `Ticket`: SA4E-478
- `Labels`: `qa`, `test-failure`, `severity-{Critical|Major|Minor|Trivial}`
- `Description`: Steps to reproduce, expected vs actual, test case ID, evidence path
- `Environment`: Test/UAT, SQLite/PostgreSQL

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
| Automation Coverage | Automated Tests / Total Tests × 100% | ≥ 95% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during execution | Project team |
| Defect Summary | Daily | Dev team + SM |
| Test Completion Report | End of SIT | All stakeholders |
| BA Review Gate Report | After STC completion | BA Agent (for approval) |

---

## 10. Appendix

### Glossary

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
| E2E-API | End-to-End API Testing (real server) |
| E2E-UI | End-to-End UI Testing (browser) |
| AC1.8 | Conditional acceptance criterion of SA4E-460 governing web ingest |
| T-AC1.8-DEDICATED | Reserved test ID under which AC1.8 may only be signed |

### Assumptions

- Wave 1 primitives (SA4E-463) are deployed and functional on UAT before testing begins
- SM-approved allowlist catalogue is available before E2E-API testing (entry gate E1)
- UAT database (`sa4e_db_uat`) is migrated to migration version 21 (web-ingest tables)
- Backend server starts successfully on `localhost:3000` with web-ingest module loaded
- `HashEmbeddingBackend` provides deterministic embeddings for UT/IT speed
- Test fixtures for HTML responses are maintained in `backend/tests/fixtures/web/`

---

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 5 file, 107 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: ingest/web/__tests__/SsrfGuard.unit.test.ts; WebFetcher.it.test.ts; WebIngestService.it.test.ts; web-ingest.e2e.test.ts; HtmlToMarkdown.unit.test.ts; ingest/__tests__/multimodal-web.parity.test.ts (PG); admin.config-kbrag-b3.test.ts.

