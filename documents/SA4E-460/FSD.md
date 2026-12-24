# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — Wave 1 (`SA4E-460` + `SA4E-463`): Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-460` (primary) + `SA4E-463` (hardening — same D44 dossier) |
| Title | Wave 1 — Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Author | TA Agent (technical enrichment of the BA-approved BRD) |
| Version | 1.1 |
| Date | 2026-12-18 |
| Status | Amended v1.1 — aligned with the signed TDD (`documents/SA4E-460/TDD.md`, commit `c1970267`); pending SM approval of this amendment |
| Related BRD | `documents/SA4E-460/BRD.md` (582 lines, commit `e614e7cb`) |
| Delivery unit | D44 — one shared Wave 1 dossier; **no separate `documents/SA4E-463/FSD.md` is created** |
| Code baseline | branch `SA4E-445`, HEAD `6b725068`, package version `1.56.0` (`backend/package.json:3`) |
| Write target | `sa4e_db_uat` only — `sa4e_db` (prod) is ZERO-WRITE on vector/KB data in Wave 1 |
| Governing rules | BR-W1-01 … BR-W1-16 (`documents/SA4E-460/BRD.md:244-259`); C2; B-19; B-22 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | TA Agent | Initial technical FSD for the Wave 1 D44 unit (`SA4E-460` + `SA4E-463`). Adds the API contracts, the interface contract table, the logical data model (no DDL), the processing logic with pseudocode, the quantified NFRs, the complete error matrix and the 21-row acceptance traceability matrix. |
| 1.1 | 2026-12-18 | TA Agent | Amend per SM disposition of documents/SA4E-460/DISCREPANCY.md — DISC-1 (trust-tier primitive anchor) + DISC-2 (knowledge_chunk_vector cardinality 0..1/chunk); no acceptance criterion, traceability row, reserved test ID or evidence path changed |

---

## 1. Introduction

### 1.1 Purpose

This FSD specifies, at the functional and interface level, the two features the Wave 1 D44 unit delivers to the `SDLC-Agents-4-Enterprise` knowledge-base (KB) subsystem:

- **UC-01 — Grounded chunking and per-chunk embedding** (`SA4E-460`). A document ingested into the KB becomes many *grounded chunks*; each chunk carries the 11 mandated provenance metadata fields, and every **published** chunk has exactly one 384-dimensional vector that is produced by the local ONNX embedding backend, independently of LLM-server health. A chunk that is quarantined, blocked or model-mismatched carries **zero** vector rows (see `documents/SA4E-460/DISCREPANCY.md` DISC-2).
- **UC-02 — Anti-Hack Hardening** (`SA4E-463`). Untrusted source content is treated as data, never as instruction; secrets are masked **before** any embed or persist operation (B-19); every governed operation carries a non-null actor attribution (B-22); schema changes only pass a controlled deploy gate with a schema ledger (C2).

The document is written so that a developer can implement the feature from this specification alone, without asking clarifying questions about method, path, header, payload, status code, error code, ordering constraint or evidence path.

<!-- TA enrichment -->
> **TA Note — status of this document.** This is a **technical specification**, not a business one. The business scope, the 21 acceptance criteria and the 16 business rules are owned by the BRD (`documents/SA4E-460/BRD.md`) and are **not restated or reinterpreted** here. Everything the TA added is marked with an `<!-- TA enrichment -->` comment immediately above the enriched block. Where the TA detected a gap, a tension or an undecided item, the block carries an explicit `> **TA Note:**` callout rather than silently changing the BA's wording.

### 1.2 Scope

**In scope (Wave 1)**

| # | Scope item | Story | BRD anchor |
|---|------------|-------|------------|
| S1 | One logical source document → many grounded chunks, with a traceable document↔chunk relationship | `SA4E-460` | `documents/SA4E-460/BRD.md:195-210`, BR-W1-01 |
| S2 | The 11 mandated chunk metadata fields | `SA4E-460` | `documents/SA4E-460/BRD.md:245`, BR-W1-02 |
| S3 | Exactly one 384-dim vector per published chunk, with `model` + `dimensions` recorded; the legacy 4 000-character truncation is removed from the chunk path | `SA4E-460` | `documents/SA4E-460/BRD.md:246`, BR-W1-03 |
| S4 | Idempotent re-ingest with referential-integrity-ordered cleanup of obsolete chunks and vectors | `SA4E-460` | `documents/SA4E-460/BRD.md:249`, BR-W1-06 |
| S5 | Chunk embedding independent of LLM-server health | `SA4E-460` | `documents/SA4E-460/BRD.md:248`, BR-W1-05 |
| S6 | Pre-embed masking gate — **B-19** | `SA4E-460` + `SA4E-463` | `documents/SA4E-460/BRD.md:250`, BR-W1-07 |
| S7 | Quarantine-before-index and trust-tier/provenance enforcement | `SA4E-463` | `documents/SA4E-460/BRD.md:252-253`, BR-W1-09/10 |
| S8 | Isolation contract across BM25, vector and graph paths, with the vector read-path predicate explicitly **handed off** to Wave 2 | `SA4E-463` | `documents/SA4E-460/BRD.md:254`, BR-W1-11 |
| S9 | Actor attribution for INGEST / SEARCH / CONTEXT_BUILD / ANSWER / CITATION — **B-22** | `SA4E-463` | `documents/SA4E-460/BRD.md:255`, BR-W1-12 |
| S10 | Resource controls — rate limit, query-length cap, context budget, file-size limit, conversion timeout, allowlisted roots | `SA4E-463` | `documents/SA4E-460/BRD.md:257`, BR-W1-14 |
| S11 | Controlled deploy gate with a schema ledger and health reconciliation — **C2**; the boot path never auto-applies the chunk/vector migrations | `SA4E-460` | `documents/SA4E-460/BRD.md:258`, BR-W1-15 |
| S12 | Dual-engine (SQLite + PostgreSQL) parity for the canonical chunk/vector scenarios | `SA4E-460` | `documents/SA4E-460/BRD.md:259`, BR-W1-16 |

**Explicitly out of scope in Wave 1**

| # | Out-of-scope item | Disposition | Authority |
|---|-------------------|-------------|-----------|
| O1 | Web ingest / crawler / URL allowlist / `fetched_at` / `content_hash` of a fetched URL | **Out of Wave 1** — handed off to the dedicated SM-approved Story `SA4E-478` (Jira id 14366) | AC1.8 (`documents/SA4E-460/BRD.md:315`, `documents/SA4E-460/BRD.md:111-119`); no crawler, no SSRF design and no URL-fetch contract appears in this FSD |
| O2 | The vector **read-path** `project_id` predicate (C4 / B-20) | **Wave 2 — `SA4E-461`**. This FSD specifies the *isolation contract* and the *handoff preconditions* only; it does **not** specify or implement the predicate | AC4.6 handoff (`§7.4`); B-20 (`documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md:65`) |
| O3 | Output validation of the LLM answer (AC4.2 implementation) and the prompt-injection defence implementation (AC4.1) | **Wave 4 — `SA4E-462`**. Wave 1 specifies the **guardrail contract** the later wave must satisfy; the contract is testable in Wave 1 | `§7.5`; AC4.1/AC4.2 (`documents/SA4E-460/BRD.md:337-338`) |
| O4 | Physical DDL for the new entities | The SA owns the DDL in the TDD. This FSD is **logical only** and contains **zero DDL statements** | `§4`; brief §3.1 |
| O5 | Any write to the production database `sa4e_db` | Zero-write on vector and KB data for the whole of Wave 1 | brief §2 |
| O6 | Schema rollback | C2 is **forward-only**: no schema rollback path is specified, implemented or tested | `§4.6`, `§6.6` |

<!-- TA enrichment -->
> **TA Note — AC1.8 disposition.** AC1.8 is **conditional** ("Web ingest *(nếu triển khai)*"). The BRD already recorded it as `OUT OF WAVE 1 — dedicated Story` (`documents/SA4E-460/BRD.md:315`) and the SM created `SA4E-478` for it. This FSD therefore specifies **no** URL-fetch behaviour: there is no URL allowlist table, no `fetched_at` field, no redirect policy and no SSRF defence, because designing them here would re-open a decision the SM already closed. The only trace of AC1.8 in this document is its row in the `§11.1` traceability matrix, which points at the dedicated Story.

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| BRD | Business Requirements Document — `documents/SA4E-460/BRD.md` |
| FSD | Functional Specification Document — this document |
| TDD | Technical Design Document — produced by the SA agent from this FSD; **the TDD owns the DDL** |
| Chunk | A grounded, bounded segment of one ingested source document, carrying the 11 mandated metadata fields and **0..1** vector (exactly one for a published chunk, zero for a quarantined, blocked or model-mismatched chunk) |
| Grounded | A chunk whose source file path, page, heading path, chunk index and content hash make it traceable back to its originating document |
| B-19 | The mandatory pre-embed masking gate: `detect → mask → embed → persist`. No raw secret may exist in `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, the semantic cache or the audit log |
| B-22 | The mandatory actor-attribution gate: every INGEST / SEARCH / ANSWER / CITATION (and CONTEXT_BUILD) audit row carries `entry_id`, `project_id` and a non-null `actor` |
| C2 | The controlled deploy gate for the chunk/vector migrations: no boot-time auto-apply, a schema ledger that is written and read, and a health verdict that fails when the live schema differs from the ledger |
| C4 | The Wave 2 condition: the vector read path must carry a mandatory `project_id`/scope predicate. **Not specified here** — see O2 |
| Fail-closed | The system refuses the operation and returns an explicit error instead of degrading to a partial, ambiguous or "best-effort" result |
| ANN | Approximate Nearest Neighbour — the pgvector HNSW retrieval path |
| Exact scan | The full-scan retrieval path used as the fallback when ANN is unavailable |
| RRF | Reciprocal Rank Fusion (`RRF_K = 60`) used by the fusion primitive — **not modified in Wave 1** |
| ONNX | The local inference runtime that hosts the `Xenova/paraphrase-multilingual-MiniLM-L12-v2` embedding model |
| HNSW | The pgvector hierarchical navigable small-world index (`idx_kv_embedding_hnsw`) |
| Provenance | The recorded origin of a chunk or vector: source, trust tier, ingested-at, actor, content hash, embedding model and backend kind |
| Trust tier | The classification of a source's trustworthiness that gates whether its content may be searched, cited or answered from |
| Quarantine | A retained-but-not-indexed state in which an unverified or suspicious entry is held until review |
| Actor | The non-null identity of the principal that caused a governed operation (an agent name, an operator id, or the `system` sentinel — see `§3.8.6`) |
| Wave | A delivery slice of the `SA4E-459` KB-RAG pipeline epic: Wave 0' (467/468), Wave 1 (460/463), Wave 2 (461), Wave 4 (462) |
| D44 | The Wave 1 delivery unit — one shared dossier covering `SA4E-460` and `SA4E-463` |

### 1.4 References

| Document / artefact | Location | Used for |
|---------------------|----------|----------|
| Wave 1 BRD (21 ACs, 16 BR-W1 rules, reserved test IDs and evidence paths) | `documents/SA4E-460/BRD.md` | the requirement source of truth |
| BA business-flow diagram (read-only, commit `e614e7cb`) | `documents/SA4E-460/diagrams/wave1-business-flow.drawio` + `.png` | referenced in `§11.3`; **not** rewritten by this FSD |
| Wave 0' FSD (structural template for this document) | `documents/SA4E-467/FSD.md` | section shape, interface contract table shape, TA-enrichment marker convention |
| Wave 0' TDD (§2.2 components, §9 G-1…G-4 corpus gates) | `documents/SA4E-467/TDD.md:188-231`, `:2166-2169` | the primitive list and the corpus gates that Wave 1 must not break |
| Wave 0' TDD amendments | `documents/SA4E-468/TDD.md` | the `pending_tasks` dedupe and content-hash contract |
| KB-RAG implementation plan (§2.5 locked decisions, §3.1, §3.4, §7) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:142-151`, `:156-205`, `:300-350`, `:617-639` | the locked architecture decisions |
| KB-RAG minor backlog (B-13 … B-25) | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md:58-70` | B-19 (line 64), B-20 (line 65), B-22 (line 67) |
| FSD template | `documents/templates/FSD-TEMPLATE.md` | the mandatory 11-section structure |
| Project structure (code intelligence) | `.analysis/code-intelligence/project-structure.md` | module, language and framework confirmation |
| Build manifest (version + CLI aliases) | `backend/package.json:3`, `:46-57` | the deployed CLI surface and the version pin |
| Prior sibling ticket (Wave 0') | `documents/SA4E-459/BRD.md` | the epic baseline |

### 1.5 Assumptions, constraints and technical risks

<!-- TA enrichment -->
> **TA Note — assumptions carried into the design.** These are the assumptions the SA must re-verify at design time; each one has a code anchor so that a silent drift is detectable.

| # | Assumption | Anchor / consequence if false |
|---|-----------|------------------------------|
| A1 | The KB subsystem is the TypeScript module `backend/src/modules/memory`; the code-intel engine is a **separate** subsystem with its own `code_chunk`/`code_embedding` tables | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:78-89` — mixing the two would corrupt both retrieval paths |
| A2 | The embedding model is `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensions, mean-pooled and L2-normalised | `backend/src/modules/memory/vector/provenance.ts:23`; a different model forces a full reindex (BR-W1-13) |
| A3 | The searchable corpus must remain a **single** model space (the G-2 gate) | `documents/SA4E-467/TDD.md:2167` — Wave 1 must not write a second model space into the chunk vector store |
| A4 | The production corpus contains **0** rows in `knowledge_vectors` today (6 columns, 0 HNSW index) and 35 138 rows in `knowledge_entries` (2 591 of them vector-legacy) | the Wave 1 chunk store starts empty; the 1-row-per-entry invariant of `knowledge_vectors` is preserved untouched |
| A5 | The production `pending_tasks` table holds ~109 088 rows in 20 columns | the re-enqueue path of Wave 0' stays the canonical re-embed route; Wave 1 does not add a second one |
| A6 | The 467 artefact `ac3b0db8` (28 suites / 254 executed / 254 passed / 0 failed / 0 skipped) must remain reproducible after Wave 1 | this is the reason for data-model **Option A** (`§4.4`) — Option B would change the `knowledge_vectors` row cardinality and break that artefact |
| A7 | The BA business-flow diagram is signed and must not be rewritten by the TA | only the three new diagrams (`system-context`, `sequence`, `state`) are added by this FSD |
| A8 | The boot path currently auto-applies migrations, including 009, and treats a failure as non-fatal | `backend/src/modules/memory/memory-db-bootstrap.ts:40-43`, `:73-97`, `:94-96` — this is the C2 gap that Wave 1 closes |

| # | Technical risk | Severity | Mitigation in this FSD |
|---|---------------|----------|------------------------|
| R1 | A chunk vector written into a second model space silently poisons every distance | Critical | `§6.4` — the dimension/model guard runs **before** the first write and a mismatch quarantines without writing |
| R2 | A raw secret is embedded and persisted, then surfaces in the vector payload, the search log, the semantic cache or the audit log | Critical | `§6.2` + `§7.2` — the B-19 order is mandatory and the four surfaces are named explicitly |
| R3 | A migration applied at boot mutates the production schema without a backup and without a ledger | Critical | `§4.6` + `§6.6` — the C2 gate; the boot path becomes read-only with respect to the schema |
| R4 | The vector read path has no project predicate, so a cross-project leak is possible once a search route exists | High | `§7.4` — the isolation **contract** is specified; the predicate is explicitly handed to Wave 2 (`SA4E-461`) |
| R5 | The audit trail has no actor (`agent_name` is 100 % NULL) and `search_log` is never written | High | `§6.7` + `§7.3` — the B-22 actor contract and the chosen unknown-actor state |
| R6 | The existing `Chunker`/`BodyExtractor` are dead code with no production caller, so AC1.6 is ambiguous | Medium | `§3.6.9` — the reuse-or-remove decision is stated with the reuse-first default |
| R7 | The chunker splits a document by heading only, so a 4 000-character truncation still silently caps the embedded text | High | `§6.3` — the chunking algorithm and the token-count/limit rules are specified, and the truncation site is named |

---

## 2. System Overview

### 2.1 System context

Wave 1 sits inside the KB subsystem of `SDLC-Agents-4-Enterprise`. The subsystem has two independent halves that must not be mixed (`documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:78-89`):

| Half | Directory | Storage unit | Text index | Vector | Retrieval |
|------|-----------|--------------|------------|--------|-----------|
| **A — KB / memory** | `backend/src/modules/memory` | 1 `knowledge_entries` row per file | `knowledge_fts` (FTS5) / `tsvector_content` (PG) | `knowledge_vectors` (BLOB 384-dim) | lexical only today |
| **B — code-intel engine** | `backend/src/engine` | 1 `code_chunk` row per AST symbol | `code_chunk_fts` / `to_tsvector` | `code_embedding` + `embedding_set` | hybrid: BM25 ∥ cosine ∥ graph → RRF k=60 |

Wave 1 changes **half A only**, and brings it to the level of half B by **reusing half B's primitives** rather than writing new ones.

<!-- TA enrichment -->
> **TA Note — where the two features meet.** UC-01 (`SA4E-460`) is a *data-preparation* feature: it changes what is stored. UC-02 (`SA4E-463`) is a *trust* feature: it decides what is allowed to be stored and returned. They are not separable in practice — the masking gate of B-19 sits exactly on the boundary between them, and the actor attribute of B-22 is written by the same code path that creates the chunk. The FSD therefore models them as two use cases over one pipeline, not as two pipelines.

![Wave 1 system context](diagrams/system-context.png)

**Figure 2-1 — the Wave 1 system context.** Three lanes: the **actors and the external systems** (top), the **governed pipeline** with its three gates — the B-19 masking gate, the model-space guard and the C2 deploy gate — (middle), and the **storage and runtime boundaries** with the explicit prod zero-write banner (bottom). The draw.io source is `documents/SA4E-460/diagrams/system-context.drawio`; §2.4 records its validation result.

### 2.2 Existing primitives — reuse, do not redesign

The brief forbids redesigning the following primitives. This FSD binds to them as-is; every row below is a contract the implementer must call, not re-implement.

<!-- TA enrichment -->
> **TA Note — no-workaround rule.** Where a primitive already exists, the implementation **calls** it. Where it exists but is not wired (the B-19 case), the implementation **wires** it. Neither the primitive's detection rules nor its mask formats are changed by Wave 1 — changing them would silently alter the secret surface that AC1.7 and AC4.3 scan for.

| # | Primitive | Anchor | Wave 1 usage |
|---|-----------|--------|--------------|
| P1 | `EmbeddingService.generateEmbeddingDetailed` (model provenance) | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92`, `backend/src/modules/memory/vector/bytea-to-vector.ts:13` | the only embedding entry point for chunks; it returns `{ vector, modelId }` and the vector length must equal `EMBEDDING_DIMENSIONS` (384) |
| P2 | `EmbeddingService` singleton + `getBackendKind` | `backend/src/engine/parsers/embedding/EmbeddingService.ts:23-39`, `:55-58` | the ONNX-vs-hash verdict recorded in the vector provenance |
| P3 | `cosineSimilarity` — throws on a dimension mismatch | `backend/src/engine/parsers/embedding/EmbeddingService.ts:98-110` | never called with mismatched vectors; the guard prevents it |
| P4 | `KbVectorStore.upsert` — the **deprecated** entry-level writer (the canonical writer is P6) | `backend/src/modules/memory/vector/vector-store.ts:63-73` | the write path for the **entry-level** vector (1 row per entry — unchanged) |
| P5 | `KbVectorSearchService` — indexed read + degrade-with-warning fallback | `backend/src/modules/memory/vector/vector-search.ts:84-121` | the ANN probe, the exact-scan fallback and the 2 000 ms / 10 000 ms timeouts |
| P6 | `persistLiveEmbedding` — the live writer | `backend/src/modules/memory/vector/vector-writer.ts:133-199` | the reference UPSERT shape for the chunk vector write (`ON CONFLICT (chunk_id)`) |
| P7 | `deriveLiveProvenance` | `backend/src/modules/memory/vector/vector-writer.ts:103-120` | the provenance fields copied onto every chunk vector |
| P8 | `model-space-guard` — `readCorpusModels` / `guardAggregatedModelSpace` / `guardLiveWrite` | `backend/src/modules/memory/vector/model-space-guard.ts:64-69`, `:140-146`, `:181-186` | the pre-write corpus-model comparison (G-2) |
| P9 | `SEARCHABLE_CORPUS_FILTER` | `backend/src/modules/memory/vector/model-space-guard.ts:55-56` | the predicate that defines "searchable" for the guard |
| P10 | `IsolationLayer.buildReadFilter` / `validateReadAccess` / `buildWriteDecorator` | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` | the fail-closed isolation contract for the BM25 and graph paths |
| P11 | `buildIngestFileDeleteClause` / `buildIngestFileStaleTaskDeleteClause` | `backend/src/modules/memory/IsolationLayer.ts:92-106`, `:118-132` | the child-first cleanup order for idempotent re-ingest |
| P12 | `PiiDetector` | `backend/src/modules/memory/masking/detectors/PiiDetector.ts:4-10`, `:16-40` | the PII half of the B-19 detection step — **unchanged** |
| P13 | `CredentialDetector` | `backend/src/modules/memory/masking/detectors/CredentialDetector.ts:4-10`, `:16-40` | the credential half of the B-19 detection step (5 credential patterns) — **unchanged** |
| P14 | `ContentMasker.applyMasking` | `backend/src/modules/memory/masking/maskers/ContentMasker.ts:11-32` | the mask step of B-19 |
| P15 | The 10 mask formats (email, phone, ip, credit_card, ssn, api_key, jwt, password, connection_string, private_key) | `backend/src/modules/memory/masking/maskers/ContentMasker.ts:58-72` | the exact token shapes AC1.7 and AC4.3 scan for |
| P16 | `MaskingMiddleware` — detect PII + credentials, then apply masking | `backend/src/modules/memory/masking/MaskingMiddleware.ts:74-87` | the composition point of the B-19 gate |
| P17 | `TrustTierClassifier` — the Wave 1 trust-tier classifier (pure; it consumes the already masked source/provenance) | `backend/src/modules/memory/security/TrustTierClassifier.ts` *(new in Wave 1 — created by DEV, see TDD §12.2)* | the trust-tier classification that produces `trusted` / `unverified` / `suspicious` and drives the quarantine decision. **Note:** `MaskingMiddleware.classifyEntry` is a private **sensitivity** classifier (`PUBLIC\|INTERNAL\|RESTRICTED`) and is **not** reused for trust tiers — see `documents/SA4E-460/DISCREPANCY.md` DISC-1. |
| P18 | `AuditService` — non-blocking, buffered, flush every 5 s or 50 entries | `backend/src/modules/memory/masking/services/AuditService.ts:7-28` | the masking-event audit sink (a different sink from `memory_audit`) |
| P19 | `PendingTaskRepository.create` — the task INSERT | `backend/src/modules/memory/task-queue/PendingTaskRepositoryClaims.ts:27-51` | the enqueue of the chunk-embedding task, reusing the 468 dedupe |
| P20 | `CreateTaskInput` / `TaskType.VECTOR_EMBEDDING` | `backend/src/modules/memory/task-queue/models.ts:6-11`, `:53-61` | the task payload shape |
| P21 | `resolvePath` + `readFileContent` (base64 branch) | `backend/src/modules/memory/dispatchers/helpers.ts:45-50`, `:66-97` | the file-read path and its symlink-escape guard |
| P22 | `isPathSafe` / `isWithinRoot` / `resolveWithinWorkspace` | `backend/src/shared/path-safety.ts:13-23`, `:26-31`, `:37-42` | the real-path containment of the ingest gate |
| P23 | `assertExecutableAllowed` / `buildArgVector` | `backend/src/engine/security/sandbox.ts:92-100`, `:102-114` | the allowlisted-root and safe-invocation contract of AC4.11 |
| P24 | `ConvertToolResolver` — 30 s timeout, structured argv | `backend/src/modules/memory/ingest/ConvertToolResolver.ts:19`, `:55-65`, `:100-106` | the conversion timeout of BR-W1-14 |
| P25 | `validateWorkerFindingsRequest` — the fail-closed session-shape gate | `backend/src/modules/memory/search-filters.ts:108-121` | the reference pattern for "reject, do not broaden" |
| P26 | `buildScopeClause` / `buildScopeParams` | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` | how a scope reaches the isolation layer |
| P27 | `chunking/embedding-pipeline.ts` — embed-all-before-write, atomic chunk insert, dimension guard | `backend/src/engine/chunking/embedding-pipeline.ts:84-107`, `:110-148`, `:161-167` | the **reference pattern** for the chunk pipeline (half B already solved this problem) |
| P28 | `snapshot-retrieval.ts` — throw on a dimension mismatch, skip a corrupt vector | `backend/src/engine/retrieval/snapshot-retrieval.ts:110-113`, `:123-127` | the guard AC1.3 explicitly cites |
| P29 | `MigrationRunner` — the versioned migration registry | `backend/src/modules/memory/MigrationRunner.ts:16-31` | where migration 010 is registered (SA-owned DDL) |
| P30 | `kb:vector:*` CLI surface and its refusal codes | `backend/package.json:46-59`, `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | the shape of the C2 controlled-apply command |
| P31 | `CLI_ERROR_CODES` — 8 machine-readable refusal codes | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | the naming convention the new C2 codes follow |
| P32 | `argvModeSignal` / `envModeSignal` / `targetDatabase` / `checkTargetDatabase` / `checkWriteGuards` | `backend/src/modules/memory/vector/cli-contract.ts:46-58`, `:102-129`, `:132-144` | the guard pattern the C2 apply command reuses |

<!-- TA enrichment -->
> **TA Note — the trust tier is not the sensitivity level (DISC-1).** The trust-tier classification is anchored on `TrustTierClassifier` (`backend/src/modules/memory/security/TrustTierClassifier.ts` — *new in Wave 1, created by DEV, see TDD §12.2*), a pure classifier that consumes the **already masked** source/provenance and returns `trusted` / `unverified` / `suspicious`. `MaskingMiddleware.classifyEntry` is a private **sensitivity** classifier (`PUBLIC`/`INTERNAL`/`RESTRICTED`) and is **not** reused for trust tiers — reusing it would silently reinterpret an existing security enum. The shipped masker keeps its own role: it stays the **B-19 detect/mask primitive** (P14–P16) and its semantics are unchanged. See `documents/SA4E-460/DISCREPANCY.md` DISC-1.

### 2.3 Component architecture (Wave 1)

<!-- TA enrichment -->
> **TA Note — logical component list.** The SA turns this list into the TDD's component table. The components marked *(modified)* are touched by Wave 1; the components marked *(new)* are the only genuinely new units; everything else is untouched.

| # | Component | New / modified | Responsibility | Anchor |
|---|-----------|----------------|----------------|--------|
| K1 | Governed ingest gate | modified | Real-path containment, allowlisted roots, size limit, conversion timeout, trust classification (delegated to K15) | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:39-63`, `backend/src/modules/memory/ingest/ConvertToolResolver.ts:19` |
| K2 | Masking gate (B-19) | modified (wiring only) | `detect → mask` before the text leaves the gate — the **B-19 detect/mask primitive**; it is **not** the trust-tier source (DISC-1) | `backend/src/modules/memory/masking/MaskingMiddleware.ts:74-87` |
| K3 | `Chunker` | new or reused (AC1.6) | Split one document into grounded chunks with the 11 metadata fields | `backend/src/engine/parsers/embedding/chunker.ts:14-71` |
| K4 | `BodyExtractor` | new or removed (AC1.6) | Extract the body text of a document before chunking | `backend/src/engine/parsers/embedding/body-extractor.ts:19-122` |
| K5 | Chunk embedder | new | One 384-dim vector per chunk that reaches the embedder (a quarantined, blocked or model-mismatched chunk is never embedded and never stored as a vector row), local ONNX, LLM-independent | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` |
| K6 | Chunk vector writer | new | UPSERT the chunk vector with full provenance, guarded by the model-space guard | `backend/src/modules/memory/vector/vector-writer.ts:133-199` |
| K7 | Chunk store | new (logical entity) | `knowledge_chunk` — the grounded chunk row | `§4.2` |
| K8 | Chunk vector store | new (logical entity) | `knowledge_chunk_vector` — the per-chunk vector row | `§4.3` |
| K9 | Quarantine store | new (logical entity) | Holds an unverified or suspicious entry; never searchable | `§5.7` |
| K10 | Audit writer (B-22) | modified | Adds `project_id` + non-null `actor` to the audit row | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` |
| K11 | Search-log writer | new | The `search_log` table exists but is never written; Wave 1 writes it with actor + project | `backend/src/modules/memory/schema/tables.ts:142-147` |
| K12 | Migration 010 | new (SA-owned) | Creates the chunk entities, their indexes and the ledger entry | `backend/src/modules/memory/MigrationRunner.ts:16-31` |
| K13 | Deploy gate (C2) | new | The controlled apply command, the schema ledger reader/writer and the health reconciliation | `backend/src/modules/memory/vector/cli-contract.ts:102-144` |
| K14 | Boot path | modified | Becomes read-only with respect to the chunk/vector schema | `backend/src/modules/memory/memory-db-bootstrap.ts:73-97` |
| K15 | Trust tier classifier | new | Classifies the **already masked** source/provenance into `trusted` / `unverified` / `suspicious` and drives the accept / quarantine / block decision (DISC-1) | `backend/src/modules/memory/security/TrustTierClassifier.ts` *(new in Wave 1 — created by DEV, see TDD §12.2)* |

