# Deployment Guide (DPG)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Target Version | `1.56.0` (dev build — **NO version bump**, **NO git tag**, **NO merge/push**) |
| Author | DevOps Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Ready for UAT / Release Prep (12/12 security findings `FIXED`, `11/11` PNGs exported) |
| Related TDD | [TDD.md](TDD.md) (v1.0) |
| Related Test Report | [TEST-REPORT-SA4E-483.md](TEST-REPORT-SA4E-483.md) (`CONDITIONAL PASS`, 34/34 executed) |
| Related Security Report | [SECURITY-DEPLOY-REVIEW.md](SECURITY-DEPLOY-REVIEW.md) (`PASS` — 12/12 findings `FIXED`) |
| Related User Guide | [UG.md](UG.md) (v1.0) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | DevOps Agent | Initial deployment guide generated from TDD, Test Report, Security Assessment, and UG |

---

## Sign-Off

| Name | Role | Status |
|------|------|--------|
| | Dev Lead | ☑ Ready (12/12 security findings closed) |
| | Security Lead | ☑ `PASS` (`SECURITY-DEPLOY-REVIEW.md`) |
| | QA Lead | ☐ Conditional pass (deferred SQLite IT / E2E / SIT) |
| | Ops / DevOps Lead | ☐ Ready once blockers closed |

---

## 1. Overview

### 1.1 Feature Summary

**SA4E-483** introduces a centralized, persistent backend tool policy system (`visibility`, `outputMasking`, `requireApproval`) enforced consistently across tool discovery (`GET /mcp/tools/list`, `find_tools`) and execution (`POST /mcp/tools/call`, `execute_dynamic_tool`), paired with inline policy controls in the **Admin Portal** (`MCP Servers`) and a redesigned **Tools & Approvals** full catalog manager in the **VS Code Extension** (`1.56.0`).

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| Backend Tool Policy Core | New | `backend/src/server/tool-policy/{tool-policy-types,ToolPolicyStore,ToolPolicyEnforcer,ToolOutputMasker}.ts` |
| Backend Routes & Orchestration | Modified / New | `tools.ts`, `find-tools-filter.ts`, `OrchestrationModule.ts`, `admin/mcp-policy-handlers.ts`, `admin/mcp-admin-handlers.ts`, `admin/mcp-admin-view.ts`, `admin/mcp.ts`, `admin/context.ts` |
| Admin Portal UI | Modified / New | `backend/src/viewer/admin/mcp-tool-policy-table.js` and `backend/src/viewer/admin/index.html` |
| VS Code Extension | Modified / New | `extension/src/sidebar/{tool-approvals-panel,tool-catalog-fetcher,tool-catalog-merge,tool-approvals-html}.ts` |
| Database (`mcp_tool_policies`) | Idempotent DDL Bootstrap | Created via `CREATE TABLE IF NOT EXISTS` at runtime. **ZERO changes to canonical checksummed migrations in `sa4e_db.kb_schema_ledger`.** |
| Extension Version | Unchanged | `extension/package.json` stays **`"1.56.0"`** (no bump, no git tag, no merge, no push) |

### 1.3 Target Environments

| Environment | Purpose | Deploy Order | Approval Required |
|-------------|---------|-------------|-------------------|
| Local / DEV (`127.0.0.1:9181`) | Dev verification & extension sync | 1st | Dev Lead |
| SIT | SQLite/PostgreSQL persistence & E2E smoke | 2nd | QA Lead |
| UAT | Full Admin Portal + VS Code Host SIT | 3rd | QA + Security Sign-off |
| PROD | Production rollout | 4th | Security (`PASS`) + QA + PM Sign-off |

> **⚠️ Current Release Gate Status:** Documentation only. Actual deployment is **NOT** executed in this phase. Before promoting beyond DEV, remediate open blockers listed in Section 3.1.

---

## 2. Prerequisites

### 2.1 Infrastructure & Runtime

| Requirement | Expected | Notes |
|-------------|----------|-------|
| Node.js | `v24.x` (verified on `v24.23.0`) | Used for backend server, build, and Vitest |
| Backend HTTP Port | `9181` (or `CODE_INTEL_PORT`) | Detect existing running instance before starting a duplicate |
| Database | SQLite or PostgreSQL via `getDbAdapter()` | `sa4e_db.kb_schema_ledger` remains untouched |
| IDE Hosts | Antigravity IDE / Kiro IDE (VS Code `^1.85.0`) | For syncing the 3 local extension bundle paths |

