# 🔒 Security Code Assessment — SA4E-483

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Phase | Phase 5.7 — Security Code Assessment |
| Date | 2026-12-27 |
| Reviewer | Security Agent |
| Baseline | [SECURITY-REVIEW.md](SECURITY-REVIEW.md) (`SEC-483-01`..`SEC-483-10`) |
| Verdict | **`FAIL`** *(blocked by `NEW-483-01` High production persistence bug and `SEC-483-03` High unwired runtime override; re-verify after targeted fixes)* |

---

## Executive Summary

All **15 target implementation files** for SA4E-483 were audited against the Phase 3.7 design findings (`SEC-483-01`..`SEC-483-10`). The core security modules (`ToolPolicyEnforcer`, `ToolOutputMasker`, `execute_dynamic_tool` confused-deputy guard, CSPRNG CSP nonce, `escHtml` single-quote escaping, fail-safe `recordAudit` logging, and `includeHidden` gating) are cleanly implemented and fix **8 of 10** design findings completely.

However, static code inspection uncovered **2 High** blockers (1 residual `PARTIAL` finding + 1 new production-wiring bug) and **1 Medium** new wiring gap:

1. **`NEW-483-01` (High — New):** In production startup order, `HttpRouteRegistrar-routes.ts:48` invokes `createToolsRoute()` **before** `createAdminRoute()` (line 50). `tools.ts:58` calls `getSharedToolPolicyStore()` with **no `adapter`**, locking the singleton to in-memory-only mode (`this.adapter === null`). When `createAdminContext` later calls `getSharedToolPolicyStore(adapter)` (`context.ts:154`), the `adapter` is silently ignored — **all policies stay in RAM and are lost on restart**.
2. **`SEC-483-03` (High — `PARTIAL`):** `isLocalGrantOverriddenByPolicy()` is implemented and unit-tested (`tool-catalog-merge.ts:56-58`), and the webview badge displays `"Prompted (server override)"` (`tool-approvals-html.ts:108`), but repo-wide search confirms the helper is **never called** by any runtime approval check in `extension/src/`.
3. **`NEW-483-02` (Medium — New):** `HttpRouteRegistrar-routes.ts:48` does not pass `getOwningServer` to `createToolsRoute()`, risking `serverId` policy key mismatches for proxied child MCP tools.

### Verification Status Summary

| Finding | Severity | Status | Evidence Summary |
|---------|----------|--------|------------------|
| `SEC-483-01` | 🔴 Critical | **`FIXED`** | Inner tool policy, RBAC & strictest masking enforced in both `tools.ts:152-167` and `OrchestrationModule.ts:107-130`. |
| `SEC-483-02` | 🟠 High | **`FIXED`** | `maskPiiSecretsText()` scans fenced code blocks with `CredentialDetector` (`ToolOutputMasker.ts:68-80`). |
| `SEC-483-03` | 🟠 High | **`PARTIAL`** | UI badge & helper exist (`tool-catalog-merge.ts:56-58`), but `isLocalGrantOverriddenByPolicy` is **unused at runtime**. |
| `SEC-483-04` | 🟡 Medium | **`FIXED`** | `?includeHidden=true` strictly gated by session `MCP_MANAGE` (`tools.ts:77-79`, `ToolPolicyEnforcer.ts:124-129`). |
| `SEC-483-05` | 🟡 Medium | **`FIXED`** | Bounded JSON round-trip, `MAX_MASK_BYTES` (2 MB), `MAX_MASK_DEPTH` (32), `'[CIRCULAR]'`, fail-closed (`ToolOutputMasker.ts:100-149`). |
| `SEC-483-06` | 🟡 Medium | **`FIXED`** | CSPRNG nonce (`crypto.randomBytes(16).toString('base64')`) and `'` escaped in `escHtml`/`esc` (`tool-approvals-html.ts:8-19,96`). |
| `SEC-483-07` | 🟡 Medium | **`FIXED`** | `try/catch` + `CRITICAL` log + 7th `ip` arg + constant `'mcp.tool_policy.update'` (`mcp-policy-handlers.ts:12,62-88`, `mcp-admin-handlers.ts:151-162`). |
| `SEC-483-08` | 🔵 Low | **`FIXED`** | Explicit `toolAccess[serverId] ?? toolAccess['*']` precedence documented & implemented (`ToolPolicyEnforcer.ts:47-63`). |
| `SEC-483-09` | 🔵 Low | **`FIXED`** | Collision-free `JSON.stringify([serverId, toolName])` key + write-through invalidation (`ToolPolicyStore.ts:49,103-106,164,173`). |
| `SEC-483-10` | 🔵 Low | **`PARTIAL`** | Generic `403` msg & strict `[REDACTED]` implemented; `404`/`503` check still precedes `MCP_ACCESS` check (`tools.ts:136-149`). |

