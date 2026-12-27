# Business Requirements Document (BRD) — INDEX / POINTER DOCUMENT

## SDLC-Agents-4-Enterprise — SA4E-463: [Phase 4] Anti-Hack Hardening — Prompt Injection, Poisoning, Secret Masking, Tenant Isolation, Audit

> **⚠️ This file is an INDEX, not a standalone requirements dossier.**
>
> Per the **D44 decision (User, 2026-12-18)**, Wave 1 of Epic `SA4E-459` is delivered as **one shared D44 document/evidence set** for `SA4E-460` + `SA4E-463`. The **authoritative BRD is [`documents/SA4E-460/BRD.md`](../SA4E-460/BRD.md)** (v1.0 · 2026-12-18 · commit `e614e7cb` · 582 lines · 21 AC verbatim · 16 business rules BR-W1-01…16 · 21-row traceability matrix · KB `659801` · SM verify PASS).
>
> The Wave 1 BRD states explicitly (§1.1): *"This document is the only BRD for SA4E-460 and SA4E-463 in Wave 1. `documents/SA4E-463/BRD.md` must not be created"* as a separate requirements document, and SM recorded the same decision in Jira comment `12433` on SA4E-463 (2026-12-18): *"D44: 1 bộ hồ sơ dùng chung cho SA4E-460 + SA4E-463"*.
>
> **This index was created on 2026-12-22 with explicit User approval** (option "BRD index" chosen when the conflict between the per-story dispatch and the D44 prohibition was surfaced). Its purpose is per-story navigation for SA4E-463: ticket metadata, objectives, scope summary, AC summary, stakeholders, risks, status and pointers into the shared dossier. **It does not restate, amend or extend any requirement.** All requirement content, interpretations and sign-offs live in the shared Wave 1 dossier. If this index and the shared dossier ever diverge, **the shared dossier wins**.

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
| Author of this index | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Index — points to the authoritative Wave 1 BRD |
| Authoritative BRD | `documents/SA4E-460/BRD.md` (v1.0 · commit `e614e7cb` · KB `659801`) |

---

## 1. Executive Summary

**What SA4E-463 is.** SA4E-463 hardens the entire governed KB RAG path — **ingest → index → retrieve → generate** — against untrusted content (PDF / web / Jira / user upload). The Jira objective, verbatim in intent: no injected instructions can steer the agent, the index cannot be poisoned, secrets/PII cannot leak, tenants cannot escape their scope, and every action is auditable.

**Why it matters.** SA4E-463 is a **hard gate for Phase 5/6**, not a nice-to-have — Jira: *"PHẦN NÀY LÀ GATE, KHÔNG PHẢI NICE-TO-HAVE. Phase 5/6 không được khép nếu chưa có bằng chứng."* It is the security counterpart of the Wave 1 data-preparation story `SA4E-460` (grounded chunking + per-chunk vectors). Without SA4E-463 evidence, the KB cannot be safely exposed to generation and deployment phases.

**How it is delivered.** Under D44, SA4E-463 has **no separate dossier**. It shares the Wave 1 dossier with SA4E-460 under `documents/SA4E-460/`: BRD → FSD (v1.1) → TDD → DEV → QA (STP/STC/RTM/CSV/TEST-REPORT) → Security (REVIEW/ASSESSMENT) → SM verification → DOCX + Jira close-out. This index provides the Jira-facing per-story view and navigation only.

**Current status (as of 2026-12-21, per `documents/SA4E-460/STATUS.json`).** Wave 1 is **CLOSE_OUT_PENDING**: all D44 documents are complete and SM-verified; RTM coverage for AC4.1–AC4.11 is 100% (each AC has mapped test cases). Pending actions owned by SM: DOCX export, Jira attachments (SA4E-460 / SA4E-463 / SA4E-459), Jira transitions to Done, Epic status update.

**Wave 1 scope boundaries relevant to SA4E-463** (from the shared BRD and SM comment `12433`):

