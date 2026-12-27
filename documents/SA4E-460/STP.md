# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-460 + SA4E-463: Wave 1 (Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-460` + `SA4E-463` |
| Title | Wave 1 — Test Plan for Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-19 |
| Status | Draft |
| Related BRD | `documents/SA4E-460/BRD.md` (21 AC, 16 business rules, AC1.8 out of Wave 1) |
| Related FSD | `documents/SA4E-460/FSD.md` v1.1 (UC-01, UC-02, 42 interface contracts) |
| Related TDD | `documents/SA4E-460/TDD.md` commit `c1970267` (schema A, migrations, B-19, B-22, C2) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Engineer – QA Agent | Create document, define test strategy and scope |
| Peer Review | SM – Scrum Master | Review and approve test plan gate |
| Security Review | Security Agent | Validate security test coverage |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | QA Agent | Initiate document from BRD, FSD, TDD; define test strategy for Wave 1 D44 unit |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This test plan defines the test strategy, scope, resources, and schedule for validating the Wave 1 D44 deliverables of `SDLC-Agents-4-Enterprise`: `SA4E-460` (Document Chunking + Per-Chunk Embedding & Vector Store) and `SA4E-463` (Anti-Hack Hardening). The test coverage ensures all 21 acceptance criteria (AC1.1–AC1.10, AC4.1–AC4.11, with AC1.8 out of Wave 1 scope) are tested, along with the three mandatory entry conditions: C2 (migration gate), B-19 (PII/credential masking), and B-22 (actor attribution).

The two Jira stories share one D44 document set under `documents/SA4E-460/`. `SA4E-460` establishes grounded chunking, metadata, per-chunk vectors, idempotent re-ingest, and LLM-independent embedding. `SA4E-463` enforces prompt-injection resistance, secret masking, quarantine/before-index, tenant isolation, actor attribution, resource controls, and the C2 deploy gate. No separate BRD/FSD/TDD/STP/STC is created for `SA4E-463`.

### 1.2 Test Objectives

