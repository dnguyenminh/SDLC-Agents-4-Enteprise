# Technical Design Document (TDD)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Author | SA Agent (Solution Architect) |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Ready for DEV Implementation |
| Related BRD | [BRD.md](BRD.md) (v1.0) |
| Related FSD | [FSD.md](FSD.md) (v1.1) |
| Related UI-SPEC | [UI-SPEC.md](UI-SPEC.md) (v1.0) |
| Branch / Base HEAD | `SA4E-445` / `82414c2a` (extension `1.56.0`) |

---

## 1. Introduction

### 1.1 Purpose & Scope

This Technical Design Document (TDD) provides the concrete, file-level implementation architecture for **SA4E-483**, resolving all six FSD Open Issues (`OI-01`..`OI-06`) against the verified repository state (`82414c2a`).

**In Scope:**
1. Persistent `mcp_tool_policies` table keyed by `(server_id, tool_name)` initialized via idempotent DDL bootstrap (never touching checksummed migrations in `sa4e_db.kb_schema_ledger`).
2. Centralized backend `ToolPolicyStore`, `ToolPolicyEnforcer`, and fail-closed `ToolOutputMasker` under `backend/src/server/tool-policy/`.
3. Enforcement parity across `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call`.
4. Admin Portal policy API (`PUT /api/admin/mcp/servers/:id/tools/:toolName/policy`), legacy toggle compatibility (`POST .../toggle`), `code-intel` internal row policy hydration, `recordAudit()` integration, and inline controls in `backend/src/viewer/admin/index.html`.
5. Modular split of `extension/src/sidebar/tool-approvals-panel.ts` into the full **Tools & Approvals Manager** (`<= 200` lines/file).

**Out of Scope:**
- Editing any existing canonical migration file tracked in `sa4e_db.kb_schema_ledger`.
- Rewriting `PiiDetector`, `CredentialDetector`, `ContentMasker`, or `GovernedMasker`.
- Changing `SEC-12` authentication resolution or `SEC-02`/`SEC-03` project binding.
- Bumping extension version beyond `1.56.0`.

### 1.2 Hard Engineering Constraints

| Constraint | Rule |
|------------|------|
| File size limit | Every `.ts`/`.js` file created or modified MUST be **`<= 200` lines**. |
| Function size limit | Target **`<= 20` lines** per function (small cohesive helpers). |
| Migration safety (`BR-02`) | NEVER modify checksummed migrations in `sa4e_db.kb_schema_ledger`. Use idempotent `CREATE TABLE IF NOT EXISTS`. |
| Diagram format | Draw.io XML only (`.drawio`, bare `<mxGraphModel>`, no `<mxfile>`, no self-closing edges, NO Mermaid). |
| Fail-closed security | Policy/RBAC lookup errors return `403 FORBIDDEN`. Masking errors when `outputMasking !== 'none'` return `500 MASKING_ERROR`. |
| No workaround rule | Reuse `GovernedMasker`, `PiiDetector`, `CredentialDetector`, `recordAudit`, `getDbAdapter`, and `mcp-server-scope.ts`. |

---

## 2. System Architecture & Open Issue Decisions

### 2.1 High-Level Architecture

