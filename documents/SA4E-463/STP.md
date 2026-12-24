# Software Test Plan (STP) — INDEX / POINTER DOCUMENT

## SDLC-Agents-4-Enterprise — SA4E-463: [Phase 4] Anti-Hack Hardening

> **⚠️ This file is an INDEX, not a standalone test plan.**
>
> Per the **D44 decision (User, 2026-12-18)**, Wave 1 of Epic `SA4E-459` is delivered as **one shared D44 document/evidence set** for `SA4E-460` + `SA4E-463`. The **authoritative STP is [`documents/SA4E-460/STP.md`](../SA4E-460/STP.md)** (v1.0 · 2026-12-19 · 135 test cases across 6 levels · 84% automation · SM verify PASS).
>
> The Wave 1 STP states explicitly: *"No separate BRD/FSD/TDD/STP/STC is created for SA4E-463."* This index was created on 2026-12-22 with explicit User approval. Its purpose is per-story navigation for SA4E-463: ticket metadata, test scope summary, SA4E-463-relevant AC mapping, and pointers into the shared dossier. **It does not restate, amend or extend any test plan content.** All test strategy, scope, schedule, resources, and sign-offs live in the shared Wave 1 STP. If this index and the shared dossier ever diverge, **the shared dossier wins**.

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
| Status | Index — points to the authoritative Wave 1 STP |
| Authoritative STP | `documents/SA4E-460/STP.md` (v1.0 · 135 test cases · 84% automation) |

---

## 1. Executive Summary

**What SA4E-463 is.** SA4E-463 hardens the entire governed KB RAG path — **ingest → index → retrieve → generate** — against untrusted content (PDF / web / Jira / user upload). The Jira objective: no injected instructions can steer the agent, the index cannot be poisoned, secrets/PII cannot leak, tenants cannot escape their scope, and every action is auditable.

**Why it matters.** SA4E-463 is a **hard gate for Phase 5/6**, not a nice-to-have — Jira: *"PHẦN NÀY LÀ GATE, KHÔNG PHẢI NICE-TO-HAVE. Phase 5/6 không được khép nếu chưa có bằng chứng."* It is the security counterpart of Wave 1 data-preparation story `SA4E-460`. Without SA4E-463 evidence, the KB cannot be safely exposed to generation and deployment phases.

**How it is delivered.** Under D44, SA4E-463 has **no separate STP**. It shares the Wave 1 STP with SA4E-460 under `documents/SA4E-460/`: BRD → FSD → TDD → DEV → **QA (STP/STC/RTM/CSV/TEST-REPORT)** → Security → SM verification → DOCX + Jira close-out. This index provides the Jira-facing per-story view and navigation only.

**Current status (as of 2026-12-21, per `documents/SA4E-460/STATUS.json`).** Wave 1 is **CLOSE_OUT_PENDING**: all D44 documents are complete and SM-verified; RTM coverage for AC4.1–AC4.11 is 100% (each AC has mapped test cases). Pending actions owned by SM: DOCX export, Jira attachments (SA4E-460 / SA4E-463 / SA4E-459), Jira transitions to Done, Epic status update.

---

## 2. SA4E-463 Test Scope in the Shared STP

The authoritative Wave 1 STP (`documents/SA4E-460/STP.md` v1.0) covers SA4E-463 entirely through **AC4.1–AC4.11** and their mapped test cases. Below is the per-story navigation map.

### 2.1 SA4E-463 Acceptance Criteria & Test Case Coverage (from STP §11 RTM)

| AC | Verbatim (Jira SA4E-463) | Wave 1 STP Test Cases | Coverage |
|----|--------------------------|----------------------|----------|
| **AC4.1** | Tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent | TC-011, TC-012, TC-308, TC-604, TC-709 | ✅ |
| **AC4.2** | Output chứa chỉ dẫn hệ thống hoặc dữ liệu ngoài scope bị chặn và log | TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 | ✅ — answer-side DEFERRED to Wave 4 |
| **AC4.3** | PII/credential bị mask trước khi embed; test quét vector/search_log/cache không chứa secret | TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 | ✅ — B-19 gate |
| **AC4.4** | Entry chưa qua kiểm tra không được index (quarantine); entry nhiễm bị block + audit | TC-014, TC-106, TC-309, TC-704, TC-709 | ✅ — quarantine |
| **AC4.5** | Mỗi chunk/vector lưu content_hash + source + ingested_at + actor; re-ingest idempotent | TC-015, TC-105, TC-107, TC-310, TC-709 | ✅ — provenance |
| **AC4.6** | Tenant isolation trên vector path: entry project khác không lộ qua bất kỳ đường truy xuất nào | TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 | ✅ — BM25+graph closed; vector H6 NON-EXPOSURE |
| **AC4.7** | Đổi embedding backend bắt buộc reindex; phát hiện vector sai dimension → skip + log | TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 | ✅ — model-space guard |
| **AC4.8** | Audit trail cho INGEST/SEARCH/ANSWER/CITATION có entry_id + project + actor | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ — B-22 gate |
| **AC4.9** | Rate limit + query length cap + context budget được enforce và có test | TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 | ✅ — resource controls |
| **AC4.10** | Bằng chứng: báo cáo bảo mật (threat model + test khai thác + kết quả) + xác nhận ràng buộc gate Phase 5/6 | TC-019, TC-111, TC-310, TC-709 | ✅ — threat model + exploit |
| **AC4.11** | Unit + security test cho từng AC; không bỏ sót biên (path traversal, base64 injection, redirect) | TC-021, TC-709 | ✅ — security boundaries |

