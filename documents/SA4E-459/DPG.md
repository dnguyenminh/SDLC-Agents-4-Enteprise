# Deployment Guide (DPG)

## SDLC-Agents-4-Enterprise — SA4E-459: KB Vector Store v2 and Enrichment Backlog Wave 0'

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-459` (Epic; covers SA4E-467 and SA4E-468) |
| Title | KB vector store v2, pgvector/HNSW migration, and bounded enrichment-backlog recovery |
| Author | DevOps Agent |
| Document Version | 1.0 |
| Release Version | `1.56.0` |
| Date | 2026-12-18 |
| Status | **Ready for User approval — UAT verified; PROD not executed**; the prod schema already carries migration 009 (O-1) |
| Related TDD | `documents/SA4E-467/TDD.md`; `documents/SA4E-468/TDD.md` (amended v1.4) |
| QA Evidence | `documents/SA4E-467/TEST-REPORT.md` and `documents/SA4E-467/evidence/*.report.json` |
| QA verdict | **APPROVED** — Wave 0' is **CLOSED** (C-1 / C-2 / C-3 verified closed); `documents/SA4E-467/TEST-REPORT.md`, commit `747c3222` |
| Production schema state (O-1) | `sa4e_db.pending_tasks` **already** carries 20 columns + the 3 migration-009 indexes — applied by the **startup-ensure** of SA4E-468 at boot, **not** by an approved deploy command. Additive and idempotent ⇒ **no schema rollback** is required. Measured in `10.2.2`. |
| Deployment Diagram | `diagrams/deployment.png` |

> **Deployment status:** this guide is a runbook, not a deployment receipt. No command in this document has been executed against production `sa4e_db`. Production writes require the User's explicit final Deploy approval.
>
> **Zero-write scope (O-1):** the production database is **zero-write with respect to vector/KB data** — `knowledge_vectors` still holds 0 rows / 6 legacy columns / 0 HNSW index. The `pending_tasks` **schema** of migration 009 was already written on prod by the startup-ensure (additive and idempotent); this runbook does **not** revert it and it needs **no** rollback.

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | DevOps Agent | Retro-fit Phase 7 runbook for release 1.56.0; establishes the UAT-first, zero-write-until-approval boundary and exact CLI/env contract. |
| 1.1 | 2026-12-18 | DevOps Agent | Amend for **O-1** (production schema state): declares that `sa4e_db.pending_tasks` was **already** written by the SA4E-468 startup-ensure (20 columns + 3 indexes, additive/idempotent, no schema rollback); qualifies every "zero-write prod" statement to "zero-write **về dữ liệu vector/KB**"; adds the read-only re-verification queries (`7.5`); records the QA verdict flip to **APPROVED** (`747c3222`); marks **B-4 CLOSED** and adds **B-12**. |

---

## Sign-Off

| Name | Role | Signature and date |
|------|------|--------------------|
| | Dev Lead | ☐ Approved for deployment |
| | QA Lead | ☐ Testing completed |
| | Ops Lead | ☐ Infrastructure ready |
| | Release Owner / User | ☐ **Approved production writes** |

---

## 1. Overview

### 1.1 Feature Summary

Release 1.56.0 completes the first operational wave of the KB RAG pipeline. It introduces a governed path from the legacy bytea vector representation to PostgreSQL pgvector `vector(384)`, builds the HNSW ANN index only after the corpus is populated, exposes read-only operational endpoints, and adds a bounded, class-aware recovery mechanism for failed enrichment tasks.

The release deliberately separates **safe mechanism** from **unverified outcome**. The backlog tooling can re-queue, dead-letter, deduplicate, and report failed tasks, but the 14,886 `context_overflow` rows have not been re-enriched: the conservative token estimator must first be loaded by the running backend/worker, and that restart has not been authorized for production.

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| Backend runtime | Modified | Release build 1.56.0; conservative estimator `sa4e-468/3.0/0.85`; read-only vector stats/health routes; bounded backlog scripts. |
| `knowledge_vectors` | Modified | Migration 008 adds `embedding vector(384)`, provenance columns, operational indexes, and the deferred HNSW index. |
| `pending_tasks` | Modified — **already applied on prod (O-1)** | Migration 009 (SA4E-468) adds **3** columns — `content_hash`, `next_attempt_at`, `error_class` (`backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11`) — plus the 3 indexes `idx_pending_tasks_dedupe` (partial unique), `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` (`009-pending-task-backlog-ddl.ts:56-63`). `dead_lettered_at` is **not** part of migration 009 — it comes from migration 003 (`backend/src/modules/memory/migrations/003-pending-tasks.ts:51`). On prod these objects are **already present** (applied by the startup-ensure — see `10.2.2`). |
| Production schema state (O-1) | Pre-existing | `sa4e_db.pending_tasks` was **already** migrated before this runbook: 20 columns (17 pre-existing + 3 from migration 009), 3 migration-009 indexes, 69 400 rows with a non-empty `content_hash` (of 109 058). Additive and idempotent ⇒ **no schema rollback**; this runbook only **re-verifies** it (`7.5`). |
| ANN index | New | `idx_kv_embedding_hnsw` using `vector_cosine_ops` with `m=16` and `ef_construction=64`. |
| APIs | New | `GET /api/v1/kb/vector/stats` and `GET /api/v1/kb/vector/health`; both require JWT authentication. |
| Configuration | Modified | Operator-scoped `KB_VECTOR_*` and `KB_BACKLOG_*` guards; no secret is added to source control. |
| Backlog queue | Modified | Project-scoped re-queue/dead-letter/dedupe workflow. `context_overflow` remains OFF by default. |

### 1.3 Target Environments

| Environment | Database / runtime | Deploy order | Approval required |
|-------------|--------------------|--------------|--------------------|
| DEV | `sa4e-test` isolated stack only | N/A for this migration | No production data; no PROD procedure |
| SIT | Not provisioned for these write paths | N/A | No |
| UAT | `sa4e_db_uat` on PostgreSQL 16.13 + pgvector 0.8.2 | 1st | QA + Release Owner |
| PROD | `sa4e_db` in manually managed container `sa4e-postgres` | 2nd | **User final Deploy approval + fresh backup** |

> The CLI allow-list contains only `sa4e_db_uat` and `sa4e_db` (`backend/src/modules/memory/vector/cli-contract.ts:31-35,109-128`). DEV/SIT are not substitute targets.

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Verification / notes |
|-------------|--------|----------------------|
| Production PostgreSQL container | Ready on the inspected host; **re-measure on the PROD host** | `docker inspect sa4e-postgres`; expected engine PostgreSQL 16.13, pgvector 0.8.2. |
| Production data volume | Must remain intact | Expected volume `sa4e_postgres_data`. Never remove or prune it. |
| UAT database | Verified | `sa4e_db_uat`, PostgreSQL 16.13, pgvector 0.8.2. |
| Backend runtime | Pending release deployment | Use the CI-published Docker `production` target by immutable `sha256` digest. |
| ONNX model cache | Required for real re-embed | Production image bakes the model at `/app/models-cache` and sets `TRANSFORMERS_CACHE`. |
| Evidence storage | Required | Use a run-specific `KB_VECTOR_EVIDENCE_DIR`; never overwrite the canonical UAT artefacts. |
| Network path to DB | Pending confirmation | If the PROD connection string is not TLS-protected, run the migration from the production container network, not from an operator laptop. |

### 2.2 Software Dependencies

| Dependency | Version | Status |
|-----------|---------|--------|
| Node.js | 22.23.4 | Required by `backend/package.json` and the Dockerfile. |
| Backend package | 1.56.0 | Verified at `backend/package.json:3`; **do not bump** for this Phase 7 documentation change. |
| PostgreSQL | 16.13 | Required for both UAT and PROD. |
| pgvector | 0.8.2 | Required; script minimum is 0.5.0. |
| Docker image build target | `production` | `backend/Dockerfile:183-186` and workflow `.github/workflows/build-push-backend.yml:44,114-129`. |
| CI artifact | Semver tag + immutable digest | Workflow emits `REGISTRY/IMAGE_NAME@sha256:DIGEST` at `.github/workflows/build-push-backend.yml:158-168`. |

### 2.3 Access Requirements

| Access | Type | Who needs it |
|--------|------|--------------|
| Production DB backup/restore | Docker access to `sa4e-postgres` | DevOps + DBA |
| Registry pull | Read access to the release image | DevOps |
| Backend runtime control | Compose or the current production service manager | DevOps |
| JWT for vector endpoints | Valid release-scoped JWT | QA / operator |
| Go-Live approval | Explicit final approval for writes to `sa4e_db` | User / Release Owner |

### 2.4 Backup Requirements

- [ ] Run a **fresh** production backup immediately before the maintenance window: `npm run db:backup`.
- [ ] Confirm the script reports `[backup] OK — target=prod container=sa4e-postgres db=sa4e_db` and record the dump path and byte size.
- [ ] The script validates the custom-format dump's `PGDMP` magic before accepting it (`backend/scripts/db/backup-postgres.mjs:85-117,148-199`).
- [ ] Preserve the previous backend image digest for application rollback.
- [ ] Preserve the previous environment/secret file references; secrets are file-based and never copied into this guide.
- [ ] For the UAT rehearsal, use `npm run db:uat:backup` and record its output separately.

### 2.5 Prohibited Operations — Absolute Guardrails

The following commands are **forbidden** on the production stack. They can destroy the PostgreSQL volume or replace the manually managed production database:

- `docker compose down -v`
- `docker compose down --volumes`
- `docker volume rm ...`
- `docker volume prune`
- `docker system prune`
- `docker rm -f sa4e-postgres`

Also prohibited:

- Starting a second backend on port 48721 while an existing instance is running.
- Using compose service `postgres-sa4e` as a replacement for `sa4e-postgres`.
- Using image tag `latest` for production.
- Running `npm run <alias> -- --flag`. Every mode flag is already inside the alias or supplied through the documented environment contract.
- Re-queueing `context_overflow` before D18 (new runtime build loaded) and a separate User approval.

---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | Release version remains 1.56.0 | DevOps | ☑ Verified |
| 2 | UAT evidence is current and sourced from `evidence/*.report.json` | QA | ☑ Verified in `10.2` |
| 3 | Production image built from target `production` and published with a digest | CI | ☐ Pending release run |
| 4 | Current production runtime owner and exact replacement command recorded | Ops | ☐ **Required** |
| 5 | Fresh `npm run db:backup` completed and validated | DevOps/DBA | ☐ Pending window |
| 6 | Maintenance mode enabled for the release window | Ops | ☐ Pending window |
| 7 | Rollback plan and previous digest available | DevOps | ☐ Pending window |
| 8 | Monitoring and audit logging available | Ops | ☐ |
| 9 | Final User approval recorded for production writes | Release Owner | ☐ **Required** |
| 10 | D18: restarted runtime demonstrably loads the new build | DevOps/Ops | ☐ Required before any `context_overflow` re-queue |
| 11 | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` remains OFF during the initial rollout | DevOps | ☑ Default |
| 12 | No prohibited Docker command appears in the run transcript | DevOps/SM | ☐ |
| 13 | Migration 009 confirmed on the target before the vector re-queue | DevOps | ☐ |
| 14 | `KB_VECTOR_EXPECTED_TOTAL` set from a measured pre-run count, not a hardcoded assumption | DevOps | ☐ |
| 15 | QA verdict **APPROVED** — Wave 0' is closed (C-1 / C-2 / C-3 verified) | SM / QA | ☑ **Verified** — `documents/SA4E-467/TEST-REPORT.md`, commit `747c3222` (evidence in `10.2.1`) |
| 16 | **Prod schema state (O-1):** `sa4e_db.pending_tasks` already has **20 columns** + the **3 migration-009 indexes** (SA4E-468) — applied by the **startup-ensure** at boot, not by an approved deploy command. It is **additive/idempotent** and does not touch `status` / `retry_count` / `payload` / `completed_at` / `dead_lettered_at` ⇒ **no schema rollback** is required, but the state must be **acknowledged** before the deploy and **re-verified** with `information_schema.columns` + `pg_indexes` on the **exact target database** before the 467 migrate/backfill step runs | DevOps / DBA | ☑ **Measured** 2026-12-18T08:00:00+07:00 (`10.2.2`) — re-check at window open (`7.5` / `PROD-2a`) |

---

## 4. Database Migration

### 4.1 Migration Scripts and Binding Order

| Order | Artefact | Behaviour | Write? |
|-------|----------|-----------|--------|
| 0 | `npm run db:backup` | Validated `pg_dump -Fc` of `sa4e_db` | No DB write; creates backup file |
| 1 | Application startup migration 009 | Adds the **3** backlog columns (`content_hash`, `next_attempt_at`, `error_class`) + the **3** backlog indexes and performs the safe content-hash backfill (`backend/src/modules/memory/memory-db-bootstrap.ts:16,41,72-96`). The DDL is `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` (`backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:31-33,56-63`) ⇒ re-running it against prod is a **no-op**. | **Yes — W1** — ⚠️ **already executed on prod by the startup-ensure (O-1)**; this runbook does **not** revert it |
| 2 | `MIGRATE_008_STATEMENTS` | Adds `embedding vector(384)`, provenance columns, `idx_kv_entry_uidx`, `idx_kv_needs_reindex`, `idx_kv_model` (`backend/src/modules/memory/migrations/008-kb-vector-ann-ddl.ts:20-36`) | **Yes — W2** |
| 3 | Migration backfill | Model-space guard, then batched UPSERT of legacy vectors | **Yes — W3** |
| 4 | Re-embed drain | Real ONNX re-embed of stale tasks | **Yes — W4** |
| 5 | `MIGRATE_008_ANN_INDEX_STATEMENTS` | CREATE/REINDEX HNSW with `m=16, ef_construction=64`, then `ANALYZE knowledge_vectors` (`008-kb-vector-ann-ddl.ts:38-48`) | **Yes — W5** |
| 6 | Verify / explain / suite | Read-only checks; no DB mutation | No |

> **Why two index actions?** `migrate:apply` builds the first HNSW graph after the bytea backfill. The drain then re-embeds stale rows and performs the final REINDEX + ANALYZE after those writes. The final authoritative graph is therefore built **after** the re-embed, never against an empty/partially populated table. The operator must not reorder these script internals.

> **O-1 — order 1 has already happened on prod.** Migration 009 is applied by the **startup-ensure** of the running application (`backend/src/modules/memory/memory-db-bootstrap.ts:16,41`), not by a command from this runbook, and it ran **before** the final Deploy approval. On prod the objects are therefore already in place (20 columns + 3 indexes, measured in `10.2.2`). Because the DDL is `IF NOT EXISTS` and the backfill only sets `content_hash` (`009-pending-task-backlog-backfill.ts:70`), the next backend start is a **no-op** and **no schema rollback** is required. The operator must nevertheless **re-verify** the state on the exact target before PROD-3 (`7.5` / `PROD-2a`).

### 4.2 Write Boundary and Write Markers

| Marker | Command / trigger | Target | Authorization |
|--------|--------------------|--------|---------------|
| W1 | New backend starts and invokes migration 009 | `sa4e_db` | ⚠️ **already executed on prod by the startup-ensure, before the approval (O-1)** — additive / idempotent, **no schema rollback** |
| W2 | `npm run kb:vector:migrate:apply` — DDL 008 | `sa4e_db` | Final Deploy approval |
| W3 | Same command — batched vector UPSERT | `sa4e_db` | Final Deploy approval |
| W4 | `npm run kb:vector:drain:apply` — re-embed | `sa4e_db` | Final Deploy approval |
| W5 | Same drain — REINDEX + ANALYZE | `sa4e_db` | Final Deploy approval |
| W6 | `npm run kb:backlog:requeue:apply` or `drain:apply` | `sa4e_db` | **Separate approval**; keep context-overflow knob OFF |
| W7 | `npm run kb:vector:rollback:apply` | `sa4e_db` | Only on a rollback trigger |

Until the User records final Deploy approval, `sa4e_db` remains **zero-write with respect to vector/KB data** — `knowledge_vectors` stays at 0 rows / 6 legacy columns / 0 HNSW index. The **only** prod write that has already happened is the migration-009 **schema** of SA4E-468 (`pending_tasks`: 20 columns + 3 indexes, additive and idempotent — O-1). That schema is **acknowledged, not reverted**; see `10.2.2` for the measurement and `8.3` for the rollback scope.

### 4.3 UAT Rehearsal — Required Before Production

Run all npm commands from `backend/`.

#### UAT-0 — Create a run-scoped evidence directory and confirm the target

```powershell
Set-Location backend
$RunId = Get-Date -Format 'yyyyMMdd-HHmmss'
$env:KB_VECTOR_EVIDENCE_DIR = "documents/SA4E-459/evidence/uat-$RunId"
$env:KB_VECTOR_TARGET_DB = 'sa4e_db_uat'
npm run db:uat:info
```

Expected: the measured database is `sa4e_db_uat`. A different measured name is a hard stop.

#### UAT-1 — Fresh UAT backup

```powershell
npm run db:uat:backup
```

Expected: a validated dump is reported. Do not continue without it.

#### UAT-2 — Read-only migration plan

```powershell
npm run kb:vector:migrate:plan
```

Expected: **zero writes** — the PLAN mode is read-only; the report identifies scanned, migratable, skipped, and mismatch counts. Any model-space mismatch is a stop condition.

#### UAT-3 — Migration apply (write W2/W3)

```powershell
$env:KB_VECTOR_ALLOW_WRITE = '1'
$env:KB_VECTOR_BACKUP_VERIFIED = '1'
$env:KB_VECTOR_REQUEUE_STALE = '1'
Remove-Item Env:KB_VECTOR_MARK_STALE -ErrorAction SilentlyContinue
Remove-Item Env:KB_VECTOR_LIMIT -ErrorAction SilentlyContinue
npm run kb:vector:migrate:apply
```

Rules:

- `KB_VECTOR_REQUEUE_STALE` and `KB_VECTOR_MARK_STALE` are mutually exclusive. This run selects REQUEUE only.
- Do **not** set `KB_VECTOR_LIMIT`. It is shared with the drain and is set only after `migrate:apply` succeeds.
- Migration 009 must already exist when REQUEUE is selected; the script refuses with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` otherwise.

#### UAT-4 — Drain plan, then re-embed (write W4/W5)

Only after `migrate:apply` exits 0:

```powershell
$env:KB_VECTOR_LIMIT = '1000'
$env:KB_VECTOR_DRAIN_SCOPE = 'stale'
npm run kb:vector:drain:plan
npm run kb:vector:drain:apply
Remove-Item Env:KB_VECTOR_LIMIT -ErrorAction SilentlyContinue
```

Expected: the drain writes real ONNX vectors, then REINDEXes `idx_kv_embedding_hnsw` and refreshes statistics. The stale scope may not exceed the stale population measured at run start.

#### UAT-5 — Read-only verification

```powershell
$env:KB_VECTOR_EXPECTED_TOTAL = '<measured-total-for-this-run>'
npm run kb:vector:verify
npm run kb:vector:benchmark:explain
node scripts/kb-vector-store/check-suite-467.mjs
```

Expected: verify has no failed and no not-measured checks; the real production query shape uses the HNSW index; the suite executes every assertion with zero skipped tests.

#### UAT-6 — Rollback drill

The scoped rollback has already been drilled on UAT. Rehearse only on a disposable UAT window:

```powershell
$env:KB_VECTOR_ROLLBACK_PRESERVE_LIVE = '1'
npm run kb:vector:rollback:plan
npm run kb:vector:rollback:apply
```

Expected: ticket-owned rows are removed, live rows survive, and a second rollback refuses while live rows remain.

### 4.4 Production Sequence — Exact Order

> Every step below is a production write unless explicitly marked **read-only**. Do not start W2 before the fresh backup and final approval are recorded.

#### PROD-0 — Approval, maintenance, and fresh backup

1. Record final User approval, maintenance start time, expected corpus count, current backend image digest, and current DB container/volume identity.
2. Enable maintenance mode through the existing production routing/operations mechanism.
3. Run:

```powershell
Set-Location backend
npm run db:backup
```

4. Record the dump path, byte size, and `[backup] OK` line. A partial or failed backup is a hard stop.
5. Confirm the production DB is the manually managed container `sa4e-postgres` and its volume is `sa4e_postgres_data`. Do not use the compose fallback service.

#### PROD-1 — Deploy the new backend build (write W1 via migration 009)

Deploy the CI digest as described in `5`. The application startup owns migration 009. Confirm:

- the running container's image ID equals the released image ID;
- its start time is after the release image was pulled;
- migration 009 columns and indexes are present before any backlog mutation — on prod they are **already** present (O-1) and the start-up apply is a **no-op**, because the DDL is `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`;
- the task worker was started by the same new runtime process (`backend/src/modules/memory/memory-services-wiring.ts:43-52`).

#### PROD-2 — Read-only vector plan

```powershell
$RunId = Get-Date -Format 'yyyyMMdd-HHmmss'
$env:KB_VECTOR_EVIDENCE_DIR = "documents/SA4E-459/evidence/prod-$RunId"
$env:KB_VECTOR_TARGET_DB = 'sa4e_db'
npm run kb:vector:migrate:plan
```

Expected: measured database `sa4e_db`, **zero writes to vector/KB data** (PLAN mode is read-only), and a concrete expected population. Record this measured count as `KB_VECTOR_EXPECTED_TOTAL` for verification. The `pending_tasks` schema of migration 009 is **already** present on prod (O-1) and is **not** touched by this plan — the plan only reads `knowledge_entries` / `knowledge_vectors`.

#### PROD-2a — Re-verify the production schema state (O-1, read-only)

Run **before** PROD-3, on the **exact target database**. The commands are the same ones listed in `7.5`; they are repeated here so the operator checks them at the window, not only at documentation time.

```powershell
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='pending_tasks'"
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "SELECT indexname FROM pg_indexes WHERE tablename='pending_tasks' ORDER BY indexname"
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "SELECT count(*) FILTER (WHERE content_hash <> '') AS hashed, count(*) AS total FROM pending_tasks"
```

Expected on the current prod database:

| Check | Expected | Stop condition |
|-------|----------|----------------|
| column count | **20** (17 pre-existing + `content_hash`, `next_attempt_at`, `error_class`) | < 20 ⇒ the runtime is **not** the released build; hold the window |
| migration-009 indexes | `idx_pending_tasks_dedupe`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` present | any of the 3 missing ⇒ hold; do **not** run PROD-3 (the 467 migrate refuses with `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`) |
| `content_hash` fill | `hashed` ≈ 69 400, `total` ≈ 109 058 (measured 2026-12-18T08:00:00+07:00; the row count grows with the queue, so only compare the **shape**, not the exact total) | `hashed = 0` ⇒ the backfill did not run; hold and escalate to the DBA |

> The queries are `SELECT`-only. They are safe to run inside the approved window and also safe to run **before** it (that is how the O-1 baseline in `10.2.2` was measured). They never write.

#### PROD-3 — DDL 008 + backfill (writes W2/W3)

```powershell
$env:KB_VECTOR_ALLOW_PROD = '1'
$env:KB_VECTOR_ALLOW_WRITE = '1'
$env:KB_VECTOR_BACKUP_VERIFIED = '1'
$env:KB_VECTOR_REQUEUE_STALE = '1'
Remove-Item Env:KB_VECTOR_MARK_STALE -ErrorAction SilentlyContinue
Remove-Item Env:KB_VECTOR_LIMIT -ErrorAction SilentlyContinue
npm run kb:vector:migrate:apply
```

Required internal order: `MIGRATE_008_STATEMENTS` → model-space guard → batched backfill → CREATE/REINDEX HNSW → ANALYZE → stale-task re-queue.

Stop immediately on a non-zero exit, model mismatch, advisory-lock refusal, or missing migration-009 column.

#### PROD-4 — Re-embed and final ANN maintenance (writes W4/W5)

Only after PROD-3 exits 0:

```powershell
$env:KB_VECTOR_LIMIT = '1000'
$env:KB_VECTOR_DRAIN_SCOPE = 'stale'
npm run kb:vector:drain:plan
npm run kb:vector:drain:apply
Remove-Item Env:KB_VECTOR_LIMIT -ErrorAction SilentlyContinue
```

The drain must report the final REINDEX and ANALYZE after at least one vector write.

#### PROD-5 — Read-only verification and go/no-go

```powershell
$env:KB_VECTOR_EXPECTED_TOTAL = '<measured-production-total>'
npm run kb:vector:verify
npm run kb:vector:benchmark:explain
node scripts/kb-vector-store/check-suite-467.mjs
```

Then run the API checks in `7`. Production is complete only when every mandatory check passes. Do not run `kb:vector:benchmark:apply` in production; the canonical benchmark evidence is from UAT and production uses the read-only EXPLAIN command.

#### PROD-6 — Backlog recovery — separate decision

The backlog CLI remains available but is not automatically part of the vector rollout. If the Release Owner separately approves backlog mutation:

```powershell
$env:KB_BACKLOG_TARGET_DB = 'sa4e_db'
$env:KB_BACKLOG_PROJECT = '3e268111b055'
$env:KB_BACKLOG_ALLOW_PROD = '1'
$env:KB_BACKLOG_ALLOW_WRITE = '1'
$env:KB_BACKLOG_BACKUP_VERIFIED = '1'
$env:KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW = '0'
npm run kb:backlog:metrics
npm run kb:backlog:requeue:plan
npm run kb:backlog:drain:plan
```

Stop at PLAN. Turning `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` to `1` is a separate, explicit decision after D18; it re-queues 14,886 rows and can trigger real LLM work.

### 4.5 Verification Checks

| Check | Expected result |
|-------|-----------------|
| Measured database | `sa4e_db_uat` for UAT; `sa4e_db` for PROD |
| PostgreSQL / pgvector | 16.13 / 0.8.2 |
| Migration 008 columns | `embedding`, `content_hash`, `source`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at` |
| Migration 009 columns | `content_hash`, `next_attempt_at`, `error_class` — **3** columns, already present on prod (O-1); `dead_lettered_at` belongs to migration 003, not to 009 |
| Migration 009 indexes | `idx_pending_tasks_dedupe`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` — re-verified with `7.5` (Q2) |
| Total vector count | Equals the measured `KB_VECTOR_EXPECTED_TOTAL` |
| Stale vector count | 0 after the drain |
| Dimension mismatch | 0 |
| HNSW index | `idx_kv_embedding_hnsw`, `vector_cosine_ops`, `m=16`, `ef_construction=64` |
| Real query shape | Uses the HNSW index; the `JOIN knowledge_entries` shape is included |
| Drift contract | `legacyTextDrift.population` is a JSON number or null |
| Suite | Zero failed and zero skipped assertions |

### 4.6 Rollback Scripts

The supported rollback is the scoped rollback CLI, not hand-written SQL:

```powershell
$env:KB_VECTOR_TARGET_DB = 'sa4e_db'
$env:KB_VECTOR_ALLOW_PROD = '1'
$env:KB_VECTOR_ALLOW_WRITE = '1'
$env:KB_VECTOR_BACKUP_VERIFIED = '1'
npm run kb:vector:rollback:plan
```

Apply only after reviewing the plan and live-row count:

```powershell
$env:KB_VECTOR_ROLLBACK_PRESERVE_LIVE = '1'
npm run kb:vector:rollback:apply
```

The rollback deletes only ticket-owned provenance rows, preserves live rows, and executes inside a transaction. See `8` for the decision criteria and the cases where rollback must **not** be used.

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment.png)

> Source: `diagrams/deployment.drawio` (native `mxGraphModel` XML). The single Phase 7 diagram contains both the forward path (Governance → Pre-Deploy → Database Migration → Application Deploy → Verification) and the red rollback lane.

### 5.2 Deployment Steps

> **Blocking prerequisite — the production runtime owner is not recorded in the repository.** Ops MUST write the production runtime owner, the container/service name and the exact replacement command into the release ticket **before** the maintenance window. The placeholders below are filled from that record; they are not guesses, and this guide does not invent a production restart command.

| # | Action | Command | Verification |
|---|--------|---------|--------------|
| 1 | Resolve the immutable release image | `$env:RELEASE_IMAGE = '<REGISTRY>/<IMAGE_NAME>@sha256:<DIGEST>'` — the digest comes from the CI job summary | `docker image inspect $env:RELEASE_IMAGE --format '{{.Id}}'` returns an image ID |
| 2 | Pull the image | `docker pull $env:RELEASE_IMAGE` | the pull succeeds and the local digest equals the CI digest |
| 3 | Record the rollback target | `docker inspect <RECORDED_BACKEND_CONTAINER> --format '{{.Image}}'` | the previous image ID is written into the run log |
| 4 | Enable maintenance mode | `<RECORDED_MAINTENANCE_COMMAND>` | the operator confirms in the existing ops channel that requests are queued/rejected |
| 5 | Stop the previous backend | `<RECORDED_STOP_COMMAND>` | `docker ps` shows no running backend container for that name; `sa4e-postgres` is still running |
| 6 | Start the new backend | `<RECORDED_START_COMMAND>` — it MUST reference the image by digest | `docker inspect <RECORDED_BACKEND_CONTAINER> --format '{{.Image}}'` equals the released image ID |
| 7 | Container health probe | `docker inspect <RECORDED_BACKEND_CONTAINER> --format '{{.State.Health.Status}}'` | `healthy` — the image healthcheck probes `/health` (`backend/Dockerfile:281-286`) |
| 8 | Application liveness | `GET /health` | HTTP 200 |
| 9 | Confirm migration 009 landed (read-only) | the query in `5.2.1` | the **three** backlog columns and the **three** backlog indexes are present — 20 columns in total on prod (O-1) |
| 10 | Continue with the vector sequence | PROD-2 → PROD-6 in `4.4` | every step exits 0 |

#### 5.2.1 Read-only confirmation of migration 009

```powershell
docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pending_tasks' AND column_name IN ('content_hash','next_attempt_at','error_class') ORDER BY column_name"
```

Expected output — exactly **three** rows:

```
content_hash
error_class
next_attempt_at
```

`dead_lettered_at` is deliberately **not** in this list: it is **not** part of migration 009 — it was created by migration 003 (`backend/src/modules/memory/migrations/003-pending-tasks.ts:51`) and already belonged to the 17-column pre-migration table. Migration 009 adds exactly the 3 columns of `BACKLOG_COLUMNS` (`backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11`).

> **O-1 — on the current prod database this check already returns the three rows**, together with 20 columns in total and the 3 migration-009 indexes (measured 2026-12-18T08:00:00+07:00, see `10.2.2`). The migration was applied by the startup-ensure, so this step is a **confirmation**, not a trigger.

If fewer than three rows are returned, the running backend did not execute migration 009 (the runner logs a **non-fatal** warning, `backend/src/modules/memory/memory-db-bootstrap.ts:94-96`). Stop, restart the runtime with the released image, and only then continue. Do **not** attempt a manual `ALTER TABLE` — migration 009 is idempotent (`ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`) and the next start applies it by itself.

### 5.3 Image Build and Immutability Rules

| Rule | Value | Source |
|------|-------|--------|
| Build target | `production` | `.github/workflows/build-push-backend.yml:44,114-129` |
| Vulnerability gate | Trivy CRITICAL/HIGH blocks the push | `.github/workflows/build-push-backend.yml:130-139` |
| Immutable reference | `REGISTRY/IMAGE_NAME@sha256:DIGEST` | `.github/workflows/build-push-backend.yml:158-168` |
| Runtime base | `node:22.23.4-slim` pinned by digest, non-root user `sa4e` | `backend/Dockerfile:183-186,258-267` |
| Read-only runtime | `read_only: true` + tmpfs for the writable paths | `backend/docker-compose.yml:47-51` |
| ONNX model cache | baked at `/app/models-cache`, `TRANSFORMERS_CACHE=/app/models-cache` | `backend/Dockerfile:233-238` |
| Liveness probe | `GET /health` every 30 s | `backend/Dockerfile:281-286` |

Forbidden in production:

- the tag `latest` — the CI workflow may emit it for `main`, but the deployment MUST pin the digest;
- `docker compose down -v`, `docker compose down --volumes`, `docker volume rm`, `docker volume prune`, `docker system prune`, `docker rm -f sa4e-postgres`;
- any command that recreates or replaces `sa4e-postgres` — the production database is a manually managed container; the compose service `postgres-sa4e` is a local-prod-consistent fallback only (`backend/docker-compose.yml:62-74`).

### 5.4 Configuration Loading Before Start

The backend reads its configuration from the environment at start. Before step 6:

1. the file-based secrets referenced by the deployment profile are present (`DATABASE_URL_FILE` → `/run/secrets/database_url`; `backend/docker-compose.yml:21-26,37-38,111-115`);
2. `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1` and `MCP_WORKSPACE_ROOTS` are exported (`backend/docker-compose.yml:28,44-46`);
3. the `KB_VECTOR_*` / `KB_BACKLOG_*` values of `6` are exported into the **operator shell** (CLI) and into the **service environment** (runtime) separately — the CLI variables are never baked into the image;
4. no secret is written into this guide, into the compose file, or into the image.

> The apply-window guards (`KB_VECTOR_ALLOW_WRITE`, `KB_VECTOR_ALLOW_PROD`, `KB_VECTOR_BACKUP_VERIFIED`) stay exported for the whole PROD-3 → PROD-4 sequence and are cleared immediately after the drain exits 0.

### 5.5 Deployment Exit Criteria (before leaving maintenance mode)

- [ ] The running backend image ID equals the released digest image ID.
- [ ] `GET /health` = 200 and the Docker health status is `healthy`.
- [ ] Migration 009 columns are present (read-only check in `5.2.1`).
- [ ] No `Migration 009 issue (non-fatal)` warning in the startup log.
- [ ] PROD-2 → PROD-6 all exited 0 and their artefacts are in the run-scoped `KB_VECTOR_EVIDENCE_DIR`.
- [ ] The verification of `7` is green.
- [ ] The Go-Live checklist in `10.3` is signed by the Release Owner / User.

---

## 6. Configuration Changes

### 6.1 Operator Environment Variables — CLI namespace `KB_VECTOR_*`

| Variable | Purpose | DEV | SIT | UAT | PROD |
|----------|---------|-----|-----|-----|------|
| `KB_VECTOR_TARGET_DB` | Measured-DB allow-list; the script compares the intent with the measured reality | `sa4e_db_uat` | n/a | `sa4e_db_uat` | `sa4e_db` |
| `KB_VECTOR_ALLOW_WRITE` | Write gate (APPLY only) | unset | unset | `1` inside the apply window | `1` inside the apply window |
| `KB_VECTOR_ALLOW_PROD` | Production gate | unset | unset | unset | `1` inside the prod window |
| `KB_VECTOR_BACKUP_VERIFIED` | Backup gate (APPLY only) | unset | unset | `1` after `npm run db:uat:backup` | `1` after `npm run db:backup` |
| `KB_VECTOR_MODE` | Mode channel K2 | **do not set** — the alias carries the flag | same | same | same |
| `KB_VECTOR_REQUEUE_STALE` | Stale sub-mode (mutually exclusive with `KB_VECTOR_MARK_STALE`) | unset | unset | `1` | `1` |
| `KB_VECTOR_MARK_STALE` | Alternative stale sub-mode | unset | unset | unset | unset |
| `KB_VECTOR_DRAIN_SCOPE` | Drain scope: `all` or `stale` | n/a | n/a | `stale` | `stale` |
| `KB_VECTOR_LIMIT` | Shared budget for migrate and drain | unset | unset | `1000` — **set only after** `kb:vector:migrate:apply` exits 0 | `1000` — **set only after** `kb:vector:migrate:apply` exits 0 |
| `KB_VECTOR_BATCH_SIZE` | Optional batch size (migrate default 500, drain default 50) | unset | unset | unset | unset |
| `KB_VECTOR_CONCURRENCY` | Optional drain concurrency (default 2) | unset | unset | unset | unset |
| `KB_VECTOR_EVIDENCE_DIR` | Run-scoped evidence directory | `documents/SA4E-459/evidence/uat-<runId>` | n/a | `documents/SA4E-459/evidence/uat-<runId>` | `documents/SA4E-459/evidence/prod-<runId>` |
| `KB_VECTOR_EXPECTED_TOTAL` | V-1 parameter (row count) | measured | n/a | measured | measured at PROD-2 — never a hardcoded assumption |
| `KB_VECTOR_BENCH_KEEP_SEED` | Keep the seeded benchmark corpus (default `1`) | default | n/a | `1` (canonical UAT benchmark) | **not set** — `kb:vector:benchmark:apply` is not run in PROD |
| `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` | Rollback gate when live rows exist | unset | unset | `1` only in the rollback drill | `1` only on `kb:vector:rollback:apply` |

### 6.2 Operator Environment Variables — CLI namespace `KB_BACKLOG_*`

| Variable | Purpose | DEV | SIT | UAT | PROD |
|----------|---------|-----|-----|-----|------|
| `KB_BACKLOG_TARGET_DB` | Backlog target allow-list | `sa4e_db_uat` | n/a | `sa4e_db_uat` | `sa4e_db` |
| `KB_BACKLOG_PROJECT` | Project scope — required for every mutation | unset | unset | `3e268111b055` | `3e268111b055` |
| `KB_BACKLOG_ALLOW_WRITE` | Write gate (APPLY only) | unset | unset | unset | `1` only with a separate approval |
| `KB_BACKLOG_ALLOW_PROD` | Production gate | unset | unset | unset | `1` only with a separate approval |
| `KB_BACKLOG_BACKUP_VERIFIED` | Backup gate (APPLY only) | unset | unset | unset | `1` after a fresh backup |
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | Per-class gate for `context_overflow` — **OFF by default** | unset (OFF) | unset | `0` (OFF) | `0` (OFF) — `1` needs D18 **and** a separate approval |
| `KB_BACKLOG_MODE` | Mode channel K2 | **do not set** — the alias carries the flag | same | same | same |
| `KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE` / `KB_BACKLOG_CONCURRENCY` / `KB_BACKLOG_TASK_TYPE` | Optional scoping knobs | unset | unset | unset | unset in this rollout (library defaults) |

### 6.3 Application Properties Changes

None. Release 1.56.0 does not change `application.properties`, the compose schema, or any runtime property file. The only runtime delta is the image digest and the operator-scoped environment variables above.

> **Schema check (O-1) belongs to the verification step, not to the configuration step.** The production schema of `pending_tasks` was already changed by the SA4E-468 startup-ensure before the window (20 columns + 3 indexes, additive/idempotent, **no schema rollback**). The three **read-only** queries that re-verify it are listed in `7.5` and are executed at `PROD-2a`; they are not configuration and they write nothing. The full analysis is in `10.2.2`.

### 6.4 Feature / Behaviour Knobs

| Knob | Initial rollout state | Reason |
|------|----------------------|--------|
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | OFF | The conservative estimator (`sa4e-468/3.0/0.85`) must be loaded by the **running** backend/worker (D18). A build-level check is not proof of the running instance. |
| `KB_VECTOR_REQUEUE_STALE` vs `KB_VECTOR_MARK_STALE` | REQUEUE only | The two are mutually exclusive; the run refuses when both are `1`. |
| `KB_VECTOR_DRAIN_SCOPE` | `stale` | The stale population is the re-embed scope; `all` would also pull unrelated `VECTOR_EMBEDDING` tasks. |
| Backlog runner scope | queue management only | The shipped runner re-queues and dead-letters; it does **not** claim and does **not** dispatch to an LLM. |

### 6.5 Secret Handling

- No new secret is introduced by release 1.56.0.
- `DATABASE_URL` continues to be mounted as the file-based Docker secret `database_url` and read through `DATABASE_URL_FILE` (`backend/docker-compose.yml:24-26,111-115`).
- The JWT used by the vector endpoints is a **short-lived operator credential**; it is read from the operator environment (`$env:KB_JWT`) and never written into a repository file.
- PROD values in this guide are placeholders. Never paste a live credential into this document.

---

## 7. Post-Deployment Verification

Every command in this section is **read-only** (PLAN mode, `SELECT` queries, or GET requests). None of them writes to `sa4e_db` — neither to vector/KB data nor to the `pending_tasks` schema that the startup-ensure already applied (O-1).

### 7.1 Health Checks

| # | Check | Endpoint / Command | Expected result | Timeout |
|---|-------|--------------------|-----------------|---------|
| 1 | Container health | `docker inspect <RECORDED_BACKEND_CONTAINER> --format '{{.State.Health.Status}}'` | `healthy` | 60 s |
| 2 | Application liveness | `GET /health` | HTTP 200 | 30 s |
| 3 | Vector stats | `GET /api/v1/kb/vector/stats` with a release-scoped JWT | HTTP 200; envelope `{ data, error: null }` | 30 s |
| 4 | Vector health | `GET /api/v1/kb/vector/health` with a release-scoped JWT | HTTP 200; `data.annAvailable = true`, `data.degraded_total = 0` | 30 s |
| 5 | Auth negative | `GET /api/v1/kb/vector/stats` without a token | HTTP 401 with `error.code = AUTH_REQUIRED` | 10 s |
| 6 | V-1 … V-11 checklist | `npm run kb:vector:verify` | `failed = []` and `notMeasured = []` | 30 min |
| 7 | Real query shape | `npm run kb:vector:benchmark:explain` | `realShapeVerdict.usesIndex = true`, `realShapeVerdict.usesSeqScan = false` | 10 min |
| 8 | No-silent-skip suite | `node scripts/kb-vector-store/check-suite-467.mjs` | `failedTests = 0`, `skippedTests = 0` | 30 min |

Operator transcript (run from `backend/`; the values are supplied by Ops):

```powershell
$env:KB_BASE_URL = '<PROD_BASE_URL>'
$env:KB_JWT = '<RELEASE_SCOPED_JWT>'
$env:KB_PROJECT_ID = '<PROJECT_ID>'
$headers = @{ Authorization = "Bearer $env:KB_JWT"; 'X-Project-Id' = $env:KB_PROJECT_ID }

$stats  = Invoke-RestMethod -Uri "$env:KB_BASE_URL/api/v1/kb/vector/stats"  -Headers $headers -Method Get
$health = Invoke-RestMethod -Uri "$env:KB_BASE_URL/api/v1/kb/vector/health" -Headers $headers -Method Get

if ($stats.error -ne $null)  { throw "stats error: $($stats.error.code)" }
if ($health.error -ne $null) { throw "health error: $($health.error.code)" }
if ($health.data.annAvailable -ne $true) { throw 'annAvailable must be true' }
if ($health.data.degraded_total -ne 0) { throw "degraded_total=$($health.data.degraded_total)" }
if (($stats.data.legacyTextDrift.population -isnot [int]) -and ($stats.data.legacyTextDrift.population -isnot [long])) {
  throw 'legacyTextDrift.population must be a JSON number (contract V-11)'
}
```

Negative auth check:

```powershell
try {
  Invoke-WebRequest -Uri "$env:KB_BASE_URL/api/v1/kb/vector/stats" -Method Get -ErrorAction Stop | Out-Null
  throw 'expected HTTP 401 - the endpoint must reject an unauthenticated call'
} catch {
  if ($_.Exception.Response.StatusCode.value__ -ne 401) { throw }
}
```

### 7.2 Smoke Tests

| # | Scenario | Steps | Expected result |
|---|----------|-------|-----------------|
| 1 | KB search happy path | `POST /api/v1/memory/search` with body `{ "query": "<A_QUERY_KNOWN_TO_EXIST_IN_THE_PROJECT>", "limit": 5 }` and the release-scoped JWT | HTTP 200, `error = null`, a non-empty result set |
| 2 | Vector stats contract | GET `/api/v1/kb/vector/stats` | `data.annIndex.name = idx_kv_embedding_hnsw`, `data.annIndex.parameters.m = 16`, `ef_construction = 64`, `data.vectors.staleNeedsReindex = 0` |
| 3 | Drift contract | GET `/api/v1/kb/vector/stats` | `data.legacyTextDrift.population` is a **number** (contract V-11), never an object |
| 4 | ANN plan | `npm run kb:vector:benchmark:explain` | the JOIN-shaped plan uses `idx_kv_embedding_hnsw` |
| 5 | Backlog stays read-only | `npm run kb:backlog:metrics` (PLAN) with `KB_BACKLOG_PROJECT=3e268111b055` | `skippedContextOverflow = 14886`, `actionable = 154`, **0 LLM call** |

### 7.3 Log Verification

| Signal | Expected | Source |
|--------|----------|--------|
| Startup | the container starts and the memory module initialises without an unhandled error | container log |
| Migration 009 | **no** `Migration 009 issue (non-fatal)` warning — that warning means the backlog migration did not complete | `backend/src/modules/memory/memory-db-bootstrap.ts:94-96` |
| Vector routes | no `[KbVector] stats failed` / `[KbVector] health failed` error lines | `backend/src/server/routes/kb-vector-routes.ts:33-34,42-43` |
| Operator transcript | no refusal line (any `KB_VECTOR_*` / `KB_BACKLOG_*` error code) | `backend/src/modules/memory/vector/cli-error-codes.ts`; `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:23-47` |
| Shell history | no prohibited Docker command (`down -v`, `volume rm`, `volume prune`, `system prune`, `docker rm -f sa4e-postgres`) | `2.5` |

### 7.4 Monitoring and Dashboard Checks

- [ ] Backend error rate is unchanged from the pre-window baseline.
- [ ] KB search p95 latency is not worse than the pre-window baseline by more than 50 %.
- [ ] The ANN circuit breaker is `closed`, `consecutiveFailures = 0`, `degraded_total = 0`.
- [ ] `skipped.undecodable`, `skipped.dimension_mismatch` and `skipped.model_mismatch` are all 0.
- [ ] `GET /api/v1/kb/vector/stats` reports `staleNeedsReindex = 0` and one distinct model.
- [ ] No new alert fired during the window.
- [ ] The rollback image digest and the fresh backup path are still reachable from the operator workstation.

### 7.5 Re-verification of the production schema state (O-1) — read-only

These three queries re-check the state that the SA4E-468 **startup-ensure** already produced on prod (O-1). They are `SELECT`-only and write nothing.

```powershell
# Q1 - column count of pending_tasks on the TARGET database
docker exec sa4e-postgres psql -U sa4e_user -d <TARGET_DB> -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='pending_tasks'"

# Q2 - the index inventory of pending_tasks
docker exec sa4e-postgres psql -U sa4e_user -d <TARGET_DB> -tAc "SELECT indexname FROM pg_indexes WHERE tablename='pending_tasks' ORDER BY indexname"

# Q3 - how much of the backlog carries a content hash
docker exec sa4e-postgres psql -U sa4e_user -d <TARGET_DB> -tAc "SELECT count(*) FILTER (WHERE content_hash <> '') AS hashed, count(*) AS total FROM pending_tasks"
```

| Target | When it may run | Expected result (measured 2026-12-18T08:00:00+07:00) |
|--------|------------------|------------------------------------------------------|
| `sa4e_db_uat` | any time — the rehearsal database | Q1 = **20** · Q2 = the 3 migration-009 indexes + `idx_pending_tasks_priority`, `idx_pending_tasks_project_status`, `pending_tasks_pkey` · Q3 = `hashed = 9267`, `total = 111171` |
| `sa4e_db` | **read-only is always allowed**; the values are re-confirmed inside the approved window in `PROD-2a` | Q1 = **20** · Q2 = the 3 migration-009 indexes + the 3 pre-existing ones · Q3 = `hashed = 69400`, `total = 109058` |

> The absolute row counts are **not** invariants: the queue grows, so `total` drifts by a few rows between measurements (the SM recorded `109057` rows earlier on the same day; this run measured `109058`). Compare the **shape** — 20 columns, the 3 named indexes, a non-zero `hashed` — not the exact total.
>
> These queries are the **only** place in this guide that reads the production schema directly. They are also the evidence required by pre-deployment checklist item 16 and Go-Live item 20.

---

## 8. Rollback Plan

### 8.1 Rollback Flow

![Rollback Flow](diagrams/deployment.png)

> The rollback lane is the bottom (red) swimlane of `diagrams/deployment.drawio`.

### 8.2 Decision Criteria

| Condition observed after deployment | Action |
|------------------------------------|--------|
| `GET /health` fails or the container cannot start | Immediate rollback of the application image |
| `npm run kb:vector:verify` reports a **failed** check (count mismatch, dimension mismatch, hash rows in the ONNX column, model mismatch) | Immediate rollback of the vector change through the scoped rollback CLI, then DBA review |
| The HNSW plan regresses to a sequential scan on the real query shape and the corpus is above 10 000 rows | Roll back the ANN change; the legacy bytea path stays available |
| Migration 009 columns / indexes are missing (the re-check in `7.5` returns fewer than 20 columns, or one of the 3 migration-009 indexes is absent) / the migration warning is present | Hold — do not run PROD-3 and do not run the backlog CLI; restart the runtime with the correct build. On prod the objects are **already** present (O-1), so a missing object proves the runtime is **not** the released build |
| Row count or provenance is corrupted (data integrity) | Stop all writes, keep maintenance mode, escalate to the DBA for a restore from the fresh backup |
| Search error rate rises by more than 5 % against the baseline | Immediate rollback |
| Search p95 latency degrades by more than 50 % | Immediate rollback |
| Any smoke test in `7.2` fails | Immediate rollback |

**Do NOT roll back for the following — HOLD and report instead:**

- the **V-10 reporting-only** drift metric (`legacyTextDrift.driftedRate = 0.4174` on UAT). It is reported, never failed (`backend/scripts/kb-vector-store/verify-vectors.mjs:147-148`).
- a `notMeasured` entry caused by a corpus below 10 000 rows; it is a tri-state, not a failure (`verify-vectors.mjs:150-155`).
- the MINOR items recorded in `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` — they are explicitly post-release work and do not block AC sign-off.
- the fact that the 14 886 `context_overflow` rows were **not** re-queued — that is the designed, approved state of this release.
- a missing evidence artefact — HOLD the release, fix the capture, and re-run the read-only checks.

### 8.3 Rollback Steps

| # | Action | Command | Verification |
|---|--------|---------|--------------|
| 1 | Keep maintenance mode ON; stop the new backend | `<RECORDED_STOP_COMMAND>` | the backend container is not running; `sa4e-postgres` is still running and still mounts `sa4e_postgres_data` |
| 2 | Inspect the rollback scope (read-only) | the block below | the plan lists the ticket-owned rows and the live-row count |
| 3 | Apply the scoped DB rollback | the block below | exit 0; the ticket-owned provenance rows are gone; the live rows survive |
| 4 | Deploy the previous image | `<RECORDED_START_COMMAND>` with the recorded previous digest | the running image ID equals the recorded previous image ID |
| 5 | Restore the previous configuration | re-export the previous operator env / service profile | the environment matches the pre-window snapshot |
| 6 | Verify the rollback | `GET /health`, the two vector endpoints, `npm run kb:vector:verify` (read-only) | health 200; verify `failed = []` |
| 7 | Exit maintenance mode | `<RECORDED_MAINTENANCE_EXIT_COMMAND>` | traffic flows normally |

> **Scope of the rollback — what is NOT reverted (O-1):** the scoped rollback only removes the ticket-owned rows of `knowledge_vectors`. It does **not** revert the migration-009 **schema** on `pending_tasks` (20 columns + 3 indexes, applied by the startup-ensure before the window). That schema is **additive and idempotent**, carries no data loss (`status`, `retry_count`, `payload`, `completed_at` and `dead_lettered_at` are untouched — the backfill only sets `content_hash`, `backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:70`), and is fully compatible with a pre-009 runtime. **No schema rollback is required and none is performed.** The 69 400 rows that carry a `content_hash` hold a value derived from their unchanged payload; leaving them in place is harmless, and the partial unique index only applies to rows with `status IN ('PENDING','PROCESSING')` and a non-empty hash.

Scoped rollback commands (from `backend/`):

```powershell
# Step 2 - inspect the exact scope (PLAN; no write)
$env:KB_VECTOR_TARGET_DB = 'sa4e_db'
$env:KB_VECTOR_ALLOW_PROD = '1'
npm run kb:vector:rollback:plan
```

```powershell
# Step 3 - apply (only after the plan was reviewed and the live-row count accepted)
$env:KB_VECTOR_TARGET_DB = 'sa4e_db'
$env:KB_VECTOR_ALLOW_PROD = '1'
$env:KB_VECTOR_ALLOW_WRITE = '1'
$env:KB_VECTOR_BACKUP_VERIFIED = '1'
$env:KB_VECTOR_ROLLBACK_PRESERVE_LIVE = '1'
npm run kb:vector:rollback:apply
```

The rollback deletes **only** the ticket-owned provenance rows (`legacy_bytea_converted`, `legacy_bytea_hash_space`, `onnx_reembed`, `benchmark_seed`), preserves the live rows and runs inside a transaction (`backend/scripts/kb-vector-store/rollback-vectors.mjs:8-17,87-119`). When live rows are present and `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` is not `1`, the script **refuses** with zero writes (`rollback-vectors.mjs:89-99`).

> **Last resort:** restoring the fresh `pg_dump -Fc` archive produced by `npm run db:backup` is a DBA action that replaces the whole database. It requires the explicit Release Owner approval and must never be performed with a Docker volume command.

### 8.4 Rollback Time Estimate

| Action | Estimated time |
|--------|----------------|
| Stop the new backend | 2 min |
| Scoped DB rollback (`rollback:plan` + `rollback:apply`) | 5 min |
| Redeploy the previous image | 10 min |
| Restore the previous configuration | 5 min |
| Verification (`/health`, vector endpoints, `kb:vector:verify`) | 20 min |
| **Total (scoped rollback)** | **≈ 45 min** |
| Full database restore from the fresh dump (DBA, last resort) | ≈ 60 min + the data-loss window |

### 8.5 Verification After Rollback

- [ ] `GET /health` = 200 and the container health status is `healthy`.
- [ ] The running image ID equals the recorded **previous** image ID.
- [ ] `sa4e-postgres` is running and still mounts `sa4e_postgres_data`.
- [ ] `GET /api/v1/kb/vector/stats` answers 200 with the pre-window counters.
- [ ] `npm run kb:vector:verify` (read-only, PLAN) reports no failed check for the restored state.
- [ ] The rollback artefact `kb-vector-rollback-apply.report.json` is stored in the run-scoped evidence directory.
- [ ] The incident is reported to SM with the failure time, the failed step and the rollback result.

---

## 9. Environment-Specific Notes

### 9.1 DEV

- Use the isolated test stack only: `npm run db:test:up` / `npm run db:test:down` (`backend/package.json:43-44`); its compose project and volumes are separate from production.
- Never point a DEV run at `sa4e_db`: the CLI allow-list refuses any database other than `sa4e_db_uat` and `sa4e_db`.
- The DEV procedure for this release is limited to the read-only unit/contract suites; no PROD-shaped data migration is executed.

### 9.2 SIT

- No SIT environment is provisioned for the `kb:vector:*` / `kb:backlog:*` write paths. DEV/SIT are **not** substitute targets for the UAT rehearsal.
- If a SIT rehearsal is required later, it must use a dedicated PostgreSQL 16 + pgvector 0.8.2 database with its own name and its own evidence directory.

### 9.3 UAT

- Database: `sa4e_db_uat` on PostgreSQL 16.13 + pgvector 0.8.2. The rehearsal in `4.3` is the mandatory gate before production.
- Evidence: the canonical artefacts are in `documents/SA4E-467/evidence/`; the run-scoped artefacts of a new rehearsal go to `documents/SA4E-459/evidence/uat-<runId>`.
- `KB_VECTOR_ALLOW_PROD` is **not** set in UAT; `KB_VECTOR_TARGET_DB=sa4e_db_uat` is the identity check.
- The 14 886 `context_overflow` rows stay untouched: the knob is OFF and the PLAN run reports `skippedContextOverflow = 14886` with 0 LLM call.
- **Schema state:** `sa4e_db_uat.pending_tasks` carries the same 20-column / 3-index shape of migration 009, with 9 267 rows holding a non-empty `content_hash` (of 111 171) — measured 2026-12-18T08:00:00+07:00 (`7.5`).

### 9.4 PROD

- **Deployment window:** to be agreed by the Release Owner; maintenance mode must be active for the whole PROD-0 → PROD-6 sequence.
- **Approval required from:** Release Owner / User (final production writes), Dev Lead, QA Lead and Ops Lead (see the Sign-Off table).
- **Production database:** the manually managed container `sa4e-postgres` (database `sa4e_db`, volume `sa4e_postgres_data`). The compose service `postgres-sa4e` is a fallback and must not be used as the production database.
- **Communication plan:** announce the maintenance start, the backup result, the migration result and the Go/No-Go decision in the release channel; keep maintenance mode ON until `10.3` is signed.
- **On-call contact:** to be filled by Ops in the release ticket before the window.
- **Zero-write invariant:** until the final approval is recorded, no command in `4.4` may target `sa4e_db` **for vector/KB writes**. The `pending_tasks` **schema** of migration 009 is the single exception that already happened (O-1 — startup-ensure at boot); it is additive/idempotent and is **not** reverted. See `10.2.2` for the measurement and `8.3` for the rollback scope.

---

## 10. Appendix

### 10.1 CLI / Environment Traceability (`file:line`)

Every command and every variable used in this guide is listed with its authoritative source. Nothing in this table is inferred.

| Command / Variable | Where it is used in this guide | Authoritative source (`file:line`) |
|--------------------|------------------------------|----------------------------------|
| `npm run db:backup` | 2.4, PROD-0 | `backend/package.json:30`; target mapping `backend/scripts/db/backup-postgres.mjs:24-30`; PGDMP validation `backup-postgres.mjs:85-117`; OK line `backup-postgres.mjs:197` |
| `npm run db:uat:info` | UAT-0 | `backend/package.json:32` |
| `npm run db:uat:backup` | 2.4, UAT-1 | `backend/package.json:33` |
| `npm run kb:vector:migrate:plan` | UAT-2, PROD-2 | `backend/package.json:47` (`--dry-run` inside the alias) |
| `npm run kb:vector:migrate:apply` | UAT-3, PROD-3 | `backend/package.json:48` (`--apply` inside the alias) |
| `npm run kb:vector:drain:plan` | UAT-4, PROD-4 | `backend/package.json:52` |
| `npm run kb:vector:drain:apply` | UAT-4, PROD-4 | `backend/package.json:53` |
| `npm run kb:vector:verify` | UAT-5, PROD-5, 7.1 | `backend/package.json:49`; read-only contract `backend/scripts/kb-vector-store/verify-vectors.mjs:4-14,58-67` |
| `npm run kb:vector:benchmark:explain` | UAT-5, PROD-5, 7.1 | `backend/package.json:60`; real-shape capture `backend/scripts/kb-vector-store/capture-real-shape.mjs:1-16,36-47` |
| `npm run kb:vector:rollback:plan` | 4.6, 8.3 | `backend/package.json:55` |
| `npm run kb:vector:rollback:apply` | 4.6, 8.3 | `backend/package.json:56` |
| `npm run kb:backlog:metrics` | PROD-6, 7.2 | `backend/package.json:67`; mode-fixed PLAN `backend/scripts/kb-backlog/backlog-metrics.mjs:4-7,29-34` |
| `npm run kb:backlog:requeue:plan` | PROD-6 | `backend/package.json:65` |
| `npm run kb:backlog:drain:plan` | PROD-6 | `backend/package.json:62` |
| `node scripts/kb-vector-store/check-suite-467.mjs` | UAT-5, PROD-5, 7.1 | `backend/scripts/kb-vector-store/check-suite-467.mjs:3-18` — there is **no** npm alias for it (known spec drift B-8) |
| `<RECORDED_*>` placeholders | 5.2, 8.3 | Not a repository command: the production runtime owner and the replacement command are not recorded in the repo — pre-deployment checklist item 4 |
| `GET /health` | 5.2, 7.1 | `backend/Dockerfile:281-286` (container healthcheck) |
| `GET /api/v1/kb/vector/stats` / `/health` | 7.1, 7.2 | route `backend/src/server/routes/kb-vector-routes.ts:29-45`; mount `backend/src/server/HttpRouteRegistrar-routes.ts:61-62`; JWT guard `kb-vector-routes.ts:27` |
| `POST /api/v1/memory/search` | 7.2 (smoke 1) | `backend/src/server/routes/kb-api.ts:39-51`; body contract `backend/src/modules/memory/tool-definitions.ts:8` (`query` required, `limit` optional) |
| `docker pull` / `docker image inspect` / `docker inspect` | 5.2 | operator-level Docker CLI against the digest published by `.github/workflows/build-push-backend.yml:158-168` |
| `docker exec sa4e-postgres psql ...` (read-only) | 5.2.1, 7.5, PROD-2a | read-only projections over `information_schema.columns` and `pg_indexes`; the same container/user/database are the backup targets `backend/scripts/db/backup-postgres.mjs:24-30` |
| `SELECT count(*) FROM information_schema.columns WHERE table_name='pending_tasks'` | 7.5 (Q1), PROD-2a | read-only catalogue query; the column set of migration 009 is `backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11` |
| `SELECT indexname FROM pg_indexes WHERE tablename='pending_tasks' ORDER BY indexname` | 7.5 (Q2), PROD-2a | read-only catalogue query; the 3 migration-009 index names are `009-pending-task-backlog-ddl.ts:14,17,20`, their definitions `:56-63` |
| `SELECT count(*) FILTER (WHERE content_hash <> '') AS hashed, count(*) AS total FROM pending_tasks` | 7.5 (Q3), PROD-2a | read-only aggregate over the backfilled column; the backfill that populates it is `backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:70` |
| Migration 009 **startup-ensure** (root cause of O-1) | 4.1, 4.2, 5.2.1, 8.3, 10.2.2 | registration `backend/src/modules/memory/memory-db-bootstrap.ts:16`; invocation `:41`; runner `:73`; non-fatal warning `:94-96` |
| Migration 009 DDL / backfill | 4.1, 8.3, 10.2.2 | `backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11,14,17,20,31-33,56-63`; `backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:70` |
| `dead_lettered_at` (pre-existing column, **not** part of migration 009) | 5.2.1 | `backend/src/modules/memory/migrations/003-pending-tasks.ts:51` |

| Variable | Authoritative source (`file:line`) |
|----------|----------------------------------|
| `KB_VECTOR_TARGET_DB` | `backend/src/modules/memory/vector/cli-contract.ts:20,101-104,109-128` |
| `KB_VECTOR_ALLOW_WRITE` | `backend/src/modules/memory/vector/cli-contract.ts:22,132-144` |
| `KB_VECTOR_ALLOW_PROD` | `backend/src/modules/memory/vector/cli-contract.ts:23,118-121` |
| `KB_VECTOR_BACKUP_VERIFIED` | `backend/src/modules/memory/vector/cli-contract.ts:24,139-142` |
| `KB_VECTOR_MODE` | `backend/src/modules/memory/vector/cli-contract.ts:19,52-58,67-84` (conflict refusal) |
| `KB_VECTOR_REQUEUE_STALE` | `backend/src/modules/memory/vector/cli-contract.ts:148-159`; read at `backend/scripts/kb-vector-store/migrate-vectors.mjs:44,167-173` |
| `KB_VECTOR_MARK_STALE` | `backend/src/modules/memory/vector/cli-contract.ts:148-159`; read at `backend/scripts/kb-vector-store/migrate-vectors.mjs:43,166` |
| `KB_VECTOR_LIMIT` | `backend/scripts/kb-vector-store/migrate-vectors.mjs:42,93`; `backend/scripts/kb-vector-store/drain-vectors.mjs:70`; budget rules `backend/scripts/kb-vector-store/lib/drain/drain-scope.mjs:68-88` |
| `KB_VECTOR_BATCH_SIZE` | `backend/scripts/kb-vector-store/migrate-vectors.mjs:41`; `backend/scripts/kb-vector-store/drain-vectors.mjs:55` |
| `KB_VECTOR_CONCURRENCY` | `backend/scripts/kb-vector-store/drain-vectors.mjs:56` |
| `KB_VECTOR_DRAIN_SCOPE` | `backend/scripts/kb-vector-store/drain-vectors.mjs:68-71`; admissible values `backend/scripts/kb-vector-store/lib/drain/drain-scope.mjs:22-29,49-58` |
| `KB_VECTOR_EVIDENCE_DIR` | `backend/scripts/kb-vector-store/lib/kb-vector-evidence.mjs:23-29,35-40` |
| `KB_VECTOR_EXPECTED_TOTAL` | `backend/scripts/kb-vector-store/verify-vectors.mjs:51-54,96,164` |
| `KB_VECTOR_BENCH_KEEP_SEED` | `backend/scripts/kb-vector-store/benchmark-ann.mjs:45,108` |
| `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` | `backend/scripts/kb-vector-store/rollback-vectors.mjs:41,87-99` |
| `KB_BACKLOG_TARGET_DB` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:31`; `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:64-98` |
| `KB_BACKLOG_PROJECT` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:39,121-124` |
| `KB_BACKLOG_ALLOW_WRITE` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:32`; `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:101-112` |
| `KB_BACKLOG_ALLOW_PROD` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:33`; `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:87-91` |
| `KB_BACKLOG_BACKUP_VERIFIED` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:34`; `backend/src/modules/memory/task-queue/backlog-cli-guards.ts:108-112` |
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:34,51-78` |
| `KB_BACKLOG_MODE` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:29`; `backend/src/modules/memory/task-queue/backlog-cli-modes.ts:36-41,50-67` |
| `KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE` / `KB_BACKLOG_CONCURRENCY` / `KB_BACKLOG_TASK_TYPE` | `backend/src/modules/memory/task-queue/backlog-cli-contract.ts:35-38,109-131` |
| `DATABASE_URL_FILE` | `backend/docker-compose.yml:24-26,111-115` |
| `TRANSFORMERS_CACHE` | `backend/Dockerfile:233-238`; `backend/scripts/kb-vector-store/drain-vectors.mjs:57` |
| `CODE_INTEL_EMBEDDING_MODEL` | `backend/scripts/kb-vector-store/migrate-vectors.mjs:40`; `backend/scripts/kb-vector-store/drain-vectors.mjs:54`; `backend/scripts/kb-vector-store/verify-vectors.mjs:48` |
| `$env:KB_BASE_URL`, `$env:KB_JWT`, `$env:KB_PROJECT_ID` | Operator-shell placeholders introduced by this runbook for the HTTP calls of `7.1` — **not** backend CLI contract variables. The values are supplied by Ops and are never written to a file; the JWT is validated by `backend/src/server/routes/kb-vector-routes.ts:27` (`jwtAuth`) together with the project header. |

> Two intentional exceptions in the command table above: (1) `npm run kb:vector:check-suite` **does not exist** — it is cited only as the wrong name found in the TDD (known issue B-8), and the real command is `node scripts/kb-vector-store/check-suite-467.mjs`; (2) `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` is an error **code**, not a variable.

### 10.2 UAT Evidence Snapshot

Every figure below is copied from the JSON artefacts in `documents/SA4E-467/evidence/`; the timestamp is the artefact's own `measuredAt` / `capturedAt`.

| Artefact | Timestamp (UTC) | Key measurements |
|----------|-----------------|------------------|
| `kb-vector-migrate-apply.report.json` | `2026-12-16T19:12:12.498Z` | scanned 2 591 · migrated 2 010 · skipped 581 · mismatch 0 · HNSW created `2026-12-16T19:12:15.882Z` (161 ms) · database `sa4e_db_uat` · PostgreSQL 16.13 · pgvector 0.8.2 |
| `kb-vector-verify-window-14835.report.json` | `2026-12-17T18:47:34.363Z` | expected/actual total 14 835 · stale 0 · `failed = []` · `notMeasured = []` · V-7 index scan pass · drift rate 0.4174 (reporting-only) |
| `kb-vector-verify.report.json` | `2026-12-17T18:49:28.276Z` | companion run · expected/actual total 2 835 · `failed = []` · `notMeasured = []` |
| `kb-vector-benchmark-apply.report.json` | `2026-12-17T18:30:22.730Z` | corpus 14 835 · `p95RatioNet` 9.98 (CI lower bound 8.57) · recall@10 = 0.988 at `efSearch = 80` · duration 617 802 ms |
| `kb-vector-real-shape-explain.report.json` | `2026-12-17T18:47:47.775Z` | the real JOIN-shaped plan uses `idx_kv_embedding_hnsw` (`usesIndex = true`, `usesSeqScan = false`) |
| `kb-vector-suite-467.report.json` | `2026-12-17T18:52:09.008Z` | 28 suites · 254 executed · 254 passed · 0 failed · 0 skipped |
| `kb-vector-api-evidence.json` | `2026-12-17T18:51:47.927Z` | stats 200 · health 200 · unauthenticated stats 401 · `legacyTextDrift.population = 2010` (number) — **working-tree capture**; the version committed at HEAD carries the earlier `2026-12-17T07:22:24.043Z` capture (same contract, `totalRows = 2591`) |
| `kb-vector-rollback-apply.report.json` | `2026-12-16T19:12:10.283Z` | refusal with 1 live row · `preservedLiveRows = 1` · `refusedBecauseLiveRows = true` |
| `kb-vector-rollback-drill-d2a.json` | `2026-12-16T19:12:15.993Z` | live row survived · ticket rows deleted · second rollback refused with zero writes · corpus restored · `passed = true` |
| Backlog knob proof (read-only PLAN, project `3e268111b055`) | 2026-12-17 | scanned 15 040 · `skippedContextOverflow = 14 886` · actionable 154 (91 network + 53 provider_5xx + 10 symbol_not_found) · **0 LLM call** — source `documents/KB-RAG-PIPELINE/RUN-LOG.md:2863` |

> These figures are the **UAT** baseline. They are not production measurements: no command in this guide has been executed against production `sa4e_db`.
>
> The single exception is the **read-only** catalogue inspection of `10.2.2` — it reads the production schema and writes nothing.

### 10.2.1 QA Blocking Conditions — Closure Status

The QA sign-off report (`documents/SA4E-467/TEST-REPORT.md`) was re-verified in a narrow QA round and now records the verdict **APPROVED** — Wave 0' is **CLOSED** (commit `747c3222`, 2026-12-18). The three blocking conditions and their closure evidence:

| Condition | Finding | Status | Closure evidence |
|-----------|---------|--------|------------------|
| **C-1** | F-1 — the 467 integration assertion encoded the pre-v3.3 drift shape | ✅ **Closed** | DEV `159a1f66` — the producer publishes `population` as a **NUMBER** again; the reader normalises both artefact vintages; suite 467 → 254 executed / 254 passed / 0 failed / 0 skipped |
| **C-2** | F-2 — the canonical suite evidence was stale | ✅ **Closed** | commit `ac3b0db8` — the canonical artefacts were re-issued; `kb-vector-suite-467.report.json` reads `measuredAt = 2026-12-17T18:52:09.008Z`, 254/254/0/0 |
| **C-3** | F-3 — TDD 468 §19 still marked AC-B.10/B.11 as *NOT IMPLEMENTED* | ✅ **Closed** | SA `5e5024a4` — TDD 468 amended to v1.4; AC-B.10/B.11 now read **Shipped** |
| **C-4** *(recommended)* | F-4 — the IDE-hosted MCP server ran a stale build | ⬜ **Open** | the local MCP instances must be restarted on the current build before the MCP-level transcript of E-6…E-9 can be captured |

> **The verdict is APPROVED** (no longer *APPROVED-CONDITIONED*): C-1, C-2 and C-3 are verified closed by the QA re-verification of commit `747c3222`, which confirms that the three closure commits (`159a1f66`, `ac3b0db8`, `5e5024a4`) are ancestors of HEAD. The remaining row **C-4** is a *recommended* hygiene item, not a blocking condition. Pre-deployment checklist item 15 and Go-Live item 3 are therefore satisfied.

### 10.2.2 Production Schema State (O-1) — measured read-only

**What was measured.** The production database `sa4e_db` was inspected with `SELECT`-only queries on **2026-12-18T08:00:00+07:00**, through the manually managed container `sa4e-postgres` (`docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc "…"`). No write, no DDL and no DML was executed — the same three queries are listed in `7.5`.

| Object | Measured value | Interpretation |
|--------|----------------|----------------|
| `pending_tasks` column count | **20** | 17 pre-existing columns + the 3 columns of migration 009 (`content_hash`, `next_attempt_at`, `error_class` — `backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:11`). `dead_lettered_at` belongs to migration 003 (`backend/src/modules/memory/migrations/003-pending-tasks.ts:51`), not to 009. |
| migration-009 indexes | `idx_pending_tasks_dedupe` — UNIQUE btree `(entry_id, task_type, content_hash)`, partial `WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')` · `idx_pending_tasks_error_class` — btree `(error_class, status)` · `idx_pending_tasks_next_attempt` — btree `(next_attempt_at)`, partial `WHERE status = 'PENDING'` | all 3 are present (`009-pending-task-backlog-ddl.ts:56-63`). The other 3 indexes of the table (`idx_pending_tasks_priority`, `idx_pending_tasks_project_status`, `pending_tasks_pkey`) are pre-existing. |
| `content_hash` backfill | **69 400** rows with a non-empty hash, out of **109 058** rows | the remaining 39 658 rows keep `''` **by design** — the payload cannot be parsed or the row is a live duplicate. The count is not an invariant; the queue grows (the SM measured 109 057 rows earlier the same day). |
| `knowledge_vectors` (public) | **0** rows · **6** legacy columns (`id, entry_id, vector, model, dimensions, created_at`) · **0** `idx_kv_embedding_hnsw` | **SA4E-467 did not write production.** The vector zero-write claim is confirmed by direct measurement. |
| `knowledge_entries` | **35 136** rows, of which **2 591** carry a vector | the legacy vectors still live in `knowledge_entries.vector`; the migration to `knowledge_vectors` has not run on prod (as intended — it waits for the approved window). |

**Root cause.** Migration 009 is registered in the memory bootstrap (`backend/src/modules/memory/memory-db-bootstrap.ts:16`, invoked by `runVersionedMigrations()` at `backend/src/modules/memory/memory-db-bootstrap.ts:41,73` and applied at `:94-96`) and it runs at **application start-up**. The code-intel instance configured in `.code-intel/database.json` points at `sa4e_db`, so every boot of that instance applied the migration **and** its backfill — **without** an approved deploy command. The migration is **not** registered in the `_migrations` table: on prod that table holds only the 10 older code-intel migrations `001-add-scope-columns` … `009-drop-unused-tables`, all applied on 2026-07-22 (measured read-only in the same session). It is a **separate migration track**, which is exactly why the startup-ensure left no trace there.

**Risk assessment — additive and idempotent.**

| Property | Finding | Source |
|----------|---------|--------|
| DDL idempotency | `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` ⇒ the next start is a no-op | `backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts:31-33,56-63` |
| Backfill scope | `UPDATE pending_tasks SET content_hash = CASE id … ELSE content_hash END` — it writes **one** column | `backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:70` |
| Queue semantics | `status`, `retry_count`, `payload`, `completed_at` and `dead_lettered_at` are **not** touched ⇒ no data loss, no queue-behaviour change | same statement — only `content_hash` is assigned |
| KB data | `knowledge_vectors` is untouched (0 rows / 0 HNSW) ⇒ no KB vector data was written | the measurement above |
| Rollback | **not required** — the schema is compatible with a pre-009 runtime and the backfilled value is derived from the unchanged payload | `8.3` |

**Control actions.**

1. **Acknowledge** the state before the deploy — pre-deployment checklist item 16 and Go-Live item 20.
2. **Re-verify** it on the exact target with the read-only queries of `7.5` / `PROD-2a` before PROD-3.
3. **Do not** roll the schema back, and **do not** re-run the backfill manually — it is idempotent and the next start applies it by itself.
4. **Do not** treat the O-1 state as a data incident: the affected columns are additive, the values are derived, and no queue row was modified.
5. Keep the "zero-write" statement scoped to **vector/KB data** from now on (see `4.2`, `9.4`).

### 10.3 Go-Live Checklist (Release Owner / User)

| # | Item | Evidence | Sign-off |
|---|------|----------|----------|
| 1 | Release version is 1.56.0 and no bump / tag was created for this documentation retro-fit | `backend/package.json:3` | ☐ |
| 2 | UAT evidence is complete and matches `10.2` | artefact links | ☐ |
| 3 | QA verdict **APPROVED** — Wave 0' is closed (C-1 / C-2 / C-3 verified) | `documents/SA4E-467/TEST-REPORT.md`, commit `747c3222` | ☑ **Verified** |
| 4 | CI published the `production`-target image and its immutable digest | workflow summary | ☐ |
| 5 | Production runtime owner + exact replacement command recorded | release ticket | ☐ |
| 6 | Fresh `npm run db:backup` completed; dump path + byte size recorded | backup output | ☐ |
| 7 | `sa4e-postgres` still runs and still mounts `sa4e_postgres_data` | `docker inspect` | ☐ |
| 8 | Maintenance mode enabled | ops channel | ☐ |
| 9 | PROD-2 plan measured `sa4e_db` with zero writes **to vector/KB data** | `kb-vector-migrate-plan.report.json` | ☐ |
| 10 | PROD-3 DDL 008 + backfill exited 0 | `kb-vector-migrate-apply.report.json` | ☐ |
| 11 | PROD-4 re-embed + final REINDEX / ANALYZE exited 0 | `kb-vector-drain-apply.report.json` | ☐ |
| 12 | PROD-5 verify / explain / suite all green | `7.1` | ☐ |
| 13 | Vector stats and health answer 200; the unauthenticated call answers 401 | `7.2` | ☐ |
| 14 | `legacyTextDrift.population` is a number | `7.2` | ☐ |
| 15 | Logs show no migration-009 warning and no `[KbVector]` error | `7.3` | ☐ |
| 16 | Monitoring / dashboard green | `7.4` | ☐ |
| 17 | `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` stayed OFF; no backlog write was executed | operator transcript | ☐ |
| 18 | Rollback target (previous digest + fresh backup path) reachable | `8.3` | ☐ |
| 19 | Final approval for the production writes recorded | this table | ☐ |
| 20 | **Prod schema state (O-1) acknowledged and re-verified** — `pending_tasks` has 20 columns + the 3 migration-009 indexes; **no** schema rollback was performed | DPG `10.2.2` + the `7.5` / PROD-2a output | ☐ **Required** |

### 10.4 Known Limitations Carried Into Production

The following are **approved, non-blocking** items for release 1.56.0. The full register is `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md`; the release-relevant subset with its production impact is below (all 17 open items are enumerated in RLN §4.2, together with the process-level item **O-1**).

| Item | Impact in production | Handling |
|------|----------------------|----------|
| **O-1** (production schema already written by the SA4E-468 startup-ensure) | `sa4e_db.pending_tasks` already carries the migration-009 shape (20 columns + 3 indexes, 69 400 rows with a non-empty `content_hash`) **before** the approved window. It is **additive and idempotent**: no queue row, no KB vector and no search behaviour changed. | **Acknowledge** it (checklist item 16, Go-Live item 20), **re-verify** it with the read-only queries of `7.5` / PROD-2a, and **do not** roll the schema back or re-run the backfill manually. Full analysis in `10.2.2`. |
| F-1 (UTF-16 vs code-point parity near offset 4 000) | 1 of 581 tasks was re-queued on UAT because the text contains 4 non-BMP emoji; the guard caught it and the row was re-embedded with the current text (no false green). | Do not change the formula in this release; the SA text amendment is tracked in `BACKLOG-MINOR.md`. |
| F-2 / F-11 (label and comment drift) | The quarantine provenance labels and the ANN-heuristic comment differ from the TDD wording; the taxonomy already carries both labels, so no runtime rule is broken. | Documentation only; post-release ticket. |
| F-7 / F-12 / F-13 (artefact field-name and spec drift) | The artefact still publishes the legacy names; consumers read `explainVerdict` and `driftPopulation`. | Documented; post-release ticket. |
| B-1 (no `idx_ke_source_prefix`) | Prefix search still uses a sequential scan. | Out of scope; migration `010` is reserved for SA4E-460. |
| B-2 (SEARCH audit payload) | The audit trail cannot show that a caller opted in via `include_worker_findings=true`. | Non-blocking; the fail-closed gate is unaffected. |
| B-3 (schema-pinned admin probe) | The admin embedding probe is schema-pinned to `public` (fail-closed, false negative outside `public`). | Out of scope; admin-only. |
| B-4 (DOCX export tool) — 🟢 **CLOSED 2026-12-18 (D45 — User approved)** | The exporter is available again: the child-server row was corrected from `command='uv'` to `command='uvx'` with `args=["--directory",…,"--from",…,"--with","mcp==1.27.0","markdown-exporter-local"]` ⇒ `orchestration_status` = **connected / 6 tools**, `find_tools("export docx")` resolves `export_docx`, and the smoke export of `documents/SA4E-467/TEST-REPORT.md` produced a **46 006 B** DOCX (magic `PK`, 17 zip entries) ⇒ the DOCX gate Phase 1/2 **PASS**. | No action. The DOCX export of this retro-fit is **not** part of the current amend (only `DPG.md` and `RLN.md` are in scope); it can be produced on request with `export_docx`. ⚠️ Deviation on record: the final args differ from the original User-approved form (`run` removed, `--from` + `--with` added) — the reason is documented in `BACKLOG-MINOR.md` B-4. |
| B-5 (HTTP passthrough of `include_worker_findings`) | The MCP-only flag is still honoured through `POST /api/v1/memory/search`; the fail-closed gate keeps the scope inside the caller's project. | Fail-closed, no exposure increase; post-release ticket. |
| B-6 (TDD 468 regex snippet) | The spec snippet has a stray `/` and does not compile; the code's canonical regex is correct. | Spec amendment only. |
| B-7 (leftover UAT fixture schema) | An integration-test fixture schema (`sa4e_467_it_44520_53494`, 12 000 rows) stays in UAT. It does **not** affect the measurements — `search_path` resolves to `public`, so the measured corpus stays 14 835 and matches the artefacts. | Do **not** clean it up in this window. The cleanup is a separate DEV ticket **after** a fresh UAT backup, and **never** on `sa4e_db` (prod). |
| B-8 (wrong command name in TDD `4.8.3.2`) | The spec mentions `npm run kb:vector:check-suite`; the real command is `node scripts/kb-vector-store/check-suite-467.mjs` (used throughout this guide). | Spec amendment only. |
| B-9 (2 functions over the 20-SLOC size rule) | None at runtime. | Pre-existing debt; post-release ticket. |
| B-10 (2 local MCP instances on an older build) | The newest tools are missing from `tools/list` in a local session, so tool discovery can look incomplete. | Restart exactly one instance after a new build — **do not** kill another session's instance. |
| B-11 (2 flaky tests outside the 467/468 diff) | `repo-map-service` (wall-clock budget) and `per-tool-base-dir` (timeout under parallel load) can flake on a slow machine; both pass when run alone. | Not attributable to this release; post-release ticket. |
| B-12 (code-index cannot re-index) | The code-intel indexer cannot refresh: `index_file_status` is stuck at 7 850 PENDING / 47 INDEXED / 1 FAILED, and `POST /api/index/full`, `POST /api/index/file-events` and `code_index_status({reindex:true})` all fail to advance `files.last_indexed`. | **Pre-existing**, not caused by 459/467/468, and it does **not** block AC-A/AC-B. The C-1 code is already indexed fresh (4 files, SHA-256 4/4); the 3 `.mjs` files of `159a1f66` are outside the indexer's file-type scope. A separate DEV ticket owns the fix. |

### 10.5 Contacts

| Role | Name | Contact | Responsibility |
|------|------|---------|---------------|
| Release Owner / User | _to be recorded_ | _to be recorded_ | Final approval for the production writes |
| Dev Lead | _to be recorded_ | _to be recorded_ | Technical issue triage |
| QA Lead | _to be recorded_ | _to be recorded_ | Test sign-off |
| DevOps | _to be recorded_ | _to be recorded_ | Deployment execution |
| DBA | _to be recorded_ | _to be recorded_ | Backup / restore decision |
| On-call Ops | _to be recorded_ | _to be recorded_ | Runtime replacement command + maintenance mode |

### 10.6 Artefact Scope and Change Control

| Artefact | Path | Change |
|----------|------|--------|
| Deployment guide | `documents/SA4E-459/DPG.md` | New — this document |
| Release notes | `documents/SA4E-459/RLN.md` | New |
| Deployment diagram (source) | `documents/SA4E-459/diagrams/deployment.drawio` | New — native `mxGraphModel` XML |
| Deployment diagram (render) | `documents/SA4E-459/diagrams/deployment.png` | New — exported from the source |

- No application code, test, TDD, QA artefact, backlog artefact, extension artefact or production configuration file is modified by this retro-fit.
- **Amend 1.1 (O-1)** touches only `DPG.md` and `RLN.md` — no new file, no diagram change, no CI/CD, Dockerfile or infra-config change.
- Release version stays **1.56.0**: no bump, no tag, no merge, no VSIX publish.
- The deployment itself is **not executed** by this document. Production writes happen only after the User's final approval. The only production access performed while writing this document was the **read-only** catalogue inspection of `10.2.2`.

## Amend 1.2 (2026-12-24): SA4E-459 fixes
Pre-deploy additions: apply migration 022 (generation tables) on UAT first, after a backup. Then follow the user actions P-1..P-11 in `.agents/tasks/sa4e-459-fixes/user-actions.md` (vector migrate and drain, backlog drain, migration 009 pre-conditions). Verify `GET /api/v1/generate/health` answers 200 and `GET /api/v1/generate/metrics` requires a role. Rollback: restore the backup taken before the migration.
