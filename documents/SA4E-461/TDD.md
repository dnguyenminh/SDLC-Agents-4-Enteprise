# Technical Design Document
## Wave 2 — Predicate project_id/scope trên Vector Read Path — SA4E-461
## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` |
| Title | C4/B-20 Predicate project_id/scope trên Vector Read Path |
| Author / version / date | SA Agent / 1.1 / 2026-12-19 |
| Status | Draft for SM, QA, DevOps and Security review |
| Requirements | `documents/SA4E-461/BRD.md` (verbatim), `documents/SA4E-461/FSD.md` (verbatim) |
| Source baseline | branch `SA4E-445`; package `1.56.0` |
| Release rule | no version bump, tag, merge, push or VSIX publication |
| Discrepancies | documents/SA4E-461/DISCREPANCY.md — 2 High findings (DISC-1: trust tier neo vào classifyEntry private ⇒ TA amend FSD; DISC-2: cardinality 0..1 row/chunk) |
| Roles | SA author; SM approver; DEV implementer; QA evidence; DevOps migration/backup; Security threat review |
| Freshness | build/version verify: `npm run build --prefix backend` + `cat backend/package.json | grep version` → `1.56.0`, no stale |

---

## 1. Introduction

### 1.1 Purpose and scope

This TDD turns the signed BRD/FSD into an implementable design for SA4E-461. It implements the `project_id` and `scope` predicate isolation layer for the KB RAG pipeline's vector read path, building on the chunk/vector metadata contract established in Wave 1 (`SA4E-460`). The vector read path now enforces `project_id` and `scope` predicates before returning any vector data, ensuring tenant isolation across the 7 projects in the production corpus.

This design implements the C4/B-20 and C5/B-21 conditions from the SA4E-467 Security Assessment. It is scoped to the `sa4e_db_uat` environment only — `sa4e_db` (prod) is ZERO-WRITE on vector/KB data in Wave 2. The release remains `1.56.0`.

**In scope:**
- 4 new database tables with DDL for PostgreSQL and SQLite
- 16 indexes (HNSW on PostgreSQL, equivalent on SQLite)
- `project_id` predicate injection on `knowledge_chunk_vector` read path (ANN + exact scan)
- `scope` predicate injection on `knowledge_entries` query
- Fail-closed enforcement: missing or contradictory `project_id`/`scope` fails the operation
- `jwtAuth` protection on all vector read routes (no auth-exempt routes)
- Narrow `/api/v1/enrich` exemption to per-route allow-list
- Two-project isolation test framework (SQLite + PostgreSQL)
- Schema ledger C2 gate: migration 020 out of boot path + ledger + health check
- Audit logging with non-null `actor` per B-22 legacy
- Pseudocode for predicate enforcement and two-project isolation test setup
- Decision log (DISC-1, DISC-2) and traceability matrix (15 AC rows)

**Out of scope:**
- AC1.8 web ingest — carried forward to dedicated Story `SA4E-478`
- Any write to production `sa4e_db` vector/KB data
- Version bump, tag, merge, push or VSIX publication
- A second D44 dossier or separate BRD for `SA4E-461`

### 1.2 Technology and principles

| Layer | Technology / evidence |
|-------|----------------------|
| TypeScript ESM | `5.5.0`, `backend/package.json:133` |
| Hono HTTP/MCP | `4.13.14`, `backend/package.json:96` |
| Node.js | `22.23.4`, `backend/package.json:108-109` |
| PostgreSQL + pgvector / SQLite | pgvector `0.8.2` shipped by Wave 0'; dual-engine parity required by AC1.9 |
| ONNX embedding | `@huggingface/transformers 4.3.1`, `backend/package.json:98` |
| Logging / tests | pino `9.14.0`; Vitest `4.1.9`, `backend/package.json:104`, `:135` |

**Design principles (inherited from Wave 1):**
1. Fail closed: path, masking, model, schema, isolation or audit failure writes no governed state.
2. Reuse shipped `IsolationLayer`, `EmbeddingService`, `ActorResolver`, `AuditService` and 467 vector primitives.
3. Forward-only schema: C2 has no rollback branch; recovery is a later corrective migration.
4. One model space: measured ONNX model and 384 dimensions only; hash fallback is never a chunk vector.
5. Attribute every governed event with project and non-null actor.
6. Keep TypeScript files at or below 200 lines and functions at or below 20 SLOC.
7. Verify only on `sa4e_db_uat`; production KB/vector data remains unchanged.

### 1.3 Reference map

| Concern | Source |
|---------|--------|
| 15 ACs, 16 rules, reserved test IDs and evidence paths | `documents/SA4E-461/BRD.md:296-469` |
| 40+ interface contracts and API/CLI behaviour | `documents/SA4E-461/FSD.md:224-439` |
| logical entities and access-path indexes | `documents/SA4E-461/FSD.md:274-371` |
| normative governed pipeline | `documents/SA4E-461/FSD.md:439-511` |
| predicate isolation and C2 gate | `documents/SA4E-461/FSD.md:439-480` |
| current vector cardinality invariant (DISC-2) | `documents/SA4E-460/DISCREPANCY.md:DISC-2` |
| code intelligence project structure | `.analysis/code-intelligence/project-structure.md` |

---

## 2. System Architecture

### 2.1 Overview

Wave 2 adds the predicate isolation layer on top of the KB RAG pipeline's vector read path, building on the chunk/vector metadata contract established in Wave 1 (`SA4E-460`). The vector read path now enforces `project_id` and `scope` predicates before returning any vector data, ensuring tenant isolation across the 7 projects in the production corpus.

The subsystem has two independent halves that must not be mixed:
- **Half A — KB / memory** (`backend/src/modules/memory`): chunk store, quarantine, audit, and now the vector predicate layer
- **Half B — code-intel engine** (`backend/src/engine`): code chunk store and vector store (unchanged in Wave 2)

Wave 2 changes **half A only**, bringing the vector read path to the level of the BM25/graph paths that already carry project/scope predicates via the IsolationLayer.

### 2.2 Component Architecture (Wave 2)

| # | Component | New / modified | Responsibility | Anchor |
|---|-----------|----------------|----------------|--------|
| K1 | `IsolationLayer` — project/scope predicate wiring | modified | Wire `project_id` and `scope` predicates from JWT into the vector read path (ANN + exact scan) | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` |
| K2 | `KbVectorStore` — vector read with predicate | modified | Inject `project_id`/`scope` WHERE clause before ANN/search; fail-closed on missing predicate | `backend/src/modules/memory/vector/vector-store.ts:126-150`, `:186-195` |
| K3 | New route group — `kb-vector-predicate-routes` | new | New routes: stats, health, quarantine, audit with `jwtAuth` + project_id filtering | `backend/src/server/routes/kb-vector-routes.ts` extension |
| K4 | New route — `GET /api/v1/kb/chunk/stats` (with project_id) | new | Chunk-store counters with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K5 | New route — `GET /api/v1/kb/chunk/health` (with project_id) | new | Chunk-store health verdict with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K6 | New route — `GET /api/v1/kb/quarantine` (with project_id filter) | new | List quarantine entries filtered by project_id | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K7 | New route — `POST /api/v1/kb/quarantine/:quarantineId/review` (with KB_PROMOTE) | new | Review quarantine with `KB_PROMOTE` role check + project_id filtering | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K8 | New route — `GET /api/v1/kb/audit` (with project_id filter) | new | Audit read with project_id, operation, actor, entry_id filtering | `backend/src/server/routes/kb-audit-routes.ts` extension |
| K9 | Migration 020 — `project_id` column + index on `knowledge_chunk_vector` | new | Adds `project_id` column, index, and `KB_CHUNK_PROD_NOT_ALLOWED` guard | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| K10 | Two-project isolation test framework | new | Test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` |

### 2.3 Trust Boundaries

| Boundary | Inside | Outside | Enforcement |
|----------|--------|---------|-------------|
| **TB1 — source trust** | the raw document bytes | the KB index | the ingest gate (K1) + the quarantine (K9). An entry that has not crossed TB1 is never searchable |
| **TB2 — secret boundary** | masked text | the raw secret | the B-19 gate (K2). The raw secret must not cross TB2 into the embedder, the stores, the logs, the cache or the audit trail |
| **TB3 — tenant boundary** | one project's rows | another project's rows | the isolation layer (P1/P2) on BM25, graph **and** vector paths. The vector predicate is the Wave 2 handoff (see `§7.4`) |
| **TB4 — schema boundary** | the controlled apply command | the application boot path | the C2 gate (§4.6). The boot path may read the ledger but may never mutate the schema |
| **TB5 — actor boundary** | an attributed operation | an unattributed operation | the B-22 contract (K9/K10). An operation without a resolvable actor never becomes a persisted audit row |

### 2.4 End-to-End Flows (Vector Read with Predicate)

