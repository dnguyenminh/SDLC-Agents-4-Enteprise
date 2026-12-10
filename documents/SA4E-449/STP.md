# Software Test Plan (STP)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-449.docx |
| Related FSD | FSD-v1.0-SA4E-449.docx |
| Related TDD | TDD-v1.0-SA4E-449.docx |
| Related Security Review | SECURITY-REVIEW-v1.0-SA4E-449.docx |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | SA Agent – Solution Architect | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | QA Agent | Initiate document — auto-generated from BRD, FSD, TDD, and Security Review |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Software Test Plan (STP) defines the testing strategy, scope, approach, and deliverables for verifying the fixes to three interconnected issues in the Workspace Indexing pipeline of the Code Intelligence Platform:

1. **Issue A — Sync Race Condition**: The code symbol synchronization (`mem_sync_code`) runs before the full indexing operation completes, resulting in "No code symbols found to sync" false success messages.
2. **Issue B — Missing Per-File Persistent Status**: No durable per-file state tracking exists across extension reloads; temporary files accumulate in the upload directory without cleanup after successful indexing.
3. **Issue C — 36 Files "fetch failed | Status: 0"**: A specific set of 36 files consistently fail to upload after all retries (5 rounds), with HTTP Status 0 indicating socket-level failures (no HTTP response received).

This plan covers functional, integration, security, performance, and regression testing across both the VS Code Extension (TypeScript) and Backend (Hono/Node.js) components.

### 1.2 Test Objectives

