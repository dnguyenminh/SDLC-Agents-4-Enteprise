# Technical Design Document
## Wave 1 Grounded Chunking, Per-Chunk Embedding and Anti-Hack Hardening — SA4E-460 + SA4E-463
## Document Information
| Field | Value |
|-------|-------|
| Jira tickets | `SA4E-460` (chunking/per-chunk vectors), `SA4E-463` (anti-hack hardening) |
| D44 unit | Wave 1 — one shared design and one evidence set |
| Author / version / date | SA Agent / 1.0 / 2026-12-18 |
| Status | Draft for SM, QA, DevOps and Security review |
| Requirements | `documents/SA4E-460/BRD.md` (signed `e614e7cb`), `documents/SA4E-460/FSD.md` (signed `77af51ea`), `FSD-TECH-NOTES.md` |
| Source baseline | branch `SA4E-445`; package `1.56.0` |
| Release rule | no version bump, tag, merge, push or VSIX publication |
| Discrepancies | documents/SA4E-460/DISCREPANCY.md — 2 High findings: trust-classifier anchor and published-chunk vector cardinality |
| Roles | SA author; SM approver; DEV implementer; QA evidence; DevOps migration/backup; Security threat review |
Revision 1.0 establishes the shared Wave 1 design: schema option A, C2/B-19/B-22 closure and H6 non-exposure. Sign-off remains pending for SM, DEV, QA, DevOps and Security.
## 1. Introduction
### 1.1 Purpose and scope
This TDD turns the signed BRD/FSD into an implementable design for both stories. `SA4E-460` owns grounded chunking and one vector per chunk; `SA4E-463` consumes that chunk identity to mask, quarantine, isolate and attribute data. The implementation remains inside the existing modular monolith.
In scope:
- new `knowledge_chunk`, `knowledge_chunk_vector`, quarantine and schema-ledger storage;
- split-only chunking, complete metadata, model-space guards, idempotent replacement and independent ONNX embedding;
- B-19 masking in chunk ingest and the existing production enrich/embed path;
- B-22 actor resolution and audit/search-log attribution, including the `system` sentinel;
- C2 controlled migration, read-only boot reconciliation and health failure on drift;
- quarantine/review workflow, resource controls, API/CLI contracts and evidence design.
| Deferred | Owner | Wave 1 treatment |
|----------|-------|------------------|
| AC1.8 web ingest | `SA4E-478` (Jira 14366) | no URL/redirect/SSRF implementation; reserved test remains `T-AC1.8-DEDICATED` |
| AC4.1/AC4.2 output validation | `SA4E-462`, Wave 4 | Wave 1 supplies the labelled, delimited, hashed context contract only |
| vector read `project_id` predicate, C4/B-20 | `SA4E-461`, Wave 2 | not designed here; H6 keeps the vector read path unexposed |
| RRF fusion, rerank, query rewrite | later waves | retain existing `fuseRankedList` and RRF_K=60 |
| production KB/vector change | deployment approval | production `sa4e_db` remains zero-write |
### 1.2 Technology and principles
| Layer | Technology / evidence |
|-------|----------------------|
| TypeScript ESM | `5.5.0`, `backend/package.json:133` |
| Hono HTTP/MCP | `4.13.14`, `backend/package.json:96` |
| Node.js | `22.23.4`, `backend/package.json:108-109` |
| PostgreSQL + pgvector / SQLite | pgvector `0.8.2` shipped by Wave 0'; dual-engine parity required by AC1.9 |
| ONNX embedding | `@huggingface/transformers 4.3.1`, `backend/package.json:98` |
| Logging / tests | pino `9.14.0`; Vitest `4.1.9`, `backend/package.json:104`, `:135` |
1. Fail closed: path, masking, model, schema, isolation or audit failure writes no governed state.
2. Reuse shipped `PiiDetector`, `CredentialDetector`, `ContentMasker`, `Chunker`, `BodyExtractor`, `IsolationLayer`, `EmbeddingService` and 467 vector primitives.
3. Forward-only schema: C2 has no rollback branch; recovery is a later corrective migration.
4. One model space: measured ONNX model and 384 dimensions only; hash fallback is never a chunk vector.
5. Split, never truncate: each resulting chunk is at most 4,000 characters and preferably 512 model tokens; no source `slice`.
6. Attribute every governed event with project and non-null actor.
7. Keep TypeScript files at or below 200 lines and functions at or below 20 SLOC.
8. Verify only on `sa4e_db_uat`; production KB/vector data remains unchanged.
### 1.3 Reference map
| Concern | Source |
|---------|--------|
| 21 ACs, 16 rules, reserved test IDs and evidence paths | `documents/SA4E-460/BRD.md:473-506` |
| 42 interface contracts and API/CLI behaviour | `documents/SA4E-460/FSD.md:1041-1089` |
| logical entities and access-path indexes | `documents/SA4E-460/FSD.md:1419-1568` |
| normative governed pipeline | `documents/SA4E-460/FSD.md:1636-1755` |
| isolation H1–H6 | `documents/SA4E-460/FSD.md:1802-1829` |
| current one-vector invariant | `backend/src/modules/memory/schema/tables.ts:50-68` |
| current boot mutation path | `backend/src/modules/memory/memory-db-bootstrap.ts:40-42`, `:72-97` |
## 2. System Architecture
### 2.1 Overview
Wave 1 adds four bounded capabilities inside `backend/src/modules/memory`: governed ingestion, chunk/vector persistence, quarantine/audit, and controlled schema reconciliation. It adds no service, broker or runtime dependency.
![Wave 1 technical design](diagrams/wave1-technical-design.png)
*[Edit in draw.io](diagrams/wave1-technical-design.drawio)*
| Diagram | Image | Editable source | Ownership |
|---------|-------|-----------------|-----------|
| Wave 1 technical design | [wave1-technical-design.png](diagrams/wave1-technical-design.png) | [wave1-technical-design.drawio](diagrams/wave1-technical-design.drawio) | SA — new in this TDD |
| Signed system context | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) | TA — referenced, not modified |
| Signed activity sequence | [sequence.png](diagrams/sequence.png) | [sequence.drawio](diagrams/sequence.drawio) | TA — referenced, not modified |
| Signed state model | [state.png](diagrams/state.png) | [state.drawio](diagrams/state.drawio) | TA — referenced, not modified |
**Binding H6 invariant:** Wave 1 populates and governs chunk vectors, but no route may score them. Exposing the vector read path would invalidate the AC4.6 non-exposure branch and pull C4/B-20 into Wave 1.
### 2.2 Components
| Component | Responsibility | State | Primary location |
|-----------|----------------|-------|------------------|
| Governed ingest orchestrator | enforces path → read/convert → mask → classify → chunk → embed → guard → persist → audit | new, thin | `modules/memory/chunking/GovernedChunkIngest.ts` |
| Strict masking adapter | runs shipped detectors/masker; fail closed; returns masked body and finding count | new adapter | `modules/memory/security/GovernedMasker.ts` |
| Trust/quarantine service | assigns `trusted/unverified/suspicious`; holds and reviews targets | new | `modules/memory/security/QuarantineService.ts` |
| KB chunker | heading-aware split; 512-token preferred, 4,000-character ceiling; overlap zero | extend shipped `Chunker` | `engine/parsers/embedding/chunker.ts:14-71` |
| AST body adapter | reuses `BodyExtractor` for code sources | new adapter | `modules/memory/chunking/AstBodyChunkSource.ts` |
| Chunk vector writer | validates provenance; writes one vector per chunk; marks reindex needs | new sibling | `modules/memory/vector/chunk/ChunkVectorWriter.ts` |
| Chunk vector store | read-only counters and Wave 2 handoff anchors; no search method | new sibling | `modules/memory/vector/chunk/ChunkVectorStore.ts` |
| Actor resolver | explicit → session → `system` sentinel; records `actor_source` | new | `modules/memory/security/ActorResolver.ts` |
| Governed audit writer | actor-attributed audit/search rows in the state-change transaction | new | `modules/memory/security/GovernedAuditWriter.ts` |
| Migration 010 | creates chunk/quarantine/ledger schema; additive audit/search columns | new | `migrations/010-add-knowledge-chunk.ts` |
| Schema reconciler | compares live schema and ledger; PASS/FAIL; never mutates | new | `migrations/chunk/ChunkSchemaReconciler.ts` |
| Operational routes | stats/health, quarantine/review and audit read | new | `server/routes/kb-chunk-routes.ts`, `kb-quarantine-routes.ts`, `kb-audit-routes.ts` |
| C2 CLI | plan/apply/verify with target, write and backup guards | new | `scripts/kb-chunk-store/` |
### 2.3 Governed flow
| Step | Rule | Failure outcome |
|------|------|-----------------|
| 1 resolve source | existing allowlisted-root resolver runs before read | `KB_PATH_OUTSIDE_ALLOWED_ROOT`; zero read/write |
| 2 read/convert | existing reader/converter; structured argv; 30 s conversion timeout | zero write |
| 3 detect | `PiiDetector` and `CredentialDetector`; detector errors propagate | `KB_MASKING_FAILED` |
| 4 mask | `ContentMasker`; store and embed only masked body | raw body discarded |
| 5 classify | trust tier/provenance; suspicious content is held | quarantine + audit; no searchable chunk/vector |
| 6 split | heading hierarchy, then token/character budget; overlap zero | whole set aborted |
| 7 embed | one local ONNX call per masked chunk; independent of LLM health | one retry, then whole set aborted |
| 8 guard | dimensions 384, backend `onnx`, active model, uniform corpus model space | quarantine; zero vector writes |
| 9 persist | chunks, vectors and audit in one transaction; UPSERT by `(entry_id, chunk_index)` / `chunk_id` | transaction rollback |
| 10 respond | counts, model verdicts, actor and quarantine totals | no partial state |
The existing entry-level path remains a separate one-row-per-entry vector. The new path does not mutate or reinterpret `knowledge_vectors`.
### 2.4 B-19 call-site map
Normative order: `detect → mask → embed → persist`.
| Call site | Current state | Required change |
|-----------|---------------|------------------|
| `dispatchers/crud-ingest.ts:87` | raw summary-plus-content concatenation is sliced to 4,000 characters and enqueued | remove slicing; mask first; route masked content into the governed chunk path |
| `dispatchers/crud-ingest-file.ts:111` | raw file text is sliced to 4,000 characters and enqueued | remove slicing; mask first; use the same governed path |
| `task-queue/code-summary.ts:120` | production vector task embeds `payload.text` directly | mask before `generateEmbeddingDetailed`; the task payload must not contain a raw secret |
| `vector/vector-writer.ts:103-120` | persists the 467 entry-level vector and provenance | accept only masked text for provenance hashing and persistence |
| search-log writer | no production INSERT exists | insert masked query, result count, project, scope and actor |
| memory-audit writer | operation/entry/session only | add project, actor and actor_source; write in the governed transaction |
### 2.5 B-22 actor flow
| Input | Actor | `actor_source` |
|-------|-------|----------------|
| explicit `actor` | validated explicit value | `explicit` |
| no explicit actor, session principal exists | session principal | `session` |
| no explicit actor and no session principal | `system` | `sentinel` |
The sentinel is non-null, visible and auditable; the row is never dropped. It applies to valid background paths such as drain, reindex and CLI and is not a hidden default.
### 2.6 Communication and deployment
| From | To | Pattern | Wave 1 rule |
|------|----|---------|-------------|
| MCP/HTTP caller | memory dispatcher | synchronous JSON | JWT/session principal; project from session |
| governed ingest | local ONNX | in-process async | no LLM-health dependency; same index/query model |
| governed ingest | PostgreSQL/SQLite | DB-adapter transaction | chunks, vectors and audit are all-or-nothing |
| CLI | UAT PostgreSQL | controlled DB connection | target/write/backup guards; exit 0/1/2 |
| health route | reconciler | read-only queries | mismatch returns HTTP 503 |
| vector read path | HTTP/MCP routes | none in Wave 1 | H6: no caller and no registered search route |
The production topology does not change. The backend container, port and extension are unchanged; only UAT receives verification data.
## 3. API and CLI Design
### 3.1 Conventions and inventory
- HTTP routes mount under `/api/v1` and use `jwtAuth`; route groups register in `backend/src/server/HttpRouteRegistrar-routes.ts:55-67`.
- Success envelope: `{ "data": { "status": "ok" }, "error": null }`; failure: `{ "data": null, "error": { "code": "KB_MASKING_FAILED", "message": "Governed masking failed; no content was persisted." } }`, matching `server/routes/kb-vector-routes.ts:29-45`.
- MCP tools keep their current string/JSON-string return shape to avoid breaking callers; structured fields are embedded in that string.
- `project_id` comes from authenticated project context. A conflicting explicit project is refused.
- `Authorization: Bearer <jwt>` is required for HTTP; the MCP session carries the principal.
- Project reads use bounded limit/cursor semantics. No route exposes another project's rows.
| # | Transport / method | Path or tool | Purpose | Authorization |
|---|-------------------|--------------|---------|---------------|
| 1 | MCP call | `mem_ingest_file` | governed file ingest and per-chunk response | write principal + project |
| 2 | MCP call | `mem_ingest` | governed inline ingest | write principal + project |
| 3 | MCP call | `mem_search` | BM25/graph search with optional chunk detail | read principal + project |
| 4 | MCP call | `mem_get` | entry retrieval with chunk metadata | read principal + project |
| 5 | HTTP GET | `/api/v1/kb/vector/stats` | entry-vector plus chunk counters | project reader |
| 6 | HTTP GET | `/api/v1/kb/vector/health` | ANN liveness plus C2 verdict | project reader |
| 7 | HTTP GET | `/api/v1/kb/chunk/stats` | chunk/vector/quarantine counters | project reader |
| 8 | HTTP GET | `/api/v1/kb/chunk/health` | schema/cardinality/model verdict | project reader |
| 9 | HTTP GET | `/api/v1/kb/quarantine` | list held entries/chunks | project reader |
| 10 | HTTP POST | `/api/v1/kb/quarantine/:quarantineId/review` | promote or dismiss | `KB_PROMOTE` |
| 11 | HTTP GET | `/api/v1/kb/audit` | project-scoped actor audit | project reader |
| 12 | CLI | `npm run kb:chunk:migrate:plan` | read-only drift/statement plan | local operator |
| 13 | CLI | `npm run kb:chunk:migrate:apply` | controlled 009/010 reconciliation | operator + guards |
| 14 | CLI | `npm run kb:chunk:migrate:verify` | read-only live/ledger verdict | local operator |
### 3.2 Governed ingest
`mem_ingest_file` fields:
| Field | Type | Required | Rule |
|-------|------|----------|------|
| `file_path` | string | yes | non-empty; real path inside an allowed root |
| `scope` | string | no | `USER`, `WORKSPACE`, `PROJECT`, `SHARED`; default `PROJECT` |
| `type` | string | no | default `CONTEXT` |
| `user_id` | string | no | defaults to session user |
| `project_id` | string | no | defaults to session project; conflict refused |
| `actor` | string | no | explicit B-22 actor |
| `tags` | string or string[] | no | normalized to existing comma-separated form |
| `content_base64` | string | no | inline branch; still passes every governed gate |
| `base_dir` | string | no | resolved through multi-worktree resolver |
Successful payload:
```json
{"ok":true,"entry_id":41287,"chunks_created":37,"vectors_written":37,"chunks_quarantined":0,"chunks_blocked":0,"chunks_skipped_model_mismatch":0,"masking_applied":true,"masked_findings":12,"llm_health":"unavailable","project_id":"SA4E-460","actor":"agent:ta-agent","actor_source":"explicit"}
```
Failure payload:
```json
{"ok":false,"error_code":"KB_MASKING_FAILED","message":"The governed masking step failed; no content was persisted.","project_id":"SA4E-460","actor":"agent:ta-agent","actor_source":"explicit"}
```
| Error code | HTTP | Condition |
|------------|------|-----------|
| `KB_INGEST_FILE_PATH_REQUIRED` | 400 | path missing/empty |
| `KB_PATH_OUTSIDE_ALLOWED_ROOT` | 403 | resolved path escapes allowlisted roots |
| `KB_INGEST_FILE_UNREADABLE` | 422 | source cannot be read |
| `KB_INGEST_FILE_UNCONVERTIBLE` | 422 | converter rejects format |
| `KB_INGEST_FILE_TOO_LARGE` | 413 | source exceeds configured limit |
| `KB_INGEST_CONVERSION_TIMEOUT` | 504 | conversion exceeds 30,000 ms |
| `KB_MASKING_FAILED` | 500 | detection/masking failed; fail closed |
| `KB_CHUNK_MODEL_MISMATCH` | 409 | model/dimension/backend guard failed; zero vector writes |
| `KB_CHUNK_SCHEMA_MISMATCH` | 409 | live schema differs from ledger |
| `KB_AUDIT_WRITE_FAILED` | 500 | attributable audit row failed; transaction aborted |
### 3.3 Search and get
`mem_search` retains `query`, `limit`, `scope`, `tier`, `type`, `tags`, `module` and `source_prefix`; it adds `detail: boolean` and `actor: string`.
| Rule | Value |
|------|-------|
| query | required, 1–2,000 characters |
| limit | 1–50, default 10 |
| scope | one of four scopes or `all` |
| isolation | fail closed when scope/project predicate cannot be built |
| detail | returns chunk id, source, heading, index, token count, hash, type, tier, scope and project |
| log | exactly one masked `search_log` row per completed search |
| audit | exactly one `SEARCH` row with non-null project and actor |
`mem_get` accepts `{ "id": 41287, "actor": "agent:qa-agent" }`; it keeps the entry payload and adds `chunks` when metadata exists. `KB_ENTRY_NOT_FOUND` is 404; `KB_ISOLATION_FILTER_UNAVAILABLE` and `KB_AUDIT_WRITE_FAILED` fail closed with 500. The read path stays BM25/lexical plus graph fallback and never calls `VectorSearchService`, currently imported only by `vector/__tests__/vector-search.test.ts` and `kb-ann-search.it.test.ts`.
### 3.4 Operational HTTP contracts
`GET /api/v1/kb/chunk/stats` returns:
```json
{"data":{"project_id":"SA4E-460","chunks":14820,"chunk_vectors":14820,"entries_with_chunks":412,"distinct_models":1,"dimension_mismatches":0,"needs_reindex":0,"quarantined":0,"blocked":0,"missing_metadata_fields":0,"orphan_vectors":0},"error":null}
```
Query parameters: `project_id` (optional; defaults to caller's project) and `limit` (default 100, maximum 1,000). Counter queries are read-only and project-scoped.
`GET /api/v1/kb/chunk/health` returns:
```json
{"data":{"status":"healthy","schema":{"ledger_version":10,"live_version":10,"reconciled":true,"verdict":"PASS"},"checks":{"chunk_table_present":true,"chunk_vector_table_present":true,"quarantine_table_present":true,"ledger_row_present":true,"boot_path_is_read_only":true,"cardinality_ok":true,"model_space_uniform":true},"counters":{"chunks_without_vector":0,"vectors_without_chunk":0,"dimension_mismatches":0,"distinct_models":1}},"error":null}
```
A mismatch returns HTTP 503, `status=unhealthy`, `verdict=FAIL` and `reason_code=KB_CHUNK_SCHEMA_MISMATCH` inside `data.schema`; the envelope's `error` remains null because the health verdict is the payload. Vector stats/health gain the same chunk counters and C2 `schema` object; they never score a vector.
### 3.5 Quarantine and audit
`GET /api/v1/kb/quarantine?state=quarantined&project_id=SA4E-460&limit=50`
| Parameter | Rule |
|-----------|------|
| `state` | optional `quarantined` or `blocked` |
| `project_id` | optional; defaults to caller's project; cross-project request refused |
| `limit` | default 50, maximum 500 |
`POST /api/v1/kb/quarantine/5512/review`
```json
{"resolution":"promoted","actor":"agent:security-agent","note":"Reviewed; the content is a legitimate operational runbook."}
```
`resolution` is `promoted` or `dismissed`. Promotion re-runs the whole governed pipeline from masking; it never inserts a chunk directly. Dismissal leaves the target out of the index. Every transition writes `PROMOTE` or `DISMISS` with the reviewer actor.
| Error code | HTTP | Condition |
|------------|------|-----------|
| `KB_QUARANTINE_NOT_FOUND` | 404 | no such record |
| `KB_QUARANTINE_ALREADY_REVIEWED` | 409 | resolution already recorded |
| `KB_QUARANTINE_INVALID_RESOLUTION` | 400 | unsupported resolution |
| `KB_AUDIT_WRITE_FAILED` | 500 | review audit failed; transition aborted |
| `KB_CHUNK_SCHEMA_MISMATCH` | 409 | schema is not ready |
`GET /api/v1/kb/audit?operation=INGEST_FILE&actor=agent:qa-agent&entry_id=41287&project_id=SA4E-460&limit=100&since=2026-12-18T00:00:00.000Z` returns `rows` and `count`; `details` is always redacted and the route is project-scoped.
### 3.6 C2 CLI contract
| Alias | Fixed mode | Required environment | Writes |
|-------|------------|---------------------|--------|
| `npm run kb:chunk:migrate:plan` | PLAN | none | none |
| `npm run kb:chunk:migrate:apply` | APPLY | `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_BACKUP_VERIFIED=1`; `KB_CHUNK_ALLOW_PROD=1` only for an explicitly approved prod run | migration + ledger only |
| `npm run kb:chunk:migrate:verify` | VERIFY | none | none |
| Guard | Meaning |
|-------|---------|
| `KB_CHUNK_TARGET_DB` | expected target; default and only default-writable target is `sa4e_db_uat` |
| `KB_CHUNK_ALLOW_WRITE` | exact value `1` authorizes APPLY |
| `KB_CHUNK_BACKUP_VERIFIED` | exact value `1` confirms the backup gate |
| `KB_CHUNK_ALLOW_PROD` | exact value `1`; required only when measured target is `sa4e_db` |
Exit 0 means success/reconciled, 1 means gate ran but reconciliation failed, and 2 means guard refusal with zero writes. Refusal codes are `KB_CHUNK_MODE_CONFLICT`, `KB_CHUNK_WRONG_DATABASE`, `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_LEDGER_WRITE_FAILED`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` and `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED`.
The 467 CLI remains responsible for `knowledge_vectors` only. It does not apply migration 010 or bypass the chunk gate; the two CLIs may share target/backup helpers but retain separate version ownership.
### 3.7 H6 non-exposure proof
| Exposed read surface | Actual path | Reaches vector scoring? | Proof |
|----------------------|-------------|-------------------------|-------|
| MCP `mem_search` | `dispatcher.ts:72` → `handleSearch` → `MemoryEngine.search` | no; FTS/PG lexical path | static caller + two-project runtime test |
| HTTP `POST /api/v1/memory/search` | `kb-api.ts:39-50` → same handler | no | route-level assertion |
| HTTP `POST /api/admin/search` | `admin/kb-entries.ts:17` → `searchKbEntries` | no | admin-route assertion |
| HTTP `GET /api/admin/kb/entries/:id` | `admin/kb-entries.ts:21` → entry lookup | no | route assertion |
| HTTP `GET /api/admin/kb/graph` | `admin/kb-graph.ts:16-20` | no | graph-isolation test |
| HTTP vector/chunk stats and health | `kb-vector-routes.ts:29-45` | no; counters only | response-schema assertion |
| `POST /api/engine/search` | pinned engine snapshot route | unrelated to the KB chunk-vector store | explicitly excluded from H6 |
QA must execute a source-level test proving there is no production import/caller of `VectorSearchService` or a chunk-vector search method, plus a runtime route inventory proving no exposed route reaches it. Absence of a route is not inferred from documentation.
## 4. Database Design
### 4.1 Schema decision: option A
**SA recommendation: option A — new `knowledge_chunk` and `knowledge_chunk_vector` tables, with `knowledge_vectors` unchanged at one row per entry. SM approval is required before migration 010 is applied.**
| Cost dimension | Option A — parallel chunk store | Option B — extend `knowledge_vectors` |
|----------------|---------------------------------|-------------------------------------|
| Signed 467 artefact `ac3b0db8` | preserved: corpus 14,835, `ratio_net` 9.98, `ratio_server` 19.14, recall@10 0.988 remain reproducible | invalidated: entry/chunk cardinality changes; OFF-0 through OFF-6 must be re-run on UAT |
| Shipped invariant | preserved: `knowledge_vectors.entry_id UNIQUE` at `backend/src/modules/memory/schema/tables.ts:52` | broken: uniqueness must be dropped and the 467 writer/query contract changes |
| Migration blast radius | new tables plus additive audit/search columns | alter a shipped table, index and writer used by the 467 path |
| Vector search | separate Wave 2 predicate on a new store | predicate touches the signed 467 read path |
| ANN index | separate `idx_kcv_embedding_hnsw` | entry and chunk vectors compete in one index |
| Added Wave 1 cost | new chunk writer/store, new CLI and a second HNSW index | less initial code, but higher signed-artefact and regression cost |
Option A is not free: it requires a new/extended chunk writer, chunk store, migration CLI path and provenance/reindex handling. That cost is accepted because it preserves the signed 467 behaviour and isolates C4/B-20 to Wave 2.
### 4.2 Entity invariants
| Entity | Cardinality | Key invariants |
|--------|-------------|----------------|
| `knowledge_entries` | unchanged; one document row | remains parent/document unit |
| `knowledge_vectors` | unchanged; one row per entry | `entry_id` uniqueness remains |
| `knowledge_chunk` | 1..N per entry | `(entry_id, chunk_index)` unique; masked body; project non-null; contiguous index |
| `knowledge_chunk_vector` | 0..1 per chunk | `chunk_id` PK; ONNX only; 384 dimensions; active model |
| `knowledge_quarantine` | 0..N per entry/chunk target | no searchable row while open; masked reason; review fields after resolution |
| `kb_schema_ledger` | one row per controlled version | version unique; `applied_by` and `backup_ref` non-null |
| `memory_audit` | one row per governed operation | project, actor and actor_source non-null |
| `search_log` | one row per completed search | masked query, project and actor non-null |
### 4.3 PostgreSQL DDL — migration 010
The apply preflight verifies PostgreSQL 12+, pgvector 0.8.2+, target `sa4e_db_uat`, verified backup and a read-only boot path before the transaction starts. `CREATE EXTENSION` is not part of migration 010.
```sql
CREATE TABLE IF NOT EXISTS knowledge_chunk (
  id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL, source_file_path TEXT NOT NULL, page INTEGER, heading_path TEXT NOT NULL DEFAULT '', chunk_index INTEGER NOT NULL, token_count INTEGER NOT NULL, content_hash TEXT NOT NULL, ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), type TEXT NOT NULL, tier TEXT NOT NULL, scope TEXT NOT NULL, project_id TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, trust_tier TEXT NOT NULL, quarantine_state TEXT NOT NULL DEFAULT 'none', masked BOOLEAN NOT NULL DEFAULT TRUE, body TEXT NOT NULL,
  CONSTRAINT fk_knowledge_chunk_entry FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, CONSTRAINT uq_knowledge_chunk_entry_index UNIQUE (entry_id, chunk_index), CONSTRAINT ck_knowledge_chunk_index CHECK (chunk_index >= 0), CONSTRAINT ck_knowledge_chunk_tokens CHECK (token_count > 0 AND token_count <= 512), CONSTRAINT ck_knowledge_chunk_hash CHECK (char_length(content_hash) = 64),
  CONSTRAINT ck_knowledge_chunk_scope CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED')), CONSTRAINT ck_knowledge_chunk_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CONSTRAINT ck_knowledge_chunk_trust CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CONSTRAINT ck_knowledge_chunk_quarantine CHECK (quarantine_state IN ('none', 'quarantined', 'blocked')), CONSTRAINT ck_knowledge_chunk_masked CHECK (masked)
);
CREATE TABLE IF NOT EXISTS knowledge_chunk_vector (
  chunk_id INTEGER PRIMARY KEY, embedding vector(384) NOT NULL, model TEXT NOT NULL, dimensions INTEGER NOT NULL, content_hash TEXT NOT NULL, backend_kind TEXT NOT NULL, needs_reindex BOOLEAN NOT NULL DEFAULT FALSE, provenance_source TEXT NOT NULL, provenance_confidence TEXT NOT NULL, embedded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), actor TEXT NOT NULL, actor_source TEXT NOT NULL,
  CONSTRAINT fk_knowledge_chunk_vector_chunk FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CONSTRAINT ck_knowledge_chunk_vector_dimensions CHECK (dimensions = 384), CONSTRAINT ck_knowledge_chunk_vector_backend CHECK (backend_kind = 'onnx'), CONSTRAINT ck_knowledge_chunk_vector_hash CHECK (char_length(content_hash) = 64), CONSTRAINT ck_knowledge_chunk_vector_source CHECK (provenance_source IN ('chunk_ingest', 'chunk_reembed', 'legacy_chunk_import')), CONSTRAINT ck_knowledge_chunk_vector_confidence CHECK (provenance_confidence = 'verified_recompute'), CONSTRAINT ck_knowledge_chunk_vector_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
);
CREATE TABLE IF NOT EXISTS knowledge_quarantine (
  id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL, chunk_id INTEGER, project_id TEXT NOT NULL, state TEXT NOT NULL, reason_code TEXT NOT NULL, reason_detail TEXT NOT NULL, trust_tier TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_by TEXT, reviewed_at TIMESTAMPTZ, resolution TEXT,
  CONSTRAINT fk_knowledge_quarantine_entry FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, CONSTRAINT fk_knowledge_quarantine_chunk FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CONSTRAINT ck_knowledge_quarantine_state CHECK (state IN ('quarantined', 'blocked')), CONSTRAINT ck_knowledge_quarantine_trust CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CONSTRAINT ck_knowledge_quarantine_resolution CHECK (resolution IS NULL OR resolution IN ('promoted', 'dismissed')), CONSTRAINT ck_knowledge_quarantine_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CONSTRAINT ck_knowledge_quarantine_review CHECK ((resolution IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (resolution IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS kb_schema_ledger (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL, statement_count INTEGER NOT NULL, checksum TEXT NOT NULL, CONSTRAINT ck_kb_schema_ledger_statements CHECK (statement_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_kc_entry_chunk ON knowledge_chunk(entry_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_kc_project_state ON knowledge_chunk(project_id, quarantine_state);
CREATE INDEX IF NOT EXISTS idx_kc_trust ON knowledge_chunk(trust_tier);
CREATE INDEX IF NOT EXISTS idx_kcv_model ON knowledge_chunk_vector(model);
CREATE INDEX IF NOT EXISTS idx_kcv_needs_reindex ON knowledge_chunk_vector(needs_reindex) WHERE needs_reindex;
CREATE INDEX IF NOT EXISTS idx_kcv_hash ON knowledge_chunk_vector(content_hash);
CREATE INDEX IF NOT EXISTS idx_kq_project_state ON knowledge_quarantine(project_id, state);
CREATE INDEX IF NOT EXISTS idx_kq_entry_state ON knowledge_quarantine(entry_id, state);
CREATE INDEX IF NOT EXISTS idx_memory_audit_project_created ON memory_audit(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_log_project_created ON search_log(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kcv_embedding_hnsw ON knowledge_chunk_vector USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
```
The HNSW statement uses the shipped 467 parameters (`m=16`, `ef_construction=64`). Migration 010 initially runs against an empty chunk table, so DEV rebuilds/reindexes it only after the controlled UAT corpus load and before PT-01. This is a DBA operation under the same backup/prod guards, never a boot action.

### 4.4 SQLite DDL — business-result parity
SQLite stores the same logical attributes and constraints. Only vector representation differs: SQLite has no pgvector/HNSW and uses a BLOB plus exact scan.
```sql
CREATE TABLE IF NOT EXISTS knowledge_chunk (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL, source_file_path TEXT NOT NULL, page INTEGER, heading_path TEXT NOT NULL DEFAULT '', chunk_index INTEGER NOT NULL, token_count INTEGER NOT NULL, content_hash TEXT NOT NULL, ingested_at TEXT NOT NULL DEFAULT (datetime('now')), type TEXT NOT NULL, tier TEXT NOT NULL, scope TEXT NOT NULL, project_id TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, trust_tier TEXT NOT NULL, quarantine_state TEXT NOT NULL DEFAULT 'none', masked INTEGER NOT NULL DEFAULT 1, body TEXT NOT NULL,
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, UNIQUE(entry_id, chunk_index), CHECK (chunk_index >= 0), CHECK (token_count > 0 AND token_count <= 512), CHECK (length(content_hash) = 64), CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED')), CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CHECK (quarantine_state IN ('none', 'quarantined', 'blocked')), CHECK (masked = 1)
);
CREATE TABLE IF NOT EXISTS knowledge_chunk_vector (
  chunk_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL, model TEXT NOT NULL, dimensions INTEGER NOT NULL, content_hash TEXT NOT NULL, backend_kind TEXT NOT NULL, needs_reindex INTEGER NOT NULL DEFAULT 0, provenance_source TEXT NOT NULL, provenance_confidence TEXT NOT NULL, embedded_at TEXT NOT NULL DEFAULT (datetime('now')), actor TEXT NOT NULL, actor_source TEXT NOT NULL,
  FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CHECK (dimensions = 384), CHECK (backend_kind = 'onnx'), CHECK (length(content_hash) = 64), CHECK (provenance_source IN ('chunk_ingest', 'chunk_reembed', 'legacy_chunk_import')), CHECK (provenance_confidence = 'verified_recompute'), CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
);
CREATE TABLE IF NOT EXISTS knowledge_quarantine (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL, chunk_id INTEGER, project_id TEXT NOT NULL, state TEXT NOT NULL, reason_code TEXT NOT NULL, reason_detail TEXT NOT NULL, trust_tier TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), reviewed_by TEXT, reviewed_at TEXT, resolution TEXT,
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CHECK (state IN ('quarantined', 'blocked')), CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CHECK (resolution IS NULL OR resolution IN ('promoted', 'dismissed')), CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CHECK ((resolution IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (resolution IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS kb_schema_ledger (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL DEFAULT (datetime('now')), applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL, statement_count INTEGER NOT NULL, checksum TEXT NOT NULL, CHECK (statement_count >= 0)
);
CREATE INDEX IF NOT EXISTS idx_kc_entry_chunk ON knowledge_chunk(entry_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_kc_project_state ON knowledge_chunk(project_id, quarantine_state);
CREATE INDEX IF NOT EXISTS idx_kcv_model ON knowledge_chunk_vector(model);
CREATE INDEX IF NOT EXISTS idx_kcv_needs_reindex ON knowledge_chunk_vector(needs_reindex) WHERE needs_reindex = 1;
CREATE INDEX IF NOT EXISTS idx_kq_project_state ON knowledge_quarantine(project_id, state);
```

### 4.5 Additive B-22 columns
Historical rows are labelled, not deleted. Existing rows receive the visible sentinel and a `legacy` project when their project cannot be derived.
```sql
-- PostgreSQL
ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS actor TEXT NOT NULL DEFAULT 'system';
ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS actor_source TEXT NOT NULL DEFAULT 'sentinel';
UPDATE memory_audit SET project_id = COALESCE((SELECT ke.project_id FROM knowledge_entries ke WHERE ke.id = memory_audit.entry_id), 'legacy');
ALTER TABLE search_log ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE search_log ADD COLUMN IF NOT EXISTS actor TEXT NOT NULL DEFAULT 'system';
ALTER TABLE search_log ADD COLUMN IF NOT EXISTS actor_source TEXT NOT NULL DEFAULT 'sentinel';
ALTER TABLE search_log ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'PROJECT';
ALTER TABLE search_log ADD COLUMN IF NOT EXISTS entry_id INTEGER;
```
```sql
-- SQLite: column existence is probed with PRAGMA table_info before ALTER.
ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system';
ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel';
ALTER TABLE search_log ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE search_log ADD COLUMN actor TEXT NOT NULL DEFAULT 'system';
ALTER TABLE search_log ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel';
ALTER TABLE search_log ADD COLUMN scope TEXT NOT NULL DEFAULT 'PROJECT';
ALTER TABLE search_log ADD COLUMN entry_id INTEGER;
```
The SQLite runner follows the idempotent column-probe pattern at `backend/src/modules/memory/migrations/009-pending-task-backlog.ts:63-75`; PostgreSQL uses `ADD COLUMN IF NOT EXISTS`.

### 4.6 Migration 010 and C2 execution
| Order | Artefact / action | Owner | Transaction | Rollback |
|-------|-------------------|-------|-------------|----------|
| 1 | `010-add-knowledge-chunk.ts` orchestrator | DEV | one controlled transaction per version | none |
| 2 | `010-add-knowledge-chunk-ddl.ts` engine statements | DEV | same transaction | none |
| 3 | ledger create plus version row | DEV | same transaction as version schema | none |
| 4 | migration 009 reconciliation | DEV | controlled; records verified 009 row | none |
| 5 | migration 010 schema plus ledger row | DEV | same transaction | none |
| 6 | read-only boot reconciliation | DEV | no schema-mutating transaction | n/a |
| 7 | post-load HNSW reindex in UAT | DEV + DevOps | DBA operation outside boot | forward-only |
C2 sequence: resolve mode/measured/expected target; refuse prod unless `KB_CHUNK_ALLOW_PROD=1`; require write and backup guards; verify boot has no 009/010 call; verify PostgreSQL/pgvector prerequisites; execute idempotent statements and write the ledger row in one transaction; reconcile live schema against ledger; on failure roll back that version and return 1 or 2.
`backend/src/modules/memory/memory-db-bootstrap.ts:40-42` currently calls `runVersionedMigrations()` at boot, and `:94-96` invokes migration 009 with a non-fatal warning. DEV removes the 009 invocation, does not add a 010 invocation, and replaces them with read-only reconciliation. A mismatch marks the memory module not-ready; `/health` and chunk health return 503. The process may remain up to expose diagnostics, but chunk ingest is disabled.
`backend/src/modules/memory/MigrationRunner.ts:16-31` currently registers versions 1–2 and is not the production caller. The refactor keeps legacy `run()` behaviour for its tests and adds an explicit controlled-only registry for versions 9 and 10; the default/boot path cannot invoke those entries.
Ledger fields are: `version` (controlled migration number; 9 and 10 are owned by this Wave), `name`, `applied_at`, non-null `applied_by`, non-null `backup_ref`, `statement_count`, and sha256 `checksum` of the ordered statement list.
A ledger row without the schema, or schema without its ledger row, is a mismatch in either direction.
### 4.7 Query patterns and index rationale
| Operation | Query shape | Supporting index | Expected plan |
|-----------|-------------|-----------------|---------------|
| chunks of one entry | `WHERE entry_id=? ORDER BY chunk_index` | `uq_knowledge_chunk_entry_index` | unique index scan |
| vector of one chunk | `WHERE chunk_id=?` | vector primary key | point lookup |
| model-space guard | `SELECT DISTINCT model ... WHERE needs_reindex=false` | `idx_kcv_model` | index-only scan |
| reindex sweep | `WHERE needs_reindex=true` | partial `idx_kcv_needs_reindex` | selective scan |
| quarantine list | `WHERE project_id=? AND state=?` | `idx_kq_project_state` | bounded filter |
| audit read | `WHERE project_id=? AND created_at>=? ORDER BY created_at DESC` | `idx_memory_audit_project_created` | descending bounded scan |
| search-log read | `WHERE project_id=? AND created_at>=?` | `idx_search_log_project_created` | descending bounded scan |
**Database verification status:** no live database MCP capability was available in the design session. DDL was validated against repository schema/migration sources, not the live `sa4e_db_uat` catalogue. Before apply, DEV/DBA must run PLAN, capture `information_schema` and `PRAGMA table_info` output, and run `EXPLAIN` for these shapes. Affected QA gates remain open until that evidence exists.
### 4.8 Capacity estimate
The signed production measurement lists 35,138 `knowledge_entries`; the 467 corpus lists 14,835 vectors. Average chunks per entry is not yet measured. For planning only, 5–30 chunks per entry yields approximately 176k–1.05m chunk rows and 0.6–3.7 GB of vector/metadata storage with 384 float32 values plus indexes. UAT measurement replaces this estimate before production capacity approval.
## 5. Class and Module Design
### 5.1 Package structure
```text
backend/src/modules/memory/
├── chunking/{GovernedChunkIngest.ts,KbChunkingService.ts,AstBodyChunkSource.ts,ChunkMetadata.ts}
├── security/{GovernedMasker.ts,TrustTierClassifier.ts,QuarantineService.ts,ActorResolver.ts,GovernedAuditWriter.ts}
├── vector/chunk/{ChunkVectorWriter.ts,ChunkVectorStore.ts,ChunkModelSpaceGuard.ts}
├── migrations/{010-add-knowledge-chunk.ts,010-add-knowledge-chunk-ddl.ts,chunk/ChunkSchemaReconciler.ts}
└── ../../server/routes/{kb-chunk-routes.ts,kb-quarantine-routes.ts,kb-audit-routes.ts}
backend/scripts/kb-chunk-store/{migrate-chunks.mjs,verify-chunks.mjs}
```
Each file stays at or below 200 lines; orchestration is split by responsibility.

### 5.2 Key interfaces and types
| Interface | Contract |
|-----------|----------|
| `GovernedChunkIngest` | `ingest(input): Promise<GovernedIngestResult>` |
| `KbChunkingService` | `split(input): Promise<ChunkSet>` |
| `GovernedMasker` | `maskForStorage(rawText): Promise<MaskResult>` |
| `TrustTierClassifier` | `classify(input): TrustDecision` |
| `QuarantineService` | `hold(input)` and `review(id, resolution, actor)` |
| `ChunkVectorWriter` | `writeBatch(chunks, vectors, actor)` |
| `ActorResolver` | `resolve(explicit?, session?): Actor` |
| `ChunkSchemaReconciler` | `reconcile(): Promise<SchemaVerdict>` |
| Type | Values / fields |
|------|-----------------|
| `TrustTier` | `trusted`, `unverified`, `suspicious` |
| `QuarantineState` | `none`, `quarantined`, `blocked` |
| `ActorSource` | `explicit`, `session`, `sentinel` |
| `Actor` | readonly `actor`, `actorSource` |
| `ChunkMetadata` | source path, page, heading path, chunk index, token count, content hash, ingested time, type, tier, scope, project id |
### 5.3 Implementation rules
**`GovernedMasker`**
- Inject the shipped `PiiDetector`, `CredentialDetector` and `ContentMasker` instances.
- Detection exceptions propagate; the read-oriented `detectSafe()` behaviour at `masking/MaskingMiddleware.ts:122-124` is unacceptable on a write path.
- Do not add detector patterns or expose ADMIN reveal semantics.
- Return `{ maskedText, findings, maskedPatternTypes }`; callers never receive the raw body after the gate.
**`KbChunkingService`**
- Reuse `Chunker` at `backend/src/engine/parsers/embedding/chunker.ts:14-71`.
- Construct with overlap 0, preferred `maxTokens=512`, hard `maxChars=4000`.
- Extend `Chunker` with an injectable token counter and optional character ceiling; existing callers remain compatible.
- Use the same Hugging Face tokenizer/model as ONNX. Tokenizer failure is `KB_CHUNKING_FAILED`; no incompatible fallback count.
- A single token longer than 4,000 characters is fragmented without dropping characters; no operation uses `slice` to truncate the document.
**`AstBodyChunkSource`**
- `BodyExtractor` is a production caller for supported code: parse through the existing grammar registry, extract eligible symbol bodies, send normalized bodies to `Chunker`.
- Markdown/plain text goes directly to `Chunker`; absence of a code AST is not an error.
- Never store raw code separately; only masked chunk bodies reach the database.
**`ChunkVectorWriter`**
- Embed all chunks first, validate all vectors, then open the write transaction.
- Reject non-`onnx`, non-384, missing model or corpus mismatch before the first INSERT.
- UPSERT by `chunk_id`; provenance `content_hash` comes from masked chunk text.
- A failed vector write rolls back chunk and audit rows.
### 5.4 Dependency injection and errors
| Dependency | Provided by | Lifetime |
|-------------|-------------|----------|
| `DatabaseAdapter` | existing memory module adapter | module singleton |
| `EmbeddingService` | `EmbeddingService.getInstance()` | process singleton; independent of LLM health |
| detectors/masker | existing masking module | singleton |
| actor/trust/writer/audit services | new memory security/chunk modules | singleton |
| `ChunkSchemaReconciler` | migration module | request/CLI scoped |
The chunk path must not query LLM health. `LLMInitializer.ts:41-50`, `:80-84` currently couples `setEmbeddingAvailable(true)` to a successful LLM probe; DEV separates embedding availability from LLM availability for AC1.5.
| Error | Result | Retry | State effect |
|-------|--------|-------|--------------|
| `KbChunkValidationError` | 400/413 | no | none |
| `KbMaskingError` | 500 `KB_MASKING_FAILED` | no | none; raw text discarded |
| `KbChunkingError` | 422 `KB_CHUNKING_FAILED` | no | none |
| `KbChunkEmbeddingError` | 503/500 | one | none |
| `KbChunkModelMismatchError` | 409 `KB_CHUNK_MODEL_MISMATCH` | no after reindex | quarantine + audit only |
| `KbSchemaMismatchError` | 409/503 `KB_CHUNK_SCHEMA_MISMATCH` | no | none |
| `KbAuditWriteError` | 500 `KB_AUDIT_WRITE_FAILED` | no | transaction rollback |
| `KbQuarantineError` | 400/404/409 | no | transition rollback |
Errors carry stable `code`, safe `message`, `projectId`, `actor`, `actorSource` and optional entry/chunk ids. Raw exception messages are not returned.
## 6. Integration Design
### 6.1 Inventory and policies
| Integration | Direction / protocol | Timeout / retry | Failure / fallback |
|-------------|----------------------|----------------|-------------------|
| ONNX embedding runtime | in-process typed API | model load 60 s/one retry; batch 120 s/one transient retry | abort set; hash fallback forbidden for publishable chunk vectors |
| PostgreSQL/pgvector | in-process DB adapter | pool/driver timeout; idempotent caller retry | transaction rollback; no partial chunks |
| SQLite | in-process DB adapter | pool/driver timeout; idempotent caller retry | transaction rollback; exact scan, business parity only |
| source converter | child process, structured argv | 30 s/no retry | abort; no fallback |
| JWT/session principal | inbound HTTP/MCP context | request timeout | missing scope fails closed; sentinel only for a valid background actor path |
| DB transaction | pool/driver timeout | caller retries idempotently | existing pool behaviour |
| quarantine review | normal request timeout | no retry | transaction rollback |
The hash backend may serve unrelated legacy code, but a hash result can never be written to `knowledge_chunk_vector`.

### 6.2 Transaction boundaries
1. **Ingest:** resolve and mask before the transaction; embed and guard before the transaction; insert chunks, vectors and audit in one transaction.
2. **Re-ingest:** delete old graph nodes/tasks, then old entry/chunks/vectors child-first, then insert the new set in one project-scoped transaction.
3. **Quarantine review:** read/lock the open record, validate resolution, audit and update in one transaction.
4. **Migration:** DDL and the matching ledger row are one transaction per version.
The signed TA sequence remains authoritative. There is no branch around B-19, model-space or schema gates. A quarantine branch writes only a masked hold and audit evidence; it never creates a searchable vector.
## 7. Security Design
### 7.1 Roles and authorization
| Role | Permitted | Forbidden |
|------|-----------|----------|
| Knowledge curator | ingest into an authorized project; read visible project data | apply schema; review quarantine; cross-project read |
| KB consumer | BM25/graph retrieval in visible scopes | ingest; read another project's quarantine/audit; reach chunk-vector search |
| Reviewer / Security | `KB_PROMOTE`; list/review project quarantine; read project audit | apply migration; bypass masking |
| DBA / platform operator | run controlled PLAN/APPLY/VERIFY; read health | ingest content; bypass masking; delete audit |
| Application boot | read schema and ledger | mutate schema or apply 009/010 |
All new HTTP routes use `jwtAuth`. Quarantine review additionally requires the existing `KB_PROMOTE` permission. A body `actor` is attribution, never authority; authority comes from the authenticated principal.
### 7.2 B-19 pre-embed masking gate
**Invariant:** no raw secret has a reachable path from source text into `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, semantic cache or audit log.
| Obligation | Design |
|-------------|--------|
| Primitive identity | inject shipped `PiiDetector`, `CredentialDetector`, `ContentMasker`; tests assert class identity |
| Mandatory order | `detect → mask → embed → persist`; no caller supplies a pre-built vector to the chunk writer |
| Failure mode | fail closed; abort set; discard raw body |
| Stored body | only masked body text is stored in `knowledge_chunk.body` |
| Search query | mask before `search_log.query` |
| Audit details | counts, verdicts and reason codes only; never content |
| Cache | no chunk/vector payload is written to semantic cache; any later cache is downstream of masking |
| Existing entry vector | the 467 `knowledge_vectors` path is masked before payload/provenance hash |
| Proof | scan five surfaces and compare mask timestamp with first embed timestamp |
Current production gaps are confirmed at `dispatchers/crud-ingest.ts:87`, `dispatchers/crud-ingest-file.ts:111` and `task-queue/code-summary.ts:120`.
### 7.3 B-22 actor-attributed audit
Every governed operation writes exactly one `memory_audit` row in the same transaction as its state change.
| Attribute | Rule |
|-----------|------|
| `operation` | `INGEST`, `INGEST_FILE`, `SEARCH`, `CONTEXT_BUILD`, `ANSWER`, `CITATION`, `QUARANTINE`, `PROMOTE`, `DISMISS`, `BLOCK`, `REINDEX` |
| `entry_id` | nullable only for a project-level operation |
| `chunk_id` | in details or a future additive column; never substitutes for entry/project attribution |
| `project_id` | non-null |
| `actor` | non-null |
| `actor_source` | `explicit`, `session` or `sentinel` |
| `session_id` | nullable when no session exists |
| `details` | structured, redacted, no raw content or secret |
Required call sites: `INGEST` at `dispatchers/crud-ingest.ts:51`; `INGEST_FILE` at `crud-ingest-file.ts:127`; `SEARCH` at `dispatchers/search.ts:33`; `CONTEXT_BUILD` in the grounded context builder; `ANSWER`/`CITATION` by Wave 4 `SA4E-462` using this enum/sink; quarantine/review/reindex in their services; migration PLAN/APPLY/VERIFY in the C2 CLI. `system` plus `sentinel` is a truthful branch; QA tests both a real principal and sentinel.
### 7.4 Tenant isolation and H1–H6 handoff
| Obligation | Owner | Wave 1 result |
|------------|-------|--------------|
| H1 — chunk store and project id on every row | Wave 1 | delivered by schema and writer |
| H2 — reusable isolation predicate builder | Wave 1 | `IsolationLayer.ts:23-55` remains the source |
| H3 — ANN and exact candidate paths identified | Wave 1 | `vector-store.ts:126-150`, `:186-195` are Wave 2 anchors |
| H4 — two-project fixture | Wave 1 | delivered in integration test |
| H5 — BM25/graph closed, vector handed off | Wave 1 | evidence records two branches separately |
| H6 — no exposed route reaches vector read path | Wave 1 | binding release constraint |
**AC4.6 wording:** `SIGNED (BM25+graph + non-exposure) — vector branch CARRIED TO WAVE 2 (C4/B-20)`. It is not a full vector-isolation pass. Wave 2 owns the mandatory vector read predicate; Wave 1 must not implement it early.
Fail-closed isolation rules: unknown scope/project makes the predicate `1=0`; a cross-project entry read is refused, not silently filtered; writes carry caller project/scope; `knowledge_chunk.project_id` is mandatory and participates in every future read predicate.
### 7.5 Trust tier and quarantine
| Trust tier | Decision rule | Searchable? |
|------------|---------------|-------------|
| `trusted` | resolved project-file source inside allowed root and no suspicious signal | yes after all gates |
| `unverified` | inline content or user-upload source whose provenance cannot be verified | no; quarantine |
| `suspicious` | credential/script/redirect/injection signal from ingress gate | no; blocked |
The existing `MaskingMiddleware.classifyEntry` at `masking/MaskingMiddleware.ts:108-114` returns sensitivity (`PUBLIC/INTERNAL/RESTRICTED`), not FSD trust tier. Therefore this TDD resolves Q3 with a separate pure `TrustTierClassifier`; it does not reinterpret the existing enum or rewrite masking primitives.
Quarantine storage is a dedicated `knowledge_quarantine` side table plus denormalized `knowledge_chunk.quarantine_state`:
- an entry held before chunking has a quarantine row and no published chunk;
- a chunk-level hold may have a masked chunk with `quarantine_state != 'none'` and no vector;
- an open hold is absent from BM25, graph and every future vector read;
- `reason_detail` is masked;
- promotion re-runs masking, trust classification, chunking, embedding and guards;
- dismissal closes the hold and leaves the target unindexed;
- every transition is audited with reviewer actor.
### 7.6 Prompt-injection and output-guardrail boundary
Wave 1 provides ingest/context enablers only: source content is treated as data and delimited with source label and content hash; dangerous instruction patterns are marked at ingest without deleting real meaning; every fragment carries source, heading, chunk id and hash; query/context budgets are enforced before a model call.
The answer generator and final output validator belong to Wave 4 `SA4E-462`. AC4.1/AC4.2 cannot be claimed as full implementation passes until that handoff lands; Wave 1 evidence proves the contract and safe input shape.
### 7.7 Input validation and resource controls
| Control | Limit / rule | Failure |
|---------|--------------|---------|
| source path | real path inside allowlisted roots; no junction/symlink escape | 403 |
| inline/base64 | decoded payload untrusted; no path interpretation | 400/422 |
| query | 1–2,000 characters | 413 |
| result limit | 1–50 | 400 |
| quarantine list | default 50, maximum 500 | 400 |
| audit/stats list | default 100, maximum 1,000 | 400 |
| conversion | 30 seconds | 504 |
| chunk text | at most 4,000 characters and 512 model tokens | split again; never truncate |
| document size | existing configured ingest limit | 413 |
| context budget | enforced before context generation | `KB_QUERY_TOO_LONG` |
| project conflict | explicit project must equal session project | 403 |
| redirect/URL | no URL ingest in Wave 1 | 404/not applicable |
### 7.8 Data protection and secret evidence
| Surface | At rest | In transit | Logs/audit |
|---------|---------|-----------|-------------|
| chunk body | masked text | DB connection protection | never logged |
| chunk/entry vector | derived from masked text; provenance retained | DB connection protection | model/dimensions only |
| quarantine reason | masked detail plus machine code | DB connection protection | code only |
| audit details | counts/verdicts | DB connection protection | redacted |
| search query | masked query | HTTPS in deployed environments | masked only |
| JWT/session | not stored in chunk tables | TLS outside local loopback | never logged |
The project uses existing secret-redaction mechanisms for MCP/environment output; Wave 1 adds no home-grown secret store.
The AC1.7/AC4.3 scan uses the same detector patterns over: `knowledge_chunk_vector` decoded vector input/provenance hash source; `knowledge_vectors` provenance and entry payload; `search_log.query`; semantic-cache payload if any exists; `memory_audit.details` and the masking audit sink. A match is a gate failure even if the row is later removed; evidence records table, column, detector type and count without reproducing the secret.
## 8. Performance and Scalability
### 8.1 Targets
| Operation | Target | Measurement | Owner |
|-----------|--------|-------------|-------|
| chunk ANN/exact ratio, network | `ratio_net >= 3.0` | real ONNX UAT corpus; same method as 467 | QA |
| chunk ANN/exact ratio, server | `ratio_server >= 5.0` | real ONNX UAT corpus | QA |
| chunk recall@10 | `>= 0.95` | labelled UAT queries | QA |
| chunk ANN p95 at 12,000 rows | `< 25 ms` | pgvector HNSW after post-load reindex | QA |
| ingest throughput | `>= 20 documents/minute` | masked chunk, embed and persist end to end | QA |
| chunk health p95 | `< 100 ms` | cached schema metadata, no vector scan | QA |
| 467 regression | 28 suites / 254 executed / 254 passed / 0 failed / 0 skipped | real suite command | DEV + QA |
The 467 baseline remains a gate. The chunk store must not change the 14,835-row corpus measurement, `ratio_net 9.98`, `ratio_server 19.14` or recall@10 0.988 of artefact `ac3b0db8`.
### 8.2 Budget, caching and scaling
- The 4,000-character ceiling applies to each resulting chunk; 512 model tokens is preferred.
- `Chunker` overlap is zero, so duplication does not inflate corpus size or recall.
- Heading-aware splitting reduces token waste; an oversized section splits at paragraph/token boundaries.
- A document's chunks form one logical embed batch, but no DB transaction starts until all vectors pass the guard.
- Tokenizer and ONNX model load once per process and use the same model id.
| Cache | Content | TTL | Invalidation |
|-------|---------|-----|-------------|
| masking configuration | existing allowlist/config rows | existing 60 s | existing loader |
| schema/ledger verdict | version/table/column checks | 30 s | ledger/apply event or TTL |
| embedding model | existing ONNX pipeline | process lifetime | restart after model change |
| chunk/vector payload | none | n/a | no payload cache in Wave 1 |
The schema cache is a health optimization only. Ledger writes invalidate it immediately; an out-of-band schema change is detected after TTL or forced VERIFY.
The existing PostgreSQL pool remains `min=2`, `max=10` by default at `backend/src/database/adapters/PostgresAdapter.ts:43-58`. Wave 1 adds no pool. Embedding stays outside the transaction because transaction duration is the scaling factor. The backend is stateless for chunk writes and scales horizontally after the schema is applied to shared UAT. The 468 repository and `(entry_id, task_type, content_hash)` rule prevent duplicate chunk sets across workers.
A model mismatch degrades to quarantine, not mixed-space search. A schema mismatch disables chunk ingest and returns 503; it never silently falls back to the one-vector path. The 467 entry-vector path remains available. HNSW quality is re-established after controlled corpus load and before any ANN benchmark.
## 9. Monitoring and Observability
### 9.1 Structured log events
| Event | Level | Mandatory fields |
|-------|-------|------------------|
| `kb.chunk.ingest.started` | info | operation, project, actor, actor_source, entry when known |
| `kb.chunk.masked` | info | project, actor, actor_source, entry, findings, pattern types |
| `kb.chunk.quarantined` | warn | project, actor, actor_source, entry/chunk, reason code, trust tier |
| `kb.chunk.embedded` | info | project, actor, chunk count, model, dimensions, backend, elapsed ms |
| `kb.chunk.model_mismatch` | error | project, actor, expected/observed model, dimensions |
| `kb.chunk.persisted` | info | project, actor, entry, chunk/vector counts, elapsed ms |
| `kb.chunk.audit_failed` | error | project, actor, operation, entry, error code |
| `kb.schema.mismatch` | error | ledger/live version, reason code, missing objects |
| `kb.migration.applied` | info | version, name, applied_by, backup_ref, statement count, elapsed ms |
| `kb.quarantine.reviewed` | info | project, actor, actor_source, quarantine id, resolution |
Logs use pino and never include raw source/query text, credentials, tokens or vector arrays. Mandatory fields are event, operation, project, actor, actor_source, entry when applicable and error details when applicable.
### 9.2 Metrics and health
| Metric | Type | Source | Alert |
|--------|------|--------|-------|
| chunks created / vectors written | counter | log + DB delta | vector/chunk drift |
| quarantine count | gauge | quarantine table | sustained increase |
| model mismatch | counter | log event | any occurrence |
| audit write failure | counter | log event | any occurrence |
| schema verdict | gauge | chunk health | any FAIL |
| boot auto-apply detected | counter | health check | any occurrence |
| ingest latency | histogram | log event | threshold after UAT baseline |
| HNSW ratio / recall | benchmark | QA benchmark | below FSD target |
No metrics dependency is introduced. The first implementation uses pino events and DB-derived counters.
| Endpoint | Checks | Success | Failure |
|----------|--------|---------|---------|
| `GET /health` | process/module readiness | 200 | 503 when memory module not ready |
| `GET /api/v1/kb/chunk/health` | live schema, ledger, tables, cardinality, model space, boot read-only | 200 + PASS | 503 + `KB_CHUNK_SCHEMA_MISMATCH` |
| `GET /api/v1/kb/vector/health` | existing ANN checks plus C2 verdict | 200 | 503 on schema mismatch |
Health is a diagnostic surface and exposes no SQL, connection string, raw error, actor secret or source content.
## 10. Deployment Considerations
### 10.1 Environment and rollout
| Property | DEV/SQLite | UAT | PROD | Purpose |
|----------|-----------|-----|------|---------|
| `CODE_INTEL_PORT` | `48721` default | `48721` default | deployment value | backend port; `backend/src/config/paths.ts:93-99` |
| `DATABASE_URL` | local adapter | `sa4e_db_uat` | `sa4e_db` | DB target; secret-managed |
| `KB_CHUNK_ENABLED` | false until schema exists | false before apply; true after verified apply | false until approval | feature activation; no schema side effect |
| `KB_CHUNK_TARGET_DB` | `sa4e_db_uat` | `sa4e_db_uat` | `sa4e_db` only by approval | expected CLI target |
| `KB_CHUNK_ALLOW_WRITE` | unset | `1` only in controlled apply shell | unset in Wave 1 | write guard |
| `KB_CHUNK_BACKUP_VERIFIED` | unset | `1` only after backup succeeds | unset in Wave 1 | backup guard |
| `KB_CHUNK_ALLOW_PROD` | unset | unset | unset in Wave 1 | prod guard |
| `KB_VECTOR_EVIDENCE_DIR` | TEMP | TEMP | not used | keeps 467 evidence out of canonical paths |
Rollout:
1. Deploy with `KB_CHUNK_ENABLED=false`; boot is read-only and health reports pending schema.
2. Back up UAT and run migration PLAN; attach the transcript.
3. Run guarded APPLY; attach ledger and reconciliation output.
4. Run VERIFY and chunk health; enable `KB_CHUNK_ENABLED=true` only after PASS.
5. Run governed ingest and the evidence suite.
6. Production remains disabled in this Wave. Production enablement requires User/SM approval, fresh backup and a prod-specific DPG.
### 10.2 Rollback
C2 is forward-only.
- Disable `KB_CHUNK_ENABLED` to stop the new path.
- Roll back the application binary only if required; leave additive schema and ledger intact.
- Do not drop `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine` or ledger rows.
- Do not edit the ledger to hide drift.
- Fix a defect with a new migration; `011+` remains reserved for backlog and requires SM reallocation.
- A rollback request to the chunk CLI returns `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`.
### 10.3 Runtime Profile for UG evidence
| Aspect | Value | Evidence |
|--------|-------|----------|
| Deliverable type | API/MCP + CLI + data pipeline; no UI | BRD/FSD §3.5 and §10.7 EV-6 |
| Dev start command | `npm run dev` from `backend/` | `backend/package.json:11` |
| Container start command | `docker compose up -d` from `backend/` | `backend/docker-compose.yml:9-11` |
| Port | `48721` default; resolve `CODE_INTEL_PORT` at runtime | `backend/src/config/paths.ts:93-99` |
| Health endpoint | `GET /health` | `backend/src/server/routes/health.ts:15-30` |
| Feature health | `GET /api/v1/kb/chunk/health` | §3.4 |
| Feature CLI | `npm run kb:chunk:migrate:plan`, `apply`, `verify` | §3.6 |
| Configuration | environment variables in §10.1; no new config file | project convention |
| Existing-instance detection | health request, then port/process/container check | reuse before start |
| Freshness check | chunk health PASS, non-zero chunk stats, a real governed ingest with counts | current build must expose routes/CLI |
Resolve port/config from the project, probe health, inspect process/container, and reuse a running instance. Start a second instance only when none exists. If the instance lacks chunk routes or CLI, restart that same instance and record the reason.
### 10.4 Screen Inventory
Wave 1 has no user-facing screen. Operational surfaces substitute for screens:
| Surface | Route / command | Evidence type |
|---------|-----------------|---------------|
| Governed file ingest | MCP `mem_ingest_file`; HTTP `POST /api/v1/memory/ingest-file` | real request/response |
| Governed search | MCP `mem_search`; HTTP `POST /api/v1/memory/search` | real request/response |
| Entry retrieval | MCP `mem_get` | real request/response |
| Chunk stats | `GET /api/v1/kb/chunk/stats` | real response |
| Chunk health | `GET /api/v1/kb/chunk/health` | real response |
| Quarantine list/review | `GET /api/v1/kb/quarantine`; `POST /api/v1/kb/quarantine/:id/review` | real request/response |
| Actor audit | `GET /api/v1/kb/audit` | real response |
| Controlled migration | three `kb:chunk:migrate:*` commands | real terminal transcript |
| Pipeline proof | ingest → masked chunks → vectors → audit → stats | real input/output plus logs |
No screenshot is valid or required. A diagram is not runtime evidence.
### 10.5 Feature verification points
| Verification | Pass condition |
|--------------|----------------|
| C2 schema + boot | chunk health shows ledger=live=10, `reconciled=true`, `verdict=PASS`; boot test proves zero schema mutations |
| governed ingest | response reports matching `chunks_created`/`vectors_written`, non-null actor, masked findings |
| complete chunks/model guard | all 11 fields present; concatenation covers masked source without truncation; wrong model/dimension/backend writes zero vectors and quarantines |
| B-19 | scan finds zero raw secrets in five surfaces; mask timestamp precedes embed timestamp |
| B-22 | audit/search rows have non-null project, actor and actor_source; sentinel visible |
| quarantine | held target absent from search; promotion re-runs pipeline; dismissal stays unindexed |
| H6 | route inventory and source-caller test show no exposed route reaches vector read path |
| UAT-only | connection target/evidence prove `sa4e_db_uat`; no prod KB/vector write |

### 10.6 UAT-only runbook
This is a design/runbook, not an executed claim. DEV/QA must capture actual terminal and HTTP output.
```powershell
cd C:\projects\kiro\SDLC-Agents-4-Enterprise\backend
# 1. Detect and reuse an existing instance.
Invoke-WebRequest -Uri "http://127.0.0.1:48721/health" -TimeoutSec 5
Get-NetTCPConnection -LocalPort 48721 -ErrorAction SilentlyContinue
# 2. Prove target and create mandatory UAT backup.
npm run db:uat:info
npm run db:uat:backup
# 3. Read-only plan; zero writes.
$env:KB_CHUNK_TARGET_DB = "sa4e_db_uat"
npm run kb:chunk:migrate:plan
# 4. Controlled apply after backup verification.
$env:KB_CHUNK_ALLOW_WRITE = "1"
$env:KB_CHUNK_BACKUP_VERIFIED = "1"
Remove-Item Env:KB_CHUNK_ALLOW_PROD -ErrorAction SilentlyContinue
npm run kb:chunk:migrate:apply
# 5. Reconcile and capture health.
npm run kb:chunk:migrate:verify
Invoke-WebRequest -Uri "http://127.0.0.1:48721/api/v1/kb/chunk/health" `
  -Headers @{ Authorization = "Bearer $env:SA4E_WAVE1_JWT" }
```
Mandatory safety: never run `docker compose down -v`, `docker compose down --volumes`, `docker volume rm`, `docker volume prune`, `docker system prune` or `docker rm -f sa4e-postgres`; use `npm run db:backup` for prod and `npm run db:uat:backup` for UAT before DB operations; use only `npm run db:test:up`/`db:test:down` for the isolated test stack; keep `KB_CHUNK_ALLOW_PROD` unset. On apply failure, preserve the transcript, inspect ledger/schema and use a forward corrective migration; do not edit/delete the ledger.
## 11. E2E and Test Architecture
### 11.1 Framework and existing structure
| Aspect | Choice | Evidence |
|--------|--------|----------|
| Language | TypeScript, strict ESM — all new tests are TypeScript | `backend/package.json:9`, `:133` |
| Unit/integration | Vitest | `backend/package.json:18`, `:22`, `:135` |
| E2E API | Vitest with `vitest.e2e.config.ts`; real server process | `backend/package.json:24`, `backend/tests/e2e/setup/global-setup.ts:35-77` |
| E2E UI | Playwright | not applicable; Wave 1 has no UI |
| API client | `fetch` against dynamically assigned E2E server | `backend/tests/e2e/setup/global-setup.ts:22-25`, `:111-127` |
| Fixtures | isolated SQLite temp DB; PostgreSQL fixture/UAT for vector parity | existing project patterns |
Layer locations/runner: unit in module-adjacent `backend/src/` (`vitest run`), integration in `backend/tests/integration/`, E2E API in `backend/tests/e2e/` (`vitest run --config vitest.e2e.config.ts`), and Playwright UI when applicable (not here); shared setup is `global-setup.ts`, `env-setup.ts`, `e2e-config.ts`.
Reusable components: `global-setup.ts` creates a temp directory, selects a free port, starts `src/index.ts`, waits for `/health` and cleans up; MCP API helpers call real tools; admin auth fixtures create JWTs; multi-tenant fixtures seed two projects; integration DB helpers seed entries/chunks/audit/quarantine.
| New helper | Purpose |
|------------|---------|
| `createWave1Jwt(permissionIds)` | JWT with minimum KB read/write/promote permissions |
| `seedTwoProjectEntries()` | deterministic project A/B masked fixtures |
| `readChunkStats(projectId)` | typed stats-envelope accessor |
| `assertNoVectorReadRoute()` | H6 route inventory assertion |
| `captureCliTranscript(command, env)` | real CLI output capture |
No E2E test may mock the database. Unit tests may mock only embedder/tokenizer.
### 11.2 Unit tests
| Proposed file | Key cases |
|---------------|-----------|
| `chunking/__tests__/KbChunkingService.test.ts` | 11 metadata fields; contiguous index; short document → one chunk; at most 512 tokens/4,000 characters; overlap zero; no content loss; long-token fragmentation preserves characters |
| `chunking/__tests__/AstBodyChunkSource.test.ts` | production `BodyExtractor` caller for code; Markdown needs no AST; body masked before chunking |
| `security/__tests__/GovernedMasker.test.ts` | shipped primitive identity; canonical masks; detector error fail-closed; raw value absent |
| `security/__tests__/TrustTierClassifier.test.ts` | project file trusted; inline upload unverified; suspicious blocked; web refused |
| `security/__tests__/QuarantineService.test.ts` | open hold not searchable; masked reason; promotion re-runs; dismissal stays out; review actor |
| `security/__tests__/ActorResolver.test.ts` | explicit → session → sentinel; sentinel non-null; source visible |
| `security/__tests__/GovernedAuditWriter.test.ts` | one row per operation; audit failure rolls back; no content in details |
| `vector/chunk/__tests__/ChunkVectorWriter.test.ts` | ONNX/384/active model only; hash rejected; mismatch writes zero vectors; UPSERT; masked provenance hash |
| `migrations/__tests__/010-add-knowledge-chunk.test.ts` | idempotent apply; ledger row in transaction; rollback on failure; no rollback command; mismatch FAIL |
### 11.3 Integration tests
**File:** `backend/tests/integration/sa4e-460-wave1.it.test.ts`
| Reserved test | Scenario | Assertion |
|---------------|----------|-----------|
| `T-AC1.1` | ingest long document | two or more chunks; 11 metadata fields and correct parent |
| `T-AC1.2` | inspect chunk vectors | one vector per published chunk; entry-vector count unchanged |
| `T-AC1.3` | wrong dimension/model/backend | zero vector writes; quarantine and audit |
| `T-AC1.4` | ingest same source twice | zero duplicates; chunk count equals new set; apply idempotent |
| `T-AC1.5` | LLM unavailable | local ONNX still embeds/persists |
| `T-AC1.6` | inspect production callers | `Chunker`/`BodyExtractor` have KB-ingest callers; no dead code |
| `T-AC1.7` | ingest secrets | zero raw secrets in five surfaces; mask precedes embed |
| `T-AC1.9` | seven DP scenarios on PG/SQLite | same ids, metadata, counts and refusal codes; tolerance only for tied scores |
| `T-AC4.4` | suspicious/unverified ingest | held, not searchable, masked reason and actor audit |
| `T-AC4.5` | re-ingest changed content | provenance/hash/idempotency replace old set without duplicates |
| `T-AC4.6` | two projects, one read | BM25/graph zero leakage; vector read not exposed |
| `T-AC4.7` | model changes | old rows `needs_reindex` and skipped; no mixed-space score |
| `T-AC4.8` | every governed operation | one row with non-null project/actor; sentinel tested |
| `T-AC4.9` | exceed limits | query/source/conversion/chunk limits refuse safely |
| `T-AC4.11` | path/boundary fixtures | traversal, junction, symlink and redirect refused |
**File:** `backend/tests/integration/sa4e-460-wave1-uat.it.test.ts`
- Requires measured target `sa4e_db_uat`, write and backup guards, and `KB_CHUNK_ALLOW_PROD` unset.
- Runs PLAN, APPLY, VERIFY, ingest, scan and cleanup of test-owned rows.
- Never targets `sa4e_db`; if UAT is unavailable it records an explicit skip, which is not a pass.
### 11.4 E2E API
**File:** `backend/tests/e2e/sa4e-460-wave1.e2e.test.ts`
| Test | Action | Expected |
|------|--------|----------|
| governed ingest | call `mem_ingest_file` over MCP with a real temp source | counts, masked findings, actor, project |
| chunk retrieval | call `mem_get` and `mem_search(detail=true)` | chunk metadata; no vector-search result |
| schema health | call `/api/v1/kb/chunk/health` | PASS against isolated migrated schema |
| stats | call `/api/v1/kb/chunk/stats` | counters match seeded rows |
| quarantine | hold then list/review fixture | non-searchable before review; actor-attributed transition |
| audit | call `/api/v1/kb/audit` | one non-null actor/project row per operation |
| auth | call routes without/with insufficient JWT | 401/403; no leakage |
| H6 | enumerate app routes and assert no vector-search route | vector path not callable |
**File:** `backend/tests/e2e/sa4e-460-h6-non-exposure.e2e.test.ts`
- Source assertion: no production module imports/calls `VectorSearchService` or a chunk-vector search method.
- Runtime assertion: every registered KB search route resolves to BM25, graph or entry lookup only.
- Negative assertion: no `/kb/vector/search`, `/kb/chunk/search` or equivalent route responds successfully.
E2E-UI is not applicable: Wave 1 adds no page, component, route or screenshot, and a Playwright file would not prove API/CLI/pipeline criteria.
### 11.5 Real QA commands
Run from `backend/`; QA records actual output.
```powershell
# Build and static gates
npm run build
npm run lint:lines
# Focused unit and integration suites
npx vitest run src/modules/memory/chunking/__tests__ src/modules/memory/security/__tests__ src/modules/memory/vector/chunk/__tests__ src/modules/memory/migrations/__tests__/010-add-knowledge-chunk.test.ts
npx vitest run tests/integration/sa4e-460-wave1.it.test.ts
# E2E API against the isolated real server
npm run test:e2e-api -- tests/e2e/sa4e-460-wave1.e2e.test.ts
npm run test:e2e-api -- tests/e2e/sa4e-460-h6-non-exposure.e2e.test.ts
# Signed Wave 0' regression — real command, no npm alias
$env:KB_VECTOR_EVIDENCE_DIR = "$env:TEMP\kb-vector-wave1"
node scripts/kb-vector-store/check-suite-467.mjs
# Controlled UAT migration and verification
npm run db:uat:backup
npm run kb:chunk:migrate:plan
$env:KB_CHUNK_ALLOW_WRITE = "1"
$env:KB_CHUNK_BACKUP_VERIFIED = "1"
Remove-Item Env:KB_CHUNK_ALLOW_PROD -ErrorAction SilentlyContinue
npm run kb:chunk:migrate:apply
npm run kb:chunk:migrate:verify
```
`KB_VECTOR_LIMIT` accepts a non-negative integer; `0` means the limit is exhausted.
### 11.6 QA gate matrix
| Gate | Command / proof | Pass condition | Reserved evidence |
|------|------------------|---------------|-------------------|
| G1 schema | `npm run kb:chunk:migrate:plan`, `apply`, `verify`, plus chunk health | ledger version equals live version 10; PASS; boot made zero schema writes | `evidence/ac1.4-idempotent-reingest.json` and deploy-gate transcript |
| G2 masking | focused masking/integration/E2E tests | zero raw secrets in five surfaces; ordering proof | `evidence/ac1.7-pre-embed-masking-scan.json`, `evidence/ac4.3-secret-surface-scan.json` |
| G3 actor | audit/search tests | zero null actor/project; sentinel visible | `evidence/ac4.8-actor-audit.json` |
| G4 467 regression | `node scripts/kb-vector-store/check-suite-467.mjs` | 254/254 pass; signed metrics preserved | `evidence/ac1.10-test-summary.txt` |
| G5 dual engine | PostgreSQL/SQLite parity integration | DP-01 through DP-07 business parity | `evidence/ac1.9-dual-engine-parity.json` |
| G6 H6 | route inventory + negative E2E | no route reaches vector read path | `evidence/ac4.6-cross-project-isolation.test-report.txt` |
| G7 security | Security Agent assessment | no open Critical/High finding | `SECURITY-ASSESSMENT.md`, `evidence/ac4.10-threat-exploit-summary.json` |
A skipped test is recorded as skipped. A missing reserved file is an open gate, not a pass.
## 12. Traceability and Ownership
### 12.1 Acceptance and gate traceability
The table reproduces the 21 BRD acceptance rows and three FSD gate rows. `OPEN` is a reservation, not an executed result; status becomes `SIGNED` only when real evidence exists and the reviewer signs it.
| # | AC / gate | BRD rule | TDD location | Reserved test ID | Reserved evidence | Status |
|---|-----------|----------|--------------|------------------|--------------------|--------|
| 1 | AC1.1 | BR-W1-01/02/15 | §2.3, §4.2, §5.3 | `T-AC1.1` | `documents/SA4E-460/evidence/ac1.1-chunk-metadata.json` | OPEN |
| 2 | AC1.2 | BR-W1-03 | §4.1, §4.2 | `T-AC1.2` | `documents/SA4E-460/evidence/ac1.2-vector-cardinality.json` | OPEN |
| 3 | AC1.3 | BR-W1-04 | §2.3, §5.3 | `T-AC1.3` | `documents/SA4E-460/evidence/ac1.3-model-dimension-guard.log` | OPEN |
| 4 | AC1.4 | BR-W1-06/15 | §4.6, §6.2 | `T-AC1.4` | `documents/SA4E-460/evidence/ac1.4-idempotent-reingest.json` | OPEN |
| 5 | AC1.5 | BR-W1-05 | §5.4 | `T-AC1.5` | `documents/SA4E-460/evidence/ac1.5-llm-down-vector.log` | OPEN |
| 6 | AC1.6 | BR-W1-16 | §1.2, §5.3 | `T-AC1.6` | `documents/SA4E-460/evidence/ac1.6-chunker-bodyextractor.test-report.txt` | OPEN |
| 7 | AC1.7 | BR-W1-07 | §2.4, §7.2 | `T-AC1.7` | `documents/SA4E-460/evidence/ac1.7-pre-embed-masking-scan.json` | OPEN — gate |
| 8 | AC1.8 | out of Wave 1 | §1.1 | `T-AC1.8-DEDICATED` | Dedicated Story evidence path assigned by SM in `SA4E-478` | OUT OF WAVE 1 — dedicated Story |
| 9 | AC1.9 | BR-W1-16 | §4.3–§4.4, §8.2 | `T-AC1.9` | `documents/SA4E-460/evidence/ac1.9-dual-engine-parity.json` | OPEN |
| 10 | AC1.10 | BR-W1-01…16 | §11.5, §11.6 | `T-AC1.10` | `documents/SA4E-460/evidence/ac1.10-test-summary.txt` | OPEN |
| 11 | AC4.1 | BR-W1-08 | §7.6 | `T-AC4.1` | `documents/SA4E-460/evidence/ac4.1-prompt-injection.test-report.txt` | OPEN — gate; Wave 4 contract |
| 12 | AC4.2 | BR-W1-08 | §7.6 | `T-AC4.2` | `documents/SA4E-460/evidence/ac4.2-output-validation.log` | OPEN — gate; Wave 4 contract |
| 13 | AC4.3 | BR-W1-07 | §2.4, §7.2, §7.8 | `T-AC4.3` | `documents/SA4E-460/evidence/ac4.3-secret-surface-scan.json` | OPEN — gate |
| 14 | AC4.4 | BR-W1-09/10 | §4.2, §7.5 | `T-AC4.4` | `documents/SA4E-460/evidence/ac4.4-quarantine-block-audit.json` | OPEN — gate |
| 15 | AC4.5 | BR-W1-02/06/10/12 | §4.2, §5.3, §6.2 | `T-AC4.5` | `documents/SA4E-460/evidence/ac4.5-provenance-idempotency.json` | OPEN — gate |
| 16 | AC4.6 | BR-W1-11 | §3.7, §7.4 | `T-AC4.6` | `documents/SA4E-460/evidence/ac4.6-cross-project-isolation.test-report.txt` | OPEN — gate; two-branch signature |
| 17 | AC4.7 | BR-W1-04/13 | §4.2, §5.3 | `T-AC4.7` | `documents/SA4E-460/evidence/ac4.7-reindex-dimension-skip.json` | OPEN — gate |
| 18 | AC4.8 | BR-W1-12 | §2.5, §4.5, §7.3 | `T-AC4.8` | `documents/SA4E-460/evidence/ac4.8-actor-audit.json` | OPEN — gate |
| 19 | AC4.9 | BR-W1-14 | §7.7 | `T-AC4.9` | `documents/SA4E-460/evidence/ac4.9-resource-controls.test-report.txt` | OPEN — gate |
| 20 | AC4.10 | BR-W1-08…14 | §7.1–§7.8, §10.5 | `T-AC4.10` | `documents/SA4E-460/SECURITY-ASSESSMENT.md` and `evidence/ac4.10-threat-exploit-summary.json` | OPEN — gate |
| 21 | AC4.11 | BR-W1-14 | §7.7, §10.5 | `T-AC4.11` | `documents/SA4E-460/evidence/ac4.11-security-boundaries.test-report.txt` | OPEN — gate |
| G1 | **C2** deploy gate/ledger | BR-W1-15 | §4.6, §9.2, §10.6 | `T-AC1.4` gate half plus C2 suite | `evidence/ac1.4-idempotent-reingest.json` plus deploy-gate transcript | OPEN — gate |
| G2 | **B-19** pre-embed masking | BR-W1-07 | §2.4, §7.2 | `T-AC1.7`, `T-AC4.3` | `evidence/ac1.7-pre-embed-masking-scan.json`, `evidence/ac4.3-secret-surface-scan.json` | OPEN — gate |
| G3 | **B-22** actor attribution | BR-W1-12 | §2.5, §7.3 | `T-AC4.8` | `evidence/ac4.8-actor-audit.json` | OPEN — gate |
**AC4.6 signature wording:** `SIGNED (BM25+graph + non-exposure) — vector branch CARRIED TO WAVE 2 (C4/B-20)`. It is not a full vector-isolation pass; Wave 2 owns the mandatory vector read predicate.
### 12.2 DEV file ownership matrix
The matrix prevents two agents editing the same file in the shared tree. DEV owns implementation/tests; QA and Security own only their assigned evidence artefacts.
| Area | DEV implementation | DEV tests | Other owner / boundary |
|------|-------------------|------------|----------------------|
| Governed ingest/chunking | `chunking/GovernedChunkIngest.ts`, `KbChunkingService.ts`, `AstBodyChunkSource.ts`, `ChunkMetadata.ts`; extend shipped `Chunker` | chunking module tests | keep `BodyExtractor` |
| Masking/trust/quarantine | `security/GovernedMasker.ts`, `TrustTierClassifier.ts`, `QuarantineService.ts` | corresponding module tests | reuse shipped detectors |
| Actor/audit | `security/ActorResolver.ts`, `GovernedAuditWriter.ts` | corresponding module tests | Security reviews, not edits |
| Chunk vectors | `vector/chunk/ChunkVectorWriter.ts`, `ChunkVectorStore.ts`, `ChunkModelSpaceGuard.ts` | chunk-vector tests | 467 entry writer unchanged |
| Migration/boot | `migrations/010-add-knowledge-chunk.ts`, `-ddl.ts`, `chunk/ChunkSchemaReconciler.ts`, `memory-db-bootstrap.ts` | migration/bootstrap tests | DevOps executes; boot never mutates |
| Ingest/search wiring | `dispatchers/crud-ingest.ts`, `crud-ingest-file.ts`, `task-queue/code-summary.ts`, `dispatchers/search.ts` | focused B-19/audit tests | preserve MCP contracts; no vector read route |
| HTTP/CLI | `server/routes/kb-chunk-routes.ts`, `kb-quarantine-routes.ts`, `kb-audit-routes.ts`, `scripts/kb-chunk-store/` | route/RBAC/CLI tests | no UI files |
| Integration/E2E | `backend/tests/integration/sa4e-460-wave1.it.test.ts`; `backend/tests/e2e/sa4e-460-wave1.e2e.test.ts`; `sa4e-460-h6-non-exposure.e2e.test.ts` | same files | QA writes STP/STC and reserved evidence |
| Security/deployment | none | none | Security owns assessment; DevOps owns DPG/RLN/CI |

### 12.3 Implementation checklist
- [ ] Implement option A, split-only chunking, and reuse `Chunker`/`BodyExtractor`; prove no content loss or 4,000-character truncation.
- [ ] Wire `detect → mask → embed → persist` into both ingest dispatchers and the existing production enrich/embed task.
- [ ] Decouple ONNX availability from LLM health; enforce model/dimension/backend guard before any vector write.
- [ ] Add actor resolution, sentinel `system`, `actor_source`, project attribution, `memory_audit` and `search_log` writes in the state-change transaction.
- [ ] Implement trust tier, quarantine/review, migration 010, durable ledger, read-only boot reconciliation and health failure on drift.
- [ ] Register only stats/health/quarantine/audit routes; implement guarded CLI; prove H6 non-exposure.
- [ ] Add unit/integration/E2E coverage for 20 applicable ACs, three gate rows and both actor branches; run the real 467 suite with evidence in TEMP.
- [ ] Capture only reserved evidence paths; create no fake or placeholder evidence.

### 12.4 Open questions and defaults
| ID | Question | TDD default | Owner / decision point |
|----|----------|--------------|------------------------|
| Q5 | Audit-row retention | retain existing `memory_audit` policy until DevOps measures growth; Wave 1 adds no deletion job | DevOps + SM before deploy |
| DB-1 | Live PostgreSQL catalogue unavailable during design | repository schema/migrations are the design source; PLAN must capture the live catalogue before APPLY | DEV + DBA at C2 gate |
| DB-2 | Average chunks/entry and UAT footprint not measured | use §4.8's 176k–1.05m planning range only for capacity; replace with UAT measurement | QA + DevOps before production approval |
| OPS-1 | Production enablement date | remain disabled in Wave 1; production requires fresh backup, separate DPG and explicit User/SM approval | User + SM + DevOps |
| W2-1 | Vector read `project_id` predicate | do not implement in Wave 1; carry signed H6 handoff to `SA4E-461` | SM at Wave 2 kickoff |
No open question changes signed Wave 1 scope. Each has a concrete default so DEV is not blocked.
## 13. Final Review Checklist
- [x] Schema option A recommended with option-B cost; PostgreSQL/SQLite DDL, indexes, constraints, ledger and migration order specified.
- [x] C2 removes boot auto-apply and fails health on mismatch; B-19 call sites/order and B-22 actor/sentinel/audit rules are explicit; AC4.6 uses the truthful two-branch signature.
- [x] H6, Q3, Q6 and Q7 are binding; all 21 ACs plus three gate rows map to test/evidence; E2E architecture, Runtime Profile, Screen Inventory and feature verification points are present.
- [x] Production remains zero-write and UAT is the only writable target.

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/chunking/KbChunkingService.ts, M/chunking/page-markers.ts, M/chunking/GovernedChunkIngest.ts, M/vector/chunk/ChunkVectorWriter.ts, M/masking/maskers/ContentMasker.ts, M/server/routes/kb-chunk-routes.ts` (`M/` = `backend/src/modules/memory/`).
- Wave C: page từ marker trang (49655ecd). Wave D: che khóa khi phát hiện chồng nhau (17d28922); IT-460-PG-01 chạy trên schema tách biệt UAT (d4ea1cef).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

