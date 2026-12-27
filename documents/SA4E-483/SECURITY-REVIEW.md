# 🔒 Security Design Review — SA4E-483

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-483 |
| Epic | SA4E-411 — `[EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX` |
| Phase | Phase 3.7 — Design Security Review |
| Date | 2026-12-27 |
| Reviewer | Security Agent |
| Reviewed Artifacts | [TDD.md](TDD.md) (v1.0), [FSD.md](FSD.md) (v1.1), [UI-SPEC.md](UI-SPEC.md) (v1.0) |
| Spot-Checked Code | `backend/src/server/routes/tools.ts`, `backend/src/modules/orchestration/OrchestrationModule.ts`, `backend/src/modules/memory/masking/maskers/ContentMasker.ts`, `backend/src/server/routes/admin/mcp-admin-handlers.ts`, `backend/src/server/routes/admin/mcp-admin-view.ts`, `backend/src/admin/db/audit.ts`, `extension/src/sidebar/tool-approvals-panel.ts`, `backend/src/viewer/admin/index.html` |
| Verdict | **`PASS_WITH_CONDITIONS`** |

---

## Executive Summary

The SA4E-483 design correctly establishes the **Code-Intel Backend Server** as the single enforcement boundary for MCP tool policies (`visibility`, `outputMasking`, `requireApproval`), eliminates volatile RAM `ctx.toolToggles`, preserves checksummed canonical migrations (`sa4e_db.kb_schema_ledger`), and introduces fail-closed semantics (`403 FORBIDDEN` on RBAC/policy errors, `500 MASKING_ERROR` on masking failures).

However, cross-checking the design against the existing repository uncovered **1 Critical** and **2 High** design gaps that must be mitigated by DEV during Phase 5 before Phase 6 security verification:

1. **`execute_dynamic_tool` confused-deputy bypass (Critical):** `TDD.md` §6.2 enforces policy and output masking only for the outer `tool_name` on `POST /mcp/tools/call`, leaving `execute_dynamic_tool` as a bypass for hidden tools, RBAC-denied tools, and `outputMasking`.
2. **Code-block secret leakage under default `'pii-secrets'` mode (High):** `ContentMasker.extractCodeBlocks()` skips fenced markdown code blocks (` ```...``` `). Because default read-data tools (`mem_get`, `mem_search`, `code_search`, `get_curated_context`, `get_module_context`) predominantly return code/markdown blocks, credentials inside them will leak unmasked under `'pii-secrets'`.
3. **`requireApproval: 'always'` vs. cached Memento `"Always Allow"` grants (High):** The design surfaces `requireApproval` as metadata only, without specifying that the extension must ignore/override existing `workspaceState`/`globalState` `"Always Allow"` grants when the server mandates `'always'`.

### Severity Summary

| Severity | Count | Findings |
|----------|-------|----------|
| 🔴 Critical | 1 | `SEC-483-01` |
| 🟠 High | 2 | `SEC-483-02`, `SEC-483-03` |
| 🟡 Medium | 4 | `SEC-483-04`, `SEC-483-05`, `SEC-483-06`, `SEC-483-07` |
| 🔵 Low | 3 | `SEC-483-08`, `SEC-483-09`, `SEC-483-10` |
| **Total** | **10** | — |

### Verdict: **`PASS_WITH_CONDITIONS`**

Implementation may proceed to Phase 5 **on condition** that all **Critical** and **High** mitigations (`SEC-483-01`, `SEC-483-02`, `SEC-483-03`) are implemented and covered by automated tests in Phase 5, and **Medium** findings (`SEC-483-04`..`SEC-483-07`) are resolved in the same PR.

---

## Detailed Findings & Required Mitigations

### 🔴 `SEC-483-01` — Confused-Deputy Bypass via `execute_dynamic_tool`

| Attribute | Value |
|-----------|-------|
| **Severity** | 🔴 Critical |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-441: Unintended Proxy or Intermediary ('Confused Deputy') |
| **Location** | `TDD.md` §6.2; `backend/src/modules/orchestration/OrchestrationModule.ts:101-125` |

