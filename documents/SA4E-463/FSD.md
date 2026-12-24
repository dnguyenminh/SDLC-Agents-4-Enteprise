# Functional Specification Document (FSD) — INDEX / POINTER DOCUMENT

## SDLC-Agents-4-Enterprise — SA4E-463: [Phase 4] Anti-Hack Hardening

> **⚠️ This file is an INDEX, not a standalone functional specification.**
>
> Per the **D44 decision (User, 2026-12-18)**, Wave 1 of Epic `SA4E-459` is delivered as **one shared D44 document/evidence set** for `SA4E-460` + `SA4E-463`. The **authoritative FSD is [`documents/SA4E-460/FSD.md`](../SA4E-460/FSD.md)** (v1.1 · 2026-12-18 · commit `b97d5212` · KB `659847` · 465+ lines · 2 use cases UC-01/UC-02 · 42 interface contracts IC-01…IC-42 · 7 draw.io diagrams · SM verify PASS).
>
> The Wave 1 FSD states explicitly (§1.2, Table "Delivery unit"): *"D44 — one shared Wave 1 dossier; **no separate `documents/SA4E-463/FSD.md` is created**"* and SM recorded the same decision in Jira comment `12433` on SA4E-463 (2026-12-18): *"D44: 1 bộ hồ sơ dùng chung cho SA4E-460 + SA4E-463"*.
>
> **This index was created on 2026-12-22 with explicit User approval** (option "FSD index" chosen when the conflict between the per-story dispatch and the D44 prohibition was surfaced). Its purpose is per-story navigation for SA4E-463: ticket metadata, AC-to-FSD mapping, UC-02 coverage summary, interface contract references, and pointers into the shared dossier. **It does not restate, amend or extend any specification.** All functional content, interface contracts, pseudocode, traceability and sign-offs live in the shared Wave 1 dossier. If this index and the shared dossier ever diverge, **the shared dossier wins**.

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
| Author of this index | TA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Index — points to the authoritative Wave 1 FSD |
| Authoritative FSD | `documents/SA4E-460/FSD.md` (v1.1 · commit `b97d5212` · KB `659847`) |

---

## 1. Executive Summary

**What SA4E-463 is.** SA4E-463 hardens the entire governed KB RAG path — **ingest → index → retrieve → generate** — against untrusted content (PDF / web / Jira / user upload). The Jira objective, verbatim in intent: no injected instructions can steer the agent, the index cannot be poisoned, secrets/PII cannot leak, tenants cannot escape their scope, and every action is auditable.

**Why it matters.** SA4E-463 is a **hard gate for Phase 5/6**, not a nice-to-have — Jira: *"PHẦN NÀY LÀ GATE, KHÔNG PHẢI NICE-TO-HAVE. Phase 5/6 không được khép nếu chưa có bằng chứng."* It is the security counterpart of the Wave 1 data-preparation story `SA4E-460` (grounded chunking + per-chunk vectors). Without SA4E-463 evidence, the KB cannot be safely exposed to generation and deployment phases.

**How it is delivered.** Under D44, SA4E-463 has **no separate FSD**. It shares the Wave 1 FSD with SA4E-460 under `documents/SA4E-460/`: BRD → **FSD (v1.1)** → TDD → DEV → QA (STP/STC/RTM/CSV/TEST-REPORT) → Security (REVIEW/ASSESSMENT) → SM verification → DOCX + Jira close-out. This index provides the Jira-facing per-story view and navigation only.

**Current status (as of 2026-12-21, per `documents/SA4E-460/STATUS.json`).** Wave 1 is **CLOSE_OUT_PENDING**: all D44 documents are complete and SM-verified; RTM coverage for AC4.1–AC4.11 is 100% (each AC has mapped test cases). Pending actions owned by SM: DOCX export, Jira attachments (SA4E-460 / SA4E-463 / SA4E-459), Jira transitions to Done, Epic status update.

