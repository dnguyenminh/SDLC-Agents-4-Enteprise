# Business Requirements Document (BRD)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Draft |
| Branch / Base HEAD | `SA4E-445` / `82414c2a` (extension `1.56.0`) |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Senior Business Analyst | Author and maintain BRD, diagrams, and requirements traceability |
| Peer Reviewer | SM Agent / SA Agent – Technical Lead | Review completeness, security alignment, and architectural feasibility |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | BA Agent | Initial BRD generated for SA4E-483 based on verified codebase state (`82414c2a`) and epic SA4E-411 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.0 Business Objectives

This change request closes two critical security and UX gaps discovered in `SDLC-Agents-4-Enterprise` as of commit `82414c2a`:

1. **Close Backend Tool Policy & Data-Leak Gaps:** Enforce tool visibility and RBAC consistently on *both* discovery (`GET /mcp/tools/list`, `find_tools`) and execution (`POST /mcp/tools/call`), persist tool policy settings in the database rather than volatile RAM (`ctx.toolToggles`), and apply centralized output masking (`GovernedMasker` / `MaskingMiddleware`) to tool responses so read-data tools cannot leak PII or secrets to callers or LLMs.
2. **Provide Full Visibility in the Extension UI:** Upgrade the VS Code **Saved Tool Approvals** panel (`extension/src/sidebar/tool-approvals-panel.ts`) into a unified **Tools & Approvals Manager** that merges the full local tool catalog (`TOOLS`), live backend MCP tools (`GET /mcp/tools/list`), and persisted `sandbox_exec` / tool approval grants—complete with backend policy badges and precise revocation controls.
3. **Centralize Admin Governance with Auditability:** Give administrators per-`(server_id, tool_name)` controls in the Admin Portal → MCP Management UI for `Show/Hide`, `Output Masking`, and `Approval Requirement`, with every mutation persisted to DB and recorded via `recordAudit`.

### 1.1 Scope (In Scope)

1. **Persistent Backend Tool Policy Model:**
   - Per-`(server_id, tool_name)` policy persisted in the database via **idempotent DDL/bootstrap** (without modifying any existing canonical migration files whose checksums are tracked in `sa4e_db.kb_schema_ledger`).
   - Policy attributes:
     - `visibility`: `'visible' | 'hidden'`
     - `outputMasking`: `'none' | 'pii-secrets' | 'strict'` (default `'pii-secrets'` for read-data tools such as `mem_get`, `mem_search`, `code_search`, `get_curated_context`, `jira_get_issue`, etc.)
     - `requireApproval`: `'default' | 'always'`
2. **Consistent Backend Enforcement (`backend/src/server/routes/tools.ts` & discovery paths):**
   - Enforce `MCP_ACCESS.roleData.toolAccess` and persisted `visibility` policy on `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call` (returning `403 FORBIDDEN` when a tool is hidden or denied by RBAC).
   - Replace volatile RAM-only `ctx.toolToggles` (`backend/src/server/routes/admin/context.ts`, lines 31 & 153) as the source of truth with the persisted policy store.
3. **Centralized Output Masking on Tool Execution Response Path:**
   - Apply `outputMasking` on `POST /mcp/tools/call` responses before returning payloads to callers or LLMs.
   - Reuse existing masking primitives: `backend/src/modules/memory/security/GovernedMasker.ts` (`PiiDetector`, `CredentialDetector`, `ContentMasker`) and `backend/src/modules/memory/masking/MaskingMiddleware.ts`.
4. **Admin Portal → MCP Management UI & Audit Logging:**
   - Provide per-tool controls for `Show/Hide` (`visibility`), `Masking` (`outputMasking`), and `Approval` (`requireApproval`).
   - Record every policy change via `recordAudit` with actor, target `(server_id, tool_name)`, previous value, and new value.
