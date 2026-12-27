# Deployment Guide (DPG)

## SDLC-Agents-4-Enterprise — SA4E-445: Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates (`v1.56.0`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-445` |
| Title | Platform Hardening, Durable Background Jobs, MCP Governance, Admin Migrations Console & Quality Gates |
| Author | DevOps Agent |
| Version | `1.56.0` |
| Date | `2026-12-27` |
| Status | Ready for Pre-Release Review (Security Blockers Pending — see §7.5) |
| Branch / HEAD | `SA4E-445` (`HEAD = b7e0dffd`) |
| Extension Version | `1.56.0` (**MUST remain `"1.56.0"`** — no bump, no tag, no merge to main) |
| Related Documents | [TDD.md](TDD.md) (`v1.56.1`), [FSD.md](FSD.md) (`v1.56.1`), [BRD.md](BRD.md) (`v1.56.0`), [RLN.md](RLN.md) (`v1.4`), [SECURITY-REPORT.md](SECURITY-REPORT.md), [../SA4E-481/DPG.md](../SA4E-481/DPG.md) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | DevOps Agent | Initial Deployment Guide for `SA4E-445` release `v1.56.0` aligned to `TDD.md` `v1.56.1`, `SECURITY-REPORT.md` delta review (`HEAD = 6e558084` + `b7e0dffd`), `SA4E-481` cross-reference, and verified repository configs (`backend/Dockerfile`, `backend/docker-compose.yml`, `.github/workflows/ci.yml`, `publish.yml`). |

---

## Sign-Off

| Name | Role | Signature and Date |
|------|------|--------------------|
| | Dev Lead | ☐ Code & `npm run test:gates` verified |
| | QA Lead | ☐ Smoke tests & UI verification (`b7e0dffd`) completed |
| | Security Lead | ☐ Pre-release blockers resolved (`SEC-11`, `DELTA-01`..`DELTA-05`) |
| | Ops / DBA Lead | ☐ DB backup, `/dev/shm` sizing, & `mcp_servers` dedupe verified |

---

## 1. Overview

### 1.1 Feature Summary

Release **`v1.56.0`** on branch `SA4E-445` (through `HEAD = b7e0dffd`) delivers six cohesive engineering and hardening clusters across the VS Code/Kiro extension and the Code-Intel backend:

1. **Durable Background Job Engine & Chat Jobs UI** — Atomic per-item checkpointing (`.pi/jobs/<jobId>.json`), cooperative pause/resume/cancel (including paused/orphaned jobs at `6e558084`), circuit breaker (`5` consecutive failures), and live failure rendering in `chat-jobs-ui.js` (`b7e0dffd`: `displayStatus`, `errorGroups`, and `recentErrors` shown simultaneously).
2. **MCP Bridge, Discovery & Approval Governance** — Streamable HTTP `Accept: application/json, text/event-stream` + SSE parsing in `McpBridge.listTools()`, JSON-string payload merge in `find_tools`, recursive meta-tool blocking, and fail-closed chained approval routing.
3. **KB Document Ingest & RAG Reliability** — Inline content allowlist bypass, `MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024` (~15 MB raw), SHA-256 unchanged-file skip, and soft-denial unwrapping (`extractToolFailure`).
4. **Admin Migrations Console & Backup Management (`SA4E-479` / `SA4E-459`)** — 15 governed Hono endpoints under `/api/admin/migrations` (5 GET, 10 POST/DELETE), async `JobRunner` `pg_dump -Fc` backups (`postgresql-client` installed in `backend/Dockerfile` at `4061270e`), SHA-256 hashing, backup/snapshot retention (`8ddf70d2`), audit hash-chain verification, stale backup deletion (`BACKUP_DELETE`), and bounded `v467-vector-drain` reporting (`fcac64db`).
5. **Database Indexing, Global MCP Decoupling & Branch Isolation (`SA4E-481`)** — 10 idempotent V10 PostgreSQL FK-covering indexes (`40fdd5bc`), dropping `mcp_servers.project_id` (`c78a31c3`), canonical `010-add-knowledge-chunk-ddl.ts` checksum restored (`336d898d`) with `ref_name` delegated to `ensureRefIsolationSchema`, and `WORKSPACE ↔ PROJECT` scope transitions.
6. **Automated CI Quality Gates (`4b8811c7`)** — `test:replay` and `test:boundaries` (`npm run test:gates`) wired into `.github/workflows/ci.yml` and `.github/workflows/publish.yml`.

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| Backend Server (`backend/`) | Modified | Node.js `22.23.4` + Hono (`127.0.0.1:48721` loopback default; `0.0.0.0:48721` in container). Production Docker image now includes `postgresql-client` (`4061270e`). |
| VS Code / Kiro Extension (`extension/`) | Modified | Packaged at version **`1.56.0`** (must remain `"1.56.0"`). Includes `McpBridge` SSE fix, durable jobs, and `chat-jobs-ui.js` (`b7e0dffd`). |
| Database (PostgreSQL / SQLite) | Migration + Indexes | V10 10 PG FK-covering indexes (`40fdd5bc`), `mcp_servers.project_id` drop (`c78a31c3`), canonical `m010` checksum preserved (`336d898d`), bounded `v467-vector-drain` (`fcac64db`). |
| CI/CD Workflows | Modified | `.github/workflows/ci.yml` runs `test:replay` & `test:boundaries`; `.github/workflows/publish.yml` runs `npm run test:gates` (`4b8811c7`). |
| Configuration | Verified / Opt-In | `AUTO_MIGRATE_DDL` defaults **OFF**; `MIGRATION_BACKUP_DIR` required for backup ops; `allowUiProdMigrations` defaults `false`. |

