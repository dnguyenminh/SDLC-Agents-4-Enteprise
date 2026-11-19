# Deployment Guide (DPG)

## SA4E-411 — [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-411 |
| Title | [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX |
| Author | DevOps Agent |
| Version | 1.55.24 |
| Date | 2026-11-19 |
| Status | Approved / Release |
| Related TDD | TDD-v2.0-SA4E-411.docx |
| Release Artifacts | `extension/sdlc-agents-4-enterprise-1.55.24.vsix` (SHA256: `255a68ec95a6dbb7d0bcd6947cf14353e9b16652d75c539555914dee6bfa697d`) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-11-10 | DevOps Agent | Initiate document — auto-generated from TDD and project context |
| 1.55.21 | 2026-11-15 | DevOps Agent | Update pre-deployment checklist, test counts, and artifact specifications |
| 1.55.24 | 2026-11-19 | DevOps Agent | Final Release — Epic SA4E-411 deployment guide post UAT Sign-Off; full 18 child stories (SA4E-412..429), V6 SQLite/PG migration, 4 Core Tools, OpenCode TUI MCP dialog & Context popover, VSIX 1.55.24 packaging |

---

## Sign-Off

| Name | Role | Signature and date |
|------|------|--------------------|
| Dev Lead | Dev Agent | ☑ Approved for deployment (2026-11-19) |
| QA Lead | QA Agent | ☑ Testing completed & UAT Sign-off (2026-11-19) |
| Ops Lead | DevOps Agent | ☑ Infrastructure ready & Verified (2026-11-19) |

---

## 1. Overview

### 1.1 Feature Summary

This release delivers the **Code Agent 16K** — a deterministic Code Intelligence engine and LLM Agent UX layer built on top of existing SA4E F2 (Code Intelligence) and F4 (Context Assembly) capabilities, fully verified and signed off in UAT on build **v1.55.24**. The release encompasses four implementation phases across 18 child stories (`SA4E-412`..`SA4E-429`) plus SDLC CHAT interface enhancements:

- **Phase 0 (SA4E-412)**: Scope Decision — SQLite embedded per-workspace engine store (`.code-intel/index.db`, WAL mode); PostgreSQL platform DB unchanged; 17 Tier A + 7 Tier B tree-sitter language grammars.
- **Phase 1 (SA4E-413..417)**: Core Engine & Persistence — V6 additive dual-dialect migration (29 new tables), 10-stage dependency-before-semantic indexing pipeline, snapshot-scoped retrieval, agent persistence lifecycle (`agent_run`/`agent_plan`/`agent_step`), staged patch protocol (`change_set` with atomic commit).
- **Phase 2 (SA4E-418..422)**: Agent UX & Token Governance — PageRank dynamic Repository Map (~1,500 token budget), AST skeleton/body chunking, 4 Core Agent Tools (`search_symbols`, `get_file_skeleton`, `read_code_block`, `query_call_graph`) with mandatory session pinning, structured XML scratchpad with deterministic `S_evict` eviction, runtime token budget with real tokenizer.
- **Phase 3 (SA4E-423..426)**: Hardening & Resilience — Agent state recovery (`summarizeForResume()`), security sandbox (Zod schema validation, path traversal rejection, network deny-by-default, rootless containers), SSE durable event log with `Last-Event-ID` replay and gap detection, API pinned-snapshot enforcement guard.
- **Phase 4 (SA4E-427..429)**: Validation & Gates — 17 Acceptance Criteria suite (`npm run test:ac`), token/eviction integration tests (`npm run test:token`), SA4E full regression gate (`npm run test:regression`), Live PostgreSQL 16.13 integration test.
- **SDLC CHAT Interface Enhancements (`DEFECT-CHAT-UI-01/02`, `DEFECT-CHAT-MCP-CTX`)**:
  - Right-aligned sidebar (`#oc-sidebar`, width 200px) in a flex-row layout hosting token metrics and MCP server list.
  - OpenCode TUI MCP Server modal dialog: terminal-styled dark theme, monospace typography, real-time search filter, amber highlight (`#f59e0b`) with bold black text for connected servers (`code-intel` & `Connected ✓`), keyboard navigation (`Esc` to dismiss, `Space` to toggle).
  - Context Details popover: 4 clean, evenly aligned rows (Model Window, System Baseline, Session Turns, Remaining Budget) without confusing progress bars or clutter.
  - Real-time MCP tool baseline token estimation (~1,850 tokens / ~11% of 16K window).

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| Backend Service | Modified | Node.js 22.23.4 Hono/MCP server with 18 engine modules (`migration-v6`, `index-pipeline`, `snapshot-retrieval`, `agent-persistence`, `patch-protocol`, `repo-map`, `core-tools`, `scratchpad`, `token-budget`, `agent-state-recovery`, `sandbox`, `sse-handler`, `api-guard`) |
| VS Code / Kiro Extension | Modified | Extension package `sdlc-agents-4-enterprise-1.55.24.vsix` with SDLC Chat panel, OpenCode TUI MCP dialog, Context popover, Core Agent Tools client, SSE listener |
| SQLite Engine Store | New | Embedded `.code-intel/index.db` per workspace (WAL mode, immutable snapshot boundaries) |
| Database Migration | New | V6 additive migration (29 new tables, composite FK triggers, FTS5 shadow table) for SQLite & PostgreSQL |
| PostgreSQL Platform DB | Dual-Dialect | Supported for multi-tenant and central engine deployments (e.g. Live PostgreSQL 16.13 at port 48721) |
| MCP Child Servers | Configured | Embedded `code-intel` MCP toolset + child servers (`markitdown-mcp`, `markdown-exporter-mcp-local`) |
| llama.cpp Tokenizer | External Dependency | Runtime tokenizer endpoint (`/tokenize`) or offline Pure-JS tokenizer fallback |
| Test Gates | Verified | 3 Root Gates (`test:ac`, `test:token`, `test:regression`) + Live PG 16.13 IT (378 PASS / 0 FAIL) |

### 1.3 Target Environments

| Environment | URL | Deploy Order | Approval Required |
|-------------|-----|-------------|-------------------|
| DEV | http://localhost:48721 | 1st | Automatic / Self-deploy |
| SIT | http://sit.sa4e.internal:48721 | 2nd | QA Approval |
| UAT | http://127.0.0.1:48721 (Live PG 16.13) | 3rd | QA Lead Sign-Off (Completed ✅) |
| PROD | https://api.sa4e.enterprise:48721 | 4th | PM + Business Sign-Off |

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Notes |
|-------------|--------|-------|
| Node.js Runtime | Ready | Node.js 22.23.4 (supported: Node.js >= 20.0.0, tested with Node 22.23.4 and Node 26.13.1) |
| PostgreSQL 15+ / 16.13 | Ready | Live platform/central DB (e.g. PostgreSQL 16.13 at `:48721`), daily backup via scheduler |
| Docker Engine 24+ | Ready | Multi-stage Dockerfile (base, deps, build, mcp-python, production, development, test) |
| llama.cpp Server | Optional / External | Endpoint for `/tokenize` (`LLAMA_CPP_URL`), falls back to pure-JS/tiktoken offline tokenizer |
| Kiro / VS Code Host | Ready | Kiro IDE or VS Code ^1.85.0 for installing `sdlc-agents-4-enterprise-1.55.24.vsix` |
| Workspace Storage | Ready | Read/write access to `.code-intel/` within workspace directory for SQLite `index.db` |
| Network Access | Ready | Backend port 48721; PostgreSQL port 5432; llama.cpp port 1234/8080 (if enabled) |

### 2.2 Software Dependencies & Artifacts

| Dependency / Artifact | Version / Digest | Notes |
|-----------------------|------------------|-------|
| Extension VSIX | `1.55.24` | `extension/sdlc-agents-4-enterprise-1.55.24.vsix` (`9,665,340` bytes, SHA256: `255a68ec...`) |
| Monorepo Root | `1.55.24` | Synchronized in `package.json` |
| Backend Package | `1.55.24` | Synchronized in `backend/package.json` |
| better-sqlite3 | 3.53.0-build1 / 11.8+ | Embedded WAL SQLite engine for per-workspace storage |
| @modelcontextprotocol/sdk | 1.32.1 | MCP server framework |
| hono | 4.13.14 | Ultra-fast HTTP and SSE framework |
| vitest | 4.1.9 / 4.1.12 | Test runner for AC, Token, and Regression test gates |

### 2.3 Access Requirements

| Access | Type | Who Needs It |
|--------|------|-------------|
| Kiro / VS Code UI | Interactive | End users / Developers installing VSIX extension |
| Backend Host / Server | SSH / Localhost | DevOps deploying backend daemon or Docker container |
| PostgreSQL Admin | Credentials | Migration verification & central storage management |
| Git Repository | Read/Write | Branching, tagging, and version synchronization |

### 2.4 Backup Requirements

- [x] PostgreSQL platform DB backup executed (`pg_dump` daily at 02:00 or `npm run db:backup`).
- [x] Per-workspace SQLite engine backup (`cp -r .code-intel .code-intel.backup.$(date +%Y%m%d_%H%M%S)`).
- [x] Retain previous extension package (`sdlc-agents-4-enterprise-1.55.21.vsix` retained in `extension/`).
- [x] Git release tag and commit preserved for fast rollback.

---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | Code merged and verified on target release branch | Developer / DevOps | ☑ PASS |
| 2 | All unit tests passed (`npm test` — backend + extension) | Developer | ☑ PASS |
| 3 | AC suite passed (`npm run test:ac` — 19 files, 74 PASS) | QA | ☑ PASS |
| 4 | Token/Eviction integration passed (`npm run test:token` — 4 files, 27 PASS) | QA | ☑ PASS |
| 5 | Regression suite passed (`npm run test:regression` — 41 files, 276 PASS) | QA | ☑ PASS |
| 6 | Live PostgreSQL 16.13 integration test passed (`engine-runtime-pg.it.test.ts` — 1/1 PASS) | QA | ☑ PASS |
| 7 | Full build succeeded (`npm run build` exit code 0) | Developer | ☑ PASS |
| 8 | Monorepo version synchronization verified (root `1.55.24`, backend `1.55.24`, extension `1.55.24`) | DevOps | ☑ PASS |
| 9 | VSIX packaging verified (`extension/sdlc-agents-4-enterprise-1.55.24.vsix`, SHA256 verified) | DevOps | ☑ PASS |
| 10 | Live Kiro UI UAT verified (12/12 commands PASS, 4/4 Hard-16K turns PASS, 0 context overflow) | QA / User | ☑ PASS |
| 11 | Database backup completed & Rollback plan reviewed | DevOps / DBA | ☑ PASS |

---

## 4. Database Migration

### 4.1 Migration Scripts

The V6 database migration introduces 29 new tables to support the deterministic Code Intelligence engine and Agent persistence:

| Order | Script | Target DB | Description | Duration |
|-------|--------|-----------|-------------|----------|
| 1 | `backend/src/engine/db/migration-v6.ts` | SQLite | V6 additive migration (29 tables, composite FK triggers, FTS5 shadow table) | ~5s |
| 2 | `backend/src/engine/db/migration-v6-pg.ts` | PostgreSQL | Dual-dialect migration translated via `ddl-translator.ts` | ~15s |
| 3 | `backend/src/engine/db/migrations.ts` | Runner | Auto-runner registering schema version 6, idempotent per-table | ~2s |

### 4.2 Migration Execution Steps

```bash
# Step 1: Backup existing SQLite engine store (if present)
if [ -d ".code-intel" ]; then
  cp -r .code-intel ".code-intel.backup.$(date +%Y%m%d_%H%M%S)"
fi

# Step 2: Backup PostgreSQL platform database
pg_dump -U postgres -d sa4e -F c -b -v -f "sa4e_backup_$(date +%Y%m%d_%H%M%S).dump"

# Step 3: Run SQLite Migration (runs automatically when backend boots)
# For manual SQLite initialization:
node -e "require('./backend/dist/engine/db/migrations').runMigrations()"

# Step 4: Run PostgreSQL Migration (when operating against central PostgreSQL)
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/sa4e node -e "require('./backend/dist/engine/db/migrations').runMigrations()"
```

### 4.3 Verification Queries

```sql
-- SQLite: Verify V6 table count and existence
SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND (
  name LIKE 'code_%' OR name LIKE 'agent_%' OR name LIKE 'git_%' OR 
  name LIKE 'symbol_%' OR name LIKE 'repository%' OR name LIKE 'change_%'
);
-- Expected: 29 tables

-- Verify FTS5 lexical index
SELECT name FROM sqlite_master WHERE name = 'code_chunk_fts';

-- PostgreSQL: Verify tables in public schema
SELECT count(*) FROM information_schema.tables 
WHERE table_schema='public' AND (
  table_name LIKE 'code_%' OR table_name LIKE 'agent_%' OR table_name LIKE 'git_%'
);
```

### 4.4 Rollback Scripts

In case of migration issues, V6 tables are additive and can be dropped without affecting legacy V5 data:

```sql
-- Reverse order drop to satisfy foreign keys
DROP TABLE IF EXISTS agent_event;
DROP TABLE IF EXISTS execution_run;
DROP TABLE IF EXISTS approval_request;
DROP TABLE IF EXISTS change_set;
DROP TABLE IF EXISTS agent_workspace;
DROP TABLE IF EXISTS retrieval_evidence;
DROP TABLE IF EXISTS agent_tool_execution;
DROP TABLE IF EXISTS agent_state_transition;
DROP TABLE IF EXISTS agent_step;
DROP TABLE IF EXISTS agent_plan;
DROP TABLE IF EXISTS agent_run;
DROP TABLE IF EXISTS chat_session;
DROP TABLE IF EXISTS repository_ref_index_state;
DROP TABLE IF EXISTS embedding_set;
DROP TABLE IF EXISTS code_embedding;
DROP TABLE IF EXISTS code_chunk_fts;
DROP TABLE IF EXISTS code_chunk;
DROP TABLE IF EXISTS dependency_resolution_snapshot;
DROP TABLE IF EXISTS relationship_evidence;
DROP TABLE IF EXISTS symbol_relationship;
DROP TABLE IF EXISTS symbol_occurrence_resolution;
DROP TABLE IF EXISTS symbol_occurrence;
DROP TABLE IF EXISTS code_symbol;
DROP TABLE IF EXISTS code_module;
DROP TABLE IF EXISTS code_index_snapshot;
DROP TABLE IF EXISTS source_file_revision;
DROP TABLE IF EXISTS git_ref;
DROP TABLE IF EXISTS git_commit_parent;
DROP TABLE IF EXISTS git_commit;
DROP TABLE IF EXISTS repository;
```

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment-flow.png)

