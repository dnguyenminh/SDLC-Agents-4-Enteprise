# Release Notes (RLN)

## SDLC-Agents-4-Enterprise — SA4E-481: Isolate Code & Document RAG Indexing by Git Branch / Worktree (`ref_name`)

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | **`1.56.0`** *(unchanged — `extension/package.json` kept at `"1.56.0"`)* |
| Release Date | 2026-12-27 |
| Jira Ticket | SA4E-481 (Parent Epic: SA4E-459) |
| Branch | `SA4E-445` *(no auto-merge / no git tag in this step)* |
| Environment | DEV / SIT / UAT (PASS) → Ready for PROD |
| Artifact | `backend/dist/` + `extension/sdlc-agents-4-enterprise-1.56.0.vsix` (10.19 MB, 699 files) |
| Author | DevOps Agent |
| Status | Ready for Release (UAT PASS Confirmed) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.56.0 | 2026-12-27 | DevOps Agent | Initial Release Notes for SA4E-481 with verified QA, E2E, and security remediation evidence |

---

## 1. What's New

### 1.1 Feature Summary

Teams working across parallel git branches or worktrees can now index code and documentation into the Knowledge Base **without overwriting or leaking context between branches**. Each branch keeps its own isolated `WORKSPACE` memory until it is merged and finalized into the project's `PROJECT` baseline. Legacy personal notes and unbranched documents remain completely untouched and continue to appear as fallback context when needed.

### 1.2 User-Facing Changes

| # | Change | Description | Impact |
|---|--------|-------------|--------|
| 1 | Branch / Worktree Isolation | Knowledge entries, chunks, and RAG searches automatically scope to the active git branch (`ref_name`) across both VS Code/Kiro extension and backend tools. | High |
| 2 | Safe Default `WORKSPACE` Scope | Indexing on a feature branch defaults to `WORKSPACE` scope; direct writes to `SHARED` are blocked to prevent accidental cross-project leaks. | High |
| 3 | Explicit Fallback to Legacy Notes | Searches check the active branch first, then explicitly fall back to legacy/personal entries (`ref_name IS NULL`) without leaking other branches or other users' private notes. | High |
| 4 | Admin Portal **Active Refs** Tab | New **Active Refs** screen (`{basePath}/admin/`) lists active branches with `WORKSPACE` / `PROJECT` counts and merge verification status badges. | Medium |
| 5 | Mandatory **Promote & Clean** Confirm Dialog | Admins and branch owners can preview impact (`dryRun: true`) and promote merged branch knowledge to `PROJECT` scope, archive leftover rows, and queue obsolete snapshots for cleanup. | High |
| 6 | Automatic IDE Branch Pass-Through | The VS Code / Kiro extension automatically detects the active git branch (with a 2s timeout) and passes optional `ref_name` to memory tools without manual input. | Medium |

---

## 2. Technical Changes

### 2.1 API Changes

| Type | Endpoint / Tool | Method | Description |
|------|-----------------|--------|-------------|
| New | `/api/kb/refs/finalize` | `POST` | Single idempotent finalize endpoint (triggers: `ci`, `extension`, `reconcile`, `admin-ui`). Supports `dryRun`, `Idempotency-Key`, RBAC/ownership checks, 3-tier merge verification, and best-effort `runSnapshotRetention()`. |
| New | `/api/kb/refs/active` | `GET` | Lists active non-NULL refs for a project with `workspaceEntryCount`, `projectEntryCount`, `archivedCount`, `owner`, and `mergeVerificationStatus`. |
| New | `/api/kb/refs/reconcile` | `POST` | Batch reconciliation endpoint with `422 KB_RECONCILE_EMPTY_REFS` guard and `MAX_RECONCILE_BATCH = 50`. |
| Modified | `mem_ingest`, `mem_ingest_file`, `kb_batch_index` | MCP Tool | Accept optional `ref_name`; default to `WORKSPACE` on feature branches; reject direct `scope = 'SHARED'` (`400 KB_DIRECT_SHARED_INGEST_FORBIDDEN`). |
| Modified | `mem_search`, `mem_generate` | MCP Tool | Propagate `ref_name` across **Legacy, Hybrid (3-leg), and CRAG** retrieval paths; return `refFallbackUsed`. |