**Wave 1 scope boundaries relevant to SA4E-463** (from the shared FSD and SM comment `12433`):

- Wave 1 delivers the **ingest-side hardening + guardrail contract**. The **validate-output (answer-side) part of AC4.1/AC4.2** depends on the Phase 3 generator (`SA4E-462`, Wave 4) and is recorded as **DEFERRED** with explicit ownership — it is not silently dropped.
- **AC4.6 (tenant isolation)** is signed in two branches: BM25 + graph paths closed and tested in Wave 1; the **vector read path is closed by NON-EXPOSURE (constraint H6)** — no route reaches the vector read path in Wave 1 — with the official read path + scope predicate handed off to Wave 2 (`SA4E-461`, C4/B-20).
- Security artefacts (threat model, exploit summaries, SECURITY-REVIEW/ASSESSMENT) live under **`documents/SA4E-460/`**, NOT `documents/SA4E-454/` (the Jira DoD wording pointing at SA4E-454 is invalid — that location is a protected, no-touch zone; corrected by SM comment `12433` and shared FSD §1.2).

---

## 2. SA4E-463 Coverage in the Shared FSD

The authoritative Wave 1 FSD (`documents/SA4E-460/FSD.md` v1.1) covers SA4E-463 entirely through **Use Case UC-02** and its supporting sections. Below is the per-story navigation map.

### 2.1 Use Case UC-02 — Anti-Hack Hardening (primary SA4E-463 vehicle)

| FSD Section | Title | SA4E-463 Content |
|-------------|-------|------------------|
| **§3.2** | Use Case UC-02 — Anti-Hack Hardening | Complete use case: actors, trigger, pre/postconditions, main flow (7 steps), alternative flows B1–B8, exception flows F1–F5 with error codes |
| **§3.3** | Business rules → feature map | Rows for BR-W1-07…BR-W1-15 (9 rules owned/co-owned by SA4E-463) |
| **§3.4.3** | Trust tier + provenance fields | `tier` derivation, trust classification, quarantine/block logic |
| **§3.4.4** | Actor attribution (B-22) | `actor` field, `ActorResolver`, `GovernedAuditWriter`, sentinel fallback |
| **§5.7** | Quarantine store | Logical entity, retention, non-searchable, promotion path |
| **§6.2** | B-19 masking gate — detect → mask → embed → persist | Mandatory order, 4 call sites, fail-closed on mask failure |
| **§6.7** | B-22 audit writer — actor + project on every governed event | INGEST / SEARCH / CONTEXT_BUILD / ANSWER / CITATION + audit schema |
| **§7.2** | Secret/PII masking — the B-19 surface scan | Vector payload, `search_log`, semantic cache, audit log — all scanned, target 0 findings |
| **§7.4** | Isolation contract — BM25, vector, graph paths | `IsolationLayer.buildReadFilter`, `validateReadAccess`, fail-closed (`1=0`), H6 NON-EXPOSURE handoff |
| **§7.5** | Guardrail contract (AC4.1/AC4.2) | Ingest-side: system-prompt assertion + context delimiters; Answer-side: DEFERRED to Wave 4 (`SA4E-462`) |
| **§7.6** | Resource controls | Rate limit, query-length cap, context budget, file-size limit, conversion timeout, allowlisted roots |
| **§8.4** | NFRs — quantified targets | M9–M14 from BRD §8 (0 secret findings, 100% actor attribution, 0 cross-tenant leaks, 0 injection outcomes, 100% resource-control tests) |
| **§9.1** | Error code matrix | All UC-02 exception codes (`KB_ISOLATION_FILTER_UNAVAILABLE`, `KB_AUDIT_WRITE_FAILED`, `KB_MASKING_AUDIT_FLUSH_FAILED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`, `KB_QUERY_TOO_LONG`, `KB_RATE_LIMITED`, `KB_CHUNK_MODEL_MISMATCH`, `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_VECTOR_WRITE_FAILED`, `KB_MASKING_FAILED`) |
| **§10.6** | Dual-engine parity | SQLite + PostgreSQL test matrix for masking, quarantine, isolation, audit |
| **§11.1** | Traceability matrix (21 rows) | Rows 11–21 map AC4.1–AC4.11 → FSD sections → reserved test IDs → evidence paths |