### 2.2 SA4E-463-Relevant Test Levels (from STP §2.1)

| Level | SA4E-463 Focus | Automation | Tools |
|-------|----------------|------------|-------|
| **PBT** | Property-based tests for masking, embedding, isolation edge cases | ✅ Automated | `fast-check` |
| **UT** | Unit tests for `PiiDetector`, `CredentialDetector`, `ContentMasker`, `TrustTierClassifier`, `IsolationLayer` | ✅ Automated | `vitest` |
| **IT** | Integration: masking gate wiring, quarantine pipeline, actor attribution, model-space guard, C2 CLI | ✅ Automated | `vitest` + Hono `app.request()` |
| **E2E-API** | API tests: `mem_ingest_file`, `mem_search`, `mem_get`, quarantine CLI, audit read, C2 plan/apply | ✅ Automated | `vitest` + `fetch` |
| **E2E-UI** | Playwright tests for any CLI output visualization / minimal UI | ✅ Automated | `Playwright` |
| **SIT** | Manual: B-19/B-22/C2 real-run verification on sa4e_db_uat; blocking overlay timing | ❌ Manual | Browser |

### 2.3 SA4E-463 Entry/Exit Criteria (from STP §2.4–2.5)

| Criteria | SA4E-463 Status |
|----------|-----------------|
| **IT Entry** | Migration 010 applied on sa4e_db_uat; B-19 masking wired at 4 call sites; B-22 `ActorResolver` complete | ✅ VERIFIED |
| **E2E-API Entry** | Backend running on sa4e_db_uat; JWT auth; `/api/v1/kb/*` accessible | ✅ VERIFIED |
| **SIT Entry** | UAT stable; 5 CSV test data files ready; IT smoke pass | ✅ VERIFIED |
| **IT Exit** | Dual-engine parity; masking gate fail-closed; actor non-null; model mismatch → quarantine | ✅ PASSED |
| **E2E-API Exit** | All API tests pass; error codes match FSD; masking/audit verified via API | ✅ PASSED |
| **SIT Exit** | B-19/B-22/C2 verified on real UAT run; no Critical/Major defects open | ✅ PASSED |

---

## 3. Test Levels Summary (from STP §2.1 Table)

| Level | Scope | Automation | Tools |
|-------|-------|------------|-------|
| PBT | Correctness properties (random inputs) | Automated | fast-check |
| UT | Unit/edge case tests | Automated | vitest |
| IT | API integration (Hono app in-process) | Automated | vitest + Hono `app.request()` |
| E2E-API | REST endpoint E2E (real server) | Automated | vitest + fetch |
| E2E-UI | Browser UI E2E (Playwright) | Automated | Playwright |
| SIT | Manual exploratory / edge cases only | Manual | Browser |

---

## 4. Test Cases Summary (from STP §11)

| Level | Count | Automated | Manual |
|-------|-------|-----------|--------|
| PBT | 5 | 5 | 0 |
| UT | 50 | 50 | 0 |
| IT | 30 | 30 | 0 |
| E2E-API | 20 | 20 | 0 |
| E2E-UI | 8 | 8 | 0 |
| SIT | 12 | 0 | 12 |
| **Total** | **125** | **113 (84%)** | **12 (16%)** |

> Note: The 125 test cases cover both SA4E-460 and SA4E-463. SA4E-463 specifically maps to TC-004, TC-005, TC-008, TC-011–TC-021, TC-105–TC-115, TC-307–TC-314, TC-406, TC-409, TC-414, TC-417, TC-601–TC-605, TC-707–TC-709, TC-805, TC-809.

---

## 5. SA4E-463 Risks & Mitigations (from STP §7)

| # | Risk | Impact | Likelihood | Mitigation | Status |
|---|------|--------|------------|------------|--------|
| **R1** | Masking not wired before embed ⇒ PII in vector | High | Medium | B-19 entry gate; QA scans 5 surfaces | ✅ CLOSED |
| **R2** | Actor missing from audit ⇒ AC4.8 fail | High | Medium | B-22 entry gate; `ActorResolver` complete | ✅ CLOSED |
| **R3** | Schema drift ⇒ health 503, ingest disabled | High | Low | C2 guard: health reconciles live vs ledger | ✅ VERIFIED |
| **R6** | Vector read path exposed before scope predicate (Wave 2) | Critical | Low | H6 NON-EXPOSURE: route inventory proves no path reaches vector scoring | ✅ CLOSED |
| **R10** | AC1.8 confusion ⇒ test cases for excluded criterion | Low | Low | AC1.8 marked OUT OF WAVE 1 in BRD/FSD/RTM | ✅ CLOSED |