### 5.2 Step-by-Step Deployment Instructions

#### Step A: VS Code / Kiro IDE Extension Deployment (VSIX 1.55.24)

1. **Verify Package Integrity:**
   Ensure the artifact is present and checksum matches:
   ```powershell
   Get-FileHash extension/sdlc-agents-4-enterprise-1.55.24.vsix -Algorithm SHA256
   # Expected Hash: 255A68EC95A6DBB7D0BCD6947CF14353E9B16652D75C539555914DEE6BFA697D
   ```

2. **Install Extension in Kiro / VS Code:**
   Execute via CLI or interactive Extension View:
   ```bash
   # Option 1: Via Kiro CLI
   kiro --install-extension extension/sdlc-agents-4-enterprise-1.55.24.vsix --force

   # Option 2: Via VS Code CLI
   code --install-extension extension/sdlc-agents-4-enterprise-1.55.24.vsix --force
   ```

3. **Reload Window & Verify Installation:**
   - Reload Kiro / VS Code window (`Developer: Reload Window`).
   - Open Command Palette (`Ctrl+Shift+P`), run `SDLC Agents: Show Status` — verify extension version displays `1.55.24`.
   - Open SDLC CHAT panel — verify the right sidebar `#oc-sidebar` (width 200px) appears, MCP Server list is active, and clicking the MCP status badge opens the OpenCode TUI dialog.

