# KB Vector Store v2 — operator runbook (SA4E-467)

This folder holds the five operator commands of the KB vector store v2
(pgvector + HNSW ANN). The scripts are **never** invoked with
`npm run <alias> -- --flag`: every flag lives inside the `package.json` script
string, and the authority is always the environment (`KB_VECTOR_*`).

> The design source of truth is `documents/SA4E-467/TDD.md` (§4.8 CLI contract,
> §9.3 benchmark, §11 drain/dead-letter). This runbook is the operational view
> of that contract — it never overrides the TDD.

---

## 1. The commands

| Alias | What it does | Mode | Writes? |
|-------|--------------|------|---------|
| `npm run kb:vector:migrate:plan` | Plans the legacy `bytea` → `vector(384)` backfill | PLAN | no |
| `npm run kb:vector:migrate:apply` | Runs the DDL + the backfill | APPLY | yes |
| `npm run kb:vector:verify` | Verifies V-1 … V-10 (counts, provenance, HNSW) | PLAN (fixed) | no |
| `npm run kb:vector:verify:drift` | Measures the legacy-text drift metric | PLAN (fixed) | no |
| `npm run kb:vector:drain:plan` / `:apply` | Drains the `VECTOR_EMBEDDING` task queue | PLAN / APPLY | apply only |
| `npm run kb:vector:rollback:plan` / `:apply` | Drops the ANN + provenance DDL | PLAN / APPLY | apply only |
| `npm run kb:vector:benchmark:plan` / `:apply` | The recall@10 / p95 benchmark | PLAN / APPLY | apply only (seeds 12,000 rows) |
| `npm run kb:vector:benchmark:explain` | Captures the EXPLAIN of the **real** production query shape (the `JOIN knowledge_entries` included) — the T+3-7 artefact | PLAN (fixed) | no |

The non-suffixed aliases (`kb:vector:migrate`, `kb:vector:drain`,
`kb:vector:rollback`, `kb:vector:benchmark`) default to **PLAN**.

`verify`, `verify:drift`, `benchmark:plan` and `benchmark:explain` are
**read-only**: their mode is FIXED to PLAN. Setting `KB_VECTOR_MODE=apply` on
them exits `2` with `KB_VECTOR_MODE_CONFLICT`.

> **⚠️ The drain is a MAINTENANCE-WINDOW operation (D9 / G-6).** The APPLY
> mode of the drain re-embeds the vectors and then REINDEXes the ANN graph
> (`REINDEX INDEX idx_kv_embedding_hnsw` — **without** `CONCURRENTLY`) ⇒
> PostgreSQL takes an **ACCESS EXCLUSIVE lock** on the index (and on the
> table for the duration of the rebuild) ⇒ the writes of the running workers
> are BLOCKED while it runs. The whole T+3 chain (drain ⇒ re-embed ⇒
> benchmark ⇒ EXPLAIN) therefore belongs inside a maintenance window, never
> against a live writer. `REINDEX` cannot run inside a transaction block ⇒
> the drain calls it OUTSIDE its transaction. When the index does not exist
> yet, the drain publishes `indexRebuildRequired: true` and the operator runs
> the T+3-4 command of the migration (`REINDEX INDEX …; ANALYZE
> knowledge_vectors;`).

> **The CLI contract K1** — the flag of a command lives **INSIDE** its alias
> (never `npm run x -- --flag`: npm ≥ 11.12.0 swallows the flag after one
> `--`). `benchmark:explain` therefore has its own alias instead of a flag on
> `benchmark:plan`.

### 1.1 The folder layout

Every file stays ≤ 200 lines (the repo standard). The five entry points keep
their name and their behaviour; the implementation lives in `lib/`:

| File | Responsibility |
|------|----------------|
| `kb-vector-lib.mjs` | the public façade of the shared runtime |
| `lib/kb-vector-errors.mjs` | the refusal codes, the header, `refuse()` |
| `lib/kb-vector-mode.mjs` | the mode resolution (K1/K2/K3) |
| `lib/kb-vector-db.mjs` | the connection, the pre-flight (P-1…P-8), the advisory lock |
| `lib/kb-vector-evidence.mjs` | the JSON artefacts of `evidence/` |
| `lib/kb-vector-onnx.mjs` | the REAL ONNX backend loader (cache-first) |
| `lib/benchmark/**` | the corpus, the scans, the report of the benchmark |
| `lib/migrate/**` | the read side / the write side of the backfill |
| `lib/verify/**` | the checks, the embedding checks, the ANN plan evidence |
| `lib/drain/**` | the task lifecycle of the bounded drain |
| `lib/guard/**` | the model-space guard (RE-A-2) of every embedding write path |
| `lib/rollback/**` | the rollback scope (the ticket rows vs the live rows) |
| `check-suite-467.mjs` | the no-silent-skip gate of the 467 suite (U-20) |

The PURE parts (the recall statistics, the ANN plan verdict) live in
`backend/src/modules/memory/vector/` and are unit-tested there.

---

## 2. The environment variables

| Variable | Meaning | Default |
|----------|---------|---------|
| `KB_VECTOR_MODE` | `plan` \| `apply` — the requested mode | `plan` |
| `KB_VECTOR_TARGET_DB` | The target database name | `sa4e_db_uat` |
| `KB_VECTOR_ALLOW_WRITE` | `1` enables the write path | `0` |
| `KB_VECTOR_ALLOW_PROD` | `1` allows a run against `sa4e_db` | `0` |
| `KB_VECTOR_BACKUP_VERIFIED` | `1` asserts that a verified backup exists | `0` |
| `KB_VECTOR_LIMIT` | The maximum number of rows processed | `0` = unlimited (the migrate) · `244` (the drain) |
| `KB_VECTOR_DRAIN_SCOPE` | The scope of the drain — `all` (every PENDING `VECTOR_EMBEDDING` task) \| `stale` (only the tasks the re-enqueue created) | `all` |
| `KB_VECTOR_BATCH_SIZE` | The batch size of the writes | `500` (the migrate) · `50` (the drain) |
| `KB_VECTOR_CONCURRENCY` | The ONNX inference concurrency | `16` (the migrate) · `2` (the drain) |
| `KB_VECTOR_SAMPLE` | The sample size of the verification (V-2 … V-4) | `200` |
| `KB_VECTOR_REEMBED_SAMPLE` | The number of quarantined rows to re-embed (V-6 — the **stratified** sample) | `50` |
| `KB_VECTOR_EXPECTED_TOTAL` | The expected row count of V-1 (the assertion is `count === expectedTotal`, never `> 0`) | 2591 |
| `KB_VECTOR_DRIFT_MEASURE` | `1` enables the drift measurement | `0` |
| `KB_VECTOR_DRIFT_LIMIT` | The population of the drift measurement (0 = all) | 0 |
| `KB_VECTOR_MARK_STALE` | `1` marks the stale rows | `0` |
| `KB_VECTOR_REQUEUE_STALE` | `1` re-queues the stale rows | `0` |
| `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` | `1` allows the rollback to delete the live (`live_onnx`) rows | `0` (the rollback refuses) |
| `KB_VECTOR_BENCH_SEED` | The PRNG seed of the synthetic corpus | `20261216` |
| `KB_VECTOR_BENCH_CORPUS` | The number of seeded rows | `12000` |
| `KB_VECTOR_BENCH_QUERIES` | The number of held-out queries | `200` |
| `KB_VECTOR_BENCH_KEEP_SEED` | `1` keeps the seeded corpus (the cleanup is skipped) | `1` |
| `KB_VECTOR_BENCH_REPETITIONS` | The repetitions per query per arm (P-3) | `5` |
| `KB_VECTOR_BENCH_WARMUP` | The warm-up queries per arm (P-2) | `20` |
| `KB_VECTOR_BENCH_BOOTSTRAP` | The paired bootstrap resamples of the 95 % CI (P-8) | `10000` |
| `KB_VECTOR_BENCH_INTERIM` | `1` allows an INTERIM artefact on a stale corpus (the artefact is flagged `provisional`) | `0` (the benchmark refuses) |
| `KB_VECTOR_BENCH_RUN_LABEL` | A label that adds a run-labelled artefact (`kb-vector-benchmark-apply-<label>.report.json`) | — |
| `KB_VECTOR_MIN_PG_MAJOR` | The minimum PostgreSQL major version — it may only **LOWER** the gate (12) | 12 |
| `KB_VECTOR_MIN_PGVECTOR` | The minimum pgvector version — it may only **LOWER** the gate (0.5.0) | 0.5.0 |
| `KB_VECTOR_EVIDENCE_DIR` | The directory of the artefacts (relative to the repo root) | `documents/SA4E-467/evidence` |