- Verify all 5 User Stories from BRD Section 2.2 are implemented correctly with acceptance criteria met
- Validate all 10 Business Rules (BR-01 through BR-10) from FSD Section 3.2 are enforced
- Confirm all 5 Use Cases (UC-001 through UC-005) from FSD Section 3.1 execute correctly
- Verify the new `index_file_status` database table and migration (011-index-file-status.ts) work correctly
- Validate API contracts for 6 endpoints (3 existing enhanced, 3 new) from FSD Section 3.4
- Execute 12 Security Test Cases (SEC-01 through SEC-12) from Security Review Section 13
- Verify non-functional requirements: polling performance, temp file cleanup, error handling
- Ensure no regression in existing indexing functionality (Pega, schema, document indexing paths)

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-449/BRD.md` |
| FSD | `documents/SA4E-449/FSD.md` |
| TDD | `documents/SA4E-449/TDD.md` |
| Security Review | `documents/SA4E-449/SECURITY-REVIEW.md` |
| Extension Core Indexing | `extension/src/services/IndexingService/core.ts` |
| HTTP Client Chain | `extension/src/services/IndexerHttpClientChain/` |
| Backend Index Routes | `backend/src/server/routes/api-index*.ts` |
| Indexing Engine | `backend/src/engine/indexer/indexing-engine.ts` |
| Sync Code Dispatcher | `backend/src/modules/memory/dispatchers/sync-code.ts` |
| Checksum Service | `backend/src/services/checksum-service.ts` |
| FileStatusRepository | `backend/src/database/repositories/FileStatusRepository.ts` |
| Migration 011 | `backend/scripts/migrations/011-index-file-status.ts` |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools | Responsibility |
|-------|-------|------------|-------|----------------|
| PBT (Property-Based Testing) | Correctness properties (random inputs) for file status transitions, checksum validation, retry logic | Automated | fast-check, vitest | Developer + QA |
| UT (Unit Testing) | Individual functions/methods: FileStatusRepository, ChecksumService, pollIndexProgress, syncCodeSymbols | Automated | vitest | Developer |
| IT (Integration Testing) | API endpoint testing with real Hono app in-process; DB operations with real SQLite; MCP tool calls | Automated | vitest + Hono `app.request()` | Developer + QA |
| E2E-API | REST endpoint E2E tests against real running server (HTTP + MCP) | Automated | vitest + fetch | QA |
| E2E-UI | Browser UI E2E tests for VS Code Extension Output panel | Automated | Playwright | QA |
| SIT (System Integration Testing) | Manual exploratory testing, complex UX flows, visual verification, edge cases not automatable | Manual | VS Code Extension, Browser | QA |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases (UC-001 to UC-005) | Yes |
| Integration Testing | Verify Extension ↔ Backend ↔ Database ↔ KB interactions | Yes |
| Regression Testing | Ensure existing features (Pega, schema, document indexing) not broken | Yes |
| Security Testing | Verify auth, authorization, path traversal, DoS, error leakage (SEC-01 to SEC-12) | Yes |
| Performance Testing | Verify polling interval, index throughput, temp file cleanup latency | Yes |
| Negative/Boundary Testing | Invalid inputs, boundary values, error conditions | Yes |

### 2.3 Test Approach

**Risk-Based Prioritization:**
- **P1 (Critical)**: Race condition fix (UC-001), per-file status persistence (UC-002), 36-file fix (UC-003), security P1 findings (AUTH-03, DATA-02, INPUT-01, ERR-01, CFG-01)
- **P2 (High)**: Temp file cleanup (UC-004), accurate status reporting (UC-005), business rules validation, security P2 findings, API contract compliance
- **P3 (Medium)**: Performance benchmarks, boundary/negative testing, regression testing

**Automation Strategy:**
- Target >85% automation coverage across PBT+UT+IT+E2E-API+E2E-UI
- Only visual/UX/timing tests remain manual (SIT)
- Property-based tests for state machine transitions and checksum logic
- Integration tests use real Hono app (not mocks) for database and file system operations

### 2.4 Entry/Exit Criteria

| Level | Entry Criteria | Exit Criteria |
|-------|---------------|---------------|
| PBT | Code compiles, fast-check available | All properties pass, 0 failures |
| UT | Dependencies installed, test infrastructure ready | ≥90% line coverage on new code, all tests pass |
| IT | Backend builds, SQLite test DB available | All API contract tests pass, DB operations verified |
| E2E-API | Server runs on localhost:3000, test user exists | All endpoint tests pass, MCP tools respond correctly |
| E2E-UI | VS Code Extension loads, Playwright configured | Key user flows automated and passing |
| SIT | All automated levels passed, test env stable | Manual exploratory complete, no Critical/Major defects open |

### 2.5 Test Levels Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 45 | 45 | 0 |
| IT | 28 | 28 | 0 |
| E2E-API | 18 | 18 | 0 |
| E2E-UI | 8 | 8 | 0 |
| SIT | 15 | 0 | 15 |
| **Total** | **126** | **111 (88%)** | **15 (12%)** |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Fix Sync Race Condition (Wait for Index Completion) | MUST HAVE | UC-001, BR-01, BR-06, BR-10 | Functional, Integration, E2E-API, E2E-UI |
| 2 | Persistent Per-File Status Tracking | MUST HAVE | UC-002, BR-02, BR-04, BR-07, BR-08, BR-09 | Functional, Integration, E2E-API, PBT |
| 3 | Diagnose and Fix 36 File "fetch failed \| Status: 0" | MUST HAVE | UC-003, BR-05 | Functional, Integration, Security (SEC-01..SEC-12) |
| 4 | Temporary File Cleanup After Indexing | MUST HAVE | UC-004, BR-03 | Functional, Integration, Performance |
| 5 | Accurate Status Reporting (No Misleading Success) | SHOULD HAVE | UC-005, BR-06 | Functional, E2E-UI |
| 6 | Database Migration 011 (index_file_status table) | MUST HAVE | TDD Section 3.2, FSD Section 4.2 | Integration, Regression |
| 7 | New API Endpoints (/file-status, /retry-failed) | MUST HAVE | FSD 3.4.4, 3.4.5 | Integration, E2E-API, Security |
| 8 | Enhanced mem_sync_code Response | MUST HAVE | FSD 3.4.6, UC-005 | Integration, E2E-API, E2E-UI |
| 9 | Security Hardening (P1/P2 findings) | HIGH | Security Review Section 12 | Security, Integration |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Pega rule indexing pipeline changes | Separate subsystem, not part of SA4E-449 |
| 2 | CODE_ENRICHMENT / TAG_ENRICHMENT pipeline changes | Out of scope per BRD Section 1.2 |
| 3 | FTS/search layer (symbols_fts) modifications | Out of scope per BRD Section 1.2 |
| 4 | UI/UX changes beyond Output panel status display | Out of scope per BRD Section 1.2 |
| 5 | Ignore rules configuration format changes | Analysis only, not implementation |
| 6 | VS Code Extension marketplace publishing | Deployment concern, not functional test |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| Local Dev | http://localhost:3000 | SQLite (file: `./test.db`) | Developer unit/integration testing |
| SIT | http://sit.code-intel.local | PostgreSQL (test schema) | System Integration Testing |
| UAT | http://uat.code-intel.local | PostgreSQL (uat schema) | User Acceptance Testing |

### 4.2 Tool Requirements

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 22.23.4 | Runtime for backend and extension |
| TypeScript | 5.5.0 | Compilation |
| Vitest | 4.1.9 | Unit/Integration/E2E-API testing |
| Playwright | 1.60.0 | E2E-UI browser automation |
| fast-check | 3.x | Property-based testing |
| SQLite3 | 6.0.1 | Local test database |
| PostgreSQL | 16+ | SIT/UAT database |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| Test Project | Workspace with TypeScript files (including 36 problematic files) | `documents/SA4E-449/test-data/` | Seed via SQL scripts |
| Test Users | JWT tokens for user-001, user-002 with project access | Test DB seed | Pre-seeded in test DB |
| Failing File Set | 36 files from batches 175 & 229 (svelte-shim, test files) | Extension source tree | Copy to test workspace |
| Temp Directory | `indexTempDir` with 0700 permissions | Config | Created by test setup |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|-----------|---------------------|
| Knowledge Base (MCP) | `mem_sync_code` tool, `queryLayer` | Yes — in-memory QueryLayer stub for IT |
| File System | Temp directory read/write | Real FS used (temp dir isolated per test) |
| Database | SQLite/PostgreSQL | Real DB used (testcontainers for IT) |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning | 2026-12-09 | 2026-12-09 | 1 day | STP + STC approved |
| Test Data Preparation | 2026-12-10 | 2026-12-10 | 1 day | Test data CSV + SQL seeds ready |
| PBT/UT Development | 2026-12-10 | 2026-12-12 | 3 days | Unit/property tests passing |
| IT Development | 2026-12-12 | 2026-12-15 | 4 days | Integration tests passing |
| E2E-API/E2E-UI Development | 2026-12-15 | 2026-12-18 | 4 days | E2E tests passing |
| SIT Execution | 2026-12-18 | 2026-12-20 | 3 days | SIT sign-off |
| Defect Fix & Retest | 2026-12-20 | 2026-12-22 | 3 days | All Critical/Major fixed |
| UAT Execution | 2026-12-22 | 2026-12-23 | 2 days | UAT sign-off |
| Go-Live | 2026-12-23 | 2026-12-23 | 1 day | Production deployment |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting, quality gates |
| QA Engineer | QA Agent | Test case design, execution, defect reporting, automation |
| BA | BA Agent | UAT support, acceptance criteria clarification, RTM review |
| Developer | DEV Agent | Bug fixing, unit test coverage, code review |
| DevOps | DevOps Agent | Environment setup, deployment, CI/CD pipeline |
| Security Reviewer | Security Agent | Security test validation, penetration testing |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Root cause of 36-file failure is architectural (Node.js stream limits) requiring significant rewrite | High | Medium | Time-box diagnosis (2 days); if complex, implement ignore-rule workaround with clear documentation, then schedule proper fix |
| 2 | Database migration for `index_file_status` conflicts with existing schema | Medium | Low | Use existing migration patterns (`ChecksumService`, `IndexOperationRepository`); test on staging first |
| 3 | Polling timeout too aggressive causes false "index failed" on large projects | Medium | Medium | Make timeout configurable (default 10 min); add progress logging so user sees activity |
| 4 | Per-file status table grows large (millions of rows) | Medium | Low | Add partitioning by projectId; TTL for old `SYNCED` entries; index on (projectId, status) |
| 5 | Fixing race condition reveals other hidden async issues | Medium | Medium | Comprehensive integration test: index → wait → sync → verify symbols |
| 6 | Test environment instability (DB, temp dir permissions) | High | Medium | Dedicated test environment; Docker compose for consistent setup; automated cleanup |
| 7 | Security P1 findings block release if not fixed | Critical | High | Implement P1 fixes before SIT; security review gate at Phase 3.7 |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, race condition causes data corruption | Sync runs before index complete → symbols lost; temp files expose source code |
| Major | Feature not working, workaround exists, business rule violated | Per-file status not persisted; 36 files still fail; polling times out incorrectly |
| Minor | UI issue, cosmetic defect, non-correct error message | Misleading ✅ prefix; wrong emoji in Output panel |
| Trivial | Typo, minor alignment issue, logging noise | Misspelled log message; extra whitespace |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately — blocks testing or release | 4 hours |
| P2 | Must fix before release — significant impact | 1 business day |
| P3 | Should fix if time permits — minor impact | 3 business days |
| P4 | Nice to fix, can defer to next release | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
                                                      → Reopened → In Progress
```

