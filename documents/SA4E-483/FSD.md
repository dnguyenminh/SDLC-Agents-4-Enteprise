# Functional Specification Document (FSD)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Author | BA Agent (Draft) / TA Agent (Enrichment) |
| Version | 1.1 |
| Date | 2026-12-27 |
| Status | Enriched Draft (Ready for SA / TDD) |
| Related BRD | [BRD.md](BRD.md) |
| Branch / Base HEAD | `SA4E-445` / `82414c2a` (extension `1.56.0`) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | BA Agent | Initial draft FSD derived from `BRD.md` and verified codebase files (`tools.ts`, `context.ts`, `mcp-admin-view.ts`, `GovernedMasker.ts`, `MaskingMiddleware.ts`, `tool-approvals-panel.ts`, `sandbox-approval-store.ts`, `tool-definitions.ts`). |
| 1.1 | 2026-12-27 | TA Agent | Enriched Alternative/Exception flows (`UC-01`..`UC-06`), detailed API contracts (JSON schemas, headers, HTTP/error codes, `find_tools` filter, exact `recordAudit` signature), added TypeScript pseudocode (policy enforcement, fail-closed masking, idempotent DDL bootstrap, extension catalog merge), quantified NFR targets (`<= 200` lines/file, latency, cache invalidation), and documented Open Issues for SA/TDD. |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) translates the approved business requirements in [BRD.md](BRD.md) for **SA4E-483** into implementable functional specifications covering:

1. Persistent per-`(server_id, tool_name)` backend tool policies (`visibility`, `outputMasking`, `requireApproval`).
2. Consistent enforcement of RBAC (`MCP_ACCESS.roleData.toolAccess`) and `visibility` across discovery (`GET /mcp/tools/list`, `find_tools`) and execution (`POST /mcp/tools/call`).
3. Centralized, fail-closed output masking on `POST /mcp/tools/call` responses reusing existing `GovernedMasker` / `MaskingMiddleware` primitives.
4. Admin Portal → MCP Management UI policy controls with `recordAudit` logging.
5. VS Code Extension upgrade from **Saved Tool Approvals** to the unified **Tools & Approvals Manager**.

### 1.2 Scope

This FSD covers the same in-scope and out-of-scope boundaries as BRD §1.1–§1.2. Technical clarifications verified against the codebase:

- `backend/src/server/routes/tools.ts` currently enforces `MCP_ACCESS.roleData.toolAccess` on `GET /mcp/tools/list` (lines 62–87) but **does NOT enforce** it (nor any `visibility` policy or output masking) on `POST /mcp/tools/call` (lines 97–148).
- `backend/src/server/routes/admin/context.ts` stores `toolToggles: {}` in volatile RAM (lines 31 & 153). SA4E-483 replaces this as the source of truth with a DB-backed repository initialized via idempotent DDL/bootstrap (`CREATE TABLE IF NOT EXISTS ...`).
- `backend/src/modules/memory/security/GovernedMasker.ts` already wraps `PiiDetector`, `CredentialDetector`, and `ContentMasker` with fail-closed semantics (`MaskingGateError`, `WRITE_PATH_ROLE = 'SYSTEM'`, `reveal = false`).
- `backend/src/modules/memory/masking/MaskingMiddleware.ts` orchestrates role-based masking and audit logging over `KnowledgeEntry[]` (note: its internal `detectSafe` swallows errors, so the new tool-response masking gate must use fail-closed detection consistent with `GovernedMasker`).
- `extension/src/sidebar/tool-approvals-panel.ts` currently reads only `SANDBOX_ALLOWED_KEYS` (`sdlcAgents.sandbox.allowedDangerousArgs`) from `workspaceState` and `globalState`. It will merge static `TOOLS` (`extension/src/pi-agent/extensions/tool-definitions.ts`), live `GET /mcp/tools/list` with policy metadata, and persisted Memento grants.

**Out of Scope:** Editing any canonical database migration file tracked in `sa4e_db.kb_schema_ledger`; replacing `PiiDetector` / `CredentialDetector` / `ContentMasker`; changing `SEC-12` auth resolution or `SEC-02`/`SEC-03` project binding; per-user masking overrides; bumping extension version beyond `1.56.0`.

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| `MCP` | Model Context Protocol — tool discovery and invocation interface exposed by the backend. |
| `toolAccess` | JSON map at `MCP_ACCESS.roleData.toolAccess` (`Record<string, { enabled?: boolean; tools?: Record<string, boolean> }>`). |
| `visibility` | Tool exposure policy: `'visible'` (default) or `'hidden'`. |
| `outputMasking` | Tool response sanitization mode: `'none'`, `'pii-secrets'`, or `'strict'`. |
| `requireApproval` | Tool approval expectation surfaced to clients: `'default'` or `'always'`. |
| Read-data tool | Tool that returns KB, code, or external issue data (e.g., `mem_get`, `mem_search`, `mem_generate`, `code_search`, `get_curated_context`, `get_module_context`, `jira_get_issue`). Default `outputMasking = 'pii-secrets'`. |
| `Memento` | VS Code persistent key-value store (`workspaceState` and `globalState`) holding `sdlcAgents.sandbox.allowedDangerousArgs`. |
| `recordAudit` | Admin backend helper persisting actor, action, target, and before/after snapshots for governance mutations. |

### 1.4 References

| Document / Source | Path |
|-------------------|------|
| Business Requirements Document | `documents/SA4E-483/BRD.md` |
| MCP Tools Route | `backend/src/server/routes/tools.ts` |
| Admin Context | `backend/src/server/routes/admin/context.ts` |
| Admin MCP Read Model | `backend/src/server/routes/admin/mcp-admin-view.ts` |
| Governed Masker | `backend/src/modules/memory/security/GovernedMasker.ts` |
| Masking Middleware | `backend/src/modules/memory/masking/MaskingMiddleware.ts` |
| Tool Approvals Panel | `extension/src/sidebar/tool-approvals-panel.ts` |
| Sandbox Approval Store | `extension/src/chat-panel/sandbox-approval-store.ts` |
| Extension Tool Definitions | `extension/src/pi-agent/extensions/tool-definitions.ts` |
| Backend Tools Scope Helpers | `backend/src/server/routes/tools-scope.ts` |
| Admin MCP Route Wiring & Handlers | `backend/src/server/routes/admin/mcp.ts`, `backend/src/server/routes/admin/mcp-admin-handlers.ts` |
| Tools Execute Scope Tests | `backend/src/server/routes/__tests__/tools-execute-scope.test.ts` |

---

## 2. System Overview

### 2.1 System Context Diagram

![System Context Diagram](diagrams/system-context.png)
*[Edit in draw.io](diagrams/system-context.drawio)*

The **Code-Intel Backend Server** is the single enforcement boundary for tool policies. **Admin Users** manage `(server_id, tool_name)` policies through the Admin Portal (`mcp-admin-view.ts` + policy mutation endpoints), persisting changes to the DB policy table and logging via `recordAudit()`. **AI Agents / API Clients** call `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call`, where both RBAC (`MCP_ACCESS.roleData.toolAccess`) and persisted `visibility` are enforced before execution, and `outputMasking` is applied after execution via the fail-closed masking gate. **Developers** use the VS Code **Tools & Approvals Manager** (`tool-approvals-panel.ts`), which merges static `TOOLS`, live `GET /mcp/tools/list` metadata, and VS Code Memento grants (`workspaceState` / `globalState`).