### 1.3 Target Environments

| Environment | Target / Endpoint | Deploy Order | Approval Required |
|-------------|-------------------|--------------|-------------------|
| DEV | `http://127.0.0.1:48721` (local backend + IDE) | 1st | Developer self-check |
| SIT | `sa4e_db_test` (ephemeral/test PG or SQLite) | 2nd | Automated CI + QA |
| UAT | Staging host + staging PG | 3rd | QA + PO Sign-off |
| PROD | Production backend container + `sa4e_db` + developer `.vsix` | 4th | Security + Ops/DBA + Release Manager |

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Notes |
|-------------|--------|-------|
| Backend container runtime / Node host | Ready | Image uses `node:22.23.4-slim` pinned by SHA-256 digest (`backend/Dockerfile`) |
| `postgresql-client` (`pg_dump`) inside backend image | Ready | Installed in `production` stage at commit `4061270e` (`apt-get install -y --no-install-recommends python3 postgresql-client`) |
| PostgreSQL 16 + `pgvector` (`sa4e_db` / `sa4e_db_test`) | Ready | Required for `vector(384)` + HNSW indexes; local fallback compose uses `pgvector/pgvector:pg16` |
| Backup directory (`MIGRATION_BACKUP_DIR`) | Pending verify | Must be writable by non-root user `sa4e` (`uid/gid 1001`); **never** exposed over HTTP |
| **Docker `/dev/shm` Sizing (PostgreSQL container)** | **Operational Recommendation** | **Recommended: increase `shm_size` to `256m` or `512m`** on the PostgreSQL container to prevent `could not resize shared memory segment` errors during parallel workers, V10 FK-covering index builds, or `pg_dump` on large databases. *(Note: This is an operational recommendation only — `shm_size` is **not** currently configured in `backend/docker-compose.yml`.)* |

### 2.2 Software Dependencies

| Dependency | Version | Status |
|-----------|---------|--------|
| Node.js | `22.23.4` | Installed (local & `backend/Dockerfile` & CI) |
| PostgreSQL | PG 16 + `pgvector` | Available |
| `postgresql-client` (`pg_dump`) | Debian deb12 packaged | Installed in `production` image (`4061270e`) |
| VS Code / Kiro IDE | `^1.85.0` | Installed on operator workstations |

### 2.3 Access Requirements

| Access | Type | Who Needs It |
|--------|------|--------------|
| PROD DB backup / restore / SQL pre-checks | DBA credentials | DBA / Ops Lead |
| Container / host restart & env vars | Host / Docker control | DevOps Team |
| Admin Migrations Console | Bearer JWT + `RBAC_MANAGE` permission | Release Verifier / Admin |
| IDE CLI (`code` / `kiro`) | Workstation user | Developer / Operator |

### 2.4 Backup Requirements

