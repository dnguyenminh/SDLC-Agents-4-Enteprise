# Deployment Guide (DPG)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | DevOps Agent |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |
| Related BRD | BRD-v1.0-SA4E-449.md |
| Related FSD | FSD-v1.0-SA4E-449.md |
| Related TDD | TDD-v1.0-SA4E-449.md |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | DevOps Agent | Initial DPG creation from BRD/FSD/TDD |

---

## Sign-Off

| Role | Name | Signature and Date |
|------|------|--------------------|
| DevOps Lead | | ☐ I confirm this DPG is complete and deployable |
| SA Agent | | ☐ I confirm deployment design matches TDD |
| QA Agent | | ☐ I confirm smoke tests cover deployment validation |

---

## Table of Contents

1. [Overview](#1-overview)
2. [Prerequisites](#2-prerequisites)
3. [Pre-Deployment Checklist](#3-pre-deployment-checklist)
4. [Database Migration](#4-database-migration)
5. [Deployment Architecture](#5-deployment-architecture)
6. [Step-by-Step Deployment Procedures](#6-step-by-step-deployment-procedures)
7. [Configuration Management](#7-configuration-management)
8. [Rollback Procedures](#8-rollback-procedures)
9. [Smoke Tests & Validation](#9-smoke-tests--validation)
10. [Post-Deployment Monitoring](#10-post-deployment-monitoring)
11. [Runbook References](#11-runbook-references)
12. [Environment-Specific Notes](#12-environment-specific-notes)

---

## 1. Overview

### 1.1 Feature Summary

This deployment addresses three interconnected issues in the Workspace Indexing pipeline:

1. **Issue A — Sync Race Condition**: The code symbol synchronization (`mem_sync_code`) was running before the full indexing operation completed, resulting in "No code symbols found to sync" false success messages.

2. **Issue B — Missing Per-File Persistent Status**: No durable per-file state tracking existed across extension reloads; temporary files accumulated in the upload directory without cleanup after successful indexing.

3. **Issue C — 36 Files "fetch failed | Status: 0"**: A specific set of 36 files consistently failed to upload after all retries (5 rounds), with HTTP Status 0 indicating socket-level failures (no HTTP response received).

### 1.2 Deployment Scope

| Component | Change Type | Details |
|-----------|-------------|---------|
| **Database** | Migration | New `index_file_status` table (Migration 011) |
| **Backend (Hono)** | Feature | `FileStatusRepository`, per-file status integration in indexing pipeline, enhanced `mem_sync_code` response |
| **Backend (Hono)** | Enhancement | Temp file cleanup transactional with `INDEXED` status |
| **Backend (Hono)** | Bug Fix | Root cause fix for 36-file Status 0 failures |
| **Extension (VS Code)** | Feature | Polling for index completion before sync (`pollIndexProgress`) |
| **Extension (VS Code)** | Enhancement | Structured sync result handling, per-file status UI in Output panel |
| **Extension (VS Code)** | Bug Fix | File-level retry logic, ignore rules for vendor/test dirs |
| **Configuration** | New | Polling interval, timeout, max retries as configurable constants |

### 1.3 Target Environments

| Environment | Purpose | Deployment Order |
|-------------|---------|------------------|
| DEV | Developer integration testing | 1st |
| SIT | System Integration Testing | 2nd |
| UAT | User Acceptance Testing | 3rd |
| PROD | Production | 4th (after UAT sign-off) |

---

## 2. Prerequisites

### 2.1 Infrastructure Requirements

| Resource | DEV | SIT | UAT | PROD |
|----------|-----|-----|-----|------|
| Backend Server | 1x Node.js 22.23.4 | 2x (HA) | 2x (HA) | 3x (HA, multi-AZ) |
| Database | SQLite (local) | PostgreSQL 16+ | PostgreSQL 16+ | PostgreSQL 16+ (Primary + Replica) |
| Temp Storage | `/tmp/CodeIntel/` | `/data/index-temp/` | `/data/index-temp/` | `/mnt/index-temp/` (SSD, 50GB+) |
| Network | Localhost | VPC Internal | VPC Internal | VPC Internal + Load Balancer |

### 2.2 Software Dependencies

| Dependency | Version | Notes |
|------------|---------|-------|
| Node.js | 22.23.4 | LTS |
| TypeScript | 5.5.0 | Build-time |
| Hono | 4.13.14 | Backend framework |
| SQLite | 6.0.1 | Dev only |
| PostgreSQL | 16+ | SIT/UAT/PROD |
| pg (node-postgres) | 8.23.0 | PostgreSQL driver |
| Vitest | 4.1.9 | Testing |
| Playwright | 1.60.0 | E2E UI testing |

### 2.3 Access Requirements

| Access | Required For | Details |
|--------|--------------|---------|
| SSH/VPN to backend servers | Deployment execution | Bastion host or direct VPN |
| Database admin credentials | Migration execution | `DATABASE_URL` with CREATE TABLE privileges |
| VS Code Marketplace / Extension Host | Extension deployment | Developer mode or packaged VSIX |
| Git repository access | Code deployment | Read access to release branch |
| Monitoring dashboard access | Post-deployment verification | Grafana/Prometheus or equivalent |

### 2.4 Database Backup Requirements

**MANDATORY**: Full database backup must be completed before migration execution.

```bash
# PostgreSQL (SIT/UAT/PROD)
pg_dump -h <host> -U <user> -d <database> -f backup_pre_sa4e449_$(date +%Y%m%d_%H%M%S).sql

# SQLite (DEV)
cp ./data/codeintel.db ./backups/codeintel_pre_sa4e449_$(date +%Y%m%d_%H%M%S).db
```

**Retention**: Keep backups for minimum 7 days post-deployment.

---

## 3. Pre-Deployment Checklist

| # | Checklist Item | Status | Verified By | Notes |
|---|----------------|--------|-------------|-------|
| 1 | Code merged to `release/sa4e-449` branch | ☐ | | All PRs approved and merged |
| 2 | All unit tests passed (backend + extension) | ☐ | | `npm test` in both workspaces |
| 3 | All integration tests passed | ☐ | | `npm run test:integration` |
| 4 | All E2E tests passed | ☐ | | Playwright tests green |
| 5 | Security scan passed (no Critical/High findings) | ☐ | | `npm run security:scan` |
| 6 | Database backup completed | ☐ | | Backup file verified |
| 7 | Migration script `011-index-file-status.ts` reviewed | ☐ | | SA Agent sign-off |
| 8 | Feature flag `ENABLE_FILE_STATUS_TRACKING` configured | ☐ | | Default: `true` for all envs |
| 9 | Feature flag `ENABLE_INDEX_POLLING` configured | ☐ | | Default: `true` for all envs |
| 10 | Ignore rules updated for vendor/test directories | ☐ | | `api-index-scope.ts`, `api-index-paths.ts` |
| 11 | Monitoring alerts configured for new metrics | ☐ | | `index_file_status_count`, `temp_file_cleanup_duration` |
| 12 | Rollback plan reviewed and approved | ☐ | | Section 8 of this document |
| 13 | Stakeholder notification sent | ☐ | | Slack/email to team |
| 14 | Deployment window confirmed | ☐ | | Per environment schedule |

---

## 4. Database Migration

### 4.1 Migration Script

**File**: `backend/scripts/migrations/011-index-file-status.ts`

This migration creates the `index_file_status` table with indexes and constraints. It is idempotent and safe to re-run.

### 4.2 Execution Order

1. **Stop backend services** (graceful shutdown)
2. **Run migration** against target database
3. **Verify migration** applied successfully
4. **Start backend services** with new code

### 4.3 Migration Commands

#### PostgreSQL (SIT/UAT/PROD)

```bash
# Set environment
export DATABASE_URL="postgresql://user:pass@host:5432/dbname?schema=public"
export NODE_ENV=production

# Run migration
cd backend
npx tsx scripts/migrations/011-index-file-status.ts

# Expected output:
# Connected to PostgreSQL
#   Running: 011-index-file-status...
#   Done: 011-index-file-status
# Migration complete.
```

#### SQLite (DEV)

```bash
# Set environment
export DATABASE_URL="file:./data/codeintel.db"
export NODE_ENV=development

# Run migration (SQLite-compatible DDL executed via ensure-schema bootstrap)
cd backend
npm run db:ensure-schema

# Or manually verify table exists:
sqlite3 ./data/codeintel.db ".schema index_file_status"
```

### 4.4 Expected Execution Time

| Environment | Estimated Time |
|-------------|----------------|
| DEV (SQLite, empty) | < 5 seconds |
| SIT (PostgreSQL, ~10k rows) | < 10 seconds |
| UAT (PostgreSQL, ~100k rows) | < 15 seconds |
| PROD (PostgreSQL, ~1M+ rows) | < 30 seconds |

### 4.5 Verification Queries

```sql
-- Verify table exists with correct structure
\d index_file_status

-- Verify indexes
\di idx_ifs_*

-- Verify constraints
SELECT conname, contype FROM pg_constraint WHERE conrelid = 'index_file_status'::regclass;

-- Verify migration recorded
SELECT * FROM _migrations WHERE name = '011-index-file-status';
```

**Expected Result**: Table with 5 indexes (PK, UK, 4 secondary), 2 CHECK constraints, migration recorded in `_migrations`.

### 4.6 Rollback Script

```sql
-- Emergency rollback only (data loss!)
DROP TABLE IF EXISTS index_file_status;
DELETE FROM _migrations WHERE name = '011-index-file-status';
```

⚠️ **Warning**: Rollback deletes all per-file status data. Only use if migration causes critical failure and no forward fix is possible within SLA.

---

## 5. Deployment Architecture

### 5.1 Architecture Overview

![Deployment Architecture](diagrams/deployment-architecture.png)
*[Edit in draw.io](diagrams/deployment-architecture.drawio)*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           DEPLOYMENT ARCHITECTURE                             │
│                                                                              │
│  ┌──────────────┐     HTTPS/HTTP      ┌──────────────────────────────────┐  │
│  │ DEVELOPER    │ ◀─────────────────▶ │ BACKEND SERVER (Hono)            │  │
│  │ MACHINE      │                     │                                  │  │
│  │              │  POST /api/index/*  │  ┌────────────────────────────┐   │  │
│  │  VS Code     │  GET /api/index/    │  │ API Routes                 │   │  │
│  │  Extension   │  POST /mcp          │  │ - /api/index/source        │   │  │
│  │              │                     │  │ - /api/index/full          │   │  │
│  │  IndexingSvc │                     │  │ - /api/index/progress      │   │  │
│  │  HttpClient  │                     │  │ - /api/index/file-status   │   │  │
│  └──────────────┘                     │  │ - /api/index/retry-failed  │   │  │
│                                       │  │ - /mcp (mem_sync_code)     │   │  │
│                                       │  └──────────────┬─────────────┘   │  │
│                                       │                 │                │  │
│                                       │  ┌──────────────▼─────────────┐   │  │
│                                       │  │ IndexingEngine             │   │  │
│                                       │  │ - runFullIndex()           │   │  │
│                                       │  │ - FileStatusRepository     │   │  │
│                                       │  │ - ChecksumService          │   │  │
│                                       │  │ - IndexOperationRepository │   │  │
│                                       │  └──────────────┬─────────────┘   │  │
│                                       │                 │                │  │
│                                       │  ┌──────────────▼─────────────┐   │  │
│                                       │  │ Knowledge Base (MCP)       │   │  │
│                                       │  │ - mem_sync_code dispatcher │   │  │
│                                       │  │ - QueryLayer               │   │  │
│                                       │  │ - MemoryEngine             │   │  │
│                                       │  └──────────────┬─────────────┘   │  │
│                                       │                 │                │  │
│                                       │  ┌──────────────▼─────────────┐   │  │
│                                       │  │ DATABASE                   │   │  │
│                                       │  │ - index_operations         │   │  │
│                                       │  │ - index_file_status (NEW)  │   │  │
│                                       │  │ - file_checksums           │   │  │
│                                       │  │ - code_files               │   │  │
│                                       │  │ - code_symbols             │   │  │
│                                       │  │ - knowledge_entries        │   │  │
│                                       │  └──────────────┬─────────────┘   │  │
│                                       │                 │                │  │
│                                       │  ┌──────────────▼─────────────┐   │  │
│                                       │  │ TEMP FILE SYSTEM           │   │  │
│                                       │  │ {indexTempDir}/            │   │  │
│                                       │  │   {userId}/                │   │  │
│                                       │  │     {projectId}/           │   │  │
│                                       │  │       source/              │   │  │
│                                       │  │         {relativePath}     │   │  │
│                                       │  └────────────────────────────┘   │  │
│                                       └──────────────────────────────────┘  │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Component Versions

| Component | Version | Deploy Artifact |
|-----------|---------|-----------------|
| Backend (Hono) | `v2.1.0-sa4e449` | `backend/dist/` (esbuild output) |
| Extension (VS Code) | `v2.1.0-sa4e449` | `extension/out/` (compiled TS) / `.vsix` |
| Database Schema | Migration 011 | Applied via migration script |
| MCP Server | `v1.32.1` | Bundled in backend |

### 5.3 Network Ports

| Service | Port | Protocol | Access |
|---------|------|----------|--------|
| Backend HTTP | 3000 | HTTP/HTTPS | Internal (Load Balancer → Backend) |
| MCP Tools | 3000 | HTTP (same port, `/mcp` path) | Internal |
| Database | 5432 | PostgreSQL | Backend only (Security Group) |
| Temp File Storage | N/A | Local FS | Backend only |

### 5.4 Deployment Architecture Diagram

![Deployment Architecture](diagrams/deployment-architecture.png)

---

## 6. Step-by-Step Deployment Procedures

### 6.1 Deployment Strategy Options

| Strategy | Description | Use Case | Downtime |
|----------|-------------|----------|----------|
| **Blue/Green** | Deploy to parallel environment, switch traffic | PROD, zero-downtime required | Zero |
| **Rolling** | Deploy to subset of instances incrementally | SIT/UAT, HA setup | Minimal |
| **Canary** | Deploy to small % of traffic, monitor, expand | PROD (risk mitigation) | Zero |

**Default for SA4E-449**: Rolling deployment for SIT/UAT; Blue/Green for PROD.

---

### 6.2 Blue/Green Deployment (PROD - Recommended)

#### Phase 1: Prepare Green Environment

```bash
# 1. Provision green environment (parallel to blue)
# - Same infrastructure: 3x backend, PostgreSQL primary+replica, temp storage
# - Deploy new backend version to green
# - Run migration on green database (separate schema or db)

# 2. Verify green environment health
curl -f https://green.code-intel.local/health
curl -f https://green.code-intel.local/api/index/progress  # Should return 401 (auth required)

# 3. Run smoke tests against green
npm run test:smoke -- --baseUrl=https://green.code-intel.local
```

#### Phase 2: Database Migration (Green)

```bash
# On green database (separate from blue)
export DATABASE_URL="postgresql://user:pass@green-db:5432/codeintel_green"
cd backend
npx tsx scripts/migrations/011-index-file-status.ts

# Verify
psql $DATABASE_URL -c "\d index_file_status"
psql $DATABASE_URL -c "SELECT * FROM _migrations WHERE name='011-index-file-status';"
```

#### Phase 3: Deploy Extension (Green)

```bash
# Package extension
cd extension
npm run package  # Produces .vsix

# Distribute to test users or install in green VS Code instances
code --install-extension code-intelligence-2.1.0-sa4e449.vsix
```

#### Phase 4: Validation (Green)

```bash
# Run full integration test suite against green
npm run test:integration -- --baseUrl=https://green.code-intel.local
npm run test:e2e -- --baseUrl=https://green.code-intel.local

# Key validations:
# - Index 1000+ files → verify per-file status in DB
# - Sync executes AFTER index complete (no race)
# - Temp files cleaned up
# - 36 previously failing files now index successfully
```

#### Phase 5: Traffic Switch

```bash
# Update load balancer / DNS to point to green
# - AWS ALB: Update target group
# - Kubernetes: Update service selector
# - DNS: Update CNAME (TTL 60s)

# Verify traffic routing
curl -f https://code-intel.prod.local/health  # Should hit green
```

#### Phase 6: Monitor & Confirm

```bash
# Monitor for 30 minutes
# - Error rates < 0.1%
# - Index completion times normal
# - Sync success rate > 99%
# - Temp directory growth = 0

# If issues: Rollback to blue (update LB/DNS back)
# If stable: Decommission blue after 24h observation
```

---

### 6.3 Rolling Deployment (SIT/UAT - Default)

#### For Each Instance (Sequential):

```bash
# 1. Drain traffic from instance (remove from LB)
#    kubectl cordon <node>  # Kubernetes
#    aws elb deregister-instances-from-load-balancer  # AWS Classic

# 2. Stop backend gracefully
#    SIGTERM → wait for in-flight requests (30s timeout)
#    systemctl stop code-intel-backend
#    OR: docker compose stop backend

# 3. Run database migration (once, on first instance)
if [ "$INSTANCE" == "instance-1" ]; then
    export DATABASE_URL="postgresql://user:pass@db:5432/codeintel_sit"
    cd backend
    npx tsx scripts/migrations/011-index-file-status.ts
fi

# 4. Deploy new backend code
#    cp -r backend/dist/* /opt/code-intel/backend/
#    OR: docker compose pull && docker compose up -d backend

# 5. Start backend
#    systemctl start code-intel-backend
#    OR: docker compose up -d backend

# 6. Health check
curl -f http://localhost:3000/health
curl -f http://localhost:3000/api/index/progress  # 401 expected

# 7. Run instance smoke tests
npm run test:smoke -- --baseUrl=http://localhost:3000

# 8. Return instance to LB
#    kubectl uncordon <node>
#    aws elb register-instances-with-load-balancer

# 9. Wait 2 minutes for stabilization
sleep 120

# 10. Proceed to next instance
```

#### Post-Rolling Validation:

```bash
# After all instances updated:
# Run full test suite against LB endpoint
npm run test:integration -- --baseUrl=https://sit.code-intel.local
npm run test:e2e -- --baseUrl=https://sit.code-intel.local
```

---

### 6.4 Canary Deployment (PROD - Alternative)

```bash
# 1. Deploy to 1 instance (canary)
# 2. Route 5% traffic to canary (LB weighted routing)
# 3. Monitor for 1 hour:
#    - Error rate
#    - Latency p99
#    - Index success rate
#    - Temp file cleanup working
# 4. If healthy: Increase to 25% → 50% → 100%
# 5. If issues: Route 0% to canary, investigate, fix, retry
```

---

## 7. Configuration Management

### 7.1 Environment Variables

| Variable | DEV | SIT | UAT | PROD | Description |
|----------|-----|-----|-----|------|-------------|
| `NODE_ENV` | `development` | `staging` | `staging` | `production` | Runtime environment |
| `DATABASE_URL` | `file:./data/codeintel.db` | `postgresql://...` | `postgresql://...` | `postgresql://...` | Database connection |
| `INDEX_TEMP_DIR` | `/tmp/CodeIntel` | `/data/index-temp` | `/data/index-temp` | `/mnt/index-temp` | Temp file storage root |
| `MAX_INDEX_RETRIES` | `5` | `5` | `5` | `5` | Max retry attempts per file |
| `INDEX_POLL_INTERVAL_MS` | `3000` | `3000` | `3000` | `3000` | Extension polling interval |
| `INDEX_POLL_TIMEOUT_MS` | `600000` | `600000` | `600000` | `600000` | Max polling wait (10 min) |
| `ENABLE_FILE_STATUS_TRACKING` | `true` | `true` | `true` | `true` | Feature flag: per-file status |
| `ENABLE_INDEX_POLLING` | `true` | `true` | `true` | `true` | Feature flag: wait for index |
| `ENABLE_TEMP_CLEANUP` | `true` | `true` | `true` | `true` | Feature flag: temp file cleanup |
| `LOG_LEVEL` | `debug` | `info` | `info` | `warn` | Pino log level |
| `JWT_SECRET` | `dev-secret` | `***` | `***` | `***` | JWT signing secret (SECRET) |
| `MAX_FILE_SIZE_BYTES` | `524288` | `524288` | `524288` | `524288` | Per-file upload limit (512KB) |
| `MAX_BATCH_SIZE` | `20` | `20` | `20` | `20` | Files per upload batch |

### 7.2 Secrets Management

| Secret | Storage | Rotation |
|--------|---------|----------|
| `JWT_SECRET` | HashiCorp Vault / AWS Secrets Manager | 90 days |
| `DATABASE_PASSWORD` | HashiCorp Vault / AWS Secrets Manager | 90 days |
| `MCP_API_KEY` | HashiCorp Vault | 90 days |

**Never commit secrets to Git.** Use `.env.local` for DEV, secret manager for SIT/UAT/PROD.

### 7.3 Feature Flags

| Flag | Default | Purpose | Rollback Action |
|------|---------|---------|-----------------|
| `ENABLE_FILE_STATUS_TRACKING` | `true` | Enable `index_file_status` table usage | Set `false` → fallback to legacy behavior (no per-file status) |
| `ENABLE_INDEX_POLLING` | `true` | Extension waits for index before sync | Set `false` → legacy fire-and-forget sync (race condition returns) |
| `ENABLE_TEMP_CLEANUP` | `true` | Delete temp files on INDEXED | Set `false` → temp files accumulate (manual cleanup needed) |

**Configuration File**: `backend/config/features.ts` (loaded at startup)

```typescript
// backend/config/features.ts
export const features = {
  fileStatusTracking: process.env.ENABLE_FILE_STATUS_TRACKING !== 'false',
  indexPolling: process.env.ENABLE_INDEX_POLLING !== 'false',
  tempCleanup: process.env.ENABLE_TEMP_CLEANUP !== 'false',
  maxRetries: parseInt(process.env.MAX_INDEX_RETRIES || '5', 10),
  pollIntervalMs: parseInt(process.env.INDEX_POLL_INTERVAL_MS || '3000', 10),
  pollTimeoutMs: parseInt(process.env.INDEX_POLL_TIMEOUT_MS || '600000', 10),
};
```

---

## 8. Rollback Procedures

### 8.1 Rollback Flow Diagram

![Rollback Flow](diagrams/rollback-flow.png)

### 8.2 Rollback Decision Criteria

| Trigger | Severity | Action |
|---------|----------|--------|
| Health check fails post-deploy | Critical | Immediate rollback |
| Error rate > 5% | Critical | Immediate rollback |
| Smoke test failures | Critical | Immediate rollback |
| Index polling timeout storms | High | Rollback if not fixed in 15 min |
| Temp directory growing unbounded | High | Rollback `ENABLE_TEMP_CLEANUP=false` first, then full rollback |
| 36 files still failing | Medium | Investigate, hotfix, or rollback |
| Performance degradation > 50% | High | Rollback |

### 8.3 Full Rollback (Blue/Green - PROD)

```bash
# 1. Switch traffic back to BLUE environment (instant)
#    Update LB/DNS to point to blue backend

# 2. Verify blue is healthy
curl -f https://code-intel.prod.local/health

# 3. Notify stakeholders
#    "SA4E-449 rolled back to v2.0.0. Issue: [description]. Investigating."

# 4. Preserve green for forensics (do not terminate)
#    - Database: Keep green schema for analysis
#    - Logs: Export green backend logs
#    - Temp files: Archive for root cause analysis

# 5. Create incident ticket
#    Link to SA4E-449, assign to DevOps + Backend team
```

### 8.4 Rolling Rollback (SIT/UAT)

```bash
# For each instance (reverse order of deployment):
# 1. Remove from LB
# 2. Stop new backend
# 3. Deploy previous version (v2.0.0)
# 4. Start previous backend
# 5. Health check
# 6. Return to LB

# Database: Migration rollback ONLY if schema incompatible
#    psql $DATABASE_URL -c "DROP TABLE index_file_status;"
#    psql $DATABASE_URL -c "DELETE FROM _migrations WHERE name='011-index-file-status';"
# ⚠️ DATA LOSS - only if absolutely necessary
```

### 8.5 Partial Rollback (Feature Flags)

**If only specific features cause issues:**

| Issue | Flag to Disable | Effect |
|-------|-----------------|--------|
| Per-file status DB errors | `ENABLE_FILE_STATUS_TRACKING=false` | Legacy behavior: no per-file tracking, no retry logic |
| Polling hangs/timeouts | `ENABLE_INDEX_POLLING=false` | Legacy: sync runs immediately after upload (race condition) |
| Temp cleanup failures | `ENABLE_TEMP_CLEANUP=false` | Temp files preserved, manual cleanup via cron |

**Procedure:**
```bash
# 1. Update feature flag in config (no code deploy needed if using config service)
# 2. Restart backend instances (rolling)
# 3. Verify issue resolved
# 4. Re-enable after fix deployed
```

### 8.6 Database Rollback (Emergency Only)

```sql
-- ONLY if migration causes unrecoverable corruption
-- DATA LOSS: All per-file status history deleted

BEGIN;
DROP TABLE IF EXISTS index_file_status;
DELETE FROM _migrations WHERE name = '011-index-file-status';
COMMIT;

-- Verify
SELECT * FROM _migrations WHERE name = '011-index-file-status';  -- Should return 0 rows
```

**Post-Rollback Verification:**
```bash
# 1. Backend starts without FileStatusRepository errors
# 2. Extension falls back gracefully (checks feature flag)
# 3. Indexing works (legacy path)
# 4. Sync works (legacy path)
# 5. No temp file cleanup (manual needed)
```

---

## 9. Smoke Tests & Validation

### 9.1 Health Check Endpoints

| Endpoint | Method | Expected Response | Timeout |
|----------|--------|-------------------|---------|
| `/health` | GET | `200 OK`, `{ "status": "ok", "version": "2.1.0-sa4e449" }` | 5s |
| `/api/index/progress` | GET | `401 Unauthorized` (auth required) | 5s |
| `/mcp` | POST (initialize) | `200 OK`, MCP protocol response | 10s |

### 9.2 Smoke Test Scenarios

#### ST-001: Basic Indexing Pipeline
```bash
# 1. Create test project with 50 TS files
# 2. Trigger indexing via extension
# 3. Verify:
#    - All batches upload successfully (200)
#    - Full index triggered, returns operationId
#    - Progress polling shows phases: scanning → indexing → resolving → complete
#    - Sync executes AFTER index complete
#    - Output: "✅ Code symbol sync: N symbols synchronized"
#    - DB: index_file_status shows all SYNCED
#    - Temp dir: empty
```

#### ST-002: Per-File Status Tracking
```bash
# 1. Query API: GET /api/index/file-status?projectId=test-proj
# 2. Verify response structure:
#    - files[] with fileId, relativePath, status, attempts, timestamps
#    - summary with counts per status
# 3. Verify statuses progress: PENDING → INDEXING → INDEXED → SYNCED
```

#### ST-003: 36 Previously Failing Files
```bash
# 1. Include the 36 problematic files in test workspace
# 2. Run full indexing
# 3. Verify:
#    - No "fetch failed | Status: 0" in Output panel
#    - All 36 files reach INDEXED (not FAILED)
#    - GET /api/index/file-status?status=FAILED returns 0 for these files
```

#### ST-004: Temp File Cleanup
```bash
# 1. Monitor temp dir during indexing: ls -la /data/index-temp/user/proj/source/
# 2. Verify files appear during upload, disappear as INDEXED
# 3. After completion: directory empty
# 4. Re-index unchanged project: 0 files uploaded, 0 temp files created
```

#### ST-005: Accurate Status Reporting (0 Symbols)
```bash
# 1. Index project with only .md/.txt files (no classes)
# 2. Trigger sync
# 3. Verify Output: "⚠️ Sync completed but 0 symbols found: No TypeScript/Java/Pega classes or interfaces found in indexed files"
# 4. Verify NO "✅ Code symbol sync: ... No code symbols found to sync"
```

#### ST-006: Retry Failed Files
```bash
# 1. Create files with syntax errors → FAILED status
# 2. Call POST /api/index/retry-failed
# 3. Verify: only FAILED files reset to PENDING, re-processed
# 4. After 5 failures: stays FAILED, no more retries
```

#### ST-007: Extension Reload Persistence
```bash
# 1. Index project, verify statuses in DB
# 2. Reload VS Code Extension (Developer: Reload Window)
# 3. Verify Output panel shows correct persisted statuses
# 4. Verify retry still works for FAILED files
```

### 9.3 Log Verification

**Expected Log Entries (Pino structured logs):**

```json
// File status transition
{"level":30,"time":1733738400000,"msg":"File status updated","projectId":"proj-123","relativePath":"src/main.ts","fromStatus":"PENDING","toStatus":"INDEXED","attempts":0,"correlationId":"idx-op-abc123"}

// Temp file cleanup
{"level":30,"time":1733738400000,"msg":"Temp file deleted","filePath":"/data/index-temp/user-123/proj-123/source/src/main.ts","correlationId":"idx-op-abc123"}

// Sync result
{"level":30,"time":1733738400000,"msg":"Sync completed","projectId":"proj-123","symbolCount":1247,"status":"completed","correlationId":"idx-op-abc123"}

// Polling
{"level":30,"time":1733738400000,"msg":"Index progress polled","projectId":"proj-123","status":"running","phase":"indexing","current":1250,"total":4540,"percentage":27}
```

**Unexpected/Error Log Entries (Alert on these):**
```json
// Uncaught exception in handler (Issue C root cause)
{"level":50,"time":1733738400000,"msg":"Uncaught exception in /api/index/source","error":"...","stack":"..."}

// Temp file cleanup failure
{"level":40,"time":1733738400000,"msg":"Failed to delete temp file","filePath":"...","error":"EACCES: permission denied"}

// Polling timeout
{"level":40,"time":1733738400000,"msg":"Index polling timeout","projectId":"proj-123","operationId":"idx-op-abc123","elapsedMs":600000}
```

### 9.4 Monitoring Dashboard Checks

| Dashboard | Panel | Expected Post-Deploy |
|-----------|-------|---------------------|
| Backend Health | Request Rate | Normal baseline |
| Backend Health | Error Rate | < 0.1% |
| Backend Health | Latency p99 | < 500ms |
| Indexing | Operations Active | 0-3 concurrent |
| Indexing | Files Indexed/min | > 1000 |
| Indexing | Polling Duration | < 10 min (config) |
| Indexing | Per-File Status Count | Matches file count |
| Storage | Temp Dir Size | Near 0 after indexing |
| Sync | Symbols Synced | > 0 for code projects |

---

## 10. Post-Deployment Monitoring

### 10.1 Key Metrics

| Metric | Source | Alert Threshold | Dashboard |
|--------|--------|-----------------|-----------|
| `backend_up` | Health check | = 0 for 1m | Backend Health |
| `http_requests_total{status=~"5.."}` | Prometheus | > 1% of requests | Backend Health |
| `index_operation_duration_seconds` | Prometheus | > 600s (10min) | Indexing |
| `index_file_status_count{status="FAILED"}` | Prometheus | > 100 | Indexing |
| `temp_dir_size_bytes` | Node exporter | > 1GB | Storage |
| `sync_symbols_total` | Prometheus | = 0 for code projects | Sync |
| `polling_timeout_total` | Prometheus | > 0 | Indexing |

### 10.2 Alert Rules (PrometheusRule)

```yaml
groups:
- name: sa4e-449-indexing
  rules:
  - alert: IndexingHighFailureRate
    expr: |
      sum(rate(index_file_status_count{status="FAILED"}[5m])) 
      / sum(rate(index_file_status_count[5m])) > 0.05
    for: 5m
    labels:
      severity: critical
    annotations:
      summary: "High index failure rate (>5%)"
      description: "Project {{ $labels.projectId }} has {{ $value | humanizePercentage }} failure rate"

  - alert: TempDirectoryGrowing
    expr: |
      temp_dir_size_bytes > 1073741824
    for: 10m
    labels:
      severity: warning
    annotations:
      summary: "Temp directory > 1GB"
      description: "Temp files not being cleaned up. Check ENABLE_TEMP_CLEANUP flag."

  - alert: IndexPollingTimeouts
    expr: |
      increase(polling_timeout_total[15m]) > 0
    for: 1m
    labels:
      severity: critical
    annotations:
      summary: "Index polling timeouts detected"
      description: "{{ $value }} polling timeouts in last 15 minutes"

  - alert: SyncZeroSymbolsCodeProject
    expr: |
      sync_symbols_total{project_type="code"} == 0
    for: 10m
    labels:
      severity: warning
    annotations:
      summary: "Sync returned 0 symbols for code project"
      description: "Check ignore rules or file type detection for project {{ $labels.projectId }}"
```

### 10.3 Log-Based Alerts (Loki/Grafana)

```logql
# Uncaught exceptions in index handlers
{job="backend"} |= "Uncaught exception" |~ "/api/index/"

# Temp file cleanup failures (non-ENOENT)
{job="backend"} |= "Failed to delete temp file" |~ "EACCES|EPERM|EBUSY"

# Sync errors
{job="backend"} |= "Sync completed" |~ "status.*error"
```

---

## 11. Runbook References

| Runbook | Location | Trigger |
|---------|----------|---------|
| Indexing Pipeline Stuck | `runbooks/indexing-stuck.md` | Polling timeout, operation stuck in "running" |
| Temp Directory Full | `runbooks/temp-dir-full.md` | `TempDirectoryGrowing` alert |
| High Index Failure Rate | `runbooks/high-failure-rate.md` | `IndexingHighFailureRate` alert |
| Database Migration Failure | `runbooks/migration-failure.md` | Migration script exits non-zero |
| Sync Returns 0 Symbols | `runbooks/sync-zero-symbols.md` | `SyncZeroSymbolsCodeProject` alert |
| Extension Sync Race | `runbooks/sync-race.md` | Race condition symptoms reappear |

---

## 12. Environment-Specific Notes

### 12.1 DEV (Developer Machine)

| Aspect | Detail |
|--------|--------|
| Database | SQLite (`./data/codeintel.db`) |
| Temp Dir | `/tmp/CodeIntel/` (auto-clean on reboot) |
| Backend | `npm run dev` (tsx watch mode) |
| Extension | F5 in VS Code (Extension Development Host) |
| Migration | Auto-applied via `ensure-schema` on backend start |
| Feature Flags | All `true` (can toggle in `.env.local`) |
| Deployment | N/A — continuous development |

### 12.2 SIT (System Integration Testing)

| Aspect | Detail |
|--------|--------|
| Database | PostgreSQL 16 (shared test instance) |
| Temp Dir | `/data/index-temp/` (persistent volume) |
| Backend | 2 replicas behind ALB |
| Extension | Pre-packaged VSIX installed in test VS Code |
| Migration | Manual via script before deploy |
| Feature Flags | All `true` |
| Schedule | On-demand, after DEV validation |
| Approval | QA Lead sign-off |

### 12.3 UAT (User Acceptance Testing)

| Aspect | Detail |
|--------|--------|
| Database | PostgreSQL 16 (dedicated UAT instance) |
| Temp Dir | `/data/index-temp/` (SSD, monitored) |
| Backend | 2 replicas (same as PROD topology) |
| Extension | VSIX distributed to UAT users |
| Migration | Manual via script, verified by DBA |
| Feature Flags | All `true` |
| Schedule | Scheduled window (typically Tue/Thu 10:00-12:00 UTC) |
| Approval | Product Owner + Stakeholder sign-off |

### 12.4 PROD (Production)

| Aspect | Detail |
|--------|--------|
| Database | PostgreSQL 16 (Primary + Replica, multi-AZ) |
| Temp Dir | `/mnt/index-temp/` (SSD, 100GB, encrypted) |
| Backend | 3+ replicas (HA, auto-scaling) |
| Extension | VS Code Marketplace / Internal distribution |
| Migration | Blue/Green: run on green DB before switch |
| Feature Flags | All `true` (can toggle via config service) |
| Schedule | Release window (Wed 14:00-16:00 UTC) |
| Approval | Release Manager + SA Agent + Security sign-off |
| Rollback SLA | < 5 minutes (Blue/Green traffic switch) |

---

**End of DPG**