### 2.2 Database Changes (Additive, Boot-Time Idempotent)

| Type | Object | Description |
|------|--------|-------------|
| New Columns | `knowledge_entries.ref_name`, `knowledge_entries.archived_at` | Nullable additive columns (PG + SQLite) ensured at boot via `ensureRefIsolationSchema()`. |
| New Column | `knowledge_chunk.ref_name` | Branch isolation column with index `idx_kc_project_ref` (Migration 010 parity). |
| New Column | `repository.repo_key` | Deterministic SHA-256 repo key with unique index `uq_repository_project_repo_key` for worktree deduplication. |
| New Indexes | `idx_ke_project_ref`, `uq_ke_proj_ref_source` (PG) | Fast branch-scoped lookups and PG 12–16+ compatible `COALESCE` NULL-safe unique index. |
| New Table | `kb_ref_finalize_audit` | Append-only audit table with immutability triggers (`trg_krfa_immutable` PG / `trg_krfa_no_update`, `trg_krfa_no_delete` SQLite) and `uq_krfa_idempotency_key`. |

### 2.3 Configuration Changes

| Variable | Change Type | Description |
|----------|-------------|-------------|
| `KB_ALLOW_CLIENT_GIT_PROMOTION` | New (default `false`) | Controls whether non-admin callers may use Tier-2 `client-git` ancestor evidence (`SEC-01`). |
| `KB_DEFAULT_BRANCHES` | New (default `main,master`) | Default/release branches eligible for `PROJECT` scope. |
| `KB_REF_GRACE_PERIOD_DAYS` | New (default `7`) | Retention grace window before archived `WORKSPACE` rows (`ref_name IS NOT NULL`) are purged. |
| `KB_GIT_REMOTE_TIMEOUT_MS` | New (default `5000`) | Tier-1 Git Remote API verification timeout in milliseconds. |
| `KB_RECONCILE_MAX_BATCH` | New (default `50`) | Maximum candidate refs evaluated per `/reconcile` call. |

### 2.4 Security Hardening Included

| ID | Severity | Status | Summary |
|----|----------|--------|---------|
| `SEC-01` | High | ✅ Closed | DB-derived owner/multi-owner/orphan finalize authz; Tier-2 freshness check + `KB_ALLOW_CLIENT_GIT_PROMOTION=false` default. |
| `SEC-04` | High | ✅ Closed | Strict `scope`, `ref_name IS NOT NULL`, and `archived_at` predicates protect personal notes (`ref_name IS NULL`) from supersede/archive/purge. |
| `SEC-05` | Medium | ✅ Closed | Propagated `ref_name` isolation and explicit `NULL` fallback into **Hybrid** and **CRAG** retrieval legs (68/68 backend tests PASS incl. 5 new Hybrid/CRAG tests). |
| `SEC-11` | High | ✅ Closed | Secret/PII masking via `getGovernedMasker().maskForStorage()` before `WORKSPACE → PROJECT` promotion + case-insensitive direct `SHARED` ingest rejection. |
| `NEW-01` | High | ✅ Closed | Fixed fail-open `assertProjectAccess()` — missing/empty `actor.projectIds` now denies access (`403 Forbidden`). |
| `NEW-02` | Medium | ✅ Closed | Restricted CI finalize tokens (`KB_REF_FINALIZE_CI`) to Tier-1 `git-remote` merge verification only. |
| `NEW-03` | Medium | ✅ Closed | Preserved route-level CSP (`frame-ancestors 'none'`) in global `securityHeaders` middleware. |
| `NEW-06` | Low | ✅ Closed | Hardened git command invocations (`--` / `--end-of-options`) and idempotency/authz ordering. |