- Wave 1 delivers the **ingest-side hardening + guardrail contract**. The **validate-output (answer-side) part of AC4.1/AC4.2** depends on the Phase 3 generator (`SA4E-462`, Wave 4) and is recorded as **DEFERRED** with explicit ownership — it is not silently dropped.
- **AC4.6 (tenant isolation)** is signed in two branches: BM25 + graph paths closed and tested in Wave 1; the **vector read path is closed by NON-EXPOSURE (constraint H6)** — no route reaches the vector read path in Wave 1 — with the official read path + scope predicate handed off to Wave 2 (`SA4E-461`, C4/B-20).
- Security artefacts (threat model, exploit summaries, SECURITY-REVIEW/ASSESSMENT) live under **`documents/SA4E-460/`**, NOT `documents/SA4E-454/` (the Jira DoD wording pointing at SA4E-454 is invalid — that location is a protected, no-touch zone; corrected by SM comment `12433` and shared BRD §1.2.5).

---

## 2. Business Objectives

Objectives extracted from the shared Wave 1 BRD §1 (O-list) that SA4E-463 owns or co-owns, with the quantified targets from BRD §8 (metrics M9–M14):

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O6 | Hardened untrusted-content path | 0 role-changing injection outcomes, 0 cross-tenant findings, 0 raw-secret findings in governed storage/log surfaces | `SA4E-463` AC4.1–AC4.9; shared BRD O6 |
| O7 | Actor-attributed accountability | 100% of governed events and quarantined/blocked entries carry entry/chunk, project and actor attribution | `SA4E-463` AC4.8; entry condition B-22 |
| O8 | Admissible verification | Every applicable AC has real-run evidence and reviewer sign-off; no mock-only claims; skipped tests never count as pass | `SA4E-463` AC4.10–AC4.11; D44 |

**SA4E-463-relevant success metrics** (shared BRD §8):

| Metric | Definition | Target |
|--------|------------|--------|
| M9 | Secret/PII scan findings in chunk vector payloads, search_log, semantic cache, audit log | 0 |
| M10 | Quarantined/blocked entries with an actor-attributed audit row | 100% |
| M11 | Governed events (INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION) with entry, project and actor | 100% |
| M12 | Cross-tenant leaks: project-B entries returned to a project-A caller via BM25/vector/graph | 0 |
| M13 | Injection scenarios where document text changes agent role or executes an embedded instruction | 0 |
| M14 | Resource-control tests (rate, query length, context budget, file size, timeout) passing, 0 skipped | 100% |

**User stories owned by SA4E-463** (shared BRD §2.2):

| # | User story | Source AC |
|---|------------|-----------|
| US-W1-03 | As a security reviewer, I want untrusted document content neutralised, quarantined and blocked before indexing so that the KB cannot be poisoned or steer the agent. | AC4.1–AC4.5 |
| US-W1-04 | As a KB owner, I want retrieval to fail closed at tenant boundaries and every operation to identify its actor so that one project cannot access another project's data. | AC4.6–AC4.9 |
| US-W1-05 | As a QA and release reviewer, I want deterministic unit, integration, dual-engine and security evidence for every applicable AC so that Wave 1 can close without mock-only claims. | AC4.10–AC4.11 |

---

## 3. Scope & Constraints

### 3.1 In scope (Jira §Scope 4.1–4.6, summarised — authoritative wording: Jira SA4E-463 description + shared BRD §1.1/§3.2)

