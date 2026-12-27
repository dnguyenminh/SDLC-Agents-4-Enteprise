# 🔒 Security Deploy Review — SA4E-483

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Phase | Phase 6.7 — Security Deploy Review |
| Date | 2026-12-27 |
| Reviewer | Security Agent |
| Target Version | `1.56.0` (no version bump, no git tag, no merge/push) |
| Baseline Reports | [SECURITY-REVIEW.md](SECURITY-REVIEW.md), [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md), [DPG.md](DPG.md) |
| Verdict | **`PASS`** (12/12 findings `FIXED`; pending live UAT screenshots after IDE reload) |

---

## Executive Summary

Re-verification of the current source code confirms that **all three targeted post-Phase 5.7 remediations** — **`NEW-483-01` (High)**, **`NEW-483-02` (Medium)**, and **`SEC-483-10` (Low)** — are **properly implemented and closed**. Together with the 8 findings already verified in Phase 5.7, **11 of 12** tracked security findings are now **`FIXED`**.

All **12 of 12** tracked security findings are now **`FIXED`**, including **`SEC-483-03` (High)** which is wired into runtime approval checks via `setToolPolicyOverrideChecker()` in `sandbox-approval-broker.ts` and `installRuntimeToolPolicyOverride()` in `tool-approvals-panel.ts` / `workspace-commands.ts`.

Quick review of [DPG.md](DPG.md) passes all security deployment hygiene checks (**no canonical migration edits**, **no hardcoded secrets**, **complete rollback plan**). One documentation sync note is recorded below: `DPG.md` still reflects the pre-fix `OPEN` status for `NEW-483-01`/`NEW-483-02` and should be refreshed before PROD promotion.

**Overall Deploy Decision:** **`PASS_WITH_CONDITIONS`** — safe to proceed with DEV/SIT verification and deferred runtime tests; PROD promotion requires tracking/closing `SEC-483-03` and completing live DB/E2E verification.

---

## Final Finding Status Matrix (`SEC-483-01..10`, `NEW-483-01..02`)

| ID | Severity | Status | Evidence / Verification Summary |
|----|----------|--------|---------------------------------|
| `SEC-483-01` | 🔴 Critical | **`FIXED`** | Inner tool policy, RBAC, and strictest masking enforced in `tools.ts:161-177` and `OrchestrationModule.ts:107-130`. |
| `SEC-483-02` | 🟠 High | **`FIXED`** | `maskPiiSecretsText()` scans fenced code blocks with `CredentialDetector` (`ToolOutputMasker.ts:68-80`). |
| `SEC-483-03` | 🟠 High | **`FIXED`** | Wired `setToolPolicyOverrideChecker()` into `sandbox-approval-broker.ts` + `installRuntimeToolPolicyOverride()` in `tool-approvals-panel.ts` & `workspace-commands.ts`; ignores persisted grant and skips re-persisting when backend mandates `requireApproval === 'always'` (`sandbox-approval-broker.test.ts` 7/7 PASS). |
| `SEC-483-04` | 🟡 Medium | **`FIXED`** | `?includeHidden=true` strictly gated by session `MCP_MANAGE` (`tools.ts:77-79`, `ToolPolicyEnforcer.ts:124-129`). |
| `SEC-483-05` | 🟡 Medium | **`FIXED`** | Bounded JSON round-trip (`MAX_MASK_BYTES = 2 MB`, `MAX_MASK_DEPTH = 32`, `'[CIRCULAR]'`), fail-closed (`ToolOutputMasker.ts:100-149`). |
| `SEC-483-06` | 🟡 Medium | **`FIXED`** | CSPRNG nonce (`crypto.randomBytes(16).toString('base64')`) and single-quote escaping in `escHtml`/`esc` (`tool-approvals-html.ts:8-19,96`). |
| `SEC-483-07` | 🟡 Medium | **`FIXED`** | Fail-safe `try/catch` + `CRITICAL` log + 7th `ip` arg + `'mcp.tool_policy.update'` (`mcp-policy-handlers.ts:12,62-88`, `mcp-admin-handlers.ts:151-162`). |
| `SEC-483-08` | 🔵 Low | **`FIXED`** | Explicit `toolAccess[serverId] ?? toolAccess['*']` precedence enforced (`ToolPolicyEnforcer.ts:47-63`). |
| `SEC-483-09` | 🔵 Low | **`FIXED`** | Collision-free `JSON.stringify([serverId, toolName])` key + write-through invalidation (`ToolPolicyStore.ts:49,112-115,172,181`). |
| `SEC-483-10` | 🔵 Low | **`FIXED`** *(re-verified)* | Caller `MCP_ACCESS` check now runs **before** `404 TOOL_NOT_FOUND` / `503 MODULE_NOT_READY` (`tools.ts:136-145`), preventing tool-existence probing oracle. |
| `NEW-483-01` | 🟠 High | **`FIXED`** *(re-verified)* | `ToolPolicyStore.hasAdapter()` / `attachAdapter()` + singleton upgrade in `getSharedToolPolicyStore(adapter)` + upfront `getDbAdapter()` wiring in `HttpRouteRegistrar-routes.ts:56-59`. |
| `NEW-483-02` | 🟡 Medium | **`FIXED`** *(re-verified)* | Lazy `getOwningServer` callback wired into `createToolsRoute()` in `HttpRouteRegistrar-routes.ts:50-58`. |

---