### 2.2 Supporting components (shared with SA4E-460 but essential to SA4E-463)

| FSD Section | Component | SA4E-463 Relevance |
|-------------|-----------|---------------------|
| **§2.2** (P12–P16) | Masking primitives (`PiiDetector`, `CredentialDetector`, `ContentMasker`, `MaskingMiddleware`) | B-19 gate — unchanged, reused, wired |
| **§2.2** (P17) | `TrustTierClassifier` (new in Wave 1, created by DEV) | Trust-tier classification (`trusted`/`unverified`/`suspicious`) driving quarantine — distinct from sensitivity classifier (DISC-1) |
| **§2.2** (P10) | `IsolationLayer` (BM25 + graph) | Fail-closed project/scope filter — vector path H6 NON-EXPOSURE |
| **§2.2** (P18) | `AuditService` | Masking-event audit sink (separate from `memory_audit`) |
| **§2.2** (P22) | Path safety (`resolveWithinWorkspace`, `isPathSafe`) | AC4.11 path traversal defence |
| **§2.2** (P23–P24) | Sandbox + `ConvertToolResolver` | Structured argv, 30s timeout, allowlisted roots — AC4.11 tool-path safety |
| **§2.2** (K10, K11, K15) | Audit writer, Search-log writer, Trust tier classifier | Modified/new components for B-22, search_log population, trust classification |
| **§4.6** | C2 deploy gate + schema ledger | Forward-only schema changes; health reconciliation; prod zero-write |

---

## 3. Acceptance Criteria → FSD Mapping

All 11 SA4E-463 ACs mapped to the authoritative FSD sections and reserved test IDs (verbatim from shared BRD §3.2 / FSD §11.1):

| AC | Verbatim (Jira SA4E-463) | Wave 1 FSD Section(s) | Reserved Test ID | RTM Coverage |
|----|--------------------------|------------------------|------------------|--------------|
| AC4.1 | Tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent | §7.5 (guardrail contract, ingest-side), §3.2 (UC-02 main flow step 2) | T-AC4.1 | ✅ TC-011, TC-012, TC-308, TC-604, TC-709 |
| AC4.2 | Output chứa chỉ dẫn hệ thống hoặc dữ liệu ngoài scope bị chặn và log | §7.5 (guardrail contract, answer-side DEFERRED), §3.2 (UC-02 postcondition) | T-AC4.2 | ✅ TC-012, TC-E2E-API-02, TC-308, TC-604, TC-709 |
| AC4.3 | PII/credential bị mask trước khi embed; test quét vector/search_log/cache không chứa secret | §6.2, §7.2 (B-19 surface scan), §3.2 (UC-02 main flow step 2) | T-AC4.3 | ✅ TC-004, TC-014, TC-015, TC-114, TC-307, TC-601 |
| AC4.4 | Entry chưa qua kiểm tra không được index (quarantine); entry nhiễm bị block + audit | §5.7 (quarantine store), §3.2 (UC-02 alt flows B2/B3), §6.1 (pipeline) | T-AC4.4 | ✅ TC-014, TC-106, TC-309, TC-704, TC-709 |
| AC4.5 | Mỗi chunk/vector lưu content_hash + source + ingested_at + actor; re-ingest idempotent | §3.4.3 (trust tier + provenance), §3.4.4 (actor), §6.5 (idempotent re-ingest) | T-AC4.5 | ✅ TC-015, TC-105, TC-107, TC-310, TC-709 |
| AC4.6 | Tenant isolation trên vector path: entry project khác không lộ qua bất kỳ đường truy xuất nào | §7.4 (isolation contract, H6 NON-EXPOSURE), §3.2 (UC-02 alt flow F1), §2.5 (TB3) | T-AC4.6 | ✅ TC-016, TC-111, TC-311, TC-406, TC-414, TC-604, TC-708 |
| AC4.7 | Đổi embedding backend bắt buộc reindex; phát hiện vector sai dimension → skip + log | §6.4 (model-space guard, provenance), §3.2 (UC-02 alt flow B7) | T-AC4.7 | ✅ TC-017, TC-105, TC-304, TC-313, TC-417, TC-704 |
| AC4.8 | Audit trail cho INGEST/SEARCH/ANSWER/CITATION có entry_id + project + actor | §6.7 (B-22), §3.4.4 (actor fields), §3.2 (UC-02 main flow step 6) | T-AC4.8 | ✅ TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 |
| AC4.9 | Rate limit + query length cap + context budget được enforce và có test | §7.6, §8.4 (NFRs M14), §3.2 (UC-02 alt flows B4/B5/B6) | T-AC4.9 | ✅ TC-008, TC-108, TC-109, TC-110, TC-314, TC-605, TC-805, TC-809 |
| AC4.10 | Bằng chứng: báo cáo bảo mật (threat model + test khai thác + kết quả) + xác nhận ràng buộc gate Phase 5/6 | §11.2 (evidence paths), `documents/SA4E-460/SECURITY-ASSESSMENT.md` | T-AC4.10 | ✅ TC-019, TC-111, TC-310, TC-709 |
| AC4.11 | Unit + security test cho từng AC; không bỏ sót biên (path traversal, base64 injection, redirect) | §10.6 (dual-engine parity), §9.1 (error matrix), §3.2 (UC-02 exception flows E1–E7) | T-AC4.11 | ✅ TC-021, TC-709 |