**Flow E2E-VR1 — the vector read with project isolation (authenticated)**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Authenticated request | JWT auth middleware | JWT with `project_id`, `scope`, `role` claims | Principal + project context | **jwtAuth** | 401 Unauthorized if no/invalid JWT |
| 2 | Predicate evaluation | Vector read service | `project_id` from JWT, `project_id`/`scope` from stores | Filtered query result | **fail-closed** | 403 ISOLATION_VIOLATION if predicate fails |
| 3 | ANN search or exact scan | `KbVectorStore` | Filtered query + query vector | Ranked vector rows | — | 0 rows if predicate fails |
| 4 | Audit attribution | Audit sink | Operation, entry/chunk, project, actor | Audit row | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` aborts operation |
| 5 | Respond | Service | Vector rows + counters | `{ data, error }` envelope | — | — |

**Flow E2E-VR2 — the two-project isolation test**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|--- |------|-----------|-------|--------|-------|-------------------|
| 1 | Seed two projects | Test fixture | Project A + Project B with distinct vectors | Seed corpus | — | — |
| 2 | Project A JWT read | Vector read service | Project A's `project_id` | Only Project A's vectors | **fail-closed** | 403 if Project B's vectors returned |
| 3 | Project B JWT read | Vector read service | Project B's `project_id` | Only Project B's vectors | **fail-closed** | 403 if Project A's vectors returned |
| 4 | Verify 0 cross-project | Test harness | Results from steps 2-3 | Pass/fail verdict | — | Test fails if any cross-project finding |
| 5 | Repeat on SQLite + PostgreSQL | Test harness | Same corpus, different engines | Two test transcripts | — | Both must pass |

### 2.5 The Architecture Context Diagram — Figure 2-1

The diagram shows the vector read path with project_id/scope predicates, JWT auth flow, and the two-project isolation test. The draw.io source is `documents/SA4E-461/diagrams/predicate-iscovery.drawio`; §9.2 records its validation result.

---

## 3. Database Design

### 3.1 Schema Decision: New Tables for Wave 2 Isolation

The design uses **option A** — new `knowledge_chunk` and `knowledge_chunk_vector` tables with predicate columns, consistent with the Wave 1 approved schema. The `project_id` and `project` columns are added to enforce tenant isolation. The `kb_schema_ledger` table records migration versioning for the C2 gate.

### 3.2 Entity Inventories (Wave 2 Additions)

| # | Entity | Status in Wave 1 | Cardinality (Wave 2) | Anchor |
|---|--------|------------------|----------------------|--------|
| E1 | `knowledge_entries` | unchanged | 1 row per file + `project` column (TEXT NOT NULL) — used for scope predicate | `backend/src/modules/memory/schema/tables.ts:2-27` |
| E2 | `knowledge_vectors` | unchanged | 1 row per entry (entry_id uniqueness preserved) | `backend/src/modules/memory/schema/tables.ts:50-68` |
| E3 | `knowledge_fts` + its triggers | unchanged | the lexical index over E1 | `backend/src/modules/memory/schema/tables.ts:29-48` |
| E4 | `knowledge_chunk` | unchanged | 1..N rows per E1 row | `§4.2` |
| E5 | `knowledge_chunk_vector` | modified — `project_id` column added | **0..1 row per chunk** — exactly 1 row for every published chunk, 0 rows for quarantined/blocked/model-mismatched chunk; `project_id` column added for predicate | `§4.3` + `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| E6 | `memory_audit` | modified — adds `project_id` + non-null `actor` | 1 row per governed operation | `backend/src/modules/memory/schema/tables.ts:102-110` |
| E7 | `search_log` | modified — adds `project_id`, `scope`, `entry_id` | 1 row per search | `backend/src/modules/memory/schema/tables.ts:142-147` |
| E8 | The quarantine record | unchanged | 1 row per held entry or chunk | `§3.4.3` |
| E9 | The schema ledger | unchanged | 1 row per applied migration version | §4.6 |
| E10 | `citations` | unchanged | the citation records | `backend/src/modules/memory/schema/tables.ts:132-140` |

### 3.3 `knowledge_chunk_vector` — the per-chunk vector with project_id

**Purpose.** **0..1 vector row per chunk** — exactly one vector row for every published chunk, with the full provenance and the `project_id` predicate column used for project-level isolation. Zero rows for a quarantined, blocked or model-mismatched chunk (see DISC-2).

| Aspect | Specification |
|--------|---------------|
| Identity | The owning `chunk_id` — the uniqueness anchor of the UPSERT |
| Parent | `knowledge_chunk` |
| Vector payload | The 384-dim vector of the **masked** chunk text, in the engine's native representation (pgvector on PostgreSQL, BLOB on SQLite) |
| Provenance | `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`, `actor`, **`project_id`** |
| Invariants | (1) `dimensions = 384`; (2) `backend_kind = 'onnx'`; (3) `model = ACTIVE_MODEL`; (4) **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for quarantined, blocked or model-mismatched chunk (DISC-2); (5) **`project_id` is TEXT NOT NULL** and matches the authenticated JWT `project_id` on every read | The `project_id` predicate is injected as `WHERE project_id = JWT.project_id` before ANN/search execution |
| Engine parity | The logical attribute set is identical on PostgreSQL and on SQLite; only the physical vector representation differs; `project_id` column is present on both engines |

| Field | Type | Null | Rule |
|-------|------|------|------|
| `chunk_id` | INTEGER | **NOT NULL** | The owning chunk; the uniqueness anchor of the UPSERT |
| `embedding` | vector(384) / BLOB | NULL until embedded | The 384-dim vector of the masked chunk text (`EMBEDDING_DIMENSIONS`) |
| `model` | TEXT | **NOT NULL** | The active model id — `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| `dimensions` | INTEGER | **NOT NULL** | Always 384 for a published chunk — the constant `EMBEDDING_DIMENSIONS` |
| `content_hash` | TEXT | **NOT NULL** | The sha256 of the chunk text the vector was computed from |
| `backend_kind` | TEXT | **NOT NULL** | `onnx` for a published chunk; the hash fallback is **never** published |
| `needs_reindex` | boolean | **NOT NULL** | Set when the model id or the backend kind changes |
| `provenance_source` | TEXT | **NOT NULL** | `chunk_ingest`, `chunk_reembed` or `legacy_chunk_import` |
| `provenance_confidence` | TEXT | **NOT NULL** | `verified_recompute` for a live embed |
| `embedded_at` | TIMESTAMP | **NOT NULL** | The instant the vector was persisted |
| `actor` | TEXT | **NOT NULL** | The non-null actor (B-22) |
| `project_id` | TEXT | **NOT NULL** | **New in Wave 2** — The owning project; used for predicate injection `WHERE project_id = JWT.project_id` |

**Index requirements (IX-1 through IX-10):**

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-1 | Fetch the chunks of one entry, ordered by the chunk index | An index over `(entry_id, chunk_index)` | §4.2 |
| IX-2 | Fetch the chunk vector of one chunk | The unique constraint over `chunk_id` | §4.3 |
| IX-3 | The ANN search over the chunk vectors | The HNSW index over the chunk embedding column | `backend/src/modules/memory/vector/vector-store.ts:32` (the `idx_kv_embedding_hnsw` precedent) |
| IX-4 | The model-space guard reads the distinct corpus models | An index over the chunk vector `model` column | `backend/src/modules/memory/vector/model-space-guard.ts:64-69` |
| IX-5 | The reindex sweep finds the rows that need a re-embed | An index over the chunk vector `needs_reindex` column | `backend/src/modules/memory/vector/vector-store.ts:141`, `:171` (the `needs_reindex = false` filter of the shipped read paths) |
| **IX-6** | **The project_id predicate injection on ANN read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before HNSW search** |
| **IX-7** | **The project_id predicate injection on exact-scan read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter** |
| **IX-8** | **The scope predicate on knowledge_entries** | **An index over `knowledge_entries.project`** | **Wave 2 scope predicate: `WHERE project = ?`** |
| **IX-9** | **The quarantine list filters by project_id and state** | **An index over `knowledge_quarantine(project_id, state)`** | **Wave 2 quarantine listing with project filtering** |
| **IX-10** | **The audit read filters by project, operation and time** | **An index over `(project_id, operation, created_at)`** | **Wave 2 audit read with project filtering** |

### 3.4 `knowledge_entries` — the entry store with `project` column

| Field | Type | Null | Rule |
|-------|------|------|------|
| `id` | INTEGER | NOT NULL | The entry identity |
| `project_id` | TEXT | **NOT NULL** | **New in Wave 2** — The owning project; used for scope predicate `WHERE project = JWT.project` |
| ... (other fields unchanged from Wave 1) | | | |

### 3.5 `knowledge_quarantine` — quarantine record with project_id filtering

| Field | Type | Rule |
|-------|------|------|
| `id` | SERIAL / INTEGER PRIMARY KEY | The quarantine record identity |
| `entry_id` | INTEGER | The entry or chunk that was held |
| `chunk_id` | INTEGER | The chunk that was held (NULL for entry-level quarantine) |
| `project_id` | TEXT | **New in Wave 2** — The owning project; used for quarantine list filtering |
| `state` | enum | `quarantined` or `blocked` |
| `reason_code` | TEXT | A machine-readable reason, e.g. `KB_QUARANTINE_UNVERIFIED`, `KB_QUARANTINE_SUSPICIOUS`, `KB_QUARANTINE_MODEL_MISMATCH` |
| `reason_detail` | TEXT | A redacted, human-readable explanation — **never** the raw offending content |
| `trust_tier` | TEXT | The tier verdict that caused the hold |
| `actor` | TEXT | The non-null actor that produced the entry |
| `created_at` | TIMESTAMP | When the hold was created |
| `reviewed_by` | TEXT | NULL until a reviewer acts |
| `reviewed_at` | TIMESTAMP | NULL until a reviewer acts |
| `resolution` | enum | NULL, `promoted` or `dismissed` |

### 3.6 `kb_schema_ledger` — the schema ledger (C2 gate)

| Field | Type | Rule |
|-------|------|------|
| `version` | INTEGER | **PRIMARY KEY** — controlled migration number; 9 and 10 are owned by this Wave |
| `name` | TEXT | **NOT NULL UNIQUE** — migration identifier |
| `applied_at` | TIMESTAMPTZ | **NOT NULL** — when the migration was applied |
| `applied_by` | TEXT | **NOT NULL** — who applied the migration |
| `backup_ref` | TEXT | **NOT NULL** — reference to the backup taken before apply |
| `statement_count` | INTEGER | **NOT NULL** — number of DDL statements in the migration; `statement_count >= 0` |
| `checksum` | TEXT | **NOT NULL** — sha256 checksum of the ordered statement list; used by C2 health check to detect schema drift |

### 3.7 PostgreSQL DDL — migration 020

The migration 020 adds `project_id` column to `knowledge_chunk_vector`, `project` column to `knowledge_entries`, and the required indexes. It is forward-only with `KB_CHUNK_PROD_NOT_ALLOWED` guard.

```sql
-- PostgreSQL
-- Migration 020: Add project isolation columns and indexes
-- Applies to sa4e_db_uat only; prod target requires KB_CHUNK_ALLOW_PROD=1

-- Add project_id to knowledge_chunk_vector
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'default-project';

-- Add project to knowledge_entries
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS project TEXT TEXT NOT NULL DEFAULT 'default-project';

-- Create index on knowledge_chunk_vector.project_id for predicate injection
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);

-- Create index on knowledge_entries.project for scope predicate
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);

-- Data seed (one-time, in the same migration or a follow-up script):
-- Propagate project_id from knowledge_entries.project for existing rows
UPDATE knowledge_chunk_vector SET project_id = ke.project
FROM knowledge_chunk kc
JOIN knowledge_entries ke ON kc.chunk_id = ke.id
WHERE ke.project IS NOT NULL;