5. **VS Code Extension — Tools & Approvals Manager (`extension/src/sidebar/tool-approvals-panel.ts`):**
   - Merge full tool catalog from three sources:
     1. Static local tool definitions (`TOOLS` in `extension/src/pi-agent/extensions/tool-definitions.ts`).
     2. Live backend MCP tool list (`GET /mcp/tools/list`, enriched with policy metadata).
     3. Persisted VS Code Memento grants (`sdlcAgents.sandbox.allowedDangerousArgs` via `extension/src/chat-panel/sandbox-approval-store.ts`).
   - Display key/tool name, type (`MCP Tool` / `Sandbox`), approval status (`Always Allow (workspace)` / `Always Allow (global)` / `Ask (default)`), backend policy badges (`Visible` / `Hidden` / `Masked: pii-secrets` / `Masked: strict`, `Approval: always`), and `Remove` action for saved grants.
   - Provide filters (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`), live search box, `Refresh`, and modal-confirmed `Clear All`.

### 1.2 Out of Scope

1. Modifying existing canonical database migration files with checksums tracked in `sa4e_db.kb_schema_ledger`.
2. Replacing or rewriting `GovernedMasker`, `PiiDetector`, `CredentialDetector`, `ContentMasker`, or `MaskingMiddleware` detection engines (reuse existing primitives).
3. Changing unrelated authentication flows (`SEC-12` API key / JWT / session resolution) or project-binding scope checks (`SEC-02`, `SEC-03`).
4. Adding per-user (individual) tool masking overrides or custom regex rule authoring in the Admin Portal (may be considered in a future ticket).
5. Modifying VS Code extension version (`1.56.0`) or unrelated sidebar panels.

### 1.3 Preliminary Requirements

1. Backend database adapter and `DatabaseManager` facade (`backend/src/server/routes/admin/context.ts`) are operational and accessible at server bootstrap.
2. Existing masking modules (`GovernedMasker.ts` and `MaskingMiddleware.ts`) are available for reuse inside the server route layer.
3. Admin Portal MCP Management view (`backend/src/server/routes/admin/mcp-admin-view.ts`) and `recordAudit` helper are available in the admin subsystem.
4. Extension can reach `GET /mcp/tools/list` using its configured backend authentication context; when unreachable, the panel must gracefully degrade to showing local `TOOLS` and saved Memento grants.

---

## 2. Business Requirements

### 2.1 High Level Process Map

The diagrams below illustrate the system use cases and the end-to-end cross-functional flow spanning the **Admin Portal**, **Database & Audit Log**, **Backend Policy & Masking Engine**, and **VS Code Extension (Tools & Approvals Manager)**.

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

![Business Flow Diagram](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

### 2.2 List of User Stories / Use Cases

| # | Story / Use Case | Priority | Source Ticket |
|---|------------------|----------|---------------|
| 1 | **US-1:** As a Backend Security Administrator, I want tool visibility and `MCP_ACCESS.roleData.toolAccess` enforced on `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call` so that hidden or unauthorized tools cannot be bypassed by callers who know the tool name. | MUST HAVE | SA4E-483 |
| 2 | **US-2:** As a Security Administrator, I want `POST /mcp/tools/call` to apply configured output masking (`none`, `pii-secrets`, `strict`) using existing masking primitives so that read-data tools do not leak PII or secrets to callers or LLMs. | MUST HAVE | SA4E-483 |
| 3 | **US-3:** As a Platform Administrator, I want per-`(server_id, tool_name)` tool policies persisted in the database via idempotent DDL/bootstrap so that policies survive backend restarts instead of being lost in RAM-only `ctx.toolToggles`. | MUST HAVE | SA4E-483 |
| 4 | **US-4:** As a Platform Administrator, I want to configure `Show/Hide`, `Masking`, and `Approval` per tool in the Admin Portal → MCP Management UI with full audit logging so that governance changes are traceable and immediately enforced. | MUST HAVE | SA4E-483 |
| 5 | **US-5:** As a Developer using the VS Code extension, I want the Tools & Approvals Manager to display the merged full tool catalog (local `TOOLS` + live MCP tools + persisted `sandbox_exec` grants) with approval status and backend policy badges so that I have complete visibility into every available and restricted tool. | MUST HAVE | SA4E-483 |
| 6 | **US-6:** As a Developer using the VS Code extension, I want to filter, search, refresh, revoke individual saved grants, and modal-confirm `Clear All` in the Tools & Approvals Manager so that I can precisely manage approvals without accidental mass deletion. | SHOULD HAVE | SA4E-483 |

---

### 2.3 Details of User Stories

#### Business Flow

**Step 1:** An Administrator opens **Admin Portal → MCP Management** and inspects the current list of tools per `server_id`, displaying each tool's `visibility`, `outputMasking`, and `requireApproval` policy.

**Step 2:** The Administrator updates one or more policy attributes for a `(server_id, tool_name)` pair (for example, hiding a sensitive tool or switching `outputMasking` from `pii-secrets` to `strict`).

**Step 3:** The Backend validates the policy mutation, upserts the record into the database policy table created via idempotent DDL/bootstrap, and logs an audit entry via `recordAudit`.

**Step 4:** When an AI Agent, API Client, or Extension invokes `GET /mcp/tools/list`, `find_tools`, or `POST /mcp/tools/call`, the Backend resolves caller identity and evaluates both `MCP_ACCESS.roleData.toolAccess` and persisted tool policy.

**Step 5:** If the tool is `hidden` or denied by RBAC, `GET /mcp/tools/list` and `find_tools` exclude it (unless the caller requests admin/policy metadata as authorized), and `POST /mcp/tools/call` rejects execution with `403 FORBIDDEN`.

**Step 6:** If allowed, the Backend executes the tool via `ToolRouter`, applies `outputMasking` (`none`, `pii-secrets`, or `strict`) to the response payload via `GovernedMasker` / `MaskingMiddleware`, and returns the sanitized payload (along with `requireApproval` metadata on listing endpoints).

**Step 7:** In VS Code, the Developer opens **Tools & Approvals Manager**, which merges local `TOOLS`, live `GET /mcp/tools/list` results with policy metadata, and persisted Memento grants (`workspaceState` and `globalState`). The Developer filters, searches, inspects badges, revokes individual grants, or clears all grants after confirming a modal dialog.

> **Note:** On backend startup, the idempotent DDL/bootstrap ensures the policy table exists without touching checksummed migration files in `sa4e_db.kb_schema_ledger`.

---

#### STORY 1 (US-1): Consistent Backend Enforcement of Visibility & RBAC

> As a Backend Security Administrator, I want tool visibility and `MCP_ACCESS.roleData.toolAccess` enforced on `GET /mcp/tools/list`, `find_tools`, and `POST /mcp/tools/call` so that hidden or unauthorized tools cannot be bypassed by callers who know the tool name.

**Requirement Details:**

1. In `backend/src/server/routes/tools.ts`, `POST /mcp/tools/call` must perform the same `MCP_ACCESS.roleData.toolAccess` authorization check that `GET /mcp/tools/list` performs for non-API-key session callers, plus the persisted `visibility` policy check for all callers (including API-key callers where applicable by server policy).
2. `find_tools` discovery results must exclude tools whose effective policy is `visibility: 'hidden'` or denied by the caller's `MCP_ACCESS.roleData.toolAccess`.
3. `GET /mcp/tools/list` must include policy metadata (`visibility`, `outputMasking`, `requireApproval`) for each visible tool (and optionally mark server-hidden tools only when explicitly authorized for catalog display in the extension's `Hidden by server` filter).

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `tool_name` | `string` | Yes | Target MCP tool name in `POST /mcp/tools/call` | `mem_get` |
| `server_id` | `string` | Yes | Owning MCP server identifier | `code-intel` |
| `visibility` | `'visible' \| 'hidden'` | Yes | Backend visibility policy state | `hidden` |
| `toolAccess` | `Record<string, { enabled?: boolean; tools?: Record<string, boolean> }>` | No | Existing RBAC map on `MCP_ACCESS.roleData` | `{ "code-intel": { "enabled": true, "tools": { "mem_get": false } } }` |

**Acceptance Criteria (Given/When/Then):**

1. **Given** a tool `(server_id, tool_name)` has `visibility = 'hidden'` in the persisted policy table, **When** a caller sends `GET /mcp/tools/list` or calls `find_tools`, **Then** the tool is excluded from callable discovery results (and if surfaced as metadata for authorized UI inspection, it is flagged `visibility: 'hidden'`).
2. **Given** a tool `(server_id, tool_name)` has `visibility = 'hidden'`, **When** a caller sends `POST /mcp/tools/call` directly with that `tool_name`, **Then** the backend does NOT invoke `router.route(...)` and responds with HTTP `403` and error code `FORBIDDEN`.
3. **Given** an authenticated session user lacks `MCP_ACCESS` permission or has `toolAccess[server].tools[tool_name] === false` (or `enabled === false`), **When** the user sends `POST /mcp/tools/call` for that tool, **Then** the backend responds with HTTP `403` and error code `FORBIDDEN` and logs the denial.
4. **Given** an authorized caller invokes a tool with `visibility = 'visible'`, **When** `POST /mcp/tools/call` executes, **Then** the request proceeds normally to `router.route(...)`.

**Validation Rules:**

- RBAC and `visibility` checks execute **before** `router.route(...)` is called.
- Missing or malformed `tool_name` continues to return `400 INVALID_REQUEST`.
- Unknown tool names (after auth/policy checks where appropriate) return `404 TOOL_NOT_FOUND`.

**Error Handling:**

- **Hidden tool invoked directly:** Return `403 { error: { code: 'FORBIDDEN', message: "Tool '<name>' is hidden by server policy" } }`.
- **RBAC check failure / DB lookup error:** Fail closed — return `403 FORBIDDEN` (and log warning with `userId` and `tool_name`), matching the fail-closed posture of `GET /mcp/tools/list`.

---

#### STORY 2 (US-2): Centralized Output Masking on Tool Responses

> As a Security Administrator, I want `POST /mcp/tools/call` to apply configured output masking (`none`, `pii-secrets`, `strict`) using existing masking primitives so that read-data tools do not leak PII or secrets to callers or LLMs.

**Requirement Details:**

1. Apply output masking in `POST /mcp/tools/call` after `router.route(...)` returns and before `c.json(result, 200)` is sent back to the caller/LLM.
2. Reuse existing primitives:
   - `backend/src/modules/memory/security/GovernedMasker.ts` (`PiiDetector`, `CredentialDetector`, `ContentMasker`)
   - `backend/src/modules/memory/masking/MaskingMiddleware.ts`
3. Support three masking modes per `(server_id, tool_name)`:
   - `'none'`: Return tool output unmodified.
   - `'pii-secrets'`: Mask detected PII and credentials/secrets (default for read-data tools such as `mem_get`, `mem_search`, `code_search`, `get_curated_context`, `jira_get_issue`, etc.).
   - `'strict'`: Apply strictest redaction preset available via existing masking primitives.
4. Mask recursively across nested JSON objects, arrays, and string values without corrupting JSON structure or non-string primitives (booleans, numbers, nulls).

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `outputMasking` | `'none' \| 'pii-secrets' \| 'strict'` | Yes | Masking level applied to tool response | `pii-secrets` |
| `result` | `unknown` | Yes | Tool execution output passed through masker | `{ "content": "token=[REDACTED]" }` |

**Acceptance Criteria (Given/When/Then):**

1. **Given** a read-data tool (e.g., `mem_get`, `mem_search`, `code_search`, `get_curated_context`, `jira_get_issue`) has no explicit override row in the policy table, **When** `POST /mcp/tools/call` returns data containing an email, phone number, API key, or bearer token, **Then** the default `'pii-secrets'` masking policy redacts those sensitive values before the HTTP response is returned.
2. **Given** a tool is configured with `outputMasking = 'strict'`, **When** `POST /mcp/tools/call` returns output, **Then** the strictest masking profile is applied across nested objects and arrays in the response payload.
3. **Given** a tool is configured with `outputMasking = 'none'`, **When** `POST /mcp/tools/call` returns output, **Then** the response payload is returned without redaction.
4. **Given** a tool returns non-string values (numbers, booleans, `null`), **When** masking runs, **Then** the response remains valid JSON with non-string types preserved.

**Validation Rules:**

- Only enum values `'none'`, `'pii-secrets'`, and `'strict'` are accepted for `outputMasking`.
- If the masker encounters an unexpected runtime error on a tool with masking enabled (`!= 'none'`), fail closed rather than returning unmasked sensitive content.

**Error Handling:**

- **Masking exception:** Log the error with `tool_name` and `outputMasking`, and return HTTP `500` `{ error: { code: 'MASKING_ERROR', message: 'Failed to sanitize tool output' } }` without leaking raw unmasked payload.

---

#### STORY 3 (US-3): Persistent Tool Policy Storage via Idempotent DDL/Bootstrap

> As a Platform Administrator, I want per-`(server_id, tool_name)` tool policies persisted in the database via idempotent DDL/bootstrap so that policies survive backend restarts instead of being lost in RAM-only `ctx.toolToggles`.

**Requirement Details:**

1. Create a persistent table keyed uniquely by `(server_id, tool_name)` using idempotent DDL (`CREATE TABLE IF NOT EXISTS ...`) executed at backend bootstrap/repository initialization.
2. **NEVER** edit existing canonical migration files whose checksums are tracked in `sa4e_db.kb_schema_ledger`.
3. Deprecate/replace volatile RAM-only `ctx.toolToggles` (`backend/src/server/routes/admin/context.ts`, lines 31 & 153) so both Admin Portal reads/writes (`mcp-admin-view.ts`) and runtime enforcement (`tools.ts`) share the single persisted source of truth.
4. Include audit metadata columns (`updated_by`, `updated_at`) on each policy row.

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| `server_id` | `TEXT` | Yes | MCP server identifier (composite PK part 1) | `code-intel` |
| `tool_name` | `TEXT` | Yes | Tool name (composite PK part 2) | `code_search` |
| `visibility` | `TEXT` | Yes | `'visible'` or `'hidden'` (default `'visible'`) | `visible` |
| `output_masking` | `TEXT` | Yes | `'none'`, `'pii-secrets'`, or `'strict'` | `pii-secrets` |
| `require_approval` | `TEXT` | Yes | `'default'` or `'always'` (default `'default'`) | `default` |
| `updated_by` | `TEXT` | No | Admin user ID who last updated the row | `admin-001` |
| `updated_at` | `TIMESTAMP` | Yes | UTC timestamp of last modification | `2026-12-27T04:30:00Z` |

**Acceptance Criteria (Given/When/Then):**

1. **Given** a fresh or existing database with checksummed migrations in `sa4e_db.kb_schema_ledger`, **When** the backend server starts, **Then** the idempotent bootstrap creates the tool policy table if absent without altering any existing migration file or triggering checksum mismatch.
2. **Given** an administrator sets `(code-intel, mem_get)` to `visibility = 'hidden'`, `outputMasking = 'strict'`, `requireApproval = 'always'`, **When** the backend restarts, **Then** the exact same policy values are returned by the Admin API and enforced by `tools.ts`.
3. **Given** the backend restarts multiple times, **When** bootstrap DDL runs repeatedly, **Then** existing policy rows remain intact and no DDL errors are thrown.

**Validation Rules:**

- Composite primary key `(server_id, tool_name)` prevents duplicate policy rows.
- Check/application validation enforces allowed enum values for `visibility`, `output_masking`, and `require_approval`.

**Error Handling:**

- **Invalid enum value on upsert:** Reject with `400 INVALID_REQUEST` before writing to DB.
- **Database unavailable during bootstrap:** Log error clearly at startup and fail safe (do not silently claim persistence succeeded).

---

#### STORY 4 (US-4): Admin Portal MCP Management Policy Controls & Audit Trail

> As a Platform Administrator, I want to configure `Show/Hide`, `Masking`, and `Approval` per tool in the Admin Portal → MCP Management UI with full audit logging so that governance changes are traceable and immediately enforced.

**Requirement Details:**

1. Extend the Admin Portal → MCP Management UI (`backend/src/server/routes/admin/mcp-admin-view.ts` and corresponding policy admin API routes) with per-tool controls:
   - `Show/Hide` toggle (`visibility`: `'visible' | 'hidden'`)
   - `Masking` selector (`outputMasking`: `'none' | 'pii-secrets' | 'strict'`)
   - `Approval` selector (`requireApproval`: `'default' | 'always'`)
2. Persist changes immediately through the backend policy repository (US-3).
3. Invoke `recordAudit` on every successful policy mutation, recording actor identity, action name, target `(server_id, tool_name)`, previous policy snapshot, and new policy snapshot.
4. Reflect persisted state accurately after full browser refresh.

**UI Specifications (Admin Portal → MCP Management):**

| No. | Name | Type | Required | Description | Note |
|-----|------|------|----------|-------------|------|
| 1 | Tool Name / Server | Text / Code | Yes | Displays `server_id` and `tool_name` | Read-only identifier |
| 2 | Visibility (`Show/Hide`) | Toggle / Button | Yes | Switches between `visible` and `hidden` | Persisted & audited |
| 3 | Masking (`outputMasking`) | Dropdown | Yes | Options: `none`, `pii-secrets`, `strict` | Default `pii-secrets` for read-data tools |
| 4 | Approval (`requireApproval`) | Dropdown | Yes | Options: `default`, `always` | Surfaced to extension metadata |
| 5 | Last Updated | Text | No | Shows `updated_at` and `updated_by` | Audit visibility |

**Acceptance Criteria (Given/When/Then):**

1. **Given** an authenticated admin with MCP management permissions opens **Admin Portal → MCP Management**, **When** the tool table loads, **Then** every tool displays its persisted `visibility`, `outputMasking`, and `requireApproval` controls.
2. **Given** the admin changes `mem_search` `outputMasking` from `'pii-secrets'` to `'strict'`, **When** the request completes, **Then** the DB row is updated, `recordAudit` writes an audit log entry containing before/after values, and the UI reflects `'strict'` even after page reload.
3. **Given** a non-admin user attempts to call the policy mutation endpoint, **When** the request arrives, **Then** the backend rejects it with `403 FORBIDDEN` and does not mutate the policy or emit a false success audit entry.

**Validation Rules:**

- Admin authentication and required permission check are mandatory on all policy mutation endpoints.
- Both `server_id` and `tool_name` must be non-empty strings.

**Error Handling:**

- **Failed save (network/server error):** Revert the UI control to its previous persisted value and display a clear error notification.

---

#### STORY 5 (US-5): Full Tool Catalog in VS Code Tools & Approvals Manager

> As a Developer using the VS Code extension, I want the Tools & Approvals Manager to display the merged full tool catalog (local `TOOLS` + live MCP tools + persisted `sandbox_exec` grants) with approval status and backend policy badges so that I have complete visibility into every available and restricted tool.

**Requirement Details:**

1. Upgrade `extension/src/sidebar/tool-approvals-panel.ts` from **Saved Tool Approvals** (Memento-only) to **Tools & Approvals Manager**.
2. Merge entries from three sources into a unified, deduplicated view:
   - Static local tool definitions (`TOOLS` from `extension/src/pi-agent/extensions/tool-definitions.ts`).
   - Live backend MCP tool list (`GET /mcp/tools/list`, including policy metadata `visibility`, `outputMasking`, `requireApproval`).
   - Persisted VS Code Memento grants (`sdlcAgents.sandbox.allowedDangerousArgs` via `extension/src/chat-panel/sandbox-approval-store.ts`, both `workspaceState` and `globalState`).
3. Each row displays:
   - Key / Tool Name
   - Type badge (`MCP Tool` / `Sandbox`)
   - Approval status badge (`Always Allow (workspace)` / `Always Allow (global)` / `Ask (default)`)
   - Backend Policy badge(s) (`Visible` / `Hidden`, `Masked: pii-secrets` / `Masked: strict`, `Approval: always`)
   - Action column: `Remove` button for saved grants (hidden/disabled for rows with no saved grant).

**UI Specifications (VS Code Webview — Tools & Approvals Manager):**

| No. | Name | Type | Required | Description | Note |
|-----|------|------|----------|-------------|------|
| 1 | Panel Title + Count | Label | Yes | `Tools & Approvals` with total / filtered count | Replaces `Saved Tool Approvals` |
| 2 | Key / Tool Name | Table Column (`code`) | Yes | Unique tool name or saved `sandbox_exec` approval key | Escaped for XSS safety |
| 3 | Type | Badge Column | Yes | `MCP Tool` or `Sandbox` | Visual distinction |
| 4 | Approval Status | Badge Column | Yes | `Always Allow (workspace)`, `Always Allow (global)`, or `Ask (default)` | Derived from Memento |
| 5 | Backend Policy | Badge Column | Yes | `Visible` / `Hidden`, `Masked: pii-secrets` / `Masked: strict`, `Approval: always` | Derived from live backend metadata |
| 6 | Action (`Remove`) | Button | No | Shown only on rows backed by a saved Memento grant | Preserves single-key/scope revocation |

**Acceptance Criteria (Given/When/Then):**

1. **Given** the developer has saved zero Memento grants, **When** they open **Tools & Approvals Manager** with the backend reachable, **Then** the table still renders the full catalog of local `TOOLS` and live MCP tools with `Ask (default)` approval status and backend policy badges.
2. **Given** a tool has both a live backend entry and a saved `workspaceState` grant, **When** the panel renders, **Then** the row displays `Always Allow (workspace)` alongside its backend policy badges and an active `Remove` button.
3. **Given** the backend marks a tool as `visibility: 'hidden'`, `outputMasking: 'strict'`, and `requireApproval: 'always'`, **When** the panel loads live metadata, **Then** the corresponding row displays `Hidden`, `Masked: strict`, and `Approval: always` badges.
4. **Given** the backend is unreachable or returns an error, **When** the panel loads, **Then** local `TOOLS` and persisted Memento grants still render cleanly with a non-blocking status indicator (no blank screen or unhandled exception).

**Validation Rules:**

- All dynamic strings rendered inside the webview HTML must be HTML-escaped (preserving existing CSP nonce security).
- Deduplication must preserve separate rows if the same key exists in both `workspaceState` and `globalState` scopes so each grant can be revoked independently.

**Error Handling:**

- **Backend fetch failure:** Fall back gracefully to local `TOOLS` + Memento grants; show a subtle banner indicating backend policy metadata could not be refreshed.

---

#### STORY 6 (US-6): Filtering, Search, Refresh, Single Revoke & Modal-Confirmed Clear All

> As a Developer using the VS Code extension, I want to filter, search, refresh, revoke individual saved grants, and modal-confirm `Clear All` in the Tools & Approvals Manager so that I can precisely manage approvals without accidental mass deletion.

**Requirement Details:**

1. Support filter buttons:
   - `All` (default)
   - `Saved only`
   - `Workspace`
   - `Global`
   - `Hidden by server`
2. Support live text search matching tool/key name, type, approval status, or policy badge text (case-insensitive).
3. Support `Refresh` button to re-fetch live `GET /mcp/tools/list` metadata and re-read Memento stores.
4. Support `Remove` button on individual saved grants to delete only that `(key, scope)` from `workspaceState` or `globalState`.
5. Support `Clear All` danger button that **always** opens a VS Code modal confirmation dialog before clearing both `workspaceState` and `globalState` grants. Disable `Clear All` when zero saved grants exist.

**Acceptance Criteria (Given/When/Then):**

1. **Given** the merged catalog contains local tools, MCP tools, workspace grants, global grants, and server-hidden tools, **When** the user clicks each filter (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`), **Then** only matching rows are displayed.
2. **Given** the user types a substring in the search box, **When** input changes, **Then** the table updates immediately to show only rows matching both the active filter and the search query.
3. **Given** the user clicks `Remove` on a workspace-scoped grant, **When** the action completes, **Then** only that key in `workspaceState` is removed while any same-named `globalState` grant remains intact.
4. **Given** the user clicks `Clear All` when at least one saved grant exists, **When** the VS Code modal confirmation dialog appears and the user clicks Cancel, **Then** no grants are removed. **When** the user confirms, **Then** all saved grants in `workspaceState` and `globalState` are cleared and the panel re-renders showing catalog tools with `Ask (default)`.