**Key disposition notes (from shared FSD §1.2 / BRD §3.2):**
1. **AC4.1/AC4.2 answer-side DEFERRED** — Wave 1 delivers ingest-side controls + guardrail contract (§7.5); validate-output implementation is Wave 4 (`SA4E-462`).
2. **AC4.6 two-branch sign-off** — BM25+graph: closed & tested in Wave 1; Vector: H6 NON-EXPOSURE, handoff to Wave 2 (`SA4E-461`, C4/B-20).
3. **Evidence paths** reserved by BRD §10.1 all live under `documents/SA4E-460/evidence/` (e.g. `ac4.1-prompt-injection.test-report.txt`, `ac4.6-cross-project-isolation.test-report.txt`, `ac4.10-threat-exploit-summary.json`); security assessment at `documents/SA4E-460/SECURITY-ASSESSMENT.md`.

---

## 4. Interface Contracts Relevant to SA4E-463

The shared FSD §3.6 defines **42 Interface Contracts (IC-01…IC-42)**. The contracts below are directly exercised by SA4E-463 anti-hack controls:

| IC | Endpoint / Tool | Method | SA4E-463 Role |
|----|-----------------|--------|---------------|
| IC-01 | `mem_ingest_file` | Tool call | Primary ingest entry — path safety, size limit, conversion timeout, masking gate, trust tier, quarantine, audit actor |
| IC-02 | `kb:chunk:stats` | CLI | Chunk/vector counters, quarantine counts, model distribution |
| IC-03 | `kb:vector:plan` | CLI | C2 deploy gate — PLAN phase (zero writes) |
| IC-04 | `kb:vector:apply` | CLI | C2 deploy gate — APPLY phase (migration + ledger, one TX) |
| IC-05 | `kb:vector:health` | CLI | Health reconciliation — ledger vs live schema verdict |
| IC-06 | `mem_search` | Tool call | Search with isolation filter, rate limit, query-length cap, audit actor |
| IC-07 | `mem_get` | Tool call | Read with isolation filter, audit actor |
| IC-08 | `kb:audit:read` | CLI | Audit trail readback with project filter |
| IC-09 | `kb:quarantine:list` | CLI | Quarantine entries with reviewer actions |
| IC-10 | `kb:quarantine:promote` | CLI | Promote quarantined entry → re-runs ingest pipeline |
| IC-11 | `kb:quarantine:dismiss` | CLI | Dismiss quarantined entry + reviewer audit |
| IC-12–IC-20 | Internal pipelines | — | Chunking, embedding, model-space guard, vector write, idempotent cleanup, trust classification, masking, audit write, search-log write |

