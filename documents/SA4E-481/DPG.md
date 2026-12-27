# Deployment Guide (DPG)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG Indexing by Git Branch / Worktree (`ref_name`)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Parent Epic | SA4E-459 (Done) |
| Title | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Author | DevOps Agent |
| Version | 1.56.0 |
| Date | 2026-12-27 |
| Status | Ready for Deployment (UAT PASS Confirmed) |
| Working Branch | `SA4E-445` (continue on existing branch; do **not** create a new branch) |
| Extension Version | `1.56.0` (**MUST remain `"1.56.0"`** — no version bump) |
| Related Documents | `TDD-v1.0-SA4E-481.docx`, `FSD-v1.1-SA4E-481.docx`, `BRD-v1-SA4E-481.docx`, `UI-SPEC-v1.0-SA4E-481.docx`, `STP-v1.0-SA4E-481.docx`, `STC-v1.0-SA4E-481.xlsx`, `RLN-v1.56.0-SA4E-481.docx` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | DevOps Agent | Initial Deployment Guide derived from TDD v1.0, STATUS.json, security/QA evidence, and verified repository build/backup scripts |

---

## Sign-Off

| Name | Role | Signature and date |
|------|------|--------------------|
| | Dev Lead | ☑ Backend `tsc` exit 0, Extension VSIX `1.56.0` packaged (10.19 MB) |
| | QA Lead | ☑ Automated 84/84 PASS, E2E-UI 10/10 PASS, Live HTTP E2E-API 6/6 PASS |
| | Security Lead | ☑ Phase 5.7 + Surgical Fixes closed (`SEC-01/04/05/11`, `NEW-01/02/03/06`) |
| | Product Owner / User | ☑ UAT PASS confirmed (2026-12-27) |
| | Ops Lead | ☐ Production deployment sign-off |

---

## 1. Overview

### 1.1 Feature Summary

**SA4E-481** isolates Code and Document RAG indexing by git branch or worktree (`ref_name`) so parallel feature branches and Orca/git worktrees no longer collide, overwrite, or leak context across one another. It introduces:
- Additive `ref_name` and `archived_at` columns across SQLite and PostgreSQL (`knowledge_entries`, `knowledge_chunk`), canonical `repository.repo_key` deduplication, and append-only `kb_ref_finalize_audit`.
- Default `WORKSPACE` scope on feature branches, rejection of direct `SHARED` ingest (`400 KB_DIRECT_SHARED_INGEST_FORBIDDEN`), NULL-safe upsert, and two-pass retrieval (active `ref_name` → explicit `ref_name IS NULL` fallback) across Legacy, Hybrid, and CRAG retrieval paths.
- Single idempotent `POST /api/kb/refs/finalize` endpoint with RBAC/ownership enforcement, 3-tier merge verification, `Idempotency-Key` replay safety, and best-effort `runSnapshotRetention()` hook (read-only `snapshot-retention.ts` unmodified).
- Admin Portal **Active Refs** management tab (`backend/src/viewer/admin/`) with mandatory Confirm Dialog and dry-run preview.
- Thin VS Code/Kiro extension pass-through (`git-ref-resolver.ts` + `ToolProxy.ts`) packaged as `sdlc-agents-4-enterprise-1.56.0.vsix`.

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| Backend Server (`backend/dist/`) | Modified + New | 31 backend `.ts` files (all ≤ 200 LOC): `refs/` module, `kb-refs-routes.ts`, memory CRUD/chunk/search/hybrid/CRAG threading, `snapshot-git-revision.ts`, `snapshot-index-bridge.ts`, `BACKUP_DELETE` fix |
| Admin Portal UI (`backend/dist/viewer/admin/`) | Modified + New | `active-refs-page.js`, `active-refs-dialogs.js`, legacy `index.html` A3 fix (copied automatically during `npm run build`) |
| VS Code / Kiro Extension (`.vsix`) | Modified + New | `extension/sdlc-agents-4-enterprise-1.56.0.vsix` (10.19 MB, 699 files) — `git-ref-resolver.ts`, `ToolProxy.ts`, `indexer-http.ts` |
| Database (PG + SQLite) | Additive Boot-Time Ensure | Idempotent `ensureRefIsolationSchema()` runs automatically at backend startup (no manual destructive migration) |
| Configuration | New Env Vars | Optional env tuning; **safe default `KB_ALLOW_CLIENT_GIT_PROMOTION=false`** |
| Read-Only / Unchanged | Preserved | `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`), `extension/package.json` (`"1.56.0"`) |

### 1.3 Target Environments