### New Code-Level Findings

| ID | Severity | Location | Summary |
|----|----------|----------|---------|
| `NEW-483-01` | 🟠 High | `backend/src/server/HttpRouteRegistrar-routes.ts:48`, `backend/src/server/tool-policy/ToolPolicyStore.ts:179-182` | `getSharedToolPolicyStore()` called without `adapter` before `createAdminRoute()`, silently disabling DB persistence in production. |
| `NEW-483-02` | 🟡 Medium | `backend/src/server/HttpRouteRegistrar-routes.ts:48` | `getOwningServer` option not passed to `createToolsRoute()`, risking `serverId` mismatch for proxied child MCP tools. |

---

## Detailed Verification of Phase 3.7 Findings

### `SEC-483-01` — Confused-Deputy Bypass via `execute_dynamic_tool` — **`FIXED`**
- **Evidence:**
  - `backend/src/server/routes/tools.ts:152-167`: Extracts `innerName = String((args as Args).toolName || (args as Args).tool_name || '')`, returns `400 INVALID_REQUEST` if empty, resolves `innerServerId`, runs `enforceToolAccessAndPolicy(innerServerId, innerName, caller, policyStore, getPermissions)`, returns `403 FORBIDDEN` on denial, and merges `maskingLevel` taking the strictest of inner and outer policy (`strict` > `pii-secrets` > `none`).
  - `backend/src/modules/orchestration/OrchestrationModule.ts:107-130`: Defense-in-depth — `handleExecuteDynamicTool` repeats `enforceToolAccessAndPolicy` prior to proxying (`this.clientManager.executeTool`) or local handler execution, and applies `applyOutputMasking` via `finalize(result)` (fail-closed `MASKING_ERROR`).
- **Residual note:** Correct `innerServerId` resolution for proxied child MCP tools depends on fixing `NEW-483-02`.

### `SEC-483-02` — Secret/PII Leakage Inside Fenced Code Blocks — **`FIXED`**
- **Evidence:**
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:68-80`: `maskPiiSecretsText()` applies `contentMasker.applyMasking(...)` and then re-scans every fenced block matching `/```[\s\S]*?```/g` with `credDetector.detect(block)`, replacing credentials with `[REDACTED]`.
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:62-65`: `maskStrictText()` runs both `piiDetector` and `credDetector` across all text including fenced code blocks with full `[REDACTED]`.

### `SEC-483-03` — `requireApproval: 'always'` Override vs. Cached Memento Grants — **`PARTIAL`**
- **Evidence (implemented):**
  - `extension/src/sidebar/tool-catalog-merge.ts:38-49,56-58`: Implements `isServerOverride`, sets `approvalStatus` to `'Prompted (server override)'`, and exports `isLocalGrantOverriddenByPolicy(policy)`.
  - `extension/src/sidebar/tool-approvals-html.ts:107-112`: Renders `Prompted (server override)` badge with explanatory tooltip.
- **Gap (not implemented):**
  - Repo-wide search shows `isLocalGrantOverriddenByPolicy` is only referenced in `extension/src/sidebar/__tests__/tool-catalog-merge.test.ts:7,65-67`.
  - `extension/src/chat-panel/sandbox-approval-store.ts:23-40` (`createMementoApprovalStore`) and extension tool-approval callers do not check backend `policy.requireApproval === 'always'` when evaluating cached `SANDBOX_ALLOWED_KEYS`.
- **Required fix:** Wire `isLocalGrantOverriddenByPolicy()` into the extension runtime approval check (or formally scope server-override enforcement for MCP calls in a linked follow-up ticket if local Memento only governs `sandbox_exec` dangerous args — document clearly).

### `SEC-483-04` — Shared `X-Include-Hidden: true` Enumeration — **`FIXED`**
- **Evidence:**
  - `backend/src/server/routes/tools.ts:77-79`: `const allowHidden = wantHidden && access.canManage;`.
  - `backend/src/server/tool-policy/ToolPolicyEnforcer.ts:124-129`: Returns `canManage: false` for all API-key callers; session callers must hold `'MCP_MANAGE'`.
  - `extension/src/sidebar/tool-catalog-fetcher.ts:86`: Still sends `?includeHidden=true`, which is safely ignored for non-`MCP_MANAGE` / API-key callers.

