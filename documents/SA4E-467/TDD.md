# Technical Design Document (TDD)

## KB Vector Store v2 — SA4E-467: pgvector/HNSW ANN Index + Migrate Legacy Vectors + Drain VECTOR_EMBEDDING

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-467 |
| Title | [P0] KB Vector Store v2: Migrate 2.591 Vector Cũ + pgvector/HNSW ANN Index + Drain VECTOR_EMBEDDING |
| Author | SA Agent (Solution Architect) |
| Version | 1.0 (delta) |
| Date | 2026-12-16 |
| Status | Draft — for SM / DEV review |
| Epic | SA4E-459 (KB RAG Production) — Wave 0' |
| Parent plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.3, §6, §8 |
| Parallel ticket | SA4E-468 (Backlog Drain + Corpus Visibility) — ownership matrix §5.6 |
| Baseline source | Read-only measurement on prod PostgreSQL `sa4e_db` — see §3 |
| Diagrams | **None by SM instruction** (no draw.io, no Mermaid) — tables/text only |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | SA Agent – Solution Architect | Create document |
| Peer Reviewer | SM Agent – Scrum Master | Review, approve schema + threshold decisions |
| Peer Reviewer | DEV Agent | Implementation feasibility review of §5 / §6 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-16 | SA Agent | Initial delta TDD. Replaces the assumptions in IMPLEMENTATION_PLAN.md §3.5.3 with read-only measured reality (prod `sa4e_db`, 2026-12-16). |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm the technical design in this TDD |
| | ☐ I agree and confirm the technical design in this TDD |

---

## 0. Delta Summary — corrections against the IMPLEMENTATION_PLAN assumptions

The parent plan (§3.5.3) and the Jira description embed seven assumptions that direct measurement on prod `sa4e_db` (read-only SELECT, 2026-12-16) proves false or incomplete. This TDD is the **delta**: it keeps the ticket scope but replaces the wrong premises.

| # | Assumption in plan / Jira | Measured reality (2026-12-16) | TDD decision | Section |
|---|---------------------------|-------------------------------|--------------|---------|
| D-1 | *"backend là hash-fallback ⇒ `needs_reindex=true` ⇒ skip theo AC-A.7"* (IMPLEMENTATION_PLAN.md:886) | **PARTIALLY FALSE — corrected 2026-12-16 ~13:40 by the SM's full-population audit** (`documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`). The earlier SA conclusion ("400/400 sampled mixed-sign ⇒ 0/400 hash ⇒ 2.591/2.591 migratable, 0 skipped") was **sourced from a 400-row sample that fell entirely inside the ONNX group** — it was **not** representative. The **full 2,591-row** measurement splits the corpus into **2.010 ONNX (77.6 %)** and **581 hash (22.4 %)**. The hash group is proven by: **0/581** rows with a negative component (the hash backend emits only non-negative values, `HashEmbeddingBackend.ts:22-25`), L2 norm **exactly 1.0000000**, mean component **0.04412** vs the theoretical **0.0442**, max component **0.09586**, and a mean pairwise cosine of **0.7498 ≈ E[cos]=0.75** for two independent sin-hash vectors (the ONNX group's pairwise cosine is **0.5129**). | The **verdict function (§4.6.2) is unchanged and correct** — it skips the hash signature ⇒ the runtime behaviour is already right. What changes is the **measured outcome**: **2.010 rows migrate** as ONNX (`backend_kind='onnx'`, `needs_reindex=false`) and **581 rows are skipped** (`backend_kind='hash'`, `model='sin-hash-fallback'`, `needs_reindex=true`, `provenance_source='legacy_bytea_hash_space'`), then a **real ONNX re-embed pass** re-enqueues and re-embeds the 581 so the corpus ends with **2.591 rows in one vector space** (§4.6.4, §4.6.5). | §4.6, §4.6.4, §4.6.5 |
| D-2 | Plan assumed the existing `knowledge_vectors` UPSERT works on PostgreSQL | **FALSE (newly measured).** PG `knowledge_vectors` has **no UNIQUE on `entry_id`** — only `knowledge_vectors_pkey` (id) and a non-unique `idx_kv_entry`. `EXPLAIN INSERT ... ON CONFLICT(entry_id) DO UPDATE` → `ERROR: there is no unique or exclusion constraint matching the ON CONFLICT specification`. SQLite *does* have `entry_id INTEGER NOT NULL UNIQUE` (`schema/tables.ts:52`) so the same code works there. | Migration **must** create `CREATE UNIQUE INDEX ... ON knowledge_vectors(entry_id)` **before** any drain or backfill. Without it AC-A.1/A.2/A.8 are unreachable on PG. | §4.3, §4.8 |
| D-3 | *"PG có cột legacy còn SQLite không"* | Correct and **kept**. SQLite has no `knowledge_entries.vector` (see the SA4E-339 note at `code-summary.ts:110-114`); PG adds it via `pg-schema-ensure.ts:104`. | The ANN column is **PostgreSQL-only**. SQLite keeps `knowledge_vectors.vector BLOB` + brute-force cosine. Logical schema is identical across engines; only the ANN capability differs. | §4.2–§4.4 |
| D-4 | AC-A.4 measures p95 on ≥10,000 chunks | Prod has **2,591** legacy vectors and **0** rows in `knowledge_vectors`. A 2,591-row HNSW is not a meaningful benchmark, and the planner will pick Seq Scan at that size. | Benchmark is built on a **generated 12,000-row corpus** on the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ PG 16.13 + pgvector 0.8.2, D-8). Prod EXPLAIN evidence is collected separately and documented as "index not chosen at 2,591 rows — planner cost, not a defect". | §9.3, §4.9 |
| D-5 | R8: pgvector available | **Confirmed on prod**: `pg_extension` has `vector` **0.8.2**; the server is **PostgreSQL 16.13**; the container image is `pgvector/pgvector:pg16`. The **UAT database `sa4e_db_uat` lives in that same instance** ⇒ the premise is satisfied for the UAT as well (D-8). | HNSW primary, ivfflat fallback (Jira decision 2026-12-16). The version is **verified at runtime**, not assumed (§4.8.2.1). | §4.7, §4.8.2.1 |
| D-6 | *"2.591 vector legacy không mang provenance"* | Partially true: the **bytea column** carries no provenance columns, but the **provenance is recoverable by measurement** (see D-1). | Migrate with a **measured** provenance verdict per row, plus a sampled re-embed verification gate (`cosine ≥ 0.95`, N=50 stratified by type). | §4.6 |
| D-7 | Baseline 34,564 / 34,631 entries; 28,562 / 28,590 WORKER_FINDING; 9,405 / 9,378 pending | **Re-measured**: snapshot A = 34,628 entries · 28,589 WORKER_FINDING; snapshot B (the SM's later re-measure) = **34,631 entries · 28,590 WORKER_FINDING** · `knowledge_entries.vector` stays at 2,591 · pending is a **live counter** (9,378 at 10:5x, 9,376 at 11:2x, 9,377 at 11:4x). | All baselines in this TDD are the **2026-12-16 snapshot** values in §3, with the snapshot drift recorded explicitly. Thresholds are evaluated against one point-in-time snapshot. | §3 |
| D-8 | The plan assumes the `sa4e-test` stack is a ready-made host for the AC-A.4/A.5 benchmark (a PostgreSQL with pgvector) and that the repo compose describes the runtime topology | **FALSE (SM report, independently re-verified by the SA on 2026-12-16).** (a) `npm run db:test:config` **fails** with 6 compose interpolation errors (`DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`, `POSTGRES_USER`, `POSTGRES_DB`, `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1`): `backend/scripts/db/test-compose.mjs:30-35` spawns `docker compose -p sa4e-test -f docker-compose.yml -f docker-compose.test.yml` **without passing env**, while `backend/docker-compose.yml:4-5,45-46,68-70,105-107` uses `${VAR:?…}` ⇒ compose aborts; `backend/secrets/` holds only `.example` files. (b) The test stack **inherits `postgres:15-alpine`** from `docker-compose.yml:65` — `docker-compose.test.yml:19-28` overrides the container name / env / ports but **not the image** ⇒ **no pgvector** on the test stack. (c) Prod is a **different engine** from the repo compose: `docker inspect sa4e-postgres` → image `pgvector/pgvector:pg16`, **0 compose labels** (started manually with `docker run`, whereas the repo compose declares `container_name: postgres-sa4e` + `postgres:15-alpine`) ⇒ **the repo compose does not describe prod**. | **USER decision 2026-12-16 ~11:10 (chốt): the UAT does NOT run on the docker test stack.** The UAT is a dedicated database **`sa4e_db_uat`** inside the **prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ **true parity with prod**. The UAT is seeded with a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) ⇒ it carries the **real** corpus (34.6k entries · 2,591 legacy vectors · 15,372 FAILED + 9,378 PENDING · 1.46M `code_embedding`). The infrastructure premise is therefore **satisfied by the UAT DB**, not by the test stack. Consequences: every test/benchmark step in §9.3, §12.5 and §13 targets **`sa4e_db_uat`**; the fail-safe version gate **stays** (§4.8.2.1) — the engine is verified at runtime before any write; and the scripts gain a **target guard**: the target database must be `sa4e_db_uat` unless `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup are present (§4.8.2.1 P-5). | §4.3, §4.8.2.1, §9.3, §12.1, §12.2, §12.5, §13.3 |

---

## 1. Introduction

### 1.1 Purpose

Turn the KB vector store from *"written but never read, and not indexed"* into a **readable, indexed** vector substrate for Hybrid RAG.

Today the KB has three broken facts, all measured:

1. `knowledge_entries.vector` holds **2,591** float32 blobs that **nothing reads** (§3).
2. `knowledge_vectors` — the only table with a write path (`code-summary.ts:129-137`) and a read path (`kb-embeddings.ts:72-79`) — holds **0 rows** and has **no ANN index**.
3. **244** `VECTOR_EMBEDDING` tasks are stuck PENDING; the only dense-retrieval code in the repo is a **full-table JS cosine scan** (`snapshot-retrieval.ts:94-127`), O(N) in RAM.

This TDD specifies the schema change, the bytea→vector conversion, the migration/backfill tooling, the indexed read path with a degrade-with-warning fallback, and the bounded drain of the 244 tasks.

### 1.2 Scope

**In scope**

| # | Item | Traces to |
|---|------|-----------|
| S-1 | Additive `embedding vector(384)` column on `knowledge_vectors` (PG only) + 7 provenance columns + UNIQUE index on `entry_id` | AC-A.1, AC-A.3, AC-A.8 |
| S-2 | Idempotent migration/backfill of the 2,591 legacy vectors with a measured provenance verdict and a full report (migrated / skipped / mismatch + reason) | AC-A.1, AC-A.8 |
| S-3 | HNSW (ivfflat fallback) ANN index + a read path that uses it, with exact-scan fallback **and a warning log** | AC-A.3, AC-A.6 |
| S-4 | Dimension/model mismatch → skip + log, never break the query | AC-A.7 |
| S-5 | Bounded drain of the **244** `VECTOR_EMBEDDING` tasks with dead-letter on terminal failure | AC-A.2 |
| S-6 | SQLite parity: identical logical schema, brute-force read path, same provenance columns | AC-A.9 |
| S-7 | Unit + integration tests per AC, executed against a real engine (no mocks for the DB layer) | AC-A.10 |
| S-8 | Benchmark harness on the **UAT database `sa4e_db_uat`** (same PG server as prod) with a generated ≥10,000-chunk corpus: p95 before/after and recall@10 vs exact-scan | AC-A.4, AC-A.5 |

**Out of scope** (explicitly, per the Jira "Out of scope" block)

- ANN for the code path's `code_embedding` (1,462,086 rows) — out of scope; `snapshot-retrieval.ts` is **not** modified by this ticket (§5.6).
- Reranker (SA4E-469), CRAG (SA4E-470), chunking (SA4E-460).
- Dropping the legacy `knowledge_entries.vector` column — deferred to a follow-up after migration is proven (§14, R-5).
- Hybrid RRF wiring of the vector path into `mem_search` — that is **SA4E-461** ("đường RRF của KB"), which lists SA4E-467 as a dependency (IMPLEMENTATION_PLAN.md:535). This ticket delivers the **readable + indexed** substrate that SA4E-461 consumes.

### 1.3 Technology Stack

| Layer | Technology | Version / evidence |
|-------|-----------|-------------------|
| Language | TypeScript (ESM) | `backend/package.json:9` (`"type": "module"`) |
| HTTP | Hono | `backend/package.json:63` (`hono ^4.13.14`) |
| DB driver | `pg` (node-postgres) | `backend/package.json:77` (`pg ^8.23.0`) |
| DB (prod) | PostgreSQL **16.13** + `pgvector` **0.8.2** | image `pgvector/pgvector:pg16`, measured 2026-12-16 (§3.2, Appendix A) |
| DB (UAT — the test/benchmark target) | **`sa4e_db_uat`** inside the **same** prod Postgres instance ⇒ PG **16.13** + pgvector **0.8.2**, i.e. **identical to prod** | USER decision 2026-12-16; seeded with a full `pg_restore` of the prod dump (D-8) |
| DB (alt) | SQLite via `sqlite3` / `@sqlite.org/sqlite-wasm` | `backend/package.json:79-80` |
| Embedding | `@huggingface/transformers` ONNX, q8, CPU, mean-pool + L2 | `backend/package.json:61`, `OnnxEmbeddingBackend.ts:56-66,87-90` |
| Vector size | **384** dims (float32) | `EmbeddingBackend.ts:13` (`EMBEDDING_DIMENSIONS = 384`) |
| Logging | pino | `backend/package.json:80` (`pino ^9.14.0`) |
| Tests | vitest 4 + Playwright | `backend/package.json:97,102` |
| Build | `tsc` | `backend/package.json:12` |

**No new runtime dependency is introduced.** pgvector is a PostgreSQL *extension* already installed on the instance; `pgvector` (the npm client package) is **not** required because the vector value is transported as a text literal and cast server-side (§4.5).

### 1.4 Design Principles

| # | Principle | Application in this design |
|---|-----------|-----------------------------|
| P-1 | **Additive schema changes only** | No `DROP`/`ALTER TYPE` on an existing column. The legacy `knowledge_entries.vector` bytea and `knowledge_vectors.vector` bytea stay untouched and readable. |
| P-2 | **One source of truth per row** | The vector store stays a **column set on one table**, not a second table. §4.1 |
| P-3 | **Degrade loudly, never silently** | Every fallback path emits a `logger.warn` with a machine-readable `fallback` reason. AC-A.6. |
| P-4 | **Measure before deciding** | The provenance verdict, the index type and the threshold are all backed by a recorded measurement, never by an assumption. |
| P-5 | **Idempotent by construction** | Re-running the migration produces zero new rows and zero new errors. AC-A.8. |
| P-6 | **Read-only first against prod** | Every script **defaults to PLAN mode** (read-only). The write mode (**APPLY**) is reachable **only** through an explicit signal — the `npm run kb:vector:*:apply` alias (K1) or `KB_VECTOR_MODE=apply` (K2) — **and** only when the **three simultaneous conditions** of §4.8.2.1 (target allow-list · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1`) hold. Every prod-touching step has a SELECT-only preview. |
| P-7 | **Cross-engine parity at the logical level** | Same columns, same semantics, same error codes on SQLite and PostgreSQL; only the ANN capability differs. AC-A.9. |

### 1.5 Constraints