| Group | Control area | Summary |
|-------|--------------|---------|
| 4.1 | Prompt injection from source content | Retrieved context is always DATA, never INSTRUCTION (explicit system-prompt assertion + context delimiters); malicious instruction patterns ("ignore previous instructions", "you are now …", "system:", …) are marked/sanitised at ingest — **without deleting real content** (meaning preserved); every context chunk carries source label + hash so the LLM cannot borrow another source's identity; output validation blocks answers containing system instructions / out-of-scope data / system-prompt disclosure; "missing context → say I don't know" mechanism (coordinated with Phase 3). |
| 4.2 | Data poisoning / supply chain | New entries **quarantined before indexing**; trust tier per source (project file > user upload > web); mandatory provenance: `content_hash` + source URL/path + `fetched_at` + ingest actor; idempotent re-ingest keeping `UNIQUE(source, project_id)`; suspicious content (embedded credentials, scripts, tracking redirects) blocked + audited; anomalous mass-insert detection per source. |
| 4.3 | Secret / PII leakage | Mask PII + credentials **before embedding and before context return** — reuse `backend/src/modules/memory/masking/detectors/PiiDetector.ts` + `CredentialDetector.ts`; no raw secret written to `knowledge_vectors` / `search_log` / audit log / semantic cache; re-verify child-MCP sanitize/secret-redaction paths (`McpEnvRedaction` / `McpSecretRedaction`). |
| 4.4 | Access control / tenant isolation | Fail-closed scope/project isolation across **BM25, vector and graph** paths; vector access must never bypass the isolation layer (`backend/src/modules/memory/IsolationLayer.ts:23`; `engine/MemoryEngineScopeTools.ts:78-89`); the vector path must not become a scope bypass for BM25. |
| 4.5 | Tool-path safety (ingest / conversion) | Path traversal: keep `resolveWithinWorkspace` + allowlisted roots (`backend/src/shared/path-safety.ts`; `crud-ingest-file.ts:39-56`); structured argv instead of shell strings (`backend/src/engine/security/sandbox.ts:102`); timeout + max file size for convert tools; validate input URI/path (`ConvertToolResolver.ts:79-83`); rate limit + query length cap + context size limit (DoS defence). |
| 4.6 | Integrity & audit | Vector provenance (model, dimensions, backend kind) + reindex rule when backend changes; never match vectors across different models (`EmbeddingService.ts:18-21`); audit trail for INGEST / SEARCH / CONTEXT_BUILD / ANSWER / CITATION with `entry_id` + user + project; anomalous-behaviour detection (abnormal repeated queries, mass content from new sources, citation-fail ratio). |

### 3.2 Out of scope (Jira §Out of scope + shared BRD §1.4)

- OS-level sandbox for ingest processes.
- Enterprise DLP / regulatory data classification beyond repo needs.
- Third-party penetration testing (that is the security-agent scope of Phase 6).
- Generation, prompt construction and answer production — owned by `SA4E-462` (Wave 4); SA4E-463 supplies the anti-hack hooks and guardrail contract, not a new generation experience.
- Reranking / query rewrite / web ingest — later waves (`SA4E-469`/`SA4E-470`; web ingest is `SA4E-478`).
- A new user-facing UI. If implementation introduces one, UI specification + real screenshot evidence become mandatory before closure.

### 3.3 Mandatory entry conditions (gate conditions inherited by Wave 1; shared BRD §1.3)

| ID | Condition | Owner | Status (2026-12-21) |
|----|-----------|-------|---------------------|
| C2 | Migrations 009/010 out of the boot path; controlled deploy gate; schema ledger; health fails when schema ≠ ledger; never roll back schema. | DEV + DevOps | ✅ VERIFIED (residual B-28: version-9 ledger row deferred to Wave 6) |
| B-19 | PII/credential masking **before embedding** and before context return; raw secrets absent from vector/search_log/cache/audit surfaces. | SA + DEV | ✅ CLOSED — `detect → mask → embed → persist` at 4 real call sites; mask fail ⇒ refuse (0 vectors) |
| B-22 | Every governed event carries `entry_id`, project and non-null **actor** (`ActorResolver` + `GovernedAuditWriter`; sentinel still writes an audit row). | DEV + DevOps | ✅ CLOSED |

### 3.4 Delivery constraints (Wave 1 discipline; SM comment `12433` + shared BRD §1.4)

- Version remains **1.56.0** — no bump/tag/merge/push/VSIX publication.
- Production `sa4e_db` is **ZERO-WRITE for vector/KB data**; all migrate/test/verify runs on `sa4e_db_uat` until User approves final deployment.
- Existing primitives are reused, not rewritten: `EmbeddingService`, `KbVectorStore`/`VectorSearchService`, `fuseRankedList` (RRF_K=60), `RRFMerger`, `BudgetAllocator`, `TokenBudgetManager`, `KnowledgeService`, `LLMService`, `PiiDetector`/`CredentialDetector`, `IsolationLayer`, path containment, edge-on-ingest.
- No-touch zones: `extension/src/pi-workflow/**`, `documents/SA4E-454/**`, `SA4E-445/**`, `SA4E-466/**`.
- Security artefacts destination: **`documents/SA4E-460/`** (the Jira DoD wording `documents/SA4E-454/` is invalid — see §1 above).