> **Full contract table** (request/response schemas, headers, error codes, auth): `documents/SA4E-460/FSD.md` §3.6 (IC-01…IC-42).

---

## 5. Data Model Entities (Logical — SA4E-463 Relevant)

The shared FSD §4 defines the logical data model (SA owns physical DDL in TDD). Entities with SA4E-463 significance:

| Entity | FSD Section | SA4E-463 Fields / Constraints |
|--------|-------------|-------------------------------|
| `knowledge_chunk` | §4.2 | `tier` (trust tier), `project_id` (isolation key), `content_hash` (provenance), `token_count` (masked text), 11 mandated metadata fields |
| `knowledge_chunk_vector` | §4.3 | **0..1 row per chunk** (DISC-2): exactly 1 for published chunks, 0 for quarantined/blocked/model-mismatched; provenance: `model_id`, `dimensions`, `backend_kind`, `created_at` |
| `knowledge_quarantine` | §5.7, §4.4 | `entry_id`, `project_id`, `reason` (masked), `status` (`PENDING`/`PROMOTED`/`DISMISSED`), `actor`, `created_at`, `resolved_at`, `resolved_by` |
| `memory_audit` | §4.5, §6.7 | **B-22**: `event_type` (INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION), `entry_id`/`chunk_id`, `project_id`, `actor` (NOT NULL), `actor_source`, `details`, `created_at` |
| `search_log` | §4.6, §6.7 | **B-22 + B-19**: `query`, `project_id`, `actor`, `result_count`, `latency_ms`, `created_at` — written on every search, scanned for raw secrets |
| `kb_schema_ledger` | §4.6 | C2 deploy gate: `migration_id`, `applied_at`, `applied_by`, `checksum`, `description` |

> **Cardinality note (DISC-2):** `knowledge_chunk_vector` is **0..1 per chunk**, not 1..1. A quarantined, blocked or model-mismatched chunk has **zero** vector rows. This is critical for AC4.4 and AC4.7.

---

## 6. Processing Logic — SA4E-463 Pipeline (from FSD §6.1)

The normative pipeline (shared by UC-01 and UC-02) with SA4E-463 control points highlighted:

```
Ingest Request
    │
    ├─► K1 Governed Ingest Gate
    │     ├─ resolveWithinWorkspace (path safety, P22)
    │     ├─ allowlisted roots check
    │     ├─ file size limit (BR-W1-14)
    │     └─ ConvertToolResolver (30s timeout, structured argv, P24)
    │
    ├─► K2 Masking Gate (B-19) ◄─── CRITICAL SA4E-463 CONTROL
    │     ├─ PiiDetector (P12) + CredentialDetector (P13) scan
    │     ├─ ContentMasker.applyMasking (P14) — 10 canonical mask tokens (P15)
    │     ├─ MaskingMiddleware (P16) — detect→mask composition
    │     └─ FAIL-CLOSED: mask throw ⇒ KB_MASKING_FAILED, raw text never persists
    │
    ├─► K15 Trust Tier Classifier ◄─── SA4E-463 NEW (DISC-1)
    │     ├─ Consumes ALREADY MASKED text + provenance
    │     ├─ Returns: trusted / unverified / suspicious
    │     └─ Drives: accept → index / quarantine → hold / block → evidence
    │
    ├─► K3 Chunker (AC1.6 decision)
    │     └─ 11 metadata fields (§3.4.1) on MASKED text
    │
    ├─► K5 Chunk Embedder
    │     ├─ EmbeddingService.generateEmbeddingDetailed (P1) — ONNX only
    │     ├─ Model provenance: modelId + dimensions (384)
    │     └─ LLM-independent
    │
    ├─► Model-Space Guard (P8) ◄─── CRITICAL SA4E-463 CONTROL (AC4.7)
    │     ├─ readCorpusModels / guardAggregatedModelSpace (G-2)
    │     ├─ guardLiveWrite: dimension/model match before write
    │     └─ Mismatch ⇒ quarantine, 0 vector rows, log (never scored)
    │
    ├─► K6 Chunk Vector Writer (P6, P7)
    │     └─ UPSERT on chunk_id + full provenance
    │
    ├─► Transaction Commit
    │     ├─ knowledge_chunk rows
    │     ├─ knowledge_chunk_vector rows (0 or 1 per chunk)
    │     ├─ memory_audit row (B-22: entry_id, project_id, actor NOT NULL)
    │     └─ search_log row (if search) — actor + project
    │
    └─► Response
          ├─ entry_id, chunk_count, vector_count
          ├─ quarantined_count, blocked_count
          └─ llm_health (informational)
```