### 2.2 Component Architecture Summary

| Component | File(s) | Responsibility |
|-----------|---------|----------------|
| Policy Repository & Bootstrap | New repository wired into `AdminContext.db` / `tools.ts` | Idempotent DDL (`CREATE TABLE IF NOT EXISTS`), CRUD for `(server_id, tool_name)`, default policy resolution. |
| Enforcement & Masking Route | `backend/src/server/routes/tools.ts` | Enforce `toolAccess` + `visibility` on list/call; apply fail-closed output masking on call response. |
| Discovery Filter | `find_tools` handler / `ToolRouter` | Exclude `visibility = 'hidden'` and RBAC-denied tools from semantic discovery results. |
| Output Masking Gate | Reuses `GovernedMasker.ts` (`PiiDetector`, `CredentialDetector`, `ContentMasker`) & `MaskingMiddleware.ts` types | Recursive JSON string-leaf redaction for `'pii-secrets'` and `'strict'` modes; throws on failure (fail-closed). |
| Admin Portal MCP Management | `backend/src/server/routes/admin/mcp-admin-view.ts` + admin policy route | Expose `visibility`, `outputMasking`, `requireApproval` in admin read model; handle audited mutations. |
| Extension Manager | `extension/src/sidebar/tool-approvals-panel.ts` | Merge `TOOLS`, live `GET /mcp/tools/list`, and `SANDBOX_ALLOWED_KEYS`; filtering, search, refresh, revoke, modal `Clear All`. |

### 2.3 Tool Call Execution Sequence

![Sequence Diagram — POST /mcp/tools/call](diagrams/sequence-tool-call.png)
*[Edit in draw.io](diagrams/sequence-tool-call.drawio)*

---

## 3. Functional Requirements

### 3.1 Feature: Consistent Backend Visibility & RBAC Enforcement (`UC-01`)

**Source:** BRD `US-1`

- **Use Case ID:** `UC-01`
- **Actor:** AI Agent, API Client, or VS Code Extension (session user or API key caller)
- **Preconditions:** Caller holds a valid Bearer session token, JWT, or API key (`SEC-12` resolved via `resolveCallerIdentity`). Backend policy table is initialized.
- **Postconditions:** Unauthorized or hidden tools are never returned as callable and never executed by `ToolRouter.route(...)`.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Caller | | Sends `GET /mcp/tools/list`, invokes `find_tools`, or sends `POST /mcp/tools/call` with `{ tool_name, arguments }`. |
| 2 | | Auth & Scope | Resolves caller identity (`resolveCallerIdentity`), validates request body via `ToolCallSchema`, runs `SEC-02`/`SEC-03` (`stripReservedKeys`, `stampUserId`, `verifyProjectBinding`, `stampProjectScope`). |
| 3 | | Policy & RBAC | Evaluates `MCP_ACCESS.roleData.toolAccess` (for non-API-key session callers) and resolves persisted policy for `(server_id, tool_name)` (defaulting to `visibility: 'visible'` when no row exists). |
| 4 | | Discovery / Exec | For discovery: returns only permitted, visible tools with optional `policy` metadata (`visibility`, `outputMasking`, `requireApproval`). For execution: forwards allowed call to `router.route(...)`. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-01-1` | Caller is authenticated via API key (`caller.apiKey === true`) | Skip `MCP_ACCESS.roleData.toolAccess` user-permission lookup; **still enforce** persisted `visibility === 'hidden'` server policy (`BR-04`). |
| `AF-01-2` | Authorized extension requests catalog metadata with `includeHidden=true` on `GET /mcp/tools/list` | Return hidden tools flagged with `policy: { visibility: 'hidden', ... }` so the extension's `Hidden by server` filter can display status badges (still non-callable on `POST /mcp/tools/call`). |
<!-- TA enrichment -->
| `AF-01-3` | Dev-only opt-in (`CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS=true` and `NODE_ENV !== 'production'`) | Per `tools-scope.ts` (`allowUnauthenticatedTools`), skip auth gate only for non-production local development; **still enforce** persisted `visibility === 'hidden'` and output masking. |
| `AF-01-4` | Caller passes `includeHidden=true` on `GET /mcp/tools/list` | Honored only for authenticated callers with `MCP_ACCESS` (or API key callers when explicitly configured); callers whose `toolAccess` denies the tool **never** see it even with `includeHidden=true`. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-01-1` | Tool has `visibility === 'hidden'` on `POST /mcp/tools/call` | Do NOT call `router.route(...)`. Log denial and return HTTP `403 { error: { code: 'FORBIDDEN', message: "Tool '<tool_name>' is hidden by server policy" } }`. |
| `EF-01-2` | Session caller lacks `MCP_ACCESS` or `toolAccess` denies server/tool on `POST /mcp/tools/call` | Do NOT call `router.route(...)`. Log denial with `userId` and `tool_name`. Return HTTP `403 { error: { code: 'FORBIDDEN', message: "Access denied for tool '<tool_name>'" } }`. |
| `EF-01-3` | RBAC DB lookup or policy DB lookup throws an error | **Fail closed**: return HTTP `403 FORBIDDEN` on `POST /mcp/tools/call` (or empty list `[]` on `GET /mcp/tools/list`) and log warning. |
| `EF-01-4` | Missing/invalid `tool_name` or malformed JSON body | Return HTTP `400 INVALID_REQUEST`. |
| `EF-01-5` | Tool passes auth/policy checks but does not exist in `router.listTools()` | Return HTTP `404 TOOL_NOT_FOUND`. |
| `EF-01-6` | Owning server/module is registered but not ready (mirrors `/api/tools/execute` pattern) | Return HTTP `503 MODULE_NOT_READY` when unavailable info exists (see `tools-execute-scope.test.ts`); note: `POST /mcp/tools/call` currently returns `404` — SA to confirm parity in TDD (see Open Issue `OI-05`). |
| `EF-01-7` | `X-Project-Id` outside JWT grant (`SEC-03`) or `X-Workspace-Root` outside allowlist (`SEC-12`) | Reject before policy lookup with HTTP `403 FORBIDDEN` via `verifyProjectBinding` / `stampProjectScope`. |

> **TA Note (Verified in `tools.ts`):** Existing `GET /mcp/tools/list` iterates `Object.entries(toolAccess)` without matching the tool's owning `serverId`. When unifying enforcement into `enforceToolAccessAndPolicy(serverId, toolName, roleData)`, match `toolAccess[serverId]` explicitly (and support `toolAccess['*']` if configured) so server-scoped denials cannot leak across servers.

---

### 3.2 Feature: Centralized Output Masking on Tool Responses (`UC-02`)

**Source:** BRD `US-2`