**Description:**
`TDD.md` §6.2 enforces `enforceToolAccessAndPolicy(serverId, tool_name, ...)` and `applyOutputMasking(result, policy.outputMasking)` on `POST /mcp/tools/call` for the **outer** `tool_name`. However, `OrchestrationModule.ts` exposes `execute_dynamic_tool`, which dynamically proxies **any** child MCP server tool or internal registry tool specified in `args.toolName || args.tool_name`:

```ts
// Caller invokes POST /mcp/tools/call:
{
  "tool_name": "execute_dynamic_tool",
  "arguments": {
    "toolName": "mem_get", // or any hidden/RBAC-denied tool
    "arguments": { "id": "..." }
  }
}
```

Because `execute_dynamic_tool` itself defaults to `visibility: 'visible'` and `outputMasking: 'none'`, an attacker or prompt-injected agent can bypass:
1. `visibility === 'hidden'` blocking (`BR-04`),
2. per-server / per-tool `MCP_ACCESS.roleData.toolAccess` RBAC (`BR-05`), and
3. `outputMasking` (`'pii-secrets'` / `'strict'`, `BR-06`/`BR-07`).

**Required Mitigation (Phase 5 — Mandatory):**
- In `tools.ts` (before invoking `router.route` for `execute_dynamic_tool`) **and/or** inside `OrchestrationModule`'s `execute_dynamic_tool` handler:
  1. Extract the inner `innerToolName = String(args.toolName || args.tool_name || '')`. Reject with `400 INVALID_REQUEST` if missing.
  2. Resolve the inner tool's canonical `serverId` via `resolveServerId(innerToolName, category, getOwningServer)`.
  3. Run `enforceToolAccessAndPolicy(innerServerId, innerToolName, caller, store, getUserPermissions)` **before** executing or proxying. Return `403 FORBIDDEN` if denied or lookup fails.
  4. Apply `applyOutputMasking(result, innerPolicy.outputMasking)` to the inner tool result (failing closed with `500 MASKING_ERROR` if masking fails).
- Also add an integration test verifying `POST /mcp/tools/call` with `tool_name: "execute_dynamic_tool"` targeting a `hidden` tool returns `403` and targeting `mem_search` applies masking.

---

### 🟠 `SEC-483-02` — Secret/PII Leakage Inside Fenced Code Blocks Under Default `'pii-secrets'` Mode

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 High |
| **OWASP Category** | A02:2021 — Cryptographic Failures / A04:2021 — Insecure Design |
| **CWE** | CWE-200: Exposure of Sensitive Information to an Unauthorized Actor |
| **Location** | `TDD.md` §2.3 (`OI-01`), §3.3; `backend/src/modules/memory/masking/maskers/ContentMasker.ts:20-33,56-73` |

**Description:**
`TDD.md` (`OI-01`) states that `'pii-secrets'` delegates directly to `getGovernedMasker().maskForStorage(text)`, which uses `ContentMasker.extractCodeBlocks()` to skip everything inside ```` ```...``` ```` blocks. While preserving code blocks is desirable for general KB prose, the **default read-data tools** (`mem_get`, `mem_search`, `code_search`, `get_curated_context`, `get_module_context`) **primarily return source code and markdown fenced snippets**. Any API key, JWT, password, or connection string placed inside a fenced code block (e.g., ```` ```ts\nconst token = "sk-...";\n``` ````) will pass through `'pii-secrets'` completely unmasked.

**Required Mitigation (Phase 5 — Mandatory):**
- Either:
  1. **(Recommended)** Run `CredentialDetector` (secrets: `api_key`, `jwt`, `password`, `connection_string`, `private_key`) **even inside fenced code blocks** in `'pii-secrets'` mode (only skipping PII like example emails/IPs in code blocks if desired), while `'strict'` masks **both** PII and credentials inside code blocks with full `[REDACTED]`; **or**
  2. Default `DEFAULT_READ_DATA_TOOLS` to `'strict'` until code-block-aware credential masking is added.
- Add unit tests in `ToolOutputMasker` verifying that an API key / JWT / connection string inside ```` ```env ... ``` ```` is redacted under **both** `'pii-secrets'` and `'strict'`.

---

### 🟠 `SEC-483-03` — Server-Mandated `requireApproval: 'always'` Bypass via Cached Extension Grants

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 High |
| **OWASP Category** | A01:2021 — Broken Access Control / A04:2021 — Insecure Design |
| **CWE** | CWE-863: Incorrect Authorization |
| **Location** | `TDD.md` §5, §6.1; `FSD.md` §3.5; `UI-SPEC.md` §2.4 |