### 2.5 Infrastructure & Code Quality Notes

- **Read-Only Preserved:** `backend/src/engine/db/snapshot-retention.ts` (commit `8ddf70d2`) was **not modified** — wired strictly as a best-effort post-commit hook.
- **File Size Compliance:** 100% of SA4E-481 TypeScript files comply with the ≤ 200 lines/file limit.
- **Clean Build:** Backend `tsc` exit 0 (0 errors) with `dist/viewer` and parser grammars copied.

---

## 3. Bug Fixes

| # | Area | Summary | Severity |
|---|------|---------|----------|
| 1 | `ref-finalize-service.ts` | Fixed idempotency replay bug (`+2/-1` lines) discovered during Phase 5c integration testing so repeated `Idempotency-Key` requests replay cleanly without conflict. | Major |
| 2 | `migrations-handlers-backup.ts` | Resolved pre-existing `BACKUP_DELETE` TypeScript build error so clean `npm run build` (`tsc`) exits `0` with zero errors (29/29 audit & migration tests verified). | Major |

---

## 4. Known Issues & Limitations

| # | Issue | Impact | Workaround | Target Fix |
|---|-------|--------|------------|------------|
| 1 | Legacy Admin Portal `index.html` design gate (`run_1798317473320_2ir1gw6o`, score `0.5`) | Pre-existing host HTML issues outside SA4E-481 scope (`A3` fixed at line 80 during Phase 5b). | Tracked and justified per UI Design Gate policy; no functional impact on Active Refs tab. | `SA4E-438` |
| 2 | Optional PROD DB role hardening (`SEC-08`) | App-level triggers already block `UPDATE`/`DELETE` on `kb_ref_finalize_audit`; DBA `REVOKE` recommended for defense-in-depth. | Run `REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_db_role>;` during PROD window (DPG §4.3). | Ops Window |
| 3 | Low residual polish (`NEW-04`, `NEW-05`) | `/reconcile` body cap/rate limiting and `new URL()` validation for `prUrl` remain backlog enhancements. | Existing `activeRefs` cap (`1,000`), `16 KB` `/finalize` cap, and `rel="noopener noreferrer"` mitigate risk. | Backlog |

---

## 5. Dependencies

### 5.1 Pre-requisite Releases

| Release / Commit | Version | Status | Required Before |
|------------------|---------|--------|-----------------|
| `snapshot-retention.ts` (`8ddf70d2`) | Present on `SA4E-445` | Available (read-only) | This release |
| `WORKSPACE` scope transition (`33c37690`) | Present on `SA4E-445` | Available | This release |

### 5.2 External System Changes

No external system changes are required. Tier-1 Git Remote API verification is optional and degrades gracefully to configured manual/admin verification when unconfigured.

---

## 6. Migration Notes

### 6.1 Data Migration

| Migration | Description | Automated | Estimated Time |
|-----------|-------------|-----------|----------------|
| `ensureRefIsolationSchema()` | Boot-time additive DDL for `ref_name`, `archived_at`, `repo_key`, `kb_ref_finalize_audit`, and indexes on both SQLite and PostgreSQL | Yes (at backend startup) | < 10s |

### 6.2 Breaking Changes

**No breaking changes in this release. Fully backward compatible.**

### 6.3 Backward Compatibility

- Existing MCP callers and REST clients that omit `ref_name` continue working identically.
- Existing `knowledge_entries` rows (`ref_name IS NULL`) remain untouched and protected from finalize, archive, and grace-period cleanup operations.
- Rolling back backend code does **not** require dropping any added columns or tables.

---

## 7. Testing Summary

