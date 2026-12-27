# Deployment Guide (DPG)
## SA4E-460: KB Chunking + Per-Chunk Embedding Wave 1 + SA4E-463: Anti-Hack Hardening

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-460 |
| Title | KB Chunking + Per-Chunk Embedding and Anti-Hack Hardening — Wave 1 |
| Author | DevOps Agent |
| Version | 1.0 |
| Date | 2026-12-19 |
| Status | Draft |
| Related TDD | TDD-v1-SA4E-460.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | DevOps Agent | Initiate document from TDD v1, BRD v1.1, FSD v1.1 and project context |

---

## Sign-Off

| Name | Role | Signature and date |
|------|------|--------------------|
| Dev Lead | ☐ Approved for deployment | |
| QA Lead | ☐ Testing completed | |
| Ops Lead | ☐ Infrastructure ready | |

---

## 1. Overview

### 1.1 Feature Summary

Wave 1 delivers grounded chunking, per-chunk embedding and anti-hack hardening across two Jira stories (`SA4E-460` and `SA4E-463`) as one shared D44 document set. The implementation adds four bounded capabilities inside the existing modular monolith:

- **Governed ingestion** with PII/credential masking (`B-19`)
- **Per-chunk vectors** via new `knowledge_chunk_vector` table (`AC1.2`–`AC1.3`)
- **Quarantine / audit / actor attribution** (`B-22`, `AC4.1`–`AC4.11`)
- **Controlled schema migration 010** with ledger reconciliation and read-only boot path (`C2`)

The signed 467 artefact `ac3b0db8` (corpus 14,835; `ratio_net` 9.98; `ratio_server` 19.14; `recall@10` 0.988) remains reproducible because `knowledge_vectors` is unchanged at one row per entry. New chunk-level vectors are isolated in the new table.

**Target environments:** DEV → SIT → UAT → PROD (PROD is zero-write until final User approval at Wave 6).

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| `knowledge_chunk` table | New | `(entry_id, chunk_index)` unique; masked body; project non-null; trust tier; quarantine state |
| `knowledge_chunk_vector` table | New | `chunk_id` PK; ONNX only; 384 dimensions; HNSW `m=16, ef_construction=64`; `vector_cosine_ops` |
| `knowledge_quarantine` table | New | Entry/chunk quarantine with review fields; `resolution IS NULL OR promoted/dismissed` |
| `kb_schema_ledger` table | New | One row per controlled version; `version PK`; `name UNIQUE`; `applied_by NOT NULL`; `backup_ref NOT NULL` |
| `memory_audit` table | Extended | `project_id`, `actor`, `actor_source` columns (B-22) |
| `search_log` table | Extended | `project_id`, `actor`, `actor_source`, `scope`, `entry_id` columns (B-22) |
| `Chunker` reuse | Modified | Overlap 0; `maxTokens=512`; hard `maxChars=4000`; token counter `CONSERVATIVE_CHARS_PER_TOKEN=3.0` |
| `AstBodyChunkSource` | New | Production caller of `BodyExtractor` for code sources |
| `GovernedMasker` | New | `detect → mask → embed → persist` at 4 call sites |
| `TrustTierClassifier` | New | Classifies trust tier (trusted/unverified/suspicious) |
| `QuarantineService` | New | Assigns trusted/unverified/suspicious; holds and reviews targets |
| `ActorResolver` | New | Explicit → session → `system` sentinel; records `actor_source` |
| `GovernedAuditWriter` | New | Actor-attributed audit/search rows in state-change transaction |
| CLI aliases | New | `kb:chunk:migrate:plan`, `kb:chunk:migrate:apply`, `kb:chunk:migrate:verify` |
| Operational routes | New | `/api/v1/kb/chunk/stats`, `/api/v1/kb/chunk/health`, `/api/v1/kb/quarantine`, `/api/v1/kb/audit` |

### 1.3 Target Environments