---

## 7. Non-Functional Requirements — SA4E-463 Quantified Targets (from FSD §8 / BRD §8)

| Metric | Definition | Target | FSD Section |
|--------|------------|--------|-------------|
| **M9** | Secret/PII scan findings in chunk vector payloads, search_log, semantic cache, audit log | **0** | §8.2, §7.2 |
| **M10** | Quarantined/blocked entries with an actor-attributed audit row | **100%** | §8.2, §6.7 |
| **M11** | Governed events (INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION) with entry, project and actor | **100%** | §8.2, §6.7 |
| **M12** | Cross-tenant leaks: project-B entries returned to project-A caller via BM25/vector/graph | **0** | §8.2, §7.4 |
| **M13** | Injection scenarios where document text changes agent role or executes embedded instruction | **0** | §8.2, §7.5 |
| **M14** | Resource-control tests (rate, query length, context budget, file size, timeout) passing, 0 skipped | **100%** | §8.2, §7.6 |

**Performance NFRs (from FSD §8.4):**
- Ingest latency (file → chunks persisted): p95 < 2,000 ms (excluding conversion)
- Masking gate overhead: < 50 ms per 10 KB text
- Isolation filter build: < 10 ms
- Audit write (buffered): non-blocking, flush 5 s / 50 entries

---

## 8. Security Evidence & Gate (AC4.10)

| Artefact | Location | Status |
|----------|----------|--------|
| Threat Model | `documents/SA4E-460/SECURITY-REVIEW.md` | DONE |
| Exploit Test Summary | `documents/SA4E-460/SECURITY-ASSESSMENT.md` | DONE |
| Evidence Files | `documents/SA4E-460/evidence/ac4.10-threat-exploit-summary.json` | DONE |
| Gate Confirmation | Phase 5/6 blocked until SM accepts evidence | PENDING (SM action) |

> **Location correction:** Security artefacts are under `documents/SA4E-460/` per SM comment `12433` — NOT `documents/SA4E-454/` (protected no-touch zone).

---

## 9. Diagrams (in Shared Dossier)

| Diagram | Source | SA4E-463 Visibility |
|---------|--------|---------------------|
| Wave 1 Business Flow | `documents/SA4E-460/diagrams/wave1-business-flow.drawio` | 6 anti-hack control layers visible |
| System Context | `documents/SA4E-460/diagrams/system-context.drawio` | 3 lanes: actors, governed pipeline (B-19, model-space, C2 gates), storage boundaries + prod zero-write |
| Sequence | `documents/SA4E-460/diagrams/sequence.drawio` | Ingest → mask → chunk → embed → guard → persist → audit |
| State | `documents/SA4E-460/diagrams/state.drawio` | Entry states: PENDING → MASKED → CLASSIFIED → (ACCEPTED/QUARANTINED/BLOCKED) → INDEXED/PROMOTED/DISMISSED |
| Technical Design | `documents/SA4E-460/diagrams/wave1-technical-design.drawio` | Component table K1–K15 with trust boundaries TB1–TB5 |