### 8.4 Security Defects

All security findings from Security Review (SEC-01 to SEC-12) are tracked as defects with severity per Risk Matrix (Section 11 of Security Review). P1 security defects = Critical severity, P2 = Major, P3 = Minor.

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
| Automation Coverage | Automated / Total × 100% | ≥ 85% |
| Requirements Coverage | Covered Requirements / Total Requirements × 100% | 100% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during SIT/UAT | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of SIT / End of UAT | All stakeholders |
| Security Test Report | After security test execution | Security Agent + PM |

---

## 10. Traceability Matrix (High-Level)

| Requirement Category | Source | Test Case Coverage |
|---------------------|--------|-------------------|
| User Stories (5) | BRD Section 2.2 | TC-001..TC-005 (Happy Path), TC-101..TC-105 (Alt), TC-201..TC-205 (Error) |
| Use Cases (5) | FSD Section 3.1 | UC-001→TC-001/TC-101/TC-201/TC-301, etc. |
| Business Rules (10) | FSD Section 3.2 | TC-301..TC-310 |
| Acceptance Criteria (23) | BRD Section 2.3 | Mapped in STC RTM |
| API Endpoints (6) | FSD Section 3.4 | TC-701..TC-718 (Integration), TC-601..TC-612 (Security) |
| Security Test Cases (12) | Security Review Section 13 | TC-601..TC-612 (SEC-01..SEC-12) |
| Error Codes (NG-xxx) | FSD Section 9 | TC-201..TC-220 |
| Data Fields (3 tables) | FSD Section 3.3, TDD Section 3 | TC-301..TC-310, TC-401..TC-420 |