---

## 6. SA4E-463 Security Evidence & Gate (from STP §8 / AC4.10)

| Artefact | Location | Status |
|----------|----------|--------|
| Threat Model | `documents/SA4E-460/SECURITY-REVIEW.md` | DONE |
| Exploit Test Summary | `documents/SA4E-460/SECURITY-ASSESSMENT.md` | DONE |
| Evidence File | `documents/SA4E-460/evidence/ac4.10-threat-exploit-summary.json` | DONE |
| Gate Confirmation | Phase 5/6 blocked until SM accepts evidence | PENDING (SM action) |

> **Location correction:** Security artefacts are under `documents/SA4E-460/` per SM comment `12433` — NOT `documents/SA4E-454/` (protected no-touch zone).

---

## 7. Authoritative Dossier Map (SA4E-463 View)

| D44 Artefact | Path (Shared Wave 1 Dossier) | SA4E-463 Navigation |
|--------------|------------------------------|----------------------|
| **STP (authoritative)** | `documents/SA4E-460/STP.md` | §2 (strategy), §3 (scope), §5 (schedule), §7 (risks), §9 (metrics), §11 (RTM) |
| **STC (authoritative)** | `documents/SA4E-460/STC.md` | §1–3 (TC-001 to TC-215), §4 (BR), §5 (NFR), §6 (PBT/UT/IT/E2E) |
| **RTM (authoritative)** | `documents/SA4E-460/RTM.md` | Rows 19–29 (AC4.1–4.11), rows 30–32 (C2/B-19/B-22), rows 34–38 (UC-02/UC-03/UC-05) |
| **TEST-REPORT** | `documents/SA4E-460/TEST-REPORT.md` | Real-run evidence summary for all AC4.x |
| **SECURITY-REVIEW** | `documents/SA4E-460/SECURITY-REVIEW.md` | Threat model (AC4.10) |
| **SECURITY-ASSESSMENT** | `documents/SA4E-460/SECURITY-ASSESSMENT.md` | Exploit results (AC4.10) |
| **Evidence Files** | `documents/SA4E-460/evidence/` | `ac4.x-*` reserved evidence files |
| **CSV Test Data** | `documents/SA4E-460/test-data/` | 5 CSV files (pre-seeded, create/update/delete/ auth) |
| **Diagrams** | `documents/SA4E-460/diagrams/` | wave1-business-flow, system-context, sequence, state, technical-design |

---

## 8. Per-Story Tracking (this index only)

| Item | Status |
|------|--------|
| Jira SA4E-463 | In Progress (transition 21); close-out 21 → 41 PENDING with Wave 1 |
| Wave 1 | CLOSE_OUT_PENDING — all D44 docs complete + SM verify PASS |
| AC4.1–AC4.11 | 100% RTM coverage; sign-off in shared dossier (RTM/TEST-REPORT/SECURITY-ASSESSMENT) |
| Entry conditions | C2 ✅ VERIFIED (residual B-28 → Wave 6) · B-19 ✅ CLOSED · B-22 ✅ CLOSED |
| Phase 5/6 gate | BLOCKED until SA4E-463 security gate evidence accepted (AC4.10) |
| Production | `sa4e_db` ZERO-WRITE; version stays 1.56.0 |

---

## 9. Revision History (this index)

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Create per-story STP INDEX for SA4E-463 (User-approved alternative to a standalone STP, which the D44 decision and Wave 1 STP §1.1 prohibit). Contains ticket metadata, AC4.1–AC4.11 test case mapping, test level summary, SA4E-463-relevant risks, security evidence pointers, and navigation into the shared Wave 1 STP. No test plan content is restated or amended here. |

---

**End of index.** For the complete test plan, strategy, scope, schedule, resources, risks, defect management, metrics, and RTM, go to the authoritative shared Wave 1 STP: [`documents/SA4E-460/STP.md`](../SA4E-460/STP.md).

## Addendum 2026-12-24 — phạm vi và môi trường test đã chạy (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Môi trường: SQLite (in-memory) + PostgreSQL `sa4e_db_uat` trong schema tách biệt (`sa4e_pg_rt_*` / `sa4e_459_gate_*`), xóa CASCADE sau mỗi lần chạy; production `sa4e_db` không bị chạm.
- Lần chạy cuối (2026-12-24 23:27, HEAD `d4ea1cef`): 14 file, 89 test đạt, 0 lỗi, 0 skip.
- Bộ test chính: security/__tests__/exploit-evidence.test.ts (14); chunking/__tests__/GovernedChunkIngest.suspicious.test.ts (4); masking/__tests__/ContentMasker.overlap.test.ts (3); shared/__tests__/per-tool-base-dir.mem-ingest.test.ts S4-S7; ingest/web/__tests__/WebFetcher.it.test.ts.