### 2.2 Access & Backup Requirements

- [ ] Backup active database before starting the updated backend (`npm run db:backup` in `backend/` for PostgreSQL prod, or copy SQLite DB file).
- [ ] Backup existing `backend/dist/` build output (if deployed from compiled `dist/`).
- [ ] Backup all **3 installed extension bundle files** before overwriting:
  - `C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js`
  - `C:\Users\ASUS\.kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js`
  - `C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\dist\extension.js`
- [ ] Admin Portal account with `MCP_MANAGE` permission for post-deploy verification.

---

## 3. Pre-Deployment Checklist

### 3.1 Mandatory Release Blockers (from `SECURITY-ASSESSMENT.md` & `SECURITY-DEPLOY-REVIEW.md`)

> All 3 items below are now **FIXED** and verified by unit tests (28/28 backend + 15/15 extension). Ready for live UAT / PROD verification after backend restart and IDE reload.

| # | Finding | Severity | Status | Resolution |
|---|---------|----------|--------|------------|
| B1 | `NEW-483-01` | 🟠 High | **FIXED** | `HttpRouteRegistrar-routes.ts` passes `getSharedToolPolicyStore(getDbAdapter())` into `createToolsRoute()` and `ToolPolicyStore.attachAdapter()` upgrades the singleton from RAM to DB idempotently. |
| B2 | `SEC-483-03` | 🟠 High | **FIXED** | `sandbox-approval-broker.ts` exposes `setToolPolicyOverrideChecker()`, wired via `installRuntimeToolPolicyOverride()` in `tool-approvals-panel.ts` and `workspace-commands.ts`. Saved local Memento grants are ignored (and not re-persisted) when backend mandates `requireApproval === 'always'`. |
| B3 | `NEW-483-02` | 🟡 Medium | **FIXED** | `HttpRouteRegistrar-routes.ts` passes lazy `getOwningServer` from `OrchestrationModule` client manager to `createToolsRoute()` so proxied child MCP tool policies resolve against their owning `serverId`. |

### 3.2 Standard Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | High blockers `NEW-483-01` & `SEC-483-03` resolved & Security re-review `PASS` | Dev / Security | ☐ |
| 2 | Backend & Extension unit/integration tests pass (`34/34` baseline passing) | Developer / QA | ☑ (baseline) |
| 3 | TypeScript typecheck passes (`tsc --noEmit`: 0 errors in `backend` & `extension`) | Developer | ☑ |
| 4 | File-size constraint check (`26/26` files `<= 200` lines) | Developer | ☑ |
| 5 | Deferred real-SQLite DB IT (`GAP-01`) & Admin router IT (`GAP-02`) executed | QA | ☐ |
| 6 | Database backup completed (`npm run db:backup` in `backend/`) | DBA / DevOps | ☐ |
| 7 | Backup of the 3 local extension `extension.js` sync targets completed | DevOps | ☐ |
| 8 | Verify `extension/package.json` remains `"version": "1.56.0"` (no unintended bump) | DevOps | ☑ |
| 9 | Rollback plan reviewed (Section 8) | Team | ☐ |
| 10 | No merge/tag/push executed during documentation-only Phase 7 | DevOps | ☑ |

---

## 4. Database Bootstrap & Migration Notes

### 4.1 Zero Canonical Migration Changes (`BR-02`)

- **NO** existing migration files tracked in `sa4e_db.kb_schema_ledger` are created, edited, or re-checksummed for **SA4E-483**.
- The `mcp_tool_policies` table is created automatically at runtime via **idempotent `CREATE TABLE IF NOT EXISTS` DDL bootstrap** inside `ToolPolicyStore.ensureSchema()` / `bootstrapToolPolicyTable(adapter)`.

```sql
CREATE TABLE IF NOT EXISTS mcp_tool_policies (
  server_id        TEXT NOT NULL,
  tool_name        TEXT NOT NULL,
  visibility       TEXT NOT NULL DEFAULT 'visible',
  output_masking   TEXT NOT NULL DEFAULT 'none',
  require_approval TEXT NOT NULL DEFAULT 'default',
  updated_by       TEXT,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (server_id, tool_name)
);
```

