# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — Wave 0': KB Vector Store v2 (SA4E-467) + KB Enrichment Backlog Drain (SA4E-468)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Tickets | SA4E-467; SA4E-468 |
| Title | Wave 0' — KB Vector Store v2 + KB Enrichment Backlog Drain |
| Author | TA Agent — retro-fit technical specification |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Technical specification — retrospective, aligned to shipped code |
| Related BRD | documents/SA4E-467/BRD.md |
| Related TDD | documents/SA4E-467/TDD.md v3.3; documents/SA4E-468/TDD.md v1.4 |
| Scope unit | One wave, one FSD, per D44 |
| Canonical evidence | Commit ac3b0db8; QA TEST-REPORT APPROVED (747c3222) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | TA Agent | Retro-fit FSD for Wave 0'; reconciled BRD/TDD with the implementation at HEAD; documented 24 signed AC, open security conditions and Wave 1 handoff |

---
## 1. Introduction

### 1.1 Purpose

This FSD specifies the observable and implementable behaviour of Wave 0': the governed KB vector store of SA4E-467 and the enrichment-backlog control plane of SA4E-468. It is a retro-fit specification: the wave shipped before D44, so this document is derived from the signed BRD, the shipped TDDs, the approved test report and the code that is actually running.

The document does not redesign the existing primitives. It fixes the interfaces, data contracts, operating rules, failure behaviour and open conditions that downstream waves and operators must preserve. [Implements: AC-A.1–AC-A.10; AC-B.1–AC-B.13; BR-01–BR-35]

### 1.2 Scope

**In scope**

| Area | Story | Signed acceptance criteria |
|------|-------|----------------------------|
| Governed vector migration, one-vector-space invariant, provenance and drift reporting | SA4E-467 | AC-A.1, AC-A.1b, AC-A.1c, AC-A.2, AC-A.7, AC-A.8 |
| pgvector/HNSW ANN proof, benchmark, graceful degradation, SQLite parity and real-engine verification | SA4E-467 | AC-A.3, AC-A.4, AC-A.5, AC-A.6, AC-A.9, AC-A.10 |
| Failure classification, backoff, dead-letter retention, bounded queue drain and ownership isolation | SA4E-468 | AC-B.1, AC-B.2, AC-B.3, AC-B.5, AC-B.6, AC-B.7, AC-B.8 |
| Explicit WORKER_FINDING visibility and fail-closed session isolation | SA4E-468 | AC-B.10, AC-B.11 |
| Backlog metrics CLI, including the deferred HTTP half | SA4E-468 | AC-B.12 — CLI only signed |
| Schema-enforced task deduplication and real-data resolution | SA4E-468 | AC-B.4, AC-B.13 |

**Explicitly out of scope / not signed**

- AC-B.9: the numeric backlog threshold is Designed for SM approval, not a wave acceptance criterion.
- The HTTP half of AC-B.12, GET /api/v1/enrichment/backlog-metrics: DEFERRED; no route caller exists.
- AC-A.1.8 / AC1.8 (web ingest): belongs to SA4E-460 in Wave 1.
- Production vector backfill, HNSW build and REINDEX: require the final User approval and the Go-Live window.
- Chunking, hybrid retrieval, answer generation, reranking and multimodal ingestion: later waves.

> **TA note:** the 24-AC count is precise: 12 AC-A and 12 AC-B are signed. AC-B.2 is signed at mechanism level only: zero LLM calls were made and the 14,886 context_overflow rows were not re-queued.

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| ANN / HNSW | Approximate Nearest Neighbour search through pgvector HNSW (vector_cosine_ops, m=16, ef_construction=64) |
| Vector space | a set of vectors comparable by cosine distance; this wave permits one searchable ONNX space |
| Provenance | model, dimensions, content hash, backend kind, source, provenance source/confidence and the reindex state of a vector |
| Drift | the cosine distance between a stored vector and a fresh embedding of the current entry text (reporting-only here) |
| content_hash | SHA-256 of the canonical current text (vectors) or of the canonical task payload (queue) |
| Dead-letter / backoff | a terminal FAILED task retained in place with `dead_lettered_at`; an exponential delay with jitter, clamped to 1,000–900,000 ms and gated by `next_attempt_at` |
| PLAN / APPLY | the read-only review stage / the explicitly gated mutation stage |
| Fail-closed | reject or refuse before the SQL/write; never silently broaden or downgrade |
| IsolationLayer | the existing central scope filter and ownership validator; preserved unchanged by this wave |
### 1.4 References

| Document / artefact | Location |
|--------------------|----------|
| Wave BRD / epic BRD | documents/SA4E-467/BRD.md; documents/SA4E-459/BRD.md |
| Technical designs | documents/SA4E-467/TDD.md (v3.3); documents/SA4E-468/TDD.md (v1.4) |
| QA verdict / security | documents/SA4E-467/TEST-REPORT.md; documents/SA4E-467/SECURITY-REVIEW.md; SECURITY-ASSESSMENT.md |
| Wave status / history | documents/SA4E-467/STATUS.json; documents/SA4E-467/RUN-LOG.md |
| Minor backlog / template | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md; documents/templates/FSD-TEMPLATE.md |
| Code-intelligence baseline | .analysis/code-intelligence/project-structure.md |

### 1.5 Technical Constraints and Assumptions

- TypeScript/Hono backend; PostgreSQL 16.13 + pgvector 0.8.2 is the parity baseline; SQLite is the logical fallback engine.
- The active embedding contract remains Xenova/paraphrase-multilingual-MiniLM-L12-v2, 384 dimensions. Changing it requires a full reindex.
- Production sa4e_db remains zero-write for vector/KB data until final User approval. The schema-only O-1 event is disclosed in Section 7 and Section 11.
- Existing primitives are reused, not rewritten: EmbeddingService, KbVectorStore, VectorSearchService, RRF_K=60/RRFMerger, BudgetAllocator, TokenBudgetManager, KnowledgeService, LLMService, masking detectors, IsolationLayer, real-path containment and edge-on-ingest.
- The code-intelligence module catalogue has no memory/vector module snapshot; relevant contracts were therefore verified directly against source with file:line evidence.

---
## 2. System Overview

### 2.1 System Context

The wave exposes operator CLI commands and two read-only HTTP diagnostics. It does not expose a vector-search route to end users and has no UI. The canonical epic use-case diagram remains the business context:

![Wave 0' use cases](../SA4E-459/diagrams/use-case.png)

| Actor / system | Interaction | Security boundary |
|----------------|-------------|-------------------|
| Platform operator / DBA | Runs PLAN then APPLY for migrate, drain, rollback, benchmark and backlog maintenance | Local operator authority; prod target and write guards |
| SM | Reviews the PLAN artefact and approves a bounded APPLY scope | Governance gate, not an application role |
| KB consumer | Searches existing KB through the existing mem_search path | Project/session scope; vector search is not yet routed |
| HTTP client | Reads stats and health | Global /api/v1 strict JWT/session gate; project identity binding |
| PostgreSQL + pgvector | Stores KB entries, vector rows and task queue | UAT by default; prod only under explicit approval |
| ONNX runtime | Produces the 384-dimension embeddings | Same model/dimensions as the searchable corpus |
| MCP runtime | Exposes mem_search, including the opt-in worker-finding flag | Fail-closed session-shaped source prefix |

### 2.2 System Architecture

<!-- TA enrichment -->

The implementation is organized into seven component groups. They remain in the existing modules; this FSD adds no parallel framework.

| Group | Components / location | Responsibility | Key contract |
|-------|------------------------|----------------|--------------|
| G1 — Embedding and provider gate | engine/parsers/embedding/EmbeddingService.ts; modules/memory/llm/LLMInitializer.ts | Produce ONNX or hash embeddings; expose the actual model; currently mark embedding availability only after the LLM probe succeeds | 384 dimensions; model mismatch is not comparable |
| G2 — Vector store, search and provenance | modules/memory/vector/**: vector-store, vector-search, vector-writer, provenance, model-space guard, drift/verify helpers | Governed writes, ANN/exact reads, provenance, mismatch quarantine, degradation counters | upsert on entry_id; model/dimension validation; exact fallback |
| G3 — Schema and migrations | migrations/003-pending-tasks.ts; 006-pending-tasks-project-id.ts; 008-kb-vector-ann*.ts; 009-pending-task-backlog*.ts; database/migration/kb-vector-schema-ensure.ts | Cross-engine schema, pgvector columns, HNSW build, queue columns and indexes | Additive/idempotent DDL; HNSW built after backfill |
| G4 — Task queue and backlog control | modules/memory/task-queue/**: dead-letter, backoff, content-hash, requeue repository, backlog-drain, backlog-metrics, CLI contracts | Classify failures, retain rows, back off, re-queue, dead-letter, deduplicate and report | Terminal/transient/fix-required verdicts; no LLM dispatch by the runner |
| G5 — HTTP/API surface | server/routes/kb-vector*.ts; server/HttpRouteRegistrar-middleware.ts; modules/memory/search-filters.ts; dispatchers/search.ts | Read-only vector diagnostics and the opt-in MCP search contract | Strict API gate; stats/health envelope; fail-closed search validation |
| G6 — Operator CLI and evidence | scripts/kb-vector-store/**; scripts/kb-backlog/**; backend/package.json aliases | PLAN/APPLY, target/write/backup guards, migration, drain, verify, benchmark, rollback, metrics and JSON artefacts | UAT default; three write conditions; machine-readable refusals |
| G7 — Cross-cutting safety and observability | modules/memory/IsolationLayer.ts; masking/detectors/*; engine/security/sandbox.ts; shared/path-safety.ts; pino metrics/audit paths | Scope, secret handling, safe execution, structured logs and health counters | Keep IsolationLayer; masking exists but is not yet wired (B-19) |

### 2.3 End-to-End Flows

| Flow | Sequence | Write scope |
|------|----------|-------------|
| Vector migration | CLI guard → read legacy rows → classify/decode → publish PLAN → model-space guard → idempotent UPSERT → verify → optional re-embed → HNSW build | knowledge_vectors only; scoped by ticket provenance for rollback |
| ANN verification | homogeneous corpus → real-ONNX benchmark seed → EXPLAIN real query shape → exact/ANN paired measurement → recall sweep → cleanup → publish artefact | UAT only; seed rows carry benchmark_seed provenance |
| Backlog control | metrics → classify FAILED rows → select bounded candidates by project/type → re-queue with backoff or dead-letter → report | pending_tasks only; rows are retained; runner never calls an LLM |
| Worker-finding visibility | parse flag → validate session-shaped prefix → AND type/session predicates → scoped search → audit/access update | Read-only by default; opt-in is rejected without a valid session prefix |

### 2.4 Deployment and Runtime Boundaries

| Boundary | Contract |
|----------|----------|
| HTTP | createKbVectorRoutes is mounted at /api/v1 by HttpRouteRegistrar-routes.ts:61-63. The global /api/v1/* gate calls jwtAuthStrict (HttpRouteRegistrar-middleware.ts:21-32,47-59). |
| CLI | Scripts connect directly to the configured database. They do not call the HTTP API and never trust only the connection-string database name. |
| Startup schema | ensureKbVectorSchema runs the 008 columns/indexes; the HNSW index is built after the backfill. Extension creation is a DBA action, never a boot side effect. |
| Queue schema | Migration 009 currently runs in memory-db-bootstrap.ts:90-96 and its failure is only logger.warn. This is O-1 / SEC-467-01 and condition C2, not an accepted deployment pattern. |
| Prod | No vector migration, drain, benchmark seed, rollback or re-queue may run without the DPG backup, maintenance window, notice and final User approval. |

---
## 3. Functional Requirements

### 3.1 Feature UC-01 — Governed vector migration and one-space corpus

**Source:** US-1; SA4E-467. [Implements: AC-A.1, AC-A.1b, AC-A.1c, AC-A.2, AC-A.7, AC-A.8; BR-01–BR-09]

#### 3.1.1 Use Case

**Use Case ID:** UC-01  
**Actor:** Platform operator; SM approval gate  
**Preconditions:** UAT database selected; pgvector available; legacy rows readable; model-space guard can read the corpus.  
**Postconditions:** Comparable rows carry full provenance; non-comparable rows are quarantined and observable; no duplicate entry is created; a rerun is a no-op.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Operator runs `kb:vector:migrate:plan` | The CLI resolves PLAN, verifies the target and prints the self-proving header. |
| 2 | System | Reads legacy rows, decodes float32 vectors, classifies each space, computes recipe-A content_hash and reports scanned = migrated + skipped + mismatch. |
| 3 | Operator / SM reviews the PLAN | The scope and the budget are confirmed; the approval is recorded outside the tool. |
| 4 | Operator runs `kb:vector:migrate:apply` | The write, backup and target guards are evaluated; a missing condition refuses the run with zero writes. |
| 5 | System | Runs the model-space guard before the first write, then UPSERTs by entry_id in bounded transactions. |
| 6 | System | Quarantines hash/non-comparable rows with needs_reindex=true; later re-embed makes them searchable. |
| 7 | System | Publishes provenance counts and the drift block; stats reads it without blocking. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A1-1 | Alternative | Legacy vector has a hash-space signature | Skip from the ONNX column; persist backend_kind=hash, needs_reindex=true, provenance_source=legacy_bytea_hash_space; count the concrete reason. |
| A1-2 | Alternative | Migration is rerun | UPSERT on the unique entry_id changes no row; report the same counts and checksum. |
| E1-1 | Exception | Model or dimensions differ from the searchable corpus | Refuse the write with KB_VECTOR_MODEL_MISMATCH; zero write. |
| E1-2 | Exception | Vector is undecodable or norm is out of range | Skip and count; store unknown provenance with needs_reindex=true; never write a partial vector. |
| E1-3 | Exception | ONNX provider fails during re-embed | Leave the row quarantined; publish the rows not converted; do not silently mark it searchable. |

#### 3.1.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-01 | scanned equals migrated + skipped + mismatch; every skip has a reason | backend/src/modules/memory/vector/vector-migration.ts:79-135 |
| BR-02 | A migrated row carries model, dimensions, content_hash, backend_kind, needs_reindex, source and provenance | vector-migration.ts:100-132 |
| BR-03 | One searchable space: stale=0, hash rows in ONNX column=0, distinct models=1 | server/routes/kb-vector-stats.ts:48-89 |
| BR-04 | content_hash is SHA-256 of current text and is not proof of vector freshness | vector/provenance.ts:58-68 |
| BR-05 | Drift covers the pinned population, threshold 0.95, and never blocks migration | scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs:46-78 |
| BR-06 | Non-comparable rows are quarantined and re-embedded | vector/provenance.ts:76-122; vector/vector-writer.ts:103-119 |
| BR-07 | VECTOR_EMBEDDING belongs exclusively to SA4E-467 | vector/vector-drain.ts:23,102-110 |
| BR-08 | A mismatch is skipped and counted, never fatal to a query | vector/vector-search.ts:84-108,123-135 |
| BR-09 | Migration is idempotent | vector/vector-migration.ts:139-195 |

**Data contract:** one vector row per `knowledge_entries.id`; the embedding text is `summary + content` sliced to 4,000 characters; the legacy vector is 384 float32 values; the outputs are the provenance columns of §4.2; the migration report is JSON (counts, reasons, checksums, engine metadata, measuredAt).

### 3.2 Feature UC-02 — Provable ANN path, benchmark and graceful degradation

**Source:** US-2; SA4E-467. [Implements: AC-A.3, AC-A.4, AC-A.5, AC-A.6, AC-A.9, AC-A.10; BR-10–BR-17]

#### 3.2.1 Use Case

**Use Case ID:** UC-02  
**Actor:** Platform operator; QA verifier  
**Preconditions:** Homogeneous searchable corpus; real ONNX backend; pgvector/HNSW available for the benchmark.  
**Postconditions:** A published artefact proves index use, speed and recall; an unavailable ANN path degrades visibly; SQLite keeps logical parity.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Operator | Runs the benchmark PLAN/APPLY with the corpus gates and a bounded seed. |
| 2 | System | Measures the exact arm and ANN arms on the same 200 held-out queries; computes p95, net/server ratios and recall@10. |
| 3 | System | EXPLAINs the real query shape including the JOIN to knowledge_entries and requires the HNSW index scan. |
| 4 | System | Cleans the benchmark seed and publishes failed=[], notMeasured=[] and the selected ef arm. |
| 5 | QA | Executes the real-engine suites and accepts only 0 failed / 0 skipped. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A2-1 | Alternative | A different ef_search arm wins | Publish the complete sweep and select by both speed and recall; never publish only the best recall. |
| A2-2 | Alternative | Engine is SQLite | Return mode=exact_scan_fallback; keep the same logical columns and top-k set with deterministic tie handling. |
| E2-1 | Exception | HNSW/index/pgvector is unavailable or the ANN query fails | Warn, set degraded=true, use exact scan and expose the state in health. Never fail silently. |
| E2-2 | Exception | A corpus gate fails | Publish the failed check; the artefact is not admissible for AC-A.4/A.5. |
| E2-3 | Exception | Query vector is not 384 dimensions | Return no hits, count dimension=1 and warn; do not call ANN. |

#### 3.2.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-10 | The real query plan uses idx_kv_embedding_hnsw and no sequential scan | vector/vector-store.ts:118-149; migrations/008-kb-vector-ann-ddl.ts:43-48 |
| BR-11 | ratio_net >= 5 with CI lower >= 4 and ratio_server >= 5 are co-primary | vector/benchmark-protocol.ts:73-110 |
| BR-12 | recall@10 >= 0.95 against 200 exact-scan queries | vector/benchmark-recall.ts:54-155 |
| BR-13 | ANN failure degrades with a warning and visible fallback | vector/vector-search.ts:93-109,137-179 |
| BR-14 | SQLite has the same logical behaviour and top-k set | vector/vector-search.ts:163-179; server/routes/kb-vector-stats.ts:40-46 |
| BR-15 | UAT and prod use PG 16.13 + pgvector 0.8.2 | BRD assumptions; measured benchmark artefact |
| BR-16 | Integration tests use a real engine and UAT refuses other DBs | vector tests; QA UAT suite |
| BR-17 | No-silent-skip gate requires failed=[] and notMeasured=[] | scripts/kb-vector-store/check-suite-467.mjs:32-120 |

**Data contract:** the benchmark corpus is ≥ 10,000 rows (14,835 measured = 2,835 real + 12,000 real-ONNX seed); 200 held-out queries in the corpus model; the outputs are `ratio_net` / `ratio_server` (≥ 5; measured 9.98 / 19.14), `recall@10` (≥ 0.95; measured 0.988 at ef=80), the EXPLAIN evidence (`hasJoin=true`, `usesIndex=true`, `usesSeqScan=false`) and the health payload (`annAvailable`, `mode`, `degraded_total`, `breaker`, skipped counters).

### 3.3 Feature UC-03 — Failure classification, backoff, dead-letter and bounded backlog drain

**Source:** US-3, US-5; SA4E-468. [Implements: AC-B.1, AC-B.2, AC-B.3, AC-B.5, AC-B.6, AC-B.7, AC-B.8; BR-18–BR-25]

#### 3.3.1 Use Case

**Use Case ID:** UC-03  
**Actor:** Platform operator; backlog runner (offline, no LLM dispatch)  
**Preconditions:** UAT target selected; for APPLY the write + backup guards are satisfied; the 009 columns exist.  
**Postconditions:** Every FAILED row has a verdict and an `error_class`; terminal rows are dead-lettered **in place**; transient rows are re-queued behind `next_attempt_at`; no row is deleted; no `VECTOR_EMBEDDING` row is touched.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Operator runs `kb:backlog:drain:plan` | The CLI resolves PLAN and prints the self-proving header. |
| 2 | System | Measures the queue: by status, by status+type, FAILED by error class, duplicate live rows, live rows without hash, backlog deferred, oldest pending age. |
| 3 | Operator / SM reviews the PLAN | The project scope and the bound are confirmed; the approval is recorded outside the tool. |
| 4 | Operator runs `kb:backlog:drain:apply` | The three write conditions are evaluated; a missing condition refuses the run with zero writes. |
| 5 | System | Selects candidates by project scope + owned task types + the backoff predicate; classifies each FAILED row with `decideDeadLetter`. |
| 6 | System | Applies the verdict: re-queue (transient), dead-letter (terminal, row kept) or skip (fix-required while the knob is OFF). The run stops at the bound or when no candidate remains. |
| 7 | System | Publishes the report: per-pass counters, by-class histogram, pending by type, deferred, measuredAt. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A3-1 | Alternative | `context_overflow` and the overflow knob is OFF | Skip the row, count `skippedContextOverflow`, report it; **no LLM call**, no re-queue. |
| A3-2 | Alternative | Terminal class (invalid_utf8, symbol_not_found, entry_not_found, invalid_payload, invalid_json, duplicate_live, auth, budget) | `markDeadLettered`: status stays FAILED, `dead_lettered_at` set, `next_attempt_at` cleared, `error_class` written; the row is retained. |
| A3-3 | Alternative | Transient class (rate_limit, provider_5xx, network, timeout, unknown) | Re-queue with the backoff delay and set `next_attempt_at`; the row leaves the eligible window until the delay elapses. |
| A3-4 | Alternative | Fix-required class (`context_overflow`) after the fix is deployed | Re-queue only when `allowContextOverflow=true`; otherwise keep it visible as skipped. |
| E3-1 | Exception | No candidate remains for the project scope | Stop cleanly; the run is resumable; report the final counts. |
| E3-2 | Exception | A live duplicate is detected | Count `skippedDuplicateLive`; never insert a second live row for the same dedupe key. |
| E3-3 | Exception | The payload cannot be hashed | Count `skippedUnhashable`; an empty hash never blocks another row (the dedupe index is partial on `content_hash <> ''`). |
| E3-4 | Exception | The 009 columns are missing | Refuse with `KB_BACKLOG_MIGRATION_MISSING` / `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`; never write a partial shape. |

#### 3.3.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-18 | Every FAILED error is classified by the first matching rule into an actionable verdict | task-queue/dead-letter.ts:41-59,107-117 |
| BR-19 | The overflow fix is a knob + estimator change, never a row drop; the knob is OFF by default | task-queue/backlog-cli-contract.ts:49-83; task-queue/backlog-drain.ts:122 |
| BR-20 | No failure row is deleted; terminal state = FAILED + dead_lettered_at | task-queue/dead-letter.ts:119-151; QA scan: 0 DELETE FROM in backend/scripts/kb-backlog/** |
| BR-21 | Backoff = base 5 s, jitter ±20 %, clamped to 1,000–900,000 ms; rate-limit floor 30 s | task-queue/backoff.ts:24-36,63-93 |
| BR-22 | Dead-letter keeps the row and excludes it from every retry path | task-queue/dead-letter.ts:119-151 |
| BR-23 | The runner manages the queue only: re-queue / dead-letter / report; it never dispatches an LLM | task-queue/backlog-drain.ts:88-185 |
| BR-24 | Ownership boundary: `BACKLOG_TASK_TYPES = TAG_ENRICHMENT, CODE_ENRICHMENT`; VECTOR_EMBEDDING belongs to 467 | task-queue/backlog-drain.ts:32 |
| BR-25 | The run is bounded (`limit`, default 500) and resumable (pass loop) | task-queue/backlog-drain.ts:103-124 |

**Data contract:** `error_class` is one of `context_overflow, invalid_utf8, symbol_not_found, entry_not_found, invalid_payload, invalid_json, duplicate_live, auth, budget, rate_limit, provider_5xx, network, timeout, unknown`; the verdict `action` is `dead_letter | retry_with_backoff | requeue_after_fix`; `dead_lettered_at` is the mandatory marker (its absence fails closed); `next_attempt_at` is the backoff gate; `retry_count` / `max_retries` drive the claim gate; the report publishes `failedByErrorClass` (a class → count map).

### 3.4 Feature UC-04 — Explicit WORKER_FINDING visibility with fail-closed session isolation

**Source:** US-4; SA4E-468. [Implements: AC-B.10, AC-B.11; BR-26–BR-29]

#### 3.4.1 Use Case

**Use Case ID:** UC-04  
**Actor:** KB consumer through MCP `mem_search`  
**Preconditions:** The caller passes `include_worker_findings=true` and a session-shaped `source_prefix`.  
**Postconditions:** The worker-finding corpus of that session becomes searchable; no other session, project or type is reachable; the default behaviour (flag absent) is unchanged.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Consumer | Calls `mem_search({ include_worker_findings: true, source_prefix: 'worker-findings/<sessionId>/' })`. |
| 2 | System | `parseSearchFilters` parses the flag; `validateWorkerFindingsRequest` verifies the prefix shape `^(worker-findings|worker-verdicts|temp-kb)/[0-9a-f-]{8,}/`. |
| 3 | System | Builds the predicate set: source_prefix AND type AND project scope; the worker corpus is reached only through the ANDed predicate. |
| 4 | System | Executes the scoped search and records the access in the existing audit path. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A4-1 | Alternative | The flag is absent or false | The legacy behaviour is preserved byte-for-byte: no worker corpus, no extra predicate. |
| E4-1 | Exception | The flag is true and `source_prefix` is missing | Reject with “include_worker_findings requires source_prefix” — never broaden. |
| E4-2 | Exception | The prefix is not session-shaped | Reject with the explicit rule message; the query never runs. |
| E4-3 | Exception | A prefix injection is attempted | The escaped ANDed LIKE pattern keeps the scope; the prefix is treated as a literal. |

#### 3.4.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-26 | The flag defaults to the old behaviour; it is opt-in only | modules/memory/search-filters.ts:150-164 |
| BR-27 | A session-shaped source_prefix is mandatory when the flag is on | search-filters.ts:108,120-132 |
| BR-28 | The fail-closed gate lives in the dispatcher, not only in the parser | dispatchers/search.ts:20-36; search-filters.ts:144-149 |
| BR-29 | Session isolation is never relaxed: the project/session scope is ANDed, not replaced | search-filters.ts:110-118; IsolationLayer.ts:23-162 |

### 3.5 Feature UC-05 — Schema-enforced dedupe and real-data resolution

**Source:** US-5; SA4E-468. [Implements: AC-B.4, AC-B.13; BR-31–BR-35]

#### 3.5.1 Use Case

**Use Case ID:** UC-05  
**Actor:** Platform operator; queue create path  
**Preconditions:** The 009 migration applied; the partial unique index `idx_pending_tasks_dedupe` exists.  
**Postconditions:** The live rows carry `content_hash`; duplicates are resolved without deleting business rows; a new duplicate insert is rejected by the database.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Operator runs `kb:backlog:hash:plan` | The runner analyses the live rows (hashable, canonical groups, collidable groups, hard-stop groups) and publishes the scope analysis. |
| 2 | Operator / SM reviews the PLAN | The limit (default 10 groups, R7) and the scope are confirmed; the approval is recorded outside the tool. |
| 3 | Operator runs `kb:backlog:hash:apply` | The three write conditions are evaluated; the runner hashes the canonical payload per row. |
| 4 | System | Groups by (entry_id, task_type, canonical hash); picks the survivor (min id), moves the other rows to FAILED with `error = 'duplicate_live: …'` and keeps them for inspection. |
| 5 | System | Probes the dedupe index (unique violation 23505) in a rolled-back transaction to prove the index really blocks a duplicate. |
| 6 | System | Publishes the report: hashed, skipped, resolved groups, hard stops, row-count invariant. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A5-1 | Alternative | Two rows hash to the same value but their payloads differ | Collision detection: the group is reported as a hard stop; no row is moved. |
| A5-2 | Alternative | A duplicate is already resolved | The pair is self-resolving and is reported, not re-moved. |
| E5-1 | Exception | The index insert violates 23505 | Report `duplicate_resolution_pending`; the transaction rolls back; the row count invariant is preserved. |
| E5-2 | Exception | The payload cannot be parsed | The row is skipped (unhashable); an empty hash never blocks another row. |

#### 3.5.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-31 | The dedupe key is (entry_id, task_type, content_hash) | migrations/009-pending-task-backlog-ddl.ts:55-58 |
| BR-32 | The unique index is partial: `content_hash <> '' AND status IN ('PENDING','PROCESSING')` | 009-pending-task-backlog-ddl.ts:44-58 |
| BR-33 | The live duplicates are resolved for real, not only indexed | task-queue/backlog-hash-groups.ts:40-100; backlog-hash-rows.ts:72-92 |
| BR-34 | The moved duplicate row is retained with `duplicate_live`, classified consistently | dead-letter.ts:48-52,87; backlog-hash-errors.ts:13-27 |
| BR-35 | The probe runs inside a rolled-back transaction and the row-count invariant is asserted | task-queue/backlog-hash-tx.ts:22-66; backlog-hash-probe-guard.ts:37-64 |

### 3.6 Feature UC-06 — Backlog metrics CLI (and the deferred HTTP half)

**Source:** US-3; SA4E-468. [Implements: AC-B.12 (CLI half signed, HTTP half DEFERRED); BR-30]

#### 3.6.1 Use Case

**Use Case ID:** UC-06  
**Actor:** Platform operator / SM  
**Preconditions:** A reachable database; read-only intent.  
**Postconditions:** A read-only snapshot of the queue is published; zero writes.

**Main Flow:**

| Step | Actor | System |
|------|-------|--------|
| 1 | Operator runs `npm run kb:backlog:metrics` | The snapshot is collected read-only (the command has no write path, so no write guard is required). |
| 2 | System | Collects byStatus, byStatusAndType, pendingByType, failedByErrorClass, failedNonTerminal, failedDeadLettered, contextOverflow, duplicateLiveTasks, liveRowsWithoutHash, backlogDeferred, oldestPendingAgeSec. |
| 3 | System | Evaluates the threshold proposal (`Designed`, AC-B.9 not signed) and publishes it as a proposal, not as an acceptance verdict. |
| 4 | Operator / SM | Uses the snapshot as the wave-exit evidence for the backlog shape. |

**Alternative and Exception Flows:**

| ID | Type | Condition | Required behaviour |
|----|------|-----------|--------------------|
| A6-1 | Alternative | The 009 columns do not exist | The metric degrades to the pre-009 key (entry_id, task_type) and reports 0 for the hash-based counters; it never fails. |
| E6-1 | Exception | The HTTP half is requested | Refuse: the route has **no caller** and the `/api/v1/enrich` prefix is auth-exempt (B-21) ⇒ the endpoint stays DEFERRED until an explicit guard exists. |

#### 3.6.2 Business Rules

| Rule | Functional requirement | Code evidence |
|------|------------------------|---------------|
| BR-30 | The metric surface is read-only; the CLI ships in this wave, the HTTP half does not | task-queue/backlog-metrics.ts:63-120; BRD §8.2 (HTTP half DEFERRED) |

### 3.7 Interface Contract Table (verified against the shipped code)

<!-- TA enrichment -->

Every row below was read in the current working tree; the `file:line` column is the evidence, not a TDD reference.

| # | Contract (function / route) | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|------------------------------|-------|--------|-----------------|-----------------------|----------|
| I-01 | `publishDriftPopulation(rowCount)` — C-1 producer | row count (number) | `{ population: number, populationRows: number, populationFilter: string, populationSource: string }` | none (pure) | `population` is **always a NUMBER**; the filter is published **additively** as `populationFilter` — never folded into an object | backend/scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs:46-52 |
| I-02 | `readDriftArtefact(dir?)` — API reader | optional evidence dir | normalised drift block (`population` number, `populationFilter`, `populationSource`) | absent / unparsable → the UNMEASURED shape | normalises **both producer shapes**: `population` number and the legacy `population{filter,count}` object | backend/src/server/routes/kb-vector-drift-artefact.ts:58-73,76-91 |
| I-03 | `driftOption(drift)` — V-6′ option | the drift block of the same run | `{ filter, count, driftedRate, p05, p50, min, max, mean, percentileMethod }` or `null` | `null` when `measured` is false | robust over both shapes: `populationRows` → `population` → `population.count` | backend/scripts/kb-vector-store/lib/verify/verify-v6prime-run.mjs:19-47 |
| I-04 | `buildStats(db)` | DatabaseAdapter | operational counters + `legacyTextDrift` block | throws → route 500 | the drift metric is never recomputed here (it would re-embed 2,010 rows per call) | backend/src/server/routes/kb-vector-stats.ts:25-101 |
| I-05 | `buildHealth(db, logger)` | DatabaseAdapter, logger | ANN liveness: annAvailable, mode, degraded_total, breaker, skipped counters | throws → route 500 | degradation is reported, never hidden behind the exact fallback | backend/src/server/routes/kb-vector-stats.ts:102-163 |
| I-06 | `GET /api/v1/kb/vector/stats` | JWT + project context | `{ data, error }` envelope | `INTERNAL_ERROR` + HTTP 500 with the **raw** `err.message` (B-16, see §7.3) | read-only; no write path is reachable | backend/src/server/routes/kb-vector-routes.ts:25-36 |
| I-07 | `GET /api/v1/kb/vector/health` | JWT + project context | `{ data, error }` envelope | `INTERNAL_ERROR` + HTTP 500 with the **raw** `err.message` (B-16) | read-only; the liveness probe never mutates | backend/src/server/routes/kb-vector-routes.ts:38-45 |
| I-08 | `resolveMode(argv, env)` | argv, env | `{ mode: PLAN|APPLY, source }` | `KB_VECTOR_MODE_CONFLICT` when argv and env disagree | the mode is explicit; a conflict is a refusal, never a guess | backend/src/modules/memory/vector/cli-contract.ts:46-86 |
| I-09 | `checkWriteGuards(env, mode)` | env, mode | ok / refusal code + reason | `KB_VECTOR_WRONG_DATABASE`, `KB_VECTOR_PROD_NOT_ALLOWED`, `KB_VECTOR_WRITE_NOT_ALLOWED`, `KB_VECTOR_BACKUP_NOT_VERIFIED` | APPLY requires all three: UAT allow-list, write flag, verified backup; prod needs `KB_VECTOR_ALLOW_PROD=1` | backend/src/modules/memory/vector/cli-contract.ts:102-149 |
| I-10 | `checkReadOnlyMode(mode, subMode)` | mode, sub-mode | ok / refusal | `KB_VECTOR_MODE_CONFLICT` | PLAN never writes; the verify/drift/benchmark sub-modes are read-only | backend/src/modules/memory/vector/cli-contract.ts:150-175 |
| I-11 | `resolveDrainScope(raw)` / `resolveDrainBudget(raw, scope)` | raw env value | `{ ok, scope, limit, declared }` | `KB_VECTOR_DRAIN_SCOPE_INVALID`, `KB_VECTOR_DRAIN_BUDGET_INVALID` | the scope is explicit (never inferred); a non-integer / negative budget is refused; `scope=stale` with budget 0 is refused | backend/scripts/kb-vector-store/lib/drain/drain-scope.mjs:49-88 |
| I-12 | `TICKET_PROVENANCE_SOURCES` + rollback statements | env / DB | scoped DELETE of the ticket-owned rows only | refuses when a live `live_onnx` row is in scope unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` | a row whose `provenance_source` is NULL or unknown is a **live** row and is preserved | backend/scripts/kb-vector-store/lib/rollback/rollback-scope.mjs:14-30 |
| I-13 | `planBacklogDrain(db, options)` / `runBacklogDrain(db, options)` | db, projectScope, limit, batchSize, taskTypes, allowContextOverflow | `BacklogDrainReport` (mode, passes, byClass, pendingByType, candidates, measuredAt) | throws on a DB error; the guard layer refuses before the call | PLAN is zero-write; APPLY is bounded by `limit` and stops when no candidate remains | backend/src/modules/memory/task-queue/backlog-drain.ts:88-185 |
| I-14 | `decideDeadLetter(error)` | raw error text | `{ errorClass, action, terminal, reason }` | none (pure); unknown text → `unknown` + `retry_with_backoff` | the first matching rule wins; the decision is reproducible from the error alone | backend/src/modules/memory/task-queue/dead-letter.ts:107-117 |
| I-15 | `markDeadLettered(db, id, errorClass, error)` | db, task id, class, error | void (one UPDATE) | throws when the `dead_lettered_at` marker column is missing | status stays FAILED, the row is kept, `next_attempt_at` is cleared | backend/src/modules/memory/task-queue/dead-letter.ts:138-151 |
| I-16 | `computeBackoffMs(retryCount, options)` / `computeNextAttemptAt(...)` | retry count, options | delay in ms; next-attempt timestamp | non-finite input → clamped default | base 5 s, jitter ±20 %, clamp 1,000–900,000 ms, rate-limit floor 30 s | backend/src/modules/memory/task-queue/backoff.ts:63-115 |
| I-17 | `computeContentHash(payload)` | canonical payload | 64-hex SHA-256 (stable stringify) | throws on an unserialisable payload → the caller counts it as unhashable | the hash is over the **canonical** payload; an empty hash never blocks a row | backend/src/modules/memory/task-queue/content-hash.ts:20-50 |
| I-18 | `retryAllFailedDetailed({ projectScope, limit, taskTypes, allowContextOverflow, now })` | scope + bound | per-pass counters (requeued / deadLettered / skipped* / byClass) | throws on a DB error | the project scope and the owned task types are mandatory filters; `VECTOR_EMBEDDING` is excluded | backend/src/modules/memory/task-queue/PendingTaskRepositoryRequeueRows.ts:79-175 |
| I-19 | `validateWorkerFindingsRequest(includeWorkerFindings, sourcePrefix)` | flag + prefix | `{ ok: true }` or `{ ok: false, error }` | explicit rule message naming the violated condition | rejects a missing or non-session-shaped prefix — the request is **rejected**, never broadened | backend/src/modules/memory/search-filters.ts:108,120-132 |
| I-20 | `parseSearchFilters(args)` | raw MCP args | parsed filters or `{ error }` | `Invalid <field>: <message>` | parses only; the fail-closed gate is called by the dispatcher | backend/src/modules/memory/search-filters.ts:150-164; backend/src/modules/memory/dispatchers/search.ts:20-36 |
| I-21 | `collectBacklogMetrics(db, options)` | db, projectId, taskTypes | `BacklogMetricsSnapshot` (queue + thresholds) | throws on a DB error | read-only; the dedupe key degrades to the pre-009 key when the hash column is absent | backend/src/modules/memory/task-queue/backlog-metrics.ts:64-120 |
| I-22 | `resolveBacklogMode(argv, env)` / `checkBacklogTargetDatabase(env)` / `checkBacklogWriteGuards(env)` | argv, env | mode + guard verdict + refusal code | `KB_BACKLOG_MODE_CONFLICT`, `KB_BACKLOG_WRONG_DATABASE`, `KB_BACKLOG_PROD_NOT_ALLOWED`, `KB_BACKLOG_WRITE_NOT_ALLOWED`, `KB_BACKLOG_BACKUP_NOT_VERIFIED` | the three write conditions mirror the vector CLI; prod needs `KB_BACKLOG_ALLOW_PROD=1` | backend/src/modules/memory/task-queue/backlog-cli-modes.ts:50-67; backlog-cli-guards.ts:78-113 |
| I-23 | `planBacklogHash(db, options)` / `runBacklogHash(db, options)` | db, scope, limit (R7 default 10 groups) | `BacklogHashReport` (scope summary, resolved groups, hard stops, invariant) | `BacklogHashRefusal` (duplicate_resolution_pending) on a unique violation | the probe runs in a rolled-back transaction; the row-count invariant is asserted | backend/src/modules/memory/task-queue/backlog-hash-runner.ts:27-60; backlog-hash-tx.ts:22-66 |
| I-24 | `migrate009PendingTaskBacklog(db, options)` | db, backfill limit/type | `{ columnsAdded, indexesCreated, backfilled, backfillSkipped, dedupeIndexReady, statements }` | rethrows a non-duplicate-column DDL error | additive + idempotent on both engines; the index creation failure is non-fatal but reported | backend/src/modules/memory/migrations/009-pending-task-backlog.ts:56-107 |
| I-25 | `EmbeddingService.embed(...)` (ONNX / hash fallback) | text | `{ vector: number[384], model, backendKind }` | provider failure → the caller falls back or refuses | 384 dimensions is the contract; a model/dimension mismatch is not comparable and is refused | backend/src/engine/parsers/embedding/EmbeddingService.ts:23-127; modules/memory/vector/model-space-guard.ts |

---

## 4. Data Model

<!-- TA enrichment -->

### 4.1 knowledge_entries — the document store (read side, not owned by this wave)

| Item | Contract |
|------|----------|
| Role | the source document of every vector row; `id` is the join key |
| Read rule | the embedding text is `summary + content`, sliced to 4,000 characters (`buildEmbeddingText`) |
| Ownership | not modified by Wave 0'; the vector layer only reads it |

### 4.2 knowledge_vectors — the governed vector store of SA4E-467

| Column | Type | Constraint / meaning | Engine note | Evidence |
|--------|------|----------------------|-------------|----------|
| id | integer | PK, auto increment | both | schema/tables.ts:50-52 |
| entry_id | integer | NOT NULL **UNIQUE** — one vector per entry | both | schema/tables.ts:52; migrations/008-kb-vector-ann-ddl.ts:21-40 |
| vector | blob | canonical cross-engine vector (SQLite source) | SQLite | schema/tables.ts:53,57-59 |
| embedding | vector(384) | pgvector column — the ANN source | PostgreSQL | 008-kb-vector-ann-ddl.ts:21-24 |
| model | text | default paraphrase-multilingual-MiniLM-L12-v2 | both | schema/tables.ts:54 |
| dimensions | integer | default 384 | both | schema/tables.ts:55 |
| content_hash | text | SHA-256 of the current text; NOT NULL DEFAULT '' | both | schema/tables.ts:60; 008-kb-vector-ann-ddl.ts:24-26 |
| source | text | origin marker of the row | both | schema/tables.ts:61 |
| backend_kind | text | NOT NULL DEFAULT 'onnx' (onnx / hash / unknown) | both | schema/tables.ts:62 |
| needs_reindex | integer | 0/1 — true excludes the row from the searchable space | both | schema/tables.ts:63 |
| provenance_source | text | legacy_bytea_converted / legacy_bytea_hash_space / onnx_reembed / benchmark_seed / null | both | vector/provenance.ts:76-122; rollback-scope.mjs:14-30 |
| provenance_confidence | text | measured / verified_recompute / null | both | vector/models.ts:34-58 |
| created_at / embedded_at | text | timestamps | both | schema/tables.ts:56,66 |
| `idx_kv_embedding_hnsw` | index | HNSW, vector_cosine_ops, m=16, ef_construction=64 | PostgreSQL | 008-kb-vector-ann-ddl.ts:18,43-48 |

### 4.3 pending_tasks — the enrichment queue of SA4E-468 (20 columns after 009)

| Group | Columns | Source |
|-------|---------|--------|
| Identity / ownership | id (PK), task_type, entry_id (FK), project_id | migrations/003-pending-tasks.ts:36-52; 006-pending-tasks-project-id.ts:15-19 |
| Payload | payload (TEXT NOT NULL) | 003-pending-tasks.ts:40 |
| State | status (default PENDING), retry_count, max_retries, priority | 003-pending-tasks.ts:39,43-45 |
| Failure | error, error_message, error_class (009), dead_lettered_at | 003-pending-tasks.ts:41-42,51; 009-pending-task-backlog-ddl.ts:31-33 |
| Timing | created_at, started_at, completed_at, updated_at, claimed_at, next_attempt_at (009) | 003-pending-tasks.ts:46-50; 009-pending-task-backlog-ddl.ts:32 |
| Dedupe | content_hash (009) — SHA-256 of the canonical payload | 009-pending-task-backlog-ddl.ts:11,31; task-queue/content-hash.ts:30-41 |

**Indexes (3 added by 009):**

| Index | Definition | Purpose | Evidence |
|-------|------------|---------|----------|
| `idx_pending_tasks_dedupe` | UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING') | blocks a duplicate live task; partial so an unhashable row never blocks another | 009-pending-task-backlog-ddl.ts:44-58 |
| `idx_pending_tasks_next_attempt` | (next_attempt_at) WHERE status = 'PENDING' | the backoff claim gate | 009-pending-task-backlog-ddl.ts:59-61 |
| `idx_pending_tasks_error_class` | (error_class, status) | the error-class dashboard | 009-pending-task-backlog-ddl.ts:62-63 |

Pre-009 indexes retained: `idx_pending_tasks_status_created`, `idx_pending_tasks_entry_id` (003-pending-tasks.ts:55-56).

### 4.4 Wave 1 boundary — knowledge_chunk and knowledge_chunk_vector (description only, no DDL)

| Item | Boundary statement |
|------|--------------------|
| Purpose | Wave 1 (`SA4E-460` + `SA4E-463`) introduces the chunk identity (`chunk_id`) and its citation contract; the chunk level is a **document-level** concern, not a vector-store concern of Wave 0'. |
| `knowledge_chunk` | the chunk metadata (document → chunk segmentation, offsets, chunk_id). **No DDL is specified in this FSD** — Wave 1 owns the schema and the migration number (`010` is reserved). |
| `knowledge_chunk_vector` | the only permitted vector table for chunks. It **must not** create a second competing vector store: the same model (384-dim ONNX), the same provenance discipline and the same `IsolationLayer` scope rules apply. |
| Prohibited | no DDL here; no new embedding model; no bypass of `IsolationLayer`; no write path that writes chunks without a `chunk_id`. |
| Dependency | the chunk identity is an explicit BRD dependency of Wave 1 (BRD §3) and is **not delivered** by Wave 0'. |

### 4.5 Migration ownership and ordering

| Migration | Owner | Purpose | Idempotency | Evidence |
|-----------|-------|---------|--------------|----------|
| 003 | base | `pending_tasks` table + 2 indexes | create-if-absent | 003-pending-tasks.ts:34-56 |
| 006 | base | `project_id` + best-effort backfill | IF NOT EXISTS / duplicate tolerated | 006-pending-tasks-project-id.ts:10-40 |
| 008 | SA4E-467 | pgvector column, provenance columns, HNSW | additive; HNSW built **after** the backfill | 008-kb-vector-ann.ts:1-38; 008-kb-vector-ann-ddl.ts:7-14 |
| 009 | SA4E-468 | `content_hash`, `next_attempt_at`, `error_class` + 3 indexes + hash backfill | additive, cross-engine | 009-pending-task-backlog.ts:55-107; 009-pending-task-backlog-ddl.ts:22-64 |
| 010 | Wave 1 (reserved) | chunk tables | out of Wave 0' scope | §4.4 |

## 5. Integration Specifications

<!-- TA enrichment -->

### 5.1 Integration inventory

| System | Protocol / direction | Auth | Timeout | Retry | Failure behaviour |
|--------|----------------------|------|---------|-------|-------------------|
| PostgreSQL 16.13 + pgvector 0.8.2 | SQL, bidirectional | DB credentials; UAT by default | per statement / connection pool | **no** automatic retry on a write; the transaction rolls back | a failed write is reported; the row count invariant is asserted after the batch |
| ONNX runtime (local model) | in-process, backend → model | local model files | bounded by the embed call | the drain retries a transient provider failure through the normal backoff | the row stays quarantined (`needs_reindex=true`); it is never marked searchable |
| LLM provider (OpenAI-compatible) | HTTPS, backend → provider | provider key | `llmTimeout` (task worker) | 429 / 5xx / network / timeout → `retry_with_backoff` with the claim gate | classified into `rate_limit / provider_5xx / network / timeout`; **the backlog runner itself never calls the provider** |
| MCP runtime (`mem_search`) | JSON-RPC, client → backend | the MCP session scope | the MCP request timeout | the client retries | an invalid `include_worker_findings` request is rejected by the fail-closed gate, not by a broadened query |
| Operator CLI | local process → DB | environment authority (`KB_VECTOR_*`, `KB_BACKLOG_*`) | script-level | a refused run is re-issued by the operator after fixing the guard | a refusal prints a machine-readable code and exits non-zero; zero writes |
| HTTP diagnostics | HTTPS, client → Hono | `Authorization: Bearer` + `X-Project-Id` | the server request timeout | the client retries a 5xx | 401 on a missing/invalid token; 500 with the raw error message (B-16, see §7.3) |

### 5.2 HTTP API contracts (complete)

#### 5.2.1 `GET /api/v1/kb/vector/stats` — shipped

| Field | Contract |
|-------|----------|
| Method / Path | GET /api/v1/kb/vector/stats (mounted under /api/v1 by HttpRouteRegistrar-routes.ts:61-63) |
| Auth | `Authorization: Bearer <JWT | admin session token>` + `X-Project-Id: <projectId>` (the header is the mandatory project identity source — jwt-auth.ts:91-92). The global /api/v1 gate is `jwtAuthStrict` (HttpRouteRegistrar-middleware.ts:21-32,47-59); the route itself applies `jwtAuth` (kb-vector-routes.ts:27). |
| Optional headers | `X-Workspace-Root` (workspace binding, jwt-auth.ts:93) |
| Path / query params | none |
| Request body | none (GET) |
| Success | 200, `{ "data": { …counters…, "legacyTextDrift": { "population": number, "populationFilter": string, "populationSource": string, "driftedRate": number, … } }, "error": null }` — the drift block is the **stored artefact**, never recomputed |
| Errors | 401 `{ "data": null, "error": { "code": "AUTH_REQUIRED" | "TOKEN_INVALID", "message": string } }`; 500 `{ "data": null, "error": { "code": "INTERNAL_ERROR", "message": string } }` — the message is currently the raw `err.message` (B-16) |
| Side effects | none (read-only) |
| Evidence | backend/src/server/routes/kb-vector-routes.ts:29-36; kb-vector-stats.ts:25-101; kb-vector-drift-artefact.ts:76-91 |

#### 5.2.2 `GET /api/v1/kb/vector/health` — shipped

| Field | Contract |
|-------|----------|
| Method / Path | GET /api/v1/kb/vector/health |
| Auth / headers | identical to §5.2.1 |
| Path / query params | none |
| Request body | none |
| Success | 200, `{ "data": { "annAvailable": boolean, "mode": string, "degraded_total": number, "breaker": …, "skipped": … }, "error": null }` |
| Errors | 401 / 500 as §5.2.1 |
| Side effects | none; the liveness probe never mutates |
| Evidence | backend/src/server/routes/kb-vector-routes.ts:38-45; kb-vector-stats.ts:102-163 |

#### 5.2.3 `GET /api/v1/enrichment/backlog-metrics` — **DEFERRED, specification only**

| Field | Contract |
|-------|----------|
| Status | **DEFERRED** — AC-B.12 HTTP half; `collectBacklogMetrics` has no route caller (BRD §8.2) |
| Blocking conditions | (1) an explicit route guard, because `/api/v1/enrich` is auth-exempt (B-21); (2) narrowing that exemption; (3) the raw-error redaction of B-16 before any error body is exposed |
| Intended shape when implemented | 200, `{ "data": { "measuredAt": string, "projectId": string | null, "queue": BacklogQueueMetrics, "thresholds": BacklogThresholds }, "error": null }` (backlog-metrics.ts:56-61) |
| Evidence | backend/src/modules/memory/task-queue/backlog-metrics.ts:64-120; BRD §8.2 |

### 5.3 CLI contract

**Authority:** the environment, never an ad-hoc flag. `PLAN` is the default; `APPLY` requires an explicit signal (`--apply` or `KB_VECTOR_MODE=apply`), and a conflict between the two is a refusal.

**Vector CLI (SA4E-467)** — aliases in backend/package.json:46-60; contract in backend/src/modules/memory/vector/cli-contract.ts:15-195; runbook backend/scripts/kb-vector-store/README.md.

| Alias | Mode | Writes? | Notes / refusal codes |
|-------|------|---------|----------------------|
| `kb:vector:migrate:plan` / `:apply` | PLAN / APPLY | no / yes | `KB_VECTOR_MODEL_MISMATCH`, `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` |
| `kb:vector:verify` / `:verify:drift` | PLAN (fixed) | no | publishes the V-1…V-11 artefact; the drift block is reporting-only |
| `kb:vector:drain:plan` / `:apply` | PLAN / APPLY | no / yes | `KB_VECTOR_DRAIN_SCOPE_INVALID`, `KB_VECTOR_DRAIN_BUDGET_INVALID`; scope `all` (default) or `stale` |
| `kb:vector:rollback:plan` / `:apply` | PLAN / APPLY | no / yes | deletes only the ticket-owned provenance rows; live rows are preserved |
| `kb:vector:benchmark:plan` / `:apply` / `:explain` | PLAN / APPLY / read-only | no / yes (UAT seed) / no | `KB_VECTOR_BENCH_STALE_CORPUS`, `KB_VECTOR_V7_PROOF_INVALID` |
| Environment | `KB_VECTOR_MODE`, `KB_VECTOR_TARGET_DB` (default `sa4e_db_uat`), `KB_VECTOR_ALLOW_WRITE`, `KB_VECTOR_ALLOW_PROD`, `KB_VECTOR_BACKUP_VERIFIED`; optional `KB_VECTOR_DRAIN_SCOPE`, `KB_VECTOR_LIMIT`, `KB_VECTOR_REQUEUE_STALE`, `KB_VECTOR_MARK_STALE`, `KB_VECTOR_BENCH_KEEP_SEED`, `KB_VECTOR_EVIDENCE_DIR`, `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` | | |

**Backlog CLI (SA4E-468)** — aliases in backend/package.json:61-69; contract in backend/src/modules/memory/task-queue/backlog-cli-contract.ts:28-131 and backlog-cli-guards.ts:78-113.

| Alias | Mode | Writes? | Notes / refusal codes |
|-------|------|---------|----------------------|
| `kb:backlog:metrics` | read-only | no | the shipped metric surface of AC-B.12 |
| `kb:backlog:drain:plan` / `:apply` | PLAN / APPLY | no / yes | bounded runner; the overflow knob is OFF by default |
| `kb:backlog:requeue:plan` / `:apply` | PLAN / APPLY | no / yes | re-queue of the classified FAILED rows |
| `kb:backlog:hash:plan` / `:apply` | PLAN / APPLY | no / yes | hash backfill + duplicate resolution + the rolled-back index probe |
| Environment | `KB_BACKLOG_MODE`, `KB_BACKLOG_TARGET_DB`, `KB_BACKLOG_ALLOW_WRITE`, `KB_BACKLOG_ALLOW_PROD`, `KB_BACKLOG_BACKUP_VERIFIED`, `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` (default OFF), `KB_BACKLOG_LIMIT`, `KB_BACKLOG_BATCH_SIZE`, `KB_BACKLOG_CONCURRENCY`, `KB_BACKLOG_TASK_TYPE`, `KB_BACKLOG_PROJECT` | | |

**The three write conditions (both CLIs):** (1) the target database is in the allow-list (`sa4e_db_uat`; `sa4e_db` only with `…ALLOW_PROD=1`); (2) the write flag is `1`; (3) the backup is verified (`…BACKUP_VERIFIED=1`). A missing condition is a refusal with a machine-readable code — never a partial run.

**Known limitation (B-15):** `KB_VECTOR_LIMIT` is shared by migrate and drain. The drain resolves it as an integer budget (default 244 for `all`, 1,000 for `stale`), but the migrate script falls back to `0` — **which means unbounded** (backend/scripts/kb-vector-store/migrate-vectors.mjs:42). The migrate run must therefore always declare an explicit, reviewed budget.

### 5.4 Failure, retry and fallback policy per integration point

The per-integration retry, fallback and refusal behaviour is already bound to each row of §5.1 (columns *Retry*, *Fallback*, *Failure behaviour*). The normative rules are: a DB write is **never** retried automatically (the transaction rolls back; the batch reports the failure and a re-run is idempotent); an ONNX embed failure leaves the row quarantined; an LLM 429 / 5xx / network / timeout returns to the queue behind the backoff gate; an ANN query falls back to an exact scan **with** a warning and a health counter; an invalid MCP flag is rejected instead of being broadened; and a CLI guard failure writes nothing.

---

## 6. Processing Logic

<!-- TA enrichment -->

### 6.1 Governed vector migration (TypeScript)

```typescript
// Pseudocode — mirrors backend/src/modules/memory/vector/vector-migration.ts:79-195
async function runVectorMigration(db: DatabaseAdapter, mode: 'PLAN' | 'APPLY'): Promise<MigrationReport> {
  const guard = checkWriteGuards(process.env, mode);           // I-09
  if (!guard.ok) throw new VectorCliRefusal(guard.code, guard.reason);

  const rows = await readLegacyRows(db);                       // legacy bytea / BLOB
  const plan = { scanned: rows.length, migrated: 0, skipped: 0, mismatch: 0, reasons: {} as Record<string, number> };

  for (const row of rows) {
    const decoded = decodeFloat32Vector(row.vector);           // 384 float32 values
    if (!decoded.ok) { plan.skipped++; count(plan.reasons, decoded.reason); continue; }
    if (decoded.isHashSpace) {                                 // A1-1 — quarantine, never write
      plan.skipped++; count(plan.reasons, 'hash_space');
      if (mode === 'APPLY') await upsertQuarantined(row.entryId, decoded);
      continue;
    }
    const space = await modelSpaceGuard.check(decoded.model, decoded.dimensions);  // E1-1
    if (!space.ok) { plan.mismatch++; count(plan.reasons, 'model_mismatch'); continue; }
    plan.migrated++;
    if (mode === 'APPLY') {
      await upsertVector({                                        // idempotent UPSERT by entry_id
        entryId: row.entryId, embedding: decoded.values,
        model: decoded.model, dimensions: 384,
        contentHash: sha256(buildEmbeddingText(row.summary, row.content)),
        backendKind: 'onnx', needsReindex: false,
        provenanceSource: 'legacy_bytea_converted', provenanceConfidence: 'measured',
      });
    }
  }
  const drift = await measureDrift(rows, { populationFilter: DRIFT_POPULATION_FILTER }); // C-1
  const report = { ...plan, drift: publishDriftPopulation(drift.rowCount), measuredAt: nowIso() };
  if (mode === 'APPLY') await writeReport(report);
  return report;                                                 // scanned = migrated + skipped + mismatch
}
```

### 6.2 Bounded backlog drain (TypeScript)

```typescript
// Pseudocode — mirrors backend/src/modules/memory/task-queue/backlog-drain.ts:88-185
async function runBacklogDrain(db: DatabaseAdapter, options: BacklogDrainOptions): Promise<BacklogDrainReport> {
  const taskTypes = resolveTaskTypes(options.taskTypes);        // TAG_ENRICHMENT, CODE_ENRICHMENT only (BR-24)
  const report = await measureReport(db, options, taskTypes);   // PLAN is exactly this, zero writes
  report.mode = 'APPLY';

  let processed = 0, pass = 0;
  while (processed < (options.limit ?? 500)) {                   // BR-25 — bounded
    pass += 1;
    const bound = Math.min(options.batchSize ?? 500, (options.limit ?? 500) - processed);
    const result = await repo.retryAllFailedDetailed({
      projectScope: options.projectScope, limit: bound, taskTypes,
      allowContextOverflow: options.allowContextOverflow ?? false, now: options.now,
    });
    report.passes.push({ pass, ...result });

    for (const candidate of result.candidates) {
      const verdict = decideDeadLetter(candidate.error);          // I-14 — first matching rule wins
      if (verdict.action === 'dead_letter') {
        await markDeadLettered(db, candidate.id, verdict.errorClass, candidate.error);  // row kept
      } else if (verdict.action === 'retry_with_backoff') {
        await repo.requeueWithBackoff(candidate.id, computeBackoffMs(candidate.retryCount));
      } else if (verdict.action === 'requeue_after_fix') {
        if (!options.allowContextOverflow) { report.skippedContextOverflow++; continue; }  // A3-1
        await repo.requeue(candidate.id);
      }
    }
    processed += bound;
    if (result.candidates.length === 0) break;                   // E3-1 — resumable stop
  }
  report.measuredAt = nowIso();
  return report;                                                  // no LLM call anywhere in this path
}
```

### 6.3 Dedupe resolution (TypeScript)

```typescript
// Pseudocode — mirrors task-queue/backlog-hash-*.ts
const groups = findDuplicateGroups(groupByCanonicalHash(analyzeScope(await selectLiveRows(db), scope).rows));
for (const g of groups.slice(0, limit)) { if (!isHardStop(g)) { const s = pickSurvivor(g); for (const m of pickMovedRows(g)) await moveDuplicateToFailed(db, m, s, 'duplicate_live'); } }
const probe = await probeDedupeIndex(db); assertNoLeak(probe); assertRolledBack(probe);  // BR-35 — false evidence is refused
```

### 6.4 Worker-findings opt-in (TypeScript)

```typescript
// Pseudocode — mirrors modules/memory/search-filters.ts:108-164 + dispatchers/search.ts:20-36
const parsed = parseSearchFilters(args);                                                            // I-20
if ('error' in parsed) return { ok: false, error: parsed.error };
const gate = validateWorkerFindingsRequest(parsed.includeWorkerFindings, parsed.filters.sourcePrefix);  // I-19
if (!gate.ok) return { ok: false, error: gate.error };                                              // E4-1 / E4-2 — reject, never broaden
return { ok: true, query: buildPredicates(parsed) };                                                // scope AND prefix AND type AND project
```

### 6.5 Step-level error handling

| Step | Failure | Handling | Evidence |
|------|---------|----------|----------|
| Guard resolution | conflicting mode signals | refuse with the mode-conflict code; zero writes | cli-contract.ts:67-86 |
| Target check | wrong database / prod without the flag | refuse; the script does not connect | cli-contract.ts:102-131; backlog-cli-guards.ts:78-99 |
| Write check | write or backup flag missing | refuse | cli-contract.ts:132-149; backlog-cli-guards.ts:101-113 |
| Row decode | undecodable / out-of-range vector | skip + count + quarantine | vector-migration.ts:100-132 |
| Space guard | model / dimension mismatch | skip + count; zero write to the corpus | model-space-guard.ts; vector-search.ts:84-108 |
| Embedding | provider failure | keep the row quarantined; never mark it searchable | vector-writer.ts:103-199 |
| ANN query | index / pgvector failure | degrade to exact scan + warning + health counter | vector-search.ts:93-109,137-179 |
| Classification | unknown error text | `unknown` + `retry_with_backoff`; the row is retained | dead-letter.ts:107-117 |
| Dedupe insert | unique violation 23505 | roll back, report `duplicate_resolution_pending` | backlog-hash-errors.ts:55-101 |
| Drift artefact | missing / malformed file | the UNMEASURED shape; the API still answers | kb-vector-drift-artefact.ts:76-91 |

## 7. Security Requirements

<!-- TA enrichment -->

### 7.1 Roles and permissions

| Role | Capability | Guard |
|------|-----------|-------|
| Platform operator / DBA | run PLAN and APPLY for migrate, drain, rollback, benchmark and backlog maintenance | environment authority + the three write conditions + the prod allow-list |
| SM / reviewer | read the PLAN artefact and the metrics; approve a bounded APPLY scope | governance gate (no application role) |
| KB consumer | read the KB through the existing search path | project + session scope (`IsolationLayer`); the worker corpus needs an explicit opt-in |
| HTTP client | read the two vector diagnostics | JWT + `X-Project-Id` |
| Application boot path | **must not** apply a migration | open condition C2 / SEC-467-01 (§7.3) |

### 7.2 Authentication and authorization flow

1. The client presents `Authorization: Bearer <JWT | admin session token>` and `X-Project-Id: <projectId>`.
2. `jwtAuthStrict` (the global /api/v1 gate) rejects a missing or invalid token with 401 `AUTH_REQUIRED` / `TOKEN_INVALID`; the KB vector routes additionally apply `jwtAuth` (backend/src/server/routes/kb-vector-routes.ts:27).
3. The project identity comes from the header (mandatory source — backend/src/server/middleware/jwt-auth.ts:91-92) and is bound to the JWT grant by the project-binding middleware (server/middleware/engine-project-binding.ts:2-20), so a client cannot widen the scope by editing the header.
4. Every read path keeps the existing `IsolationLayer` scope filter and ownership validation (backend/src/modules/memory/IsolationLayer.ts:23-162). The vector read path is the **documented exception**: it has no project predicate yet (B-20, dormant because no production search route is exposed).
5. The CLI is not a network actor: it authenticates to the database with its own credentials and is governed by the environment guards.

### 7.3 Open security conditions inherited by the next waves

| ID | Severity | Condition | State | Owner / target | Evidence |
|----|----------|-----------|-------|---------------|----------|
| **C2 / SEC-467-01** | MAJOR | The 008/009 migrations run in the **application boot path** ⇒ prod schema is written outside the deploy gate and without a migration ledger entry | OPEN — must be patched in the Wave 1 DEV batch (the condition to enter Wave 1) | DEV + DevOps | backend/src/modules/memory/memory-db-bootstrap.ts:72-96; documents/SA4E-467/SECURITY-REVIEW.md:143 |
| **B-19** | MINOR | The masking detectors (`PiiDetector`, `CredentialDetector`) exist but are **not wired** into the payload that is embedded | OPEN — Wave 1 AC1.7 | DEV | backend/src/modules/memory/masking/detectors/PiiDetector.ts:4-54; CredentialDetector.ts:4-54 |
| **B-20** | MINOR | The vector read path carries **no `project_id` / scope predicate** (dormant BOLA — no production search route is exposed yet) | OPEN — Wave 2 AC4.6, condition C4 | DEV + SA | backend/src/modules/memory/vector/vector-store.ts:126-150,186-195 |
| **B-21** | MINOR | The `/api/v1/enrich` prefix is **auth-exempt** | OPEN — blocks the deferred AC-B.12 HTTP half; an explicit route guard and a narrowing of the exemption are mandatory (C5) | DEV + SA | backend/src/server/HttpRouteRegistrar-middleware.ts:21-31 |
| **B-22** | MINOR | The audit trail has **no actor** (`agent_name` NULL in 100 % of the rows) and `search_log` is empty | OPEN — Wave 1 AC4.8 | DEV | documents/SA4E-467/RUN-LOG.md (security batch) |
| **B-16** | MINOR | The raw error is persisted and the HTTP 500 returns the raw `err.message` | OPEN — redact and truncate before persisting and before answering | DEV | backend/src/server/routes/kb-vector-routes.ts:32-35,41-44 |
| **B-15** | MINOR | `KB_VECTOR_LIMIT` is shared by migrate and drain; the migrate default `0` means **unbounded** | OPEN — the migrate run must declare an explicit budget | DEV + DevOps | backend/scripts/kb-vector-store/migrate-vectors.mjs:42 |
| **B-12 / B-14** | MINOR | The code indexer stalls (7,850 PENDING rows, no watchdog) — pre-existing, does not block this wave | OPEN — backlog ticket | DEV | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md:46,59 |
| **B-17** | MINOR | The clickjacking layers are missing (X-Frame-Options removed, CSP without `frame-ancestors`) | OPEN — backlog ticket | DEV | backend/src/server/middleware/security-headers.ts:11-34 |
| **B-18** | MINOR | Dependency audit: `tar` 7.5.23 (HIGH), `minimatch`, `glob` | OPEN — backlog ticket + CI audit gate | DEV | backend/package-lock.json |

### 7.4 O-1 — disclosed production schema write

The application boot path already applied the 009 schema to prod `sa4e_db`: 20 columns and 3 indexes on `pending_tasks`, plus 69,400 rows with a non-empty `content_hash`. The change is additive and idempotent, so no data was lost — but it bypassed the deploy gate and the migration ledger. **No rollback of the schema is performed**; the correction is to remove the migration from the boot path (C2). The prod guarantee therefore reads exactly: **zero-write for vector/KB data** (`knowledge_vectors` = 0 rows, 6 legacy columns, 0 HNSW) — the 467 vector work still writes nothing to prod. (documents/SA4E-467/RUN-LOG.md:18)

### 7.5 Data protection and audit

- Every mutating run publishes a JSON artefact with `measuredAt`, the mode, the scope and the counters — the artefact is the audit record of the run.
- The task failure rows are business data: they are retained with an `error_class`, a `reason` and a `dead_lettered_at` marker; no row is deleted (BR-20).
- The audit actor gap (B-22) is inherited unchanged: every write of the next waves must record the actor (`agent_name` / user id) before the search audit can be trusted.

---

## 8. Non-Functional Specifications

<!-- TA enrichment -->

| Category | Requirement (quantified) | Measured / status | Evidence |
|----------|---------------------------|-------------------|----------|
| Performance — ANN | p95 speed-up ratio ≥ 5 (net and server arms, CI lower bound ≥ 4) | measured 9.98 (net) / 19.14 (server) | §3.2.3; benchmark artefact |
| Performance — recall | recall@10 ≥ 0.95 against 200 exact-scan queries | measured 0.988 at ef_search = 80 | §3.2.3 |
| Performance — corpus | the benchmark corpus ≥ 10,000 rows | 14,835 rows (2,835 real + 12,000 real-ONNX seed) | §3.2.3 |
| Performance — diagnostics | `GET /kb/vector/stats` p95 ≤ 500 ms and `/health` p95 ≤ 300 ms on UAT, with 0 re-embedding per call | **target — not yet measured**; the drift artefact is served instead of recomputed, so the call is O(rows) reads | kb-vector-stats.ts:25-101; kb-vector-routes.ts:4-12 |
| Performance — metrics | `kb:backlog:metrics` completes in ≤ 30 s on a 110,590-row queue | **target — to be measured in Wave 1** | backlog-metrics.ts:64-120 |
| Capacity | the governed corpus = 2,591 legacy vectors, of which 2,010 form the drift population | measured | BRD §4; §3.1.3 |
| Capacity — queue | 110,590 `pending_tasks` rows; 9,134 PENDING; 14,886 `context_overflow`; 70 dead-lettered | measured (UAT snapshot) | BRD §6; §11.2 |
| Reliability — idempotency | a second migrate run changes 0 rows; a second 009 run adds 0 columns | guaranteed by UPSERT + IF NOT EXISTS | vector-migration.ts:139-195; 009-pending-task-backlog.ts:55-107 |
| Reliability — no data loss | 0 rows deleted from `pending_tasks`; terminal rows stay FAILED + `dead_lettered_at` | enforced by the code and verified by the QA scan | dead-letter.ts:119-151 |
| Reliability — resumability | the drain stops at the bound and resumes from the remaining candidates | by design (pass loop) | backlog-drain.ts:113-124 |
| Observability | 100 % of the runs publish a JSON artefact with `measuredAt`, the scope and the by-class counters | by design | backlog-drain.ts:63-85; kb-vector-stats.ts:25-101 |
| Security | prod `sa4e_db` = 0 vector/KB writes; every write requires the 3 conditions + the prod allow-list | enforced by the guards | §5.3 |
| Compatibility | PostgreSQL 16.13 + pgvector 0.8.2; SQLite keeps the same logical behaviour and top-k set | verified by the real-engine suites | §3.2.2 (BR-14–BR-17) |
| Maintainability | ≤ 200 lines per file and ≤ 20 SLOC per function for any new code; no new parallel framework | the wave is implemented that way | project code standard |
| Testability | 0 failed / 0 skipped on the G-1 (28 suites, 254/254) and G-2 (36 files, 314 tests) gates | measured | BRD §6; §10.1 |

---

## 9. Error Handling & Logging

<!-- TA enrichment -->

### 9.1 CLI refusal codes (machine-readable, exit code 2)

| Code | Meaning | Owner |
|------|---------|-------|
| `KB_VECTOR_MODE_CONFLICT` / `KB_BACKLOG_MODE_CONFLICT` | the flag and the env var disagree | vector cli-contract.ts:10; backlog-cli-guards.ts:24 |
| `KB_VECTOR_WRONG_DATABASE` / `KB_BACKLOG_WRONG_DATABASE` | the target is not in the allow-list | vector cli-contract.ts:11; backlog-cli-guards.ts:25 |
| `KB_VECTOR_PROD_NOT_ALLOWED` / `KB_BACKLOG_PROD_NOT_ALLOWED` | prod without `…ALLOW_PROD=1` | vector cli-contract.ts:12; backlog-cli-guards.ts:26 |
| `KB_VECTOR_WRITE_NOT_ALLOWED` / `KB_BACKLOG_WRITE_NOT_ALLOWED` | the write flag is not `1` | vector cli-contract.ts:13; backlog-cli-guards.ts:27 |
| `KB_VECTOR_BACKUP_NOT_VERIFIED` / `KB_BACKLOG_BACKUP_NOT_VERIFIED` | the backup is not verified | vector cli-contract.ts:14; backlog-cli-guards.ts:28 |
| `KB_VECTOR_MODEL_MISMATCH` | the write would mix vector spaces | vector cli-error-codes.ts:18 |
| `KB_VECTOR_BENCH_STALE_CORPUS` / `KB_VECTOR_V7_PROOF_INVALID` | the benchmark corpus is stale / the ≥10k proof is inadmissible | vector cli-error-codes.ts:16,22 |
| `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` / `KB_BACKLOG_MIGRATION_MISSING` | the 009 columns are missing | vector cli-error-codes.ts:20; backlog-cli-guards.ts:30 |
| `KB_VECTOR_EXTENSION_MISSING` | the pgvector extension is absent (DBA action, never a boot side effect) | vector cli-error-codes.ts:24 |
| `KB_VECTOR_DRAIN_SCOPE_INVALID` / `KB_VECTOR_DRAIN_BUDGET_INVALID` | an unknown scope or an invalid budget | drain-scope.mjs:32,36 |
| `KB_BACKLOG_FIX_NOT_DEPLOYED` | the estimator fix is not deployed ⇒ the overflow knob is refused | backlog-cli-guards.ts:29 |
| `KB_BACKLOG_PROJECT_REQUIRED` | the project scope is mandatory for a mutation | backlog-cli-guards.ts:31 |
| `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` | the dedupe pass was rolled back (collision group or a real 23505) | backlog-cli-guards.ts:38 |
| `KB_BACKLOG_PROBE_WRITE_LEAK` | the probe's own evidence was inconsistent ⇒ the report is refused | backlog-cli-guards.ts:45 |
| `KB_BACKLOG_REFUSED` | generic refusal | backlog-cli-guards.ts:46 |

### 9.2 HTTP error codes

| Status | Body | When |
|--------|------|------|
| 200 | `{ "data": …, "error": null }` | success |
| 401 | `{ "data": null, "error": { "code": "AUTH_REQUIRED" | "TOKEN_INVALID", "message": string } }` | missing / invalid / expired token (jwt-auth.ts:108-144) |
| 500 | `{ "data": null, "error": { "code": "INTERNAL_ERROR", "message": string } }` | an unexpected error — **the message is currently the raw `err.message` (B-16)** (kb-vector-routes.ts:32-35,41-44) |

### 9.3 Task error classes and verdicts

| Error class | Verdict | Reason |
|-------------|---------|--------|
| context_overflow | requeue_after_fix | the prompt exceeded the model context window (the estimator under-counted) |
| invalid_utf8 | dead_letter | the payload contains a NUL byte / invalid UTF-8 |
| symbol_not_found / entry_not_found | dead_letter | the referenced row no longer exists |
| invalid_payload / invalid_json | dead_letter | the payload does not match the schema |
| duplicate_live | dead_letter | another live row already covers the same key; the duplicate is retained for inspection |
| auth / budget | dead_letter | an operator problem, not a data problem |
| rate_limit / provider_5xx / network / timeout / unknown | retry_with_backoff | transient; the row returns to the queue behind the backoff gate |

(backend/src/modules/memory/task-queue/dead-letter.ts:41-95)

### 9.4 Structured logging

| Event | Level | Fields |
|-------|-------|--------|
| CLI refusal | error | `code`, `reason`, `mode`, `targetDb`, `command` |
| CLI run header | info | `mode`, `targetDb`, `scope`, `limit`, `allowWrite`, `backupVerified` |
| Migration row skip | warn | `entryId`, `reason`, `model`, `dimensions` |
| Model-space mismatch | error | `expectedModel`, `actualModel`, `expectedDimensions`, `actualDimensions` |
| ANN degradation | warn | `mode`, `reason`, `breaker`; the counter increments in the health payload |
| Task classification | info | `taskId`, `errorClass`, `action`, `retryCount`, `nextAttemptAt` |
| Dead-letter | warn | `taskId`, `errorClass`, `reason`, `deadLetteredAt` |
| Route failure | error | `err`, `route` (the current message body is raw — B-16) |

The format is the repository's pino JSON logger (`logger.error({ err }, '[KbVector] stats failed')` — kb-vector-routes.ts:33). Every artefact carries `measuredAt` so a log line and an artefact can be correlated.

### 9.5 Redaction requirement (B-16)

Before an error is persisted into `pending_tasks.error` or returned in an HTTP body it must be **redacted and truncated** (secrets, tokens, connection strings removed; length bounded). This is an open finding: the current implementation persists and returns the raw text. The next wave that touches either path must fix it at the source (the persistence layer and the route error mapper), not by hiding it in the UI.

## 10. Testing Considerations

<!-- TA enrichment -->

### 10.1 Existing automated suites (this FSD creates no new evidence)

| Gate / area | Suites | Result | Artefact |
|-------------|--------|--------|----------|
| G-1 — vector store, drain, ANN, guards | 28 suites | 254/254 passed | documents/SA4E-467/evidence/kb-vector-suite-467.report.json (measuredAt 2026-12-17T18:52:09.008Z) |
| G-2 — drift / verify / C-1 population contract | 36 files | 314 tests passed | evidence/kb-vector-drift.json + the verify artefacts |
| Real-engine UAT | sa4e-467-kb-vector-uat.it.test.ts | passed against PG 16.13 + pgvector 0.8.2 | QA TEST-REPORT (APPROVED, commit 747c3222) |
| SQLite parity / degradation | sa4e-467-kb-vector.it.test.ts + backend/tests/e2e/kb-vector-store.e2e.test.ts | passed | §3.2 (BR-13, BR-14) |
| Backlog classification / backoff / dedupe | the SA4E-468 classifier, claim-gate and R7 probe suites | passed | TDD 468 §19; the UAT class counts |
| Worker-findings opt-in | the 17 protecting tests (E-6…E-9, IM-3), DEV commit 09b1c7a7 | 17/17 passed | §3.4 |

### 10.2 Integration scenarios the next wave must add (mapped to the open conditions)

| # | Scenario | Expected result | Addresses |
|---|----------|-----------------|-----------|
| T-01 | Start the application twice against a fresh schema | No migration is applied by the boot path; the ledger stays empty; the deploy gate stays the only writer | C2 / SEC-467-01 |
| T-02 | Embed a payload that contains an e-mail address and a credential | The detectors strip/redact the payload **before** the embedder is called; the stored vector has no secret text | B-19 |
| T-03 | Query the vector store for project A while a project B row exists | No project B row is returned — the predicate is enforced in the read path | B-20 (C4) |
| T-04 | Call the backlog-metrics route (once unblocked) without a token, with an expired token and with a foreign X-Project-Id | 401 / 401 / 403; no data leaves the scope | B-21 (C5) |
| T-05 | Perform a drain, a re-queue and a hash pass | Every write records a non-null actor; `search_log` / the audit trail is populated | B-22 |
| T-06 | Force a route error and a task failure | The HTTP body and the persisted error are redacted and truncated — no secret, bounded length | B-16 |
| T-07 | Run the migrate with `KB_VECTOR_LIMIT=0` and with a non-integer value | The run is refused (or bounded) — never unbounded | B-15 |
| T-08 | Request the worker findings with a missing / malformed / foreign session prefix | The request is rejected; no cross-session row is returned | BR-27–BR-29 |
| T-09 | Re-run the migrate, the drain and the hash pass | The second run changes 0 rows; the row-count invariant holds | BR-09, BR-25, BR-35 |

### 10.3 Performance test targets

| Test | Target | Basis |
|------|--------|-------|
| ANN benchmark re-run on the Wave 1 corpus | ratio ≥ 5 (net + server), recall@10 ≥ 0.95, corpus ≥ 10,000 | §3.2.3 |
| `GET /kb/vector/stats` / `/health` | p95 ≤ 500 ms / ≤ 300 ms, 0 re-embedding per call | §8 |
| `kb:backlog:metrics` | ≤ 30 s on the 110,590-row queue | §8 |
| A bounded drain | completes within the declared `limit` and stays resumable | backlog-drain.ts:113-124 |

### 10.4 Security test cases

- Authorisation: 401 without a token, 401 with an expired/invalid token, a foreign `X-Project-Id` must not widen the scope (jwt-auth.ts:108-144; engine-project-binding.ts:2-20).
- CLI refusal matrix: every code in §9.1 must be reachable and must leave the database untouched.
- Prod refusal: `sa4e_db` without `…ALLOW_PROD=1` is refused by both CLIs.
- No provider traffic from the control plane: an APPLY drain must record **0 LLM calls** (the runner never dispatches).
- Data retention: a terminal task is still present after a drain (row count invariant).

### 10.5 Evidence freshness (UG-1 / B-5)

UG §5 embeds an API response captured at 2026-12-16T15:12:10.820Z from a build **before C-1** (totalRows 2591, withEmbedding 2010, staleNeedsReindex 581) ⇒ the evidence is **stale** and the UG must be re-captured from the current build before it is re-signed. B-5 has the same root: the HTTP instance used for the evidence was an older build — the instance must be re-verified for feature freshness (the new route / the new field present) before any evidence derived from it is accepted.

---

## 11. Appendix

<!-- TA enrichment -->

### 11.1 Traceability matrix — Wave 0' (24 signed AC + 3 unsigned)

| AC | FSD section | Component / module | Test suite (existing) | Evidence file |
|----|-------------|-------------------|------------------------|---------------|
| AC-A.1 | §3.1, §4.2, §6.1 | vector/vector-migration.ts, vector/provenance.ts | vector-migrate.it.test.ts, provenance.test.ts | evidence/kb-vector-migrate-apply.report.json |
| AC-A.1b | §3.1, §4.2 | vector/vector-store.ts, server/routes/kb-vector-stats.ts | vector-store.test.ts, vector-search.test.ts | evidence/kb-vector-verify.report.json (OFF-5) |
| AC-A.1c | §3.1, §3.7 (I-01…I-03) | scripts/.../verify-drift-measure.mjs, kb-vector-drift-artefact.ts | verify-drift-population-contract.test.ts, verify-v6prime.test.ts | evidence/kb-vector-drift.json |
| AC-A.2 | §3.1, §5.3 | vector/vector-drain.ts, scripts/kb-vector-store/drain-vectors.mjs | vector-drain.test.ts, drain-scope.test.ts | the drain PLAN artefact (candidates=244) |
| AC-A.3 | §3.2, §4.2 | vector/vector-store.ts, migrations/008-kb-vector-ann-ddl.ts | ann-plan-evidence.test.ts, kb-ann-search.it.test.ts | evidence/kb-vector-real-shape-explain.report.json |
| AC-A.4 | §3.2, §8 | vector/benchmark-protocol.ts, scripts/.../benchmark-ann.mjs | benchmark-protocol.test.ts, benchmark-plan.test.ts | evidence/kb-vector-benchmark-apply.report.json (OFF-1) |
| AC-A.5 | §3.2 | vector/benchmark-recall.ts | benchmark-recall.test.ts | the benchmark artefact (recall.sweep) |
| AC-A.6 | §3.2, §6.5 | vector/vector-search.ts | sa4e-467-kb-vector.it.test.ts, kb-vector-store.e2e.test.ts | the SQLite fallback suite + kb-vector-stats.ts |
| AC-A.7 | §3.1, §3.7 (I-25) | vector/model-space-guard.ts, vector/vector-search.ts | kb-vector-model-space-paths.it.test.ts, kb-vector-write-guards.it.test.ts | the verify checks V-1d / V-2 / V-9 |
| AC-A.8 | §3.1, §6.1 | vector/vector-migration.ts | vector-migrate.it.test.ts | evidence/kb-vector-migrate-reapply-after-rollback.log |
| AC-A.9 | §3.2, §4.2 | vector/vector-search.ts, schema/tables.ts | sa4e-467-kb-vector.it.test.ts (real SQLite + Hono) | the real-SQLite integration suite |
| AC-A.10 | §2.4, §10.1 | the whole vector module | G-1 (28 suites) + G-2 (36 files) + the UAT suite | evidence/kb-vector-suite-467.report.json |
| AC-B.1 | §3.3, §9.3 | task-queue/dead-letter.ts, migrations/009 | the classifier suite + the on-read histogram | the UAT class counts |
| AC-B.2 | §3.3, §11.2 | task-queue/backlog-cli-contract.ts (the overflow knob) | the knob proof (PLAN, read-only) | documents/KB-RAG-PIPELINE/RUN-LOG.md:2863 (0 LLM) |
| AC-B.3 | §3.3, §7.5 | task-queue/dead-letter.ts | the QA code scan of backend/scripts/kb-backlog/** | 0 DELETE FROM + the 70 retained rows |
| AC-B.4 | §3.5, §4.3 | migrations/009-pending-task-backlog-ddl.ts | the R7 index suite | the read-only UAT probe (information_schema) |
| AC-B.5 | §3.3, §9.3 | task-queue/backoff.ts, PendingTaskRepositoryRequeueRows.ts | the claim-gate code + the UAT index | next_attempt_at + idx_pending_tasks_next_attempt |
| AC-B.6 | §3.3, §7.5 | task-queue/dead-letter.ts | markDeadLettered suite | the 70 retained rows (49 / 20 / 1) |
| AC-B.7 | §3.3, §6.2 | task-queue/backlog-drain.ts | the drain runner suite | the UAT drain run (0 mutation, 0 LLM) |
| AC-B.8 | §3.3, §4.3 | task-queue/backlog-drain.ts (BACKLOG_TASK_TYPES) | the ownership filter suite | the VECTOR_EMBEDDING queue (3,416 COMPLETED / 0 PENDING) |
| AC-B.9 | §11.2 (not signed) | — | — | a proposal for the SM (TDD §8.5, Q-1) |
| AC-B.10 | §3.4, §6.4 | memory/search-filters.ts, dispatchers/search.ts | the 17 protecting tests (E-6…E-9, IM-3) | DEV 09b1c7a7 |
| AC-B.11 | §3.4, §7.2 | memory/search-filters.ts, IsolationLayer.ts | the IM-3 leak test | the escaped ANDed LIKE |
| AC-B.12 | §3.6, §5.2.3, §5.3 | task-queue/backlog-metrics.ts | the metrics CLI suite | the shipped CLI; the HTTP half DEFERRED |
| AC-B.13 | §3.5, §6.3 | task-queue/backlog-hash-*.ts | the R7 batch + the probe suites | the index + 0 duplicates + the 23505 transcript |
| AC-A.1.8 / AC1.8 (not signed) | §4.4, §11.3 | Wave 1 (SA4E-460) | — | out of Wave 0' |

### 11.2 Known design risks and limitations (stated as-is)

| # | Risk / limitation | Consequence | Carry-over |
|---|--------------------|-------------|-------------|
| R-01 | **AC-B.9 is not signed** (`Designed`) | There is no numeric backlog exit criterion; the UAT snapshot (PENDING 9,134) is far above the proposal | SM decides the threshold before the next wave |
| R-02 | **The HTTP half of AC-B.12 is DEFERRED** | The backlog is measurable only through the CLI | §5.2.3 — needs B-21 + C5 |
| R-03 | **AC-B.2 is signed at mechanism level only** | 0 LLM calls were made; the 14,886 `context_overflow` rows were **not** re-queued | the worker UAT is the first carry-over of the next wave |
| R-04 | **O-1** — prod was written by the boot path (20 columns + 3 indexes + 69,400 hashed rows) | The deploy gate and the migration ledger were bypassed (no data loss — additive + idempotent) | §7.4 — no schema rollback; fix the boot path (C2) |
| R-05 | **B-15** — the shared `KB_VECTOR_LIMIT` defaults to unbounded in migrate | An undeclared migrate run has no budget | §7.3 — always declare an explicit budget |
| R-06 | **B-5 / UG-1** — the evidence was captured from an older build | The UG §5 evidence is stale and must be recaptured | §10.5 |
| R-07 | **B-17 / B-18** — missing clickjacking headers + a HIGH dependency audit | The web surface keeps the hardening debt | §7.3 — backlog tickets |
| R-08 | **B-12 / B-14** — the code indexer stalls with 7,850 PENDING rows and no watchdog | The code-index corpus is not refreshed | §7.3 — pre-existing, non-blocking |
| R-09 | **AC-A.1.8 / AC1.8 (web ingest)** | Not delivered by Wave 0' | §4.4 — Wave 1 (SA4E-460) |
| R-10 | The embedding provider is gated by the LLM probe (`LLMInitializer`) | Embeddings become available only after the LLM probe succeeds; the gate is removed in Wave 1 AC1.5 | backend/src/modules/memory/llm/LLMInitializer.ts:27-116 |

### 11.3 Wave 1 handoff boundaries (SA4E-460 + SA4E-463)

Wave 1 inherits this FSD as its technical baseline and **must not** violate the following boundaries: it must not rewrite the primitives of §2.2 (`EmbeddingService`, `KbVectorStore` / `VectorSearchService`, `fuseRankedList` RRF_K=60, `RRFMerger`, `BudgetAllocator`, `TokenBudgetManager`, `KnowledgeService`, `LLMService`, the masking detectors, `IsolationLayer`, the real-path containment, edge-on-ingest); it must not create a second vector table beyond `knowledge_chunk_vector` (§4.4); it must not change the embedding model (384-dim `paraphrase-multilingual-MiniLM-L12-v2`) without a full reindex and a new acceptance proof; and it must keep `IsolationLayer` on **every** read path. The open conditions C2 (boot path), B-19 (masking), B-22 (audit actor) and B-16 (error redaction) are Wave 1 deliverables; B-20 (project predicate) and B-21 (route guard) gate Wave 2.

### 11.4 Open issues

| # | Issue | Owner | Target milestone |
|---|-------|-------|------------------|
| OI-01 | C2 — remove the migration from the boot path and route it through the deploy gate + ledger | DEV + DevOps | Wave 1 DEV batch, before the Phase 5 gate |
| OI-02 | B-19 — wire the masking detectors into the embed payload | DEV | Wave 1 (AC1.7) |
| OI-03 | B-22 — record the actor on every write; populate the search audit | DEV | Wave 1 (AC4.8) |
| OI-04 | B-16 — redact/truncate the persisted and returned errors | DEV | Wave 1 |
| OI-05 | B-15 — separate or bound the migrate budget; refuse an unbounded migrate | DEV + DevOps | Wave 1 |
| OI-06 | B-21 + C5 — guard the `/api/v1/enrich` prefix, narrow the exemption, then implement the deferred metrics route | DEV + SA | before the HTTP half of AC-B.12 is scheduled |
| OI-07 | B-20 — add the project/scope predicate to the vector read path | DEV + SA | Wave 2 (AC4.6, condition C4) |
| OI-08 | AC-B.9 — decide the backlog exit threshold | SM | before the next wave starts |
| OI-09 | AC-B.2 outcome — run the worker UAT with the overflow knob ON after the estimator fix is deployed | DEV + QA | the first carry-over of the next wave |
| OI-10 | UG-1 / B-5 — recapture the UG §5 evidence from the current build | DEV + BA | before the UG is re-signed |
| OI-11 | B-12 / B-14 / B-17 / B-18 — the indexer watchdog, the clickjacking headers, the dependency audit | DEV | the backlog (non-blocking for Wave 1) |

The targets are milestone-based; the SM fixes the calendar dates in the wave plan.

### 11.5 Sample payloads

```json
// Current producer shape (C-1) — backend/scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs:46-52
{ "population": 2010, "populationRows": 2010, "populationFilter": "provenance_source = 'legacy_bytea_converted'", "populationSource": "legacy_bytea_converted", "measured": true, "driftedRate": 0.4174 }
```

```json
// Legacy producer shape — still readable through the normaliser (I-02, I-03)
{ "population": { "filter": "provenance_source = 'legacy_bytea_converted'", "count": 2010 }, "measured": true, "driftedRate": 0.4174 }
```

```json
// GET /api/v1/kb/vector/stats — 200 (the envelope; the counters are produced by buildStats)
{ "data": { "legacyTextDrift": { "population": 2010, "populationFilter": "provenance_source = 'legacy_bytea_converted'", "populationSource": "legacy_bytea_converted" } }, "error": null }
```



## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: Không có cờ riêng; đường ANN cấp entry chạy khi kbRag.hybridSearchEnabled bật.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.