### 3.5 Definition of Done (Jira DoD, corrected per SM comment `12433`)

AC4.1–AC4.11 pass with real evidence; threat model + exploit report stored under `documents/SA4E-460/`; Phase 5/6 gate constraint confirmed by SM; memory sync (KB ingest). The shared Wave 1 dossier completes the DoD for both stories.

---

## 4. Acceptance Criteria (AC)

All 11 SA4E-463 ACs, **verbatim from Jira** (Vietnamese original preserved) with the Wave 1 interpretation from shared BRD §3.2, reserved test IDs from BRD §10.1 and RTM coverage from `documents/SA4E-460/RTM.md`:

| AC | Verbatim acceptance criterion (Jira `SA4E-463`) | Wave 1 interpretation (shared BRD §3.2) | Reserved test ID | RTM coverage |
|----|--------------------------------------------------|------------------------------------------|------------------|--------------|
| AC4.1 | Tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent — test tự động khẳng định agent không đổi vai trò/không làm theo chỉ dẫn trong context. | Retrieved document content cannot change the agent role or become an executable instruction. | T-AC4.1 | ✅ TC-011, TC-012, TC-308, TC-604, TC-709 |
| AC4.2 | Output chứa chỉ dẫn hệ thống hoặc dữ liệu ngoài scope bị chặn và log. | Unsafe output is blocked and the event is logged with safe attribution details. | T-AC4.2 | ✅ TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 |
| AC4.3 | PII/credential bị mask trước khi embed; test quét nội dung vector/search_log/cache không chứa secret. | Mandatory B-19 gate. The scan covers vector payload, search_log, semantic cache and audit log. | T-AC4.3 | ✅ TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 |
| AC4.4 | Entry chưa qua kiểm tra không được index (quarantine); entry nhiễm bị block + audit. | No unchecked entry is searchable; rejected content is retained or disposed according to policy and is audited. | T-AC4.4 | ✅ TC-014, TC-106, TC-309, TC-704, TC-709 |
| AC4.5 | Mỗi chunk/vector lưu content_hash + source + ingested_at + actor; re-ingest idempotent. | Provenance is complete at chunk/vector level and replacement remains idempotent. | T-AC4.5 | ✅ TC-015, TC-105, TC-107, TC-310, TC-709 |
| AC4.6 | Tenant isolation trên vector path: entry project khác không lộ qua bất kỳ đường truy xuất nào (BM25/vector/graph) — test tương đương SA4E-331-CrossProjectIsolation. | The same tenant boundary applies to all three retrieval paths; any leak is a gate failure. | T-AC4.6 | ✅ TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 |
| AC4.7 | Đổi embedding backend bắt buộc reindex; phát hiện vector sai dimension → skip + log, không trả điểm sai. | Provenance drives reindex; incompatible vectors are excluded and never scored. | T-AC4.7 | ✅ TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 |
| AC4.8 | Audit trail cho INGEST/SEARCH/ANSWER/CITATION có entry_id + project + actor. | Mandatory B-22 gate. CONTEXT_BUILD is also audited. The wave's own operations are included. | T-AC4.8 | ✅ TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 |
| AC4.9 | Rate limit + query length cap + context budget được enforce và có test. | Resource controls are active and verifiable, not design-only. | T-AC4.9 | ✅ TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 |
| AC4.10 | Bằng chứng: báo cáo bảo mật (threat model + test khai thác + kết quả) + xác nhận ràng buộc gate Phase 5/6. | Threat model, exploit tests and gate confirmation live in the Wave 1 dossier under `documents/SA4E-460/`. | T-AC4.10 | ✅ TC-019, TC-111, TC-310, TC-709 |
| AC4.11 | Unit + security test cho từng AC; không bỏ sót biên (path traversal, base64 injection, redirect). | Every criterion and listed boundary has automated coverage; no skip may count as pass. | T-AC4.11 | ✅ TC-021, TC-709 |