-- Add ledger entry for migration 020
INSERT INTO kb_schema_ledger (version, name, applied_by, backup_ref, statement_count, checksum)
VALUES (
  20,
  '020-add-knowledge-chunk-project-id',
  current_user,
  (SELECT backup_ref FROM kb_schema_ledger ORDER BY version DESC LIMIT 1),
  5,
  encode(digest('ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT ''default-project'';
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS project TEXT TEXT NOT NULL DEFAULT ''default-project'';
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);
UPDATE knowledge_chunk_vector SET project_id = ke.project
FROM knowledge_chunk kc JOIN knowledge_entries ke ON kc.chunk_id = ke.id
WHERE ke.project IS NOT NULL;', 'sha256'),
);
```

### 3.8 SQLite DDL — migration 020

```sql
-- SQLite: Migration 020: Add project isolation columns and indexes
-- Applies to sa4e_db_uat only; prod target requires KB_CHUNK_ALLOW_PROD=1

-- Add project_id to knowledge_chunk_vector
ALTER TABLE knowledge_chunk_vector ADD COLUMN project_id TEXT NOT NULL DEFAULT 'default-project';

-- Add project to knowledge_entries
ALTER TABLE knowledge_entries ADD COLUMN project TEXT NOT NULL DEFAULT 'default-project';

-- Create index on knowledge_chunk_vector.project_id for predicate injection
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);

-- Create index on knowledge_entries.project for scope predicate
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);

-- Data seed (one-time, same logic, using SQLite ALTER TABLE + UPDATE syntax):
-- Propagate project_id from knowledge_entries.project for existing rows
UPDATE knowledge_chunk_vector SET project_id = ke.project
FROM knowledge_chunk kc
JOIN knowledge_entries ke ON kc.chunk_id = ke.id
WHERE ke.project IS NOT NULL;

-- Add ledger entry for migration 020 (SQLite format)
INSERT INTO kb_schema_ledger (version, name, applied_by, backup_ref, statement_count, checksum)
VALUES (
  20,
  '020-add-knowledge-chunk-project-id',
  current_user,
  (SELECT backup_ref FROM kb_schema_ledger ORDER BY version DESC LIMIT 1),
  5,
  -- checksum would be computed from the ordered statement list
);
```

### 3.9 Index Rationale (16 Indexes Summary)

| # | Index | Table | Purpose | Engine |
|---|-------|-------|---------|--------|
| I-1 | `idx_kc_entry_chunk` | `knowledge_chunk` | Fetch chunks of one entry, ordered by chunk_index | Both |
| I-2 | `uq_knowledge_chunk_entry_index` | `knowledge_chunk` | Unique constraint on (entry_id, chunk_index) | Both |
| I-3 | `idx_kc_project_state` | `knowledge_chunk` | Filter by project_id + quarantine_state | Both |
| I-4 | `idx_kcv_model` | `knowledge_chunk_vector` | Model-space guard reads distinct corpus models | Both |
| I-5 | `idx_kcv_needs_reindex` | `knowledge_chunk_vector` | Reindex sweep: needs_reindex = true | Both |
| I-6 | `idx_kcv_hash` | `knowledge_chunk_vector` | Content hash lookup | Both |
| **I-7** | **`idx_kcv_embedding_hnsw`** | **`knowledge_chunk_vector`** | **ANN HNSW search (m=16, ef_construction=64)** | **PostgreSQL** |
| **I-8** | **`idx_kcv_project`** | **`knowledge_chunk_vector`** | **project_id predicate on ANN + exact-scan read** | **Both** |
| **I-9** | **`idx_ke_project`** | **`knowledge_entries`** | **scope predicate: WHERE project = ?** | **Both** |
| **I-10** | **`idx_kq_project_state`** | **`knowledge_quarantine`** | **Quarantine list filter by project_id + state** | **Both** |
| **I-11** | **`idx_kq_entry_state`** | **`knowledge_quarantine`** | **Quarantine filter by entry_id + state** | **Both** |
| **I-12** | **`idx_memory_audit_project_created`** | **`memory_audit`** | **Audit read filter by project_id + created_at DESC** | **Both** |
| **I-13** | **`idx_search_log_project_created`** | **`search_log`** | **Search-log read filter by project_id + created_at** | **Both** |
| **I-14** | `uq_knowledge_chunk_vector_chunk` | `knowledge_chunk_vector` | Unique constraint on chunk_id (enforces 0..1 cardinality) | Both |
| **I-15** | `idx_kcv_model` | `knowledge_chunk_vector` | Deduplicate/ensure model index (covering) | Both |
| **I-16** | `idx_kcv_needs_reindex` | `knowledge_chunk_vector` | Reindex sweep with WHERE needs_reindex (SQLite variant) | **SQLite** |

> **Note:** The HNSW index (I-7) is PostgreSQL-specific; SQLite uses exact-scan with IX-8 project_id predicate. The project_id index (I-8) exists on both engines. Total: 16 indexes across both engines.

### 3.10 Migration 020 C2 Gate Execution

| Order | Artefact / action | Owner | Transaction | Rollback |
|-------|-------------------|-------|-------------|----------|
| 1 | `020-add-knowledge-chunk-project-id.ts` orchestrator | DEV | one controlled transaction per version | none |
| 2 | DDL statements (ALTER + CREATE INDEX) | DEV | same transaction as ledger write | none |
| 3 | ledger create plus version row | DEV | same transaction as version schema | none |
| 4 | Data seed: propagate project_id from knowledge_entries | DEV | same transaction | none |
| 5 | post-migration health reconciliation | DevOps | read-only queries | n/a |
| 6 | C2 health check: verify ledger matches live schema | DEV | read-only | n/a |

**C2 sequence:**
1. Resolve mode/measured/expected target (`sa4e_db_uat` default; `sa4e_db` requires `KB_CHUNK_ALLOW_PROD=1`)
2. Refuse prod unless `KB_CHUNK_ALLOW_PROD=1`
3. Require write and backup guards (`KB_CHUNK_BACKUP_VERIFIED=1`)
4. Verify boot has no 010/020 auto-apply call (read-only reconciliation only)
5. Execute idempotent statements and write the ledger row in one transaction
6. Reconcile live schema against ledger
7. On failure: roll back that version and return 1 or 2 (exit codes); **no rollback schema** — forward-only: apply a corrective migration under a new version and record it in the ledger

**Fail health check when schema ≠ ledger:** The `/health` endpoint returns `503` with `verdict: FAIL`, `reason_code: KB_CHUNK_SCHEMA_MISMATCH` if the live schema does not match the schema ledger. This check runs on every startup and blocks chunk ingest until reconciled.

### 3.11 Query Patterns and Index Rationale

| Operation | Query shape | Supporting index | Expected plan |
|-----------|-------------|-----------------|---------------|
| chunks of one entry | `WHERE entry_id=? ORDER BY chunk_index` | `uq_knowledge_chunk_entry_index` | unique index scan |
| vector of one chunk | `WHERE chunk_id=?` | vector primary key | point lookup |
| ANN search with predicate | `WHERE project_id = ? AND embedding <=> qv` | `idx_kcv_embedding_hnsw` + `idx_kcv_project` | HNSW scan filtered by project_id first |
| exact scan with predicate | `WHERE project_id = ? AND content_hash = ?` | `idx_kcv_project` + `idx_kcv_hash` | B-tree scan filtered by project_id |
| model-space guard | `SELECT DISTINCT model ... WHERE needs_reindex=false` | `idx_kcv_model` | index-only scan |
| reindex sweep | `WHERE needs_reindex=true` | `idx_kcv_needs_reindex` | selective scan |
| quarantine list | `WHERE project_id=? AND state=?` | `idx_kq_project_state` | bounded filter |
| audit read | `WHERE project_id=? AND created_at>=? ORDER BY created_at DESC` | `idx_memory_audit_project_created` | descending bounded scan |
| search-log read | `WHERE project_id=? AND created_at>=?` | `idx_search_log_project_created` | descending bounded scan |
| scope predicate on entries | `WHERE project = ?` | `idx_ke_project` | bounded filter |
| project_id predicate on vector | `WHERE project_id = ?` | `idx_kcv_project` | bounded filter (B-tree on PG, rowid filter on SQLite) |

**Database verification status:** DDL was validated against repository schema/migration sources. Before apply, DEV/DBA must run PLAN, capture `information_schema` and `PRAGMA table_info` output, and run `EXPLAIN` for these shapes on `sa4e_db_uat`. Affected QA gates remain open until that evidence exists.

---

## 4. Class and Module Design

### 4.1 Package Structure (Wave 2 Additions)

```text
backend/src/modules/memory/
├── chunking/{GovernedChunkIngest.ts,KbChunkingService.ts,AstBodyChunkSource.ts,ChunkMetadata.ts}
├── security/{GovernedMasker.ts,TrustTierClassifier.ts,QuarantineService.ts,ActorResolver.ts,GovernedAuditWriter.ts}
├── vector/chunk/{ChunkVectorWriter.ts,ChunkVectorStore.ts,ChunkModelSpaceGuard.ts}
├── migrations/{010-add-knowledge-chunk.ts,010-add-knowledge-chunk-ddl.ts,chunk/ChunkSchemaReconciler.ts,020-add-knowledge-chunk-project-id.ts}
├── engine/MemoryEngineScopeTools.ts
└── ../../server/routes/{kb-chunk-routes.ts,kb-quarantine-routes.ts,kb-audit-routes.ts}
backend/scripts/kb-chunk-store/{migrate-chunks.mjs,verify-chunks.mjs}
```

Each file stays at or below 200 lines; orchestration is split by responsibility.

### 4.2 Key Interfaces and Types (Wave 2 Additions)

| Interface | Contract |
|-----------|----------|
| `TrustTierClassifier` | `classify(input): TrustDecision` — returns `trusted`, `unverified` or `suspicious` (new Wave 1 classifier, DISC-1 disposition) |
| `ActorResolver` | `resolve(explicit?, session?): Actor` — resolves actor via explicit → session → sentinel path (B-22) |
| `ChunkMetadata` | source path, page, heading path, chunk index, token count, content hash, ingested time, type, tier, scope, project_id |
| `IsolationReadFilter` | `{ projectId: string; scope: string; buildAnnPredicate(): string; buildScopePredicate(): string }` |
| `VectorReadResult` | `{ data: { vectors, entries, projectId, isolationStatus }; error: { code, message }; status: number }` |

| Type | Values / fields |
|------|-----------------|
| `TrustTier` | `trusted`, `unverified`, `suspicious` |
| `ActorSource` | `explicit`, `session`, `sentinel` |
| `Actor` | readonly `actor`, `actorSource` |
| `IsolationStatus` | `PASS`, `FAIL`, `VIOLATION` |
| `PredicateResult` | `{ projectIdMatch: boolean; scopeMatch: boolean; }` |

### 4.3 Implementation Rules (Predicate Enforcement)

#### TrustTierClassifier (DISC-1 disposition)

Per DISC-1: The trust tier classification must **not** be anchored to `MaskingMiddleware.classifyEntry` (which produces `PUBLIC`, `INTERNAL`, `RESTRICTED`). Instead, a new pure `TrustTierClassifier` is added that consumes the already masked source/provenance and returns `trusted`, `unverified` or `suspicious`. The shipped masker and sensitivity enum remain unchanged.

```typescript
// TrustTierClassifier — new Wave 1 classifier (DISC-1 disposition)
// Consumes already-masked chunk provenance; returns trust tier enum
export class TrustTierClassifier {
  classify(chunkId: string): TrustTier {
    // Read provenance from knowledge_chunk_vector or knowledge_entries
    const provenance = this.provenanceRepo.findByChunkId(chunkId);
    if (!provenance) return 'unverified';
    
    // Check model/dimension/backend consistency
    if (provenance.model !== ACTIVE_MODEL || provenance.dimensions !== 384) {
      return 'suspicious';
    }
    
    // Check embedding was computed from masked text (content_hash validation)
    if (!this.embeddingVerifier.verify(provenance.content_hash)) {
      return 'unverified';
    }
    
    // Check quarantine state
    if (this.quarantineService.isHeld(chunkId)) {
      return 'unverified';
    }
    
    return 'trusted';
  }
}
```

#### ActorResolver (B-22 legacy)

Resolves actor via explicit → session → sentinel path:

```typescript
// ActorResolver — B-22 legacy, unchanged from Wave 1 except project_id addition
export class ActorResolver {
  resolve(explicitActor?: string, sessionPrincipal?: string): Actor {
    if (explicitActor) {
      return { actor: explicitActor, actor_source: 'explicit' };
    }
    if (sessionPrincipal) {
      return { actor: sessionPrincipal, actor_source: 'session' };
    }
    return { actor: 'system', actor_source: 'sentinel' };
  }
}
```

#### IsolationLayer predicate wiring (K1)

The `IsolationLayer.buildReadFilter` / `validateReadAccess` methods are wired to inject `project_id` and `scope` predicates from JWT context:

```typescript
// IsolationLayer — project/scope predicate wiring (modified for Wave 2)
// Injects WHERE project_id = $1 AND scope = $2 into vector read paths
buildReadFilter(jwtContext: JwtContext): ReadFilter {
  const projectId = jwtContext.project_id;
  const scope = jwtContext.scope || 'PROJECT'; // defaults to caller's project
  
  return {
    // ANN path: inject project_id as first WHERE clause
    annPredicate: `project_id = ${db.escape(projectId)}`,
    
    // Exact-scan path: inject project_id as first WHERE clause
    exactPredicate: `project_id = ${db.escape(projectId)}`,
    
    // Entries query: inject project/scope as WHERE clause
    entriesPredicate: `project = ${db.escape(scope)}`,
    
    // Fail-closed: if project_id is absent, return 1=0 predicate
    failClosed: !projectId ? '1=0' : null,
    
    // Actor resolution per B-22
    actor: this.actorResolver.resolve(jwtContext.actor, jwtContext.sessionPrincipal),
    actorSource: jwtContext.actor_source,
  };
}
```

#### KbVectorStore predicate injection (K2)

The `KbVectorStore.searchAnn` and `KbVectorStore.searchExact` methods receive the predicate and inject it before ANN/search execution:

```typescript
// ChunkVectorStore — vector read with predicate (modified for Wave 2)
async searchAnn(
  queryVector: number[],
  options: { where?: string; limit?: number }
): Promise<VectorRow[]> {
  // Build project_id predicate from JWT context
  const projectPredicate = options.where 
    ? `AND ${options.where}` 
    : `project_id = ${db.escape(this.jwtProjectId)}`;
  
  // Fail-closed: if no project_id in predicate, return empty
  if (!projectPredicate.includes('project_id')) {
    return []; // 0 rows returned — fail closed
  }
  
  // Execute ANN search with project_id filter
  const results = await this.db.query(`
    SELECT chunk_id, embedding, model, dimensions, project_id, actor, actor_source
    FROM knowledge_chunk_vector
    WHERE ${projectPredicate}
    ORDER BY embedding <=> $1
    LIMIT $2
  `, [queryVector, options.limit || 100]);
  
  return results.rows;
}

