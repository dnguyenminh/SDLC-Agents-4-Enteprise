# Release Notes (RLN)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | `1.56.0` (dev build — **no version bump**, **no git tag**, **no merge/push**) |
| Release Date | 2026-12-27 |
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Target Environment | DEV Build Documentation (Promotion to SIT/UAT/PROD pending blocker fixes) |
| Author | DevOps Agent |
| Status | Draft — Documentation Only |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.1 | 2026-12-27 | Release Prep | Synced security matrix to **12/12 `FIXED`** (`PASS`), recorded `11/11` exported `.drawio` PNGs, and aligned bundle/test status with `SECURITY-DEPLOY-REVIEW.md` and `RELEASE_NOTE.md`. |

---

## 1. Highlights (What's New)

**SA4E-483** delivers centralized MCP tool governance in the backend and Admin Portal, alongside a unified **Tools & Approvals** catalog in the VS Code Extension:

| # | Highlight | Description | Impact |
|---|-----------|-------------|--------|
| 1 | **Centralized Backend Tool Policy** | Introduces `visibility` (`visible` / `hidden`), `outputMasking` (`none` / `pii-secrets` / `strict`), and `requireApproval` (`default` / `always`) stored in `mcp_tool_policies` and enforced across `GET /mcp/tools/list`, `find_tools`, `POST /mcp/tools/call`, and `execute_dynamic_tool`. | High |
| 2 | **Admin Portal Inline Policy Table** | Upgrades **Admin Portal → MCP Servers** expanded server rows with inline `Show / Hide` toggles, `Masking` & `Approval` selectors, summary counts, and `Save / Audit` status feedback with automatic error revert. | High |
| 3 | **VS Code `Tools & Approvals` Manager** | Merges static local tools, live backend MCP tools (with policy badges & 5s offline fallback), and saved `workspace` / `global` grants into one searchable catalog with 5 filter pills (`All`, `Saved only`, `Workspace`, `Global`, `Hidden by server`). | High |
| 4 | **Safer Grant Management** | Dual-scope grants display as separate rows for independent `Remove` actions (preserving raw `'tool:'`-prefixed keys). `Clear All` disables when empty and uses a modal confirmation clarifying that backend server policies are unaffected. | Medium |
| 5 | **Zero Schema-Ledger Impact** | `mcp_tool_policies` uses idempotent `CREATE TABLE IF NOT EXISTS` DDL bootstrap; zero canonical checksummed migrations in `sa4e_db.kb_schema_ledger` are modified. | Medium |

---

## 2. Security Fixes & Hardening

Based on [SECURITY-DEPLOY-REVIEW.md](SECURITY-DEPLOY-REVIEW.md), **12 of 12** tracked security findings (`SEC-483-01..10`, `NEW-483-01..02`) are now **`FIXED`** in code:

| ID | Severity | Status | Summary |
|----|----------|--------|---------|
| `SEC-483-01` | 🔴 Critical | **FIXED** | Confused-deputy bypass via `execute_dynamic_tool` closed — inner tool policy, RBAC, and strictest masking (`strict` > `pii-secrets` > `none`) enforced in both `tools.ts` and `OrchestrationModule.ts`. |
| `SEC-483-02` | 🟠 High | **FIXED** | `maskPiiSecretsText()` now scans fenced markdown code blocks with `CredentialDetector`; `'strict'` mode masks all PII/credentials (including inside code blocks) with `[REDACTED]`. |
| `SEC-483-04` | 🟡 Medium | **FIXED** | `?includeHidden=true` on `GET /mcp/tools/list` is restricted strictly to session callers holding `MCP_MANAGE` (never API-key callers). |
| `SEC-483-05` | 🟡 Medium | **FIXED** | `ToolOutputMasker` enforces `MAX_MASK_BYTES` (2 MB), `MAX_MASK_DEPTH` (32), circular reference handling (`'[CIRCULAR]'`), JSON-in-text recursion, and fail-closed `500 MASKING_ERROR`. |
| `SEC-483-06` | 🟡 Medium | **FIXED** | Extension webview uses CSPRNG CSP nonce (`crypto.randomBytes(16).toString('base64')`), strict CSP, and single-quote escaping in `escHtml`/`esc`. Admin table uses `React.createElement` (no `dangerouslySetInnerHTML`). |
| `SEC-483-07` | 🟡 Medium | **FIXED** | Audit calls standardize on `'mcp.tool_policy.update'`, include client IP as the 7th positional argument, and wrap `recordAudit()` in `try/catch` with `CRITICAL` logging (never rolling back security-tightening changes). |
| `SEC-483-08` | 🔵 Low | **FIXED** | Explicit `toolAccess[serverId] ?? toolAccess['*']` precedence enforced in `ToolPolicyEnforcer.ts`. |
| `SEC-483-09` | 🔵 Low | **FIXED** | Collision-free cache key `JSON.stringify([serverId, toolName])` with immediate write-through invalidation on `upsertPolicy()` and `resetPolicy()`. |

---

## 3. Technical Changes Summary

### 3.1 API Changes

| Type | Endpoint | Method | Description |
|------|----------|--------|-------------|
| New | `/api/admin/mcp/servers/:id/tools/:toolName/policy` | `PUT` | Persists partial policy updates (`visibility`, `outputMasking`, `requireApproval`) with Zod validation, `MCP_MANAGE` RBAC, and `recordAudit()`. |
| Modified | `/api/admin/mcp/servers/:id/tools/:toolName/toggle` | `POST` | Backward-compatible legacy toggle delegating to `ToolPolicyStore.upsertPolicy()` + `recordAudit()`. |
| Modified | `/mcp/tools/list` | `GET` | Filters hidden/RBAC-denied tools, gates `?includeHidden=true` to `MCP_MANAGE`, and attaches `{ serverId, policy }`. |
| Modified | `/mcp/tools/call` | `POST` | Enforces policy/RBAC before routing (including `execute_dynamic_tool` inner tools) and applies fail-closed output masking. |

