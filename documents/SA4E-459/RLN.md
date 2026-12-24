
# Release Notes (RLN)

## SDLC-Agents-4-Enterprise — SA4E-459: KB Vector Store v2 and Enrichment Backlog Wave 0'

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | `1.56.0` (unchanged — this is a Phase 7 documentation retro-fit) |
| Release Date | 2026-12-18 |
| Jira Ticket | `SA4E-459` (Epic; covers SA4E-467 and SA4E-468) |
| Environment | UAT verified · **PROD not executed** — pending the User's final Deploy approval; the prod schema already carries migration 009 (O-1) |
| Author | DevOps Agent |
| Status | Draft — awaiting User Go-Live approval |
| QA verdict | **APPROVED** — Wave 0' is **CLOSED** (`documents/SA4E-467/TEST-REPORT.md`, commit `747c3222`) |
| Production schema state (O-1) | `sa4e_db.pending_tasks` **already** has 20 columns + the 3 migration-009 indexes — applied by the SA4E-468 startup-ensure, **not** by an approved deploy command. Additive and idempotent ⇒ **no schema rollback**. See `4.4` and DPG `10.2.2`. |
| Deployment Guide | [DPG.md](DPG.md) |

> These release notes describe a **runbook**, not a deployment receipt. No command in the DPG has been executed against production `sa4e_db`; production writes require the User's explicit final Deploy approval.
>
> **Zero-write scope (O-1):** the production database is **zero-write with respect to vector/KB data** — `knowledge_vectors` still holds 0 rows / 6 legacy columns / 0 HNSW index. The `pending_tasks` **schema** of migration 009 was already written on prod by the startup-ensure (additive, idempotent); it is **not** reverted and needs **no** rollback.

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | DevOps Agent | Initiate the Phase 7 retro-fit release notes for release 1.56.0 (user-facing summary, technical changes, breaking change, known issues, migration notes, Go-Live checklist). |
| 1.1 | 2026-12-18 | DevOps Agent | Amend for **O-1** (production schema state): declares that migration 009 of SA4E-468 is **already effective on prod** (20 columns + 3 indexes + 69 400 backfilled rows) because the **startup-ensure** applied it at boot — **not** by an approved deploy command; qualifies every "prod zero-write" statement to "zero-write **về dữ liệu vector/KB**"; adds the O-1 known issue (`4.4`); records the QA verdict flip to **APPROVED** (`747c3222`); marks **B-4 CLOSED** and adds **B-12**. |

---

## 1. What's New

### 1.1 Feature Summary

Release 1.56.0 makes the knowledge-base vector search **faster and measurable**, and gives operators a **safe, bounded way to recover** failed enrichment tasks.

In plain terms:

- The knowledge base now stores its semantic vectors in the modern PostgreSQL `pgvector` format instead of the legacy binary format, and builds a special index (HNSW) **after** the data is loaded so the search results stay accurate. On UAT the search became roughly **10× faster** at the 95th percentile (network ratio 9.98) while still returning the right answer (recall 0.988 at `efSearch = 80`).
- Two new secured operational endpoints let the team see, at any moment, how healthy the vector store is: how many vectors exist, whether the fast index is in use, and whether the fallback path was triggered.
- The failed-task backlog now has a controlled recovery path: failed tasks are classified (transient vs terminal), transient ones are re-queued with a backoff, terminal ones are parked as *dead letters* but never deleted, and duplicates are blocked by a database index.
- **Important scope note:** the 14,886 tasks that previously failed with *"context too long"* have **not** been re-run. The fix that handles them (a more conservative size estimate) must first be loaded by the running service, and that restart has not been authorised for production. The re-queue knob therefore stays **OFF**, and enabling it is a separate, explicit decision.

### 1.2 User-Facing Changes

| # | Change | Description | Impact |
|---|--------|-------------|--------|
| 1 | Faster knowledge-base search | The KB vector path moves to `pgvector` + HNSW. UAT measurement: `p95RatioNet` 9.98 (CI lower bound 8.57), recall@10 = 0.988 at `efSearch = 80`. | High — lower search latency |
| 2 | Vector store health visibility | `GET /api/v1/kb/vector/stats` and `GET /api/v1/kb/vector/health` expose the counters, the index status and the ANN circuit-breaker state (JWT required). | Medium — operational visibility |
| 3 | Stable drift metric contract | `legacyTextDrift.population` is now a **number** (the row count) instead of an object. | Medium — **breaking** for API consumers (see `6.2`) |
| 4 | Bounded enrichment-backlog recovery | Failed tasks are classified, re-queued with backoff, dead-lettered (never deleted) and de-duplicated at the database level. | Medium — fewer permanently stuck tasks |
| 5 | `context_overflow` recovery stays OFF | The 14,886 long-context failures are **not** re-queued and **not** re-enriched in this release. | Low — no behaviour change for those tasks |
| 6 | No user-facing UI change | This release touches the backend, the database and the CLI only. | None |

### 1.3 Screenshots

There is no new user interface in this release, so there is no UI screenshot to publish. The operational evidence is the API evidence artefact (`documents/SA4E-467/evidence/kb-vector-api-evidence.json`, captured 2026-12-17T18:51:47.927Z: stats 200, health 200, unauthenticated call 401) and the deployment diagram:

![Deployment Flow](diagrams/deployment.png)

---

## 2. Technical Changes

### 2.1 API Changes