- **Use Case ID:** `UC-02`
- **Actor:** AI Agent, API Client, or VS Code Extension
- **Preconditions:** `UC-01` authorized the call and `router.route(...)` returned a result payload.
- **Postconditions:** Response payload returned to caller/LLM has been sanitized according to the tool's effective `outputMasking` policy.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | `tools.ts` | Receives raw `result` from `router.route({ tool_name, arguments: args })`. |
| 2 | | Policy Resolver | Reads effective `outputMasking` (`'none' \| 'pii-secrets' \| 'strict'`) for `(server_id, tool_name)`; read-data tools default to `'pii-secrets'` when no explicit DB row exists (`BR-06`). |
| 3 | | Masking Gate | If `'none'`, returns `result` unchanged. Otherwise recursively traverses nested objects/arrays and masks string leaf values using `PiiDetector`, `CredentialDetector`, and `ContentMasker` (via `GovernedMasker` adapter, `reveal = false`, non-ADMIN role). |
| 4 | | `tools.ts` | Returns HTTP `200` with sanitized JSON payload preserving non-string primitives (`number`, `boolean`, `null`). |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-02-1` | `outputMasking === 'none'` | Bypass detector/masker invocation and return `result` directly. |
| `AF-02-2` | `outputMasking === 'strict'` | Apply strictest masking preset (mask all PII, credentials, and high-sensitivity tokens recursively; treat any borderline pattern as redacted). |
<!-- TA enrichment -->
| `AF-02-3` | Tool returns an MCP content array (`{ content: [{ type: 'text', text: '<json-or-string>' }] }`) | Traverse into `content[i].text` string leaves and mask them in place. If `text` is a serialized JSON string, `GovernedMasker` still scans and redacts matching tokens without breaking JSON syntax. |
| `AF-02-4` | Payload contains circular object references | Guard traversal with a `WeakSet<object>` and depth cap (`MAX_MASK_DEPTH = 32`); do not throw stack-overflow on benign cycles, fail closed if cap is exceeded while `outputMasking !== 'none'`. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-02-1` | Detector or masker throws while `outputMasking !== 'none'` | **Fail closed** (`BR-07`): log error with `tool_name` and `outputMasking`; do NOT return raw payload; return HTTP `500 { error: { code: 'MASKING_ERROR', message: 'Failed to sanitize tool output' } }`. |
| `EF-02-2` | Payload exceeds maximum masking depth (`> 32`) or size limit (`> 2 MB`) when `outputMasking !== 'none'` | **Fail closed**: throw `MaskingGateError` and return HTTP `500 MASKING_ERROR` to prevent unmasked bypass via deeply nested or oversized responses. |
| `EF-02-3` | `router.route(...)` returns a non-JSON-serializable value (e.g., `BigInt`, function, class instance) | Convert or reject safely; never bypass masking by returning `c.text(...)` with raw unmasked data. |

---

### 3.3 Feature: Persistent Tool Policy Storage via Idempotent Bootstrap (`UC-03`)

**Source:** BRD `US-3`

- **Use Case ID:** `UC-03`
- **Actor:** Backend Server (startup) / Policy Repository
- **Preconditions:** `DatabaseManager` and `getDbAdapter()` are operational during backend initialization.
- **Postconditions:** Tool policy table exists with composite key `(server_id, tool_name)` and survives restarts without modifying any checksummed migration files in `sa4e_db.kb_schema_ledger`.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Server Startup | Bootstrap | Executes idempotent DDL (`CREATE TABLE IF NOT EXISTS mcp_tool_policies ...`) via `getDbAdapter()`. |
| 2 | | Admin / Runtime | Admin routes and `tools.ts` read/write the persisted table instead of volatile RAM `ctx.toolToggles`. |
| 3 | | Cache (optional) | If an in-memory read cache is used for low latency, admin writes invalidate the `(server_id, tool_name)` cache entry immediately. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-03-1` | Table already exists across restarts | `CREATE TABLE IF NOT EXISTS` succeeds as a no-op; all existing rows remain intact. |
<!-- TA enrichment -->
| `AF-03-2` | Cache invalidation on policy write | If a short-lived in-memory cache is enabled (TTL `<= 30s`), `upsert()` immediately deletes `(server_id, tool_name)` from cache after the DB transaction commits so subsequent `POST /mcp/tools/call` sees the new policy immediately. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-03-1` | Invalid enum value supplied on upsert | Reject with HTTP `400 INVALID_REQUEST` before executing DB write. |
| `EF-03-2` | Database unavailable during bootstrap | Log error clearly; runtime enforcement fails closed (`403` / `500` on writes) and does not silently fall back to RAM claiming persistence. |
| `EF-03-3` | Concurrent upserts target the same `(server_id, tool_name)` | Atomic `INSERT ... ON CONFLICT(server_id, tool_name) DO UPDATE` ensures last-write-wins without duplicate rows or `SQLITE_CONSTRAINT` / PK violation errors. |

---

### 3.4 Feature: Admin Portal MCP Management Policy Controls & Audit (`UC-04`)

**Source:** BRD `US-4`

- **Use Case ID:** `UC-04`
- **Actor:** Platform / Security Administrator (authenticated with MCP management permission)
- **Preconditions:** Admin opens **Admin Portal → MCP Management**.
- **Postconditions:** Updated policy is persisted in DB, immediately enforced on runtime routes, and logged via `recordAudit()`.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Admin | Admin Portal | Opens MCP Management; backend builds read model via `rowToAdminServer` enriched with persisted `visibility`, `outputMasking`, `requireApproval`, `updatedBy`, `updatedAt`. |
| 2 | Admin | UI | Changes `Show/Hide`, `Masking`, or `Approval` control for a `(server_id, tool_name)` row. |
| 3 | | Policy API | Authenticates admin, validates required permission and enum values, reads `previousPolicy`, upserts new row, invokes `recordAudit()` with actor, target `(server_id, tool_name)`, `before`, and `after`. |
| 4 | | UI | Displays updated state and toast confirmation; state survives full browser reload. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-04-1` | Admin resets tool policy to default | Updates row (or deletes override row) back to defaults (`visible`, `'pii-secrets'` for read-data tools / `'none'` otherwise, `'default'`) and records audit entry. |
<!-- TA enrichment -->
| `AF-04-2` | Admin calls legacy `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle` | Keep endpoint backward-compatible by mapping `enabled: false` → `visibility: 'hidden'` and `enabled: true` → `visibility: 'visible'` in the persisted `mcp_tool_policies` table (instead of RAM `ctx.toolToggles`) and emitting `recordAudit`. |
| `AF-04-3` | Admin views internal `code-intel` server row (`buildInternalServerEntry`) | Must read persisted policies for `server_id = 'code-intel'` instead of hardcoding `enabled: true` (verified gap in `mcp-admin-handlers.ts` line 48). |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-04-1` | Non-admin / missing permission (`MCP_MANAGE`) or disallowed server outside `roleData.allowedServers` (`rejectDisallowedServer`, honoring `'*'` wildcard) | Return HTTP `403 FORBIDDEN`; do NOT mutate DB and do NOT emit a success audit entry. |
| `EF-04-2` | Network or server error during save | UI reverts the control to the previous persisted value and displays an error message. |
| `EF-04-3` | Partial update payload is empty (`{}`) or contains unknown fields / invalid enum values | Zod validation rejects with HTTP `400 INVALID_REQUEST` before DB write or audit log. |
| `EF-04-4` | DB write succeeds but `recordAudit()` throws | Log error with `serverId`, `toolName`, and `userId` (`CRITICAL` audit alert). Do NOT revert the already-committed security tightening (e.g., `hidden` / `strict`); SA to finalize strict rollback vs alert-only posture in TDD (see Open Issue `OI-03`). |

---

### 3.5 Feature: Full Tool Catalog in VS Code Tools & Approvals Manager (`UC-05`)

**Source:** BRD `US-5`