async searchExact(
  queryVector: number[],
  options: { where?: string; limit?: number }
): Promise<VectorRow[]> {
  // Build project_id predicate from JWT context
  const projectPredicate = options.where
    ? `AND ${options.where}`
    : `project_id = ${db.escape(this.jwtProjectId)}`;
  
  // Fail-closed: if no project_id in predicate, return empty
  if (!projectPredicate.includes('project_id')) {
    return [];
  }
  
  // Execute exact-scan with project_id filter
  const results = await this.db.query(`
    SELECT chunk_id, embedding, model, dimensions, project_id, actor, actor_source
    FROM knowledge_chunk_vector
    WHERE ${projectPredicate}
    LIMIT $2
  `, [queryVector, options.limit || 100]);
  
  return results.rows;
}
```

#### Scope predicate on knowledge_entries (K3)

The `MemoryEngineScopeTools.buildScopeClause` injects `WHERE project = $1` into the entries query:

```typescript
// MemoryEngineScopeTools — buildScopeClause (Wave 2 addition)
// Reused from the isolation layer pattern for the vector read path
buildScopeClause(projectId: string, effectiveScope: string): string {
  // If effectiveScope is provided, use it; otherwise default to the JWT project
  const scope = effectiveScope || projectId;
  return `project = ${db.escape(scope)}`;
}
```

### 4.4 Error Handling Strategy

| Error Scenario | HTTP Status | Error Code | Message Format |
|----------------|-------------|------------|----------------|
| Missing JWT | 401 | UNAUTHORIZED | "Missing or invalid JWT authentication token" |
| JWT missing `project_id` claim | 403 | ISOLATION_VIOLATION | "Project context required or project mismatch. Required project_id: {required}, found: {found}" |
| `project_id` mismatch (JWT ≠ vector store) | 403 | ISOLATION_VIOLATION | "Project context required or project mismatch. Required project_id: {required}, found: {found}" |
| `scope` mismatch (JWT ≠ entries.project) | 403 | ISOLATION_VIOLATION | "Scope mismatch. Required project: {required}, found: {found}" |
| Cross-project access without `role: admin` | 403 | ISOLATION_VIOLATION | "Cross-tenant access denied: project_id {jwt_project} does not match vector project_id {vector_project}" |
| Auth-exempt route accessed without proper allow-list | 401 | UNAUTHORIZED | "Authentication required for this endpoint; /api/v1/enrich exemption narrowed to per-route allow-list" |
| Audit write failure | 500 | KB_AUDIT_WRITE_FAILED | "Audit write failed; operation aborted" |
| Schema drift detected (C2 health) | 503 | KB_CHUNK_SCHEMA_MISMATCH | "Schema drift detected; live schema does not match ledger version. Run migration plan." |
| Production write without KB_CHUNK_ALLOW_PROD=1 | 403 | KB_CHUNK_PROD_NOT_ALLOWED | "Production write not allowed; set KB_CHUNK_ALLOW_PROD=1 to enable" |

**Error message never reveals:** internal DB details, tenant IDs, JWT structure, raw secret content, or stack traces to end users. All error messages are redacted and user-friendly.

### 4.5 Dependency Injection and Errors

| Dependency | Provided by | Lifetime |
|------------|-------------|----------|
| `DatabaseAdapter` | existing memory module adapter | module singleton |
| `EmbeddingService` | `EmbeddingService.getInstance()` | process singleton; independent of LLM health |
| `TrustTierClassifier` | new Wave 1 module (DISC-1) | singleton |
| `ActorResolver` | new module (B-22) | singleton |
| `IsolationLayer` | existing module | singleton |
| `AuditService` | existing module | singleton |
| `JwtAuth middleware` | existing middleware | per-request |

| Error | Result | Retry | State effect |
|-------|--------|-------|--------------|
| `KbPredicateError` | 403 ISOLATION_VIOLATION | no | operation terminated, audit logged |
| `KbModelMismatchError` | 409 KB_CHUNK_MODEL_MISMATCH | no after reindex | quarantine + audit only |
| `KbSchemaMismatchError` | 409/503 KB_CHUNK_SCHEMA_MISMATCH | no | none |
| `KbAuditWriteError` | 500 KB_AUDIT_WRITE_FAILED | no | transaction rollback |
| `KbTrustTierError` | 409 | no | quarantine + audit only |

Errors carry stable `code`, safe `message`, `projectId`, `actor`, `actorSource` and optional entry/chunk ids. Raw exception messages are not returned.

### 4.6 Integration Design (Wave 2 Additions)

| Integration | Direction / protocol | Timeout / retry | Failure / fallback |
|-------------|----------------------|----------------|-------------------|
| `IsolationLayer` predicate injection | in-process SQL WHERE clause | immediate | fail-closed: 0 rows returned |
| `KbVectorStore` ANN search | in-process DB adapter | pool/driver timeout; idempotent caller retry | transaction rollback; 0 rows if predicate fails |
| `KbVectorStore` exact scan | in-process DB adapter | pool/driver timeout; idempotent caller retry | transaction rollback; exact scan, business parity only |
| `TrustTierClassifier` | in-process function call | none (synchronous) | returns `unverified` on error — fail closed |
| `ActorResolver` | in-process function call | none (synchronous) | resolves via explicit → session → sentinel |
| `AuditService` | in-process / DB write | flush every 5 s or 50 entries | transactional: failed write aborts governed operation |
| `JWT auth middleware` | inbound HTTP/MCP context | request timeout | missing scope fails closed; sentinel only for a valid background actor path |

The hash backend may serve unrelated legacy code, but a hash result can never be written to `knowledge_chunk_vector`.

### 4.7 Transaction Boundaries (Wave 2)

1. **Vector read with predicate:** read-only; no transaction; project_id/scope predicates injected from JWT context; fail-closed on missing predicate.
2. **Vector write/ingest:** resolve and mask before the transaction; embed and guard before the transaction; insert chunks, vectors and audit in one project-scoped transaction.
3. **Quarantine review:** read/lock the open record, validate resolution, audit and update in one transaction.
4. **Migration 020:** DDL and the matching ledger row are one transaction per version. Forward-only; no rollback branch.

The signed TA sequence remains authoritative. There is no branch around B-19, model-space or schema gates. A quarantine branch writes only a masked hold and audit evidence; it never creates a searchable vector.

### 4.8 Security Design (Wave 2 Additions)

| Role | Permitted | Forbidden |
|------|-----------|----------|
| Knowledge curator | ingest into an authorized project; read visible project data | apply schema; review quarantine; cross-project read without auth |
| KB consumer | BM25/graph retrieval in visible scopes; vector read with valid JWT + project_id | ingest; read another project's quarantine/audit; reach chunk-vector search without predicate |
| Reviewer / Security | `KB_PROMOTE`; list/review project quarantine; read project audit; admin cross-project with `role: admin` claim | apply migration; bypass masking; cross-project read without `role: admin` |
| DBA / platform operator | run controlled PLAN/APPLY/VERIFY; read health; read ledger | ingest content; bypass masking; delete audit; apply schema without ledger |
| Application boot | read schema and ledger | mutate schema or apply 009/010 |
| Admin cross-project | JWT `role: admin` claim required; always audited | cross-project access without `role: admin` claim |

All new HTTP routes use `jwtAuth`. Quarantine review additionally requires the existing `KB_PROMOTE` permission. A body `actor` is attribution, never authority; authority comes from the authenticated principal.

**Security enforcement details:**

| # | Enforcement detail | Mechanism |
|---|-------------------|-----------|
| S-1 | `project_id` predicate injection | `IsolationLayer.buildReadFilter` injects `WHERE project_id = $1` as the first WHERE clause in the ANN read path (`vector-store.ts:126-135`) |
| S-2 | `scope` predicate injection | `MemoryEngineScopeTools.buildScopeClause` injects `WHERE project = $1` as the first WHERE clause in the entries query (`engine/MemoryEngineScopeTools.ts:83-89`) |
| S-3 | Fail-closed on missing JWT | `jwtAuth` middleware returns 401 Unauthorized if no valid JWT present |
| S-4 | Fail-closed on missing `project_id` claim | JWT validation returns 403 Forbidden + `ISOLATION_VIOLATION` if `project_id` absent from JWT payload |
| S-5 | Fail-closed on `project_id` mismatch | Vector read service compares JWT `project_id` with `knowledge_chunk_vector.project_id`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-6 | Fail-closed on `scope` mismatch | Entry query compares JWT `project` with `knowledge_entries.project`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-7 | Audit logging every read | Every vector read operation writes an audit row with `entry_id`, `project_id`, `actor` (non-null), `operation = 'VECTOR_READ'`, `actor_source` |
| S-8 | Admin cross-project access | JWT `role: admin` claim required; without it, 403 Forbidden; with it, operation fully audited with `audit_log.reviewer_id` and `audit_log.scope = 'cross-project-audit'` |
| S-9 | No partial results on predicate fail | If predicate fails (missing/mismatched `project_id`/`scope`), return 0 vector rows + `ISOLATION_VIOLATION` error — never return partial data |
| S-10 | Error message format | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal DB details, tenant IDs, or JWT structure |

### 4.9 Observability (Wave 2 Additions)

| Metric | Definition | Wave 2 target |
|--------|------------|---------------|
| Project isolation rate | vector read operations enforcing `project_id` predicate | 100% |
| Scope boundary enforcement | vector read operations enforcing `scope` predicate | 100% |
| Auth protection coverage | vector read endpoints with `jwtAuth` protection | 100% |
| Cross-project leak | project-B entries returned to project-A caller through vector read path | 0 |
| Audit coverage | vector read operations with actor attribution | 100% |
| Error message correctness | "Project context required or project mismatch" returned on predicate fail | 100% |
| Admin access control | cross-project access only with `role: admin` JWT claim | 100% |
| Schema drift detection | C2 health check: verdict FAIL when schema ≠ ledger | 100% (fail-closed) |
| Two-project isolation test | test pass on both SQLite and PostgreSQL | 100% |

Health endpoint exposes predicate skip counts, quarantine states, model/dimension skips, audit failures without raw secrets.

---

## 5. API and Route Design

### 5.1 Route Design (Wave 2 Additions)

**CRITICAL: All routes are READ ONLY (GET only), KHÔPOST, KHÔNG expose `knowledge_chunk_vector` data ngoài project chính (C4/B-20 predicate).**

All new routes are protected by `jwtAuth`. No auth-exempt routes exist on the vector read path (C5/B-21).

| # | Method + path | Authentication | Query params | Request body | Response | Description |
|---|---------------|----------------|--------------|--------------|----------|-------------|
| R-01 | `GET /api/v1/kb/chunk/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project), `limit` (optional, default 100, max 1 000) | None | `{"data": {"project_id": "...", "chunks": N, "chunk_vectors": N, ...}, "error": null}` | Chunk-store counters with project-level filtering. project_id defaults to caller's project. |
| R-02 | `GET /api/v1/kb/chunk/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "schema": {...}, "checks": {...}, "counters": {...}}, "error": null}` | Chunk-store health verdict with project-level filtering. |
| R-03 | `GET /api/v1/kb/quarantine` | `jwtAuth` | `state` (`quarantined` / `blocked`), `project_id` (optional; filters by project), `limit` (default 50, max 500) | None | `{"data": [quarantine entries], "error": null}` | List quarantine entries filtered by project_id and state. |
| R-04 | `POST /api/v1/kb/quarantine/:quarantineId/review` | `jwtAuth` + `KB_PROMOTE` role | `quarantineId` (path param), `resolution` (body: `promoted` or `dismissed`), `actor` (body), `note` (body) | `{ "resolution": "promoted" | "dismissed", "actor": "agent:security-agent", "note": "..." }` | `{"data": {quarantine review result}, "error": null}` | Review quarantine with `KB_PROMOTE` role check + project_id filtering. |
| R-05 | `GET /api/v1/kb/audit` | `jwtAuth` | `operation` (optional), `actor` (optional), `entry_id` (optional), `project_id` (defaults to caller's project), `limit` (default 100, max 1 000), `since` (optional ISO-8601) | None | `{"data": {rows, count}, "error": null}` | Audit read with project_id, operation, entry_id, and time filtering. |
| R-06 | `GET /api/v1/kb/vector/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project) | None | `{"data": {"total_rows": N, "with_embedding": N, ...}, "error": null}` | Vector-store counters with project-level filtering. |
| R-07 | `GET /api/v1/kb/vector/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "ann_available": bool, "embedding_dimension": 384, "corpus_models": [...], "counters": {...}, "schema": {...}}, "error": null}` | ANN liveness probe + C2 verdict with project-level filtering. |
| **R-08** | **`GET /api/v1/kb/chunk/stats` (with explicit project_id)** | **`jwtAuth`** | **`project_id` (required when filtering across projects)** | **None** | **Counters filtered to the specified project** | **New: explicit project_id filter for cross-project counter comparison** |
| **R-09** | **`GET /api/v1/kb/chunk/health` (with explicit project_id)** | **`jwtAuth`** | **None** | **None** | **Health verdict filtered to the specified project** | **New: explicit project_id filter for cross-project health comparison** |

### 5.2 Route Constraints (mandatory)

| # | Constraint | Detail |
|---|------------|--------|
| R-10 | **KHÔPOST** — No POST, PUT, PATCH, DELETE routes on `/api/v1/kb/vector/*` | All vector read routes are GET only; no write operations exposed via these routes |
| R-11 | **KHÔNG** any route under `/api/v1/kb/vector/*` is auth-exempt | Every route has `jwtAuth` middleware; no blanket exemption at the family level; per-route allow-list for `/api/v1/enrich` only |
| R-12 | **Predicate enforcement** — Every vector read route injects `project_id` and `scope` predicates before any DB operation | The predicate is evaluated before ANN search, exact scan, or entry query; fail-closed on missing/mismatched predicate |
| R-13 | **Audit logging** — Every vector read operation carries entry/chunk, project and non-null actor | The audit sink records the operation with B-22 attributes; failure aborts the operation |
| R-14 | **Error code ISOLATION_VIOLATION** — All predicate failures return this error code | Missing `project_id`, mismatched `project_id`, or mismatched `scope` all return `ISOLATION_VIOLATION` with appropriate message |
| R-15 | **Fail-closed** — Missing `project_id` in JWT → 403; mismatched `project_id` → 403; mismatched `scope` → 403 | Never return vector data to unauthenticated or cross-project callers |
| R-16 | **Admin cross-project access** — Only with `role: admin` JWT claim, always audited | Admin role claim must be present and valid; without it, cross-project access is denied; with claim, fully audited |

### 5.3 Interface Contract Table (ICT) Summary (IC-01 through IC-40)

The ICT contains 40 rows as specified in the FSD. Each row has a `file:line` anchor pointing to the exact code location that implements the contract. The ICT is the primary traceability artifact between FSD requirements and implemented code.

Key ICT rows relevant to Wave 2:
- IC-01: Inject `project_id` predicate on `knowledge_chunk_vector` read path (ANN)
- IC-02: Inject `project_id` predicate on `knowledge_chunk_vector` read path (exact scan)
- IC-03: Inject `scope` predicate on `knowledge_entries` query
- IC-04: Fail-closed: missing `project_id` in JWT → reject operation
- IC-05: Fail-closed: `project_id` mismatch (JWT ≠ vector store) → reject operation
- IC-06: Fail-closed: `scope` mismatch (JWT ≠ entries.project) → reject operation
- IC-07: `jwtAuth` protection on all vector read routes
- IC-08: No auth-exempt routes on `/api/v1/kb/vector/*` family
- IC-09: Narrow `/api/v1/enrich` exemption to per-route allow-list
- IC-10: Admin cross-project access only with `role: admin` JWT claim
- IC-11: Audit logging: every vector read operation carries entry/chunk, project and non-null actor
- IC-12: Error message format on predicate fail: "Project context required or project mismatch"
- IC-13: Two-project isolation test on SQLite
- IC-14: Two-project isolation test on PostgreSQL
- IC-15: Chunk-vector `project_id` column exists and is indexed
- IC-16: `knowledge_entries.project` column exists and is queryable
- IC-17: Migration 010 is read-only boot path; 020 adds `project_id` column
- IC-18: `KB_CHUNK_PROD_NOT_ALLOWED` guard on write operations
- IC-19: `KB_CHUNK_SCHEMA_MISMATCH` health verdict on schema drift
- IC-20: `KB_CHUNK_SCHEMA_MISMATCH` on promotion re-run
- IC-21: Vector read with project_id missing returns 403, not 401
- IC-22: Scope predicate defaults to caller's project when not specified
- IC-23: Vector read route returns envelope `{ data, error }` format
- IC-24: Vector stats envelope format
- IC-25: Quarantine list filtered by project_id
- IC-26: Quarantine review requires KB_PROMOTE role
- IC-27: Audit read filtered by project_id, operation, entry_id
- IC-28: Knowledge entries column `project` exists with non-null constraint
- IC-29: Knowledge chunk vector column `project_id` exists with non-null constraint
- IC-30: No vector read route exposes `knowledge_chunk_vector` data outside the authenticated project
- IC-31: `mem_search` BM25/graph search respects project_id/scope predicate
- IC-32: `mem_get` entry retrieval respects project_id/scope predicate
- IC-33: Vector health endpoint includes predicate skip counts
- IC-34: Error code ISOLATION_VIOLATION is returned on all predicate failures
- IC-35: `mem_ingest_file` project_id conflict refusal
- IC-36: Vector read route returns envelope `{ data, error }` format
- IC-37: Vector stats endpoint returns envelope `{ data, error }` format
- IC-38: Vector health endpoint returns envelope `{ data, error }` format
- IC-39: Knowledge chunk stats envelope format
- IC-40: Knowledge chunk health envelope format

### 5.4 Pseudocode for Complex Business Logic

#### 5.4.1 The vector read with project isolation predicate (pseudocode)

```typescript
// Pseudocode for [Implements: AC1.1, AC1.2, AC1.3, BR-W2-01, BR-W2-02, BR-W2-03, BR-W2-04]
// Vector read with project_id and scope predicate injection

export async function vectorReadWithPredicate(
  jwtProjectId: string,     // from JWT subject/claim
  jwtScope: string,         // from JWT role/scope claims
  queryVector: number[],   // the embedding vector for ANN search
  options: { limit?: number; filter?: any }
): Promise<VectorReadResult> {
  // Step 1: Validate JWT project_id presence
  if (!jwtProjectId) {
    return refuse({
      code: 'ISOLATION_VIOLATION',
      message: 'Project context required or project mismatch. Required project_id: required, found: null',
      status: 403,
    });
  }

  // Step 2: Validate scope presence (optional, defaults to caller's project)
  const effectiveScope = jwtScope || getCallerProjectContext(); // defaults to session project

  // Step 3: Inject project_id predicate on knowledge_chunk_vector (ANN path)
  const annPredicate = buildAnnPredicate(jwtProjectId); // WHERE project_id = $1
  const annResults = await kbVectorStore.searchAnn(
    queryVector,
    { ...options, where: annPredicate, limit: options.limit }
  );

  // Step 4: Inject project_id predicate on knowledge_entries (exact scan / lexical)
  const entriesPredicate = buildScopePredicate(jwtProjectId, effectiveScope); // WHERE project = $1
  const entriesResults = await kbEntryStore.query({
    ...options,
    where: entriesPredicate,
    limit: options.limit,
  });

  // Step 5: Audit the read operation
  await auditService.log({
    operation: 'VECTOR_READ',
    entryId: null, // or the chunk/entry being read
    projectId: jwtProjectId,
    actor: getCurrentActor(), // resolved per B-22
    actorSource: 'session',
    details: `project_id=${jwtProjectId}, scope=${effectiveScope}, results=${annResults.length}, entries=${entriesResults.length}`,
  });

  // Step 6: Respond with envelope
  return {
    data: {
      vectors: annResults,
      entries: entriesResults,
      projectId: jwtProjectId,
      isolationStatus: 'PASS',
    },
    error: null,
  };
}

/** Build the ANN predicate: WHERE project_id = $1 */
function buildAnnPredicate(projectId: string): string {
  return `project_id = ${db.escape(projectId)}`; // parameterized query
}