| Type | Endpoint | Method | Description |
|------|----------|--------|-------------|
| New | `/api/v1/kb/vector/stats` | GET | Operational counters of the vector store: engine, pgvector version, HNSW index (name, opclass, `m`, `ef_construction`), vector counts by model / backend / provenance, and the stored legacy-text-drift measurement. JWT required. |
| New | `/api/v1/kb/vector/health` | GET | Cheap liveness probe of the ANN path: `annAvailable`, `mode`, `degraded_total`, circuit-breaker state and the skip counters. JWT required. |
| **Modified (breaking)** | `/api/v1/kb/vector/stats` → `data.legacyTextDrift.population` | GET | The field is now the **row count as a JSON number** (e.g. `2010`). It is never an object; a legacy artefact with the old object shape is normalised at read time. |
| Unchanged | `/api/v1/memory/search` | POST | Same request contract (`query` required, `limit` optional). The MCP-only `include_worker_findings` flag is still forwarded by this legacy HTTP route (known issue B-5) while the fail-closed gate keeps the scope inside the caller's project. |

Sources: `backend/src/server/routes/kb-vector-routes.ts:1-48`; mount point `backend/src/server/HttpRouteRegistrar-routes.ts:61-62`; normalisation `backend/src/server/routes/kb-vector-drift-artefact.ts:9-12`.

### 2.2 Database Changes

| Type | Object | Description |
|------|--------|-------------|
| Modified | `knowledge_vectors` | Migration 008 adds `embedding vector(384)`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at` plus the indexes `idx_kv_entry_uidx`, `idx_kv_needs_reindex`, `idx_kv_model`. |
| New | `idx_kv_embedding_hnsw` | HNSW index on `embedding vector_cosine_ops` with `m = 16` and `ef_construction = 64`. Created **after** the backfill and the re-embed, never before. |
| Modified — **already effective on prod (O-1)** | `pending_tasks` | Migration 009 (SA4E-468) adds **3** columns — `content_hash`, `next_attempt_at`, `error_class` — and **3** indexes (`idx_pending_tasks_dedupe` partial unique, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt`). `dead_lettered_at` is **not** part of migration 009 — it comes from migration 003. It runs at application startup, and on prod it has **already run**: 20 columns + 3 indexes, 69 400 rows carry a non-empty `content_hash`. See `4.4`. |
| Pre-existing on prod (O-1) | `sa4e_db` schema | The migration-009 shape was applied by the startup-ensure **before** the release window. It is additive and idempotent, so **no separate migrate step** is required in this runbook — the next backend start is a no-op. |
| Preserved | `knowledge_vectors.vector` (legacy bytea) | The legacy binary column is never dropped by the migration, so the pre-migration state stays restorable. |

Sources: `backend/src/modules/memory/migrations/008-kb-vector-ann-ddl.ts:18-48`; `backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11-63`; `backend/src/modules/memory/memory-db-bootstrap.ts:72-96`.

### 2.3 Configuration Changes

| Property | Change Type | Description |
|----------|-----------|-------------|
| `KB_VECTOR_TARGET_DB` | New | Measured-database allow-list: `sa4e_db_uat` (default) or `sa4e_db`. |
| `KB_VECTOR_ALLOW_WRITE` | New | Write gate for the APPLY mode. |
| `KB_VECTOR_ALLOW_PROD` | New | Extra gate required to target production. |
| `KB_VECTOR_BACKUP_VERIFIED` | New | Backup gate for the APPLY mode. |
| `KB_VECTOR_REQUEUE_STALE` / `KB_VECTOR_MARK_STALE` | New | Mutually exclusive migration sub-modes. |
| `KB_VECTOR_DRAIN_SCOPE` | New | Drain scope: `all` or `stale`. |
| `KB_VECTOR_LIMIT` | New | Shared budget of the migrate and drain runs (set only after the migrate succeeds). |
| `KB_VECTOR_EVIDENCE_DIR` | New | Run-scoped evidence directory. |
| `KB_VECTOR_EXPECTED_TOTAL` | New | The expected row count parameter of the verification checklist. |
| `KB_VECTOR_BENCH_KEEP_SEED` | New | Keeps the seeded benchmark corpus (default on). |
| `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` | New | Allows the scoped rollback to proceed while live rows exist. |
| `KB_BACKLOG_TARGET_DB` / `KB_BACKLOG_PROJECT` / `KB_BACKLOG_ALLOW_WRITE` / `KB_BACKLOG_ALLOW_PROD` / `KB_BACKLOG_BACKUP_VERIFIED` | New | The backlog guard set (the project scope is mandatory for every mutation). |
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | New | Per-class gate for the long-context failures. **OFF by default.** |
| Application properties | None | No `application.properties` / compose schema change. |
| Secrets | None | No new secret; `DATABASE_URL` is still read from the file-based secret. |

### 2.4 Infrastructure Changes

| Component | Change | Description |
|-----------|--------|-------------|
| Backend image | Modified | CI builds and pushes the Docker `production` target and publishes an immutable `sha256` digest; the deployment pins that digest (never `latest`). |
| PostgreSQL | Unchanged | PostgreSQL 16.13 + pgvector 0.8.2, volume `sa4e_postgres_data`. The production container `sa4e-postgres` stays manually managed. |
| Compose fallback DB | Pinned | The fallback service `postgres-sa4e` now pins `pgvector/pgvector:pg16` and is explicitly **not** the production database. |
| ONNX model cache | Unchanged | Baked into the image at `/app/models-cache` with `TRANSFORMERS_CACHE`; required for the real re-embed. |

---

## 3. Bug Fixes