### 2.1 The connection-level variables (TDD §12.1)

The `KB_VECTOR_*` variables configure the 467 layer; the connection itself is
resolved by §7 of this runbook from the environment:

| Variable | Meaning | Default |
|----------|---------|---------|
| `DATABASE_URL` / `DATABASE_URL_FILE` | The PostgreSQL connection (the container secret) | the prod Docker secret |
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | The standard libpq variables — inherited from `DATABASE_URL` | the `database.json` credential store |
| `CODE_INTEL_PORT` | The backend HTTP port (the health endpoint of the runtime) | `48721` |

The DevOps UAT layer has its own signals (`DB_UAT_APPLY=1` · `DB_UAT_DOWN=1` ·
`DB_UAT_TARGET` · `DB_UAT_SOURCE`) — they belong to `db:uat:*`, not to the
`kb:vector:*` layer.

`KB_VECTOR_MARK_STALE=1` **and** `KB_VECTOR_REQUEUE_STALE=1` together are a
mutual exclusion ⇒ exit `2` with `KB_VECTOR_MODE_CONFLICT` and ZERO writes.

---

## 3. The three APPLY conditions

An APPLY run needs **all three** conditions simultaneously — otherwise the
script prints ONE reason line on stderr and exits `2` with ZERO writes:

1. the target database is in the allow-list — `sa4e_db_uat`, or `sa4e_db`
   (prod) **only** when `KB_VECTOR_ALLOW_PROD=1`;
2. `KB_VECTOR_ALLOW_WRITE=1`;
3. `KB_VECTOR_BACKUP_VERIFIED=1`.

The database name is **re-read from the server** (`current_database()`) — the
declared target is never trusted. A `DATABASE_URL` pointing at prod without
`KB_VECTOR_ALLOW_PROD=1` exits with `KB_VECTOR_PROD_NOT_ALLOWED`.

---

## 4. The self-proving header

Every run prints the header as its **first stdout line**:

```
argv: [...] · env: KB_VECTOR_MODE=plan KB_VECTOR_TARGET_DB=sa4e_db_uat KB_VECTOR_ALLOW_WRITE=0 KB_VECTOR_ALLOW_PROD=0 KB_VECTOR_BACKUP_VERIFIED=0 · mode: PLAN
```

---

## 5. The refusal codes

| Code | Meaning | Layer |
|------|---------|-------|
| `KB_VECTOR_MODE_CONFLICT` | Two mode signals disagree (or a read-only command got `apply`) | the CLI |
| `KB_VECTOR_WRITE_NOT_ALLOWED` | `KB_VECTOR_ALLOW_WRITE` is not `1` | the CLI |
| `KB_VECTOR_BACKUP_NOT_VERIFIED` | `KB_VECTOR_BACKUP_VERIFIED` is not `1` | the CLI |
| `KB_VECTOR_PROD_NOT_ALLOWED` | The measured database is prod and `KB_VECTOR_ALLOW_PROD` is not `1` | the CLI |
| `KB_VECTOR_WRONG_DATABASE` | The measured database is not in the allow-list, or it differs from the declared target | the CLI |
| `KB_VECTOR_NO_PGVECTOR` | The `vector` extension is missing (zero writes) | the **script** pre-flight |
| `KB_VECTOR_EXTENSION_MISSING` | The `vector` extension is missing — the **startup-ensure** NEVER creates it (a DBA action) | the startup-ensure |
| `KB_VECTOR_PGVECTOR_TOO_OLD` | pgvector < 0.5.0 (zero writes) | the pre-flight |
| `KB_VECTOR_UNSUPPORTED_PG_VERSION` | PostgreSQL < 12 (zero writes) | the pre-flight |
| `KB_VECTOR_MIGRATION_ALREADY_RUNNING` | Another run holds the advisory lock | the CLI |
| `KB_VECTOR_NO_DATABASE_URL` | The connection could not be opened | the pre-flight |
| `KB_VECTOR_MODEL_MISMATCH` | The searchable corpus lives in another vector space (RE-A-2) — ZERO writes | the guard (the three write paths) |
| `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` | `pending_tasks.content_hash` is missing (SA4E-468 migration 009 must land first) — ZERO writes | the migration |
| `KB_VECTOR_BENCH_STALE_CORPUS` | The benchmark corpus still holds stale rows (G-1 fails) — ZERO writes | the benchmark |
| `KB_VECTOR_V7_PROOF_INVALID` | The ≥10k benchmark artefact is **not an admissible V-7 proof** (a legacy `explain` schema, `gates.passed !== true`, `provisional === true` or `staleRows !== 0`) — the artefact is **engineering data only** | the V-7 reader |
| `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT` | The rollback found live (`live_onnx`) rows — ZERO writes unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` | the rollback |

---

## 6. The standard UAT sequence

```bash
cd backend