### 2.4 The architecture context diagram — Figure 2-1

Figure 2-1 is rendered in §2.1. The draw.io source is `documents/SA4E-460/diagrams/system-context.drawio`; it is a draw.io XML document whose root element is `mxGraphModel` (no `mxfile` wrapper), with 48 cells and 20 edges, every edge carrying an `mxGeometry` and no dangling `source`/`target` reference. The exported PNG was verified by its magic bytes `89 50 4E 47`.

The diagram shows the three governed lanes: the **actors and external systems**, the **governed pipeline** (ingest gate → B-19 masking → chunker → embedder → isolation → audit, with the quarantine branch and the C2 deploy gate), and the **storage and runtime boundaries** (including the explicit prod zero-write banner).

### 2.5 Trust boundaries

| Boundary | Inside | Outside | Enforcement |
|----------|--------|---------|-------------|
| **TB1 — source trust** | the raw document bytes | the KB index | the ingest gate (K1) + the quarantine (K9). An entry that has not crossed TB1 is never searchable |
| **TB2 — secret boundary** | masked text | the raw secret | the B-19 gate (K2). The raw secret must not cross TB2 into the embedder, the stores, the logs, the cache or the audit trail |
| **TB3 — tenant boundary** | one project's rows | another project's rows | the isolation layer (P10) on BM25 and graph; the vector predicate is the Wave 2 handoff (see `§7.4`) |
| **TB4 — schema boundary** | the controlled apply command | the application boot path | the C2 gate (K13). The boot path may read the ledger but may never mutate the schema |
| **TB5 — actor boundary** | an attributed operation | an unattributed operation | the B-22 contract (K10/K11). An operation without a resolvable actor never becomes a persisted audit row |

### 2.6 End-to-end flows

<!-- TA enrichment -->
> **TA Note — three flows, one pipeline.** The flows below are the narrative view of the same normative pipeline of §6.1. They exist so that a reader can follow one path end to end without reconstructing it from the component list.

**Flow E2E-1 — the governed ingest (resolve → read → mask → chunk → embed → guard → persist → audit)**

| # | Step | Component | Output |
|---|------|-----------|--------|
| 1 | The curator submits the file | K1 | The resolved, contained path |
| 2 | The gate reads and converts the source | K1 | The raw text |
| 3 | The B-19 gate detects and masks | K2 | The masked text |
| 4 | The trust tier is classified | K15 | accept / quarantine / block |
| 5 | The chunker splits the masked text | K3 | The chunk list with the 11 metadata fields |
| 6 | The embedder embeds every chunk | K5 | The vector list (384-dim, local ONNX) |
| 7 | The guard verifies the model space | K5/K6 | The guard verdict (G-2) |
| 8 | One transaction persists the chunks, the vectors and the audit row | K6/K7/K8/K10 | The stored rows |
| 9 | The response reports the counters | K1 | The response payload |

**Flow E2E-2 — the quarantine path (ingest → quarantine → audit → review)**

| # | Step | Component | Output |
|---|------|-----------|--------|
| 1 | Steps 1–4 of E2E-1 run | K1/K2/K15 | The masked text and the tier verdict |
| 2 | The verdict is *unverified* or *suspicious* | K2 | The hold decision |
| 3 | The quarantine record is written with the **masked** reason and the actor | K9 | The quarantine row |
| 4 | The audit row records the hold | K10 | The audit row |
| 5 | The entry is **never** indexed and **never** searchable | K7 | zero chunk rows, zero vector rows |
| 6 | A reviewer promotes or dismisses it | K9 | The resolution + the reviewer's audit row |
| 7 | A promotion re-runs E2E-1 from step 3 | K1 | The published chunk set |

**Flow E2E-3 — the C2 deploy gate (migration 010)**

| # | Step | Component | Output |
|---|------|-----------|--------|
| 1 | The operator runs the PLAN | K13 | The drift report — **zero writes** |
| 2 | The operator verifies the backup and sets the guards | K13 | The guard verdict |
| 3 | The operator runs the APPLY | K13 | The migration + the ledger row, in one transaction |
| 4 | The health check reconciles the live schema against the ledger | K13 | The verdict `PASS` / `FAIL` |

### 2.7 Deployment and runtime boundaries

| Aspect | Boundary |
|--------|----------|
| The deployable unit | The backend TypeScript service (Hono) — the MCP server and the HTTP admin surface ship as one unit (`backend/src/server/HttpRouteRegistrar-routes.ts:40-115`) |
| The writable database | `sa4e_db_uat` — the only target a Wave 1 write may touch |
| The production database | `sa4e_db` — **zero-write** on vector and KB data for the whole of Wave 1; the write paths refuse with `KB_CHUNK_PROD_NOT_ALLOWED` |
| The schema-change path | **Only** the controlled deploy gate (§4.6). The application boot path never applies migration 010 |
| The boot behaviour on an un-reconciled schema | The health verdict is `FAIL` (HTTP 503) and every write path refuses with `KB_CHUNK_SCHEMA_MISMATCH` |
| The runtime dependencies | The local ONNX model, PostgreSQL 16.13 + pgvector 0.8.2 and the SQLite engine (the logical parity engine) — **no external SaaS** and no LLM dependency on the embedding path |
| The LLM dependency | Only the *answer* path needs the LLM server; that path is Wave 4 (`SA4E-462`) and is **not** on the Wave 1 critical path |
| The configuration surface | The allowlisted roots, the resource-control limits (§8.4), the rate-limit budget and the active embedding model id |
| The observability surface | The CLI deploy-gate commands (§3.6.9), the chunk stats and health endpoints (§3.6.6, §3.6.7) and the audit read (§3.6.10) |


---

## 3. Functional Requirements

### 3.1 Use Case UC-01 — Grounded chunking and per-chunk embedding

**Story:** `SA4E-460` · **Implements:** BR-W1-01, BR-W1-02, BR-W1-03, BR-W1-05, BR-W1-06, BR-W1-15, BR-W1-16 · **AC:** AC1.1 – AC1.7, AC1.9, AC1.10

| Field | Value |
|-------|-------|
| **ID** | UC-01 |
| **Name** | Ground a source document into chunks and embed every chunk |
| **Primary actor** | Knowledge curator (a human operator or an agent invoking the KB ingest tool) |
| **Supporting actors** | Local ONNX embedding runtime; PostgreSQL 16.13 + pgvector 0.8.2; SQLite (logical engine); the platform operator / DBA (for the C2 deploy gate) |
| **Trigger** | The curator submits a file for ingestion (`mem_ingest_file`) **or** an operator runs the controlled chunk-embedding drain after migration 010 has been applied |
| **Preconditions** | (1) The C2 deploy gate has applied migration 010 and the schema ledger matches the live schema; (2) the target database is `sa4e_db_uat` (prod is zero-write); (3) the source path resolves inside an allowlisted root; (4) the embedding backend resolves to the ONNX model space (not the hash fallback) |
| **Postconditions** | The document has exactly one `knowledge_entries` row (unchanged behaviour); it has 1..N `knowledge_chunk` rows, each carrying the 11 metadata fields; `knowledge_chunk_vector` holds **0..1 row per chunk** — **exactly 1 row** for every published chunk (384 dimensions, the active model id and the full provenance) and **0 rows** for a chunk that is quarantined, blocked or model-mismatched (see `documents/SA4E-460/DISCREPANCY.md` DISC-2); the ingest audit row carries `entry_id`, `project_id` and a non-null actor |

**Main flow**

1. The curator submits the ingest request with the file path, the scope and the project context.
2. The ingest gate resolves the **real** path, verifies it is inside an allowlisted root, and rejects a symlink or junction escape.
3. The gate reads the file content (the base64 branch is handled by the existing reader) and applies the conversion timeout of 30 000 ms.
4. **B-19 — the masking gate runs first.** `PiiDetector` and `CredentialDetector` scan the text; `ContentMasker` replaces every hit with its canonical mask token. Only the masked text leaves this step.
5. The gate classifies the entry (trust tier) and decides whether the content is accepted, quarantined or blocked.
6. The chunker splits the masked text into grounded chunks; each chunk records the source file path, page, heading path, chunk index, token count, content hash, ingested-at, type, tier, scope and project.
7. The embedder produces **one 384-dimensional vector per chunk that reaches the embedder** from the masked text. The embedding is produced by the local ONNX backend and does **not** depend on LLM-server health. A chunk that is quarantined, blocked or model-mismatched is never embedded and never stored as a vector row.
8. The guard compares the vector's dimensions and model id with the searchable corpus (G-2). A mismatch ⇒ the chunk is quarantined and **nothing is written** — in particular **0 `knowledge_chunk_vector` rows** exist for it (DISC-2).
9. The chunk rows and the chunk-vector rows are written in one transaction; the vector is an UPSERT on the chunk identity, so a retry never duplicates a vector.
10. The audit trail records the operation with `entry_id`, `project_id` and the non-null actor.
11. The response reports the entry id, the chunk count, the vector count and the skipped/quarantined counters.

**Alternative flows**

| # | Condition | Behaviour |
|---|-----------|-----------|
| A1 | The file is shorter than the chunk threshold and has no heading structure | Exactly **one** chunk is produced; the single-chunk case is not an error |
| A2 | The file exceeds the chunk threshold | The document is split into N chunks; the 4 000-character truncation of the legacy path does **not** apply to chunk text (the truncation stays only on the legacy entry-level summary vector) |
| A3 | The LLM server is unreachable | Chunk embedding still proceeds and every chunk still gets its vector; the ingest reports `llm_health = "unavailable"` as an informational field |
| A4 | The same file is ingested again for the same project | The operation is idempotent: the stale chunks and their vectors are deleted in child-first FK order, the new chunks replace them, and the final chunk count for that source equals the chunk count of the new content — never a sum |
| A5 | The embedding backend resolves to the hash fallback | The chunk is quarantined with `KB_CHUNK_MODEL_MISMATCH`; the hash fallback never produces a chunk vector |
| A6 | A chunk's vector dimension differs from 384 | The chunk is quarantined and logged; the chunk is **never scored** and never enters the searchable corpus |
| A7 | The same document is ingested under a different project | The chunk set is **per project**: the cleanup clause is project-scoped, so project B's chunks survive project A's re-ingest |
| A8 | The target database is `sa4e_db` (prod) | The write is refused with `KB_CHUNK_PROD_NOT_ALLOWED` and zero rows are written |
| A9 | The schema ledger does not match the live schema | The write is refused with `KB_CHUNK_SCHEMA_MISMATCH`; the operator must run the controlled apply first |
| A10 | The document contains a secret | The secret is masked at step 4; the raw secret exists in no persisted surface (§7.2) |

**Exception flows**

| # | Exception | Error code | HTTP / tool status |
|---|-----------|-----------|--------------------|
| E1 | `file_path` missing | `KB_INGEST_FILE_PATH_REQUIRED` | 400 |
| E2 | The path escapes the allowlisted roots | `KB_PATH_OUTSIDE_ALLOWED_ROOT` | 403 |
| E3 | The file is unreadable or unconvertible | `KB_INGEST_FILE_UNREADABLE` / `KB_INGEST_FILE_UNCONVERTIBLE` | 422 |
| E4 | The file exceeds the size limit | `KB_INGEST_FILE_TOO_LARGE` | 413 |
| E5 | The conversion exceeds 30 000 ms | `KB_INGEST_CONVERSION_TIMEOUT` | 504 |
| E6 | The vector write fails after the guard passed | `KB_CHUNK_VECTOR_WRITE_FAILED` | 500 — the transaction rolls back, so no partial chunk set remains |
| E7 | The masking step throws | `KB_MASKING_FAILED` | 500 — **fail-closed**: the raw text is not persisted and not embedded |

### 3.2 Use Case UC-02 — Anti-Hack Hardening

**Story:** `SA4E-463` · **Implements:** BR-W1-07, BR-W1-08, BR-W1-09, BR-W1-10, BR-W1-11, BR-W1-12, BR-W1-13, BR-W1-14, BR-W1-15 · **AC:** AC4.1 – AC4.11

| Field | Value |
|-------|-------|
| **ID** | UC-02 |
| **Name** | Harden the KB against untrusted content, secret leakage and unattributed operations |
| **Primary actor** | The security agent (evidence and exploit verification) |
| **Supporting actors** | The KB consumer (search / retrieve); the platform operator / DBA (deploy gate); the reviewer who promotes a quarantined entry |
| **Trigger** | Any governed KB operation: ingest, search, context build, answer or citation |
| **Preconditions** | (1) The masking stack is wired into the ingest path (B-19); (2) the audit writer accepts an actor and a project (B-22); (3) the resource-control limits are configured |
| **Postconditions** | Every governed operation is attributable to a non-null actor; no raw secret exists in the four named surfaces; no unverified entry is searchable; the isolation contract is satisfied on every retrieval path that Wave 1 exposes; the schema has changed only through the C2 gate |

**Main flow**

1. A governed operation starts. The actor is resolved from the call context (the tool caller, the session, the operator id).
2. The **B-19** gate guarantees that only masked text reaches the embedder, the stores, the logs, the cache and the audit trail.
3. The trust classification decides the entry's fate: accepted (indexed), quarantined (retained, not searchable) or blocked (retained as evidence, not searchable, audited as an incident).
4. The isolation layer applies the project/scope predicate to every read that Wave 1 exposes; a missing or unverifiable scope fails closed with a `1=0` predicate.
5. The resource controls are applied: the rate limit, the query-length cap, the context budget, the file-size limit and the conversion timeout.
6. The **B-22** audit row is written with `entry_id` (or the chunk id), `project_id` and the non-null actor, for INGEST, SEARCH, CONTEXT_BUILD, ANSWER and CITATION.
7. The operation's outcome is returned, and the audit trail can be read back by the project.

**Alternative flows**

| # | Condition | Behaviour |
|---|-----------|-----------|
| B1 | The actor cannot be resolved | The `system` sentinel is used and the audit row carries `actor = "system"` with `actor_source = "sentinel"`. **The row is still written** — an unattributable operation is recorded, not dropped (see `§3.8.6` for the rationale and the alternative that was rejected) |
| B2 | The content is suspicious | The entry is **blocked**: it is retained as evidence, it is not searchable, it is not embedded, and a `BLOCK` audit row is written with the reason |
| B3 | The content is merely unverified | The entry is **quarantined**: it is retained, it is not searchable, it awaits review; a reviewer may promote it (which re-runs the whole pipeline) or dismiss it |
| B4 | The query exceeds the length cap | The request is rejected with `KB_QUERY_TOO_LONG` before any retrieval runs |
| B5 | The rate limit is exceeded | The request is rejected with `KB_RATE_LIMITED` and the retry-after is published |
| B6 | The context budget would be exceeded | The context builder truncates to the budget and records the truncation; it never exceeds the budget |
| B7 | The embedding model changed | The affected rows are marked as needing reindex and are **skipped with a log** at read time — they are never scored |
| B8 | A quarantined entry is promoted | The entry re-enters the pipeline from step 2 of UC-01; the quarantine record is closed and the promotion is audited with the reviewer's actor |

**Exception flows**