**Validation Rules:**

- `Clear All` must be disabled when total saved grant count equals `0`.
- `Remove` must specify both `key` and `scope` (`workspace` | `global`).

**Error Handling:**

- **Empty filter result:** Show a clear contextual empty state message (e.g., `"No tools match the current filter."`) rather than a blank table.

---

### 2.4 Business Rules

| Rule ID | Name | Description | Enforcement Point |
|---------|------|-------------|-------------------|
| `BR-01` | Composite Policy Key | Tool policy identity is uniquely defined by `(server_id, tool_name)`. | DB Policy Table |
| `BR-02` | Idempotent Bootstrap | Policy table creation MUST use idempotent DDL/bootstrap; existing canonical migration files with checksums in `sa4e_db.kb_schema_ledger` MUST NOT be edited. | Backend Startup |
| `BR-03` | Single Source of Truth | Persisted DB tool policy supersedes RAM-only `ctx.toolToggles` across Admin Portal and runtime tool routes. | Backend Routes |
| `BR-04` | Hidden Tool Block | A tool with `visibility = 'hidden'` is excluded from callable discovery (`GET /mcp/tools/list`, `find_tools`) and rejected with `403 FORBIDDEN` on `POST /mcp/tools/call`. | `tools.ts`, `find_tools` |
| `BR-05` | RBAC Call Parity | `POST /mcp/tools/call` enforces the same `MCP_ACCESS.roleData.toolAccess` check as `GET /mcp/tools/list` for session callers and fails closed on check errors. | `tools.ts` |
| `BR-06` | Default Read-Data Masking | Read-data tools (`mem_get`, `mem_search`, `code_search`, `get_curated_context`, `jira_get_issue`, etc.) default to `outputMasking = 'pii-secrets'` when no explicit policy row exists. | Backend Masking Layer |
| `BR-07` | Masking Failure Posture | When `outputMasking !== 'none'`, masking errors MUST fail closed (`500 MASKING_ERROR`) and never leak unmasked output. | `tools.ts` |
| `BR-08` | Audit Every Mutation | Every policy create/update/reset in Admin Portal MUST record an audit entry via `recordAudit` with before/after policy snapshots. | Admin Policy Route |
| `BR-09` | Extension Graceful Merge | Tools & Approvals Manager merges local `TOOLS`, live `GET /mcp/tools/list`, and Memento grants; backend outages MUST NOT hide local tools or saved grants. | `tool-approvals-panel.ts` |
| `BR-10` | Safe Mass Revocation | `Clear All` MUST require modal confirmation and only clears saved Memento grants (never alters backend server policies). | `tool-approvals-panel.ts` |