- **Use Case ID:** `UC-05`
- **Actor:** Developer (VS Code Extension user)
- **Preconditions:** Developer runs the command opening `tool-approvals-panel.ts`.
- **Postconditions:** Webview displays a merged, deduplicated catalog of local `TOOLS`, live backend MCP tools with policy badges, and persisted Memento grants.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | Extension | Opens **Tools & Approvals Manager** webview. |
| 2 | | Panel Host | Reads static `TOOLS` (`tool-definitions.ts`), reads `SANDBOX_ALLOWED_KEYS` from `workspaceState` and `globalState` (`sandbox-approval-store.ts`), and fetches `GET /mcp/tools/list` (requesting policy metadata). |
| 3 | | Merge Logic | Merges entries into unified rows keyed by `(key, scope)` so identical keys in both `workspaceState` and `globalState` remain independently revocable. |
| 4 | | Webview | Renders table with `Key / Tool Name`, `Type` (`MCP Tool` / `Sandbox`), `Approval Status` (`Always Allow (workspace)` / `Always Allow (global)` / `Ask (default)`), `Backend Policy` badges (`Visible`/`Hidden`, `Masked: pii-secrets`/`Masked: strict`, `Approval: always`), and `Remove` button (for saved grants only). |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-05-1` | Zero saved Memento grants exist | Still renders full catalog of local `TOOLS` and live MCP tools with `Ask (default)` status and disabled `Clear All` button. |
| `AF-05-2` | Backend server is unreachable or returns HTTP error | **Graceful degradation (`BR-09`)**: render local `TOOLS` and persisted Memento grants with a non-blocking offline banner. |
<!-- TA enrichment -->
| `AF-05-3` | Saved Memento key uses `'tool:'` prefix (e.g., `tool:mem_search`) | Strip leading `'tool:'` prefix during lookup to correlate with live backend `name: 'mem_search'` and local `TOOLS`, while keeping the **raw** key for `removeOne(context, rawKey, scope)` so revocation deletes the exact Memento entry. |
| `AF-05-4` | Same key exists in both `workspaceState` and `globalState` | Render two distinct rows (`(key, 'workspace')` and `(key, 'global')`) so each scope can be revoked independently without affecting the other. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-05-1` | Malformed entry in Memento or backend response | Filter invalid non-string keys defensively (matching existing `readKeys` guard) and log warning without crashing the webview. |
| `EF-05-2` | Backend returns HTTP `401 UNAUTHORIZED` (expired session / missing API key) | Do NOT crash or hide local `TOOLS` / Memento grants; show offline/auth banner (`"Backend policy metadata unavailable (authentication required)."`). |
| `EF-05-3` | Backend fetch exceeds timeout (`5,000 ms`) | Abort fetch via `AbortController`, render local `TOOLS` + Memento grants immediately, and display retryable offline notice. |

---

### 3.6 Feature: Filtering, Search, Refresh, Single Revoke & Modal Clear All (`UC-06`)

**Source:** BRD `US-6`