- [ ] **Mandatory PostgreSQL backup completed** using `pg_dump -Fc` before any migration or restart (either via `cd backend && npm run db:backup` or `POST /api/admin/migrations/backup/trigger` in an environment where `postgresql-client` is installed).
- [ ] Backup file SHA-256 hash recorded and verified (`POST /api/admin/migrations/backup/hash`).
- [ ] Previous `backend/dist/` directory or backend container image digest recorded for rollback.
- [ ] Previous `.vsix` extension package archived on local/artifact storage.
- [ ] Current environment variables snapshot saved (secret-free template).

---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | Working branch verified as `SA4E-445` (`HEAD = b7e0dffd`); `extension/package.json` = `"1.56.0"` | DevOps | ☐ |
| 2 | CI Quality Gates passed: `npm run test:gates` (`test:replay` + `test:boundaries`) | CI / Dev | ☐ |
| 3 | Backend build passed (`npm run build --workspace=backend`) & Docker image includes `postgresql-client` (`4061270e`) | DevOps | ☐ |
| 4 | **`AUTO_MIGRATE_DDL`** verified **OFF** (default fail-closed opt-in DDL-only flag) | DevOps | ☐ |
| 5 | **Mandatory `pg_dump -Fc` DB backup** completed & SHA-256 verified | DBA / DevOps | ☐ |
| 6 | **Docker `/dev/shm` sizing** reviewed (`shm_size: 256m` or `512m` recommended for PG container — *operational recommendation, not pre-set in `backend/docker-compose.yml`*) | Ops / DBA | ☐ |
| 7 | **Pre-check `mcp_servers` duplicate `name` rows** across legacy `project_id` values (`DELTA-08`) | DBA | ☐ |
| 8 | Canonical `010-add-knowledge-chunk-ddl.ts` checksum verified (`336d898d`) | DevOps | ☐ |
| 9 | Pre-Release Security Blockers reviewed/accepted (see **§7.5**: `SA4E-481/SEC-11`, `DELTA-01`..`DELTA-05`, `DELTA-06`..`DELTA-10`) | Security Lead | ☐ |
| 10 | Rollback plan reviewed and backup artifact verified | Team | ☐ |

---

## 4. Database Migration & Checksum Notes

### 4.1 Canonical Migration `010-add-knowledge-chunk-ddl.ts` (`336d898d`)

- **Checksum Restored:** Commit `336d898d` restores the canonical DDL statements of `010-add-knowledge-chunk-ddl.ts` (`CHUNK_MIGRATION_VERSION = 10`, forward-only: `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`).
- **`ref_name` Separation (`SA4E-481`):** The `ref_name` column and its indexes are **NOT** placed inside `010-add-knowledge-chunk-ddl.ts`. They are applied idempotently at boot by `ensureRefIsolationSchema` (cross-reference: [../SA4E-481/DPG.md](../SA4E-481/DPG.md)).
- **Why this matters:** Upgrading an existing database that already applied `m010` will **not** fail with a SHA-256 ledger checksum mismatch.

### 4.2 V10 PostgreSQL FK-Covering Indexes (`40fdd5bc`)

File: `backend/src/engine/db/migration-v10-fk-indexes-pg.ts` (`applyMigrationV10FkIndexesPg()`).
Contains **10 idempotent `CREATE INDEX IF NOT EXISTS` statements** to eliminate long sequential-scan lock-holding during project cleanup:

```sql
CREATE INDEX IF NOT EXISTS idx_rel_ev_rel_snap       ON relationship_evidence (relationship_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_rel_ev_occ_snap       ON relationship_evidence (occurrence_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_rel_from_sym_snap ON symbol_relationship   (from_symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_rel_to_sym_snap   ON symbol_relationship   (to_symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_code_emb_chunk_id     ON code_embedding        (chunk_id);
CREATE INDEX IF NOT EXISTS idx_code_chunk_sym_snap   ON code_chunk            (symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_occ_sym_snap      ON symbol_occurrence     (symbol_id, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_sym_occ_sfr_id        ON symbol_occurrence     (sfr_id);
CREATE INDEX IF NOT EXISTS idx_code_sym_sfr_id       ON code_symbol           (sfr_id);
CREATE INDEX IF NOT EXISTS idx_code_chunk_sfr_id     ON code_chunk            (sfr_id);
```

### 4.3 `mcp_servers` Drop `project_id` (`c78a31c3`, `DELTA-08`)

File: `backend/src/database/schema-registry/ensure-sa4e-215.ts` (`dropMcpServersProjectId()`).