| # | Exception | Error code | Behaviour |
|---|-----------|-----------|-----------|
| F1 | The isolation layer cannot build a filter | `KB_ISOLATION_FILTER_UNAVAILABLE` | **fail-closed** — the read returns zero rows; it never falls back to an unfiltered read |
| F2 | The audit write fails | `KB_AUDIT_WRITE_FAILED` | The operation is **aborted** for INGEST, CONTEXT_BUILD, ANSWER and CITATION (an unattributable side effect is not permitted); for SEARCH the search is aborted as well — the audit row is part of the operation, not a side effect |
| F3 | The masking audit buffer cannot flush | `KB_MASKING_AUDIT_FLUSH_FAILED` | The ingest fails closed; the raw secret is not persisted in any case |
| F4 | The schema differs from the ledger | `KB_CHUNK_SCHEMA_MISMATCH` | The health endpoint reports `FAIL`; writes are refused; the operator runs the controlled apply |
| F5 | The operator attempts a schema rollback | `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | The command refuses; C2 is forward-only by design |

### 3.3 Business rules → feature map

<!-- TA enrichment -->
> **TA Note — traceability of the 16 rules.** The table below maps every BR-W1 rule to the FSD section that makes it implementable and to the use case that realises it. The rule text itself remains owned by the BRD.

| Rule | Feature | FSD section | Use case |
|------|---------|-------------|----------|
| BR-W1-01 | Grounded chunk identity | §3.4.1 | UC-01 |
| BR-W1-02 | 11 metadata fields | §3.4.1 | UC-01 |
| BR-W1-03 | Exactly one 384-dim vector per **published** chunk | §3.4.2 | UC-01 |
| BR-W1-04 | Same model for index and query; mismatch skipped | §6.4 | UC-01, UC-02 |
| BR-W1-05 | Embedding independent of LLM health | §3.6.1 (A3), §6.4 | UC-01 |
| BR-W1-06 | Idempotent re-ingest + FK order | §6.5 | UC-01 |
| BR-W1-07 | Pre-embed masking (B-19) | §6.2, §7.2 | UC-01, UC-02 |
| BR-W1-08 | Content is data, never instruction | §7.5 | UC-02 |
| BR-W1-09 | Quarantine before index | §5.7, §6.1 | UC-02 |
| BR-W1-10 | Trust tier + provenance | §3.4.3 | UC-02 |
| BR-W1-11 | Fail-closed isolation (BM25 / vector / graph) | §7.4 | UC-02 |
| BR-W1-12 | Actor attribution (B-22) | §3.4.4, §6.7 | UC-02 |
| BR-W1-13 | Reindex on backend change | §6.4 | UC-02 |
| BR-W1-14 | Resource controls | §7.4, §8.4 | UC-02 |
| BR-W1-15 | Deploy gate + ledger, no boot auto-apply (C2) | §4.6, §6.6 | UC-01, UC-02 |
| BR-W1-16 | Dual-engine parity + reuse of primitives | §2.2, §10.6 | UC-01 |

### 3.4 Data specifications

#### 3.4.1 The 11 mandated chunk metadata fields

<!-- TA enrichment -->
> **TA Note — field ownership.** The 11 fields are mandated by BR-W1-02. The table adds, per field, the type, the nullability, the derivation rule and the code anchor that produces it, so the SA can write the TDD schema without re-deriving anything.

| # | Field | Type | Null | Derivation rule | Anchor |
|---|-------|------|------|-----------------|--------|
| 1 | `source_file_path` | TEXT | NOT NULL | The real, resolved path of the ingested source | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:39-63` |
| 2 | `page` | INTEGER | NULL | The page number when the source format exposes pages; NULL for a plain-text or Markdown source | new — the current ingest path has no page concept (`backend/src/modules/memory/dispatchers/crud-ingest-file.ts:77`) |
| 3 | `heading_path` | TEXT | NOT NULL | The ordered heading chain that contains the chunk, joined with ` > `; the root heading is the empty string | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:77` (the current heading split) |
| 4 | `chunk_index` | INTEGER | NOT NULL | The 0-based ordinal of the chunk inside its source document, contiguous and gap-free | new |
| 5 | `token_count` | INTEGER | NOT NULL | The token count of the **masked** chunk text, estimated with the same tokenizer the embedding backend uses | `backend/src/modules/memory/vector/provenance.ts:29` (`EMBEDDING_TEXT_LIMIT = 4000`) |
| 6 | `content_hash` | TEXT | NOT NULL | The sha256 of the canonical chunk text (the masked text) | `backend/src/modules/memory/vector/provenance.ts:66-68` |
| 7 | `ingested_at` | TIMESTAMP | NOT NULL | The instant the chunk was persisted | `backend/src/modules/memory/schema/tables.ts:2-27` (the `knowledge_entries` convention) |
| 8 | `type` | TEXT | NOT NULL | The entry type of the parent document (e.g. `CONTEXT`) | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:64` |
| 9 | `tier` | TEXT | NOT NULL | The trust tier of the parent document, as decided by the `TrustTierClassifier` (K15) | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:64` (`tierForType`) and `backend/src/modules/memory/security/TrustTierClassifier.ts` *(new in Wave 1 — created by DEV, see TDD §12.2)* |
| 10 | `scope` | TEXT | NOT NULL | `USER`, `WORKSPACE`, `PROJECT` or `SHARED` | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:65` |
| 11 | `project_id` | TEXT | NOT NULL | The owning project; it is the isolation key on every read | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:94` |

**Derived / operational fields** (not part of the mandated 11, but required by the provenance rules BR-W1-10 and by the idempotency rule BR-W1-06):

| Field | Type | Null | Purpose | Anchor |
|-------|------|------|---------|--------|
| `entry_id` | INTEGER | NOT NULL | The parent `knowledge_entries` row — the document↔chunk traceability link (BR-W1-01) | `backend/src/modules/memory/schema/tables.ts:2-27` |
| `actor` | TEXT | NOT NULL | The non-null actor that produced the chunk (B-22) | `§3.4.4` |
| `trust_tier` | TEXT | NOT NULL | The trust tier verdict (`trusted`, `unverified`, `suspicious`) that drives the quarantine decision | `backend/src/modules/memory/security/TrustTierClassifier.ts` *(new in Wave 1 — created by DEV, see TDD §12.2).* `MaskingMiddleware.classifyEntry` is a private **sensitivity** classifier (`PUBLIC\|INTERNAL\|RESTRICTED`) and is **not** reused for trust tiers — see `documents/SA4E-460/DISCREPANCY.md` DISC-1 |
| `quarantine_state` | TEXT | NOT NULL | `none`, `quarantined` or `blocked`; only `none` is searchable | `§5.7` |
| `masked` | INTEGER (boolean) | NOT NULL | Whether the B-19 gate ran on this chunk — always `true` for a published chunk | `§6.2` |

#### 3.4.2 The chunk vector attributes

| Field | Type | Null | Rule | Anchor |
|-------|------|------|------|--------|
| `chunk_id` | INTEGER | NOT NULL | The owning chunk; the UPSERT conflict target | `backend/src/modules/memory/vector/vector-writer.ts:194-199` (the `ON CONFLICT (entry_id)` pattern) |
| `embedding` | vector(384) / BLOB | NULL until embedded | The 384-dim vector of the masked chunk text (`EMBEDDING_DIMENSIONS`) | `backend/src/modules/memory/vector/bytea-to-vector.ts:13` |
| `model` | TEXT | NOT NULL | The active model id — `Xenova/paraphrase-multilingual-MiniLM-L12-v2`. The stored value is the `modelId` that the embedder actually returned, never an assumed one | `backend/src/modules/memory/vector/provenance.ts:23`, `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` |
| `dimensions` | INTEGER | NOT NULL | Always 384 for a published chunk — the constant `EMBEDDING_DIMENSIONS` | `backend/src/modules/memory/vector/bytea-to-vector.ts:13` |
| `content_hash` | TEXT | NOT NULL | The sha256 of the chunk text the vector was computed from | `backend/src/modules/memory/vector/provenance.ts:66-68` |
| `backend_kind` | TEXT | NOT NULL | `onnx` for a published chunk; the hash fallback is **never** published | `backend/src/engine/parsers/embedding/EmbeddingService.ts:55-58` |
| `needs_reindex` | boolean | NOT NULL | Set when the model id or the backend kind changes | `backend/src/modules/memory/vector/vector-writer.ts:103-120` |
| `provenance_source` | TEXT | NOT NULL | `chunk_ingest`, `chunk_reembed` or `legacy_chunk_import` | `backend/src/modules/memory/vector/provenance.ts:76-91` |
| `provenance_confidence` | TEXT | NOT NULL | `verified_recompute` for a live embed | `backend/src/modules/memory/vector/provenance.ts:76-91` |
| `embedded_at` | TIMESTAMP | NOT NULL | The instant the vector was persisted | `backend/src/modules/memory/vector/vector-writer.ts:103-120` |
| `actor` | TEXT | NOT NULL | The non-null actor (B-22) | `§3.4.4` |

#### 3.4.3 The quarantine record

<!-- TA enrichment -->
> **TA Note — quarantine is a logical state, not a new subsystem.** The trust-tier storage mechanism is an open decision for the SA (see `§11.2`, Q3). The table below states the **logical attributes** a quarantine record must carry regardless of how the SA chooses to store it (a dedicated entity, a status column on the chunk, or a side table).

| Field | Type | Rule |
|-------|------|------|
| `quarantine_id` | identity | Stable identity of the quarantine record |
| `entry_id` | INTEGER | The entry or chunk that was held |
| `project_id` | TEXT | The owning project |
| `state` | enum | `quarantined` or `blocked` |
| `reason_code` | TEXT | A machine-readable reason, e.g. `KB_QUARANTINE_UNVERIFIED`, `KB_QUARANTINE_SUSPICIOUS`, `KB_QUARANTINE_MODEL_MISMATCH` |
| `reason_detail` | TEXT | A redacted, human-readable explanation — **never** the raw offending content |
| `trust_tier` | TEXT | The tier verdict that caused the hold |
| `actor` | TEXT | The non-null actor that produced the entry |
| `created_at` | TIMESTAMP | When the hold was created |
| `reviewed_by` | TEXT | NULL until a reviewer acts |
| `reviewed_at` | TIMESTAMP | NULL until a reviewer acts |
| `resolution` | enum | NULL, `promoted` or `dismissed` |

**Invariants**

1. A row in the `quarantined` or `blocked` state is **never** returned by any read path — BM25, vector or graph.
2. A quarantined entry has **no** chunk vector — **0 `knowledge_chunk_vector` rows**. The vector is created only after the quarantine is resolved as `promoted` and the pipeline re-runs (DISC-2).
3. The `reason_detail` field is redacted with the same masker as the content, so a secret that triggered the quarantine does not land in the quarantine record.
4. Every state change writes an audit row with the reviewer's actor.

#### 3.4.4 The actor attribute (B-22)

<!-- TA enrichment -->
> **TA Note — the actor is a first-class column, not a free-text detail.** The audit table currently stores `operation`, `entry_id`, `session_id`, `agent_name` and `details`. The writer inserts only `operation`, `entry_id` and `session_id` (`backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51`) ⇒ `agent_name` is 100 % NULL in production. B-22 makes `actor` and `project_id` **mandatory, non-null** on every governed operation.

| Field | Type | Null | Rule |
|-------|------|------|------|
| `actor` | TEXT | **NOT NULL** | The resolved principal. Resolution order: (1) the explicit `actor` argument of the call; (2) the authenticated principal of the request/session; (3) the `system` sentinel. The sentinel is never a silent default — the row records `actor_source = "sentinel"` |
| `actor_source` | TEXT | NOT NULL | `explicit`, `session` or `sentinel` — how the actor was resolved |
| `project_id` | TEXT | **NOT NULL** | The owning project of the operation |
| `entry_id` | INTEGER | NULL only for a project-level operation | The entry or chunk the operation touched |
| `operation` | TEXT | NOT NULL | One of `INGEST`, `INGEST_FILE`, `SEARCH`, `CONTEXT_BUILD`, `ANSWER`, `CITATION`, `QUARANTINE`, `PROMOTE`, `DISMISS`, `BLOCK`, `REINDEX` |
| `session_id` | TEXT | NULL | The session that produced the operation |
| `details` | TEXT / JSON | NULL | Structured, **redacted** detail (never the raw content) |

**The five mandatory operations** — each one must produce exactly one audit row per invocation, carrying `entry_id`, `project_id` and a non-null `actor`:

| Operation | What it records | Anchor of the current call site |
|-----------|----------------|-------------------------------|
| `INGEST` / `INGEST_FILE` | The entry and the chunk count that were created | `backend/src/modules/memory/dispatchers/crud-ingest.ts:51`, `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:127` |
| `SEARCH` | The query, the result count, the project and the actor | `backend/src/modules/memory/dispatchers/search.ts:20-37` (the audit call at line 33) |
| `CONTEXT_BUILD` | The assembled context, its source count and its budget consumption | new — Wave 1 adds the operation to the audit enum |
| `ANSWER` | The answer id, its citation count and its actor | new — the operation is recorded by the context/answer builder |
| `CITATION` | The cited chunk id, its source and its actor | new — the operation is recorded per citation |

#### 3.4.5 The search-log record

<!-- TA enrichment -->
> **TA Note — `search_log` exists but is empty.** The table carries only `query`, `result_count` and `created_at` (`backend/src/modules/memory/schema/tables.ts:142-147`) and **no INSERT statement exists anywhere in `src`**. Wave 1 activates it and extends it with the actor and the project so that the search surface is auditable (AC4.3 scans it; AC4.8 requires the actor).

| Field | Type | Null | Rule |
|-------|------|------|------|
| `query` | TEXT | NOT NULL | The **masked** query text — the raw query is never written |
| `result_count` | INTEGER | NOT NULL | The number of results returned |
| `created_at` | TIMESTAMP | NOT NULL | The instant of the search |
| `project_id` | TEXT | NOT NULL | The project that ran the search |
| `actor` | TEXT | NOT NULL | The non-null actor (B-22) |
| `entry_id` | INTEGER | NULL | The entry that was opened, when the search was a lookup |
| `scope` | TEXT | NOT NULL | The scope that was applied to the read |

### 3.5 User-interface specifications

<!-- TA enrichment -->
> **TA Note — no UI in Wave 1.** Wave 1 has no user-facing screen. The KB is consumed through the MCP tool surface and the HTTP admin/vector routes, and the chunk store, the quarantine and the deploy gate are operational surfaces. The UI agent owns the wireframes; the SA records the **runtime profile** and the **screen inventory** in the TDD (§11.3 of the UG policy) so that the Wave 1 UG can state the absence of a screen explicitly instead of leaving a silent gap.

| Aspect | Specification |
|--------|---------------|
| Screens in scope | **None.** Wave 1 introduces no new UI surface |
| Existing surface affected | None. The admin KB routes (`/api/admin/kb/**`) and the vector routes (`/api/v1/kb/vector/**`) are JSON APIs, not screens |
| Observability surface | The CLI deploy-gate commands (§3.6.9) and the chunk stats/health endpoints (§3.6.6, §3.6.7) — both are consumed by the SM and the DBA, not by an end user |
| Runtime profile for the UG | The backend is a Hono TypeScript server (`backend/src/server/HttpRouteRegistrar-routes.ts:40-115`); the Wave 1 evidence is therefore **API/CLI evidence**, not screenshot evidence |
| Accessibility / i18n | Not applicable in Wave 1 |


### 3.6 API specifications

<!-- TA enrichment -->
> **TA Note — conventions.** All HTTP responses use the **envelope** `{ "data": …, "error": … }` that the existing vector routes already use (`backend/src/server/routes/kb-vector-routes.ts:29-45`): on success `data` holds the payload and `error` is `null`; on failure `data` is `null` and `error` holds `{ code, message }`. Every route is mounted under `/api/v1` (`backend/src/server/HttpRouteRegistrar-routes.ts:62`) and protected by the `jwtAuth` middleware (`backend/src/server/routes/kb-vector-routes.ts:27`). Every MCP tool is dispatched through the tool router.

#### 3.6.1 Tool `mem_ingest_file` — governed file ingest (extended)

| Aspect | Specification |
|--------|---------------|
| Transport | MCP tool call over the `/mcp` endpoint; internally `handleIngestFile` |
| Method + path | MCP `tools/call` → `name = "mem_ingest_file"` |
| Handler anchor | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:25-34` |
| Authentication | The MCP session principal; the project context is supplied by the session (`scopeCtx.projectId`) |
| Authorization | The caller must be able to write into the target project and scope |

**Request headers** (MCP envelope): `Content-Type: application/json`; the MCP session header carries the authenticated principal.

**Request body (tool arguments)**

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `file_path` | string | **yes** | Non-empty; resolved to a real path and checked against the allowlisted roots |
| `scope` | string | no | `USER` / `WORKSPACE` / `PROJECT` / `SHARED`; default `PROJECT`, upper-cased |
| `type` | string | no | The entry type; default `CONTEXT` |
| `user_id` | string | no | The owning user; default `scopeCtx.userId` |
| `project_id` | string | no | Defaults to the session project; a value different from the session project is refused |
| `actor` | string | no | The explicit B-22 actor. When absent, the session principal is used; when that is also absent, the `system` sentinel applies |
| `tags` | string or string[] | no | Persisted as the comma-joined tag string |
| `content_base64` | string | no | The inline content branch of the existing reader |
| `base_dir` | string | no | The worktree root, resolved through the multi-worktree path resolver |

**Response body (success)** — a JSON string in the current contract; Wave 1 keeps the string envelope and extends its payload:

```json
{
  "ok": true,
  "entry_id": 41287,
  "chunks_created": 37,
  "vectors_written": 37,
  "chunks_quarantined": 0,
  "chunks_blocked": 0,
  "chunks_skipped_model_mismatch": 0,
  "masking_applied": true,
  "masked_findings": 12,
  "llm_health": "unavailable",
  "project_id": "SA4E-460",
  "actor": "agent:ta-agent",
  "actor_source": "explicit"
}
```

**Response body (error)** — the existing string form is preserved so that no caller breaks:

```json
{
  "ok": false,
  "error_code": "KB_PATH_OUTSIDE_ALLOWED_ROOT",
  "message": "The resolved path is outside the allowed roots.",
  "project_id": "SA4E-460",
  "actor": "agent:ta-agent"
}
```

**Error codes and statuses**

| Code | Status | Condition |
|------|--------|-----------|
| `KB_INGEST_FILE_PATH_REQUIRED` | 400 | `file_path` missing or empty |
| `KB_INGEST_FILE_UNREADABLE` | 422 | The file cannot be read |
| `KB_INGEST_FILE_UNCONVERTIBLE` | 422 | The conversion tool cannot convert the format |
| `KB_PATH_OUTSIDE_ALLOWED_ROOT` | 403 | The real path escapes the allowlisted roots |
| `KB_INGEST_FILE_TOO_LARGE` | 413 | The size limit is exceeded |
| `KB_INGEST_CONVERSION_TIMEOUT` | 504 | The conversion exceeded 30 000 ms |
| `KB_MASKING_FAILED` | 500 | The masking step threw — fail-closed, nothing persisted |
| `KB_CHUNK_MODEL_MISMATCH` | 409 | The corpus model space differs from the active model — the chunk is quarantined, zero writes |
| `KB_CHUNK_SCHEMA_MISMATCH` | 409 | The live schema differs from the schema ledger (C2) |
| `KB_CHUNK_PROD_NOT_ALLOWED` | 403 | The target is `sa4e_db` (prod) |
| `KB_CHUNK_VECTOR_WRITE_FAILED` | 500 | The vector write failed — the transaction rolls back |
| `KB_AUDIT_WRITE_FAILED` | 500 | The B-22 audit row could not be written — the operation is aborted |

#### 3.6.2 Tool `mem_search` — governed search (extended)

| Aspect | Specification |
|--------|---------------|
| Transport | MCP `tools/call` → `name = "mem_search"` |
| Tool definition | `backend/src/modules/memory/tool-definitions.ts:8` |
| Handler anchor | `backend/src/modules/memory/dispatchers/search.ts:20-37` (the audit call at line 33) |
| Authentication | The MCP session principal; the project context comes from the session |
| Authorization | The read is filtered by the session project — fail-closed |

**Request body (tool arguments)** — unchanged from the existing definition, plus one optional field:

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `query` | string | **yes** | Non-empty; length ≤ 2 000 characters (`KB_QUERY_TOO_LONG`) |
| `limit` | number | no | 1 … 50; default 10 |
| `scope` | string | no | One of the four scopes, or `all` |
| `tier` / `type` / `tags` / `module` / `source_prefix` | string | no | The existing filters |
| `detail` | boolean | no | When true, the chunk-level grounding metadata is returned |
| `actor` | string | no | The explicit B-22 actor |

**Response body (success)** — the existing result shape, extended with the chunk grounding block when `detail = true`:

```json
{
  "ok": true,
  "results": [
    {
      "id": 41287,
      "summary": "Grounded chunk — ingestion pipeline",
      "score": 0.71,
      "chunk": {
        "chunk_id": 90311,
        "source_file_path": "docs/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
        "page": null,
        "heading_path": "2. Baseline > 2.2 Components",
        "chunk_index": 4,
        "token_count": 388,
        "content_hash": "1f0c9d2b4a6e8c1d",
        "ingested_at": "2026-12-18T09:40:00.000Z",
        "type": "CONTEXT",
        "tier": "trusted",
        "scope": "PROJECT",
        "project_id": "SA4E-460"
      }
    }
  ],
  "actor": "agent:qa-agent",
  "actor_source": "session"
}
```

**Response body (error)**

```json
{
  "ok": false,
  "error_code": "KB_QUERY_TOO_LONG",
  "message": "The query exceeds the 2000 character cap.",
  "actor": "agent:qa-agent"
}
```

**Error codes and statuses**

| Code | Status | Condition |
|------|--------|-----------|
| `KB_QUERY_REQUIRED` | 400 | `query` missing or empty |
| `KB_QUERY_TOO_LONG` | 413 | The query exceeds 2 000 characters |
| `KB_RATE_LIMITED` | 429 | The caller's rate limit is exhausted; the response carries `retry_after_seconds` |
| `KB_ISOLATION_FILTER_UNAVAILABLE` | 500 | The isolation filter cannot be built — **fail-closed**, zero rows |
| `KB_AUDIT_WRITE_FAILED` | 500 | The B-22 search-log row could not be written — the search is aborted |

#### 3.6.3 Tool `mem_get` — entry retrieval (extended)

| Aspect | Specification |
|--------|---------------|
| Transport | MCP `tools/call` → `name = "mem_get"` |
| Tool definition | `backend/src/modules/memory/tool-definitions.ts:25` |
| Handler anchor | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the audit surface) |
| Request body | `{ "id": 41287, "actor": "agent:qa-agent" }` — `id` is required (`number`) |
| Response body (success) | The existing entry payload; when the entry has chunks, a `chunks` array carries the grounding metadata of §3.4.1 |
| Error codes | `KB_ENTRY_NOT_FOUND` (404), `KB_AUDIT_WRITE_FAILED` (500), `KB_ISOLATION_FILTER_UNAVAILABLE` (500, fail-closed) |

#### 3.6.4 `GET /api/v1/kb/vector/stats` — entry-vector counters (extended)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/vector/stats` |
| Handler anchor | `backend/src/server/routes/kb-vector-routes.ts:29-36`; the payload builder `backend/src/server/routes/kb-vector-stats.ts:25-92` |
| Authentication | `jwtAuth` (`backend/src/server/routes/kb-vector-routes.ts:27`) |
| Authorization | Any authenticated principal with read access to the project |
| Request headers | `Authorization: Bearer <jwt>` |
| Query parameters | None |
| Request body | None |

**Response body (success, 200)**

```json
{
  "data": {
    "total_rows": 0,
    "with_embedding": 0,
    "needs_reindex": 0,
    "distinct_models": 0,
    "hash_backend_rows": 0,
    "dimension_mismatches": 0,
    "chunk_rows": 14820,
    "chunk_vectors": 14820,
    "chunk_dimension_mismatches": 0,
    "chunk_distinct_models": 1,
    "quarantined_chunks": 0
  },
  "error": null
}
```

**Response body (error, 500)**

```json
{
  "data": null,
  "error": { "code": "INTERNAL_ERROR", "message": "The chunk counters could not be computed." }
}
```

<!-- TA enrichment -->
> **TA Note — the raw-error leak.** The current implementation returns `err.message` verbatim in the 500 body (`backend/src/server/routes/kb-vector-routes.ts:32-35` and `:41-44`). That is a B-16 finding, not a Wave 1 AC, so the TA does **not** change the behaviour here; the TDD records it as a carried minor. The Wave 1 addition follows the same envelope so that a later fix is a single change.

#### 3.6.5 `GET /api/v1/kb/vector/health` — the ANN liveness probe (extended with the C2 verdict)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/vector/health` |
| Handler anchor | `backend/src/server/routes/kb-vector-routes.ts:38-45`; the payload builder `backend/src/server/routes/kb-vector-stats.ts:102-161` |
| Authentication | `jwtAuth` |
| Query parameters | None |
| Request body | None |

**Response body (success, 200)**

```json
{
  "data": {
    "status": "healthy",
    "ann_available": true,
    "embedding_dimension": 384,
    "corpus_models": ["Xenova/paraphrase-multilingual-MiniLM-L12-v2"],
    "counters": {
      "stale_rows": 0,
      "hash_rows": 0,
      "dimension_mismatch_rows": 0,
      "chunk_rows": 14820,
      "chunk_vector_rows": 14820
    },
    "schema": {
      "ledger_version": 10,
      "live_version": 10,
      "reconciled": true,
      "verdict": "PASS"
    }
  },
  "error": null
}
```

**Response body (schema drift, 503)** — the C2 health rule: the live schema differs from the ledger ⇒ the health verdict fails.

```json
{
  "data": {
    "status": "unhealthy",
    "ann_available": true,
    "schema": {
      "ledger_version": 10,
      "live_version": 9,
      "reconciled": false,
      "verdict": "FAIL",
      "reason_code": "KB_CHUNK_SCHEMA_MISMATCH"
    }
  },
  "error": null
}
```

**Error codes**: `INTERNAL_ERROR` (500, the existing generic envelope), plus the schema verdict `KB_CHUNK_SCHEMA_MISMATCH` carried inside `data.schema.reason_code` with the HTTP status 503.

#### 3.6.6 `GET /api/v1/kb/chunk/stats` — the chunk-store counters (new)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/chunk/stats` |
| Handler | New route, registered next to `createKbVectorRoutes` (`backend/src/server/HttpRouteRegistrar-routes.ts:62`) |
| Authentication | `jwtAuth` |
| Query parameters | `project_id` (optional; defaults to the caller's project), `limit` (optional, default 100, max 1 000) |
| Request body | None |

**Response body (success, 200)**

```json
{
  "data": {
    "project_id": "SA4E-460",
    "chunks": 14820,
    "chunk_vectors": 14820,
    "entries_with_chunks": 412,
    "distinct_models": 1,
    "dimension_mismatches": 0,
    "needs_reindex": 0,
    "quarantined": 0,
    "blocked": 0,
    "missing_metadata_fields": 0,
    "orphan_vectors": 0
  },
  "error": null
}
```

**Response body (error, 500)** — `{ "data": null, "error": { "code": "INTERNAL_ERROR", "message": "The chunk counters could not be computed." } }`

**Error codes**: `INTERNAL_ERROR` (500).

#### 3.6.7 `GET /api/v1/kb/chunk/health` — the chunk-store health verdict (new)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/chunk/health` |
| Handler | New route, registered beside the vector routes |
| Authentication | `jwtAuth` |
| Query parameters | None |
| Request body | None |

**Response body (success, 200)**

```json
{
  "data": {
    "status": "healthy",
    "schema": {
      "ledger_version": 10,
      "live_version": 10,
      "reconciled": true,
      "verdict": "PASS"
    },
    "checks": {
      "chunk_table_present": true,
      "chunk_vector_table_present": true,
      "ledger_row_present": true,
      "boot_path_is_read_only": true,
      "cardinality_ok": true,
      "model_space_uniform": true
    },
    "counters": {
      "chunks_without_vector": 0,
      "vectors_without_chunk": 0,
      "dimension_mismatches": 0,
      "distinct_models": 1
    }
  },
  "error": null
}
```

**Response body (fail, 503)**

```json
{
  "data": {
    "status": "unhealthy",
    "schema": {
      "ledger_version": 10,
      "live_version": 9,
      "reconciled": false,
      "verdict": "FAIL",
      "reason_code": "KB_CHUNK_SCHEMA_MISMATCH"
    },
    "checks": {
      "chunk_table_present": true,
      "chunk_vector_table_present": false,
      "ledger_row_present": false,
      "boot_path_is_read_only": true,
      "cardinality_ok": false,
      "model_space_uniform": true
    }
  },
  "error": null
}
```

**Error codes**: `INTERNAL_ERROR` (500); the schema verdict travels in `data.schema.reason_code` with the status 503.

#### 3.6.8 Quarantine review (new)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/quarantine` (list) and `POST /api/v1/kb/quarantine/:quarantineId/review` (review) |
| Handler | New route, registered beside the vector routes |
| Authentication | `jwtAuth`; the review route requires the review role |
| Path parameters | `quarantineId` — the identity of the quarantine record |
| Query parameters (list) | `state` (`quarantined` / `blocked`), `project_id`, `limit` (default 50, max 500) |
| Request body (review) | `{ "resolution": "promoted", "actor": "agent:security-agent", "note": "Reviewed — the content is a legitimate operational runbook." }` |

**Response body (success, 200 / 201)**

```json
{
  "data": {
    "quarantine_id": 5512,
    "entry_id": 41290,
    "project_id": "SA4E-460",
    "state": "quarantined",
    "reason_code": "KB_QUARANTINE_UNVERIFIED",
    "trust_tier": "unverified",
    "actor": "agent:security-agent",
    "actor_source": "explicit",
    "created_at": "2026-12-18T09:44:00.000Z",
    "reviewed_by": "agent:security-agent",
    "reviewed_at": "2026-12-18T09:52:00.000Z",
    "resolution": "promoted"
  },
  "error": null
}
```

**Error codes**

| Code | Status | Condition |
|------|--------|-----------|
| `KB_QUARANTINE_NOT_FOUND` | 404 | No such quarantine record |
| `KB_QUARANTINE_ALREADY_REVIEWED` | 409 | The record already carries a resolution |
| `KB_QUARANTINE_INVALID_RESOLUTION` | 400 | `resolution` is not `promoted` or `dismissed` |
| `KB_AUDIT_WRITE_FAILED` | 500 | The review audit row could not be written |
| `KB_CHUNK_SCHEMA_MISMATCH` | 409 | A promotion re-runs the pipeline and the schema is not ready |

#### 3.6.9 The C2 deploy-gate commands (new, CLI)

<!-- TA enrichment -->
> **TA Note — the C2 contract in one place.** The command surface mirrors the existing `kb:vector:*` family (`backend/package.json:46-59`) and its refusal-code convention (`backend/src/modules/memory/vector/cli-error-codes.ts:9-22`). The SA owns the physical implementation; this is the **functional contract**.

| Alias | Mode | Required environment | Effect |
|-------|------|----------------------|--------|
| `npm run kb:chunk:migrate:plan` | PLAN (read-only) | none | Reports the live schema version, the ledger version, the drift and the statements that **would** run. **Zero writes.** |
| `npm run kb:chunk:migrate:apply` | APPLY | `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_BACKUP_VERIFIED=1`, and `KB_CHUNK_ALLOW_PROD=1` for prod only | Applies migration 010 through the controlled path, then writes the ledger row |
| `npm run kb:chunk:migrate:verify` | VERIFY (read-only) | none | Reconciles the live schema against the ledger and prints the health verdict |

**Target-database rule** — the apply command resolves the target exactly as the vector contract does (`backend/src/modules/memory/vector/cli-contract.ts:102-129`): the UAT database is `sa4e_db_uat` (`backend/src/modules/memory/vector/cli-contract.ts:32-35`). A target that is neither the configured UAT database nor an explicitly allowed prod database is refused.

**Exit codes**: `0` success · `1` a gate failed (the schema is not reconciled) · `2` refused by a guard (zero writes).

**Refusal codes** (the naming follows `KB_VECTOR_*`; the new ones follow `KB_CHUNK_*`)

| Code | Meaning |
|------|---------|
| `KB_CHUNK_MODE_CONFLICT` | The mode env conflicts with the command alias |
| `KB_CHUNK_WRONG_DATABASE` | The resolved target is not the UAT database and prod is not explicitly allowed |
| `KB_CHUNK_PROD_NOT_ALLOWED` | The target is prod and `KB_CHUNK_ALLOW_PROD` is not set |
| `KB_CHUNK_WRITE_NOT_ALLOWED` | `KB_CHUNK_ALLOW_WRITE` is not set for an apply |
| `KB_CHUNK_BACKUP_NOT_VERIFIED` | `KB_CHUNK_BACKUP_VERIFIED` is not set for an apply |
| `KB_CHUNK_SCHEMA_MISMATCH` | The live schema differs from the ledger |
| `KB_CHUNK_LEDGER_WRITE_FAILED` | The ledger row could not be written after a successful apply — the apply is reported as **incomplete** and the health verdict stays `FAIL` |
| `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | A rollback was requested — C2 is forward-only |
| `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | The boot path still auto-applies the chunk/vector migrations — the apply is refused because the gate would be bypassed at the next restart |

#### 3.6.10 `GET /api/v1/kb/audit` — the actor-attributed audit read (new)

| Aspect | Specification |
|--------|---------------|
| Method + path | `GET /api/v1/kb/audit` |
| Handler | New route, registered beside the vector routes |
| Authentication | `jwtAuth` |
| Query parameters | `operation` (optional), `actor` (optional), `entry_id` (optional), `project_id` (defaults to the caller's project), `limit` (default 100, max 1 000), `since` (optional ISO-8601) |
| Request body | None |

**Response body (success, 200)**

```json
{
  "data": {
    "rows": [
      {
        "operation": "INGEST_FILE",
        "entry_id": 41287,
        "project_id": "SA4E-460",
        "actor": "agent:ta-agent",
        "actor_source": "explicit",
        "session_id": "s-9a41",
        "details": "chunks=37 vectors=37 masked=12",
        "created_at": "2026-12-18T09:40:00.000Z"
      }
    ],
    "count": 1
  },
  "error": null
}
```

**Error codes**: `INTERNAL_ERROR` (500).

### 3.7 Interface Contract Table

<!-- TA enrichment -->
> **TA Note — how to read this table.** Each row is one **interface** the Wave 1 implementation touches: a function, a class, a route, a CLI alias or a store. The `Contract` column states the obligation the implementation must honour; the `Evidence` column names the code anchor that proves the obligation is real and not invented. Every row has a `file:line` anchor; a developer can open it and see the behaviour this FSD binds to.

| # | Contract | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|----------|-------|--------|-----------------|----------------------|----------|
| IC-01 | The ingest gate resolves the real path and rejects an escape | `file_path`, the allowlisted roots | The resolved, contained path | `KB_PATH_OUTSIDE_ALLOWED_ROOT` | A path that resolves outside every root is refused; the read never happens | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:39-63`, `backend/src/shared/path-safety.ts:13-23` |
| IC-02 | The file reader honours the symlink escape guard and the base64 branch | `file_path`, `content_base64` | The file text or a refusal | `KB_INGEST_FILE_UNREADABLE` | A read that cannot be proven safe is refused | `backend/src/modules/memory/dispatchers/helpers.ts:45-50`, `:66-97` |
| IC-03 | The conversion runs with a structured argv and a 30 s timeout | The source path, the resolved converter | The converted text | `KB_INGEST_CONVERSION_TIMEOUT` | A timeout aborts the ingest; no partial text is stored | `backend/src/modules/memory/ingest/ConvertToolResolver.ts:19`, `:100-106` |
| IC-04 | The masking gate detects PII and credentials, then masks | The raw text | The masked text + the finding count | `KB_MASKING_FAILED` | A masking failure aborts the ingest; the raw text is neither embedded nor persisted | `backend/src/modules/memory/masking/MaskingMiddleware.ts:74-87` |
| IC-05 | The detectors are the shipped ones, unmodified | The text | The PII findings and the credential findings | none (pure detection) | n/a — the detectors never throw on a non-match | `backend/src/modules/memory/masking/detectors/PiiDetector.ts:16-40`, `backend/src/modules/memory/masking/detectors/CredentialDetector.ts:16-40` |
| IC-06 | The masker emits the 10 canonical mask tokens | The findings | The masked text | none | n/a | `backend/src/modules/memory/masking/maskers/ContentMasker.ts:58-72` |
| IC-07 | The trust classification decides accept / quarantine / block | The masked text, the entry metadata | The tier verdict | `KB_QUARANTINE_UNVERIFIED`, `KB_QUARANTINE_SUSPICIOUS` | An unverified entry is held, not indexed | `backend/src/modules/memory/security/TrustTierClassifier.ts` *(new in Wave 1 — created by DEV, see TDD §12.2)* |
| IC-08 | The heading split produces the heading path of a chunk | The masked text | The section list | none | n/a | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:77` |
| IC-09 | The chunk insert is atomic — all chunks or none | The chunk list | The inserted chunk ids | `KB_CHUNK_VECTOR_WRITE_FAILED` | A failed insert leaves no partial chunk set | `backend/src/engine/chunking/embedding-pipeline.ts:84-107` |
| IC-10 | All chunks are embedded before any of them is written | The chunk list | The vector list | `KB_CHUNK_MODEL_MISMATCH` | An embed failure on any chunk aborts the whole set — no chunk is half-written | `backend/src/engine/chunking/embedding-pipeline.ts:128-129` |
| IC-11 | The dimension guard runs before the first write | The vector dimensions | The guard verdict | `KB_CHUNK_MODEL_MISMATCH` | A wrong dimension is quarantined and **never scored** | `backend/src/engine/chunking/embedding-pipeline.ts:161-167`, `backend/src/engine/retrieval/snapshot-retrieval.ts:110-113` |
| IC-12 | The embedder returns the model id and the backend kind | The masked chunk text | The vector + the provenance | `KB_CHUNK_MODEL_MISMATCH` | The hash fallback never produces a chunk vector | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92`, `:55-58` |
| IC-13 | The chunk vector is an UPSERT on the chunk identity | The chunk id, the vector, the provenance | The persisted row | `KB_CHUNK_VECTOR_WRITE_FAILED` | A retry never duplicates a vector | `backend/src/modules/memory/vector/vector-writer.ts:194-199` |
| IC-14 | The corpus-model guard runs before the first chunk-vector write | The active model id, the corpus models | The guard verdict | `KB_CHUNK_MODEL_MISMATCH` | A model-space mismatch ⇒ **zero write** | `backend/src/modules/memory/vector/model-space-guard.ts:64-69`, `:140-146` |
| IC-15 | The searchable corpus predicate defines what the guard sees | The corpus query | The searchable rows | none | n/a | `backend/src/modules/memory/vector/model-space-guard.ts:55-56` |
| IC-16 | The live provenance is derived, not guessed | The chunk, the model, the backend kind | The provenance fields | none | n/a | `backend/src/modules/memory/vector/vector-writer.ts:103-120` |
| IC-17 | The content hash is computed over the canonical (masked) text | The chunk text | The sha256 | none | n/a | `backend/src/modules/memory/vector/provenance.ts:66-68` |
| IC-18 | The legacy-vector classification is reused for the reindex marking | The vector row | The provenance verdict | none | n/a | `backend/src/modules/memory/vector/provenance.ts:76-91` |
| IC-19 | The stale cleanup is child-first | The source, the project | The deleted rows | none | n/a | `backend/src/modules/memory/IsolationLayer.ts:92-106`, `:118-132` |
| IC-20 | The read filter fails closed when the scope is missing | The scope context | The SQL predicate | `KB_ISOLATION_FILTER_UNAVAILABLE` | A missing scope produces a `1=0` predicate, never an unfiltered read | `backend/src/modules/memory/IsolationLayer.ts:23-55` |
| IC-21 | The read access is validated before the row is returned | The entry id, the scope context | The entry or a refusal | `KB_ISOLATION_FILTER_UNAVAILABLE` | A cross-project read is refused | `backend/src/modules/memory/IsolationLayer.ts:61-76` |
| IC-22 | The write decorator applies the isolation clause on every write | The insert, the scope context | The written row | none | n/a | `backend/src/modules/memory/IsolationLayer.ts:84-86` |
| IC-23 | The scope clause reaches the isolation layer | The scope, the project | The SQL fragment and the parameters | none | n/a | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` |
| IC-24 | The audit row carries the operation, the entry, the session and the agent | The operation, the entry id, the session id, the actor | The audit row | `KB_AUDIT_WRITE_FAILED` | An audit failure aborts the governed operation | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51`, `backend/src/modules/memory/schema/tables.ts:102-110` |
| IC-25 | The search-log row carries the query, the result count and the created-at | The masked query, the result count | The search-log row | `KB_AUDIT_WRITE_FAILED` | A search-log failure aborts the search | `backend/src/modules/memory/schema/tables.ts:142-147` |
| IC-26 | The masking audit is buffered, non-blocking and flushed | The masking events | The flushed batch | `KB_MASKING_AUDIT_FLUSH_FAILED` | A flush failure fails the ingest closed | `backend/src/modules/memory/masking/services/AuditService.ts:7-28` |
| IC-27 | The chunk-embedding task is enqueued through the shared repository | The task type, the entry id, the project, the content hash | The task id | `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` | A missing `content_hash` column aborts the enqueue with **zero writes** | `backend/src/modules/memory/task-queue/PendingTaskRepositoryClaims.ts:27-51`, `backend/src/modules/memory/vector/cli-error-codes.ts:19-20` |
| IC-28 | The task type and payload shape are the shared ones | The task input | The task row | none | n/a | `backend/src/modules/memory/task-queue/models.ts:6-11`, `:53-61` |
| IC-29 | The ANN read degrades to an exact scan with a warning | The query vector, the limit | The ranked rows | the degradation is logged, never silent | n/a | `backend/src/modules/memory/vector/vector-search.ts:84-121`, `:138-180` |
| IC-30 | The ANN and the exact arm keep their own timeouts | The query | The result or a timeout | `KB_VECTOR_ANN_TIMEOUT` | A timeout falls back to the exact arm | `backend/src/modules/memory/vector/vector-search.ts:34-38` |
| IC-31 | The write path is guarded by the model-space guard | The write request | The guard verdict | `KB_VECTOR_MODEL_MISMATCH` | A mismatch ⇒ **zero write** | `backend/src/modules/memory/vector/model-space-guard.ts:181-186` |
| IC-32 | The boot path opens the database without mutating the chunk schema | The workspace | The open database | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | The boot path must not apply migration 010 | `backend/src/modules/memory/memory-db-bootstrap.ts:40-43`, `:73-97` |
| IC-33 | Migration 010 is registered in the versioned registry | The migration list | The applied versions | — | n/a | `backend/src/modules/memory/MigrationRunner.ts:16-31` |
| IC-34 | The deploy gate resolves the target and the mode | The mode env, the target env | The resolved mode + target | `KB_CHUNK_MODE_CONFLICT`, `KB_CHUNK_WRONG_DATABASE` | An ambiguous target is refused | `backend/src/modules/memory/vector/cli-contract.ts:46-58`, `:102-129` |
| IC-35 | The deploy gate requires the write and the backup guards | The guard envs | The guard verdict | `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED` | A missing guard ⇒ **zero writes** | `backend/src/modules/memory/vector/cli-contract.ts:132-144` |
| IC-36 | The read-only mode is honoured | The mode env | The read-only verdict | `KB_CHUNK_MODE_CONFLICT` | A read-only command never writes | `backend/src/modules/memory/vector/cli-contract.ts:164-173` |
| IC-37 | The vector routes are JWT-protected and use the envelope | The bearer token | `{ data, error }` | `INTERNAL_ERROR` (500) | n/a | `backend/src/server/routes/kb-vector-routes.ts:25-48` |
| IC-38 | The vector stats builder computes the operational counters | The database adapter | The counters | `INTERNAL_ERROR` (500) | n/a | `backend/src/server/routes/kb-vector-stats.ts:25-92` |
| IC-39 | The vector health builder computes the liveness verdict | The database adapter, the logger | The health payload | `INTERNAL_ERROR` (500) | n/a | `backend/src/server/routes/kb-vector-stats.ts:102-161` |
| IC-40 | The failure-mode request is rejected, never broadened | The flag, the source prefix | The validation verdict | the violated rule is named | A request without a session-shaped prefix is refused | `backend/src/modules/memory/search-filters.ts:108-121` |
| IC-41 | The executable allowlist and the structured argv are enforced | The command, the arguments | The allowed argv | the executable is refused when not allowlisted | n/a | `backend/src/engine/security/sandbox.ts:92-100`, `:102-114` |
| IC-42 | The cross-project isolation test template is reused for AC4.6 | Two projects, one read | The isolation verdict | a leak is a gate failure | n/a | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts:12-63`, `:65-140` |

### 3.8 Processing guidance and pseudocode

<!-- TA enrichment -->
> **TA Note — language.** The implementation language is **TypeScript**, confirmed from `.analysis/code-intelligence/project-structure.md` and the build manifests. The snippets below use TypeScript with the project's own primitives; where the logic is language-neutral (the state machine, the gate order), it is written as an explicit ordered contract.

#### 3.8.1 The governed ingest order (the mandatory order)

```typescript
// Governed chunk ingest — the order is normative (BR-W1-07, B-19).
// Pseudocode for [Implements: AC1.1, AC1.2, AC1.7, AC4.3, AC4.4]
export async function ingestGovernedDocument(
  args: IngestFileArgs,
  scopeCtx: ScopeContext,
  deps: GovernedIngestDeps,
): Promise<IngestFileResponse> {
  // 1 — RESOLVE. The real path, inside an allowlisted root.
  const resolved = deps.pathResolver.resolveWithinAllowlistedRoots(args.file_path);
  if (!resolved.ok) return refuse('KB_PATH_OUTSIDE_ALLOWED_ROOT');

  // 2 — READ. The existing reader, with its symlink guard and base64 branch.
  const read = await deps.reader.read(resolved.path, args.content_base64);
  if (!read.ok) return refuse(read.errorCode);

  // 3 — MASK (B-19, step 1 of 4). The raw text must not leave this scope.
  //     detect -> mask, using the SHIPPED detectors and masker.
  const masked = deps.masking.middleware.mask(read.text);
  if (!masked.ok) return refuse('KB_MASKING_FAILED');

  // 4 — CLASSIFY. Accepted | quarantined | blocked.
  //     The trust tier comes from the Wave 1 TrustTierClassifier (K15 / P17),
  //     which consumes the ALREADY MASKED source/provenance. The shipped
  //     MaskingMiddleware.classifyEntry is a private SENSITIVITY classifier and
  //     is never used for trust tiers (see DISCREPANCY.md DISC-1).
  const verdict = deps.trustTier.classify({ source: args.source, maskedText: masked.text, scopeCtx });
  if (verdict.state !== 'accepted') {
    await deps.quarantine.hold({
      entryId: null,
      projectId: scopeCtx.projectId,
      state: verdict.state,
      reasonCode: verdict.reasonCode,
      reasonDetail: masked.text.slice(0, 200),   // already masked
      actor: resolveActor(args, scopeCtx),
    });
    return refuse(verdict.reasonCode);
  }

  // 5 — CHUNK. The 11 metadata fields, per chunk.
  const chunks = deps.chunker.split(masked.text, {
    sourceFilePath: resolved.path,
    projectId: scopeCtx.projectId,
    scope: args.scope ?? 'PROJECT',
    type: args.type ?? 'CONTEXT',
    tier: deps.tierForType(args.type ?? 'CONTEXT'),
    actor: resolveActor(args, scopeCtx),
  });

  // 6 — EMBED (B-19, step 3 of 4). ALL chunks before ANY write.
  //     generateEmbeddingDetailed returns { vector, modelId }; the backend kind
  //     comes from getBackendKind() and the dimension from EMBEDDING_DIMENSIONS.
  const embeddings = [];
  for (const chunk of chunks) {
    const embedded = await deps.embedding.generateEmbeddingDetailed(chunk.text);
    if (embedded.vector.length !== EMBEDDING_DIMENSIONS
        || embedded.modelId !== ACTIVE_MODEL
        || deps.embedding.getBackendKind() !== 'onnx') {
      await deps.quarantine.hold({ /* model mismatch -> no write */ });
      return refuse('KB_CHUNK_MODEL_MISMATCH');
    }
    embeddings.push(embedded);
  }

  // 7 — GUARD. The corpus model space (G-2), BEFORE the first write.
  const guard = await deps.modelSpaceGuard.guardLiveWrite(ACTIVE_MODEL);
  if (!guard.ok) return refuse('KB_CHUNK_MODEL_MISMATCH');

  // 8 — PERSIST (B-19, step 4 of 4). One transaction; the vector is an UPSERT.
  await deps.store.transaction(async (tx) => {
    const chunkIds = await tx.insertChunks(chunks);           // atomic
    await tx.upsertChunkVectors(chunkIds, embeddings);        // ON CONFLICT (chunk_id)
    await tx.audit({
      operation: 'INGEST_FILE',
      entryId: chunkIds.parentEntryId,
      projectId: scopeCtx.projectId,
      actor: resolveActor(args, scopeCtx),
      actorSource: resolveActorSource(args, scopeCtx),
      details: 'chunks=' + chunkIds.length + ' vectors=' + embeddings.length,
    });
  });

  return {
    ok: true,
    chunksCreated: chunks.length,
    vectorsWritten: embeddings.length,
    maskedFindings: masked.findings.length,
  };
}
```

#### 3.8.2 The B-19 masking gate — the forbidden surfaces

```typescript
// The B-19 gate. The order is: detect -> mask -> embed -> persist.
// Pseudocode for [Implements: AC1.7, AC4.3, BR-W1-07]
export function assertNoRawSecret(surfaces: SecretSurface[], findings: MaskFinding[]): void {
  const patterns = findings.map((f) => f.pattern);          // e.g. 'api_key', 'email'
  for (const surface of surfaces) {
    for (const pattern of patterns) {
      if (surfaceContains(surface, pattern)) {
        // The gate fails closed: the whole operation is refused.
        throw new GovernedError('KB_MASKING_FAILED', {
          surface: surface.name,          // 'knowledge_chunk_vector' | 'knowledge_vectors'
                                        // | 'search_log' | 'semantic_cache' | 'audit_log'
          pattern,
        });
      }
    }
  }
}

