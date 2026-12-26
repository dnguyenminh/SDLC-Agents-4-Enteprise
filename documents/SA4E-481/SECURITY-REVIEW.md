# 🔒 Security Design Review — SA4E-481

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Feature | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Phase | Phase 3.7 — Security Design Review |
| Scope | Design review of `TDD.md` (v1.0), `FSD.md` (v1.1: §6 API Contracts, §7 UI Specifications, §9 NFR), and `UI-SPEC.md` |
| Date | 2026-12-27 |
| Reviewer | Security Agent |
| Verdict | **Approved with Conditions** (0 Critical, 3 High, 7 Medium, 1 Low — address High/Medium controls in Phase 5 DEV) |

---

## Executive Summary

A static security design review was conducted on **SA4E-481** (*Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`)*) covering `TDD.md` v1.0, `FSD.md` v1.1, and `UI-SPEC.md`. The overall security architecture is **solid and defense-in-depth oriented**: it enforces authentication and authorization (`RefAuthzGuard`) before `dryRun` or mutations, uses 100% parameterized queries, isolates personal notes (`ref_name IS NULL`) from finalization and grace-period cleanup, mandates `dryRun: true` previews with an exact case-sensitive `ref_name` gate for `manual-override`, protects against empty `activeRefs: []` mass-archiving (`422`), uses `shell: false` for git calls with strict timeouts, blocks direct `SHARED` ingest, and specifies an append-only audit table on PostgreSQL.

No **Critical** vulnerabilities were identified in the design. However, **3 High**, **7 Medium**, and **1 Low** findings were identified where implementation precision is required during **Phase 5 (DEV)** to prevent privilege/evidence spoofing, accidental secret promotion into `PROJECT` scope, cross-branch/project mutation leaks, cross-user `Idempotency-Key` replay, DoS amplification, and clickjacking on the Admin Portal.

**Overall Risk Rating:** 🟠 **Medium-High** *(Conditionally Approved — no TDD rewrite required; DEV must implement the Phase 5 controls below.)*

| Severity | Count |
|----------|-------|
| 🔴 Critical | 0 |
| 🟠 High | 3 |
| 🟡 Medium | 7 |
| 🔵 Low | 1 |
| ℹ️ Informational | 0 |

---

## Findings Summary Table

| ID | Severity | OWASP Category | CWE | Title | Area | Status |
|----|----------|---------------|-----|-------|------|--------|
| **SEC-01** | 🔴 High | A01:2021 — Broken Access Control | CWE-863 / CWE-345 | Ambiguous multi-owner rule & unverified `client-git` Tier-2 evidence spoofing | Authz / Merge Verification | Open |
| **SEC-04** | 🔴 High | A01:2021 — Broken Access Control | CWE-284 / CWE-639 | `supersedeProjectRows()` missing explicit `scope = 'PROJECT'` / `ref_name IS NULL` guards & empty `project_id` check | Data Isolation | Open |
| **SEC-11** | 🔴 High | A02:2021 — Cryptographic Failures | CWE-200 / CWE-312 | Missing secret/PII scan gate on `WORKSPACE → PROJECT` promotion & case-insensitive `'SHARED'` check | Secret / PII Protection | Open |
| **SEC-02** | 🟠 Medium | A01:2021 — Broken Access Control | CWE-639 | Missing explicit project-membership authz on `GET /api/kb/refs/active` & `POST /api/kb/refs/reconcile` | Authz / IDOR | Open |
| **SEC-03** | 🟠 Medium | A07:2021 — Auth Failures | CWE-250 | Over-privileged CI service token (`KB_MANAGE` grants `override` & `allowEmptyActiveRefs`) | Least Privilege | Open |
| **SEC-05** | 🟠 Medium | A01:2021 — Broken Access Control | CWE-284 | Hybrid / Vector / CRAG chunk-level `ref_name` & `user_id` isolation verification gap | Retrieval Isolation | Open |
| **SEC-06** | 🟠 Medium | A03:2021 — Injection | CWE-88 / CWE-20 | `normalizeRefName()` missing leading `-` / git-ref syntax checks & `Idempotency-Key` cross-user replay risk | Input Validation / Replay | Open |
| **SEC-08** | 🟠 Medium | A09:2021 — Logging & Monitoring | CWE-778 | SQLite `kb_ref_finalize_audit` missing append-only trigger & denied `403` persistence unclear | Audit Immutability | Open |
| **SEC-09** | 🟠 Medium | A04:2021 — Insecure Design | CWE-770 / CWE-400 | Unbounded `activeRefs[]` length, empty-element bypass, and missing rate limit / Tier-1 cache | DoS / Mass-Archive | Open |
| **SEC-10** | 🟠 Medium | A05:2021 — Security Misconfiguration | CWE-1021 / CWE-79 | Missing Admin Portal clickjacking/CSP headers & `prUrl` `new URL()` / `rel="noopener noreferrer"` hardening | Admin UI Security | Open |
| **SEC-07** | 🔵 Low | A04:2021 — Insecure Design | CWE-20 | `COALESCE` sentinel index relies on app-layer `'' → null` coercion without DB `CHECK` constraint | DB Integrity | Open |

---

## Positive Security Controls Observed

The design already incorporates strong controls that should be preserved in Phase 5:
- **Fail-Closed Authz Before `dryRun`:** `RefAuthzGuard` returns `401`/`403` identically on `dryRun: true` and `dryRun: false` (`TDD.md §8`, `FSD.md UC-08`).
- **Parameterized SQL Everywhere:** `?` (SQLite) and `$1` (PostgreSQL) with no interpolated user input (`TDD.md §8`).
- **Shell-Safe Git Calls:** `execFile`/`spawn` with `shell: false`, strict arg arrays, `2 s` extension / `5 s` remote timeouts (`TDD.md §8`, `FSD.md §9.1`).
- **Personal Note Protection:** `ref_name IS NULL` excluded from `GET /api/kb/refs/active`, finalize `UPDATE`s, and grace-period cleanup `DELETE`s (`BR-12`).
- **Mass-Archive Default Guard:** `POST /api/kb/refs/reconcile` rejects empty `activeRefs: []` with `422 KB_RECONCILE_EMPTY_REFS` (`ADR-07`).
- **Append-Only Audit on PostgreSQL:** `trg_krfa_immutable` (`BEFORE UPDATE OR DELETE`) prevents mutation of `kb_ref_finalize_audit` (`ADR-06`).
- **XSS-Safe Rendering & UX Guardrails:** `React.createElement` text nodes (no `dangerouslySetInnerHTML`), auto `dryRun`, mandatory checkbox, exact case-sensitive `typedRef === refName` (no `.trim()`) for `manual-override` (`UI-SPEC.md §5.1, §8`).
- **Direct `SHARED` Ingest Ban:** Blocked with `400 KB_DIRECT_SHARED_INGEST_FORBIDDEN` (`BR-03`).

---

## Detailed Findings by Review Area

### Area 1: Authentication & Authorization

#### Finding SEC-01: Multi-Owner Ambiguity & Unverified `client-git` Tier-2 Evidence Spoofing
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔴 High |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-863: Incorrect Authorization / CWE-345: Insufficient Verification of Data Authenticity |
| **References** | `TDD.md §5.1, §6.1, §8`; `FSD.md UC-08, UC-09, §6.5.3` |

**Description:**
1. `RefAuthzGuard` derives branch ownership from `WORKSPACE` rows' `owner` / `user_id` columns, but does not specify precedence between `owner` and `user_id`, nor behavior when **multiple distinct users** own `WORKSPACE` entries on the same `ref_name` (multi-contributor branch / human + agent).
2. In `MergeVerificationService`, when Tier-1 `git-remote` is unavailable or times out, any caller can supply self-asserted `evidence: { mergeCheck: 'ancestor', mergeCommitSha, checkedAt }` and the backend immediately sets `mergeStatus = 'merged'` (`verificationSource = 'client-git'`), bypassing the Tier-3 `manual-override` confirmation gate. A malicious or buggy branch owner can therefore promote unmerged `WORKSPACE` entries into `PROJECT` and supersede valid `PROJECT` entries.

**Remediation (DEV Phase 5):**
- Never trust `owner` from the request body. Derive owners strictly from DB rows using canonical precedence (`user_id ?? owner`).
- If `distinctOwners.size === 1 && distinctOwners.has(actor.id)` → allow owner. If `distinctOwners.size > 1` (multi-owner) or `distinctOwners.size === 0` (orphaned) → require Admin (`KB_MANAGE` / `RBAC_MANAGE`).
- Validate `evidence.checkedAt` freshness (e.g., reject > 10 minutes old or > 1 minute in the future).
- Add a policy flag `KB_ALLOW_CLIENT_GIT_PROMOTION` (default `false` for protected/production projects or require Admin role when Tier-1 fails) so unverified `client-git` claims cannot silently supersede `PROJECT` rows.

#### Finding SEC-02: Missing Explicit Project-Membership Authz on `GET /api/kb/refs/active` & `POST /api/kb/refs/reconcile`
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-639: Authorization Bypass Through User-Controlled Key |
| **References** | `TDD.md §5.2, §5.3, §6.1`; `FSD.md §6.2, §6.3` |

**Description:**
`GET /api/kb/refs/active` exposes `refName`, entry counts, and `owner` per `projectId`. `TDD.md` focuses `RefAuthzGuard` on finalize ownership, without explicitly specifying a project-membership check (`assertProjectAccess(actor, projectId)`) on `/active` and `/reconcile`. A user from Project A could enumerate Project B's active branches and owners (IDOR), or trigger `/reconcile` with a partial `activeRefs` list.

**Remediation (DEV Phase 5):**
- Call `assertProjectAccess(actor, projectId)` at the top of `GET /api/kb/refs/active`, `POST /api/kb/refs/finalize`, and `POST /api/kb/refs/reconcile` (return `403` before any query).
- Restrict `POST /api/kb/refs/reconcile` to Admin (`KB_MANAGE` / `RBAC_MANAGE`) or scoped CI token, or filter candidate refs strictly to those solely owned by `actor`.

#### Finding SEC-03: Over-Privileged CI Service Token (`KB_MANAGE`)
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A07:2021 — Identification and Authentication Failures |
| **CWE** | CWE-250: Execution with Unnecessary Privileges |
| **References** | `TDD.md §8`; `FSD.md §3.1 (UC-08)` |

**Description:**
Assigning broad `KB_MANAGE` permission to CI service tokens allows a leaked CI token to bypass Tier-1 merge verification (`override: true`), finalize orphaned branches, and pass `allowEmptyActiveRefs: true` on `/reconcile` across projects.

**Remediation (DEV Phase 5):**
- Support a dedicated least-privilege scope (e.g., `KB_REF_FINALIZE_CI`) bound to an allowlist of `projectId` values.
- For CI principals: permit `triggerSource: 'ci'` finalize **only** when Tier-1 `git-remote` verifies `merged === true`; reject `override: true` and `allowEmptyActiveRefs: true` with `403`.

---

### Area 2: Data Isolation & Cross-Branch / Cross-User Protection

#### Finding SEC-04: `supersedeProjectRows()` Scope Leak & Empty `project_id` Check
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔴 High |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-284: Improper Access Control |
| **References** | `FSD.md §6.5.4`; `TDD.md §4.2, §4.4, §6.1` |

**Description:**
The pseudocode `supersedeMatchingProjectEntries(db, req.projectId, plan.promoteSources)` in `FSD.md §6.5.4` does not show explicit `scope = 'PROJECT'` and `ref_name IS NULL` guards. If implemented strictly by `(project_id, source)`, promoting a `WORKSPACE` entry could accidentally archive a `USER` personal note (`ref_name IS NULL`, `scope = 'USER'`) or another feature branch's `WORKSPACE` draft sharing the same `source`. Similarly, `RefGraceCleanupService` must require `archived_at IS NOT NULL`.

**Remediation (DEV Phase 5):**
```sql
-- supersedeProjectRows: strictly scoped to active PROJECT rows only
UPDATE knowledge_entries
SET archived = 1, archived_at = ?
WHERE project_id = ?
  AND scope = 'PROJECT'
  AND archived = 0
  AND ref_name IS NULL
  AND source IN (/* parameterized placeholders */);

-- archiveRemaining: strictly scoped to target ref WORKSPACE rows only
UPDATE knowledge_entries
SET archived = 1, archived_at = ?
WHERE project_id = ?
  AND scope = 'WORKSPACE'
  AND archived = 0
  AND ref_name = ?
  AND ref_name IS NOT NULL;

-- RefGraceCleanupService: never delete NULL ref_name or NULL archived_at
DELETE FROM knowledge_entries
WHERE scope = 'WORKSPACE'
  AND archived = 1
  AND ref_name IS NOT NULL
  AND archived_at IS NOT NULL
  AND archived_at < ?;
```
- Validate `projectId` is a non-empty string on all `/api/kb/refs/*` routes so `COALESCE(project_id, '')` never collides with legacy `project_id IS NULL` rows.

#### Finding SEC-05: Hybrid / Vector / CRAG Chunk-Level `ref_name` & `user_id` Isolation Gap
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A01:2021 — Broken Access Control |
| **CWE** | CWE-284: Improper Access Control |
| **References** | `TDD.md §2.2, §4.4`; `FSD.md UC-03, §3.1` |

**Description:**
`mem_search` routes across three stacks (Legacy, Hybrid 3-leg, CRAG). If any single leg (e.g., `VectorLeg`, FTS/BM25, or `graph_fallback`) omits the `ref_name` filter on `knowledge_chunk` or drops `user_id` scoping during Pass 2 (`ref_name IS NULL`), cross-branch or cross-user data leaks silently into fused results.

**Remediation (DEV Phase 5):**
- Enforce `refFilter` and `user_id` predicates inside a shared helper reused by **all** legs (Legacy, Hybrid `VectorLeg`/FTS, CRAG).
- In `ref-isolation.it.test.ts`, assert zero leakage from `refB` and from another user's private `USER` row (`ref_name IS NULL`) across **every** retrieval mode (`legacy`, `hybrid`, `crag`).

---

### Area 3: SQL Injection & Input Validation

#### Finding SEC-06: `normalizeRefName()` Git-Ref Syntax Gaps & `Idempotency-Key` Cross-User Replay Risk
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A03:2021 — Injection |
| **CWE** | CWE-88: Argument Injection / CWE-20: Improper Input Validation |
| **References** | `TDD.md §3 (ADR-01, ADR-06), §5.1`; `FSD.md §6.1` |

**Description:**
1. `normalizeRefName()` rejects empty strings, whitespace, ASCII control chars, `..`, and length > 255, but does not explicitly reject a leading `-` (argument injection if passed to `git` without `--`), trailing `/`, trailing `.lock`, `@{`, or git-forbidden characters (`~`, `^`, `:`, `?`, `*`, `[`, `\`). Also ensure `refs/heads/` is stripped **at most once** (`replace(/^refs\/heads\//, '')`).
2. `uq_krfa_idempotency_key` is keyed globally on `idempotency_key` alone (`TDD.md §4.2`). If **User B** reuses or guesses **User A's** `Idempotency-Key` with an identical payload hash, `findByIdempotencyKey()` could replay User A's `FinalizeResult` and `auditId` to User B (cross-user replay leak).
3. `addColumnIfMissingSqlite(db, table, columnDef)` uses string interpolation for DDL identifiers (`FSD.md §6.5.5`), which is safe only while strictly internal with hardcoded inputs.

**Remediation (DEV Phase 5):**
- Tighten `validateRefName()` to enforce git-ref rules: reject `/^-|\/$|\.lock$|@\{|\.\.|[\x00-\x1f\x7f ~^:?*[\\]/` and strip leading `refs/heads/` once.
- Always pass `'--'` before ref arguments in `execFile('git', [..., '--', refName])`.
- Compute `payload_hash` using SHA-256 over canonically sorted JSON **and** scope `Idempotency-Key` replay validation to `(actor_id, project_id, idempotency_key)` — return `409 KB_IDEMPOTENCY_KEY_CONFLICT` if `actor` or `projectId` differs.
- Keep `addColumnIfMissingSqlite()` internal with an allowlist (`const ALLOWED_TABLES = new Set(['knowledge_entries', 'knowledge_chunk', 'repository'])`).

#### Finding SEC-07: `COALESCE` Sentinel Index Relies on App-Layer `'' → null` Coercion
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔵 Low |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-20: Improper Input Validation |
| **References** | `TDD.md §3 (ADR-02), §4.2` |

**Description:**
On PostgreSQL, `COALESCE(project_id, '')` and `COALESCE(ref_name, '')` equate `''` and `NULL`. App-layer coercion prevents collisions for normal requests, but direct SQL writers or legacy scripts could still insert `''`.

**Remediation (DEV Phase 5):**
- Include an empty-string check in the PG pre-migration duplicate detector (log warnings if `project_id = ''` or `ref_name = ''` exist) and consider adding `CHECK (ref_name IS NULL OR ref_name <> '')` where safe.

---

### Area 4: Audit Trail Immutability

#### Finding SEC-08: SQLite Append-Only Trigger Missing & Denied `403` Persistence Unclear
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A09:2021 — Security Logging and Monitoring Failures |
| **CWE** | CWE-778: Insufficient Logging |
| **References** | `TDD.md §3 (ADR-06), §4.2`; `FSD.md UC-08, §5.5` |

**Description:**
1. PostgreSQL defines `trg_krfa_immutable` (`BEFORE UPDATE OR DELETE`), but the SQLite parity schema omits equivalent immutability triggers (`SELECT RAISE(ABORT, ...)`).
2. On PostgreSQL, `TRUNCATE` bypasses row-level `BEFORE DELETE` triggers unless restricted via database role grants.
3. `kb_ref_finalize_audit` only accepts `merge_status IN ('merged', 'unverified')`; denied `403` / failed `409` finalize attempts are only described as "audit-logged as denied" without specifying a durable sink.

**Remediation (DEV Phase 5):**
```sql
-- SQLite append-only parity triggers
CREATE TRIGGER IF NOT EXISTS trg_krfa_no_update
BEFORE UPDATE ON kb_ref_finalize_audit
BEGIN
  SELECT RAISE(ABORT, 'kb_ref_finalize_audit is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_krfa_no_delete
BEFORE DELETE ON kb_ref_finalize_audit
BEGIN
  SELECT RAISE(ABORT, 'kb_ref_finalize_audit is append-only');
END;
```
- Document PG production hardening: `REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_role>;`.
- Emit structured security events (`event: 'kb.ref.finalize.denied'`, `actor`, `projectId`, `refName`, `reason`, `requestId`) on every `403` and `409` response.

---

### Area 5: DoS / Mass-Archive Protection

#### Finding SEC-09: Unbounded `activeRefs[]` Array, Empty-Element Bypass & Missing Rate Limit
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A04:2021 — Insecure Design |
| **CWE** | CWE-770: Allocation of Resources Without Limits or Throttling |
| **References** | `TDD.md §3 (ADR-07), §5.1, §5.3`; `FSD.md §9.1` |

**Description:**
1. `MAX_RECONCILE_BATCH = 50` caps processed candidates, not the incoming `activeRefs[]` array size. A huge payload can cause excessive memory/CPU use.
2. Sending `activeRefs: [""]` (non-empty array containing only empty/invalid strings) could bypass a naive `activeRefs.length === 0` check before normalization.
3. Repeated `POST /api/kb/refs/finalize` calls with `dryRun: true` invoke the Tier-1 Git Remote API (`5s` timeout) each time, risking GitHub/GitLab API rate-limit exhaustion (HTTP 429) for the project.

**Remediation (DEV Phase 5):**
- Cap `POST /api/kb/refs/finalize` request body size (e.g., `16 KB`) and `activeRefs[]` max length (e.g., `1,000` entries; reject larger with `400 KB_INVALID_PAYLOAD`).
- Normalize, validate, and deduplicate `activeRefs[]` **before** checking `normalizedActiveRefs.length === 0` (`422 KB_RECONCILE_EMPTY_REFS`).
- Apply per-actor/project rate limiting (e.g., `20 req/min` on `/finalize`, `5 req/min` on `/reconcile`) and cache Tier-1 `git-remote` responses briefly (e.g., `30 s` TTL) keyed by `(projectId, refName, mergedInto)`.

---

### Area 6: Admin UI XSS / CSRF / Clickjacking

#### Finding SEC-10: Missing Clickjacking/CSP Headers & `prUrl` Link Hardening
| Attribute | Value |
|-----------|-------|
| **Severity** | 🟠 Medium |
| **OWASP Category** | A05:2021 — Security Misconfiguration |
| **CWE** | CWE-1021: Improper Restriction of Rendered UI Layers (Clickjacking) / CWE-79 |
| **References** | `UI-SPEC.md §5.1 (CD-05), §7, §8`; `TDD.md §5.5` |

**Description:**
1. Neither `TDD.md` nor `UI-SPEC.md` specifies HTTP security headers for the Admin Portal (`backend/src/viewer/admin/`) or `/api/kb/refs/*` responses. Without `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`, an attacker could iframe the Admin Portal to trick an Admin into confirming **Promote & Clean** (clickjacking).
2. `UI-SPEC.md CD-05` requires `prUrl` to allow only `https://`, but should explicitly use `new URL(prUrl)` (`protocol === 'https:'`) and `rel="noopener noreferrer"` on `target="_blank"`.
3. CSRF is mitigated by `Authorization: Bearer <token>` **only if** the backend rejects cookie-only auth on state-changing `POST /api/kb/refs/*` routes.

**Remediation (DEV Phase 5):**
- Ensure Hono sends on Admin Portal HTML and `/api/kb/refs/*`:
  - `X-Frame-Options: DENY`
  - `Content-Security-Policy: frame-ancestors 'none';` (with existing portal script/style policy)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Cache-Control: no-store` (on `/api/kb/refs/*`)
- In `active-refs-dialogs.js`, parse `prUrl` via `new URL(url)` checking `parsed.protocol === 'https:'`, and render `<a href={safe} target="_blank" rel="noopener noreferrer">`.
- Do not accept ambient cookies for `POST /api/kb/refs/*` without CSRF protection (`SameSite=Strict` + CSRF token).

---

### Area 7: Secret / PII Protection (`WORKSPACE → PROJECT` & `SHARED` Ban)

#### Finding SEC-11: Missing Secret / PII Scan Gate on `WORKSPACE → PROJECT` Promotion
| Attribute | Value |
|-----------|-------|
| **Severity** | 🔴 High |
| **OWASP Category** | A02:2021 — Cryptographic Failures |
| **CWE** | CWE-200: Exposure of Sensitive Information / CWE-312: Cleartext Storage of Sensitive Information |
| **References** | `TDD.md §8`; `FSD.md BR-03, §6.5.4` |

**Description:**
`TDD.md §8` documents secret/PII masking on `PROJECT → SHARED` promotion and on search results (`maskSearchResults()`), **but omits scanning/masking during `WORKSPACE → PROJECT` promotion inside `RefFinalizeService`**. Feature-branch `WORKSPACE` entries (drafts, temp KB `tkb-N`, debug snippets) routinely contain transient API keys, tokens, or PII. Promoting them directly to `PROJECT` exposes them to all project members (and their unmasked chunks/embeddings remain in the store). Additionally, direct `SHARED` ingest rejection must be case-insensitive (`'shared'` / `' SHARED '`) to avoid bypass.

**Remediation (DEV Phase 5):**
- Inside `RefFinalizeService` before promoting `WORKSPACE → PROJECT`, run the existing secret/PII detector/masker on candidate entries:
  - Either mask sensitive values (setting `masked = 1` on both `knowledge_entries` and `knowledge_chunk`), **or** exclude flagged entries from promotion and route them to `archiveCount`.
  - Expose counts only (`maskedOnPromoteCount` / `secretScanSkippedCount`, **never** raw secret values) in `dryRun: true` and `kb_ref_finalize_audit`.
- Ensure direct `SHARED` ingest checks use `String(scope ?? '').trim().toUpperCase() === 'SHARED'` across `mem_ingest`, `mem_ingest_file`, and `kb_batch_index`, rejecting **before** any chunking or embedding write.

---

## Security Headers Assessment (Target State for Admin Portal & `/api/kb/refs/*`)

| Header | Status in Design | Recommendation for Phase 5 |
|--------|-----------------|----------------------------|
| `X-Frame-Options` | ⚠️ Not specified | Set `DENY` on Admin Portal & `/api/kb/refs/*` |
| `Content-Security-Policy` | ⚠️ Not specified | Include `frame-ancestors 'none'` on Admin Portal |
| `X-Content-Type-Options` | ⚠️ Not specified | Set `nosniff` |
| `Referrer-Policy` | ⚠️ Not specified | Set `strict-origin-when-cross-origin` |
| `Cache-Control` | ⚠️ Not specified | Set `no-store` on `/api/kb/refs/*` responses |
| `Strict-Transport-Security` | ⚠️ Infra-dependent | Enforce at reverse proxy / TLS terminator in prod |

---

## Prioritized Phase 5 DEV Remediation Checklist

| Priority | Finding | Action | Effort |
|----------|---------|--------|--------|
| 1 | **SEC-04** | Add explicit `scope = 'PROJECT' AND ref_name IS NULL` / `scope = 'WORKSPACE' AND ref_name IS NOT NULL` / `archived_at IS NOT NULL` predicates in `RefFinalizeRepository` & `RefGraceCleanupService`; require non-empty `projectId` | Low |
| 2 | **SEC-11** | Run secret/PII scan/mask gate before `WORKSPACE → PROJECT` promotion; normalize `scope` check (`trim().toUpperCase() === 'SHARED'`) on all ingest paths | Medium |
| 3 | **SEC-01** | Define multi-owner/orphaned rule (`user_id ?? owner`, >1 or 0 owners → Admin only); validate `evidence.checkedAt` freshness & add `KB_ALLOW_CLIENT_GIT_PROMOTION` policy | Medium |
| 4 | **SEC-06** | Tighten `normalizeRefName()` (reject leading `-`, invalid git-ref chars, strip `refs/heads/` once); pass `--` to `git`; scope `Idempotency-Key` by `(actor_id, project_id, key)` | Low |
| 5 | **SEC-02** | Add `assertProjectAccess(actor, projectId)` on `/active`, `/finalize`, `/reconcile`; restrict `/reconcile` to Admin/CI or owned refs | Low |
| 6 | **SEC-03** | Add least-privilege CI scope (`KB_REF_FINALIZE_CI`) denying `override: true` and `allowEmptyActiveRefs: true` | Medium |
| 7 | **SEC-08** | Add SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers on `kb_ref_finalize_audit`; emit structured security audit events for `403`/`409` | Low |
| 8 | **SEC-09** | Cap `activeRefs[]` length (`1,000`), normalize before `422` empty check, add body limit (`16 KB`), rate limit + `30 s` Tier-1 cache | Low |
| 9 | **SEC-10** | Validate `prUrl` with `new URL()` (`https:`) + `rel="noopener noreferrer"`; add `X-Frame-Options: DENY`, `CSP frame-ancestors 'none'`, `Cache-Control: no-store` | Low |
| 10 | **SEC-05** | Add cross-branch & cross-user tests across `legacy`, `hybrid`, and `crag` in `ref-isolation.it.test.ts` | Low |
| 11 | **SEC-07** | Flag empty-string `project_id`/`ref_name` in PG pre-migration check | Low |

---

## Appendix

### A. Methodology
- Manual security design review against OWASP Top 10 (2021) and CWE categories.
- Cross-referenced `TDD.md` (v1.0), `FSD.md` (v1.1), and `UI-SPEC.md` without modifying source code or design docs.

### B. Scope Limitations
- This is a **Phase 3.7 static design review**. Actual implementation code, runtime HTTP headers, dependency versions, and dynamic behavior will be verified in **Phase 5.7 (Security Assessment)** and **Phase 6.3 (Pentest)** against a fresh running build.
- No production database (`sa4e_db`) or source files were modified.
