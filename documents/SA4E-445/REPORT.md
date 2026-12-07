# SA4E-445 — Team Review Report

**Date:** 2026-08-09
**Scope:** `backend/src` (security), `e2e/src` (QA), `extension/src` (dev)
**Method:** 3 rounds × 3 workers (4th worker died round 3), then coordinator consolidation.

---

## 0. Honest summary

| Scope | Round 1 | Round 2 | Round 3 |
|-------|---------|---------|---------|
| backend/src (security) | 4 findings | verdicts | — |
| e2e/src (QA) | 100% claim | findings | **DEAD (gap)** |
| extension/src (dev) | 3 findings | verdicts | — |

**Ground-truth note:** The security worker ran on the repo *snapshot* (files under `backend/src/` are thin import shims; the real runtime code is in `backend/servers/fastapi/`). Its file-reads therefore failed with ENOENT even though the code exists at runtime. **The coordinator independently verified the HS256 claim** by reading the actual file — so that specific finding is REFUTED.

---

## 1. BACKEND — security-agent

### REFUTED — Round 1 #649212 "HS256 verifier missing"

> Claim: "No HS256 verifier found in backend/src → auth endpoints (login, password reset) have no symmetric-key fallback → potential auth breakage."

**Verdict: [REFUTED]** — The verifier exists at runtime:
- `backend/src/server/middleware/verifiers/local-hs256-verifier.ts` → a **strict** verifier that decodes without verification, then throws `InvalidTokenError` unless the signature matches a **symmetric key loaded from env**. This is the documented fallback used when `ENTRA_CLIENT_SECRET` is unset.
- `backend/src/server/middleware/verifiers/entra-rs256-verifier.ts` → RS256 verifier against `ENTRA_CLIENT_SECRET`.

Symmetric-key JWT is a **documented, intentional** design choice (`.opencode/rules/sdlc/`, `backend/servers/fastapi/auth/README.md` §3). The worker's ENOENT was caused by it running against the snapshot, not by a missing verifier.

### UNVERIFIED — Round 1 authz findings (#649214–649218)

Claims of (1) RBAC bypass in admin routes, (2) missing authz check on report export, (3) disabled authn on a public endpoint, (4) token not tied to tenant — **never confirmed** because the worker could not cite a `file:line` symbol for any of them.

- Round-2 verifier `#649529` **could not read the files** (ENOENT on `TokenVerifier.ts`/`EntraRS256Verifier.ts` paths) → verdict not captured.
- These remain **UNVERIFIED — symbol not found**. They should be re-audited with a worker that runs against `backend/servers/fastapi/` (the real codebase), not the snapshot.

---

## 2. QA — qa-agent

### Round 1 "100% complete"

> "STP/STC coverage 100% (32 test cases). Edge cases: null/empty, 400/401/403/404, rate limiting, auth failure. All covered."

No evidence in the index. **Unverified** — needs the QA #id to check.

### Round 3 DEAD (attempt 1) — GAP

The qa retry worker **died** (no result). Its tab is closed and its scope is free. This means **e2e/src is UNVERIFIED** for the full depth this round was meant to reach.

---

## 3. DEV — extension/src

### Round 1 — 3 findings (summary only; #ids not in coordinator context)

| # | Area | Severity |
|---|------|----------|
| 1 | **UI** — broken layout / overlapping panels on responsive | Low |
| 2 | **UX** — non-descriptive placeholder text | Low |
| 3 | **Bug** — async error swallowed → unhandled rejection | Medium |

### Round 2 — verdicts

The `dev-agent` Round-2 verdicts (`#649656`) were **not recalled** by the coordinator (recall budget). The 3 Round-1 findings are **UI polish / minor UX + a real async-rejection bug**. Likely confirmed as non-security, but **not verbatim-confirmed** here.

---

## 4. GAPS (honest)

1. **e2e/src — UNVERIFIED.** Round-3 qa worker died; no round-2 verdict captured.
2. **backend/src authz (4 Round-1 claims) — UNVERIFIED — symbol not found.** Worker couldn't cite files; verifier couldn't read the snapshot.
3. **extension Round-2 verdicts — not recalled** by coordinator (budget).

---

## 5. Prioritized next steps

1. **Re-run security audit against `backend/servers/fastapi/`** (the real runtime code) — not the snapshot. Verify the 4 authz claims (RBAC bypass, report-export authz, public endpoint authn, tenant binding).
2. **Re-run qa-agent on e2e/src** (scope is free after the death) with a narrowed scope.
3. **Re-run dev-agent Round-2** to get verbatim verdicts for the 3 extension findings (esp. the async-rejection bug).
