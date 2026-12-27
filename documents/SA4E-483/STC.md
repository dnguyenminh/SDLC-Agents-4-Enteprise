# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-483: [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Title | [Security/UX] Centralized Backend Tool Policy (Show/Hide, Output Masking, Approval) & Full Tool Catalog in Tools & Approvals Manager |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-27 |
| Status | Draft (Pending BA Review Gate) |
| Related STP | [STP.md](STP.md) (v1.0) |
| Related FSD | [FSD.md](FSD.md) (v1.1) |
| Related UI-SPEC | [UI-SPEC.md](UI-SPEC.md) (v1.0) |
| Related TDD | [TDD.md](TDD.md) (v1.0) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-27 | QA Agent | Initial 59 test cases across 6 test levels (PBT, UT, IT, E2E-API, E2E-UI, SIT) with 100% RTM |

---

## Test Case Summary

| Level | ID Range | Count | Automation | Tool / Framework | Primary Scope |
|-------|----------|-------|------------|------------------|---------------|
| PBT | PBT-01..PBT-04 | 4 | Automated | fast-check (≥100 runs) | Security & merge invariants |
| UT | UT-01..UT-22 | 22 | Automated | vitest | PolicyStore, Enforcer, Masker, Catalog Merge |
| IT | IT-01..IT-16 | 16 | Automated | vitest + Hono `app.request()` | Real routing, RBAC, masking, DB, audit |
| E2E-API | E2E-API-01..E2E-API-07 | 7 | Automated | vitest + fetch | Real server E2E, cache clear/restart, compat |
| E2E-UI | E2E-UI-01..E2E-UI-06 | 6 | Automated | Playwright | Admin Portal SPA & Extension Webview UI |
| SIT | SIT-01..SIT-04 | 4 | Manual | Browser / VS Code Host | Visual, theme/CSP, offline banner, modal a11y |
| **Total** | **59 TCs** | **59** | **55 Automated (93.2%)** | **4 Manual (6.8%)** | **100% US-1..US-6 & BR-01..BR-10** |

---

## 1. Property-Based Tests (PBT — fast-check)

### PBT-01: Hidden / RBAC-Denied Invariant Holds for Arbitrary Tool Names & Callers

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-01 |
| **Priority** | High |
| **Type** | Automated (`fast-check`, ≥100 runs) |
| **File** | `backend/src/server/tool-policy/__tests__/tool-policy-enforcer.pbt.test.ts` |
| **Traces To** | US-1, UC-01, BR-04, BR-05 |

**Property:** For any arbitrary non-empty `(serverId, toolName)` and any caller (`session` or `apiKey`), if `policy.visibility === 'hidden'`, then `enforceToolAccessAndPolicy(...)` ALWAYS returns `{ allowed: false }` with reason containing `"hidden"`. For any non-API-key session caller lacking `MCP_ACCESS` or having `toolAccess[serverId].tools[toolName] === false`, it ALWAYS returns `{ allowed: false }`.

---

### PBT-02: Output Masking Preserves JSON Structure & Non-String Primitives

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-02 |
| **Priority** | High |
| **Type** | Automated (`fast-check`, ≥100 runs) |
| **File** | `backend/src/server/tool-policy/__tests__/tool-output-masker.pbt.test.ts` |
| **Traces To** | US-2, UC-02, BR-06 |

**Property:** For any arbitrary acyclic JSON payload (depth ≤ 10, size ≤ 64 KB) containing numbers, booleans, `null`, arrays, and plain objects, `applyOutputMasking(payload, 'pii-secrets')` preserves exact object keys, array lengths, and strict equality (`===`) for all non-string primitives.

---

### PBT-03: Strict Mode Always Redacts Embedded Secrets Inside Arbitrary Fenced Code Blocks

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-03 |
| **Priority** | High |
| **Type** | Automated (`fast-check`, ≥100 runs) |
| **File** | `backend/src/server/tool-policy/__tests__/tool-output-masker.pbt.test.ts` |
| **Traces To** | US-2, UC-02, BR-07, TDD OI-01 |

**Property:** For any arbitrary markdown prefix/suffix and language tag (`ts`, `json`, `env`, `bash`, empty), when `"```" + lang + "\n" + secret + "\n```"` contains a valid synthetic email or API key (`sk-live-1234567890abcdef1234567890` / `alice.doe@example.com`), `applyOutputMasking(text, 'strict')` NEVER contains the raw secret substring and replaces it with `[REDACTED]`.

---

### PBT-04: Catalog Merge Preserves Every Saved Grant & Never Duplicates Same-Scope Keys

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-04 |
| **Priority** | Medium |
| **Type** | Automated (`fast-check`, ≥100 runs) |
| **File** | `extension/src/sidebar/__tests__/tool-catalog-merge.pbt.test.ts` |
| **Traces To** | US-5, UC-05, BR-09 |