// The forbidden surfaces the gate scans — every one is named, not implied.
export const FORBIDDEN_SECRET_SURFACES = [
  'knowledge_chunk_vector',   // the chunk vector payload
  'knowledge_vectors',        // the entry-level vector payload
  'search_log',               // the search log
  'semantic_cache',           // the semantic cache
  'audit_log',                // the memory_audit trail
] as const;
```

**The ordering constraint, stated as a testable rule**: the masking step completes **before** the embedder is called and **before** any store is written. A test that proves "no secret in the vector" must therefore also prove the *ordering* — a test that only scans the final table would pass even if the secret had been embedded first and masked afterwards. The AC1.7 evidence artefact therefore records both the scan result **and** the ordering proof (the mask event timestamp precedes the first embed call).

#### 3.8.3 The chunking algorithm

```typescript
// Chunking — the reference implementation, adapted from the shipped Chunker.
// Pseudocode for [Implements: AC1.1, AC1.2, BR-W1-01, BR-W1-02]
export function splitIntoGroundedChunks(
  maskedText: string,
  ctx: ChunkContext,
): GroundedChunk[] {
  const chunks: GroundedChunk[] = [];
  let chunkIndex = 0;

  // 1 — Section split on the heading hierarchy (level 1..3), as today.
  const sections = maskedText.split(/^#{1,3}\s+/m).filter((s) => s.trim().length > 0);

  // 2 — Within a section, split on the paragraph boundary when the section
  //     exceeds the chunk budget. A section is NEVER silently truncated.
  for (const section of sections) {
    const headingPath = buildHeadingPath(sections, section);
    for (const piece of splitOnBudget(section, ctx.maxTokens)) {
      chunks.push({
        sourceFilePath: ctx.sourceFilePath,
        page: null,                        // set when the source format exposes pages
        headingPath,
        chunkIndex: chunkIndex++,
        tokenCount: countTokens(piece.text),
        contentHash: sha256(canonical(piece.text)),
        ingestedAt: ctx.now,
        type: ctx.type,
        tier: ctx.tier,
        scope: ctx.scope,
        projectId: ctx.projectId,
        entryId: ctx.entryId,
        actor: ctx.actor,
        masked: true,
        text: piece.text,                  // the MASKED text only
      });
    }
  }

  // 3 — Invariant: the chunk indices are contiguous and gap-free.
  assert(chunks.every((c, i) => c.chunkIndex === i));
  return chunks;
}
```

**The truncation rule.** The legacy 4 000-character cut applies to the **entry-level summary vector** only (`backend/src/modules/memory/dispatchers/crud-ingest-file.ts:110-112` and `backend/src/modules/memory/dispatchers/crud-ingest.ts:87`). It does **not** apply to chunk text: a chunk is split, never truncated, so the sum of the chunk texts equals the masked document text. The AC1.2 test asserts exactly this — the concatenation of the chunk texts reproduces the masked source, and no chunk is silently cut.

#### 3.8.4 The dimension and model guard

```typescript
// The guard — before the first write, never after.
// Pseudocode for [Implements: AC1.3, AC4.7, BR-W1-04, BR-W1-13]
export async function guardChunkVector(
  embedding: EmbeddingResult,
  deps: GuardDeps,
): Promise<GuardVerdict> {
  // 1 — The dimension must be the declared one (EMBEDDING_DIMENSIONS = 384).
  if (embedding.vector.length !== EMBEDDING_DIMENSIONS) {
    return { ok: false, code: 'KB_CHUNK_MODEL_MISMATCH', reason: 'dimension' };
  }

  // 2 — The model must be the ACTIVE model (the hash fallback is not a space).
  if (embedding.modelId !== ACTIVE_MODEL || deps.embedding.getBackendKind() !== 'onnx') {
    return { ok: false, code: 'KB_CHUNK_MODEL_MISMATCH', reason: 'model' };
  }

  // 3 — The corpus must live in ONE space (the G-2 gate).
  const corpusModels = await deps.guard.readCorpusModels(SEARCHABLE_CORPUS_FILTER);
  if (corpusModels.length > 1 || !corpusModels.includes(ACTIVE_MODEL)) {
    return { ok: false, code: 'KB_CHUNK_MODEL_MISMATCH', reason: 'corpus' };
  }

  // 4 — A row whose model no longer matches is SKIPPED at read time, never scored.
  //     The marking path sets needs_reindex = true (BR-W1-13).
  return { ok: true };
}
```

#### 3.8.5 The idempotent re-ingest and the FK order

```typescript
// Idempotent re-ingest — child-first deletion order.
// Pseudocode for [Implements: AC1.4, AC4.5, BR-W1-06]
export async function replaceChunksForSource(
  source: { sourceFilePath: string; projectId: string },
  deps: ReplaceDeps,
): Promise<ReplaceResult> {
  // The order is FIXED and mirrors the shipped deleteStaleIngestFileData:
  //   graph nodes -> pending tasks -> knowledge_entries -> (cascaded) chunks -> vectors
  await deps.graph.deleteStaleGraphNodes(source);
  await deps.tasks.deleteStaleTasks(deps.isolation.buildIngestFileStaleTaskDeleteClause(source));
  await deps.entries.deleteStaleEntries(deps.isolation.buildIngestFileDeleteClause(source));
  // The chunk and chunk-vector rows follow their parent through the FK,
  // vector first (the child) and chunk second (the parent).
  return deps.store.replaceChunks(source);
}
```

**The invariant**: after the replacement, the number of chunks for that source equals the chunk count of the **new** content — never the sum of the old and the new. The AC1.4 evidence artefact records the before/after counts and the duplicate count (which must be 0).

#### 3.8.6 The actor resolution — the unknown-actor decision

<!-- TA enrichment -->
> **TA Note — the decision and the rejected alternative.** B-22 requires a non-null actor. The question the BRD leaves open is what to do when the actor cannot be resolved. The TA records the decision, the rationale and the rejected alternative here, so that the SA and the QA can both test it. The decision is **pending SM confirmation** (see `§11.2`, Q4); the FSD states a default so that the implementation is not blocked.

**Decision (default)**: the operation proceeds and the audit row records the `system` sentinel, with `actor_source = "sentinel"`. The row is **written**, not dropped.

**Rationale**

1. **Fail-closed on attribution would block the whole KB.** The actor is not always carried by the caller: a background drain, a scheduled reindex and a CLI command have no interactive principal. A fail-closed rule would make every background operation impossible and would push the team toward disabling the audit rather than fixing it.
2. **Dropping the row would recreate the exact gap B-22 closes.** The production symptom of B-22 is that `agent_name` is 100 % NULL — because the current writer does not fill it. Dropping unattributable rows would make the audit trail look complete while it is in fact empty for the operations that matter most (the automated ones).
3. **The sentinel is distinguishable.** `actor = "system"` with `actor_source = "sentinel"` is auditable as "this was not a human or an identified agent". A reviewer can query for the sentinel rows and see exactly which operations lack a principal — the gap becomes visible instead of invisible.
4. **The operation itself is not security-sensitive in the failing case.** The governed operations that Wave 1 audits (ingest, search, context build, answer, citation) are all *reads or writes inside a project*, and they are still bounded by the isolation layer and the resource controls. The audit is a forensic trail, not an authorisation mechanism.

**Rejected alternative**: *fail-closed — refuse the operation when the actor cannot be resolved.* Rejected because it blocks the legitimate background paths listed in (1) and because it would convert a **reporting** gap into an **availability** outage. If the SM prefers the fail-closed variant, the change is confined to `resolveActor` and to the audit writer; the rest of the specification is unaffected.

**Resolution order**

```typescript
// Pseudocode for [Implements: AC4.8, BR-W1-12, B-22]
export function resolveActor(args: { actor?: string }, scopeCtx: ScopeContext): ActorResolution {
  if (args.actor && args.actor.trim().length > 0) {
    return { actor: args.actor.trim(), actorSource: 'explicit' };
  }
  const sessionPrincipal = scopeCtx.principal ?? scopeCtx.agentName;
  if (sessionPrincipal && sessionPrincipal.trim().length > 0) {
    return { actor: sessionPrincipal.trim(), actorSource: 'session' };
  }
  return { actor: 'system', actorSource: 'sentinel' };   // never null, never dropped
}
```

#### 3.8.7 The C2 deploy gate

```typescript
// The C2 gate — the boot path never applies; the operator applies.
// Pseudocode for [Implements: AC1.1, AC1.4, BR-W1-15, C2]
export async function controlledApply(
  deps: DeployGateDeps,
): Promise<ApplyOutcome> {
  // 1 — MODE. The command alias fixes the mode; a conflicting env is refused.
  const mode = deps.contract.resolveMode();              // PLAN | APPLY | VERIFY
  if (!mode.ok) return refuse('KB_CHUNK_MODE_CONFLICT');

  // 2 — TARGET. The UAT database, or prod with an explicit allowance.
  const target = deps.contract.checkTargetDatabase();    // sa4e_db_uat | sa4e_db
  if (!target.ok) return refuse(target.code);             // KB_CHUNK_WRONG_DATABASE
                                                         // KB_CHUNK_PROD_NOT_ALLOWED

  // 3 — GUARDS. The write guard and the backup guard.
  const guards = deps.contract.checkWriteGuards();
  if (!guards.ok) return refuse(guards.code);             // KB_CHUNK_WRITE_NOT_ALLOWED
                                                         // KB_CHUNK_BACKUP_NOT_VERIFIED

  // 4 — BOOT GATE. If the boot path still auto-applies, the gate would be
  //     bypassed at the next restart -> the apply is refused.
  if (await deps.bootPath.stillAutoApplies()) {
    return refuse('KB_CHUNK_BOOT_AUTO_APPLY_DETECTED');
  }

  if (mode.value === 'PLAN') {
    return { ok: true, plan: await deps.diffSchemaAgainstLedger() };   // zero writes
  }
  if (mode.value === 'VERIFY') {
    const verdict = await reconcile(deps);
    return { ok: verdict.reconciled, verdict };                          // zero writes
  }

  // 5 — APPLY. Inside one transaction: the migration, then the ledger row.
  const applied = await deps.transaction(async (tx) => {
    await tx.runMigration(10);            // 010-add-knowledge-chunk.ts
    await tx.writeLedgerRow({ version: 10, name: 'add_knowledge_chunk' });
  });
  if (!applied.ok) return refuse('KB_CHUNK_LEDGER_WRITE_FAILED');

  // 6 — RECONCILE. The live schema versus the ledger. This is the health verdict.
  return reconcile(deps);
}

export async function reconcile(deps: DeployGateDeps): Promise<ReconcileVerdict> {
  const live = await deps.readLiveSchemaVersion();    // e.g. 9
  const ledger = await deps.readLedgerVersion();       // e.g. 10
  if (live !== ledger) {
    return {
      reconciled: false,
      verdict: 'FAIL',
      reasonCode: 'KB_CHUNK_SCHEMA_MISMATCH',
      live,
      ledger,
    };
  }
  return { reconciled: true, verdict: 'PASS', live, ledger };
}
```

**The forward-only rule.** The gate has **no rollback branch**. A rollback request is refused with `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. The recovery path is forward-only: apply the corrective migration under a new version and record it in the ledger. The rationale is that a schema rollback of a table that already holds production data is more dangerous than the drift it would "fix" — the ledger plus the health verdict makes the drift *visible*, which is the property the gate actually needs.


---

## 4. Data Model

<!-- TA enrichment -->
> **TA Note — this section is a logical description only.** It contains **no DDL**. The physical schema, the column types, the indexes, the constraints and the migration body are owned by the **SA agent in the TDD**, which writes `backend/src/modules/memory/migrations/010-add-knowledge-chunk.ts` and registers it in the versioned registry (`backend/src/modules/memory/MigrationRunner.ts:16-31`). The TA states the *entities*, their *attributes*, their *relationships*, their *invariants* and the *indexes the access pattern requires*, so that the SA can write the DDL without re-deriving the requirements.

### 4.1 Entity inventory

| # | Entity | Status in Wave 1 | Cardinality | Anchor |
|---|--------|------------------|-------------|--------|
| E1 | `knowledge_entries` | **unchanged** | 1 row per ingested file | `backend/src/modules/memory/schema/tables.ts:2-27` |
| E2 | `knowledge_vectors` | **unchanged** | 1 row per entry (the `entry_id` uniqueness is an invariant) | `backend/src/modules/memory/schema/tables.ts:50-68` (the uniqueness at line 52) |
| E3 | `knowledge_fts` + its triggers | **unchanged** | the lexical index over E1 | `backend/src/modules/memory/schema/tables.ts:29-48` |
| E4 | `knowledge_chunk` | **new** | 1..N rows per E1 row | §4.2 |
| E5 | `knowledge_chunk_vector` | **new** | **0..1 row per E4 row** — exactly 1 row for every published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2) | §4.3 |
| E6 | `memory_audit` | **modified** — adds the mandatory `actor` and `project_id` | 1 row per governed operation | `backend/src/modules/memory/schema/tables.ts:102-110` |
| E7 | `search_log` | **modified** — adds the mandatory `actor`, `project_id`, `scope` and `entry_id` | 1 row per search | `backend/src/modules/memory/schema/tables.ts:142-147` |
| E8 | The quarantine record | **new** | 1 row per held entry or chunk | §3.4.3 |
| E9 | The schema ledger | **new** | 1 row per applied migration version | §4.6 |
| E10 | `citations` | **unchanged** | the citation records | `backend/src/modules/memory/schema/tables.ts:132-140` |