![System Architecture — SA4E-483](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

The **Code-Intel Backend Server** is the single enforcement boundary for tool policies:
1. **Write Path (Admin):** Admin Portal SPA → `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy` (or legacy `POST .../toggle`) → `ToolPolicyStore.upsertPolicy()` (DB write + immediate cache invalidation) → `recordAudit()` (positional signature in `backend/src/admin/db/audit.ts`).
2. **Discovery Path:** `GET /mcp/tools/list` and `find_tools` → `ToolPolicyEnforcer` filters out `visibility === 'hidden'` (unless caller has `MCP_MANAGE` and passes `?includeHidden=true`) and tools denied by `MCP_ACCESS.roleData.toolAccess`.
3. **Execution Path:** `POST /mcp/tools/call` → `SEC-12` auth → `ToolCallSchema` → `SEC-02`/`SEC-03` scope checks → `ToolPolicyEnforcer` (`403 FORBIDDEN` on hidden/RBAC denial) → `ToolRouter.route()` → `ToolOutputMasker.applyOutputMasking()` (`500 MASKING_ERROR` on failure) → HTTP `200` sanitized JSON.
4. **Extension Path:** VS Code **Tools & Approvals Manager** merges static `TOOLS`, live `GET /mcp/tools/list?includeHidden=true` (5s timeout, graceful offline fallback), and Memento grants (`workspaceState` / `globalState`), preserving raw `'tool:'`-prefixed keys for precise revocation.

### 2.2 Component Architecture

![Component Diagram — SA4E-483](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

### 2.3 Resolutions to FSD Open Issues (`OI-01`..`OI-06`)

All decisions below are grounded directly in the inspected codebase:

| ID | Issue | Decision (Approved for Implementation) | Grounding Evidence |
|----|-------|----------------------------------------|--------------------|
| `OI-01` | Exact definition of `'strict'` masking post-pass beyond `GovernedMasker` defaults (`'pii-secrets'`). | In `'pii-secrets'` mode, delegate directly to `getGovernedMasker().maskForStorage(text)` (preserves `ContentMasker` partial formats and code-block preservation). In `'strict'` mode, reuse the **same** `PiiDetector` and `CredentialDetector` instances directly inside `ToolOutputMasker.maskStrictText()` to: (1) **NOT skip fenced markdown code blocks** (since `ContentMasker.extractCodeBlocks()` skips ` ```...``` `, which would leak secrets inside tool outputs like `mem_get` / `code_search`), and (2) replace every overlapping match with full `[REDACTED]` (no partial email/phone/IP/API-key prefixes). | `backend/src/modules/memory/masking/maskers/ContentMasker.ts` lines 16–32, 61–73, 81–94. |
| `OI-02` | `find_tools` pre-filtering vs post-filtering for hidden/RBAC-denied tools. | Fetch a wider candidate window from `toolSearchService.search(query, candidateLimit, threshold)` where `candidateLimit = Math.min(Math.max(limit * 3, 20), 100)`, filter candidates through the injected `ToolPolicyEnforcer` predicate using the trusted server-stamped `__userId`, then slice back to `limit`. Keeps `ToolSearchService` decoupled from RBAC/DB while preventing hidden tools from consuming `top_k` slots. | `backend/src/modules/orchestration/OrchestrationModule.ts` lines 83–99. |
| `OI-03` | Audit failure posture when DB upsert succeeds but `recordAudit()` throws. | **Keep the committed policy update and log a `CRITICAL` structured error** (`{ err, serverId, toolName, userId, before, after }`) via `pino`. Never roll back a security-tightening change (e.g., `hidden` / `strict`) due to an audit-table insert failure. Note: `recordAudit()` already runs a standalone `adapter.runAsync(...)` without accepting an external transaction handle. | `backend/src/admin/db/audit.ts` lines 29–46. |
| `OI-04` | Canonical `serverId` resolution for `router.listTools()` and `POST /mcp/tools/call`. | Resolve via `resolveServerId(toolDef, proxiedRegistry)`: (1) if `proxiedRegistry?.getOwningServer?.(toolName)` returns a server name, use that; (2) else if `toolDef.category` is one of the 8 internal `ToolDefinition['category']` values (`memory`, `code`, `orchestration`, `analytics`, `kb-graph`, `utility`, `web`, `sandbox`), map to `'code-intel'`; (3) else use `toolDef.category || 'code-intel'`. Matches `buildInternalServerEntry()` (`id: 'code-intel'`). | `backend/src/modules/orchestration/ProxiedToolRegistry.ts` lines 37, 60; `backend/src/types/tool.ts` line 10; `backend/src/server/routes/admin/mcp-admin-handlers.ts` line 44. |
| `OI-05` | Parity with `/api/tools/execute` (`503 MODULE_NOT_READY`). | Keep `404 TOOL_NOT_FOUND` for unknown tools. Add an optional backward-compatible guard: if `(router as any).getUnavailableInfo?.(tool_name)` returns unavailable metadata, respond `503 MODULE_NOT_READY` (mirroring `kb-api.ts` line 166). Do not force unrelated `ToolRouter` signature breakage in this ticket. | `backend/src/server/routes/kb-api.ts` line 166; `backend/src/tool-router/ToolRouter.ts` lines 40–50. |
| `OI-06` | `GET /mcp/tools/list?includeHidden=true` caller restriction. | Restrict `?includeHidden=true` to callers with **`MCP_MANAGE`** permission (or valid API key callers sending `X-Include-Hidden: true`). Standard `MCP_ACCESS` session callers **never** receive hidden tool names/metadata, preventing enumeration of restricted tools. | `backend/src/server/routes/tools.ts` lines 53–88; `backend/src/server/routes/admin/mcp-admin-handlers.ts` line 127. |

---

## 3. Database Design

### 3.1 Schema: `mcp_tool_policies`

> **CRITICAL (`BR-02`):** Do **NOT** edit any existing canonical migration file whose checksum is recorded in `sa4e_db.kb_schema_ledger`. Create this table using idempotent DDL executed during backend startup / `ToolPolicyStore.ensureSchema()`.

| Column | Type | Nullable | Default | Constraint | Purpose |
|--------|------|----------|---------|------------|---------|
| `server_id` | `TEXT` | No | — | `PRIMARY KEY (part 1)` | Owning MCP server (`'code-intel'`, `'atlassian'`, etc.) |
| `tool_name` | `TEXT` | No | — | `PRIMARY KEY (part 2)` | Exact MCP tool name |
| `visibility` | `TEXT` | No | `'visible'` | `'visible' \| 'hidden'` | Controls discovery exposure & execution gate |
| `output_masking` | `TEXT` | No | `'none'` | `'none' \| 'pii-secrets' \| 'strict'` | Controls response sanitization on `POST /mcp/tools/call` |
| `require_approval` | `TEXT` | No | `'default'` | `'default' \| 'always'` | Surfaced as metadata to extension & clients |
| `updated_by` | `TEXT` | Yes | `NULL` | — | Admin `user_id` of last modifier |
| `updated_at` | `TIMESTAMP` | No | `CURRENT_TIMESTAMP` | — | UTC timestamp of last modification |

### 3.2 Idempotent DDL Bootstrap & Atomic Upsert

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

Atomic upsert (compatible with both SQLite and `PostgresAdapter` via `getDbAdapter()`):

```sql
INSERT INTO mcp_tool_policies
  (server_id, tool_name, visibility, output_masking, require_approval, updated_by, updated_at)
VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
ON CONFLICT(server_id, tool_name) DO UPDATE SET
  visibility       = EXCLUDED.visibility,
  output_masking   = EXCLUDED.output_masking,
  require_approval = EXCLUDED.require_approval,
  updated_by       = EXCLUDED.updated_by,
  updated_at       = CURRENT_TIMESTAMP;
```

### 3.3 Default Read-Data Tool Masking (`BR-06`)

When no explicit row exists in `mcp_tool_policies` for `(server_id, tool_name)`, `getEffectivePolicy()` resolves:
- `visibility`: `'visible'`
- `outputMasking`: `'pii-secrets'` if `DEFAULT_READ_DATA_TOOLS.has(toolName)`, else `'none'`
- `requireApproval`: `'default'`
- `isDefault`: `true`

```ts
export const DEFAULT_READ_DATA_TOOLS: ReadonlySet<string> = new Set([
  'mem_get',
  'mem_search',
  'mem_generate',
  'code_search',
  'get_curated_context',
  'get_module_context',
  'jira_get_issue',
]);
```

### 3.4 Compatibility with `getDbAdapter()` & Unit Tests

- `ToolPolicyStore` accepts an optional `DbAdapter` in its constructor (defaulting to `getDbAdapter()`).
- In **production / integration**: if the DB adapter throws on read during enforcement, `ToolPolicyStore` propagates the error so `ToolPolicyEnforcer` **fails closed (`403 FORBIDDEN`)**.
- In **unit tests**: callers can inject an in-memory fake/mock `DbAdapter` (or `createInMemoryPolicyStore()` test helper) without requiring live PostgreSQL.

---

## 4. Backend Module Design (Line Budget `<= 200` Lines/File)

### 4.1 New Modules under `backend/src/server/tool-policy/`

| File Path | Action | Line Budget | Key Exports & Responsibilities |
|-----------|--------|-------------|--------------------------------|
| `backend/src/server/tool-policy/tool-policy-types.ts` | Create | `<= 60` | `ToolVisibility`, `ToolOutputMasking`, `ToolApprovalPolicy`, `ToolPolicy`, `ToolPolicyPatch`, `ToolPolicyPatchSchema` (Zod `.refine` requiring ≥1 field), `DEFAULT_READ_DATA_TOOLS`, `INTERNAL_TOOL_CATEGORIES`. |
| `backend/src/server/tool-policy/ToolPolicyStore.ts` | Create | `<= 160` | `bootstrapToolPolicyTable(adapter)`, `ToolPolicyStore` class: `ensureSchema()`, `getEffectivePolicy(serverId, toolName)` with **30s TTL in-memory `Map` cache**, `listPoliciesForServer(serverId)`, `upsertPolicy(serverId, toolName, patch, updatedBy)` with **immediate write-through cache invalidation**, `resetPolicy(serverId, toolName)`, `getSharedToolPolicyStore()` singleton. |
| `backend/src/server/tool-policy/ToolPolicyEnforcer.ts` | Create | `<= 140` | `resolveServerId(toolName, category, getOwningServer)`, `enforceToolAccessAndPolicy(serverId, toolName, caller, store, getPermissions)` (fail-closed on DB/RBAC error; enforces `visibility === 'hidden'` for ALL callers including API key & dev opt-in; enforces `toolAccess[serverId] ?? toolAccess['*']` for session callers), `hasPermission(userId, permId, getPermissions)` helper for `MCP_MANAGE` check (`OI-06`). |
| `backend/src/server/tool-policy/ToolOutputMasker.ts` | Create | `<= 150` | `applyOutputMasking(payload, level)` — fail-closed wrapper around `getGovernedMasker()`. Guards: `MAX_MASK_DEPTH = 32`, `MAX_MASK_BYTES = 2 * 1024 * 1024`, `WeakSet` cycle guard. `'pii-secrets'` delegates to `getGovernedMasker().maskForStorage()`. `'strict'` invokes `maskStrictText()` using `PiiDetector` + `CredentialDetector` directly without skipping code blocks and replacing overlaps with `[REDACTED]`. Throws `MaskingGateError` on any failure. |

### 4.2 Modified / Added Backend Route & Orchestration Files

| File Path | Action | Current Lines | Budget | Changes |
|-----------|--------|---------------|--------|---------|
| `backend/src/server/routes/tools.ts` | Modify | 151 | `<= 195` | Inject/resolve `ToolPolicyStore` and optional `getOwningServer`. On `GET /mcp/tools/list`: enforce `MCP_ACCESS` + `toolAccess[serverId]`, honor `?includeHidden=true` **only** if caller has `MCP_MANAGE` (or API key with `X-Include-Hidden: true`), attach `{ serverId, policy }`. On `POST /mcp/tools/call`: resolve `serverId`, run `enforceToolAccessAndPolicy()` **before** `router.route()`, optionally check `503 MODULE_NOT_READY` (`OI-05`), run `applyOutputMasking(result, policy.outputMasking)` (`500 MASKING_ERROR` on catch). |
| `backend/src/server/routes/admin/mcp-policy-handlers.ts` | Create | 0 | `<= 130` | `updateAdminMcpToolPolicyHandler(ctx, c)` for `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy`: `requireAuth`, `requirePermission('MCP_MANAGE')`, `rejectDisallowedServer`, Zod `ToolPolicyPatchSchema`, fetch `previousPolicy`, `upsertPolicy()`, `recordAudit()` with positional args (`OI-03` fail-safe CRITICAL log on audit error), return `{ success: true, policy }`. |
| `backend/src/server/routes/admin/mcp.ts` | Modify | 32 | `<= 45` | Mount `app.put('/api/admin/mcp/servers/:id/tools/:toolName/policy', (c) => updateAdminMcpToolPolicyHandler(ctx, c));`. |
| `backend/src/server/routes/admin/mcp-admin-handlers.ts` | Modify | 171 | `<= 185` | (1) `buildInternalServerEntry(ctx)` loads persisted policies for `server_id = 'code-intel'` instead of hardcoding `enabled: true`. (2) `loadAdminMcpServers(ctx)` loads policies per server row via `ctx.toolPolicyStore.listPoliciesForServer(name)`. (3) `toggleAdminMcpToolHandler(ctx, c)` keeps legacy `POST .../toggle` endpoint backward-compatible by upserting `visibility: enabled ? 'visible' : 'hidden'` into `mcp_tool_policies` and calling `recordAudit`. |
| `backend/src/server/routes/admin/mcp-admin-view.ts` | Modify | 100 | `<= 135` | Update `rowToAdminServer()` and tool mappers to accept persisted `Map<string, ToolPolicy>` and emit `{ name, description, enabled, visibility, outputMasking, requireApproval, updatedBy, updatedAt, isDefault }`. Preserve `SA4E-445 NEW-01` / `NEW-09` redactions unchanged. |
| `backend/src/server/routes/admin/context.ts` | Modify | 167 | `<= 185` | Add `toolPolicyStore: ToolPolicyStore` to `AdminContext` (initialized via `getSharedToolPolicyStore(getDbAdapter())`). Keep `toolToggles` marked `@deprecated` on the interface for compile-time compatibility while routing all reads/writes through `toolPolicyStore`. |
| `backend/src/modules/orchestration/find-tools-filter.ts` | Create | 0 | `<= 80` | Small cohesive helper `searchVisibleTools(searchService, query, limit, threshold, userId, store, getOwningServer, getPermissions)` implementing `OI-02` widened candidate fetch (`Math.min(Math.max(limit * 3, 20), 100)`) + policy/RBAC filter + slice to `limit`. |
| `backend/src/modules/orchestration/OrchestrationModule.ts` | Modify | 191 | `<= 198` | Delegate `find_tools` handler body to `searchVisibleTools(...)` (minimal diff so file stays strictly `<= 200` lines). |
| `backend/src/viewer/admin/index.html` | Modify | 734 | N/A (HTML SPA) | Upgrade `MCPServersPage` expanded server `.sub-table` per `UI-SPEC.md` §3: replace single `Enabled` checkbox with inline `Show/Hide` toggle pill, `Masking` `<select>` (`none`, `pii-secrets`, `strict`), `Approval` `<select>` (`default`, `always`), and save/audit status cell + error revert toast. |

### 4.3 `recordAudit()` Call Site (Exact Positional Signature)

Verified against `backend/src/admin/db/audit.ts` line 29:

```ts
await recordAudit(
  user.userId,
  user.username,
  'UPDATE_TOOL_POLICY',
  'mcp',
  `${serverId}/${toolName}`,
  JSON.stringify({ before: previousPolicy, after: nextPolicy }),
);
```

---

## 5. Extension Module Design (Line Budget `<= 200` Lines/File)

`extension/src/sidebar/tool-approvals-panel.ts` is currently **173 lines**. Adding full catalog fetch, merging, policy badges, and 5 filters would push it past 200 lines. We split it into **4 focused modules**:

| File Path | Action | Line Budget | Responsibilities |
|-----------|--------|-------------|------------------|
| `extension/src/sidebar/tool-approvals-panel.ts` | Modify | `<= 120` | Panel lifecycle (`sdlcToolApprovals`, title `Tools & Approvals`), monotonic refresh request-ID guard (`AF-06-3`), message controller (`refresh`, `remove` with strict key/scope validation, modal-confirmed `clearAll` warning *"Backend server policies are NOT affected."*), Memento read/remove/clear helpers using `SANDBOX_ALLOWED_KEYS`. |
| `extension/src/sidebar/tool-catalog-fetcher.ts` | Create | `<= 90` | Fetches `GET /mcp/tools/list?includeHidden=true` using extension backend URL + auth headers (`Authorization` / `X-API-Key` if configured). `AbortController` **5,000 ms timeout**. Defensively unwraps both `{ tools: [...] }` and bare `ToolDefinition[]` (mirrors `ToolProxy.ts` compatibility note). Returns `{ tools, syncStatus: 'synced' | 'offline', syncedAt?, error? }` — never throws. |
| `extension/src/sidebar/tool-catalog-merge.ts` | Create | `<= 120` | Pure function `mergeToolCatalog(localTools, remoteTools, workspaceKeys, globalKeys)`: (1) indexes remote policy metadata by canonical tool name; (2) emits separate rows for `workspaceState` and `globalState` grants even for the same key; (3) strips leading `'tool:'` prefix for display/policy lookup while keeping **raw** `key` for `removeOne(context, rawKey, scope)`; (4) appends remaining `TOOLS` + live MCP tools as `Ask (default)`; (5) sorts saved grants first, then alphabetically. |
| `extension/src/sidebar/tool-approvals-html.ts` | Create | `<= 160` | `buildToolApprovalsHtml(nonce)` — strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`), `esc()` helper on all dynamic strings, `var(--vscode-*)` theme tokens, search box, filter pills (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`), offline banner, `Refresh`, disabled-when-empty `Clear All`, policy badges (`Visible`, `Hidden`, `Masked: pii-secrets`, `Masked: strict`, `Approval: always`), `Remove` action on saved rows only. |

---

## 6. API Design & Contracts

### 6.1 `GET /mcp/tools/list`

- **Query:** `includeHidden` (`'true' | 'false'`, default `'false'`). Honored **only** for `MCP_MANAGE` callers or API key callers with `X-Include-Hidden: true` (`OI-06`).
- **Response `200 OK`:**
```json
{
  "tools": [
    {
      "name": "mem_search",
      "description": "Search knowledge base memory",
      "inputSchema": { "type": "object", "properties": {} },
      "serverId": "code-intel",
      "policy": {
        "visibility": "visible",
        "outputMasking": "pii-secrets",
        "requireApproval": "default"
      }
    }
  ]
}
```
- **Errors:** `401 UNAUTHORIZED`, `500 INTERNAL_ERROR` (on RBAC lookup failure: returns `200 { "tools": [] }` with warning log, fail-closed).

### 6.2 `POST /mcp/tools/call`

- **Request:** `{ "tool_name": "mem_search", "arguments": { "query": "..." } }`
- **Execution Order:**
  1. `resolveCallerIdentity(c)` (`401` unless dev opt-in `allowUnauthenticatedTools`)
  2. JSON parse + `ToolCallSchema.safeParse` (`400 INVALID_REQUEST`)
  3. `stripReservedKeys`, `stampUserId`, `verifyProjectBinding`, `stampProjectScope` (`403 FORBIDDEN`)
  4. Resolve tool definition & `serverId` (`OI-04`); if missing → `404 TOOL_NOT_FOUND` (or `503 MODULE_NOT_READY` if `getUnavailableInfo` returns info per `OI-05`)
  5. `enforceToolAccessAndPolicy(serverId, tool_name, caller, store, getUserPermissions)` → `403 FORBIDDEN` if `visibility === 'hidden'`, RBAC denied, or lookup fails
  6. `router.route({ tool_name, arguments: args })` → `500 EXECUTION_ERROR` on throw
  7. `applyOutputMasking(result, policy.outputMasking)` → `500 MASKING_ERROR` on throw/depth/size limit
  8. Return `200` sanitized JSON.

### 6.3 `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy`

- **Auth:** `requireAuth` + `requirePermission('MCP_MANAGE')` + `rejectDisallowedServer(c, roleData, serverId)` (honors `'*'` wildcard).
- **Request Body (Zod — at least one key required):**
```json
{
  "visibility": "visible",
  "outputMasking": "strict",
  "requireApproval": "always"
}
```
- **Response `200 OK`:**
```json
{
  "success": true,
  "policy": {
    "serverId": "code-intel",
    "toolName": "mem_search",
    "visibility": "visible",
    "outputMasking": "strict",
    "requireApproval": "always",
    "updatedBy": "admin-001",
    "updatedAt": "2026-12-27T04:45:00.000Z",
    "isDefault": false
  }
}
```
- **Errors:** `400 INVALID_REQUEST`, `401 Unauthorized`, `403 Forbidden`, `500 INTERNAL_ERROR`.

### 6.4 Legacy `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle`

- Maps `{ enabled: boolean }` to `patch = { visibility: enabled !== false ? 'visible' : 'hidden' }`, calls `ToolPolicyStore.upsertPolicy()`, emits `recordAudit(..., 'TOGGLE_TOOL', 'mcp', ...)`, returns `{ success: true, serverId, toolName, enabled }`.

---

## 7. Security & Error Handling Summary

| Threat / Failure | Control | HTTP / UI Outcome |
|------------------|---------|-------------------|
| Direct execution of hidden tool | `ToolPolicyEnforcer` runs before `router.route()` for ALL callers | `403 FORBIDDEN` |
| RBAC bypass via `POST /mcp/tools/call` | Parity with `GET /mcp/tools/list` (`toolAccess[serverId] ?? toolAccess['*']`) | `403 FORBIDDEN` |
| Enumeration of hidden tools via `?includeHidden=true` | Restricted to `MCP_MANAGE` (or API key with `X-Include-Hidden: true`) | Hidden tools omitted |
| Secret/PII leak in read-data tool response | Default `'pii-secrets'`; `'strict'` masks inside fenced code blocks | Redacted JSON (`200`) |
| Masker crash / >32 depth / >2 MB payload | Fail-closed `MaskingGateError` | `500 MASKING_ERROR` |
| Audit log write failure on policy update | Keep committed policy (fail-safe) + `CRITICAL` pino log | `200 OK` + alert log |
| XSS in VS Code webview | Strict nonce CSP + `esc()` on all interpolated values | Safe DOM rendering |
| Accidental mass grant deletion | Modal confirmation + disabled when 0 grants; backend policies untouched | Safe cancellation |

---

## 8. Implementation Checklist (Ordered for DEV)

1. **Create** `backend/src/server/tool-policy/tool-policy-types.ts` (`<= 60L`)
2. **Create** `backend/src/server/tool-policy/ToolPolicyStore.ts` (`<= 160L`) — idempotent DDL, 30s TTL cache, write-through invalidation
3. **Create** `backend/src/server/tool-policy/ToolPolicyEnforcer.ts` (`<= 140L`) — `resolveServerId`, RBAC + visibility parity, fail-closed
4. **Create** `backend/src/server/tool-policy/ToolOutputMasker.ts` (`<= 150L`) — fail-closed `GovernedMasker` wrapper + `maskStrictText`
5. **Modify** `backend/src/server/routes/admin/context.ts` (`<= 185L`) — attach `toolPolicyStore`
6. **Modify** `backend/src/server/routes/admin/mcp-admin-view.ts` (`<= 135L`) — enrich tool read models with policy fields
7. **Create** `backend/src/server/routes/admin/mcp-policy-handlers.ts` (`<= 130L`) — `PUT .../policy` + Zod + `recordAudit`
8. **Modify** `backend/src/server/routes/admin/mcp-admin-handlers.ts` (`<= 185L`) — `code-intel` internal policies + legacy toggle DB compat
9. **Modify** `backend/src/server/routes/admin/mcp.ts` (`<= 45L`) — wire `PUT .../policy`
10. **Modify** `backend/src/server/routes/tools.ts` (`<= 195L`) — list/call enforcement, `includeHidden` gate, output masking
11. **Create** `backend/src/modules/orchestration/find-tools-filter.ts` (`<= 80L`) & **Modify** `OrchestrationModule.ts` (`<= 198L`)
12. **Modify** `backend/src/viewer/admin/index.html` — inline `Show/Hide`, `Masking`, `Approval` controls in `MCPServersPage`
13. **Create** `extension/src/sidebar/tool-catalog-fetcher.ts` (`<= 90L`)
14. **Create** `extension/src/sidebar/tool-catalog-merge.ts` (`<= 120L`)
15. **Create** `extension/src/sidebar/tool-approvals-html.ts` (`<= 160L`)
16. **Modify** `extension/src/sidebar/tool-approvals-panel.ts` (`<= 120L`) — thin controller wiring modules 13–15

---

## 9. Testing Strategy

| Layer | Target Files / Scope | Key Assertions |
|-------|----------------------|----------------|
| **Unit (Backend)** | `backend/src/server/tool-policy/__tests__/*.test.ts` | (a) `ToolPolicyStore`: defaults for `DEFAULT_READ_DATA_TOOLS`, cache hit/TTL/write-through invalidation, idempotent bootstrap; (b) `ToolPolicyEnforcer`: `hidden` blocks API key & session, `toolAccess[serverId]` & `'*'`, fail-closed on DB/RBAC error; (c) `ToolOutputMasker`: `'none'` bypass, `'pii-secrets'` masks email/key, `'strict'` masks **inside code blocks** with `[REDACTED]`, cyclic object guard, depth >32 / size >2MB fail-closed. |
| **Unit (Extension)** | `extension/src/sidebar/__tests__/tool-catalog-merge.test.ts` | Merge `TOOLS` + live MCP + Memento; `'tool:'` prefix lookup vs raw key preservation; duplicate key across `workspace` & `global` renders 2 independent rows; zero saved grants still lists full catalog. |
| **Integration (Backend)** | `backend/src/server/routes/__tests__/tools-policy.it.test.ts` | `GET /mcp/tools/list` (`includeHidden=true` denied for non-`MCP_MANAGE`); `POST /mcp/tools/call` returns `403` on hidden tool without calling `router.route()`; default masking on `mem_search`; `PUT .../policy` persists & writes `audit_log`; legacy `POST .../toggle` updates DB. |
| **E2E-API** | `backend/tests/e2e/tool-policy.e2e.test.ts` | Admin updates policy → verify immediate enforcement on `POST /mcp/tools/call` (cache invalidated) → verify `audit_log` before/after JSON → restart/clear cache and confirm persistence. |
| **Design Gate** | `design_gate_run` (MCP tool) | Run on modified `backend/src/viewer/admin/index.html` and `extension/src/sidebar/tool-approvals-html.ts` before Phase 5/6 completion. |

---

## 10. Deployment, Runtime Profile & Feature Verification (UG Evidence)

### 10.1 Runtime Profile

- **Backend Start Command:** Resolved from `backend/package.json` (`npm run dev` / `npx tsx src/index.ts`, default port `9181` or `CODE_INTEL_PORT`).
- **Health Endpoint:** `GET /health` (or `GET /mcp/tools/list` returning `401` when auth is enabled).
- **Reuse Check:** Probe listening port before launching; do NOT start a duplicate instance.
- **DB Bootstrap:** Idempotent `CREATE TABLE IF NOT EXISTS mcp_tool_policies` runs automatically on backend startup / first store call. Zero manual migration commands required; `sa4e_db.kb_schema_ledger` checksums remain untouched.
- **Rollback:** Revert PR commits. Leaving `mcp_tool_policies` table in place is harmless and non-destructive.

### 10.2 Screen Inventory

| Surface | Screen Name | Route / Command |
|---------|-------------|-----------------|
| Admin Portal Web UI | MCP Servers — Tool Policy Table | `/admin` → **MCP Servers** → Expand server row (`code-intel`) |
| VS Code Extension | Tools & Approvals Manager | Command opening `sdlcToolApprovals` (`openToolApprovalsPanel`) |
| Backend API | MCP Tools List & Call | `GET /mcp/tools/list`, `POST /mcp/tools/call` |
| Backend Admin API | Tool Policy Update | `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy` |

### 10.3 Feature Verification Points

1. Admin Portal expanded `code-intel` row renders `Show/Hide`, `Masking`, and `Approval` inline controls and persists across reload.
2. `POST /mcp/tools/call` returns `403 FORBIDDEN` when a tool is set to `hidden`, and redacts email/token in `mem_search` by default.
3. VS Code **Tools & Approvals** panel shows `All`, `Saved only`, `Workspace`, `Global`, `Hidden by server` pills, policy badges, single `Remove`, and modal-confirmed `Clear All`.

---

## 11. Appendix

### 11.1 Diagram Index

| # | Diagram | PNG (embedded) | Editable Source |
|---|---------|----------------|-----------------|
| 1 | System Architecture | ![architecture.png](diagrams/architecture.png) | [architecture.drawio](diagrams/architecture.drawio) |
| 2 | Component Diagram | ![component.png](diagrams/component.png) | [component.drawio](diagrams/component.drawio) |

### 11.2 Rendering Status Note

- Both `.drawio` files (`architecture.drawio`, `component.drawio`) are valid bare `<mxGraphModel>` XML with `0` self-closing edges.
- PNG export via `C:\Program Files\draw.io\draw.io.exe` exited with `-2147483645` inside the Windows sandbox (Electron sandbox restriction).
- **To export PNGs outside the sandbox:**
  ```powershell
  & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/architecture.png" "documents/SA4E-483/diagrams/architecture.drawio"
  & "C:\Program Files\draw.io\draw.io.exe" -x -f png -b 10 --width 2000 -o "documents/SA4E-483/diagrams/component.png" "documents/SA4E-483/diagrams/component.drawio"
  ```
