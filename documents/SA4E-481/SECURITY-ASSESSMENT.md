# 🔒 Security Code Review (SAST) — SA4E-481

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Branch | `SA4E-445` |
| Feature | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Phase | Phase 5.7 — Security Code Review (SAST / Source Inspection) |
| Baseline | `documents/SA4E-481/SECURITY-REVIEW.md` (Phase 3.7: `SEC-01`..`SEC-11`) |
| Date | 2026-12-26 |
| Reviewer | Security Agent |
| Verdict | **Approved with Conditions** (0 Critical, 1 High new, 4 Medium open/partial, 3 Low residual) |

---

## Executive Summary

A static source code security review (SAST / manual inspection) was conducted on the Phase 5a/5b/5c implementation of **SA4E-481** across the backend `refs` module, memory ingest/search dispatchers, Hono REST routes, Admin Portal UI scripts, and VS Code extension git ref resolver.

**All three original High findings from Phase 3.7 are verified CLOSED in source code:**
- **SEC-01 (High)** — Closed: DB-derived multi-owner/orphaned branch rules enforce Admin-only finalize; Tier-2 `client-git` checks `checkedAt` freshness (`<= 10m` old, `<= 1m` future) and defaults `KB_ALLOW_CLIENT_GIT_PROMOTION=false`.
- **SEC-04 (High)** — Closed: `supersedeProjectRows()`, `archiveRemaining()`, and `RefGraceCleanupService.purgeExpired()` all carry explicit `scope`, `ref_name`, and `archived_at` predicates; empty `projectId` is rejected with `400`.
- **SEC-11 (High)** — Closed: `RefFinalizeService.scanAndMaskCandidates()` runs `getGovernedMasker().maskForStorage()` on every candidate before `WORKSPACE → PROJECT` promotion (updating both `knowledge_entries` and `knowledge_chunk.masked`), and `isDirectSharedScope()` enforces case-insensitive `'SHARED'` rejection across `mem_ingest` and `mem_ingest_file`.

However, source inspection identified **1 new High finding (`NEW-01`)**, **3 Medium open/partial gaps (`SEC-05`, `NEW-02`, `NEW-03`)**, and **3 Low residual items (`NEW-04`, `NEW-05`, `NEW-06`)** that should be remediated before enabling hybrid/CRAG search in production or completing Phase 6.3 verification.

**Overall Risk Rating:** 🟠 **Medium-High** *(Approved with Conditions — no architectural rewrite needed.)*

| Category | Count |
|----------|-------|
| Original `SEC-01`..`SEC-11` Closed | 6 (`SEC-01`, `SEC-04`, `SEC-07`, `SEC-08`, `SEC-11` + `SEC-06` core) — *see table for exact status* |
| Original `SEC-01`..`SEC-11` Partially Closed | 5 (`SEC-02`, `SEC-03`, `SEC-06`, `SEC-09`, `SEC-10`) |
| Original `SEC-01`..`SEC-11` Open | 1 (`SEC-05`) |
| **New Findings** | **0 Critical, 1 High (`NEW-01`), 2 Medium (`NEW-02`, `NEW-03`), 3 Low (`NEW-04`, `NEW-05`, `NEW-06`)** |

---

## Phase 3.7 Remediation Status (`SEC-01` .. `SEC-11`)