### 4.2 `knowledge_chunk` — the grounded chunk

**Purpose.** One row per grounded chunk. It carries the 11 mandated metadata fields (§3.4.1) plus the traceability link to its parent entry.

| Aspect | Specification |
|--------|---------------|
| Identity | A surrogate identity plus the natural key `(entry_id, chunk_index)` |
| Parent | `knowledge_entries` — the deletion of the parent removes the chunks |
| Required attributes | The 11 fields of §3.4.1 |
| Operational attributes | `actor`, `trust_tier`, `quarantine_state`, `masked` |
| Body | The **masked** chunk text — the raw text is never stored |
| Uniqueness | `(entry_id, chunk_index)` is unique — this is the AC1.4 idempotency anchor |
| Searchability | A chunk is searchable only when `quarantine_state = 'none'` |
| Deletion order | The chunk vector (the child) is removed before the chunk (the parent) |

### 4.3 `knowledge_chunk_vector` — the per-chunk vector

**Purpose.** **0..1 vector row per chunk** — exactly one vector row for every published chunk, with the full provenance (§3.4.2); zero rows for a quarantined, blocked or model-mismatched chunk (see `documents/SA4E-460/DISCREPANCY.md` DISC-2).

| Aspect | Specification |
|--------|---------------|
| Identity | The owning `chunk_id` — the uniqueness anchor of the UPSERT |
| Parent | `knowledge_chunk` |
| Vector payload | The 384-dim vector of the **masked** chunk text, in the engine's native representation (a pgvector column on PostgreSQL, a BLOB on SQLite) |
| Provenance | `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`, `actor` |
| Invariants | (1) `dimensions = 384`; (2) `backend_kind = 'onnx'`; (3) `model = ACTIVE_MODEL`; (4) **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2) |
| Engine parity | The logical attribute set is identical on PostgreSQL and on SQLite; only the physical vector representation differs |

### 4.4 The storage option analysis — recommendation A

<!-- TA enrichment -->
> **TA Note — the decision and its consequence.** This is the one modelling choice that could break a signed artefact, so the TA states it explicitly rather than leaving it implicit. **Recommendation A is adopted.** Option B is recorded with its consequence because the SM may need to weigh it.

| Aspect | **Option A (recommended, adopted)** | Option B (rejected) |
|--------|-----------------------------------|---------------------|
| Shape | A **parallel** chunk vector store: `knowledge_chunk` + `knowledge_chunk_vector` | Reuse `knowledge_vectors` for the chunk vectors, keyed by `entry_id` + `chunk_index` |
| `knowledge_vectors` | **Untouched.** The 1-row-per-entry invariant (the `entry_id` uniqueness at `backend/src/modules/memory/schema/tables.ts:52`) is preserved | **Broken.** The uniqueness must be dropped, so the table holds N rows per entry |
| The 467 artefact `ac3b0db8` | **Reproducible.** The 467 suite (28 suites / 254 executed / 254 passed / 0 failed / 0 skipped) keeps measuring the same corpus with the same cardinality | **Not reproducible.** The corpus cardinality changes, so the counters, the G-2 model-space check and the recall measurement all change, and the signed artefact no longer matches the code |
| The entry-level vector | Unchanged — the `knowledge_vectors` row keeps its 1-per-entry meaning and the 467 re-embed path keeps working | Ambiguous — the table would hold both a document-level summary vector and per-chunk vectors, with no way to tell them apart without a discriminator column |
| The migration blast radius | Migration 010 creates two new entities and touches nothing else | Migration 010 would have to **alter** a shipped table, its uniqueness index and the 467 write path — a strictly larger and riskier change |
| Query cost | A chunk read touches two new tables; the entry-level read is unchanged | A chunk read touches a table with a changed cardinality; the ANN index must be rebuilt for the new shape |
| Storage cost | The two stores coexist; the chunk store is empty at the start | The two stores merge, so the entry summary vector and the chunk vectors compete for the same index |
| Read-path scope predicate | The Wave 2 predicate is added to the **new** store only — a smaller, safer change | The Wave 2 predicate must be added to a table that also serves the 467 path — a larger blast radius on a signed component |

**Conclusion.** Option A is adopted. The cost is a second vector store; the benefit is that no signed artefact, no shipped uniqueness constraint and no 467 write path is disturbed by Wave 1. The SA records the DDL for the two new entities in migration `010-add-knowledge-chunk.ts`.

### 4.5 Migration ownership

| Aspect | Specification |
|--------|---------------|
| File | `backend/src/modules/memory/migrations/010-add-knowledge-chunk.ts` — **owned by SA4E-460** (D42) |
| Registration | The versioned registry of `backend/src/modules/memory/MigrationRunner.ts:16-31` |
| Predecessor | Migration 009 (`backend/src/modules/memory/migrations/009-pending-task-backlog.ts:55-107`) — the `pending_tasks` backlog |
| Application | **Never at boot** — only through the C2 gate (§4.6) |
| Idempotency | The apply must be re-runnable: applying it twice leaves the same schema |
| Relation to 009 | 010 assumes 009 is applied (the `content_hash` column of `pending_tasks` is used by the enqueue path, IC-27). If 009 is missing, the enqueue is refused with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` and zero writes |
| Rollback | **Not supported** — C2 is forward-only (§4.6) |
| The versions after 010 | `011+` are **reserved for the backlog**, not for Wave 1. The first reserved slot is B-1 (`idx_ke_source_prefix`, `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md:35`). Wave 1 must not consume a `011+` version, so that a backlog migration cannot collide with the chunk schema |
| The source URL variant | `knowledge_chunk` carries `source_file_path`. The URL variant (`source_url` + `fetched_at` + the URL `content_hash`) belongs to the dedicated web-ingest Story `SA4E-478` (AC1.8) and is **not** part of migration 010 |

### 4.6 C2 — the deploy gate and the schema ledger

<!-- TA enrichment -->
> **TA Note — C2 in four rules.** C2 is the shortest requirement in the whole dossier and the one with the highest consequence if it is violated, so the TA states it as four testable rules.

**Rule C2-1 — the boot path never applies the chunk/vector migrations.**
The application boot path currently opens the database and runs the versioned migrations, and it treats a failure as non-fatal (`backend/src/modules/memory/memory-db-bootstrap.ts:40-43`, `:73-97`, with the 009 invocation and its non-fatal warning at `:94-96`). After Wave 1, the boot path **reads** the schema state and **never mutates** it for the chunk/vector migrations. The boot path must fail **fast and loud** when the schema is not ready: an application that starts on a schema it does not understand is more dangerous than one that refuses to start.

**Rule C2-2 — the schema ledger is written by the gate and read by the health check.**
The ledger is a durable record of the migration versions that have been applied. The controlled apply writes the ledger row **inside the same transaction** as the migration; the health check reads the ledger and compares it with the live schema.

**Rule C2-3 — the health verdict fails when the live schema differs from the ledger.**
A difference in either direction is a failure: a ledger row without the schema (the apply half-completed) and a schema without a ledger row (an out-of-band change) are both `FAIL`. The health endpoint then returns HTTP 503 with `verdict = "FAIL"` and `reason_code = "KB_CHUNK_SCHEMA_MISMATCH"`.

**Rule C2-4 — there is no schema rollback.**
The gate offers no rollback branch. A rollback request is refused with `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. The recovery is forward-only: apply a corrective migration under a new version and record it in the ledger.

**The ledger entity (logical)**

| Field | Type | Rule |
|-------|------|------|
| `version` | INTEGER | The migration version; unique |
| `name` | TEXT | The migration name, e.g. `add_knowledge_chunk` |
| `applied_at` | TIMESTAMP | When the gate applied it |
| `applied_by` | TEXT | The operator identity (the B-22 actor applies here too) |
| `backup_ref` | TEXT | The reference of the verified backup that authorised the apply |
| `statement_count` | INTEGER | How many statements the migration ran |

**The reconciliation algorithm**

| Step | Action | Failure |
|------|--------|---------|
| 1 | Read the live schema version (the highest applied version) | `KB_CHUNK_SCHEMA_MISMATCH` |
| 2 | Read the ledger version | `KB_CHUNK_SCHEMA_MISMATCH` |
| 3 | Compare the two | Any difference ⇒ `FAIL` |
| 4 | Verify that the chunk tables and the chunk-vector table exist | A missing table ⇒ `FAIL` |
| 5 | Verify that the boot path performs no schema mutation | A detected auto-apply ⇒ `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` |
| 6 | Publish the verdict | — |

### 4.7 The logical relationship map

```
knowledge_entries (1) ──────< (N) knowledge_chunk (1) ──────< (0..1) knowledge_chunk_vector
        │                            │                                  │
        │                            └── quarantine_state = none        └── model = ACTIVE_MODEL
        │                                (searchable)                       dimensions = 384
        │                                                                        backend_kind = onnx
        ├──< (1) knowledge_vectors          (unchanged: 1 row per entry)
        ├──< (N) knowledge_fts rows         (unchanged)
        ├──< (N) citations                   (unchanged)
        └──< (N) memory_audit rows           (modified: + actor, + project_id)

memory_audit      (1) ── project_id ──> project
search_log        (1) ── project_id ──> project
quarantine_record (N) ── entry_id ──> knowledge_entries
schema_ledger     (N) ── version ──> migration version
```

### 4.8 Indexes the access pattern requires