**Property:** For any arbitrary sets of `localTools`, `remoteTools`, `workspaceKeys`, and `globalKeys`, `mergeToolCatalog(...)` emits at least one removable row for every unique `(rawKey, scope)` grant, keeps `workspace` and `global` rows distinct for identical keys, and contains zero duplicate `(key, scope)` pairs.

---

## 2. Unit Tests (UT — vitest)

### 2.1 `ToolPolicyEnforcer` (`backend/src/server/tool-policy/__tests__/tool-policy-enforcer.test.ts`)

#### UT-01: Hidden Policy Blocks Session Caller
- **Traces To:** US-1, UC-01, BR-04 | **Priority:** High
- **Input:** `serverId='code-intel'`, `toolName='mem_get'`, policy `{ visibility: 'hidden' }`, session caller with `MCP_ACCESS` and full `toolAccess`.
- **Expected:** Returns `{ allowed: false, reason: "Tool 'mem_get' is hidden by server policy" }`.

#### UT-02: Hidden Policy Blocks API-Key Caller
- **Traces To:** US-1, UC-01, AF-01-1, BR-04 | **Priority:** High
- **Input:** `caller = { userId: 'api-key-user', apiKey: true }`, policy `{ visibility: 'hidden' }`.
- **Expected:** Returns `{ allowed: false, reason: "Tool 'mem_get' is hidden by server policy" }`.

#### UT-03: Session Caller Denied by Server-Scoped `toolAccess[serverId]` & Wildcard `'*'`
- **Traces To:** US-1, UC-01, BR-05 | **Priority:** High
- **Input:** Case A: `toolAccess: { 'code-intel': { enabled: true, tools: { mem_get: false } } }`. Case B: `toolAccess: { 'atlassian': { enabled: true } }` (no `'code-intel'` or `'*'`). Case C: `toolAccess: { '*': { enabled: true, tools: { mem_get: true } } }`.
- **Expected:** Case A → `allowed: false`; Case B → `allowed: false` (no cross-server leak); Case C → `allowed: true`.

#### UT-04: Session Caller Without `MCP_ACCESS` Denied
- **Traces To:** US-1, UC-01, EF-01-2, BR-05 | **Priority:** High
- **Input:** `getPermissions` returns `[{ permissionId: 'KB_READ' }]` (no `MCP_ACCESS`).
- **Expected:** Returns `{ allowed: false, reason: 'Missing MCP_ACCESS permission' }`.

#### UT-05: Policy DB Error or RBAC Lookup Error Fails Closed
- **Traces To:** US-1, UC-01, EF-01-3, BR-05 | **Priority:** High
- **Input:** Case A: `policyRepo.getEffectivePolicy` rejects with `Error('DB down')`. Case B: `getPermissions` rejects with `Error('RBAC timeout')`.
- **Expected:** Both return `{ allowed: false }` (fail closed).

---

### 2.2 `ToolOutputMasker` (`backend/src/server/tool-policy/__tests__/tool-output-masker.test.ts`)

#### UT-06: `'none'` Mode Bypasses Masking Completely
- **Traces To:** US-2, UC-02, AF-02-1 | **Priority:** High
- **Input:** `{ content: 'alice.doe@example.com sk-live-1234567890abcdef1234567890' }`, level `'none'`.
- **Expected:** Exact payload returned unmodified.

#### UT-07: `'pii-secrets'` Masks Email, Phone & Bearer/API Key
- **Traces To:** US-2, UC-02, BR-06 | **Priority:** High
- **Input:** `{ email: 'alice.doe@example.com', phone: '+84-901-234-567', token: 'sk-live-1234567890abcdef1234567890', count: 42, ok: true, empty: null }`, level `'pii-secrets'`.
- **Expected:** Email, phone, and API key are redacted by `GovernedMasker`; `count === 42`, `ok === true`, `empty === null`.

#### UT-08: Nested MCP `content[i].text` Masked In Place
- **Traces To:** US-2, UC-02, AF-02-3, BR-06 | **Priority:** High
- **Input:** `{ content: [{ type: 'text', text: '{"owner":"alice.doe@example.com","key":"sk-live-1234567890abcdef1234567890"}' }] }`, level `'pii-secrets'`.
- **Expected:** `content[0].type === 'text'`; raw email and API key absent from `content[0].text`; string remains valid JSON.

#### UT-09: `'strict'` Mode Masks Inside Fenced Markdown Code Blocks with `[REDACTED]`
- **Traces To:** US-2, UC-02, AF-02-2, TDD OI-01 | **Priority:** High
- **Input:** ``"```env\nOPENAI_API_KEY=sk-live-1234567890abcdef1234567890\nCONTACT=alice.doe@example.com\n```"``, level `'strict'`.
- **Expected:** Both secret and email are replaced with full `[REDACTED]` (no partial prefix preserved).