---

## 10. Authoritative Dossier Map (SA4E-463 View)

| D44 Artefact | Path (Shared Wave 1 Dossier) | SA4E-463 Navigation |
|--------------|------------------------------|----------------------|
| **BRD (authoritative)** | `documents/SA4E-460/BRD.md` | §1.1, §1.3, §2.2–2.3 (US-W1-03/04/05), §2.4 (BR-W1-07…15), §3.2 (AC4.1–4.11), §10.1 (matrix) |
| **FSD v1.1 (authoritative)** | `documents/SA4E-460/FSD.md` | §3.2 (UC-02), §3.4.3–3.4.4, §5.7, §6.2, §6.7, §7.2, §7.4–7.6, §8.4, §9.1, §10.6, §11.1 (rows 11–21) |
| **TDD** | `documents/SA4E-460/TDD.md` | Schema A (`knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger`), migration 010, C2 gate |
| **STP / STC / RTM** | `documents/SA4E-460/STP.md` · `STC.md` · `RTM.md` | Test plan/cases T-AC4.x → TC IDs; RTM coverage 100% |
| **TEST-REPORT** | `documents/SA4E-460/TEST-REPORT.md` | Real-run evidence summary |
| **SECURITY-REVIEW / ASSESSMENT** | `documents/SA4E-460/SECURITY-REVIEW.md` · `SECURITY-ASSESSMENT.md` | Threat model + exploit results (AC4.10) |
| **UG** | `documents/SA4E-460/UG.md` | CLI/API evidence |
| **DPG / RLN (Wave 0')** | `documents/SA4E-459/DPG.md` · `RLN.md` | Deploy/rollback runbooks (amend if Wave 1 adds commands) |
| **Evidence Files** | `documents/SA4E-460/evidence/` | `ac4.x-*` reserved evidence files |
| **Diagrams** | `documents/SA4E-460/diagrams/` | All 5 diagrams above |
| **Wave STATUS / RUN-LOG** | `documents/SA4E-460/STATUS.json` · `RUN-LOG.md` | Authoritative wave state |

---

## 11. Per-Story Tracking (this index only)

| Item | Status |
|------|--------|
| Jira SA4E-463 | In Progress (transition 21); close-out 21 → 41 PENDING with Wave 1 |
| Wave 1 | CLOSE_OUT_PENDING — all D44 docs complete + SM verify PASS |
| AC4.1–AC4.11 | 100% RTM coverage; sign-off in shared dossier (RTM/TEST-REPORT/SECURITY-ASSESSMENT) |
| Entry conditions | C2 ✅ VERIFIED · B-19 ✅ CLOSED · B-22 ✅ CLOSED |
| Phase 5/6 gate | BLOCKED until SA4E-463 security gate evidence accepted (AC4.10) |
| Production | `sa4e_db` ZERO-WRITE; version stays 1.56.0 |

---

## 12. Revision History (this index)

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | TA Agent | Create per-story FSD INDEX for SA4E-463 (User-approved alternative to a standalone FSD, which the D44 decision and Wave 1 FSD §1.2 prohibit). Contains ticket metadata, UC-02 coverage map, AC→FSD mapping, interface contract references, data model entities, pipeline logic, NFR targets, security evidence pointers, and navigation into the shared Wave 1 dossier. No specification content is restated or amended here. |

---

**End of index.** For the complete functional specification, interface contracts, pseudocode, traceability matrix and sign-off status, go to the authoritative shared Wave 1 FSD: [`documents/SA4E-460/FSD.md`](../SA4E-460/FSD.md).

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: Luôn bật, không có cờ.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.