- **Use Case ID:** `UC-06`
- **Actor:** Developer (VS Code Extension user)
- **Preconditions:** **Tools & Approvals Manager** is open with merged entries loaded.
- **Postconditions:** Displayed list matches active filter + search query; revoked grants are deleted accurately from the targeted Memento scope only.

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | Developer | Webview | Clicks a filter pill (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`) and/or types in the live search box. |
| 2 | | Webview | Re-renders immediately with case-insensitive matching against tool/key name, type, approval status, and policy badges. |
| 3 | Developer | Webview | Clicks `Remove` on a saved row → posts `{ type: 'remove', key, scope }` → host removes only that key from the target Memento and refreshes. |
| 4 | Developer | Webview | Clicks `Refresh` → host re-fetches `GET /mcp/tools/list` and re-reads Memento stores. |
| 5 | Developer | Webview | Clicks `Clear All` → host opens modal confirmation (`vscode.window.showWarningMessage(..., { modal: true }, 'Clear All')`) → clears both `workspaceState` and `globalState` grants only upon confirmation. |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `AF-06-1` | User clicks **Cancel** in `Clear All` modal | No Memento grants are modified; backend server policies are untouched (`BR-10`). |
| `AF-06-2` | Filter + search yields zero matching rows | Display contextual empty state (`"No tools match the current filter."`) instead of a blank table. |
<!-- TA enrichment -->
| `AF-06-3` | User clicks `Refresh` while a previous fetch is still in flight | Cancel or ignore stale response (monotonic request ID guard) so older data never overwrites newer state. |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| `EF-06-1` | `Clear All` requested when saved grant count is `0` | Button is disabled in UI; host handler safely no-ops. |
| `EF-06-2` | Webview sends `remove` with invalid `scope` or empty `key` | Host validates `msg.key` (non-empty string) and `msg.scope === 'workspace' \|\| msg.scope === 'global'` and safely ignores invalid messages. |
| `EF-06-3` | `memento.update(...)` rejects unexpectedly | Log error to extension output channel, show `vscode.window.showErrorMessage(...)`, and re-push current state so UI stays consistent. |

---

### 3.7 Business Rules (`BR-01`..`BR-10`)

| Rule ID | Name | Rule Specification | Enforcement Point |
|---------|------|--------------------|-------------------|
| `BR-01` | Composite Policy Key | Tool policy identity is uniquely defined by `(server_id, tool_name)`. | DB Policy Table |
| `BR-02` | Idempotent Bootstrap | Policy table MUST be created via idempotent DDL/bootstrap (`CREATE TABLE IF NOT EXISTS`). Existing canonical migration files tracked in `sa4e_db.kb_schema_ledger` MUST NOT be edited. | Backend Startup |
| `BR-03` | Single Source of Truth | Persisted DB tool policy supersedes RAM-only `ctx.toolToggles` across Admin Portal and runtime tool routes. | `context.ts`, `mcp-admin-view.ts`, `tools.ts` |
| `BR-04` | Hidden Tool Block | Tools with `visibility = 'hidden'` are excluded from callable discovery (`GET /mcp/tools/list`, `find_tools`) and rejected with `403 FORBIDDEN` on `POST /mcp/tools/call`. | `tools.ts`, `find_tools` |
| `BR-05` | RBAC Call Parity | `POST /mcp/tools/call` enforces the same `MCP_ACCESS.roleData.toolAccess` check as `GET /mcp/tools/list` for session callers and fails closed on check errors. | `tools.ts` |
| `BR-06` | Default Read-Data Masking | Read-data tools (`mem_get`, `mem_search`, `mem_generate`, `code_search`, `get_curated_context`, `get_module_context`, `jira_get_issue`) default to `outputMasking = 'pii-secrets'` when no explicit DB row exists. | Backend Masking Layer |
| `BR-07` | Masking Failure Posture | When `outputMasking !== 'none'`, masking errors MUST fail closed (`500 MASKING_ERROR`) and never leak unmasked output. | `tools.ts` / Masking Gate |
| `BR-08` | Audit Every Mutation | Every policy create/update/reset in Admin Portal MUST record an audit entry via `recordAudit()` with actor, target `(server_id, tool_name)`, and before/after snapshots. | Admin Policy Route |
| `BR-09` | Extension Graceful Merge | Tools & Approvals Manager merges local `TOOLS`, live `GET /mcp/tools/list`, and Memento grants; backend outages MUST NOT hide local tools or saved grants. | `tool-approvals-panel.ts` |
| `BR-10` | Safe Mass Revocation | `Clear All` MUST require modal confirmation and only clears saved Memento grants (never modifies backend server policies). | `tool-approvals-panel.ts` |

---

## 4. Data Model & Policy Schema

### 4.1 Policy Lifecycle State Diagram

![State Diagram — Tool Policy Lifecycle](diagrams/state-policy.png)
*[Edit in draw.io](diagrams/state-policy.drawio)*

### 4.2 Persistent Tool Policy Schema (Idempotent DDL)

> **Migration Constraint (`BR-02`):** Do **NOT** modify any existing canonical migration file whose checksum is tracked in `sa4e_db.kb_schema_ledger`. Create this table via idempotent DDL/bootstrap (`CREATE TABLE IF NOT EXISTS`).

Logical entity: `mcp_tool_policies`

| Column | Type | Required | Default | Constraint / Rule | Description |
|--------|------|----------|---------|-------------------|-------------|
| `server_id` | `TEXT` | Yes | — | PK part 1 (`BR-01`) | Owning MCP server identifier (e.g., `code-intel`, `atlassian`). |
| `tool_name` | `TEXT` | Yes | — | PK part 2 (`BR-01`) | Exact MCP tool name (e.g., `mem_get`, `code_search`). |
| `visibility` | `TEXT` | Yes | `'visible'` | ENUM: `'visible' \| 'hidden'` | Controls discovery exposure & execution gate (`BR-04`). |
| `output_masking` | `TEXT` | Yes | `'pii-secrets'` (read-data) / `'none'` (other) | ENUM: `'none' \| 'pii-secrets' \| 'strict'` | Controls response sanitization (`BR-06`, `BR-07`). |
| `require_approval` | `TEXT` | Yes | `'default'` | ENUM: `'default' \| 'always'` | Surfaced as policy metadata to extension & clients. |
| `updated_by` | `TEXT` | No | `NULL` | — | Admin user ID who made the last change. |
| `updated_at` | `TIMESTAMP` | Yes | `CURRENT_TIMESTAMP` | — | UTC timestamp of last update. |

### 4.3 Default Read-Data Tool List (`BR-06`)

When no explicit DB row exists for `(server_id, tool_name)`, the policy resolver applies `outputMasking = 'pii-secrets'` to the following read-data tools:

- `mem_get`
- `mem_search`
- `mem_generate`
- `code_search`
- `get_curated_context`
- `get_module_context`
- `jira_get_issue`

*(All other tools default to `visibility = 'visible'`, `outputMasking = 'none'`, `requireApproval = 'default'` unless overridden by an Admin Portal policy row.)*

---

## 5. API Specifications (Functional & Technical Contracts)

<!-- TA enrichment -->
### 5.0 Common Headers & Error Envelope

| Header | Required | Description |
|--------|----------|-------------|
| `Authorization` | Conditional | `Bearer <session-token\|jwt\|api-key>` (validated via `resolveCallerIdentity`). |
| `X-API-Key` | Conditional | Alternate API key header when `isApiKeyAuthEnabled()` is `true` (constant-time `safeCompare`). |
| `X-Project-Id` | Optional | Tenant scope header; verified against JWT grant (`SEC-03`). |
| `X-Workspace-Root` | Optional | Workspace path header; validated against `WorkspaceAllowlist` (`SEC-12`). |
| `Content-Type` | For JSON bodies | `application/json` |

Standard error envelope across all `/mcp/tools/*` routes:

```json
{
  "error": {
    "code": "UNAUTHORIZED | INVALID_REQUEST | FORBIDDEN | TOOL_NOT_FOUND | EXECUTION_ERROR | MASKING_ERROR | INTERNAL_ERROR",
    "message": "Human-readable description (never contains raw unmasked secrets)"
  }
}
```

### 5.1 `GET /mcp/tools/list`

- **Auth:** Required (`resolveCallerIdentity`: Bearer session token, JWT, or API key). Returns `401 UNAUTHORIZED` otherwise.
- **Query Parameters:**
  - `includeHidden` (optional boolean string `'true' | 'false'`, default `'false'`): When `'true'`, authorized callers with `MCP_ACCESS` (or API key callers when allowed) receive hidden tools flagged with `policy.visibility = 'hidden'` for UI catalog display (`Hidden by server` filter). Tools denied by `MCP_ACCESS.roleData.toolAccess` remain excluded even when `includeHidden=true`.
- **Behavior:**
  1. Applies `MCP_ACCESS.roleData.toolAccess` for non-API-key session callers (matching `serverId` explicitly when present).
  2. Resolves persisted policy for each `(server_id, tool_name)` via Policy Repository (with defaults per §4.3).
  3. Filters out `visibility === 'hidden'` tools unless `includeHidden=true` is explicitly requested by an authorized caller.
  4. Enriches each tool object backward-compatibly with optional `serverId` and `policy`:

**Response `200 OK` Schema:**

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

**Error Responses:** `401 UNAUTHORIZED`, `500 INTERNAL_ERROR`. *(On RBAC lookup error, fails closed returning `200 { "tools": [] }` with warning log, matching existing `tools.ts` contract.)*

### 5.2 `POST /mcp/tools/call`

- **Auth:** Required (`SEC-12` unless `allowUnauthenticatedTools(logger)` dev flag is set and `NODE_ENV !== 'production'`).
- **Request Body Schema (`ToolCallSchema`):**

```json
{
  "tool_name": "string (required, min length 1)",
  "arguments": "object (optional, default {})"
}
```

- **Execution Pipeline (Strict Order):**
  1. Authenticate caller via `resolveCallerIdentity(c)` (`401 UNAUTHORIZED`).
  2. Parse JSON & validate via `ToolCallSchema` (`400 INVALID_REQUEST`).
  3. Run `SEC-02`/`SEC-03` (`stripReservedKeys`, `stampUserId`, `verifyProjectBinding`, `stampProjectScope` → `403 FORBIDDEN`).
  4. Verify tool exists in `router.listTools()` to resolve its owning `serverId` (default `'code-intel'` for internal tools) — return `404 TOOL_NOT_FOUND` **only after** caller authentication; note: to avoid leaking hidden-tool existence to denied callers, check RBAC/policy on any matched tool before returning `404` or `router.route`.
  5. Run `enforceToolAccessAndPolicy(serverId, tool_name, caller, roleData, policyRepo)` → rejects `visibility === 'hidden'` and RBAC denials with `403 FORBIDDEN` (**fail closed** on DB/lookup error). Do **NOT** invoke `router.route(...)`.
  6. Execute `router.route({ tool_name, arguments: args })` (`500 EXECUTION_ERROR` on uncaught execution failure).
  7. Apply `applyOutputMasking(result, policy.outputMasking)` via fail-closed `GovernedMasker` adapter (`500 MASKING_ERROR` if masker throws or depth/size guard trips while mode `!== 'none'`).
  8. Return HTTP `200` with sanitized JSON payload.

**Response `200 OK`:** Sanitized JSON payload returned by the tool handler (structure preserved; non-string primitives untouched).

**Error Responses:** `400 INVALID_REQUEST`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 TOOL_NOT_FOUND`, `500 EXECUTION_ERROR`, `500 MASKING_ERROR`.

### 5.3 `find_tools` (Semantic Tool Discovery)

- **Input:** `{ query: string, threshold?: number, top_k?: number }` (plus trusted server-stamped `__userId`, `__projectId`).
- **Behavior:** Reuses the exact same `enforceToolAccessAndPolicy` filter as `GET /mcp/tools/list` with `includeHidden = false` **before** returning ranked tool definitions (or post-filtering candidates before `top_k` slicing so hidden tools never consume result slots).
- **Output:** Array/object of matching permitted, visible tool definitions (optionally carrying `serverId` and `policy`).

### 5.4 Admin Portal Policy Update API

- **Primary Endpoint (aligned with `backend/src/server/routes/admin/mcp.ts` `:id` param):**
  `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy`
- **Legacy Compatibility Endpoint:**
  `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle` (maps `{ enabled: boolean }` to `visibility: enabled ? 'visible' : 'hidden'` in `mcp_tool_policies` and emits `recordAudit`).
- **Auth:** Admin session (`ctx.requireAuth(c)`) + `ctx.requirePermission(c, user.userId, 'MCP_MANAGE')` + `rejectDisallowedServer(c, permCheck.roleData, serverId)` (honoring `'*'` wildcard per `SA4E-445 NEW-13`).
- **Path Params:**
  - `id`: non-empty `server_id` (e.g., `code-intel`, `atlassian`)
  - `toolName`: non-empty `tool_name` (URL-decoded)
- **Request Body Schema (Zod — at least one field required):**

```json
{
  "visibility": "visible | hidden (optional)",
  "outputMasking": "none | pii-secrets | strict (optional)",
  "requireApproval": "default | always (optional)"
}
```

- **Response `200 OK` Schema:**

```json
{
  "success": true,
  "policy": {
    "serverId": "code-intel",
    "toolName": "mem_search",
    "visibility": "visible",
    "outputMasking": "strict",
    "requireApproval": "default",
    "updatedBy": "admin-001",
    "updatedAt": "2026-12-27T04:45:00.000Z"
  }
}
```

- **Audit (`BR-08` — exact positional signature from `admin-db.ts`):**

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

- **Error Responses:** `400 INVALID_REQUEST` (empty body / invalid enum), `401 Unauthorized`, `403 Forbidden` (missing `MCP_MANAGE` or server outside `allowedServers`), `500 INTERNAL_ERROR`.

---

## 6. Processing Logic & Implementation Pseudocode

<!-- TA enrichment -->
### 6.1 Policy & RBAC Enforcement (`enforceToolAccessAndPolicy`)

```ts
export interface ToolPolicy {
  serverId: string;
  toolName: string;
  visibility: 'visible' | 'hidden';
  outputMasking: 'none' | 'pii-secrets' | 'strict';
  requireApproval: 'default' | 'always';
  updatedBy: string | null;
  updatedAt: string;
}

export interface EnforcementResult {
  allowed: boolean;
  reason?: string;
  policy?: ToolPolicy;
}

export async function enforceToolAccessAndPolicy(
  serverId: string,
  toolName: string,
  caller: { userId: string; apiKey: boolean } | null,
  policyRepo: ToolPolicyRepository,
  getPermissions: (userId: string) => Promise<Array<{ permissionId: string; roleData?: any }>>,
): Promise<EnforcementResult> {
  // Step 1: Load persisted policy (fail closed on DB error)
  let policy: ToolPolicy;
  try {
    policy = await policyRepo.getEffectivePolicy(serverId, toolName);
  } catch {
    return { allowed: false, reason: 'Policy lookup failed (fail closed)' };
  }

  // Step 2: Enforce server visibility for ALL callers (including API key & dev opt-in)
  if (policy.visibility === 'hidden') {
    return { allowed: false, reason: `Tool '${toolName}' is hidden by server policy`, policy };
  }

  // Step 3: API key callers and dev unauthenticated callers bypass user RBAC only
  if (!caller || caller.apiKey || caller.userId === 'api-key-user') {
    return { allowed: true, policy };
  }

  // Step 4: Session caller RBAC — MCP_ACCESS.roleData.toolAccess (fail closed on error)
  try {
    const permissions = await getPermissions(caller.userId);
    const mcpAccess = permissions.find((p) => p.permissionId === 'MCP_ACCESS');
    if (!mcpAccess) {
      return { allowed: false, reason: `Missing MCP_ACCESS permission`, policy };
    }
    const toolAccess = mcpAccess.roleData?.toolAccess as
      | Record<string, { enabled?: boolean; tools?: Record<string, boolean> }>
      | undefined;
    if (toolAccess && Object.keys(toolAccess).length > 0) {
      const serverRule = toolAccess[serverId] ?? toolAccess['*'];
      if (!serverRule || serverRule.enabled === false) {
        return { allowed: false, reason: `Access denied for server '${serverId}'`, policy };
      }
      if (serverRule.tools && serverRule.tools[toolName] === false) {
        return { allowed: false, reason: `Access denied for tool '${toolName}'`, policy };
      }
    }
    return { allowed: true, policy };
  } catch {
    return { allowed: false, reason: 'RBAC lookup failed (fail closed)', policy };
  }
}
```

### 6.2 Fail-Closed Output Masking (`applyOutputMasking`)

> Reuses `getGovernedMasker()` from `backend/src/modules/memory/security/GovernedMasker.ts` (`PiiDetector`, `CredentialDetector`, `ContentMasker`, `WRITE_PATH_ROLE = 'SYSTEM'`, `reveal = false`). Does **NOT** call `MaskingMiddleware.detectSafe` (which swallows errors).

```ts
const MAX_MASK_DEPTH = 32;
const MAX_MASK_BYTES = 2 * 1024 * 1024; // 2 MB guard

export async function applyOutputMasking(
  payload: unknown,
  level: 'none' | 'pii-secrets' | 'strict',
): Promise<unknown> {
  if (level === 'none' || payload === null || payload === undefined) {
    return payload;
  }

  const serializedSize = safeByteLength(payload);
  if (serializedSize > MAX_MASK_BYTES) {
    throw new MaskingGateError(`Payload exceeds masking size limit (${serializedSize} bytes)`);
  }

  const masker = getGovernedMasker();
  const seen = new WeakSet<object>();

  async function walk(node: unknown, depth: number): Promise<unknown> {
    if (depth > MAX_MASK_DEPTH) {
      throw new MaskingGateError(`Payload exceeded max masking depth (${MAX_MASK_DEPTH})`);
    }
    if (typeof node === 'string') {
      const res = await masker.maskForStorage(node);
      // For 'strict', apply an extra redaction pass for high-sensitivity tokens if defined by TDD
      return level === 'strict' ? applyStrictPostPass(res.maskedText) : res.maskedText;
    }
    if (node === null || typeof node !== 'object') {
      return node; // Preserve number, boolean, null, undefined
    }
    if (seen.has(node as object)) {
      return node; // Prevent infinite loop on cyclic object references
    }
    seen.add(node as object);

    if (Array.isArray(node)) {
      const out: unknown[] = [];
      for (const item of node) out.push(await walk(item, depth + 1));
      return out;
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = await walk(v, depth + 1);
    }
    return out;
  }

  return walk(payload, 0);
}
```

### 6.3 Idempotent DDL Bootstrap (`bootstrapToolPolicyTable`)

> **Constraint (`BR-02`):** Execute via `getDbAdapter()` at server startup/repository initialization. Do **NOT** touch any canonical migration file checksummed in `sa4e_db.kb_schema_ledger`.

```ts
export async function bootstrapToolPolicyTable(adapter: DbAdapter): Promise<void> {
  await adapter.runAsync(`
    CREATE TABLE IF NOT EXISTS mcp_tool_policies (
      server_id        TEXT NOT NULL,
      tool_name        TEXT NOT NULL,
      visibility       TEXT NOT NULL DEFAULT 'visible',
      output_masking   TEXT NOT NULL DEFAULT 'none',
      require_approval TEXT NOT NULL DEFAULT 'default',
      updated_by       TEXT,
      updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (server_id, tool_name)
    )
  `);
}

// Atomic upsert (dialect-safe for SQLite / PostgreSQL adapter)
export async function upsertToolPolicy(adapter: DbAdapter, p: ToolPolicy): Promise<void> {
  await adapter.runAsync(
    `INSERT INTO mcp_tool_policies
       (server_id, tool_name, visibility, output_masking, require_approval, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(server_id, tool_name) DO UPDATE SET
       visibility       = EXCLUDED.visibility,
       output_masking   = EXCLUDED.output_masking,
       require_approval = EXCLUDED.require_approval,
       updated_by       = EXCLUDED.updated_by,
       updated_at       = CURRENT_TIMESTAMP`,
    [p.serverId, p.toolName, p.visibility, p.outputMasking, p.requireApproval, p.updatedBy],
  );
}
```

### 6.4 Extension Catalog Merge Algorithm (`mergeToolCatalog`)

```ts
type Scope = 'workspace' | 'global';

interface CatalogRow {
  key: string;             // Raw Memento key (for revoke) or tool name
  displayName: string;     // Tool name without leading 'tool:' prefix
  kind: 'MCP Tool' | 'Sandbox';
  scope: Scope | 'none';
  approvalStatus: 'Always Allow (workspace)' | 'Always Allow (global)' | 'Ask (default)';
  policy?: { visibility: 'visible' | 'hidden'; outputMasking: string; requireApproval: string };
  removable: boolean;
}

export function mergeToolCatalog(
  localTools: Array<{ name: string }>,
  remoteTools: Array<{ name: string; serverId?: string; policy?: CatalogRow['policy'] }>,
  workspaceKeys: string[],
  globalKeys: string[],
): CatalogRow[] {
  // 1. Index remote policy metadata by canonical tool name
  const policyByName = new Map<string, CatalogRow['policy']>();
  for (const rt of remoteTools) policyByName.set(rt.name, rt.policy);

  // 2. Collect saved grant rows (keep workspace & global separate per key)
  const rows: CatalogRow[] = [];
  const coveredNames = new Set<string>();
  const addGrant = (rawKey: string, scope: Scope) => {
    const isTool = rawKey.startsWith('tool:');
    const displayName = isTool ? rawKey.slice(5) : rawKey;
    if (isTool) coveredNames.add(displayName);
    rows.push({
      key: rawKey,
      displayName,
      kind: isTool ? 'MCP Tool' : 'Sandbox',
      scope,
      approvalStatus: scope === 'workspace' ? 'Always Allow (workspace)' : 'Always Allow (global)',
      policy: isTool ? policyByName.get(displayName) : undefined,
      removable: true,
    });
  };
  workspaceKeys.forEach((k) => addGrant(k, 'workspace'));
  globalKeys.forEach((k) => addGrant(k, 'global'));

  // 3. Add remaining catalog tools (local TOOLS + live remote MCP tools) as Ask (default)
  const allNames = new Set([...localTools.map((t) => t.name), ...remoteTools.map((t) => t.name)]);
  for (const name of allNames) {
    if (coveredNames.has(name)) continue;
    rows.push({
      key: name,
      displayName: name,
      kind: 'MCP Tool',
      scope: 'none',
      approvalStatus: 'Ask (default)',
      policy: policyByName.get(name),
      removable: false,
    });
  }

  return rows.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.scope.localeCompare(b.scope));
}
```

---

## 6.5 UI Specifications Summary

### 6.1 Admin Portal → MCP Management (`mcp-admin-view.ts`)

| Column / Control | Type | Allowed Values / Behavior |
|------------------|------|---------------------------|
| Server / Tool | Read-only label | Displays `server_id` and `tool_name` (`rowToAdminServer`). |
| Visibility | Toggle / Button | `visible` (`Show`) ↔ `hidden` (`Hide`). Persists via Policy API & logs `recordAudit()`. |
| Masking | Dropdown | `none`, `pii-secrets`, `strict`. Defaults to `pii-secrets` for read-data tools. |
| Approval | Dropdown | `default`, `always`. Persists & surfaces to extension metadata. |
| Last Updated | Read-only text | Displays `updated_at` and `updated_by`. |

*On save failure: revert control to previous persisted value and display an error notification.*

### 6.2 VS Code Extension — Tools & Approvals Manager (`tool-approvals-panel.ts`)

| Element | Type | Behavior |
|---------|------|----------|
| Title & Count | Header | `Tools & Approvals (total / filtered)`. |
| Search Box | `<input type="search">` | Case-insensitive match on key/name, type, approval status, and policy badges. |
| Filters | Toggle buttons | `All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`. |
| Actions | Buttons | `Refresh` (re-fetch backend + Memento), `Clear All` (disabled when 0 saved grants; modal confirmation). |
| Table Columns | `<table>` | `Key / Tool Name` (escaped `<code>`), `Type` (`MCP Tool` / `Sandbox`), `Approval Status` (`Always Allow (workspace)` / `Always Allow (global)` / `Ask (default)`), `Backend Policy` badges (`Visible`/`Hidden`, `Masked: pii-secrets`/`Masked: strict`, `Approval: always`), `Action` (`Remove` button only on saved rows). |
| Offline Banner | Subtle status notice | Shown only when `GET /mcp/tools/list` fails; local `TOOLS` and Memento grants remain usable (`BR-09`). |

---

## 7. Error Handling & Fail-Closed Behavior

| Scenario | HTTP Code / UI State | Error Code | System Behavior |
|----------|----------------------|------------|-----------------|
| Unauthenticated request | `401` | `UNAUTHORIZED` | Reject immediately before policy or routing. |
| Invalid JSON / missing `tool_name` / invalid policy enum | `400` | `INVALID_REQUEST` | Reject before DB write or tool execution. |
| Hidden tool called via `POST /mcp/tools/call` | `403` | `FORBIDDEN` | Log denial; do NOT invoke `router.route(...)`. |
| Caller denied by `MCP_ACCESS.roleData.toolAccess` | `403` | `FORBIDDEN` | Log denial with `userId` and `tool_name`; do NOT execute. |
| RBAC or policy DB lookup throws error | `403` | `FORBIDDEN` | **Fail closed**: deny execution and log warning. |
| Unknown tool (after auth & policy checks) | `404` | `TOOL_NOT_FOUND` | Return not-found message. |
| Tool execution error | `500` | `EXECUTION_ERROR` | Return execution error message (no raw sensitive stack leak). |
| Output masking error (`outputMasking !== 'none'`) | `500` | `MASKING_ERROR` | **Fail closed**: log error; NEVER return unmasked raw payload. |
| Backend unreachable in VS Code panel | Graceful UI | N/A | Show offline banner; keep local `TOOLS` & Memento grants visible. |

---

## 8. Security & Non-Functional Requirements

| Category | Requirement | Target / Criterion |
|----------|-------------|--------------------|
| Security — Authorization | Parity & fail-closed RBAC | `POST /mcp/tools/call` enforces `toolAccess` + `visibility` identically to `GET /mcp/tools/list`; lookup errors return `403`. |
| Security — Data Protection | Fail-closed masking | Read-data tools default to `'pii-secrets'`; masking uses `GovernedMasker` (`PiiDetector`, `CredentialDetector`, `ContentMasker`) with `reveal = false`; errors return `500 MASKING_ERROR`. |
| Security — Webview Hygiene | Strict CSP & XSS escaping | Retain nonce-based CSP in `tool-approvals-panel.ts`; HTML-escape all dynamic tool names, keys, and badge labels. |
| Reliability & Durability | Restart persistence | Zero reliance on RAM `ctx.toolToggles`; policies persist in DB via idempotent DDL without touching `sa4e_db.kb_schema_ledger` migrations. |
| Auditability | Complete governance log | Every policy mutation calls `recordAudit()` with actor, timestamp, target `(server_id, tool_name)`, and before/after values. |
| Performance | Policy lookup overhead | `< 2 ms` p95 with in-memory read-through cache; `< 10 ms` p95 on uncached indexed `(server_id, tool_name)` DB read. |
| Performance | Output masking overhead | `< 15 ms` p95 for JSON payloads `<= 64 KB`; `< 50 ms` p95 for payloads `<= 256 KB`; `0 ms` overhead when `outputMasking === 'none'`. |
| Performance | Cache invalidation | Read-through cache TTL `<= 30 s` **plus** immediate write-through invalidation on every admin policy mutation (`upsert` / `toggle` / `reset`). |
| Usability | Offline resilience | Tools & Approvals Manager renders local `TOOLS` + Memento grants in `< 200 ms`; backend `GET /mcp/tools/list` fetch times out at `5,000 ms` with non-blocking offline banner. |
| Maintainability | Code size limits | Follow project standard: **`<= 200` lines/file**, `<= 20` lines/function. Note: `extension/src/sidebar/tool-approvals-panel.ts` is already **173 lines** — extract catalog merge & HTML builder into separate modules (`tool-catalog-merge.ts`, `tool-approvals-html.ts`). |

---

## 9. Testing Considerations (Traceability Seed)

| ID | Covers | Scenario | Expected Result | Priority |
|----|--------|----------|-----------------|----------|
| `TC-01` | `UC-01`, `BR-04` | Call `POST /mcp/tools/call` directly on a `hidden` tool | Returns `403 FORBIDDEN`; `router.route` not invoked. | High |
| `TC-02` | `UC-01`, `BR-05` | Call `POST /mcp/tools/call` as session user with `toolAccess` denying tool | Returns `403 FORBIDDEN`. | High |
| `TC-03` | `UC-01`, `BR-04` | Call `GET /mcp/tools/list` and `find_tools` with a `hidden` tool | Tool excluded from callable discovery results. | High |
| `TC-04` | `UC-02`, `BR-06` | Call `mem_search` (no override row) returning email + API key | Default `'pii-secrets'` masks PII and secret in HTTP `200` JSON. | High |
| `TC-05` | `UC-02`, `BR-07` | Simulate masker exception on tool with `outputMasking = 'strict'` | Returns `500 MASKING_ERROR`; raw payload not leaked. | High |
| `TC-06` | `UC-03`, `BR-02` | Restart backend twice with policies saved | Idempotent bootstrap succeeds; policies persist; `kb_schema_ledger` untouched. | High |
| `TC-07` | `UC-04`, `BR-08` | Admin updates `visibility` and `outputMasking` via Admin Portal | DB updated; `recordAudit` entry contains before/after snapshots. | High |
| `TC-08` | `UC-05`, `BR-09` | Open Tools & Approvals Manager with backend offline | Local `TOOLS` and saved Memento grants render with offline notice. | Medium |
| `TC-09` | `UC-06`, `BR-10` | Click `Clear All` then Cancel; click `Clear All` then Confirm | Cancel keeps grants; Confirm clears both scopes only (backend untouched). | Medium |

---

## 10. Appendix

### Diagram Index

| # | Diagram | PNG (embedded) | Editable Source |
|---|---------|----------------|-----------------|
| 1 | System Context Diagram | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) |
| 2 | Sequence Diagram — `POST /mcp/tools/call` | [sequence-tool-call.png](diagrams/sequence-tool-call.png) | [sequence-tool-call.drawio](diagrams/sequence-tool-call.drawio) |
| 3 | State Diagram — Tool Policy Lifecycle | [state-policy.png](diagrams/state-policy.png) | [state-policy.drawio](diagrams/state-policy.drawio) |

### Open Issues (For SA Decision in TDD)

<!-- TA enrichment -->
| ID | Issue / Decision Needed | Owner | Target | Status |
|----|-------------------------|-------|--------|--------|
| `OI-01` | Exact definition of `'strict'` masking post-pass beyond `GovernedMasker` defaults (`pii-secrets`): confirm whether `'strict'` redacts additional patterns (e.g., internal hostnames, absolute filesystem paths, emails without allowlist) or uses `ContentMasker` strictest mode only. | SA / Security | TDD (Phase 3) | Open |
| `OI-02` | `find_tools` post-filtering vs pre-filtering: confirm whether `ToolRouter` / semantic tool index supports filtering out hidden tools before `top_k` slicing or needs a slightly larger candidate fetch (`top_k * 2`) before policy filter. | SA | TDD (Phase 3) | Open |
| `OI-03` | Audit failure posture on Admin Portal policy update: if DB upsert succeeds and `recordAudit()` throws, confirm whether to log `CRITICAL` and keep the policy update (fail-safe for security tightening) or wrap both in a single DB transaction. | SA / Security | TDD (Phase 3) | Open |
| `OI-04` | Server ID resolution for `router.listTools()` inside `POST /mcp/tools/call`: confirm canonical `serverId` source for both internal `code-intel` tools and proxied child MCP servers (`category` field in `getProxiedTools()`). | SA | TDD (Phase 3) | Open |
| `OI-05` | Parity with `/api/tools/execute` (`503 MODULE_NOT_READY`): confirm whether `POST /mcp/tools/call` should also return `503 MODULE_NOT_READY` when a tool's owning module is unavailable (currently only `/api/tools/execute` does; see `tools-execute-scope.test.ts`). | SA | TDD (Phase 3) | Open |
| `OI-06` | `GET /mcp/tools/list?includeHidden=true` caller restriction: confirm whether any authenticated `MCP_ACCESS` caller can request hidden-tool metadata for UI badge display, or only callers with `MCP_MANAGE`. | SA / Security | TDD (Phase 3) | Open |

### Change Log from BRD

- Added `mem_generate` and `get_module_context` alongside `mem_get`, `mem_search`, `code_search`, `get_curated_context`, and `jira_get_issue` in the default read-data tool masking list (`BR-06`), verified from `extension/src/pi-agent/extensions/tool-definitions.ts`.
- Explicitly flagged that `MaskingMiddleware.ts`'s internal `detectSafe` swallows detection errors, whereas the new `POST /mcp/tools/call` masking gate **must fail closed** (`BR-07`), matching `GovernedMasker.ts`.
- Note: Diagram `.drawio` sources are created and validated; PNG export via `draw.io.exe` requires running outside the sandbox (permission prompt timed out during automated run).
