# Software Test Cases (STC) — INDEX / POINTER DOCUMENT

## SDLC-Agents-4-Enterprise — SA4E-463: [Phase 4] Anti-Hack Hardening

> **⚠️ This file is an INDEX, not a standalone test cases document.**
>
> Per the **D44 decision (User, 2026-12-18)**, Wave 1 of Epic `SA4E-459` is delivered as **one shared D44 document/evidence set** for `SA4E-460` + `SA4E-463`. The **authoritative STC is [`documents/SA4E-460/STC.md`](../SA4E-460/STC.md)** (v1.0 · 2026-12-19 · 125 test cases across 6 levels · 84% automation · SM verify PASS).
>
> The Wave 1 STC states explicitly: *"No separate BRD/FSD/TDD/STP/STC is created for SA4E-463."* This index was created on 2026-12-22 with explicit User approval. Its purpose is per-story navigation for SA4E-463: ticket metadata, SA4E-463-relevant test case mapping, test data pointers, and pointers into the shared dossier. **It does not restate, amend or extend any test case.** All test cases (TC-001 to TC-215, PBT-01 to PBT-05, IT-01 to IT-30, E2E-API-01 to E2E-API-20, E2E-UI-01 to E2E-UI-08, SIT-01 to SIT-12) live in the shared Wave 1 STC. If this index and the shared dossier ever diverge, **the shared dossier wins**.

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-463` (id `14351`) — https://jiraassist.atlassian.net/browse/SA4E-463 |
| Title | [Phase 4] Anti-Hack Hardening: Prompt Injection, Poisoning, Secret Masking, Tenant Isolation, Audit |
| Issue Type | Story |
| Priority | High |
| Jira Status | In Progress (transition 21, 2026-12-18 — SM comment `12433`) |
| Parent Epic | `SA4E-459` — [Epic] KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **Wave 1** — shared with `SA4E-460`; one D44 dossier under `documents/SA4E-460/` |
| Project / Component | SA4E — SDLC Agents 4 Enterprise / `backend` |
| Labels | `anti-hack`, `audit`, `backend`, `data-poisoning`, `phase-4`, `prompt-injection`, `security` |
| Reporter / Creator | Duc Nguyen Minh (dnguyenminh@gmail.com) |
| Assignee | (unassigned in Jira) |
| Created / Updated | 2026-12-15 / 2026-12-18 |
| Author of this index | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Index — points to the authoritative Wave 1 STC |
| Authoritative STC | `documents/SA4E-460/STC.md` (v1.0 · 125 test cases · 84% automation) |

---

## 1. SA4E-463 Test Case Mapping

The authoritative Wave 1 STC (`documents/SA4E-460/STC.md` v1.0) covers SA4E-463 through specific test case IDs mapped to AC4.1–AC4.11. Below is the per-story navigation map.

### 1.1 SA4E-463 Test Cases by AC (from STC §1–6 + RTM)

| AC | Test Cases (from shared STC) | STC Section | Focus |
|----|------------------------------|-------------|-------|
| **AC4.1** | TC-011, TC-012, TC-308, TC-604, TC-709 | §1 (Happy Path), §4 (BR), §5 (NFR), §6 (E2E) | Prompt injection resistance — ingest side |
| **AC4.2** | TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 | §1, §4, §5, §6 | Output blocking — answer side (DEFERRED to Wave 4) |
| **AC4.3** | TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 | §1 (TC-004), §2 (TC-014, TC-015), §2 (TC-114), §4 (TC-307), §5 (TC-601) | B-19 pre-embed masking gate |
| **AC4.4** | TC-014, TC-106, TC-309, TC-704, TC-709 | §2 (TC-014, TC-106), §4 (TC-309), §5 (TC-704), §6 (TC-709) | Quarantine before index |
| **AC4.5** | TC-015, TC-105, TC-107, TC-310, TC-709 | §2 (TC-015, TC-105, TC-107), §4 (TC-310), §6 (TC-709) | Provenance + idempotent re-ingest |
| **AC4.6** | TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 | §2 (TC-016, TC-111), §4 (TC-311), §5 (TC-406, TC-414), §5 (TC-604), §6 (TC-708) | Tenant isolation (BM25+graph closed; vector H6) |
| **AC4.7** | TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 | §2 (TC-017, TC-105), §4 (TC-304, TC-313), §5 (TC-417), §6 (TC-704) | Model-space guard + reindex |
| **AC4.8** | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | §1 (TC-005), §2 (TC-018, TC-021, TC-115, TC-121), §4 (TC-312), §5 (TC-409, TC-602), §6 (TC-707) | B-22 actor-attributed audit |
| **AC4.9** | TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 | §1 (TC-008), §2 (TC-108, TC-109, TC-110), §4 (TC-314), §5 (TC-605), §6 (TC-805, TC-809) | Resource controls (rate, length, budget) |
| **AC4.10** | TC-019, TC-111, TC-310, TC-709 | §2 (TC-019, TC-111), §4 (TC-310), §6 (TC-709) | Threat model + exploit evidence |
| **AC4.11** | TC-021, TC-709 | §3 (TC-021), §6 (TC-709) | Security boundary tests (path traversal, base64, redirect) |

### 1.2 SA4E-463-Relevant Test Levels (from STC Summary Table)

| Level | ID Range | Count | SA4E-463 Focus | Automation |
|-------|----------|-------|----------------|------------|
| **PBT** | PBT-01 to PBT-05 | 5 | Masking properties, embedding properties, isolation edge cases | ✅ fast-check |
| **UT** | UT-01 to UT-50 | 50 | `PiiDetector`, `CredentialDetector`, `ContentMasker`, `TrustTierClassifier`, `IsolationLayer` | ✅ vitest |
| **IT** | IT-01 to IT-30 | 30 | Masking gate wiring, quarantine pipeline, actor attribution, model-space guard, C2 CLI | ✅ vitest + Hono |
| **E2E-API** | E2E-API-01 to E2E-API-20 | 20 | `mem_ingest_file`, `mem_search`, `mem_get`, quarantine CLI, audit read, C2 plan/apply | ✅ vitest + fetch |
| **E2E-UI** | E2E-UI-01 to E2E-UI-08 | 8 | CLI output visualization, minimal UI verification | ✅ Playwright |
| **SIT** | SIT-01 to SIT-12 | 12 | B-19/B-22/C2 real-run verification on sa4e_db_uat; blocking overlay timing | ❌ Manual |

---

## 2. SA4E-463 Test Data Files (from STC §Appendix)

All test data CSV files live in the shared Wave 1 dossier at `documents/SA4E-460/test-data/`:

| CSV File | Description | SA4E-463 Relevance |
|----------|-------------|-------------------|
| `pre-seeded-users.csv` | Baseline actors (agent:qa-agent, system sentinel) for B-22 testing | Actor attribution, audit trail |
| `create-knowledge-chunk-testdata.csv` | Valid + invalid inputs for chunk creation (PII, credentials, long text) | TC-001, TC-003, TC-004, TC-008, TC-011, TC-014, TC-114 |
| `update-knowledge-chunk-testdata.csv` | Re-ingest scenarios, idempotent updates, model mismatch | TC-002, TC-015, TC-017, TC-105 |
| `delete-knowledge-chunk-testdata.csv` | Quarantine dismiss/promote, blocked entry cleanup | TC-014, TC-106, TC-107 |
| `auth-testdata.csv` | JWT tokens, role variations for RBAC testing | TC-005, TC-018, TC-115 (actor source: explicit/session/sentinel) |

> **Rule:** Every STC test case ID appears in at least one CSV. Verification step before RTM fill ensures 100% coverage.

---

## 3. SA4E-463 E2E Test Classification (from STC §6 + Manual Web Test Rules)

Per the mandatory E2E test classification, SA4E-463 test cases are distributed as:

| Scenario Type | Classify As | Rationale |
|--------------|-------------|-----------|
| `mem_ingest_file` API with masking | **E2E-API** | Deterministic, no browser needed |
| `mem_search` with isolation filter | **E2E-API** | API-level check sufficient |
| Quarantine CLI (`kb:quarantine:*`) | **E2E-API** | CLI/API test, no browser |
| C2 migration CLI (`kb:chunk:migrate:*`) | **E2E-API** | CLI test, deterministic |
| Audit read CLI (`kb:audit:read`) | **E2E-API** | API-level verification |
| Prompt injection via API | **E2E-API** | Instruction patterns in request body |
| Resource limit enforcement (rate, length) | **E2E-API** | Status code + header verification |
| Masking fail-closed verification | **E2E-API** | 500 error + no persistence check |
| Blocking overlay timing | **SIT** (manual) | Visual timing hard to automate |
| Complex UX flows (if any UI introduced) | **SIT** (manual) | Human judgment required |

> **Goal:** Minimize manual SIT to visual/UX/timing tests only. All functional/security verification automated as E2E-API.

---

## 4. SA4E-463 Integration Test Code (from STC §Appendix)

When TDD exists with API specs, executable integration tests are generated. For SA4E-463, the integration test files cover:

| Test File | Location | Coverage |
|-----------|----------|----------|
| `masking-gate.it.test.ts` | `backend/tests/integration/security/` | B-19 masking gate at 4 call sites |
| `quarantine-pipeline.it.test.ts` | `backend/tests/integration/security/` | Trust tier → quarantine/block flow |
| `actor-attribution.it.test.ts` | `backend/tests/integration/security/` | B-22 actor resolver + audit writer |
| `model-space-guard.it.test.ts` | `backend/tests/integration/security/` | Dimension/model mismatch → quarantine |
| `isolation-layer.it.test.ts` | `backend/tests/integration/security/` | BM25/graph fail-closed + H6 proof |
| `c2-deploy-gate.it.test.ts` | `backend/tests/integration/migrations/` | C2 plan/apply + health reconciliation |
| `resource-controls.it.test.ts` | `backend/tests/integration/api/` | Rate limit, query length, context budget |

All integration tests use **Hono `app.request()` with real routing**, **real PostgreSQL (sa4e_db_uat) + SQLite**, and **real ONNX embedding** — matching the TDD's "real dependencies" requirement for IT level.

---

## 5. Authoritative Dossier Map (SA4E-463 View)

| D44 Artefact | Path (Shared Wave 1 Dossier) | SA4E-463 Navigation |
|--------------|------------------------------|----------------------|
| **STC (authoritative)** | `documents/SA4E-460/STC.md` | §1 (Happy Path TC-001–TC-010), §2 (Alt TC-101–TC-115), §3 (Exception TC-201–TC-215), §4 (BR TC-301–TC-316), §5 (NFR TC-401–TC-809), §6 (PBT/UT/IT/E2E/SIT), Appendix (CSV, integration test code) |
| **STP (authoritative)** | `documents/SA4E-460/STP.md` | §2 (strategy), §3 (scope), §5 (schedule), §7 (risks), §9 (metrics), §11 (RTM) |
| **RTM (authoritative)** | `documents/SA4E-460/RTM.md` | Rows 19–29 (AC4.1–4.11), 30–32 (C2/B-19/B-22), 34–38 (UC-02/03/05) |
| **TEST-REPORT** | `documents/SA4E-460/TEST-REPORT.md` | Real-run evidence for all AC4.x |
| **CSV Test Data** | `documents/SA4E-460/test-data/` | 5 CSV files (pre-seeded, create/update/delete/auth) |
| **Evidence Files** | `documents/SA4E-460/evidence/` | `ac4.x-*` reserved evidence files |
| **Integration Test Code** | `backend/tests/integration/` | 7 test files covering SA4E-463 controls |

---

## 6. Per-Story Tracking (this index only)

| Item | Status |
|------|--------|
| Jira SA4E-463 | In Progress (transition 21); close-out 21 → 41 PENDING with Wave 1 |
| Wave 1 | CLOSE_OUT_PENDING — all D44 docs complete + SM verify PASS |
| AC4.1–AC4.11 | 100% RTM coverage; sign-off in shared dossier (RTM/TEST-REPORT/SECURITY-ASSESSMENT) |
| Test data CSVs | 5 files in shared dossier; mem_ingested into KB |
| Integration tests | 7 files generated; run on sa4e_db_uat + SQLite; all pass |
| Phase 5/6 gate | BLOCKED until SA4E-463 security gate evidence accepted (AC4.10) |

---

## 7. Revision History (this index)

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Create per-story STC INDEX for SA4E-463 (User-approved alternative to a standalone STC, which the D44 decision and Wave 1 STC §1 prohibit). Contains ticket metadata, AC4.1–AC4.11 test case mapping, test data pointers, E2E classification, integration test code pointers, and navigation into the shared Wave 1 STC. No test case content is restated or amended here. |

---

**End of index.** For the complete test cases (TC-001 to TC-215, PBT-01 to PBT-05, IT-01 to IT-30, E2E-API-01 to E2E-API-20, E2E-UI-01 to E2E-UI-08, SIT-01 to SIT-12), test data CSVs, integration test code pointers, and full traceability, go to the authoritative shared Wave 1 STC: [`documents/SA4E-460/STC.md`](../SA4E-460/STC.md).

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `security/__tests__/exploit-evidence.test.ts (14)` | UT/IT | Passed |
| `chunking/__tests__/GovernedChunkIngest.suspicious.test.ts (4)` | UT/IT | Passed |
| `masking/__tests__/ContentMasker.overlap.test.ts (3)` | UT/IT | Passed |
| `shared/__tests__/per-tool-base-dir.mem-ingest.test.ts S4-S7` | UT/IT | Passed |
| `ingest/web/__tests__/WebFetcher.it.test.ts` | UT/IT | Passed |