### `SEC-483-05` — `ToolOutputMasker` Traversal & Serialization Edge Cases — **`FIXED`**
- **Evidence:**
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:121-133`: `normalizeAndCheckSize()` runs `JSON.stringify` inside `try/catch`, enforces `MAX_MASK_BYTES` (`2 * 1024 * 1024`), and parses back via `JSON.parse`.
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:82-92`: Masks JSON-encoded strings inside `content[i].text` recursively.
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:100-108`: Enforces `MAX_MASK_DEPTH` (`32`) and replaces cycles with `'[CIRCULAR]'`.
  - `backend/src/server/tool-policy/ToolOutputMasker.ts:140-149`: Fail-closed — throws `MaskingGateError`, returning HTTP `500 MASKING_ERROR` (`tools.ts:178-181`).

### `SEC-483-06` — Weak CSP Nonce & Incomplete HTML Escaping — **`FIXED`**
- **Evidence:**
  - `extension/src/sidebar/tool-approvals-html.ts:8-10`: `crypto.randomBytes(16).toString('base64')`.
  - `extension/src/sidebar/tool-approvals-html.ts:13-19,96`: Both `escHtml` and inline `esc` escape `&`, `<`, `>`, `"`, and `'` (`&#39;`).
  - `extension/src/sidebar/tool-approvals-html.ts:26`: `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`.
  - `extension/src/sidebar/tool-approvals-html.ts:176`: Uses `bn.textContent` (no `innerHTML` injection).
  - `backend/src/viewer/admin/mcp-tool-policy-table.js`: Uses `React.createElement` exclusively — no `dangerouslySetInnerHTML`.

### `SEC-483-07` — `recordAudit()` Failure Handling, Missing IP, & Action-Name Drift — **`FIXED`**
- **Evidence:**
  - `backend/src/server/routes/admin/mcp-policy-handlers.ts:12,62-88`: Standardizes `AUDIT_ACTION_TOOL_POLICY_UPDATE = 'mcp.tool_policy.update'`, passes client IP as 7th argument, wraps `recordAudit` in `try/catch` keeping the committed policy update, and logs `CRITICAL` on audit error.
  - `backend/src/server/routes/admin/mcp-admin-handlers.ts:151-162`: Same fail-safe `try/catch`, `CRITICAL` log, and 7th IP argument in legacy `toggleAdminMcpToolHandler`.

### `SEC-483-08` — `toolAccess['*']` vs. `toolAccess[serverId]` Precedence — **`FIXED`**
- **Evidence:**
  - `backend/src/server/tool-policy/ToolPolicyEnforcer.ts:47-63`: Explicitly documents and enforces empty-allowed, `toolAccess[serverId] ?? toolAccess['*']`, missing-denied, `enabled === false` denied, and `tools[toolName] === false` denied.

### `SEC-483-09` — Cache Key Collision & Multi-Instance Staleness — **`FIXED`**
- **Evidence:**
  - `backend/src/server/tool-policy/ToolPolicyStore.ts:49`: `JSON.stringify([serverId, toolName])` collision-free key.
  - `backend/src/server/tool-policy/ToolPolicyStore.ts:103-106,164,173`: Local cache invalidation on `upsertPolicy` and `resetPolicy`.

### `SEC-483-10` — `404` vs. `403` Tool Existence Oracle & Partial Masking — **`PARTIAL`**
- **Evidence:**
  - Generic `403` message (`tools.ts:147`) and full `[REDACTED]` in `'strict'` mode (`ToolOutputMasker.ts:56-65`) are implemented.
  - Remaining minor gap: `tools.ts:136-142` resolves `targetTool` (`404 TOOL_NOT_FOUND` / `503 MODULE_NOT_READY`) before checking whether the caller has `MCP_ACCESS` at all (`tools.ts:145`).

---

## Detailed New Code-Level Findings

### 🟠 `NEW-483-01` — Production `sharedStore` Initialization Order Disables DB Persistence

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 High |
| **OWASP Category** | A05:2021 — Security Misconfiguration |
| **CWE** | CWE-665: Improper Initialization |
| **Location** | `backend/src/server/HttpRouteRegistrar-routes.ts:48-50`, `backend/src/server/routes/tools.ts:58`, `backend/src/server/tool-policy/ToolPolicyStore.ts:179-182`, `backend/src/server/routes/admin/context.ts:154` |

