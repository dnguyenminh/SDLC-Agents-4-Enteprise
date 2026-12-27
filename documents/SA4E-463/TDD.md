# Technical Design Document (TDD) — INDEX / POINTER DOCUMENT

## SDLC-Agents-4-Enterprise — SA4E-463: [Phase 4] Anti-Hack Hardening

> **⚠️ This file is an INDEX, not a standalone technical design.**
>
> Per the **D44 decision (User, 2026-12-18)**, Wave 1 of Epic `SA4E-459` is delivered as **one shared D44 document/evidence set** for `SA4E-460` + `SA4E-463`. The **authoritative TDD is [`documents/SA4E-460/TDD.md`](../SA4E-460/TDD.md)** (v1.0 · 2026-12-18 · commit `c1970267` · KB `659839` · 516+ lines · schema option A APPROVED · C2/B-19/B-22 closure · H6 non-exposure · 2 High discrepancies in `DISCREPANCY.md` · SM verify PASS).
>
> The Wave 1 TDD states explicitly (§1.1): *"This TDD turns the signed BRD/FSD into an implementable design for both stories. `SA4E-460` owns grounded chunking and one vector per chunk; `SA4E-463` consumes that chunk identity to mask, quarantine, isolate and attribute data."* There is no separate TDD for SA4E-463 in Wave 1.
>
> **This index was created on 2026-12-22** (aligned with the per-story BRD/FSD index creation). Its purpose is per-story navigation for SA4E-463: ticket metadata, coverage map linking AC4.x to TDD sections, technical controls, interface contracts, data model entities, pipeline control points, NFR targets, security artefacts location, diagram references, and pointers into the shared dossier. **It does not restate, amend or extend any design.** All technical content, schemas, DDL, class design, and sign-offs live in the shared Wave 1 TDD. If this index and the shared dossier ever diverge, **the shared dossier wins**.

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
| Author of this index | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Index — points to the authoritative Wave 1 TDD |
| Authoritative TDD | `documents/SA4E-460/TDD.md` (v1.0 · commit `c1970267` · KB `659839`) |

---

## 1. Introduction

### 1.1 D44 Context and Wave 1 Status

SA4E-463 is the **Anti-Hack Hardening** story of Wave 1. It shares the entire Wave 1 technical design with SA4E-460 (Grounded Chunking + Per-Chunk Embedding) under the D44 decision: one design, one evidence set, one close-out.