| Environment | URL / Target | Deploy Order | Approval Required |
|-------------|--------------|--------------|-------------------|
| DEV | `http://127.0.0.1:9186` (local dev) | 1st | Completed |
| SIT | Local ephemeral / `sa4e_db_test` | 2nd | Automated + QA Verified |
| UAT | Staging / UAT host | 3rd | ☑ User confirmed UAT PASS |
| PROD | Production backend + `sa4e_db` + developer IDE VSIX | 4th | Ops + Release Manager |

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Notes |
|-------------|--------|-------|
| Backend host / Node runtime available | Ready | Target port `9186` (or configured `CODE_INTEL_PORT`) |
| PostgreSQL database (`sa4e_db`) reachable | Ready | Verify backup path before touching PROD |
| Admin Portal route accessible | Ready | `{basePath}/admin/` |
| Developer workstations (VS Code / Kiro) | Ready | For `.vsix` install + Reload Window |

### 2.2 Software Dependencies

| Dependency | Version | Status |
|-----------|---------|--------|
| Node.js | `22.23.4` (`backend/package.json` `engines`) | Installed |
| TypeScript (`tsc`) | `^5.5.0` | Installed |
| PostgreSQL (PROD) | PG 12–16+ (`COALESCE` unique index compatible) | Available |
| SQLite (`sql.js` / `sqlite3`) | Bundled in `backend/node_modules` | Available |
| VS Code / Kiro IDE | `^1.85.0` | Installed |

### 2.3 Access Requirements

| Access | Type | Who Needs It |
|--------|------|-------------|
| PROD database backup & read verification | DBA credentials | DBA / DevOps |
| Backend service restart / env config | Host / process control | DevOps |
| Admin Portal JWT / Bearer token (`KB_MANAGE`) | Auth token | Release verifier / Admin |
| Local IDE CLI (`code` / `kiro`) | Workstation user | Developer / Operator |

### 2.4 Backup Requirements

- [ ] **PROD PostgreSQL backup completed** via `cd backend && npm run db:backup` (runs `node scripts/db/backup-postgres.mjs --target prod`)
- [ ] Previous `backend/dist/` artifact archived for rapid rollback
- [ ] Previous `.vsix` extension package archived (if rolling back client extension)
- [ ] Current environment variables snapshot saved (no secrets committed to git)

---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | Working branch verified as `SA4E-445` (no unapproved bump/tag/merge) | DevOps | ☑ |
| 2 | `extension/package.json` version confirmed **`"1.56.0"`** | DevOps | ☑ |
| 3 | `backend/src/engine/db/snapshot-retention.ts` confirmed unmodified | DevOps | ☑ |
| 4 | Backend clean build passed (`tsc` exit 0, `dist/viewer` & grammars copied) | Developer | ☑ |
| 5 | Extension VSIX packaged (`extension/sdlc-agents-4-enterprise-1.56.0.vsix`, 10.19 MB, 699 files) | DevOps | ☑ |
| 6 | Automated tests passed (**84/84**, E2E-UI **10/10**, Live HTTP E2E-API **6/6**) | QA | ☑ |
| 7 | Security fixes verified (`SEC-01/04/05/11` + `NEW-01/02/03/06`) | Security | ☑ |
| 8 | **PROD DB backup completed** (`cd backend && npm run db:backup`) | DBA / DevOps | ☐ |
| 9 | **Environment variable verified:** `KB_ALLOW_CLIENT_GIT_PROMOTION=false` | DevOps | ☐ |
| 10 | Rollback plan reviewed and backup artifact verified | Team | ☐ |

---

## 4. Database Migration (Additive Boot-Time Schema Ensure)

> **Important:** SA4E-481 uses **idempotent, additive-only DDL** executed automatically at backend startup by `ensureRefIsolationSchema(db)` (`backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts`). No manual destructive SQL script is required, and **no column is dropped or renamed**.

### 4.1 Schema Objects Ensured Automatically

| Order | Object | Engine | Description | Est. Time |
|-------|--------|--------|-------------|-----------|
| 1 | `knowledge_entries.ref_name`, `archived_at` | PG + SQLite | Additive nullable columns (`TEXT` / `TIMESTAMPTZ`); existing rows keep `NULL` | < 1s |
| 2 | `idx_ke_project_ref` | PG + SQLite | Index on `knowledge_entries(project_id, ref_name)` | < 2s |
| 3 | `uq_ke_proj_ref_source` | PG | `COALESCE`-based partial unique index (PG 12–16+ compatible); logs non-fatal warning if legacy duplicates exist | < 2s |
| 4 | `knowledge_chunk.ref_name` + `idx_kc_project_ref` | PG + SQLite | Parity with Migration 010 for branch-isolated chunk retrieval | < 2s |
| 5 | `repository.repo_key` + `uq_repository_project_repo_key` | PG + SQLite | Canonical repo dedupe across worktrees | < 2s |
| 6 | `kb_ref_finalize_audit` + `idx_krfa_project_ref` + `uq_krfa_idempotency_key` | PG + SQLite | Append-only audit table with immutability triggers (`trg_krfa_immutable` PG / `trg_krfa_no_update`, `trg_krfa_no_delete` SQLite) | < 1s |