**Description & Evidence:**
```ts
// HttpRouteRegistrar-routes.ts:48-50
app.route('/', createToolsRoute(toolRouter, options.logger)); // calls getSharedToolPolicyStore() with NO adapter!
app.route('/', createApiRoute(options.registry, options.logger));
app.route('/', createAdminRoute(options.logger, options.registry)); // calls getSharedToolPolicyStore(adapter) too late!

// ToolPolicyStore.ts:179-182
export function getSharedToolPolicyStore(adapter?: DatabaseAdapter | null): ToolPolicyStore {
  if (!sharedStore) sharedStore = new ToolPolicyStore(adapter); // locks adapter=null forever!
  return sharedStore;
}
```
Because `createToolsRoute()` runs first without passing `adapter`, `sharedStore` is permanently initialized with `this.adapter = null` (in-memory `Map` only). The subsequent call in `createAdminContext()` passes `adapter`, which is silently discarded.

**Impact:**
All MCP tool policies (`visibility: 'hidden'`, `outputMasking: 'strict'`, `requireApproval: 'always'`) configured in the Admin Portal are **lost on every server restart** in production, and the `mcp_tool_policies` table is never created or read.

**Remediation:**
```ts
// Option A (recommended): pass policyStore with adapter explicitly in HttpRouteRegistrar-routes.ts:48
const policyStore = getSharedToolPolicyStore(getDbAdapter());
app.route('/', createToolsRoute(toolRouter, options.logger, { policyStore, getOwningServer }));

// Option B (defense-in-depth): allow upgrading an adapter-less singleton?
// Better: initialize setSharedToolPolicyStore(new ToolPolicyStore(getDbAdapter())) once at bootstrap
// BEFORE calling mountCoreRoutes().
```

---

### 🟡 `NEW-483-02` — `getOwningServer` Not Passed to `createToolsRoute` in Production

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟡 Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-863: Incorrect Authorization |
| **Location** | `backend/src/server/HttpRouteRegistrar-routes.ts:48`, `backend/src/server/routes/tools.ts:60,83,144,156` |

**Description:**
`createToolsRoute(toolRouter, options.logger)` omits `opts.getOwningServer`. In `resolveServerId(toolName, category, getOwningServer)`, proxied child MCP tools without a matching `category` fall back to `'code-intel'`, while the Admin Portal stores policies under the owning server `row.name`. This can cause a hidden or masked policy set on a child server tool to miss on `/mcp/tools/list` and `/mcp/tools/call`.

**Remediation:**
Wire `getOwningServer` from `options.registry.getModule('orchestration')` (`clientManager.getOwningServer`) into `createToolsRoute()` at `HttpRouteRegistrar-routes.ts:48`.

---

## Required Remediation Checklist (Before Phase 6 / Re-Verification)

1. **[Mandatory — High]** Fix `NEW-483-01`: pass `getSharedToolPolicyStore(getDbAdapter())` (or initialize via `setSharedToolPolicyStore` before `mountCoreRoutes`) so `mcp_tool_policies` persists in DB in production.
2. **[Mandatory — High]** Close `SEC-483-03`: wire `isLocalGrantOverriddenByPolicy()` into extension runtime approval checks (or confirm & document scope if `SANDBOX_ALLOWED_KEYS` only covers non-MCP `sandbox_exec` args).
3. **[Recommended — Medium]** Fix `NEW-483-02`: pass `getOwningServer` from `OrchestrationModule.getClientManager()` into `createToolsRoute()` in `HttpRouteRegistrar-routes.ts:48`.
4. **[Optional — Low]** Close `SEC-483-10`: check caller `MCP_ACCESS` permission before returning `404 TOOL_NOT_FOUND` / `503 MODULE_NOT_READY` on `POST /mcp/tools/call`.

---

## Scope Limitations

- Static code assessment only (no source files modified, no runtime server started, no dynamic pentest executed).
- Runtime verification of `mcp_tool_policies` DB persistence, `GET /mcp/tools/list`, `POST /mcp/tools/call`, and HTTP security headers (`HSTS`, `CSP`, `X-Content-Type-Options`, `X-Frame-Options`) should be executed in **Phase 6 (`PENTEST-REPORT.md`)** on a fresh running build after the fixes above.
