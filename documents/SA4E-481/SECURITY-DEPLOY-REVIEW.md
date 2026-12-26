# 🔒 Security Deploy Review — SA4E-481

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-481 |
| Epic | SA4E-459 |
| Branch | `SA4E-445` (inherited per project decision — `RUN-LOG.md` #5) |
| Feature | Isolate Code & Document RAG indexing by git branch / worktree (`ref_name`) |
| Phase | Phase 6.7 — Security Deploy Review |
| Date | 2026-12-27 |
| Reviewer | Security Agent |
| Baseline Evidence | `SECURITY-REVIEW.md` (Phase 3.7), `SECURITY-ASSESSMENT.md` (Phase 5.7), `TEST-REPORT-SA4E-481.md` (Phase 6), `STATUS.json`, `RUN-LOG.md` |
| UAT Gate | **PASS** (User confirmed — `RUN-LOG.md` #38) |
| **Release Verdict** | **🟡 GO with Conditions** |

---

## 1. Executive Summary

A pre-deployment security readiness review (Phase 6.7) was conducted for **SA4E-481** on branch `SA4E-445` following User **UAT PASS** confirmation. All **3 original High** design findings (`SEC-01`, `SEC-04`, `SEC-11`), the **1 new High** SAST finding (`NEW-01`), and key **Medium** findings (`SEC-05`, `NEW-02`, `NEW-03`) have been remediated and verified in automated and live tests (`68/68` backend + `11/11` extension + `10/10` Playwright E2E-UI + `6/6` Live HTTP E2E-API per `STATUS.json` / `RUN-LOG.md` #34, #37).

**Overall Release Rating:** 🟡 **GO with Conditions**

Deployment may proceed **once the mandatory pre-release production checks below are completed**:
1. Run `npm run db:backup` (PostgreSQL prod backup) **before** starting the new build (schema DDL ensure runs on boot).
2. Confirm `KB_ALLOW_CLIENT_GIT_PROMOTION=false` (or unset) and strong JWT secret management on production.
3. Verify `KB_READ` / `KB_MANAGE` and scoped CI token (`KB_REF_FINALIZE_CI`) assignments follow least privilege.
4. Execute PostgreSQL post-boot hardening (`REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_role>`) and verify `idx_ke_project_ref` / append-only trigger `trg_krfa_immutable` on production (or staging clone first).

---

## 2. Security Finding Closure Summary

| Finding ID | Orig. Severity | Category | Status at Phase 6.7 | Verification Evidence |
|------------|---------------|----------|---------------------|-----------------------|
| **SEC-01** | 🔴 High | Authz / Merge Verification | ✅ **CLOSED** | DB-derived multi-owner/orphaned Admin-only rule; Tier-2 `checkedAt` freshness + `KB_ALLOW_CLIENT_GIT_PROMOTION` default `false` (`ref-authz-guard.ts`, `ref-merge-verifier.ts`) |
| **SEC-04** | 🔴 High | Data Isolation | ✅ **CLOSED** | Explicit `scope`/`ref_name`/`archived_at` guards in `supersedeProjectRows()`, `archiveRemaining()`, `purgeExpired()`; empty `projectId` → `400` |
| **SEC-11** | 🔴 High | Secret / PII Protection | ✅ **CLOSED** | `scanAndMaskCandidates()` masks before `WORKSPACE → PROJECT` promotion; `knowledge_chunk.masked` updated; case-insensitive `'SHARED'` rejection |
| **NEW-01** | 🔴 High | Fail-Closed Project Access | ✅ **CLOSED** | Verified at `ref-authz-guard.ts:64-67`: `!projects \|\| projects.length === 0 \|\| ...` returns `403` |
| **SEC-05** | 🟠 Medium | Hybrid / CRAG Retrieval Isolation | ✅ **CLOSED** | Fixed across 10 files; `tsc` exit 0; **68/68 backend tests PASS** incl. `sa4e-481-hybrid-crag-isolation.test.ts` (`RUN-LOG.md` #34) |
| **NEW-02** | 🟠 Medium | CI Token Tier-1 Enforcement | ✅ **CLOSED** | Verified at `ref-finalize-service.ts:51-54`: `isCi` flag passed to `verifier.verify()` to restrict CI tokens to Tier-1 `git-remote` |
| **NEW-03** | 🟠 Medium | CSP `frame-ancestors 'none'` Preservation | ✅ **CLOSED** | Verified at `security-headers.ts:25`: wraps default CSP in `if (!c.res.headers.has('Content-Security-Policy'))` |
| **SEC-02** | 🟠 Medium | Project Membership IDOR | ✅ **CLOSED** | `assertProjectAccess()` wired on `/active`, `/finalize`, `/reconcile` + `NEW-01` fail-closed fix |
| **SEC-03** | 🟠 Medium | CI Least Privilege | ✅ **CLOSED** | `KB_REF_FINALIZE_CI` denies `override: true`, non-`ci` trigger, `allowEmptyActiveRefs: true` + `NEW-02` fix |
| **SEC-06** | 🟠 Medium | Ref Input Validation & Replay | ✅ **CLOSED (Core)** | `validateRefName()` + `ALLOWED_TABLES` + `payload_hash`/actor/project binding; minor residual noted in Risk Matrix (`NEW-06`) |
| **SEC-08** | 🟠 Medium | Audit Immutability | ✅ **CLOSED (App/DDL)** | SQLite & PG append-only triggers + `logRefSecurityDenied()` structured events; PG `REVOKE` in prod checklist below |
| **SEC-07** | 🔵 Low | Empty-string Coercion | ✅ **CLOSED** | `warnPgDuplicates()` + `emptyToNull()` |
| **SEC-09** | 🔵 Low/Med | Body Limit / Cache / Rate Limit | ⚠️ **Accepted Residual** | `/finalize` 16 KB cap, `activeRefs` cap 1,000, 30s Tier-1 cache present; `/reconcile` body cap, cache eviction & rate-limit middleware deferred |
| **SEC-10** | 🔵 Low/Med | Admin UI Hardening | ⚠️ **Accepted Residual** | Bearer-only auth, `React.createElement` text nodes, `rel="noopener noreferrer"`, CSP preserved; `new URL()` validation & legacy `index.html` gate tracked under `SA4E-438` |
| **NEW-04** | 🔵 Low | Cache Eviction / `/reconcile` Limit | ⚠️ **Accepted Residual** | Low DoS risk (requires authenticated Admin/CI); track in follow-up backlog |
| **NEW-05** | 🔵 Low | Extension `--` / `safePrLink` Regex | ⚠️ **Accepted Residual** | Mitigated by `INVALID_REF_PATTERN` + `shell: false` + `https:` prefix check; git `--`/`--end-of-options` hardened in surgical pass (`RUN-LOG.md` #31) |
| **NEW-06** | 🔵 Low | Global `uq_krfa_idempotency_key` & Order | ⚠️ **Accepted Residual** | No payload leak; `checkIdempotencyReplay()` still executes after `assertProjectAccess()` and before `assertCanFinalize()` (`ref-finalize-service.ts:45-50`) — minor `409` key-existence oracle for same-project callers |

---

## 3. Release Readiness Checklist

| # | Check Item | Category | Status | Action / Verification |
|---|------------|----------|--------|-----------------------|
| 1 | Critical / High security findings open | Security | ✅ **0 Open** | `SEC-01`, `SEC-04`, `SEC-11`, `NEW-01` all closed |
| 2 | Automated + E2E test gates | QA | ✅ **PASS** | `68/68` backend, `11/11` extension, `10/10` Playwright E2E-UI, `6/6` Live HTTP E2E-API (`STATUS.json`, `RUN-LOG.md` #34, #37) |
| 3 | User Acceptance Testing (UAT) | Business | ✅ **PASS** | User confirmed UAT PASS (`RUN-LOG.md` #38) |
| 4 | Preservation constraints | Integrity | ✅ **PASS** | `extension/package.json` = `1.56.0`; `snapshot-retention.ts` untouched; zero writes to prod `sa4e_db` during tests |
| 5 | Code size & architecture gates | Quality | ✅ **PASS** | All SA4E-481 `.ts` files `≤ 200` LOC; `module-boundaries` `4/4` PASS |
| 6 | UI Design Gate (`design_gate_run`) | UI | ⚠️ **Justified** | `run_1798317473320_2ir1gw6o` (score `0.5`, legacy `index.html`, A3 fixed, remaining tracked under **`SA4E-438`**) |
| 7 | **PostgreSQL Prod Backup (`npm run db:backup`)** | Ops / Pre-Deploy | ⏳ **Required** | Run `cd backend && npm run db:backup` (`scripts/db/backup-postgres.mjs --target prod`) **before** deploying/booting new build |
| 8 | Prod Env Vars audit | Config | ⏳ **Required** | Verify Section 4 env vars on target environment before rollout |
| 9 | PG Append-Only Role Hardening | DB Security | ⏳ **Required** | Execute `REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_role>;` post-migration |
| 10 | Live PG Migration Smoke Check | DB Ops | ⏳ **Recommended** | Verify `ensureRefIsolationSchema` runs idempotently and check `warnPgDuplicates()` logs for empty-string `project_id`/`ref_name` |
| 11 | Legacy `index.html` follow-up | Backlog | ℹ️ **Tracked** | Follow-up ticket `SA4E-438` |

---

## 4. Production Environment Variables & Config Verification

| Variable / Setting | Required Prod Value | Risk if Misconfigured | Verification |
|--------------------|---------------------|-----------------------|--------------|
| `KB_ALLOW_CLIENT_GIT_PROMOTION` | **`false`** (or unset — defaults to `false`) | If `true`, branch owners could submit self-asserted Tier-2 `client-git` evidence when Tier-1 remote API fails (`SEC-01`) | Confirm `KB_ALLOW_CLIENT_GIT_PROMOTION` is NOT set to `'true'` in prod `.env` / orchestrator |
| JWT Signing Secret | Strong random secret (≥ 256-bit) injected via env/secret manager; never hardcoded/default | Token forgery allows full bypass of `RefAuthzGuard`, Admin override, and `KB_MANAGE` | Confirm secret exists in prod vault/env, not committed to VCS, and rotates cleanly |
| `KB_READ` / `KB_MANAGE` RBAC permissions | Assign `KB_MANAGE` **only** to human Admins; regular users get `KB_READ` + explicit `projectIds[]` | Over-broad `KB_MANAGE` enables cross-project finalize, `manual-override`, and `allowEmptyActiveRefs` (`SEC-02`, `SEC-03`) | Audit role bindings; ensure non-admin users have non-empty `projectIds` (fail-closed per `NEW-01`) |
| `KB_REF_FINALIZE_CI` (CI tokens) | Scoped to explicit `ciProjectAllowlist[]` (avoid `'*'`) | Leaked CI token could finalize unintended projects | Verify CI tokens do NOT hold `KB_MANAGE`; verify `allowlist` is minimal |
| `KB_DEFAULT_BRANCHES` | Explicitly confirm default branch list (e.g., `main,master`) matches repo conventions | Misconfigured default branch may route feature-branch docs to `PROJECT` instead of `WORKSPACE` | Verify env value matches target repositories |
| TLS / `Strict-Transport-Security` | Terminate HTTPS at reverse proxy with HSTS enabled | Bearer tokens exposed in transit | Verify reverse proxy enforces HTTPS for Admin Portal & `/api/kb/refs/*` |

---

## 5. Residual Risk Matrix

| ID | Risk Description | Likelihood | Impact | Residual Severity | Mitigation / Owner |
|----|------------------|------------|--------|-------------------|--------------------|
| **R-01** | `NEW-04` / `SEC-09`: Missing rate-limiting middleware on `/finalize` & `/reconcile`, missing body cap on `/reconcile`, unbounded Tier-1 `cache` `Map` | Low | Medium | 🔵 **Low** | Protected by authz (`assertProjectAccess` + Admin/CI for `/reconcile`), `activeRefs` cap (`1,000`), and `5s` timeout. Track rate-limit + cache TTL pruning in next maintenance sprint. |
| **R-02** | `NEW-06`: Global `uq_krfa_idempotency_key` & pre-`assertCanFinalize` replay check may return `409` instead of `403` to a same-project user who guesses an active key | Very Low | Low | 🔵 **Low** | Zero payload data leaked; `actor`, `project_id`, and `payload_hash` are all verified. Scope unique index to `(actor, project_id, idempotency_key)` in future schema cleanup. |
| **R-03** | `NEW-05` / `SEC-10`: `safePrLink()` regex check (`https://`) & pre-existing legacy Admin Portal `index.html` `design_gate_run` warnings | Low | Low | 🔵 **Low** | `rel="noopener noreferrer"` and `React.createElement` text nodes prevent XSS; CSP `frame-ancestors 'none'` preserved on `/api/kb/refs/*`. Legacy HTML tracked under `SA4E-438`. |
| **R-04** | `kb_batch_index` direct `SHARED` check not independently audited (handler absent in `backend/src/` during SAST) | Low | Medium | 🔵 **Low** | `mem_ingest` and `mem_ingest_file` enforce case-insensitive `SHARED` rejection (`SEC-11`). Verify if `kb_batch_index` is added/enabled later. |
| **R-05** | Live PostgreSQL `sa4e_db` migration not executed during dev/QA (tests ran on temp SQLite) | Low | Medium | 🟡 **Medium** | Mitigated by mandatory `npm run db:backup` pre-deploy + staging/test PG smoke test (`sa4e_db_test`) before prod rollout. |
| **R-06** | `security-headers.ts` omits `X-Frame-Options` globally to support VS Code webview iframe embedding | Low | Low | 🔵 **Low** | `/api/kb/refs/*` explicitly sets `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none';` (preserved by `NEW-03` fix). |

---

## 6. Database Backup & Rollback Considerations (`kb_ref_finalize_audit` Append-Only)

### 6.1 Pre-Deployment Backup (Mandatory)
Before starting the new backend binary/container against production PostgreSQL:
```bash
cd backend
npm run db:backup   # executes: node scripts/db/backup-postgres.mjs --target prod
```
Confirm the backup artifact is created, non-empty, and stored securely **prior to** boot-time schema ensure (`ensureRefIsolationSchema`).

### 6.2 Rollback Constraints & Strategy
Because `kb_ref_finalize_audit` is designed as an **immutable, append-only audit table** (enforced by `trg_krfa_immutable` on PostgreSQL and `trg_krfa_no_update` / `trg_krfa_no_delete` on SQLite — plus recommended `REVOKE UPDATE, DELETE, TRUNCATE`), **rollback MUST follow forward-compatible code-revert rules**:

1. **Application Rollback (Preferred):**
   - Revert backend/extension to the previous release version (`1.56.0` baseline).
   - **Do NOT drop or truncate** `kb_ref_finalize_audit` or remove the nullable `ref_name` column — existing code paths that do not read `ref_name` remain schema-compatible with nullable columns and the unused audit table.
2. **Audit Log Preservation (Compliance Rule):**
   - Never bypass `trg_krfa_immutable` to delete finalized audit records during rollback.
   - Audit rows remain authoritative records of any `WORKSPACE → PROJECT` promotions that occurred while SA4E-481 was live.
3. **Data Recovery (Only if Severe Corruption Occurs):**
   - Restore strictly from the verified pre-deploy PostgreSQL backup (`npm run db:backup`) into a recovery instance first, validate row counts and `knowledge_entries` integrity, then perform controlled cutover.
4. **In-Flight Promoted Entries:**
   - Any `WORKSPACE` entries promoted to `PROJECT` (`archived = 0`, `ref_name IS NULL`) prior to rollback stay readable under normal `PROJECT` scope — no data loss occurs.
   - If a specific bad promotion must be reversed, perform a **forward compensating action** (archive the promoted entry and unarchive its superseded predecessor via admin DB procedure with ticket reference), preserving `kb_ref_finalize_audit` history.

---

## 7. Final Security Verdict

| Dimension | Assessment |
|-----------|------------|
| **Verdict** | **🟡 GO with Conditions** |
| **Release Blocker Remaining?** | **No code blockers.** All 4 High findings (`SEC-01`, `SEC-04`, `SEC-11`, `NEW-01`) + key Medium findings (`SEC-05`, `NEW-02`, `NEW-03`) are closed and verified. |
| **Conditions to Clear Before Prod Go-Live** | 1. Run `npm run db:backup` and verify backup artifact.<br>2. Confirm `KB_ALLOW_CLIENT_GIT_PROMOTION=false` (or unset) and strong JWT secret on prod.<br>3. Verify `KB_READ` / `KB_MANAGE` / `KB_REF_FINALIZE_CI` least-privilege assignments.<br>4. Apply PG `REVOKE UPDATE, DELETE, TRUNCATE ON kb_ref_finalize_audit FROM <app_role>;` post-migration. |
| **Scope Limitations** | Dynamic testing against production PostgreSQL (`sa4e_db`) and infrastructure-level TLS/WAF/reverse-proxy header checks are operational items verified during Phase 7 rollout, not statically validated here. No source code was modified and no git commit/push/merge/tag was executed. |

---

## Appendix A: Verification References
- `documents/SA4E-481/SECURITY-REVIEW.md` (Phase 3.7 Design Review)
- `documents/SA4E-481/SECURITY-ASSESSMENT.md` (Phase 5.7 SAST Review)
- `documents/SA4E-481/TEST-REPORT-SA4E-481.md` (Phase 6 QA Report)
- `documents/SA4E-481/STATUS.json` & `documents/SA4E-481/RUN-LOG.md`
- Source spot-checks: `backend/package.json`, `backend/src/modules/memory/refs/ref-authz-guard.ts:53-68`, `backend/src/modules/memory/refs/ref-finalize-service.ts:40-60`, `backend/src/server/middleware/security-headers.ts:1-39`
