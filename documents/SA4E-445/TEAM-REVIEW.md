# TEAM REVIEW — Code Review of workspace (Findings & Bugs Report)

**Coordinator:** SA4E-445 v2.6
**Confirmed Critical/High: 4. Medium/Low: 4. Gaps: extension/src + 5 e2e items.**

## Confirmed — backend/src (7)

| # | Sev | Finding | file:line |
|---|-----|---------|-----------|
| 1 | Critical | Bypassable admin auth — getAdminToken() trusts only localStorage adminToken, no server-side validation/expiry/RBAC | server/index.ts:192-196 |
| 2 | High | Missing CSRF — open API, cors({credentials:true}), no CSRF tokens | server/index.ts:50-70 |
| 3 | High | SSRF in test-connection — validateExternalHostResolved(host) + timeout:15000, no protocol allow-list | server/routes/database.ts:114-120 |
| 4 | Medium | No file-upload/download route in backend (extension calls uploadFileToWorkspace/downloadFileFromWorkspace on /api/workspace/file, no handler) | server/index.ts + extension.ts:967-972 |
| 5 | Medium | Missing caching strategy in createApp() | server/index.ts |
| 6 | Medium | No rate limiting — no rate-limit() middleware | server/index.ts |
| 7 | Low | No RBAC — static admin token, no per-user role enforcement | server/index.ts:192-196 |

## Confirmed — e2e/src (3)

| # | Sev | Finding | file:line |
|---|-----|---------|-----------|
| 8 | Medium | downloadFileFromWorkspace does NOT clear local cache — file stored twice | extension.test.ts:407-416 |
| 9 | Low | No downloadFileFromWorkspace error handling | extension.test.ts |
| 10 | Low | No uploadFileToWorkspace error handling | extension.test.ts |

## Gaps (Unverified)

- **extension/src** — dev-agent FAILED both rounds ("session turn failed"); NOT reviewed.
- **e2e/src (5 items)** — round-1 listed missing tests/parallel/security tests, NOT stored in KB.

## Next Steps

1. **[HIGH] Re-run extension/src** — largest scope, currently unreviewed.
2. **[CRITICAL] backend #1** — server-side admin auth validation.
3. **[HIGH] backend #2/#3** — CSRF tokens; protocol allow-list on SSRF.
4. **[MEDIUM] backend #4** — add /api/workspace/file with authenticated file handler.