---

## 3. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| `GovernedMasker` / `MaskingMiddleware` | System / Internal | N/A | Existing PII, credential, and content masking primitives (`backend/src/modules/memory/security/GovernedMasker.ts`, `backend/src/modules/memory/masking/MaskingMiddleware.ts`). |
| `sa4e_db.kb_schema_ledger` | Database / Compliance | N/A | Tracks checksums of canonical migration files; constrains SA4E-483 to idempotent DDL/bootstrap. |
| `DatabaseManager` & `getDbAdapter()` | Infrastructure | SA4E-50 | Existing database facade initialized inside `backend/src/server/routes/admin/context.ts`. |
| `recordAudit` | System / Internal | N/A | Existing audit logging helper used for Admin Portal mutations. |
| `sandbox-approval-store.ts` | System / Internal | N/A | Manages `sdlcAgents.sandbox.allowedDangerousArgs` in VS Code `workspaceState` / `globalState`. |
| `tool-definitions.ts` | System / Internal | N/A | Provides static `TOOLS` catalog for merging in the Tools & Approvals Manager. |

---

## 4. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Product / Epic Owner | SA4E-411 Owner | Prioritize security/UX deliverables under Code Agent 16K epic | Epic `SA4E-411` |
| Backend Engineer | DEV Agent | Implement DB policy store, `tools.ts` enforcement & masking, Admin API & `recordAudit` | Pipeline Assignment |
| Extension / UI Engineer | UI / DEV Agent | Upgrade `tool-approvals-panel.ts` to full catalog & policy badges | Pipeline Assignment |
| Security Reviewer | Security Agent | Review RBAC parity, fail-closed masking, and audit coverage | Pipeline Assignment |
| QA Engineer | QA Agent | Author STP/STC and verify all AC (`Given/When/Then`) end-to-end | Pipeline Assignment |
| Scrum Master | SM Agent | Orchestrate phases, quality gates, and Jira transitions | `STATUS.json` |