# 1. The backup — MANDATORY before every write.
npm run db:uat:backup

# 2. The plan — read-only, prints the counts it WOULD change.
npm run kb:vector:migrate:plan

# 3. The apply — the three conditions must be set in the environment.
$env:KB_VECTOR_ALLOW_WRITE='1'
$env:KB_VECTOR_BACKUP_VERIFIED='1'
npm run kb:vector:migrate:apply

# 4. The verification — V-1 … V-10.
npm run kb:vector:verify

# 5. The limited re-embed proof (the ONNX backend, a bounded stratified sample).
$env:KB_VECTOR_REEMBED_SAMPLE='50'
npm run kb:vector:verify:drift

# 6. The benchmark (the recall@10 / p95 artefact).
npm run kb:vector:benchmark:plan
```

> PowerShell: `$env:VAR = '1'` — the values are read from the environment, not
> from the command line.

---

## 7. The connection resolution

1. `DATABASE_URL` — the endpoint comes from the environment;
2. the standard `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE`;
3. the repo credential store `backend/.code-intel/database.json`
   (`engines[activeEngine]` → `host`, `port`, `username`, `password`) with the
   database replaced by `KB_VECTOR_TARGET_DB`.

NEVER a hardcoded host / port / password.

---

## 8. The advisory lock

Every write path takes
`pg_try_advisory_lock(hashtext('sa4e_kb_vector_migration'))` before the first
DDL / DML. A `false` result exits `2` with
`KB_VECTOR_MIGRATION_ALREADY_RUNNING` — two operators can never migrate the
same database at the same time.

---

## 9. The evidence artefacts

The scripts write their reports under `documents/SA4E-467/evidence/`:

| Artefact | Written by |
|----------|------------|
| `kb-vector-migrate-{plan,apply}.report.json` | the migration |
| `kb-vector-verify.report.json` | the verification (V-1 … V-10) |
| `kb-vector-drift.json` | the drift measurement (served by the API) |
| `kb-vector-benchmark.json` | the benchmark (recall@10, p50/p95/p99, EXPLAIN) |
| `kb-vector-benchmark-{plan,apply}.report.json` | the benchmark (the same content) |
| `kb-vector-benchmark-{plan,apply}-<label>.report.json` | the benchmark (one labelled run — the median-of-3 drill) |
| `kb-vector-benchmark-median-of-3.{json,md}` | the median summary of the three labelled runs |
| `kb-vector-drain-{plan,apply}.report.json` | the drain |
| `kb-vector-rollback-{plan,apply}.report.json` | the rollback drill |
| `kb-vector-suite-467.report.json` | the no-silent-skip gate of the 467 suite (U-20) |

The `*.log` files next to them are the **console transcripts** captured by the
operator (`Tee-Object`) — the transcript always starts with the self-proving
header, the `*.report.json` is the machine-readable artefact.

### 9.1 The V-7 check and the corpus size

TDD §4.8.3 defines **V-7 on the ≥10k corpus**: `EXPLAIN (ANALYZE, BUFFERS)`
the ANN query and expect `Index Scan using idx_kv_embedding_hnsw` — not a
`Seq Scan`. On a SMALL corpus the PostgreSQL planner legitimately prefers a
sequential scan (the whole table fits in the cache and the top-N sort is
cheaper) — that is not a defect of the ANN index.

The verifier therefore measures the plan of the current database **and** reads
the ≥10k proof from the benchmark artefact
(`kb-vector-benchmark-apply.report.json`, the EXPLAIN of the 12,000-row
seeded corpus). The verdict is published in `explainVerdict`:

- corpus ≥ 10,000 → the plan of THIS database decides;
- corpus < 10,000 → the ≥10k benchmark proof decides;
- no ≥10k proof yet → the check is NOT APPLICABLE (it never fails on a small
  corpus).

> **The plan depends on the table shape, not only on the index.** Below 10,000
> rows the planner legitimately prefers a sequential scan (the whole table fits
> in the cache and the top-N sort is cheaper) ⇒ **the ratio measured on a
> sub-10k corpus is NOT interpretable** — it compares "a cached sequential
> scan" with "an index scan", not "exact" with "ANN". The sub-10k numbers are
> engineering data only; the interpretable measurement is the ≥10k corpus
> (the T+3 chain of §12.5).

> **⛔ CORRECTED CONCLUSION (TDD v3.0 §0 D-4 / §9.3.1 G-5).** The reason is
> **NOT** "the index is not used". Below ~10,000 rows the planner's choice
> depends on the **SHAPE of the query**: the benchmark's ANN arm chose
> `Index Scan using idx_kv_embedding_hnsw` (`usesIndex: true`, server
> `Execution Time 0,652 ms`) while the same shape in `verify-vectors` chose a
> `Seq Scan` ⇒ the plan is **unstable at that scale** and the exact arm of the
> same shape may well be a `Seq Scan` ⇒ **the client-side ratio on a sub-10k
> corpus is NOT interpretable** (the protocol floor + the clock quantisation
> dominate it — the harness now uses **`performance.now()`** (P-4a), not
> `Date.now()`). The **server-side** ratio of that very run was
> already **7,93×** (`5,173 / 0,652`) ⇒ the defect was in the **client-side
> measurement + the corpus size**, NOT in HNSW. The official measurement MUST
> run on a corpus of **≥ 10,000 rows** (§12.5 T+3).
>
> **Measured on the UAT (2,010 searchable rows) — the plan MAY flip.** The
> committed captures show the HNSW **is** used at that scale
> ([`evidence/kb-vector-verify.report.json`](../../../documents/SA4E-467/evidence/kb-vector-verify.report.json)
> → `explain.plan` = `Index Scan using idx_kv_embedding_hnsw`, and
> [`evidence/kb-vector-real-shape-explain.report.json`](../../../documents/SA4E-467/evidence/kb-vector-real-shape-explain.report.json)
> → `realShapeVerdict.usesIndex: true`, `annIndexNames: ["idx_kv_embedding_hnsw", …]`,
> `corpus.searchable: 2010`) — but at that scale the choice **may** change
> between two captures of the same JOIN query (a btree `Index Scan using
> idx_kv_entry` instead of the HNSW) ⇒ the plan is **not a property of the
> index** ⇒ this is why the proof must name the index (see §9.1.2) and why the
> official run needs ≥ 10,000 rows.

### 9.1.1 The admissibility of the ≥10k proof (G-3)

The V-7 reader is STRICT — it reads the **M4** `explain` schema
(`explain.ann.usesIndex` + `explain.exact.usesSeqScan`) and applies the
**evidence-acceptance rule** (TDD §9.3.4):

```
gates.passed === true   AND   provisional === false   AND   staleRows === 0
```

An artefact that fails one of those conditions — or that carries the **legacy
flat** `explain` (`{ "plan": "…", "usesIndex": true }`) — is **REJECTED** with
`KB_VECTOR_V7_PROOF_INVALID` and published in `explainVerdict.proofRejection`.
A rejected artefact is **engineering data only**: it can never sign V-7, and
the reader never treats a missing field as `false`.

⇒ The legacy `kb-vector-benchmark-apply.report.json` (a flat `explain`, a
`gates.g1 = true` next to `staleRows = 581`) is **orienting only** — it has
**no evidentiary value** for V-7, AC-A.4 or AC-A.5.

### 9.1.2 What `usesIndex` means (G-5 — the ANN index, not "any index")

`usesIndex` means **"the plan uses the ANN (HNSW) index"**
(`idx_kv_embedding_hnsw`), NOT "the plan uses an index":

- the production query JOINs `knowledge_entries` ⇒ its plan can contain the
  join's **btree** `Index Scan on knowledge_vectors` even when the HNSW is
  **not** used ⇒ a loose "any index scan" test would sign a false PASS;
- the plan text now publishes the index name
  (`Index Scan using idx_kv_embedding_hnsw on knowledge_vectors`) and the
  artefacts publish `indexNames[]` — the proof is readable, not inferred.

The loose proxy stays available as `usesAnyIndexScan` (transparency only —
never a V-7 proof). The reader of the ≥10k artefact applies the same rule
(`ann-plan-evidence.ts`): a plan whose only index scan is the join's btree
**fails** V-7 on a ≥10k corpus.

### 9.2 The benchmark guard G-1 (the stale corpus)

The benchmark measures the RECALL of the ANN path — a recall measured on a
corpus that still holds stale rows (`needs_reindex = true`) is meaningless:
the stale rows live in no vector space. G-1 is therefore
`COUNT(*) WHERE needs_reindex = true = 0` and `gates.g1` publishes it.

- Without `KB_VECTOR_BENCH_INTERIM=1` the benchmark **refuses** with
  `KB_VECTOR_BENCH_STALE_CORPUS` and writes NOTHING.
- With `KB_VECTOR_BENCH_INTERIM=1` the artefact is published as an **interim**
  measurement: it carries `provisional: true`, `provisionalReason`,
  `interim: true`, `gates.g1: false` and the raw `staleRows`, and the console
  prints the banner **"KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"** — the artefact is
  engineering data, never the proof of AC-A.4 / AC-A.5.

### 9.3 The rollback scope (B1)

The rollback deletes **the rows of this ticket only** —
`provenance_source IN ('legacy_bytea_converted', 'legacy_bytea_hash_space',
'onnx_reembed', 'benchmark_seed')`. The live rows (`live_onnx`) of the running
system are NEVER touched.

- A rollback that finds live rows **refuses**: exit ≠ 0 with
  `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT` and **ZERO writes**. The report
  carries `preservedLiveRows`, `deletedBySource` and
  `refusedBecauseLiveRows: true`.
- `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` is the explicit opt-in that deletes the
  live rows as well.
- "0 rows of the ticket" is the D-2 acceptance criterion — NOT "0 rows in
  total": the live rows may (and must) survive.

### 9.4 The no-silent-skip gate (U-20)

```bash
node backend/scripts/kb-vector-store/check-suite-467.mjs
```

The gate runs the 467 suites and counts `skippedTests` / `executedTests`. A
skipped test (a missing fixture, an unreachable database) is never a green
run ⇒ the gate exits `≠ 0` when `skippedTests > 0` and writes
`kb-vector-suite-467.report.json`.

### 9.5 The timeout behaviour of the ANN path

The ANN deadline is enforced **in the application**: `withTimeout()`
(`src/modules/memory/vector/vector-timeout.ts`) rejects the query with
`ann_timeout_after_<ms>ms` when the budget is exceeded, and the read path
degrades to the exact scan (the breaker records the failure).

The in-flight statement is **NOT** cancelled by the server: the service uses
**no `pg_cancel_backend`** and needs none — the query runs inside a
transaction (`BEGIN` + `SET LOCAL hnsw.ef_search` + the SELECT + `COMMIT`),
so when the deadline fires the transaction is closed by the transaction
wrapper and the connection returns to the pool in a clean state. The server
finishes the statement on its own; the read path has already degraded.

⇒ **The accepted limitation (F7):** the guard bounds the LATENCY observed by
the CALLER, not the server-side work. `pg_cancel_backend` would need a second
connection and a backend PID, and it would cancel work that may still be
useful ⇒ the behaviour is **documented, not changed**.

---

## 10. The guardrails

- ❌ NEVER `docker compose down -v`, `docker volume rm`, `docker volume prune`,
  `docker system prune`, `docker rm -f sa4e-postgres`.
- ❌ NEVER write to `sa4e_db` (prod) without `KB_VECTOR_ALLOW_PROD=1` **and**
  an explicit SM instruction.
- ❌ NEVER run `npm run <alias> -- --flag` — the flags live in `package.json`.
- ✅ ALWAYS run `npm run db:uat:backup` before every UAT write.
- ✅ ALWAYS start with the PLAN alias and read the report.