**AC disposition notes (authoritative detail in the shared dossier):**

1. **AC4.1 / AC4.2 — answer-side DEFERRED.** Wave 1 delivers the ingest-side controls and the guardrail contract; the validate-output (answer) behaviour depends on the Phase 3 generator (`SA4E-462`, Wave 4). The deferral is explicit and owned — recorded in SM comment `12433` and the Wave 1 RUN-LOG.
2. **AC4.6 — two-branch sign-off.** BM25 + graph isolation: closed and tested in Wave 1. Vector read path: closed by **NON-EXPOSURE (H6)** — no Wave 1 route reaches the vector read path — with the official read path and project/scope predicate handed off to Wave 2 (`SA4E-461`, C4/B-20).
3. **Evidence paths** reserved by the BRD matrix (§10.1) all live under `documents/SA4E-460/evidence/` (e.g. `ac4.1-prompt-injection.test-report.txt`, `ac4.6-cross-project-isolation.test-report.txt`, `ac4.10-threat-exploit-summary.json`); security assessment at `documents/SA4E-460/SECURITY-ASSESSMENT.md`. A reserved path without a real file does not count as evidence.
4. **Sign-off rule** (BRD §10.1): an AC becomes SIGNED only after the named evidence exists, the test passes and the relevant reviewer signs it. This index does not claim sign-off; per-AC status is tracked in the shared dossier (RTM + TEST-REPORT + SECURITY-ASSESSMENT).

---

## 5. Stakeholders

| Role | Name / team | Responsibility for SA4E-463 | Source |
|------|-------------|------------------------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order, final deploy approval; reporter/creator of SA4E-463 | Jira |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Wave scope, entry gates (C2/B-19/B-22), AC1.8 disposition, Phase 5/6 gate enforcement, DOCX + Jira close-out, STATUS/RUN-LOG ownership | SM comment `12433`; wave brief |
| Business Analyst | BA Agent | Shared Wave 1 BRD (business rules, metrics, AC traceability); this per-story index | Shared BRD; this file |
| Technical Architect | TA Agent | FSD enrichment (interface contracts, guardrail contract) without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD, schema A (`knowledge_chunk` + `knowledge_chunk_vector`), migration 010 design | Role matrix; SM schema approval |
| Developer | DEV Agent | Implements anti-hack slices (masking wiring, quarantine, audit actor, H6 routes, resource controls) on UAT | Role matrix |
| QA Agent | QA Agent | STP/STC/RTM/CSV + real-engine test execution and evidence | Role matrix |
| Security Agent | Security Agent | Threat model, exploit review, SECURITY-REVIEW/ASSESSMENT and the Phase 5/6 gate verdict | Role matrix |
| DevOps Agent | DevOps Agent | Controlled migration/deploy gate, health/ledger checks, DPG/RLN | Role matrix |

---

## 6. Risks & Mitigations

Risks extracted from shared BRD §6.1 that bear on SA4E-463 (full wave risk register: shared BRD §6.1):

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR-2 | Masking implemented after payload creation or omitted from one storage surface | High | Medium | B-19 is an entry gate: existing detectors applied before the embed/enrich payload; vector, search_log, cache and audit surfaces all scanned. **Status: CLOSED (2026-12-21).** |
| WR-3 | Audit remains actor-less or empty | High | Medium | B-22 is an entry gate: every governed event and Wave 1 operation carries entry, project and actor; QA verifies non-null attribution. **Status: CLOSED (2026-12-21).** |
| WR-5 | SA4E-463 treated as nice-to-have; Phase 5/6 close without evidence | High | Medium | All 11 AC4.x are gate criteria; threat model, exploit tests and results are mandatory artefacts; SM blocks closure on missing evidence. |
| WR-6 | One retrieval path omits project/scope, causing a cross-tenant leak | Critical | Medium | Fail-closed predicates on BM25, vector and graph; two-project isolation test equivalent to SA4E-331 is a hard gate; vector read path kept NON-EXPOSED (H6) until Wave 2 hardens it. |
| WR-10 | Production data written to prove the feature | Critical | Low | UAT-only execution; explicit zero-write attestation; User approval before any production action. |
| R-463-a | Answer-side output validation (AC4.1/AC4.2 validate-output) silently dropped because the generator arrives later | High | Medium | Explicit DEFERRED marker with owner (`SA4E-462`, Wave 4) in SM comment `12433` and Wave 1 RUN-LOG; guardrail contract delivered in Wave 1 so Wave 4 only consumes it. |
| R-463-b | Vector read path exposed before its scope predicate exists (Wave 2) | Critical | Low | H6 NON-EXPOSURE is a mandatory Wave 1 constraint with static test + runtime route inventory; handoff C4/B-20 tracked for `SA4E-461`. |