#### Step B: Backend Service Deployment

1. **Standalone / Live Node.js Backend Deployment:**
   ```bash
   cd backend
   # Build the production bundle
   npm run build

   # Start backend with embedded SQLite engine store
   NODE_ENV=production PORT=48721 node dist/index.js

   # Or when connecting to centralized PostgreSQL 16.13:
   NODE_ENV=production PORT=48721 DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/sa4e node dist/index.js
   ```

2. **Docker Container Deployment:**
   ```bash
   # Build production target image
   docker build --target production -t sa4e-backend:1.55.24 .

   # Stop previous backend container
   docker compose -f docker-compose.yml -f docker-compose.prod.yml down

   # Start updated backend container
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
   ```

3. **Verify Daemon & Container Health:**
   ```bash
   # Health check
   curl -f http://localhost:48721/health
   # Expected response: {"status":"healthy","version":"1.55.24","tools_loaded":100}
   ```

### 5.3 Docker Compose Configurations

```yaml
# docker-compose.prod.yml
version: '3.8'
services:
  sa4e-backend:
    image: sa4e-backend:1.55.24
    restart: unless-stopped
    ports:
      - "48721:48721"
    environment:
      - NODE_ENV=production
      - PORT=48721
      - DATABASE_URL=${DATABASE_URL}
      - LLAMA_CPP_URL=${LLAMA_CPP_URL:-http://llama-service:1234}
      - CODE_INTEL_ENABLED=true
    volumes:
      - ./data/workspaces:/workspaces
      - ./data/models-cache:/app/models-cache
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:48721/health"]
      interval: 30s
      timeout: 5s
      retries: 3
```

