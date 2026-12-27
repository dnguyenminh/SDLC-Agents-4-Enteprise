# Security Review — agentshield secret-handling (SA4E-394)

- **Date:** 2026-08-08
- **Author:** review-agent
- **Scope:** `backend/src/modules/security/agentshield/` (SHIELD-001/002/003/004, scanner, MCP tool handler)
- **Trigger:** Jira ticket SA4E-394

## TL;DR

1 bug (HIGH), 2 minor issues (MEDIUM). All are **secret-handling** defects in the `agentshield_scan` MCP tool. No SQLi, no path-traversal, no auth gaps.

## Findings

### BUG — SHIELD-001 leaks full secret value (HIGH)

**File:** `backend/src/modules/security/agentshield/rules/SecretDetector.ts:36-39`

```ts
return { severity: this.severity, rule: this.id, file, line: lineNum,
         message: `Hardcoded secret detected: ${m.match}` };   // ← full secret value
```

- `m.match` is the **complete** secret string (e.g. `password=SECRET123`), returned inside the MCP tool result that goes back to the agent.
- The orchestrator also logs the value: `warn: agentshield: SecretDetector matched ... value: ${match.value}` (`ScanManager.ts:93`).
- Impact: secret material (password, token) leaves the server into agent context and server logs.

### MINOR — SHIELD-002 leaks partial AWS key (MEDIUM)

**File:** `backend/src/modules/security/agentshield/rules/AWSKeyDetector.ts:44-46`

```ts
return { severity: this.severity, rule: this.id, file, line: lineNum,
         message: `Hardcoded AWS key detected: ${aws_key_fragment}` };
```

Returns the matched key fragment (`AKIA...` or `aws_secret_...`) in the tool result.

### MINOR — SHIELD-004 leaks partial API key (MEDIUM)

**File:** `backend/src/modules/security/agentshield/rules/APIKeyDetector.ts:42-45`

```ts
return { severity: this.severity, rule: this.id, file, line: lineNum,
         message: `Hardcoded API key detected: ${api_key_fragment}` };
```

Same pattern as AWS detector.

## Not vulnerable (verified)

- **Scanner core** (`ScanManager.ts:170-209`) — returns `Finding[]` with **paths only**, never content.
- **Path safety** (`path-safety.ts`) — robust `isPathSafe`/`resolveWithinWorkspace`, no traversal.
- **SHIELD-003 InjectionDetector** — returns only rule id + message, no code content.
- **Tool handler** (`AgentShieldToolHandler.ts`) — proper zod validation, no injection.
- **Auth** — requires `agentshield_scan` MCP tool (authenticated). No SQLi (no DB in this tool).

## Fix plan

1. **SHIELD-001 (HIGH):** do NOT return `m.match`. Log the value server-side only; in the Finding return a masked/placeholder message (e.g. `Hardcoded secret detected (value redacted) at line N`).
2. **SHIELD-002/004 (MEDIUM):** return `{ rule: this.id, message: 'Hardcoded AWS key detected (value redacted) at line N' }` — keep the rule + line, drop the fragment.

After fixes, re-run `agentshield_scan` on the same files; expect findings with `rule=SHIELD-001`/`002`/`004` but **no secret values** in output.