| Test Level | Result | Details |
|------------|--------|---------|
| Backend Clean Build (`tsc`) | ✅ PASS | Exit `0` (0 errors); assets copied (`dist/viewer`, grammars) |
| Extension VSIX Package | ✅ PASS | `extension/sdlc-agents-4-enterprise-1.56.0.vsix` (10.19 MB, 699 files) |
| Backend Automated + Security Tests | ✅ **68/68 PASS** | Includes PBT/UT/IT/API, `BACKUP_DELETE`, `SEC-05` Hybrid/CRAG (5 new tests), `NEW-01/02/03/06` |
| Extension Tests & Boundary Gate | ✅ **11/11 PASS** | `git-ref-resolver` (7/7) + `module-boundaries.gate` (4/4) |
| QA Total Automated | ✅ **84/84 PASS** | Per `STATUS.json` (`TEST-REPORT-SA4E-481.md` baseline 33/33 + security/hybrid/backup re-tests) |
| Playwright E2E-UI | ✅ **10/10 PASS** | Admin Portal Active Refs & Mandatory Confirm Dialog (ephemeral Hono + temp SQLite) |
| Live HTTP E2E-API | ✅ **6/6 PASS** | Real TCP HTTP assertions (`401`/`403`/`409`/`422`, `dryRun: true`) |
| UAT (Human Gate) | ✅ **PASS** | Confirmed by User on 2026-12-27 |

### Defect & Security Summary

| Category | Found | Fixed | Open / Deferred |
|----------|-------|-------|-----------------|
| High Security Findings (`SEC-01/04/11`, `NEW-01`) | 4 | 4 | 0 |
| Medium Security Findings (`SEC-05`, `NEW-02/03`) | 3 | 3 | 0 |
| Functional Bugs (`idempotency replay`, `BACKUP_DELETE`) | 2 | 2 | 0 |
| Legacy / Deferred Follow-Ups | 3 | 0 | `SA4E-438` (legacy UI gate), `NEW-04/05` (Low polish) |

---

## 8. Deployment Instructions

See full step-by-step runbook: `DPG-v1.56.0-SA4E-481.docx` (`documents/SA4E-481/DPG.md`).

### Quick Reference

| Step | Action | Estimated Time |
|------|--------|---------------|
| 1 | Backup PROD DB (`cd backend && npm run db:backup`) | 2 min |
| 2 | Build & restart backend (`backend/dist/` + boot-time `ensureRefIsolationSchema()`) | 3 min |
| 3 | Install `sdlc-agents-4-enterprise-1.56.0.vsix` + Reload Window | 1 min |
| 4 | Sanity checks (`/health`, `/admin/`, `dryRun: true`, `401`/`403`/`422`, `ref_name IS NULL` check) | 3 min |
| **Total** | | **~9 min** |

---

## 9. Rollback Plan

See full rollback runbook and flowchart: `DPG-v1.56.0-SA4E-481.docx` (`documents/SA4E-481/DPG.md` Section 8).

**Rollback Decision Criteria:**
- `GET /health` fails after backend restart
- Error rate increases > 5% or authz guard (`401`/`403`) fails
- Legacy personal notes (`ref_name IS NULL`) unexpectedly modified
- Retrieval latency degrades > 50%

**Estimated Rollback Time:** ~7 min (code-only; additive DDL needs no `DROP COLUMN`) / ~20 min (if DB restore is needed).

---

## 10. Contacts

| Role | Name | Contact | Responsibility |
|------|------|---------|---------------|
| Release Manager | Scrum Master Agent | Jira `SA4E-481` | Release coordination |
| Dev Lead | DEV Agent | Branch `SA4E-445` | Code & build |
| QA Lead | QA Agent | `TEST-REPORT-SA4E-481.md` | Test sign-off |
| Security Lead | Security Agent | `SECURITY-ASSESSMENT.md` | Security sign-off |
| DevOps | DevOps Agent | `DPG.md` / `RLN.md` | Deployment & runbook |

---

## 11. Approval

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Dev Lead | | 2026-12-27 | ☑ Verified |
| QA Lead | | 2026-12-27 | ☑ Verified |
| Security Lead | | 2026-12-27 | ☑ Approved |
| Business Owner / User | | 2026-12-27 | ☑ UAT PASS |
| Release Manager | | | ☐ Final PROD release sign-off |