| # | Jira Ticket | Summary | Severity | Closed in |
|---|-------------|---------|----------|------------|
| 1 | SA4E-467 | The drift-artefact publisher had changed `population` from a **number** (the row count) to an **object** (`{ filter, count }`) — outside the scope of the batch that introduced it. The public API served the artefact verbatim, so the V-11 contract was broken. The producer publishes a number again and the reader normalises both artefact vintages. | Major (contract) | DEV `159a1f66` |
| 2 | SA4E-467 | A NaN cosine was counted as "not drifted", understating the drift rate; it now counts in the numerator (fail-closed). | Minor | `verify-embedding.mjs:133` |
| 3 | SA4E-467 | A "not measured" check was reported as a pass; the checklist is now a tri-state (`pass` / `fail` / `not measured`). | Minor | `verify-vectors.mjs:142-155` |
| 4 | SA4E-467 | The V-7 ANN-plan check could pass without a ≥10k proof; it now reports `not measured` instead of a false green. | Major | `ann-plan-evidence.ts` (`passed: null` + `notMeasured.push('V-7')`) |
| 5 | SA4E-468 | `invalid_json` errors were not classified and were retried instead of being dead-lettered. | Minor | `drain-lifecycle.mjs:33,38` (`INVALID_JSON_CLASS`) |

> All five items are closed in the shipped code of release 1.56.0. Item 1 was a **regression inside this release**, caught by QA before the release — it is listed here as a bug fix because it is fixed in the shipped build. The remaining open items are listed in `4`.

---

## 4. Known Issues & Limitations

### 4.1 Deferred acceptance criteria (by design)

| Item | Status | Detail | Impact |
|------|--------|--------|--------|
| **AC-B.9** — a target threshold for the backlog | **DEFERRED by design** | The proposal (`PENDING <= 100`, 0 non-terminal FAILED, 0 context_overflow, 0 duplicates on a point-in-time snapshot) stays **Designed**: the exact threshold is an SM decision (Q-1) and is excluded from wave 0'. | No threshold gate is enforced by the release; the backlog size is reported, not policed. |
| **AC-B.12 (HTTP half)** — `GET /api/v1/enrichment/backlog-metrics` | **DEFERRED** | The **metric CLI is shipped** (`npm run kb:backlog:metrics`). The HTTP route has no caller (`collectBacklogMetrics` is not mounted), so QA signs the **CLI half only**. | Backlog metrics must be read from the CLI, not from HTTP. |
| **AC-B.2 outcome** — the 14,886 long-context failures | **Mechanism only** | The worker UAT has **not** been run, so the rows were never re-queued and never re-enriched. The signed fact is that the re-queue / skip path behaves as designed (`skippedContextOverflow = 14886`, 0 LLM call). | Those tasks stay FAILED until the runtime restart (D18) and a separate approval. |
| **AC-B.7 runner** — drain the backlog | **Queue management only** | The shipped runner re-queues and dead-letters; it never claims a batch and never dispatches to an LLM (`KB_BACKLOG_CONCURRENCY` is echoed in the report, not used). | The task execution stays with the TaskWorker; the CLI does not enrich anything. |
| **AC-B.1 payload caveat** | **Not implemented** | The `/enrichment/failures` payload fields `errorClass` / `deadLettered` are not implemented; the route still returns `listFailedDetailed`. | Consumers read the classifier through the CLI report, not through that payload. |

### 4.2 Open MINOR items carried past the release