| Environment | URL | Deploy Order | Approval Required |
|-------------|-----|--------------|-------------------|
| DEV | http://localhost:48721 | 1st | No |
| SIT | http://sit-sa4e:48721 | 2nd | No |
| UAT | http://uat-sa4e:48721 | 3rd | QA Sign-off |
| PROD | https://api.sa4e.local:48721 | 4th | PM + Business Sign-off (Wave 6) |

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Notes |
|-------------|--------|-------|
| Backend container running Hono + TypeScript Node.js 22 | Ready | Port 48721 (DEV/SIT/UAT) or 443 (PROD with TLS) |
| PostgreSQL 16.13 + pgvector 0.8.2 | Ready | UAT only; PROD is read-only |
| SQLite (business-result parity) | Ready | No vector storage; BLOB mode |
| pgHNSW index parameters: `m=16, ef_construction=64` | Ready | Shipped by Wave 0'; validated in UAT |
| Network allowlist for `sa4e_db_uat` | Ready | Default target for CLI migration commands |
| Docker available (no `-v` on prod stack) | Ready | `docker compose down` (no `-v`) preserves volumes |

### 2.2 Software Dependencies

| Dependency | Version | Status |
|------------|---------|--------|
| Node.js | 22.23.4 | Installed |
| TypeScript | 5.5.0 | Installed |
| Hono | 4.13.14 | Installed |
| pgvector | 0.8.2 | Installed (UAT) |
| ONNX Transformers | 4.3.1 | Installed |
| Vitest | 4.1.9 | Installed |
| pino | 9.14.0 | Installed |

### 2.3 Access Requirements

| Access | Type | Who Needs It |
|--------|------|--------------|
| SSH to backend container | Key-based | DevOps team |
| Database admin (UAT) | Credentials | DBA + DevOps |
| CLI migration commands | Environment variables | Local operator / CI |
| MCP `mem_ingest_file` | Principal + project | QA + Security + DevOps |

### 2.4 Backup Requirements

- [ ] **Database backup completed** before any migration (UAT: `npm run db:uat:backup`; PROD: `npm run db:backup`)
- [ ] **Backup file name and size** recorded in ledger `backup_ref` column
- [ ] **Application artifact** (previous version JAR/Docker image) saved to artifact repository
- [ ] **Configuration backup** exported from running container

---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | Code merged to release branch | Developer | ☐ |
| 2 | All unit tests passed | Developer | ☐ |
| 3 | All integration tests passed | QA | ☐ |
| 4 | SIT/UAT sign-off obtained | QA + BA | ☐ |
| 5 | **Database backup completed** (UAT: `npm run db:uat:backup`, success verified) | DBA | ☐ |
| 6 | Configuration files updated (env variables) | DevOps | ☐ |
| 7 | Feature flags configured (if applicable) | Developer | ☐ |
| 8 | Monitoring/alerting configured | DevOps | ☐ |
| 9 | Rollback plan reviewed | Team | ☐ |
| 10 | Deployment window confirmed | PM | ☐ |
| 11 | `KB_CHUNK_TARGET_DB` set to `sa4e_db_uat` (Wave 1 default) | DevOps | ☐ |
| 12 | `KB_CHUNK_MODE` set to `plan` (initial), `apply` (after plan success) | DevOps | ☐ |
| 13 | Backup verified: `KB_CHUNK_BACKUP_VERIFIED=1` | DevOps | ☐ |

---

## 4. Database Migration (Controlled, Forward-Only)

### 4.1 Migration Scripts (Order)

| Order | Script | Description | Estimated Time |
|-------|--------|-------------|----------------|
| 1 | `010-add-knowledge-chunk.ts` | Orchestrator DDL + ledger create | 2–3 min |
| 2 | `010-add-knowledge-chunk-ddl.ts` | Engine statements (4 tables + 12 indexes) | 1–2 min |
| 3 | `kb_schema_ledger` row | Version 10, `applied_by`, `backup_ref`, checksum | < 1 min |
| 4 | `009` reconciliation | Read-only drift check (no write) | < 1 min |
| 5 | Migration 010 schema + ledger row | One transaction | 1–2 min |
| 6 | Read-only boot reconciliation | Compare live schema vs ledger | < 1 min |