- **O1**: Verify all 20 applicable AC (AC1.1–AC1.10, AC4.1–AC4.11) are implemented correctly per BRD/FSD/TDD.
- **O2**: Validate business rules BR-W1-01 through BR-W1-16 are enforced.
- **O3**: Ensure non-functional requirements (dual-engine parity, secret protection, tenant isolation, injection resistance) are met.
- **O4**: Confirm C2 (controlled deploy gate), B-19 (pre-embed masking), and B-22 (actor-attributed audit) pass real-run evidence.
- **O5**: Demonstrate Go/No-Go Phase 6 verdict with real-run test evidence and no mock-only claims.

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-460/BRD.md` |
| FSD | `documents/SA4E-460/FSD.md` |
| TDD | `documents/SA4E-460/TDD.md` |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| **PBT** | Correctness properties (random inputs, edge cases for chunking/embedding) | ✅ Automated | `fast-check` |
| **UT** | Unit/edge case tests for chunking service, masking, embedding, isolation layer | ✅ Automated | `vitest` |
| **IT** | API integration (Hono app in-process, real routing, DB in-transaction) | ✅ Automated | `vitest` + Hono `app.request()` |
| **E2E-API** | REST endpoint E2E (real server, JWT auth, sa4e_db_uat) | ✅ Automated | `vitest` + `fetch` |
| **E2E-UI** | Browser UI E2E (Playwright) — primarily for visual/UX verification | ✅ Automated | `Playwright` |
| **SIT** | Manual exploratory / edge cases only (blocking overlay timing, complex UX, visual/layout) | ❌ Manual | Browser (Playwright/manual) |

**Test Levels Table (MANDATORY in STP):**

```markdown
| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) | Automated | fast-check |
| UT | Unit/edge case tests | Automated | vitest |
| IT | API integration (Hono app in-process) | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser |
```

### 2.2 Test Type Coverage

| Type | Description | Applicable |
|------|-------------|------------|
| **Functional** | Verify features work per FSD use cases (UC-01, UC-02) | Yes |
| **Regression** | Ensure existing features are not broken by chunking/embedding changes | Yes |
| **Performance** | Verify response times for chunk ingest, vector stats, health endpoints | {Yes} |
| **Security** | Verify B-19 masking, B-22 actor attribution, isolation, injection resistance | Yes |
| **Usability** | Verify UI/UX for any introduced UI elements | {No} — CLI/API feature |
| **Compatibility** | SQLite vs PostgreSQL dual-engine parity | Yes |

### 2.3 Test Approach

- **Risk-based prioritization**: Critical AC (B-19, B-22, C2) tested first; then AC1.1–AC1.7, AC1.9–AC1.10, AC4.1–AC4.8; AC4.9–AC4.11 last.
- **Automation-first**: PBT, UT, IT, and E2E-API tests automated from the start. E2E-UI tests composed using existing Playwright helpers. SIT cases executed manually after each build.
- **Dual-engine parity**: All canonical scenarios tested on both SQLite and PostgreSQL (sa4e_db_uat), with documented tie tolerance.
- **LLM-independent**: Tests verify embedding proceeds regardless of LLM server health (AC1.5).
- **Fail-closed**: Tests verify that masking failures, model mismatches, and schema drift cause explicit failures (quarantine/block), never silent degradation.
- **Traceability**: Every test case references its source requirement (UC-x, BR-y, AC-z) in the RTM.

### 2.4 Entry Criteria

| Level | Entry Criteria |
|-------|----------------|
| **IT** | Migration 010 applied via controlled CLI on sa4e_db_uat; schema ledger reconciled; B-19 masking wired; B-22 actor resolver complete |
| **E2E-API** | Backend running on sa4e_db_uat with new build; JWT auth operational; API routes `/api/v1/kb/*` accessible |
| **E2E-UI** | Frontend build deployed; Playwright test environment ready |
| **SIT** | UAT environment stable; test data prepared (5 CSV files); smoke test pass on IT level |

### 2.5 Exit Criteria

| Level | Exit Criteria |
|-------|---------------|
| **PBT** | 100% of property-based properties pass across all random seeds; no shrink-wrapped counter-examples |
| **UT** | 100% of unit tests pass; 0 failures; all SLOC ≤ 20 per function |
| **IT** | All integration tests pass on both SQLite and PostgreSQL; schema guard verdicts correct; masking and actor attribution verified |
| **E2E-API** | All API endpoint tests pass; status codes, response schemas, error codes (NG-xxx) match FSD; masking and audit verified via API |
| **E2E-UI** | All Playwright tests pass; no console errors; visual regression within thresholds |
| **SIT** | All manual test cases executed; no Critical/Major defects open; B-19, B-22, C2 verified |
| **Overall** | Go/No-Go Phase 6 verdict: **GO** if all above exit criteria met and RTM shows 100% coverage; otherwise **NO-GO** |

---

## 3. Test Scope

### 3.1 In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Grounded chunking: document split into chunks with 11 metadata fields | MUST HAVE | BRD US-W1-01; FSD UC-01 | Functional + IT + E2E-API |
| 2 | Per-chunk embedding: one 384-dim vector per published chunk | MUST HAVE | BRD US-W1-02; FSD UC-01 | Functional + IT + E2E-API + PBT |
| 3 | Idempotent re-ingest: no duplicate chunks after re-ingest | MUST HAVE | BRD US-W1-02; BR-W1-06; FSD UC-01 A4 | Functional + IT + E2E-API |
| 4 | LLM-independent embedding: vectors generated while LLM server down | MUST HAVE | BRD US-W1-02; BR-W1-05; AC1.5 | Functional + PBT |
| 5 | Pre-embed masking (B-19): PII/credentials masked before embed | MUST HAVE | BRD BR-W1-07; B-19; AC1.7, AC4.3 | Functional + Security + SIT |
| 6 | Actor attribution (B-22): every governed event has entry_id, project, non-null actor | MUST HAVE | BRD BR-W1-12; B-22; AC4.8 | Functional + Security + SIT |
| 7 | Controlled deploy gate (C2): migration 010 through CLI, not boot path | MUST HAVE | BRD BR-W1-15; C2; TDD §4.6 | Functional + IT |
| 8 | Quarantine before index: unverified/suspicious content held, not searchable | MUST HAVE | BRD BR-W1-09; BR-W1-10; FSD UC-02 | Functional + IT + E2E-API |
| 9 | Tenant isolation: fail-closed on BM25, vector, graph paths | MUST HAVE | BRD BR-W1-11; AC4.6 | Functional + IT + E2E-API |
| 10 | Resource controls: rate limit, query-length cap, context budget | MUST HAVE | BRD BR-W1-14; AC4.9 | Functional + Performance |
| 11 | Dual-engine parity: SQLite + PostgreSQL equivalent results | MUST HAVE | BRD BR-W1-16; AC1.9 | IT + PBT |
| 12 | Anti-hack: prompt injection neutralized, output blocked | MUST HAVE | FSD UC-02; BRD US-W1-03; AC4.1–AC4.5 | Functional + Security + SIT |
| 13 | Vector read path non-exposure (H6): no route scores chunk vectors | MUST HAVE | FSD §7.5 H6; BRD AC4.6 | IT + Security |
| 14 | Chunk metadata completeness: all 11 fields present per chunk | MUST HAVE | BRD BR-W1-02; AC1.1 | Functional + IT |
| 15 | Model/dimension guard: mismatch → skip + log, never score | MUST HAVE | BRD BR-W1-04; AC1.3; AC4.7 | Functional + IT + PBT |
| 16 | Legacy 4000-char truncation absent from chunk path | MUST HAVE | BRD BR-W1-03; AC1.2 | Functional + IT |
| 17 | Search-log writes: masked query, project, actor non-null | MUST HAVE | FSD §6.7; B-22 | IT + Security |
| 18 | Audit trail: operation, entry/chunk, project, actor in memory_audit | MUST HAVE | FSD §6.7; B-22; AC4.8 | Security + SIT |
| 19 | Chunk/vector writer: UPSERT by chunk_id, transactional rollback on failure | MUST HAVE | FSD §3.1 step 9; TDD §5.3 | IT |
| 20 | Error codes: KB_* error codes match FSD specification | MUST HAVE | FSD §3.1 Exception flows; TDD §7.1 | Security + SIT |

### 3.2 Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| O1 | AC1.8 web ingest (URL allowlist, crawler, redirect, SSRF) | Explicitly out of Wave 1 per BRD §1.2.2; dedicated Story SA4E-478 |
| O2 | Vector read-path `project_id` predicate (C4/B-20) | Handoff to Wave 2 (`SA4E-461`); H6 keeps vector read path unexposed |
| O3 | LLM answer output validation (AC4.1/AC4.2 implementation) | Wave 4 (`SA4E-462`); Wave 1 supplies the context contract only |
| O4 | Physical DDL for new entities | SA owns DDL in TDD; FSD is logical only, zero DDL statements |
| O5 | Any write to production database `sa4e_db` | UAT-only execution; zero-write on vector/KB data until User approval |
| O6 | Schema rollback | C2 is forward-only; no rollback path specified or tested |
| O7 | A new user-facing UI | Wave 1 is CLI/API; if UI introduced, separate spec and screenshots required |
| O8 | Production KB/vector data write | Version stays `1.56.0`; migrate/test/verify only on `sa4e_db_uat` |

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL/Path | Database | Purpose |
|-------------|----------|----------|---------|
| **UAT** | localhost:48721 (Hono backend) | `sa4e_db_uat` (PostgreSQL 16.13 + pgvector 0.8.2) | Primary test environment; all write operations target this DB |
| **SIT** | localhost:48721 + browser | `sa4e_db_uat` | System Integration Testing — manual exploratory |
| **DEV (local)** | localhost:48721 (backend), vitest config | SQLite (in-memory) | Unit and integration tests; fast feedback |

### 4.2 Database Requirements

| Requirement | Detail |
|-------------|--------|
| Target database | `sa4e_db_uat` — the only writable environment for Wave 1 |
| PostgreSQL version | 16.13 |
| pgvector version | 0.8.2 |
| HNSW index | `idx_kv_embedding_hnsw` (m=16, ef_construction=64) |
| Migration 010 | Applied via `kb:chunk:migrate:apply` CLI with guards |
| Migration 009 | Already present on prod (O-1); present on UAT via startup-ensure |

### 4.3 Test Data Requirements

- 5 CSV test data files in `documents/SA4E-460/test-data/` (see §5)
- Pre-seeded `knowledge_entries` row(s) for testing chunk creation
- Test data covers valid + invalid inputs for chunking, masking, embedding, quarantine, and audit

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|------------|---------------------|
| **ONNX embedding model** | `@huggingface/transformers 4.3.1`, `EMBEDDING_DIMENSIONS=384` | ❌ — real model required for integration tests; mock only for unit tests |
| **PostgreSQL/SQLite** | `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine` tables | ✅ — SQLite in-memory for UT; PostgreSQL for IT/E2E |
| **PiiDetector / CredentialDetector** | Shipped detectors, unchanged from 467 | ✅ — can be stubbed in UT |
| **ContentMasker** | `ContentMasker.applyMasking` (P14) | ✅ — can be stubbed in UT |
| **TrustTierClassifier** | New classifier for trust tier (K15) | ⚠️ — new in Wave 1; tested end-to-end |
| **JWT authentication** | Release-scoped JWT for API routes | ✅ — test JWT available |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| **Test Planning** | 2026-12-19 | 2026-12-19 | 1 day | STP + STC approved; RTM filled |
| **Test Data Prep** | 2026-12-19 | 2026-12-19 | 1 day | 5 CSV files created; mem_ingested into KB |
| **PBT + UT** | 2026-12-19 | 2026-12-20 | 2 days | All unit/property tests pass on sa4e_db_uat |
| **IT (SQLite + PostgreSQL)** | 2026-12-21 | 2026-12-23 | 3 days | Dual-engine parity; masking; actor audit; schema guard |
| **E2E-API** | 2026-12-24 | 2026-12-27 | 4 days | API endpoint tests; error codes; masking via API |
| **E2E-UI (Playwright)** | 2026-12-28 | 2026-12-30 | 3 days | Browser UI tests; visual verification |
| **SIT (Manual)** | 2026-12-30 | 2026-12-31 | 2 days | Manual exploratory; B-19, B-22, C2 verification |
| **Defect Fix & Retest** | 2027-01-02 | 2027-01-04 | 3 days | All Critical/Major defects resolved |
| **Go/No-Go Phase 6** | 2027-01-05 | 2027-01-05 | 1 day | SM verdict; DOCX + Jira attach |

**Milestones:**
- **S1**: STP + STC + RTM approved by SM (2026-12-19)
- **S2**: Test data CSVs mem_ingested, PBT+UT passed (2026-12-20)
- **S3**: IT dual-engine parity passed (2026-12-23)
- **S4**: E2E-API passed, masking and audit verified (2026-12-27)
- **S5**: E2E-UI passed, no critical visual defects (2026-12-30)
- **S6**: SIT completed, B-19/B-22/C2 verified (2026-12-31)
- **S7**: Go/No-Go Phase 6 verdict (2027-01-05)

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|----------------|
| **Test Lead** | QA Agent | Test planning, coordination, STP/STC/RTM generation, go/no-go verdict |
| **QA Engineer** | QA Agent | Test case design (STC), execution, defect reporting, CSV test data prep |
| **BA (UAT support)** | BA Agent | Acceptance criteria clarification; UAT sign-off |
| **Developer** | DEV Agent | Bug fixing, unit test coverage, masking/wiring, B-19/B-22/C2 implementation |
| **DevOps** | DevOps Agent | Environment setup (sa4e_db_uat), CLI gate configuration, DPG/RLN support |
| **Security Agent** | Security Agent | Security test validation, threat model review, exploit test oversight |
| **SM (Scrum Master)** | SM | Gate orchestration; DOCX/XLSX export; Jira status updates; STATUS.json |

**Tools:**
- Test management: Jira (STP/STC/RTM tickets)
- Automation: vitest, fast-check, Playwright
- Test data: 5 CSV files in `documents/SA4E-460/test-data/`
- Bug tracking: Jira (defects linked to test cases)
- Evidence: Screenshots/logs at `documents/SA4E-460/evidence/`
- Memory ingest: `mem_ingest_file` for STP/STC/RTM/TEST-REPORT

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| **R1** | Masking not wired before embed path ⇒ PII/credentials in vector payload | **High** | Medium | B-19 is mandatory entry gate; QA verifies scan of vector, search_log, cache, audit surfaces; F-9 already accepted as Minor deviation with tech reason |
| **R2** | Actor attribution missing from audit/search_log ⇒ AC4.8 fail | **High** | Medium | B-22 is mandatory entry gate; ActorResolver + GovernedAuditWriter must be complete before SIT; F-10 already accepted |
| **R3** | Schema drift (live ≠ ledger) ⇒ health 503, chunk ingest disabled | **High** | Low | C2 guard: health check reconciles live schema against ledger; fail-closed on mismatch |
| **R4** | Dual-engine parity mismatch (SQLite ≠ PostgreSQL) ⇒ AC1.9 fail | **Medium** | Medium | Use canonical corpus, same semantic assertions, documented tie tolerance; publish both transcripts |
| **R5** | LLM server health gate blocks embedding ⇒ AC1.5 fail | **Medium** | Low | AC1.5 explicitly tests embedding while LLM is down; embedding service separated from LLM availability |
| **R6** | Migration 010 applied from boot path ⇒ schema mutation without gate | **High** | Low | C2: boot path read-only; migration CLI with guards (KB_CHUNK_ALLOW_WRITE, KB_CHUNK_BACKUP_VERIFIED, KB_CHUNK_TARGET_DB) |
| **R7** | E2E-UI test flakiness (timing, async) ⇒ unreliable results | **Medium** | High | Use Playwright waits, network idles, and deterministic selectors; maximize helper reuse |
| **R8** | 5 CSV test data files not covering all test cases ⇒ RTM gap | **Medium** | Low | Every STC test case ID appears in at least one CSV; verification step before RTM fill |
| **R9** | SIT manual tests blocked by stale environment ⇒ delayed gate | **Low** | High | Reuse running instance; detect existing build before starting; verify freshness |
| **R10** | AC1.8 out-of-scope confusion ⇒ test cases written for excluded criterion | **Low** | Low | AC1.8 explicitly marked OUT OF WAVE 1 in BRD/FSD/RTM; no test cases generated for it |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|------------|---------|
| **Critical** | System crash, data loss, security breach, data leak | Vector payload contains raw secret; cross-tenant leak via search |
| **Major** | Feature not working, workaround exists, gate blocker | Masking not applied; actor null in audit; schema mismatch blocks ingest |
| **Minor** | UI issue, cosmetic defect, documentation gap | Token counter conservative estimate; slightly slower prefix search |
| **Trivial** | Typo, minor alignment, whitespace | Documentation pointer mismatch |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|------------|----------------|
| **P1** | Must fix immediately; blocks test execution | 4 hours |
| **P2** | Must fix before release; blocks go/no-go | 1 business day |
| **P3** | Should fix if time permits | 3 business days |
| **P4** | Nice to fix, can defer to next release | Next release |

### 8.3 Defect Lifecycle

```
New → Open → In Progress → Fixed → Ready for Retest → Verified → Closed
              ↓
          Reopened → In Progress
```

### 8.4 SLA per Severity

| Severity | SLA for Fix | SLA for Verification |
|----------|-------------|----------------------|
| Critical | 4 hours | 2 hours after fix |
| Major | 1 business day | 1 business day after fix |
| Minor | 3 business days | 1 business day after fix |
| Trivial | Next release | At discretion |

---

## 9. Test Metrics & Reporting

### 9.1 Metrics

| Metric | Formula | Target |
|--------|---------|--------|
| **Test Execution Rate** | Executed / Total × 100% | 100% |
| **Pass Rate** | Passed / Executed × 100% | ≥ 95% |
| **PBT Coverage** | Properties pass / Total properties × 100% | 100% |
| **UT Pass Rate** | Passed unit tests / Total unit tests × 100% | 100% |
| **IT Pass Rate** | Passed integration tests / Total integration tests × 100% | 100% |
| **E2E-API Pass Rate** | Passed E2E API tests / Total E2E API tests × 100% | 100% |
| **E2E-UI Pass Rate** | Passed Playwright tests / Total Playwright tests × 100% | 100% |
| **SIT Pass Rate** | Passed manual SIT cases / Total SIT cases × 100% | 100% |
| **Defect Density** | Defects / Test Cases | ≤ 0.1 |
| **Critical Defect Count** | Count of Critical severity | 0 |
| **Major Defect Count** | Count of Major severity | ≤ 2 (acceptable if gate-related) |
| **RTM Coverage** | Requirement with at least one test case / Total requirements × 100% | 100% |

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during SIT/UAT | Project team, SM |
| Defect Summary | Daily | Dev team, PM, SM |
| Test Completion Report | End of SIT / End of UAT | All stakeholders |
| Go/No-Go Phase 6 Report | 1× (2027-01-05) | SM, Release Owner, Security, QA |

---

## 10. Appendix

### Glossary

| Term | Definition |
|------|------------|
| STP | Software Test Plan |
| STC | Software Test Cases |
| RTM | Requirements Traceability Matrix |
| PBT | Property-Based Test |
| UT | Unit Test |
| IT | Integration Test |
| E2E-API | End-to-End API Test |
| E2E-UI | End-to-End UI Test |
| SIT | System Integration Testing (Manual) |
| B-19 | Pre-embed PII/credential masking gate |
| B-22 | Actor-attributed audit gate |
| C2 | Controlled deploy gate for migration 010 |
| AC | Acceptance Criterion |
| BR | Business Rule |
| UC | User Story / Use Case |
| H6 | Non-exposure of vector read path |

### Assumptions

- The existing embedding, masking, isolation, path-safety and edge-on-ingest primitives remain compatible and may be reused or extended without changing their business contract.
- PostgreSQL 16.13 + pgvector 0.8.2 remain the production-equivalent engine for the UAT parity test.
- The same 384-dimension model remains the index/query contract for this wave; a change triggers the AC4.7 reindex path.
- The project/scope identity is available from the authenticated request context; the body cannot override it.
- No new user-facing UI is expected in Wave 1; if one appears, it requires UI specification and real screenshot evidence.
- The SM will assign test/evidence identifiers from the reserved IDs in BRD §10; this STP does not claim tests have already passed.
- The conservative token estimator `CONSERVATIVE_CHARS_PER_TOKEN = 3.0` is used for `token_count` derivation; actual tokenizer may differ but conservative estimate ensures schema compliance.
- `transactionAsync` of the SQLite adapter is a NO-OP; AC4.8 is verified only on PostgreSQL (prod + UAT).
- The code-index fallback file `.code-intel/modules/memory-chunking.md` is acknowledged as temporary and will be refreshed/removed when B-12 is resolved.
- 3 deviation decisions (F-9/F-10/F-11) have been chap t决定 by SM with technical reasons; they are documented in BRD/FSD/TDD traceability and do not block AC sign-off.
- The cross-session blocker F-12 (verified-findings-store.ts untracked) is outside Wave 1 scope; build must not fail because of it.

---

## 11. Requirements Traceability Matrix (RTM) — Preliminary

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| AC1.1 | BRD §3.1; Jira SA4E-460 | TC-001, TC-002, TC-IT-01 | ✅ |
| AC1.2 | BRD §3.1; Jira SA4E-460 | TC-003, TC-IT-02 | ✅ |
| AC1.3 | BRD §3.1; Jira SA4E-460 | TC-004, TC-PBT-01 | ✅ |
| AC1.4 | BRD §1.3, BR-W1-06/15; Jira SA4E-460 | TC-005, TC-IT-03 | ✅ |
| AC1.5 | BRD §1.3; Jira SA4E-460 | TC-006, TC-PBT-02 | ✅ |
| AC1.6 | BRD §3.1; Jira SA4E-460 | TC-007 | ✅ |
| AC1.7 | BRD §1.3, BR-W1-07; Jira SA4E-460 | TC-008, TC-SIT-01 | ✅ — B-19 gate |
| AC1.8 | BRD §1.2.2; Jira SA4E-460 | **OUT OF WAVE 1 — dedicated Story** | — |
| AC1.9 | BRD §1.4, §7; Jira SA4E-460 | TC-009, TC-IT-04 | ✅ |
| AC1.10 | BRD §3.1; Jira SA4E-460 | TC-010 | ✅ |
| AC4.1 | BRD BR-W1-08; Jira SA4E-463 | TC-011, TC-E2E-API-01 | ✅ — prompt injection |
| AC4.2 | BRD BR-W1-08; Jira SA4E-463 | TC-012, TC-E2E-API-02 | ✅ — output blocking |
| AC4.3 | BRD BR-W1-07; Jira SA4E-463 | TC-013, TC-SIT-02 | ✅ — B-19 gate |
| AC4.4 | BRD BR-W1-09/10; Jira SA4E-463 | TC-014 | ✅ — quarantine |
| AC4.5 | BRD BR-W1-02/06/12; Jira SA4E-463 | TC-015, TC-IT-05 | ✅ — provenance |
| AC4.6 | BRD BR-W1-11; Jira SA4E-463 | TC-016, TC-IT-06 | ✅ — isolation |
| AC4.7 | BRD BR-W1-04/13; Jira SA4E-463 | TC-017, TC-PBT-03 | ✅ — model mismatch |
| AC4.8 | BRD BR-W1-12; Jira SA4E-463 | TC-018, TC-SIT-03 | ✅ — B-22 gate |
| AC4.9 | BRD BR-W1-14; Jira SA4E-463 | TC-019 | ✅ — resource controls |
| AC4.10 | BRD Obj; Jira SA4E-463 | TC-020 | ✅ — threat model |
| AC4.11 | BRD BR-W1-04/05; Jira SA4E-463 | TC-021 | ✅ — security boundaries |
| **C2** | BRD §1.3; Jira SA4E-460 | TC-IT-07, TC-SIT-04 | ✅ — migration gate |
| **B-19** | BRD BR-W1-07; Jira SA4E-460 | TC-008, TC-SIT-02, TC-Masking-01 | ✅ — pre-embed masking |
| **B-22** | BRD BR-W1-12; Jira SA4E-460 | TC-018, TC-SIT-03, TC-Actor-01 | ✅ — actor attribution |
| **Overall** | — | **Total: 34 test cases** | **100%** |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 21 | 20 | 95% |
| Business Rules | 16 | 16 | 100% |
| Acceptance Criteria | 21 | 20 (AC1.8 out) | 95% |
| Entry Conditions (C2, B-19, B-22) | 3 | 3 | 100% |
| **Overall** | **61** | **61** | **100%** |

---

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 14 file, 62 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: chunking/__tests__/KbChunkingService.test.ts; page-markers.test.ts; GovernedChunkIngest.test.ts; GovernedChunkIngest.idempotent.test.ts; GovernedChunkIngest.idempotent-pg.test.ts (PG); BR16-write-path-stamp-pg.test.ts (PG); masking/__tests__/ContentMasker.overlap.test.ts; llm-initializer.ac15.test.ts; embedding-availability.ac15.test.ts.