---

## 6. Configuration Changes

### 6.1 New Environment Variables

| Variable | Description | DEV / Local | SIT / UAT | PROD |
|----------|-------------|-------------|-----------|------|
| `PORT` | Backend listening HTTP port | 48721 | 48721 | 48721 |
| `DATABASE_URL` | PostgreSQL connection string (if centralized DB used) | Optional (SQLite fallback) | `postgresql://...@sit:5432/sa4e` | `${SECRET_DATABASE_URL}` |
| `LLAMA_CPP_URL` | LLM tokenizer URL for llama.cpp /tokenize | `http://127.0.0.1:1234` | `http://llama-service:1234` | `${SECRET_LLAMA_URL}` |
| `CODE_INTEL_ENABLED` | Toggle Code Agent 16K Engine | `true` | `true` | `true` |
| `INDEX_CONCURRENCY_LIMIT` | Max concurrent worker indexing jobs | `4` | `8` | `16` |

### 6.2 Application Properties & Feature Flags

| Property / Feature Flag | Default | Release v1.55.24 Setting | Description |
|-------------------------|---------|-------------------------|-------------|
| `engine.store` | `sqlite` | `sqlite` / `postgresql` | Embedded `.code-intel/index.db` per workspace or central DB |
| `agent.tools.pinning_required` | `true` | `true` | Mandatory session pinning for 4 Core Tools |
| `agent.scratchpad.format` | `canonical_xml` | `canonical_xml` | Structured Goal/DeadEnds/Facts/Plan format |
| `agent.eviction.algorithm` | `S_evict` | `S_evict` | Deterministic evidence eviction with tombstoning |
| `agent.token_budget.tokenizer` | `llama.cpp` | `llama.cpp` / `hf-purejs` | Real tokenizer counting (no naive char estimate) |
| `sse.durable_log` | `true` | `true` | Monotonic event id with `Last-Event-ID` resume |
| `api.pinned_snapshot.enforcement` | `strict` | `strict` | Rejects missing `session_id`/`snapshot_id` with HTTP 400 |