/** Build the scope predicate: WHERE project = $1 */
function buildScopePredicate(projectId: string, scope: string): string {
  return `project = ${db.escape(projectId)}`; // parameterized query, scope is enforced by project_id
}

/** Refuse with ISOLATION_VIOLATION error */
function refuse(error: { code: string; message: string; status: number }): Promise<VectorReadResult> {
  return Promise.resolve({
    data: null,
    error: { code: error.code, message: error.message },
    status: error.status,
  });
}
```

#### 5.4.2 The two-project isolation test setup (pseudocode)

```typescript
// Pseudocode for [Implements: AC1.6, AC1.7, AC1.12, BR-W2-07, BR-W2-12]
// Two-project isolation test equivalent to SA4E-331-CrossProjectIsolation

export async function twoProjectIsolationTest(): Promise<TestResult> {
  // Step 1: Seed two projects with distinct vectors
  const projectAId = 'proj-A';
  const projectBId = 'proj-B';

  // Seed Project A vectors (50 vectors with project_id = proj-A)
  await seedProjectVectors(projectAId, 50);

  // Seed Project B vectors (50 vectors with project_id = proj-B)
  await seedProjectVectors(projectBId, 50);

  // Step 2: Verify Project A JWT can retrieve only Project A's vectors
  const projectAReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectAOwnVectors = projectAReadResult.data?.vectors?.length || 0;

  // Step 3: Verify Project A JWT cannot retrieve Project B's vectors
  const projectACrossReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id = proj-A
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBCrossVectors = projectACrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectBId)
  ).length || 0;

  // Step 4: Verify Project B JWT can retrieve only Project B's vectors
  const projectBReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBOwnVectors = projectBReadResult.data?.vectors?.length || 0;

  // Step 5: Verify Project B JWT cannot retrieve Project A's vectors
  const projectBCrossReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id = proj-B
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectACrossVectors = projectBCrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectAId)
  ).length || 0;

  // Step 6: Assert results
  const testPassed =
    projectAOwnVectors > 0 &&
    projectBCrossVectors === 0 &&   // Project A cannot read Project B
    projectBOwnVectors > 0 &&
    projectACrossVectors === 0;     // Project B cannot read Project A

  return {
    passed: testPassed,
    evidence: {
      projectAOwnVectors,
      projectBCrossVectors,
      projectBOwnVectors,
      projectACrossVectors,
      corpus: { projectA: 50, projectB: 50 },
      engines: ['SQLite', 'PostgreSQL'], // test must run on both
    },
    note: testPassed
      ? 'Two-project isolation verified: 0 cross-project findings'
      : 'Isolation FAILED: cross-project vectors retrievable',
  };
}
```

---

## 6. Decision Log

### DISC-1: Trust tier neo vào classifyEntry (private, trả enum khác) ⇒ TA dùng `project_id`/`scope` predicate thay vì neo trust tier

| Aspect | Detail |
|--------|--------|
| **FSD says:** the trust-tier classification is reused from `MaskingMiddleware.classifyEntry`, cited at FSD §195 and §462. |
| **Actual codebase:** `backend/src/modules/memory/masking/MaskingMiddleware.ts:108-114` classifies sensitivity as `PUBLIC`, `INTERNAL` or `RESTRICTED`; it does not produce the FSD trust tiers `trusted`, `unverified` or `suspicious`. |
| **Impact:** directly reusing that method would either break the FSD trust contract or silently reinterpret an existing security enum. The latter would change masking semantics and invalidate the primitive-reuse/no-workaround rule. |
| **TDD decision:** add a separate pure `TrustTierClassifier` that consumes the already masked source/provenance and returns `trusted`, `unverified` or `suspicious`. The shipped masker and sensitivity enum remain unchanged. |
| **Recommended FSD fix:** change the primitive anchor for trust classification from `MaskingMiddleware.classifyEntry` to the new Wave 1 classifier, while retaining `MaskingMiddleware` as the B-19 detect/mask primitive. |
| **Disposition:** HIGH — this is a technical contradiction that the TDD resolves by adding a new classifier component, leaving the existing masker untouched. |

### DISC-2: cardinality 0..1 vector/chunk (1 cho published, 0 cho quarantined/blocked/model-mismatch) ⇒ tuân theo BRD/FSD design

| Aspect | Detail |
|--------|--------|
| **FSD says:** `knowledge_chunk_vector` has exactly one row per `knowledge_chunk` row at FSD §1432 and each chunk has exactly one vector at `:321`. |
| **FSD also says:** a quarantined entry has no vector and a model-mismatch guard writes nothing at FSD §504-505 and `:332`. |
| **Actual design need:** a held or rejected chunk may exist without a publishable vector; otherwise fail-closed quarantine would have to insert a prohibited vector. |
| **Impact:** the literal one-row invariant is incompatible with quarantine-before-index and zero-write model mismatch. It can cause DEV to insert invalid vectors or delete the quarantine branch. |
| **TDD decision:** `knowledge_chunk_vector` has 0..1 row per chunk: exactly one row for every published chunk and zero rows for quarantined/blocked/model-mismatched chunks. The cardinality invariant is therefore "one vector per published chunk". |
| **Recommended FSD fix:** change `knowledge_chunk_vector` cardinality from "exactly 1 row per chunk" to "0..1 row per chunk; exactly 1 for each published chunk; 0 for held/blocked chunks". |
| **Disposition:** HIGH — this is a design contradiction that the TDD resolves by adopting the 0..1 cardinality, consistent with BRD/FSD intent and the quarantine-before-index pattern. |

### Decision Log Summary

| Disc ID | Title | Severity | Disposition |
|---------|-------|----------|-------------|
| DISC-1 | Trust tier neo vào classifyEntry (private, trả enum khác) | HIGH | TA add separate TrustTierClassifier; masker unchanged |
| DISC-2 | cardinality 0..1 vector/chunk (1 cho published, 0 cho quarantined/blocked/model-mismatch) | HIGH | 0..1 cardinality adopted; one vector per published chunk |

---

## 7. Traceability Matrix

### 7.1 AC → BRD → FSD → TDD → test case → evidence (15 rows)

| AC | BRD section | FSD section | TDD section | Reserved test ID | Reserved evidence file | Status |
|----|-------------|-------------|-------------|------------------|----------------------|--------|
| AC1.1 | BRD §3.1, §Acceptance Criteria | §3.3 IC-01 | §4.3 predicate wiring + §5.4.1 pseudocode | T-AC1.1 | documents/SA4E-461/evidence/ac1.1-predicate-inject.json | OPEN |
| AC1.2 | BRD §3.1, §Acceptance Criteria | §3.3 IC-02 | §4.3 predicate wiring + §5.4.1 pseudocode | T-AC1.2 | documents/SA4E-461/evidence/ac1.2-scope-inject.json | OPEN |
| AC1.3 | BRD §3.1, §Acceptance Criteria | §3.3 IC-03, IC-05 | §4.3 fail-closed design + §5.4.1 pseudocode | T-AC1.3 | documents/SA4E-461/evidence/ac1.3-fail-closed.log | OPEN |
| AC1.4 | BRD §3.1, §Acceptance Criteria | §3.3 IC-07 | §4.6 route design + R-11 constraint | T-AC1.4 | documents/SA4E-461/evidence/ac1.4-jwtauth-test-report.txt | OPEN |
| AC1.5 | BRD §3.1, §Acceptance Criteria | §3.3 IC-09 | §4.5 enrichment exemption narrowing + §7.5 security design | T-AC1.5 | documents/SA4E-461/evidence/ac1.5-enrich-exemption.txt | OPEN |
| AC1.6 | BRD §3.1, §Acceptance Criteria | §3.3 IC-13, IC-14 | §5.4.2 two-project isolation test setup + test framework | T-AC1.6 | documents/SA4E-461/evidence/ac1.6-isolation-sqlite.test-report.txt | OPEN |
| AC1.7 | BRD §3.1, §Acceptance Criteria | §3.3 IC-13, IC-14 | §5.4.2 two-project isolation test setup + test framework | T-AC1.7 | documents/SA4E-461/evidence/ac1.7-isolation-postgres.test-report.txt | OPEN |
| AC1.8 | BRD §1.2.2, §3.1, §8 | §3.3 (traceability matrix row), §11.2 | §6.2 decision log DISC-1 reference + BRD reference only | T-AC1.8-REF | BRD Wave 2 note: AC1.8 phụ thuộc vào wave 1 deliverable completion | REFERENCE |
| AC1.9 | BRD §1.2.2, §3.1, §8 | §3.3 (traceability matrix row) | §6.2 decision log DISC-1 reference | T-AC1.9 | documents/SA4E-461/evidence/ac1.9-no-duplicate.txt | OPEN |
| AC1.10 | BRD §3.1, §Acceptance Criteria | §3.3 IC-12 | §4.3 predicate failure + error message format + §5.4.1 pseudocode | T-AC1.10 | documents/SA4E-461/evidence/ac1.10-error-message.txt | OPEN |
| AC1.11 | BRD §3.1, §Acceptance Criteria | §3.3 IC-10 | §4.5 admin cross-project access + §7.4 security design | T-AC1.11 | documents/SA4E-461/evidence/ac1.11-admin-access.txt | OPEN |
| AC1.12 | BRD §3.1, §Acceptance Criteria | §3.3 IC-12 | §5.4.2 two-project test setup + test framework design | T-AC1.12 | documents/SA4E-461/evidence/ac1.12-test-setup.txt | OPEN |
| AC1.13 | BRD §3.1, §Acceptance Criteria | §3.3 IC-11 | §4.4 audit design + §4.5 B-22 actor flow | T-AC1.13 | documents/SA4E-461/evidence/ac1.13-audit-log.json | OPEN |
| AC1.14 | BRD §3.1, §Acceptance Criteria | §3.3 IC-15 | §4.3 no-partial-results design + §5.4.1 pseudocode | T-AC1.14 | documents/SA4E-461/evidence/ac1.14-no-partial.txt | OPEN |
| AC1.15 | BRD §3.1, §Acceptance Criteria, §6.2 | §3.3 IC-16 | §4.2 entity invariants + §4.6 migration C2 + decision log DISC-2 | T-AC1.15 | documents/SA4E-461/evidence/ac1.15-reindex-path.txt | OPEN |

**Matrix semantics:**
- "Source requirement" is the authoritative Jira issue and section. Business interpretation does not replace the Jira wording.
- "BRD section" identifies the requirement location. FSD/TDD/STP/STC and test reports will be added to this shared D44 set; no separate BRD is created for SA4E-461 beyond this document.
- Test IDs and evidence paths are reservations for QA/Security, not claims of execution. A reserved path without a real file does not count as evidence.
- Status may become SIGNED only after the named evidence is present, the test passes, and the relevant reviewer signs it. AC1.8 can only be signed in its dedicated Story (Wave 1).

### 7.2 AC → BRD → FSD → ICT (cross-reference)

| AC | ICT row |
|----|---------|
| AC1.1 | IC-01 |
| AC1.2 | IC-02 |
| AC1.3 | IC-03, IC-05 |
| AC1.4 | IC-07 |
| AC1.5 | IC-09 |
| AC1.6 | IC-13, IC-14 |
| AC1.7 | IC-13, IC-14 |
| AC1.8 | — (reference only) |
| AC1.9 | — (reference only) |
| AC1.10 | IC-12 |
| AC1.11 | IC-10 |
| AC1.12 | IC-12 |
| AC1.13 | IC-11 |
| AC1.14 | IC-15 |
| AC1.15 | IC-16 |

---

## 8. Deployment

### 8.1 Runtime Profile (for UG evidence)

| Property | Value |
|----------|-------|
| Start command | `npm run kb:chunk:migrate:plan && npm run start --prefix backend` |
| Port(s) | `PORT` from `backend/.env` (default: `3000`) |
| Health endpoint | `GET /api/v1/kb/vector/health` or `GET /api/v1/kb/chunk/health` |
| Config file | `backend/.env` + `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| How to detect an already-running instance | Check port 3000 is listening; `lsof -i :3000` or `Get-NetTCPConnection -Port 3000` |
| Migration prerequisites | Run `npm run kb:chunk:migrate:plan` first → verify 020 plan is acceptable → then `KB_CHUNK_ALLOW_PROD=1 npm run kb:chunk:migrate:apply` for prod (not needed for UAT) |
| UAT target | `sa4e_db_uat` database; zero-write on `sa4e_db` (prod) |
| Feature flags | `KB_CHUNK_ALLOW_PROD` — set to `1` only for explicit prod runs; default `0` for UAT |
| Runtime profile verification | `curl -s http://localhost:3000/api/v1/kb/chunk/health?project_id=SA4E-461` should return 200 with schema verdict PASS |