**Description:**
The design surfaces `policy.requireApproval` (`'default' | 'always'`) from `GET /mcp/tools/list` as a badge in `Tools & Approvals Manager`, but does not enforce it at approval-check time in the extension (nor explain how it interacts with existing `SANDBOX_ALLOWED_KEYS` entries in `workspaceState` / `globalState`). If a user previously clicked "Always Allow" for a tool (`tool:foo`), and an admin later sets `requireApproval: 'always'` in the Admin Portal, the extension will silently honor the stale local Memento grant and skip the confirmation prompt.

**Required Mitigation (Phase 5 — Mandatory):**
- Document and enforce in the extension approval flow (when checking `SANDBOX_ALLOWED_KEYS`) that if the backend policy for that tool specifies `requireApproval === 'always'`, **local `"Always Allow"` Memento grants MUST NOT auto-approve the call** (always prompt the user; hide/suppress the "Always Allow" option or show *"Overridden by server policy: Approval always required"*).
- Also reflect this precedence in `Tools & Approvals Manager` (`UI-107`) so a row that has both a saved grant and `Approval: always` clearly displays `Prompted (server override)` rather than misleadingly showing `Always Allow`.

---

### 🟡 `SEC-483-04` — Shared `X-Include-Hidden: true` Header Allows Hidden Tool Enumeration by Any API Key Holder

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟡 Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-200: Exposure of Sensitive Information |
| **Location** | `TDD.md` §2.3 (`OI-06`), §6.1 |

**Description:**
`TDD.md` (`OI-06`) allows `GET /mcp/tools/list?includeHidden=true` for either `MCP_MANAGE` session callers **or** any valid API key caller sending `X-Include-Hidden: true`. Because `resolveCallerIdentity()` checks a single shared `CODE_INTEL_API_KEY` env var (`tools.ts:29-33`), any agent or client holding that API key can self-declare `X-Include-Hidden: true` to enumerate hidden tool names and descriptions.

**Required Mitigation:**
- Only honor `?includeHidden=true` for **session callers with `MCP_MANAGE`** (preferred), OR gate API-key `includeHidden` behind an explicit server-side opt-in env flag (e.g., `CODE_INTEL_API_KEY_ALLOW_INCLUDE_HIDDEN=true`, default `false`).
- Ensure the VS Code extension handles `includeHidden` omission gracefully (no error when backend omits hidden tools for non-`MCP_MANAGE` callers).

---

### 🟡 `SEC-483-05` — `ToolOutputMasker` Traversal & Serialization Edge Cases

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟡 Medium |
| **OWASP Category** | A02:2021 — Cryptographic Failures / A04:2021 — Insecure Design |
| **CWE** | CWE-755: Improper Handling of Exceptional Conditions |
| **Location** | `TDD.md` §4.1; `FSD.md` §6.2 |

**Description:**
In `FSD.md` §6.2's `applyOutputMasking()` pseudocode:
1. Returning the raw `node` on `seen.has(node)` leaves cyclic references pointing to the **unmasked** original object (and causes `JSON.stringify` inside `c.json()` to throw anyway).
2. `Object.entries(node)` misses custom `toJSON()` outputs, `Buffer`/`Uint8Array` payloads, `Map`/`Set`, and `BigInt` — potentially allowing unmasked data to pass through `toJSON()` or throw after masking.
3. If `safeByteLength(payload)` swallows a serialization exception and returns `0`, it silently bypasses `MAX_MASK_BYTES`.