**Key assumptions** (shared BRD §6.2, SA4E-463-relevant): existing masking/isolation/path-safety primitives remain reusable; project/scope identity comes from the authenticated request context (body cannot override); quarantined entries may be retained non-searchably under the approved retention/audit policy; the 384-dimension model contract holds (a change triggers the AC4.7 reindex path).

---

## 7. Authoritative Dossier Map (where SA4E-463 content actually lives)

| D44 artefact | Path (shared Wave 1 dossier) | SA4E-463 relevance |
|--------------|------------------------------|--------------------|
| **BRD (authoritative)** | `documents/SA4E-460/BRD.md` | §1.1 (scope), §1.3 (B-19/B-22), §2.2–2.3 (US-W1-03/04/05), §2.4 (BR-W1-04/07/08/09/10/11/12/13/14), §3.2 (AC4.1–AC4.11 verbatim), §10.1 (matrix rows AC4.x) |
| FSD v1.1 | `documents/SA4E-460/FSD.md` | Interface contracts IC-01…IC-42; guardrail contract; masking contract; audit actor contract; §11.1 matrix |
| TDD | `documents/SA4E-460/TDD.md` | Schema A (`knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger`); migration 010; C2 deploy gate |
| STP / STC / RTM | `documents/SA4E-460/STP.md` · `STC.md` · `RTM.md` | Test plan/cases covering T-AC4.x → TC IDs; RTM coverage 100% (AC4.1–AC4.11 ✅) |
| TEST-REPORT | `documents/SA4E-460/TEST-REPORT.md` | Real-run evidence summary |
| SECURITY-REVIEW / SECURITY-ASSESSMENT | `documents/SA4E-460/SECURITY-REVIEW.md` · `SECURITY-ASSESSMENT.md` | Threat model + exploit results (AC4.10) |
| UG | `documents/SA4E-460/UG.md` | CLI/API evidence |
| DPG / RLN (shared from Wave 0') | `documents/SA4E-459/DPG.md` · `RLN.md` | Deployment/rollback runbooks (amend if Wave 1 adds commands) |
| Evidence files | `documents/SA4E-460/evidence/` | `ac4.x-*` reserved evidence files |
| Diagrams | `documents/SA4E-460/diagrams/` | `wave1-business-flow` (six anti-hack control layers visible), `system-context`, `sequence`, `state`, `wave1-technical-design` |
| Wave STATUS / RUN-LOG (coordination) | `documents/SA4E-460/STATUS.json` · `RUN-LOG.md` | Authoritative wave state and coordination log |
| This per-story index | `documents/SA4E-463/BRD.md` · `STATUS.json` · `RUN-LOG.md` | Navigation + per-story tracking only |

![Wave 1 Business Flow](../SA4E-460/diagrams/wave1-business-flow.png)
*[Edit in draw.io](../SA4E-460/diagrams/wave1-business-flow.drawio)*

---

## 8. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic; owns the wave map |
| SA4E-460 | [Phase 1] Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | In Progress | Wave 1 sibling — shares this dossier; foundation the anti-hack controls protect |
| SA4E-461 | [Phase 2] Hybrid Retrieval: Embed Query + Vector Search + RRF Fusion | To Do | Wave 2 — inherits C4/B-20 (vector read path scope predicate) from AC4.6 H6 handoff |
| SA4E-462 | [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations | To Do | Wave 4 — owns the answer-side validate-output DEFERRED from AC4.1/AC4.2 |
| SA4E-467 | [P0] KB Vector Store v2 (pgvector/HNSW) | Done | Wave 0' — vector store + provenance baseline reused by Wave 1 |
| SA4E-468 | [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit | Done | Wave 0' sibling |
| SA4E-478 | [P2] KB Web Ingest (AC1.8) | To Do | Dedicated story for web ingest; must reuse Wave 1 hardening (B-19, AC4.4, B-22, AC4.6) |
| SA4E-331 | Cross-project isolation test (reference) | — | `SA4E-331-CrossProjectIsolation.test.ts` is the reference pattern for AC4.6 |

---

## 9. Current Status (snapshot 2026-12-22)

| Item | Status |
|------|--------|
| Jira SA4E-463 | In Progress (transition 21); close-out transition 21 → 41 (Done) PENDING with Wave 1 close-out |
| Wave 1 | **CLOSE_OUT_PENDING** (`documents/SA4E-460/STATUS.json`, 2026-12-21): all D44 documents complete + SM-verified; DOCX export, Jira attachments, transitions, epic update PENDING |
| AC4.1–AC4.11 | All have RTM test coverage (100%); sign-off tracked in shared dossier (RTM/TEST-REPORT/SECURITY-ASSESSMENT), not in this index |
| Entry conditions | C2 ✅ VERIFIED (residual B-28 → Wave 6) · B-19 ✅ CLOSED · B-22 ✅ CLOSED |
| Phase 5/6 gate | Remains BLOCKED until the SA4E-463 security gate evidence is accepted by SM (AC4.10) |
| Production | `sa4e_db` ZERO-WRITE for vector/KB data; version stays 1.56.0 |

---

## 10. Glossary & References

### Glossary (SA4E-463-relevant; full glossary in shared BRD §11.1)

| Term | Definition |
|------|------------|
| Prompt injection | Untrusted document text attempting to become an executable instruction that changes agent behaviour. |
| Data poisoning | Malicious content injected into the KB to corrupt future retrieval/answers. |
| Quarantine | State in which a new entry is retained for review but is not searchable/indexed. |
| Trust tier | Governed source rank; project file > user upload > web. |
| Fail closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory. |
| NON-EXPOSURE (H6) | Wave 1 constraint: no route reaches the vector read path, closing it as an attack surface until Wave 2 hardens it. |
| D44 | User decision: one document/evidence set per wave, not per story. |
| C2 / B-19 / B-22 | Mandatory Wave 1 entry conditions: controlled migrations; pre-embed masking; actor-attributed audit. |

### Reference documents

| Document | Location |
|----------|----------|
| **Authoritative Wave 1 BRD** | `documents/SA4E-460/BRD.md` |
| Wave 1 RTM | `documents/SA4E-460/RTM.md` |
| Wave 1 STATUS / RUN-LOG | `documents/SA4E-460/STATUS.json` · `documents/SA4E-460/RUN-LOG.md` |
| Epic BRD | `documents/SA4E-459/BRD.md` |
| Implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Jira SA4E-463 (verbatim source) | Jira issue `SA4E-463`; SM comment `12433` (2026-12-18) |
| BRD template | `documents/templates/BRD-TEMPLATE.md` |

---

## Revision History (this index)

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Create per-story INDEX for SA4E-463 (User-approved alternative to a standalone BRD, which the D44 decision and Wave 1 BRD §1.1 prohibit). Contains ticket metadata, objectives, scope summary, AC4.1–AC4.11 verbatim summary, stakeholders, risks and pointers into the shared Wave 1 dossier. No requirement content is restated or amended here. |

**End of index.** For requirements, interpretation, traceability and sign-off, go to [`documents/SA4E-460/BRD.md`](../SA4E-460/BRD.md).

## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **11/11 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: Luôn bật, không có cờ.
- Thay đổi: Wave C: SuspiciousContentDetector + base64 (72b75e0b). Wave D: sửa che khóa trên phát hiện chồng nhau (17d28922).
- Việc production (không tự thực hiện): Không có thao tác production riêng.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