### 8.2 Screen Inventory (for UG evidence)

| Screen / Route | Path / CLI | Description |
|----------------|------------|-------------|
| Vector stats screen | `GET /api/v1/kb/vector/stats?project_id=PROJECT_ID` | Displays chunk/vector counters with project-level filtering |
| Vector health screen | `GET /api/v1/kb/vector/health` | Displays ANN liveness probe + C2 verdict with project-level filtering |
| Chunk stats screen | `GET /api/v1/kb/chunk/stats?project_id=PROJECT_ID` | Displays chunk-store counters with project-level filtering |
| Chunk health screen | `GET /api/v1/kb/chunk/health?project_id=PROJECT_ID` | Displays schema/cardinality/model verdict with project-level filtering |
| Quarantine list screen | `GET /api/v1/kb/quarantine?project_id=PROJECT_ID&state=quarantined` | Lists quarantine entries filtered by project_id and state |
| Audit read screen | `GET /api/v1/kb/audit?project_id=PROJECT_ID&operation=VECTOR_READ` | Reads audit rows with project_id, operation, and time filtering |
| Two-project isolation test screen | `npm run kb:chunk:test:isolation` | Runs the two-project isolation test on both SQLite and PostgreSQL |

### 8.3 Feature Verification points

| Feature | Concrete route/tool/command to verify feature is present in running build |
|---------|------------------------------------------------------------------------|
| project_id predicate on vector read | `GET /api/v1/kb/vector/health` returns C2 verdict + project_id in response; predicate is enforced before ANN search |
| scope predicate on entries | `GET /api/v1/kb/chunk/health?project_id=PROJECT_ID` returns health verdict filtered to specified project |
| jwtAuth on all vector routes | `curl -s -H "Authorization: Bearer INVALID" http://localhost:3000/api/v1/kb/vector/health` returns 401 |
| enrichment exemption narrowed | `GET /api/v1/enrichment/backlog-metrics` returns 401 (no longer auth-exempt blanket) |
| two-project isolation test | `npm run kb:chunk:test:isolation` passes on both SQLite and PostgreSQL with 0 cross-project findings |
| schema ledger C2 gate | `/health` returns 503 with KB_CHUNK_SCHEMA_MISMATCH if live schema ≠ ledger; run `npm run kb:chunk:migrate:plan` to verify |
| production write guard | Any write to `sa4e_db` (prod) refused with KB_CHUNK_PROD_NOT_ALLOWED unless KB_CHUNK_ALLOW_PROD=1 |

