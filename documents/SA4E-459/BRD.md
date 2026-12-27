# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-459: KB RAG Pipeline (Data Preparation → Retrieval → Generation + Anti-Hack Hardening)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-459 (Epic) |
| Title | KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Draft — epic-level requirements set; the Wave 0' requirements set lives in `documents/SA4E-467/BRD.md` |
| Scope unit | One epic, delivered as **wave-based document sets** (D44, User decision 2026-12-18) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create document |
| Peer Reviewer | SM / Release Owner – Scrum Master | Review document, decide the wave gates |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | BA Agent | Initiate document — retro-fit from Jira `SA4E-459` + the 12 linked stories, `documents/KB-RAG-PIPELINE/STATUS.json`, `IMPLEMENTATION_PLAN.md`, TDD 467 v3.3 / TDD 468 v1.4, `documents/SA4E-467/TEST-REPORT.md`, `SECURITY-REVIEW.md`, `documents/SA4E-459/DPG.md` + `RLN.md`, `BACKLOG-MINOR.md` |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

**Business context.** `SA4E-459` is the epic that turns the SDLC-Agents-4-Enterprise knowledge base (KB) from a lexical-only, vector-less store into a production-grade RAG platform: per-chunk data preparation, hybrid retrieval, answer generation with real citations, anti-hack hardening, reranking, corrective retrieval, a live doc-graph, a self-RAG gate, multimodal ingest and a measurable self-learning loop. The epic is executed by the `KB-RAG-PIPELINE` workstream (`documents/KB-RAG-PIPELINE/STATUS.json`: status `READY_FOR_EXECUTION`, coordinator SM, created 2026-12-15). The epic originally carried the key `SA4E-454`; that key was burned and the content was migrated unchanged to `SA4E-459`.

**Problem statement (measured baseline — PostgreSQL `sa4e_db`, 2026-12-15, revalidated 2026-12-16, `STATUS.json.dbBaseline`):**

- `knowledge_entries` = 34,564 rows (34,600 at the latest probe) but only **2,591 (7.5 %)** carry a vector; `knowledge_vectors` = **0 rows**; the legacy vector column is `bytea`, not a pgvector type ⇒ **no HNSW / ivfflat index can exist** and the vector carries no model/dimension provenance.
- The KB search path is lexical only (`tsvector_content` + `ts_rank`); the tool schema advertises `BM25 + vector + graph` although no vector leg exists for the KB.
- **28,562 WORKER_FINDING rows (82.7 %)** are hidden from the default search; `pending_tasks` = 9,405 (`TAG_ENRICHMENT` 5,158 · `CODE_ENRICHMENT` 4,003 · `VECTOR_EMBEDDING` 244) and **15,372 failed tasks** are never read.
- `knowledge_graph_edges` = **0** although four edge strategies exist in code (doc-graph = dead feature); multi-hop is hard-coded to 1 hop.
- `citations`, `quality_scores`, `kb_promotion_queue` = **0 rows each** — the self-learning loop exists in code but never runs.

**Objectives (quantified).**