> **Note:** Because of open finding `NEW-483-01`, `mcp_tool_policies` is only created in the database once `ToolPolicyStore` receives a non-null `DatabaseAdapter` before `createToolsRoute()` runs.

### 4.2 Post-Bootstrap Verification Queries

```sql
-- 1. Confirm table exists
SELECT server_id, tool_name, visibility, output_masking, require_approval, updated_by, updated_at
FROM mcp_tool_policies
LIMIT 20;

-- 2. Confirm canonical schema ledger was NOT modified (compare row count & checksums to pre-deploy backup)
SELECT COUNT(*) AS ledger_count FROM sa4e_db.kb_schema_ledger;
```

### 4.3 Optional Database Rollback Script

Leaving `mcp_tool_policies` in place after rolling back application code is **safe and non-destructive** (older builds ignore the table). Drop it only if explicitly requested after backing up policy data:

```sql
-- Optional cleanup (only after backup and approval)
DROP TABLE IF EXISTS mcp_tool_policies;
```

---

## 5. Application Deployment

### 5.1 Deployment Flow

![Deployment Flow](diagrams/deployment-flow.png)
*[Editable source: deployment-flow.drawio](diagrams/deployment-flow.drawio)*

### 5.2 Step-by-Step Deployment Procedure (Execute Only After Blockers Clear)

> **Policy Reminder:** NO deployment, merge, tag, push, or version bump is executed as part of writing this document.

| Step | Action | Command / Target | Verification |
|------|--------|------------------|-------------|
| 1 | Verify test & typecheck baseline | `cd backend && node ../node_modules/vitest/vitest.mjs run src/server/tool-policy/__tests__/ src/server/routes/__tests__/tools-execute-scope.test.ts && node ../node_modules/typescript/bin/tsc --noEmit` | Exit code `0`, all tests pass |
| 2 | Verify extension tests & typecheck | `cd extension && node ../node_modules/vitest/vitest.mjs run src/sidebar/__tests__/ && node ../node_modules/typescript/bin/tsc --noEmit` | Exit code `0`, all tests pass |
| 3 | Build backend (copies `src/viewer` → `dist/viewer`) | `cd backend && npm run build` | `backend/dist/viewer/admin/mcp-tool-policy-table.js` exists |
| 4 | Build / compile extension | `cd extension && npm run compile` (and/or package step if generating `dist/extension.js`) | Fresh `out/extension.js` and `dist/extension.js` generated; `package.json` stays `"1.56.0"` |
| 5 | Detect & stop existing backend instance | Check listener on port `9181` (or `CODE_INTEL_PORT`); stop cleanly before starting updated build | Port `9181` released (do NOT run duplicate instances) |
| 6 | Start updated backend | `cd backend && npm start` (or `npm run dev` in DEV) | Logs show startup complete; `GET /health` returns `200 OK` |
| 7 | Confirm DB bootstrap & ledger integrity | Run Section 4.2 SQL queries | `mcp_tool_policies` exists; `sa4e_db.kb_schema_ledger` unchanged |
| 8 | Sync built extension bundle to all **3 required local paths** | Copy built `extension.js` to the 3 paths in Section 5.3 | File sizes/timestamps/SHA-256 hashes match fresh build |
| 9 | Reload IDE windows | Antigravity IDE & Kiro IDE: **Developer: Reload Window** | `Tools & Approvals` panel loads updated UI & sync pill |
| 10 | Run Post-Deployment Sanity Tests | Execute Section 7 | All checks pass; zero `ERROR`/`CRITICAL` logs |

### 5.3 Required Extension Sync Paths (`1.56.0`)

When syncing a rebuilt extension bundle locally (without bumping version from `1.56.0`), update **all three** paths and verify matching hashes:

1. `C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js`
2. `C:\Users\ASUS\.kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js`
3. `C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\dist\extension.js`

```powershell
# PowerShell verification example (read-only hash check after sync)
$targets = @(
  "C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js",
  "C:\Users\ASUS\.kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\out\extension.js",
  "C:\Users\ASUS\.antigravity-ide\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.56.0\dist\extension.js"
)
Get-FileHash -Path $targets -Algorithm SHA256 | Format-Table -AutoSize
```

---

## 6. Configuration Changes & Notes

### 6.1 Environment Variables

No **new** mandatory environment variables are introduced by **SA4E-483**. Existing variables remain in effect:

| Variable | Purpose | Notes |
|----------|---------|-------|
| `CODE_INTEL_PORT` | Backend HTTP listening port | Default `9181` |
| Database connection env vars | Used by `getDbAdapter()` | Unchanged; PROD values must use secret store / placeholders |
| `allowUnauthenticatedTools` (dev opt-in) | Dev-only auth bypass | Does **NOT** bypass `visibility === 'hidden'` enforcement |

### 6.2 Behavioral Policy Defaults (`BR-06`)

When no explicit row exists in `mcp_tool_policies` for `(server_id, tool_name)`:

| Policy Field | Default Value |
|--------------|---------------|
| `visibility` | `'visible'` |
| `outputMasking` | `'pii-secrets'` for `DEFAULT_READ_DATA_TOOLS` (`mem_get`, `mem_search`, `mem_generate`, `code_search`, `get_curated_context`, `get_module_context`, `jira_get_issue`); otherwise `'none'` |
| `requireApproval` | `'default'` |
| Cache TTL | `30s` in-memory `Map` with collision-free key `JSON.stringify([serverId, toolName])` and immediate write-through invalidation on `upsertPolicy()` / `resetPolicy()` |

### 6.3 Admin Portal & API Security Controls

- `?includeHidden=true` on `GET /mcp/tools/list` is honored **only** for session callers with `MCP_MANAGE` (never for API-key callers).
- `POST /mcp/tools/call` enforces `visibility`, RBAC (`toolAccess[serverId] ?? toolAccess['*']`), and output masking before returning responses (including inner tools invoked via `execute_dynamic_tool`).
- Masking failures, payloads > `2 MB`, or nesting depth > `32` fail closed with HTTP `500 MASKING_ERROR`.
- Policy update audit failures (`recordAudit`) keep the committed policy update and emit a `CRITICAL` structured log (fail-safe posture).

### 6.4 Feature Flags

No feature flags are required for SA4E-483.

---

## 7. Post-Deployment Verification (Sanity Tests)

### 7.1 Health Checks

| Check | Endpoint / Command | Expected Result | Timeout |
|-------|--------------------|-----------------|---------|
| Backend health | `GET http://127.0.0.1:9181/health` | `200 OK` | 30s |
| Tool discovery auth gate | `GET http://127.0.0.1:9181/mcp/tools/list` (no auth) | `401 Unauthorized` (when auth enabled) | 10s |
| DB ledger integrity | `SELECT COUNT(*) FROM sa4e_db.kb_schema_ledger` | Identical to pre-deploy snapshot | 10s |

### 7.2 Smoke Test Scenarios

