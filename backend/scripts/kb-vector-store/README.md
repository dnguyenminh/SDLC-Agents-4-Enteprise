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

The non-suffixed aliases (`kb:vector:migrate`, `kb:vector:drain`,
`kb:vector:rollback`, `kb:vector:benchmark`) default to **PLAN**.

`verify`, `verify:drift` and `benchmark:plan` are **read-only**: their mode is
FIXED to PLAN. Setting `KB_VECTOR_MODE=apply` on them exits `2` with
`KB_VECTOR_MODE_CONFLICT`.

---

## 2. The environment variables

| Variable | Meaning | Default |
|----------|---------|---------|
| `KB_VECTOR_MODE` | `plan` \| `apply` — the requested mode | `plan` |
| `KB_VECTOR_TARGET_DB` | The target database name | `sa4e_db_uat` |
| `KB_VECTOR_ALLOW_WRITE` | `1` enables the write path | `0` |
| `KB_VECTOR_ALLOW_PROD` | `1` allows a run against `sa4e_db` | `0` |
| `KB_VECTOR_BACKUP_VERIFIED` | `1` asserts that a verified backup exists | `0` |
| `KB_VECTOR_LIMIT` | The maximum number of rows processed | unlimited |
| `KB_VECTOR_BATCH_SIZE` | The batch size of the writes | 100 |
| `KB_VECTOR_CONCURRENCY` | The ONNX inference concurrency | 16 |
| `KB_VECTOR_SAMPLE` | The sample size of the verification | 100 |
| `KB_VECTOR_REEMBED_SAMPLE` | The number of quarantined rows to re-embed | 0 (none) |
| `KB_VECTOR_DRIFT_MEASURE` | `1` enables the drift measurement | `0` |
| `KB_VECTOR_DRIFT_LIMIT` | The population of the drift measurement (0 = all) | 0 |
| `KB_VECTOR_MARK_STALE` | `1` marks the stale rows | `0` |
| `KB_VECTOR_REQUEUE_STALE` | `1` re-queues the stale rows | `0` |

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

| Code | Meaning |
|------|---------|
| `KB_VECTOR_MODE_CONFLICT` | Two mode signals disagree (or a read-only command got `apply`) |
| `KB_VECTOR_WRITE_NOT_ALLOWED` | `KB_VECTOR_ALLOW_WRITE` is not `1` |
| `KB_VECTOR_BACKUP_NOT_VERIFIED` | `KB_VECTOR_BACKUP_VERIFIED` is not `1` |
| `KB_VECTOR_PROD_NOT_ALLOWED` | The measured database is prod and `KB_VECTOR_ALLOW_PROD` is not `1` |
| `KB_VECTOR_TARGET_NOT_ALLOWED` | The measured database is not in the allow-list |
| `KB_VECTOR_TARGET_MISMATCH` | The measured database differs from the declared target |
| `KB_VECTOR_NO_PGVECTOR` | The `vector` extension is missing (zero writes) |
| `KB_VECTOR_PGVECTOR_TOO_OLD` | pgvector < 0.5.0 (zero writes) |
| `KB_VECTOR_UNSUPPORTED_PG_VERSION` | PostgreSQL < 12 (zero writes) |
| `KB_VECTOR_MIGRATION_ALREADY_RUNNING` | Another run holds the advisory lock |
| `KB_VECTOR_NO_DATABASE_URL` | The connection could not be opened |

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

# 5. The limited re-embed proof (the ONNX backend, a bounded sample).
$env:KB_VECTOR_REEMBED_SAMPLE='20'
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
| `kb-vector-drain-{plan,apply}.report.json` | the drain |
| `kb-vector-rollback-{plan,apply}.report.json` | the rollback drill |

The `*.log` files next to them are the **console transcripts** captured by the
operator (`Tee-Object`) — the transcript always starts with the self-proving
header, the `*.report.json` is the machine-readable artefact.

---

## 10. The guardrails

- ❌ NEVER `docker compose down -v`, `docker volume rm`, `docker volume prune`,
  `docker system prune`, `docker rm -f sa4e-postgres`.
- ❌ NEVER write to `sa4e_db` (prod) without `KB_VECTOR_ALLOW_PROD=1` **and**
  an explicit SM instruction.
- ❌ NEVER run `npm run <alias> -- --flag` — the flags live in `package.json`.
- ✅ ALWAYS run `npm run db:uat:backup` before every UAT write.
- ✅ ALWAYS start with the PLAN alias and read the report.