---

## 5. Risks and Assumptions

### 5.1 Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Editing a checksummed migration file breaks `sa4e_db.kb_schema_ledger` verification | High | Medium | Enforce `BR-02`: use only idempotent `CREATE TABLE IF NOT EXISTS` DDL/bootstrap. |
| Output masking introduces latency or alters structured tool outputs unexpectedly | Medium | Medium | Reuse battle-tested `GovernedMasker` / `MaskingMiddleware`; mask only string leaves; allow `outputMasking: 'none'` for explicitly non-sensitive tools. |
| Existing callers or tests rely on invoking hidden/unpermitted tools directly | Medium | Medium | Surface clear `403 FORBIDDEN` messages and audit logs; verify default policy keeps operational tools `visible`. |
| Extension fails to display tools if backend is offline | Medium | High | Implement graceful degradation (`BR-09`): always display local `TOOLS` and saved Memento grants with offline notice. |
| `Clear All` clicked accidentally by developer | Low | Medium | Require VS Code modal confirmation dialog (`BR-10`) and disable button when no saved grants exist. |

### 5.2 Assumptions

- The list of read-data tools defaulting to `outputMasking = 'pii-secrets'` (including `mem_get`, `mem_search`, `code_search`, `get_curated_context`, `jira_get_issue`) will be finalized centrally in the FSD/TDD specification.
- `GET /mcp/tools/list` response format can be extended backward-compatibly with optional policy metadata fields without breaking existing MCP clients.
- `requireApproval: 'always'` is surfaced as backend metadata to the extension for UI display and downstream enforcement integration; this ticket does not rewrite the entire VS Code approval prompt flow outside metadata surfacing and manager visibility.
- `SA4E-454` returned HTTP 404 in Jira; epic `SA4E-411` is the confirmed parent epic (`STATUS.json`).