**Wave 1 current status (2026-12-21, per `documents/SA4E-460/STATUS.json`):**
- All D44 documents complete and SM-verified: BRD, FSD v1.1, **TDD**, STP, STC, RTM, TEST-REPORT, SECURITY-REVIEW, SECURITY-ASSESSMENT, UG, DPG/RLN (shared from Wave 0')
- RTM coverage for AC4.1–AC4.11: **100%** (each AC has mapped test cases)
- Phase: **CLOSE_OUT_PENDING** — awaiting DOCX export, Jira attachments, transitions to Done, Epic status update
- Production: `sa4e_db` remains **ZERO-WRITE** for vector/KB data; version locked at `1.56.0`

### 1.2 SA4E-463 Role in the Shared Design

The shared TDD (§1.1) states: *"SA4E-460 owns grounded chunking and one vector per chunk; SA4E-463 consumes that chunk identity to mask, quarantine, isolate and attribute data."*

SA4E-463 owns or co-owns these design concerns within the shared TDD:
- **B-19 masking gate** (§2.4, §7.2) — mandatory `detect → mask → embed → persist` at 4 call sites
- **B-22 actor-attributed audit** (§2.5, §7.3) — non-null `actor` + `actor_source` on every governed event
- **Quarantine/Trust tier** (§2.2, §5.2, §5.3) — `TrustTierClassifier`, `QuarantineService`, `knowledge_quarantine` entity
- **Isolation contract & H6 non-exposure** (§2.1, §3.7, §7.4) — fail-closed BM25/graph, vector path unexposed
- **Guardrail contract** (§7.5) — ingest-side system-prompt assertion + context delimiters; answer-side DEFERRED
- **Resource controls** (§7.6) — rate limit, query-length cap, context budget, file-size limit, conversion timeout
- **C2 controlled migration** (§4.6) — migration 010, schema ledger, read-only boot reconciliation
- **Security evidence & gate (AC4.10)** — threat model + exploit summary under `documents/SA4E-460/`

---

## 2. Coverage Map — UC-02 + Supporting Sections

The authoritative TDD implements SA4E-463 entirely through the **Wave 1 governed pipeline** and the **security design sections**. Below is the per-story navigation map:

| TDD Section | Title | SA4E-463 Content |
|-------------|-------|------------------|
| **§2.1–2.3** | System Architecture & Governed Flow | Components K1–K15; 10-step governed pipeline with SA4E-463 control points (masking, trust classification, model-space guard, audit) |
| **§2.4** | B-19 Call-Site Map | 5 call sites requiring masking wiring changes (`crud-ingest`, `crud-ingest-file`, `code-summary`, `vector-writer`, `search-log`) |
| **§2.5** | B-22 Actor Flow | `ActorResolver` (explicit → session → `system` sentinel); `GovernedAuditWriter` |
| **§3.1–3.5** | API/CLI Contracts | 14 MCP/HTTP/CLI contracts (ingest, search, stats, health, quarantine, audit, C2 CLI) |
| **§3.7** | H6 Non-Exposure Proof | 8 read surfaces verified as NOT reaching vector scoring |
| **§4.1–4.4** | Database Design — Schema A | `knowledge_chunk`, `knowledge_chunk_vector` (0..1), `knowledge_quarantine`, `kb_schema_ledger`; PostgreSQL + SQLite DDL |
| **§4.5** | Additive B-22 Columns | `memory_audit` + `search_log` new columns (`project_id`, `actor`, `actor_source`, `scope`, `entry_id`) |
| **§4.6** | Migration 010 & C2 Execution | Controlled transaction, ledger row, read-only boot reconciliation, HNSW reindex post-load |
| **§5.1–5.4** | Class & Module Design | Package structure (`chunking/`, `security/`, `vector/chunk/`, `migrations/`); 8 key interfaces; DI & error hierarchy |
| **§6.1–6.2** | Integration & Transaction Boundaries | ONNX, PostgreSQL/SQLite, converter, JWT; 4 transaction patterns |
| **§7.1** | Roles & Authorization | 5 roles (curator, consumer, reviewer, DBA, boot) with permitted/forbidden matrix |
| **§7.2** | B-19 Pre-Embed Masking Gate | 10 obligations (primitive identity, mandatory order, failure mode, stored body, search query, audit, cache, existing entry vector, proof) |
| **§7.3** | B-22 Actor-Attributed Audit | 7 attribute rules for every governed operation |
| **§7.4** | Isolation Contract | `IsolationLayer.buildReadFilter`, `validateReadAccess`, fail-closed (`1=0`), H6 handoff |
| **§7.5** | Guardrail Contract (AC4.1/AC4.2) | Ingest-side delivered; answer-side DEFERRED to Wave 4 (`SA4E-462`) |
| **§7.6** | Resource Controls | Rate limit, query length, context budget, file size, timeout, allowlisted roots |
| **§8–9** | Performance & Observability | NFR targets M9–M14, latency budgets, logging/metrics standards |

---

## 3. Technical Controls Map — AC4.x → Technical Components

| AC | Control Area | TDD Component(s) | Key Design Decision |
|----|--------------|------------------|---------------------|
| **AC4.1** | Prompt injection — ingest side | §2.3 step 2 (system-prompt assertion), §2.3 step 3 (context delimiters), §7.5 (guardrail contract) | Data never becomes instruction; chunks carry source label + hash |
| **AC4.2** | Output validation | §7.5 (answer-side DEFERRED to `SA4E-462`, Wave 4) | Wave 1 supplies labelled, delimited, hashed context contract only |
| **AC4.3** | Secret/PII masking (B-19) | §2.4 (call-site map), §7.2 (masking gate), §4.3 DDL (`masked` column + CHECK) | `detect → mask → embed → persist` at 4 sites; fail closed; scan 5 surfaces |
| **AC4.4** | Quarantine / block | §2.3 step 5 (trust classification), §4.3 (`knowledge_quarantine`), §5.3 (`QuarantineService`) | Unchecked entry never searchable; suspicious → hold; blocked → evidence |
| **AC4.5** | Provenance + idempotency | §4.2 (entity invariants: `content_hash`, `ingested_at`, `actor`), §5.3 (`ChunkVectorWriter` UPSERT) | Complete at chunk/vector level; replacement idempotent by `(entry_id, chunk_index)` |
| **AC4.6** | Tenant isolation | §3.7 (H6 proof), §7.4 (isolation contract), §4.7 (query patterns + indexes) | BM25+graph closed & tested; vector path H6 NON-EXPOSURE; handoff C4/B-20 to Wave 2 |
| **AC4.7** | Model-space guard (reindex) | §2.3 step 8 (model-space guard), §4.3 (`knowledge_chunk_vector` provenance), §5.3 (`ChunkModelSpaceGuard`) | 384-dim ONNX only; mismatch → quarantine, 0 vectors, never scored; reindex on backend change |
| **AC4.8** | Audit trail (B-22) | §2.5 (actor flow), §4.5 (additive columns), §7.3 (audit rules), §3.5 (audit read API) | Every governed event: `entry_id`/`chunk_id`, `project_id`, non-null `actor`, `actor_source` |
| **AC4.9** | Resource controls | §7.6 (controls), §3.2 (ingest limits), §3.3 (search limits), §5.4 (DI timeouts) | Active & verifiable: rate, query length, context budget, file size, conversion timeout |
| **AC4.10** | Security evidence & gate | §7.2 proof obligation, §8 (NFR targets M9–M14) | Threat model + exploit summary at `documents/SA4E-460/SECURITY-REVIEW/ASSESSMENT.md` |
| **AC4.11** | Unit + security tests | §5.4 (error hierarchy), §10 (dual-engine parity), §9.1 (error matrix) | Every AC + boundary (path traversal, base64 injection, redirect) has automated coverage |

---

## 4. Interface Contracts — 12 ICs Directly Exercised by SA4E-463

From the shared FSD §3.6 (42 ICs), the contracts below are the primary surfaces for SA4E-463 anti-hack controls:

| IC | Transport / Method | Endpoint / Tool | SA4E-463 Role |
|----|-------------------|-----------------|---------------|
| **IC-01** | MCP call | `mem_ingest_file` | Primary governed ingest entry — path safety, size limit, conversion timeout, masking gate (B-19), trust tier, quarantine, audit actor (B-22) |
| **IC-02** | CLI | `kb:chunk:stats` | Chunk/vector counters, quarantine counts, model distribution |
| **IC-03** | CLI | `kb:vector:plan` | C2 deploy gate — PLAN phase (zero writes) |
| **IC-04** | CLI | `kb:vector:apply` | C2 deploy gate — APPLY phase (migration + ledger, one TX) |
| **IC-05** | CLI | `kb:vector:health` | Health reconciliation — ledger vs live schema verdict |
| **IC-06** | MCP call | `mem_search` | BM25/graph search with isolation filter, rate limit, query-length cap, audit actor |
| **IC-07** | MCP call | `mem_get` | Entry retrieval with chunk metadata; isolation filter, audit actor |
| **IC-08** | CLI | `kb:audit:read` | Project-scoped audit trail readback |
| **IC-09** | CLI | `kb:quarantine:list` | Quarantine entries with reviewer actions |
| **IC-10** | CLI | `kb:quarantine:promote` | Promote quarantined entry → re-runs governed pipeline |
| **IC-11** | CLI | `kb:quarantine:dismiss` | Dismiss quarantined entry + reviewer audit |
| **IC-12–IC-20** | Internal pipelines | — | Chunking, embedding, model-space guard, vector write, idempotent cleanup, trust classification, masking, audit write, search-log write |

> **Full contract table** (request/response schemas, headers, error codes, auth): `documents/SA4E-460/FSD.md` §3.6 (IC-01…IC-42).

---

## 5. Data Model Entities — 5 Entities with SA4E-463 Significance

Logical entities from FSD §4 / TDD §4.2 where SA4E-463 owns fields, constraints, or invariants:

| Entity | TDD Section | SA4E-463 Fields / Constraints |
|--------|-------------|-------------------------------|
| **`knowledge_chunk`** | §4.2, §4.3 DDL | `tier` (trust tier), `project_id` (isolation key), `content_hash` (provenance), `token_count` (masked text), `actor` + `actor_source` (B-22), `trust_tier` (trusted/unverified/suspicious), `quarantine_state` (none/quarantined/blocked), `masked` (CHECK = TRUE), 11 mandated metadata fields |
| **`knowledge_chunk_vector`** | §4.2, §4.3 DDL | **0..1 per chunk** (DISC-2): exactly 1 for published chunks, 0 for quarantined/blocked/model-mismatched; provenance: `model_id`, `dimensions` (CHECK = 384), `backend_kind` (CHECK = 'onnx'), `content_hash`, `needs_reindex`, `actor` + `actor_source` |
| **`knowledge_quarantine`** | §4.2, §4.3 DDL, §5.7 | `entry_id`, `chunk_id`, `project_id`, `state` (quarantined/blocked), `reason_code` (masked), `trust_tier`, `actor` + `actor_source`, `reviewed_by`, `reviewed_at`, `resolution` (promoted/dismissed); no searchable row while open |
| **`memory_audit`** | §4.2, §4.5, §7.3 | **B-22 additive columns**: `project_id` (NOT NULL), `actor` (NOT NULL), `actor_source` (explicit/session/sentinel), `scope`, `entry_id`; `operation` enum includes INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION/QUARANTINE/PROMOTE/DISMISS/BLOCK/REINDEX; `details` redacted |
| **`search_log`** | §4.2, §4.5, §7.2 | **B-22 + B-19 additive columns**: `project_id`, `actor`, `actor_source`, `scope`, `entry_id`; `query` stores **masked** query text; scanned for raw secrets (M9 target 0) |
| **`kb_schema_ledger`** | §4.2, §4.3 DDL, §4.6 | C2 gate: `version` (9, 10), `name`, `applied_at`, `applied_by`, `backup_ref`, `statement_count`, `checksum` (sha256); one row per controlled version |

> **Cardinality note (DISC-2):** `knowledge_chunk_vector` is **0..1 per chunk**, not 1..1. A quarantined, blocked or model-mismatched chunk has **zero** vector rows. Critical for AC4.4 and AC4.7.

---

## 6. Processing Logic — End-to-End Pipeline with SA4E-463 Control Points

Normative pipeline (shared by UC-01 and UC-02) with SA4E-463 control points highlighted (from TDD §2.3 / FSD §6.1):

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

**Key SA4E-463 invariants:**
- Masking happens **before** chunking and embedding (B-19 gate)
- Only **masked text** is stored in `knowledge_chunk.body` and hashed for provenance
- Trust classification consumes masked text — distinct from sensitivity classifier (DISC-1)
- Model-space guard validates **before** any vector write; mismatch → quarantine, zero vectors
- All state changes + audit + search-log in **one transaction** (B-22)
- Vector read path **never reached** in Wave 1 (H6 NON-EXPOSURE)

---

## 7. NFR Targets — M9–M14 (Quantified)

From TDD §8 / FSD §8.4 / BRD §8:

| Metric | Definition | Target | TDD Section |
|--------|------------|--------|-------------|
| **M9** | Secret/PII scan findings in chunk vector payloads, search_log, semantic cache, audit log | **0** | §7.2 (proof obligation: scan 5 surfaces) |
| **M10** | Quarantined/blocked entries with an actor-attributed audit row | **100%** | §7.3 (B-22 audit rules) |
| **M11** | Governed events (INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION) with entry, project and actor | **100%** | §7.3 (attribute rules) |
| **M12** | Cross-tenant leaks: project-B entries returned to project-A caller via BM25/vector/graph | **0** | §7.4 (isolation contract), §3.7 (H6 proof) |
| **M13** | Injection scenarios where document text changes agent role or executes embedded instruction | **0** | §7.5 (guardrail contract), §2.3 steps 2–3 |
| **M14** | Resource-control tests (rate, query length, context budget, file size, timeout) passing, 0 skipped | **100%** | §7.6 (controls), §3.2–3.3 (limits) |

**Performance NFRs (TDD §8):**
- Ingest latency (file → chunks persisted): p95 < 2,000 ms (excluding conversion)
- Masking gate overhead: < 50 ms per 10 KB text
- Isolation filter build: < 10 ms
- Audit write (buffered): non-blocking, flush 5 s / 50 entries

---

## 8. Security Artefacts Location — `documents/SA4E-460/`

**Location correction (per SM comment `12433`):** All security artefacts for SA4E-463 live under **`documents/SA4E-460/`**, NOT `documents/SA4E-454/` (the Jira DoD wording pointing at SA4E-454 is invalid — that location is a protected, no-touch zone).

| Artefact | Location | Status |
|----------|----------|--------|
| Threat Model | `documents/SA4E-460/SECURITY-REVIEW.md` | DONE |
| Exploit Test Summary | `documents/SA4E-460/SECURITY-ASSESSMENT.md` | DONE |
| Evidence File | `documents/SA4E-460/evidence/ac4.10-threat-exploit-summary.json` | DONE |
| Gate Confirmation | Phase 5/6 blocked until SM accepts evidence | PENDING (SM action) |

---

## 9. Diagram References (in Shared Dossier)

All diagrams are in `documents/SA4E-460/diagrams/` and referenced from the shared TDD:

| Diagram | Source File | SA4E-463 Visibility |
|---------|-------------|---------------------|
| **Wave 1 Technical Design** | `wave1-technical-design.drawio` / `.png` | Component table K1–K15 with trust boundaries TB1–TB5; masking, trust, model-space, isolation, audit, C2 highlighted |
| **System Context** | `system-context.drawio` / `.png` | 3 lanes: actors, governed pipeline (B-19, model-space, C2 gates), storage boundaries + prod zero-write |
| **Sequence** | `sequence.drawio` / `.png` | Ingest → mask → chunk → embed → guard → persist → audit (SA4E-463 control points visible) |
| **State Model** | `state.drawio` / `.png` | Entry states: PENDING → MASKED → CLASSIFIED → (ACCEPTED/QUARANTINED/BLOCKED) → INDEXED/PROMOTED/DISMISSED |
| **Wave 1 Business Flow** | `wave1-business-flow.drawio` / `.png` | 6 anti-hack control layers visible (path safety → masking → trust → model-space → isolation → audit) |

---

## 10. Authoritative Dossier Map — Navigation

| D44 Artefact | Path (Shared Wave 1 Dossier) | SA4E-463 Navigation |
|--------------|------------------------------|----------------------|
| **BRD (authoritative)** | `documents/SA4E-460/BRD.md` | §1.1, §1.3 (B-19/B-22), §2.2–2.3 (US-W1-03/04/05), §2.4 (BR-W1-07…15), §3.2 (AC4.1–4.11), §10.1 (matrix) |
| **FSD v1.1 (authoritative)** | `documents/SA4E-460/FSD.md` | §3.2 (UC-02), §3.4.3–3.4.4, §5.7, §6.2, §6.7, §7.2, §7.4–7.6, §8.4, §9.1, §10.6, §11.1 (rows 11–21) |
| **TDD (authoritative)** | `documents/SA4E-460/TDD.md` | §1–2 (architecture), §2.3–2.5 (pipeline + B-19/B-22), §3 (API/CLI), §4 (schema A, migration 010, C2), §5 (classes), §6 (integration), §7 (security), §8–9 (NFR/observability) |
| **STP / STC / RTM** | `documents/SA4E-460/STP.md` · `STC.md` · `RTM.md` | Test plan/cases T-AC4.x → TC IDs; RTM coverage 100% |
| **TEST-REPORT** | `documents/SA4E-460/TEST-REPORT.md` | Real-run evidence summary |
| **SECURITY-REVIEW / ASSESSMENT** | `documents/SA4E-460/SECURITY-REVIEW.md` · `SECURITY-ASSESSMENT.md` | Threat model + exploit results (AC4.10) |
| **UG** | `documents/SA4E-460/UG.md` | CLI/API evidence |
| **DPG / RLN (Wave 0')** | `documents/SA4E-459/DPG.md` · `RLN.md` | Deploy/rollback runbooks (amend if Wave 1 adds commands) |
| **Evidence Files** | `documents/SA4E-460/evidence/` | `ac4.x-*` reserved evidence files |
| **Diagrams** | `documents/SA4E-460/diagrams/` | All 5 diagrams above |
| **Wave STATUS / RUN-LOG** | `documents/SA4E-460/STATUS.json` · `RUN-LOG.md` | Authoritative wave state and coordination log |

---

## 11. Per-Story Tracking (this index only)

| Item | Status |
|------|--------|
| Jira SA4E-463 | In Progress (transition 21); close-out 21 → 41 PENDING with Wave 1 |
| Wave 1 | CLOSE_OUT_PENDING — all D44 docs complete + SM verify PASS |
| AC4.1–AC4.11 | 100% RTM coverage; sign-off in shared dossier (RTM/TEST-REPORT/SECURITY-ASSESSMENT) |
| Entry conditions | C2 ✅ VERIFIED (residual B-28 → Wave 6) · B-19 ✅ CLOSED · B-22 ✅ CLOSED |
| Phase 5/6 gate | BLOCKED until SA4E-463 security gate evidence accepted (AC4.10) |
| Production | `sa4e_db` ZERO-WRITE; version stays 1.56.0 |

---

## 12. Revision History (this index)

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Create per-story TDD INDEX for SA4E-463 (aligned with BRD/FSD index creation). Contains ticket metadata, coverage map, AC→technical controls mapping, 12 interface contracts, 5 data model entities, pipeline logic with SA4E-463 control points, NFR targets M9–M14, security artefacts location correction, diagram references, and navigation into the shared Wave 1 TDD. No design content is restated or amended here. |

---

**End of index.** For the complete technical design, schemas, DDL, class interfaces, pipeline logic, security design, and sign-off status, go to the authoritative shared Wave 1 TDD: [`documents/SA4E-460/TDD.md`](../SA4E-460/TDD.md).

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/security/* (IngressScanner, SuspiciousContentDetector, OutputGuard, RateLimiter, QuarantineService, TrustTierClassifier, GovernedMasker, GovernedAuditWriter), M/masking/maskers/ContentMasker.ts, M/dispatchers/search-guard.ts` (`M/` = `backend/src/modules/memory/`).
- Wave C: SuspiciousContentDetector + base64 (72b75e0b). Wave D: sửa che khóa trên phát hiện chồng nhau (17d28922).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