#### UT-10: Cyclic Object Reference Guard Does Not Stack Overflow
- **Traces To:** US-2, UC-02, AF-02-4 | **Priority:** Medium
- **Input:** `const obj: any = { email: 'alice.doe@example.com' }; obj.self = obj;`, level `'pii-secrets'`.
- **Expected:** Returns without throwing `RangeError`; `email` is redacted.

#### UT-11: Depth > 32 & Size > 2 MB Fail Closed (`MaskingGateError`)
- **Traces To:** US-2, UC-02, EF-02-2, BR-07 | **Priority:** High
- **Input:** Case A: 35-level nested `{ a: { a: ... } }`. Case B: `{ blob: 'x'.repeat(2 * 1024 * 1024 + 1024) }`. Both at level `'pii-secrets'`.
- **Expected:** Both reject with `MaskingGateError`.

#### UT-12: Underlying Masker Exception Fails Closed (No Raw Leak)
- **Traces To:** US-2, UC-02, EF-02-1, BR-07 | **Priority:** High
- **Input:** Mock `getGovernedMasker().maskForStorage` throwing `Error('detector failure')` on payload `{ secret: 'sk-live-1234567890abcdef1234567890' }`, level `'strict'`.
- **Expected:** Throws `MaskingGateError`; error message does NOT contain raw secret.

---

### 2.3 `ToolPolicyStore` & `resolveServerId` (`backend/src/server/tool-policy/__tests__/tool-policy-store.test.ts`)

#### UT-13: Default Policy Resolution for Read-Data vs Non-Read-Data Tools
- **Traces To:** US-2, US-3, BR-01, BR-06 | **Priority:** High
- **Input:** Empty DB; call `getEffectivePolicy('code-intel', name)` for `mem_get`, `mem_search`, `mem_generate`, `code_search`, `get_curated_context`, `get_module_context`, `jira_get_issue`, and `mem_ingest`.
- **Expected:** All 7 read-data tools resolve `{ visibility: 'visible', outputMasking: 'pii-secrets', requireApproval: 'default', isDefault: true }`; `mem_ingest` resolves `outputMasking: 'none'`.

#### UT-14: Idempotent `bootstrapToolPolicyTable()` Preserves Rows Across Calls
- **Traces To:** US-3, UC-03, AF-03-1, BR-02 | **Priority:** High
- **Input:** Call `ensureSchema()`, upsert `(code-intel, mem_get)` → `hidden/strict/always`, call `ensureSchema()` again.
- **Expected:** Zero DDL errors; `(code-intel, mem_get)` retains `hidden/strict/always`.