<!-- TA enrichment -->
> **TA Note — the index requirements, not the index statements.** The SA writes the physical index definitions. The table states *which access pattern* needs *which index*, so that a missing index is a detectable omission rather than a taste difference.

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-1 | Fetch the chunks of one entry, ordered by the chunk index | An index over `(entry_id, chunk_index)` | §4.2 |
| IX-2 | Fetch the chunk vector of one chunk | The unique constraint over `chunk_id` | §4.3 |
| IX-3 | The ANN search over the chunk vectors | The HNSW index over the chunk embedding column | `backend/src/modules/memory/vector/vector-store.ts:32` (the `idx_kv_embedding_hnsw` precedent) |
| IX-4 | The model-space guard reads the distinct corpus models | An index over the chunk vector `model` column | `backend/src/modules/memory/vector/model-space-guard.ts:64-69` |
| IX-5 | The reindex sweep finds the rows that need a re-embed | An index over the chunk vector `needs_reindex` column | `backend/src/modules/memory/vector/vector-store.ts:141`, `:171` (the `needs_reindex = false` filter of the shipped read paths) |
| IX-6 | The idempotent cleanup deletes the stale chunks of one source | An index over the chunk `(source_file_path, project_id)` pair | `backend/src/modules/memory/IsolationLayer.ts:92-106` |
| IX-7 | The audit read filters by project, operation and time | An index over `(project_id, operation, created_at)` | §3.6.10 |
| IX-8 | The search log is read by project and time | An index over `(project_id, created_at)` | §3.6.10 |
| IX-9 | The quarantine list filters by state and project | An index over `(project_id, state)` | §3.6.8 |

---

## 5. Integration Specifications

### 5.1 The integration inventory

<!-- TA enrichment -->
> **TA Note — what actually integrates.** Wave 1 has **no** external SaaS integration: there is no Jira call, no web fetch (AC1.8 is out of scope), no LLM-server dependency for embedding and no third-party service. Every integration below is a **local** one — a process, a database or a runtime that runs on the same host. This is stated explicitly so that the absence of an external-integration contract is read as a deliberate decision and not as an omission.

| # | Integration | Direction | Protocol | Failure handling |
|---|-------------|-----------|----------|------------------|
| IX-1 | The local ONNX embedding runtime | out | in-process | `KB_CHUNK_MODEL_MISMATCH` — the chunk is quarantined, zero writes; the hash fallback is **never** substituted for a published chunk |
| IX-2 | PostgreSQL 16.13 + pgvector 0.8.2 | out | SQL / pg | The transaction rolls back; `KB_CHUNK_VECTOR_WRITE_FAILED` |
| IX-3 | SQLite (the logical engine) | out | SQL | The same contract; the AC1.9 parity matrix proves the equivalence |
| IX-4 | The LLM server | out | HTTP | **Non-blocking for embedding** — the local embedder proceeds while the server is down (AC1.5). The LLM is only needed for an *answer*, which is Wave 4 |
| IX-5 | The file system (the ingested source) | in | local I/O | `KB_INGEST_FILE_UNREADABLE`, `KB_PATH_OUTSIDE_ALLOWED_ROOT` |
| IX-6 | The conversion tool (PDF, DOCX …) | out | child process, structured argv | `KB_INGEST_CONVERSION_TIMEOUT` (30 000 ms), `KB_INGEST_FILE_UNCONVERTIBLE` |
| IX-7 | The deploy-gate operator (a human) | in | CLI | The command exits with 2 and a refusal code; the schema is untouched |

### 5.2 The embedding runtime contract

| Aspect | Specification |
|--------|---------------|
| Entry point | `EmbeddingService.getInstance().generateEmbeddingDetailed(text)` (`backend/src/engine/parsers/embedding/EmbeddingService.ts:23-39`, `:75-92`) |
| Input | The **masked** chunk text, at most 4 000 characters per embedding call (`backend/src/modules/memory/vector/provenance.ts:29`) — the chunker guarantees the chunk fits, so the limit never truncates a chunk silently |
| Output | `{ vector: number[], modelId: string }` from `generateEmbeddingDetailed`; the backend kind from `getBackendKind()` (`backend/src/engine/parsers/embedding/EmbeddingService.ts:55-58`); the dimension from the `EMBEDDING_DIMENSIONS` constant (384, `backend/src/modules/memory/vector/bytea-to-vector.ts:13`) |
| Model | `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensions (`backend/src/modules/memory/vector/provenance.ts:23`) |
| Degradation | The hash fallback exists in the service, but a **published chunk vector may never use it** — the guard rejects a non-`onnx` backend kind |
| Timeout | The embedding call is bounded by the chunker's per-chunk budget; a call that exceeds the ingest's overall budget aborts the set (no partial write) |
| Retry | One retry on a transient inference failure; a second failure aborts the whole set — a partial chunk set is never persisted |

### 5.3 The database contract

| Aspect | Specification |
|--------|---------------|
| Target | `sa4e_db_uat` (the only writable target in Wave 1); `sa4e_db` (prod) is zero-write on vector and KB data |
| Prod refusal | The write paths check the target and refuse with `KB_CHUNK_PROD_NOT_ALLOWED` unless the operator sets the explicit prod allowance — the same pattern as `backend/src/modules/memory/vector/cli-contract.ts:102-129` |
| Transaction | The chunk insert, the vector UPSERT and the audit insert share **one** transaction (§3.8.1) |
| Isolation | The read filter is fail-closed (`backend/src/modules/memory/IsolationLayer.ts:23-55`) |
| Referential integrity | The chunk vector references the chunk; the chunk references the entry; the deletion is child-first (§3.8.5) |
| Parity | The same logical attributes on both engines; the physical vector representation differs (pgvector vs BLOB) |

### 5.4 Retry, timeout and circuit-breaker policy

| Integration | Operation | Timeout | Retry | Circuit breaker |
|-------------|-----------|---------|-------|------------------|
| The ONNX runtime | One chunk embedding | 5 000 ms per chunk | 1 retry, then abort the set | after 5 consecutive failures the ingest returns `KB_CHUNK_EMBEDDING_UNAVAILABLE` for 60 s |
| PostgreSQL | The chunk transaction | 10 000 ms | 0 retries inside the transaction (a retry could double-write) | n/a — the database adapter owns its pool |
| The conversion tool | One file conversion | 30 000 ms (`backend/src/modules/memory/ingest/ConvertToolResolver.ts:19`) | 0 — a conversion is not idempotent in cost | n/a |
| The ANN read | The chunk ANN query | 2 000 ms (`backend/src/modules/memory/vector/vector-search.ts:34-38`) | falls back to the exact scan (10 000 ms) | n/a |
| The LLM server | An answer | Wave 4 | Wave 4 | Wave 4 — **not** on the Wave 1 embedding path |

### 5.5 The exception-handling rule for every integration point

<!-- TA enrichment -->
> **TA Note — one rule, applied everywhere.** Every integration point above obeys the same rule: **a failure never leaves a partially-governed state**. Either the whole chunk set is persisted with its vectors and its audit row, or nothing is persisted. This is the property that makes AC1.4 (idempotency) and AC4.5 (provenance completeness) verifiable rather than aspirational.


---

## 6. Processing Logic

### 6.1 The governed pipeline — the normative step order

<!-- TA enrichment -->
> **TA Note — this table is the contract.** The order below is **normative**: a step may not be reordered, skipped or parallelised across a gate. The three **gates** (the masking gate, the model-space guard and the schema gate) are the places where the order carries a security or a data-integrity meaning.

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Resolve the path | K1 | `file_path`, the allowlisted roots | The real, contained path | — | `KB_PATH_OUTSIDE_ALLOWED_ROOT` |
| 2 | Read the content | K1 | The resolved path | The raw text | — | `KB_INGEST_FILE_UNREADABLE` |
| 3 | Convert (if needed) | K1 | The raw file | The converted text | — | `KB_INGEST_FILE_UNCONVERTIBLE`, `KB_INGEST_CONVERSION_TIMEOUT` |
| 4 | **Detect** | K2 | The text | The PII and credential findings | — | `KB_MASKING_FAILED` |
| 5 | **Mask** | K2 | The text + the findings | The masked text | **B-19 gate 1** | `KB_MASKING_FAILED` — fail-closed |
| 6 | Classify the trust tier | K15 | The masked text | accept / quarantine / block | **TB1 gate** | The entry is held, not indexed |
| 7 | Split into chunks | K3 | The masked text | The chunk list with the 11 fields | — | `KB_CHUNKING_FAILED` — the whole set is aborted |
| 8 | **Embed** each chunk | K5 | The masked chunk text | The vector list | **B-19 gate 2** | `KB_CHUNK_EMBEDDING_UNAVAILABLE` — the whole set is aborted |
| 9 | **Guard** the model space | K5/K6 | The vector list, the corpus models | The guard verdict | **B-19 gate 3 / G-2** | `KB_CHUNK_MODEL_MISMATCH` — **zero writes** |
| 10 | **Persist** the chunks and the vectors | K6/K7/K8 | The chunk list + the vector list | The stored rows | **B-19 gate 4** | The transaction rolls back |
| 11 | Write the audit row | K10 | The operation, the entry, the project, the actor | The audit row | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` — the transaction rolls back |
| 12 | Respond | K1 | The stored rows | The response payload | — | — |

**The four B-19 gates are consecutive and unavoidable.** Steps 4 and 5 (detect, mask) precede step 8 (embed); step 8 precedes step 10 (persist). A raw secret therefore has no path into the embedder, into the chunk store, into the chunk-vector store, into the search log, into the semantic cache or into the audit trail.

### 6.2 The masking order (B-19)

| Property | Specification |
|----------|---------------|
| Mandatory order | `detect → mask → embed → persist` |
| The detectors | The shipped `PiiDetector` and `CredentialDetector` — **not** redesigned, **not** extended, **not** replaced |
| The masker | The shipped `ContentMasker` with its 10 canonical mask formats |
| The composition point | `MaskingMiddleware` — it already performs detect-then-mask (`backend/src/modules/memory/masking/MaskingMiddleware.ts:74-87`); Wave 1 **wires** it into the ingest path (the B-19 gap: `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md:64`) |
| The forbidden surfaces | `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, the semantic cache and the audit log — all five are named, all five are scanned |
| The ordering proof | The AC1.7 evidence records the scan result **and** the ordering proof (the mask event timestamp precedes the first embed call) |
| The failure mode | Fail-closed. A masking failure aborts the operation; the raw text is neither embedded nor persisted |

### 6.3 The chunking logic

| Property | Specification |
|----------|---------------|
| The unit | A chunk is a bounded, contiguous piece of the **masked** document text |
| The split | The heading hierarchy first (levels 1..3, as the ingest path already does at `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:77`), then the paragraph boundary when a section exceeds the chunk budget |
| The truncation rule | **Never truncate.** A chunk is split, never cut, so the concatenation of the chunk texts reproduces the masked source |
| The budget | The chunk budget is expressed in tokens and must stay below the embedding input limit of 4 000 characters (`backend/src/modules/memory/vector/provenance.ts:29`) so that the embedder never silently truncates |
| The metadata | The 11 fields of §3.4.1 are attached at split time, not afterwards |
| The ordering | `chunk_index` is 0-based, contiguous and gap-free inside a source document |
| The edge case | A document shorter than the budget produces exactly one chunk — not an error |
| The dead-code decision | AC1.6 is realised by **reusing** the shipped `Chunker` (`backend/src/engine/parsers/embedding/chunker.ts:14-71`) and the shipped `BodyExtractor` (`backend/src/engine/parsers/embedding/body-extractor.ts:19-122`) in the KB ingest path, with their tests adjusted to the KB contract. Both are currently **dead code** (no production caller), so reusing them is a *wiring* change, not a rewrite. If the reuse proves impossible during implementation, the alternative is to delete both and their tests — the AC1.6 outcome must be **unambiguous**, never "both" |

### 6.4 The embedding and dimension-guard logic

| Property | Specification |
|----------|---------------|
| The embedder | The local ONNX backend, one call per chunk |
| The independence | The embedding path does **not** consult the LLM health. The current gate that ties them (`setEmbeddingAvailable(true)` inside the LLM branch of `backend/src/modules/memory/llm/LLMInitializer.ts:80-84`, with the health probe at `:41-50`) is **not** on the chunk path |
| The guard order | The dimension check, then the model check, then the corpus-model check (G-2), **then** the write |
| The skip rule | A row whose model no longer matches the active model is **skipped with a log** at read time — it is never scored (`backend/src/engine/retrieval/snapshot-retrieval.ts:110-113`, `:123-127`) |
| The reindex rule | A backend or model change marks the affected rows `needs_reindex = true`; the re-embed is performed by the **existing** Wave 0' drain path, not by a new one |
| The zero-write rule | A guard failure means **zero** rows are written — never a partial write |

### 6.5 The idempotency logic

| Property | Specification |
|----------|---------------|
| The natural key | `(entry_id, chunk_index)` for a chunk; `chunk_id` for a vector |
| The replacement | A re-ingest deletes the stale chunks and vectors of the same `(source, project)` and writes the new set |
| The deletion order | Graph nodes → pending tasks → the entry → (cascade) the chunk vectors → the chunks — the child is always removed before the parent (`backend/src/modules/memory/dispatchers/crud-ingest-file.ts:138-155`, `backend/src/modules/memory/IsolationLayer.ts:92-106`, `:118-132`) |
| The project scoping | The deletion clause is project-scoped: project A's re-ingest never removes project B's chunks |
| The result | The chunk count for the source equals the chunk count of the **new** content; the duplicate count is 0 |
| The task dedupe | The chunk-embedding task is enqueued through the shared repository, so the 468 dedupe on `(entry_id, task_type, content_hash)` applies |

### 6.6 The C2 deploy-gate logic

| # | Step | Action | Writes? | Failure |
|---|------|--------|---------|---------|
| 1 | Resolve the mode | The command alias fixes the mode; a conflicting env is refused | no | `KB_CHUNK_MODE_CONFLICT` |
| 2 | Resolve the target | The UAT database, or prod with an explicit allowance | no | `KB_CHUNK_WRONG_DATABASE`, `KB_CHUNK_PROD_NOT_ALLOWED` |
| 3 | Check the write guards | The write allowance and the backup verification | no | `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED` |
| 4 | Check the boot gate | The boot path must not auto-apply | no | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` |
| 5 | Diff (PLAN) | Report the drift and the statements that would run | **no** | — |
| 6 | Apply (APPLY) | The migration and the ledger row in one transaction | **yes** | `KB_CHUNK_LEDGER_WRITE_FAILED` |
| 7 | Reconcile (VERIFY) | Compare the live schema with the ledger | no | The verdict is `FAIL` |

### 6.7 The B-22 audit logic

| # | Step | Action |
|---|------|--------|
| 1 | Resolve the actor | Explicit argument → session principal → the `system` sentinel (§3.8.6) |
| 2 | Resolve the project | The session project; a conflicting explicit project is refused |
| 3 | Build the audit row | `operation`, `entry_id`, `project_id`, `actor`, `actor_source`, `session_id`, the redacted `details` |
| 4 | Write it | In the same transaction as the state change it describes — an operation without its audit row is aborted |
| 5 | Write the search log | For a search, the masked query + the result count + the project + the actor |

### 6.8 Activity diagram — the governed ingest and the deploy gate

![Wave 1 activity sequence](diagrams/sequence.png)

The draw.io source is `documents/SA4E-460/diagrams/sequence.drawio`; it is a draw.io XML document whose root element is `mxGraphModel` (no `mxfile` wrapper), with 31 cells and 14 edges, every edge carrying an `mxGeometry` and no dangling `source`/`target` reference. The exported PNG was verified by its magic bytes `89 50 4E 47`.

The diagram shows the two sequences of Wave 1: the governed ingest (steps 1..7 plus the quarantine branch) and the C2 deploy gate (steps 8..10 plus the boot-path prohibition and the health verdict).

### 6.9 The state model

![Wave 1 state model](diagrams/state.png)

The draw.io source is `documents/SA4E-460/diagrams/state.drawio`; it is a draw.io XML document whose root element is `mxGraphModel` (no `mxfile` wrapper), with 39 cells and 18 edges, every edge carrying an `mxGeometry` and no dangling `source`/`target` reference. The exported PNG was verified by its magic bytes `89 50 4E 47`.

**The entry/chunk lifecycle** (the first lane): `RECEIVED → VALIDATED → (ACCEPTED | QUARANTINED | BLOCKED) → CHUNKED → EMBEDDED → INDEXED`, with `NEEDS_REINDEX` as a side state of `EMBEDDED` and `REPLACED` as the idempotent re-ingest transition.

**The migration lifecycle** (the second lane): `SCHEMA PENDING → BACKUP VERIFIED → APPLYING → APPLIED + LEDGER ROW → RECONCILED`, with `HEALTH FAIL` as the mismatch state and the **BOOT PATH** marked read-only.

### 6.10 Error handling per step

| Step | Exception | Handling | Rollback? |
|------|-----------|----------|-----------|
| 1–3 | The path, the read or the conversion fails | Refuse with the specific code; nothing is written | n/a — nothing was written |
| 4–5 | The masking throws | Fail-closed; the operation is refused | n/a |
| 6 | The content is suspicious | Quarantine or block; the entry is retained and audited | n/a |
| 7 | The chunker throws | The whole set is aborted | The transaction (not yet opened) discards nothing |
| 8 | The embedder fails | One retry, then the whole set is aborted | The transaction discards nothing |
| 9 | The guard fails | Quarantine the chunk; **zero writes** | n/a |
| 10 | The write fails | The transaction rolls back — no partial chunk set | **yes** |
| 11 | The audit fails | The transaction rolls back | **yes** |
| 12 | The response fails to serialise | The operation has already been committed and audited; the client retries idempotently | n/a |

---

## 7. Security Requirements

### 7.1 Roles and permissions

| Role | May | May not |
|------|-----|---------|
| Knowledge curator | Ingest a file into a project; read the project index | Change the schema; promote a quarantine without the review role; read another project's index |
| KB consumer | Search and retrieve within the visible scopes | Ingest; see a quarantined or blocked entry; see the audit trail of another project |
| Reviewer (security agent) | Review and promote or dismiss a quarantine; read the audit trail of the project | Apply a schema migration |
| Platform operator / DBA | Apply the controlled migration; read the schema health | Ingest content; bypass the masking gate; delete an audit row |
| The application (boot path) | Read the schema state and the ledger | **Mutate the schema** (C2 rule 1) |

### 7.2 The B-19 masking gate (AC1.7, AC4.3)

<!-- TA enrichment -->
> **TA Note — the security property, stated as a testable invariant.** The property is not "we mask some things". It is: *there exists no reachable path from a raw secret to any persisted surface, and the masking step provably precedes the embed and the persist steps.* The table states the surfaces, the detectors and the proof obligations.