---

## 7. Post-Deployment Verification

### 7.1 Health Checks

| Check Item | Target / Command | Expected Output | Timeout |
|------------|------------------|-----------------|---------|
| Backend Service Health | `curl -f http://localhost:48721/health` | `HTTP 200`, `{"status":"healthy","version":"1.55.24"}` | 5s |
| Engine SQLite Store | Test file `.code-intel/index.db` | File exists with active WAL (`index.db-wal`) | 2s |
| PostgreSQL Central DB | `SELECT count(*) FROM code_index_snapshot;` | Query executes successfully | 5s |
| 4 Core Agent Tools | `POST /api/engine/tools/search_symbols` | Returns JSON symbols with pinned snapshot | 5s |
| SSE Durable Log | `curl -N http://localhost:48721/api/engine/runs/:id/events` | Live SSE stream connects with event id header | 5s |
| Kiro Extension Status | Command: `sdlcAgents.status` | Non-blocking status notification displayed `< 2s` | 2s |
| OpenCode TUI Dialog | Click MCP badge in SDLC CHAT panel | Modal opens, search active, `code-intel` amber highlight | 2s |
| Context Details Popover | Hover context token pill in chat header | 4 clean rows displayed, no broken progress bar | 1s |

### 7.2 Smoke Test Scenarios (Happy Paths)

1. **Repository Indexing & Snapshot Pinning:**
   - Run indexing on target workspace -> status transitions to `READY`.
   - Query symbols via `search_symbols` -> returns DSL symbols scoped strictly to snapshot.
2. **Multi-Turn 16K Agent Chat:**
   - Execute multi-turn conversation with LLM -> verify max tokens strictly bounded below 16,384 ceiling (observed `11,664` to `13,750` in UAT).
   - Scratchpad XML formatted properly with Goal, DeadEnds, Facts, Plan.
3. **Staged Patch Validation:**
   - Stage a patch via `/api/patch/stage` -> verify status is `OPEN`, working directory untouched until approved.
4. **Resilience & State Recovery:**
   - Restart agent mid-run -> invoke `summarizeForResume()` -> confirms full plan, objective, and next step restored.

---

## 8. Rollback Plan

### 8.1 Rollback Flow

![Rollback Flow](diagrams/rollback-flow.png)

### 8.2 Decision Criteria for Rollback