| # | Objective | Quantified target | Source of truth |
|---|-----------|-------------------|------------------|
| O1 | One searchable vector space | 2,591 legacy vectors migrated with full provenance, re-embedded into the ONNX space and served through a real pgvector HNSW index (`idx_kv_embedding_hnsw`, `m=16`, `ef_construction=64`) | **Measured (Wave 0')**: corpus 14,835 rows · `ratio_net = 9,98` (CI lower 8,57) · `ratio_server = 19,14` · `recall@10 = 0,988 @ ef=80` · gates G-1…G-4 = true · `staleRows = 0` |
| O2 | Observable, non-destructive backlog | Every failed task classified into a retryable / terminal verdict, **no row deleted**, dedupe enforced by the schema, dead-lettering keeps the row | **Measured (Wave 0') — mechanism level**: 15,372 FAILED rows classified · 70 dead-lettered rows retained (49 `duplicate_live` / 20 `symbol_not_found` / 1 `invalid_utf8`) · 8,666 hashed live rows · **0 duplicate live groups** · **0 LLM calls** while the `context_overflow` knob is OFF |
| O3 | Per-chunk grounding (Wave 1) | 100 % of documents longer than 4,000 characters produce more than one chunk; 100 % of chunks carry the full metadata set required by the Phase-3 citation contract | **Target — not yet measured** (Wave 1) |
| O4 | Hybrid retrieval + generated answers with real citations (Waves 2 + 4) | `mem_search` answers paraphrase queries through RRF fusion; 100 % of answers carry citations that map back to a real file / page / chunk; 0 fabricated citations | **Target — not yet measured** (Waves 2 + 4) |
| O5 | Hardening before scale (Wave 1') | Prompt injection, poisoning, secret masking, tenant isolation and the audit trail are implemented **before** the Phase 5/6 gates — `SA4E-463` is a hard gate | **Target — not yet measured** (Wave 1') |
| O6 | Measurable self-learning loop (Wave 5) | `citations`, `quality_scores`, `kb_promotion_queue` hold real rows; the loop can be proven with a before/after test | **Target — not yet measured** (Wave 5) |

**In scope.** The 12 stories of the epic: 4 core phases (`SA4E-460`, `SA4E-461`, `SA4E-462`, `SA4E-463`) and 8 extension stories (`SA4E-467`, `SA4E-468`, `SA4E-469`, `SA4E-470`, `SA4E-471`, `SA4E-472`, `SA4E-473`, `SA4E-474`). The RAG types they cover: semantic (dense), hybrid, graph, corrective, self-RAG, multimodal and the self-learning loop. This document owns the epic-level wave map, the cross-story dependencies, the risk register, the quantification rules and the epic traceability matrix.

### 1.2 Out of Scope

- **Agentic RAG** — no new ticket; the 19 MCP tools, loop-guard, AntiLoopGuards, CircuitBreaker and token budget stay unchanged (`IMPLEMENTATION_PLAN.md` §3.5.2 row 6).
- **Image embeddings** for multimodal ingest — `SA4E-473` extracts *text* (OCR / VLM description) and embeds the description only.
- **Any write to production `sa4e_db` vector/KB data** — ZERO-WRITE until the User approves the final deploy (§8.3).
- **Release engineering** — no version bump, no tag, no merge, no push, no VSIX publish; the release stays `1.56.0`.
- **Twelve separate document sets** — D44 (User, 2026-12-18): **1 document set = 1 WAVE**, not one set per story (§8.5).
- **Documents owned by other roles** (FSD, TDD, STP, STC, TEST-REPORT, DPG, RLN, SECURITY-\*) — this BRD does not replace them; it states the business requirements they must satisfy.

### 1.3 Preliminary Requirement

- PostgreSQL **16.13 + pgvector 0.8.2** on the UAT instance (identical to prod) — precondition of the AC-A.9 parity gate.
- A **validated backup**, a maintenance window and an operational notice before the prod DDL / backfill / REINDEX run (`documents/SA4E-459/DPG.md` W1–W7).
- The SM gates the **PLAN → APPLY** pair of every mutating CLI; PLAN is always read-only and APPLY only touches the approved scope.
- The code-index must be refreshed before the design and implementation phases of each wave.
- Each wave must deliver a complete, self-consistent artefact set (§8.5) before the next wave starts.

---

## 2. Business Requirements

### 2.1 High Level Process Map

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

> **Note:** the two diagrams above describe **Wave 0'** — the only wave with measured evidence today. The diagram sources are **committed** in `0c8dc320` — `documents/SA4E-459/diagrams/` (`business-flow.drawio/.png`, `use-case.drawio/.png`) — and the PNGs are embedded in the exported DOCX (see §8.6).

**Epic flow (one line per wave).**

**Step 1 — Wave 0' (`SA4E-467` + `SA4E-468`, D44 dossier complete, Done 2026-12-18):** migrate the 2,591 legacy vectors with full provenance → re-embed the 581 hash-space rows into the ONNX space → build and actually read the HNSW ANN index → measure the text drift and publish it as a reporting-only metric. In parallel: classify the 15,372 failed enrichment tasks, dedupe them on the canonical hash, dead-letter the terminal ones, keep the backlog observable.

**Step 2 — Wave 1 (`SA4E-460`) and Wave 1' (`SA4E-463`, in parallel):** split documents into chunks carrying the full metadata set, embed every chunk in the same model space — and, in parallel, lock the ingest and search path with anti-hack hardening.

**Step 3 — Wave 2 (`SA4E-461`):** embed the query, fuse BM25 + vector + graph with RRF, and package the context inside the token budget with a source label on every segment.

**Step 4 — Wave 3 (`SA4E-469` + `SA4E-470` + `SA4E-471`, parallel):** rerank the RRF output with a cross-encoder, grade the retrieved context and rewrite / fall back when it is weak, and bring the KB doc-graph back to life with multi-hop.

**Step 5 — Wave 4 (`SA4E-462`):** generate the answer with a 3-part prompt, an enough-context loop and citations that map back to file / page / chunk; refuse to answer when the context is insufficient.

**Step 6 — Wave 5 (`SA4E-472` + `SA4E-473` + `SA4E-474`):** add the retrieval gate before the tool loop, the multimodal ingest path and the self-learning loop.

**Step 7 — Wave 6:** re-run the complete gate set, consolidate the evidence, update the architecture documents and package the release for the SM review.

### 2.2 List of User Stories / Use Cases

| # | Story / Use Case / Epic | Priority | Source Ticket | Wave |
|---|-------------------------|----------|---------------|------|
| 1 | As a KB consumer, I want the whole corpus in one searchable vector space so that semantic search returns KB content instead of nothing | MUST HAVE | SA4E-467 | 0' |
| 2 | As a platform operator, I want the failed enrichment backlog classified, deduped and observable so that no work is silently lost | MUST HAVE | SA4E-468 | 0' |
| 3 | As a KB consumer, I want long documents split into grounded chunks so that an answer can cite the exact passage | MUST HAVE | SA4E-460 | 1 |
| 4 | As a security reviewer, I want ingestion and search hardened against injection, poisoning and secret leakage so that the KB cannot be turned against the agent | MUST HAVE | SA4E-463 | 1' |
| 5 | As a KB consumer, I want hybrid retrieval (BM25 + vector + graph) so that a paraphrase question still finds the right document | MUST HAVE | SA4E-461 | 2 |
| 6 | As a KB consumer, I want the answer to carry real citations and to refuse to guess when the context is insufficient | MUST HAVE | SA4E-462 | 4 |
| 7 | As a KB consumer, I want the top results reranked by a cross-encoder so that the best passage is first | SHOULD HAVE | SA4E-469 | 3 |
| 8 | As a KB consumer, I want a weak retrieval to be detected and corrected (rewrite / fallback chain) instead of returning nothing | SHOULD HAVE | SA4E-470 | 3 |
| 9 | As a KB consumer, I want related documents discoverable through the KB doc-graph so that a decision can be traced to its evidence | SHOULD HAVE | SA4E-471 | 3 |
| 10 | As an agent, I want a retrieval gate before the tool loop so that I do not call search when it is not needed | COULD HAVE | SA4E-472 | 5 |
| 11 | As a KB consumer, I want diagrams, images and scanned PDFs indexed through OCR / VLM descriptions so that binary artefacts become searchable | COULD HAVE | SA4E-473 | 5 |
| 12 | As a KB curator, I want citations, quality scores and a promotion queue so that the KB improves from real usage | COULD HAVE | SA4E-474 | 5 |

**Wave map and current status.**

| Wave | Stories | Gate to enter the next wave | Current status |
|------|---------|---------------------------|----------------|
| 0' | `SA4E-467` + `SA4E-468` | QA verdict APPROVED + security CONDITIONAL PASS + 24 in-scope AC signed | **DONE** 2026-12-18 — D44 dossier complete (14 DOCX attached to `SA4E-467` + `SA4E-468`, Jira transition 41); QA verdict APPROVED (`747c3222`); security CONDITIONAL PASS (`c15ef45f`; **C2 = entry condition of Wave 1**); DPG/RLN `78ad4aaf` declares O-1 |
| 1 | `SA4E-460` (Phase 1) | Chunk + metadata + per-chunk embedding AC1.1–AC1.10 signed; parity SQLite + PostgreSQL green | NOT STARTED |
| 1' | `SA4E-463` (Phase 4) — parallel with Wave 1 | Anti-hack AC4.1–AC4.11 signed + threat model; **hard gate for Phase 5/6** | NOT STARTED |
| 2 | `SA4E-461` (Phase 2) | Hybrid retrieval AC2.1–AC2.11 signed; recall measured on the Vietnamese paraphrase set | NOT STARTED |
| 3 | `SA4E-469` + `SA4E-470` + `SA4E-471` — parallel | Reranker / CRAG / doc-graph AC signed; rerank does not degrade the code path | NOT STARTED |
| 4 | `SA4E-462` (Phase 3) | Generation AC3.1–AC3.9 signed; citations are real rows, 0 fabricated | NOT STARTED |
| 5 | `SA4E-472` + `SA4E-473` + `SA4E-474` — parallel | Self-RAG gate / multimodal ingest / self-learning AC signed | NOT STARTED |
| 6 | Epic consolidation | Full gate re-run + consolidated evidence + architecture update + Go-Live package | NOT STARTED |

**D44 (User, 2026-12-18):** the dossier unit = **1 WAVE** ⇒ Wave 1 (`SA4E-460`) and Wave 1' (`SA4E-463`, run in parallel) **share ONE dossier set**; likewise Wave 0' = 1 set covering `467` + `468`.

---

### 2.3 Details of User Stories

---

#### Business Flow

**Step 1:** The SM selects the wave; the wave inherits the previous wave's signed artefacts and the open items of `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md`.

**Step 2:** The BA writes the wave BRD (business requirements + AC matrix); the TA enriches the FSD; the SA produces the TDD with the data model and the integration specs.

**Step 3:** DEV implements the slice with the PLAN → APPLY discipline on UAT (`sa4e_db_uat`); QA re-executes the gates independently and writes the TEST-REPORT; Security runs the review; DevOps updates the DPG / RLN.

**Step 4:** The SM verifies the quality gates, updates `STATUS.json` / `RUN-LOG.md` and decides the next wave or the deploy approval.

> **Note:** production `sa4e_db` stays ZERO-WRITE for vector/KB data until the User explicitly approves the final deploy; the release version stays `1.56.0`.

---

#### STORY 1: KB Vector Store v2 — one searchable vector space (`SA4E-467`, Wave 0')

> As a KB consumer, I want the whole corpus in one searchable vector space so that semantic search returns KB content instead of nothing.

- **Requirements:** migrate the 2,591 legacy vectors with full provenance; re-embed the 581 hash-space rows into the ONNX space; build and actually read the pgvector HNSW index; drain the 244 `VECTOR_EMBEDDING` tasks; measure p95 and recall@10 against the exact scan; degrade gracefully with a warning; report the text drift as a **reporting-only** metric.
- **Data fields (target):** `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `provenance_source` on the vector row — the final schema is fixed in the story's own TDD.
- **Acceptance criteria:** AC-A.1, AC-A.1b, AC-A.1c, AC-A.2–A.10 (**12 AC**) — **all 12 signed** (TEST-REPORT, 2026-12-18).
- **UI:** none — CLI plus the read-only `/api/v1/kb/vector/health` and `/api/v1/kb/vector/stats` endpoints.
- **Validation:** the query filters `model = ? AND dimensions = 384 AND needs_reindex = false`; a dimension/model mismatch is skipped and logged, never written; the migration is idempotent.
- **Errors:** no ANN path ⇒ `degraded: true` + a `fallback: exact_scan` warn + a visible `/health` report; a mismatch row is counted in `skipped` and excluded from the searchable set.

---

#### STORY 2: Enrichment backlog drain + corpus visibility audit (`SA4E-468`, Wave 0')

> As a platform operator, I want the failed enrichment backlog classified, deduped and observable so that no work is silently lost.

- **Requirements:** classify every failed task into a retryable/terminal verdict with a per-class action; fix the root cause of the context overflow **without deleting a row**; dedupe on `(entry_id, task_type, content_hash)` through a partial unique index; dead-letter the terminal rows while keeping them; drain only `TAG_ENRICHMENT` + `CODE_ENRICHMENT` (the `VECTOR_EMBEDDING` queue stays with `SA4E-467`); make the corpus visible through an explicit opt-in `include_worker_findings` flag that never relaxes the session isolation.
- **Data fields (target):** `error_class`, `content_hash`, `dead_lettered_at`, `next_attempt_at` on `pending_tasks` — final schema in the story's own TDD.
- **Acceptance criteria:** AC-B.1–B.8, B.10, B.11, B.12 (**CLI half only**), B.13 (**12 of 13**) — signed **at the mechanism level only**: the `context_overflow` knob is OFF ⇒ 0 LLM calls and the 14,886 overflow rows are **not yet re-queued**; AC-B.9 is not signed (`Designed`), the HTTP half of AC-B.12 is DEFERRED.
- **UI:** none — npm CLI aliases (`kb:backlog:metrics`, `kb:backlog:drain:plan|:apply`, `kb:backlog:requeue:plan|:apply`, `kb:backlog:hash:plan|:apply`).
- **Validation:** a row is re-queued only when it is retryable, not dead-lettered and `next_attempt_at` has passed; the unique index excludes `content_hash = ''`; the drain runner never claims or dispatches an LLM task.
- **Errors:** a terminal failure sets `status = FAILED` + `dead_lettered_at` and keeps the row; `retryAllFailed` on a dead-lettered row does nothing, `resetForRetry` clears the marker.

---

#### STORY 3: Document chunking + metadata + per-chunk embedding (`SA4E-460`, Wave 1)

> As a KB consumer, I want long documents split into grounded chunks so that an answer can cite the exact passage.

- **Requirements:** split documents by heading/section; store per-chunk metadata (source path, page, heading path, chunk index, token count, content hash, ingested at, type, tier, scope, project id); embed every chunk with the configured model; keep one vector per chunk; stop truncating at 4,000 characters; use the existing `Chunker`/`BodyExtractor` or remove them with a test.
- **Data fields (target):** the chunk row (the 11 metadata fields) + the chunk vector (embedding, model, dimensions) — final schema in the story's own TDD.
- **Acceptance criteria:** AC1.1–AC1.10 (**10 AC**); **AC1.8 (web ingest)** is a **conditional** AC — it is not part of Wave 0' and stays in the backlog.
- **UI:** none — ingest is file/CLI driven.
- **Validation:** one embedding per chunk; a model/dimension mismatch is fail-closed with a log; re-ingest creates no duplicate chunk and cleans the foreign keys in the right order; PII/credentials are masked before embedding.
- **Errors:** with the LLM server down the KB must still produce vectors; an unsupported or unparseable file yields a clear error instead of an empty entry.

---

#### STORY 4: Anti-hack hardening — the gate before scale (`SA4E-463`, Wave 1')

> As a security reviewer, I want ingestion and search hardened against injection, poisoning and secret leakage so that the KB cannot be turned against the agent.

- **Requirements:** an ingested document cannot steer the agent (`ignore previous instructions` is neutralised); outputs containing system instructions or out-of-scope data are blocked and logged; PII/credentials are masked before embedding and never appear in a vector, search log or cache; entries that fail the checks are quarantined, blocked and audited; tenant isolation holds on the vector path; rate limit, query-length cap and context budget are enforced.
- **Data fields (target):** the audit trail for INGEST / SEARCH / ANSWER / CITATION with `entry_id` + project + actor + timestamp; per-chunk `content_hash` + source + ingested_at + actor.
- **Acceptance criteria:** AC4.1–AC4.11 (**11 AC**), including a threat model, exploit tests and an explicit Phase-5/6 gate confirmation — **`SA4E-463` is a hard gate**.
- **UI:** none — backend enforcement plus audit records.
- **Validation:** changing the embedding backend forces a reindex; a vector with the wrong dimension is skipped and logged, never queried.
- **Errors:** a poisoned entry is quarantined (never indexed) and the attempt is audited; a blocked output is logged with the reason.

---

#### STORY 5: Hybrid retrieval — embed the query, fuse with RRF (`SA4E-461`, Wave 2)

> As a KB consumer, I want hybrid retrieval (BM25 + vector + graph) so that a paraphrase question still finds the right document.

- **Requirements:** embed the query with the model used at index time; fuse the BM25, vector and graph legs with RRF; keep the scope/project filters fail-closed; apply the filters **before** paging; package the context inside the token budget with a source label on every segment; keep the tool description in sync with the code.
- **Data fields (target):** no new table — the result set (segment text, source label, score, rank) and the query embedding.
- **Acceptance criteria:** AC2.1–AC2.11 (**11 AC**), including the recall measured on a Vietnamese paraphrase set and the dual-engine parity.
- **UI:** none — the `mem_search` tool contract only.
- **Validation:** a model/dimension mismatch between the query and the index is fail-closed with a log; filters are applied before paging to prevent starvation.
- **Errors:** a failing vector leg degrades to lexical-only **with a log**, never to a silent wrong answer; a missing project context returns a clear error.

---

#### STORY 6: Generation service — prompt, enough-context loop, citations (`SA4E-462`, Wave 4)

> As a KB consumer, I want the answer to carry real citations and to refuse to guess when the context is insufficient.

- **Requirements:** a 3-part prompt whose system part constrains the model to the supplied context only; an explicit enough-context check that triggers the loop when the context is short; the loop is bounded by a round limit and a token budget; every answer carries citations that map back to file/page/chunk; the `citations` table is written for real; `/api/rag/*` is implemented and mounted (or removed with a test).
- **Data fields (target):** `citations` (answer id, entry/chunk id, source, page, quote) — currently a stub; the answer record with the per-round loop log.
- **Acceptance criteria:** AC3.1–AC3.9 (**9 AC**).
- **UI:** none — the chat surface is unchanged.
- **Validation:** a fabricated citation is removed; the loop stops at the round limit or the token budget; no duplicate wrapper/helper is introduced.
- **Errors:** insufficient context returns `not enough data` with the reason instead of a guess.

---

#### STORY 7: KB reranker — cross-encoder on top of RRF (`SA4E-469`, Wave 3)

> As a KB consumer, I want the top results reranked by a cross-encoder so that the best passage is first.

- **Requirements:** reuse the existing ONNX loader pattern for a cross-encoder MiniLM; rerank **after** RRF and **only** on the KB document path (the code path stays untouched); run an offline harness of at least 30 Vietnamese paraphrase questions with a ground truth stored in the repository; keep the RRF order as the fallback when the model is missing, fails or times out.
- **Data fields (target):** the rerank score before/after and the elapsed time per query (query hash + a short-TTL cache) — no user-facing table.
- **Acceptance criteria:** AC-C.1–AC-C.8 (**8 AC**) — NDCG@10 up by ≥ 10 % relative, recall@10 down by ≤ 2 %, p95 under the SM+QA threshold, fallback keeps the RRF order with a log.
- **UI:** none — offline harness + search path.
- **Validation:** the model is cached in advance (offline, no network); the reranker never changes the scope/project filters.
- **Errors:** model missing / error / timeout ⇒ keep the RRF order and log; the score log must not contain sensitive data.

---

#### STORY 8: CRAG — retrieval evaluator, query rewrite, extended fallback (`SA4E-470`, Wave 3)

> As a KB consumer, I want a weak retrieval to be detected and corrected instead of returning nothing.

- **Requirements:** a retrieval evaluator scores the relevance of the retrieved context (LLM grader or a configurable heuristic) and logs the score; a weak score triggers a query rewrite with a bounded round count and token budget; the fallback triggers on a **relevance threshold**, not only on zero hits; the fallback chain is KB semantic → `code_search`/`search_symbols` → `kb_graph_query`, and the source used is logged; the composite score stays as the tie-breaker.
- **Data fields (target):** the evaluator score per search, the rewrite variants per round, and the fallback source actually used.
- **Acceptance criteria:** AC-D.1–AC-D.9 (**9 AC**) — a non-Pega paraphrase question that exists in the KB must return the right result (measured before/after); an out-of-scope question must return a concrete reason plus the sources tried.
- **UI:** none — search behaviour only.
- **Validation:** the rewrite rounds and the token budget are bounded; the fallback order is fixed and logged.
- **Errors:** no silent `No knowledge found` — every empty result returns a reason and the sources that were tried.

---

#### STORY 9: KB doc-graph — backfill, lifecycle, multi-hop (`SA4E-471`, Wave 3)

> As a KB consumer, I want related documents discoverable through the KB doc-graph so that a decision can be traced to its evidence.

- **Requirements:** backfill `knowledge_graph_edges` for the whole corpus by reusing the existing batch backfill; implement the full edge lifecycle (ingest creates, update refreshes, delete removes — no orphan edge); point the edges at `entry_id` + `chunk_id` after Wave 1; make the multi-hop depth configurable (default 2, ceiling 3) with a node cap; relate entries that share a ticket, a document or a topic.
- **Data fields (target):** `knowledge_graph_edges` (source entry/chunk, target entry/chunk, edge type, strategy) + the per-batch counters.
- **Acceptance criteria:** AC-E.1–AC-E.9 (**9 AC**) — the edge count becomes non-zero and is logged per strategy; the backfill is idempotent; the depth is tested at 1 and 2 hops.
- **UI:** none — graph services and `kb_graph_query`.
- **Validation:** a cap on the edges per entry and on the visited nodes; the backfill runs in batches so it does not lock the table.
- **Errors:** a branch cut by the cap is logged; an update/delete of an entry never leaves an orphan edge.

---

#### STORY 10: Self-RAG gate — do I need to retrieve at all? (`SA4E-472`, Wave 5)

> As an agent, I want a retrieval gate before the tool loop so that I do not call search when it is not needed.

- **Requirements:** create the retrieval grader node at the position and with the name already agreed in the design (`F7-langgraph-pipeline/TDD.md:106`) — no new concept; the gate decides RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY from the score, not only from the prompt; score every context segment; a low score retries with the rewritten query under a bounded budget; keep the loop-guard, AntiLoopGuards, CircuitBreaker and token budget intact.
- **Data fields (target):** the gate decision, the per-segment relevance score and the retry count.
- **Acceptance criteria:** AC-F.1–AC-F.8 (**8 AC**) — a test must prove that the tool is **not** called when retrieval is not needed, and every verification-loop / loop-guard / CircuitBreaker test stays green.
- **UI:** none — extension-side engine node.
- **Validation:** the gate may not weaken the last line of defence (loop-guard / CircuitBreaker / token budget).
- **Errors:** a grader failure falls back to the previous behaviour (retrieve) and is logged.

---

#### STORY 11: Multimodal KB ingest — OCR / VLM descriptions (`SA4E-473`, Wave 5)

> As a KB consumer, I want diagrams, images and scanned PDFs indexed through OCR / VLM descriptions so that binary artefacts become searchable.

- **Requirements:** connect the existing binary ingest path (`.pdf` / `.png` / `.docx` / `.pptx` / `.xlsx`) to `ConvertToolResolver` and to the Wave-1 chunk + embed pipeline; convert a `.drawio` XML into a text description (node labels + edges) with the draw.io tooling already in the repository; OCR (LiteParse) for scanned PDFs with a VLM-description fallback; record the full provenance (source, media type, extraction method, extraction time, hash); prefer the text description over an image embedding.
- **Data fields (target):** media provenance (source, media type, extraction method, extracted at, content hash) on the ingested entry.
- **Acceptance criteria:** AC-G.1–AC-G.9 (**9 AC**) — the `.drawio` and scanned-PDF tests must use real files; an unsupported type returns a clear error instead of an empty entry.
- **UI:** none — ingest path.
- **Validation:** binary content is untrusted and must pass the Wave-1' quarantine/sanitize; size limit, convert timeout and structured argv are enforced.
- **Errors:** an unsupported or failed conversion yields a clear error; an empty extraction is never ingested silently.

---

#### STORY 12: Self-learning loop — citations, quality scores, promotion queue (`SA4E-474`, Wave 5)

> As a KB curator, I want citations, quality scores and a promotion queue so that the KB improves from real usage.

- **Requirements:** write real citations whose source is the context actually used; compute the quality score from the signals that already exist (faithfulness, token coverage, outcome success/fail/partial, confidence); feed the qualifying candidates (quality score ≥ 70 per `promotion/rules.ts:28`) into the review queue with the pending → approved/rejected lifecycle and a cooldown; keep the admin review model — the system never raises the scope of an entry on its own.
- **Data fields (target):** `citations` (answer id, chunk id, source, page), `quality_scores` (entry id, score, signals), `kb_promotion_queue` (candidate, state, cooldown).
- **Acceptance criteria:** AC-H.1–AC-H.9 (**9 AC**) — after one real session the three tables must hold real rows; the score must come from real signals, not constants; a rejected candidate must not be proposed again during the cooldown.
- **UI:** none — the promotion review is an admin flow owned by the existing admin service.
- **Validation:** the promotion threshold is the existing rule (score ≥ 70); PII/secrets must not leak into the scores, the queue or the logs.
- **Errors:** a scoring failure records no score and logs the reason; the queue keeps the candidate in `pending` rather than dropping it.

---
## 3. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| Chunk identity (`chunk_id`) | System | SA4E-460 | The Phase-3 citation contract and the doc-graph edges need a chunk id — `SA4E-460` is the foundation for `SA4E-462` and `SA4E-471` |
| Hybrid retrieval | System | SA4E-461 | `SA4E-469`, `SA4E-470`, `SA4E-472`, `SA4E-474` all consume the RRF output and the labelled context |
| Hardened ingest | Compliance | SA4E-463 | `SA4E-473` (binary ingest) must go through the quarantine/sanitize path; `SA4E-463` gates Phase 5/6 |
| Vector store v2 | System | SA4E-467 | `SA4E-461` needs the searchable vector corpus; the vector path must exist before the hybrid leg |
| Enrichment backlog | System | SA4E-468 | The corpus visibility flag and the dedupe index are consumed by the retrieval waves |
| PostgreSQL 16.13 + pgvector 0.8.2 | Infrastructure | SA4E-467 | The ANN index and the SQLite/PG parity gate need the identical engine version |
| ONNX MiniLM 384-dim | External model | SA4E-460, SA4E-467 | The embedding model is the contract between the index and the query; changing it forces a reindex |
| MCP tool contract (`mem_search`, `kb_graph_query`) | System | SA4E-461, SA4E-470, SA4E-474 | The tool schema must match the code (AC2.7) |
| Backup + maintenance window + notice | Operational | SA4E-459 | Mandatory before the prod DDL / backfill / REINDEX (`DPG.md` W1–W7) |
| User deploy approval | Governance | SA4E-459 | No write to prod `sa4e_db` vector/KB data before the explicit final approval |

---

## 4. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / product owner | Duc Nguyen Minh | Owns the epic scope, the wave order and the deploy approval | Jira reporter (all 13 tickets) |
| Scrum Master / release owner | SM (KB-RAG-PIPELINE workstream) | Coordinates the waves, gates the PLAN → APPLY pairs, updates `STATUS.json` / `RUN-LOG.md` | `STATUS.json` coordinator |
| Business Analyst | BA Agent | Epic and wave BRDs, AC traceability, sign-off matrix | This document |
| Technical Architect | TA agent | FSD enrichment, data model, integration specs | Role matrix |
| Solution Architect | SA agent | TDD, data model, integration design, discrepancy report | Role matrix |
| Developer | DEV agent | Implementation of the wave slice on UAT | Role matrix |
| QA | QA agent | Independent gate re-execution, TEST-REPORT, AC sign-off | `documents/SA4E-467/TEST-REPORT.md` |
| Security | Security agent | SECURITY-REVIEW / SECURITY-ASSESSMENT, gate conditions C1–C6 | `documents/SA4E-467/SECURITY-REVIEW.md` (commit `c15ef45f`) |
| DevOps | DevOps agent | DPG, RLN, prod runbook, O-1 declaration | `documents/SA4E-459/DPG.md` + `RLN.md` (commit `78ad4aaf`) |
| Operations / DBA | Platform team | Executes the prod plan/apply under the approved window | `DPG.md` W1–W7 |

---

## 5. Risks and Assumptions

### 5.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R1 | **`SA4E-463` (anti-hack) is not implemented** while the Phase 5/6 gates open ⇒ a poisoned KB could steer the agent | High | Medium | `SA4E-463` is a **hard gate** for Phase 5/6 and runs in parallel with Wave 1; the SM must not open the implementation gate before AC4.1–AC4.11 are signed |
| R2 | **Wave 1 (`SA4E-460`) slips** ⇒ `SA4E-462` has no chunk id and cannot produce real citations ⇒ Phase 3 collapses | High | Medium | The dependency is explicit in the wave map; the citation contract (file / page / chunk) is defined in Wave 1 and frozen afterwards |
| R3 | **O-1 — a production schema change (migration 009, `content_hash` backfill) already reached prod through the application boot path**, bypassing the deploy gate and the migration ledger (prod `pending_tasks`: 20 columns, 69,400 rows carry `content_hash`) | Medium | High | Security verdict **CONDITIONAL PASS** (0 BLOCKER / 1 MAJOR / 6 MINOR / 5 LOW) — the data outcome is benign (additive, idempotent, hash-only, 0 data loss) but the **release gate was bypassed**; conditions C1–C6 of `SECURITY-REVIEW.md` §10.2 must be recorded before the prod write approval |
| R4 | **Prod vector data is still empty** (`knowledge_vectors` = 0 rows, 6 legacy columns, 0 HNSW) ⇒ the prod ANN path does not exist yet | Medium | Low | Prod stays ZERO-WRITE until the User approves the final deploy; the runbook (DDL → backfill → build/REINDEX HNSW → ANALYZE) is already written in `DPG.md` with a mandatory REINDEX after the backfill |
| R5 | **`SA4E-468` is signed at the mechanism level only** — with the `context_overflow` knob OFF there were 0 LLM calls and the 14,886 overflow rows are **not re-queued** (worker UAT not run) ⇒ the backlog is observable but not yet drained | Medium | High | Keep the limitation explicit in every wave document; the worker UAT is the first item of the Wave 1 carry-over list |
| R6 | **Text drift = 839 / 2,010 = 41,74 %** ⇒ the corpus is homogeneous in *space* but not in *text* ⇒ recall depends on the space, and a future re-ingest changes the baseline | Medium | Medium | The drift is **reporting-only** (AC-A.1c, V-6′ PASS, never a gate); the pinned population and the threshold 0,95 are frozen in the artefact contract |
| R7 | **UAT `pending_tasks` = 111,171** (PENDING 9,134 / COMPLETED 86,665 / FAILED 15,372) ⇒ re-enabling the knob without a rate limit could trigger an uncontrolled LLM burst | High | Medium | The drain runner never claims or dispatches an LLM task; any knob-ON run needs an explicit SM approval, a bounded batch and a token budget |
| R8 | **B-12 — the code indexer cannot re-index** (`index_file_status` 7,850 PENDING / 47 INDEXED / 1 FAILED; a full reindex is interrupted after 10 min and two `DELETE` statements hold locks) ⇒ the code index is stale and may mislead SA/TA/QA | Medium | High | Pre-existing (not a 459/467/468 regression) and **not blocking** AC-A/AC-B; the C-1 code slice is already fresh (4/4 SHA-256 match); a dedicated indexer ticket is required |
| R9 | **B-7 — a leftover integration-test schema** in UAT (`sa4e_467_it_44520_53494`, 12,000 `knowledge_vectors` rows + 12,000 `knowledge_entries` rows) pollutes the UAT | Low | Medium | The measured corpus (14,835, `public` schema) is unaffected; the cleanup needs a fresh UAT backup and DEV confirmation before `DROP SCHEMA … CASCADE` — never on prod |
| R10 | **B-11 — two tests outside the 459/467/468 diff are flaky** under parallel load (`repo-map-service` wall-clock budget, `per-tool-base-dir` `drawio_export_png` timeout) ⇒ a full-suite run may show red noise | Low | Medium | Both pass in isolation; widen the budget / add a retry in the owning branch's ticket; never attribute the flake to the wave |
| R11 | **B-5 — the legacy HTTP route forwards the raw body**, so the MCP-only `include_worker_findings` flag is honoured over HTTP too | Low | Medium | Not an exposure increase (the fail-closed session gate still applies); either whitelist the field or document it in the HTTP contract after the release |
| R12 | **B-1 — `idx_ke_source_prefix` does not exist** ⇒ prefix queries still run a Seq Scan | Low | High | Migration `010` is reserved for `SA4E-460`; the index must be created as `011` or later, then p95 is re-measured |

### 5.2 Assumptions

- The User grants the final deploy approval before any prod vector/KB write; until then the waves only run on `sa4e_db_uat`.
- PostgreSQL 16.13 + pgvector 0.8.2 stay identical on UAT and prod (the parity precondition of AC-A.9).
- The ONNX MiniLM 384-dim backend remains the embedding contract for all waves; changing it triggers a mandatory reindex (AC4.7).
- The existing MCP tool contract (19 tools), the loop-guard, AntiLoopGuards, the CircuitBreaker and the token budget are not modified by this epic.
- The KB path can evolve without a regression on the code path (the reranker, the hybrid leg and the doc-graph changes are KB-only).
- Each wave has a named owner and an SM gate; no wave starts before the previous wave's artefacts are complete (§8.5).
- The token budget, the context budget and the rate limit are configuration values owned by the platform team, not by the story teams.

---

## 6. Non-Functional Requirements

| Category | Requirement | Details |
|----------|-------------|---------|
| Performance | ANN must beat the exact scan | `ratio_net ≥ 5×` at the chosen `ef_search` (bootstrap CI lower bound ≥ 4,0×); **measured 9,98** (CI lower 8,57) |
| Performance | Server-side latency | `ratio_server` is a co-primary metric — **measured 19,14** (`serverPassed = true`) |
| Quality | Recall against the exact scan | `recall@10 ≥ 0,95` over 200 held-out queries; **measured 0,988 @ ef=80** (sweep 40/80/100/200 → 0,9515 / 0,988 / 0,994 / 0,9985) |
| Quality | Homogeneous corpus | Only ONNX vectors may enter the measured corpus — `distinctModels = 1`, `staleRows = 0`, `hashRowsInOnnxColumn = 0`; a hash-space vector makes the metric meaningless |
| Availability | Graceful degradation | If the ANN path is unavailable the read path degrades to an exact scan with `degraded: true`, a warn log `fallback: exact_scan` and a visible `/health` report — never a silent failure |
| Scalability | Corpus size | The benchmark runs on ≥ 10,000 rows; the escape clause for a < 5× result is the 100,000-chunk UAT alternative (≈ 67 min CPU, ≈ 154 MB vectors, ≈ 55 MB HNSW) |
| Scalability | Backlog volume | The UAT backlog is 111,171 tasks / 15,372 failures; any drain must be batched, bounded and observable |
| Security | Secret protection | PII/credentials are masked before embedding; no secret may appear in a vector, a search log or a cache (AC4.3) |
| Security | Tenant isolation | The vector path must keep the session/project isolation, proven by an equivalent test to `SA4E-331-CrossProjectIsolation` (AC2.6, AC4.6) |
| Security | Auditability | Every INGEST / SEARCH / ANSWER / CITATION event carries `entry_id` + project + actor (AC4.8) |
| Security | Rate limiting | Rate limit, query-length cap and context budget are enforced and tested (AC4.9) |
| Data integrity | No row deletion | The enrichment path issues no `DELETE`; a terminal row is dead-lettered and retained (AC-B.3) |
| Data integrity | Idempotency | Re-running the migration changes nothing (same counts, same checksum); re-ingest creates no duplicate chunk |
| Data integrity | Provenance | Every vector carries model, dimensions, content hash, backend kind, source and provenance source |
| Observability | Health & metrics | `/api/v1/kb/vector/health` (mode, annAvailable, degraded_total, breaker state), `/api/v1/kb/vector/stats` (population, drift block, provenance counters) and the backlog metrics CLI are the operational surface |
| Compatibility | Dual-engine parity | SQLite keeps the same logical behaviour (same columns and semantics, `mode = exact_scan_fallback`) and returns the same top-k set with a documented `1e-6` tie tolerance |
| Governance | Release discipline | No version bump, tag, merge, push or VSIX publish; the release stays `1.56.0` |

---

## 7. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-459 | KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening | In Progress | Epic | Main ticket |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | To Do | Story | Wave 1 — foundation for the Phase-3 citation contract |
| SA4E-461 | Hybrid Retrieval for KB: Embed Query + Vector Search + RRF Fusion | To Do | Story | Wave 2 — depends on 460 + 467 |
| SA4E-462 | Generation Service: Prompt + Enough-Context Loop + Citations | To Do | Story | Wave 4 — depends on 461 |
| SA4E-463 | Anti-Hack Hardening: Prompt Injection, Poisoning, Secret Masking, Tenant Isolation, Audit | To Do | Story | Wave 1' — parallel with Wave 1; **gate for Phase 5/6** |
| SA4E-467 | KB Vector Store v2: Migrate 2.591 Vector Cũ + pgvector/HNSW ANN Index + Drain VECTOR_EMBEDDING | Done | Story | Wave 0' — **Done** 2026-12-18 (D44 dossier complete: 14 DOCX attached, Jira transition 41; QA 747c3222; security CONDITIONAL PASS) |
| SA4E-468 | KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83 %) | Done | Story | Wave 0' — **Done** 2026-12-18 (D44 dossier complete: 14 DOCX attached, Jira transition 41; 12/13 AC signed at mechanism level — AC-B.9 Designed, HTTP half AC-B.12 DEFERRED) |
| SA4E-469 | KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness | To Do | Story | Wave 3 — depends on 461 |
| SA4E-470 | CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng | To Do | Story | Wave 3 — depends on 461 (+ 462 policy) |
| SA4E-471 | KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion | To Do | Story | Wave 3 — depends on 460 |
| SA4E-472 | Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop | To Do | Story | Wave 5 — depends on 461 + 462 |
| SA4E-473 | Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance | To Do | Story | Wave 5 — depends on 460 + 463 |
| SA4E-474 | Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue | To Do | Story | Wave 5 — depends on 461 + 462 |

---

## 8. Appendix

### 8.1 Epic traceability matrix

| Story | Wave | AC group | Wave documents | Test | Evidence | Status |
|-------|------|----------|----------------|------|----------|--------|
| SA4E-467 | 0' | AC-A.1, A.1b, A.1c, A.2–A.10 (**12**) | BRD wave (`04e20d51`) + FSD (`e9e3056d`) + TDD 467 v3.3 + TEST-REPORT + SECURITY-REVIEW + DPG + RLN + STATUS + RUN-LOG — **in place**; STP/STC/RTM/CSV — **in place** (`887354ed`); UG §5 — **refreshed** (dev-agent, `ee2923c1`); D44 dossier exported: 14 DOCX attached (Jira `11951–11964` on 467 / `11965–11978` on 468) | G-1 = 28 suites / **254 executed / 254 passed / 0 failed / 0 skipped**; G-2 = 36 files / 314 tests; real-UAT API suite (real PG, real Hono, real signed JWT, read-only) | `documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json`, `kb-vector-benchmark-apply.report.json`, `kb-vector-real-shape-explain.report.json`, `kb-vector-drift.json`, `kb-vector-verify.report.json`, `kb-vector-verify-window-14835.report.json`, `kb-vector-suite-467.report.json` (canonical set, commit `ac3b0db8`) | **SIGNED 12/12** — test verdict APPROVED 2026-12-18 (QA commit `747c3222`); D44 dossier complete ⇒ wave 0 **Done** 2026-12-18 (14 DOCX attached, Jira transition 41) |
| SA4E-468 | 0' | AC-B.1–B.8, B.10, B.11, B.12 (CLI half), B.13 (**12 of 13**) | BRD + FSD + TDD 468 v1.4 + STP + STC + TEST-REPORT + SECURITY-REVIEW + DPG + RLN + STATUS + RUN-LOG | 17/17 protecting tests (E-6…E-9, IM-3, commit `09b1c7a7`) + 13/13 R7 dedupe batch (`49718655`, `9d9d9725`) + the read-only knob proof | same `evidence/` folder + the RUN-LOG PLAN proof (15.040 scanned / 14.886 overflow skipped / 154 actionable / **0 LLM call**) | **SIGNED 12/13 — mechanism level only**; AC-B.9 not signed (Designed), HTTP half of AC-B.12 DEFERRED ⇒ wave 0 **Done** 2026-12-18 (D44 dossier shared with 467) |
| SA4E-460 | 1 (+1') | AC1.1–AC1.10 (**10**) | BRD + FSD + TDD + STP + STC + TEST-REPORT (+ UG if a UI appears) + SECURITY-REVIEW + DPG + RLN + STATUS + RUN-LOG | the AC1.x unit + integration suites (to be written in the wave) | `documents/KB-RAG-PIPELINE/evidence/phase-1/` | NOT STARTED — AC1.8 (web ingest) is a **conditional** AC, stays in the backlog |
| SA4E-463 | 1' | AC4.1–AC4.11 (**11**) | idem Wave 1 | the AC4.x suites + the exploit tests + the threat model | `evidence/phase-4/` | NOT STARTED — **gate for Phase 5/6** |
| SA4E-461 | 2 | AC2.1–AC2.11 (**11**) | idem | the AC2.x suites + the Vietnamese paraphrase recall measurement | `evidence/phase-2/` | NOT STARTED |
| SA4E-469 | 3 | AC-C.1–AC-C.8 (**8**) | idem | the offline harness (≥ 30 Vietnamese questions) + NDCG/recall/MRR measurement | `evidence/phase-1-reranker/` | NOT STARTED |
| SA4E-470 | 3 | AC-D.1–AC-D.9 (**9**) | idem | the AC-D.x branch tests + the automatic measurements | `evidence/phase-1-crag/` | NOT STARTED |
| SA4E-471 | 3 | AC-E.1–AC-E.9 (**9**) | idem | the AC-E.x suites + the multi-hop ground-truth test | `evidence/phase-1-doc-graph/` | NOT STARTED |
| SA4E-462 | 4 | AC3.1–AC3.9 (**9**) | idem | the AC3.x unit + integration + e2e suites | `evidence/phase-3/` | NOT STARTED |
| SA4E-472 | 5 | AC-F.1–AC-F.8 (**8**) | idem | the AC-F.x suites + the regression of verification-loop / loop-guard / CircuitBreaker | `evidence/phase-2-self-rag/` | NOT STARTED |
| SA4E-473 | 5 | AC-G.1–AC-G.9 (**9**) | idem | the AC-G.x suites with real `.drawio` / scanned-PDF fixtures | `evidence/phase-2-multimodal/` | NOT STARTED |
| SA4E-474 | 5 | AC-H.1–AC-H.9 (**9**) | idem | the AC-H.x suites + the before/after loop proof | `evidence/phase-2-self-learning/` | NOT STARTED |
| Epic | 6 | Full gate re-run | consolidated epic package | every gate of Waves 0'–5 re-executed | consolidated evidence set | NOT STARTED |

> **Totals:** 118 acceptance criteria across the 12 stories — **24 signed** (Wave 0'), **94 not yet started**.

### 8.2 Success metrics

| # | Metric | Definition | Wave 0' measured value | Target for the later waves |
|---|--------|------------|------------------------|----------------------------|
| M1 | Legacy vectors migrated with full provenance | `scanned = migrated + skipped + mismatch`, each skip with a reason | **2.591 = 2.010 + 581 (`hash_backend_signature_not_comparable`) + 0 mismatch** | 100 % of the corpus migrated with provenance |
| M2 | Rows searchable in one vector space | `stale = 0`, `hash_in_onnx = 0`, `distinct_models = 1` | **stale 0 · hash_in_onnx 0 · distinct_models 1** (2,835 UAT rows) | hold after every re-ingest |
| M3 | ANN speed-up (net) | `ratio_net` ANN vs exact scan at the chosen `ef_search` | **9,98** (CI lower 8,57; threshold 5; `weakResult = false`) | ≥ 5× (gate) |
| M4 | ANN speed-up (server-side) | `ratio_server` (co-primary) | **19,14** (`serverPassed = true`) | ≥ 5× |
| M5 | Recall@10 vs the exact-scan ground truth | 200 held-out queries | **0,988 @ ef=80** (sweep 0,9515 / 0,988 / 0,994 / 0,9985) | ≥ 0,95 (gate) — and no regression > 2 % after the reranker (AC-C.3) |
| M6 | Index actually used | `EXPLAIN` of the real query shape (with the JOIN) on ≥ 10,000 rows | **hasJoin true · usesIndex true · usesSeqScan false** on the 14,835-row corpus | hold on every corpus growth |
| M7 | Drift rate (reporting-only) | `drifted / population` at cosine < 0,95 over the pinned population | **839 / 2.010 = 41,74 %** (p05 0,362802 · p50 0,994678 · threshold 0,95) | reported, **never** a gate (AC-A.1c) |
| M8 | No-silent-skip gate | the canonical suite | **28 suites · 254/254 · 0 failed · 0 skipped** (G-2: 36 files / 314 tests) | 0 failed / 0 skipped in every wave |
| M9 | Backlog classification coverage | failed rows with an `error_class` verdict | **15.372 classified** into 6 classes (mechanism level) | 100 % classified, no unclassified row |
| M10 | No data loss | deleted rows | **0** — 70 dead-lettered rows retained, `COUNT(*)` invariant across the R7 batch | 0 in every wave |
| M11 | Duplicate live tasks | `duplicateLiveTasks` | **0** (scope residual 0; the global residual 712 is explained — D28) | 0 |
| M12 | LLM safety of the drain | LLM calls issued by the drain runner | **0** with the knob OFF | 0 unless the SM approves a bounded knob-ON run |
| M13 | Documents > 4.000 chars split into > 1 chunk | ingest behaviour | not applicable in Wave 0' | **100 %** (Wave 1, target) |
| M14 | Chunks with the full metadata set | 11 metadata fields per chunk | not applicable in Wave 0' | **100 %** (Wave 1, target) |
| M15 | Chunk/vector dimension mismatch | `skipped.dimension_mismatch` + `skipped.model_mismatch` | **0 / 0** today | **0** (Wave 1+) |
| M16 | Citation failure rate | answers whose citation cannot be mapped back to file/page/chunk | not applicable in Wave 0' | **0 fabricated citations**; 100 % mappable (Wave 4, target) |
| M17 | Quarantine / block audit coverage | quarantined or blocked entries that have an audit row | not applicable in Wave 0' | **100 %** (Wave 1', target) |
| M18 | Self-learning loop rows | rows in `citations` / `quality_scores` / `kb_promotion_queue` | **0 / 0 / 0** at the baseline | > 0 with real signals after one real session (Wave 5, target) |

### 8.3 Constraints and governance

| # | Constraint | Source |
|---|-----------|--------|
| K1 | **Prod `sa4e_db` is ZERO-WRITE for vector/KB data** until the User approves the final deploy; all migration, drain, benchmark and verify activity runs on `sa4e_db_uat` | `DPG.md` W1–W7, `RLN.md`, User decision 2026-12-18 |
| K2 | **No version bump** — the release stays `1.56.0`; no tag, merge, push or VSIX publish | `RLN.md`, User decision 2026-12-18 |
| K3 | Every mutating CLI follows **PLAN (read-only) → SM gate → APPLY (approved scope only)** | TDD 467 §4.8, `DPG.md` |
| K4 | The prod vector runbook is **DDL → backfill → build/REINDEX HNSW → ANALYZE**, with a mandatory REINDEX after the backfill, a validated backup, a maintenance window and an operational notice | TDD 467 §4.3, `DPG.md` |
| K5 | Security conditions **C1–C6** must be recorded before the production write approval | `SECURITY-REVIEW.md` §10.2 |
| K6 | No `DELETE` in the enrichment path; a terminal row is dead-lettered and retained | TDD 468 §6, AC-B.3 |
| K7 | Migration numbering is reserved: `010` belongs to `SA4E-460`; the next free number is `011` | `BACKLOG-MINOR.md` B-1 |
| K8 | **1 document set = 1 WAVE** (D44, User 2026-12-18) — no per-story document sets | User decision 2026-12-18 |

### 8.4 Open conditions and acceptance criteria that are not signed

| Item | State | Reason | Owner / next step |
|------|-------|--------|-------------------|
| AC-B.9 (target threshold for the backlog) | **NOT SIGNED** | The TDD marks it `Designed` — it is a *proposal* for the SM (`PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates`), not a wave deliverable | SM decides the threshold (TDD Q-1) |
| AC-B.12 — HTTP half (`GET /api/v1/enrichment/backlog-metrics`) | **DEFERRED** | `collectBacklogMetrics` has no route caller; only the CLI ships in this wave | DEV + SA in a later wave; security condition **C5** applies |
| AC-A.1.8 / AC1.8 (web ingest) | **NOT SIGNED — backlog** | It is a **conditional** AC of `SA4E-460` (`IMPLEMENTATION_PLAN.md:197`) and web ingest is out of Wave 0' | Carried to Wave 1 backlog |
| AC-B.2 outcome (14.886 overflow rows re-enriched) | **MECHANISM ONLY** | The `context_overflow` knob is OFF ⇒ 0 LLM calls; the worker UAT was not run (User decision: not yet) | Run the worker UAT as the first carry-over item |
| O-1 / SEC-467-01 (schema change via the boot path) | **MAJOR — tracked, not a blocker** | The 009 migration reached prod through the application boot path, bypassing the deploy gate and the ledger; the data outcome is benign (additive, idempotent, hash-only, 0 data loss) | Conditions **C1 + C2** before the next prod boot |
| SEC-467-04 / SEC-467-07 | **Open — conditional on the next wave** | Must be closed before a route exposes the vector search path / before the AC-B.12 endpoint is implemented | DEV + SA (conditions C4, C5) |
| B-1 … B-12 (minor backlog) | Open, **none blocking AC-A/AC-B** | B-4 (DOCX exporter) closed 2026-12-18 (D45 — User approved); B-12 (indexer) is a pre-existing availability issue | Follow the owners recorded in `BACKLOG-MINOR.md` |

### 8.5 Wave deliverable set (D44 — User, 2026-12-18)

**1 document set = 1 WAVE.** Each wave must deliver the following artefacts before the next wave starts:

`BRD` · `FSD` · `TDD` · `STP` · `STC` · `TEST-REPORT` · `UG` (only if the wave has a UI) · `DPG` · `RLN` · `SECURITY-REVIEW` · `STATUS.json` · `RUN-LOG.md`

Wave 0' is complete on this list — `UG` **is** included (`documents/SA4E-467/UG.md`, refreshed in `ee2923c1`; it is an API/CLI guide, not a UI guide) ⇒ wave 0 **Done** 2026-12-18. The waves 1 → 6 reuse the same list; **no wave opens a per-story document set.**

### 8.6 Diagram index and deviations

| Diagram | File | Editable source | Content |
|---------|------|-----------------|---------|
| Business flow | `diagrams/business-flow.png` | `diagrams/business-flow.drawio` | Wave 0' flow: migrate legacy vector → re-embed → HNSW ANN → drift verify, plus the serving, backlog and sign-off lanes |
| Use case | `diagrams/use-case.png` | `diagrams/use-case.drawio` | QA / ops verification + backlog drain: the 16 use cases and the 4 actors |

**Deviations and data gaps recorded by the BA agent:**

| # | Deviation | Reason | Handling |
|---|-----------|--------|----------|
| D-1 | The diagram pair lives under `documents/SA4E-459/diagrams/` and is **still untracked** in this session ⇒ it is **not** part of this BRD commit (scope rule: explicit pathspec, no artefact of another session) | The session instruction forbids committing the untracked `documents/SA4E-459/diagrams/*.drawio`; the PNGs are rendered from the same XML | The diagram sources are committed in a dedicated wave deliverable; this BRD embeds the PNG paths as the canonical location |
| D-2 | The Wave 0' BRD (`documents/SA4E-467/BRD.md`) is **not** part of this document | It is delivered in a separate, single-purpose pass | The epic BRD carries the epic-level traceability; the wave BRD carries the AC-level detail |
| D-3 | The exact Jira acceptance-criteria wording of the 10 not-yet-started stories is **not** quoted here | The verbatim Jira AC text was not re-read in this pass; the epic uses the grouped AC ids and scope from `IMPLEMENTATION_PLAN.md` and `STATUS.json` | Each wave BRD must quote its own Jira AC verbatim before implementation starts |
| D-4 | The success metrics of Waves 1–5 are marked **target — not yet measured** | No wave 1–5 artefact exists yet | The measurement rule is fixed in §8.2 so that every wave reports against the same definition |
| D-5 | No `DOCX` export / Jira attachment of this BRD is performed in this pass | Out of the scope of this pass (BRD + diagram only); the DOCX exporter itself is available again since B-4/D45 (2026-12-18) | The SM attaches the documents to Jira in the wave packaging step |

### 8.7 Glossary

| Term | Definition |
|------|------------|
| ANN | Approximate Nearest Neighbour — the pgvector HNSW index used instead of an exact cosine scan |
| `ratio_net` / `ratio_server` | The measured speed-up of the ANN path over the exact scan, end-to-end and server-side (co-primary) |
| `recall@10` | Share of the 10 expected hits that the ANN path returns against the exact-scan ground truth |
| Drift (`legacy_text_drift_rate`) | Share of the migrated rows whose stored vector is farther than cosine 0,95 from a fresh embedding of the current text — **reporting-only** |
| `WORKER_FINDING` | The internal finding artefact type (82,7 % of the corpus at the baseline) hidden from the default search |
| Dead-letter | A failed row kept in place, marked with `dead_lettered_at`, excluded from retries — never deleted |
| `content_hash` | sha256 of the entry's **current** text; the re-index / dedupe key (not proof that the vector was produced from that text) |
| RRF | Reciprocal Rank Fusion — the ranking merge of the BM25, vector and graph legs |
| CRAG | Corrective RAG — evaluate the retrieval, rewrite the query and fall back when the context is weak |
| Self-RAG gate | The retrieval grader that decides RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY before the tool loop |
| Wave | A delivery slice of the epic that ships one complete document set (D44) |

### 8.8 Reference documents

| Document | Link / Location |
|----------|-----------------|
| Workstream status | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Workstream run log | `documents/KB-RAG-PIPELINE/RUN-LOG.md` |
| Implementation plan (story scope + AC groups + wave map) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Minor backlog B-1 … B-12 | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` |
| TDD — KB Vector Store v2 (v3.3) | `documents/SA4E-467/TDD.md` |
| TDD — Enrichment Backlog (v1.4) | `documents/SA4E-468/TDD.md` |
| Test report (verdict APPROVED, 24 AC signed) | `documents/SA4E-467/TEST-REPORT.md` |
| Security review (CONDITIONAL PASS) + assessment | `documents/SA4E-467/SECURITY-REVIEW.md`, `documents/SA4E-467/SECURITY-ASSESSMENT.md` |
| Deployment guide + release notes (O-1) | `documents/SA4E-459/DPG.md`, `documents/SA4E-459/RLN.md` |
| Wave 0' evidence set (canonical, commit `ac3b0db8`) | `documents/SA4E-467/evidence/` |
| Wave 0' requirements set | `documents/SA4E-467/BRD.md` |
| Jira epic | https://jiraassist.atlassian.net/browse/SA4E-459 |