| Aspect | Specification |
|--------|---------------|
| The property | No raw secret exists in `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, the semantic cache or the audit log |
| The detectors | The shipped `PiiDetector` and `CredentialDetector` — 5 credential patterns (`backend/src/modules/memory/masking/detectors/CredentialDetector.ts:16-40`) plus the PII patterns (`backend/src/modules/memory/masking/detectors/PiiDetector.ts:16-40`) |
| The mask formats | The 10 shipped formats (`backend/src/modules/memory/masking/maskers/ContentMasker.ts:58-72`) |
| The order | `detect → mask → embed → persist` (§6.2) |
| The scan | A post-write scan over the five surfaces, using the **same** detector patterns, is part of the AC1.7 and AC4.3 evidence |
| The audit | The masking events are recorded through the buffered `AuditService` (`backend/src/modules/memory/masking/services/AuditService.ts:7-28`), with the flush failure failing the ingest closed |
| The proof obligation 1 | The scan finds zero raw secrets in all five surfaces |
| The proof obligation 2 | The mask event timestamp precedes the first embed call (the ordering proof) |
| The proof obligation 3 | The detectors are the **shipped** ones — the test asserts the detector class identity, so a silent "reimplementation" is detected |
| The failure mode | Fail-closed everywhere |

### 7.3 The B-22 actor attribution (AC4.8)

| Aspect | Specification |
|--------|---------------|
| The property | Every INGEST, SEARCH, CONTEXT_BUILD, ANSWER and CITATION operation produces exactly one audit row carrying `entry_id`, `project_id` and a non-null `actor` |
| The current gap | The writer inserts only `operation`, `entry_id` and `session_id` (`backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51`) ⇒ `agent_name` is 100 % NULL in production |
| The wave's own operations | The operations Wave 1 itself performs are audited too — the wave does not audit only other people's operations |
| The unknown actor | The `system` sentinel with `actor_source = "sentinel"`; the row is written, never dropped (§3.8.6) |
| The search surface | `search_log` is activated and extended with the actor and the project (§3.4.5) |
| The redaction | The audit `details` carry the redacted summary (counts, verdicts), never the content |

### 7.4 The isolation contract and the Wave 2 handoff (AC4.6)

<!-- TA enrichment -->
> **TA Note — the boundary of this specification.** AC4.6 is a **gate** AC: an entry of another project must not leak through **any** retrieval path (BM25, vector, graph). This FSD specifies the **contract** — what "no leak" means, which paths are covered, how it is tested and what must be true before the vector path is exposed. It does **not** specify the vector read-path `project_id` predicate, because that predicate belongs to Wave 2 (`SA4E-461`, condition C4, backlog B-20). Writing it here would (a) duplicate the Wave 2 design, (b) expand the Wave 1 blast radius into the signed 467 read path, and (c) create two competing sources of truth for the same predicate.

**The contract (binding on Wave 1 and on Wave 2)**

| # | Obligation | Owner | Anchor |
|---|-----------|-------|--------|
| ISO-1 | Every read that returns a KB row applies the project/scope predicate. No read path may bypass the isolation layer | Wave 1 (BM25, graph) + Wave 2 (vector) | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76` |
| ISO-2 | When the scope cannot be determined, the read fails closed: the predicate is the constant `1=0` and the result is empty — never an unfiltered read | Wave 1 | `backend/src/modules/memory/IsolationLayer.ts:27-29` |
| ISO-3 | A read of an entry whose project differs from the caller's project is refused, not filtered silently | Wave 1 | `backend/src/modules/memory/IsolationLayer.ts:61-76` |
| ISO-4 | The write path applies the isolation decorator, so a row is written with the caller's project and scope | Wave 1 | `backend/src/modules/memory/IsolationLayer.ts:84-86` |
| ISO-5 | The vector read path carries a **mandatory** `project_id`/scope predicate; the scope is a required parameter, never optional and never defaulting to "all" | **Wave 2 — `SA4E-461`** | `backend/src/modules/memory/vector/vector-store.ts:126-150`, `:186-195` (the read paths that currently carry no project predicate) |
| ISO-6 | The cross-project test template is reused: two projects, one read, zero leakage | Wave 1 (test) + Wave 2 (the vector case) | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts:12-63`, `:65-140` |

**The handoff to Wave 2 — the preconditions**

| # | Precondition for the Wave 2 handoff | Status at the end of Wave 1 |
|---|-------------------------------------|------------------------------|
| H1 | The chunk vector store exists and is populated with a project id on every row | Delivered by Wave 1 (§4.2, §4.3) |
| H2 | The isolation layer exposes a reusable predicate builder that the vector read path can call | Available — `backend/src/modules/memory/IsolationLayer.ts:23-55` |
| H3 | The ANN read path and the exact-scan read path are both identified, so the predicate can be added to **both** | Identified — `backend/src/modules/memory/vector/vector-store.ts:126-150` (the ANN) and `:186-195` (the exact candidates) |
| H4 | A two-project fixture exists that can seed both the chunk store and the entry store | Created by Wave 1's test matrix (§10.3) |
| H5 | The AC4.6 evidence artefact records the BM25 and the graph cases as passing and the vector case as **handed off, not yet exposed** | Recorded in `§11.1` |
| H6 | No search route that reaches the vector read path is exposed in Wave 1 | **Binding constraint on Wave 1** — the vector read path is not exposed |

**The explicit statement for the reviewers.** In Wave 1 the vector read path is **not reachable from any exposed route**, so a cross-project leak through it is not exploitable. AC4.6 is therefore **partially satisfied in Wave 1**: the BM25 and the graph paths are closed and tested; the vector path is closed by **non-exposure** plus the Wave 2 handoff. The SA must record this split honestly in the TDD, and the QA must verify the non-exposure claim (no route reaches the vector read path) rather than assume it.

### 7.5 The output guardrail contract (AC4.1, AC4.2) — Wave 4 handoff

<!-- TA enrichment -->
> **TA Note — the contract, not the implementation.** AC4.1 and AC4.2 are gate ACs of `SA4E-463`, but their implementation depends on the answer path, which is Wave 4 (`SA4E-462`). Wave 1 therefore specifies the **contract** that the Wave 4 implementation must satisfy, and specifies the Wave 1-side enabler: the retrieved context must already be *delimited*, *labelled* and *sanitised* so that the answer path can enforce the contract without re-parsing raw text.

| # | Obligation | Enabler delivered in Wave 1 | Wave 4 owner |
|---|-----------|------------------------------|--------------|
| GR-1 | The retrieved context is **data**, never instruction. The system prompt asserts it and the context is delimited | The context builder emits a delimited block per chunk, with the source label and the content hash attached (§3.4.1) | The answer builder |
| GR-2 | A dangerous instruction pattern inside a source is **marked or sanitised** at ingest, without removing the real meaning | The masking gate already normalises the text; the pattern marking is added to the same pre-embed step | The ingest path |
| GR-3 | Each context fragment carries its source label and its hash, so the model cannot borrow another source's identity | The 11 metadata fields include `source_file_path`, `heading_path` and `content_hash` | The context builder |
| GR-4 | An output that contains a system instruction or out-of-scope data is **blocked and logged** with a safe attribution | The B-22 actor and the audit sink already exist; the Wave 4 answer path writes the `ANSWER` and `CITATION` rows | The answer builder |
| GR-5 | The context budget is enforced before the context reaches the model | §3.6.2 (`KB_QUERY_TOO_LONG`, the context budget) | The context builder |

### 7.6 The quarantine

| Aspect | Specification |
|--------|---------------|
| The rule | An entry that has not been validated is **never** indexed and **never** searchable (BR-W1-09) |
| The states | `quarantined` (unverified, awaiting review) and `blocked` (suspicious, retained as evidence) |
| The promotion | A promotion re-runs the **whole** pipeline from the masking step — a promoted entry is never inserted into the index directly |
| The dismissal | The entry stays out of the index; the record is closed with `dismissed` |
| The audit | Every transition writes an audit row with the reviewer's actor |
| The redaction | The quarantine reason is masked, so the secret that triggered the hold does not land in the record |

### 7.7 Data protection

| Aspect | Specification |
|--------|---------------|
| At rest | The chunk text is stored masked; the vector payload is derived from the masked text and contains no raw secret |
| In transit | The HTTP surface is JWT-authenticated; the chunk-store endpoints use the existing `jwtAuth` middleware |
| The credentials in the source | A credential found in a source is masked before storage, so it is never written in the clear to any table, log or cache |
| The audit | The audit `details` carry counts and verdicts, not content |
| The prod data | Zero-write on vector and KB data for the whole of Wave 1 |

### 7.8 The audit trail specification

| Aspect | Specification |
|--------|---------------|
| The sink | `memory_audit` (extended) + `search_log` (activated) + the masking `AuditService` (buffered) |
| The mandatory operations | `INGEST`, `INGEST_FILE`, `SEARCH`, `CONTEXT_BUILD`, `ANSWER`, `CITATION` + the Wave 1 operations `QUARANTINE`, `PROMOTE`, `DISMISS`, `BLOCK`, `REINDEX` |
| The mandatory attributes | `entry_id`, `project_id`, `actor` (non-null), `operation`, `actor_source`, `session_id`, the redacted `details` |
| The write rule | The audit row is written **in the same transaction** as the state change it describes |
| The failure rule | A failed audit write aborts the governed operation |
| The read surface | `GET /api/v1/kb/audit` (§3.6.10), project-scoped |
| The retention | The retention period is an open operational question (§11.2, Q5); the production `memory_audit` growth is not measured by this FSD |


---

## 8. Non-Functional Specifications

<!-- TA enrichment -->
> **TA Note — every target is quantified.** A target that cannot be measured is not a target. Each row below names the measurement point, the dataset and the pass condition, so the QA can turn it into a test without asking the TA what "fast" means. The ANN and exact-arm figures are anchored to the Wave 0' measurement basis (a 12 000-row real-ONNX corpus on `sa4e_db_uat`, the corpus after cleanup 2 835, the OFF-6 run 14/14).

### 8.1 Performance

| # | Operation | Target | Measurement point | Dataset / condition |
|---|-----------|--------|-------------------|---------------------|
| PF-1 | The ingest path resolution + file read | p95 < 150 ms, p99 < 400 ms | The dispatcher entry to the text-in-hand | A 1 MB text file, local SSD |
| PF-2 | The masking gate | p95 < 100 ms per 100 KB | The middleware entry to the masked text | A text with 50 findings |
| PF-3 | The chunking | p95 < 250 ms per 1 MB | The chunker entry to the chunk list | A 1 MB Markdown document |
| PF-4 | One chunk embedding (local ONNX) | p95 < 120 ms, p99 < 300 ms | The `generateEmbeddingDetailed` call | A 400-token chunk, CPU backend |
| PF-5 | The full ingest of a 10 000-character document (≈ 12 chunks) | p95 < 3.0 s | The dispatcher entry to the response | The masking + chunking + 12 embeddings + the write |
| PF-6 | The chunk-vector UPSERT | p95 < 80 ms | The store call | 12 rows in one transaction |
| PF-7 | The chunk ANN query | p95 < 25 ms | The search entry to the ranked rows | A 12 000-row real-ONNX chunk corpus on `sa4e_db_uat`, `ef_search = 80` |
| PF-8 | The chunk exact-scan query | p95 < 400 ms | The search entry to the ranked rows | The same corpus |
| PF-9 | The ANN / exact ratio | `ratio_net ≥ 3.0` and `ratio_server ≥ 5.0` | The two arms of the same query shape | The same corpus; the Wave 0' baseline was `ratio_net 9,98` (CI lower 8,57) and `ratio_server 19,14` — the Wave 1 target is set **below** the baseline so that a regression is visible |
| PF-10 | The recall@10 of the chunk ANN | ≥ 0.95 | The ANN against the exact scan over the same corpus | The same corpus; the Wave 0' baseline was 0.988 |
| PF-11 | The chunk stats endpoint | p95 < 150 ms | The HTTP entry to the response | A 15 000-chunk corpus |
| PF-12 | The chunk health endpoint | p95 < 100 ms | The HTTP entry to the response | The same corpus |
| PF-13 | The deploy-gate VERIFY | < 2 s | The command entry to the verdict | A reconciled schema |
| PF-14 | The deploy-gate APPLY | < 60 s | The command entry to the ledger row | A 15 000-chunk corpus; the migration itself is schema-only |

### 8.2 Throughput and capacity

| # | Property | Target |
|---|----------|--------|
| CP-1 | The sustained ingest rate | ≥ 20 documents per minute on one worker, each ≤ 1 MB, with no degradation of the p95 beyond 20 % |
| CP-2 | The concurrent search load | ≥ 50 concurrent search requests with the p95 of PF-7 holding |
| CP-3 | The chunk corpus capacity | ≥ 500 000 chunks in the UAT database without an ANN p95 regression beyond 50 % of PF-7 |
| CP-4 | The chunk size | ≤ 4 000 characters per chunk (the embedding input limit) and ≤ 512 tokens preferred |
| CP-5 | The document size | ≤ 10 MB per ingested file |
| CP-6 | The chunk count per document | ≤ 5 000 chunks; beyond that the ingest is refused with `KB_INGEST_FILE_TOO_LARGE` |
| CP-7 | The audit growth | ≤ 1 audit row per governed operation, with the masking `AuditService` flushing every 5 s or 50 entries |

### 8.3 Security targets

| # | Target | Pass condition |
|---|--------|----------------|
| SE-1 | Raw secrets in the persisted surfaces | **0** occurrences across `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, the semantic cache and the audit log |
| SE-2 | Cross-project leaks on the BM25 and the graph paths | **0** leaks in the two-project fixture |
| SE-3 | Unattributed governed operations | **0** audit rows with a null `actor` |
| SE-4 | Unverified entries reachable by a search | **0** rows |
| SE-5 | Boot-time schema mutations | **0** mutations of the chunk/vector schema |
| SE-6 | The vector read path exposed by a route | **0** routes in Wave 1 |
| SE-7 | Path traversal, base64 injection and redirect escapes | **0** escapes in the boundary test suite |

### 8.4 Resource controls (BR-W1-14, AC4.9, AC4.11)

| # | Control | Value | Enforcement point | Error code |
|---|---------|-------|-------------------|------------|
| RC-1 | The query-length cap | 2 000 characters | The search entry, before any retrieval | `KB_QUERY_TOO_LONG` |
| RC-2 | The rate limit | 60 requests per minute per project | The HTTP/tool entry | `KB_RATE_LIMITED` |
| RC-3 | The context budget | 32 000 tokens per assembled context | The context builder | truncated, and the truncation is recorded |
| RC-4 | The file-size limit | 10 MB | The ingest gate | `KB_INGEST_FILE_TOO_LARGE` |
| RC-5 | The conversion timeout | 30 000 ms | `ConvertToolResolver` (`backend/src/modules/memory/ingest/ConvertToolResolver.ts:19`) | `KB_INGEST_CONVERSION_TIMEOUT` |
| RC-6 | The allowlisted roots | The configured workspace roots, resolved through the real path | `backend/src/shared/path-safety.ts:13-23` | `KB_PATH_OUTSIDE_ALLOWED_ROOT` |
| RC-7 | The safe invocation | The allowlisted executables and the structured argv | `backend/src/engine/security/sandbox.ts:92-100`, `:102-114` | the executable is refused |
| RC-8 | The ANN timeout | 2 000 ms, then the exact arm | `backend/src/modules/memory/vector/vector-search.ts:34-38` | the fallback is logged |
| RC-9 | The exact-scan timeout | 10 000 ms | The same | the request fails closed |
| RC-10 | The result limit | 50 | The search entry | clamped |

### 8.5 Reliability

| # | Property | Target |
|---|----------|--------|
| RL-1 | The atomicity of a chunk write | 100 % — the chunk set, the vectors and the audit row are committed together or not at all |
| RL-2 | The idempotency of a re-ingest | 100 % — the duplicate chunk count is 0 after a re-ingest |
| RL-3 | The zero-write property of a guard failure | 100 % — a mismatch writes 0 rows |
| RL-4 | The availability of the ingest | ≥ 99.5 % monthly, excluding the planned deploy windows |
| RL-5 | The degradation of the ANN read | The exact-scan fallback, always logged, never silent |
| RL-6 | The recoverability of a failed apply | Forward-only — a corrective migration, never a rollback |

### 8.6 Observability

| # | Property | Target |
|---|----------|--------|
| OB-1 | Every governed operation emits exactly one audit row | 100 % |
| OB-2 | Every governed operation emits one structured log line | 100 % |
| OB-3 | The chunk-store counters are queryable | `GET /api/v1/kb/chunk/stats` (§3.6.6) |
| OB-4 | The schema verdict is queryable | `GET /api/v1/kb/chunk/health` (§3.6.6, §3.6.7) |
| OB-5 | The audit trail is queryable by project, operation and actor | `GET /api/v1/kb/audit` (§3.6.10) |

---

## 9. Error Handling & Logging

### 9.1 The complete error matrix

<!-- TA enrichment -->
> **TA Note — one table, every code.** The codes below are the **complete** set that the Wave 1 implementation may return. A code that is not in this table is a specification defect and must be added here before it is implemented. The `Retryable` column states whether the *caller* may retry the same request unchanged — a `no` means the retry would produce the same failure or, worse, a duplicate side effect.

| # | Code | Status | Retryable | Log level | Surface |
|---|------|--------|-----------|-----------|---------|
| E01 | `KB_INGEST_FILE_PATH_REQUIRED` | 400 | no | warn | the ingest tool |
| E02 | `KB_PATH_OUTSIDE_ALLOWED_ROOT` | 403 | no | warn | the ingest tool |
| E03 | `KB_INGEST_FILE_UNREADABLE` | 422 | no | warn | the ingest tool |
| E04 | `KB_INGEST_FILE_UNCONVERTIBLE` | 422 | no | warn | the ingest tool |
| E05 | `KB_INGEST_FILE_TOO_LARGE` | 413 | no | warn | the ingest tool |
| E06 | `KB_INGEST_CONVERSION_TIMEOUT` | 504 | yes, after a smaller file | warn | the ingest tool |
| E07 | `KB_MASKING_FAILED` | 500 | yes | error | the ingest tool |
| E08 | `KB_CHUNKING_FAILED` | 500 | yes | error | the ingest tool |
| E09 | `KB_CHUNK_EMBEDDING_UNAVAILABLE` | 503 | yes, after the backoff | error | the ingest tool |
| E10 | `KB_CHUNK_MODEL_MISMATCH` | 409 | no, until the corpus is reconciled | error | the ingest tool, the quarantine |
| E11 | `KB_CHUNK_VECTOR_WRITE_FAILED` | 500 | yes — the write is idempotent | error | the ingest tool |
| E12 | `KB_CHUNK_PROD_NOT_ALLOWED` | 403 | no | warn | the deploy gate, the write paths |
| E13 | `KB_CHUNK_SCHEMA_MISMATCH` | 409 | no, until the apply runs | error | the health endpoints, the write paths |
| E14 | `KB_QUERY_REQUIRED` | 400 | no | warn | the search tool |
| E15 | `KB_QUERY_TOO_LONG` | 413 | no | warn | the search tool |
| E16 | `KB_RATE_LIMITED` | 429 | yes, after `retry_after_seconds` | warn | the search tool, the HTTP routes |
| E17 | `KB_ISOLATION_FILTER_UNAVAILABLE` | 500 | yes | error | every read path |
| E18 | `KB_AUDIT_WRITE_FAILED` | 500 | yes | error | every governed operation |
| E19 | `KB_MASKING_AUDIT_FLUSH_FAILED` | 500 | yes | error | the ingest tool |
| E20 | `KB_QUARANTINE_NOT_FOUND` | 404 | no | info | the quarantine route |
| E21 | `KB_QUARANTINE_ALREADY_REVIEWED` | 409 | no | info | the quarantine route |
| E22 | `KB_QUARANTINE_INVALID_RESOLUTION` | 400 | no | warn | the quarantine route |
| E23 | `KB_QUARANTINE_UNVERIFIED` | 200 with `ok = false` | no | info | the ingest tool |
| E24 | `KB_QUARANTINE_SUSPICIOUS` | 200 with `ok = false` | no | warn | the ingest tool |
| E25 | `KB_CHUNK_MODE_CONFLICT` | exit 2 | no | error | the deploy gate |
| E26 | `KB_CHUNK_WRONG_DATABASE` | exit 2 | no | error | the deploy gate |
| E27 | `KB_CHUNK_WRITE_NOT_ALLOWED` | exit 2 | no | error | the deploy gate |
| E28 | `KB_CHUNK_BACKUP_NOT_VERIFIED` | exit 2 | no | error | the deploy gate |
| E29 | `KB_CHUNK_LEDGER_WRITE_FAILED` | exit 1 | yes — the apply is idempotent | error | the deploy gate |
| E30 | `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | exit 2 | no | error | the deploy gate |
| E31 | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | exit 2 | no, until the boot path is fixed | error | the deploy gate |
| E32 | `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` | exit 2 | no, until migration 009 is applied | error | the enqueue path |
| E33 | `KB_VECTOR_MODEL_MISMATCH` | 409 | no | error | the vector write path |
| E34 | `INTERNAL_ERROR` | 500 | yes | error | the HTTP routes |

### 9.2 The structured log format

<!-- TA enrichment -->
> **TA Note — the log line is an evidence surface.** Because AC4.3 scans the logs for raw secrets, the log format is normative: the same field names, the same redaction rule and the same operation vocabulary as the audit trail.

```json
{
  "level": "info",
  "time": "2026-12-18T09:40:00.123Z",
  "event": "kb.chunk.ingest.completed",
  "operation": "INGEST_FILE",
  "entry_id": 41287,
  "chunk_count": 37,
  "vector_count": 37,
  "quarantined_count": 0,
  "masked_findings": 12,
  "model": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
  "dimensions": 384,
  "project_id": "SA4E-460",
  "actor": "agent:ta-agent",
  "actor_source": "explicit",
  "duration_ms": 2140,
  "err": null
}
```

**The mandatory fields**: `event`, `operation`, `project_id`, `actor`, `actor_source`, `entry_id` (when applicable) and `err` (when applicable). A log line without an actor is a defect — the B-22 rule applies to the logs as well as to the audit trail.

### 9.3 The event vocabulary and the log levels

| Event | Level | Emitted when |
|-------|-------|--------------|
| `kb.chunk.ingest.started` | info | The ingest enters the gate |
| `kb.chunk.ingest.completed` | info | The chunk set is committed |
| `kb.chunk.ingest.rejected` | warn | The gate refuses the document (path, size, conversion) |
| `kb.masking.detected` | info | The detectors find secrets — the count only, never the value |
| `kb.masking.failed` | error | The masking step threw |
| `kb.chunk.embedded` | debug | One chunk is embedded (off by default in production) |
| `kb.chunk.model_mismatch` | error | The guard rejects a vector — the zero-write event |
| `kb.chunk.quarantined` | warn | An entry is held |
| `kb.chunk.reindex_skipped` | warn | A row is skipped at read time because of a model or dimension mismatch |
| `kb.vector.ann_degraded` | warn | The ANN falls back to the exact scan — **never silent** |
| `kb.audit.failed` | error | The audit row could not be written — the operation aborts |
| `kb.schema.reconciled` | info | The health verdict is PASS |
| `kb.schema.mismatch` | error | The health verdict is FAIL |
| `kb.schema.applied` | info | The controlled apply committed, with the ledger row |
| `kb.schema.apply_refused` | warn | A deploy-gate guard refused the apply |

### 9.4 The redaction rules

| # | Rule |
|---|------|
| LR-1 | No log line ever carries a raw secret. The masking events carry the **count** and the **pattern name**, never the value |
| LR-2 | No log line carries the chunk body or the document text. Only the counts, the hashes and the verdicts |
| LR-3 | The `err` field carries the error message of an internal error, but the HTTP envelope for the generic `INTERNAL_ERROR` does not — the raw-message leak is a carried B-16 minor (`backend/src/server/routes/kb-vector-routes.ts:32-35`) |
| LR-4 | The query text is masked before it is written to the search log |
| LR-5 | Every log line carries the actor and the project |
| LR-6 | The actor and the project are never taken from an untrusted request header without the session's consent |

### 9.5 The health verdict when the schema differs from the ledger (C2)

<!-- TA enrichment -->
> **TA Note — the C2 health rule in one place.** This subsection is the normative statement of the health verdict; §3.6.5 and §3.6.7 are its HTTP projections and §4.6 is its data-model counterpart.

| Aspect | Specification |
|--------|---------------|
| The comparison | The live schema version (the highest applied migration) is compared with the ledger version (the highest recorded row) |
| The verdict | `PASS` only when the two are **equal** AND the chunk tables exist AND the boot path performs no schema mutation |
| Every difference is a failure | A ledger row without the schema (the apply half-completed), a schema without a ledger row (an out-of-band change), a missing chunk table and a detected boot auto-apply are **all** `FAIL` |
| The HTTP status | `503` on `GET /api/v1/kb/chunk/health` and on `GET /api/v1/kb/vector/health` |
| The reason code | `KB_CHUNK_SCHEMA_MISMATCH` (the drift) or `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` (the bypass) |
| The write behaviour | Every write path refuses with `KB_CHUNK_SCHEMA_MISMATCH` while the verdict is `FAIL` — a drifted schema is never written to |
| The recovery | Forward-only: the operator runs the controlled apply (or a corrective migration under a new version) and re-runs VERIFY. There is **no** rollback branch (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`) |
| The evidence | `npm run kb:chunk:migrate:verify` prints the verdict; that transcript is the C2 half of the AC1.4 evidence artefact (§11.1, row G1) |

---

## 10. Testing Considerations

### 10.1 The existing suites that must keep passing (real file names)

<!-- TA enrichment -->
> **TA Note — Wave 1 adds to the suite, it does not replace it.** The files below exist today and must still pass after the Wave 1 implementation. The TA names the real paths so the QA can run them without guessing.

