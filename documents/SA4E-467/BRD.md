# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — Wave 0': KB Vector Store v2 (`SA4E-467`) + KB Enrichment Backlog Drain (`SA4E-468`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Tickets | `SA4E-467` (P0, Highest) + `SA4E-468` (P0, Highest) |
| Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **0'** (vector store v2 + enrichment backlog) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Wave CLOSED — QA verdict **APPROVED** (commit `747c3222`); 24 in-scope AC signed; 1 AC not signed by design + 1 AC half DEFERRED |
| Scope unit | **1 document set = 1 WAVE** (D44, User decision 2026-12-18) — this single BRD covers **both** stories of the wave |
| Epic BRD | `documents/SA4E-459/BRD.md` (v1.0, commit `3aa29727`) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Wave BRD, AC traceability, sign-off matrix, open-condition register |
| Peer Reviewer | SM / Release Owner – Scrum Master | Wave scope, gate decisions, acceptance of the open items |
| Independent verifier | QA Agent | TEST-REPORT, AC sign-off, evidence admissibility |
| Security reviewer | Security Agent | SECURITY-REVIEW / SECURITY-ASSESSMENT, conditions C1–C6 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | BA Agent | Initiate the wave BRD — retro-fitted from `SA4E-467/TDD.md` v3.3 §15, `SA4E-468/TDD.md` v1.4 §19, `SA4E-467/TEST-REPORT.md` (APPROVED), `SA4E-467/SECURITY-REVIEW.md` (CONDITIONAL PASS), `SA4E-459/DPG.md` + `RLN.md`, `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-1…B-22) |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| QA Agent (TEST-REPORT, 2026-12-18) | ☑ **APPROVED** — 24 in-scope AC signed; C-1 / C-2 / C-3 closed |
| Security Agent (2026-12-18) | ☑ **CONDITIONAL PASS** — 0 BLOCKER / 1 MAJOR / 6 MINOR / 5 LOW; conditions C1–C6 |
| SM / Release Owner | ☐ Deploy approval — **not granted**; prod stays ZERO-WRITE |

---

## 1. Introduction

### 1.1 Scope

**Business context.** Wave 0' is the foundation wave of the `SA4E-459` epic. It does **not** add any new user-facing capability; it makes the existing knowledge base *retrievable and observable*. Two P0 stories run together in this wave:

- **`SA4E-467` — KB Vector Store v2.** The KB held 2,591 legacy vectors in a `bytea` column with no provenance, no model contract and no index; a pgvector/HNSW ANN index could therefore not exist. This story migrates those vectors into a real vector store, re-embeds the rows that lived in another embedding space, builds the HNSW index and **proves by measurement** that the ANN path is actually read, fast and accurate.
- **`SA4E-468` — KB Enrichment Backlog Drain + Corpus Visibility Audit.** 15,372 enrichment tasks were failing silently, the corpus was 82,7 % `WORKER_FINDING` (hidden from the default search) and the duplicate-protection was designed but not applied. This story classifies every failure, makes the corpus visible behind an explicit opt-in that never relaxes tenant isolation, and makes the dedupe real.

**Problem statement (measured baseline).**

| # | Problem | Measured baseline (source) |
|---|---------|------------------------------|
| P1 | The KB has **no vector search**: `knowledge_vectors` = 0 rows on prod, the legacy column is `bytea` ⇒ **no HNSW / ivfflat index can exist** and the vector carries no model/dimension provenance | prod probe (G-0, 2026-12-18) + `STATUS.json.dbBaseline` |
| P2 | 2,591 legacy vectors exist but are **not comparable**: 2,010 in the ONNX space, **581** in a hash space (`hash_backend_signature_not_comparable`) — two incompatible spaces in one table | `kb-vector-migrate-apply.report.json` |
| P3 | The ANN path was **unproven**: no p95, no recall, no proof that the index is read (only the planner cost of a 2,591-row corpus) | TDD 467 §9.3 (pre-wave) |
| P4 | The enrichment backlog is **invisible**: 15,372 FAILED rows, 82,7 % of the corpus hidden from the default search, `WORKER_FINDING` never queryable | `STATUS.json.dbBaseline` |
| P5 | The duplicate protection was **index-only, inert**: `content_hash` existed but the R7 batch had not hashed the live rows | TDD 468 §7.4.5 (v1.2 wording, superseded) |

**Objectives of Wave 0' (quantified — the definitions are frozen in the epic BRD §8.2 so that every wave measures the same way).**

| # | Objective | Quantified target | Measured result of this wave |
|---|-----------|------------------|--------------------------------|
| W-O1 | One searchable vector space | 2,591 rows with full provenance, **0 stale**, **1 distinct model**, **0 hash vectors** in the ONNX column | ✅ `total_rows=2,835` · `with_embedding=2,835` · `stale=0` · `hash_in_onnx=0` · `distinct_models=1` (581 re-embedded as `onnx_reembed`) |
| W-O2 | A real, fast, accurate ANN path | `ratio_net >= 5x` (CI lower >= 4,0x) **and** `ratio_server >= 5x` (co-primary) **and** `recall@10 >= 0,95` over 200 held-out queries, measured on a corpus >= 10,000 rows | ✅ `ratio_net=9,98` (CI lower 8,57) · `ratio_server=19,14` · `recall@10=0,988 @ ef=80` · corpus **14.835** (12.000 seeded + 2.835 real) |
| W-O3 | The index is **actually read** | the `EXPLAIN` of the **real** query shape **with the `JOIN knowledge_entries`** on >= 10k rows shows `Index Scan using idx_kv_embedding_hnsw` and **no** `Seq Scan on knowledge_vectors` | ✅ `hasJoin=true` · `usesIndex=true` · `usesSeqScan=false` · `idx_kv_embedding_hnsw … USING hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')` |
| W-O4 | Migration is safe and repeatable | `scanned = migrated + skipped + mismatch` with a concrete reason per skipped row; a second run changes nothing | ✅ `2,591 = 2,010 + 581 (hash_backend_signature_not_comparable) + 0 mismatch`; the re-apply after the rollback reports the **same counts and the same checksum** |
| W-O5 | Graceful degradation, never a silent failure | an unavailable ANN path ⇒ `degraded: true` + a `fallback: exact_scan` warn + a visible `/health` report | ✅ signed (AC-A.6); on UAT `mode=ann`, `degraded_total=0`, breaker `closed` |
| W-O6 | No silent skip in the test gate | the ticket's own gate = **0 failed / 0 skipped** | ✅ **28 suites · 254 executed · 254 passed · 0 failed · 0 skipped** (`measuredAt 2026-12-17T18:52:09.008Z`) + G-2 **36 files / 314 tests** |
| W-O7 | Every failure classified, no row lost | 100 % of FAILED rows carry an actionable verdict; **0** deleted rows | ✅ 15,372 FAILED classified (**70 persisted** + **15.302 classified on read**); **0** `DELETE FROM` in the 468 scripts; 70 dead-lettered rows **retained** |
| W-O8 | The dedupe is **real**, not just indexed | `duplicateLiveTasks = 0` on the hashed live population; the partial unique index actually blocks a duplicate | ✅ 8,666 live rows hashed · **0 duplicate live groups** · the deliberate duplicate INSERT fails with the real **23505** |
| W-O9 | The corpus is visible **without** breaking isolation | an explicit opt-in flag, default = the old behaviour, fail-closed, session isolation unchanged | ✅ shipped at HEAD (`09b1c7a7`), 17/17 protecting tests PASS (E-6…E-9, IM-3) |

> **Honest scope of the result.** W-O7 / W-O9 are signed **at the mechanism level**. The `context_overflow` knob is **OFF** ⇒ the drain issued **0 LLM calls** and the **14,886** overflow rows are **not yet re-queued** (§8.2).

**In scope.** The 12 AC of `SA4E-467` (AC-A.1, A.1b, A.1c, A.2…A.10) and the 13 AC of `SA4E-468` (AC-B.1…B.13), the wave's business rules, the data that flows in and out of the migration / drain / search surfaces, and the traceability from each AC to its test and its evidence file.

### 1.2 Out of Scope