---

## 6. Non-Functional Requirements

| Category | Requirement | Details |
|----------|-------------|---------|
| Security | Fail-closed authorization & masking | Any RBAC/policy lookup error on `POST /mcp/tools/call` denies access (`403 FORBIDDEN`). Masking errors return `500 MASKING_ERROR` without exposing raw data. |
| Security | XSS / CSP hygiene | Extension webview keeps strict nonce-based CSP and HTML-escapes all merged tool names, keys, and badge labels. |
| Persistence & Reliability | Restart durability | Tool policies persist across backend restarts via DB storage; no dependency on RAM-only `ctx.toolToggles`. |
| Performance | Low policy & masking overhead | Policy evaluation should use indexed `(server_id, tool_name)` lookup (with optional short-lived cache invalidated on admin write) to keep tool call overhead minimal. |
| Auditability | Complete governance trail | Every Admin Portal policy mutation is recorded via `recordAudit` with actor, timestamp, target, and before/after values. |
| Usability | Graceful offline degradation | Tools & Approvals Manager renders local `TOOLS` + saved grants immediately even if the backend API is unreachable. |
| Maintainability | Reuse existing primitives | Reuse `GovernedMasker` (`PiiDetector`, `CredentialDetector`, `ContentMasker`) and `MaskingMiddleware`; do not duplicate masking logic. |