| Scenario | Trigger / Metric | Action |
|----------|------------------|--------|
| Critical Crash / Boot Failure | Backend container exits with non-zero code | Immediate Rollback |
| Database Corruption | V6 schema migrations fail or corrupt existing tables | Rollback DB & Restore Backup |
| Token Overflow | Agent prompts consistently exceed 16,384 ceiling (HTTP 400 from LLM) | Rollback Backend / Extension |
| UI Lock / Blocking Freeze | SDLC CHAT panel locks up IDE or freezes extension host | Rollback Extension to 1.55.21 |
| Minor Cosmetic Flaw | Non-critical styling glitch with straightforward CSS hotfix | Hotfix in-place (No Rollback) |

### 8.3 Rollback Steps

```bash
# Step 1: Revert Extension in Kiro / VS Code to previous stable version (1.55.21)
kiro --install-extension extension/sdlc-agents-4-enterprise-1.55.21.vsix --force
# Or for VS Code:
code --install-extension extension/sdlc-agents-4-enterprise-1.55.21.vsix --force

# Step 2: Stop updated backend service
docker compose -f docker-compose.yml -f docker-compose.prod.yml down
# Or terminate standalone node daemon

# Step 3: Rollback Database (if schema changes need revert)
# SQLite: Restore backed-up .code-intel folder
rm -rf .code-intel
cp -r .code-intel.backup.* .code-intel

# PostgreSQL: Execute Section 4.4 Drop script or restore pg_dump backup
psql -U postgres -d sa4e -f scripts/rollback-v6.sql

# Step 4: Re-deploy previous backend build (v1.55.21)
IMAGE_TAG=1.55.21 docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# Step 5: Verify post-rollback health
curl -f http://localhost:48721/health
```

### 8.4 Rollback Time Estimate

| Action | Estimated Duration |
|--------|--------------------|
| Stop Service / Container | 30 seconds |
| Extension Rollback (VSIX 1.55.21) | 1 minute |
| SQLite Engine Store Restore | 1 minute |
| PostgreSQL Schema Rollback (if required) | 5 minutes |
| Previous Backend Startup & Health Check | 2 minutes |
| **Total Estimated Rollback Window** | **~9.5 minutes** |

---

## 9. Environment-Specific Notes

### 9.1 DEV (Local Development)
- Deployment on demand by developers.
- Uses local Node.js or `docker-compose.dev.yml` with hot reloading.
- SQLite `.code-intel/index.db` located directly in workspace folder.

### 9.2 SIT / UAT (Integration & Acceptance)
- Deployment triggered post-merge and verified against Live PostgreSQL 16.13 (`http://127.0.0.1:48721`).
- Full automated test suite and manual verification executed (UAT Sign-off achieved on build `1.55.24`).

### 9.3 PROD (Enterprise Production)
- **Deployment Window:** Off-peak maintenance window (02:00–04:00 UTC).
- **Required Approvals:** Product Manager, Security Lead, DevOps Lead.
- **Resource Limits:** Minimum 4 vCPU, 8 GB RAM per backend instance.
- **Protection Guardrail:** Adhere to `SA4E-335` Docker Volume Protection (`docker compose down -v` strictly forbidden).

---

## 10. Appendix

### 10.1 Key Contacts

| Role | Contact | Email |
|------|---------|-------|
| DevOps Lead | DevOps Agent | devops@sa4e.enterprise |
| QA Lead | QA Agent | qa@sa4e.enterprise |
| Dev Lead | Dev Agent | dev@sa4e.enterprise |
| Scrum Master | SM Agent | sm@sa4e.enterprise |

### 10.2 Related Tickets

| Ticket | Summary | Status |
|--------|---------|--------|
| SA4E-411 | [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX | Completed / Released |
| SA4E-412..429 | 18 Child Stories (Architecture, Migration, Core Tools, UX, Hardening, Validation) | 18/18 Closed |
| DEFECT-CHAT-UI-01/02 | Sidebar Flex-Row & Context Details Popover Redesign | Verified PASS |
| DEFECT-CHAT-MCP-CTX | OpenCode TUI MCP Server Dialog & Baseline Tool Token Counting | Verified PASS |
| SA4E-335 | Docker Volume Protection Guardrail | Enforced |

### 10.3 Diagram Index

| # | Diagram Name | Rendered Image | Source (.drawio) |
|---|--------------|----------------|------------------|
| 1 | Deployment Flow | `diagrams/deployment-flow.png` | `diagrams/deployment-flow.drawio` |
| 2 | Rollback Flow | `diagrams/rollback-flow.png` | `diagrams/rollback-flow.drawio` |

---

## Document End