#### UT-15: Cache Hit, 30s TTL Expiry & Immediate Write-Through Invalidation
- **Traces To:** US-3, UC-03, AF-03-2, BR-03 | **Priority:** High
- **Input:** Read policy (DB hit #1), read again (cache hit, DB still 1), `upsertPolicy()` to `hidden` (invalidates cache), read again (DB hit #2 returns `hidden`). Advance fake clock by `31_000 ms`, read again (DB hit #3).
- **Expected:** Exact DB read counts `1 → 1 → 2 → 3`; updated value visible immediately after upsert.

#### UT-16: `ToolPolicyPatchSchema` Validation & `resolveServerId()` Mapping
- **Traces To:** US-4, UC-04, EF-04-3, TDD OI-04 | **Priority:** High
- **Input:** Schema: `{}`, `{ visibility: 'secret' }`, `{ outputMasking: 'strict' }`. `resolveServerId`: proxied tool `'jira_get_issue'` (owning server `'atlassian'`), internal category `'memory'`, unknown category `'custom'`.
- **Expected:** `{}` and invalid enum fail Zod parse; `{ outputMasking: 'strict' }` passes. `resolveServerId` returns `'atlassian'`, `'code-intel'`, `'custom'`.

---

### 2.4 Extension Catalog Merge & Fetcher (`extension/src/sidebar/__tests__/tool-catalog-merge.test.ts`)

#### UT-17: Zero Saved Grants Still Renders Full Merged Catalog (`Ask (default)`)
- **Traces To:** US-5, UC-05, AF-05-1, BR-09 | **Priority:** High
- **Input:** `localTools=['mem_search','find_tools']`, `remoteTools=[{ name:'mem_search', policy:{ visibility:'visible', outputMasking:'pii-secrets', requireApproval:'default' } }, { name:'jira_get_issue', policy:{ visibility:'hidden', outputMasking:'strict', requireApproval:'always' } }]`, `workspaceKeys=[]`, `globalKeys=[]`.
- **Expected:** 3 rows (`find_tools`, `jira_get_issue`, `mem_search`), all `approvalStatus: 'Ask (default)'`, `removable: false`; `mem_search` deduplicated with live policy attached.

#### UT-18: Duplicate Key in Both `workspaceState` & `globalState` Renders 2 Independent Rows
- **Traces To:** US-5, UC-05, AF-05-4 | **Priority:** High
- **Input:** `workspaceKeys=['tool:mem_search']`, `globalKeys=['tool:mem_search']`.
- **Expected:** 2 distinct rows: `('tool:mem_search', 'workspace')` and `('tool:mem_search', 'global')`, both `removable: true`.

#### UT-19: `'tool:'` Prefix Stripped for Policy Lookup While Raw Key Preserved for Revocation
- **Traces To:** US-5, US-6, AF-05-3 | **Priority:** High
- **Input:** `workspaceKeys=['tool:mem_search','sandbox_exec:rm -rf']`, `remoteTools=[{ name:'mem_search', policy:{ visibility:'visible', outputMasking:'strict', requireApproval:'always' } }]`.
- **Expected:** `'tool:mem_search'` row has `kind: 'MCP Tool'`, `displayName: 'mem_search'`, `key: 'tool:mem_search'` (raw), and `policy.outputMasking === 'strict'`. `'sandbox_exec:rm -rf'` has `kind: 'Sandbox'`, `policy: undefined`.

#### UT-20: `tool-catalog-fetcher` Handles Timeout (5s), HTTP 401 & Bare Array Response
- **Traces To:** US-5, UC-05, EF-05-2, EF-05-3, BR-09 | **Priority:** High
- **Input:** Mock `fetch`: (a) 401 Unauthorized, (b) abort/timeout after 5,000 ms, (c) `200 [{ name: 'mem_get' }]` bare array.
- **Expected:** (a) & (b) return `{ tools: [], syncStatus: 'offline', error: <string> }` without throwing; (c) unwraps cleanly to `[{ name: 'mem_get' }]`, `syncStatus: 'synced'`.

#### UT-21: `tool-approvals-html` Escapes XSS & Uses Strict Nonce CSP
- **Traces To:** US-5, FSD §8 Security | **Priority:** High
- **Input:** `buildToolApprovalsHtml('abc123')` with malicious tool name `<img src=x onerror=alert(1)>`.
- **Expected:** HTML includes `script-src 'nonce-abc123'`; `esc()` renders `&lt;img src=x onerror=alert(1)&gt;`, zero raw `<img`.

#### UT-22: `Clear All` Message Handler No-Ops When 0 Grants & Validates `remove` Scope
- **Traces To:** US-6, UC-06, EF-06-1, EF-06-2, BR-10 | **Priority:** Medium
- **Input:** Send `{ type: 'clearAll' }` with empty Memento; send `{ type: 'remove', key: '', scope: 'workspace' }` and `{ type: 'remove', key: 'x', scope: 'invalid' }`.
- **Expected:** `showWarningMessage` NOT called when count is 0; invalid `remove` messages safely ignored without calling `memento.update`.

---

## 3. Integration Tests (IT — vitest + Hono `app.request()`)

> **Quality Gate:** IT tests MUST use real Hono routing (`app.request()`) and a real `ToolPolicyStore` + DB adapter (no mocking `router` or `ToolPolicyStore` internals).

### `backend/src/server/routes/__tests__/tools-policy.it.test.ts`

#### IT-01: `POST /mcp/tools/call` Returns `403 FORBIDDEN` on Hidden Tool (Router Not Called)
- **Traces To:** US-1, UC-01, EF-01-1, BR-04 | **Priority:** High
- **Preconditions:** `(code-intel, mem_get)` persisted with `visibility = 'hidden'`.
- **Action:** `app.request('/mcp/tools/call', { method: 'POST', headers: { Authorization: adminJwt }, body: JSON.stringify({ tool_name: 'mem_get', arguments: { id: '1' } }) })`.
- **Expected:** HTTP `403`, `{ error: { code: 'FORBIDDEN', message: "Tool 'mem_get' is hidden by server policy" } }`; spy on `router.route` call count = `0`.

#### IT-02: `POST /mcp/tools/call` Returns `403 FORBIDDEN` on Hidden Tool for API-Key Caller
- **Traces To:** US-1, UC-01, AF-01-1, BR-04 | **Priority:** High
- **Action:** Same as IT-01 using `X-API-Key: <valid-key>`.
- **Expected:** HTTP `403 FORBIDDEN`; `router.route` call count = `0`.

#### IT-03: `GET /mcp/tools/list` Hides Hidden Tools & Gates `?includeHidden=true` by `MCP_MANAGE`
- **Traces To:** US-1, UC-01, AF-01-2, AF-01-4, BR-04, TDD OI-06 | **Priority:** High
- **Action:** Call `GET /mcp/tools/list` (default), `GET /mcp/tools/list?includeHidden=true` as standard `MCP_ACCESS` user, and `GET /mcp/tools/list?includeHidden=true` as `MCP_MANAGE` admin.
- **Expected:** Default excludes `mem_get`; standard user with `?includeHidden=true` STILL excludes `mem_get`; admin with `?includeHidden=true` includes `mem_get` with `policy.visibility === 'hidden'`.

#### IT-04: `find_tools` Excludes Hidden & Disallowed Tools Without Consuming `top_k` Slots
- **Traces To:** US-1, UC-01, BR-04, TDD OI-02 | **Priority:** High
- **Preconditions:** Top-ranked match for `"memory"` is hidden `mem_get`; `mem_search` and `mem_ingest` are visible.
- **Action:** Invoke `find_tools` with `{ query: 'memory', top_k: 2 }` as standard user.
- **Expected:** Widened candidate window filters out `mem_get` and returns `2` visible permitted tools (`mem_search`, `mem_ingest`).

#### IT-05: `POST /mcp/tools/call` Enforces `MCP_ACCESS.roleData.toolAccess`
- **Traces To:** US-1, UC-01, EF-01-2, BR-05 | **Priority:** High
- **Preconditions:** Standard user has `toolAccess: { 'code-intel': { enabled: true, tools: { mem_search: false } } }`.
- **Action:** `POST /mcp/tools/call` with `{ tool_name: 'mem_search', arguments: { query: 'x' } }`.
- **Expected:** HTTP `403 FORBIDDEN`; `router.route` not invoked.

#### IT-06: `POST /mcp/tools/call` Returns `400 INVALID_REQUEST`, `401 UNAUTHORIZED`, `404 TOOL_NOT_FOUND`
- **Traces To:** US-1, UC-01, EF-01-4, EF-01-5 | **Priority:** Medium
- **Action:** (a) No auth header, (b) missing `tool_name`, (c) unknown tool `nonexistent_xyz`.
- **Expected:** (a) `401 UNAUTHORIZED`, (b) `400 INVALID_REQUEST`, (c) `404 TOOL_NOT_FOUND`.

#### IT-07: Default `'pii-secrets'` Masking on `mem_search` Without DB Override Row
- **Traces To:** US-2, UC-02, BR-06 | **Priority:** High
- **Preconditions:** No row for `(code-intel, mem_search)` in `mcp_tool_policies`; handler returns `{ results: [{ text: 'Contact alice.doe@example.com key sk-live-1234567890abcdef1234567890' }] }`.
- **Action:** `POST /mcp/tools/call` for `mem_search`.
- **Expected:** HTTP `200`; raw email and API key do NOT appear in response body.

#### IT-08: `'strict'` Masking Policy Masks Secret Inside Fenced Code Block
- **Traces To:** US-2, UC-02, TDD OI-01 | **Priority:** High
- **Preconditions:** `(code-intel, code_search)` policy set to `outputMasking: 'strict'`; handler returns fenced ` ```ts ` block with API key.
- **Action:** `POST /mcp/tools/call` for `code_search`.
- **Expected:** HTTP `200`; API key replaced with `[REDACTED]`.

#### IT-09: `'none'` Masking Policy Returns Tool Output Unmodified
- **Traces To:** US-2, UC-02, AF-02-1 | **Priority:** Medium
- **Preconditions:** `(code-intel, mem_search)` explicitly set to `outputMasking: 'none'`.
- **Action:** `POST /mcp/tools/call` returning synthetic email.
- **Expected:** HTTP `200`; email returned verbatim.

#### IT-10: Masking Failure Returns `500 MASKING_ERROR` Without Leaking Raw Payload
- **Traces To:** US-2, UC-02, EF-02-1, EF-02-2, BR-07 | **Priority:** High
- **Preconditions:** Tool with `outputMasking: 'strict'` returns 36-level deeply nested payload containing `sk-live-1234567890abcdef1234567890`.
- **Action:** `POST /mcp/tools/call`.
- **Expected:** HTTP `500`, `{ error: { code: 'MASKING_ERROR', message: 'Failed to sanitize tool output' } }`; raw secret absent from response.

#### IT-11: Concurrent Upserts to Same `(server_id, tool_name)` Succeed Without Duplicate Rows
- **Traces To:** US-3, UC-03, EF-03-3, BR-01 | **Priority:** High
- **Action:** Run `Promise.all` with 5 concurrent `upsertPolicy('code-intel', 'mem_search', ...)` calls.
- **Expected:** Zero PK/constraint errors; `SELECT COUNT(*)` for `('code-intel','mem_search')` equals `1`.

#### IT-12: Idempotent Bootstrap Leaves Existing `mcp_tool_policies` Rows Intact
- **Traces To:** US-3, UC-03, BR-02 | **Priority:** High
- **Action:** Upsert row, run `bootstrapToolPolicyTable(adapter)` again, query row.
- **Expected:** Row values unchanged; `kb_schema_ledger` untouched.

#### IT-13: Admin `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy` Persists & Records Audit
- **Traces To:** US-4, UC-04, BR-08 | **Priority:** High
- **Action:** Authenticated `MCP_MANAGE` admin sends `PUT /api/admin/mcp/servers/code-intel/tools/mem_search/policy` with `{ visibility: 'visible', outputMasking: 'strict', requireApproval: 'always' }`.
- **Expected:** HTTP `200 { success: true, policy: { ... } }`; `audit_log` contains entry with action `'UPDATE_TOOL_POLICY'`, target `'code-intel/mem_search'`, JSON `{ before, after }`.

#### IT-14: Non-Admin / Disallowed Server Rejected with `403 FORBIDDEN` (No Mutation / No Audit)
- **Traces To:** US-4, UC-04, EF-04-1, BR-08 | **Priority:** High
- **Action:** Caller without `MCP_MANAGE` (or with `allowedServers: ['atlassian']` targeting `code-intel`) calls `PUT .../policy`.
- **Expected:** HTTP `403 FORBIDDEN`; DB row unchanged; zero new `audit_log` rows.

#### IT-15: Legacy `POST /api/admin/mcp/servers/:id/tools/:toolName/toggle` Persists to DB & Audits
- **Traces To:** US-4, UC-04, AF-04-2, BR-03, BR-08 | **Priority:** High
- **Action:** Admin calls `POST /api/admin/mcp/servers/code-intel/tools/mem_get/toggle` with `{ enabled: false }`.
- **Expected:** HTTP `200`; `mcp_tool_policies` row updated to `visibility: 'hidden'`; `audit_log` row created with action `'TOGGLE_TOOL'`; `POST /mcp/tools/call` for `mem_get` returns `403 FORBIDDEN`.

#### IT-16: Audit Write Failure Keeps Committed Policy & Logs `CRITICAL`
- **Traces To:** US-4, UC-04, EF-04-4, TDD OI-03 | **Priority:** Medium
- **Preconditions:** Inject `recordAudit` stub that throws `Error('audit DB full')`.
- **Action:** Admin calls `PUT .../policy` with `{ visibility: 'hidden' }`.
- **Expected:** HTTP `200 OK`; `mcp_tool_policies` row IS persisted as `hidden`; `CRITICAL` structured error logged.

---

## 4. End-to-End API Tests (E2E-API — vitest + fetch)

### File: `backend/tests/e2e/tool-policy.e2e.test.ts`

#### E2E-API-01: Admin Hides Tool → Immediate `403 FORBIDDEN` on `POST /mcp/tools/call`
- **Traces To:** US-1, US-4, BR-03, BR-04 | **Priority:** High
- **Flow:** Admin `PUT .../mem_get/policy { visibility: 'hidden' }` → immediate `POST /mcp/tools/call { tool_name: 'mem_get' }` (no cache wait) → `403 FORBIDDEN` → Admin restores `visible` → `200 OK`.

#### E2E-API-02: Hidden Tool Excluded from `GET /mcp/tools/list` & `find_tools`
- **Traces To:** US-1, BR-04 | **Priority:** High
- **Flow:** Hide `mem_get` → verify absent from `GET /mcp/tools/list` and `find_tools` → verify present with `policy.visibility === 'hidden'` when `MCP_MANAGE` admin sends `GET /mcp/tools/list?includeHidden=true`.

#### E2E-API-03: Standard Session User Denied by `toolAccess` on Live Server
- **Traces To:** US-1, BR-05 | **Priority:** High
- **Flow:** Call `POST /mcp/tools/call` with restricted user JWT → `403 FORBIDDEN`.

#### E2E-API-04: Default & Strict Masking End-to-End Over HTTP
- **Traces To:** US-2, BR-06 | **Priority:** High
- **Flow:** Call `mem_search` (default `pii-secrets`) → verify email/API key redacted → switch to `strict` via Admin API → verify fenced code block redacted with `[REDACTED]`.

#### E2E-API-05: Fail-Closed `500 MASKING_ERROR` Over HTTP
- **Traces To:** US-2, BR-07 | **Priority:** High
- **Flow:** Trigger oversized (>2 MB) or >32-depth tool response with `outputMasking: 'pii-secrets'` → verify HTTP `500 MASKING_ERROR` and zero raw secret leakage.

#### E2E-API-06: Policy Persists Across Cache Clear & Backend Restart
- **Traces To:** US-3, BR-02, BR-03 | **Priority:** High
- **Flow:** Admin sets `(code-intel, mem_get)` to `hidden`/`strict`/`always` → clear in-memory cache / restart test server → `GET /api/admin/mcp/servers` and `POST /mcp/tools/call` still reflect `hidden`/`strict`/`always`.

#### E2E-API-07: Legacy Toggle & Internal `code-intel` Row Hydration Match DB
- **Traces To:** US-4, AF-04-2, AF-04-3, BR-03, BR-08 | **Priority:** High
- **Flow:** Call `POST /api/admin/mcp/servers/code-intel/tools/mem_get/toggle { enabled: false }` → `GET /api/admin/mcp/servers` → verify `code-intel` internal server entry shows `mem_get` with `enabled: false`, `visibility: 'hidden'`, and `audit_log` recorded.

---

## 5. End-to-End UI Tests (E2E-UI — Playwright)

### File: `backend/tests/e2e/tool-policy.ui.e2e.test.ts` (Reuses existing Playwright fixtures)

#### E2E-UI-01: Admin Portal Displays Inline `Show/Hide`, `Masking`, `Approval` Controls
- **Traces To:** US-4, UI-SPEC §3.3 | **Priority:** High
- **Playwright:** Navigate to `/admin` → click **MCP Servers** → expand `code-intel` → assert persistence banner (`UI-202`), `Show/Hide` toggle pill, `Masking` `<select>` (`none`, `pii-secrets`, `strict`), and `Approval` `<select>` (`default`, `always`) are visible.

#### E2E-UI-02: Admin Updates Policy & State Survives Full Page Reload
- **Traces To:** US-4, BR-08, UI-SPEC §3.4 | **Priority:** High
- **Playwright:** Change `mem_search` `Masking` to `strict` and `Approval` to `always` → assert green success toast (`UI-208`) and `✓ Saved · <actor>` cell → `page.reload()` → expand `code-intel` → assert `strict` and `always` remain selected.

#### E2E-UI-03: Admin Portal Reverts Control & Shows Error Toast on `500` Save Failure
- **Traces To:** US-4, EF-04-2, UI-SPEC `UI-209` | **Priority:** Medium
- **Playwright:** Intercept `PUT .../policy` returning `500` → click `Show/Hide` toggle on `mem_search` → assert red error toast (`role="alert"`) appears and toggle reverts to `● Visible`.

#### E2E-UI-04: Extension Webview Renders Merged Catalog & Policy Badges
- **Traces To:** US-5, UI-SPEC §2.4 | **Priority:** High
- **Playwright (webview HTML harness):** Load rendered HTML with mocked `catalog` payload containing local `TOOLS`, live MCP (`Hidden`, `Masked: strict`, `Approval: always`), `Always Allow (workspace)`, `Always Allow (global)`, and `Ask (default)` rows → assert all badges and `Tools & Approvals` count header render accurately.

#### E2E-UI-05: Extension Filters (`All` / `Saved only` / `Workspace` / `Global` / `Hidden by server`), Search & Single `Remove`
- **Traces To:** US-6, UI-SPEC §2.3 | **Priority:** High
- **Playwright:** Click each of the 5 filter pills verifying row sets → type `mem_search` into search box → assert case-insensitive intersection filtering → click `Remove` on `('tool:mem_search', 'workspace')` → assert `{ type: 'remove', key: 'tool:mem_search', scope: 'workspace' }` posted and global row stays intact.

#### E2E-UI-06: Extension `Clear All` Disabled at 0 Grants & Modal Confirmation Flow
- **Traces To:** US-6, BR-10, UI-SPEC `UI-105`/`UI-108` | **Priority:** Medium
- **Playwright:** With 2 saved grants, verify `Clear All` is enabled and posts `{ type: 'clearAll' }`; with 0 saved grants, verify `Clear All` has `disabled` attribute while catalog rows remain visible with `Ask (default)`.

---

## 6. Manual System Integration Tests (SIT — Visual / UX / Host Only)

#### SIT-01: Admin Portal Expanded Policy Table Visual & Responsive Check
- **Traces To:** US-4, UI-SPEC §3.5 | **Priority:** Low
- **Steps:** Open `/admin` → **MCP Servers** → expand `code-intel` at `1440px` and `1024px`. Verify badges, toggle switches, contrast, horizontal scroll wrapper `<1024px`, and zero console errors. Capture `evidence/SIT-01-admin-policy.png`.

#### SIT-02: VS Code Tools & Approvals Panel Theme & Contrast Check
- **Traces To:** US-5, UI-SPEC §2.7 | **Priority:** Low
- **Steps:** Open **Tools & Approvals** in VS Code Extension Host under Dark+ and Light+ themes. Verify `var(--vscode-*)` colors, badge contrast ≥ 4.5:1, and zero CSP/console errors in Webview DevTools. Capture `evidence/SIT-02-vscode-themes.png`.

#### SIT-03: Backend Offline Graceful Degradation Banner UX
- **Traces To:** US-5, AF-05-2, BR-09 | **Priority:** Medium
- **Steps:** Stop backend server → open **Tools & Approvals** and click `Refresh`. Verify amber `UI-106` offline banner appears within ~5s and local `TOOLS` + saved Memento grants remain fully visible and removable. Capture `evidence/SIT-03-offline-banner.png`.

#### SIT-04: Modal Confirmation Focus, Cancel & Keyboard Navigation for `Clear All`
- **Traces To:** US-6, AF-06-1, BR-10, UI-SPEC §2.7 | **Priority:** Medium
- **Steps:** Tab through filter pills (`Space`/`Enter`), click `Clear All` → verify native VS Code modal clearly states *"Backend server policies are NOT affected."* → click **Cancel** (grants intact) → click `Clear All` → confirm (**grants cleared**, backend policy untouched). Capture `evidence/SIT-04-clear-all-modal.png`.

---

## 7. Requirements Traceability Matrix (RTM)

| Requirement / Rule | Source | Test Cases | Coverage |
|--------------------|--------|------------|----------|
| **US-1 / UC-01:** Visibility & RBAC Enforcement | BRD §2.3, FSD §3.1 | PBT-01, UT-01..05, IT-01..06, E2E-API-01..03 | ✅ 100% |
| **US-2 / UC-02:** Centralized Output Masking | BRD §2.3, FSD §3.2 | PBT-02..03, UT-06..12, IT-07..10, E2E-API-04..05 | ✅ 100% |
| **US-3 / UC-03:** Persistent DB Policy (Idempotent DDL) | BRD §2.3, FSD §3.3 | UT-13..15, IT-11..12, E2E-API-06 | ✅ 100% |
| **US-4 / UC-04:** Admin Portal Controls & Audit | BRD §2.3, FSD §3.4 | UT-16, IT-13..16, E2E-API-07, E2E-UI-01..03, SIT-01 | ✅ 100% |
| **US-5 / UC-05:** Extension Merged Full Tool Catalog | BRD §2.3, FSD §3.5 | PBT-04, UT-17..21, E2E-UI-04, SIT-02..03 | ✅ 100% |
| **US-6 / UC-06:** Filters, Search, Refresh, Remove & Clear All | BRD §2.3, FSD §3.6 | UT-22, E2E-UI-05..06, SIT-04 | ✅ 100% |
| **BR-01:** Composite Policy Key `(server_id, tool_name)` | FSD §3.7 | UT-13, IT-11 | ✅ 100% |
| **BR-02:** Idempotent Bootstrap (No Migration Edits) | FSD §3.7 | UT-14, IT-12, E2E-API-06 | ✅ 100% |
| **BR-03:** Single Source of Truth (DB supersedes RAM) | FSD §3.7 | UT-15, IT-15, E2E-API-01, E2E-API-06..07 | ✅ 100% |
| **BR-04:** Hidden Tool Block (list, find_tools, call) | FSD §3.7 | PBT-01, UT-01..02, IT-01..04, E2E-API-01..02 | ✅ 100% |
| **BR-05:** RBAC Call Parity & Fail-Closed Lookup | FSD §3.7 | PBT-01, UT-03..05, IT-05..06, E2E-API-03 | ✅ 100% |
| **BR-06:** Default Read-Data Masking (`pii-secrets`) | FSD §3.7 | PBT-02, UT-06..08, UT-13, IT-07, E2E-API-04 | ✅ 100% |
| **BR-07:** Fail-Closed Masking (`500 MASKING_ERROR`) | FSD §3.7 | PBT-03, UT-09..12, IT-08, IT-10, E2E-API-05 | ✅ 100% |
| **BR-08:** Audit Every Policy Mutation (`recordAudit`) | FSD §3.7 | IT-13..16, E2E-API-07, E2E-UI-02 | ✅ 100% |
| **BR-09:** Extension Graceful Merge & Offline Fallback | FSD §3.7 | PBT-04, UT-17..20, E2E-UI-04, SIT-02..03 | ✅ 100% |
| **BR-10:** Safe Mass Revocation (Modal Clear All) | FSD §3.7 | UT-22, E2E-UI-06, SIT-04 | ✅ 100% |
| **TDD OI-01..OI-06 Decisions** | TDD §2.3 | PBT-03, UT-09, UT-16, IT-03..04, IT-08, IT-16 | ✅ 100% |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| User Stories (`US-1`..`US-6`) | 6 | 6 | **100%** |
| Use Cases (`UC-01`..`UC-06`) | 6 | 6 | **100%** |
| Business Rules (`BR-01`..`BR-10`) | 10 | 10 | **100%** |
| Error Codes (`400`, `401`, `403`, `404`, `500 MASKING_ERROR`) | 5 | 5 | **100%** |
| **Overall** | **27** | **27** | **100%** |