---

## 11. Appendix

### Glossary

| Term | Definition |
|------|------------|
| SIT | System Integration Testing |
| UAT | User Acceptance Testing |
| STP | Software Test Plan |
| STC | Software Test Cases |
| PBT | Property-Based Testing |
| UT | Unit Testing |
| IT | Integration Testing |
| E2E-API | End-to-End API Testing (real server) |
| E2E-UI | End-to-End UI Testing (Playwright) |
| MCP | Model Context Protocol |
| KB | Knowledge Base |
| Status 0 | HTTP client error code indicating no response received (socket closed/reset) |

### Assumptions

- Backend `POST /api/index/full` returns an operation token immediately and runs indexing asynchronously (current behavior)
- Extension has network access to backend throughout indexing (no intermittent disconnects)
- File checksums (SHA-256) are sufficient for change detection (no content-based diff needed)
- Maximum 5 retry attempts is sufficient for transient failures
- Ignore rules can exclude vendor/test directories without losing required code intelligence
- All 36 failing files are in the extension's own source tree (not user workspace)
- Test environment has SQLite for local tests and PostgreSQL for SIT/UAT
- VS Code Extension can be loaded in Playwright for E2E-UI tests

---

## Test Coverage Overview Diagram

![Test Coverage](diagrams/test-coverage.png)

*[Edit in draw.io](diagrams/test-coverage.drawio)*

## Test Execution Flow Diagram

![Test Execution Flow](diagrams/test-execution-flow.png)

*[Edit in draw.io](diagrams/test-execution-flow.drawio)*

---

**End of STP**