---

## 7. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-483 | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager | In Progress | Story | Main ticket |
| SA4E-411 | [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX | Open | Epic | Parent epic |
| SA4E-445 | Branch base for current workspace (`82414c2a`) | — | Related | Source branch / sister story |
| SA4E-466 | Related story under epic SA4E-411 | — | Related | Sister story under SA4E-411 |
| SA4E-454 | Referenced lookup (HTTP 404 in Jira) | N/A | N/A | Noted in `STATUS.json` |

---

## 8. Appendix

### Glossary

| Term | Definition |
|------|------------|
| `MCP` | Model Context Protocol — standard interface for exposing tools and resources to AI agents. |
| `MCP_ACCESS.roleData.toolAccess` | Existing RBAC permission JSON defining per-server and per-tool enablement for session users. |
| `outputMasking` | Policy attribute controlling response sanitization level: `'none'`, `'pii-secrets'`, or `'strict'`. |
| `requireApproval` | Policy attribute indicating approval expectation: `'default'` or `'always'`. |
| `visibility` | Policy attribute controlling whether a tool is exposed and callable: `'visible'` or `'hidden'`. |
| `Memento` | VS Code extension persistent key-value storage (`workspaceState` and `globalState`). |
| `recordAudit` | Backend admin helper for recording auditable configuration changes. |
| `sa4e_db.kb_schema_ledger` | Database ledger tracking checksums of canonical migration files (must not be broken). |

### Reference Documents

| Document / File | Location |
|-----------------|----------|
| Extension Tool Approvals Panel | `extension/src/sidebar/tool-approvals-panel.ts` |
| Sandbox Approval Store | `extension/src/chat-panel/sandbox-approval-store.ts` |
| Local Tool Definitions (`TOOLS`) | `extension/src/pi-agent/extensions/tool-definitions.ts` |
| Backend MCP Tools Routes | `backend/src/server/routes/tools.ts` |
| Admin Context (`ctx.toolToggles`) | `backend/src/server/routes/admin/context.ts` |
| Admin MCP View | `backend/src/server/routes/admin/mcp-admin-view.ts` |
| GovernedMasker | `backend/src/modules/memory/security/GovernedMasker.ts` |
| MaskingMiddleware | `backend/src/modules/memory/masking/MaskingMiddleware.ts` |
| Ticket Status | `documents/SA4E-483/STATUS.json` |

### Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Use Case Diagram | [use-case.png](diagrams/use-case.png) | [use-case.drawio](diagrams/use-case.drawio) |
| 2 | Business Flow Diagram | [business-flow.png](diagrams/business-flow.png) | [business-flow.drawio](diagrams/business-flow.drawio) |