| # | Constraint | Source |
|---|-----------|--------|
| C-1 | **No writes to prod `sa4e_db` by the SA agent.** Backup already taken by SM: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`. | SM instruction; IMPLEMENTATION_PLAN.md:878 |
| C-2 | Guardrails on git/worktree/docker (no `git stash`, `reset`, `checkout --`, `restore`, `clean`, `worktree remove/add`, `rebase`, `merge`, `git add -A`, `commit -a`; no junction/symlink in the repo; no destructive docker volume commands). | `.opencode/rules/sdlc/guardrails.md`, IMPLEMENTATION_PLAN.md:918-924 |
| C-3 | The migration must run on a **UAT** target first and only reach prod after QA signs off. The UAT is **`sa4e_db_uat`** inside the prod Postgres instance (same engine ⇒ same parity) — **not** the docker test stack, which neither starts nor has pgvector (D-8). 467 must not patch the compose or the DB scripts (DevOps owns `db:uat:*`). | Jira Scope; USER decision 2026-12-16 ~11:10; D-8 |
| C-4 | No version bump, no push/tag/merge/publish. | Jira DoD |
| C-5 | Repo standards: files ≤ 200 lines, functions ≤ 20 lines, separate models. | `AGENTS.md` |
| C-6 | Do not touch `extension/src/pi-workflow/**` or `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts`. | SM instruction |
| C-7 | **SA4E-467 owns the 244 `VECTOR_EMBEDDING` tasks.** SA4E-468 must not drain them (double-drain). | IMPLEMENTATION_PLAN.md:905 |

### 1.6 References

| Document | Location |
|----------|----------|
| Parent implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` (§3.5.3, §6, §8) |
| Parallel TDD | `documents/SA4E-468/TDD.md` |
| Jira SA4E-467 | Story, AC-A.1 … AC-A.10, decision R8 (2026-12-16) |
| Canonical vector writer | `backend/src/modules/memory/task-queue/code-summary.ts:107-139` |
| Canonical vector reader | `backend/src/admin/db/kb-embeddings.ts:65-83` |
| Exact-scan reference implementation | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` |
| PG idempotent schema ensure | `backend/src/database/migration/pg-schema-ensure.ts:22-207` |
| SQLite schema | `backend/src/modules/memory/schema/tables.ts:50-58`, `backend/src/modules/memory/schema/indexes.ts` |
| Embedding backends | `backend/src/engine/parsers/embedding/EmbeddingService.ts`, `HashEmbeddingBackend.ts`, `OnnxEmbeddingBackend.ts`, `EmbeddingBackend.ts` |
| Migration runner | `backend/src/modules/memory/memory-db-bootstrap.ts:72-88` |

---

## 2. System Architecture

> **No diagram by SM instruction.** The architecture is expressed as a component table + an ordered flow. (Both draw.io and Mermaid are deliberately omitted so the design gate is not triggered; the architecture is fully reviewable from this table.)

### 2.1 Architecture overview

The change is deliberately **localised to one subsystem**: the KB memory module's vector storage. No new service, no new process, no new port, no new dependency.

| Layer | Before (measured) | After |
|-------|-------------------|-------|
| Write path | `processVectorEmbeddingTask` → `knowledge_vectors` UPSERT (`code-summary.ts:129-137`) — **fails on PG** (no UNIQUE on `entry_id`, D-2) | same path, **fixed** (UNIQUE index added) and extended to also write the `embedding vector(384)` column + provenance columns |
| Store | `knowledge_entries.vector` bytea (2,591, orphaned) + `knowledge_vectors` (0 rows, bytea) | one canonical table `knowledge_vectors` with **both** a bytea column (cross-engine, existing readers) and a pgvector column (PG, ANN-indexable) |
| Index | none | HNSW on `knowledge_vectors.embedding` (`vector_cosine_ops`), ivfflat fallback |
| Read path | none for KB (`snapshot-retrieval.ts:94-127` is the **code** path, untouched) | `KbVectorSearchService` — PG: ANN query; SQLite: brute-force cosine; **exact-scan fallback with a warning log** on any ANN failure |
| Tooling | none | `backend/scripts/kb-vector-store/` — migrate / verify / drain / rollback, all **PLAN by default** (the write mode needs the explicit signals of §4.8) |

### 2.2 Components

| Component | New/Modified | Responsibility | Technology | Key anchor |
|-----------|---------------|----------------|------------|------------|
| `KnowledgeVectorStore` (schema) | **new columns + index** | Canonical row per KB entry: bytea + pgvector + provenance | PG / SQLite DDL | §4.3, §4.4 |
| `migrate008KbVectorAnn` | **new** | Idempotent PG DDL ensure: extension check, columns, UNIQUE index, HNSW index | `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | §4.8 |
| `vector-migrate.mjs` | **new** | Backfill the 2,591 legacy vectors with the provenance verdict + report; also the `mark-stale` / `requeue-stale` modes (`KB_VECTOR_MARK_STALE=1` / `KB_VECTOR_REQUEUE_STALE=1`, the re-embed preparation, §4.6.5) | Node script, `pg` | §4.8 |
| `vector-store.ts` (model/helpers) | **new** | bytea↔vector conversion, content hash, provenance verdict, shared types | TypeScript module | §4.5, §4.6 |
| `KbVectorSearchService` | **new** | Indexed read path + degrade-with-warning fallback | TypeScript module | §5.2 |
| `vector-drain.ts` | **new** | Bounded drain of the 244 `VECTOR_EMBEDDING` tasks + dead-letter | TypeScript module | §5.2, §11 |
| `processVectorEmbeddingTask` | **modified** | Write bytea **and** pgvector + provenance; skip+log on mismatch | `code-summary.ts:107-139` | §4.6 |
| `ensurePostgresIndexSchema` | **modified** | Invoke the new migration on PG startup (idempotent) | `pg-schema-ensure.ts:22-190` | §4.8 |
| `getVectorEmbeddings` (admin) | **modified** | Prefer the pgvector column when present; keep the bytea path otherwise | `kb-embeddings.ts:65-83` | §4.9 |
| `KbVectorRoutes` | **new** | `GET /api/v1/kb/vector/stats` + `GET /api/v1/kb/vector/health` | Hono | §6 |
| `snapshot-retrieval.ts` | **NOT modified** | Code-path exact scan is a different corpus (1.46 M `code_embedding` rows) — out of scope | — | §1.2 |

### 2.3 End-to-end flow (ordered)

**Flow A — backfill of the 2,591 legacy vectors (offline, idempotent)**

1. `npm run kb:vector:migrate:plan` (the script `vector-migrate.mjs` in **PLAN** mode) → SELECTs the legacy rows, decodes each bytea, runs the provenance verdict, prints the report. **No DML.** *Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`) — §4.6.2.*
2. `npm run kb:vector:migrate:apply` (the script in **APPLY** mode — the three conditions of §4.8.2.1 must hold) → for each eligible row: `INSERT ... ON CONFLICT (entry_id) DO UPDATE` into `knowledge_vectors` writing `vector` (bytea), `embedding` (pgvector), `model`, `dimensions`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`. **All 2,591 rows are written** (so the provenance is complete for every row); the 581 hash rows are written with `embedding = NULL`, `backend_kind='hash'`, `model='sin-hash-fallback'`, `needs_reindex=true`, `provenance_source='legacy_bytea_hash_space'` — the original bytes are preserved in the bytea column and the row is **quarantined** from the search space (§4.6.3).
3. Report written to `documents/KB-RAG-PIPELINE/evidence/phase-0-vector-store/` (migrated / skipped / mismatch + reason per category).
4. `npm run kb:vector:verify` → re-reads the table, checks `vector_dims(embedding) = 384` for 100 % of the non-null rows, checks `embedding <=> embedding` ≈ 0 for a sample of 200 rows, and re-embed-verifies a stratified sample of 50 rows **from the ONNX group only** against the live ONNX backend (`cosine ≥ 0.95`) — the hash group is **not comparable** and is therefore excluded from that check (§4.8.3 V-6).

**Flow A2 — re-embed of the 581 quarantined hash rows into the ONNX space (offline, idempotent, §4.6.5)**

5. `npm run kb:vector:migrate:apply` with `KB_VECTOR_MARK_STALE=1` → the 581 rows are already `needs_reindex = true` from step 2; the mode exists for the **backend-switch** case and is a no-op here.
6. `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` → inserts a `VECTOR_EMBEDDING` task per stale `entry_id` (bounded by `KB_VECTOR_LIMIT`, default 581). Reuses the existing task repository ⇒ the SA4E-468 dedupe applies.
7. `npm run kb:vector:drain:apply` → claims those tasks, embeds them with the **real ONNX backend** (**never** the hash backend — a hash fallback ⇒ **abort**, §4.6.5 F-1), then UPSERTs: `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()`, `embedding` = the new pgvector value.
8. `npm run kb:vector:verify` → **2,591** rows with `embedding IS NOT NULL`, **0** with `needs_reindex = true`, **1** distinct `model`, **0** hash vectors in the ONNX column (V-1b / V-1c / V-1d / V-9).
9. **Only now** may the benchmark (§9.3) and the recall/p95 measurement run — the gates G-1 … G-3 must pass first.

**Flow B — indexed read (runtime)**

5. Caller asks for a vector search (`KbVectorSearchService.search(queryVector, limit)`).
6. PG path → `SET LOCAL hnsw.ef_search = <ef>` → `SELECT ... ORDER BY embedding <=> $1::vector LIMIT $2`.
7. On any error from step 6 → `logger.warn({ err, fallback: 'exact_scan' })` → exact-scan path → same result contract. **Never silent** (AC-A.6).
8. Rows whose `dimensions <> 384` or whose `model <> activeModel` are **skipped with a log line** (AC-A.7), not scored.

**Flow C — drain of the 244 tasks**

9. `npm run kb:vector:drain:apply` (`KB_VECTOR_LIMIT=N`) claims tasks in bounded batches via the existing atomic claim (`PendingTaskRepositoryWrites.ts:57-72`), processes them through `processVectorEmbeddingTask`, and dead-letters terminal failures.

### 2.4 Deployment

| Aspect | Design |
|--------|--------|
| Process | No new process. The migration runs as an **offline Node script** (`backend/scripts/kb-vector-store/`); the DDL ensure runs inside the existing backend startup path (`pg-schema-ensure.ts`). |
| Container | The existing `sa4e-backend` image; the scripts are executed inside the same container image via `npm run kb:vector:*`. |
| Database | PG `sa4e_db` (prod) and the UAT database **`sa4e_db_uat`** (a dedicated database inside the **same** prod Postgres instance ⇒ identical engine/parity). The docker test stack is **not** used for this ticket (D-8). |
| Rollback | §4.8.4 — DDL-only rollback (drop the HNSW index + the added columns). The legacy bytea column is **never** dropped by this ticket, so rollback is data-loss-free for the pre-existing state. |
| Blast radius | One table's columns + three indexes. No row is deleted. |

### 2.5 Communication patterns

| Interaction | Pattern | Notes |
|-------------|---------|-------|
| Script → PostgreSQL | synchronous `pg` client, explicit transaction per batch (default 500 rows) | `pg ^8.23.0` |
| Backend → PostgreSQL | existing `DatabaseAdapter` (`PostgresAdapter` / `PostgresAsyncAdapter`) | `?` → `$n` conversion already handled by `pg-sql-utils.ts:81` |
| Backend → SQLite | existing `DatabaseAdapter` | cross-engine DDL must stay portable (see `DialectHelper.ts:17-24`) |
| Backend → embedding model | in-process ONNX (transformers.js, q8, CPU) | no network at runtime; model cache at `.code-intel/models-cache/` |
| Nothing is asynchronous / event-driven | — | the drain is a bounded batch loop, not a message queue |

---
## 3. Baseline — corrected measurements (đã đo lại 2026-12-16)

All values below are a **single read-only snapshot** of prod PostgreSQL `sa4e_db` taken on 2026-12-16 via `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"`. **No DML was issued.**

### 3.1 Corpus

| Metric | Value (đã đo lại 2026-12-16) | Jira (2026-12-15) | Delta |
|--------|------------------------------|-------------------|-------|
| `knowledge_entries` total | **34,631** (snapshot B — SM re-measure; snapshot A was 34,628) | 34,564 | +67 (the corpus is live) |
| `WORKER_FINDING` rows | **28,590 (82.5 %)** (snapshot B; snapshot A was 28,589) | 28,562 | +28 |
| Searchable rows (excluding `WORKER_FINDING` + `WORKER_TASK`) | **5,439 (15.7 %)** (snapshot A) | 16,2 % (SM note) | — |
| `knowledge_entries.vector IS NOT NULL` | **2,591 (7.5 %)** | 2,591 | = |
| **The vector-space split of the 2,591 rows** | **2,010 ONNX (77.6 %) + 581 `sin-hash-fallback` (22.4 %)** — measured on the full population, 2026-12-16 ~13:40 | "2.591 vector legacy" | **the plan did not distinguish the two spaces** |
| Distinct `octet_length(vector)` | **1 value: 1536** (= 384 × float32) | 1536 | = |
| `knowledge_vectors` rows | **0** | 0 | = |
| Rows with `vector` by type | DOCUMENT 4 · DESIGN 1 · ERROR_PATTERN 5 · ARCHITECTURE 249 · PROCEDURE 312 · CONTEXT 1,205 · IMPLEMENTATION_SUMMARY 3 · SPECIFICATION 5 · LESSON_LEARNED 37 · DECISION 23 · IMPLEMENTATION 1 · REQUIREMENT 425 · PEGA_SCHEMA 321 | — | — |
| `knowledge_entries` rows with `(summary || ' ' || content) >= 4000` chars | **430** (max length 1,445,687) | — | — |
| `code_embedding` (the code path, **out of scope**) | **1,462,086** rows, bytea | — | — |

> **Snapshot drift (đã đo lại 2026-12-16).** The corpus is live: the SM re-measured `knowledge_entries` = **34,631** and `WORKER_FINDING` = **28,590** after this TDD's snapshot A (34,628 / 28,589). `knowledge_entries.vector` stays at **2,591** and `code_embedding` at **1,462,086** (bytea, out of scope). Every threshold in this TDD is evaluated against **one** point-in-time snapshot with its timestamp recorded (§4.9, §12.5).

### 3.2 Vector-store schema (prod)

| Object | Measured state |
|--------|----------------|
| `pg_extension` | `vector` **0.8.2** |
| `knowledge_vectors` columns | `id integer`, `entry_id integer`, `vector bytea`, `model text`, `dimensions integer`, `created_at timestamp` |
| `knowledge_vectors` constraints | **only** `knowledge_vectors_pkey PRIMARY KEY (id)` — **no FK, no UNIQUE on `entry_id`** |
| `knowledge_vectors` indexes | `knowledge_vectors_pkey` (unique btree on id), `idx_kv_entry` (non-unique btree on `entry_id`) |
| `knowledge_entries` vector column | `vector bytea`, default NULL (added by `pg-schema-ensure.ts:104`) |
| Other `vector bytea` columns in the schema | `embeddings` (0 rows), `mcp_tools` (101 rows) — **not KB vectors**, out of scope |
| Any HNSW / ivfflat / `USING vector` index in the whole database | **none** |

### 3.3 Task queue

| Metric | Value (đã đo lại 2026-12-16) |
|--------|------------------------------|
| `pending_tasks` PENDING | **9,377** (live counter: 9,378 → 9,376 → 9,377 across a 40-minute window) |
| · `TAG_ENRICHMENT` PENDING | **5,222** rows / **5,220** distinct `entry_id` → **2 duplicate rows** |
| · `CODE_ENRICHMENT` PENDING | **3,911** rows / 3,911 distinct `entry_id` |
| · `VECTOR_EMBEDDING` PENDING | **244** rows / 244 distinct `entry_id` |
| `pending_tasks` FAILED | **15,372** — all `CODE_ENRICHMENT`, covering only **369 distinct symbols** (≈ 41.7 rows/symbol) |
| `dead_lettered_at IS NOT NULL` | **0** (the column exists, unused — `migrations/003-pending-tasks.ts:51`) |
| `error_message IS NOT NULL` | **0** — the real text lives in `error` |
| FAILED with `retry_count >= max_retries` | **15,080 (98.1 %)** |
| `pending_tasks` unique indexes | only `pending_tasks_pkey` (id) — **no unique constraint on `(entry_id, task_type)`** |

> **Reading note.** The PENDING counter moves while the background worker runs (`task-dispatch.ts:48-73` re-creates CODE_ENRICHMENT tasks for symbols whose `enrichment_status` is still empty). Any threshold in §9 / §11 must therefore be evaluated against **one** point-in-time snapshot, and the snapshot timestamp recorded with the number.

---

## 4. Database Design

### 4.1 Decision — pgvector column on `knowledge_vectors` vs. a shadow table

Two candidate shapes were evaluated against the measured schema.

| Criterion | **A. Add `embedding vector(384)` column to `knowledge_vectors`** | B. Shadow table `kb_vector_ann` |
|-----------|------------------------------------------------------------------|------------------------------|
| Row lifecycle | Reuses the existing 1-row-per-entry model and the existing cleanup at `crud.ts:135-153` (`DELETE FROM knowledge_vectors WHERE entry_id = ?`, line 137) | Needs its own FK, its own delete cascade added to `crud.ts:137`, its own upsert, its own drain bookkeeping |
| Existing reader | `kb-embeddings.ts:72-79` keeps working **unchanged** (it reads the bytea column) | unchanged, but a second table to keep in sync |
| Existing writer | `code-summary.ts:129-137` writes **one** extra column | must write **two** tables in one task ⇒ partial-failure state |
| SQLite parity | Same table, same columns; only the column *type* differs | Same problem, plus a table that has no SQLite analogue |
| Source of truth | **one** | **two** (bytea copy + pgvector copy can drift) |
| Blast radius | additive `ALTER TABLE ... ADD COLUMN` + 3 indexes | new table + FK + backfill + cleanup + metrics + drain wiring |
| Storage cost | 1,536 B extra/row (bytea copy + pgvector copy) | identical |

**Decision: Option A — add `embedding vector(384)` to `knowledge_vectors`.**

Rationale:

1. `knowledge_vectors` is already **the** KB vector store: exactly one writer (`code-summary.ts:107-139`) and exactly one reader (`kb-embeddings.ts:65-83`). A shadow table creates a second store with a second lifecycle.
2. The change is **purely additive**: every existing query, reader and index keeps working. Option B forces a parallel write path with a partial-failure window.
3. The bytea column is **not** removed, so the SQLite engine (which has no vector type) keeps an identical logical schema and the existing bytea readers keep their contract.

**Accepted cost:** the row carries the vector twice (bytea + pgvector), 1,536 B extra per row. At the 10,000-row benchmark size that is 15 MB; at 1 M rows it is 1.5 GB plus the HNSW index. Mitigation: after the migration is proven, the legacy `knowledge_entries.vector` column is a candidate for removal in a **separate** ticket (§14, R-5) — **not** in this one, because `pg-schema-ensure.ts:104` recreates it on every startup.

### 4.2 Logical schema (engine-neutral)

The **same** logical columns exist on both engines; only the physical type of the ANN column differs.

| Column | Logical type | PG physical | SQLite physical | Purpose |
|--------|--------------|-------------|------------------|---------|
| `id` | int PK | `integer` (SERIAL) | `INTEGER PRIMARY KEY AUTOINCREMENT` | row id |
| `entry_id` | int, **UNIQUE**, FK → `knowledge_entries.id` | `integer` + unique index | `INTEGER NOT NULL UNIQUE` + FK | 1:1 with the KB entry |
| `vector` | blob(1536) | `bytea` | `BLOB` | canonical cross-engine vector (existing column) |
| `embedding` | vector(384) | **`vector(384)`** (pgvector) | *n/a — SQLite has no vector type; the bytea `vector` column is the ANN source there* | ANN-indexable column (new) |
| `model` | text | `text` | `TEXT` | embedding model id that produced the vector (existing column) |
| `dimensions` | int | `integer` | `INTEGER` | 384 (existing column) |
| `content_hash` | text | `text` | `TEXT` | sha256 of the exact embedding text (new) |
| `source` | text | `text` | `TEXT` | the `source` of the entry at embed time (new) |
| `backend_kind` | enum-ish text | `text` | `TEXT` | `'onnx' | 'hash' | 'unknown'` (new) — `unknown` = a row skipped for a reason other than the hash signature (e.g. a bad byte length) |
| `needs_reindex` | bool | `boolean` | `INTEGER` | true ⇒ the vector is stale and must not be served (new) |
| `provenance_source` | text | `text` | `TEXT` | `'legacy_bytea_converted' | 'legacy_bytea_hash_space' | 'onnx_reembed' | 'live_onnx' | 'live_hash'` (new) |
| `provenance_confidence` | text | `text` | `TEXT` | `'measured' | 'verified_recompute' | 'assumed'` (new) |
| `embedded_at` | timestamp | `timestamptz` | `TEXT` | when the vector was produced (new) |
| `created_at` | timestamp | `timestamp` | `TEXT` | row creation (existing column) |

> **Why `source` is denormalised onto the vector row.** AC-A.1/scope require the vector row to carry `source`. The KB entry's `source` can change after the vector was produced; the vector row must keep the provenance of *its own* embedding. The denormalised copy is a **snapshot at embed time**, not a live join.

### 4.3 PostgreSQL DDL (exact, idempotent)

Executed by `migrate008KbVectorAnn` (new file `backend/src/modules/memory/migrations/008-kb-vector-ann.ts`), invoked from `ensurePostgresIndexSchema` (`pg-schema-ensure.ts:22-190`) so it runs on every startup exactly like the existing PG DDL ensure.

```sql
-- 008-kb-vector-ann (PostgreSQL). Idempotent. Wrapped by the caller's
-- IDEMPOTENT_SQLSTATES filter (42P07/42710/42701/42P01) in pg-schema-ensure.ts:193-207.

-- 1) pgvector extension. Already present on prod (measured extversion 0.8.2 on
--    PostgreSQL 16.13, 2026-12-16).
--    The existence is CHECKED first so the statement is never attempted without
--    the privilege it needs.
--    (existence check is a separate SELECT, executed by the migration runner:
--      SELECT extversion FROM pg_extension WHERE extname = 'vector';
--    if no row -> run the CREATE below and let a 42501 (insufficient_privilege)
--    fail LOUDLY, not silently)
--    VERSION GATE: the runner compares extversion against the minimum this
--    migration needs (>= 0.5.0 for `vector(N)` + HNSW) BEFORE any DDL runs and
--    refuses to continue on an older or missing extension (§4.8.2.1).
CREATE EXTENSION IF NOT EXISTS vector;

-- 2) ANN column on the canonical KB vector store.
ALTER TABLE knowledge_vectors
  ADD COLUMN IF NOT EXISTS embedding vector(384);

-- 3) Provenance columns (AC-A.1: model + dimensions + content_hash; scope:
--    backend kind + needs_reindex + source + provenance).
ALTER TABLE knowledge_vectors
  ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source                TEXT,
  ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
  ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
  ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
  ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 4) UNIQUE on entry_id. REQUIRED before any ON CONFLICT(entry_id) write:
--    measured on prod 2026-12-16 -> the constraint did NOT exist and
--    EXPLAIN INSERT ... ON CONFLICT(entry_id) DO UPDATE failed with
--    "there is no unique or exclusion constraint matching the ON CONFLICT
--    specification" (see D-2). The SQLite schema already declares
--    entry_id INTEGER NOT NULL UNIQUE (schema/tables.ts:52) -> PG was the odd one out.
CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id);

-- 5) HNSW ANN index (Jira decision 2026-12-16: HNSW preferred, ivfflat fallback).
--    cosine distance <-> matches the cosine similarity used by the existing
--    exact-scan implementation (snapshot-retrieval.ts:117).
CREATE INDEX IF NOT EXISTS idx_kv_embedding_hnsw
  ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- 6) Operational indexes for the drain + the stats endpoint.
CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
  WHERE needs_reindex;
CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model);
```

**ivfflat fallback** (only if HNSW is unavailable on a target instance, e.g. pgvector < 0.5):

```sql
-- Requires >= ~10x rows per list to be competitive; lists=100 suits the 10k+ corpus.
CREATE INDEX IF NOT EXISTS idx_kv_embedding_ivfflat
  ON knowledge_vectors USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
-- ivfflat needs ANALYZE to build usefully:
ANALYZE knowledge_vectors;
```

**Minimum engine / extension versions (this DDL depends on them).**

| Feature used by this migration | Minimum version | Why | Measured on prod (2026-12-16) | Margin |
|---|---|---|---|---|
| PostgreSQL server | **12** | `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (9.6+) · `CREATE INDEX IF NOT EXISTS` (9.5+) · `CREATE EXTENSION IF NOT EXISTS` (9.1+) | **16.13** (`PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)`) | 4 major versions |
| pgvector `vector` type | **0.5.0** | the `vector(N)` type with an explicit dimension | **0.8.2** | 3 minor versions |
| pgvector HNSW index (`USING hnsw`) | **0.5.0** | HNSW was introduced in 0.5.0 | **0.8.2** | 3 minor versions |
| pgvector ivfflat index | **0.4.4** | the fallback index (§4.3) | **0.8.2** | — |
| pgvector `vector_dims()` · `<=>` · `vector_cosine_ops` | **0.4.4** | the verification queries (V-2, V-4, V-5) and the ANN operator | **0.8.2** | — |
| pgvector `halfvec` | **0.7.0** | **not used** by this design (a `float16` column would halve the storage at a recall cost) — listed only to complete the version table | n/a | n/a |

> **The version gate is enforced at runtime, never assumed** — see §4.8.2.1. A target that reports an older `extversion`, or no `vector` extension at all, makes the migration **refuse to run** with a clear log. It never silently downgrades to a bytea-only schema.

**Constraint notes**

| Constraint | PG | SQLite |
|-----------|----|--------|
| PK | `knowledge_vectors_pkey (id)` (already exists) | `id INTEGER PRIMARY KEY AUTOINCREMENT` (existing) |
| UNIQUE `entry_id` | **new** `idx_kv_entry_uidx` | existing `entry_id INTEGER NOT NULL UNIQUE` |
| FK `entry_id` → `knowledge_entries(id)` | **not added by this ticket** — prod has no FK today, and adding one would require a validation pass plus a new failure mode on delete. Deletion is handled in application code at `crud.ts:137`. Documented as a known gap (R-6). | existing `FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE` |
| CHECK `dimensions = 384` | not added — a CHECK would break the drain of pre-existing rows with a different dimension; the mismatch is handled at read time (AC-A.7) and at write time (skip + log) | same |

---
### 4.4 SQLite DDL (exact, idempotent)

Applied through the existing schema bootstrap (`schema/tables.ts` + `schema/indexes.ts`, executed by `memory-db-bootstrap.ts:46-69`) and the versioned migration runner (`memory-db-bootstrap.ts:72-88`).

The **executable** SQLite DDL is:

```sql
ALTER TABLE knowledge_vectors ADD COLUMN content_hash          TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge_vectors ADD COLUMN source                TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN backend_kind          TEXT NOT NULL DEFAULT 'onnx';
ALTER TABLE knowledge_vectors ADD COLUMN needs_reindex         INTEGER NOT NULL DEFAULT 0;
ALTER TABLE knowledge_vectors ADD COLUMN provenance_source     TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN provenance_confidence TEXT;
ALTER TABLE knowledge_vectors ADD COLUMN embedded_at           TEXT NOT NULL DEFAULT (datetime('now'));

-- entry_id is ALREADY UNIQUE in the SQLite schema (schema/tables.ts:52).
-- The bytea-equivalent BLOB column named vector already exists (tables.ts:53).
CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex);
CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model);
```

SQLite's `ALTER TABLE ... ADD COLUMN` has no `IF NOT EXISTS`; the migration runner therefore **probes `sqlite_master` / `PRAGMA table_info` first** and only issues the statement when the column is absent — the same "check then act" pattern as `migrations/003-pending-tasks.ts:11-32` and `migrations/007-add-instinct-tables.ts:9-26`.

**SQLite read path** = brute-force cosine over the `vector` BLOB, reusing the algorithm shape of `snapshot-retrieval.ts:114-119`:

```typescript
// backend/src/modules/memory/vector/vector-search.ts (new) — SQLite branch
const floats = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
// NB: the .slice() copy is REQUIRED — the pg/sqlite drivers may hand back a
// pooled Buffer whose byteOffset is not 4-byte aligned, and the Float32Array
// constructor throws on a misaligned offset. (Observed during the 2026-12-16
// legacy-vector probe.)
```

### 4.5 bytea → vector conversion mechanism (the core mechanism)

**Constraint.** PostgreSQL exposes no SQL function that converts a `bytea` holding IEEE-754 float32 into a `real[]`/`vector`. `float4send` is the reverse direction only. Therefore the decode happens **in the application**, and the result is transported as a **pgvector text literal** that PostgreSQL parses through the `vector` type's input function.

**Step 1 — decode (TypeScript, in the process).**

```typescript
// backend/src/modules/memory/vector/bytea-to-vector.ts (new)
export interface DecodedVector {
  readonly values: Float32Array;   // length 384
  readonly norm: number;
  readonly hasNegativeComponent: boolean;
  readonly isFinite: boolean;
}

export function decodeFloat32Vector(raw: Buffer, expectedDims = 384): DecodedVector | null {
  if (!Buffer.isBuffer(raw)) return null;
  if (raw.byteLength !== expectedDims * 4) return null;         // 1536 B exactly
  // COPY into a fresh, 4-byte-aligned buffer (pg may return a pooled Buffer).
  const copy = Buffer.from(raw);
  const values = new Float32Array(copy.buffer, copy.byteOffset, expectedDims);
  let sum = 0;
  let hasNegative = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) return null;                        // NaN / Infinity -> reject
    if (v < 0) hasNegative = true;
    sum += v * v;
  }
  return { values, norm: Math.sqrt(sum), hasNegativeComponent: hasNegative, isFinite: true };
}
```

**Step 2 — format as a pgvector literal.**

```typescript
// toPrecision(9) is the shortest precision that round-trips an IEEE-754
// float32 exactly; the shorter 7-digit form can shift a component by 1 ULP.
export function toPgVectorLiteral(values: Float32Array): string {
  return '[' + Array.from(values, (v) => v.toPrecision(9)).join(',') + ']';
}
```

**Step 3 — bind and cast server-side.**

```typescript
// The pg driver sends an untyped JS string as a text parameter; PostgreSQL
// resolves the parameter type from the INSERT target column and applies the
// vector type input function. The explicit ::vector cast removes any
// ambiguity about the parameter type.
await client.query(
  `INSERT INTO knowledge_vectors
     (entry_id, vector, embedding, model, dimensions, content_hash, source,
      backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
   VALUES ($1, $2, $3::vector, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
   ON CONFLICT (entry_id) DO UPDATE SET
     vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
     dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
     source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
     needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
     provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`,
  [entryId, buf, literal, model, dims, hash, source, backendKind, needsReindex, provSrc, provConf],
);
```

**Step 4 — verify the conversion in the database (the decisive check).**

```sql
-- (a) the stored vector has the right arity
SELECT vector_dims(embedding) AS dims FROM knowledge_vectors WHERE entry_id = $1;
-- (b) the stored vector is identical to the one we sent (cosine distance 0)
SELECT embedding <=> $2::vector AS self_distance FROM knowledge_vectors WHERE entry_id = $1;
-- (c) the bytea copy and the pgvector copy agree (bit-level for float32)
SELECT (SELECT COUNT(*) FROM knowledge_vectors
        WHERE entry_id = $1 AND vector = $3::bytea) AS bytea_matches;
```

- (a) must return **384**.
- (b) must return **0** (or a float32 rounding residue ≤ 1e-6).
- (c) must return **1** — the bytea written and the bytea decoded back from the pgvector column must be byte-identical. This is the strongest single assertion and it is what makes the migration trustworthy.

**Why not a pure-SQL conversion?** Three candidates were rejected:

| Candidate | Why rejected |
|-----------|--------------|
| `decode(vector::bytea,'hex')` + `string_to_array` + `::real[]` | Produces the raw float32 **bytes as text**, not the float values. Reinterpreting them needs a byte-order-aware decoder that SQL cannot express. |
| `float4recv()` | Internal function, `internal` argument type, not callable from SQL. |
| `unnest` + `get_byte()` | `get_byte` returns 0-255 per byte; reconstructing an IEEE-754 float32 needs exponent/mantissa arithmetic on 4 bytes — not expressible in portable SQL. |

The application-side decode is also **directly unit-testable** (no DB needed) and is the only approach that works identically for PG and SQLite.

### 4.6 Legacy 2,591 vectors — provenance handling

#### 4.6.1 What was measured

> **Correction (2026-12-16 ~13:40).** The first version of this section extrapolated a **400-row sample** to the whole population. That extrapolation was **wrong**: the sample fell entirely inside the ONNX group. The numbers below are the **full 2,591-row** measurement performed by the SM (read-only on `sa4e_db_uat`), reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`. The SA's earlier 400-row figures are kept **only** where they are still valid, and are explicitly scoped to the ONNX group.

**Population-level facts (all 2,591 rows)**

| Test | Population | Result | Meaning |
|------|-----------|--------|---------|
| `octet_length(vector)` distinct values | **2,591 / 2,591** | **1 value: 1536** | every legacy vector is 384 × float32 |
| Dimensions | **2,591 / 2,591** | **384** | homogeneous |
| L2 norm | **2,591 / 2,591** | min 0.9999995 · max 1.0000005 · avg 1.0 | all vectors are L2-normalised |
| Components exactly `0` | **2,591 / 2,591** | **0** | no zero-padding |
| Non-finite components | **2,591 / 2,591** | **0** | every row decodes to a finite float32 vector |

**The two groups (the discriminator is the sign of the components)**

| Indicator | **ONNX group** | **hash group** | Theoretical value for a normalised sin-hash | Meaning |
|---|---|---|---|---|
| Row count | **2,010** (77.6 %) | **581** (22.4 %) | — | the population is **not** homogeneous |
| Rows with ≥ 1 negative component | **2,010** | **0** | the hash backend emits `x - Math.floor(x)` ∈ [0,1) ⇒ **no negative component** (`HashEmbeddingBackend.ts:22-25`) | the **sign test separates the two groups exactly** |
| L2 norm | 0.9999995 – 1.0000005 | **exactly 1.0000000** | a float64 L2-normalised hash vector is exactly 1 | a second, independent confirmation |
| min / max component | -0.23825 / 0.23155 | **0 / 0.09586** | the hash magnitude is bounded by ≈ 0.096 (the components are *not* re-centred) | the hash components are non-negative **and** small |
| mean component | 0.00005 | **0.04412** | **0.0442** ✔ | the theoretical mean of a uniform [0,1) draw is 0.5 ⇒ after L2 normalisation the mean lands at ≈ 0.0442 — **the measurement matches the theory** |
| std component | 0.05103 | 0.02565 | ≈ 0.0128 – 0.026 ✔ | consistent |
| mean pairwise cosine within the group (sampled) | **0.5129** | **0.7498** | **E[cos] = 0.75 for two independent sin-hash vectors** ✔ | the hash group's pairwise cosine is **exactly** the random-vector expectation ⇒ the group is a **pseudo space with no shared semantics**; the ONNX group's 0.5129 shows a real semantic structure |
| Norm of the corpus-mean vector | — | — | corpus-mean norm = **0.5566** (the random-vector threshold is 1/√N = 0.0196) | the corpus has a **shared semantic direction** — which is exactly what the hash group lacks |

**Reproducibility probe on the hash group (5 rows, SM).** Re-running the exact `HashEmbeddingBackend` algorithm over three recipes (`summary + ' ' + content`, `content` only, `summary` only) does **not** reproduce the stored bytes bit-exactly (max abs diff ≈ 0.08 — the text hashed at ingest time differs from the text now in the DB, or a different recipe was used). **But** the cosine between the *recomputed* hash vector and the *stored* vector is **0.72 – 0.77 ≈ E[cos] = 0.75** — precisely the cosine of two *independent* hash vectors. That is the decisive evidence: the stored rows and the recomputed rows are **the same kind of object** (a hash vector), not the same bytes.

**Recipe evidence — superseded by audit #2 (2026-12-16 ~15:40).** The 12-row probe below showed a high cosine for `summary + ' ' + content`, but it was **far too small a sample to establish a single recipe for the whole group**. Audit #2 measures the recipe on a **150-row id-stratified sample** and shows the recipe is **not uniform**. The 12-row figures are kept only as a historical note.

> **The 12-row probe (historical, ONNX-suspected set).** Cosine **mean 0.9975 / p50 0.9979 / min 0.9955** against a fresh ONNX embedding of `summary + ' ' + content` with `Xenova/paraphrase-multilingual-MiniLM-L12-v2`; `content`-only scored **0.9658**; the 4,000-char slice vs the full text was indistinguishable (the tokenizer truncates at 512 tokens). Audit #2 **confirms** the truncation observation but **contradicts** the "one single recipe" inference.

#### 4.6.1a Test #2 — the space separation, confirmed **without using text** (audit #2)

> **Source:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §3 (SM, 2026-12-16 ~15:40, read-only on `sa4e_db_uat`). **Method:** build the **mean vector of the 2,010 ONNX rows**, then measure `cosine(row, mean_onnx)` for **all 2,591 rows**. A real ONNX vector shares a **common semantic direction** ⇒ the cosine is clearly positive; a hash vector is **orthogonal** to that direction ⇒ the cosine is ≈ 0. **This test uses no text ⇒ it is immune to text drift.**

| Indicator | **ONNX group (2,010)** | **hash group (581)** |
|---|---|---|
| mean | **0,6712** | 0,0035 |
| p05 | 0,3470 | −0,0375 |
| p50 | 0,7518 | 0,0047 |
| p95 | 0,8521 | 0,0371 |
| **min** | **0,1395** | −0,0657 |
| **max** | 0,9260 | **0,0918** |
| Bucket `< 0,20` | **5** | **581 (100 %)** |
| Bucket `≥ 0,60` | 1,323 | 0 |

⇒ **The two groups do not overlap**: `min(ONNX) = 0,1395 > max(hash) = 0,0918` ⇒ a **gap of 0,0477**. This is the **second, independent** confirmation of the 2,010 / 581 split (the first was the sign test + the norm + the mean component, §4.6.1 above). **The split and the verdict function of §4.6.2 are confirmed correct.**

> **The 5 borderline rows must NOT be skipped.** `601109` (411 chars, a security report) · `102366` (`"test"` / `"test"`, 8 chars) · `588564` · `588565` · `594816` — all are **genuine ONNX vectors** (mixed-sign, L2 = 1); they merely have very short / atypical text, so their embedding has a small component along the common semantic direction. **This is exactly why the runtime verdict (§4.6.2) must NOT use a `cosine-to-mean ≥ X` threshold** — that would skip 5 legitimate rows for no technical reason. The text-independent test above is a **verification of the conclusion**, **not** a runtime criterion (SM decision, 2026-12-16 ~15:40).

#### 4.6.1b Text drift — the recipe used at ingest time is **not uniform** (audit #2)

> **Source:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §4 and §5. **Sample:** **150 ONNX rows, id-stratified** (deterministic `floor(i × 2010 / 150)`) ⇒ representative across the whole id range (the earlier 400-row sample bias is gone). **Recipe A** = the current production recipe: `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`).

| Indicator (cosine of a fresh ONNX embedding vs the stored vector) | **Recipe A** | Recipe B (`content` only) | Recipe D (`content`, not truncated) |
|---|---|---|---|
| mean | **0,8561** | 0,8646 | 0,8646 (= B) |
| p10 | 0,5006 | 0,4285 | — |
| p50 | **0,9912** | 0,9550 | — |
| p90 | 0,9991 | 0,9858 | — |
| min | 0,0658 | 0,0842 | — |
| max | 1,0000 | 0,9963 | — |
| **≥ 0,95 (still "fresh")** | **88 / 150 = 58,7 %** | 90 / 150 = 60,0 % | — |
| **< 0,95 (drifted)** | **62 / 150 = 41,3 %** | 60 / 150 = 40,0 % | — |
| of which `< 0,50` | 15 / 150 = 10,0 % | 19 / 150 | — |
| of which `0,50 – 0,80` | 25 / 150 | 7 / 150 | — |
| of which `0,80 – 0,95` | 22 / 150 | 34 / 150 | — |

⇒ **58,7 %** of the ONNX rows still match their current text at `cosine ≥ 0,95`; **41,3 % have drifted** — the stored vector describes an **older version** of the content (the source files were edited after the ingest, roughly 2026-08-15 → 2026-12-16, ≈ 4 months).

⇒ **Recipe D = Recipe B** ⇒ truncating at **4,000 characters has no effect** (the tokenizer truncates at 512 tokens ⇒ a long `summary + content` and a long `content` are cut alike). This **confirms** the "4,000-char slice vs full text is indistinguishable" observation of §4.6.1 above.

**The recipe at ingest time was not uniform (the same 150-row sample):**

| Result | Rows | Share | Meaning |
|---|---|---|---|
| **Recipe A wins** (`summary + ' ' + content`) | 88 | **58,7 %** | the current production recipe |
| **Recipe B wins** (`content` only) | 21 | **14,0 %** | ⇒ **a second, historical recipe exists** |
| Tie (A ≈ B) | 6 | 4,0 % | short text ⇒ the two recipes are near-equivalent |
| **Neither recipe matches** | 35 | **23,3 %** | the text changed too much since the ingest (or a third recipe was used) |

Clear examples of "embedded with `content` only" (A low, B high): `592716` (`documents/SA4E-14/STP.md`, A 0,514 / B **0,971**) · `599487` (0,673 / **0,988**) · `594739` (`documents/SA4E-30/RUN-LOG.md`, 0,700 / **0,985**) · `594854` (`documents/SA4E-34/BRD.md`, 0,820 / **0,981**) · `596710` (`documents/SA4E-47/BRD.md`, 0,834 / **0,984**) · `591186` (`documents/SA4E-110/SECURITY-REVIEW.md`, 0,783 / **0,952**) · `539703` (`pega-schema/Rule-Application`, 0,878 / **0,954**).

**Conclusion (the corrected D-1, audit #2):** the 2,591 legacy vectors are **two different kinds of object**:

- **2,010 rows** are genuine ONNX vectors of the **currently configured model** (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) — confirmed by a **text-independent test** (`cosine` to the ONNX mean direction: min **0,1395** > max of the hash group **0,0918** ⇒ **no overlap**, gap **0,0477**). Their provenance is **recoverable** — they can be migrated as they are. **But the text recipe used at ingest time is NOT uniform**: measured on the 150-row id-stratified sample ⇒ recipe A **58,7 %**, recipe B (`content` only) **14,0 %**, neither **23,3 %** ⇒ **the vector is not guaranteed to have been produced from `summary + ' ' + content`**, and **41,3 %** of the rows no longer describe their current text.
- **581 rows** are **`sin-hash-fallback`** vectors: a *pseudo* space, **not comparable** with the ONNX space (`EmbeddingService.ts:17-21` states the invariant explicitly: *"vectors from the two backends are NOT comparable … Switching backends invalidates stored vectors — run a full reindex"*). They must be **skipped** on migration (AC-A.7) and **re-embedded with the real ONNX backend** before they may join the searchable corpus (§4.6.4, §4.6.5).

> **The plan's assumption was half-right.** The plan said *"backend là hash-fallback ⇒ skip theo AC-A.7"*. The **skip rule is right** and the TDD's verdict function implements it correctly (§4.6.2). What was wrong was the claim that the **whole** corpus is ONNX.
>
> **Two corrections, two different scopes.** Audit #1 (the space split) **changes what is migrated**: 2,010 + 581. Audit #2 (this section) **does not change the split** — it corrects the **meaning of `content_hash`** (§4.6.3) and adds a **reported metric** for the text drift (§6.1, §10.2, AC-A.1c). Drift is a **property of the 4-month ingest history**, not a migration defect ⇒ it is **measured and reported, never a blocking gate** (SM decision, 2026-12-16 ~15:40; see §9.3).

#### 4.6.2 The verdict function

```typescript
// backend/src/modules/memory/vector/provenance.ts (new)
export type ProvenanceVerdict =
  | { kind: 'migratable'; backendKind: 'onnx'; model: string; confidence: 'measured' | 'verified_recompute' }
  | { kind: 'skip'; reason: string };

export function classifyLegacyVector(decoded: DecodedVector | null, activeModel: string): ProvenanceVerdict {
  if (!decoded) return { kind: 'skip', reason: 'byte_length_or_not_finite' };
  if (!decoded.hasNegativeComponent) {
    // Every component is non-negative -> sin-hash signature -> a DIFFERENT
    // vector space than the ONNX one. It must not be compared with ONNX
    // vectors, so it is skipped with needs_reindex=true (AC-A.7).
    return { kind: 'skip', reason: 'hash_backend_signature_not_comparable' };
  }
  if (Math.abs(decoded.norm - 1) > 1e-3) {
    return { kind: 'skip', reason: 'l2_norm_out_of_range:' + decoded.norm.toFixed(6) };
  }
  return { kind: 'migratable', backendKind: 'onnx', model: activeModel, confidence: 'measured' };
}
```

**Measured outcome for the current prod data (corrected 2026-12-16 ~13:40):**

| Verdict | Rows | `backend_kind` | `model` | `needs_reindex` | `embedding` (the pgvector column) |
|---------|------|---------------|---------|-----------------|-----------------------------------|
| `migratable` (confidence `measured`) | **2,010** | `onnx` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | `false` | **written** — the bytea decoded and converted (384 dims) |
| `skip` — `hash_backend_signature_not_comparable` | **581** (22.4 %) | `hash` | `sin-hash-fallback` | **`true`** | **NULL** — the row is **not** written into the ONNX space and is **not** in the HNSW index |

⇒ **`migrated = 2,010`, `skipped = 581` (each with the concrete reason `hash_backend_signature_not_comparable`), `mismatch = 0`.**

**The function above is unchanged and correct** — the sign test (`hasNegativeComponent`) is exactly the discriminator the full-population audit validated (2,010 rows with a negative component ↔ 2,010 ONNX; 581 rows without ↔ 581 hash). **The earlier error was in the measured conclusion, not in the verdict logic**: the first version of this TDD extrapolated a 400-row sample (which fell entirely inside the ONNX group) to the whole population and claimed *"2.591 / 2.591 → migratable, 0 skipped"*. **That claim is withdrawn.**

**What the skip means operationally.** A skipped row is **not** lost: its raw bytes are preserved in the legacy bytea column (`knowledge_vectors.vector`, the byte-identity path of §4.5), its provenance is recorded, and it is **excluded from every ANN and exact-scan result** until it is re-embedded (§4.6.4). It is also **counted and reported** — `stale_vectors` in the stats endpoint (§10.2) — so the 581 can never be silently forgotten.

> **Important for the implementer — `skip` does not mean "not written".** The verdict decides **what may be written into the `embedding` column**, not **whether the row exists**. A skipped row is still **inserted into `knowledge_vectors`** with its full provenance (Branch B of §4.6.3): `vector` (the original bytes), `model`, `dimensions`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at` — and `embedding = NULL`. The `backend_kind` / `model` values for a skipped row are **derived from the skip reason** (the reason `hash_backend_signature_not_comparable` ⇒ `backend_kind='hash'`, `model='sin-hash-fallback'`); a skip with another reason (e.g. `byte_length_or_not_finite`) ⇒ `backend_kind='unknown'`, `model=NULL`, `needs_reindex=true`, `embedding=NULL`. This is what makes the **2,591 rows with a complete provenance** (AC-A.1) possible even though only **2,010** of them are searchable.

#### 4.6.3 Row-level provenance written by the migration

**Branch A — the 2,010 ONNX rows (migrated as they are).**

| Column | Value for a legacy ONNX row |
|--------|-----------------------|
| `model` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (the active model id, `cfg.embeddingModelId`) |
| `dimensions` | `384` |
| `backend_kind` | `onnx` |
| `needs_reindex` | `false` |
| `content_hash` | sha256 hex of the entry's **current** text, recipe A: `` `${summary} ${content}`.slice(0, 4000) `` (the exact recipe of `crud-ingest.ts:87`). **Semantics (redefined, SM decision 2026-12-16 ~15:40): this is the RE-INDEX / DEDUPE KEY of the current text — NOT proof that the vector was produced from that text.** See the warning below. |
| `source` | `knowledge_entries.source` at migration time |
| `provenance_source` | `legacy_bytea_converted` |
| `provenance_confidence` | `measured`; upgraded to `verified_recompute` for rows included in the 50-row re-embed sample that passed `cosine ≥ 0.95` |
| `embedded_at` | migration timestamp (the vector was produced earlier, but the row was produced now; the original timestamp is not recoverable from the bytea) |
| `vector` (bytea) | the **original bytes**, copied verbatim (byte-identity preserved, §4.5) |
| `embedding` (pgvector) | the converted 384-dim vector |

**Branch B — the 581 hash rows (skipped, quarantined, re-embed pending).**

> **⚠️ For the implementer — `content_hash` is NOT a provenance proof.** The ingest history used **at least two different recipes** (recipe A `summary + ' ' + content` = **58,7 %**, recipe B `content` only = **14,0 %**, neither = **23,3 %**, measured on a 150-row id-stratified sample — §4.6.1b), and **41,3 %** of the rows no longer describe their current text (drift, ≈ 4 months of edits after the ingest). Therefore:
> - **Do NOT** use `content_hash` as evidence that a stored vector was produced from that text, and **do NOT** use it to *skip* or *accept* a row at runtime — the **space** verdict (§4.6.2) is the only runtime criterion.
> - **Do** use `content_hash` for what it is: the **identity key of the current text** ⇒ the key that says *"this entry's text has changed since the last time we embedded it"* ⇒ the key the **re-index** and the **dedupe** use to decide whether a re-embed is needed (and the key the write path of §4.5 / the task queue compare on).
> - The **drift** between the stored vector and the current text is a **separate, measured metric** (`legacy_text_drift_rate`, §6.1 / §10.2 / AC-A.1c) — **not** a column, **not** a gate.

| Column | Value for a legacy hash row |
|--------|-----------------------|
| `model` | **`sin-hash-fallback`** — the name of the pseudo space. **Not** the ONNX model id: a row must never claim a model whose space it does not belong to |
| `dimensions` | `384` (the shape is identical — only the **space** differs) |
| `backend_kind` | **`hash`** |
| `needs_reindex` | **`true`** |
| `content_hash` | sha256 hex of the entry's **current** text, **the same recipe A** as Branch A — so the two branches are comparable and the **re-embed pass** of §4.6.5 can reuse the key. **For these rows the hash is not a drift signal at all**: the stored vector is a hash-space vector, so it is **replaced** wholesale by the re-embed, not "refreshed" |
| `source` | `knowledge_entries.source` at migration time |
| `provenance_source` | **`legacy_bytea_hash_space`** |
| `provenance_confidence` | `measured` (the space classification is measured: sign + norm + mean + pairwise cosine, §4.6.1) |
| `embedded_at` | migration timestamp (the row was produced now; the original timestamp is not recoverable) |
| `vector` (bytea) | the **original bytes**, copied verbatim — the raw hash vector is **preserved** for forensics and is the fallback if the source text turns out to be unrecoverable |
| `embedding` (pgvector) | **NULL** |

> **The hard rule.** A hash-space vector is **never** written into the `embedding` column, and therefore **never** enters `idx_kv_embedding_hnsw` and **never** enters the exact-scan candidate set. If a future implementation chooses to write it into `embedding` anyway, the row **must** carry `needs_reindex = true` **and** be excluded from every query by the `WHERE needs_reindex = false` filter (AC-A.7) — **and** that implementation is **rejected by this design** because it would poison the ANN index with a foreign space and make the recall/p95 measurements meaningless.

#### 4.6.4 Re-index policy (when the backend changes)

`EmbeddingService.ts:17-21` states the invariant: *"vectors from the two backends are NOT comparable … Switching backends invalidates stored vectors — run a full reindex"*. The schema makes that enforceable:

| Trigger | Action |
|---------|--------|
| `embedding.backend` config switches `onnx → hash` (or the reverse) | Every row with `backend_kind <> <active>` is marked `needs_reindex = true` by a dedicated pass in the migration runner (the `mark-stale` mode — `KB_VECTOR_MARK_STALE=1`) and is **excluded from ANN results** (read-time filter) until re-embedded. |
| `embeddingModelId` config changes | Same as above — a model change is also a vector-space change. |
| `needs_reindex = true` row | Excluded from the ANN query (`WHERE needs_reindex = false`) **and** counted in the `stale_vectors` metric (§10.2). It is never silently scored. |
| **The 581 legacy hash rows (this ticket)** | They are `needs_reindex = true` **from the start** (they were produced by a different backend). The **re-embed pass** of §4.6.5 brings them back into the ONNX space. This is the *same* mechanism as a backend switch — the corpus is simply **born in a mixed state** and must be normalised **once**. |
| **A row that is in the RIGHT space but whose text has drifted** (the 2,010 ONNX rows of §4.6.1b — the vector no longer describes the current text) | `needs_reindex` **stays `false`** — the vector is in the **correct space**, therefore it is **safe for the ANN** and must keep being served. The row is **counted** in the `legacy_text_drift_rate` metric (§6.1 / §10.2 / AC-A.1c) and reported. **Recreating the vector is the job of a separate re-embed pass and is NOT part of AC-A.1** (SM decision 2026-12-16 ~15:40: the 2,010 are **not** re-embedded in this ticket — it is a change of the corpus's semantics, not a migration). |

#### 4.6.5 The re-embed pass for the 581 hash rows — bringing the corpus to a single vector space

> **Why this pass exists.** After the migration alone, the searchable corpus is **2,010 ONNX rows** and **581 rows are quarantined** (`needs_reindex = true`). AC-A.1, AC-A.5 and the benchmark (§9.3) require a corpus that is **homogeneous in one vector space** — mixing a pseudo space into the ANN index would make the recall/p95 numbers meaningless (the SM's audit §4: *"581 vector hash sẽ bị ghi vào cùng không gian ONNX … đầu độc ANN index"*). The pass is therefore **not optional** — it is the difference between a correct corpus and a poisoned one.

**The mechanism (4 steps, no new infrastructure).**

| # | Step | Detail | Guard |
|---|------|--------|-------|
| R-1 | **mark stale** | `npm run kb:vector:migrate:apply` with `KB_VECTOR_MARK_STALE=1` sets `needs_reindex = true` + `backend_kind = 'hash'` + `model = 'sin-hash-fallback'` for the 581 rows (already the migration's default for them) | the write guard: target = `sa4e_db_uat`, `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1`; `KB_VECTOR_ALLOW_PROD=1` for prod |
| R-2 | **re-enqueue** | `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` inserts a `VECTOR_EMBEDDING` task for each of the 581 `entry_id`s (`status='PENDING'`, `entry_id`, `task_type='VECTOR_EMBEDDING'`), reusing the existing task repository (`PendingTaskRepositoryWrites.create`) so the dedupe rules of 468 apply | the same write guard; **bounded** by `KB_VECTOR_LIMIT` (default 581) |
| R-3 | **drain (re-embed)** | `npm run kb:vector:drain:apply` processes the new tasks through the **real ONNX backend** (`EmbeddingService` → `OnnxEmbeddingBackend`), then UPSERTs into `knowledge_vectors` on `entry_id`: `backend_kind='onnx'`, `model='Xenova/paraphrase-multilingual-MiniLM-L12-v2'`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()`, `embedding` = the new pgvector value | the same write guard; the UPSERT requires `idx_kv_entry_uidx` (D-2) — already created by the migration |
| R-4 | **verify** | `npm run kb:vector:verify` re-runs V-1 … V-10; the expected state is now **2,591 rows with `embedding IS NOT NULL` and `needs_reindex = false`**, all in the ONNX space (V-10 reports the text drift — it **never fails** the verification) | read-only |

**Ordering (hard constraint).**

```
npm run kb:vector:migrate:plan  →  npm run kb:vector:migrate:apply     (2,010 ONNX + 581 quarantined)
   → npm run kb:vector:migrate:apply  +  KB_VECTOR_REQUEUE_STALE=1      (581 VECTOR_EMBEDDING tasks)
      → npm run kb:vector:drain:apply                                  (real ONNX re-embed)
         → npm run kb:vector:verify  ⇒  2,591 rows, one space, 0 stale
            → ONLY NOW: the benchmark (§9.3) and the recall/p95 measurement
```

**The re-embed pass runs on the UAT first and on prod only after the QA sign-off** (§12.5) — it is a **write**, so it obeys exactly the same target guard, `KB_VECTOR_BACKUP_VERIFIED=1` and `KB_VECTOR_ALLOW_WRITE=1` as the migration and the drain (§4.8.2.1 P-5/P-6).

**The recipe of the re-embed pass = recipe A (chốt by the SM, 2026-12-16 ~15:40).** The pass embeds with **exactly** the current production recipe: `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`) — the same string the **production write path** uses, so the re-embedded rows are indistinguishable from a freshly ingested row.

> **What the corpus looks like after the pass — and why that is fine.** After the re-embed, the corpus contains **two historical recipes side by side**: the **2,010 migrated** vectors (recipe A 58,7 % / recipe B 14,0 % / neither 23,3 % — §4.6.1b) and the **581 re-embedded** vectors (recipe A, 100 %). **That does NOT break the ANN**: every vector — whatever recipe produced it — comes from the **same model** and therefore lives in the **same vector space**; what differs is only **which text version** each vector describes. The ANN index is a **space** structure, not a **recipe** structure: the nearest-neighbour ordering is computed inside one space, so the recipe heterogeneity is irrelevant to the index's correctness. The only consequence is **per-row semantic freshness**, which is measured and reported (`legacy_text_drift_rate`) and is **not** a gate (§9.3, AC-A.1c).

**Cost — measured (SM, 2026-12-16 ~15:40).** The numbers below were obtained with the **compiled production backend** (`backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js`), the **local model cache**, `dtype=q8`, `device=cpu` — the same configuration as production (`documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` §6).

| Item | Value | Basis |
|------|-------|-------|
| Inference calls | **581** (one ONNX embedding per stale entry) | the 581 quarantined rows |
| Text per call | **recipe A** — `` `${summary} ${content}`.slice(0, 4000) `` (the tokenizer then truncates at 512 tokens) | the same recipe as the production write path (`crud-ingest.ts:87`) |
| Warm latency | **35,6 ms / embed** (sample 150) · **42,2 ms** (sample 26) · **57,9 ms** (sample 30, longer texts) | SM's measurement on the production-compiled backend |
| Cold load (model load + the first embed) | **1,569 ms** / **1,824 ms** (two measurements) | SM's measurement |
| **Total wall-clock for the 581 rows (sequential, CPU)** | **≈ 21 – 34 s** | 581 × (35,6 – 57,9 ms) — **the SA's earlier "30 – 90 s" estimate was inside the right order of magnitude but slightly optimistic** |
| ONNX availability | ✅ **available** — the model loads **cache-first, no network needed** (`model_quantized.onnx` = 118.308.126 B, `tokenizer.json` = 17.082.913 B) | SM's measurement |
| Model id / dtype / device | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` · `q8` · `cpu` — **matches** `cfg.embeddingModelId` | SM's measurement |
| DB write volume | 581 UPSERTs on `knowledge_vectors` (1 row each) + 581 `pending_tasks` inserts + 581 task transitions | — |
| Model cache in the container | the model must be in the container's cache (`/app/models-cache`); a **cold cache** means a one-off download (~90 MB) | `precache-embedding-model.mjs`, `backend/scripts/precache-embedding-model.mjs` |

**The cost estimate above is now a MEASUREMENT, not an estimate** — the earlier U-15 entry (§16) has been closed with the SM's numbers. The DEV still records the real `durationMs` / task count in the drain report (the same field 468 uses), but the pass is **known to be cheap** (≈ 21–34 s for the corpus, plus a cold-load of < 2 s).

**The failure modes and their abort rules.**

| # | Failure mode | The rule |
|---|--------------|----------|
| **F-1** | ~~**The ONNX backend is unavailable / the model cache is empty / the model fails to load**~~ | **REMOVED as a live risk (SM, 2026-12-16 ~15:40).** The ONNX backend **loads successfully from the local cache with no network access** (cold load 1,569 / 1,824 ms) ⇒ the pass is **not** blocked by this. **The guard itself stays** (defence in depth): the drain still **asserts `backendKind === 'onnx'`** before it writes and **aborts** if the active backend is anything else — it must **never** fall back to the hash backend, because writing a hash vector into `embedding` would silently poison the ONNX space. A hash fallback ⇒ **abort the pass**, leave the 581 quarantined, and report them in `stale_vectors`. |
| F-2 | **A single entry fails to embed** (an empty body, an encoding error) | that task goes through the normal failure path: transient ⇒ backoff + retry, terminal ⇒ dead-letter (`dead_lettered_at`, §11.3). The pass is **resumable** — the remaining rows still complete. The final state is reported, not forced. |
| F-3 | **The text changed since the vector was produced** | the re-embed uses the **current** text ⇒ the new vector describes the current content. The old hash vector is not comparable anyway, so nothing is lost. The `content_hash` is recomputed from the current text (recipe A) ⇒ a `content_hash` change is the signal that the text moved. **Note:** for the 581 rows this is not a "refresh" — the hash-space vector is **replaced** wholesale. |
| F-4 | **The active ONNX model id differs from the model id of the target space** (the one recorded on the 2,010 migrated ONNX rows, e.g. `Xenova/paraphrase-multilingual-MiniLM-L12-v2`) | the pass refuses to run (`KB_VECTOR_MODEL_MISMATCH`) — re-embedding into a different space would create the very mixing this pass exists to remove. **The comparison is against the ONNX rows' model id, NOT against the hash rows' `sin-hash-fallback`** — the hash rows are the ones being *replaced*, so their own model id is expected to differ. |

**Acceptance for the re-embed pass (467-R).**

| # | Criterion |
|---|---------|
| 467-R-1 | `SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` = **0** (after the pass) |
| 467-R-2 | `SELECT COUNT(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **2,591** |
| 467-R-3 | `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **1** (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) |
| 467-R-4 | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` = **0** — no hash vector ever reaches the ONNX column |
| 467-R-5 | the re-embed pass is **re-runnable**: a second run reports `requeued = 0`, `re-embedded = 0` (the dedupe + the `needs_reindex = false` filter make it idempotent) |

---
### 4.7 Index strategy and rationale

| Index | Definition | Why |
|-------|------------|-----|
| `idx_kv_embedding_hnsw` | `USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64)` | HNSW has **no training step**, does not need `ANALYZE`, and gives high recall at `ef_search ≥ 40`. Chosen per the Jira decision of 2026-12-16. |
| `idx_kv_entry_uidx` | `UNIQUE (entry_id)` | Required by the `ON CONFLICT(entry_id)` upsert (D-2) and by idempotency (AC-A.8). |
| `idx_kv_needs_reindex` | partial `WHERE needs_reindex` | Keeps the "stale" query cheap as the table grows. |
| `idx_kv_model` | `(model)` | Supports the provenance/staleness sweeps and the model-mismatch skip (AC-A.7). |
| `idx_kv_entry` (existing) | non-unique `(entry_id)` | Pre-existing; becomes redundant once `idx_kv_entry_uidx` exists. **Dropping it is out of scope** (dropping an index on a prod table is a lock-taking operation). Documented as R-7. |

**Query-time knob.** `SET LOCAL hnsw.ef_search = <n>` per transaction. Default **100** (higher recall, still much less than exact-scan cost); the benchmark sweeps `ef_search ∈ {40, 80, 100, 200}` to find the knee (§9.3).

**Why cosine distance (`<=>`) and not L2 (`<->`).** The existing exact-scan implementation scores with cosine similarity (`snapshot-retrieval.ts:117` → `cosineSimilarity`). Using `vector_cosine_ops` keeps the ANN ranking identical in *ordering* to the exact-scan ranking, which is what makes the recall@10 comparison in AC-A.5 meaningful.

### 4.8 Migration script — idempotent, dry-run, rollback

#### 4.8.1 File layout (new)

| File | Purpose |
|------|---------|
| `backend/scripts/kb-vector-store/migrate-vectors.mjs` | Backfill + report. **PLAN** (default) / **APPLY** (`npm run kb:vector:migrate:plan` / `:apply`). |
| `backend/scripts/kb-vector-store/verify-vectors.mjs` | Post-migration verification (§4.8.3). |
| `backend/scripts/kb-vector-store/drain-vectors.mjs` | Bounded drain of the 244 tasks (§11). |
| `backend/scripts/kb-vector-store/rollback-vectors.mjs` | DDL rollback (§4.8.4). |
| `backend/scripts/kb-vector-store/README.md` | Operator runbook (commands, order, stop conditions). |
| `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | The DDL ensure, also invoked by `pg-schema-ensure.ts`. |

New npm scripts in `backend/package.json` (owner: **SA4E-467**, §5.6). The **`:plan` / `:apply` alias pair is the primary operator surface**:

```json
"kb:vector:migrate":        "node scripts/kb-vector-store/migrate-vectors.mjs",
"kb:vector:migrate:plan":   "node scripts/kb-vector-store/migrate-vectors.mjs --dry-run",
"kb:vector:migrate:apply":  "node scripts/kb-vector-store/migrate-vectors.mjs --apply",
"kb:vector:verify":         "node scripts/kb-vector-store/verify-vectors.mjs",
"kb:vector:verify:drift":   "node scripts/kb-vector-store/verify-vectors.mjs --drift-measure",
"kb:vector:drain":          "node scripts/kb-vector-store/drain-vectors.mjs",
"kb:vector:drain:plan":     "node scripts/kb-vector-store/drain-vectors.mjs --dry-run",
"kb:vector:drain:apply":    "node scripts/kb-vector-store/drain-vectors.mjs --apply",
"kb:vector:rollback":       "node scripts/kb-vector-store/rollback-vectors.mjs",
"kb:vector:rollback:plan":  "node scripts/kb-vector-store/rollback-vectors.mjs --dry-run",
"kb:vector:rollback:apply": "node scripts/kb-vector-store/rollback-vectors.mjs --apply",
"kb:vector:benchmark":       "node scripts/kb-vector-store/benchmark-ann.mjs",
"kb:vector:benchmark:plan":  "node scripts/kb-vector-store/benchmark-ann.mjs --dry-run",
"kb:vector:benchmark:apply": "node scripts/kb-vector-store/benchmark-ann.mjs --apply"
```

> **⚠️ CLI contract — npm ≥ 11.12.0 (SM incident, 2026-12-16 ~15:40).** On the SM's machine **`npm run <script> -- --flag` swallows every flag**: the script receives `argv = []`. The SM proved it with an argv probe (`npm run probe -- --dry-run` ⇒ `[]`; `npm run probe -- -- --dry-run` ⇒ `["--dry-run"]`; `npm run probe -- apply` ⇒ `["apply"]`; an alias `"probe:apply": "node probe.mjs --apply"` ⇒ `["--apply"]`). ⇒ **Every command in this TDD is expressed as an `npm run` alias (K1), never as `npm run <script> -- --flag`** — otherwise DEV implements a CLI that silently runs in its default mode and QA cannot verify it.
>
> | Channel | Example | When |
> |---------|---------|------|
> | **K1 — the `package.json` alias** (canonical) | `npm run kb:vector:migrate:apply` | always, via `npm run` — **immune** to the npm bug (the flag lives inside the script string, npm never parses it) |
> | **K2 — an environment variable** | `KB_VECTOR_MODE=apply` | a dynamic value (target DB, limit, batch size) in CI / container exec |
> | **K3 — a command-line flag** | `node scripts/kb-vector-store/migrate-vectors.mjs --apply` | only when `node` is invoked **directly**; through `npm run` it needs **two** `--`: `npm run kb:vector:migrate -- -- --apply` |
>
> **Mode resolution inside the script (SA decision, fail-safe).** `mode = APPLY` only if an explicit mode signal is present (the alias's flag, or a direct `--apply`), else `KB_VECTOR_MODE`, else the default **`plan`**. If an explicit signal and `KB_VECTOR_MODE` **conflict**, the script **refuses** (exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes**) — it never silently picks one. (The SM charter fixes the channels and the three conditions; the conflict case is the SA's safe default.)
>
> **The self-proving header (SM §2.6).** Every script prints, as its **first line**, the resolved inputs and the resolved mode:
>
> ```
> argv: ["--apply"] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN
> ```
>
> The header is the evidence of *which* mode the script really ran in — a transcript that says "DRY RUN" while the process actually applied is exactly the failure this header prevents (the `db:uat:reset` incident of 2026-12-16).

#### 4.8.2 Modes and guarantees

**Modes are decided by an alias (K1) or an env var (K2), never by an ad-hoc flag passed through `npm run` (see the CLI contract above).**

| Mode | Canonical invocation (K1) | Env equivalent (K2) | Effect | Writes? |
|------|---------------------------|----------------------|--------|---------|
| **PLAN** (default) | `npm run kb:vector:migrate:plan` | `KB_VECTOR_MODE=plan` | SELECT the legacy rows, decode, classify, print the full report | **No** |
| **APPLY** | `npm run kb:vector:migrate:apply` | `KB_VECTOR_MODE=apply` | Perform the UPSERT in batches of 500 inside a transaction | Yes — **only** when the three conditions of §4.8.2.1 hold |
| **read-only — mode cố định PLAN** (verification) | `npm run kb:vector:verify` | *(none — the mode can not be changed)* | Read-only verification of the current table state (V-1 … V-10) | **No** |
| **read-only — mode cố định PLAN** (drift measurement) | `npm run kb:vector:verify:drift` | `KB_VECTOR_DRIFT_MEASURE=1` | The V-10 whole-population `legacy_text_drift_rate` measurement (§4.6.1b) | **No** |
| **read-only — mode cố định PLAN** (benchmark on the existing corpus) | `npm run kb:vector:benchmark:plan` | *(none — the mode can not be changed)* | Measure recall@10 + p95 over the **corpus that already exists** in the target (§9.3) | **No** |
| **APPLY** (benchmark: seed the 12,000-row real-ONNX corpus, then measure) | `npm run kb:vector:benchmark:apply` | `KB_VECTOR_MODE=apply` | Seed the **12,000** real-ONNX corpus and measure (§9.3) — **it is a write**, so it obeys the same three conditions as every other APPLY command | Yes — **only** when the three conditions of §4.8.2.1 hold |
| **APPLY** (mark stale) | `npm run kb:vector:migrate:apply` + `KB_VECTOR_MARK_STALE=1` | `KB_VECTOR_MARK_STALE=1` | Set `needs_reindex = true` for rows whose `backend_kind`/`model` differ from the active ones | Yes (guarded) |
| **APPLY** (re-enqueue) | `npm run kb:vector:migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` | `KB_VECTOR_REQUEUE_STALE=1` | **New (§4.6.5).** Insert a `VECTOR_EMBEDDING` task for every row with `needs_reindex = true` (the 581 hash rows) so the **real ONNX backend** re-embeds them. Bounded by `KB_VECTOR_LIMIT` (default 581). Never enqueues a row that already has an open task (the dedupe of §7.1 of SA4E-468 applies) | Yes (guarded) |

> **The two read-only commands have a FIXED mode = PLAN (SM charter §2.5, C-3).** `kb:vector:verify` and `kb:vector:verify:drift` have **no `:plan` / `:apply` pair** — their mode is **not selectable**. ⇒ If `KB_VECTOR_MODE=apply` (or an explicit `--apply` signal) reaches either of them, the script **refuses**: exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes** — it has **no apply branch at all**. The same rule applies to `kb:vector:benchmark:plan` (§4.8.2, read-only). The env column of those rows therefore carries **no `MODE` variable**.

> **Mutual exclusion of the two migration sub-modes (SM charter C-1).** `KB_VECTOR_MARK_STALE` and `KB_VECTOR_REQUEUE_STALE` are **mutually exclusive**: setting **both** to `1` ⇒ the script **refuses** with exit `2`, the error code **`KB_VECTOR_MODE_CONFLICT`**, **one** reason line naming both variables, and **zero writes**. The two sub-modes mutate different things (`needs_reindex` vs the task queue) and running them together would make the report ambiguous (a row could be marked stale **and** enqueued in the same pass, with the `claimed` counter no longer attributable) ⇒ the combination is refused rather than ordered. The same rule applies to the direct-flag form: `--mark-stale --requeue-stale` ⇒ the same refusal. 467 is the **only** ticket that uses these two variables (§4.8.2, §6.3, §12.5).

**The remaining knobs** (K3 — a flag, usable when `node` is invoked directly; each has an env equivalent so the operator never needs a flag through `npm run`):

| Knob | Env equivalent | Effect |
|------|----------------|--------|
| `--limit N` | `KB_VECTOR_LIMIT` | Bound the work |
| `--batch-size N` | `KB_VECTOR_BATCH_SIZE` | Bound the work |
| `--concurrency N` | `KB_VECTOR_CONCURRENCY` | The drain's parallelism |
| `--sample N` | `KB_VECTOR_SAMPLE` | The verification sample size |
| `--reembed-sample N` | `KB_VECTOR_REEMBED_SAMPLE` | The re-embed probe sample size |
| `--database <name>` | `KB_VECTOR_TARGET_DB` | The **expected** target database. The script still re-reads `current_database()` after connecting and aborts on a mismatch — it is a guard, **not** a selector |
| `--allow-prod` | `KB_VECTOR_ALLOW_PROD=1` | Permit the target **`sa4e_db`** (prod). Without it, a prod target is refused (P-5) |

> **The three simultaneous conditions for APPLY (SM §2.3).** The mode alone never authorises a write. `mode = APPLY` **and** all three of the following must hold, otherwise the script **aborts** with its own error code, prints **one** reason line and performs **zero writes**:
>
> | # | Condition | 467 | Error code |
> |---|-----------|-----|------------|
> | 1 | **Target DB allow-list** | `current_database()` = `sa4e_db_uat`; prod `sa4e_db` only with `KB_VECTOR_ALLOW_PROD=1` | `KB_VECTOR_WRONG_DATABASE` / `KB_VECTOR_PROD_NOT_ALLOWED` |
> | 2 | **Write guard** | `KB_VECTOR_ALLOW_WRITE=1` | `KB_VECTOR_WRITE_NOT_ALLOWED` |
> | 3 | **Backup verified** | `KB_VECTOR_BACKUP_VERIFIED=1` (replaces the old `--i-have-a-backup` flag) | `KB_VECTOR_BACKUP_NOT_VERIFIED` |

**Idempotency (AC-A.8).** The UPSERT targets `(entry_id)` with a unique index. Running the **APPLY** mode twice yields **0** new rows and **0** errors; the second run reports `migrated=0` (the 2,010 ONNX rows are already present and unchanged) and `skipped=581` (the hash rows are still hash ⇒ still skipped — their bytes and provenance are already recorded, so nothing is rewritten). The script asserts this by comparing the row count and a checksum of `(entry_id, content_hash, model, dimensions, backend_kind, needs_reindex)` before and after.

**Safety.** The script **refuses** to write unless the target database is **`sa4e_db_uat`** (the UAT) — prod (`sa4e_db`) additionally requires `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup — and unless `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` are both present (§4.8.2.1 P-5/P-6). It never issues `DELETE`, `TRUNCATE` or `DROP` except in `rollback-vectors.mjs`, which itself requires the same three conditions and prints the exact statements it will run.

#### 4.8.2.1 Pre-flight environment check — fail-safe (no silent fallback)

Every script in this directory (`migrate-vectors.mjs`, `verify-vectors.mjs`, `drain-vectors.mjs`, `rollback-vectors.mjs`) performs this check **before any DDL or DML**, in this order:

| # | Check | Query / action | On failure |
|---|-------|----------------|------------|
| P-1 | The target is PostgreSQL | `SELECT current_database()` + a dialect probe | **abort** — a SQLite target is not an error for 467 (SQLite is logical parity only), but the PG scripts refuse to run against it |
| P-2 | The **server** version | `SELECT version()` → parse the major/minor | **abort** if the major < 12 (`KB_VECTOR_UNSUPPORTED_PG_VERSION`) |
| P-3 | The `vector` **extension** exists | `SELECT extversion FROM pg_extension WHERE extname = 'vector'` | **abort** if there is no row (`KB_VECTOR_NO_PGVECTOR`). The script does **not** attempt `CREATE EXTENSION` on its own: creating an extension needs superuser and is an **operator/DBA action**, not a side effect of a migration script |
| P-4 | The **extension** version | the same `extversion` vs the minimum **0.5.0** (§4.3) | **abort** if it is older (`KB_VECTOR_PGVECTOR_TOO_OLD`) |
| P-5 | The **target database** | `SELECT current_database()` vs `KB_VECTOR_TARGET_DB` (default `sa4e_db_uat`) | **abort** unless the target is **`sa4e_db_uat`**; the prod database `sa4e_db` is accepted **only** with `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup (`KB_VECTOR_WRONG_DATABASE` / `KB_VECTOR_PROD_NOT_ALLOWED`) |
| P-6 | The **write guard** (only in **APPLY** mode) | `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` (the old `--i-have-a-backup` flag is replaced by the env var) | **abort** (`KB_VECTOR_WRITE_NOT_ALLOWED` / `KB_VECTOR_BACKUP_NOT_VERIFIED`) |
| P-7 | The advisory lock (only in **APPLY** mode) | `pg_try_advisory_lock(...)` | **abort** (`KB_VECTOR_LOCK_HELD`) |
| P-8 | The **endpoint** comes from the environment | `DATABASE_URL` or `PGHOST` + `PGPORT` + `PGUSER` + `PGDATABASE` — **never** a hardcoded host or port | **abort** (`KB_VECTOR_NO_DATABASE_URL`) |

**The fail-safe contract.** Every abort is: a **non-zero exit code**, a **single-line `reason` on stderr** carrying the measured values, and **zero writes**. The script never "tries anyway" and never downgrades to the bytea-only schema.

> **The CLI contract applies to the pre-flight too (npm ≥ 11.12.0).** The pre-flight reads the **mode** from the alias / the env var, **not** from an ad-hoc flag passed through `npm run` (the npm bug of 2026-12-16 swallows it — see the CLI contract of §4.8). ⇒ The pre-flight refuses **before** the first query when the mode cannot be resolved, and its **first** stdout line is the self-proving header (`argv: […] · env: … · mode: PLAN|APPLY`). A missing condition (target allow-list · `KB_VECTOR_ALLOW_WRITE` · `KB_VECTOR_BACKUP_VERIFIED`) ⇒ the matching error code, **one** reason line, **zero writes** — the same contract for PLAN and APPLY, except that PLAN has no write guard to check.

> **Why the version gate is mandatory even though the UAT and prod are the same server (D-8).** The gate is not about the *current* topology — it is about the **script being runnable against an arbitrary target**. A copy of the script (or a future environment: a CI container, a laptop, a restored snapshot) may point at an engine without pgvector; the gate makes that failure **explicit and harmless** instead of a partial DDL. The check is cheap (two catalog queries) and runs before the first write.

**The prod boundary — the accidental-damage guard (P-5).** The UAT lives in the **same** Postgres instance as prod, so a mis-pointed `DATABASE_URL` would write to **prod data**. The guard is therefore a hard rule, not a convention:

| Target database | Required signals | Backup | Effect |
|-----------------|------------------|--------|--------|
| `sa4e_db_uat` (the default) | `mode = APPLY` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` | the UAT backup (`npm run db:uat:backup`, DevOps) | the script proceeds |
| `sa4e_db` (prod) | `mode = APPLY` **and** `KB_VECTOR_ALLOW_PROD=1` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` | the prod dump must exist and be verified: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | the script proceeds **and** the report marks `target: "prod"` |
| anything else | — | — | **abort** (`KB_VECTOR_WRONG_DATABASE`) |

The script also **re-reads `current_database()` after connecting** — it never trusts the name in the connection string, and it never trusts the `--database` argument alone.

> **The DevOps layer can not write prod either — but 467 still needs its own prod guard.** The `db:uat:*` scripts (DevOps) have a **hard allow-list** of managed databases: `sa4e_db_uat`, `sa4e_db_uat_scratch` and their derived staging / retired names (`*_restore`, `*_old`) — the prod database **`sa4e_db` is NOT in that list** and is refused by `assertManagedName` (`backend/scripts/db/uat-db-lib.mjs:78-89`), on top of `assertNotLiveDatabase`, which refuses the live database of `database.json` (`uat-db-lib.mjs:62-67`). ⇒ The DevOps layer **can not** accidentally write prod. **But that guard does not cover 467's own scripts** (`kb:vector:*` talk to the database directly, they do not go through `db:uat:*`), so 467 keeps its **own** prod guard: `KB_VECTOR_ALLOW_PROD=1` **and** `KB_VECTOR_ALLOW_WRITE=1` **and** `KB_VECTOR_BACKUP_VERIFIED=1` (condition 1 of §4.8.2.1 P-5). **Two independent layers, each with its own allow-list** — a defect in one does not open the other.

**The version output is part of the report.** Every report (JSON + Markdown) carries the measured `pgVersion`, `pgvectorVersion`, `database`, `host` and the resolved `endpoint`, so the evidence of *which* engine produced the numbers is never ambiguous.

```javascript
// backend/scripts/kb-vector-store/preflight.mjs (new)
export const MIN_PG_MAJOR = 12;
export const MIN_PGVECTOR = '0.5.0';
export const UAT_DATABASE = 'sa4e_db_uat';
export const PROD_DATABASE = 'sa4e_db';

/** Thrown for every pre-flight abort; the CLI prints `reason` and exits non-zero. */
export class PreflightError extends Error {
  constructor(code, message, measured) {
    super(message);
    this.code = code;
    this.measured = measured;
  }
}

