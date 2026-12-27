# Software Test Plan (STP)

## SDLC-Agents-4-Enterprise — SA4E-473: Multimodal KB Ingest — OCR/VLM descriptions for .drawio / PNG / scanned PDF + provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-473 |
| Title | [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-473.docx |
| Related FSD | FSD-v1.1-SA4E-473.docx |
| Related TDD | TBD (to be created in Phase 3) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | QA Agent – QA Engineer | Create document |
| Peer Reviewer | SM / BA – Scrum Master / Business Analyst | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from BRD, FSD |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the test plan in this STP |
| | ☐ I agree and confirm the test plan in this STP |

---

## 1. Introduction

### 1.1 Purpose

This Test Plan defines the testing strategy, scope, resources, schedule, and deliverables for **SA4E-473: Multimodal KB Ingest**, which extends the code-intel Knowledge Base (KB) beyond markdown/text so that knowledge locked in non-text artefacts — draw.io diagrams (`.drawio`), images (`.png`), scanned PDFs, and Office documents (`.docx`, `.pptx`, `.xlsx`) — becomes ingestible, embeddable, searchable, and citable.

This is the **Multimodal RAG** story of Epic `SA4E-459` (item 7 of the epic's 7-RAG-type assessment: currently 🔴 not present in the KB, while the code side is at Hybrid + Graph + Agentic level).

### 1.2 Test Objectives

- Verify all functional requirements from FSD use cases (UC-001 through UC-005) are implemented correctly
- Validate all business rules (BR-G1 through BR-G10) are enforced
- Ensure non-functional requirements (security, performance, resource limits) are met
- Verify integration with Wave 1 pipeline components (SA4E-460 chunk+embed, SA4E-463 quarantine+masking+audit)
- Confirm all 9 acceptance criteria (AC-G.1 through AC-G.9) are satisfied with real-run evidence
- Validate error handling for all documented error scenarios with explicit error messages (no silent failures)
- Verify provenance metadata is complete and accurate for all multimodal entries
- Confirm idempotent re-ingestion behavior via content_hash

### 1.3 References

| Document | Location |
|----------|----------|
| BRD | BRD-v1.0-SA4E-473.docx |
| FSD | FSD-v1.1-SA4E-473.docx |
| TDD | TBD (Phase 3) |
| Wave 1 Dossier | documents/SA4E-460/ |
| Epic BRD | documents/SA4E-459/BRD.md |
| Implementation Plan | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md §2.2 |

---

## 2. Test Strategy

### 2.1 Test Levels

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs, invariants) | Automated | fast-check |
| UT | Unit/edge case tests for individual functions | Automated | vitest |
| IT | API integration (Hono app in-process) | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser |

### 2.2 Test Types

| Type | Description | Applicable |
|------|-------------|------------|
| Functional Testing | Verify features work per FSD use cases | Yes |
| Regression Testing | Ensure existing features are not broken | Yes |
| Performance Testing | Verify response times and resource limits | Yes |
| Security Testing | Verify quarantine, masking, argv sanitization | Yes |
| Usability Testing | Verify CLI/MCP tool usability | No (backend only) |
| Compatibility Testing | Verify file format support matrix | Yes |

### 2.3 Test Approach

**Risk-based prioritization** with emphasis on automation:

1. **PBT (Property-Based Testing)**: Test invariants like idempotency, hash consistency, provenance completeness across random inputs
2. **UT (Unit Testing)**: Pure functions (FormatClassifier, DrawIOParser XML parsing, OcrVlmService decision logic, provenance construction)
3. **IT (Integration Testing)**: In-process Hono app testing of `mem_ingest_file` tool with Wave 1 pipeline mocked/stubbed
4. **E2E-API (End-to-End API)**: Real server testing of MCP tool invocations with real Wave 1 services
5. **E2E-UI (End-to-End UI)**: Not applicable — this is a backend/tool-driven feature with no user-facing UI
6. **SIT (System Integration Testing)**: Manual exploratory testing only for edge cases that cannot be automated (e.g., complex drawio diagrams with embedded images, mixed-content PDFs, VLM quality assessment)

**Automation Target**: ≥ 90% of test cases automated (PBT + UT + IT + E2E-API). SIT reserved for visual/qualitative assessment only.

### 2.4 Test Levels Summary Table

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 12 | 12 | 0 |
| UT | 28 | 28 | 0 |
| IT | 18 | 18 | 0 |
| E2E-API | 15 | 15 | 0 |
| E2E-UI | 0 | 0 | 0 |
| SIT | 8 | 0 | 8 |
| **Total** | **81** | **73 (90%)** | **8 (10%)** |

### 2.5 Entry Criteria

| Level | Entry Criteria |
|-------|---------------|
| UT | Code compiles; test framework configured |
| IT | UT pass; Wave 1 pipeline interfaces available (mocks ready) |
| E2E-API | IT pass; test server starts; LiteParse service available; test fixtures in place |
| SIT | E2E-API pass; test environment deployed; real test files available |

### 2.6 Exit Criteria

| Level | Exit Criteria |
|-------|--------------|
| UT | 100% executed, 0 failures, ≥ 80% code coverage on new modules |
| IT | 100% executed, 0 failures |
| E2E-API | 100% executed, 0 Critical/Major defects, all AC-G.1–AC-G.9 validated |
| SIT | 100% executed, 0 Critical defects, ≤ 2 Minor defects, evidence captured |

---

## 3. Test Scope

### 3.1 Features In Scope

| # | Feature / Story | Priority | FSD Reference | Test Type |
|---|----------------|----------|---------------|-----------|
| 1 | Binary File Ingestion via ConvertToolResolver (PDF, PNG, DOCX, PPTX, XLSX) | High | UC-001, BR-G1, BR-G3, BR-G4, BR-G5, BR-G6, BR-G7, BR-G8, BR-G9 | Functional, Integration, E2E-API |
| 2 | Draw.io Diagram Ingestion (XML → Text) | High | UC-002, BR-G2, BR-G4, BR-G5 | Functional, Integration, E2E-API |
| 3 | Scanned PDF / Image OCR with VLM Fallback | High | UC-003, BR-G3, BR-G4, BR-G7, BR-G10 | Functional, Integration, E2E-API |
| 4 | Provenance Recording & Idempotency | High | UC-004, BR-G4, BR-G9 | Functional, Integration, E2E-API, PBT |
| 5 | Security Guardrails (Quarantine, Size Limits, Structured Argv) | High | UC-005, BR-G5, BR-G6, BR-G7 | Functional, Security, Integration, E2E-API |
| 5 | Error Handling & Explicit Errors | High | All UC EF/AF, AC-G.7 | Functional, Integration, E2E-API |
| 6 | Configuration Parameters Validation | Medium | FSD §3.5.4 | Functional, Boundary |

### 3.2 Features Out of Scope

| # | Feature | Reason |
|---|---------|--------|
| 1 | Image embedding / CLIP / ColPali | Text-first strategy (BRD D1, BR-G10); documented limitation |
| 2 | URL / web ingest | Owned by SA4E-478 (AC1.8 deferral) |
| 3 | Complex-layout PDFs requiring specialized layout models | Explicit Jira exclusion (BRD X3) |
| 4 | New user-facing UI | Backend/tool-driven feature |
| 5 | Rewrite of Wave 0'/Wave 1 primitives | Reuse only (EmbeddingService, KbVectorStore, etc.) |
| 6 | Production `sa4e_db` writes | Release constraint — version stays 1.56.0; UAT-only writes |

### 3.3 Test Coverage Diagram

![Test Coverage](diagrams/test-coverage.png)

*[Edit in draw.io](diagrams/test-coverage.drawio)*

---

## 4. Test Environment

### 4.1 Environment Requirements

| Environment | URL | Database | Purpose |
|-------------|-----|----------|---------|
| Local Dev | `http://localhost:3000` | SQLite (test) / Postgres (UAT) | Unit, Integration, E2E-API |
| SIT | `http://sit.sa4e.local` | Postgres `sa4e_db_uat` | System Integration Testing |
| UAT | `http://uat.sa4e.local` | Postgres `sa4e_db_uat` | User Acceptance Testing |

### 4.2 Browser / Device Requirements

| Browser | Version | OS | Required |
|---------|---------|-----|----------|
| N/A | N/A | N/A | No (backend only) |

### 4.3 Test Data Requirements

| Data Type | Description | Source | Preparation |
|-----------|-------------|--------|-------------|
| Real `.drawio` files | Repo diagrams under `documents/**/diagrams/*.drawio` | Repository | Copy to test fixtures |
| Real scanned PDF | Multi-page scanned PDF with text content | QA provides | Place in `test/fixtures/multimodal/` |
| Real PNG images | Screenshots, diagrams as PNG | Repository | Place in test fixtures |
| Office documents | `.docx`, `.pptx`, `.xlsx` with varied content | QA creates | Place in test fixtures |
| Malicious test files | Files with prompt injection attempts, oversized, corrupted | QA creates | Place in test fixtures |
| Pre-seeded KB entries | Existing entries for idempotency testing | Test setup script | Run before test suite |

### 4.4 External Dependencies

| System | Dependency | Mock/Stub Available |
|--------|-----------|---------------------|
| LiteParse FastAPI | OCR service at `http://localhost:8001/ocr` | Yes — test double available |
| VLM Provider | Vision-Language Model via `find_tools("vlm")` | Yes — mock VLM tool |
| Draw.io CLI | `find_tools("drawio export")` | Yes — test double |
| ConvertToolResolver | Dynamic tool discovery for converters | Yes — test doubles |
| Wave 1 Quarantine | `QuarantineService`, `TrustTierClassifier` | Yes — use real implementation |
| Wave 1 Masking | `GovernedMasker`, detectors | Yes — use real implementation |
| Wave 1 Chunk+Embed | `ingest-file-pipeline`, embedding service | Yes — use real implementation |

---

## 5. Test Schedule

| Phase | Start Date | End Date | Duration | Milestone |
|-------|-----------|----------|----------|-----------|
| Test Planning | 2026-12-22 | 2026-12-22 | 1 day | STP + STC approved |
| Test Data Preparation | 2026-12-23 | 2026-12-23 | 1 day | Test fixtures ready |
| UT Execution | 2026-12-24 | 2026-12-24 | 1 day | UT sign-off |
| IT Execution | 2026-12-25 | 2026-12-25 | 1 day | IT sign-off |
| E2E-API Execution | 2026-12-26 | 2026-12-26 | 1 day | E2E-API sign-off |
| SIT Execution | 2026-12-27 | 2026-12-27 | 1 day | SIT sign-off |
| Defect Fix & Retest | 2026-12-28 | 2026-12-29 | 2 days | All Critical/Major fixed |
| Test Report | 2026-12-30 | 2026-12-30 | 1 day | TEST-REPORT completed |

---

## 6. Resources & Responsibilities

| Role | Name | Responsibility |
|------|------|---------------|
| Test Lead | QA Agent | Test planning, coordination, reporting |
| QA Engineer | QA Agent | Test case design, execution, defect reporting |
| BA | BA Agent | UAT support, acceptance criteria clarification |
| Developer | DEV Agent | Bug fixing, unit test coverage |
| DevOps | DevOps Agent | Environment setup, deployment |
| Security Reviewer | Security Agent | Security gate verification (AC-G.5, AC-G.6) |

---

## 7. Risk & Mitigation

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| 1 | Test fixtures (real scanned PDF, complex drawio) not available | High | Medium | QA/SM to provide; document as assumption in STP |
| 2 | LiteParse service unavailable in test env | Medium | Low | Mock service with realistic responses |
| 3 | VLM provider not configured in test env | Medium | Medium | Mock VLM tool; test fallback logic independently |
| 4 | Wave 1 pipeline changes break integration | High | Low | Wave 1 functionally complete (SM-verified); pin interfaces |
| 5 | Environment instability (DB, network) | Medium | Medium | Dedicated test DB; health checks before test runs |
| 6 | OCR/VLM quality insufficient for assertions | Medium | Medium | Test structure/presence not quality; provenance records method |
| 7 | Scope creep from peer stories (SA4E-472, 474) | Medium | Low | Strict scope boundary; SM enforces D44 |

---

## 8. Defect Management

### 8.1 Severity Levels

| Severity | Definition | Example |
|----------|-----------|---------|
| Critical | System crash, data loss, security breach, KB corruption | Quarantine bypass, masking fail-closed not triggered |
| Major | Feature not working, workaround exists | OCR fallback not triggered, provenance missing fields |
| Minor | UI issue, cosmetic defect, non-blocking | Warning log format, performance slightly above threshold |
| Trivial | Typo, minor alignment, documentation | Error message wording, config default typo |

### 8.2 Priority Levels

| Priority | Definition | SLA (Fix Time) |
|----------|-----------|----------------|
| P1 | Must fix immediately | 4 hours |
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

### 9.2 Reporting Schedule

| Report | Frequency | Audience |
|--------|-----------|----------|
| Daily Test Status | Daily during execution | Project team |
| Defect Summary | Daily | Dev team + PM |
| Test Completion Report | End of each level | All stakeholders |
| Final TEST-REPORT | End of SIT | All stakeholders |

---

## 10. Appendix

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
| E2E-API | End-to-End API Testing |
| E2E-UI | End-to-End UI Testing |
| RRF | Reciprocal Rank Fusion |
| OCR | Optical Character Recognition |
| VLM | Vision-Language Model |

### Assumptions

- Wave 1 (SA4E-460 + SA4E-463) remains functionally complete and interfaces stable
- LiteParse FastAPI service is available or mockable in test environment
- VLM provider is configurable for fallback testing
- Real test fixtures exist in repository (drawio files) or will be provided by QA
- No new UI is required — testing is via MCP tool `mem_ingest_file`
- Version remains 1.56.0; no production DB writes during testing

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 8 file, 74 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: ingest/__tests__/multimodal-ingest.it.test.ts; multimodal-real-ocr.it.test.ts; drawio-describer.unit.test.ts; ocr-vlm-extractor.unit.test.ts; multimodal-e2e-fake-llm.test.ts; multimodal-guardrails.it.test.ts; multimodal-web.parity.test.ts (PG); admin.config-kbrag-b3.test.ts.