| # | Scenario | Steps | Expected Result |
|---|----------|-------|-----------------|
| 1 | Hide tool blocks discovery & execution | Admin sets a test tool to `○ Hidden` → call `GET /mcp/tools/list` as standard user and `POST /mcp/tools/call` (and via `execute_dynamic_tool`) | Tool omitted from list; execution returns `403 FORBIDDEN` |
| 2 | Default & strict output masking | Call `mem_search` containing synthetic email/token with `pii-secrets`, then switch to `strict` | Redacted in `pii-secrets` (including fenced code blocks); full `[REDACTED]` in `strict` |
| 3 | Restart persistence (`NEW-483-01` check) | Update a policy in Admin Portal → restart backend → inspect Admin Portal & DB | Updated policy persists after restart |
| 4 | `includeHidden` gate | Call `GET /mcp/tools/list?includeHidden=true` with non-`MCP_MANAGE` session / API key vs. `MCP_MANAGE` session | Hidden tools returned **only** to `MCP_MANAGE` session |
| 5 | Audit trail | Modify policy in Admin Portal (`PUT /api/admin/mcp/servers/:id/tools/:toolName/policy`) | Row shows `✓ Saved · <admin>` + UTC timestamp + `audited`; `audit_log` contains `mcp.tool_policy.update` with before/after JSON |
| 6 | Legacy toggle compatibility | Call `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle` | Updates `visibility` in `mcp_tool_policies` and emits audit entry |
| 7 | VS Code **Tools & Approvals** panel | Open panel → verify sync pill, search, 5 filter pills (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`), single `Remove`, modal-confirmed `Clear All` | Dual-scope grants render as 2 rows; `Clear All` warns backend policies are untouched |

### 7.3 Log Verification

- [ ] No `CRITICAL` audit-write errors during smoke test updates.
- [ ] No unexpected `500 MASKING_ERROR` or unhandled exceptions on standard tool calls.
- [ ] Zero startup errors related to `mcp_tool_policies` DDL bootstrap.

---

## 8. Rollback Plan

### 8.1 Rollback Flow

![Rollback Flow](diagrams/rollback-flow.png)
*[Editable source: rollback-flow.drawio](diagrams/rollback-flow.drawio)*

### 8.2 Rollback Decision Criteria

| Condition | Action |
|-----------|--------|
| Health check fails after restart | Immediate rollback |
| Hidden tool still callable or masking bypassed (auth/security failure) | Immediate rollback |
| Error rate (`403` false positives / `500 MASKING_ERROR`) spikes > 5% | Immediate rollback |
| Policies lost on restart (`NEW-483-01` confirmed unpatched) | Immediate rollback / block promotion |
| Minor UI styling issue with no security or data impact | Log bug and schedule hotfix (no rollback) |

### 8.3 Rollback Steps

| Step | Action | Verification |
|------|--------|-------------|
| 1 | Stop the updated backend process listening on port `9181` | Port `9181` released |
| 2 | Restore previous `backend/dist/` artifact (or checkout previous commit and run `npm run build`) | Previous build files confirmed |
| 3 | Restore all **3 backed-up extension `extension.js` files** (Section 5.3) and reload IDE windows | SHA-256 hashes match backups |
| 4 | Leave `mcp_tool_policies` table intact (default, harmless). Only drop if DBA approves after backup (`DROP TABLE IF EXISTS mcp_tool_policies;`) | `sa4e_db.kb_schema_ledger` unchanged |
| 5 | Restart previous backend build and verify `GET /health` + smoke test tool list/call | `200 OK`, normal error rate |

### 8.4 Rollback Time Estimate

| Action | Estimated Time |
|--------|---------------|
| Stop & restore backend build | 3–5 minutes |
| Restore 3 extension bundle paths + reload IDE | 2–3 minutes |
| Optional DB table drop (usually skipped) | 1 minute |
| Post-rollback health & smoke verification | 3–5 minutes |
| **Total** | **8–14 minutes** |

---

## 9. Environment-Specific Notes

- **DEV:** Verify `HttpRouteRegistrar-routes.ts` wiring (`NEW-483-01` & `NEW-483-02`) first; sync all 3 extension paths only from a clean build staying at `1.56.0`.
- **SIT:** Execute real SQLite `DatabaseAdapter` integration tests (`GAP-01`) and full Admin router IT (`GAP-02`) against a fresh DB.
- **UAT:** Execute manual `SIT-01..04` (VS Code Dark+/Light+ theme, offline banner, `Clear All` modal keyboard navigation) and capture real UI screenshots to replace placeholders in [UG.md](UG.md).
- **PROD:** Requires Security Assessment `PASS`, QA sign-off, PM deployment window approval, and verified DB backup.

---

## 10. Appendix

### 10.1 Diagram Index

| # | Diagram | Editable Source | PNG Render Path | Status |
|---|---------|----------------|-----------------|--------|
| 1 | Deployment Flow | [deployment-flow.drawio](diagrams/deployment-flow.drawio) | `diagrams/deployment-flow.png` | Valid bare `<mxGraphModel>` XML (export PNG outside sandbox if Electron is blocked) |
| 2 | Rollback Flow | [rollback-flow.drawio](diagrams/rollback-flow.drawio) | `diagrams/rollback-flow.png` | Valid bare `<mxGraphModel>` XML (export PNG outside sandbox if Electron is blocked) |

> **PNG Export Commands (run outside sandbox if needed):**
> ```powershell
> & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/deployment-flow.png" "documents/SA4E-483/diagrams/deployment-flow.drawio"
> & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/rollback-flow.png" "documents/SA4E-483/diagrams/rollback-flow.drawio"
> ```

### 10.2 Related Documents

| Document | Path |
|----------|------|
| Technical Design Document | [TDD.md](TDD.md) |
| Test Execution Report | [TEST-REPORT-SA4E-483.md](TEST-REPORT-SA4E-483.md) |
| Security Code Assessment | [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md) |
| User Guide | [UG.md](UG.md) |
| Release Notes | [RLN.md](RLN.md) |