| ID | Orig. Severity | Status | Verified Evidence (`file:line`) | Remaining Gap / Notes |
|----|---------------|--------|--------------------------------|----------------------|
| **SEC-01** | High | ✅ **Closed** | `backend/src/modules/memory/refs/ref-authz-guard.ts:69-83,106-116`<br>`backend/src/modules/memory/refs/ref-merge-verifier.ts:32-46,112-128` | Owners derived strictly from DB (`user_id ?? owner`); `size === 1 && has(actor.id)` allowed, `0` (orphaned) or `>1` (multi-owner) require Admin. Tier-2 `client-git` checks `checkedAt` freshness (`10m` past / `1m` future), validates `mergeCommitSha` regex, and requires `isAdmin \|\| KB_ALLOW_CLIENT_GIT_PROMOTION === 'true'` (default `false`). |
| **SEC-02** | Medium | ⚠️ **Partially Closed** | `backend/src/modules/memory/refs/ref-authz-guard.ts:52-67`<br>`backend/src/modules/memory/refs/ref-finalize-service.ts:30-35`<br>`backend/src/modules/memory/refs/ref-reconcile-service.ts:43-53` | `assertProjectAccess()` is wired on `/active`, `/finalize`, `/reconcile`. **However**, see **`NEW-01`** (fail-open when `actor.projectIds` is empty/undefined for non-admin, non-CI actors). |
| **SEC-03** | Medium | ⚠️ **Partially Closed** | `backend/src/modules/memory/refs/ref-authz-guard.ts:31-40,86-99,120-126`<br>`backend/src/server/routes/kb-refs-routes.ts:41-42` | `isAdminActor()` excludes `isCiToken`. Dedicated `KB_REF_FINALIZE_CI` scope denies `override: true`, non-`ci` `triggerSource`, and `allowEmptyActiveRefs: true`. **However**, see **`NEW-02`** (CI tokens not restricted to `verificationSource === 'git-remote'`). |
| **SEC-04** | High | ✅ **Closed** | `backend/src/modules/memory/refs/ref-finalize-repo.ts:40-47,68-86,105-113`<br>`backend/src/modules/memory/refs/ref-grace-cleanup.ts:32-41` | `supersedeProjectRows()` enforces `scope = 'PROJECT' AND archived = 0 AND ref_name IS NULL AND source IN (...)`. `archiveRemaining()` enforces `scope = 'WORKSPACE' AND archived = 0 AND ref_name = ? AND ref_name IS NOT NULL`. `purgeExpired()` enforces `scope = 'WORKSPACE' AND archived = 1 AND ref_name IS NOT NULL AND archived_at IS NOT NULL AND archived_at < ?`. Empty `projectId` rejected (`400`). |
| **SEC-05** | Medium | ❌ **Open (Legacy Closed, Hybrid/CRAG Missing)** | `backend/src/modules/memory/dispatchers/search.ts:79-87`<br>`backend/src/modules/memory/engine/search-filter-sql.ts:160-165` | Legacy `engine.search()` via `buildFilterSql()` enforces `ref_name = ?` (Pass 1) and `ref_name IS NULL` (Pass 2). **Gap:** zero matches for `ref_name` / `refName` / `refNameNullOnly` exist in `backend/src/modules/memory/engine/hybrid/` or `backend/src/modules/memory/crag/`. Cross-branch isolation is NOT enforced when `hybrid` or `cragEnabled` flags are on. |
| **SEC-06** | Medium | ⚠️ **Partially Closed** | `backend/src/shared/git-ref-normalizer.ts:14,21-38`<br>`backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts:13,30-31,57,80`<br>`backend/src/modules/memory/refs/ref-finalize-service.ts:61-71` | `validateRefName()` rejects `-`, trailing `/`, `.lock`, `@{`, `..`, control/git-forbidden chars, strips `refs/heads/` once. `addColumnIfMissingSqlite()` enforces `ALLOWED_TABLES`. `checkIdempotencyReplay()` checks `actor`, `project_id`, and `payload_hash`. **Residual:** `uq_krfa_idempotency_key` is still globally unique on `idempotency_key` alone, and `git-ref-resolver.ts` omits `'--'` before ref args (see **`NEW-05`**, **`NEW-06`**). |
| **SEC-07** | Low | ✅ **Closed** | `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts:86-98`<br>`backend/src/modules/memory/engine/crud-upsert.ts:19-20` | `warnPgDuplicates()` logs warnings for empty-string `project_id`/`ref_name` and duplicate `(COALESCE(project_id,''), COALESCE(ref_name,''), source)`. `crud-upsert.ts` coerces empty strings via `emptyToNull()`. |
| **SEC-08** | Medium | ✅ **Closed** | `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts:58-59,81-83`<br>`backend/src/modules/memory/refs/ref-authz-guard.ts:43-48` | SQLite (`trg_krfa_no_update`, `trg_krfa_no_delete`) and PostgreSQL (`trg_krfa_immutable`) append-only triggers installed. Structured denied events emitted via `logRefSecurityDenied()` on `403`/`409`. *(Ops note: PG `REVOKE UPDATE, DELETE, TRUNCATE` remains a Phase 7 DB hardening step.)* |
| **SEC-09** | Medium | ⚠️ **Partially Closed** | `backend/src/server/routes/kb-refs-routes.ts:22,78-88,125,137`<br>`backend/src/modules/memory/refs/ref-reconcile-service.ts:11,20-35`<br>`backend/src/modules/memory/refs/ref-merge-verifier.ts:20,51,91-101` | `POST /finalize` caps body at `16 KB`; `activeRefs[]` capped at `1,000` and normalized before `422` empty check; Tier-1 has `30 s` TTL cache and `5 s` timeout. **Residual:** `/reconcile` has no body size limit, no rate limiter middleware on `/finalize` or `/reconcile`, and `MergeVerificationService.cache` `Map` never evicts expired entries (see **`NEW-04`**). |
| **SEC-10** | Medium | ⚠️ **Partially Closed** | `backend/src/server/routes/kb-refs-routes.ts:27-33`<br>`backend/src/server/middleware/security-headers.ts:13-34`<br>`backend/src/viewer/admin/active-refs-dialogs.js:68-71` | Route sets `X-Frame-Options: DENY`, `CSP: frame-ancestors 'none';`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cache-Control: no-store`. Strict Bearer auth rejects cookie-only requests. **Residual:** global `securityHeaders` middleware overwrites `Content-Security-Policy` after `await next()` (see **`NEW-03`**), and `safePrLink()` uses regex instead of `new URL()` (see **`NEW-05`**). |
| **SEC-11** | High | ✅ **Closed** | `backend/src/modules/memory/refs/ref-models.ts:128-130`<br>`backend/src/modules/memory/dispatchers/ingest-entry-support.ts:42`<br>`backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts:65`<br>`backend/src/modules/memory/refs/ref-finalize-service.ts:86-99,110,124`<br>`backend/src/modules/memory/refs/ref-finalize-repo.ts:94-103` | `scanAndMaskCandidates()` masks `content` and `summary` before `WORKSPACE → PROJECT` promotion, persists masked text, sets `knowledge_chunk.masked = 1/TRUE`, and exposes only `maskedOnPromoteCount`. `isDirectSharedScope()` checks `String(scope ?? '').trim().toUpperCase() === 'SHARED'` on both `mem_ingest` and `mem_ingest_file`. |

---

## Newly Identified Findings (Phase 5.7)

### Finding NEW-01: Fail-Open Project Access When `actor.projectIds` Is Missing or Empty
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔴 High |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-863: Incorrect Authorization |
| **CVSS (est.)** | 7.5 |
| **Location** | `backend/src/modules/memory/refs/ref-authz-guard.ts:63-66` |
| **Status** | Open |

**Evidence:**
```typescript
const projects = actor.projectIds;
if (projects && projects.length > 0 && !projects.includes(projectId) && !projects.includes('*')) {
  logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId, reason: 'project-access-denied', requestId });
  throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'Caller does not have access to this project');
}
```

**Impact:**
Any non-admin, non-CI authenticated user whose JWT lacks a `projectIds` claim (or has `[]`) **bypasses project-membership enforcement** on `GET /api/kb/refs/active`, `POST /api/kb/refs/finalize` (plan/authz check), and `POST /api/kb/refs/reconcile`. They can enumerate active branch names, counts, and owners of any project ID (IDOR).

**Remediation:**
```typescript
const projects = actor.projectIds;
if (!projects || projects.length === 0 || (!projects.includes(projectId) && !projects.includes('*'))) {
  logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId, reason: 'project-access-denied', requestId });
  throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'Caller does not have access to this project');
}
```

---

### Finding NEW-02: CI Token Not Restricted to Tier-1 `git-remote` Verification
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A07:2021 — Identification and Authentication Failures |
| **CWE** | CWE-250: Execution with Unnecessary Privileges |
| **Location** | `backend/src/modules/memory/refs/ref-finalize-service.ts:50-58` |
| **Status** | Open |

**Description:**
`SEC-03` required CI tokens (`KB_REF_FINALIZE_CI`) to finalize **only** when Tier-1 `git-remote` verifies `merged === true`. Currently, if `KB_ALLOW_CLIENT_GIT_PROMOTION=true` is enabled for a project, a CI token can submit self-asserted Tier-2 `evidence: { mergeCheck: 'ancestor', checkedAt }` and promote unmerged entries.

**Remediation:**
```typescript
if (!dryRun && isCiFinalizeActor(actor) && verification.verificationSource !== 'git-remote') {
  logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId: req.projectId, refName, reason: 'ci-requires-git-remote', requestId });
  throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'CI tokens require Tier-1 git-remote merge verification');
}
```

---

### Finding NEW-03: Global `securityHeaders` Middleware Overwrites Route-Level CSP (`frame-ancestors 'none'`)
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A05:2021 — Security Misconfiguration |
| **CWE** | CWE-1021: Improper Restriction of Rendered UI Layers (Clickjacking) |
| **Location** | `backend/src/server/middleware/security-headers.ts:9,13-34` vs `backend/src/server/routes/kb-refs-routes.ts:27-29` |
| **Status** | Open |

**Description:**
In `security-headers.ts`, the middleware executes `await next()` **before** setting `c.header('Content-Security-Policy', ...)` without a `frame-ancestors` directive. In Hono, `c.header()` replaces existing header values by default, so any CSP set earlier by `kb-refs-routes.ts` (`frame-ancestors 'none';`) is **silently overwritten** when `securityHeaders` runs globally. Admin Portal HTML also lacks `X-Frame-Options: DENY` and `frame-ancestors 'none'`.

**Remediation:**
- Set `securityHeaders` defaults **before** `await next()` (or preserve an existing `Content-Security-Policy` header set by downstream routes if already defined).
- Explicitly enforce `X-Frame-Options: DENY` and `frame-ancestors 'none'` on Admin Portal routes (keeping webview iframe exemptions scoped strictly to webview endpoints, if needed).

---

### Finding NEW-04: Unbounded Tier-1 Cache & Missing Body Limit on `/reconcile`
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-770: Allocation of Resources Without Limits or Throttling |
| **Location** | `backend/src/modules/memory/refs/ref-merge-verifier.ts:51,99`<br>`backend/src/server/routes/kb-refs-routes.ts:137` |
| **Status** | Open |

**Description:**
1. `MergeVerificationService.cache` (`Map`) never prunes expired entries — long-running processes with many ephemeral branches grow memory slowly.
2. `POST /api/kb/refs/reconcile` calls `readJsonBody<ReconcileRequest>(c)` without a `maxBytes` cap (unlike `/finalize`'s `16 KB`).

**Remediation:**
- Cap `POST /reconcile` body size (e.g., `128 KB` to comfortably hold `1,000` ref strings).
- Add simple expired-entry pruning (or max size cap, e.g. `1,000` keys) in `MergeVerificationService.tryTier1Remote()`.
- Add per-actor/project rate limiting on `/finalize` (`20 req/min`) and `/reconcile` (`5 req/min`).

---

### Finding NEW-05: Missing `'--'` Separator in Extension `git` Calls & Regex-Based `prUrl` Check
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A03:2021 — Injection / A05:2021 — Security Misconfiguration |
| **CWE** | CWE-88 / CWE-79 |
| **Location** | `extension/src/proxy/git-ref-resolver.ts:91,94`<br>`backend/src/viewer/admin/active-refs-dialogs.js:68-71` |
| **Status** | Open |

**Description:**
1. `checkAncestorEvidence()` invokes `git merge-base --is-ancestor <ref> <target>` and `git rev-parse --verify <target>` without `'--'` (currently mitigated by `INVALID_REF_PATTERN` rejecting leading `-` and `shell: false`).
2. `safePrLink()` checks `/^https:\/\//i.test(url)` instead of `new URL(url)` verifying `parsed.protocol === 'https:'` (note: `rel="noopener noreferrer"` IS correctly set).