/** Compares two `major.minor.patch` strings; returns <0, 0, >0. Local helper (no new dependency). */
function compareSemver(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Verifies the engine AND the target database BEFORE any DDL/DML.
 * Fail-safe: a missing/too-old pgvector aborts the run instead of silently
 * degrading to bytea-only; an unexpected target database aborts before prod
 * can be touched.
 */
export async function assertVectorPreFlight(client, { allowWrite, allowProd }) {
  const pg = await client.query('SELECT version() AS v, current_database() AS db');
  const raw = pg.rows[0].v;
  const database = pg.rows[0].db;

  const major = Number(/PostgreSQL (\d+)\./.exec(raw)?.[1] ?? 0);
  if (major < MIN_PG_MAJOR) {
    throw new PreflightError('KB_VECTOR_UNSUPPORTED_PG_VERSION', `PG ${major} < ${MIN_PG_MAJOR}`, raw);
  }
  const ext = await client.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  if (ext.rowCount === 0) {
    // Fail-safe: do NOT CREATE EXTENSION here - that needs superuser and is an operator action.
    throw new PreflightError('KB_VECTOR_NO_PGVECTOR', 'the vector extension is absent', raw);
  }
  const pgvectorVersion = ext.rows[0].extversion;
  if (compareSemver(pgvectorVersion, MIN_PGVECTOR) < 0) {
    throw new PreflightError('KB_VECTOR_PGVECTOR_TOO_OLD', `pgvector ${pgvectorVersion} < ${MIN_PGVECTOR}`, pgvectorVersion);
  }
  // The target guard: the UAT is the default; prod needs an explicit opt-in.
  if (database !== UAT_DATABASE) {
    if (database !== PROD_DATABASE) {
      throw new PreflightError('KB_VECTOR_WRONG_DATABASE', `unexpected database '${database}'`, database);
    }
    if (!allowProd) {
      throw new PreflightError('KB_VECTOR_PROD_NOT_ALLOWED', 'prod requires KB_VECTOR_ALLOW_PROD=1 + KB_VECTOR_BACKUP_VERIFIED=1', database);
    }
  }
  if (allowWrite && process.env.KB_VECTOR_ALLOW_WRITE !== '1') {
    throw new PreflightError('KB_VECTOR_WRITE_NOT_ALLOWED', 'the write guard env var is not set', 'read-only');
  }
  return { pgVersion: raw, pgvectorVersion, database, target: database === PROD_DATABASE ? 'prod' : 'uat' };
}
```

#### 4.8.3 Verification steps (`verify-vectors.mjs`)

| # | Check | Expected |
|---|-------|----------|
| V-1 | `SELECT COUNT(*) FROM knowledge_vectors` (provenance completeness) | **2,591** — every legacy row has `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `source`, `provenance_source` (AC-A.1) |
| V-1b | `SELECT COUNT(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **2,010** right after the migration (the ONNX group) → **2,591** after the re-embed pass of §4.6.5 |
| V-1c | `SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` | **581** right after the migration (the quarantined hash group) → **0** after the re-embed pass |
| V-1d | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` | **0** — a hash vector must never reach the ONNX column (§4.6.3) |
| V-2 | `SELECT COUNT(*) FROM knowledge_vectors WHERE vector_dims(embedding) <> 384` | 0 |
| V-3 | `SELECT COUNT(*) FROM knowledge_vectors WHERE content_hash = '' OR model IS NULL OR dimensions IS NULL` | 0 |
| V-4 | self-distance: `embedding <=> embedding` over a 200-row sample | max ≤ 1e-6 |
| V-5 | bytea/pgvector agreement over a 200-row sample | 200/200 identical |
| V-6 | **re-embed verification**: 50 rows stratified by type **from the ONNX group only**, re-embedded with the live ONNX backend, cosine vs the stored vector | ≥ 0.95 for every row; min/p50 recorded in the report. **The hash group is excluded from this check** — a hash vector is not comparable with an ONNX embedding (§4.6.1) |
| V-7 | `EXPLAIN (ANALYZE, BUFFERS)` the ANN query on the ≥10k corpus | plan shows `Index Scan using idx_kv_embedding_hnsw` (or a Bitmap Index Scan), **not** `Seq Scan` |
| V-8 | idempotency: run the **APPLY** mode twice (`npm run kb:vector:migrate:apply`), compare row count + checksum | identical |
| V-9 | **space homogeneity**: `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **1** — the searchable corpus lives in exactly one vector space (§4.6.5 467-R-3) |
| **V-10** | **text drift**: for **every** migrated ONNX row, compute `cosine(stored_embedding, fresh ONNX embedding of the current text, recipe A)`; count the rows with `cosine < 0.95` | the **exact** `legacy_text_drift_rate` over the **whole 2,010** population (not a sample) is written to the report artefact and served by `stats` (§6.1). **Expect ≈ 41 %** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b). **REPORTING-ONLY — this check NEVER fails the verification and NEVER gates AC-A.1 / AC-A.4 / AC-A.5** (the drift is a 4-month ingest-history consequence, not a migration defect — SM decision 2026-12-16 ~15:40). Cost ≈ 2,010 × 40 ms ≈ **80 s** |

#### 4.8.4 Rollback

```sql
-- npm run kb:vector:rollback:apply   (with KB_VECTOR_ALLOW_WRITE=1 + KB_VECTOR_BACKUP_VERIFIED=1)
-- WARNING: drops the ANN column and its data. The pre-existing bytea columns
-- (knowledge_entries.vector, knowledge_vectors.vector) are NEVER dropped,
-- so the pre-migration state is fully restorable by re-running the migration.
DROP INDEX IF EXISTS idx_kv_embedding_hnsw;
DROP INDEX IF EXISTS idx_kv_embedding_ivfflat;
DROP INDEX IF EXISTS idx_kv_needs_reindex;
DROP INDEX IF EXISTS idx_kv_model;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedding;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS content_hash;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS source;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS backend_kind;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS needs_reindex;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_source;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_confidence;
ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedded_at;
-- NOTE: idx_kv_entry_uidx is intentionally NOT dropped — the ON CONFLICT
-- upsert in code-summary.ts:130-137 depends on it (D-2).
```

**Rollback safety:** dropping a column is metadata-only in PostgreSQL (the space is reclaimed later by `VACUUM`), takes a short `ACCESS EXCLUSIVE` lock, and does not touch the legacy bytea data. **Therefore the rollback is safe even without the backup** — the backup remains mandatory as a matter of policy (C-1).

**The UAT is the rollback drill (the decisive advantage of the DB-UAT approach).** Because the UAT is a **separate database on the same server**, the full rollback → re-apply cycle can be executed at production fidelity **before** prod is touched:

| # | Drill step | Environment | Pass criterion |
|---|-------------|-------------|-----------------|
| D-1 | migrate in **APPLY** mode on the UAT: `npm run kb:vector:migrate:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | `sa4e_db_uat` | V-1 … V-6 pass (§4.8.3): **2,591** rows with full provenance, **2,010** searchable, **581** quarantined |
| D-2 | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | `sa4e_db_uat` | the `embedding` column and the provenance columns are gone; `knowledge_vectors` is back to 0 rows; the **legacy bytea columns are untouched** |
| D-3 | re-run the migration in **APPLY** mode: `npm run kb:vector:migrate:apply` | `sa4e_db_uat` | **2,010** rows migrated + **581** quarantined again; the report is identical to D-1 (**idempotent** — AC-A.8) |
| D-4 | `npm run db:uat:reset` (the **PLAN** mode of the DevOps script) then `npm run db:uat:reset:apply` | `sa4e_db_uat` | the UAT returns to the seeded prod dump state — the last-resort recovery of the UAT itself |

> **Prod is not part of the drill.** The rollback on prod remains available (§4.8.4) but is only exercised if a prod step fails, and the prod backup (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, validated: `pg_restore --list` → 672 TOC entries) is the recovery path.

> **The DevOps `db:uat:*` contract — MEASURED, not assumed (SM charter C-5, closed 2026-12-16 ~17:00).** 467 only **references** these scripts; it never modifies `backend/scripts/db/**` (DevOps owns them). The contract was read from the shipped code:
>
> | Item | The real value | Evidence |
> |------|----------------|----------|
> | The alias catalogue (K1) | `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · `db:uat:down:apply` · `db:uat:env` | `backend/package.json:32-39` |
> | The teardown alias | **`db:uat:down:apply`** (= `node scripts/db/uat-db-down.mjs --yes`) — **there is no `db:uat:down:yes`** | `backend/package.json:38` |
> | The apply signal (reset) | **`DB_UAT_APPLY=1`** — there is **no** `DB_UAT_MODE` | `backend/scripts/db/uat-db-lib.mjs:132-146` |
> | The apply signal (down) | **`DB_UAT_DOWN=1`** — the charter's `DB_UAT_ALLOW_DROP` does **not** exist | `uat-db-lib.mjs:149-159` |
> | The target database | **`DB_UAT_TARGET=<db>`** — the charter's `DB_UAT_TARGET_DB` does **not** exist | `uat-db-lib.mjs:96-104` |
> | The source dump | **`DB_UAT_SOURCE=<path>`** (default `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`) | `uat-db-lib.mjs:111-117` |
> | The target allow-list | `sa4e_db_uat` · `sa4e_db_uat_scratch` · `*_restore` · `*_old` — **prod `sa4e_db` is refused** by `assertManagedName` | `uat-db-lib.mjs:12-14, 69-89` |
> | The live-DB guard | `assertNotLiveDatabase` refuses the live database of `database.json` | `uat-db-lib.mjs:62-67` |
> | The npm-config rule | `npm_config_apply` / `npm_config_dry_run` / `npm_config_yes` **never** grant authorisation — they only produce a warning | `uat-db-lib.mjs:142-144, 170-188` |
> | The base aliases | `db:uat:reset` and `db:uat:down` carry **no destructive flag** | `backend/package.json:34, 37` |
>
> **Evidence — the DevOps safety audit, 8/8 PASS:** `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` — A: no forbidden docker volume/prune/down commands · B: no `DROP DATABASE` targeting prod `sa4e_db` · C: the `DROP DATABASE` is guarded by the `assertManagedName` allow-list (2 call-sites) · D: reset/down are safe-by-default (an explicit opt-in is required) and `npm_config_apply` never grants authorisation · E: no executable `drop schema … cascade` path remains (atomic staging/swap only) · F: `rm -f` is only used for temp files inside the container · G: the base `package.json` scripts carry no destructive flag, only the `:apply` aliases do · H: `assertNotLiveDatabase` refuses the live database. **`# RESULT: ALL CHECKS PASSED`.**
>
> ⇒ **Consequence for 467:** the UAT can be rebuilt with `npm run db:uat:reset` (PLAN) → `npm run db:uat:reset:apply` (APPLY), and torn down with `npm run db:uat:down:apply` — **never** `db:uat:down:yes`. And because the prod database is **outside** the DevOps allow-list, the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — two independent layers.

### 4.9 Query patterns

**Q-1 — ANN top-k (PostgreSQL, the new indexed path).**

```sql
-- Caller supplies the query vector as a pgvector literal (same formatter as §4.5).
SET LOCAL hnsw.ef_search = 100;
SELECT v.entry_id,
       v.embedding <=> $1::vector AS distance,
       e.source, e.type, e.summary
FROM knowledge_vectors v
JOIN knowledge_entries e ON e.id = v.entry_id
WHERE v.embedding IS NOT NULL
  AND v.needs_reindex = false
  AND v.dimensions = 384
  AND v.model = $2
ORDER BY v.embedding <=> $1::vector
LIMIT $3;
```

Notes: the `model = $2` predicate is what enforces AC-A.7 at the query level (a vector from another space is not scored at all); the read path additionally validates the returned rows in the application and skips + logs any mismatch (defence in depth).

**Q-2 — exact-scan fallback (PostgreSQL and SQLite).**

```sql
SELECT v.entry_id, v.vector, v.model, v.dimensions, v.content_hash
FROM knowledge_vectors v
WHERE v.needs_reindex = false AND v.dimensions = 384
ORDER BY v.entry_id;
```

The application then computes the cosine exactly as `snapshot-retrieval.ts:114-119` does and sorts. This path is **O(N) in RAM** and is therefore only acceptable as a fallback (§9.2 sets the circuit-breaker threshold).

**Q-3 — provenance/staleness sweep.**

```sql
SELECT backend_kind, model, dimensions, needs_reindex, COUNT(*)
FROM knowledge_vectors GROUP BY 1,2,3,4 ORDER BY 5 DESC;
```

**Q-4 — drain candidate selection.**

```sql
SELECT id, entry_id, payload, retry_count, max_retries
FROM pending_tasks
WHERE task_type = 'VECTOR_EMBEDDING' AND status = 'PENDING'
ORDER BY priority DESC, created_at ASC
LIMIT $1;
```

(mirrors `PendingTaskRepositoryWrites.ts:57-62`)

**Measured EXPLAIN evidence on prod (read-only, 2026-12-16).** With `knowledge_vectors` empty, `EXPLAIN` on Q-1 cannot produce an index scan — there is nothing to scan. The AC-A.3 evidence is therefore produced on the ≥10k test corpus (§9.3). On prod, the **plan-shape** evidence is the `EXPLAIN` of the UPSERT, which **failed** with *"there is no unique or exclusion constraint matching the ON CONFLICT specification"* — this is the D-2 evidence and it is recorded verbatim in the migration report.

### 4.10 Data volume estimates

| Quantity | Formula | Value |
|----------|---------|-------|
| Legacy vectors to migrate | measured | **2,591** (2,010 ONNX → migrated; 581 hash → quarantined, then re-embedded) |
| Rows after the drain (if every pending task succeeds) | 2,591 (2,010 migrated + 581 re-embedded) + 244 | **2,835** |
| Vector payload per row | 384 × 4 B | 1,536 B |
| pgvector column size | 384 × 4 B + header | ~1,540 B |
| Bytea column size (already present) | 1,536 B | 1,536 B |
| HNSW index size (m=16) | ~1.3-1.6 × the vector data for 384 dims | ~5-6 MB at 10k rows; ~0.6 GB at 1 M rows |
| 10,000-row benchmark corpus | 10,000 × 1,536 B | 15.4 MB vectors + ~5.6 MB HNSW |
| `code_embedding` (code path, **out of scope**) | measured | 1,462,086 rows |

---
## 5. Class / Module Design

### 5.1 Package structure (new)

```text
backend/src/modules/memory/vector/
  models.ts                 (new)  — shared types: DecodedVector, ProvenanceVerdict, VectorSearchHit, MigrateReport
  bytea-to-vector.ts        (new)  — decodeFloat32Vector(), toPgVectorLiteral()   [§4.5]
  provenance.ts             (new)  — classifyLegacyVector(), contentHash(), backendKind detection  [§4.6]
  vector-store.ts           (new)  — KbVectorStore: upsert/read/verify against the adapter
  vector-search.ts          (new)  — KbVectorSearchService: ANN + degrade-with-warning fallback
  vector-drain.ts           (new)  — bounded drain of the 244 VECTOR_EMBEDDING tasks
  __tests__/
    bytea-to-vector.test.ts        (new)
    provenance.test.ts             (new)
    vector-migrate.it.test.ts      (new)
    kb-ann-search.it.test.ts       (new)
    vector-drain.test.ts           (new)

backend/src/modules/memory/migrations/
  008-kb-vector-ann.ts      (new)  — idempotent PG DDL ensure  [§4.3]

backend/scripts/kb-vector-store/
  migrate-vectors.mjs       (new)
  verify-vectors.mjs        (new)
  drain-vectors.mjs         (new)
  rollback-vectors.mjs      (new)
  README.md                 (new)
```

**Modified files** (467 scope only): `pg-schema-ensure.ts`, `schema/tables.ts`, `schema/indexes.ts`, `task-queue/code-summary.ts` (only `processVectorEmbeddingTask`), `admin/db/kb-embeddings.ts`, `server/routes/kb-vector-routes.ts` (new), `server/HttpRouteRegistrar-routes.ts` (one line), `backend/package.json` (4 scripts).

### 5.2 Key interfaces

```typescript
// backend/src/modules/memory/vector/models.ts (new)
export type VectorBackendKind = 'onnx' | 'hash';

export interface VectorSearchHit {
  readonly entryId: number;
  readonly score: number;          // cosine similarity in [0,1]; higher is better
  readonly source: string | null;
  readonly type: string;
  readonly summary: string;
  readonly retrievalMode: 'ann' | 'exact_scan_fallback';
}

export interface VectorSearchOptions {
  readonly limit?: number;          // default 10
  readonly efSearch?: number;        // default 100 (hnsw.ef_search)
  readonly model?: string;           // active model id; rows with another model are skipped
  readonly projectId?: string;       // scope filter, same convention as the KB engine
}

export interface VectorSearchResult {
  readonly hits: VectorSearchHit[];
  readonly mode: 'ann' | 'exact_scan_fallback';
  readonly degraded: boolean;       // true when the fallback was used -> MUST be logged
  readonly skipped: { dimension: number; model: number };  // AC-A.7 counters
}

// backend/src/modules/memory/vector/vector-search.ts (new)
export interface KbVectorSearchService {
  search(queryVector: Float32Array, options?: VectorSearchOptions): Promise<VectorSearchResult>;
}

// backend/src/modules/memory/vector/vector-store.ts (new)
export interface KbVectorStore {
  upsert(row: KnowledgeVectorRow): Promise<void>;
  countByProvenance(): Promise<Record<string, number>>;
  findByEntryId(entryId: number): Promise<KnowledgeVectorRow | undefined>;
}

// backend/src/modules/memory/vector/vector-drain.ts (new)
export interface VectorDrainOptions {
  readonly limit: number;          // max tasks to process in this run
  readonly batchSize: number;      // default 50
  readonly concurrency: number;    // default 2
  readonly dryRun: boolean;        // default true
}
export interface VectorDrainReport {
  readonly claimed: number;
  readonly completed: number;
  readonly failed: number;
  readonly deadLettered: number;
  readonly skipped: number;
  readonly errors: Array<{ taskId: number; error: string }>;
}
```

### 5.3 Design patterns used

| Pattern | Where | Why it matches the codebase |
|---------|-------|------------------------------|
| **Strategy** | Embedding backend selection | Already used: `EmbeddingBackend` / `OnnxEmbeddingBackend` / `HashEmbeddingBackend` (`EmbeddingService.ts:113-126`). 467 does not add a backend. |
| **Adapter / dialect port** | `KbVectorStore` over `DatabaseAdapter` | The repo already abstracts SQL behind `DatabaseAdapter` with `DialectHelper` (`DialectHelper.ts:7-24`). |
| **Facade** | `KbVectorSearchService` | The memory module already exposes a facade (`MemoryEngine`, `core.ts:24-32`). |
| **Repository** | Reads of `knowledge_vectors` / `pending_tasks` | Existing: `PendingTaskRepositoryBase` / `...Reads` / `...Writes`. |
| **Strategy — ANN vs exact scan** | `vector-search.ts` | Two interchangeable strategies behind one interface; the selection is by engine + availability, never by silent guessing. |
| **Circuit breaker** | Fallback to exact scan | New in 467: after N consecutive ANN failures in a process, the breaker opens for M seconds (§9.2). |
| **Batch / bounded loop** | Drain runner | Existing precedent: `claimBatch` (`PendingTaskRepositoryWrites.ts:57-72`), `retryAllFailed` 500-row bound (`PendingTaskRepositoryWrites.ts:134-153`). |

### 5.4 Dependency injection

| Dependency | Provided by | Injection style |
|-----------|-------------|-----------------|
| `DatabaseAdapter` | the memory module builder | constructor (existing convention, e.g. `MemoryEngine` constructor `core.ts:28-32`) |
| `EmbeddingService` | singleton `EmbeddingService.getInstance()` (`EmbeddingService.ts:34-39`) | injected via the constructor so tests can `setBackend` (`EmbeddingService.ts:45-48`) |
| `Logger` (pino) | module builder | constructor (existing convention) |
| `PendingTaskRepository` | the memory module | constructor (existing convention: `TaskWorker`) |
| Config (active model id, active backend kind) | `loadConfig()` (`EmbeddingService.ts:117-123`) | read at call time, not cached, so a model swap is picked up immediately |

No service locator, no global mutable state beyond the existing `EmbeddingService` singleton.

### 5.5 Error handling strategy

| Situation | Handling | Log level | Caller sees |
|-----------|----------|-----------|-------------|
| ANN query fails (index missing, extension missing, planner error) | catch → switch to the exact-scan strategy; set `degraded = true` | **warn** with `{ err, fallback: 'exact_scan' }` | the same result shape; `degraded: true` |
| Vector row has wrong dimension / wrong model | skip the row, count it in `skipped` | **warn** per row (aggregated per query to avoid log floods) | the row is simply absent |
| Stored bytea length ≠ 1536 | treat as non-decodable | warn | row absent, `skipped` |
| Legacy row is not ONNX-signature | skip with reason `hash_backend_signature_not_comparable` | info | row absent, reported in the migration report |
| Task fails terminally during the drain | `markFailed` + `dead_lettered_at = NOW()` | warn | dead-letter report |
| Task fails transiently during the drain | `markFailed` + retry within `max_retries` | debug | retry report |

**Exception hierarchy:** no new exception classes are introduced for the read path (the failure modes are *degradations*, not exceptions). The migration scripts use plain `Error` with a machine-readable `code` prefix (e.g. `KB_VECTOR_BACKUP_NOT_VERIFIED`, `KB_VECTOR_WRONG_DATABASE`, `KB_VECTOR_WRITE_NOT_ALLOWED`, `KB_VECTOR_MODE_CONFLICT`) so the operator can grep them.

### 5.6 File ownership matrix — SA4E-467 vs SA4E-468 (parallel execution)

Both tickets are **In Progress** at the same time (Jira, 2026-12-16). The table below is the contract that prevents merge conflicts. **A ticket MUST NOT edit a file owned by the other ticket.**

#### 5.6.1 Files owned exclusively by SA4E-467

| File | Action |
|------|--------|
| `backend/src/modules/memory/vector/**` (all new files) | create |
| `backend/src/modules/memory/vector/__tests__/**` | create |
| `backend/src/modules/memory/migrations/008-kb-vector-ann.ts` | create |
| `backend/scripts/kb-vector-store/**` | create |
| `backend/src/database/migration/pg-schema-ensure.ts` | modify — add **one** call to the new migration |
| `backend/src/modules/memory/schema/tables.ts` | modify — `knowledge_vectors` columns only |
| `backend/src/modules/memory/schema/indexes.ts` | modify — `knowledge_vectors` indexes only |
| `backend/src/modules/memory/task-queue/code-summary.ts` | modify — **only** `processVectorEmbeddingTask` (lines 107-139) |
| `backend/src/admin/db/kb-embeddings.ts` | modify — prefer the `embedding` column |
| `backend/src/server/routes/kb-vector-routes.ts` | create |
| `backend/src/server/HttpRouteRegistrar-routes.ts` | modify — **one** line, inside `mountCoreApiRoutes` |
| `backend/package.json` | modify — 4 `kb:vector:*` scripts (hotspot H-1, §5.6.4) |

#### 5.6.2 Files owned exclusively by SA4E-468

| File | Action |
|------|--------|
| `backend/src/modules/memory/task-queue/backlog-drain.ts` | create |
| `backend/src/modules/memory/task-queue/dead-letter.ts` | create — **the shared dead-letter contract**. **The exact exports 467 imports** (canonical, as implemented in the 468 T+0 slice — commit `a605290d`): `markDeadLettered(db: DatabaseAdapter, taskId: number, errorClass: string, error: string): Promise<void>` · `decideDeadLetter(error: string \| null \| undefined): DeadLetterDecision` · `interface DeadLetterDecision { errorClass; action: 'dead_letter' \| 'retry_with_backoff' \| 'requeue_after_fix'; terminal; reason }` · the `DeadLetterAction` union type |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryWrites.ts` | modify — dedupe, dead-letter, `retryAllFailed` exclusion |
| `backend/src/modules/memory/task-queue/PendingTaskRepositoryReads.ts` | modify — stats per task_type |
| `backend/src/modules/memory/task-queue/task-lifecycle.ts` | modify — dead-letter on terminal failure |
| `backend/src/modules/memory/task-queue/models.ts` | modify — add `dead_lettered_at` to `PendingTask` |
| `backend/src/modules/memory/metrics/corpus-metrics.ts` | create |
| `backend/src/modules/memory/search-filters.ts` | modify — `include_worker_findings` |
| `backend/src/modules/memory/engine/search-filter-sql.ts` | modify |
| `backend/src/modules/memory/dispatchers/search.ts` | modify |
| `backend/src/modules/memory/definitions/search.ts` | modify — `mem_search` tool schema |
| `backend/src/engine/enrichment/CodeEnrichmentPromptBuilder/token-budget.ts` | modify — the overflow root-cause fix |
| `backend/src/engine/enrichment/CodeEnrichmentHandler.ts` | modify |
| `backend/src/server/routes/enrichment-status-routes.ts` | modify — metric + drain endpoints (already mounted) |
| `backend/package.json` | modify — 3 `kb:backlog:*` scripts (hotspot H-1) |

#### 5.6.3 Files owned by NEITHER ticket (must not be touched in wave 0')

| File | Why |
|------|-----|
| `backend/src/modules/memory/engine/core.ts` | 467 exposes the vector read path as a **service**; 468 changes only the filter builder. The wiring of the vector path into `mem_search` is **SA4E-461** ("đường RRF của KB", which lists SA4E-467 as a dependency — IMPLEMENTATION_PLAN.md:535). |
| `backend/src/engine/retrieval/snapshot-retrieval.ts` | The code-path exact scan over 1,462,086 `code_embedding` rows is a **different corpus**; ANN for it is explicitly out of scope (Jira "Out of scope"). |
| `extension/src/pi-workflow/**` | SA4E-445 lane; C-6 guardrail. |
| `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` | C-6 guardrail. |

#### 5.6.4 Shared hotspots and their resolution rules

| # | Hotspot | Risk | Resolution rule |
|---|---------|------|-----------------|
| H-1 | `backend/package.json` (both add `scripts`) | Low — same file, different hunks if 467 inserts after `db:uat:info` and 468 inserts after `kb:vector:rollback` | On conflict: **keep both** entries; order = 467 first, then 468. Never resolve by dropping a script. |
| H-2 | `backend/src/modules/memory/task-queue/models.ts` | 468 adds `dead_lettered_at` to the `PendingTask` interface | 467 does not touch this file. 467's drain reads the column through 468's `dead-letter.ts` helper. |
| H-3 | The dead-letter SQL + the error classification | 467's drain and 468's retry path both need it | **Single source of truth**: `backend/src/modules/memory/task-queue/dead-letter.ts`, owned by 468. 467 **imports** `decideDeadLetter(rawError)` and `markDeadLettered(db, taskId, decision.errorClass, rawError)` — **the 4-parameter signature** (`error_class` = the classification, `error` = the raw text — **two different columns**). 467 **never** writes its own dead-letter SQL and **never** classifies the errors itself. **No duplication.** (§11.3.1) |

#### 5.6.5 Ordering constraints

| Order | Item | Reason |
|-------|------|--------|
| **T+0** | 468 lands `dead-letter.ts` + the `models.ts` change | 467's drain runner imports `decideDeadLetter` + `markDeadLettered` from it (H-3). **Status: already done** — the 468 T+0 slice was implemented and committed as `a605290d` (SM-verified: 16/16 unit tests pass, build 0, lint 0) ⇒ **T+0 is satisfied**, and the canonical signature is the **4-parameter** one (§11.3.1). |
| **T+0** | 467 lands the DDL migration + `bytea-to-vector.ts` + `provenance.ts` | No dependency on 468 — fully parallel. |
| **T+1** | 467 lands the drain runner | Depends on T+0 (468 `dead-letter.ts`). |
| **T+1** | 468 lands the drain runner, dedupe and the overflow root-cause fix | Independent of 467. |
| **T+2** | 467 runs the migration **after** 468's dedupe lands | Otherwise the drain can re-create duplicate `VECTOR_EMBEDDING` tasks. 468's dedupe key is `(entry_id, task_type, content_hash)` — see the SA4E-468 TDD §6. |

> **Task-ownership rule (C-7).** `SA4E-467` owns the **244** `VECTOR_EMBEDDING` tasks. `SA4E-468` drains **only** `TAG_ENRICHMENT` (5,222) + `CODE_ENRICHMENT` (3,911) and **must not** claim `VECTOR_EMBEDDING`. Both drain runners filter explicitly by `task_type`; neither uses a type-agnostic "drain all pending" query.

---

## 6. API Design (SA4E-467 surface)

The vector store is an **internal** substrate: the user-facing search surface is not changed by this ticket (that is SA4E-461). 467 therefore exposes only **operational** endpoints and a **CLI**.

### 6.1 `GET /api/v1/kb/vector/stats`

- **Auth**: JWT (`jwtAuth`), same as the KB API family (`kb-api.ts:37`).
- **Response**: the repo's KB envelope `{ data, error }` (`kb-api.ts:46`).

Request: no body, no query params.

Response `200`:

```json
{
  "data": {
    "engine": "postgresql",
    "pgvector": { "installed": true, "extversion": "0.8.2" },
    "annIndex": {
      "type": "hnsw",
      "name": "idx_kv_embedding_hnsw",
      "present": true,
      "opclass": "vector_cosine_ops",
      "parameters": { "m": 16, "ef_construction": 64 }
    },
    "vectors": {
      "totalRows": 2835,
      "withEmbedding": 2835,
      "withBytea": 2835,
      "staleNeedsReindex": 0,
      "byModel": { "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 2835 },
      "byBackendKind": { "onnx": 2835 },
      "byProvenanceSource": { "legacy_bytea_converted": 2010, "onnx_reembed": 581, "live_onnx": 244 }
    },
    "legacyPool": {
      "knowledgeEntriesWithVector": 2591,
      "migrated": 2010,
      "skipped": 581,
      "skippedByReason": { "hash_backend_signature_not_comparable": 581 },
      "reembedded": 581
    },
    "distinctModels": 1,
    "hashRowsInOnnxColumn": 0,
    "legacyTextDrift": {
      "measured": true,
      "population": 2010,
      "recipe": "summary_content_4000",
      "threshold": 0.95,
      "drifted": 824,
      "driftedRate": 0.41,
      "measuredAt": "2026-12-16T15:40:00.000Z"
    },
    "measuredAt": "2026-12-16T11:40:00.000Z"
  },
  "error": null
}
```

> **The example is the state AFTER the re-embed pass** (§4.6.5). **Between the migration and the re-embed** the same endpoint reports `withEmbedding: 2010`, `staleNeedsReindex: 581`, `byModel` with **two** entries (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`: 2010 + `sin-hash-fallback`: 581), `byProvenanceSource.legacy_bytea_hash_space: 581`, `legacyPool.migrated: 2010`, `legacyPool.skipped: 581`, `reembedded: 0`, `distinctModels: 1` (the ONNX space only — the hash rows have no `embedding`) and `hashRowsInOnnxColumn: 0`. The **transition is observable**, so the 581 can never be silently forgotten.

**`legacyTextDrift` — the text-drift metric (reported, never a gate).**

| Field | Meaning |
|---|---|
| `measured` | `true` when the metric has actually been computed; `false` (and `drifted: null`) when it has not — the endpoint must **never** present an unmeasured value as a number |
| `population` | the number of rows the metric was computed over — the **2,010 migrated ONNX rows** (the 581 re-embedded rows are fresh by construction: they were embedded from the current text) |
| `recipe` | the recipe used for the comparison — `summary_content_4000` = recipe A (`` `${summary} ${content}`.slice(0, 4000) ``, `crud-ingest.ts:87`) |
| `threshold` | the drift threshold — `0,95` (cosine of the stored vector vs a fresh recipe-A embedding) |
| `drifted` / `driftedRate` | the count and the rate of rows with `cosine < 0.95` |
| `measuredAt` | when the measurement ran |

**How it is measured (and why it is affordable).** The metric compares the **stored** vector with a **fresh** ONNX embedding of the entry's **current** text (recipe A) — the same computation as the re-embed, but **read-only** (no write, no task, no column). On the **whole 2,010 rows** the cost is ≈ 2,010 × 40 ms ≈ **80 s** — cheap enough that **the exact number is reported, not a sample estimate**. The measurement runs **once** after the migration (on the UAT), and its result is stored in the **report artefact**; the endpoint then serves that stored value (the endpoint stays a cheap read — it must **not** re-embed 2,010 vectors on every call). The **current expectation** is **≈ 41 %** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b); the full-population number supersedes it.

> **The metric is REPORTING-ONLY.** It **does not gate** AC-A.1, AC-A.4 or AC-A.5 (SM decision, 2026-12-16 ~15:40): the ANN needs a homogeneous **space** (achieved — §9.3 G-1 … G-3), not a homogeneous **text** (§9.3). Drift is a consequence of a 4-month ingest history, **not** a migration defect.

Error responses: `401` (no/invalid JWT — handled by `jwtAuth`), `500` with `{ "data": null, "error": { "code": "INTERNAL_ERROR", "message": "..." } }` (`kb-api.ts:49`).

### 6.2 `GET /api/v1/kb/vector/health`

A cheap liveness probe for the ANN path (used by the E2E suite and by the deploy gate).

Response `200`:

```json
{
  "data": {
    "annAvailable": true,
    "mode": "ann",
    "probeLatencyMs": 3,
    "notes": []
  },
  "error": null
}
```

When the ANN path is unavailable, the endpoint still returns `200` with `annAvailable: false` and `mode: "exact_scan_fallback"` plus a `notes[]` entry — it is a **diagnostic**, not an outage. (A `500` is reserved for a total DB failure.)

### 6.3 CLI contract (the primary operator surface)

**Every command below is an `npm run` alias (K1) — never `npm run <script> -- --flag` (see the CLI contract of §4.8).**

| Command (K1 — the alias) | Mode | Env (K2) / knobs | Exit code | Output |
|-----------------------|------|------------------|-----------|--------|
| `npm run kb:vector:migrate:plan` | **PLAN** (default) | `KB_VECTOR_MODE=plan` · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` | 0 ok · 1 verification failure · 2 refused | JSON report on stdout + a Markdown report under `documents/KB-RAG-PIPELINE/evidence/phase-0-vector-store/` |
| `npm run kb:vector:migrate:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · `KB_VECTOR_MARK_STALE=1` **or** `KB_VECTOR_REQUEUE_STALE=1` (**mutually exclusive — never both**, §4.8.2) | 0 ok · 1 verification failure · 2 refused (a condition of §4.8.2.1 is missing) | the same reports + the write counters |
| `npm run kb:vector:verify` | **read-only — mode cố định PLAN** | `KB_VECTOR_SAMPLE` · `KB_VECTOR_REEMBED_SAMPLE` — **no MODE env**: the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes | 0 ok · 1 check failed (**V-10 never fails it**) | The V-1 … V-10 checklist (§4.8.3) with actual numbers |
| `npm run kb:vector:verify:drift` | **read-only — mode cố định PLAN** | `KB_VECTOR_DRIFT_MEASURE=1` (the V-10 whole-population drift measurement) — **no MODE env**: the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes | 0 ok · 1 check failed (**V-10 never fails it**) | the `legacyTextDrift` block (§6.1) |
| `npm run kb:vector:drain:plan` | **PLAN** (default) | `KB_VECTOR_MODE=plan` · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · `KB_VECTOR_CONCURRENCY` | 0 ok · 1 partial failure | The `VectorDrainReport` |
| `npm run kb:vector:drain:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) · `KB_VECTOR_LIMIT` · `KB_VECTOR_BATCH_SIZE` · `KB_VECTOR_CONCURRENCY` | 0 ok · 1 partial failure | The `VectorDrainReport` |
| `npm run kb:vector:rollback:plan` | **PLAN** | `KB_VECTOR_MODE=plan` | 0 ok | the DDL it **would** run |
| `npm run kb:vector:rollback:apply` | **APPLY** | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) | 0 ok · 2 refused | The exact DDL it executed |
| `npm run kb:vector:benchmark:plan` | **read-only — mode cố định PLAN** | *(no MODE env — the mode can not be changed; `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes)* | 0 ok · 1 a gate failed (G-1 … G-4) | the benchmark artefact over the **corpus that already exists** in the target (§9.3) |
| `npm run kb:vector:benchmark:apply` | **APPLY** — it **seeds** the 12,000-row real-ONNX corpus before measuring | `KB_VECTOR_MODE=apply` · `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · `KB_VECTOR_ALLOW_PROD=1` (prod only) | 0 ok · 1 a gate failed (G-1 … G-4) · 2 refused | the benchmark artefact (§9.3) + the seed counters |

> **The two migration sub-modes are mutually exclusive (SM charter C-1).** `KB_VECTOR_MARK_STALE=1` **and** `KB_VECTOR_REQUEUE_STALE=1` at the same time ⇒ **refused**: exit `2`, `KB_VECTOR_MODE_CONFLICT`, **one** reason line naming both variables, **zero writes** (§4.8.2). 467 is the only ticket that uses these two variables.
>
> **The read-only commands have no apply branch.** `kb:vector:verify` · `kb:vector:verify:drift` · `kb:vector:benchmark:plan` are **mode-fixed to PLAN** — they carry **no MODE env** and they **refuse** an apply signal (exit `2`, `KB_VECTOR_MODE_CONFLICT`, zero writes). `kb:vector:benchmark:apply` is the only benchmark form that writes (it seeds the corpus) ⇒ it obeys the same three conditions as the other APPLY commands.

> **The exit code `2` (refused) means:** one of the three conditions of §4.8.2.1 is missing (target DB not allow-listed · `KB_VECTOR_ALLOW_WRITE` ≠ 1 · `KB_VECTOR_BACKUP_VERIFIED` ≠ 1) ⇒ the script prints **one** reason line on stderr and performs **zero writes**.
>
> **Every script prints the self-proving header first** (§4.8): `argv: [...] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN|APPLY`.

**Migration report shape (AC-A.1 — "migrated / skipped / mismatch with a concrete reason"):**

```json
{
  "mode": "dry-run",
  "scanned": 2591,
  "migrated": 2010,
  "skipped": 581,
  "mismatch": 0,
  "skippedByReason": { "hash_backend_signature_not_comparable": 581 },
  "mismatchByReason": {},
  "byType": { "CONTEXT": 1205, "ARCHITECTURE": 249, "REQUIREMENT": 425, "PEGA_SCHEMA": 321 },
  "checksumBefore": "sha256:…",
  "checksumAfter": "sha256:…",
  "durationMs": 8421,
  "measuredAt": "2026-12-16T11:40:00.000Z"
}
```

> **This example is the measured outcome for the current corpus** (§4.6.2). The `skipped` rows are **not lost**: they keep their original bytes, their provenance is recorded, and they are re-embedded by the pass of §4.6.5. The report also carries the **engine** fields (`pgVersion`, `pgvectorVersion`, `database`) so an artefact produced on the wrong engine is visible (§4.8.2.1).

**Re-embed report shape (§4.6.5):**

```json
{
  "mode": "apply",
  "staleFound": 581,
  "requeued": 581,
  "reembedded": 581,
  "failed": 0,
  "deadLettered": 0,
  "backendKind": "onnx",
  "model": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
  "remainingStale": 0,
  "durationMs": 41230,
  "measuredAt": "2026-12-16T12:05:00.000Z"
}
```

> The pass **aborts** (exit code 1, one-line reason) if `backendKind !== "onnx"` — a hash vector must never be written into the ONNX column (§4.6.5 F-1, §7.2a RE-A-1).

---
## 7. Integration Design

### 7.1 Integration inventory

| System | Direction | Protocol | Component | Failure behaviour |
|--------|-----------|----------|-----------|-------------------|
| PostgreSQL `sa4e_db` | bidir | TCP / `pg` | `KbVectorStore`, `KbVectorSearchService` | ANN failure → exact-scan fallback + warn (§5.5) |
| SQLite (local / VS Code extension mode) | bidir | in-process `sqlite3` | same | brute-force cosine; no ANN — degraded by design, reported as `mode: 'exact_scan_fallback'` |
| ONNX embedding backend | in-process | transformers.js | `EmbeddingService` | If the model cannot be loaded, the **read** path still works (the query vector is supplied by the caller); the **write/drain** path fails and the task is dead-lettered (§11). |
| LLM provider (OpenAI-compatible) | outbound | HTTPS | not touched by 467 | — |
| Knowledge entries | internal | `DatabaseAdapter` | `knowledge_entries` join | — |
| Task queue | internal | `DatabaseAdapter` | `pending_tasks` | claim/lease semantics unchanged (§11) |

### 7.2 Migration sequence (external interaction)

| # | Step | Interaction | Timeout | Retry |
|---|------|-------------|---------|-------|
| M-1 | `SELECT id, summary, content, source, type FROM knowledge_entries WHERE vector IS NOT NULL AND id NOT IN (SELECT entry_id FROM knowledge_vectors)` | PG read | 30 s per batch | 3 x exponential (1 s, 2 s, 4 s) |
| M-2 | Decode + classify + format the pgvector literal | in-process | n/a | n/a |
| M-3 | `INSERT ... ON CONFLICT (entry_id) DO UPDATE` (batch of 500) | PG write | 60 s per batch | 3 x exponential; a batch failure aborts the run and leaves earlier batches committed (the operation is idempotent, so a re-run resumes) |
| M-4 | `COMMIT` | PG | 30 s | — |
| M-5 | Verification SELECTs (§4.8.3 V-1 … V-5) | PG read | 30 s | 1 x |

**Transaction policy.** One transaction per batch, **not** one transaction for the whole migration: a 2,591-row transaction would hold locks for minutes. Because the write is an idempotent UPSERT on a unique index, a crash mid-run leaves a consistent partial state that a re-run completes (§4.8.2, AC-A.8).

### 7.2a The re-embed sequence (the 581 hash rows → the ONNX space)

This is the second external interaction of the ticket and it is a **write** sequence (§4.6.5).

| # | Step | Interaction | Timeout | Retry / abort |
|---|------|-------------|---------|---------------|
| RE-1 | `SELECT entry_id FROM knowledge_vectors WHERE needs_reindex = true` (bounded by `--limit`, default 581) | PG read | 30 s per batch | 3 x exponential |
| RE-2 | the `requeue-stale` mode (`KB_VECTOR_REQUEUE_STALE=1`): `INSERT` a `VECTOR_EMBEDDING` task per `entry_id` (`status='PENDING'`) | PG write | 60 s per batch | 3 x exponential; the dedupe rules of SA4E-468 prevent a double enqueue |
| RE-3 | the drain claims the tasks and calls the **real ONNX backend** | in-process (transformers.js) or the ONNX server | **30 s per embedding** | a transient failure ⇒ the standard backoff (§11.2 D-5); a terminal failure ⇒ dead-letter (§11.3) |
| RE-4 | the drain UPSERTs the new vector: `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, `embedded_at=NOW()` | PG write | 60 s per batch | the UPSERT requires `idx_kv_entry_uidx` (D-2) — already created by the migration |
| RE-5 | `COMMIT` + the verification SELECTs (V-1b, V-1c, V-1d, V-9) | PG | 30 s | — |

**The abort rules are the critical part.**

| # | Condition | Behaviour |
|---|-----------|-----------|
| RE-A-1 | The active embedding backend is **not** `onnx` (the model failed to load, the cache is empty, or the config switched to the hash backend) | **abort the whole pass** — exit code ≠ 0, one-line reason. **Never** write a hash vector into `embedding`. The 581 stay quarantined and are reported in `stale_vectors` (§4.6.5 F-1) |
| RE-A-2 | The active ONNX model id ≠ the model id of the target space (the one recorded on the 2,010 migrated ONNX rows) | **abort** (`KB_VECTOR_MODEL_MISMATCH`) — re-embedding into a different space would recreate the mixing this pass removes (F-4). The hash rows' own `sin-hash-fallback` id is **not** part of the comparison |
| RE-A-3 | The target database is not `sa4e_db_uat` (or an explicitly allowed prod) | **abort** — the same target guard as the migration (§4.8.2.1 P-5) |
| RE-A-4 | `KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` is missing | **abort** (P-6) |
| RE-A-5 | A single entry fails to embed | that task alone fails (backoff / dead-letter); the pass continues and is **resumable** (F-2) |

**Concurrency policy.** The migration script refuses to start if another instance holds the advisory lock:

```sql
SELECT pg_try_advisory_lock(hashtext('sa4e_kb_vector_migration')) AS acquired;
```

(`hashtext` is a built-in PostgreSQL function — no new dependency. If `acquired` is false, the script exits with code `2` and a `KB_VECTOR_MIGRATION_ALREADY_RUNNING` message.)

### 7.3 ANN read-path sequence (runtime)

| # | Step | Component | Notes |
|---|------|-----------|-------|
| R-1 | The caller embeds the query (ONNX, 384 dims) | `EmbeddingService` | the caller supplies the vector; the service does not embed |
| R-2 | `KbVectorSearchService.search(queryVector, options)` | `vector-search.ts` | validates `queryVector.length === 384` |
| R-3 | Engine check: PG + pgvector present + HNSW index present? | `vector-store.ts` | SQLite ⇒ straight to the exact-scan strategy |
| R-4 | `SET LOCAL hnsw.ef_search = ?` then the ANN SELECT | `vector-store.ts` | one transaction per search |
| R-5 | Validate each returned row: `dimensions === 384 && model === activeModel` | `vector-search.ts` | mismatch ⇒ skip + count (§5.5) |
| R-6 | On any thrown error in R-3/R-4 | `vector-search.ts` | `logger.warn({ err, fallback: 'exact_scan' })` → exact-scan strategy → same result contract, `degraded: true` |
| R-7 | Return `VectorSearchResult` | caller | `mode` tells the caller whether it is ANN or the fallback |

### 7.4 Timeout / retry / circuit-breaker configuration

| Concern | Value | Rationale |
|---------|-------|-----------|
| ANN query timeout | **2,000 ms** | a vector top-k over <=10 k rows must answer in single-digit ms; 2 s is a generous ceiling that still protects the caller |
| Exact-scan fallback timeout | **10,000 ms** | the fallback reads the whole table; a ceiling is mandatory |
| Migration batch timeout | 60 s | — |
| ANN retry | **0 retries** inside one search | an ANN failure is a configuration/schema problem, not a transient one; retrying only delays the fallback |
| Circuit breaker (§9.2) | 5 consecutive ANN failures ⇒ open for 60 s | prevents log-flooding and repeated slow failures while the operator fixes the schema |
| Model load timeout | not applicable — the model is loaded once per process | `EmbeddingService` is a singleton (`EmbeddingService.ts:34-39`) |

### 7.5 Fallback strategies summary

| Failure | Fallback | Observable signal |
|---------|----------|-------------------|
| pgvector extension missing | exact scan | `stats` endpoint reports `pgvector.installed: false`; `health` reports `annAvailable: false` |
| HNSW index missing | exact scan | `health` reports `annIndex.present: false` |
| ANN query error | exact scan | warn log + `degraded: true` |
| SQLite engine | exact scan (by design) | `mode: 'exact_scan_fallback'` (the engine is reported in `stats.engine`) |
| Wrong-dimension / wrong-model rows | skipped, not scored | `skipped` counters in the result + an aggregated warn |

---

## 8. Security Design

### 8.1 Authentication & authorization

| Surface | Control | Evidence |
|---------|---------|----------|
| `GET /api/v1/kb/vector/stats` | JWT (`jwtAuth`), same as the KB API family | `backend/src/server/routes/kb-api.ts:37` (pattern) |
| `GET /api/v1/kb/vector/health` | JWT | same |
| Migration / drain / rollback CLIs | **OS + DB credential only** — no HTTP exposure, no network listener | the scripts are run inside the container / on the host by an operator |
| Direct DB access | the existing `sa4e_user` role; **no new role, no new grants** are introduced by this ticket | §4.3 introduces only DDL on tables the role already owns |

**Least privilege.** The migration scripts require exactly what they use: `SELECT` on `knowledge_entries`/`knowledge_vectors`/`pending_tasks` and `INSERT/UPDATE` on `knowledge_vectors` plus `UPDATE` on `pending_tasks`. The **APPLY** guard (§4.8.2) refuses to run when the DB name is not in the allow-list, which prevents an accidental run against an unintended database.

### 8.2 Data protection

| Aspect | Control |
|--------|---------|
| Data at rest | unchanged — the embedding is a derived representation of already-stored content; no new encryption requirement is introduced |
| Data in transit | unchanged — the scripts connect to PostgreSQL over the existing connection string. **If the production connection string is not already TLS**, the migration must be run inside the container network (`docker exec`) rather than from an operator laptop — recorded as a deployment precondition in §12.2 |
| Secrets | no new secret; the scripts reuse `PGHOST`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` from the environment |
| PII | the vector is a non-reversible representation of already-classified KB content; the provenance columns carry the entry `source` path, which is already stored in `knowledge_entries.source` |

### 8.3 Input validation & sanitization

| Input | Validation | Where |
|-------|-----------|-------|
| Query vector | `length === 384`, every component finite | `vector-search.ts` R-2 |
| `efSearch` | integer in `[10, 1000]`, default 100 | `vector-search.ts` |
| `limit` | integer in `[1, 100]`, default 10 | `vector-search.ts` |
| CLI flags | parsed by an allow-list; unknown flags ⇒ exit code 2. **The same allow-list governs the env vars** — an unknown `KB_VECTOR_*` variable is ignored with a warning line, never silently honoured | `backend/scripts/kb-vector-store/*.mjs` |
| `--limit` / `--batch-size` (or `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE`) | positive integer; `--batch-size` capped at 5,000 | ditto |
| The pgvector literal | built **only** from a validated `Float32Array` via `toPrecision(9)` — never from user input; the value is bound as a **parameter**, not concatenated into SQL | §4.5 |
| `KB_VECTOR_MARK_STALE` model/backend strings | taken from the server config, never from the CLI | §4.6.4 |

**SQL-injection posture.** Every query uses bound parameters (`?` placeholders converted to `$n` for PG by `pg-sql-utils.ts:81`). The only dynamic SQL fragment in 467 is the **column type** in the DDL (`vector(384)`) — a compile-time constant, not user input.

### 8.4 Audit logging

| Event | Log | Level | Fields |
|-------|-----|-------|--------|
| Migration start / end | pino | info | `mode`, `scanned`, `migrated`, `skipped`, `mismatch`, `durationMs` |
| A row is skipped | pino | info | `entry_id`, `reason`, `byteLength` |
| A row fails the re-embed verification | pino | warn | `entry_id`, `cosine`, `model` |
| The ANN fallback is taken | pino | **warn** | `err`, `fallback: 'exact_scan'`, `corpusSize` |
| A drain task is dead-lettered | pino | warn | `taskId`, `entry_id`, `error`, `retry_count` |
| The migration refuses to run | console + exit 2 | error | `code` (e.g. `KB_VECTOR_BACKUP_NOT_VERIFIED`) |

The migration also writes a **durable** report under `documents/KB-RAG-PIPELINE/evidence/phase-0-vector-store/` so the outcome survives a log rotation.

### 8.5 Threat considerations specific to this ticket

| Threat | Mitigation |
|--------|-----------|
| A rogue **APPLY** against prod | the target allow-list + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` + the advisory lock + the **PLAN default** |
| Resource exhaustion from an unbounded drain | `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` / `KB_VECTOR_CONCURRENCY` bounds; the drain never writes without the explicit **APPLY** signal |
| Vector-space poisoning (a hash vector mixed with ONNX vectors) | the `backend_kind` column + the `model = ?` predicate + the read-time skip (§4.6.4) prevent cross-space comparisons |
| Silent data loss | no `DELETE`/`TRUNCATE` anywhere in 467; the rollback drops only columns/indexes created by this ticket |
| A stale model being served after a config switch | `needs_reindex` filter + the `mark-stale` sweep (`KB_VECTOR_MARK_STALE=1`) (§4.6.4) |

---

## 9. Performance & Scalability

### 9.1 Caching strategy

| What | Where | TTL | Invalidation | Rationale |
|------|-------|-----|-------------|-----------|
| The query vector | caller side (not in 467) | n/a | n/a | 467 exposes a service, not an HTTP search endpoint |
| The active model id / backend kind | read at call time from `loadConfig()` | none (no cache) | n/a | a model swap must take effect immediately (§4.6.4) — caching it would serve vectors from the wrong space |
| The ANN index metadata (index present? extension version?) | **not cached**; one cheap `pg_catalog` lookup per `stats`/`health` call | n/a | n/a | these endpoints are operational, not hot-path |
| The vector corpus | **not cached** | n/a | n/a | the exact-scan fallback already materialises the corpus in RAM; caching it would duplicate 1.5 KB × N and could serve stale vectors |
| `hnsw.ef_search` | per-transaction `SET LOCAL` | transaction | n/a | avoids a session-level state leak between pooled connections |

**No new cache dependency is introduced.** The repo has no Redis/Caffeine layer for the memory module (verified during the source review); introducing one would be a new dependency and is explicitly out of scope.

### 9.2 ANN path, fallback path and the circuit breaker

| Mode | Cost | When it is used | Guard |
|------|------|------------------|-------|
| `ann` | `O(log N)` graph traversal + distance computation; target p95 < 50 ms at 10 k rows | PG + pgvector + HNSW present | 2,000 ms query timeout (§7.4) |
| `exact_scan_fallback` | `O(N)` in RAM — 2,591 rows ≈ 4 MB today; 10,000 rows ≈ 15 MB | SQLite engine, missing extension, missing index, or an ANN error | 10,000 ms timeout; a circuit breaker opens after 5 consecutive ANN failures and stays open for 60 s |

**Circuit-breaker state machine**

| State | Enter when | Behaviour | Exit |
|-------|-----------|-----------|------|
| `closed` | start | ANN is attempted | 5 consecutive failures ⇒ `open` |
| `open` | 5 consecutive ANN failures | ANN is skipped; the exact-scan strategy is used immediately; one warn log per 60 s | after 60 s ⇒ `half_open` |
| `half_open` | 60 s elapsed | exactly one ANN probe is allowed | success ⇒ `closed` (reset the counter); failure ⇒ `open` again |

The breaker is **per process**, in-memory, and resets on restart. It is deliberately simple: the failure mode it guards against (a missing index) is fixed by an operator, not by a transient blip.

**Why the fallback is acceptable.** The corpus is small (2,591 today, ~2,835 after the drain). An exact scan over 2,835 × 384 float32 multiplications is ~1 M FLOPs — sub-millisecond in JS. The fallback therefore costs almost nothing today; it becomes expensive only if the KB grows to 100 k+ vectors, which is tracked as risk R-8 (§14).

### 9.3 Benchmark plan — AC-A.4 / AC-A.5 (p95 and recall@10 on >= 10,000 chunks)

**Why not on prod.** Prod holds only 2,591 legacy vectors and 0 rows in `knowledge_vectors` (measured 2026-12-16, §3). A 2,591-row HNSW is smaller than the planner's cost threshold for an index scan, so a prod benchmark would measure the planner's statistics, not the index. The benchmark therefore runs on the **UAT database `sa4e_db_uat`**, and the prod numbers are recorded as a *plan-shape* observation only.

**The benchmark target (D-8 — the UAT decision).** The UAT is a dedicated database **inside the prod Postgres instance** ⇒ **the same server as prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ the measurement runs on the **exact** engine prod uses. There is no test-stack dependency left:

| # | Property of the UAT target | Value | Why it matters |
|---|------------------------------|-------|----------------|
| T-1 | The database | **`sa4e_db_uat`** (owner `sa4e_user`) in the prod PG container `sa4e-postgres` | a dedicated database ⇒ the UAT writes never touch prod's tables |
| T-2 | The engine | PostgreSQL **16.13** · `vector` **0.8.2** · `max_connections = 100` | **identical to prod** ⇒ the plan shape and the operator classes are the ones prod will use |
| T-3 | The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) ⇒ `knowledge_entries` ~34.6k · `knowledge_entries.vector` 2,591 · `knowledge_vectors` 0 · `pending_tasks` 15,372 FAILED + 9,378 PENDING · `code_embedding` 1.46M | the UAT holds the **real** corpus ⇒ the migration and the drain are exercised against production-shaped data, not a toy |
| T-4 | The connection | the credentials come from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password**; only the database **name** `sa4e_db_uat` is fixed | the scripts cannot drift from the real endpoint |
| T-5 | The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` — and the DevOps layer **enforces** it: `db:uat:*` refuses every target outside `sa4e_db_uat` / `sa4e_db_uat_scratch` / `*_restore` / `*_old` (`assertManagedName`) and the live database of `database.json` (`assertNotLiveDatabase`), audited **8/8 PASS** in `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log`; the prod backup exists and is validated (`pg_restore --list`: 672 TOC entries) | a mistake is recoverable; and the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — **two independent layers** |

> **The premise is now satisfied** — `vector` 0.8.x on PG 16.x (§4.3) — **but the runtime gate stays** (§4.8.2.1): the scripts still verify `version()` and `extversion` before the first write and refuse to run on a missing/older extension. The UAT and prod being the same server today is a **property of the current setup**, not a guarantee for the next environment.

**Prerequisite — the corpus must be homogeneous in ONE vector space (hard gate).**

> The 2,591 legacy rows are **two spaces**: 2,010 ONNX + 581 `sin-hash-fallback` (§4.6.1). The benchmark **must not** run on a mixed corpus: a hash vector in the index is a vector from a foreign space, and every distance to it is meaningless — the recall and the p95 would be **garbage numbers**. Therefore:

| # | Gate | Condition |
|---|------|-----------|
| G-1 | The re-embed pass of §4.6.5 has completed | `SELECT COUNT(*) FROM knowledge_vectors WHERE needs_reindex = true` = **0** (467-R-1) |
| G-2 | The searchable corpus lives in one space | `SELECT COUNT(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` = **1** (V-9) |
| G-3 | No hash vector is in the ANN column | `SELECT COUNT(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` = **0** (V-1d) |
| G-4 | The **synthetic** seed uses the **real ONNX backend** | never random noise, never the hash backend — a hash-seeded corpus would make the whole measurement meaningless |

**If G-1 … G-3 fail, the benchmark does not run and AC-A.4/A.5 stay unevidenced** — they are never reported from a mixed corpus.

**Dataset generation (deterministic, seeded) — on the UAT only.**

> **Hard boundary.** Every step below writes to **`sa4e_db_uat` only**. The script refuses any other target (§4.8.2.1 P-5). **Prod is never seeded.**

| # | Step | Detail |
|---|------|--------|
| B-0 | **Normalise the corpus** | run the migration **and** the re-embed pass of §4.6.5 → the corpus holds **2,591 ONNX rows** (2,010 migrated + 581 re-embedded), all in one space (G-1 … G-3) |
| B-1 | Select the UAT target | resolve the connection from the environment / `backend/.code-intel/database.json`; assert `current_database() = 'sa4e_db_uat'` (P-5) |
| B-2 | Seed the schema | run the new `008-kb-vector-ann` migration against the UAT DB |
| B-3 | Generate 12,000 rows | 12,000 synthetic `knowledge_entries` rows (type = `CONTEXT`, scope = `PROJECT`, deterministic summary/content from a seeded PRNG) + 12,000 `knowledge_vectors` rows with 384-dim vectors generated by the **real ONNX backend** over the synthetic text (not random noise — random vectors do not exercise the ANN ordering, and **never** the hash backend — G-4) |
| B-4 | Generate 200 query vectors | 200 held-out texts; each is embedded with the same backend; the ground-truth top-10 is computed by the **exact scan** over all 12,000 rows |
| B-5 | Build the index | `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64)` + `ANALYZE` |

**Synthetic data — what it proves and what it does not.** This is the honest limit of the AC-A.4/A.5 measurement, and it is recorded in the benchmark artefact:

| # | Claim | Does the synthetic corpus support it? |
|---|-------|----------------------------------------|
| S-1 | **"The ANN path is >= 5x faster than the exact scan"** | **YES.** The comparison is **relative** (HNSW vs brute-force over the *same* 12,000 rows, the *same* queries, the *same* server). Both methods are measured on the same hardware and the same data, so the speed-up ratio is a property of the **index**, not of the data distribution. |
| S-2 | **"The ANN path does not reduce recall"** (recall@10 >= 0.95 vs the exact scan) | **YES.** The ground truth is the exact scan **over the same corpus**, so the metric answers exactly the question the AC asks: *does the approximate index return (almost) the same neighbours as the exact scan?* |
| S-3 | **"The ANN path preserves production ranking quality"** | **NOT PROVEN by synthetic data alone.** Synthetic vectors have no semantic structure, so the ANN may look *better* than it is on the real distribution (or worse, if the synthetic vectors are pathologically clustered). |
| S-4 | How S-3 is mitigated | the UAT also holds the **2,591 real vectors — all ONNX after the re-embed pass** (T-3, B-0). The benchmark is re-run **on the real corpus** and the recall@10 on the real 2,591 rows is recorded alongside the synthetic result. It is reported as a **secondary, weaker** measurement (2,591 rows is below the planner's index-scan threshold, so the *latency* number there is not meaningful — only the *ranking agreement* is) |
| S-5 | If the synthetic corpus is suspected of skewing the measurement | the artefact must state the limitation explicitly and the 12,000-row corpus must be generated with the **real ONNX backend over realistic text** (B-3), never with random vectors — random vectors make the ANN/exact comparison meaningless because no semantic neighbourhood exists |
| S-6 | **A hash-space vector must never enter any measurement** | the 581 quarantined rows are excluded from the corpus by G-1/G-3; a hash vector in the index would make every distance meaningless and the recall@10 a coin toss |
| **S-7** | **The text drift of the 2,010 migrated rows (≈ 41 %, §4.6.1b) does NOT invalidate the recall@10 measurement** | **The metric compares the ANN against the exact scan over the SAME corpus.** A drifted vector is a stale *description* of its text, but it is **still a vector in the correct space**, and **both** methods (ANN and exact scan) rank the **same** vectors ⇒ drift affects **both sides equally** ⇒ it **cannot bias the comparison**. Drift affects the **per-row semantic quality** of the corpus; it does **not** affect the **correctness of the ANN** (which is what recall@10 measures). ⇒ **No drift gate is added** — G-1 … G-4 (homogeneous **space**) are sufficient (SM decision, 2026-12-16 ~15:40). The drift is reported separately as `legacy_text_drift_rate` (§6.1 / §10.2 / AC-A.1c) and the artefact records it as a **known limitation of the corpus's semantic freshness**, not of the index. |

**Measurement.**

| Metric | Definition | Pass criterion (AC-A.4 / AC-A.5) |
|--------|-----------|--------------------------------|
| p95 latency — exact scan | p95 over 200 queries, single connection, warm cache | baseline (recorded) |
| p95 latency — ANN | p95 over 200 queries at `hnsw.ef_search ∈ {40, 80, 100, 200}` | **>= 5x faster than the exact-scan p95** |
| recall@10 | for each of the 200 queries: fraction of the exact-scan top-10 present in the ANN top-10, averaged | **>= 0.95** at the chosen `ef_search` |
| `ef_search` selection | the smallest value whose recall@10 >= 0.95 | recorded in the benchmark report; becomes the production default (start at 100) |
| plan shape | `EXPLAIN (ANALYZE, BUFFERS)` of the ANN query | must show an index scan on `idx_kv_embedding_hnsw`, **not** a `Seq Scan` |
| index build time | `CREATE INDEX` wall time at 12,000 rows | recorded (acceptance: < 60 s) |

**The recall@10 definition and the query set (AC-A.5).**

| Aspect | Definition |
|--------|------------|
| The formula | for a query set `Q` of `n` queries: `recall@10 = (1/n) * Σ_{q ∈ Q} | top10_exact(q) ∩ top10_ann(q) | / 10`, where `top10_exact(q)` is the exact-scan result (brute-force cosine over the **whole** corpus) and `top10_ann(q)` is the HNSW result for the **same** query vector, at the same `ef_search` |
| The threshold | **recall@10 >= 0.95** averaged over the query set, **and** no single query below **0.80** (an average can hide a pathological query; the per-query minimum is recorded) |
| The query set | **200** queries, taken from the **real** content of the UAT database: 200 rows sampled from `knowledge_entries` (stratified by type, excluding the rows used as corpus vectors), each query vector produced by the **same ONNX backend** over that row's `summary` (and, for a second slice, over its `content` truncated to the prompt budget). **The query vector must be ONNX** — a hash-space query vector would be compared against an ONNX corpus and produce meaningless distances |
| Why 200 | 200 queries x 10 neighbours = 2,000 ranked-pair observations. A binomial 95 % confidence interval on a recall of 0.95 with that sample size is roughly **±1.5 points**, which is enough to distinguish 0.95 from a regression to 0.90 while staying cheap to run. Fewer than 100 queries gives an interval of roughly ±2.2 points and is recorded as **insufficient** for a pass verdict |
| The ground truth | computed **once** per corpus with the exact scan and cached in the artefact, so the ANN and the exact scan are compared against an **identical** ground truth (not two separately computed ones) |
| The report | per-query recall (min / p5 / p50 / mean), the aggregated recall@10, the `ef_search` sweep, the p50/p95/p99 per mode, and the EXPLAIN output |

**Artefact.** `documents/KB-RAG-PIPELINE/evidence/phase-0-vector-store/benchmark-<date>.json` containing the dataset seed, the target database + the measured `pgVersion` / `pgvectorVersion`, the `ef_search` sweep, the p50/p95/p99 per mode, the recall@10 per mode and the EXPLAIN output. The benchmark script itself is `backend/scripts/kb-vector-store/benchmark-ann.mjs` (owner: 467). It has **two** forms, and the difference is a **write**, not a convenience (SM charter C-4):

| Form | Alias (K1) | What it does | Writes? | Guard |
|------|-------------|--------------|---------|-------|
| **Measure the existing corpus** | `npm run kb:vector:benchmark:plan` | reads the corpus that **already exists** in the target and measures recall@10 + p95 | **No** | none needed — the mode is **fixed to PLAN**: `KB_VECTOR_MODE=apply` ⇒ refuse, exit 2, `KB_VECTOR_MODE_CONFLICT`, zero writes |
| **Seed + measure** | `npm run kb:vector:benchmark:apply` | **seeds the 12,000 real-ONNX corpus** and then measures | **Yes** | the same **three conditions** as every other APPLY command: target allow-list + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` (+ `KB_VECTOR_ALLOW_PROD=1` for prod) |

Both forms **must** print the same self-proving header as the other scripts (§4.8), so the artefact records the mode it really ran in — a benchmark that seeds 12,000 rows while claiming to be read-only would be exactly the failure the header prevents. It is invoked **only** through those aliases (or `node backend/scripts/kb-vector-store/benchmark-ann.mjs` when `node` is invoked directly) — **never** as `npm run <script> -- --flag` (the npm ≥ 11.12.0 bug, §4.8 CLI contract).

### 9.4 Query optimization notes

| Note | Detail |
|------|--------|
| Partial predicate | `WHERE needs_reindex = false AND dimensions = 384 AND model = ?` — the model predicate is the selectivity lever; it also prevents cross-space comparisons |
| Join order | the ANN query joins `knowledge_entries` on the PK; the planner keeps the vector table as the outer relation because the index scan drives the row fetch |
| `LIMIT` | always bounded (default 10, max 100) — an unbounded ANN query is an unbounded heap fetch |
| `SET LOCAL` vs `SET` | `SET LOCAL` scopes the knob to the transaction so a pooled connection does not leak `hnsw.ef_search` to the next borrower |
| No index on `created_at` | not needed — the vector table is keyed by `entry_id` and queried by distance |

### 9.5 Horizontal scaling

The vector store is a **shared PostgreSQL table**, so scaling is horizontal at the database level: add read replicas for the ANN read path. The design constraint is that `hnsw.ef_search` and the index are per-instance; a replica must have the same data. No application-level change is required beyond the existing pool configuration, because the vector store uses the same `DatabaseAdapter` as the rest of the KB. **No sharding, no partitioning** is designed — the corpus is 3 orders of magnitude below the point where either becomes necessary.

### 9.6 Connection-pool interaction

The ANN query runs on the existing pool. The `SET LOCAL hnsw.ef_search` statement requires the search to run inside an explicit transaction on the **same** connection as the SELECT — therefore the service must acquire **one** client for both statements (not two pool checkouts). This is an explicit implementation constraint on `vector-store.ts`, because a naive "run `SET`, then run `SELECT`" on a pool can land on different connections and silently lose the setting.

---

## 10. Monitoring & Observability

### 10.1 Logging standards

| Aspect | Convention | Evidence |
|--------|-----------|----------|
| Format | structured JSON via pino | `backend/package.json:80` (pino ^9.14.0) |
| Correlation | the existing request-id middleware is reused; the migration scripts generate a `migrationId` (uuid) and stamp every line | `backend/src/server/middleware/` |
| Levels | `info` for lifecycle events, `warn` for degradations and skips, `error` for refusals and aborts | — |
| Health endpoint noise | the request logger skips `/health` | `backend/src/server/middleware/request-logger.ts:20` |

**Log field contract (vector subsystem).**

| Field | Type | Always present |
|-------|------|----------------|
| `component` | `'kb-vector'` | yes |
| `operation` | `'migrate' | 'search' | 'drain' | 'verify'` | yes |
| `mode` | `'ann' | 'exact_scan_fallback' | 'dry_run' | 'apply'` | when relevant |
| `fallback` | `'exact_scan'` | only on a degradation |
| `entry_id` / `task_id` | number | when relevant |
| `reason` | string | on every skip/dead-letter |
| `durationMs` | number | on every operation |

### 10.2 Metrics

The repo has no metrics registry (no prom-client dependency). 467 therefore exposes the counters through the **`stats` endpoint** (§6.1) and a **CLI report** rather than inventing a metrics stack. The counters are:

| Metric | Definition | Where |
|--------|-----------|--------|
| `kb_vector_rows_total` | rows in `knowledge_vectors` | `stats` |
| `kb_vector_rows_with_embedding` | rows with a non-null `embedding` | `stats` |
| `kb_vector_rows_needing_reindex` | rows with `needs_reindex = true` — **581 right after the migration**, **0 after the re-embed pass** (§4.6.5) | `stats` |
| `kb_vector_legacy_migrated` | rows with `provenance_source = 'legacy_bytea_converted'` — **2,010** on the current corpus | `stats` |
| `kb_vector_legacy_skipped` | rows skipped by the migration (reason breakdown) — **581** × `hash_backend_signature_not_comparable` on the current corpus | the migration report |
| `kb_vector_reembedded_total` | rows re-embedded by the pass of §4.6.5 (`provenance_source = 'onnx_reembed'`) — **581** on the current corpus | `stats` |
| `kb_vector_distinct_models` | `COUNT(DISTINCT model)` over the rows with `embedding IS NOT NULL` — must be **1** (the corpus is homogeneous in one space, V-9) | `stats` |
| `kb_vector_hash_rows_in_onnx_column` | rows with `backend_kind = 'hash' AND embedding IS NOT NULL` — must be **0** (a hash vector must never reach the ONNX column) | `stats` |
| **`legacy_text_drift_rate`** (`drifted_text_vectors`) | the share of the **migrated** rows whose stored vector no longer matches their current text: `cosine(stored_vector, fresh_recipe_A_embedding) < 0.95`. Measured over the **whole 2,010** population (not a sample) ⇒ an **exact** number. **Expected ≈ 0.41** (the 150-row id-stratified sample measured **41,3 %** — §4.6.1b). **REPORTING-ONLY: it never gates AC-A.1 / AC-A.4 / AC-A.5** (the ANN needs a homogeneous **space**, not a homogeneous **text** — §9.3). It is **not** a column: it is computed once by the verification step and stored in the report artefact, then served by `stats` | `stats` (`legacyTextDrift`, §6.1) + the verification report |
| `kb_vector_ann_index_present` | 1/0 | `health` |
| `kb_vector_search_degraded_total` | count of searches that used the fallback | process counter, exposed via `health` |
| `kb_vector_search_skipped_dimension` | rows skipped for a dimension mismatch | process counter |
| `kb_vector_search_skipped_model` | rows skipped for a model mismatch | process counter |
| `kb_vector_drain_dead_lettered_total` | tasks dead-lettered by the 467 drain | the drain report |
| `kb_vector_drain_remaining_total` | `VECTOR_EMBEDDING` tasks still PENDING | `stats` (queried from `pending_tasks`) |

### 10.3 Health check endpoints

| Endpoint | Purpose | Success | Degraded (still `200`) | Failure |
|----------|---------|---------|----------------------|---------|
| `GET /health` | the existing global health probe (backend status, version, uptime, module health) | `200` with `status: 'healthy'` | `503` with `status: 'starting'` | — |
| `GET /api/v1/kb/vector/health` | the ANN-path diagnostic (§6.2) | `200` `annAvailable: true` | `200` `annAvailable: false`, `mode: 'exact_scan_fallback'` | `500` only on a total DB failure |
| `GET /api/v1/kb/vector/stats` | corpus + provenance counters (§6.1) | `200` | — | `500` on a DB failure |

The global `/health` endpoint is at `backend/src/server/routes/health.ts:15` and is **not modified** by 467.

### 10.4 Alerting thresholds

| Alert | Condition | Severity | Rationale |
|-------|-----------|----------|-----------|
| ANN index missing | `kb_vector_ann_index_present = 0` while rows > 0 | **P2** | the feature silently degrades to an exact scan |
| Fallback rate high | `kb_vector_search_degraded_total` increases on > 20 % of searches over 15 min | **P2** | an operator must fix the schema |
| Stale vectors | `kb_vector_rows_needing_reindex > 0` | **P3** during the re-embed window (581 expected), **P2** after it (the count must be 0 — a residual means the corpus is still mixed, §9.3 G-1) | the re-embed pass of §4.6.5 must bring it to 0 |
| Mixed vector spaces | `kb_vector_distinct_models > 1` or `kb_vector_hash_rows_in_onnx_column > 0` | **P2** | the corpus would be poisoned; the ANN measurements would be meaningless (§9.3 S-6, R-14) |
| Migration drift | `kb_vector_rows_with_embedding < kb_vector_legacy_migrated + expected live rows` | **P3** | the drain or the migration did not complete |
| Drain not progressing | `kb_vector_drain_remaining_total` unchanged for 30 min while the drain is enabled | **P2** | the drain is stuck |

**No new alerting platform is introduced** — these thresholds are evaluated by the operator against the `stats` output until a metrics stack exists (out of scope).

---

## 11. Drain of the 244 VECTOR_EMBEDDING Tasks (SA4E-467 scope)

> **Ownership (C-7).** The 244 `VECTOR_EMBEDDING` tasks are owned **exclusively** by SA4E-467. SA4E-468 drains only `TAG_ENRICHMENT` (5,222) and `CODE_ENRICHMENT` (3,911) and must never claim a `VECTOR_EMBEDDING` row. Both drain runners filter explicitly by `task_type`; neither uses a type-agnostic "drain all pending" query.

### 11.1 Current state (measured 2026-12-16)

| Metric | Value |
|--------|-------|
| `VECTOR_EMBEDDING` PENDING | **244** rows / 244 distinct `entry_id` |
| `knowledge_vectors` rows | **0** |
| Legacy vectors still only in `knowledge_entries.vector` | **2,591** (2,010 ONNX + 581 `sin-hash-fallback`, §4.6.1) |
| Rows expected after a successful migration + drain + **re-embed** | 2,591 (2,010 migrated + 581 re-embedded) + up to 244 (live embeddings) = **2,835** |
| **The 581 stale rows are NOT part of the 244** | their `VECTOR_EMBEDDING` tasks are already **COMPLETED** (2,591 completed = the number of legacy vectors) ⇒ the drain of the 244 **does not cover them**; they need the separate re-embed pass of §4.6.5 |

### 11.2 Drain algorithm

| # | Step | Detail | Evidence |
|---|------|--------|----------|
| D-1 | Select candidates | `SELECT ... WHERE task_type = 'VECTOR_EMBEDDING' AND status = 'PENDING' ORDER BY priority DESC, created_at ASC LIMIT ?` | mirrors `PendingTaskRepositoryWrites.ts:57-62` |
| D-2 | Claim atomically | reuse `claimBatch` — the task moves to `PROCESSING` under a lease | `PendingTaskRepositoryWrites.ts:57-72` |
| D-3 | Process | `processVectorEmbeddingTask` → embed → UPSERT into `knowledge_vectors` (bytea **and** pgvector + provenance) | `code-summary.ts:107-139` |
| D-4 | Success | `markCompleted` | existing lifecycle |
| D-5 | Transient failure | `markFailed` + the existing retry policy (`max_retries`, backoff) | `task-lifecycle.ts:74-85` |
| D-6 | Terminal failure | `decideDeadLetter(rawError)` ⇒ if `terminal`, `markDeadLettered(db, taskId, decision.errorClass, rawError)` — which sets `dead_lettered_at = NOW()`, keeps `status = 'FAILED'`, stores the classification in `error_class`, the raw text in `error`, and clears `next_attempt_at`. **`context_overflow` is NOT dead-lettered** (`requeue_after_fix`) | `backend/src/modules/memory/task-queue/dead-letter.ts` (owned by 468, H-3, §11.3.1) |
| D-7 | Report | claimed / completed / failed / dead-lettered / skipped + the error list | `VectorDrainReport` (§5.2) |

**Bounded execution.** `--limit` (default 244, i.e. all of them), `--batch-size` (default 50), `--concurrency` (default 2). The drain is a **bounded batch loop**, not a daemon.

**Why the drain can fail today.** The writer uses `INSERT ... ON CONFLICT (entry_id) DO UPDATE` (`code-summary.ts:130-137`) and prod has **no unique constraint on `entry_id`** (measured 2026-12-16 — D-2). On PostgreSQL that statement fails with *"there is no unique or exclusion constraint matching the ON CONFLICT specification"*. **Therefore `008-kb-vector-ann` must be applied before the drain is run.** This is an ordering constraint, not an optional recommendation.

### 11.3 Dead-letter semantics (shared with SA4E-468)

The full dead-letter contract, the error classification and the retry policy are specified in the **SA4E-468 TDD** (§5, §6). 467 only **consumes** the shared helpers — it never re-implements them (H-3).

#### 11.3.1 The shared API that 467 imports (canonical signature)

> **Corrected 2026-12-16 (SM, after the 468 T+0 slice was implemented and committed as `a605290d`).** The earlier draft of this section referenced a **3-parameter** `markDeadLettered(adapter, taskId, reason)`, which does **not** match the implemented contract. The **canonical signature is 4 parameters** — `error_class` (the **classification**) and `error` (the **raw text**) are **two different columns**, so both must be passed.

```ts
// backend/src/modules/memory/task-queue/dead-letter.ts   (owned by SA4E-468 — 467 IMPORTS, never edits)
export function markDeadLettered(
  db: DatabaseAdapter,
  taskId: number,
  errorClass: string,
  error: string
): Promise<void>;

export function decideDeadLetter(error: string | null | undefined): DeadLetterDecision;

export interface DeadLetterDecision {
  readonly errorClass: string;
  readonly action: 'dead_letter' | 'retry_with_backoff' | 'requeue_after_fix';
  readonly terminal: boolean;
  readonly reason: string;
}
```

**The correct usage inside the 467 drain (and the re-embed pass of §4.6.5):**

```typescript
import { decideDeadLetter, markDeadLettered } from '../task-queue/dead-letter';

const decision = decideDeadLetter(rawError);            // 1) classify
if (decision.terminal) {
  await markDeadLettered(db, taskId, decision.errorClass, rawError);  // 2) dead-letter
} else {
  // 'retry_with_backoff'   -> the standard backoff path (§11.2 D-5)
  // 'requeue_after_fix'    -> leave the task alive for the post-fix re-queue (468's slice C)
}
```

> **Rules for 467 (H-3).** 467 **does not write its own dead-letter SQL** — the statement exists in **exactly one place** (`dead-letter.ts`). 467 **does not** import the helper from any other path: the import specifier is **always** `backend/src/modules/memory/task-queue/dead-letter.ts`. 467 does **not** classify the errors itself either — it delegates to `decideDeadLetter`, so the classification stays **identical** to 468's.

#### 11.3.2 The classification (as implemented in the 468 T+0 slice)

| `errorClass` | `decideDeadLetter` action | `terminal` | Consequence for the 467 drain |
|---|---|---|---|
| `symbol_not_found` · `entry_not_found` · `invalid_payload` · `invalid_json` · `invalid_utf8` · `auth` · `budget` | **`dead_letter`** | **true** | `markDeadLettered(db, taskId, decision.errorClass, rawError)` ⇒ the row stays `FAILED`, `dead_lettered_at` is set, `error_class` = the classification, `error` = the raw text, `next_attempt_at` is **cleared** |
| `network` · `provider_5xx` · `timeout` · `rate_limit` · `unknown` | **`retry_with_backoff`** | false | the standard backoff path (§11.2 D-5); **not** dead-lettered |
| **`context_overflow`** | **`requeue_after_fix`** | false | **NOT dead-lettered** — the root cause is fixed in 468's slice C, so the task must **stay alive** to be re-enqueued after the fix. 467 must **not** dead-letter an overflow task |

#### 11.3.3 The persisted semantics (unchanged, 100 %)

| Rule | Value | Rationale |
|------|-------|-----------|
| The status stays | `FAILED` — **no 5th `TaskStatus`** | `TaskStatus` has exactly 4 values (`models.ts:13-18`) and `PendingTaskRepositoryReads.ts:132-142` aggregates only those 4 — adding a 5th status would silently break every stats query |
| The dead-letter marker | `dead_lettered_at TIMESTAMP` — the column **already exists** and is 100 % NULL today | `backend/src/modules/memory/migrations/003-pending-tasks.ts:51` |
| Where the error text lives | `error` (not `error_message` — 0 non-null values across all 15,372 FAILED rows) | measured 2026-12-16 |
| Where the classification lives | `error_class` — a **separate column** from `error` ⇒ hence the **4-parameter** signature | 468's T+0 slice |
| The row is kept | the row is **NOT deleted** — it stays for inspection | dead-letter = "terminal, retained" |
| `next_attempt_at` | **cleared** on dead-letter | a dead-lettered task must not re-enter the retry path |
| Terminal detection | `retry_count >= max_retries` (15,080 of 15,372 FAILED rows) **and** the error class is non-retryable | `PendingTaskRepositoryWrites.ts:141-143` (the existing terminal filter) |
| `retryAllFailed` | must **exclude** `dead_lettered_at IS NOT NULL` | a dead-lettered row is terminal by definition |
| `resetForRetry` | must **clear** `dead_lettered_at` | the row is being revived |

### 11.4 Drain acceptance criteria (467)

| # | Criterion |
|---|-----------|
| 467-D-1 | After the drain, `VECTOR_EMBEDDING` PENDING = 0 **or** every remaining row has `dead_lettered_at IS NOT NULL` with a concrete reason |
| 467-D-2 | `knowledge_vectors` contains a row for every entry that had a `VECTOR_EMBEDDING` task, with `embedding IS NOT NULL` and `dimensions = 384` |
| 467-D-3 | The drain is re-runnable: a second run reports `claimed=0` and changes nothing |
| 467-D-4 | No `CODE_ENRICHMENT` or `TAG_ENRICHMENT` row is touched (verified by comparing the counts before/after) |

---

## 12. Deployment

### 12.1 Environment configuration

| Variable | Purpose | Default | Where |
|----------|---------|---------|-------|
| `CODE_INTEL_PORT` | the backend HTTP port | 48721 | `backend/src/config/paths.ts:93-99` |
| `DATABASE_URL` / `DATABASE_URL_FILE` | the PostgreSQL connection | prod: Docker secret `/run/secrets/database_url` | `backend/docker-compose.yml:26,37-38` |
| `KB_VECTOR_MODE` | the **mode** — `plan` \| `apply` (K2; the alias of §4.8 is the canonical way to set it) | **`plan`** (read-only) | §4.8, §6.3 |
| `KB_VECTOR_TARGET_DB` | the **expected** target database — a guard, **not** a selector | `sa4e_db_uat` | §4.8.2.1 P-5 |
| `KB_VECTOR_ALLOW_WRITE` | the **write guard** (condition 2 of the 3) | unset (writes refused) | §4.8.2.1 P-6 |
| `KB_VECTOR_ALLOW_PROD` | permit the prod target `sa4e_db` (part of condition 1) | unset (prod refused) | §4.8.2.1 P-5 |
| `KB_VECTOR_BACKUP_VERIFIED` | the **backup-verified** signal (condition 3 of the 3) — **replaces** the old `--i-have-a-backup` flag | unset (writes refused) | §4.8.2.1 P-6 |
| `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` / `KB_VECTOR_CONCURRENCY` | the bounds of the migration / the drain | per the command table (§6.3) | §6.3 |
| `KB_VECTOR_SAMPLE` / `KB_VECTOR_REEMBED_SAMPLE` | the verification / re-embed probe sample sizes | per the command table (§6.3) | §6.3 |
| `KB_VECTOR_DRIFT_MEASURE` | run the V-10 whole-population drift measurement (`kb:vector:verify:drift`) | unset (off) | §4.6.1b, §6.1 |
| `KB_VECTOR_MARK_STALE` / `KB_VECTOR_REQUEUE_STALE` | the two write modes of the migration (`mark-stale` / `requeue-stale`) — **mutually exclusive**: both set ⇒ refused, exit 2, `KB_VECTOR_MODE_CONFLICT`, one reason line, zero writes | unset (off) | §4.6.4, §4.6.5, §4.8.2 |
| `PGHOST` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | the script-level connection | inherited from `DATABASE_URL` by the script | §4.8.2 |
| `PGPORT` | the **UAT** database port | **not fixed** — read from the environment / `backend/.code-intel/database.json` via the DevOps `db:uat:*` scripts; only the database **name** `sa4e_db_uat` is fixed | D-8, §9.3 T-4 |
| `KB_VECTOR_MIN_PG_MAJOR` / `KB_VECTOR_MIN_PGVECTOR` | the pre-flight version floor | `12` / `0.5.0` — **overridable only downward by an explicit operator decision**, never upward by default | §4.3, §4.8.2.1 |
| `DB_UAT_APPLY` / `DB_UAT_DOWN` | the **DevOps** apply signals — `DB_UAT_APPLY=1` for `db:uat:reset`, `DB_UAT_DOWN=1` for `db:uat:down`. **There is no `DB_UAT_MODE` and no `DB_UAT_ALLOW_DROP`** — those names never existed | unset (the DevOps scripts stay in PLAN / REFUSE) | `backend/scripts/db/uat-db-lib.mjs:132-159` |
| `DB_UAT_TARGET` / `DB_UAT_SOURCE` | the **DevOps** target database and the source dump — **there is no `DB_UAT_TARGET_DB`** | `sa4e_db_uat` / `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` | `backend/scripts/db/uat-db-lib.mjs:96-117` |

**No new configuration file is introduced.** The existing `.env.production.example` and the Docker secrets mechanism are reused.

### 12.2 Runtime Profile (for UG evidence)

| Aspect | Value | Evidence |
|--------|-------|----------|
| Deliverable type | **API / MCP backend** (no UI screen is added by 467) | §1.2 |
| Start command (dev) | `npm run dev` from `backend/` (tsx watch on `src/index.ts`) | `backend/package.json:11` |
| Start command (container) | `docker compose up -d` from `backend/` — service `sdlc-agent-4-enterprise` | `backend/docker-compose.yml:9-11` |
| Port | **48721** (host ↔ container); overridable with `CODE_INTEL_PORT` / `PUBLISH_HOST` | `backend/docker-compose.yml:20`, `paths.ts:93-99` |
| Health endpoint | `GET /health` → `{ status, version, uptime, tools_loaded, modules }` | `backend/src/server/routes/health.ts:15-30` |
| Feature health endpoint | `GET /api/v1/kb/vector/health` | §6.2 |
| Feature stats endpoint | `GET /api/v1/kb/vector/stats` | §6.1 |
| Config file | `backend/.env` (local) / `backend/.env.production.example` (template) / Docker secrets (prod) | `backend/docker-compose.yml:37-38` |
| UAT database (the test + benchmark target) | **`sa4e_db_uat`** inside the prod Postgres instance (`sa4e-postgres`, image `pgvector/pgvector:pg16`, **PostgreSQL 16.13**, `vector` **0.8.2**), seeded with a full `pg_restore` of the prod dump. The credentials are read from `backend/.code-intel/database.json` via the DevOps `db:uat:*` scripts — **no hardcoded host/port/password** | USER decision 2026-12-16 ~11:10; D-8; §9.3 T-1…T-5 |
| Prod database (the final target) | the database **`sa4e_db`** in the same container — reachable **only** with `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` (§4.8.2.1 P-5). The container was started manually (`docker run`, **no compose labels** — the repo compose declares `container_name: postgres-sa4e` + `postgres:15-alpine`) | `docker inspect sa4e-postgres`, `SELECT version()`, `SELECT extversion FROM pg_extension WHERE extname='vector'` (re-verified 2026-12-16) |
| **How to detect an already-running instance** | 1) `GET /health` on :48721 — a `200` means one is already up; 2) `docker ps` (the backend container `sdlc-agent-4-enterprise`); 3) `Get-NetTCPConnection -LocalPort 48721` | `backend/src/server/routes/health.ts:15` |
| **Freshness check** | call `GET /api/v1/kb/vector/stats` — the endpoint exists **only** after the 467 code is deployed; then `GET /api/v1/kb/vector/health` must report `annAvailable: true` once the migration has been applied | §6.1, §6.2 |
| Build / commit info | `GET /health` returns `version` (the backend version from `backend/package.json:3`) | `health.ts:23` |

**UG evidence capture for 467 (API deliverable).**

| # | Evidence | Command |
|---|----------|---------|
| E-1 | The health response of the running build | `curl -s http://127.0.0.1:48721/health` |
| E-2 | The feature endpoint exists and reports the corpus | `curl -s -H "Authorization: Bearer <jwt>" http://127.0.0.1:48721/api/v1/kb/vector/stats` |
| E-3 | The ANN path is live | `curl -s -H "Authorization: Bearer <jwt>" http://127.0.0.1:48721/api/v1/kb/vector/health` → `annAvailable: true` |
| E-4 | The migration report | the JSON report produced by `npm run kb:vector:migrate:plan` (the header line proves `mode: PLAN`) |
| E-5 | The ANN plan shape | the `EXPLAIN (ANALYZE, BUFFERS)` output stored in the benchmark artefact (§9.3) |

> **No screenshot is required for 467** — the deliverable is an API/CLI, not a UI. The UG agent must capture the **real request/response transcripts** above. If the endpoints are absent, the build is stale: restart the same instance and record the reason.

### 12.3 Screen Inventory

| Screen / surface | Route / command | Deliverable type | Present after 467? |
|------------------|-----------------|------------------|-------------------|
| Backend health | `GET /health` | API | unchanged |
| KB vector stats | `GET /api/v1/kb/vector/stats` | API | **new** |
| KB vector health | `GET /api/v1/kb/vector/health` | API | **new** |
| Vector migration (PLAN / APPLY) | `npm run kb:vector:migrate:plan` · `npm run kb:vector:migrate:apply` | CLI | **new** |
| Vector verification | `npm run kb:vector:verify` · `npm run kb:vector:verify:drift` | CLI | **new** |
| Vector drain | `npm run kb:vector:drain:plan` · `npm run kb:vector:drain:apply` | CLI | **new** |
| Vector rollback | `npm run kb:vector:rollback:plan` · `npm run kb:vector:rollback:apply` | CLI | **new** |
| ANN benchmark | `npm run kb:vector:benchmark:plan` · `npm run kb:vector:benchmark:apply` | CLI | **new** |
| Admin UI | n/a | UI | **unchanged — no screen is added by 467** |

### 12.4 Feature verification points

| # | Verification point | Expected observation |
|---|--------------------|----------------------|
| FV-1 | `SELECT extversion FROM pg_extension WHERE extname='vector'` | `0.8.2` (already true) |
| FV-2 | `SELECT indexname, indexdef FROM pg_indexes WHERE indexname='idx_kv_embedding_hnsw'` | one row; the index definition contains `USING hnsw (embedding vector_cosine_ops)` |
| FV-3 | `SELECT indexname FROM pg_indexes WHERE indexname='idx_kv_entry_uidx'` | one row; the `ON CONFLICT(entry_id)` upsert now works on PG (D-2 fixed) |
| FV-4 | `SELECT count(*) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **2,010** right after the migration (the ONNX group) → **2,591** after the re-embed pass of §4.6.5 → up to **2,835** after the drain of the 244 live tasks |
| FV-4b | `SELECT count(*) FROM knowledge_vectors WHERE needs_reindex = true` | **581** right after the migration (the quarantined hash group) → **0** after the re-embed pass (467-R-1) |
| FV-4c | `SELECT count(DISTINCT model) FROM knowledge_vectors WHERE embedding IS NOT NULL` | **1** — the searchable corpus lives in exactly one vector space (V-9) |
| FV-4d | `SELECT count(*) FROM knowledge_vectors WHERE backend_kind = 'hash' AND embedding IS NOT NULL` | **0** — no hash vector ever reaches the ONNX column (§4.6.3) |
| FV-5 | `SELECT count(*) FROM knowledge_vectors WHERE vector_dims(embedding) <> 384` | 0 |
| FV-6 | `SELECT count(*) FROM knowledge_vectors WHERE needs_reindex` | 0 |
| FV-7 | `SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND status='PENDING'` | 0 (or all remaining rows dead-lettered) |
| FV-8 | `GET /api/v1/kb/vector/health` | `annAvailable: true`, `mode: "ann"` |
| FV-9 | The benchmark artefact | p95 ANN >= 5x better than the exact scan; recall@10 >= 0.95 |
| FV-10 | `npm run kb:vector:migrate:plan` twice | identical reports; the second run reports `migrated=0` |
| FV-11 | `SELECT version()` + `SELECT extversion FROM pg_extension WHERE extname='vector'` on the **target** of every script run | the report carries the measured `pgVersion` and `pgvectorVersion`; on prod: PG **16.13** / pgvector **0.8.2** |
| FV-12 | Run any script against a target **without** the `vector` extension (e.g. a plain `postgres:15-alpine` instance) | exit code ≠ 0, stderr contains `KB_VECTOR_NO_PGVECTOR`, and **zero** rows are written — the fail-safe contract (§4.8.2.1) |
| FV-13 | Run any script with `DATABASE_URL` pointing at **prod** (`sa4e_db`) but **without** `KB_VECTOR_ALLOW_PROD=1` | exit code ≠ 0, stderr contains `KB_VECTOR_PROD_NOT_ALLOWED`, and **zero** rows are written — the prod boundary (§4.8.2.1 P-5). **The same refusal happens when the mode signal is missing** (`KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_BACKUP_VERIFIED` unset) — the script then stays in **PLAN** and writes nothing |

### 12.5 Migration execution plan

| Step | Command | Environment | Gate |
|------|---------|-------------|------|
| 1 | `npm run db:uat:backup` | prod host | the UAT backup exists (DevOps script; it reads the credentials from `backend/.code-intel/database.json`) |
| 2 | `npm run db:uat:info` | prod host | the pre-flight reports **PG 16.13** and **pgvector 0.8.2** for `sa4e_db_uat` (§4.8.2.1) — the same engine as prod |
| 3 | `npm run kb:vector:migrate:plan` | **UAT** (`sa4e_db_uat`) | the report shows `scanned = migrated + skipped + mismatch` **and** carries the measured `pgVersion` / `pgvectorVersion` / `database`. **Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`)** (§4.6.2). The header line proves `mode: PLAN` |
| 4 | `npm run kb:vector:migrate:apply` with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **UAT** | V-1 … V-6 pass (§4.8.3): **2,591** rows with full provenance, **2,010** searchable, **581** quarantined; the pre-flight confirms the target is `sa4e_db_uat`; the header line proves `mode: APPLY` |
| 5 | `npm run kb:vector:drain:plan` then `npm run kb:vector:drain:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) | **UAT** | the 244 `VECTOR_EMBEDDING` tasks are drained; 467-D-1 … 467-D-4 pass (AC-A.2) |
| 6 | **🆕 the re-embed pass for the 581 hash rows** (§4.6.5): `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` (+ `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`), then `npm run kb:vector:drain:apply` | **UAT** | 467-R-1 … 467-R-5 pass: **0** stale, **2,591** searchable, **1** distinct model, **0** hash vectors in `embedding`. The re-enqueue step is a **write** ⇒ it obeys the same target guard + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`; the drain inherits the target guard of the runner. If the ONNX backend is unavailable the pass **aborts** (F-1) and never writes a hash vector |
| 7 | `npm run kb:vector:verify` + `npm run kb:vector:verify:drift` (`KB_VECTOR_DRIFT_MEASURE=1`) + the benchmark (§9.3): `npm run kb:vector:benchmark:plan` on the corpus that already exists, then `npm run kb:vector:benchmark:apply` to **seed the 12,000-row real-ONNX corpus** and measure — the apply form needs `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **UAT** | AC-A.3 / AC-A.4 / AC-A.5 pass; the gates G-1 … G-3 (§9.3) are satisfied **before** the benchmark runs; the artefact records the engine it ran on, the synthetic-data limitations (S-3 … S-7) and the **exact** `legacy_text_drift_rate` over the whole 2,010 (V-10 — **reporting-only**, ≈ 41 % expected; the pass does **not** gate) |
| 8 | the **rollback drill** | **UAT** | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) restores the pre-migration state, then the migration is re-applied successfully (§12.6) — **the drill happens before prod** |
| 9 | **QA sign-off** | — | QA reviews the UAT artefacts (the migration report, the re-embed report, the benchmark, the drain report, the rollback drill) and confirms the acceptance criteria. **Prod stays untouched until this gate passes** |
| 10 | `npm run db:backup` | prod host | the prod backup exists (`backend/package.json:30`; the SM already took `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, validated: `pg_restore --list` → 672 TOC entries) |
| 11 | deploy the backend (the DDL ensure runs on startup) | prod | `008-kb-vector-ann` applied; FV-2 / FV-3 pass; the startup ensure logs the measured `pgVersion` / `pgvectorVersion` |
| 12 | `npm run kb:vector:migrate:plan` then `npm run kb:vector:migrate:apply` with `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **prod** | the pre-flight passes on **PG 16.13 + pgvector 0.8.2** **and** the target is `sa4e_db` **and** `KB_VECTOR_ALLOW_PROD=1` was given; **2,010** rows migrated + **581** quarantined; V-1 … V-6 pass |
| 13 | `npm run kb:vector:drain:plan` then `npm run kb:vector:drain:apply` with `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` | **prod** | 467-D-1 … 467-D-4 pass (AC-A.2) |
| 14 | **🆕 the re-embed pass on prod** (§4.6.5): `npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` + `KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`, then `npm run kb:vector:drain:apply` | **prod** | 467-R-1 … 467-R-5 pass: **2,591** searchable in one space, **0** stale. The same abort rules apply (F-1 … F-4) |
| 15 | **🆕 re-measure after the re-embed** | **prod** | the stats endpoint reports `stale_vectors = 0`; the corpus composition is re-read: `2,591` ONNX rows + up to `244` live = up to **2,835**. The AC-A.4/A.5 numbers are **re-measured** on the normalised corpus — the pre-re-embed numbers are **not** reported. The `legacy_text_drift_rate` (V-10) is measured on the **whole 2,010** and **reported** (AC-A.1c) — it **never blocks** the rollout |
| 16 | `GET /api/v1/kb/vector/stats` + `/health` | prod | FV-8 passes |

**Stop conditions.** The operator aborts (and does not continue to the next step) if: the pre-flight fails (§4.8.2.1 — in particular a missing `vector` extension, an old `extversion`, or a target database that is neither `sa4e_db_uat` nor an explicitly allowed prod); the dry-run report shows `mismatch > 0` **or** a `skipped` count that is not explainable by the known 581 hash rows; V-2, V-5 or V-6 fails; the migration exceeds 10 minutes; `pg_try_advisory_lock` returns false; the **re-embed pass aborts** (§4.6.5 — the `backendKind !== 'onnx'` guard, F-2 … F-4) or leaves `needs_reindex > 0`; the benchmark's gates G-1 … G-3 fail (§9.3); or **QA has not signed off** (step 9) before any prod step.

> **The text-drift rate is NOT a stop condition.** V-10 (`legacy_text_drift_rate`) is **reporting-only** — a high drift rate does **not** stop the rollout and does **not** block AC-A.1 / AC-A.4 / AC-A.5 (SM decision 2026-12-16 ~15:40; §9.3 S-7, AC-A.1c).

> **Why this order is safe.** The UAT is a **separate database on the same server** ⇒ the migration, the drain, the **re-embed**, the benchmark **and the rollback drill** can all be executed at full fidelity (real engine, real corpus size, real plan shapes) with **zero** risk to prod's data. Only the final steps touch prod, and they are gated on QA's sign-off.

### 12.6 Rollback strategy

| Layer | Rollback | Data impact |
|-------|----------|-------------|
| Application code | redeploy the previous backend image | none |
| DDL | `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) (§4.8.4) | drops the ANN column + the provenance columns + the HNSW index. The pre-existing bytea columns are untouched, so the pre-migration state is restorable by re-running the migration |
| The UNIQUE index | **not rolled back** | it fixes a latent PG bug (D-2) and is required by the existing upsert |
| The drain | the drain only **writes** vectors and **completes/ dead-letters** tasks | the 244 tasks cannot be "un-completed"; re-running `processVectorEmbeddingTask` is idempotent (UPSERT) |

### 12.7 Feature flags

| Flag | Default | Effect |
|------|---------|--------|
| `KB_VECTOR_ANN_ENABLED` | **true** | when false, the read path uses the exact-scan strategy exclusively (an emergency escape hatch if the ANN path misbehaves in production). The flag is read at call time; it does not require a redeploy |
| `KB_VECTOR_ALLOW_WRITE` | unset | guards every **APPLY** mode (§4.8.2) |

No other flag is introduced, and no flag changes the default behaviour of an existing feature.

---

## 13. E2E Test Architecture

### 13.1 Framework & language

| Aspect | Choice | Evidence |
|--------|--------|----------|
| Language | **TypeScript** (strict ESM) — all test code MUST be TypeScript so it shares the source types and utilities | `backend/package.json:9` |
| E2E-API runner | **vitest** (`vitest run --config vitest.e2e.config.ts`) | `backend/package.json:24` |
| E2E-UI runner | **Playwright** (`npx playwright test`) | `backend/package.json:25` |
| Integration runner | vitest (`vitest run tests/integration/`) | `backend/package.json:22` |
| Unit runner | vitest (`vitest run src/`) | `backend/package.json:18` |
| API client | `fetch` against the running server (the E2E server is a real process, not an in-process app) | `backend/tests/e2e/setup/global-setup.ts:47-62` |

> **No UI is added by 467** (§12.3). The E2E-UI layer is therefore **not applicable** to this ticket; the equivalent evidence is the API transcript (§12.2 E-1 … E-5).

### 13.2 Test structure (existing layout, unchanged by 467)

| Layer | Location | Runner |
|-------|----------|--------|
| Unit | `backend/src/**/*.test.ts` (colocated) and `backend/src/**/__tests__/*.test.ts` | vitest |
| Integration | `backend/tests/integration/*.it.test.ts` | vitest |
| Contract | `backend/tests/contract/` | vitest |
| E2E-API | `backend/tests/e2e/*.e2e.test.ts` | vitest (`vitest.e2e.config.ts`) |
| E2E-UI | `backend/tests/e2e/*.ui.test.ts` | Playwright |
| Test data | `backend/tests/testdata/` | — |

**New files for 467 (all inside the 467-owned paths, §5.6.1):**

| File | Layer |
|------|-------|
| `backend/src/modules/memory/vector/__tests__/bytea-to-vector.test.ts` | unit |
| `backend/src/modules/memory/vector/__tests__/provenance.test.ts` | unit |
| `backend/src/modules/memory/vector/__tests__/vector-store.test.ts` | unit (with a fake adapter) |
| `backend/src/modules/memory/vector/__tests__/vector-search.test.ts` | unit (ANN vs fallback, degradation flag) |
| `backend/src/modules/memory/vector/__tests__/vector-drain.test.ts` | unit (drain report, dead-letter delegation) |
| `backend/src/modules/memory/vector/__tests__/vector-migrate.it.test.ts` | integration |
| `backend/src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts` | integration (real PG + pgvector) |
| `backend/tests/e2e/kb-vector-store.e2e.test.ts` | E2E-API |

### 13.3 Reusable components

| Component | Location | What it gives 467 |
|-----------|----------|------------------|
| E2E global setup | `backend/tests/e2e/setup/global-setup.ts:35-78` | creates an isolated temp data dir, picks a free port, spawns `npx tsx src/index.ts` with `CODE_INTEL_DATA_DIR` / `CODE_INTEL_WORKSPACE` / `CODE_INTEL_PORT` / `ADMIN_INITIAL_PASSWORD`, and waits for `/health` |
| E2E config / env | `backend/tests/e2e/setup/e2e-config.ts`, `env-setup.ts` | the base URL, the port file and the admin credentials |
| Admin API fixtures | `backend/tests/e2e/admin-api/fixtures.ts` | the login / JWT helpers used by the admin E2E suites |
| MCP API helpers | `backend/tests/e2e/mcp-api.helpers.ts` | the JSON-RPC request helpers |
| Integration helpers | `backend/tests/integration/helpers.ts` | the shared integration bootstrap |
| PG integration pattern | `backend/tests/integration/pg-memory.test.ts` | **Testcontainers PostgreSQL + an inline schema DDL** — the pattern 467 uses to prove the migration and the ANN query against a real PG with pgvector. **The Testcontainers image MUST be a pgvector image** (`pgvector/pgvector:pg16`) — the plain `postgres:15-alpine` used by the repo compose has **no** `vector` extension, so the DDL would abort at `CREATE EXTENSION`. The container is the **hermetic/CI fallback**; the **primary** PG target for the integration evidence is the UAT database `sa4e_db_uat` (§9.3 T-1…T-5), selected through `TEST_PG_URL` / `DATABASE_URL` |
| Multi-tenant fixtures | `backend/tests/e2e/multi-tenant.fixtures.ts` | not used by 467 (no tenant isolation change) |

> **Important constraint for 467.** The E2E global setup boots the backend with an **isolated temp dir** and no `DATABASE_URL`, so the E2E suite runs on **SQLite**. Therefore:
> - the **ANN** behaviour can only be proven in the **integration** layer against a real PostgreSQL with pgvector — the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ true parity) or, when the UAT is not reachable (CI without access to the prod host), a **Testcontainers pgvector image** — that is where AC-A.3 / AC-A.5 / AC-A.7 belong;
> - the **E2E-API** layer proves the endpoints exist, are authenticated, and degrade correctly (AC-A.6) — and it must assert `mode: "exact_scan_fallback"` on SQLite, which is the *correct* behaviour for that engine.

### 13.4 E2E-API test design for the vector store

**File:** `backend/tests/e2e/kb-vector-store.e2e.test.ts`

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| E-1 | `GET /api/v1/kb/vector/stats` without a JWT | `401` | §6.1 |
| E-2 | `GET /api/v1/kb/vector/stats` with an admin JWT | `200`; the body matches the `{ data, error }` envelope; `data.engine` is present; `data.vectors.totalRows` is a number | AC-A.1, AC-A.3 |
| E-3 | `GET /api/v1/kb/vector/health` with an admin JWT | `200`; `data.mode` is `"exact_scan_fallback"` on SQLite; `data.annAvailable` is a boolean | AC-A.6 |
| E-4 | `GET /api/v1/kb/vector/health` on a store whose HNSW index is missing | `200`; `annAvailable: false`; `notes[]` is non-empty — **the degradation is reported, never silent** | AC-A.6 |
| E-5 | The migration CLI in dry-run | exit code 0; the JSON report has `scanned = migrated + skipped + mismatch`; every skipped row carries a concrete `reason` | AC-A.1, AC-A.8 |
| E-6 | The migration CLI run twice | the second report shows `migrated: 0` and an unchanged checksum | AC-A.8 |
| E-7 | The drain CLI in dry-run | exit code 0; `claimed: 0` (dry-run never claims) | AC-A.2 |
| **E-8** | **The `requeue-stale` CLI in PLAN mode** (`npm run kb:vector:migrate:plan` with `KB_VECTOR_REQUEUE_STALE=1`) | exit code 0; the report states the number of stale rows it would enqueue (the **581** on the current corpus) and **`claimed: 0`** — the PLAN mode never writes. The header line proves `mode: PLAN` | **AC-A.1b**, §4.6.5 |
| **E-9** | **`GET /api/v1/kb/vector/stats` after the migration, before the re-embed** | the body exposes `staleVectors` (the 581), `legacyMigrated` (the 2,010), `legacySkipped` with the reason breakdown, `distinctModels`, `hashRowsInOnnxColumn` and the `legacyTextDrift` block (`measured`, `population`, `recipe`, `threshold`, `drifted`, `driftedRate`) — **the 581 and the drift can never be silently forgotten** | **AC-A.1**, **AC-A.1b**, **AC-A.1c** |
| **E-10** | **The mode header of every CLI run** (the CLI contract of §4.8) | the **first** stdout line matches `argv: [...] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… KB_VECTOR_ALLOW_PROD=… KB_VECTOR_BACKUP_VERIFIED=… · mode: PLAN\|APPLY` — the transcript proves which mode really ran (SM §2.6) | §4.8 |
| **E-11** | **`npm run kb:vector:migrate:apply` without `KB_VECTOR_ALLOW_WRITE=1`** | exit code **2**, **one** reason line on stderr, **zero** writes — the three-conditions contract of §4.8.2.1 | §4.8.2.1 P-6 |
| **E-12** | **`npm run kb:vector:migrate:apply` without `KB_VECTOR_BACKUP_VERIFIED=1`** | exit code **2**, **one** reason line, **zero** writes | §4.8.2.1 P-6 |
| **E-13** | **The mode resolution**: no flag + no `KB_VECTOR_MODE` ⇒ **PLAN**; the `:apply` alias ⇒ **APPLY**; `KB_VECTOR_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_VECTOR_MODE` ⇒ exit **2** (`KB_VECTOR_MODE_CONFLICT`), zero writes | the mode is **never** inferred from a swallowed flag — the npm bug can not silently downgrade an apply, and a conflict is refused instead of silently resolved | §4.8 (CLI contract) |
| **E-14** | **The mutual exclusion of the two migration sub-modes**: `npm run kb:vector:migrate:apply` with **both** `KB_VECTOR_MARK_STALE=1` and `KB_VECTOR_REQUEUE_STALE=1` | exit code **2**, the error code **`KB_VECTOR_MODE_CONFLICT`**, **one** reason line naming both variables, **zero writes** — neither `needs_reindex` nor the task queue is touched | §4.8.2 (C-1) |
| **E-15** | **The read-only commands have no apply branch**: `npm run kb:vector:verify` (and `kb:vector:verify:drift`, and `kb:vector:benchmark:plan`) with `KB_VECTOR_MODE=apply` | exit code **2**, `KB_VECTOR_MODE_CONFLICT`, **one** reason line, **zero writes** — the mode is **fixed to PLAN** and can not be overridden | §4.8.2, §6.3 (C-3) |
| **E-16** | **`npm run kb:vector:benchmark:apply` without `KB_VECTOR_ALLOW_WRITE=1`** | exit code **2**, **one** reason line, **zero rows seeded** — the benchmark's apply form obeys the same three conditions as the other write commands | §4.8.2, §9.3 (C-4) |

**Auth setup.** Use the existing admin fixture from `backend/tests/e2e/admin-api/fixtures.ts` (login with `ADMIN_INITIAL_PASSWORD` from `global-setup.ts:56`, then reuse the returned JWT). No new auth helper is needed.

**Data cleanup.** The E2E suite runs against an isolated temp data dir that is deleted in `teardown` (`global-setup.ts:80-99`), so no explicit cleanup is required for the E2E layer. The **integration** layer cleans up after itself: a Testcontainers container is disposed per suite; when it runs against the **UAT database `sa4e_db_uat`**, the fixtures are created inside a **transaction that is rolled back**, or inside a per-test namespace that the teardown deletes — the UAT is a dedicated database, but it is **not** a scratch pad (§9.3 T-5).

### 13.5 Integration test design (where the ANN behaviour is proven)

**File:** `backend/src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts` — pattern from `backend/tests/integration/pg-memory.test.ts` (Testcontainers PG + an inline schema DDL including the pgvector extension and the `008-kb-vector-ann` migration).

> **Which PostgreSQL the suite runs against.** The suite resolves its target from the **environment** (`TEST_PG_URL` → `DATABASE_URL` → `PGHOST` + `PGPORT` + `PGUSER` + `PGPASSWORD` + `PGDATABASE`) and **never** hardcodes a host/port:
> - **primary** — the **UAT database `sa4e_db_uat`** (the same server as prod ⇒ PG 16.13 + pgvector 0.8.2 ⇒ true parity with prod);
> - **fallback** — a **Testcontainers pgvector image** (`pgvector/pgvector:pg16`) when the UAT is not reachable (e.g. a CI runner without access to the prod host).
>
> The suite asserts `current_database()` and records the measured `version()` + `extversion` in its output, so an artefact produced on the wrong engine is visible (§4.8.2.1 P-1…P-5).

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| I-1 | Apply `008-kb-vector-ann` twice | no error; the second run is a no-op | AC-A.8 |
| I-2 | The UPSERT `ON CONFLICT (entry_id)` | succeeds — this is the D-2 regression test (it fails on PG without `idx_kv_entry_uidx`) | AC-A.1, AC-A.8 |
| I-3 | Insert 12,000 vectors, build the HNSW index, run the ANN query | `EXPLAIN (ANALYZE, BUFFERS)` shows an index scan on `idx_kv_embedding_hnsw`, **not** a `Seq Scan` | AC-A.3 |
| I-4 | recall@10 over 200 queries at `ef_search = 100` | >= 0.95 vs the exact scan. **The fixture corpus and the query vectors are ONNX-only** (the test asserts `COUNT(DISTINCT model) = 1` and `COUNT(*) WHERE backend_kind='hash' AND embedding IS NOT NULL = 0` before it measures) — a mixed corpus makes the metric meaningless (§9.3 G-1 … G-3) | AC-A.5 |
| I-5 | A row with `dimensions = 768` | it is **skipped**, not scored; `result.skipped.dimension === 1` | AC-A.7 |
| I-6 | A row with a different `model` | it is skipped; `result.skipped.model === 1` | AC-A.7 |
| I-7 | Drop the HNSW index, then search | the search still succeeds with `mode: "exact_scan_fallback"`, `degraded: true`, and a warn log is emitted | AC-A.6 |
| I-8 | `SET LOCAL hnsw.ef_search` and the SELECT on **different** pooled connections | the implementation must use one client for both (the test asserts the knob is actually applied — e.g. by asserting the effective `ef_search` inside the transaction) | §9.6 |
| **I-9** | **A quarantined hash row (`backend_kind='hash'`, `needs_reindex=true`, `embedding IS NULL`) is in the table** | it is **never returned** by the ANN query **nor** by the exact-scan fallback — the read filter is `model = <active> AND dimensions = 384 AND needs_reindex = false` (§4.7 Q-1 / Q-2) | **AC-A.7**, §4.6.3 |

**File:** `backend/src/modules/memory/vector/__tests__/vector-migrate.it.test.ts`

| # | Test case | Assertion | AC |
|---|-----------|-----------|-----|
| M-1 | A legacy row whose bytea is 1,536 B of mixed-sign, L2-normalised float32 | it is migrated with `backend_kind='onnx'`, `needs_reindex=false`, `provenance_source='legacy_bytea_converted'` | AC-A.1, AC-A.7 |
| M-2 | A legacy row whose bytea is **not** 1,536 B | it is skipped with the reason `byte_length_or_not_finite`; the report counts it under `skippedByReason` | AC-A.1, AC-A.7 |
| M-3 | A legacy row with all-non-negative components (the hash signature) | it is skipped with `hash_backend_signature_not_comparable` and `needs_reindex=true`; its `embedding` is **NULL** and its original bytes are preserved in the bytea column | AC-A.7 |
| M-4 | The migration on an empty corpus | 0 rows, exit code 0, no error | AC-A.8 |
| M-5 | The bytea round-trip | the bytea written and the bytea decoded back from the `embedding` column are byte-identical | AC-A.1 |
| M-6 | The report shape | `scanned = migrated + skipped + mismatch`; every skipped row has a concrete `reason` | AC-A.1 |
| **M-7** | **The migration on a corpus that mixes the two measured profiles** (2,010 ONNX-shaped + 581 hash-shaped fixtures, §4.6.1) | the report shows `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`), `mismatch = 0`; `COUNT(*) WHERE needs_reindex = true` = 581 and `COUNT(*) WHERE backend_kind='hash' AND embedding IS NOT NULL` = 0 | **AC-A.1**, **AC-A.7** |
| **M-8** | **The re-embed UPSERT on a stale row** | after the re-embed the row carries `backend_kind='onnx'`, `model=<active>`, `needs_reindex=false`, `provenance_source='onnx_reembed'`, `provenance_confidence='verified_recompute'`, a non-null `embedding`, and the original bytea is **still preserved** | **AC-A.1b**, §4.6.5 |

### 13.6 Unit test design

| File | Key cases |
|------|-----------|
| `bytea-to-vector.test.ts` | a 1,536-B buffer decodes to 384 float32 values; a **misaligned** `byteOffset` does not throw (the `Buffer.from` copy); a non-1,536-B buffer returns null; a NaN/Infinity buffer returns null; the pgvector literal round-trips through the `vector` input function with a max absolute error <= 1e-6 |
| `provenance.test.ts` | the ONNX signature (a negative component present) ⇒ `migratable`; the hash signature (**no** negative component) ⇒ `skip` with the reason `hash_backend_signature_not_comparable`; an out-of-range L2 norm ⇒ `skip`; the content hash is stable and matches the `summary + ' ' + content` recipe sliced to 4,000 chars. **The fixture uses the two measured population profiles** — 2,010 ONNX-shaped and 581 hash-shaped vectors (§4.6.1) — so the classifier is tested against the real distribution, not a synthetic one |
| `re-embed.test.ts` (new, §4.6.5) | the re-embed pass aborts when the active backend is **not** `onnx` (no hash vector is ever written); it aborts on a model mismatch; it refuses a target other than the UAT; it is re-runnable (`requeued = 0` on the second run); a failing entry is dead-lettered and the pass continues |
| `vector-search.test.ts` | the ANN strategy is used when the index is present; the exact-scan strategy is used on SQLite; any ANN error ⇒ the fallback + `degraded: true`; the circuit breaker opens after 5 failures and closes after a success in `half_open`; a dimension/model mismatch is skipped and counted |
| `vector-drain.test.ts` | the drain claims only `VECTOR_EMBEDDING` rows; a terminal failure calls `markDeadLettered` **exactly once** — with the **4-parameter** signature `markDeadLettered(db, taskId, decision.errorClass, rawError)`; the classification comes from `decideDeadLetter(rawError)` (the drain never classifies by itself); a transient failure does **not** dead-letter; a **`context_overflow`** failure is **NOT** dead-lettered (`requeue_after_fix`); the report counters add up |
| `cli-mode.test.ts` (new, §4.8) | the **mode resolution** is a pure function: no flag + no `KB_VECTOR_MODE` ⇒ **PLAN**; `--apply` ⇒ **APPLY**; `KB_VECTOR_MODE=apply` ⇒ **APPLY**; an explicit signal **conflicting** with `KB_VECTOR_MODE` ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`). The header builder is tested as a pure function too: it renders `argv: [...] · env: … · mode: PLAN\|APPLY`. The three APPLY conditions are tested as a pure predicate: each missing condition ⇒ **refused** with its own error code. Two more pure predicates: (a) the **mutual exclusion** — `MARK_STALE=1` **and** `REQUEUE_STALE=1` ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`); (b) the **fixed read-only mode** — a read-only command (verify / verify:drift / benchmark:plan) with an apply signal ⇒ **refused** (`KB_VECTOR_MODE_CONFLICT`) |

### 13.7 What is NOT tested here and why

| Item | Reason |
|------|--------|
| The p95 target on prod | prod has 2,591 vectors (2,010 ONNX + 581 hash, the latter searchable only after the re-embed) — the benchmark runs on the generated 12,000-row corpus on the **UAT database `sa4e_db_uat`** (the same server as prod) (§9.3) |
| The ANN query inside `mem_search` | that wiring is **SA4E-461**; 467 delivers the substrate and the service |
| The UI | 467 adds no screen (§12.3) |

---

## 14. Risks, Constraints and Open Questions

### 14.1 Risk register

| # | Risk | Severity | Likelihood | Mitigation | Owner |
|---|------|----------|------------|------------|-------|
| R-1 | The migration runs against the wrong database | **Critical** | Low | the allow-list + `KB_VECTOR_BACKUP_VERIFIED=1` + `KB_VECTOR_ALLOW_WRITE=1` + the advisory lock (§4.8.2, §7.2) | 467 |
| R-2 | The `ON CONFLICT(entry_id)` upsert keeps failing on PG because the UNIQUE index is missing | **Critical** | **Observed** | `008-kb-vector-ann` creates `idx_kv_entry_uidx` **before** any drain (§4.3) | 467 |
| R-3 | The provenance verdict is wrong and vectors land in the wrong vector space | **Critical** | Low | the **full-population** audit already validated the discriminator (2,010 ONNX / 581 hash, zero overlap) (§4.6.1); the runtime verdict re-validates each row; the 581 hash rows are quarantined (`embedding = NULL`, `needs_reindex = true`) and **never** enter the ANN index (V-1d); a 50-row re-embed verification at `cosine >= 0.95` runs on the ONNX group only (§4.8.3 V-6) | 467 |
| R-14 | **The re-embed pass silently falls back to the hash backend** (the model cache is empty / the model fails to load) ⇒ 581 hash vectors are written into the ONNX column and **poison the ANN index** | **Critical** | Low | the drain **asserts `backendKind === 'onnx'`** before it writes and **aborts** the whole pass otherwise (§4.6.5 F-1, §7.2a RE-A-1); `V-1d` (`backend_kind='hash' AND embedding IS NOT NULL` = 0) and `V-9` (`COUNT(DISTINCT model)` = 1) are **hard gates** before the benchmark and before prod | 467 |
| R-15 | The re-embed pass fails on a subset of the 581 (an empty body / an encoding error) ⇒ the corpus stays **partially** normalised | Medium | Medium | the pass is **resumable**; a failed task goes through the standard backoff / dead-letter path (§4.6.5 F-2); the residual count is reported in `stale_vectors` and **blocks** the benchmark gates G-1 … G-3 (§9.3) — the ticket is not closed with a mixed corpus | 467 |
| R-4 | The ANN path silently degrades and nobody notices | High | Medium | the fallback always logs a warn and sets `degraded: true`; the `health` endpoint reports `annAvailable`; the `exact_scan_fallback` mode is visible in every result | 467 |
| R-5 | The legacy `knowledge_entries.vector` column is duplicated with `knowledge_vectors.vector` (storage + a future divergence risk) | Medium | High | accepted for this ticket; the removal is deferred to a follow-up because `pg-schema-ensure.ts:104` recreates the legacy column on every startup | future ticket |
| R-6 | PG has **no FK** from `knowledge_vectors.entry_id` to `knowledge_entries.id` (SQLite does) | Medium | Medium | the deletion is handled in application code (`crud.ts:135-153`); the FK is **not** added here because it would introduce a new failure mode on delete without a validation pass — documented, not hidden | future ticket |
| R-7 | The pre-existing non-unique `idx_kv_entry` becomes redundant after `idx_kv_entry_uidx` | Low | High | not dropped in this ticket (dropping an index on a prod table takes a lock); the duplication is documented | future ticket |
| R-8 | The exact-scan fallback becomes O(N)-expensive when the KB grows past ~100 k vectors | Medium | Low | the corpus is 2,835 after the drain; a threshold alert fires when the fallback rate is high (§10.4); a future ticket can add a size guard | future ticket |
| R-9 | The drain and 468's drain run concurrently and double-claim tasks | High | Medium | the claim is atomic (`claimBatch`) and the two runners filter by disjoint `task_type` sets (§5.6.5, §11) | 467 + 468 |
| R-10 | The HNSW index build locks the table on prod | Medium | Medium | the table has 0 rows today, so the build is instantaneous; on a large table, `CREATE INDEX CONCURRENTLY` is the fallback (documented in the runbook) | 467 |
| R-11 | **Infrastructure drift**: the repo compose describes a `postgres:15-alpine` instance without pgvector, while prod is `pgvector/pgvector:pg16` / PG 16.13 — a DEV following the compose would benchmark the **wrong engine** and call it a parity failure (or a false pass) | **Critical** | **Observed** | **mitigated by the UAT decision (D-8)**: the benchmark target is the UAT database `sa4e_db_uat`, i.e. **the prod server itself** ⇒ the parity premise holds by construction; on top of that the scripts **verify the engine at runtime and fail safe** (§4.8.2.1) and the artefact records the measured `pgVersion` / `pgvectorVersion`; the compose alignment with prod awaits the SM/user's approval and is **out of 467's scope** | SM + DevOps |
| R-12 | The UAT and prod **share the same Postgres instance** ⇒ a mis-pointed `DATABASE_URL` could write to prod data | **Critical** | Low | the target guard P-5: the default target is `sa4e_db_uat`; prod requires `KB_VECTOR_ALLOW_PROD=1` **and** a verified backup (`KB_VECTOR_BACKUP_VERIFIED=1`) **and** `KB_VECTOR_ALLOW_WRITE=1`; the script re-reads `current_database()` after connecting and never trusts the connection string (§4.8.2.1); FV-13 asserts the refusal | 467 |
| R-13 | The UAT corpus is a **snapshot** of prod: it drifts from the live prod data, so a prod-only regression could be missed | Medium | Medium | the migration is **additive** and the drain is bounded; the prod run repeats the dry-run + the verification (§12.5 steps 9-13); the UAT is refreshed with `npm run db:uat:reset:apply` when the corpus changes materially | 467 + DevOps |

### 14.2 Constraints carried from the ticket / the plan

| # | Constraint | Where it is honoured |
|---|-----------|----------------------|
| C-1 | no writes to prod `sa4e_db` by the SA agent | §1.5 (C-1) — the SA only ran SELECTs |
| C-2 | git / worktree / docker guardrails | respected — no stash, no reset, no destructive docker command |
| C-3 | the migration is proven on the **UAT database `sa4e_db_uat`** first, and prod only after QA signs off | §12.5 steps 3-9 (UAT: migrate → drain → **re-embed** → benchmark → rollback drill → QA), steps 12-16 (prod) |
| C-4 | no version bump, no push/tag/merge/publish | respected |
| C-5 | files <= 200 lines, functions <= 20 lines | every new module in §5.1 is split accordingly |
| C-6 | do not touch `extension/src/pi-workflow/**` or the McpClientManager test | respected |
| C-7 | 467 owns the 244 `VECTOR_EMBEDDING` tasks | §11 |

### 14.3 Open questions for the SM / the BA

> **Status note (SM, 2026-12-16 ~15:40).** The SM has **chartered** the open points of this ticket — **no new question is raised by audit #2** (text drift + the `content_hash` semantics). The chartered decisions are: **(1)** the 2,010 / 581 split stands (confirmed by two independent methods, §4.6.1a); **(2)** the verdict function of §4.6.2 stands (the text-independent test is a **verification**, not a runtime criterion); **(3)** `content_hash` = the **re-index / dedupe key of the current text** (§4.6.3) — **no new column**; **(4)** the drift is a **reported metric**, never a blocking gate; **(5)** the 2,010 are **not** re-embedded in this ticket (a separate re-index ticket is proposed — it is a change of the corpus's semantics, not a migration); **(6)** the re-embed pass of the 581 uses **recipe A** (§4.6.5); **(7)** **F-1 is removed as a live risk** — the ONNX backend loads from the local cache with no network (the measured latency replaces the SA's estimate, §16 U-15). Q-1 … Q-5 remain open for the BA / the SM; **Q-6 is answered** (SM: AC-A.1 = "2,591 rows with full provenance", plus the sub-criteria **AC-A.1b** — 2,591 searchable after the re-embed — and **AC-A.1c** — the drift rate is measured and reported).

| # | Question | Why it matters | Proposed default |
|---|----------|----------------|------------------|
| Q-1 | Is the storage duplication (bytea + pgvector, 1,536 B extra/row) acceptable until a follow-up removes the legacy columns? | at 1 M rows it is ~1.5 GB + the HNSW index | **accept** for this ticket; schedule the removal ticket after the migration is proven |
| Q-2 | Should the `embedding` column also be added to the SQLite schema as a BLOB (a second copy) for perfect parity? | AC-A.9 asks for parity, but SQLite has no vector type | **no** — SQLite keeps the single `vector` BLOB as the ANN source; the parity requirement is satisfied at the logical level (§4.2) |
| Q-3 | Who removes the 2 duplicate `TAG_ENRICHMENT` PENDING rows (measured: 5,222 rows / 5,220 distinct `entry_id`)? | they are 468's scope | **468** |
| Q-4 | Should the HNSW index be created `CONCURRENTLY` on prod? | the table has 0 rows today, so it is unnecessary | **no** — plain `CREATE INDEX`; `CONCURRENTLY` is documented in the runbook for a future large table |
| Q-5 | Is `hnsw.ef_search = 100` the right production default? | it is a recall/latency trade-off | **100**, then tune with the benchmark artefact (§9.3) |
| **Q-6** | **Is AC-A.1 read as *"2,591 rows carry a full provenance"* or as *"2,591 rows are searchable after the migration"*?** | The corpus is **two spaces**: 2,010 ONNX + 581 `sin-hash-fallback` (§4.6.1). The wording decides whether the **re-embed pass** (§4.6.5, 581 ONNX inferences) is **inside** AC-A.1 or a **separate acceptance item** — and therefore whether the ticket is closeable at step 5 or only after step 7 of §12.5 | **SA's proposal: accept the reading as "2,591 rows carry a full, measured provenance" for AC-A.1 (the migration's own contract), and track the 581 → 2,591 searchable normalisation as an explicit, separately-verifiable sub-criterion of AC-A.1** (`AC-A.1b`: `needs_reindex = 0` ∧ `COUNT(DISTINCT model) = 1` ∧ `2,591` searchable). Rationale: (a) the migration's job is to make the provenance **true and visible**, and it does that for **all** 2,591 rows; (b) writing a hash vector into the ONNX column to satisfy a literal reading would **violate** AC-A.7 and poison the ANN index — the two readings are **mutually exclusive**, so the SM must pick the one that keeps AC-A.7; (c) the re-embed is still **inside** the ticket's scope and **inside** the AC-A.1 evidence (the two criteria are reported together), so nothing is deferred to another ticket | **✅ ANSWERED by the SM, 2026-12-16 ~15:40: AC-A.1 = "2,591 rows with full provenance"; the normalisation is the sub-criterion AC-A.1b; the text drift is the reporting-only sub-criterion AC-A.1c.** See §14.3's status note |

---

## 15. AC Traceability (SA4E-467)

> The authoritative AC wording is the Jira issue SA4E-467 (fetched 2026-12-16). The table below maps each acceptance criterion to the section of this TDD that satisfies it and to the evidence that proves it. Where the AC wording could not be re-verified during this session, the row is marked **"chưa xác minh"** and listed again in §16.

| AC | Requirement (paraphrase) | Design section | Evidence / verification | Status |
|----|--------------------------|----------------|--------------------------|--------|
| AC-A.1 | Migrate the 2,591 legacy vectors into the vector store, carrying the model, the dimensions and a content hash; report the migrated / skipped / mismatched counts with a concrete reason | §4.2, §4.5, §4.6, §4.8.2, §4.8.3, §6.3 | the migration report (JSON + Markdown) with `scanned = migrated + skipped + mismatch` and a `reason` per skipped row; `npm run kb:vector:migrate:plan`. **Expected on the current corpus: `migrated = 2,010`, `skipped = 581` (reason `hash_backend_signature_not_comparable`), `mismatch = 0`** (§4.6.2). **All 2,591 rows carry a full, measured provenance** (`model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `source`, `provenance_source`) — V-1. **2,010 are searchable immediately** (the ONNX space); the **581 hash rows are `needs_reindex = true`** and are excluded from the searchable set until the **re-embed pass** of §4.6.5 turns them into ONNX vectors. **The final target of the ticket is 2,591 searchable rows in one vector space** (467-R-1 … 467-R-5). *The two readings of this AC are recorded in Q-6 — the SA's proposal: AC-A.1 = "2,591 rows with full provenance", plus the explicit sub-criterion AC-A.1b = "2,591 searchable after the re-embed"*. **Clarification on `content_hash` (SM decision 2026-12-16 ~15:40, audit #2):** `content_hash` = sha256 of the entry's **current** text (recipe A) — it is the **re-index / dedupe key of the current text**, **NOT** evidence that the vector was produced from exactly that text (the ingest history used **≥ 2 recipes** — recipe A 58,7 %, recipe B `content` only 14,0 %, neither 23,3 % — and **41,3 %** of the rows have drifted from their current text; §4.6.1b). The **runtime** verdict is the **space** verdict (§4.6.2) alone | **Designed** |
| **AC-A.1b** | *(the SA's proposed sub-criterion of AC-A.1 — pending the SM's decision, Q-6)* The corpus ends in **one vector space**: 0 stale, 2,591 searchable, 1 distinct model, 0 hash vectors in `embedding` | §4.6.5, §7.2a, §12.5 steps 6 / 14 | 467-R-1 … 467-R-5 + V-1b / V-1c / V-1d / V-9; the re-embed report (581 inferences, the duration recorded) | **Designed** |
| **AC-A.1c** | *(the SA's proposed sub-criterion of AC-A.1 — SM-chartered 2026-12-16 ~15:40, audit #2)* The **text-drift rate of the migrated rows is measured and reported**: `legacy_text_drift_rate` = the share of the migrated rows with `cosine(stored_vector, fresh_recipe_A_embedding) < 0.95`, measured over the **whole 2,010** population (not a sample) and exposed in `GET /api/v1/kb/vector/stats`. **Proposed threshold: ≤ 50 %** (the currently measured value ≈ **41 %** — the 150-row id-stratified sample measured **41,3 %**; §4.6.1b). **REPORTING-ONLY — this criterion NEVER blocks** AC-A.1 / AC-A.4 / AC-A.5: the drift is a consequence of a 4-month ingest history, **not** a migration defect, and the ANN needs a homogeneous **space**, not a homogeneous **text** (§9.3 S-7) | §4.6.1b, §4.6.3, §4.6.4, §6.1, §10.2, §9.3 S-7 | the verification report's `legacyTextDrift` block (`population = 2,010`, `recipe = summary_content_4000`, `threshold = 0.95`, `drifted`, `driftedRate`) + the `stats` payload §6.1 | **Designed** |
| AC-A.2 | Drain the 244 `VECTOR_EMBEDDING` backlog tasks | §11 | `VECTOR_EMBEDDING` PENDING = 0, or every remaining row dead-lettered with a reason (§11.4). **Scope note (important):** the 244 PENDING tasks are **not** the same as the 581 stale rows — the 581 entries already have a **COMPLETED** `VECTOR_EMBEDDING` task (2,591 completed = the number of legacy vectors), so **the drain of the 244 does NOT cover the 581**. The 581 are brought back by the **separate re-embed pass** of §4.6.5 (`npm run kb:vector:migrate:apply` with `KB_VECTOR_REQUEUE_STALE=1` + a second `npm run kb:vector:drain:apply`), which is a **distinct acceptance item** (AC-A.1b) and must not be reported as covered by AC-A.2 | **Designed** |
| AC-A.3 | Use pgvector with an HNSW ANN index and actually read through it | §4.1, §4.3, §4.7, §4.9 Q-1, §7.3, §9.3 | `EXPLAIN (ANALYZE, BUFFERS)` on the 12,000-row corpus shows an index scan on `idx_kv_embedding_hnsw`; `/api/v1/kb/vector/health` reports `annAvailable: true` | **Designed** |
| AC-A.4 | Measure p95 on a corpus of >= 10,000 chunks | §9.3, §12.5 | the benchmark artefact on the **UAT database `sa4e_db_uat`** (the same server as prod) (§9.3 B-0 … B-5). **Precondition:** the corpus must be **homogeneous in one vector space** — the gates G-1 … G-3 (§9.3) must pass first, and the synthetic seed uses the **real ONNX backend** (never random noise, never the hash backend) | **Designed** |
| AC-A.5 | Keep the quality of the ANN results close to the exact scan (recall) | §9.3 | recall@10 >= 0.95 over 200 held-out queries against the exact-scan ground truth, measured on the **UAT database `sa4e_db_uat`** (§9.3). **The measured corpus must contain only ONNX vectors**: 2,010 migrated + 581 re-embedded (or the 12,000 synthetic ONNX rows) — **a hash-space vector must never enter the corpus or the query set**, otherwise the distance is meaningless and the metric is a coin toss (§9.3 S-6, G-1 … G-3) | **Designed** |
| AC-A.6 | If the ANN path is unavailable, degrade gracefully **and warn** — never fail silently | §5.5, §7.3 R-6, §7.5, §9.2 | the fallback sets `degraded: true`, logs a warn with `fallback: 'exact_scan'` and is reported by `/health` | **Designed** |
| AC-A.7 | A dimension or model mismatch must be skipped and logged, not break the query | §4.6.2, §4.6.3, §4.6.4, §4.6.5, §4.9 Q-1, §5.5, §13.5 I-5 / I-6 | the ANN query filters on `model = ? AND dimensions = 384 AND needs_reindex = false`; the application re-validates each row and counts the skips. **The 581 hash rows are exactly this case — a deliberate, measured skip**: they are logged with the reason `hash_backend_signature_not_comparable`, they carry `needs_reindex = true`, they are **never** written into the ONNX column (V-1d = 0), and they are brought back by the **re-embed mechanism** of §4.6.5 (not by ignoring them) | **Designed** |
| AC-A.8 | The migration must be idempotent — running it twice changes nothing | §4.8.2, §4.3, §13.5 I-1, §13.4 E-6 | the UPSERT targets a unique index; the second run reports `migrated: 0` and an unchanged checksum | **Designed** |
| AC-A.9 | SQLite keeps the same logical behaviour (no pgvector dependency) | §4.2, §4.4, §9.2, §13.4 E-3 | the same columns and the same semantics; the SQLite read path is a brute-force cosine; the E2E suite runs on SQLite and asserts `mode: 'exact_scan_fallback'`. **A valid parity requires the same PG version + the same extension version** — the PG branch runs on the UAT database `sa4e_db_uat` ⇒ PG 16.13 + pgvector 0.8.2, i.e. **identical to prod**; the SQLite branch must return the **same top-k** for the same query vector, which the integration suite asserts by computing both rankings from the same fixtures (§13.5) | **Designed** |
| AC-A.10 | Unit + integration tests executed against a real engine (no mocked DB) | §13.2, §13.5, §13.6 | the integration suite runs against the **UAT database `sa4e_db_uat`** (primary) or a Testcontainers PostgreSQL with pgvector (`backend/tests/integration/pg-memory.test.ts` pattern, **pgvector image**) | **Designed** |

> **Evidence status for AC-A.1 / AC-A.1b / AC-A.1c / AC-A.2 / AC-A.3 / AC-A.4 / AC-A.5 / AC-A.9 / AC-A.10.** The design is complete, and the **infrastructure premise is now satisfied** (D-8): the UAT database `sa4e_db_uat` lives **inside the prod Postgres instance** ⇒ PG 16.13 + pgvector 0.8.2 ⇒ the measurement runs on the **exact** engine prod uses.
> - **AC-A.1** is proven by the migration report + V-1 (**2,591** rows with full provenance, **2,010** migrated, **581** skipped with a concrete reason). **AC-A.1b** (the proposal of Q-6, **chartered by the SM on 2026-12-16 ~15:40**) additionally requires the **re-embed pass** of §4.6.5 ⇒ **2,591** searchable in one space (467-R-1 … 467-R-5).
> - **AC-A.1c** (the text-drift criterion, **chartered by the SM on 2026-12-16 ~15:40**) is proven by **V-10** (the exact `legacy_text_drift_rate` over the whole **2,010**) + its exposure in `stats` (§6.1). It is **reporting-only** — it never blocks AC-A.1 / AC-A.4 / AC-A.5.
> - **AC-A.2** covers the **244 PENDING** tasks **only**; the **581** stale rows are a **separate** scope (AC-A.1b) because their `VECTOR_EMBEDDING` tasks are already **COMPLETED** (§4.6.5, §15 AC-A.2).
> - **AC-A.3 / AC-A.5** are proven in the **integration** layer against the UAT database (a Testcontainers pgvector image is the hermetic fallback) (§13.5).
> - **AC-A.4** (the 12,000-row benchmark) runs on the UAT database; the corpus is **seeded synthetically there** (never on prod), it uses the **real ONNX backend**, and the artefact records the **limitations** of a synthetic corpus (S-3 … S-7) (§9.3).
> - **AC-A.9** (the SQLite parity) is provable **today** — the E2E suite runs on SQLite and asserts `mode: 'exact_scan_fallback'`; the parity is **logical** (the same columns and semantics), because SQLite has no vector type (§4.2, §4.4), plus the **same top-k** assertion against the PG branch (§13.5).
> - **AC-A.10** is satisfiable today for the unit/E2E layers; the PG integration layer runs against the UAT database or a Testcontainers pgvector image.
>
> The **remaining** gate is the **ordering**: the UAT steps (§12.5 steps 3-9) and the **QA sign-off** (step 9) must complete **before** any prod step (steps 12-16). No criterion may be reported as evidenced on an engine that does not match prod (**pgvector 0.8.x / PG 16.x**), and **no criterion may be reported from a corpus that mixes the ONNX and the hash space** (§9.3 G-1 … G-3). The **text drift** of the migrated rows is **not** such a blocker (AC-A.1c, §9.3 S-7).

### 15.1 Requirement → design mapping (for the SM's traceability check)

| # | Requirement | Where |
|---|-------------|-------|
| R-8 (Jira decision 2026-12-16): pgvector is available; HNSW preferred, ivfflat as the fallback | §4.3 (HNSW DDL + the ivfflat fallback), §4.7 | 
| Scope: the vector row carries the model, the dimensions, a content hash, the backend kind, `needs_reindex`, the source and the provenance | §4.2, §4.3, §4.4 | 
| Scope: the `content_hash` is the **re-index / dedupe key of the current text** (recipe A) — **not** proof that the vector was produced from that text (audit #2: ≥ 2 historical recipes, 41,3 % drift) | §4.6.1b, §4.6.3, §15 AC-A.1 | 
| Scope: the 2,591 legacy vectors are migrated **with a measured provenance verdict** — the 2,010 ONNX rows are migrated as they are; the **581 hash rows are skipped, quarantined and re-embedded with the real ONNX backend** so the corpus ends with 2,591 rows in one space | §4.6 (the measured split), §4.6.1a (the text-independent confirmation), §4.6.4, §4.6.5 (the re-embed pass), §7.2a | 
| Scope: the **text drift** of the migrated rows is **measured and reported** (`legacy_text_drift_rate`, AC-A.1c) — it is **not** a gate and the 2,010 are **not** re-embedded in this ticket | §4.6.1b, §4.6.4, §6.1, §10.2, §9.3 S-7, §16 U-17 / U-18 |
| Scope: the drain of the 244 `VECTOR_EMBEDDING` tasks | §11 | 
| Scope: the **separate** re-embed of the 581 stale rows (their tasks are already COMPLETED ⇒ outside the 244) | §4.6.5, §12.5 steps 6 / 14, §15 AC-A.1b |
| Out of scope: ANN for the `code_embedding` code path (1,462,086 rows) | §1.2, §5.6.3 (`snapshot-retrieval.ts` is **not** modified) | 
| Out of scope: the RRF wiring of the vector path into `mem_search` | §1.2 — that is **SA4E-461** | 

---

## 16. Items That Could Not Be Verified

The following are **chưa xác minh** (not verified) as of 2026-12-16. They must be confirmed by DEV/QA during implementation; none of them is a fabricated assumption.

| # | Item | Why it could not be verified | How to close it |
|---|------|-------------------------------|-----------------|
| U-1 | The exact wording of AC-A.1 … AC-A.10 | the Jira AC list was retrieved earlier in the session but the verbatim text is not retained in this document; the mappings in §15 use paraphrases | the DEV/QA agent re-reads the Jira issue and checks the §15 mapping cell by cell |
| U-2 | The p95 numbers and the recall@10 on a >= 10,000-chunk corpus | the benchmark corpus does not exist yet and must not be created on prod | run §9.3 on the **UAT database `sa4e_db_uat`** (seeded synthetically there) and store the artefact |
| U-3 | Whether the HNSW index is actually chosen by the planner at 10 k rows | prod holds 2,591 vectors and 0 rows in `knowledge_vectors`, so no ANN plan can be observed there | §9.3 B-5 + I-3 |
| U-4 | The exact re-embed cosine for the **whole** ONNX group (2,010 rows) — **partially closed by audit #2** | the 12-row probe has been superseded by the **150-row id-stratified** measurement of audit #2 (recipe A: mean 0,8561, p50 0,9912, **58,7 % ≥ 0,95**, **41,3 % drifted** — §4.6.1b); the **exact** whole-population number is still open (U-17) | the `--reembed-sample` pass (N=50 stratified, ONNX group only) + the report, and the exact `legacy_text_drift_rate` over the whole 2,010 (V-10, ≈ 80 s) |
| U-5 | Whether the production `DATABASE_URL` uses TLS | the connection string is a Docker secret and was not inspected (SA has no write/read mandate on secrets) | the DevOps agent confirms it before the prod migration (§12.2) |
| U-6 | Whether the ONNX model can be loaded **in the prod container** (the cache path, the memory limit 1 GB) | the SA did not start the prod container. **Mitigated by audit #2**: the ONNX backend **loads successfully from the local cache with no network** (cold load **1,569 ms / 1,824 ms**) ⇒ **F-1 is removed as a live risk** (§4.6.5); what remains unverified is only the **prod container's** cache path / memory headroom | the deploy smoke test (§12.5 step 11) + the re-embed pass (§12.5 step 14); the cache is warmed **before** the re-embed (a cold cache ⇒ a one-off ~90 MB download, not a blocker) |
| U-7 | The exact wall-clock duration of the migration and the HNSW build on prod | not executed (no writes allowed) | the dry-run report (§12.5 step 3) gives the read-side estimate |
| U-8 | Whether `kb:embeddings` (101 rows with a bytea `vector`) or `embeddings` (0 rows) need the same treatment | they are **not** KB vectors and were excluded from scope | explicitly out of scope; a future ticket if the MCP tool embeddings become searchable |
| U-9 | The number of `knowledge_entries` rows that have a vector but **no** corresponding task | the drain covers only the 244 tasks; the migration covers the 2,591 legacy rows independently | §4.9 Q-3 (`provenance/staleness sweep`) after the migration |
| U-10 | Whether another agent is concurrently editing `backend/package.json` | the working tree contains unrelated modifications (§5.6.4 H-1) | the SM resolves the `package.json` hotspot before the merge |
| U-11 | The **final UAT endpoint** (host/port/credentials) and the exact `db:uat:*` script names | the DevOps `db:uat:*` scripts are being finalised; the SA must not hardcode the connection | the scripts read the endpoint from `backend/.code-intel/database.json` via `DATABASE_URL` / `PGHOST` + `PGPORT` (never hardcoded); the pre-flight records the measured engine in the artefact (§4.8.2.1) |
| U-12 | Whether the repo compose will be aligned with the real prod topology (`pgvector/pgvector:pg16`, manually started, no compose labels) | that alignment awaits the SM/user's approval and is **outside** 467's scope | the SM decides; 467's design is immune to the outcome because the version gate is runtime-verified and the UAT already runs on the prod server |
| U-13 | The exact wording of the DevOps `db:uat:*` CLI contract (the aliases, the env names, the exit codes) | **CLOSED — MEASURED from the shipped code + the 8/8-PASS safety audit (SM charter C-5, 2026-12-16 ~17:00).** The real contract: aliases `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (there is **no** `db:uat:down:yes`) · `db:uat:env`; env `DB_UAT_APPLY=1` · `DB_UAT_DOWN=1` · `DB_UAT_TARGET=<db>` · `DB_UAT_SOURCE=<path>` (**no** `DB_UAT_MODE`, **no** `DB_UAT_ALLOW_DROP`, **no** `DB_UAT_TARGET_DB`); the target allow-list is `sa4e_db_uat` + `sa4e_db_uat_scratch` + their staging / retired names ⇒ **prod `sa4e_db` is refused** by `assertManagedName`, and `assertNotLiveDatabase` refuses the live database of `database.json`; `npm_config_apply` / `npm_config_dry_run` / `npm_config_yes` **never** grant authorisation. Evidence: `backend/package.json:32-39`, `backend/scripts/db/uat-db-lib.mjs:62-67, 78-89, 96-117, 132-159`, `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` (**8/8 PASS**). 467 only **references** these scripts (§4.8.3) and implements its own against the fail-safe contract of §4.8.2.1 — it never depends on a flag being passed through `npm run` |
| U-14 | The **synthetic corpus fidelity** on the UAT: the ANN/exact comparison is valid on any corpus, but a production-quality ranking claim is not (§9.3 S-3) | a synthetic corpus cannot reproduce the real semantic distribution | the benchmark artefact states the limitation explicitly; the **real** corpus (2,591 ONNX rows after the re-embed) is measured separately as a secondary evidence (S-4) |
| **U-15** | ~~**The real cost of the re-embed pass**~~ — **RESOLVED: MEASURED (SM, 2026-12-16 ~15:40, audit #2 §6)** | the SA's "30 – 90 s" was an **order-of-magnitude estimate**; it is now a **measurement**: warm **35,6 ms / embed** (sample 150) · **42,2 ms** (sample 26) · **57,9 ms** (sample 30, longer texts) · cold load **1,569 ms / 1,824 ms** · **581 rows ≈ 21 – 34 s** (sequential, CPU). The ONNX backend **loads from the local cache with no network** ⇒ **F-1 is removed as a live risk** (§4.6.5). The measured values are now in the cost table of §4.6.5 | **CLOSED — measured.** The DEV still records the real `durationMs` / task count in the re-embed drain report (the same field 468 uses) so the artefact matches the run, and records the model-cache state in the runbook |
| **U-16** | Whether the **text** behind the 581 hash rows is still present and complete enough to re-embed | the audit proved the *space*, not the *text quality*; a row whose content is empty would fail to re-embed | the re-embed pass itself: every failure is logged per `entry_id` with the reason, dead-lettered if terminal (§4.6.5 F-2), and the residual count is reported in `stale_vectors` |
| **U-17** | **The exact value of `legacy_text_drift_rate` over the WHOLE 2,010 migrated rows** (the current expectation is **≈ 41 %**, extrapolated from the 150-row id-stratified sample that measured **41,3 %** — §4.6.1b) | the sample is representative but the **exact** number has not been computed over the full population yet | the verification step computes it over all 2,010 (≈ 2,010 × 40 ms ≈ **80 s** — cheap) and stores the exact figure in the report artefact + the `stats` payload (§6.1, AC-A.1c). **Reporting-only — it never blocks** |
| **U-18** | **Whether the 2,010 drifted rows should be re-embedded** (a corpus-wide re-index) | **OUT OF SCOPE for 467 by SM decision (2026-12-16 ~15:40)**: re-embedding them is a **change of the corpus's semantics**, not a migration — the vectors are in the **correct space**, therefore they are **safe for the ANN**; only their **per-row semantic freshness** is affected | **a separate re-index ticket is proposed** (the cost is trivial — 2,010 × 40 ms ≈ **80 s** — but the decision belongs to the SM/BA, not to this ticket). 467 only **measures and reports** the drift (AC-A.1c) |

---

## Appendix A — Measured Baseline Snapshot (read-only, 2026-12-16)

The canonical query used for every number in §3:

```sql
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -t -A -F "|" -c "<SELECT>"
```

No DML, no DDL and no `ANALYZE` was issued against prod during this session. The backup taken by the SM is `backend/backups/sa4e_db_2026-12-16-10-40-49.dump`.

**Second snapshot (the SM's later re-measure, 2026-12-16).** `knowledge_entries` = **34,631**, `WORKER_FINDING` = **28,590** (snapshot A was 34,628 / 28,589). `knowledge_entries.vector` = **2,591** (unchanged). `code_embedding` = **1,462,086** rows, bytea (out of scope).

**Third measurement — the full-population vector-provenance audit (2026-12-16 ~13:40).** The SM measured **all 2,591** legacy vectors on the **UAT database `sa4e_db_uat`** (read-only). The audit is reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md`; §4.6.1 carries the full table. Headline facts:

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The population | **2,591 / 2,591** rows decoded (384 float32 each, 1,536 B) | a full scan of the bytea column, no sampling |
| The split | **2,010 ONNX (77.6 %) + 581 `sin-hash-fallback` (22.4 %)** | the sign test (a negative component present ⇒ ONNX) + the L2 norm + the mean component + the within-group pairwise cosine |
| The hash group's signature | **0 / 581** rows with a negative component; L2 **exactly 1.0000000**; mean component **0.04412** (theory **0.0442**); max component **0.09586** | the same full scan |
| The hash group's semantics | mean pairwise cosine **0.7498 ≈ E[cos]=0.75** (the ONNX group's is **0.5129**) ⇒ a pseudo space with no shared semantics | the within-group pairwise cosine over the group |
| The corpus-mean norm | **0.5566** (the random-vector threshold is 1/√N = 0.0196) ⇒ the corpus has a shared semantic direction | the corpus-mean vector |
| The reproducibility probe | the recomputed hash vectors are **not** bit-identical (max abs diff ≈ 0.08) but their cosine vs the stored ones is **0.72 – 0.77** ⇒ same *kind* of object, different bytes | 5 rows, three recipes |

> **Correction of the earlier conclusion.** The first version of this TDD extrapolated a **400-row sample** (which fell entirely inside the ONNX group) and claimed *"2.591 / 2.591 migratable, 0 skipped"*. **That claim is withdrawn** — the full-population measurement supersedes it (§4.6.1, D-1).

**Fourth measurement — audit #2: the space separation re-confirmed **without text** + the text drift (2026-12-16 ~15:40).** The SM's second audit is reproduced in `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md`; §4.6.1a and §4.6.1b carry the full tables. Headline facts:

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The split, re-confirmed | **2,010 / 581** — unchanged | the **text-independent** test: `cosine(row, mean_onnx)` over all 2,591 rows ⇒ `min(ONNX) = 0,1395 > max(hash) = 0,0918` ⇒ **gap 0,0477**, no overlap |
| The 5 borderline ONNX rows | `601109` · `102366` (`"test"`/`"test"`, 8 chars) · `588564` · `588565` · `594816` — genuine ONNX vectors with very short / atypical text ⇒ **must NOT be skipped** | `cosine < 0.20` to the ONNX mean direction; all mixed-sign, L2 = 1 |
| The text drift | **41,3 %** of the ONNX rows no longer describe their current text (recipe A cosine < 0,95); **58,7 %** still match | a **150-row id-stratified** sample (deterministic `floor(i × 2010 / 150)`) — the 400-row sample bias is gone |
| The historical recipes | recipe A **58,7 %** · recipe B (`content` only) **14,0 %** · tie **4,0 %** · neither **23,3 %** | the same 150-row sample, with a per-row recipe arbitration |
| Recipe D = recipe B | truncating at **4,000 chars has no effect** (the tokenizer truncates at 512 tokens) | the same 150-row sample |
| The ONNX backend | **loads from the local cache, no network needed**; cold load **1,569 ms / 1,824 ms**; warm **35,6 / 42,2 / 57,9 ms** per embed; `model_quantized.onnx` = 118.308.126 B, `tokenizer.json` = 17.082.913 B | the **compiled production** backend `backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js`, `dtype=q8`, `device=cpu` |
| The 581-row re-embed | **≈ 21 – 34 s** (sequential, CPU) | 581 × (35,6 – 57,9 ms) |

> **What audit #2 changes and what it does not.** It **does not** change the 2,010 / 581 split and **does not** change the verdict function (§4.6.2). It **does** change the **meaning of `content_hash`** (§4.6.3 — the re-index / dedupe key of the **current** text, not a provenance proof) and it **adds** the reported metric `legacy_text_drift_rate` (§6.1 / §10.2 / AC-A.1c, **reporting-only**).

**Infrastructure facts (read-only, re-verified 2026-12-16).**

| Fact | Value | How it was obtained |
|------|-------|---------------------|
| The prod server | `PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1)` | `SELECT version()` |
| The prod pgvector | `vector` **0.8.2** | `SELECT extversion FROM pg_extension WHERE extname='vector'` |
| The prod container | `sa4e-postgres`, image `pgvector/pgvector:pg16`, **0 compose labels** (started manually) | `docker inspect sa4e-postgres --format '{{.Config.Image}} {{json .Config.Labels}}'` |
| The repo compose DB service | `postgres:15-alpine`, `container_name: postgres-sa4e` | `backend/docker-compose.yml:65-66` |
| The test-stack DB service | inherits `postgres:15-alpine` (**no image override**) ⇒ **no pgvector** | `backend/docker-compose.test.yml:19-28` |
| The test-stack driver | passes **no env** to `docker compose` ⇒ the `${VAR:?…}` vars abort the interpolation | `backend/scripts/db/test-compose.mjs:30-35` + `backend/docker-compose.yml:4-5,45-46,68-70,105-107` |

**The UAT decision (USER, 2026-12-16 ~11:10) — the environment that replaces the test stack.**

| Aspect | Value | Note |
|--------|-------|------|
| The UAT database | **`sa4e_db_uat`** (owner `sa4e_user`) **inside the prod Postgres instance** | a dedicated database ⇒ the UAT writes never touch prod's tables |
| The engine | PostgreSQL **16.13** · `vector` **0.8.2** · `max_connections = 100` | **identical to prod** ⇒ the parity premise holds by construction |
| The seed | a full `pg_restore` of the prod dump (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`, 3.08 GB) | the UAT holds the **real** corpus (34.6k entries · 2,591 legacy vectors · 15,372 FAILED + 9,378 PENDING · 1.46M `code_embedding`); the dump is validated (`pg_restore --list` → 672 TOC entries) |
| The scripts | `npm run db:uat:info` (PG + vector version, fail-safe) · `db:uat:backup` · `db:uat:reset` (**PLAN** by default) · `db:uat:reset:plan` · `db:uat:reset:apply` (**APPLY**) · `db:uat:down` (**REFUSE**) · **`db:uat:down:apply`** (**the teardown — there is no `db:uat:down:yes`**) · `db:uat:env` — **DevOps owns them**; they read the credentials from `backend/.code-intel/database.json` (`engines[activeEngine]` → `username` / `password` / `database` / `host` / `port`) and **hardcode nothing** but the database **name**. The DevOps env prefix is **`DB_UAT_*`** — `DB_UAT_APPLY` · `DB_UAT_DOWN` · `DB_UAT_TARGET` · `DB_UAT_SOURCE` — separate from the `KB_*` namespace of §4.8 | 467 references them; it does not modify them (`backend/package.json:32-39`) |
| Pointing the backend at the UAT | through the **environment** (`DATABASE_URL` / `DATABASE_ADAPTER`) | `backend/.code-intel/database.json` is **not** modified (it is live for the extension) |
| The safety boundary | every command targets `sa4e_db_uat`; **no** script may `DROP DATABASE sa4e_db` — and the DevOps layer **enforces** it: `db:uat:*` refuses every target outside `sa4e_db_uat` / `sa4e_db_uat_scratch` / `*_restore` / `*_old` (`assertManagedName`) and the live database of `database.json` (`assertNotLiveDatabase`), audited **8/8 PASS** in `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` | the prod dump exists and is validated; **and** the `kb:vector:*` layer keeps its **own** prod guard (`KB_VECTOR_ALLOW_PROD=1` + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1`) — **two independent layers** |

## Appendix B — Glossary

| Term | Meaning in this document |
|------|--------------------------|
| `bytea` | the PostgreSQL binary string type; the legacy storage of a float32 vector |
| `pgvector` | the PostgreSQL extension that adds the `vector` type and the ANN index operators (`0.8.2` measured) |
| `HNSW` | Hierarchical Navigable Small World — a graph index for approximate nearest-neighbour search |
| `ivfflat` | the inverted-file ANN index; the fallback when HNSW is unavailable |
| `ONNX` | the inference format used by the local embedding backend (`@huggingface/transformers`) |
| `sin-hash-fallback` | the **pseudo** embedding space produced by the hash backend (`HashEmbeddingBackend.ts:15-34`) — the components are `x - Math.floor(x)` ∈ [0,1), L2-normalised. Its vectors are **not comparable** with the ONNX space (the signature: **no negative component**, L2 exactly 1, mean component ≈ 0.0442) |
| **hash space** | the vector space of `sin-hash-fallback`; a vector from it is a *foreign object* for an ONNX query — it must never enter the `embedding` column nor the ANN index (§4.6.3) |
| **re-embed** | the pass that re-runs the **real ONNX backend** over a stale/quarantined entry and rewrites its `embedding` + provenance so the corpus ends in one space (§4.6.5) |
| **text drift** | the situation where a stored vector no longer describes its entry's **current** text (the source was edited after the ingest). Measured by `cosine(stored, fresh_recipe_A) < 0.95` — **≈ 41 %** of the migrated rows (§4.6.1b). It affects the **per-row semantic freshness**, **not** the correctness of the ANN (§9.3 S-7) |
| **`legacy_text_drift_rate`** | the share of the migrated rows with a text drift — a **reported** metric, **never a gate** (§6.1, §10.2, AC-A.1c) |
| **recipe A** | the current production embedding recipe — `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`); the tokenizer then truncates at 512 tokens, so the 4,000-char cut has no observable effect |
| `needs_reindex` | the flag that marks a row as **not comparable** with the active backend — such rows are excluded from every query until they are re-embedded |
| `provenance` | the recorded origin of a vector: model, backend kind, source text hash and how it was obtained |
| `dead-letter` | a terminal task failure that is retained for inspection but is excluded from the retry path |
| `recall@10` | the fraction of the exact-scan top-10 that is present in the ANN top-10 |
| `ef_search` | the pgvector HNSW search breadth parameter (a per-transaction `SET LOCAL`) |

---

**End of SA4E-467 TDD (v1.0, delta).**