### 4.2 Pre-Deploy Backup & Post-Boot Verification Commands

```powershell
# Step 1: Backup PROD PostgreSQL database (MUST run before restarting backend)
cd backend
npm run db:backup
```

### 4.3 Verification Queries (Read-Only)

```sql
-- 1. Verify additive columns exist on knowledge_entries & knowledge_chunk (PostgreSQL)
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name IN ('knowledge_entries', 'knowledge_chunk', 'repository')
  AND column_name IN ('ref_name', 'archived_at', 'repo_key')
ORDER BY table_name, column_name;

-- 2. Verify append-only audit table exists
SELECT COUNT(*) AS audit_rows FROM kb_ref_finalize_audit;

-- 3. Confirm legacy personal notes (ref_name IS NULL) remain untouched
SELECT COUNT(*) AS null_ref_entries
FROM knowledge_entries
WHERE ref_name IS NULL;

-- 4. Optional PROD DB Hardening (Phase 7 DBA step — SEC-08)
-- Restrict application DB role from mutating append-only audit history:
-- REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_db_role>;
```

### 4.4 Rollback Note

Because all DDL changes are **additive and nullable**, rolling back the backend code to the previous `backend/dist/` does **NOT** require dropping columns or tables. Existing code ignores `ref_name`, `archived_at`, `repo_key`, and `kb_ref_finalize_audit`. Only restore the `npm run db:backup` dump if unexpected data corruption occurs.

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment-flow.png)
*[Edit in draw.io](diagrams/deployment-flow.drawio)*

### 5.2 Deployment Steps

| Step | Action | Command | Verification |
|------|--------|---------|--------------|
| 1 | Backup PROD DB | `cd backend && npm run db:backup` | Backup dump file created and non-empty |
| 2 | Verify constraints & env | Check `extension/package.json` = `"1.56.0"` and `KB_ALLOW_CLIENT_GIT_PROMOTION=false` | Both values confirmed |
| 3 | Archive previous `backend/dist/` | `Copy-Item -Recurse backend\dist backend\dist.bak` | `backend\dist.bak\index.js` exists |
| 4 | Build backend artifact | `cd backend && npm run build` | `tsc` exit 0; `dist/viewer/admin/` & `dist/engine/parsers/grammars/` copied |
| 5 | Restart backend service | Stop old `node dist/index.js`, start `npm start` (from `backend/`) | Process listens on port `9186` (or `CODE_INTEL_PORT`) |
| 6 | Confirm boot-time schema ensure | Inspect startup logs | No fatal DDL errors; `ensureRefIsolationSchema` completed |
| 7 | Install Extension `.vsix` | `code --install-extension extension\sdlc-agents-4-enterprise-1.56.0.vsix --force` *(or `kiro --install-extension ... --force`)* | Extension `dnguyenminh.sdlc-agents-4-enterprise@1.56.0` listed |
| 8 | Reload IDE window | Command Palette → `Developer: Reload Window` | Extension activates cleanly without errors |
| 9 | Run post-deploy sanity checks | See Section 7 | All checks PASS |

> **Packaging Reference:** The verified VSIX artifact is `extension/sdlc-agents-4-enterprise-1.56.0.vsix` (10,687,382 bytes / 10.19 MB, 699 files). Do **not** bump `extension/package.json`.

---

## 6. Configuration Changes

### 6.1 Environment Variables

| Variable | Description | DEV | SIT | UAT | PROD |
|----------|-------------|-----|-----|-----|------|
| `KB_ALLOW_CLIENT_GIT_PROMOTION` | Allow non-admin Tier-2 `client-git` merge promotion (`SEC-01`) | `false` | `false` | `false` | **`false` (MANDATORY default)** |
| `KB_DEFAULT_BRANCHES` | Comma-separated default branches eligible for `PROJECT` scope | `main,master` | `main,master` | `main,master` | `main,master` |
| `KB_REF_GRACE_PERIOD_DAYS` | Days before archived `WORKSPACE` rows (`ref_name IS NOT NULL`) are purged | `7` | `7` | `7` | `7` |
| `KB_GIT_REMOTE_TIMEOUT_MS` | Tier-1 Git Remote API verification timeout (ms) | `5000` | `5000` | `5000` | `5000` |
| `KB_RECONCILE_MAX_BATCH` | Max candidate refs processed per `/reconcile` call | `50` | `50` | `50` | `50` |