### 4.2 Execution Steps

```bash
# Step 1: Backup database (MANDATORY before apply)
npm run db:uat:backup
# Verify: success → record filename + size → set KB_CHUNK_BACKUP_REF

# Step 2: Plan phase (read-only, zero writes)
npm run kb:chunk:migrate:plan
# Verify: exit 0, verdict=ABSENT, measured_database=sa4e_db_uat,
#          boot_path_is_read_only=true, rollback_supported=false, checksum matches

# Step 3: Apply phase (controlled, guarded)
npm run kb:chunk:migrate:apply
# Verify: exit 0 with all guards:
#   - KB_CHUNK_ALLOW_WRITE=1
#   - KB_CHUNK_BACKUP_VERIFIED=1
#   - KB_CHUNK_TARGET_DB=sa4e_db_uat
#   - KB_CHUNK_MODE=apply
#   exit 0 = success/reconciled; exit 1 = gate failure; exit 2 = guard refusal (zero writes)

# Step 4: Verify phase (read-only verdict)
npm run kb:chunk:migrate:verify
# Verify: exit 0, verdict=PASS, reconciled=true

# Step 5: Read ledger to confirm
SELECT version, name, applied_at, applied_by, backup_ref, statement_count, checksum 
FROM kb_schema_ledger 
WHERE version = 10;
# Verify: version=10, applied_by + backup_ref NOT NULL, checksum = 1513911e9a39a8d0f176e913d5719968d8a06e34abb36229abc443bb937a5b26
```

### 4.3 Verification Queries After Migration

```sql
-- Verify new tables present
SELECT COUNT(*) FROM knowledge_chunk;
SELECT COUNT(*) FROM knowledge_chunk_vector;
SELECT COUNT(*) FROM knowledge_quarantine;
SELECT COUNT(*) FROM kb_schema_ledger WHERE version = 10;

-- Verify invariant A: knowledge_vectors unchanged
SELECT COUNT(*) FROM knowledge_vectors;  -- should still be 2.835 rows (UAT) or 0 rows (prod pre-approval)

-- Verify chunk count matches vector count
SELECT COUNT(*) as chunk_count FROM knowledge_chunk;
SELECT COUNT(*) as vector_count FROM knowledge_chunk_vector WHERE needs_reindex = FALSE;
```

### 4.4 Schema Invariant A (Must Hold)

- **UAT:** `knowledge_vectors` remains **2.835** rows (one per entry of the signed 467 artefact)
- **`knowledge_entries`** count does not change
- **`knowledge_chunk`** starts empty; rows inserted only via governed ingest pipeline
- **`knowledge_chunk_vector`** starts empty; vectors written only via `ChunkVectorWriter` in governed transaction

### 4.5 Rollback / Recovery