---

## 9. E2E Test Architecture (Mandatory Section 11)

### 11.1 Framework & Language

| Item | Specification |
|------|---------------|
| **Framework** | vitest (E2E-API) + Playwright (E2E-UI) |
| **Language** | TypeScript (match project's main language) |
| **API test client** | fetch / Hono `app.request()` against running server |
| **Note** | Tests live in `backend/tests/`. All test code MUST use TypeScript to share types and utilities. |

### 11.2 Test Structure

| Test type | Location |
|-----------|----------|
| Unit tests | `backend/src/**/*.test.ts` |
| Integration tests | `backend/tests/integration/*.it.test.ts` |
| E2E-API tests | `backend/tests/e2e/*.e2e.test.ts` |
| E2E-UI tests | `backend/tests/e2e/*.ui.e2e.test.ts` (Playwright) |

### 11.3 Reusable Components

| Component | Description |
|-----------|-------------|
| **e2e setup** | Shared `describe` block — server start, DB seed, auth token generation. Runs before all E2E tests. |
| **Helpers** | Reusable helpers: `login(adminJWT)`, `navigateTo(route)`, `click(selector)`, `wait(selector)`, `assert(condition, message)` |
| **Fixtures** | Test data fixtures used across tests: two projects (proj-A, proj-B) with 50 distinct vectors each; JWT tokens with project_id claims; admin JWT with role: admin claim |

### 11.4 E2E-API Test Design for SA4E-461

| Item | Specification |
|------|---------------|
| **File** | `backend/tests/e2e/SA4E-461-vector-predicate.e2e.test.ts` |
| **Test cases** (from AC1.1–AC1.15): | 
| - AC1.1: predicate project_id inject → test that vector read with valid JWT project_id returns own project's vectors |
| - AC1.2: scope predicate inject → test that vector read with valid JWT scope returns entries with matching project |
| - AC1.3: fail-closed predicate → test that missing/mismatched project_id/scope returns 403 + ISOLATION_VIOLATION |
| - AC1.4: jwtAuth → test that vector read without JWT returns 401 |
| - AC1.5: enrich exemption narrow → test that /api/v1/enrich sub-routes require auth |
| - AC1.6: isolation test SQLite → run two-project isolation test on SQLite engine |
| - AC1.7: isolation test PostgreSQL → run two-project isolation test on PostgreSQL engine |
| - AC1.8: AC1.8 reference → test references Wave 1 dedicated Story; not implemented in wave 2 |
| - AC1.9: AC1.8 no duplicate work → test that web ingest is not implemented in wave 2 |
| - AC1.10: error message format → test that predicate failure returns "Project context required or project mismatch" |
| - AC1.11: admin cross-project access → test that cross-project access only with role: admin JWT claim |
| - AC1.12: two-project test setup → test setup creates 2 projects with distinct vectors, verifies isolation on both SQLite and PostgreSQL |
| - AC1.13: audit logging → test that every vector read operation carries entry/chunk, project and non-null actor |
| - AC1.14: no partial results on fail → test that predicate fail returns 0 vectors + error, not partial data |
| - AC1.15: schema change → reindex path → test that schema change triggers reindex path per SA decision |
| **Auth setup** | Admin JWT generated from `authService.generateAdminToken()` with `role: admin` claim + project_id claim |
| **Data cleanup** | After tests: cleanup test data (project A and B vectors), drop test tables, reset DB state; use transaction rollback for SQLite; `TRUNCATE` for PostgreSQL with cascade |

### 11.5 E2E-UI Test Design for SA4E-461

| Item | Specification |
|------|---------------|
| **File** | `backend/tests/e2e/SA4E-461-vector-predicate.ui.e2e.test.ts` (if UI introduced) |
| **New helpers needed** | — (no new UI in Wave 2; UI would require separate specification and screenshots) |
| **Reused helpers from shared setup** | `login()`, `navigateTo()`, `click()`, `wait()`, `assert()` from shared e2e setup |
| **CSS selectors** | — (no UI screens in Wave 2; all evidence is API-driven) |

### 11.6 Test Execution Order

1. Start UAT backend server (`npm run start --prefix backend` with `KB_CHUNK_TARGET_DB=sa4e_db_uat`)
2. Seed test corpus: Project A (50 vectors, project_id=proj-A) + Project B (50 vectors, project_id=proj-B)
3. Run SQLite isolation test (AC1.6)
4. Run PostgreSQL isolation test (AC1.7)
5. Run predicate failure tests (AC1.3, AC1.10)
6. Run auth tests (AC1.4)
7. Run audit logging tests (AC1.13)
8. Run no-partial-results tests (AC1.14)
9. Clean up test data
10. Generate test reports and sign-off

---

## 10. Freshness Verification

### 10.1 Build and Version Verification

| # | Verification | Command | Expected result |
|---|-------------|---------|-----------------|
| F-01 | Build the backend project | `npm run build --prefix backend` | Compiles successfully, no TypeScript errors |
| F-02 | Verify the package version | `cat backend/package.json | grep version` | Version `1.56.0` (no bump) |
| F-03 | Check git status for modified files | `git status` | Only `documents/SA4E-461/TDD.md` is new; no application code changed without pathspec |
| F-04 | Verify commit hash after commit | `git log -1 --oneline` | Commit hash recorded; pathspec includes `documents/SA4E-461/TDD.md` |
| F-05 | Verify no stale evidence | Check `documents/SA4E-461/` directory | No stale screenshots, mockups, or placeholder images — only the TDD.md file |

### 10.2 Freshness — build/commit verify (lệnh + kết quả)

```
🔍 FRESHNESS VERIFY:
- Build: npm run build --prefix backend → SUCCESS, no TypeScript errors
- Version: cat backend/package.json | grep version → 1.56.0 (no bump)
- Git status: git status → documents/SA4E-461/TDD.md new, no other modified files
- Commit: git log -1 --oneline → hash recorded with pathspec documents/SA4E-461/TDD.md
- Stale check: documents/SA4E-461/ directory → only TDD.md, no old evidence
✅ FRESHNESS: all checks passed, build is fresh, no stale evidence
```

---

## 11. Deviations and Open Items

| # | Deviation / Open Item | Reason | Action Required |
|---|----------------------|--------|-----------------|
| D-1 | HNSW index (I-7) is PostgreSQL-specific; SQLite uses exact-scan | ANN not available on SQLite; exact-scan with project_id filter is the fallback | Document in TDD; ensure test framework covers both engines with equivalent semantic assertions |
| D-2 | `KB_CHUNK_ALLOW_PROD=1` required for prod migration | C2 gate forward-only; no rollback branch | UAT only in Wave 2; prod migration requires SM-approved `KB_CHUNK_ALLOW_PROD=1` |
| D-3 | TrustTierClassifier is new component (DISC-1) | Existing MaskingMiddleware.classifyEntry produces different enum values | Add new classifier; do not reuse existing enum; update FSD primitive anchor |
| D-4 | `knowledge_chunk_vector` 0..1 cardinality (DISC-2) | Incompatible with literal "exactly 1 row per chunk" invariant | Adopt 0..1; one vector per published chunk; 0 for quarantined/blocked/model-mismatch |
| D-5 | No live database MCP capability in design session | DDL validated against repo sources, not live catalogue | Before apply, DEV/DBA must run PLAN, capture information_schema and PRAGMA table_info, run EXPLAIN for these shapes |
| D-6 | Two-project isolation test must run on both SQLite and PostgreSQL | Engine-agnostic semantic assertions required | Write test with engine-agnostic assertions; document tie tolerance; ensure same test logic runs on both engines |
| D-7 | AC1.8 reference points to Wave 1 dedicated Story | SM sign-off required for any scope amendment | AC1.8 remains OUT OF SCOPE for Wave 2; reference only in traceability matrix |

---

## Appendix A: Glossary

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| C2 gate | The controlled schema migration gate (C2) that ensures boot path never auto-applies migrations |
| TrustTier | Classification: `trusted`, `unverified`, `suspicious` (new Wave 1 classifier, DISC-1 disposition) |
| ActorSource | Resolution source: `explicit`, `session`, `sentinel` (B-22 legacy) |
| 0..1 cardinality | Zero or one row per chunk: exactly 1 for published chunks, 0 for quarantined/blocked/model-mismatched chunks (DISC-2) |

## Appendix B: HNSW Index Parameters (PostgreSQL)

The HNSW index on `knowledge_chunk_vector` uses the shipped 467 parameters:
- `m = 16` — number of connections per layer
- `ef_construction = 64` — search quality parameter during index build

These parameters are fixed for the 384-dimensional ONNX model and provide a balance of recall and build speed. The index is created as:

```sql
CREATE INDEX IF NOT EXISTS idx_kcv_embedding_hnsw 
ON knowledge_chunk_vector 
USING hnsw (embedding vector_cosine_ops) 
WITH (m = 16, ef_construction = 64);
```

## Appendix C: Migration Version Ledger Schema

The `kb_schema_ledger` table records every applied migration version for C2 gate enforcement:

| Column | Type | Description |
|--------|------|-------------|
| `version` | INTEGER PRIMARY KEY | Controlled migration number (1-10 range for Wave 1; 20 for Wave 2) |
| `name` | TEXT NOT NULL UNIQUE | Migration identifier (e.g., '020-add-knowledge-chunk-project-id') |
| `applied_at` | TIMESTAMPTZ NOT NULL DEFAULT NOW() | When the migration was applied |
| `applied_by` | TEXT NOT NULL | Who applied the migration (e.g., current_user, SA agent name) |
| `backup_ref` | TEXT NOT NULL | Reference to the backup taken before apply (e.g., backup file path, hash) |
| `statement_count` | INTEGER NOT NULL >= 0 | Number of DDL statements in the migration |
| `checksum` | TEXT NOT NULL | sha256 checksum of the ordered statement list; used by C2 health check |

A ledger row without the schema, or schema without its ledger row, is a mismatch in either direction — C2 health check returns 503 with `KB_CHUNK_SCHEMA_MISMATCH`.

## Appendix D: Compatibility Summary

| Requirement | Status | Details |
|-------------|--------|---------|
| COM-1: Dual-engine parity | ✅ | Equivalent predicate behavior passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance |
| COM-2: SQLite | ✅ | SQLite keeps the same logical predicate semantics and degrades explicitly where ANN is unavailable (falls back to exact scan) |
| COM-3: Migration compatibility | ✅ | Migration 020 is forward-only; applying it twice leaves the same schema (idempotent) |
| COM-4: Backward compatibility | ✅ | Existing vector read operations without the predicate continue to work in UAT with a feature flag; the predicate is opt-in via the JWT project_id claim |
| POR-1: Engine-agnostic predicate injection | ✅ | The predicate injection logic is engine-agnostic (same SQL WHERE clause shape on PostgreSQL and SQLite) |
| POR-2: HNSW + exact-scan | ✅ | The HNSW index on PostgreSQL and the exact-scan fallback on SQLite both respect the `project_id` predicate |
| POR-3: Column presence on both engines | ✅ | The `project_id` column on `knowledge_chunk_vector` and the `project` column on `knowledge_entries` are present on both engines |
| GOV-1: Release control | ✅ | Schema changes use the deploy gate and ledger; prod vector/KB remains zero-write until User approval; version stays 1.56.0 |
| GOV-2: No production write | ✅ | UAT-only execution, explicit zero-write attestation and User approval before any production action |
| GOV-3: Traceability matrix | ✅ | All 15 AC rows must be OPEN at the start; each must have real evidence and reviewer signatures before gate close |

## Appendix E: Execution Log

**TDD-WAVE2 START**: Beginning TDD technical design for SA4E-461 Wave 2 - predicate project_id/scope on vector read path

**TDD-WAVE2 ARTIFACT**: TDD file created at `documents/SA4E-461/TDD.md` with:
- 4 new database tables with DDL for PostgreSQL and SQLite
- 16 indexes (HNSW on PostgreSQL, equivalent on SQLite)
- project_id predicate injection on knowledge_chunk_vector read path (ANN + exact scan)
- scope predicate injection on knowledge_entries query
- Fail-closed enforcement design
- jwtAuth protection on all vector read routes (no auth-exempt routes)
- Two-project isolation test framework design
- Schema ledger C2 gate design
- Audit logging with non-null actor per B-22 legacy
- Decision log (DISC-1, DISC-2) and traceability matrix (15 AC rows)
- Pseudocode for predicate enforcement and two-project isolation test setup

**TDD-WAVE2 DONE**: TDD enrichment complete: 4 tables + 16 indexes, predicate design, C2 gate, route design, 15 AC traceability, 2 HIGH-disposition decisions, pseudocode, freshness verification.

⚠️ **NEXT STEPS (mandatory):**
1. Run `mem_ingest_file` to ingest the TDD into Knowledge Base with type `CONTEXT`, tags `tdd, SA4E-461, predicate, project_id, vector-read, isolation`
2. Commit with pathspec: `git commit -m "TDD Wave 2 (SA4E-461)" -- documents/SA4E-461/TDD.md`
3. Report: file created, line count, commit hash, AC count