> **Security Note:** Never hardcode secrets or bearer tokens in `.env` templates or deployment docs. Use environment/secret-store placeholders for PROD.

### 6.2 Application Properties / Security Headers

| Component | Old Behavior | New Behavior | File |
|-----------|--------------|--------------|------|
| Global `securityHeaders` | Overwrote downstream CSP after `await next()` | Preserves route-level CSP (`frame-ancestors 'none'`) & `X-Frame-Options: DENY` (`NEW-03`) | `backend/src/server/middleware/security-headers.ts` |
| `POST /api/kb/refs/finalize` | N/A | Bearer-only auth, `16 KB` body limit, `Idempotency-Key` replay safety | `backend/src/server/routes/kb-refs-routes.ts` |

### 6.3 Feature Flags

No new feature flags are introduced. Branch isolation activates automatically when callers supply `ref_name`; legacy callers omitting `ref_name` remain fully backward-compatible (`ref_name IS NULL`).

---

## 7. Post-Deployment Verification (Sanity Checks)

### 7.1 Health Checks

| Check | Endpoint / Command | Expected Result | Timeout |
|-------|--------------------|-----------------|---------|
| Backend Health | `GET http://127.0.0.1:9186/health` | `200 OK` | 30s |
| Active Refs UI | Open `http://127.0.0.1:9186/admin/` → **Active Refs** tab | Table renders with `PROJECT` column & status badges, zero console errors | 15s |
| Unauthenticated Guard | `GET /api/kb/refs/active?projectId=<id>` (no Bearer token) | **`401 Unauthorized`** (`KB_FINALIZE_UNAUTHORIZED`) | 10s |
| Missing Project Access | Call `/api/kb/refs/active` with non-member JWT (`NEW-01`) | **`403 Forbidden`** (`KB_FINALIZE_FORBIDDEN`) | 10s |
| Empty Reconcile Guard | `POST /api/kb/refs/reconcile` with `activeRefs: []` | **`422 Unprocessable Entity`** (`KB_RECONCILE_EMPTY_REFS`) | 10s |

### 7.2 Smoke Tests (Read-Only / Dry-Run Safe on PROD)

| # | Scenario | Steps | Expected Result |
|---|----------|-------|-----------------|
| 1 | Active Refs listing | `GET /api/kb/refs/active?projectId=<id>` with Admin Bearer token | `200 OK`, returns `refs[]` excluding `ref_name IS NULL` |
| 2 | Finalize dry-run | `POST /api/kb/refs/finalize` with `{ projectId, refName, mergedInto: "main", dryRun: true }` | `200 OK`, returns `promoteCount`, `supersedeCount`, `archiveCount`, `auditId: null` (zero DB writes) |
| 3 | Personal notes untouched | Run SQL query #3 in Section 4.3 before and after dry-run | `null_ref_entries` count identical |
| 4 | Security headers | Inspect response headers on `/api/kb/refs/active` & `/admin/` | `X-Frame-Options: DENY`, `Content-Security-Policy` contains `frame-ancestors 'none'` |
| 5 | Extension pass-through | Check IDE Output channel after Reload Window | No activation errors; `ToolProxy` runs cleanly |

### 7.3 Log Verification

| Log Entry | Level | Expected | Location |
|-----------|-------|----------|----------|
| Server listening on configured port | INFO | Within 60s of startup | Backend stdout / log sink |
| No fatal schema ensure errors | ERROR | `0` occurrences | Backend stdout / log sink |
| Duplicate warning (if legacy PG rows exist) | WARN | Informational only (`warnPgDuplicates`) | Backend stdout / log sink |
| Denied finalize attempts (expected from smoke test) | WARN | `kb.ref.finalize.denied` structured JSON | Backend stdout / log sink |

### 7.4 Monitoring Dashboard Checks

- [ ] Request error rate (`5xx`) remains within baseline
- [ ] Latency on `/health` and `/api/kb/refs/active` within SLA
- [ ] No unexpected spike in `409 KB_MERGE_NOT_VERIFIED` or `403 KB_FINALIZE_FORBIDDEN`

---

## 8. Rollback Plan

### 8.1 Rollback Flow

![Rollback Flow](diagrams/rollback-flow.png)
*[Edit in draw.io](diagrams/rollback-flow.drawio)*