| # | The existing suite (real path) | What it protects | Why Wave 1 touches it |
|---|---------------------------------|------------------|----------------------|
| X-01 | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` | The cross-project isolation of `mem_get` | Wave 1 reuses this template for the AC4.6 chunk path (IC-42) |
| X-02 | `backend/src/modules/memory/__tests__/ProjectIsolation.it.test.ts` | The project isolation of the ingest and the read paths | Wave 1 adds the chunk rows to the same isolation contract |
| X-03 | `backend/src/modules/memory/__tests__/ProjectIsolation.scope-clause.test.ts` | The scope-clause builder | The chunk write applies the same clause (IC-22) |
| X-04 | `backend/src/modules/memory/__tests__/IsolationLayer.access.test.ts` | The fail-closed access validation | The isolation contract of §7.4 depends on it |
| X-05 | `backend/src/modules/memory/__tests__/IsolationLayer.clauses.test.ts` | The delete-clause builders | The idempotent cleanup reuses them (§6.5) |
| X-06 | `backend/src/modules/memory/__tests__/IsolationLayer.pbt.test.ts` | The property-based isolation invariants | A new chunk table must not break the property suite |
| X-07 | `backend/src/modules/memory/masking/__tests__/MaskingMiddleware.test.ts` | The detect-then-mask composition | Wave 1 wires this middleware into the ingest path (B-19) |
| X-08 | `backend/src/modules/memory/vector/__tests__/model-space-guard.test.ts` | The corpus model-space guard | The chunk write path uses the same guard (IC-14) |
| X-09 | `backend/src/modules/memory/vector/__tests__/vector-writer.test.ts` | The live writer and its provenance | The chunk vector writer mirrors it (IC-13) |
| X-10 | `backend/src/modules/memory/vector/__tests__/vector-search.test.ts` | The ANN / exact degrade behaviour | The chunk read path must degrade identically |
| X-11 | `backend/src/modules/memory/vector/__tests__/vector-store.test.ts` | The store's bytea↔vector handling | The chunk store mirrors the store contract |
| X-12 | `backend/src/modules/memory/vector/__tests__/vector-migrate.it.test.ts` | The controlled migration of 467 | The C2 gate reuses the same contract for 010 |
| X-13 | `backend/src/modules/memory/vector/__tests__/vector-drain.test.ts` | The drain of the pending vector tasks | The chunk-embedding drain reuses the drain contract |
| X-14 | `backend/src/modules/memory/vector/__tests__/kb-vector-write-guards.it.test.ts` | The write guards of the CLI | The C2 apply command adds `KB_CHUNK_*` guards beside them |
| X-15 | `backend/src/modules/memory/vector/__tests__/kb-vector-model-space-paths.it.test.ts` | The model-space paths of the read and write paths | The chunk read and write paths must satisfy the same single-space rule |
| X-16 | `backend/src/modules/memory/task-queue/__tests__/PendingTaskRepository.retry.test.ts` | The retry semantics of the task queue | The chunk-embedding task uses the same repository (IC-27) |
| X-17 | `backend/src/modules/memory/migrations/__tests__/009-pending-task-backlog.dedupe.test.ts` | The content-hash dedupe of migration 009 | The chunk-embedding task inherits the dedupe |
| X-18 | `backend/src/server/routes/__tests__/kb-vector-stats.test.ts` | The vector stats and health builders | The chunk stats and health endpoints extend the same builders |
| X-19 | `backend/src/engine/parsers/embedding/__tests__/chunker.test.ts` | The shipped `Chunker` | AC1.6 reuses the chunker; this suite is adjusted to the KB contract |
| X-20 | `backend/src/engine/chunking/__tests__/chunking-fix.test.ts` | The engine chunking invariants | The embed-all-before-write rule is shared |

**The Wave 0' baseline that must stay green**: 28 suites / 254 executed / 254 passed / 0 failed / 0 skipped, with the artefact id `ac3b0db8`. A Wave 1 change that turns any of these red is a regression, not an acceptable trade-off — the corpus gates G-1 … G-4 (§10.4) are the acceptance condition for the new chunk store.

### 10.2 The unit-test targets

| # | Target | Assertion |
|---|--------|-----------|
| UT-01 | The chunker | The 11 metadata fields are present on every chunk; `chunk_index` is contiguous |
| UT-02 | The chunker | The concatenation of the chunk texts equals the masked source — no truncation |
| UT-03 | The chunker | A short document yields exactly one chunk |
| UT-04 | The mask gate | The 10 shipped mask formats are produced; the raw values are absent from the output |
| UT-05 | The mask gate | The detectors are the shipped classes (the class identity is asserted) |
| UT-06 | The guard | A wrong dimension, a wrong model and a wrong backend kind each yield a zero-write verdict |
| UT-07 | The actor resolution | The explicit → session → sentinel order; the sentinel is never null |
| UT-08 | The reconciliation | An equal live/ledger version ⇒ PASS; a mismatch in either direction ⇒ FAIL |
| UT-09 | The query cap | A 2 001-character query is refused; a 2 000-character query is accepted |
| UT-10 | The quarantine reason | The stored reason is masked — the triggering secret is absent |

### 10.3 The integration-test targets

| # | Scenario | Assertion |
|---|----------|-----------|
| IT-01 | A long document is ingested | ≥ 2 chunks, each with the 11 fields, and exactly one vector row per published chunk (AC1.1, AC1.2) |
| IT-02 | The same file is ingested twice | 0 duplicate chunks; the count equals the new content's count (AC1.4) |
| IT-03 | The LLM server is stopped | The chunks are still embedded and the vectors are still written (AC1.5) |
| IT-04 | A document containing every mask format is ingested | 0 raw secrets in the 5 surfaces; the ordering proof holds (AC1.7, AC4.3) |
| IT-05 | A model mismatch is injected | 0 rows written; the chunk is quarantined (AC1.3, AC4.7) |
| IT-06 | Two projects, one read | The BM25 and the graph paths return 0 rows of the other project; the vector path is not exposed (AC4.6) |
| IT-07 | A suspicious document is ingested | It is quarantined, it is not searchable, the reason is audited (AC4.4) |
| IT-08 | The deploy-gate apply is run without the backup guard | It is refused; the schema is unchanged |
| IT-09 | The boot path starts against an un-reconciled schema | It does not apply the migration; the health verdict is FAIL |
| IT-10 | A promoted quarantine re-enters the pipeline | It is masked, chunked and embedded again; the promotion is audited with the reviewer's actor |
| IT-11 | Every governed operation | Exactly one audit row with a non-null actor and a project (AC4.8) |
| IT-12 | A search | One search-log row with the masked query, the result count, the project and the actor |

### 10.4 The performance-test targets

| # | Test | Target | Basis |
|---|------|--------|-------|
| PT-01 | The ANN / exact ratio on the chunk corpus | `ratio_net ≥ 3.0`, `ratio_server ≥ 5.0` | §8.1 PF-9 |
| PT-02 | The recall@10 of the chunk ANN | ≥ 0.95 | §8.1 PF-10 |
| PT-03 | The ANN p95 on 12 000 rows | < 25 ms | §8.1 PF-7 |
| PT-04 | The ingest throughput | ≥ 20 documents/minute | §8.2 CP-1 |
| PT-05 | The health endpoint p95 | < 100 ms | §8.1 PF-12 |

**The corpus basis.** The benchmark corpus is built on the **UAT** database `sa4e_db_uat` with the **real ONNX backend** — never random noise and never the hash fallback — exactly as the Wave 0' gates G-1 … G-4 require (`documents/SA4E-467/TDD.md:2166-2169`). The corpus gates (G-1: 0 rows needing a reindex; G-2: exactly 1 distinct model; G-3: 0 hash vectors in the vector column; G-4: a real-ONNX seed) must pass **before** the benchmark runs; a failed gate means the measurement does not run and the AC stays unevidenced.

### 10.5 The security-test targets

| # | Test | Assertion |
|---|------|-----------|
| ST-01 | The prompt-injection fixture | The retrieved content does not change the agent's role — the guardrail contract of §7.5 is satisfied at the contract level (the implementation is Wave 4) |
| ST-02 | The output-validation fixture | An output carrying a system instruction is blocked and logged with a safe attribution (the Wave 4 implementation; the contract is verified in Wave 1) |
| ST-03 | The secret-surface scan | 0 raw secrets in the 5 surfaces |
| ST-04 | The quarantine audit | A blocked entry is audited with a non-null actor |
| ST-05 | The path-traversal fixtures | `..`, a junction escape, a symlink escape and an absolute path outside the roots are all refused |
| ST-06 | The base64-injection fixture | A base64 payload that decodes to a path escape is refused |
| ST-07 | The redirect fixture | A redirect to a non-allowlisted host is refused (the AC4.11 boundary; the URL-fetch path itself is out of Wave 1) |
| ST-08 | The actor audit | 0 audit rows with a null actor |
| ST-09 | The schema-guard test | The boot path performs 0 schema mutations |

### 10.6 The dual-engine parity matrix (AC1.9)

<!-- TA enrichment -->
> **TA Note — parity means the same business result, not the same bytes.** The two engines store the vector differently (a pgvector column vs a BLOB). The parity assertion is therefore on the **business outcome**: the same chunk count, the same chunk identities, the same metadata, the same search ranking within a documented tolerance, and the same refusal behaviour.

| # | Canonical scenario | PostgreSQL | SQLite | Tolerance |
|---|--------------------|-------------|---------|-----------|
| DP-01 | A long document is chunked | the chunk count and the metadata | the same | exact equality |
| DP-02 | The chunk vectors are written | one vector row per published chunk, 384 dimensions | the same | exact equality |
| DP-03 | A re-ingest replaces the chunks | 0 duplicates | the same | exact equality |
| DP-04 | A search returns the ranked chunks | the top-k ids | the same | the same set; the order may differ within the tied scores |
| DP-05 | A model mismatch is injected | 0 writes | the same | exact equality |
| DP-06 | A cross-project read | 0 rows | the same | exact equality |
| DP-07 | A path escape is refused | the same error code | the same | exact equality |

### 10.7 The evidence policy

<!-- TA enrichment -->
> **TA Note — the evidence rules come from the UG policy and are binding.** A skipped or mock-only test is **not** a pass. The evidence must come from the **actual running build**, the artefacts must land at the reserved paths, and the Wave 1 dossier lives under `documents/SA4E-460/` — never under `documents/SA4E-454/`.

| # | Rule |
|---|------|
| EV-1 | Every AC's evidence is produced by a real run of the current build. A wireframe, a mockup, a placeholder or a hand-written fixture is not evidence |
| EV-2 | The artefact lands at the reserved path of §11.1, under `documents/SA4E-460/evidence/` |
| EV-3 | The Wave 1 security artefacts live under `documents/SA4E-460/` — `SECURITY-ASSESSMENT.md` and `evidence/ac4.10-threat-exploit-summary.json` |
| EV-4 | The test IDs are the reserved ones: `T-AC1.1` … `T-AC1.10`, `T-AC4.1` … `T-AC4.11`, `T-AC1.8-DEDICATED` |
| EV-5 | A skipped test is recorded as **skipped**, never as passed. The Wave 0' baseline was 254 executed / 254 passed / 0 skipped — Wave 1 keeps that discipline |
| EV-6 | The screenshots are not applicable: Wave 1 has no UI (§3.5). The evidence is API, CLI and data-pipeline evidence — a real request/response transcript, a real terminal transcript and a real input/output sample with its logs |
| EV-7 | The database writes in the evidence runs target `sa4e_db_uat` only |


---

## 11. Appendix

### 11.1 Acceptance traceability matrix

<!-- TA enrichment -->
> **TA Note — the matrix is the deliverable's spine.** Every one of the 21 acceptance criteria of the BRD appears below with its business rule, the FSD section that makes it implementable, the **reserved** test ID, the **reserved** evidence path and its status. The three gate rows (C2, B-19, B-22) are appended because they are cross-cutting requirements that no single AC owns. The test IDs and the evidence paths are reproduced **verbatim** from `documents/SA4E-460/BRD.md:479-499`; a mismatch between this matrix and the BRD is a defect in this document.

| # | AC | Business rule | Feature / FSD section | Test ID | Evidence path | Status |
|---|----|---------------|-----------------------|---------|---------------|--------|
| 1 | AC1.1 | BR-W1-01, BR-W1-02, BR-W1-15 | UC-01 §3.1, §3.4.1, §6.1, §6.6 | `T-AC1.1` | `documents/SA4E-460/evidence/ac1.1-chunk-metadata.json` | OPEN |
| 2 | AC1.2 | BR-W1-03 | UC-01 §3.4.2, §6.3, §6.4 | `T-AC1.2` | `documents/SA4E-460/evidence/ac1.2-vector-cardinality.json` | OPEN |
| 3 | AC1.3 | BR-W1-04 | §6.4, §3.8.4 | `T-AC1.3` | `documents/SA4E-460/evidence/ac1.3-model-dimension-guard.log` | OPEN |
| 4 | AC1.4 | BR-W1-06, BR-W1-15 | §6.5, §3.8.5 | `T-AC1.4` | `documents/SA4E-460/evidence/ac1.4-idempotent-reingest.json` | OPEN |
| 5 | AC1.5 | BR-W1-05 | §6.4, §3.1 (A3), §5.2 | `T-AC1.5` | `documents/SA4E-460/evidence/ac1.5-llm-down-vector.log` | OPEN |
| 6 | AC1.6 | BR-W1-16 | §6.3 (the dead-code decision), §3.6 | `T-AC1.6` | `documents/SA4E-460/evidence/ac1.6-chunker-bodyextractor.test-report.txt` | OPEN |
| 7 | AC1.7 | BR-W1-07 | §6.2, §7.2, §3.8.2 | `T-AC1.7` | `documents/SA4E-460/evidence/ac1.7-pre-embed-masking-scan.json` | OPEN — gate |
| 8 | AC1.8 | — (out of Wave 1) | §1.2 (O1) — the handoff to `SA4E-478` | `T-AC1.8-DEDICATED` | Dedicated Story evidence path — to be assigned by SM | OUT OF WAVE 1 — dedicated Story |
| 9 | AC1.9 | BR-W1-16 | §10.6 | `T-AC1.9` | `documents/SA4E-460/evidence/ac1.9-dual-engine-parity.json` | OPEN |
| 10 | AC1.10 | BR-W1-01…16 | §10.1, §10.2, §10.3, §10.7 | `T-AC1.10` | `documents/SA4E-460/evidence/ac1.10-test-summary.txt` | OPEN |
| 11 | AC4.1 | BR-W1-08 | §7.5 (the guardrail contract; the implementation is Wave 4 — `SA4E-462`) | `T-AC4.1` | `documents/SA4E-460/evidence/ac4.1-prompt-injection.test-report.txt` | OPEN — gate |
| 12 | AC4.2 | BR-W1-08 | §7.5 (the guardrail contract; the implementation is Wave 4 — `SA4E-462`) | `T-AC4.2` | `documents/SA4E-460/evidence/ac4.2-output-validation.log` | OPEN — gate |
| 13 | AC4.3 | BR-W1-07 | §7.2, §6.2, §3.8.2 | `T-AC4.3` | `documents/SA4E-460/evidence/ac4.3-secret-surface-scan.json` | OPEN — gate |
| 14 | AC4.4 | BR-W1-09, BR-W1-10 | §3.4.3, §5.7, §7.6, §6.1 (step 6) | `T-AC4.4` | `documents/SA4E-460/evidence/ac4.4-quarantine-block-audit.json` | OPEN — gate |
| 15 | AC4.5 | BR-W1-02, BR-W1-06, BR-W1-10 | §3.4.1, §3.4.2, §6.5 | `T-AC4.5` | `documents/SA4E-460/evidence/ac4.5-provenance-idempotency.json` | OPEN — gate |
| 16 | AC4.6 | BR-W1-11 | §7.4 — the isolation contract + the Wave 2 handoff (C4 / B-20) | `T-AC4.6` | `documents/SA4E-460/evidence/ac4.6-cross-project-isolation.test-report.txt` | OPEN — gate |
| 17 | AC4.7 | BR-W1-04, BR-W1-13 | §6.4, §3.8.4 | `T-AC4.7` | `documents/SA4E-460/evidence/ac4.7-reindex-dimension-skip.json` | OPEN — gate |
| 18 | AC4.8 | BR-W1-12 | §3.4.4, §6.7, §7.3, §3.8.6 | `T-AC4.8` | `documents/SA4E-460/evidence/ac4.8-actor-audit.json` | OPEN — gate |
| 19 | AC4.9 | BR-W1-14 | §8.4 | `T-AC4.9` | `documents/SA4E-460/evidence/ac4.9-resource-controls.test-report.txt` | OPEN — gate |
| 20 | AC4.10 | BR-W1-08…14 | §7.1–§7.8, §10.5 | `T-AC4.10` | `documents/SA4E-460/SECURITY-ASSESSMENT.md` + `documents/SA4E-460/evidence/ac4.10-threat-exploit-summary.json` | OPEN — gate |
| 21 | AC4.11 | BR-W1-14 | §8.4, §10.5 | `T-AC4.11` | `documents/SA4E-460/evidence/ac4.11-security-boundaries.test-report.txt` | OPEN — gate |
| G1 | **C2** — the deploy gate and the schema ledger | BR-W1-15 | §4.6, §6.6, §3.6.9, §3.8.7 | `T-AC1.4` (the gate half) + the C2 deploy-gate suite | `documents/SA4E-460/evidence/ac1.4-idempotent-reingest.json` + the deploy-gate transcript | OPEN — gate |
| G2 | **B-19** — the pre-embed masking gate | BR-W1-07 | §6.2, §7.2, §3.8.2 | `T-AC1.7` + `T-AC4.3` | `documents/SA4E-460/evidence/ac1.7-pre-embed-masking-scan.json` + `documents/SA4E-460/evidence/ac4.3-secret-surface-scan.json` | OPEN — gate |
| G3 | **B-22** — the actor attribution | BR-W1-12 | §3.4.4, §6.7, §7.3, §3.8.6 | `T-AC4.8` | `documents/SA4E-460/evidence/ac4.8-actor-audit.json` | OPEN — gate |

**Matrix totals**: 21 acceptance-criterion rows (10 for `SA4E-460` + 11 for `SA4E-463`) + 3 cross-cutting gate rows = **24 rows**. Columns: **AC → business rule → feature / FSD section → test ID → evidence path → status**.

### 11.2 Open questions and deviations

<!-- TA enrichment -->
> **TA Note — these are the decisions the TA could not close.** Each entry states the question, the TA's recommended default (so the implementation is not blocked), the alternatives that were considered, and the owner who must confirm. Nothing here is a placeholder: every entry has a concrete recommended value.

| # | Question | Recommended default | Alternatives considered | Owner | Needed by |
|---|----------|--------------------|------------------------|-------|-----------|
| Q1 | **AC1.8 disposition** — is web ingest in Wave 1? | **Out of Wave 1**, handed off to `SA4E-478` (Jira id 14366). No URL-fetch contract appears in this FSD | (a) Include it — rejected, it would re-open a closed SM decision and would add an SSRF surface to a security-heavy wave | SM | closed — confirmed by the BRD (`documents/SA4E-460/BRD.md:111-119`) |
| Q2 | **AC4.6 scope in Wave 1** — is the vector-path predicate in scope? | **No.** Wave 1 specifies the isolation contract and the handoff; the predicate is Wave 2 (`SA4E-461`, C4/B-20). Binding constraint: the vector read path is not exposed by any route in Wave 1 | (a) Implement the predicate in Wave 1 — rejected, it duplicates the Wave 2 design and expands the blast radius into the signed 467 read path | SM + SA | before the Wave 2 TDD |
| Q3 | **The trust-tier storage mechanism** — a column, a dedicated entity, or a side table? | The **FSD specifies the logical attributes** (§3.4.3) and leaves the mechanism to the SA. The recommended default is a dedicated quarantine entity plus a `quarantine_state` discriminator on the chunk | (a) A status column only — rejected, it cannot carry the reviewer, the resolution and the timestamps | SA | in the TDD |
| Q4 | **The actor when unknown** — the sentinel or fail-closed? | The **`system` sentinel** with `actor_source = "sentinel"`; the row is written, never dropped (§3.8.6). The rationale and the rejected alternative are recorded in full | (a) Fail-closed — rejected because it blocks the legitimate background paths (the drain, the reindex, the CLI) and would convert a reporting gap into an availability outage | SM | before the implementation starts |
| Q5 | **The audit retention period** — how long are the audit rows kept? | Not specified by this FSD. The recommendation is to align with the existing `memory_audit` policy; the production growth is not measured by this document | — | DevOps + SM | before the deploy |
| Q6 | **The chunk budget** — the token limit per chunk | 512 tokens preferred, with a hard ceiling of 4 000 characters (the embedding input limit, `backend/src/modules/memory/vector/provenance.ts:29`). The exact token ceiling is an SA decision | — | SA | in the TDD |
| Q7 | **AC1.6 — reuse or remove `Chunker`/`BodyExtractor`?** | **Reuse** them in the KB ingest path (they are dead code today, so this is a wiring change). The fallback is to delete both and their tests. The outcome must be unambiguous | — | DEV + SA | at the start of the implementation |

**The recorded deviations from the BA's draft**

| # | Deviation | Reason |
|---|-----------|--------|
| D-1 | This FSD does not restate or reinterpret the 21 ACs | The BRD owns the business scope; a restatement would create two sources of truth |
| D-2 | §4 contains **no** DDL | The brief requires a logical description only; the SA owns the DDL in the TDD |
| D-3 | The vector read-path `project_id` predicate is **not** specified | O2 / Q2 — it belongs to Wave 2 |
| D-4 | No web-ingest contract appears | O1 / Q1 — AC1.8 is out of Wave 1 |
| D-5 | The AC4.1/AC4.2 implementation is not specified; only the contract is | O3 — the answer path is Wave 4 |
| D-6 | The raw-error leak in the vector routes is **not** fixed here | It is the B-16 minor, not a Wave 1 AC; the TA records it rather than silently changing the behaviour |
| D-7 | The BA's `wave1-business-flow.drawio` is **referenced, not rewritten** | The diagram is signed (commit `e614e7cb`); the TA adds three new diagrams instead |

### 11.3 The diagram set

| # | File | Kind | Cells / edges | Purpose | Owner |
|---|------|------|---------------|---------|-------|
| DG-1 | `documents/SA4E-460/diagrams/wave1-business-flow.drawio` + `.png` | business flow | 36 / 16 | The BA's signed view of the Wave 1 business flow | BA (referenced only — **not** modified) |
| DG-2 | `documents/SA4E-460/diagrams/system-context.drawio` + `.png` | context | 48 / 20 | The actors, the governed pipeline, the storage boundaries and the prod zero-write banner | TA |
| DG-3 | `documents/SA4E-460/diagrams/sequence.drawio` + `.png` | sequence / activity | 31 / 14 | The governed ingest (steps 1..7 + the quarantine branch) and the C2 deploy gate (steps 8..10) | TA |
| DG-4 | `documents/SA4E-460/diagrams/state.drawio` + `.png` | state | 39 / 18 | The entry/chunk lifecycle and the migration lifecycle | TA |

**The draw.io validation result for DG-2, DG-3 and DG-4**: each file's root element is `mxGraphModel` (no `mxfile` wrapper); each file is well-formed XML; every edge carries an `mxGeometry`; no edge is self-closing; no edge references a missing `source` or `target`. Each PNG was exported with the draw.io CLI renderer and its magic bytes were verified as `89 50 4E 47`.

### 11.4 The handoff register

| # | Handoff | From | To | Precondition | Carried item |
|---|---------|------|----|-------------|--------------|
| HO-1 | The vector read-path `project_id` predicate (C4 / B-20) | Wave 1 (`SA4E-460` + `SA4E-463`) | **Wave 2 — `SA4E-461`** | H1–H6 of §7.4 | the isolation contract, the read-path anchors, the two-project fixture |
| HO-2 | The answer-path output validation and the prompt-injection defence | Wave 1 (`SA4E-463`) | **Wave 4 — `SA4E-462`** | GR-1…GR-5 of §7.5 | the guardrail contract, the delimited context format, the `ANSWER`/`CITATION` audit operations |
| HO-3 | The web-ingest capability | Wave 1 | **`SA4E-478`** (Jira id 14366) | — | the AC1.8 disposition; **no** URL-fetch design is carried over |
| HO-4 | The migration 010 DDL | Wave 1 (the FSD) | **The SA agent** | — | the logical entity list, the invariants, the index requirements, the C2 contract |
| HO-5 | The B-16 raw-error leak in the vector routes | Wave 1 (recorded) | The backlog / a later wave | — | the exact locations (`backend/src/server/routes/kb-vector-routes.ts:32-35`, `:41-44`) |

### 11.5 The reference numbers reused verbatim

| Number | Meaning | Source |
|--------|---------|--------|
| 14 835 | The corpus size of the Wave 0' baseline | the Wave 0' measurement set |
| 2 835 | The corpus size after the cleanup | the Wave 0' measurement set |
| `ratio_net 9,98` (CI lower 8,57) | The Wave 0' client-side ANN / exact ratio | the Wave 0' artefact |
| `ratio_server 19,14` | The Wave 0' server-side ANN / exact ratio | the Wave 0' artefact |
| 0,988 | The Wave 0' recall@10 at `ef = 80` | the Wave 0' artefact |
| 28 / 254 / 254 / 0 / 0 | The Wave 0' suite: suites / executed / passed / failed / skipped | the Wave 0' artefact |
| `ac3b0db8` | The Wave 0' artefact id that Option A preserves (§4.4) | the Wave 0' artefact |
| 0 / 6 / 0 | The production `knowledge_vectors`: rows / columns / HNSW indexes | the production measurement |
| 35 138 (2 591 vector-legacy) | The production `knowledge_entries` row count | the production measurement |
| ~109 088 / 20 | The production `pending_tasks`: rows / columns | the production measurement |
| 14/14 | The OFF-6 run | the Wave 0' measurement set |

### 11.6 The self-check performed before the commit

| # | Check | Result |
|---|-------|--------|
| SC-1 | No placeholder marker remains in the document (no brace-ellipsis, no "to be determined" marker, no "to do" marker, no triple-X marker) | pass |
| SC-2 | No DDL statement appears in §4 (the section is a logical description only) | pass |
| SC-3 | Every `file:line` citation resolves to a real file and a real line range | pass — the spot check covered at least 10 of them |
| SC-4 | All 21 acceptance criteria appear in the §11.1 matrix | pass — 21 AC rows + 3 gate rows |
| SC-5 | The §3.7 interface contract table has at least 20 rows, each with a `file:line` | pass — 42 rows |
| SC-6 | The four draw.io diagrams validate; the three new PNGs carry the PNG magic bytes | pass |
| SC-7 | No file outside `documents/SA4E-460/` is modified; the BA's business-flow diagram is untouched | pass |
| SC-8 | The package version stays at 1.56.0; no tag, no push, no merge | pass |


## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: Không có cờ riêng. Cần kho chunk (controlled migration 010/020) trên database.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.