- **MANDATORY PRE-BOOT CHECK:** Before upgrading a legacy multi-project database, run the duplicate-name query below. Because `dropMcpServersProjectId()` executes `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_servers_name ON mcp_servers (name)`, **duplicate `name` rows across old `project_id` values will cause startup to throw and fail boot (`DELTA-08`).**

```sql
-- Pre-boot check: MUST return 0 rows before upgrading legacy DB
SELECT name, COUNT(*) AS dup_count
FROM mcp_servers
GROUP BY name
HAVING COUNT(*) > 1;
```

If duplicates are returned, deduplicate or disambiguate the conflicting `name` rows **before** starting the new backend. Also audit RBAC role grants for `allowedServers: ['*']` (`DELTA-04`) since `mcp_servers` is now globally scoped.

### 4.4 Bounded `v467-vector-drain` (`fcac64db`)

- `VectorDrainExecutor` executes bounded batches for `VECTOR_EMBEDDING` tasks and reports the **remaining pending count** after both `plan` and `apply`.
- **Procedure:** Repeat the bounded `v467-vector-drain` `plan` → `apply` cycle in the Admin Migrations Console (or CLI) until **remaining pending vector tasks = `0`**.

### 4.5 Backup & Snapshot Retention (`8ddf70d2`)

- **`code_index_snapshot` retention policy (`backend/src/engine/db/snapshot-retention.ts`):**
  - `keepReady = 2` (retains the 2 newest `READY` snapshots while explicitly protecting snapshots referenced by `repository_ref_index_state.active_code_index_snapshot_id`).
  - `staleBuildingHours = 24` (prunes stale `BUILDING` snapshots older than 24 hours).
- **`migration_backups`:** Tracks `backup_id`, file name, `sha256`, `size_bytes`, `taken_at`, and `note`. Stale DB record deletion (`DELETE /api/admin/migrations/backup/:backupId`) removes the DB row only and **never** deletes files from disk.

### 4.6 Execution & Verification Steps

```bash
# Step 1: Mandatory pre-migration backup (pg_dump -Fc)
cd backend && npm run db:backup
# Or inside the production container with postgresql-client (4061270e):
# pg_dump -Fc -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -f "$MIGRATION_BACKUP_DIR/pre-v1.56.0.dump"

# Step 2: Check for duplicate mcp_servers names (DELTA-08) — see §4.3 SQL
# Step 3: Verify AUTO_MIGRATE_DDL=OFF (default) before backend restart
# Step 4: Boot new backend & verify V10 FK indexes + canonical m010 checksum
```

```sql
-- Verify V10 FK-covering indexes exist (PostgreSQL)
SELECT indexname, tablename
FROM pg_indexes
WHERE indexname IN (
  'idx_rel_ev_rel_snap', 'idx_rel_ev_occ_snap',
  'idx_sym_rel_from_sym_snap', 'idx_sym_rel_to_sym_snap',
  'idx_code_emb_chunk_id', 'idx_code_chunk_sym_snap',
  'idx_sym_occ_sym_snap', 'idx_sym_occ_sfr_id',
  'idx_code_sym_sfr_id', 'idx_code_chunk_sfr_id'
)
ORDER BY indexname;

-- Verify unique index on global mcp_servers
SELECT indexname, indexdef FROM pg_indexes
WHERE tablename = 'mcp_servers' AND indexname = 'idx_mcp_servers_name';
```

### 4.7 Migration Rollback Note