**Migration is forward-only** (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`). Do NOT use `docker compose down -v`, `docker volume rm`, `DROP`, or any command that destroys PG data.

#### B-29 (Boot Mismatch — Critical)

If boot detects `schema != ledger`:
- `openMemoryDatabase` **throws** → **entire memory module cannot boot** → `/health` returns **503 for the whole backend** (not just chunk feature)
- **Recovery procedure:**
  1. Stop traffic to the instance
  2. Check ledger vs schema (both read-only)
  3. If ledger missing/inconsistent → run `verify` / `apply` with controlled guards (after backup)
  4. If schema missing tables → run `apply` (idempotent) → restart **correct instance**
  5. Verify `/health` returns **200** ✅
  6. **Record warning**: blast radius = entire backend outage (all chunk features disabled)

#### B-28 (Residual C2 — Version 9)

- Version 9 (`009`) already has schema in prod + UAT but **does NOT have ledger row**
- **DO NOT** write ledger row 009 at Wave 1 (prod write is blocked)
- Close at **Wave 6** using prod-write command **approved by User** OR mark "grandfathered legacy" in RLN

#### F-7 (Backfill `memory_audit`)

- **70.991 row** UAT backfill `project_id` via UPDATE in **one transaction**
- **Timeout guard:** set 300 seconds maximum; if timeout, abort and report
- **Post-apply check:** `SELECT COUNT(*) FROM memory_audit WHERE project_id = 'legacy'` must be 0 after successful backfill

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment-flow.png)

### 5.2 Deployment Steps

| Step | Action | Command | Verification |
|------|--------|---------|-------------|
| 1 | Stop existing service (if running) | `docker stop sa4e-backend` (DEV/SIT) or graceful shutdown (PROD) | `docker ps` shows no sa4e-backend |
| 2 | Deploy new artifact (Docker image) | `docker pull registry.sa4e.local/sa4e-backend:1.56.0` | Image pulled verified |
| 3 | Update configuration | Ensure env variables below are set in container | `docker exec sa4e-backend env | grep KB_CHUNK_` |
| 4 | Start services | `docker start sa4e-backend` or `docker compose up -d` | Container running |
| 5 | Health check verification | `GET /health` → **200 OK** (see Section 7) | Response time < 2s |

### 5.3 Docker Deployment (if applicable)

```bash
# Pull new image
docker pull registry.sa4e.local/sa4e-backend:1.56.0

# Stop existing container (if running)
docker stop sa4e-backend

# Start new container
docker run -d --name sa4e-backend \
  -p 48721:48721 \
  -e KB_CHUNK_TARGET_DB=sa4e_db_uat \
  -e KB_CHUNK_ALLOW_WRITE=1 \
  -e KB_CHUNK_BACKUP_VERIFIED=1 \
  -e KB_CHUNK_MODE=apply \
  -e KB_CHUNK_APPLIED_BY=chunk-cli \
  -e KB_CHUNK_BACKUP_REF=verified-backup-2026-12-19 \
  registry.sa4e.local/sa4e-backend:1.56.0

# Verify
docker logs sa4e-backend --tail 50 | grep -i "started\|initialized\|healthy"
```

---

## 6. Configuration Changes

### 6.1 New Environment Variables

| Variable | Description | DEV | SIT | UAT | PROD |
|----------|-------------|-----|-----|-----|------|
| `KB_CHUNK_TARGET_DB` | DB target | `sa4e_db_uat` | `sa4e_db_uat` | `sa4e_db_uat` | **UNSET** (prod zero-write) |
| `KB_CHUNK_ALLOW_WRITE` | cờ cho phép ghi | `1` (only during apply) | `1` (only during apply) | `1` (only during apply) | **UNSET** |
| `KB_CHUNK_BACKUP_VERIFIED` | backup đã verify | `1` (only when applying) | `1` (only when applying) | `1` (only when applying) | **UNSET** |
| `KB_CHUNK_ALLOW_PROD` | cho phép prod | **UNSET** (Wave 1) | **UNSET** (Wave 1) | **UNSET** (Wave 1) | exact value `1`; required only when measured target is `sa4e_db` |
| `KB_CHUNK_MODE` | phải khớp cờ | `plan` / `apply` / `verify` (conflict ⇒ refusal) | `plan` / `apply` / `verify` | `plan` / `apply` / `verify` | **UNSET** |
| `KB_CHUNK_APPLIED_BY` | actor ghi ledger | default `chunk-cli` — **prod nên đặt tên người/có runbook** | `chunk-cli` or operator name | operator name | operator name + runbook ref |
| `KB_CHUNK_BACKUP_REF` | tham chiếu backup | default `verified-backup` — **prod phải trỏ tên file backup thật** | `verified-backup-2026-12-19` | filename + date | filename + date + runbook |

**Exit codes:**
- **0** = thành công
- **1** = reconciliation fail
- **2** = guard refusal (zero writes)

**Refusal codes:** `KB_CHUNK_MODE_CONFLICT`, `KB_CHUNK_WRONG_DATABASE`, `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED`, `KB_CHUNK_PREREQUISITE_MISSING`, `KB_CHUNK_SCHEMA_*`, `KB_CHUNK_NO_DATABASE`, `KB_CHUNK_APPLY_FAILED`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`.

### 6.2 Application Properties Changes

| Property | Old Value | New Value | File |
|----------|-----------|-----------|------|
| `chunking.overlap` | `0` (default) | `0` (explicit) | `hono.config.ts` |
| `chunking.maxChars` | `4000` (default) | `4000` (explicit) | `hono.config.ts` |
| `chunking.maxTokens` | `512` (default) | `512` (explicit) | `hono.config.ts` |
| `vector.embedding.model` | `onnx:384` | `onnx:384` (unchanged) | `hono.config.ts` |
| `security.masking.enabled` | `true` | `true` (B-19 gate) | `security.config.ts` |

### 6.3 Feature Flags

| Flag | DEV | SIT | UAT | PROD |
|------|-----|-----|-----|------|
| `kb.chunking.enabled` | `true` | `true` | `true` (after apply) | `false` (until Wave 6 User approval) |
| `kb.quarantine.enabled` | `true` | `true` | `true` (after apply) | `false` (until Wave 6 User approval) |
| `kb.audit.enabled` | `true` | `true` | `true` (after apply) | `false` (until Wave 6 User approval) |

---

## 7. Post-Deployment Verification

### 7.1 Health Checks

| Check | Endpoint/Command | Expected Result | Timeout |
|-------|-----------------|-----------------|---------|
| Application health | `GET /health` | 200 OK, status: UP, chunk: healthy | 30s |
| Database connectivity | `SELECT 1` | 1 | 10s |
| Chunk schema health | `GET /api/v1/kb/chunk/health` | 200, `status=healthy`, `verdict=PASS`, `reconciled=true` | 30s |
| Vector stats | `GET /api/v1/kb/chunk/stats` | project-scoded counters, `chunks_without_vector=0` when reconciled | 30s |

**Note:** Mismatch returns HTTP 503, `status=unhealthy`, `verdict=FAIL` and `reason_code=KB_CHUNK_SCHEMA_MISMATCH` inside `data.schema`. The envelope's `error` remains null because the health verdict is the payload.

### 7.2 Smoke Test Scenarios (Key Happy Paths)

| # | Scenario | Steps | Expected Result |
|---|----------|-------|-----------------|
| 1 | Governed ingest file (mask → chunk → embed → persist) | `mem_ingest_file` with valid project file → verify entry created + chunks + vectors + audit row | `ok: true`, `chunks_created >= 1`, `vectors_written = chunks_created`, audit row with `project_id`, `actor`, `actor_source` |
| 2 | Chunk stats endpoint | `GET /api/v1/kb/chunk/stats?project_id=SA4E-460` | counters populated, no errors |
| 3 | Chunk health endpoint | `GET /api/v1/kb/chunk/health?project_id=SA4E-460` | `status=healthy`, `verdict=PASS`, `reconciled=true` |
| 4 | Quarantine list | `GET /api/v1/kb/quarantine?project_id=SA4E-460` | empty list or held entries with masked content |
| 5 | Audit read | `GET /api/v1/kb/audit?project_id=SA4E-460` | rows with actor attribution, no raw content |

### 7.3 Log Verification

| Log Entry | Level | Expected | Location |
|-----------|-------|----------|----------|
| Backend startup | INFO | Within 60s of container start | `pino.log` or console |
| Governed ingest start | INFO | After startup | `pino.log` |
| Chunk migration plan exit 0 | INFO | After `npm run kb:chunk:migrate:plan` | CLI output |
| Chunk migration apply exit 0 | INFO | After `npm run kb:chunk:migrate:apply` | CLI output |
| Chunk migration verify exit 0 | INFO | After `npm run kb:chunk:migrate:verify` | CLI output |
| KB_CHUNK_MODE_CONFLICT refusal | WARN | When mode flags conflict | CLI output / application log |

### 7.4 Monitoring Dashboard

- [ ] Application metrics visible in dashboard (Prometheus + Grafana)
- [ ] Error rate within normal range (≤ 1% error budget)
- [ ] Response time within SLA (< 200ms for health endpoint)
- [ ] No unexpected alerts triggered (check alertmanager)
- [ ] `KB_CHUNK_*` guard refusals logged and visible
- [ ] Schema mismatch (503) alerts if occurs in PROD

---

## 8. Rollback Plan

### 8.1 Rollback Flow

![Rollback Flow](diagrams/rollback-flow.png)

### 8.2 Rollback Decision Criteria

| Condition | Action |
|-----------|--------|
| Health check fail after deploy | **Immediate rollback** |
| Error rate increase > 5% | **Immediate rollback** |
| Smoke test fail | **Immediate rollback** |
| Performance degradation > 50% | **Immediate rollback** |
| Minor issue, workaround available | Report, wait for decision from SM/PO |
| Schema/ledger mismatch (B-29) | Follow B-29 recovery procedure (stop traffic → check ledger vs schema → apply → restart) |

### 8.3 Rollback Steps

| Step | Action | Command | Verification |
|------|--------|---------|-------------|
| 1 | Stop new version | `docker stop sa4e-backend` | Container stopped |
| 2 | Rollback database | `npm run db:rollback` (if available) OR manual DBA revert | Ledger version rolled back |
| 3 | Deploy previous version | `docker pull registry.sa4e.local/sa4e-backend:1.55.21` + `docker run` | Previous container running |
| 4 | Restore configuration | Revert env variables to previous state | `docker exec sa4e-backend env` matches old config |
| 5 | Verify rollback | `GET /health` → **200 OK** ✅ | Full backend healthy |

### 8.4 Rollback Time Estimate

| Action | Estimated Time |
|--------|----------------|
| Database rollback | 10–15 min (if needed) |
| Application rollback | 5–10 min |
| Verification | 5 min |
| **Total** | **~20–30 min** |

### 8.5 Blast Radius Warning

- B-29 boot mismatch ⇒ `/health` 503 for **entire backend**, not just chunk feature
- Recovery requires read-only reconciliation, idempotent `apply`, and correct instance restart
- **Do not** use `docker compose down -v` or `docker volume rm` — these destroy PG data and violate forward-only migration contract

---

## 9. Environment-Specific Notes

### 9.1 DEV

- Default target: `sa4e_db_uat` via `KB_CHUNK_TARGET_DB`
- `KB_CHUNK_ALLOW_PROD` **must remain UNSET** — DEV has no prod write authority
- Migration CLI: `npm run kb:chunk:migrate:plan` then `apply` then `verify` in loop
- Feature flags: all enabled after successful apply
- Health: `/health` must return 200 with `chunk: healthy`

### 9.2 SIT

- Same as DEV but against SIT database instance
- QA sign-off required before promoting to UAT
- Verify all smoke test scenarios pass

### 9.3 UAT

- **This is the final test environment before PROD approval**
- `KB_CHUNK_TARGET_DB=sa4e_db_uat` (default, no override to prod)
- Run full migration sequence: plan → apply → verify
- Verify ledger: `version=10`, `applied_by` + `backup_ref` NOT NULL, checksum matches
- Verify invariant A: `knowledge_vectors` = 2.835 rows (unchanged)
- **UAT approval gate:** QA Lead signs off → promotes to PROD with User approval
- Feature flags: enabled after apply
- **Critical:** Do NOT set `KB_CHUNK_ALLOW_PROD=1` at UAT — this is only for explicitly approved prod runs

### 9.4 PROD

- **PROD is ZERO-WRITE** about data vector/KB until full Wave 0'→6 completion + User final deploy approval
- `KB_CHUNK_TARGET_DB` **must NOT be set** to `sa4e_db` — leave UNSET or set to `sa4e_db_uat` for observation only
- `KB_CHUNK_ALLOW_PROD` **must be UNSET** — setting this enables prod write and violates the zero-write policy
- Migration 010 **must NOT be applied** to prod without explicit User approval (C1 blocker)
- `KB_CHUNK_MODE` should not be `apply` or `plan` in prod default config
- Feature flags: all **disabled** (`false`) until Wave 6 User approval
- **Go-Live blockers (must be resolved before prod write):**
  1. **Runtime owner** + recorded replacement command (`<RECORDED_*>`, DPG epic item 4)
  2. **CI digest image** for target `production` (DPG epic item 3)
  3. **Final approval for production writes** (DPG epic item 9 / Go-Live item 19)
- **Under NO circumstances** use `docker compose down -v`, `down --volumes`, `volume rm`, `volume prune`, `system prune`, or `docker rm -f sa4e-postgres` on prod stack

---

## 10. Appendix

### 10.1 Command Reference

| Alias | Fixed mode | Required environment | Writes |
|-------|------------|---------------------|--------|
| `npm run kb:chunk:migrate:plan` | PLAN | none | none |
| `npm run kb:chunk:migrate:apply` | APPLY | `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_BACKUP_VERIFIED=1`; `KB_CHUNK_ALLOW_PROD=1` only for explicitly approved prod run | migration + ledger only |
| `npm run kb:chunk:migrate:verify` | VERIFY | none | none |

Prerequisites for apply:
- `KB_CHUNK_TARGET_db` (default: `sa4e_db_uat`)
- `KB_CHUNK_ALLOW_WRITE` = exact value `1`
- `KB_CHUNK_BACKUP_VERIFIED` = exact value `1`
- Backup must have been taken and verified (filename stored in `backup_ref`)

Guard refusal exit 2 when conditions not met (zero writes).

### 10.2 Environment Variable Reference

| Var | Value Wave 1 | Notes |
|-----|-------------|-------|
| `KB_CHUNK_TARGET_DB` | `sa4e_db_uat` | Default-writable target; **prod: UNSET** |
| `KB_CHUNK_ALLOW_WRITE` | `1` | **Only during apply**; **prod: UNSET** |
| `KB_CHUNK_BACKUP_VERIFIED` | `1` | **Only when applying**; **prod: UNSET** |
| `KB_CHUNK_ALLOW_PROD` | **UNSET** (Wave 1) | exact `1` only for approved prod run (Wave 6) |
| `KB_CHUNK_MODE` | `plan` → `apply` → `verify` | conflict ⇒ refusal |
| `KB_CHUNK_APPLIED_BY` | `chunk-cli` (prod: operator name + runbook) | ledger `applied_by` |
| `KB_CHUNK_BACKUP_REF` | `verified-backup` (prod: real filename) | ledger `backup_ref` |

### 10.3 Refusal Codes

| Code | Condition |
|------|-----------|
| `KB_CHUNK_MODE_CONFLICT` | `KB_CHUNK_MODE` values conflict (e.g., both `plan` and `apply`) |
| `KB_CHUNK_WRONG_DATABASE` | `KB_CHUNK_TARGET_DB` not `sa4e_db_uat` (for apply) |
| `KB_CHUNK_PROD_NOT_ALLOWED` | `KB_CHUNK_ALLOW_PROD` not set to `1` when target is `sa4e_db` |
| `KB_CHUNK_WRITE_NOT_ALLOWED` | `KB_CHUNK_ALLOW_WRITE` not set to `1` |
| `KB_CHUNK_BACKUP_NOT_VERIFIED` | `KB_CHUNK_BACKUP_VERIFIED` not set to `1` |
| `KB_CHUNK_PREREQUISITE_MISSING` | pgvector not installed, HNSW params missing, DB not reachable |
| `KB_CHUNK_SCHEMA_*` | live schema differs from ledger (mismatch) |
| `KB_CHUNK_NO_DATABASE` | target database not found / connection failed |
| `KB_CHUNK_APPLY_FAILED` | migration statements failed (DDL/INSERT error) |
| `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | boot path attempted auto-apply without guard |
| `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | any rollback attempt on forward-only migration |

### 10.4 TDD §Runbook Reference

- Migration 010 DDL: `documents/SA4E-460/TDD.md §4.3` (PostgreSQL DDL lines 279–306)
- Migration 010 orchestrator: `documents/SA4E-460/TDD.md §4.5` (C2 execution sequence lines 362–373)
- Read-only reconciler: `documents/SA4E-460/TDD.md §4.6` (boot path lines 370–373)
- Ledger schema: `documents/SA4E-460/TDD.md §4.6` (ledger fields: version, name, applied_at, applied_by, backup_ref, statement_count, checksum)
- Chunking service: `documents/SA4E-460/TDD.md §5.2` (`KbChunkingService` construct with overlap 0, maxTokens 512, maxChars 4000)
- Governed flow: `documents/SA4E-460/TDD.md §2.3` (steps 1–10, governed chunk ingest pipeline)
- B-19 call sites: `documents/SA4E-460/TDD.md §2.4` (4 call sites: dispatchers/crud-ingest, dispatchers/crud-ingest-file, task-queue/code-summary, vector/writer)
- B-22 actor flow: `documents/SA4E-460/TDD.md §2.5` (explicit → session → system sentinel)
- H6 non-exposure: `documents/SA4E-460/TDD.md §3.7` (proof surfaces, no vector read path)
- Schema invariant A: `documents/SA4E-460/TDD.md §4.2` (`knowledge_vectors` unchanged, `knowledge_chunk` 1..N per entry)

### 10.5 Glossary

| Term | Definition |
|------|------------|
| `knowledge_chunk` | New table storing per-chunk metadata (entry_id, chunk_index, body, trust tier, quarantine state, etc.) |
| `knowledge_chunk_vector` | New table storing per-chunk ONNX embedding vector (384 dimensions, HNSW index) |
| `knowledge_quarantine` | Table holding unverified/suspicious content pending review |
| `kb_schema_ledger` | Table tracking controlled schema versions; `version PK`, `backup_ref`, `checksum`, `applied_by` |
| `memory_audit` | Table logging every governed operation with actor attribution (B-22) |
| `GovernedChunkIngest` | Pipeline: resolve → mask → split → embed → guard → persist → audit |
| `B-19` | Mask PII/credential BEFORE embedding (detect → mask → embed → persist) |
| `B-22` | Actor attribution on every governed event (explicit → session → system sentinel) |
| `C2` | Controlled migration 009/010 read-only boot reconciliation; fail fast on schema/ledger mismatch |
| `H6` | Non-exposure: no route may score or read chunk-level vectors |
| `pgvector` | PostgreSQL vector extension; version 0.8.2 with HNSW support |
| `onnx:384` | Open Neural Network Embedding model; 384 dimensions, Hugging Face `all-MiniLM-L6-v2` equivalent |
| `CONSERVATIVE_CHARS_PER_TOKEN` | Token estimator constant: 3.0 chars per token (conservative, ensures ≤ 512 token limit) |
| `ac3b0db8` | Signed 467 artefact benchmark; corpus 14,835; `ratio_net` 9.98; `ratio_server` 19.14; `recall@10` 0.988 |
| `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` | Migration 010 is forward-only; no `down -v` / `DROP` / rollback branch |

---

## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: Không có cờ riêng. Cần kho chunk (controlled migration 010/020) trên database.
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): P-6 re-ingest nếu muốn heading_path cho entry cũ; migration 010/020 trên production trong cửa sổ bảo trì.
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