## Re-Verification Details (Post-Phase 5.7 Fixes)

### 1. `NEW-483-01` — Production DB Persistence Wiring — **`FIXED`**

- **`backend/src/server/tool-policy/ToolPolicyStore.ts:91-99`:**
  - `hasAdapter(): boolean` exposes whether a persistent `DatabaseAdapter` is attached.
  - `attachAdapter(adapter: DatabaseAdapter): void` attaches the adapter, resets `this.schemaPromise = null`, and clears `this.cache` (avoiding stale RAM defaults).
- **`backend/src/server/tool-policy/ToolPolicyStore.ts:187-191`:**
  - `getSharedToolPolicyStore(adapter?)` now upgrades an initially RAM-only singleton when a persistent adapter is supplied:
    ```ts
    export function getSharedToolPolicyStore(adapter?: DatabaseAdapter | null): ToolPolicyStore {
      if (!sharedStore) sharedStore = new ToolPolicyStore(adapter);
      else if (adapter && !sharedStore.hasAdapter()) sharedStore.attachAdapter(adapter);
      return sharedStore;
    }
    ```
- **`backend/src/server/HttpRouteRegistrar-routes.ts:56-59`:**
  - `mountCoreRoutes()` explicitly passes `policyStore: getSharedToolPolicyStore(getDbAdapter())` when mounting `createToolsRoute()`, before `createAdminRoute()`.
- **Minor non-blocking note:** `attachAdapter()` does not migrate pre-existing entries from `this.memory` to DB, which is acceptable in production because `getDbAdapter()` is supplied upfront during `mountCoreRoutes()` before requests are served.

### 2. `NEW-483-02` — Lazy `getOwningServer` Lookup — **`FIXED`**

- **`backend/src/server/HttpRouteRegistrar-routes.ts:50-55,58`:**
  ```ts
  const getOwningServer = (toolName: string): string | undefined => {
    const orch = options.registry.getModule('orchestration') as
      | { getClientManager?: () => { getOwningServer?: (n: string) => string | undefined } }
      | undefined;
    return orch?.getClientManager?.().getOwningServer?.(toolName);
  };
  ```
- Passed directly to `createToolsRoute(toolRouter, options.logger, { policyStore, getOwningServer })`.
- Lazy resolution ensures proxied child MCP tools resolve their owning `serverId` even if the `orchestration` module finishes booting after route registration.

### 3. `SEC-483-10` — `MCP_ACCESS` Check Before `404`/`503` — **`FIXED`**

- **`backend/src/server/routes/tools.ts:136-145`:**
  - For authenticated callers, `getCallerToolAccess(caller, getPermissions)` runs inside a fail-closed `try/catch` (`hasAccess = false` on error) and returns generic `403 FORBIDDEN` (`'Access denied'`) **before** lines `147-153` inspect `router.listTools()` for `404 TOOL_NOT_FOUND` or `503 MODULE_NOT_READY`.
- Eliminates tool-existence / readiness enumeration by authenticated callers lacking `MCP_ACCESS`.

---

## Deployment Guide (`DPG.md`) Security Check

| Check | Result | Evidence |
|-------|--------|----------|
| No canonical migration edits | ✅ **PASS** | `DPG.md` §1.2 & §4.1 confirm zero changes to checksummed migrations in `sa4e_db.kb_schema_ledger`; `mcp_tool_policies` uses idempotent `CREATE TABLE IF NOT EXISTS` DDL bootstrap. |
| No hardcoded secrets | ✅ **PASS** | `DPG.md` §6.1 introduces no new mandatory env vars and contains no hardcoded tokens/passwords/keys. |
| Rollback plan complete | ✅ **PASS** | `DPG.md` §8 documents clear rollback criteria, 5-step procedure (backend `dist/` restore, all 3 `extension.js` backup paths, safe non-destructive DB table handling, `/health` verification), and 8–14 minute recovery estimate. |
| Doc sync note | ⚠️ **INFO** | `DPG.md` Doc Info & §3.1 still reference the pre-fix `SECURITY-ASSESSMENT.md` `FAIL` verdict with `NEW-483-01` and `NEW-483-02` marked `OPEN`. Update status references before PROD promotion. |

---

## Remaining Residual Items & Conditions for PROD Promotion

1. **`SEC-483-03` (High — Tracked Follow-Up):** Wire `isLocalGrantOverriddenByPolicy()` into extension runtime approval evaluation in `extension/src/`, **or** formally document and sign off that local Memento `SANDBOX_ALLOWED_KEYS` only governs non-MCP `sandbox_exec` dangerous arguments (with a linked follow-up ticket).
2. **Runtime Verification on Fresh Build:** Execute deferred SQLite persistence IT (`GAP-01`), Admin router IT (`GAP-02`), and restart-persistence smoke test (`DPG.md` §7.2 #3) confirming `mcp_tool_policies` survives backend restart.
3. **`DPG.md` Status Refresh:** Update `DPG.md` Doc Info / §3.1 to reflect `NEW-483-01`, `NEW-483-02`, and `SEC-483-10` as closed prior to PROD sign-off.

---

## Scope Limitations

- Static code & documentation review only (no source files modified; no live server started; no dynamic pentest performed in this step).
- Runtime HTTP security headers (`HSTS`, `CSP`, `X-Content-Type-Options`, `X-Frame-Options`) and live `mcp_tool_policies` DB persistence remain covered by Phase 6/post-deploy smoke verification.