- **V10 FK indexes:** Additive and safe to keep on rollback (no data change).
- **`010-add-knowledge-chunk-ddl.ts`:** Forward-only (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`); rollback requires restoring the `pg_dump -Fc` backup.
- **`mcp_servers.project_id` drop:** Destructive column drop; restoring `project_id` requires restoring the pre-upgrade `pg_dump -Fc` backup.

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment-flow.png)
*[Edit in draw.io](diagrams/deployment-flow.drawio)*

> **Diagram Export Status:** `diagrams/deployment-flow.drawio` is authored and XML-validated (bare `<mxGraphModel>`, 0 `<mxfile>`, 32 edges, 0 self-closing edges). CLI PNG export via `draw.io.exe` exited with code `1` inside the sandbox environment; run draw.io CLI outside the sandbox or open the `.drawio` file to render `deployment-flow.png`.

### 5.2 Deployment Steps

| Step | Action | Command | Verification |
|------|--------|---------|--------------|
| 1 | Verify CI quality gates | `cd extension && npm run test:gates` | Both `test:replay` and `test:boundaries` exit `0` |
| 2 | Confirm DB backup & `mcp_servers` dedupe | Run §4.3 check & verify `*.dump` SHA-256 | `0` duplicate `name` rows; backup dump non-empty |
| 3 | Archive previous artifacts | Save previous `backend/dist` (or image tag) and prior `.vsix` | Backup artifacts exist and readable |
| 4 | Build backend / Docker image | `cd backend && npm run build` *(or `docker build --target production -t sa4e-backend:<pinned-tag> backend/`)* | Build exit `0`; `pg_dump --version` works in image |
| 5 | Start backend with safe env defaults | Set `AUTO_MIGRATE_DDL=OFF`, `allowUiProdMigrations=false`, `MIGRATION_BACKUP_DIR=<path>` | Container/process listens on port `48721` |
| 6 | Check boot logs & schema ensure | `docker logs <container> --tail 100` | No fatal DDL errors; `ensureRefIsolationSchema` OK |
| 7 | Run bounded `v467-vector-drain` (if pending) | Admin Migrations Console → `plan` / `apply` | Repeat until remaining pending vector tasks = `0` |
| 8 | Install Extension `.vsix` (`1.56.0`) | `code --install-extension extension/sdlc-agents-4-enterprise-1.56.0.vsix --force` *(or `kiro --install-extension ... --force`)* | Extension `1.56.0` listed; run `Developer: Reload Window` |
| 9 | Run post-deployment smoke tests | Execute §7 verification matrix | All checks PASS (note known `NOT_FOUND → 403` defect) |

### 5.3 Docker Compose Operational Note

In `backend/docker-compose.yml`:
- The backend service builds `backend/Dockerfile` (`production` target, non-root user `sa4e` UID `1001`, `read_only: true`, `cap_drop: [ALL]`).
- The fallback PostgreSQL service uses `pgvector/pgvector:pg16` (`container_name: postgres-sa4e`, `mem_limit: 512m`). **It does not set `shm_size`.**
- **Operational Recommendation (apply in your deployment override / manual `docker run`):**

```yaml
# Recommended docker-compose.override.yml snippet (NOT pre-configured in repo)
services:
  postgres:
    shm_size: 256m # or 512m for large DBs / parallel index builds / pg_dump
```

> **Image Tagging Rule:** Never deploy `:latest` in production. Pin backend images to immutable release tags or SHA-256 digests.

---

## 6. Configuration Changes & CI Quality Gates

### 6.1 Environment Variables

| Variable | Description | DEV | SIT | UAT | PROD |
|----------|-------------|-----|-----|-----|------|
| `AUTO_MIGRATE_DDL` | Opt-in DDL-only boot auto-migrate (`backend/src/bootstrap/auto-migrate-ddl.ts`) | `OFF` | `OFF` | `OFF` | **`OFF` (default fail-closed)** |
| `MIGRATION_BACKUP_DIR` | Local dir for `pg_dump -Fc` `*.dump` files (never served over HTTP) | Local path | Test path | Staging path | `<PROD_BACKUP_DIR>` |
| `allowUiProdMigrations` | Admin setting gating prod UI migration apply (`403 PROD_UI_DISABLED` when `false`) | `false` | `false` | `false` | **`false`** |
| `KB_ALLOW_CLIENT_GIT_PROMOTION` | `SA4E-481` non-admin Tier-2 `client-git` merge promotion (`SEC-01`) | `false` | `false` | `false` | **`false`** |
| `PUBLISH_HOST` | Host bind address in `backend/docker-compose.yml` (see `HIGH-01` if off loopback) | `127.0.0.1` | `127.0.0.1` | `<STAGING_BIND>` | `<PROD_BIND>` |
| `INDEX_CONCURRENCY_LIMIT` | Max concurrent `/api/index/source` upload requests | `3` | `8` | `8` | `8` |

### 6.2 CI / Quality Gates (`4b8811c7`)

- **Command:** `npm run test:gates` (in `extension/`), composed of:
  1. `npm run test:replay` — replays 5 sanitized `.jsonl` failure fixtures against live guards (`trajectory-replay.gate.test.ts`).
  2. `npm run test:boundaries` — scans `extension/src` imports against 5 layering rules (`module-boundaries.gate.test.ts`, 1,682 files / 0 violations).
- **Wired into GitHub Actions:**
  - `.github/workflows/ci.yml`: runs `npm run test:replay --workspace=extension` and `npm run test:boundaries --workspace=extension` in the `extension` job.
  - `.github/workflows/publish.yml`: runs `npm run test:gates` in `publish-extension` before `esbuild-production` / `vsce package`.

---

## 7. Post-Deployment Verification, Smoke Tests & Security Blockers

### 7.1 Health Checks

| Check | Endpoint / Command | Expected Result | Timeout |
|-------|--------------------|-----------------|---------|
| Backend Health | `GET /health` (port `48721`) | `200 OK` | 30s |
| Admin Migrations Auth Guard | `GET /api/admin/migrations` (no JWT) | `401 UNAUTHENTICATED` | 10s |
| Audit Hash Chain | `GET /api/admin/migrations/audit/verify` (Admin JWT + `RBAC_MANAGE`) | `200 OK`, chain valid | 15s |
| `postgresql-client` Availability | `docker exec <backend> pg_dump --version` | Prints PG client version (`exit 0`) | 10s |

### 7.2 Smoke Tests

| # | Scenario | Steps | Expected Result |
|---|----------|-------|-----------------|
| 1 | **Admin Migrations Console (15 endpoints)** | Open Admin UI → Migrations tab; inspect DB selector dropdown (`66b89d5f`) & failed-apply dialog (`3acd2db1`) | All 5 GET + 10 mutating routes guarded (`Cache-Control: no-store`); dropdown renders target DBs; failed apply keeps dialog open with inline error |
| 2 | **Live `pg_dump` Backup Trigger** | Click **Create backup** (`POST /api/admin/migrations/backup/trigger`) and follow `GET /jobs/:jobId/events` | `202` queued; SSE streams bytes, elapsed time, and DB version; `.dump` created in `MIGRATION_BACKUP_DIR` |
| 3 | **Backup Hash Verification** | `POST /api/admin/migrations/backup/hash` with `{ "fileName": "<dump>" }` | `200 OK` with `{ fileName, sha256, sizeBytes }` |
| 4 | **Stale Backup Delete** | `DELETE /api/admin/migrations/backup/:backupId` (existing ID, then non-existent ID) | Existing ID → `200 { deleted: true, backupId }` + `BACKUP_DELETE` audit. **Known defect:** missing `backupId` currently returns HTTP **`403`** instead of `404` (`NOT_FOUND` missing from `CONSOLE_ERROR_STATUS` in `ConsoleError.ts`). |
| 5 | **`McpBridge.listTools()` (Accept + SSE)** | Trigger MCP tool discovery against `/mcp` returning `text/event-stream` | Sends `Accept: application/json, text/event-stream` (no HTTP `406`); parses `data:` SSE line cleanly |
| 6 | **Chat Jobs Banner / Popup (`b7e0dffd`)** | Run `kb_batch_index` with a mixed/failing document set | Banner, sidebar summary, and popup show `displayStatus` (`failed` / `completed with errors`), `errorGroups` (`{count}× {reason}`), **and** failed file names (`recentErrors`) simultaneously; test Pause → Resume → Cancel (paused/orphaned) → Clear finished |

### 7.3 Log Verification

| Log Entry | Level | Expected | Location |
|-----------|-------|----------|----------|
| Server listening on port `48721` | INFO | Within 60s of start | Container stdout |
| `AUTO_MIGRATE_DDL` skipped/off | INFO | When flag is default `OFF` | Container stdout |
| No fatal `ensureRefIsolationSchema` / `m010` checksum errors | ERROR | `0` occurrences | Container stdout |
| No `could not resize shared memory segment` errors | ERROR | `0` occurrences | PostgreSQL logs |

### 7.4 Monitoring Dashboard Checks

- [ ] Backend `5xx` error rate within baseline
- [ ] `/api/admin/migrations` mutation rate limit (`30/min/user`) not falsely tripped
- [ ] PostgreSQL lock waits & shared memory usage normal
- [ ] Remaining pending `VECTOR_EMBEDDING` tasks = `0` after `v467-vector-drain`

### 7.5 Pre-Release Security Blockers Checklist

> Source: [SECURITY-REPORT.md](SECURITY-REPORT.md) (Delta Risk Rating: **Medium-High** — 0 Critical, 1 High, 5 Medium, 4 Low, 1 Info).

| Status | ID | Severity | Finding Summary | Required Action |
|--------|----|----------|-----------------|-----------------|
| ☐ **BLOCKER** | **`SA4E-481 / SEC-11`** | 🟠 High | `promoteEntry` (`WORKSPACE → PROJECT`) has no secret/PII scan or masking gate | Enforce secret/PII scan & masking gate before promoting scope to `'PROJECT'` |
| ☐ | `DELTA-01` | 🟡 Medium | Inline-ingest `file_path` bypasses canonicalization/allowlist (`deleteStaleIngestFileData` overwrite / spoofing) | Reject control chars & traversal segments, or isolate inline provenance |
| ☐ | `DELTA-02` | 🟡 Medium | `MAX_BASE64_PARAM_LENGTH = 20 MB` enables memory amplification; nested `arguments.content_base64` bypasses `validateParams` | Add concurrency/in-flight byte cap & recursive validation |
| ☐ | `DELTA-03` | 🟡 Medium | `deleteBackupRoute` deletes DB row **before** `BACKUP_DELETE` audit write | Verify row exists, write `BACKUP_DELETE` audit **first**, then delete row |
| ☐ | `DELTA-04` | 🟡 Medium | Global `mcp_servers` (post-`project_id` drop) widens blast radius for `allowedServers: ['*']` | Audit role `allowedServers` grants; avoid `'*'` for non-admin roles |
| ☐ | `DELTA-05` | 🟡 Medium | `promoteEntry(..., 'PROJECT')` allows omitted `projectId`; `demoteEntry` skips `user_id`/`ref_name` scoping | Require non-empty `projectId` for `PROJECT` promotion & ownership on `USER` demotion |
| ☐ | `DELTA-06` | 🔵 Low | Degenerate `content_base64` (`"===="`) falls through to `readWorkspaceText`; `\r`/`\n` not stripped | Check decoded byte length > 0 & fail closed; strip/reject control chars |
| ☐ | `DELTA-07` | 🔵 Low | Direct-call `checkApproval` fails **open** when `options?.approvalHook` is omitted | Fail closed (`denied`) for mutating tools when hook is absent |
| ☐ | `DELTA-08` | 🔵 Low | `dropMcpServersProjectId` creates `UNIQUE INDEX idx_mcp_servers_name` without pre-dedupe | Run §4.3 SQL pre-check & add boot-time dedupe warning/guard |
| ☐ | `DELTA-09` | 🔵 Low | Unawaited fire-and-forget `cancelDurableJob` races with `resumeDurableJobBackground` | Return `Promise<boolean>`, serialize per-`jobId`, re-check `!isRunning(jobId)` |
| ☐ | `DELTA-10` | ℹ️ Info | Stale docstrings (`BackupRepository.ts`, `migrations.ts:75`); missing target-DB check in `deleteBackupRoute` | Update comments, add target-DB check, & fix `ConsoleError.ts` `NOT_FOUND: 404` |

---

## 8. Rollback Plan & Procedures

### 8.1 Rollback Flow

![Rollback Flow](diagrams/rollback-flow.png)
*[Edit in draw.io](diagrams/rollback-flow.drawio)*

> **Diagram Export Status:** `diagrams/rollback-flow.drawio` is authored and XML-validated (bare `<mxGraphModel>`, 0 `<mxfile>`, 11 edges, 0 self-closing edges). CLI PNG export via `draw.io.exe` exited with code `1` inside the sandbox environment.

### 8.2 Rollback Decision Criteria

| Condition | Action |
|-----------|--------|
| `GET /health` fails after backend restart | Immediate rollback |
| Error rate increases > 5% or authz bypass (`401`/`403` missing) | Immediate rollback |
| Boot fails on `idx_mcp_servers_name` unique index (`DELTA-08`) or partial migration fail | Stop, keep `pg_dump -Fc` backup intact, rollback & dedupe/restore |
| Smoke test fail on Admin Migrations `pg_dump` or `McpBridge` SSE | Immediate rollback |
| Minor API correctness / cosmetic defect (e.g., `NOT_FOUND → 403`) | Log follow-up hotfix ticket — **no rollback** |

### 8.3 Rollback Steps

| Step | Action | Command | Verification |
|------|--------|---------|--------------|
| 1 | Stop new backend container / process | `docker stop <backend-container>` *(or stop `node dist/index.js`)* | Port `48721` released |
| 2 | Database rollback *(if corrupt or partial migration fail)* | **Keep original `pg_dump -Fc` backup intact** (never overwrite). Copy/restore with `pg_restore --clean --if-exists -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" <backup.dump>` | Row counts & schema verified by DBA |
| 3 | Rollback backend container / `dist/` | Redeploy previous pinned backend image tag *(or restore `backend/dist.bak`)* | Previous image digest / timestamp confirmed |
| 4 | Rollback VSIX extension | `code --install-extension <previous-vsix> --force` *(or `kiro --install-extension ... --force`)* + `Developer: Reload Window` | Previous version active; `.pi/jobs/*.json` remains readable |
| 5 | Restore configuration & verify | Confirm `AUTO_MIGRATE_DDL=OFF`, `allowUiProdMigrations=false`; run `GET /health` + smoke tests | `200 OK`, error logs clean |

> **Partial Migration Fail Rule:** Do **NOT** delete the pre-migration `pg_dump -Fc` file until post-deployment verification and soak period are complete. Do **NOT** retry deployment after a rollback without root-cause analysis and explicit SM/Release Manager approval.

### 8.4 Rollback Time Estimate

| Action | Estimated Time |
|--------|---------------|
| Stop & rollback backend container / `dist/` | 2–3 min |
| Rollback VSIX extension | 2 min |
| Database restore from `pg_dump -Fc` *(only if required)* | 10–20 min |
| Post-rollback verification | 3–5 min |
| **Total (code-only rollback)** | **~8 min** |
| **Total (with DB restore)** | **~25 min** |

---

## 9. Environment-Specific Notes

### 9.1 DEV
- Run local backend with `cd backend && npm run dev` (`127.0.0.1:48721`); keep `AUTO_MIGRATE_DDL=OFF` and `KB_ALLOW_CLIENT_GIT_PROMOTION=false`.
- Local durable jobs persist under `<workspaceRoot>/.pi/jobs/*.json`.

### 9.2 SIT
- Target `sa4e_db_test` (never `sa4e_db`). Validate V10 FK indexes, `mcp_servers` dedupe check, and `v467-vector-drain` batch loop here first.

### 9.3 UAT
- Verify Admin Migrations Console live `pg_dump`, `GET /audit/verify`, `POST /backup/hash`, stale backup delete, `McpBridge.listTools()` SSE parsing, and Chat Jobs banner (`b7e0dffd`).

### 9.4 PROD
- **Deployment Window:** Scheduled maintenance window approved by Ops Lead & Release Manager.
- **Prerequisites:** All items in §3 checked; §7.5 `SA4E-481/SEC-11` (High) & Medium findings resolved or formally risk-accepted; `pg_dump -Fc` backup verified; PG container `shm_size` increased (`256m` or `512m` operational recommendation).
- **Git Release Hold:** Keep `extension/package.json` = `"1.56.0"` — no merge to `main`, no push, no tag.

---

## 10. Appendix

### 10.1 Diagram Index

| # | Diagram | Editable Source (`.drawio`) | PNG Status |
|---|---------|-----------------------------|------------|
| 1 | Deployment Flow Pipeline (`SA4E-445` `v1.56.0`) | [diagrams/deployment-flow.drawio](diagrams/deployment-flow.drawio) | Pending CLI export outside sandbox (`draw.io.exe` exited 1 in sandbox; XML validated: 32 edges, 0 self-closing) |
| 2 | Rollback Decision & Recovery Flow (`SA4E-445` `v1.56.0`) | [diagrams/rollback-flow.drawio](diagrams/rollback-flow.drawio) | Pending CLI export outside sandbox (`draw.io.exe` exited 1 in sandbox; XML validated: 11 edges, 0 self-closing) |

### 10.2 Related Tickets & References

| Reference | Description |
|-----------|-------------|
| `SA4E-445` | Main ticket (`HEAD = b7e0dffd`, `v1.56.0`) |
| `SA4E-481` | RAG branch/worktree `ref_name` isolation ([../SA4E-481/DPG.md](../SA4E-481/DPG.md), `SEC-11`) |
| `SA4E-479` | Admin Migrations Console & `AUTO_MIGRATE_DDL` |
| `SA4E-459` | Backup/snapshot retention policy (`8ddf70d2`) |