**Remediation:**
- Use `['rev-parse', '--verify', '--end-of-options', target]` / validate strictly before `git merge-base`.
- Replace regex in `safePrLink()` with `try { const u = new URL(url); if (u.protocol !== 'https:') return url; ... } catch { return '—'; }`.

---

### Finding NEW-06: Global `Idempotency-Key` Unique Index & Pre-Authz Replay Check Order
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A01:2021 — Broken Access Control / A04:2021 — Insecure Design |
| **CWE** | CWE-200 / CWE-639 |
| **Location** | `backend/src/modules/memory/refs/ref-isolation-schema-ensure.ts:57,80`<br>`backend/src/modules/memory/refs/ref-finalize-service.ts:44-48` |
| **Status** | Open |

**Description:**
`uq_krfa_idempotency_key` is unique on `idempotency_key` globally rather than `(actor, project_id, idempotency_key)`. In `finalize()`, `checkIdempotencyReplay()` runs after `assertProjectAccess()` but **before** `assertCanFinalize()`, so a user with project access guessing another user's `Idempotency-Key` receives `409 KB_IDEMPOTENCY_KEY_CONFLICT` instead of `403` (minor key-existence oracle; no payload data is leaked).

**Remediation:**
- Change the unique index to `(actor, project_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
- Run `assertCanFinalize()` before `checkIdempotencyReplay()`.

---

## Positive Controls Verified in Code

- **Shell-safe git resolution:** `extension/src/proxy/git-ref-resolver.ts:67-72,91-95` uses `execFile` with `shell: false` and `2 s` timeout.
- **Parameterized SQL everywhere:** All queries in `ref-finalize-repo.ts`, `ref-grace-cleanup.ts`, `ref-authz-guard.ts`, `crud-upsert.ts`, and `search-filter-sql.ts` use `?` / `$N` placeholders.
- **Strict Bearer-only auth:** `kb-refs-routes.ts:52-66` rejects requests without `Authorization: Bearer <token>` (zero cookie fallback).
- **XSS-safe Admin UI:** `active-refs-dialogs.js` and `active-refs-page.js` exclusively use `React.createElement` text nodes (no `dangerouslySetInnerHTML`), exact case-sensitive `typedRef === refName` gate (no `.trim()`), and `rel="noopener noreferrer"` on PR links.
- **Append-only audit table:** Zero `UPDATE`/`DELETE` repository methods + DB-level immutability triggers on both SQLite and PostgreSQL.
- **Zero-secret exposure on promotion:** `scanAndMaskCandidates()` masks sensitive content before promotion and exposes only counts (`maskedOnPromoteCount`).

---

## Prioritized Remediation Actions

| Priority | Finding | Effort | Target |
|----------|---------|--------|--------|
| 1 | **NEW-01** (High) — Fail-closed `assertProjectAccess` when `projectIds` is missing/empty | Low (1 line) | Before Phase 6.3 / Merge |
| 2 | **NEW-03** (Medium) — Fix `securityHeaders` CSP overwrite (`await next()` order) + Admin Portal `frame-ancestors` | Low | Before Phase 6.3 / Merge |
| 3 | **SEC-05** (Medium) — Propagate `refName` / `refNameNullOnly` into Hybrid & CRAG retrieval legs | Medium | Before enabling Hybrid/CRAG in prod |
| 4 | **NEW-02** (Medium) — Enforce `verificationSource === 'git-remote'` for CI tokens | Low | Short-term |
| 5 | **NEW-04** (Low) — Add `/reconcile` body cap (`128 KB`), cache eviction, and rate limits | Low | Short-term |
| 6 | **NEW-05 / NEW-06** (Low) — `new URL()` in `safePrLink`, composite idempotency index, authz check order | Low | Backlog / polish |

---

## Appendix

### Scope Limitations
- This is a **Phase 5.7 static source code review (SAST)**. Runtime HTTP header verification, live authz/IDOR tests, and Hybrid/CRAG end-to-end leakage tests belong in **Phase 6.3 (Pentest / Dynamic Verification)** against a fresh running build.
- No source code files were modified during this review.
- `kb_batch_index` was not present as a separate handler in `backend/src/` (only referenced in extension `REF_SCOPED_TOOLS`); verify direct `SHARED` rejection if implemented elsewhere.