### 3.2 Database & Configuration

- **Database:** New table `mcp_tool_policies` (`server_id`, `tool_name` composite PK) via idempotent `CREATE TABLE IF NOT EXISTS` DDL bootstrap. Zero changes to `sa4e_db.kb_schema_ledger`.
- **Default Policy (`BR-06`):** Read-data tools (`mem_get`, `mem_search`, `mem_generate`, `code_search`, `get_curated_context`, `get_module_context`, `jira_get_issue`) default to `outputMasking: 'pii-secrets'`.
- **Configuration:** No new required environment variables.
- **Extension Version:** Remains **`"1.56.0"`** (`extension/package.json`).

---

## 4. Breaking Changes & Backward Compatibility

**Breaking Changes: None.**

- Legacy `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle` remains supported and maps `{ enabled }` to `visibility`.
- Existing `sa4e_db.kb_schema_ledger` migrations and checksums are completely untouched.
- Default read-data tool masking (`'pii-secrets'`) is an intentional security-by-default enhancement; administrators may adjust per tool via the Admin Portal.
- The VS Code Extension gracefully degrades to offline/local catalog mode if the backend is unreachable (5s timeout).

---

## 5. Known Limitations & Deferred Items

### 5.1 Open Security & Production-Wiring Findings

**None.** All 12 findings (`SEC-483-01..10`, `NEW-483-01..02`) are **`FIXED`** and verified in [SECURITY-DEPLOY-REVIEW.md](SECURITY-DEPLOY-REVIEW.md):
- `NEW-483-01` (High — **`FIXED`**): Persistent `DatabaseAdapter` wired upfront in `HttpRouteRegistrar-routes.ts` + singleton upgrade via `attachAdapter()`.
- `NEW-483-02` (Medium — **`FIXED`**): Lazy `getOwningServer` callback wired into `createToolsRoute()`.
- `SEC-483-03` (High — **`FIXED`**): Runtime approval override enforced via `setToolPolicyOverrideChecker()` in `sandbox-approval-broker.ts` + `installRuntimeToolPolicyOverride()` in `tool-approvals-panel.ts` / `workspace-commands.ts`.
- `SEC-483-10` (Low — **`FIXED`**): `MCP_ACCESS` permission check runs before `404 TOOL_NOT_FOUND` / `503 MODULE_NOT_READY` on `POST /mcp/tools/call`.

### 5.2 Deferred Test & Verification Items (from `TEST-REPORT-SA4E-483.md`)

| ID | Area | Description |
|----|------|-------------|
| `GAP-01` | IT / DB Persistence | `tools-policy-routes.it.test.ts` uses in-memory `ToolPolicyStore(null)`; real SQLite `DatabaseAdapter` IT (`IT-11`, `IT-12`) deferred. |
| `GAP-02` | IT / Admin Auth | Admin policy handler IT stubs `requireAuth`/`requirePermission` and `recordAudit` instead of mounting the full admin router (`IT-14`, `IT-15`). |
| `GAP-03` | UT / Missing Cases | Standalone unit tests for `UT-12` (masker exception), `UT-20` (`tool-catalog-fetcher` timeout/401/bare array), and `UT-22` (`clearAll` / invalid `remove` scope) deferred. |
| `GAP-04` | PBT | `fast-check` property-based tests (`PBT-01..04`) deferred. |
| `GAP-05` | E2E-API / E2E-UI | `E2E-API-01..07` and Playwright `E2E-UI-01..06` deferred (require live backend + Admin Portal). |
| `GAP-06` | Manual SIT | `SIT-01..04` (VS Code Dark+/Light+ theme, offline banner UX, `Clear All` modal keyboard navigation) deferred. |

### 5.3 Documentation Assets Pending Outside Sandbox

- **UI Screenshots (`UG.md`):** Real running-app screenshots are pending live UAT capture after IDE reload & backend restart.
- **Diagram PNG Exports (`DPG.md`):** **11/11** `.drawio` diagrams in `documents/SA4E-483/diagrams/` have been exported to `.png` via `draw.io.exe`.

---

## 6. Testing Summary

| Level | Planned (STC) | Executed | Passed | Failed | Pass Rate (Executed) |
|-------|---------------|----------|--------|--------|----------------------|
| Unit Tests (`vitest`) | 22 | 25 | 25 | 0 | 100% |
| Integration Tests (`vitest` + Hono) | 16 | 9 | 9 | 0 | 100% |
| PBT / E2E-API / E2E-UI / Manual SIT | 21 | 0 | 0 | 0 | Deferred |
| TypeScript `tsc --noEmit` (`backend` & `extension`) | 2 | 2 | 2 | 0 | 100% |
| File Size Audit (`<= 200` lines) | 26 files | 26 | 26 | 0 | 100% |

**Phase 6 Verdict:** `CONDITIONAL PASS` (automated checks passing; backend `324/324` + extension suites green, 0 TS errors).  
**Phase 6.7 Security Deploy Review Verdict:** **`PASS`** (**12/12** findings `FIXED`).

---

## 7. Deployment & Rollback Reference

- Detailed deployment steps, the **3 required local extension sync paths**, post-deployment sanity tests, and rollback instructions are documented in [DPG.md](DPG.md).
- **Estimated Rollback Time:** 8–14 minutes (backend artifact revert + restore 3 backed-up `extension.js` files; `mcp_tool_policies` can safely remain in place).
- **No deployment, merge, tag, push, or version bump** has been performed in Phase 7 documentation generation.