- **Any write to production `sa4e_db` vector/KB data.** The wave was executed on the UAT instance `sa4e_db_uat` (inside the prod Postgres instance, PG **16.13** + pgvector **0.8.2** ⇒ identical engine). The prod 467 rollout (DDL → backfill → build/REINDEX HNSW → ANALYZE) still needs the chartered backup + maintenance window + operational notice (`DPG.md` W1–W7).
- **Chunking, per-chunk embedding and the 11-field metadata set** — that is `SA4E-460` (Wave 1).
- **Hybrid retrieval / RRF, reranking, CRAG, doc-graph, generation + citations, self-RAG, multimodal ingest, self-learning loop** — Waves 2…5.
- **Anti-hack hardening** (injection, poisoning, secret masking, tenant isolation on the vector path, audit trail) — `SA4E-463` (Wave 1').
- **The HTTP half of AC-B.12** (`GET /api/v1/enrichment/backlog-metrics`) — DEFERRED by design; the CLI is the only shipped surface of this wave.
- **The `include_worker_findings` MCP-level live transcript** — the IDE-hosted MCP server on the QA machine still advertised the pre-468 schema (Q-D-7 / O-3) ⇒ the gate is code-verified + covered by 17/17 tests, but not captured live.
- **Release engineering** — no version bump (stays `1.56.0`), no tag, no merge, no push, no VSIX publish.
- **The backlog threshold decision** (AC-B.9) — a SM proposal, not a wave deliverable.

### 1.3 Preliminary Requirements

- PostgreSQL **16.13** + pgvector **0.8.2** on UAT and prod (the parity precondition of AC-A.9).
- The embedding contract is the **ONNX MiniLM 384-dim** backend; the hash backend must never enter the measured corpus or the query set (otherwise the distance is meaningless).
- Every mutating command follows **PLAN (read-only) → SM gate → APPLY (approved scope only)**.
- A validated backup + a maintenance window + an operational notice before any prod DDL / backfill / REINDEX (`DPG.md` W1–W7).
- The code index must be refreshed before the design and implementation phases of the next wave.

---

## 2. Business Requirements

### 2.1 High Level Process Map

> The two diagrams below are the **canonical Wave 0' diagram pair**, owned by the epic (`documents/SA4E-459/diagrams/`, committed with the PNG exports). The business flow is: *migrate the legacy vectors → re-embed the hash-space rows → read the HNSW ANN → verify the drift*; the use case view is *QA / ops verification + backlog drain*.

![Business Flow](../SA4E-459/diagrams/business-flow.png)
*[Edit in draw.io](../SA4E-459/diagrams/business-flow.drawio)*

![Use Case Diagram](../SA4E-459/diagrams/use-case.png)
*[Edit in draw.io](../SA4E-459/diagrams/use-case.drawio)*

**Wave 0' flow (one line per step).**

**Step 1 — Measure the baseline (read-only).** The read-only UAT probe measures the corpus, the provenance split, the queue depths and the prod zero-write invariant (G-0).

**Step 2 — Migrate with provenance (PLAN → APPLY).** `kb:vector:migrate:plan` / `:apply` writes the 2,010 comparable legacy vectors with a full provenance set and reports the 581 skipped rows with a concrete reason.

**Step 3 — Re-embed the hash-space rows.** The re-embed pass (`KB_VECTOR_REQUEUE_STALE=1` + a second drain) turns the 581 hash rows into ONNX vectors ⇒ the corpus ends in **one** vector space.

**Step 4 — Drain the 244 `VECTOR_EMBEDDING` tasks.** The drain runs **only** the queue owned by `SA4E-467`; `SA4E-468` is explicitly forbidden to touch it.

**Step 5 — Build and actually read the HNSW index.** The index is created, then the **real** query shape (with the `JOIN knowledge_entries`) is `EXPLAIN`ed on a corpus >= 10,000 rows ⇒ `Index Scan`, no `Seq Scan on knowledge_vectors`.

**Step 6 — Benchmark and verify.** The benchmark measures p95 (`ratio_net`, `ratio_server`) and recall@10 against the exact-scan ground truth; the verification measures the drift on the **whole pinned population** and publishes it as a **reporting-only** metric.

**Step 7 — Restore the corpus and publish the evidence.** The synthetic seed is cleaned up (14.835 → **2.835**), the OFF-0…OFF-6 chain re-runs after a fresh backup and the 7 canonical artefacts are re-issued (commit `ac3b0db8`).

**Step 8 — In parallel: drain the enrichment backlog (mechanism only).** The failures are classified, the duplicates are hashed and resolved, the dead-lettered rows are retained, the drain runner re-queues/dead-letters **without** dispatching an LLM, and the `include_worker_findings` flag makes the corpus visible behind a fail-closed gate.

**Step 9 — Sign-off.** QA re-executes the gates independently and signs the 24 in-scope AC; Security reviews and records the conditions C1–C6; the SM reconciles the prod state (O-1) before the deploy approval.

### 2.2 List of User Stories / Use Cases

| # | User story (As a … I want … so that …) | Priority | Story | Source ticket | Wave |
|---|----------------------------------------|----------|-------|---------------|------|
| US-1 | As a KB consumer, I want the whole corpus searchable in **one** vector space so that semantic search returns KB content instead of nothing | MUST HAVE | Vector Store v2 | `SA4E-467` | 0' |
| US-2 | As a platform operator, I want the ANN index **actually read** with a measured speed-up and recall so that I can trust the vector path before the production rollout | MUST HAVE | Vector Store v2 | `SA4E-467` | 0' |
| US-3 | As a platform operator, I want every failed enrichment task **classified and observable** so that no work is silently lost | MUST HAVE | Backlog Drain | `SA4E-468` | 0' |
| US-4 | As a KB consumer, I want an **explicit opt-in** to reach the `WORKER_FINDING` corpus so that 82,7 % of the knowledge becomes reachable | SHOULD HAVE | Corpus Visibility | `SA4E-468` | 0' |
| US-5 | As a platform operator, I want the duplicate protection **applied to real data** and enforced by the schema so that the same task is not executed twice | MUST HAVE | Backlog Drain | `SA4E-468` | 0' |

**Wave artefact set (D44).** The wave is complete only with the full set: `BRD` (this file) · `FSD` · `TDD` (467 v3.3 + 468 v1.4) · `STP` · `STC` · `TEST-REPORT` · `DPG` · `RLN` · `SECURITY-REVIEW` + `SECURITY-ASSESSMENT` · `STATUS.json` · `RUN-LOG.md`. `UG` does not apply — the wave has **no user-facing UI** (CLI + read-only HTTP endpoints only).
### 2.3 Details of User Stories

---

#### US-1 — One searchable vector space (`SA4E-467`, AC-A.1 / A.1b / A.1c / A.2 / A.7 / A.8)

> As a KB consumer, I want the whole corpus searchable in **one** vector space so that semantic search returns KB content instead of nothing.

**Use case UC-01 — Migrate the legacy vectors with full provenance.**

| Flow | Steps |
|------|-------|
| **Main** | 1. The operator runs `kb:vector:migrate:plan` (read-only). 2. The plan reports `scanned = migrated + skipped + mismatch` with a concrete reason per skipped row. 3. The SM approves the APPLY. 4. `kb:vector:migrate:apply` writes the comparable rows with the full provenance set. 5. The hash-space rows are re-embedded (`KB_VECTOR_REQUEUE_STALE=1` + a second drain). 6. The corpus ends with `stale = 0`, `distinct_models = 1`, `hash_in_onnx = 0` ⇒ every row is searchable. |
| **Alternative** | **A1 — the row is not comparable** (a different backend signature): the row is **skipped**, counted with the reason `hash_backend_signature_not_comparable`, marked `needs_reindex = true` and **never written** into the ONNX column; it is brought back later by the re-embed mechanism, not by ignoring it. **A2 — the drift is measured**: the drift rate is computed on the **whole pinned population (2,010)** and published at `GET /api/v1/kb/vector/stats` → `legacyTextDrift`; it is **reporting-only** and never blocks the migration. **A3 — the migration is re-run**: the second run reports `migrated = 0` and an unchanged checksum (the UPSERT targets a unique index). |
| **Exception** | **E1 — a model / dimension mismatch** on the read or write path: the row is **skipped and counted** (`skipped.model_mismatch`, `skipped.dimension_mismatch`) and logged; the query is never broken. **E2 — the provider is unavailable during the re-embed**: the pass stops with a report of the rows not converted; the affected rows keep `needs_reindex = true` and stay out of the searchable set (fail-closed, never a half-written vector). |

**Business rules.**

| ID | Rule |
|----|------|
| BR-01 | The migration report must satisfy `scanned = migrated + skipped + mismatch`, and every skipped row must carry a concrete reason. |
| BR-02 | A migrated row must carry the full provenance set: `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `source`, `provenance_source`. |
| BR-03 | The corpus must end in **one** vector space: `distinct_models = 1`, `stale = 0`, `hash_rows_in_onnx_column = 0`. |
| BR-04 | `content_hash` = sha256 of the entry's **current** text (recipe A); it is the re-index / dedupe key, **not** proof that the vector was produced from exactly that text. |
| BR-05 | The text-drift rate is measured over the **whole pinned population**, threshold cosine 0,95, and is **reporting-only** — it never blocks AC-A.1 / A.4 / A.5. |
| BR-06 | A non-comparable row is quarantined (`needs_reindex = true`) and **re-embedded**; it must never stay invisible. |
| BR-07 | The `VECTOR_EMBEDDING` queue is owned by `SA4E-467` **exclusively**; `SA4E-468` must never claim or drain it. |
| BR-08 | A mismatch is **skipped and counted**, never written and never fatal for the query. |
| BR-09 | The migration must be **idempotent**: the second run changes no row and no checksum. |

**Data input → output.**

| Direction | Field / artefact | Type | Validation | Example / measured |
|-----------|-----------------|------|-----------|-------------------|
| in | `knowledge_entries` (the source corpus) | rows | the corpus must be homogeneous in one space before the benchmark (gates G-1…G-3) | 2,591 legacy rows (2,010 ONNX + 581 hash) |
| in | `content_hash` | sha256 string | sha256 of the current text (recipe A) | `aaeed3d2…` |
| out | `knowledge_vectors.embedding` | pgvector(384) | the model must match the index model; a mismatch is skipped | 2,835 rows with an embedding, `stale = 0` |
| out | `knowledge_vectors.model` / `dimensions` | string / number | `dimensions = 384`; `distinct_models = 1` | `onnx-minilm-384` / 384 |
| out | `backend_kind` / `needs_reindex` | string / boolean | `hash` ⇒ `needs_reindex = true` and excluded from the searchable set | 581 → re-embedded ⇒ 0 remaining |
| out | `provenance_source` | string | must explain how the row was produced | `legacy_bytea_converted` · `onnx_reembed` (581) · `live_onnx` (244) |
| out | the migration report | JSON + Markdown | `scanned = migrated + skipped + mismatch` + a reason per skipped row | `2,591 = 2,010 + 581 + 0` |
| out | the drift block | JSON | `population` = NUMBER (2,010) + `populationRows` + `populationFilter` + `drifted` + `driftedRate` + `p05` / `p50` | `839 / 2.010 = 0,4174` · p05 `0,362802` · p50 `0,994678` |

**Acceptance criteria covered:** AC-A.1, AC-A.1b, AC-A.1c, AC-A.2, AC-A.7, AC-A.8 — **all signed** (TEST-REPORT, 2026-12-18).

**UI specifications:** not applicable — CLI (`kb:vector:migrate:plan|:apply`, `kb:vector:drain:*`) + the read-only endpoints `/api/v1/kb/vector/health` and `/api/v1/kb/vector/stats`.

**Validation rules:** the ANN query filters on `model = ? AND dimensions = 384 AND needs_reindex = false`; the write path quarantines on a model mismatch with **zero write**; the re-embed pass must produce exactly the number of rows reported in the plan.

**Error handling:** a mismatch is counted in `skipped` with a reason; a provider failure leaves the row quarantined; a re-run never duplicates a row.

---

#### US-2 — A provable ANN path (`SA4E-467`, AC-A.3 / A.4 / A.5 / A.6 / A.9 / A.10)

> As a platform operator, I want the ANN index **actually read** with a measured speed-up and recall so that I can trust the vector path before the production rollout.

**Use case UC-02 — Benchmark and verify the ANN path on a corpus >= 10,000 rows.**

| Flow | Steps |
|------|-------|
| **Main** | 1. The corpus is homogenised (G-1…G-3 pass: only ONNX vectors). 2. A synthetic seed of 12,000 real-ONNX rows is added (the seed uses the **real** backend, never random noise). 3. The HNSW index is built (`m=16`, `ef_construction=64`). 4. The **real** query shape (with the `JOIN knowledge_entries`) is `EXPLAIN`ed ⇒ `Index Scan using idx_kv_embedding_hnsw`. 5. The benchmark measures p95 (`ratio_net`, `ratio_server`) and recall@10 against the exact-scan ground truth over 200 held-out queries. 6. The seed is cleaned up (14.835 → 2.835). 7. The verification artefact is published with `failed = []` and `notMeasured = []`. |
| **Alternative** | **A1 — a different `ef_search` arm**: the sweep `ef = 40 / 80 / 100 / 200` is published (recall 0,9515 / 0,988 / 0,994 / 0,9985); the arm `ef=80` is selected because it combines `recall@10 = 0,988` with `ratio_net = 9,98`. **A2 — the engine is SQLite** (no pgvector): the read path falls back to a brute-force cosine and answers with `mode = exact_scan_fallback`; the logical behaviour (columns, semantics) and the same-top-k rule with a `1e-6` tie tolerance still hold. **A3 — the corpus is still small** (2,591 / 2,835 rows): the real-corpus plan is **observed and recorded**, not judged — the planner cost at this size is not a defect. |
| **Exception** | **E1 — the ANN path is unavailable**: the service sets `degraded = true`, logs a warn with `fallback: exact_scan` and reports it on `/health` — it never fails silently. **E2 — a gate fails** (G-1…G-4): the artefact carries the failed check in `failed[]` ⇒ it is **not admissible** for signing AC-A.4 / A.5; the chain must be re-run (this is exactly what happened with `V-6-prime` and was fixed by the drift-invariant criterion). **E3 — the real engine is unavailable**: the integration suite must run against the real UAT PG or a Testcontainers PostgreSQL with pgvector — a mocked DB is not admissible. |

**Business rules.**

| ID | Rule |
|----|------|
| BR-10 | The HNSW index must be **actually read**: the `EXPLAIN` of the real query shape (with the JOIN) on a corpus >= 10,000 rows must show `Index Scan using idx_kv_embedding_hnsw` and **no** `Seq Scan on knowledge_vectors`. |
| BR-11 | `ratio_net >= 5x` (bootstrap CI lower >= 4,0x) and `ratio_server >= 5x` are **co-primary**; both must pass. |
| BR-12 | `recall@10 >= 0,95` over 200 held-out queries against the exact-scan ground truth; the measured corpus must contain **only ONNX** vectors (a hash-space vector makes the metric meaningless). |
| BR-13 | If the ANN path is unavailable the read path **degrades gracefully and warns** (`degraded: true`, `fallback: exact_scan`, visible on `/health`). |
| BR-14 | SQLite keeps the **same logical behaviour** (no pgvector dependency); the parity is the same top-k **set** with a deterministic tie-break (`entry_id ASC`) and a documented `1e-6` tie tolerance — not a bit-identical order. |
| BR-15 | The engine must be **identical** to prod: PG **16.13** + pgvector **0.8.2**; a different pgvector version changes the distance arithmetic and is **not** a parity failure. |
| BR-16 | Unit + integration tests must run against a **real engine** (no mocked DB); the UAT suite must refuse to run against any database other than `sa4e_db_uat`. |
| BR-17 | The no-silent-skip gate must report **0 failed / 0 skipped**; an artefact with a non-empty `failed[]` is **not admissible**. |

**Data input → output.**

| Direction | Field / artefact | Type | Validation | Example / measured |
|-----------|-----------------|------|-----------|-------------------|
| in | the measured corpus | rows | only ONNX vectors (G-1…G-3) | 14,835 = 2,835 real + 12,000 seeded |
| in | the held-out query set | 200 queries | the query vector must come from the same model | recall ground truth |
| out | `ratio_net` / `ratio_server` | number | `>= 5` (CI lower `>= 4,0`) | **9,98** (CI lower 8,57) / **19,14** |
| out | `recall.sweep` | per-arm recall | `>= 0,95` | `ef=40 → 0,9515` · `ef=80 → 0,988` · `ef=100 → 0,994` · `ef=200 → 0,9985` |
| out | the EXPLAIN evidence | JSON | `hasJoin=true`, `usesIndex=true`, `usesSeqScan=false` | `idx_kv_embedding_hnsw` |
| out | the health payload | JSON | `annAvailable`, `mode`, `degraded_total`, breaker state | `annAvailable=true` · `mode=ann` · `degraded_total=0` |
| out | the suite gate | JSON | 0 failed / 0 skipped | 28 suites · 254/254/0/0 |

**Acceptance criteria covered:** AC-A.3 (C-A.3-1…4), AC-A.4, AC-A.5, AC-A.6, AC-A.9, AC-A.10 — **all signed**.

**UI specifications:** not applicable — the benchmark / verification are CLI + artefact producers; the operational surface is the read-only `/health` and `/stats` endpoints.

**Validation rules:** the seed must use the real ONNX backend; the index parameters are pinned (`m=16`, `ef_construction=64`); the benchmark must run on `sa4e_db_uat`; the cleanup must restore the corpus to 2,835 with `leftoverSeed = 0` and **without** using `kb:vector:rollback:apply`.

**Error handling:** a failed gate invalidates the artefact (re-run, never sign); an unavailable ANN path degrades with a warning; a tie in the cross-engine comparison is resolved by the documented tolerance, not by a failure.

---

#### US-3 — Every failure classified, no work lost (`SA4E-468`, AC-B.1 / B.2 / B.3 / B.5 / B.6 / B.7 / B.8)

> As a platform operator, I want every failed enrichment task **classified and observable** so that no work is silently lost.

**Use case UC-03 — Classify, dead-letter and drain the enrichment backlog.**

| Flow | Steps |
|------|-------|
| **Main** | 1. The operator runs `kb:backlog:metrics` (read-only) ⇒ the histogram of the FAILED rows per class. 2. Every failed task is classified by `decideDeadLetter` into one of 6 classes with an actionable verdict. 3. A retryable row gets a real backoff (`next_attempt_at`, exponential + jitter) and is claimed only when the gate opens. 4. A terminal row is **dead-lettered**: `status` stays `FAILED`, `dead_lettered_at` is set, `error_class` is stored — **the row is kept**. 5. The drain runner re-queues / dead-letters the backlog **without claiming or dispatching an LLM task**. 6. The report shows what was re-queued, what was dead-lettered and what was skipped. |
| **Alternative** | **A1 — the row is in the context-overflow class**: the estimator + the budget guard + the corrected routing decide whether the task is actionable; the non-actionable ones are skipped with the reason `context_overflow` and are **not** re-queued while the knob is OFF. **A2 — the row belongs to another story**: the runner only touches `TAG_ENRICHMENT` and `CODE_ENRICHMENT`; the `VECTOR_EMBEDDING` queue (3,416 COMPLETED / 0 PENDING, owned by `SA4E-467`) is never claimed. **A3 — the metric name is not implemented yet**: the metric *names* of TDD §15.2 remain `Designed`; the curve and the claim gate are signed, the names are not. |
| **Exception** | **E1 — an irrecoverable failure**: the row is dead-lettered and **retained** (never deleted); `retryAllFailed` on it does nothing, `resetForRetry` clears the marker. **E2 — the knob is turned on without a bounded run**: the drain never dispatches an LLM by itself ⇒ an uncontrolled LLM burst is structurally impossible; any knob-ON run needs an explicit SM approval, a bounded batch and a token budget. **E3 — a task is still inside its backoff window**: it is not claimed (49 live rows currently sit in a backoff window). |

**Business rules.**

| ID | Rule |
|----|------|
| BR-18 | Every failed task must receive an actionable verdict from the 6-class classifier; the verdict is stored in `error_class` and exposed in the on-read histogram. |
| BR-19 | The root cause of the context overflow is fixed at the **estimator + budget guard + routing** level — never by dropping the work. |
| BR-20 | The enrichment path issues **no `DELETE`**: a terminal row is dead-lettered and retained. |
| BR-21 | The retry delay is a real backoff: exponential with jitter, clamped twice, gated by `next_attempt_at` (with the index `idx_pending_tasks_next_attempt`). |
| BR-22 | Dead-lettering **keeps the row**: `status = FAILED` + `dead_lettered_at` set; `completed_at` is not the terminal marker. |
| BR-23 | The drain runner manages the **QUEUE** only (re-queue + dead-letter); it never claims a batch and never dispatches to an LLM. |
| BR-24 | The runner is restricted to `BACKLOG_TASK_TYPES = ['TAG_ENRICHMENT','CODE_ENRICHMENT']` — the `SA4E-467` queue is untouchable. |
| BR-25 | Every mutating command is **PLAN (read-only) → SM gate → APPLY**; the PLAN must be reviewable before any mutation. |

**Data input → output.**

| Direction | Field / artefact | Type | Validation | Example / measured |
|-----------|-----------------|------|-----------|-------------------|
| in | `pending_tasks` (FAILED) | rows | the class is derived from the error text | 15,372 FAILED on UAT |
| out | `error_class` | string enum (6 classes) | one verdict per row | 70 persisted (49 `duplicate_live` / 20 `symbol_not_found` / 1 `invalid_utf8`) + 15.302 classified on read |
| out | `dead_lettered_at` | timestamp | set only for a terminal verdict; the row stays | 70 rows, all **retained** |
| out | `next_attempt_at` | timestamp | the claim gate refuses a task in the future | 49 live rows in a backoff window |
| out | the drain report | JSON | `requeued` / `deadLettered` / `skipped` + the scanned counters | APPLY: `requeued=0` · `deadLettered=0` ⇒ 0 mutation, 0 LLM call |
| out | the knob proof (PLAN) | JSON | read-only; 0 LLM call | scanned 15,040 → skippedContextOverflow 14,886 → actionable 154 |

**Acceptance criteria covered:** AC-B.1, AC-B.2, AC-B.3, AC-B.5, AC-B.6, AC-B.7, AC-B.8 — **all signed at the mechanism level** (AC-B.2 explicitly: the 14,886 rows are **not** re-queued).

**UI specifications:** not applicable — npm CLI aliases: `kb:backlog:metrics`, `kb:backlog:drain:plan|:apply`, `kb:backlog:requeue:plan|:apply`, `kb:backlog:hash:plan|:apply`.

**Validation rules:** a row is re-queued only when it is retryable, not dead-lettered and `next_attempt_at` has passed; the drain never dispatches an LLM task; the PLAN output must be reviewable before APPLY.

**Error handling:** a terminal failure is dead-lettered and retained; a re-run of the drain on a clean backlog is a no-op (idempotent); the 0-mutation run is itself the proof that the runner is safe.
---

#### US-4 — The corpus becomes visible, isolation stays (`SA4E-468`, AC-B.10 / B.11 / B.12)

> As a KB consumer, I want an **explicit opt-in** to reach the `WORKER_FINDING` corpus so that 82,7 % of the knowledge becomes reachable.

**Use case UC-04 — Search with the `include_worker_findings` opt-in.**

| Flow | Steps |
|------|-------|
| **Main** | 1. The caller passes `include_worker_findings = true` on `mem_search`. 2. The flag is parsed and **validated fail-closed** before any SQL runs. 3. The mandatory session-shaped prefix `(worker-findings|worker-verdicts|temp-kb)/<uuid>/` is applied; the `source LIKE` clause is **ANDed** and escaped. 4. The type clause is ANDed into the SQL; `WORKER_TASK` stays excluded in every branch. 5. The result set is returned with the flag advertised in the tool schema. |
| **Alternative** | **A1 — the flag is omitted**: the default is `false` ⇒ the **old behaviour** is preserved (no regression for existing callers). **A2 — the caller has no session prefix**: the request is **rejected before any SQL** — the session isolation is a mandatory predicate, not a filter that can be omitted. **A3 — the metrics are needed**: the operator uses `kb:backlog:metrics` (CLI) for the histogram and the drain/requeue/hash plans for the mutations. |
| **Exception** | **E1 — the flag is malformed**: the validation is fail-closed ⇒ the request is rejected, never silently downgraded to the default. **E2 — the HTTP surface of AC-B.12**: `GET /api/v1/enrichment/backlog-metrics` has **no route caller** and is **DEFERRED**; the prefix `/api/v1/enrich` is auth-exempt ⇒ implementing the endpoint requires an explicit route guard and a narrowing of the exemption (condition C5 / B-21). **E3 — the live MCP server is stale**: the MCP instance on the QA machine still advertised the pre-468 schema ⇒ the live transcript could not be captured (Q-D-7 / O-3); the mechanism is nevertheless code-verified and covered by 17/17 tests. |

**Business rules.**

| ID | Rule |
|----|------|
| BR-26 | `include_worker_findings` defaults to **false** (= the old behaviour) and is validated **fail-closed** before any query. |
| BR-27 | The session-shaped prefix is **mandatory**; a prefix-less request is rejected **before** any SQL is built. |
| BR-28 | The `source LIKE` clause is **ANDed** with the type clause and the prefix is **escaped** (no injection surface). |
| BR-29 | `WORKER_TASK` stays excluded in **every** branch — the opt-in never widens the type scope. |
| BR-30 | The CLI is the **only shipped surface** of this wave; the HTTP metric endpoint is DEFERRED and must not be exposed inside the auth-exempt prefix without an explicit guard. |

**Data input → output.**

| Direction | Field / artefact | Type | Validation | Example / measured |
|-----------|-----------------|------|-----------|-------------------|
| in | `include_worker_findings` | boolean | parsed + fail-closed; default `false` | `true` (opt-in) |
| in | the session prefix | string | must match `(worker-findings|worker-verdicts|temp-kb)/<uuid>/` | mandatory, else rejected |
| in | `source` | string | escaped before the `LIKE` clause | the session prefix |
| out | the search result set | rows | the type + prefix predicates are ANDed | the `WORKER_FINDING` corpus becomes reachable |
| out | the backlog metrics | JSON | the on-read class histogram | 15,372 FAILED classified |

**Acceptance criteria covered:** AC-B.10, AC-B.11 — **signed (mechanism)**; AC-B.12 — **signed (CLI half only)**, the HTTP half is DEFERRED.

**UI specifications:** not applicable — the MCP tool schema (`definitions/search.ts`) advertises the flag; the dispatcher enforces it.

**Validation rules:** the flag is enforced in the dispatcher **before any query** and ANDed into the SQL at the engine; the protecting tests are `IncludeWorkerFindings.unit.test.ts` (12) + `IncludeWorkerFindings.it.test.ts` (5) ⇒ 17/17 PASS.

**Error handling:** a malformed flag is rejected (fail-closed); a prefix-less request is rejected; the endpoint of AC-B.12 stays unmounted rather than exposed unauthenticated.

---

#### US-5 — The dedupe is real, not just indexed (`SA4E-468`, AC-B.4 / B.13)

> As a platform operator, I want the duplicate protection **applied to real data** and enforced by the schema so that the same task is not executed twice.

**Use case UC-05 — Hash the live backlog and let the schema block the duplicates.**

| Flow | Steps |
|------|-------|
| **Main** | 1. The operator runs `kb:backlog:hash:plan` (read-only) ⇒ the rows without a hash are listed. 2. The SM approves the APPLY. 3. `kb:backlog:hash:apply` computes and stores the canonical `content_hash` of the live rows (8,666 rows). 4. The partial unique index `UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')` blocks any new duplicate. 5. The duplicate groups are resolved ⇒ `duplicateLiveTasks = 0` on the hashed live population. |
| **Alternative** | **A1 — the row has no hash yet**: the create path computes the hash at insert time, so a new task cannot enter without one. **A2 — a task is outside the scope**: the global residual (**712**) is a documented, explained number (D28) — QA did not re-derive it because that would require re-running the R7 batch = a write. **A3 — the proof of the blocking behaviour**: the `23505` proof comes from a **deliberate duplicate INSERT inside a rolled-back transaction** — never from `pg_indexes`. |
| **Exception** | **E1 — the index is bypassed**: a row with `content_hash = ''` is **excluded** from the partial index (the empty hash is not a dedupe key); such a row is fixed by the R7 batch. **E2 — the APPLY would exceed the scope**: the PLAN output is the gate; the SM approves the scope before the APPLY. **E3 — the row count drifts**: the invariant is quoted from the transcript (`110.590 → 110.590`); QA's live counter later moved to 111.171 because of **other** work — no deletion is attributable to `SA4E-468`. |

**Business rules.**

| ID | Rule |
|----|------|
| BR-31 | The dedupe key is `(entry_id, task_type, content_hash)` and it is enforced by a **partial unique index**, not by application logic only. |
| BR-32 | The index excludes `content_hash = ''` — an empty hash is never a dedupe key. |
| BR-33 | The live duplicates must be **resolved**, not only indexed: `duplicateLiveTasks = 0` on the hashed live population. |
| BR-34 | The blocking proof must be a **real failing INSERT (23505)** in a rolled-back transaction; `pg_indexes` is never the proof. |
| BR-35 | The row-count invariant must hold across the batch — no deletion is attributable to the wave. |

**Data input → output.**

| Direction | Field / artefact | Type | Validation | Example / measured |
|-----------|-----------------|------|-----------|-------------------|
| in | `pending_tasks` (live rows) | rows | the scope is hashed by the R7 batch | 8,666 live rows hashed |
| out | `content_hash` | sha256 string | sha256 of the canonical content | present on 8,666 live rows |
| out | the partial unique index | DDL | `UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')` | re-verified by QA |
| out | `duplicateLiveTasks` | number | `= 0` | **0** (scope residual 0; the global residual 712 is explained) |
| out | the blocking behaviour | error code | the real PostgreSQL `23505` | proved in a rolled-back transaction |

**Acceptance criteria covered:** AC-B.4, AC-B.13 — **signed** (AC-B.13 with 2 noted residuals: the scope residual and the `23505` proof were not re-executed by QA).

**UI specifications:** not applicable — CLI (`kb:backlog:hash:plan|:apply`).

**Validation rules:** the hash must be computed from the canonical content; the index predicate excludes the empty hash; the PLAN is the scope gate.

**Error handling:** a hash computation failure leaves the row unhashed (never a wrong hash); the duplicate INSERT fails with `23505` instead of silently duplicating the work.

---

### 2.4 Acceptance criteria — verbatim requirement + business interpretation

> The authoritative AC wording is the Jira issue (`SA4E-467` / `SA4E-468`); the rows below quote the requirement text as documented in the wave TDDs (`SA4E-467/TDD.md` v3.3 §15, `SA4E-468/TDD.md` v1.4 §19) and add the business interpretation. See §8.1 for the AC → test → evidence traceability.

**AC-A — `SA4E-467` (12 AC, all signed).**

| AC | Requirement (as documented in TDD 467 §15) | Business interpretation | Status |
|----|--------------------------------------|------------------------|--------|
| AC-A.1 | Migrate the 2,591 legacy vectors into the vector store, carrying the model, the dimensions and a content hash; report the migrated / skipped / mismatched counts with a concrete reason | Every KB vector becomes a governed asset: it knows which model produced it and why a row was left out | ✅ SIGNED |
| AC-A.1b | The corpus ends in **one vector space**: 0 stale, 2,591 searchable, 1 distinct model, 0 hash vectors in `embedding` | Two incompatible spaces in one table make every distance meaningless — the corpus must be homogeneous before any ANN measurement | ✅ SIGNED |
| AC-A.1c | The **text-drift rate of the migrated rows is measured and reported** (`legacy_text_drift_rate`, whole 2,010 population, cosine < 0,95, exposed in `GET /api/v1/kb/vector/stats`) — **REPORTING-ONLY, never blocks** | The KB carries a 4-month ingest history; the drift is a fact to publish, not a defect to fail on | ✅ SIGNED |
| AC-A.2 | Drain the 244 `VECTOR_EMBEDDING` backlog tasks | The vector queue is empty and every remaining row is dead-lettered with a reason (the 581 stale rows are a **separate** scope = AC-A.1b) | ✅ SIGNED |
| AC-A.3 | Use pgvector with an HNSW ANN index and **actually read through it** (charter criteria C-A.3-1…4) | An index that exists but is never read is a false promise — the real query shape must show the index scan | ✅ SIGNED |
| AC-A.4 | Measure p95 on a corpus of >= 10,000 chunks | The speed-up must be proven on a corpus big enough for the planner to choose the index (gates G-1…G-3 first) | ✅ SIGNED |
| AC-A.5 | Keep the quality of the ANN results close to the exact scan (recall) | Approximation is acceptable only if the answer set stays the same: `recall@10 >= 0,95` against the exact-scan ground truth | ✅ SIGNED |
| AC-A.6 | If the ANN path is unavailable, degrade gracefully **and warn** — never fail silently | A degraded vector path must be visible in the health surface, not hidden behind a fallback | ✅ SIGNED |
| AC-A.7 | A dimension or model mismatch must be skipped and logged, not break the query | One bad row must never take the search down; the skip must be counted and observable | ✅ SIGNED |
| AC-A.8 | The migration must be idempotent — running it twice changes nothing | Re-running a migration must not duplicate, mutate or corrupt the corpus | ✅ SIGNED |
| AC-A.9 | SQLite keeps the same logical behaviour (no pgvector dependency) | The local/dev engine must not diverge logically from prod (same columns, same semantics, same top-k set) | ✅ SIGNED |
| AC-A.10 | Unit + integration tests executed against a **real engine** (no mocked DB) | A mocked pgvector proves nothing about the distance arithmetic — the tests must hit a real PG with pgvector | ✅ SIGNED |

**AC-B — `SA4E-468` (13 AC: 12 signed, 1 not signed by design + 1 half DEFERRED).**

| AC | Requirement (as documented in TDD 468 §19) | Business interpretation | Status |
|----|--------------------------------------|------------------------|--------|
| AC-B.1 | Classify every failed task by its error, with an actionable verdict | A failure without a verdict is invisible work; every failure must say what to do next | ✅ SIGNED (mechanism) |
| AC-B.2 | Fix the **root cause** of the context overflow (the estimator + the routing), not the symptom | The overflow must be prevented at the estimator/budget/routing level, not by dropping the task | ✅ SIGNED (mechanism only) |
| AC-B.3 | Do **not** delete the failure rows | The backlog is business data: a terminal row is dead-lettered and kept for audit | ✅ SIGNED |
| AC-B.4 | Dedupe on `(entry_id, task_type, content_hash)` | The same work must never be queued twice — enforced by the schema | ✅ SIGNED (scope) |
| AC-B.5 | A real backoff (delay + jitter) + a backoff metric | Retries must be spaced out, otherwise a failing provider is hammered | ✅ SIGNED (curve + claim gate; the metric names are `Designed`) |
| AC-B.6 | A dead-letter mechanism that **keeps the row** | Terminal failures need an explicit state, not a deletion | ✅ SIGNED |
| AC-B.7 | Drain the backlog (the runner manages the **queue**) | The backlog must become manageable and reportable without an uncontrolled LLM burst | ✅ SIGNED (runner + report shape) |
| AC-B.8 | Do **not** drain the tasks owned by `SA4E-467` | Story ownership is a hard boundary in a shared queue | ✅ SIGNED |
| AC-B.9 | A target threshold for the backlog (`PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates`) | A numeric exit criterion for the backlog — but it is a **proposal for the SM**, not a wave deliverable | ⛔ **NOT SIGNED** (`Designed`) |
| AC-B.10 | An explicit `include_worker_findings` flag, default = the old behaviour | 82,7 % of the corpus must become reachable **without** changing the default behaviour | ✅ SIGNED (mechanism) |
| AC-B.11 | Session isolation is not relaxed | Visibility must never become a cross-tenant leak | ✅ SIGNED (mechanism) |
| AC-B.12 | A metric CLI + an endpoint (`kb:backlog:metrics` + `GET /api/v1/enrichment/backlog-metrics`) | The backlog must be measurable; the shipped surface of this wave is the **CLI** | ✅ SIGNED (CLI only) · HTTP half **DEFERRED** |
| AC-B.13 | The dedupe is **real, not just indexed** — the live duplicates are resolved, the live rows carry a hash, the partial unique index actually blocks a duplicate | An index alone does not de-duplicate data — the live data must actually be hashed and cleaned | ✅ SIGNED (2 residuals noted) |

| AC | Requirement | Business interpretation | Status |
|----|------------|------------------------|--------|
| AC-A.1.8 / AC1.8 (web ingest) | Not an AC of TDD 467 §15 — a **conditional** AC of `SA4E-460` (`IMPLEMENTATION_PLAN.md:197`) | The web-ingest variant belongs to the chunking story, not to the vector-store migration | ⛔ **NOT SIGNED — backlog → Wave 1** |
---

## 3. Dependencies

| Dependency | Type | Related ticket | Description |
|------------|------|----------------|-------------|
| ONNX MiniLM 384-dim backend | External model | `SA4E-467` | The embedding model is the contract between the index and the query; the benchmark seed must use the **real** backend |
| PostgreSQL 16.13 + pgvector 0.8.2 | Infrastructure | `SA4E-467` | The ANN index and the SQLite/PG parity gate need the identical engine version (UAT lives inside the prod instance) |
| UAT instance `sa4e_db_uat` | Infrastructure | `SA4E-467`, `SA4E-468` | The only writable environment of the wave; prod `sa4e_db` stays ZERO-WRITE |
| Validated backup + maintenance window + notice | Operational | `SA4E-459` | Mandatory before the prod DDL / backfill / REINDEX (`DPG.md` W1–W7) |
| User deploy approval | Governance | `SA4E-459` | No prod vector/KB write before the explicit final approval |
| The chunk identity (`chunk_id`) | System | `SA4E-460` (Wave 1) | The Phase-3 citation contract and the doc-graph edges need a chunk id — not delivered by this wave |
| The hardening layer (masking, scope predicate, audit actor) | Compliance | `SA4E-463` (Wave 1') | **B-19 / B-20 / B-22** are AC conditions of Waves 1/2 and are **not** closed by this wave |
| The hybrid retrieval leg | System | `SA4E-461` (Wave 2) | Consumes the searchable corpus produced here; the ANN path must exist before the vector leg is fused |
| The MCP server restart | Environment | `SA4E-468` | The IDE-hosted MCP instance still advertises the pre-468 schema ⇒ the live transcript for E-6…E-9 cannot be captured (Q-D-7 / O-3) |

---

## 4. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / product owner | Duc Nguyen Minh | Owns the epic scope, the wave order and the deploy approval | Jira reporter (all tickets) |
| Scrum Master / release owner | SM (KB-RAG-PIPELINE) | Coordinates the wave, gates the PLAN → APPLY pairs, owns `STATUS.json` / `RUN-LOG.md` | `documents/SA4E-467/STATUS.json` |
| Business Analyst | BA Agent | This wave BRD, the AC traceability and the open-condition register | This document |
| Technical Architect | TA agent | FSD enrichment (467 + 468), the AC-B sign-off conditions | TDD 468 v1.4 §19 |
| Solution Architect | SA agent | TDD 467 v3.3 / TDD 468 v1.4, the drift-invariant criterion V-6′, the F-M2 closure | TDD artefacts |
| Developer | DEV agent | The implementation slices (`159a1f66`, `09b1c7a7`, `49718655`, `9d9d9725`) | Git history |
| QA | QA agent | Independent gate re-execution, TEST-REPORT, the AC sign-off, the evidence admissibility rule | `documents/SA4E-467/TEST-REPORT.md` |
| Security | Security agent | SECURITY-REVIEW / SECURITY-ASSESSMENT, conditions C1–C6, findings B-13…B-22 | `documents/SA4E-467/SECURITY-REVIEW.md` (`c15ef45f`) |
| DevOps | DevOps agent | DPG, RLN, the prod runbook, the reconciliation of O-1 | `documents/SA4E-459/DPG.md` + `RLN.md` (`78ad4aaf`) |
| Operations / DBA | Platform team | Executes the prod plan/apply under the approved window | `DPG.md` W1–W7 |

---

## 5. Risks and Assumptions

### 5.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR-1 | **O-1 — a production schema change already reached prod through the application boot path**: prod `pending_tasks` carries the 20 columns of migration 009 with **69.400** rows holding a `content_hash`, while prod `knowledge_vectors` is still pre-467 (6 columns, 0 rows, 0 HNSW) | Medium | High | Security verdict **CONDITIONAL PASS** (SEC-467-01 = MAJOR): the data outcome is benign (additive, idempotent, hash-only, 0 data loss) but the **release gate was bypassed** → conditions **C1 + C2** before the next prod boot; the DPG/RLN narrative must be reconciled with the measured prod state before the deploy approval |
| WR-2 | **The prod vector path does not exist yet** (`knowledge_vectors` = 0 rows, 0 HNSW) ⇒ the prod ANN path is still unproven | Medium | Low | Prod stays ZERO-WRITE until the User approves the final deploy; the runbook (DDL → backfill → build/REINDEX HNSW → ANALYZE) is already written with a mandatory REINDEX after the backfill |
| WR-3 | **`SA4E-468` is signed at the mechanism level only** — with the `context_overflow` knob OFF there were **0 LLM calls** and the **14,886** overflow rows are **not re-queued** | Medium | High | The limitation is stated in this BRD, in the TEST-REPORT and in the epic BRD; the worker UAT is the first carry-over item of the next wave |
| WR-4 | **UAT `pending_tasks` = 111.171** (PENDING 9,134 / COMPLETED 86,665 / FAILED 15,372) ⇒ re-enabling the knob without a rate limit could trigger an uncontrolled LLM burst | High | Medium | The drain runner never claims or dispatches an LLM task; any knob-ON run needs an explicit SM approval, a bounded batch and a token budget |
| WR-5 | **The text drift is 839 / 2.010 = 41,74 %** ⇒ the corpus is homogeneous in *space* but not in *text* ⇒ recall depends on the space, and a future re-ingest moves the baseline | Medium | Medium | The drift is **reporting-only** (AC-A.1c, V-6′ PASS, never a gate); the pinned population and the threshold 0,95 are frozen in the artefact contract |
| WR-6 | **B-12 / B-14 — the code indexer stalls** (`index_file_status` 7.850 PENDING / 47 INDEXED / 1 FAILED; a full reindex is interrupted after 10 min and two `DELETE` statements hold locks; no watchdog) ⇒ the index is stale and may mislead SA/TA/QA | Medium | High | Pre-existing (not a 459/467/468 regression) and **not blocking** AC-A/AC-B; the C-1 code slice is already fresh (4/4 SHA-256 match); a dedicated indexer ticket with a watchdog TTL is required |
| WR-7 | **B-5 / Q-D-7 / O-3 — the live MCP instances are stale builds** ⇒ the `include_worker_findings` flag cannot be exercised at the MCP level by the agents | Low | High | The gate is code-verified (dispatcher → engine → SQL) and covered by 17/17 tests; the SM/DEV restart the IDE-hosted MCP server before the next wave relies on the flag |
| WR-8 | **B-9 (Q-D-3 / O-6) — TDD 467 names a non-existent npm alias** (`kb:vector:check-suite`); the real entry point is `node scripts/kb-vector-store/check-suite-467.mjs` | Low | Medium | An operator following the TDD would run a failing command → the SA corrects the TDD/runbook in the next wave |
| WR-9 | **B-11 / O-4 — the repo-wide `npm run test:unit` is not green** (3 failures outside the 467/468 diff: `repo-map-service` wall-clock budget, `per-tool-base-dir` `drawio_export_png` timeout, …) ⇒ a noisy global CI signal could be misread as a wave regression | Low | Medium | Both pass in isolation; the wave's own gate is 254/254 + 314/314 with 0 failed / 0 skipped; the flakes are fixed in their owning tickets |
| WR-10 | **B-7 — a leftover integration-test schema** in UAT (`sa4e_467_it_44520_53494`, 12.000 `knowledge_vectors` + 12.000 `knowledge_entries` rows) pollutes the UAT | Low | Medium | The measured corpus (14,835, `public` schema) is unaffected; the cleanup needs a fresh UAT backup and DEV confirmation before `DROP SCHEMA … CASCADE` — never on prod |
| WR-11 | **B-15 — `KB_VECTOR_LIMIT` has 3 meanings** ⇒ `migrate` is unbounded by default and can exceed the prod scope | Medium | Medium | The prod command must set `--limit` explicitly (Go-Live checklist); the knob must be split and made bounded by default |
| WR-12 | **B-16 — raw upstream errors are persisted (max 411 kB) and HTTP 500 returns the raw `err.message`** ⇒ internal detail leaks | Medium | Medium | Redact + truncate before persisting; return a stable message and keep the detail in the log only |

### 5.2 Assumptions

- The User grants the final deploy approval before any prod vector/KB write; until then the waves only run on `sa4e_db_uat`.
- PostgreSQL 16.13 + pgvector 0.8.2 stay identical on UAT and prod (the parity precondition of AC-A.9).
- The ONNX MiniLM 384-dim backend remains the embedding contract; changing it forces a mandatory reindex.
- The `context_overflow` knob stays OFF until the SM approves a bounded worker UAT.
- The `VECTOR_EMBEDDING` queue remains owned by `SA4E-467`; `SA4E-468` never touches it.
- The existing MCP tool contract (19 tools), the loop-guard, the AntiLoopGuards, the CircuitBreaker and the token budget are not modified by this wave.
- The canonical evidence set stays the 7 artefacts of commit `ac3b0db8`; a WIP capture of another session is never cited as canonical.

---

## 6. Non-Functional Requirements

| Category | Requirement | Details / measured |
|----------|-------------|--------------------|
| Performance | The ANN path must beat the exact scan | `ratio_net >= 5x` (bootstrap CI lower `>= 4,0x`) — **measured 9,98** (CI lower 8,57) |
| Performance | Server-side latency is a co-primary metric | `ratio_server >= 5x` — **measured 19,14** (`serverPassed = true`) |
| Quality | Recall against the exact scan | `recall@10 >= 0,95` over 200 held-out queries — **measured 0,988 @ ef=80** (sweep 0,9515 / 0,988 / 0,994 / 0,9985) |
| Quality | Homogeneous corpus | only ONNX vectors in the measured corpus: `distinct_models = 1`, `stale = 0`, `hash_rows_in_onnx_column = 0` |
| Availability | Graceful degradation | an unavailable ANN path ⇒ `degraded: true` + a `fallback: exact_scan` warn + a visible `/health` report — never a silent failure |
| Scalability | Corpus size for the measurement | the benchmark runs on >= 10,000 rows (14,835 = 2,835 real + 12,000 seeded); the escape clause for a < 5x result is the 100,000-chunk UAT alternative |
| Scalability | Backlog volume | the UAT backlog is 111,171 tasks / 15,372 failures; any drain must be batched, bounded and observable |
| Security | Secret protection | PII/credentials must be masked before embedding — **B-19 is an AC condition of Wave 1** (the masking stack exists but is **not wired**) |
| Security | Tenant isolation | the vector path must keep the session/project isolation — **B-20 is an AC condition of Wave 2** (the scope predicate is not yet on the vector read path) |
| Security | Auditability | every INGEST / SEARCH / ANSWER / CITATION event needs `entry_id` + project + **actor** — **B-22 is an AC condition of Wave 1** (`agent_name` is NULL 100 %) |
| Security | Auth-exempt route prefix | `/api/v1/enrich` is auth-exempt ⇒ implementing the AC-B.12 endpoint needs an explicit route guard and a narrowing of the exemption (**B-21**, condition C5) |
| Data integrity | No row deletion | the enrichment path issues no `DELETE`; a terminal row is dead-lettered and retained (AC-B.3) |
| Data integrity | Idempotency | re-running the migration changes nothing (same counts, same checksum); re-running the drain on a clean backlog is a no-op |
| Data integrity | Provenance | every vector carries model, dimensions, content hash, backend kind, source and provenance source |
| Observability | Health & metrics | `/api/v1/kb/vector/health` (mode, annAvailable, degraded_total, breaker state), `/api/v1/kb/vector/stats` (population, drift block, provenance counters) + the backlog metrics CLI |
| Compatibility | Dual-engine parity | SQLite keeps the same logical behaviour (`mode = exact_scan_fallback`) and returns the same top-k set with a documented `1e-6` tie tolerance |
| Testability | Real engine only | the integration layer uses the real adapter, the real Hono route factory and the real schema DDL — the DB is not mocked; the UAT suite refuses any DB other than `sa4e_db_uat` |
| Governance | Release discipline | no version bump, no tag, no merge, no push, no VSIX publish; the release stays `1.56.0` |

---

## 7. Related Tickets

| Ticket key | Summary | Status | Relationship to this wave |
|------------|---------|--------|---------------------------|
| `SA4E-459` | KB RAG Pipeline epic | In Progress | Parent epic — the wave map and the metric definitions live in `documents/SA4E-459/BRD.md` |
| `SA4E-467` | KB Vector Store v2 | In Progress | **Wave 0' — owner of AC-A.1…A.10** |
| `SA4E-468` | KB Enrichment Backlog Drain + Corpus Visibility Audit | In Progress | **Wave 0' — owner of AC-B.1…B.13** |
| `SA4E-460` | Document Chunking + Metadata + Per-Chunk Embedding | To Do | Wave 1 — the carrier of the conditional AC-A.1.8 / AC1.8 (web ingest) and of **B-19** |
| `SA4E-463` | Anti-Hack Hardening | To Do | Wave 1' — the carrier of **B-22** (audit actor) and the gate for Phase 5/6 |
| `SA4E-461` | Hybrid Retrieval (RRF) | To Do | Wave 2 — consumes the searchable corpus; **B-20** is an AC condition of this wave |
| `SA4E-475` … `SA4E-477` | F-9 consumer / write-path follow-ups | In Progress | Adjacent work on the same KB surfaces; the 4 remaining consumers are tracked in `STATUS.json` |
---

## 8. Appendix

### 8.1 Traceability matrix — AC → source → wave document → test → evidence → sign status

> Evidence paths are relative to `documents/SA4E-467/`. The **canonical** evidence set is the 7 artefacts of commit **`ac3b0db8`**.

| AC | Source requirement | Wave document | Test / gate (executed by QA) | Evidence file | Sign status |
|----|-------------------|---------------|------------------------------|---------------|--------------|
| AC-A.1 (migrate + provenance) | Jira `SA4E-467` / TDD 467 §15 | BRD §2.3 US-1 · FSD 467 · TDD 467 §4.2–§4.8 | G-1 `vector-migrate.it.test.ts` · `provenance.test.ts` | `evidence/kb-vector-migrate-apply.report.json` + the read-only UAT probe | ✅ SIGNED |
| AC-A.1b (one vector space) | Jira `SA4E-467` / TDD 467 §15 | BRD §2.3 US-1 · FSD 467 · TDD 467 §4.6.5 · §7.2a | G-1 `vector-store.test.ts` · `vector-search.test.ts` | `evidence/kb-vector-verify.report.json` (OFF-5) + the UAT probe | ✅ SIGNED |
| AC-A.1c (drift measured = 41,74 %) | Jira `SA4E-467` / TDD 467 §15 (SM-chartered) | BRD §2.3 US-1 · BR-01…BR-06 | G-2 `verify-drift-population-contract.test.ts` · `verify-v6prime.test.ts` | `evidence/kb-vector-drift.json` + both verify artefacts | ✅ SIGNED |
| AC-A.2 (drain 244) | Jira `SA4E-467` / TDD 467 §15 §11 | BRD §2.3 US-1 · BR-07 | G-1 `vector-drain.test.ts` · `drain-scope.test.ts` | the UAT provenance split + the drain PLAN artefact (`candidates=244`) | ✅ SIGNED |
| AC-A.3 / C-A.3-1…4 (HNSW really read) | Jira `SA4E-467` / TDD 467 §15 + §15.1a | BRD §2.3 US-2 · BR-10 | G-1 `ann-plan-evidence.test.ts` · `kb-ann-search.it.test.ts` | `evidence/kb-vector-real-shape-explain.report.json` + the benchmark EXPLAIN + the UAT index catalogue | ✅ SIGNED |
| AC-A.4 (p95 on >= 10k) | Jira `SA4E-467` / TDD 467 §15 §9.3 | BRD §2.3 US-2 · BR-11 | G-1 `benchmark-protocol.test.ts` · `benchmark-plan.test.ts` | `evidence/kb-vector-benchmark-apply.report.json` (OFF-1) | ✅ SIGNED |
| AC-A.5 (recall@10) | Jira `SA4E-467` / TDD 467 §15 §9.3 | BRD §2.3 US-2 · BR-12 | G-1 `benchmark-recall.test.ts` | the same benchmark artefact (`recall.sweep`) | ✅ SIGNED |
| AC-A.6 (graceful degradation) | Jira `SA4E-467` / TDD 467 §15 §5.5 | BRD §2.3 US-2 · BR-13 | G-1 `sa4e-467-kb-vector.it.test.ts` (the SQLite fallback case) + `backend/tests/e2e/kb-vector-store.e2e.test.ts` | the SQLite fallback suite + `kb-vector-stats.ts` | ✅ SIGNED |
| AC-A.7 (mismatch skip + log) | Jira `SA4E-467` / TDD 467 §15 §4.6 | BRD §2.3 US-1 · BR-08 | G-1 `kb-vector-model-space-paths.it.test.ts` (5) · `kb-vector-write-guards.it.test.ts` (6) · `model-space-guard.test.ts` (6) | the model-space / write-guard suites + the verify checks V-1d / V-2 / V-9 | ✅ SIGNED |
| AC-A.8 (idempotent migration) | Jira `SA4E-467` / TDD 467 §15 §4.8.2 | BRD §2.3 US-1 · BR-09 | G-1 `vector-migrate.it.test.ts` | `evidence/kb-vector-migrate-reapply-after-rollback.log` + `evidence/kb-vector-rollback-drill-d2a.json` | ✅ SIGNED |
| AC-A.9 (SQLite parity) | Jira `SA4E-467` / TDD 467 §15 §13.4 E-3 | BRD §2.3 US-2 · BR-14 · BR-15 | G-1 `sa4e-467-kb-vector.it.test.ts` (real SQLite + real Hono) + the e2e suite | the real-SQLite integration suite | ✅ SIGNED |
| AC-A.10 (tests on a real engine) | Jira `SA4E-467` / TDD 467 §15 §13 | BRD §2.3 US-2 · BR-16 · BR-17 | G-1 (28 suites · 254/254) + G-2 (36 files · 314 tests) + `sa4e-467-kb-vector-uat.it.test.ts` | `evidence/kb-vector-suite-467.report.json` (`measuredAt 2026-12-17T18:52:09.008Z`) | ✅ SIGNED |
| AC-B.1 (error classification) | Jira `SA4E-468` / TDD 468 §19 | BRD §2.3 US-3 · BR-18 | the shipped classifier `decideDeadLetter` + the on-read histogram | `task-queue/dead-letter.ts` + migration 009 + the UAT class counts | ✅ SIGNED (mechanism) |
| AC-B.2 (context-overflow root cause) | Jira `SA4E-468` / TDD 468 §19 §5 | BRD §2.3 US-3 · BR-19 | the knob proof (PLAN, read-only) | `documents/KB-RAG-PIPELINE/RUN-LOG.md:2863` (15.040 / 14.886 / 154 / **0 LLM**) | ✅ SIGNED (mechanism only) |
| AC-B.3 (no deletion) | Jira `SA4E-468` / TDD 468 §19 §6 | BRD §2.3 US-3 · BR-20 | the QA code scan of every `backend/scripts/kb-backlog/**/*.mjs` | 0 `DELETE FROM` + the 70 retained dead-lettered rows | ✅ SIGNED |
| AC-B.4 (dedupe on the canonical hash) | Jira `SA4E-468` / TDD 468 §19 §7.1 | BRD §2.3 US-5 · BR-31 · BR-32 | the read-only UAT probe (`information_schema`, `pg_indexes`, `COUNT(*)`) | the index definition + 8.666 hashed rows + 0 duplicate groups | ✅ SIGNED (scope) |
| AC-B.5 (backoff) | Jira `SA4E-468` / TDD 468 §19 §7.2 | BRD §2.3 US-3 · BR-21 | the claim-gate code + the UAT index | `next_attempt_at` + `idx_pending_tasks_next_attempt` + 49 live rows in a backoff window | ✅ SIGNED (curve + claim gate) |
| AC-B.6 (dead-letter keeps the row) | Jira `SA4E-468` / TDD 468 §19 §7.3 | BRD §2.3 US-3 · BR-22 | `markDeadLettered` + the UAT probe | the 70 retained rows (49 / 20 / 1) | ✅ SIGNED |
| AC-B.7 (bounded drain runner) | Jira `SA4E-468` / TDD 468 §19 §8 | BRD §2.3 US-3 · BR-23 · BR-25 | the UAT drain run (0 mutation, 0 LLM) | `backlog-drain.ts` + the shipped report shape + the RUN-LOG | ✅ SIGNED (runner) |
| AC-B.8 (467 tasks untouched) | Jira `SA4E-468` / TDD 468 §19 §8.1 · I-11 | BRD §2.3 US-3 · BR-24 | the `BACKLOG_TASK_TYPES` filter + the UAT probe | the `VECTOR_EMBEDDING` queue (3.416 COMPLETED / 0 PENDING) | ✅ SIGNED |
| AC-B.9 (target threshold) | Jira `SA4E-468` / TDD 468 §19 §8.5–§8.6 (Q-1) | BRD §8.2 (open items) | — | TDD §8.5 (a proposal for the SM) | ⛔ **NOT SIGNED** (`Designed`) |
| AC-B.10 (the opt-in flag) | Jira `SA4E-468` / TDD 468 §19 (v1.4) | BRD §2.3 US-4 · BR-26 | the 17 protecting tests (E-6…E-9, IM-3) | DEV `09b1c7a7` + 17/17 tests (the live MCP transcript is blocked by Q-D-7) | ✅ SIGNED (mechanism) |
| AC-B.11 (session isolation) | Jira `SA4E-468` / TDD 468 §19 (v1.4) | BRD §2.3 US-4 · BR-27…BR-29 | the same 17 tests + the escaped ANDed `LIKE` | DEV `09b1c7a7` + the IM-3 leak test | ✅ SIGNED (mechanism) |
| AC-B.12 (metric CLI + endpoint) | Jira `SA4E-468` / TDD 468 §19 §11 (amended v1.2) | BRD §2.3 US-4 · BR-30 · §8.2 | the npm aliases + the route-caller grep | the shipped CLI (`kb:backlog:metrics`, `drain:plan|apply`, `requeue:plan|apply`, `hash:plan|apply`) | ✅ SIGNED (CLI only) · HTTP **DEFERRED** |
| AC-B.13 (the R7 dedupe batch, AC-B.13.1…5) | Jira `SA4E-468` / TDD 468 §7.4.5 | BRD §2.3 US-5 · BR-33…BR-35 | the read-only UAT probe + the TDD §7.4.5 transcript | the index + 0 duplicates + the `23505` transcript (the row-count invariant `110.590 → 110.590`) | ✅ SIGNED (2 residuals noted) |
| AC-A.1.8 / AC1.8 (web ingest) | `SA4E-460` `IMPLEMENTATION_PLAN.md:197` | BRD §8.2 (backlog) | — (not in Wave 0') | — | ⛔ **NOT SIGNED → backlog (Wave 1)** |
| D33-1 … D33-11 | TDD 467 §4.8.3.2 | BRD §1.1 W-O1 / §2.3 US-1 | the line-by-line code inspection + G-2 | the shipped code at HEAD | ✅ 11/11 |
| The prod zero-write invariant (467) | the Wave 0' charter | BRD §8.4 K1 | G-0 (the read-only prod probe) | prod: 0 rows / 6 legacy columns / 0 HNSW | ✅ (see O-1 for `pending_tasks`) |
| The canonical-artefact freshness | the Wave 0' charter | BRD §8.5 | G-1 + the SM verifier `sm-verify-c2.cjs` | the 7 re-issued artefacts (commit `ac3b0db8`) | ✅ |

**Coverage summary.** 25 AC in scope (12 AC-A + 13 AC-B) + the conditional AC-A.1.8 = **24 SIGNED**, **1 NOT SIGNED by design** (AC-B.9) and **1 half DEFERRED** (the HTTP half of AC-B.12). The AC-B rows are signed at the **mechanism** level — the outcome of AC-B.2 (the 14,886 re-enriched rows) is explicitly **not** claimed.

### 8.2 Acceptance criteria not signed + open conditions

| Item | State | Reason | Owner / next step |
|------|-------|--------|-------------------|
| **AC-B.9** (backlog target threshold) | **NOT SIGNED** — `Designed` | The threshold `PENDING <= 100 AND 0 non-terminal FAILED AND 0 context_overflow AND 0 duplicates` is a **proposal for the SM** (TDD §8.5, Q-1), not a wave deliverable; the current UAT snapshot (PENDING 9.134) is far above it | **SM** decides the threshold before the next wave |
| **AC-B.12 — the HTTP half** (`GET /api/v1/enrichment/backlog-metrics`) | **DEFERRED** | `collectBacklogMetrics` has **no route caller** (TDD §11.3, F-m12); only the CLI ships in this wave | DEV + SA in a later wave; **condition C5** + **B-21** (the `/api/v1/enrich` prefix is auth-exempt ⇒ an explicit route guard and a narrowing of the exemption are mandatory) |
| **AC-A.1.8 / AC1.8** (web ingest) | **NOT SIGNED — backlog → Wave 1** | It is a **conditional AC of `SA4E-460`**, not an AC of TDD 467 §15; web ingest is not part of Wave 0' | `SA4E-460` (Wave 1) |
| **AC-B.2 outcome** (the 14.886 `context_overflow` rows re-enriched) | **MECHANISM ONLY** | The `context_overflow` knob is **OFF** ⇒ the drain issued **0 LLM calls** and the rows were **not** re-queued; the worker UAT was not run (the User's decision) | The worker UAT is the first carry-over item of the next wave |
| **O-1 / SEC-467-01** (a prod schema change via the boot path) | **MAJOR — tracked, not a blocker** | Prod `pending_tasks` already carries the 20 columns of migration 009 with **69.400** hashed rows, while `knowledge_vectors` is still pre-467 (6 columns, 0 rows, 0 HNSW); the DDL/backfill/REINDEX of 467 has **not** run on prod. The data outcome is benign (additive, idempotent, hash-only, 0 data loss) but the **release gate was bypassed** | **SM/DevOps**: reconcile the DPG/RLN with the measured prod state before the deploy approval; **conditions C1 + C2** before the next prod boot |
| **SEC-467-04 / SEC-467-07** | **Open — conditional on the next wave** | Must be closed before a route exposes the vector search path / before the AC-B.12 endpoint is implemented | DEV + SA (conditions C4, C5) |
| **Q-D-3 (B-9 / O-6)** | **OPEN (non-blocking)** | TDD 467 names a non-existent npm alias (`kb:vector:check-suite`); the real entry point is `node scripts/kb-vector-store/check-suite-467.mjs` | **SA** corrects the TDD/runbook |
| **Q-D-4** | **OPEN as a scope note** | The prod deploy of 467/468 is **not** a zero-write deploy: the prod columns/indices are added by the migration — partly realised on prod (O-1) | **SM/DevOps**: the prod rollout still needs the backup + maintenance window + notice |
| **Q-D-7 / O-3 (B-5)** | **OPEN (evidence gap, non-blocking)** | The IDE-hosted MCP instances advertise the **pre-468** `mem_search` schema (no `include_worker_findings`) ⇒ the live MCP transcript for E-6…E-9 cannot be captured; the mechanism is code-verified + covered by 17/17 tests | **SM/DEV** restart the IDE-hosted MCP server |
| **B-19 / B-20 / B-22** | **AC conditions of the later waves** | **B-19** — the masking stack (`PiiDetector` / `CredentialDetector`) exists but is **not wired** into the embed/enrich payload ⇒ **AC1.7 of Wave 1 would FAIL** without it. **B-20** — the vector read path has no `project_id`/scope predicate ⇒ a potential BOLA when the search path is exposed (**AC condition of Wave 2**, security condition C4). **B-22** — the audit trail has **no actor** (`agent_name` NULL 100 %) and `search_log` is empty ⇒ **AC4.8 of Wave 1** would FAIL without it | **SA + DEV + DevOps** in Waves 1/2 |
| **B-12 / B-14** | **OPEN (not blocking AC-A/AC-B)** | The code indexer stalls (7.850 PENDING / 47 INDEXED / 1 FAILED; a full reindex is interrupted after 10 min; no watchdog) | A dedicated indexer ticket with a watchdog TTL |
| **B-15 / B-16 / B-17 / B-18** | **OPEN (MINOR)** | `KB_VECTOR_LIMIT` is unbounded by default for `migrate`; raw upstream errors are persisted (max 411 kB) and HTTP 500 returns the raw message; 2 clickjacking layers are missing + `unsafe-eval` + 2 CDN; `tar` 7.5.23 has a HIGH audit | DEV + DevOps per the owner column of `BACKLOG-MINOR.md` |

### 8.3 Success metrics (the epic definitions — measured for this wave)

| # | Metric (definition from the epic BRD §8.2) | Target | Measured — Wave 0' |
|---|----------------------------------------|--------|-------------------|
| M1 | Legacy vectors migrated with full provenance (`scanned = migrated + skipped + mismatch`, a reason per skip) | 100 % with provenance | **2.591 = 2.010 + 581 (`hash_backend_signature_not_comparable`) + 0 mismatch** |
| M2 | Rows searchable in one vector space (`stale`, `hash_in_onnx`, `distinct_models`) | 0 / 0 / 1 | **stale 0 · hash_in_onnx 0 · distinct_models 1** (2,835 UAT rows) |
| M3 | ANN speed-up (net) | >= 5x | **9,98** (CI lower 8,57; `weakResult = false`) |
| M4 | ANN speed-up (server-side, co-primary) | >= 5x | **19,14** (`serverPassed = true`) |
| M5 | Recall@10 vs the exact-scan ground truth (200 held-out queries) | >= 0,95 | **0,988 @ ef=80** (sweep 0,9515 / 0,988 / 0,994 / 0,9985) |
| M6 | The index is actually used (`EXPLAIN` of the real query shape with the JOIN, >= 10k rows) | `usesIndex = true` | **hasJoin true · usesIndex true · usesSeqScan false** on the 14,835-row corpus |
| M7 | Drift rate (reporting-only, cosine < 0,95 over the pinned population) | reported, never a gate | **839 / 2.010 = 41,74 %** (p05 0,362802 · p50 0,994678 · threshold 0,95) |
| M8 | No-silent-skip gate | 0 failed / 0 skipped | **28 suites · 254/254/0/0** + G-2 **36 files / 314 tests** (`measuredAt 2026-12-17T18:52:09.008Z`) |
| M9 | Backlog classification coverage (a verdict per failed row) | 100 % | **15.372 classified** (70 persisted + 15.302 on read) |
| M10 | No data loss (deleted rows) | 0 | **0** — the 70 dead-lettered rows are retained |
| M11 | Duplicate live tasks | 0 | **0** on the 8.666 hashed live rows (the global residual 712 is explained — D28) |
| M12 | LLM safety of the drain (LLM calls issued by the runner) | 0 unless approved | **0** with the knob OFF |

### 8.4 Constraints and governance

| # | Constraint | Source |
|---|-----------|--------|
| K1 | **Prod `sa4e_db` is ZERO-WRITE for vector/KB data** until the User approves the final deploy; the wave ran on `sa4e_db_uat` | `DPG.md` W1–W7, `RLN.md`, the User decision 2026-12-18 |
| K2 | **No version bump** — the release stays **1.56.0**; no tag, merge, push or VSIX publish | `RLN.md`, the User decision 2026-12-18 |
| K3 | Every mutating command follows **PLAN (read-only) → SM gate → APPLY (approved scope only)** | TDD 467 §4.8, `DPG.md` |
| K4 | The prod vector runbook is **DDL → backfill → build/REINDEX HNSW → ANALYZE**, with a mandatory REINDEX after the backfill, a validated backup, a maintenance window and an operational notice | TDD 467 §4.3, `DPG.md` |
| K5 | Security conditions **C1–C6** must be recorded before the production write approval | `SECURITY-REVIEW.md` §10.2 |
| K6 | No `DELETE` in the enrichment path; a terminal row is dead-lettered and retained | TDD 468 §6, AC-B.3 |
| K7 | **1 document set = 1 WAVE** (D44) — this single BRD covers both stories of Wave 0' | The User decision 2026-12-18 |
| K8 | Migration numbering is reserved: `010` belongs to `SA4E-460`; the next free number is `011` | `BACKLOG-MINOR.md` B-1 |

### 8.5 Deviations and data gaps recorded by the BA agent

| # | Deviation | Reason | Handling |
|---|-----------|--------|----------|
| W-D-1 | The AC wording in §2.4 is quoted from the wave **TDDs** (§15 / §19), not re-fetched from Jira in this pass | The Jira fetch was not repeated to keep this single-purpose pass short; the TDD tables declare the Jira wording as authoritative | Every change to an AC must still be reconciled against Jira `SA4E-467` / `SA4E-468` before the next wave's sign-off |
| W-D-2 | The **two diagrams are referenced** with the relative path `../SA4E-459/diagrams/…` instead of a copy under `documents/SA4E-467/diagrams/` | The diagram pair is the canonical epic artefact and was already committed with its PNG exports; duplicating it would create two divergent sources for the same diagram | The links resolve inside the repository; the editable `.drawio` sources are linked next to the PNGs |
| W-D-3 | The `include_worker_findings` **MCP-level live transcript** is missing | The IDE-hosted MCP instances on the QA machine advertise the pre-468 schema (Q-D-7 / O-3) | Signed at the **mechanism** level with 17/17 tests + the code path proof; the transcript is an open item (§8.2) |
| W-D-4 | AC-B.13 is signed **without** a re-execution of the `23505` proof and of the global residual | Both would require a write (a re-run of the R7 batch / a failing INSERT) ⇒ forbidden in the QA round | Signed from the TDD transcript + the re-verified index; the 2 residuals are stated in §8.2 |
| W-D-5 | The AC-B metric **names** of TDD §15.2 are `Designed` and are therefore not part of the signed scope | The curve and the claim gate are shipped; the metric names are not | Tracked in §8.2 |
| W-D-6 | No DOCX export / Jira attachment of this BRD in this pass | The pass is scoped to the BRD (+ the diagram commit); the SM attaches the wave package | The DOCX exporter is available again since B-4/D45 (2026-12-18) |

### 8.6 Glossary

| Term | Definition |
|------|------------|
| ANN | Approximate Nearest Neighbour — the pgvector HNSW index used instead of an exact cosine scan |
| `ratio_net` / `ratio_server` | The measured speed-up of the ANN path over the exact scan, end-to-end and server-side (co-primary) |
| `recall@10` | Share of the 10 expected hits that the ANN path returns against the exact-scan ground truth |
| Drift (`legacy_text_drift_rate`) | Share of the migrated rows whose stored vector is farther than cosine 0,95 from a fresh embedding of the current text — **reporting-only** |
| `content_hash` | sha256 of the entry's **current** text; the re-index / dedupe key (not proof that the vector was produced from that text) |
| `WORKER_FINDING` | The internal finding artefact type (82,7 % of the corpus at the baseline), hidden from the default search |
| Dead-letter | A failed row kept in place, marked with `dead_lettered_at`, excluded from retries — never deleted |
| Backoff (`next_attempt_at`) | The earliest moment a task may be claimed again; the curve is exponential with jitter and a double clamp |
| `23505` | The PostgreSQL `unique_violation` error code — the proof that the partial unique index actually blocks a duplicate |
| PLAN / APPLY | The two-phase discipline of every mutating CLI: PLAN is read-only and reviewable, APPLY runs only after the SM gate |
| OFF-0…OFF-6 | The canonical evidence chain of Wave 0': backup → seed → benchmark → EXPLAIN → cleanup → verify → suite (artefacts re-issued in commit `ac3b0db8`) |
| V-6′ | The drift-invariant verification criterion that replaced the withdrawn hard gate V-6; it passes on the real corpus and never blocks |

### 8.7 Reference documents

| Document | Location |
|----------|----------|
| Epic BRD (wave map, metric definitions) | `documents/SA4E-459/BRD.md` |
| TDD — KB Vector Store v2 (v3.3) | `documents/SA4E-467/TDD.md` (§15, §15.1a) |
| TDD — KB Enrichment Backlog (v1.4) | `documents/SA4E-468/TDD.md` (§19, §7.4.5) |
| QA sign-off report (verdict APPROVED, 24 AC signed) | `documents/SA4E-467/TEST-REPORT.md` |
| Security review + assessment (CONDITIONAL PASS) | `documents/SA4E-467/SECURITY-REVIEW.md`, `documents/SA4E-467/SECURITY-ASSESSMENT.md` |
| Deployment guide + release notes (O-1) | `documents/SA4E-459/DPG.md`, `documents/SA4E-459/RLN.md` |
| Minor backlog B-1 … B-22 | `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` |
| Workstream status + run log | `documents/KB-RAG-PIPELINE/STATUS.json`, `documents/KB-RAG-PIPELINE/RUN-LOG.md` |
| Wave status + run log | `documents/SA4E-467/STATUS.json`, `documents/SA4E-467/RUN-LOG.md` |
| Canonical evidence set (commit `ac3b0db8`) | `documents/SA4E-467/evidence/` |
| Diagrams (business flow, use case) | `documents/SA4E-459/diagrams/` |
| Jira tickets | https://jiraassist.atlassian.net/browse/SA4E-467 · https://jiraassist.atlassian.net/browse/SA4E-468 |


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **11 PASS, 1 PARTIAL (A.2 apply production)** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: Không có cờ riêng; đường ANN cấp entry chạy khi kbRag.hybridSearchEnabled bật.
- Thay đổi: Wave C: một đường drain; parity PG thật. Wave D: không đổi code.
- Việc production (không tự thực hiện): P-1..P-5: backup, kb:vector:migrate:plan/apply, kb:vector:drain:plan/apply (REINDEX khóa ACCESS EXCLUSIVE), kb:vector:verify.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