Source: `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (owner: SM; each item becomes its own ticket after 1.56.0; **MINOR does not block the AC sign-off**).

The register carries **17 open items** — 6 from the SA4E-467 group (`F-1`, `F-2`, `F-7`, `F-11`, `F-12`, `F-13`) and 11 technical-debt items (`B-1` … `B-11`). The composition changed with the 2026-12-18 update: **B-4 is now CLOSED** (D45 — the DOCX exporter was repaired) and **B-12 was added** (the code-index cannot re-index), so the total stays at 17. Every one of them is listed below — **nothing was dropped**. The items already closed are **not** repeated here: `F-3`, `F-8`, `F-9` and `F-10` appear as the bug fixes in `3`, and `F-4` / `F-5` (the PLAN-mode dead-letter prediction and the below-ceiling warning) plus `F-M1` / `F-M2` (TDD 468 v1.2 and v1.4 amendments) are closed inside their own tickets.

The process-level item **O-1** (the production schema was already written by the SA4E-468 startup-ensure) is tracked separately in `4.4`. It is a **process** finding, not a product defect, and it does **not** block the release.

| # | Issue | Impact on users | Workaround | Target |
|---|-------|-----------------|------------|--------|
| F-1 | The JS length check counts UTF-16 code units while PostgreSQL counts code points — they differ only for non-BMP emoji near offset 4000. | 1 of 581 tasks was re-queued on UAT (4 emoji); the guard caught it and the row was re-embedded with the current text (no false green). | No action needed in this release; the parity is documented as BMP-only. | SA text amendment (post-release) |
| F-2 | The quarantine-case provenance labels are `onnx_reembed` / `verified_recompute`, while TDD 467 §11.5.1a ST-3(b) says `live_onnx` + `measured`. | Naming drift only — both labels already exist in the taxonomy (`models.ts:18/:23`), so ST-4 is **not** violated. | No action needed; trust the code and this runbook. | SA text amendment (post-release) |
| F-7 | Two contract fields are named `population`; the V-10 leg is therefore published as `driftPopulation`. | A consumer written against the spec name may not find the field. | Read `driftPopulation` (or `legacyTextDrift.population` from the API). | SA text amendment (post-release) |
| F-11 | The `ann-index-names.ts` comment calls the ANN heuristic *"PUBLISHED for transparency"*, but no report actually publishes that heuristic value. | A reader looking for the heuristic in the artefact will not find it. | None — the heuristic never decides the verdict (the exact-index whitelist does). | DEV ticket (post-release) |
| F-12 | The report publishes `explainVerdict.artifactPath` while the spec expects `v7.artifactPath`. | A spec-driven consumer may not find the path. | Read `explainVerdict` (the `v7` alias is also present in the current artefact). | DEV ticket after the release |
| F-13 | The spec says "exactly three write paths"; the code now has five, all guarded. | Documentation drift only. | Trust the code and this runbook. | SA text amendment (post-release) |
| B-1 | No `idx_ke_source_prefix` index — prefix search still uses a sequential scan. | Slower prefix search. | None; migration `010` is reserved for SA4E-460, so the index lands in `011` or later. | DEV ticket after SA4E-460 |
| B-2 | The `SEARCH` audit payload does not distinguish a call with `include_worker_findings=true`. | The audit trail cannot show that the caller opted in. | None for correctness — the fail-closed gate still applies. | DEV ticket (post-release) |
| B-3 | The admin embedding probe is schema-pinned to `public`. | False negative (fail-closed) for a non-`public` schema; admin-only. | Use the `public` schema. | DEV ticket (post-release) |
| B-4 — 🟢 **CLOSED 2026-12-18 (D45 — User approved)** | The DOCX exporter is **available again**: the child-server row was corrected from `command='uv'` to `command='uvx'` with `args=["--directory",…,"--from",…,"--with","mcp==1.27.0","markdown-exporter-local"]` ⇒ `orchestration_status` = **connected / 6 tools**, `find_tools("export docx")` resolves `export_docx`, and the smoke export of `documents/SA4E-467/TEST-REPORT.md` produced a **46 006 B** DOCX (magic `PK`, 17 zip entries) ⇒ the DOCX gate Phase 1/2 **PASS**. | The DOCX export of this retro-fit is **not** part of the current amend (only `DPG.md` and `RLN.md` are in scope); it can be produced on request with `export_docx`. ⚠️ Deviation on record: the final args differ from the original User-approved form (`run` removed, `--from` + `--with` added) — documented in `BACKLOG-MINOR.md` B-4. | ✅ **Closed** — no further action |
| B-5 | The legacy HTTP route forwards the raw body, so the MCP-only `include_worker_findings` flag is still honoured over HTTP. | No exposure increase — the fail-closed gate keeps the scope inside the caller's project. | Keep using the MCP search for the flag. | DEV ticket (post-release) |
| B-6 | The regex snippet in TDD 468 §9.3 has a stray `/` and does not compile. | Documentation only — the canonical regex in the code is correct (`backend/src/modules/memory/search-filters.ts:108`). | Use the code's canonical regex. | SA text amendment (post-release) |
| B-7 | An integration-test fixture schema (`sa4e_467_it_44520_53494`, 12 000 rows) is left over in UAT. | None — it does not affect the measurements (`search_path` resolves to `public`, so the measured corpus stays 14 835 and matches the artefacts). | None; do not clean it up inside this window. The cleanup is a separate DEV ticket **after** a fresh UAT backup, and **never** on `sa4e_db` (prod). | DEV ticket (post-release) |
| B-8 | The TDD names `npm run kb:vector:check-suite`, which does not exist. | A reader may run a non-existent alias. | The real command is `node scripts/kb-vector-store/check-suite-467.mjs` (used in the DPG). | SA text amendment (post-release) |
| B-9 | Two functions exceed the 20-SLOC size rule (pre-existing). | None at runtime. | None. | DEV ticket (post-release) |
| B-10 | Two local code-intel instances run an older build, so the newest tools are missing from `tools/list`. | Tool discovery can look incomplete in a local session. | Restart exactly one instance after a new build (do not kill another session's instance). | DevOps + SM (post-release) |
| B-11 | Two tests outside the 467/468 diff flake on a slow machine (wall-clock budget / parallel-download timeout); both pass alone. | Flaky full-suite runs. | Re-run the two files individually. | DEV ticket (post-release) |
| B-12 | The code-intel indexer cannot refresh: `index_file_status` is stuck at 7 850 PENDING / 47 INDEXED / 1 FAILED, and `POST /api/index/full`, `POST /api/index/file-events` and `code_index_status({reindex:true})` all fail to advance `files.last_indexed`. | The local code index is stale, so a semantic search may miss very recent edits. | **Pre-existing**, not caused by 459/467/468, and it does **not** block AC-A/AC-B. The C-1 code is already indexed fresh (4 files, SHA-256 4/4); the 3 `.mjs` files of `159a1f66` are outside the indexer's file-type scope. A separate DEV ticket owns the fix. | DEV ticket (indexer) — post-release, non-blocking |

### 4.3 Operational limitations of this release

| Limitation | Detail |
|------------|--------|
| Production writes are gated | Until the User records the final Deploy approval, `sa4e_db` is **zero-write with respect to vector/KB data** — `knowledge_vectors` stays at 0 rows / 6 legacy columns / 0 HNSW index. Every write step is marked W1 … W7 in the DPG. The single exception is the migration-009 **schema** of SA4E-468, which the startup-ensure already applied (O-1) — additive, idempotent, and **not** reverted (`4.4`). |
| The HNSW index is built after the data | The first HNSW build happens after the bytea backfill; the drain then re-embeds the stale rows and performs the final REINDEX + ANALYZE. The order must not be changed. |
| The scoped rollback preserves live rows | The rollback refuses when live rows exist unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` is set; it never deletes rows it does not own. |
| The drift metric is reporting-only | V-10 never fails a verification run; a drift rate of 0.4174 is a measurement, not an incident. |
| The production restart command is not recorded | The DPG marks the runtime replacement command as a blocking pre-deployment item; it must be supplied by Ops before the window. |

### 4.4 O-1 — the production schema was already written by the SA4E-468 startup-ensure

**Severity:** MINOR / process. **Status:** acknowledged — **no schema rollback is required**. **Blocking:** no.