**Required Mitigation:**
- Pre-normalize non-plain objects by running a bounded JSON round-trip (`JSON.stringify` / `JSON.parse`) inside `try/catch` before masking — if `JSON.stringify` throws (e.g., circular ref, `BigInt`) or byte length exceeds `MAX_MASK_BYTES` (`2 MB`), throw `MaskingGateError` (`500 MASKING_ERROR`, fail closed).
- Normalize `content[i].text` string leaves explicitly (and handle JSON-encoded strings inside `text` so quotes/escapes don't break secret regexes, e.g., `\"sk-...\"`).
- Keep `WeakSet` + `MAX_MASK_DEPTH = 32` as defense-in-depth; replace detected cycles with `'[CIRCULAR]'` rather than returning the raw unmasked object.

---

### 🟡 `SEC-483-06` — Weak CSP Nonce & Incomplete HTML Escaping in Extension Webview

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟡 Medium |
| **OWASP Category** | A03:2021 — Injection (XSS) / A05:2021 — Security Misconfiguration |
| **CWE** | CWE-338: Use of Cryptographically Weak PRNG / CWE-79: Cross-site Scripting |
| **Location** | `extension/src/sidebar/tool-approvals-panel.ts:95,153`; `TDD.md` §5 (`tool-approvals-html.ts`) |

**Description:**
The existing webview panel generates its CSP nonce using `String(Date.now()) + String(Math.random()).slice(2)` (line 153), which is predictable and not cryptographically secure. Additionally, `esc()` (line 95) escapes `&`, `<`, `>`, and `"`, but omits single quotes (`'`).

**Required Mitigation:**
- When extracting `extension/src/sidebar/tool-approvals-html.ts`, replace the nonce generator with Node's CSPRNG:
  ```ts
  import * as crypto from 'crypto';
  const nonce = crypto.randomBytes(16).toString('base64');
  ```
- Extend `esc()` to also escape `'` as `&#39;`.
- Retain `default-src 'none'; script-src 'nonce-${nonce}';` and avoid using `innerHTML` with unescaped server-supplied strings (`serverId`, `toolName`, `description`, `error`). For the Admin Portal (`backend/src/viewer/admin/index.html`), rely strictly on React JSX auto-escaping — do **not** introduce `dangerouslySetInnerHTML`.

---

### 🟡 `SEC-483-07` — `recordAudit()` Failure Handling, Missing IP, & Action-Name Drift

| Attribute | Value |
|-----------|-------|
| **Severity** | 🟡 Medium |
| **OWASP Category** | A09:2021 — Security Logging and Monitoring Failures |
| **CWE** | CWE-778: Insufficient Logging |
| **Location** | `TDD.md` §2.3 (`OI-03`), §4.3; `backend/src/admin/db/audit.ts:27-44`; `UI-SPEC.md` `UI-210` |

**Description:**
1. `backend/src/admin/db/audit.ts` line 27 documents `recordAudit()` as *"Fire-and-forget: errors are silently ignored"*, yet lines 40–44 actually `await adapter.runAsync(...)` and **propagate** DB errors.
2. `TDD.md` §4.3 calls `recordAudit()` with 6 positional arguments, omitting the 7th `ip` argument.
3. Action-name mismatch: `TDD.md` §4.3 uses `'UPDATE_TOOL_POLICY'`, while `UI-SPEC.md` (`UI-210`) documents `'mcp.tool_policy.update'`.

**Required Mitigation:**
- In `mcp-policy-handlers.ts` and `toggleAdminMcpToolHandler`, explicitly wrap `await recordAudit(...)` in `try/catch` implementing `OI-03`: keep the committed policy change, log a `CRITICAL` structured pino event (`{ err, serverId, toolName, userId, before, after }`), and pass the caller IP as the 7th argument.
- Standardize the audit `action` constant (e.g., `'UPDATE_TOOL_POLICY'`) across backend and Admin Portal Audit Trail filters.

---

### 🔵 `SEC-483-08` — `toolAccess['*']` vs. `toolAccess[serverId]` Precedence Ambiguity

| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-863: Incorrect Authorization |
| **Location** | `FSD.md` §6.1; `TDD.md` §4.1 |

**Description:**
`FSD.md` §6.1 resolves `const serverRule = toolAccess[serverId] ?? toolAccess['*'];`. If a role defines `toolAccess['*'] = { enabled: false }` and a partial `toolAccess['code-intel'] = { tools: { mem_search: true } }` (omitting `enabled`), `??` treats the server as enabled. Conversely, if `toolAccess` is absent or `{}`, the caller is allowed access to all visible tools.

**Required Mitigation:**
- Document explicit precedence in `ToolPolicyEnforcer.ts`: `enabled: false` on a server rule denies that server unconditionally; `tools[toolName] === false` denies that tool; if `toolAccess` is non-empty and neither `serverId` nor `'*'` matches, deny (`403 FORBIDDEN`). Write unit tests covering `toolAccess['*']` + specific server overrides.

---

### 🔵 `SEC-483-09` — Cache Key Collision & Multi-Instance Staleness (30s TTL)

| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-367: Time-of-check Time-of-use (TOCTOU) |
| **Location** | `TDD.md` §4.1 (`ToolPolicyStore.ts`) |

**Description:**
The 30-second in-memory `Map` cache in `ToolPolicyStore` invalidates immediately on local writes, which is safe for single-process deployments. However:
- Using a naive delimiter like `${serverId}/${toolName}` allows key collisions if either identifier contains `/`.
- In multi-replica deployments, other instances can serve stale `visible` / `outputMasking: 'none'` policies for up to 30 seconds after an admin tightens a policy.

**Required Mitigation:**
- Use a collision-free cache key (e.g., `${serverId}\0${toolName}` or `JSON.stringify([serverId, toolName])`).
- Document the 30s TTL window as a single-instance cache constraint in `TDD.md` / deployment docs (and clear cache if a `DELETE`/reset endpoint is invoked).

---

### 🔵 `SEC-483-10` — `404` vs. `403` Tool Existence Oracle & Partial Masking Prefixes

| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A01:2021 — Broken Access Control / A02:2021 — Cryptographic Failures |
| **CWE** | CWE-209: Generation of Error Message Containing Sensitive Information |
| **Location** | `TDD.md` §6.2; `backend/src/modules/memory/masking/maskers/ContentMasker.ts:95-131` |

**Description:**
1. On `POST /mcp/tools/call`, checking `404 TOOL_NOT_FOUND` before RBAC lets an authenticated caller distinguish between nonexistent tools (`404`) and existing hidden/denied tools (`403`).
2. Under `'pii-secrets'`, `ContentMasker.getMaskFormat()` preserves partial prefixes/suffixes (e.g., first 4 chars of API keys, last 4 digits of phone/CC/SSN, first two IP octets).

**Required Mitigation:**
- For callers who lack `MCP_ACCESS` entirely, return `403 FORBIDDEN` **before** checking tool existence (`404`). Keep `403` message generic for hidden/denied tools (`"Access denied for tool '<name>'"` or avoid confirming whether denial was RBAC vs. hidden policy for non-`MCP_MANAGE` callers).
- Keep full `[REDACTED]` replacement for all matches in `'strict'` mode (`OI-01`).

---

## Security Controls Acknowledged (Strengths)

- **Fail-Closed Defaults:** Both RBAC/policy lookup errors (`403`) and masking errors (`500 MASKING_ERROR`) fail closed — no silent fallback to unmasked output.
- **SQL Injection / Migration Safety:** All queries in `mcp_tool_policies` are parameterized with atomic `ON CONFLICT ... DO UPDATE`, and idempotent DDL avoids modifying checksummed canonical migrations in `sa4e_db.kb_schema_ledger`.
- **Credential Redaction Preserved:** `mcp-admin-view.ts` keeps `SA4E-445 NEW-01` / `NEW-09` env/URL/args redactions intact.
- **Existing `SEC-02` / `SEC-03` / `SEC-12` Preserved:** `stripReservedKeys`, `stampUserId`, `verifyProjectBinding`, and `stampProjectScope` remain ahead of tool execution.
- **Safe Destructive Action UX:** `Clear All` in `Tools & Approvals Manager` requires modal confirmation and explicitly warns that backend policies are untouched.
- **Admin Portal Server Scope Check:** `PUT /api/admin/mcp/servers/:id/tools/:toolName/policy` enforces `requireAuth`, `requirePermission('MCP_MANAGE')`, and `rejectDisallowedServer` (honoring `'*'` wildcard).

---

## Scope Limitations

- This is a **Phase 3.7 static design review** of `TDD.md`, `FSD.md`, `UI-SPEC.md`, and spot-checked existing source files.
- No runtime server, database migration, dynamic penetration test, or `design_gate_run` UI scan was executed (to be performed in Phase 5/6 after implementation).
- HTTP response security headers (`HSTS`, `CSP`, `X-Content-Type-Options`, `X-Frame-Options`) on the live Hono Admin Portal endpoint should be verified during Phase 6 (`PENTEST-REPORT.md`).