### 8.2 Rollback Decision Criteria

| Condition | Action |
|-----------|--------|
| `GET /health` fails after backend restart | Immediate rollback |
| Error rate increases > 5% or authz bypass (`401`/`403` missing) | Immediate rollback |
| Personal notes (`ref_name IS NULL`) unexpectedly altered | Immediate rollback + DBA restore |
| Performance degradation > 50% on retrieval endpoints | Immediate rollback |
| Minor / cosmetic legacy UI issue (e.g., `SA4E-438` `index.html` gate) | Hotfix ticket — **no rollback** |

### 8.3 Rollback Steps

| Step | Action | Command | Verification |
|------|--------|---------|--------------|
| 1 | Stop new backend process | Stop running `node dist/index.js` | Port `9186` released |
| 2 | Restore previous `backend/dist/` | `Remove-Item -Recurse backend\dist; Move-Item backend\dist.bak backend\dist` | Previous `index.js` timestamp confirmed |
| 3 | Revert extension (if client issue) | `code --install-extension <prev-vsix> --force` + Reload Window | Previous extension version active |
| 4 | Database rollback *(ONLY if data corruption)* | Restore dump created by `npm run db:backup` (DBA). **Additive DDL does NOT require `DROP COLUMN`.** | `null_ref_entries` count matches pre-deploy |
| 5 | Restart backend & verify | `cd backend && npm start` → `GET /health` | `200 OK`, smoke tests pass, error logs clean |

> **Do NOT retry deployment** after a rollback without explicit approval from SM / Release Manager and root-cause analysis.

### 8.4 Rollback Time Estimate

| Action | Estimated Time |
|--------|---------------|
| Stop & restore previous `backend/dist/` | 2 min |
| Extension rollback (if needed) | 2 min |
| Database backup restore (only if corrupt) | 10–15 min |
| Post-rollback verification | 3 min |
| **Total (code-only rollback)** | **~7 min** |
| **Total (with DB restore)** | **~20 min** |

---

## 9. Environment-Specific Notes

### 9.1 DEV
- Uses local `npm run dev` (`tsx watch src/index.ts`) and local SQLite DB.
- Keep `KB_ALLOW_CLIENT_GIT_PROMOTION=false` to mirror PROD behavior.

### 9.2 SIT
- Ephemeral Hono server (`127.0.0.1:0`) + temp SQLite (`makeTempDb()`) verified in automated E2E-API (`6/6`) and Playwright E2E-UI (`10/10`).
- Live PostgreSQL schema migration validation should target **`sa4e_db_test`** only — never `sa4e_db`.

### 9.3 UAT
- User confirmed **UAT PASS** on 2026-12-27.

### 9.4 PROD
- **Deployment Window:** Scheduled maintenance window approved by Ops / Release Manager.
- **Database Safety:** Mandatory `npm run db:backup` before restart; no destructive operations against `sa4e_db`.
- **DB Role Hardening (Optional):** Execute `REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_db_role>;` (`SEC-08`).
- **Git Release Hold:** No version bump (`extension/package.json` = `"1.56.0"`), no auto-commit, push, merge, or git tag executed in this step.

---

## 10. Appendix

### 10.1 Contacts

| Role | Name | Contact |
|------|------|---------|
| Release Manager / SM | Scrum Master Agent | Jira `SA4E-481` |
| Dev Lead | DEV Agent | Branch `SA4E-445` |
| QA Lead | QA Agent | `TEST-REPORT-SA4E-481.md` |
| Security Lead | Security Agent | `SECURITY-ASSESSMENT.md` |
| DBA / Ops | Ops Lead | `<ON-CALL PLACEHOLDER>` |

### 10.2 Related Tickets

| Ticket | Summary | Relationship |
|--------|---------|-------------|
| `SA4E-481` | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) | Main ticket |
| `SA4E-459` | Parent Epic (Done) | Parent epic |
| `SA4E-438` | Legacy Admin Portal `index.html` design gate findings | Known follow-up |

### 10.3 Diagram Index

| # | Diagram | PNG (Rendered) | Draw.io Source (Editable) |
|---|---------|----------------|---------------------------|
| 1 | Deployment Flow Pipeline — SA4E-481 (v1.56.0) | [deployment-flow.png](diagrams/deployment-flow.png) | [deployment-flow.drawio](diagrams/deployment-flow.drawio) |
| 2 | Rollback Decision & Recovery Flow — SA4E-481 (v1.56.0) | [rollback-flow.png](diagrams/rollback-flow.png) | [rollback-flow.drawio](diagrams/rollback-flow.drawio) |