| Aspect | Finding |
|--------|---------|
| What happened | Production `sa4e_db` was **written before the approved deploy window**: `pending_tasks` has **20 columns** (17 pre-existing + `content_hash`, `next_attempt_at`, `error_class`) and the **3 migration-009 indexes** (`idx_pending_tasks_dedupe` partial unique on `(entry_id, task_type, content_hash)`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt`), with **69 400** rows carrying a non-empty `content_hash` (of 109 058; the remaining rows keep `''` **by design**). |
| Root cause | Migration 009 is registered in the memory bootstrap (`backend/src/modules/memory/memory-db-bootstrap.ts:16`, applied at `:94-96` by `runVersionedMigrations()` — invoked at `:41,73`) and it runs at **application start-up**. The code-intel instance configured in `.code-intel/database.json` points at `sa4e_db`, so every boot applied the migration **and** its backfill — **without** an approved deploy command. It is **not** registered in the `_migrations` table: on prod that table holds only the 10 older code-intel migrations `001-add-scope-columns` … `009-drop-unused-tables`, all applied on 2026-07-22 — a **separate migration track**, which is why the startup-ensure left no trace there. |
| Risk | **Additive and idempotent.** The DDL is `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` (`backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:31-33,56-63`) and the backfill writes **one** column — `UPDATE pending_tasks SET content_hash = CASE id … ELSE content_hash END` (`backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:70`). `status`, `retry_count`, `payload`, `completed_at` and `dead_lettered_at` are untouched ⇒ **no data loss**, no queue-behaviour change, no KB impact. |
| What was **not** written | `knowledge_vectors` (public) holds **0** rows, **6** legacy columns and **0** `idx_kv_embedding_hnsw` ⇒ **SA4E-467 did not write production**. `knowledge_entries` holds 35 136 rows, of which 2 591 still carry a vector in the legacy `knowledge_entries.vector` column. Measured read-only on **2026-12-18T08:00:00+07:00** (`docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "…"`); the queries are listed in DPG `7.5`. |
| Control action | 1. **Acknowledge** it — DPG pre-deployment checklist item 16 and Go-Live item 20.<br>2. **Re-verify** it on the exact target with the read-only queries of DPG `7.5` / `PROD-2a` before the 467 migrate step.<br>3. **Do not** roll the schema back and **do not** re-run the backfill manually — it is idempotent and the next start applies it by itself.<br>4. Do **not** treat it as a data incident. |
| Process consequence | Every "prod ZERO-WRITE" statement is now scoped to **"zero-write về dữ liệu vector/KB"**. The write-boundary table of the DPG marks W1 as *already executed* and the rollback section states explicitly what is **not** reverted. |

---

## 5. Dependencies

### 5.1 Pre-requisite Releases

| Release | Version | Status | Required Before |
|---------|---------|--------|-----------------|
| SA4E-467 — KB vector store v2 (pgvector / HNSW migration, operational endpoints, CLI contract, scoped rollback) | Shipped in 1.56.0 | Shipped (UAT verified) | This release |
| SA4E-468 — bounded enrichment-backlog recovery (classification, re-queue, dead-letter, dedupe, metric CLI) | Shipped in 1.56.0 | Shipped (UAT mechanism verified) | This release |
| SA4E-460 — reserves migration `010` | — | Not in this release | Any later prefix-search index (B-1) must use `011` or later |

### 5.2 External System Changes

| System | Change Required | Status | Contact |
|--------|-----------------|--------|---------|
| PostgreSQL 16.13 + pgvector 0.8.2 | No change; the extension and the engine version are prerequisites | Verified on UAT, re-measure on the PROD host | DBA |
| Production PostgreSQL container `sa4e-postgres` | No change; the volume `sa4e_postgres_data` must stay intact and must never be pruned | Verified (inspected) | DBA |
| Container registry | The CI must publish the `production`-target image and its immutable digest | Pending release run | DevOps / CI |
| ONNX embedding model | Baked into the image (`/app/models-cache`) — the host does not need a separate model download | Built by CI | DevOps |
| Backend runtime (worker) | **Restart with the new build** before any `context_overflow` re-queue (D18) | Pending the deployment | Ops |
| Release channel / ticket | The runtime owner, the replacement command and the maintenance commands must be recorded | **Blocking** | Ops |

---

## 6. Migration Notes

### 6.1 Data Migration

| Migration | Description | Automated | Estimated Time |
|-----------|-------------|-----------|----------------|
| Application startup — migration 009 | Adds the **3** backlog columns + the **3** backlog indexes and performs the safe content-hash backfill (`backend/src/modules/memory/memory-db-bootstrap.ts:16,41,72-96`). ⚠️ **Already effective on prod (O-1)** — the startup-ensure applied it before the release window, so the next start is a **no-op** (the DDL is `IF NOT EXISTS`). **No separate migrate step is required for it in this runbook**, and the backfill is **not** re-run manually. | Yes — application startup | ~1 min (UAT-scale) |
| `npm run kb:vector:migrate:apply` | `MIGRATE_008_STATEMENTS` → model-space guard → batched legacy-vector UPSERT → CREATE/REINDEX HNSW → `ANALYZE` → stale-task re-queue. | Yes | 4 597 ms measured on UAT (`kb-vector-migrate-apply.report.json`, 2026-12-16T19:12:12.498Z) |
| `npm run kb:vector:drain:apply` | Real ONNX re-embed of the stale population, then the final REINDEX + `ANALYZE knowledge_vectors`. | Yes | Bounded by `KB_VECTOR_LIMIT`; benchmark duration on UAT was 617 802 ms for the full corpus measurement |
| Backlog recovery (`kb:backlog:requeue:apply` / `kb:backlog:drain:apply`) | Classify, re-queue with backoff, dead-letter and de-duplicate. **Not executed in this rollout** — separate approval, knob OFF. | Yes | Not measured in production |

### 6.2 Breaking Changes

| Change | Impact | Migration Path |
|--------|--------|---------------|
| `legacyTextDrift.population` is now a **number** (the row count) instead of an object with a `count` field | Any API consumer that reads `population.count` (or treats `population` as an object) must switch to the numeric value. The value is `null` when the metric was never measured. | Replace `data.legacyTextDrift.population.count` with `data.legacyTextDrift.population`. The field is only present on `GET /api/v1/kb/vector/stats`. Sources: `backend/src/server/routes/kb-vector-drift-artefact.ts:9-12`; `backend/scripts/kb-vector-store/lib/verify/verify-drift-measure.mjs:16-18`; evidence `kb-vector-api-evidence.json` (population = 2010). |
| The artefact block names (`explainVerdict.artifactPath`, `driftPopulation`) do not match the older spec wording | A spec-driven consumer may not find the field it expects. | Read the `v7` alias and `driftPopulation`; see the known issues F-7 / F-12 in `4.2`. |

### 6.3 Backward Compatibility

- **Database**: the legacy `knowledge_vectors.vector` (bytea) column is preserved, so the pre-migration read path remains available; the scoped rollback removes only the rows owned by this ticket. The migration-009 **schema** on `pending_tasks` (20 columns + 3 indexes, O-1) is **also backward compatible**: it is additive, it is compatible with a pre-009 runtime, and it is **not** reverted by the rollback (`4.4`).
- **API**: only the `legacyTextDrift.population` field changes shape. The envelope (`{ data, error }`), the authentication model and the endpoint paths are unchanged.
- **Search**: `/api/v1/memory/search` keeps its request contract; the default behaviour (including the exclusion of worker findings) is unchanged — `include_worker_findings` stays opt-in.
- **CLI**: all commands are additive; every new command defaults to PLAN (read-only) and refuses a write without the three guards.
- **Overall**: **partially compatible** — one documented breaking field in the stats payload; everything else is backward compatible.

---

## 7. Testing Summary

| Test Level | Total | Passed | Failed | Blocked | Pass Rate |
|-----------|-------|--------|--------|---------|-----------|
| Vector / backlog suite (`check-suite-467.mjs`, 28 suites) | 254 | 254 | 0 | 0 | 100 % |
| Unit + integration (SA4E-468 `include_worker_findings` protecting set, re-run by SA) | 17 | 17 | 0 | 0 | 100 % |
| UAT migration apply (`sa4e_db_uat`) | 2 591 scanned | 2 010 migrated | 0 mismatch | 0 | 100 % of the migrated set |
| UAT verification checklist (V-1 … V-11) | 13 checks | 13 | 0 | 0 | 100 % |
| SIT | — | — | — | — | Not provisioned for these write paths |

### 7.1 Defect Summary

Two registers feed this table, and they are **not** the same list:

- **QA sign-off findings** — `documents/SA4E-467/TEST-REPORT.md` §8 opened **F-1 … F-6** (3 MAJOR, 3 MINOR). The report was re-verified in a narrow QA round (commit `747c3222`, 2026-12-18) and now records the verdict **APPROVED** — Wave 0' is **CLOSED**.
- **MINOR backlog register** — `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` carries the post-release debt (17 open items, listed in `4.2`).

| Severity | Found | Fixed | Open | Deferred |
|----------|-------|-------|------|----------|
| Critical | 0 | 0 | 0 | 0 |
| Major | 3 | 3 | 0 | 0 — AC-B.9 and the HTTP half of AC-B.12 are **by-design deferrals**, not open defects (see `4.1`) |
| Minor | 3 | 0 | 3 | 0 — the 3 QA findings (F-4 stale MCP instances, F-5 / F-6 out-of-scope test flakes) are tracked as B-10 and B-11 in `4.2` |

**Status of the QA blocking conditions at the current HEAD:**

| Condition | Finding | Status | Evidence |
|-----------|---------|--------|----------|
| **C-1** | F-1 — the 467 integration assertion encoded the pre-v3.3 drift shape | ✅ **Closed** | DEV `159a1f66` — the producer publishes `population` as a **NUMBER** again and the reader normalises both artefact vintages; suite 467 → 254 executed / 254 passed / 0 failed / 0 skipped |
| **C-2** | F-2 — the canonical suite evidence was stale | ✅ **Closed** | commit `ac3b0db8` — the canonical artefacts were re-issued; `kb-vector-suite-467.report.json` now reads `measuredAt = 2026-12-17T18:52:09.008Z`, 254/254/0/0 |
| **C-3** | F-3 — TDD 468 §19 still marked AC-B.10/B.11 as *NOT IMPLEMENTED* | ✅ **Closed** | SA `5e5024a4` — TDD 468 amended to v1.4; AC-B.10/B.11 now read **Shipped** |
| **C-4** *(recommended)* | F-4 — the IDE-hosted MCP server ran a stale build | ⬜ **Open** | the local instances must be restarted on the current build before the MCP-level transcript of E-6…E-9 can be captured |

> **The QA verdict is APPROVED** (no longer *APPROVED-CONDITIONED*): C-1, C-2 and C-3 are verified closed by the QA re-verification of commit `747c3222`, which confirms that the three closure commits (`159a1f66`, `ac3b0db8`, `5e5024a4`) are ancestors of HEAD. The remaining row **C-4** is a *recommended* hygiene item, not a blocking condition. The release is therefore **fully signed on the test side**; the remaining blockers are operational (pre-deployment checklist items 4, 9 and 16, plus the User's final approval).

### 7.2 UAT evidence (measured values)

| Artefact | Timestamp (UTC) | Result |
|----------|-----------------|--------|
| `kb-vector-migrate-apply.report.json` | 2026-12-16T19:12:12.498Z | scanned 2 591 · migrated 2 010 · skipped 581 · mismatch 0 · HNSW created (161 ms) |
| `kb-vector-verify-window-14835.report.json` | 2026-12-17T18:47:34.363Z | total 14 835 · stale 0 · `failed = []` · `notMeasured = []` |
| `kb-vector-benchmark-apply.report.json` | 2026-12-17T18:30:22.730Z | `p95RatioNet` 9.98 (CI lower 8.57) · recall@10 0.988 at `efSearch = 80` |
| `kb-vector-real-shape-explain.report.json` | 2026-12-17T18:47:47.775Z | the real JOIN-shaped plan uses `idx_kv_embedding_hnsw` |
| `kb-vector-suite-467.report.json` | 2026-12-17T18:52:09.008Z | 28 suites · 254 executed · 254 passed · 0 skipped |
| `kb-vector-api-evidence.json` | 2026-12-17T18:51:47.927Z | stats 200 · health 200 · unauthenticated 401 · `population = 2010` (number) — **working-tree capture**; the version committed at HEAD carries the earlier `2026-12-17T07:22:24.043Z` capture (same contract, `totalRows = 2591`) |
| `kb-vector-rollback-drill-d2a.json` | 2026-12-16T19:12:15.993Z | live row survived · ticket rows deleted · second rollback refused · corpus restored |
| Backlog knob proof (read-only PLAN, project `3e268111b055`) | 2026-12-17 | scanned 15 040 · `skippedContextOverflow = 14 886` · actionable 154 · 0 LLM call |

---

## 8. Deployment Instructions

The step-by-step procedure, the exact commands, the environment-variable matrix and the command/flag traceability table live in the Deployment Guide:

- **[DPG.md](DPG.md)** — Sections 1 … 10 (the Markdown document is the authoritative artefact of this retro-fit). The DOCX exporter is **available again** — known issue **B-4 is CLOSED** since D45 (2026-12-18) — but the DOCX rendering of this retro-fit is **not** part of the current amend (only `DPG.md` and `RLN.md` are in scope); it can be produced on request with `export_docx`.

### 8.1 Quick Reference

| Step | Action | Estimated Time | Write? |
|------|--------|----------------|--------|
| 1 | Approval, maintenance mode, fresh `npm run db:backup` | 15 min | No (backup file only) |
| 2 | Deploy the new backend image by digest (runs the migration-009 startup-ensure — a **no-op** on prod, O-1) | 10 min | **Yes — W1** (already executed on prod by the startup-ensure, O-1) |
| 3 | `npm run kb:vector:migrate:plan` (read-only) | 5 min | No — zero writes to vector/KB data |
| 3a | Re-verify the prod schema state (O-1) — read-only `information_schema` / `pg_indexes` queries (DPG `7.5`, `PROD-2a`) | 2 min | No |
| 4 | `npm run kb:vector:migrate:apply` (DDL 008 + backfill + first HNSW build) | 15 min | **Yes — W2/W3** |
| 5 | `npm run kb:vector:drain:plan` then `:apply` (re-embed + final REINDEX/ANALYZE) | 30 min | **Yes — W4/W5** |
| 6 | Verification (`kb:vector:verify`, `benchmark:explain`, the suite, the two API endpoints, the logs) | 45 min | No |
| 7 | Go-Live checklist signed, exit maintenance mode | 10 min | No |
| **Total** | | **≈ 2 h 12 min** | W1–W5 only after the final approval |

> The backlog recovery (`kb:backlog:requeue:apply` / `kb:backlog:drain:apply`) is **not** part of this window. It needs a separate approval and the knob stays OFF.

---

## 9. Rollback Plan

The full procedure, the decision criteria and the "do NOT roll back" list are in [DPG.md](DPG.md) `8`.

**Rollback Decision Criteria:**

- the health endpoint fails or the container cannot start;
- the verification checklist reports a **failed** check (count mismatch, dimension mismatch, hash rows in the ONNX column, model mismatch);
- the HNSW plan regresses to a sequential scan on the real query shape (corpus above 10 000 rows);
- the search error rate rises by more than 5 % against the baseline, or the p95 latency degrades by more than 50 %;
- any smoke test fails, or the row count / provenance is corrupted.

**Do not roll back for:** the reporting-only drift metric, a `not measured` entry on a small corpus, the open MINOR items of `4.2`, the fact that the 14 886 long-context failures were not re-queued, a missing evidence artefact (HOLD and re-capture instead), or the **migration-009 schema state on `pending_tasks` (O-1)** — it is additive, idempotent and compatible with a pre-009 runtime, and it carries no data loss, so **no schema rollback is required and none is performed**.

**Rollback commands:** `npm run kb:vector:rollback:plan` → `npm run kb:vector:rollback:apply` (with `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` when live rows exist). The rollback deletes only the ticket-owned provenance rows, preserves the live rows and runs inside a transaction; it refuses with zero writes when live rows are present and the preserve flag is not set. **It never touches the `pending_tasks` schema** — that is outside the rollback scope by design (see `4.4`).

**Estimated Rollback Time:** ≈ 45 min for the scoped rollback (stop → rollback → previous image → configuration → verification); ≈ 60 min plus the data-loss window for a full database restore from the fresh dump (DBA, last resort, explicit approval required).

---

## 10. Contacts

| Role | Name | Contact | Responsibility |
|------|------|---------|---------------|
| Release Manager / Release Owner | _to be recorded_ | _to be recorded_ | Release coordination and final production approval |
| Dev Lead | _to be recorded_ | _to be recorded_ | Technical issues |
| QA Lead | _to be recorded_ | _to be recorded_ | Testing sign-off |
| DevOps | _to be recorded_ | _to be recorded_ | Deployment execution |
| DBA | _to be recorded_ | _to be recorded_ | Backup / restore decision |
| On-call Ops | _to be recorded_ | _to be recorded_ | Runtime replacement command + maintenance mode |
| Business Owner | _to be recorded_ | _to be recorded_ | Business sign-off |

---

## 11. Approval

### 11.1 Approval Table

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Dev Lead | | | ☐ Approved |
| QA Lead | | | ☐ Approved |
| Ops Lead | | | ☐ Approved |
| Business Owner | | | ☐ Approved |
| Release Manager | | | ☐ Approved |
| **Release Owner / User** | | | ☐ **Approved production writes** |

### 11.2 Go-Live Checklist (Release Owner / User)

| # | Item | Evidence | Sign-off |
|---|------|----------|----------|
| 1 | Release version is 1.56.0; no bump, no tag, no VSIX publish | `backend/package.json:3` | ☐ |
| 2 | UAT evidence is complete and matches `7.2` | artefact links | ☐ |
| 3 | QA verdict **APPROVED** — Wave 0' is closed (C-1 / C-2 / C-3 verified) | `documents/SA4E-467/TEST-REPORT.md`, commit `747c3222` | ☑ **Verified** |
| 4 | CI published the `production`-target image and its immutable digest | workflow summary | ☐ |
| 5 | Production runtime owner + exact replacement command recorded | release ticket | ☐ |
| 6 | Fresh `npm run db:backup` completed; dump path + byte size recorded | backup output | ☐ |
| 7 | `sa4e-postgres` still runs and still mounts `sa4e_postgres_data` | `docker inspect` | ☐ |
| 8 | Maintenance mode enabled | ops channel | ☐ |
| 9 | The vector PLAN measured `sa4e_db` with zero writes **to vector/KB data** | `kb-vector-migrate-plan.report.json` | ☐ |
| 10 | DDL 008 + backfill exited 0 | `kb-vector-migrate-apply.report.json` | ☐ |
| 11 | Re-embed + final REINDEX / ANALYZE exited 0 | `kb-vector-drain-apply.report.json` | ☐ |
| 12 | Verification / explain / suite all green | DPG `7.1` | ☐ |
| 13 | Vector stats and health answer 200; the unauthenticated call answers 401 | DPG `7.2` | ☐ |
| 14 | `legacyTextDrift.population` is a number | DPG `7.2` | ☐ |
| 15 | Logs show no migration-009 warning and no `[KbVector]` error | DPG `7.3` | ☐ |
| 16 | Monitoring / dashboard green | DPG `7.4` | ☐ |
| 17 | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` stayed OFF; no backlog write was executed | operator transcript | ☐ |
| 18 | Rollback target (previous digest + fresh backup path) reachable | DPG `8.3` | ☐ |
| 19 | Final approval for the production writes recorded | this table | ☐ |
| 20 | **Prod schema state (O-1) acknowledged and re-verified** — `pending_tasks` has 20 columns + the 3 migration-009 indexes; **no** schema rollback was performed | RLN `4.4` + DPG `7.5` / PROD-2a output | ☐ **Required** |

## Amend 1.2 (2026-12-24): SA4E-459 fixes
- New runtime surface: `POST/GET /api/v1/generate` (`/health`, `/metrics`, `/:id`, SSE, async job), MCP `mem_generate`, migration 022. Anti-hack controls (ingress scan, output guard, query cap, rate limit, masking) are part of the ingest, search and generation paths.
- `KB_HYBRID_SEARCH_ENABLED` stays OFF by default. The default is an open decision for the user (`documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md`).
- Chunk re-ingest replaces chunks. Old entries are not re-chunked automatically.
- Not done: production vector migration and drain, backlog drain, real-LLM evidence. See `AC-VERIFICATION-REPORT.md`, section "Sau khi sửa".

## Release notes — SA4E-459 hoàn thiện (2026-12-24, nhánh SA4E-445, chưa phát hành)

### Tính năng mới (đều tắt mặc định, bật trong Configuration → kbRag, không cần restart)
- **Tìm kiếm hybrid** (SA4E-461): `kbRag.hybridSearchEnabled` / env `KB_HYBRID_SEARCH_ENABLED`.
- **Reranker** (SA4E-469): mô hình đa ngôn ngữ `bge-reranker-v2-m3`, NDCG@10 +14,7 % trên câu hỏi tiếng Việt.
- **CRAG** (SA4E-470): trả "không đủ dữ liệu" kèm lý do thay vì kết quả không liên quan.
- **Doc-graph** (SA4E-471): liên kết tài liệu tự cập nhật khi ingest/sửa/xóa; đi 2 bước khi tìm kiếm.
- **Self-RAG** (SA4E-472): chat tự quyết có cần tra KB.
- **Multimodal ingest** (SA4E-473): draw.io, Office, ảnh, PDF scan.
- **Self-learning** (SA4E-474): citation thật, điểm chất lượng, hàng chờ nâng cấp; bộ đếm ở trang KB Quality.
- **Web ingest** (SA4E-478): allowlist, chống SSRF, giữ quarantine chờ duyệt.

### Sửa lỗi trong đợt hoàn thiện
- Che khóa bí mật không còn để lộ đuôi khóa khi các mẫu phát hiện chồng nhau (SA4E-463, `17d28922`).
- Bật hybrid trên DB chưa có kho chunk trả lỗi rõ `HYBRID_CHUNK_SCHEMA_MISSING` thay vì lỗi SQLite (SA4E-461, `2af48357`).
- Cạnh doc-graph trên PostgreSQL không còn luôn bằng 0 (SA4E-471).
- CRAG không che lỗi tìm kiếm thật (SA4E-470).

### Việc cần làm khi phát hành
Xem `.agents/tasks/sa4e-459-complete/user-actions.md` (migration 010/020/022/009, apply backfill/drain, tải mô hình reranker, chọn allowlist web).
