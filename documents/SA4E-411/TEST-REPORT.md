# TEST-REPORT — Epic SA4E-411 (child tickets SA4E-413..429)

> Author: qa-agent · Run date: 2026-11-17 05:31–05:36 (local); **re-run v2 2026-11-17 06:18–06:23 after dev fixes (see §0)** · Tree: `c:\projects\kiro\SDLC-Agents-4-Enterprise` (main worktree, **uncommitted working tree**, includes SEC-13/14/16 fixes; v2 also includes SEC-17/18, design-gate-resolve fix, mcp-tools Bearer auth) · Runner: vitest v4.1.12 · OS: Windows
> Production code and tests were **not modified**. Raw logs: `documents/SA4E-411/evidence/test-run/` (`backend-*.log`, `ext-*.log`, `backend-sa411-engine.json`).

## 0. Re-run v2 (after dev fixes, 2026-11-17 06:18–06:23) — supersedes §1 totals and §2 failures
Dev changes (uncommitted) since v1: `design-gate-resolve.ts` + `design-gate-security-fix.test.ts`; `backend/tests/integration/mcp-tools.execution.test.ts` (Bearer auth); SEC-17/18 (`pega-routes-tools.ts`, `PegaRuleFetcherService.ts`, `pega-endpoint-allowlist.ts`, `artifact-source.ts` + `pega-fetch-rule.sec17.test.ts`, `artifact-source.sec18.test.ts`). Production code and tests were not modified by QA.

| Package | Command | Files | Tests pass / fail / skip | Duration | Log |
|---------|---------|-------|--------------------------|----------|-----|
| extension | `npx vitest run src/__tests__/design-gate-security-fix.test.ts` | 1/1 | 7 / 0 / 0 | 0.7s | `ext-related-v2.log` |
| backend | `vitest run tests/integration/mcp-tools.execution.test.ts` + `pega-fetch-rule.sec17.test.ts` + `artifact-source.sec18.test.ts` | 3/3 | 21 / 0 / 1 | 6.3s | `backend-related-v2.log` |
| extension | `npx vitest run` (full) | 466/466 pass | **3654 / 0 / 2** (3656) | 270.7s | `ext-full-v2.log` |
| backend | `npx vitest run` (full) | 530 pass, 1 skipped (531) | **4160 / 0 / 21** (4181) | see log | `backend-full.log` (untracked on purpose: ~670 KB, contains hostnames) |

Full-suite total: 7814 pass / **0 fail** / 23 skip of 7837. Versus v1 (7790 / 10 / 23 of 7823): the 10 failures are gone; +24 pass = backend +21 (8 formerly failing + 13 new, mainly SEC-17/18) and extension +3 (2 formerly failing + 1 new SEC-F01 case). Not re-run in v2: the targeted `test:ac`/`test:token`/`test:regression` scripts and run #8 (v1 results stand; the full runs include those files). Still not run: `test:integration` as a script, `test:contract`, `test:e2e-api`, `test:e2e-ui`.

### 0.1 The 8 `mcp-tools.execution.test.ts` 401 failures: origin corrected
v1 §2.1 called them "pre-existing, test-code defect". That is wrong. Correct origin: commit `ab834c50` (SEC-11..16, 2026-11-17 05:44; touches `routes/tools.ts` + new `tools-scope.ts`, `tools-auth.sec12.test.ts`) put `/mcp/tools/call` behind authentication (SEC-12). At merge `ab6594d8` (03:04) these tests passed (per dev/user; I did not re-check out `ab6594d8`). The test file itself was last changed in v1.55.3 (`7709f749`), so it was an unchanged test broken by a production security change, i.e. a regression caused by `ab834c50`, fixed on the test side. The v1 statement "unmodified file ⇒ not caused by working-tree fixes" only excluded the uncommitted tree, not `ab834c50`. Fix applied by dev: all calls send `Authorization: Bearer ${CODE_INTEL_API_KEY}` (key set in `tests/vitest.setup.ts`). Result: 0 failures. Assessment: reasonable. Production auth stays strict and the test authenticates like a real client. Note the file's own helper `MCP_AUTH_HEADERS` (`X-API-Key`) was not used. Either header works, but reusing the shared helper would be more consistent (minor, optional).

### 0.2 Two design-gate regressions: fixed
- `design-gate-run.test.ts` "source_path outside workspace" now passes: `resolveSourceRoot` runs `resolveWorkspacePath` (containment) before the existence check, so out-of-workspace paths give `PATH_REJECTED_OUTSIDE_WORKSPACE` again and the existence-oracle concern in v1 §2.2 is closed.
- `design-gate-size-guard.test.ts` now passes: the function was split into `notFoundIfMissing` and `escapesWorkspace` helpers (≤20 lines each).
- Correction to v1: the v1 text says the regression came from an "uncommitted working tree" change. The exists-first order was already in HEAD (`62097206`, commit message notes the 2 failures were unfixed). The uncommitted diff is the fix, not the cause.

### 0.3 SEC-F01 test change (dev altered the expectation) — assessment
`design-gate-security-fix.test.ts` case "does not leak absolute path…" changed its input from `..\..\escape` to `src\missing` (an in-workspace non-existent path), still expecting `PATH_NOT_FOUND: source_path does not exist` with no `ws`/`tmp` leak. A new case keeps `..\..\escape` and expects `PATH_REJECTED_OUTSIDE_WORKSPACE` without leaking `ws`/`tmp`. Assessment: **reasonable, not weakened.** The old input only reached "does not exist" because of the buggy exists-first order; under the intended order (containment first) it is an outside-workspace case. The SEC-F01 intent (no absolute path leak for a missing target) is preserved by `src\missing`, and the escape case is now asserted explicitly with the leak checks retained. Caveat: the new "does not exist" check does not assert an exact relative path (`src\missing`) in the message. Adding that would be stricter (optional).

### 0.4 Remaining failures
None in either package. No pre-existing failure remains. Skips: backend 21, extension 2 (the 2 symlink `EPERM` skips in `security-fix2.test.ts` are unchanged, so SEC-01 symlink coverage is still not exercised on this machine); the backend related-run skip is the pre-existing `it.skip('execute_dynamic_tool routes to actual tool')`.

### 0.5 Script contradictions in this report
- Fixed: nothing needed in §1 table beyond the v1/v2 labelling above (v1 numbers are historical). The "Script gaps" statements were checked: root `package.json` has only `test`/`test:e2e*`, and `extension/package.json` has `test:ac`/`test:token` but no `test:regression`. Both remain true.
- Not fixed (needs owner decision, not a report edit): SA4E-427/428/429 STATUS.json still claim root `test:ac`/`test:token`/`test:regression` scripts and a regression gate of "backend 11 files/63 tests + extension 20 files/155 tests", while the real backend `test:regression` runs 2 files/30 tests and there is no extension/root regression script.
- Not fixed: §4/§5 per-ticket verdicts for 426 and 429 and the §5 "Recommended before commit" bullets still describe the v1 state (8 + 2 failures). The v2 outcome is in §0; the test-evidence part of those blockers is cleared, the SEC-12/SEC-11 open-finding reasons are unchanged.
## 1. Commands run and results (v1, historical)

| # | Directory | Command | Files | Tests pass / fail / skip | Duration |
|---|-----------|---------|-------|--------------------------|----------|
| 1 | backend | `npm run test:ac` (`vitest run src/engine/acceptance`) | 3/3 pass | 17 / 0 / 0 | 1.8s |
| 2 | backend | `npm run test:token` | 1/1 pass | 5 / 0 / 0 | 0.3s |
| 3 | backend | `npm run test:regression` (`src/engine/regression` + `migration-v7.test.ts`) | 2/2 pass | 30 / 0 / 0 | 1.5s |
| 4 | backend | `npx vitest run` (full) | 527 pass, **1 fail**, 1 skip (529) | 4139 / **8** / 21 (4168) | 209.6s |
| 5 | extension | `npm run test:ac` (`acceptance-ac17`) | 1/1 pass | 2 / 0 / 0 | 0.4s |
| 6 | extension | `npm run test:token` | 2/2 pass | 11 / 0 / 0 | 0.7s |
| 7 | extension | `npx vitest run` (full) | 464 pass, **2 fail** (466) | 3651 / **2** / 2 (3655) | 307.8s |
| 8 | backend | targeted SA4E-411 engine dirs (db, pipeline, retrieval, agent, security, map, chunking, agent-tools, scratchpad, api, acceptance, regression), JSON reporter | 44 files | 304 / 0 / 2 (306) | n/a |

Full-suite total (rows 4+7): 7823 tests, **7790 pass, 10 fail, 23 skip**. No command exceeded the 20-minute limit. Everything requested was run; nothing was left unrun. Not run (out of scope of the request): `test:integration`, `test:contract`, `test:e2e-api`, `test:e2e-ui` (Playwright), live-app/UI checks. So STC E2E-API-xx / E2E-UI-xx cases are **not verified by this report**.

Script gaps found:
- Root `package.json` has **no** `test:ac`, `test:token` or `test:regression` (only `test`, `test:e2e*`). SA4E-427/428/429 STATUS.json list root scripts as delivered. Scripts exist only in `backend/package.json` and `extension/package.json`.
- `extension/package.json` has **no** `test:regression`. SA4E-429 STATUS says the gate is "backend 11 files/63 tests (2 skipped) + extension 20 files/155 tests". The actual `backend test:regression` runs 2 files / 30 tests. The regression gate is narrower than documented.

## 2. Failing tests in v1 (10) and classification (all resolved in v2, see §0)

### 2.1 Backend: `tests/integration/mcp-tools.execution.test.ts` (8 fail) — v1 classification "pre-existing" is WRONG; see §0.1 (regression from `ab834c50`/SEC-12, test fixed in v2)
Failing: find_tools returns matching tools; orchestration_status returns server status; agent_log accepts log message; stream_write_file accepts file content; unknown tool name returns 404; missing tool_name returns 400; invalid JSON body returns 400; empty tool_name returns 400.
- Symptom: `expected 401 to be 200/404/400`.
- Cause: the test calls `/mcp/tools/call` without any auth header. `tests/integration/helpers.ts` exports `MCP_AUTH_HEADERS` (`X-API-Key`, comment "SA4E-41: /mcp/tools/list requires auth"), but this file does not send it.
- Evidence it is not caused by the working-tree fixes: the file's last commit is v1.55.3 (`7709f749`, Oct 2026) and it is unmodified. The only `api-key-auth.ts` diff is `safeCompare` gaining `export` (plus a blank line), which does not change auth behaviour. I did not re-run against a clean HEAD (that needs stash/worktree, which would touch the tree).
- Related: SEC-12 (unauthenticated `/mcp/tools/call` reachable via `X-User-Id`) is open in SECURITY-FINDINGS-OPEN.md. Auth was added to the route and this test was never updated.

### 2.2 Extension: `src/__tests__/design-gate-run.test.ts` — "2. source_path outside workspace → isError, PathResolver message, runDetection NOT called" (1 fail) — **REGRESSION from uncommitted working tree**
- Expected `PATH_REJECTED_OUTSIDE_WORKSPACE`; received `PATH_NOT_FOUND: source_path does not exist: ..\..\outside\file.html`.
- Cause: the uncommitted diff in `extension/src/tools/design-gate/design-gate-resolve.ts` moves the `fs.existsSync` check **before** `resolveWorkspacePath`. For an out-of-workspace path the existence check now fires first, so the outside-workspace rejection never happens.
- Security note: the new order lets a caller learn whether an arbitrary path outside the workspace exists (PATH_NOT_FOUND vs. rejection). That is an existence oracle, and the relative path in the message reveals the workspace layout.

### 2.3 Extension: `src/__tests__/design-gate-size-guard.test.ts` — "no function body exceeds 20 lines" (1 fail) — **REGRESSION from the same uncommitted diff**
- `tools\design-gate\design-gate-resolve.ts:31 resolveSourceRoot (23 lines)` exceeds the 20-line limit (code-standards).

Both extension failures come from the same file, `design-gate-resolve.ts`. Neither is in SA4E-413..429 scope. They are **not** a fix for SEC-13/14/16; they are part of the same uncommitted change set and block commit.

Pre-existing / env noise (no test failed): 2 skips in `security-fix2.test.ts` are symlink `EPERM` skips (Windows without Developer Mode). SEC-01 symlink-escape behaviour is therefore **not exercised on this machine**. The remaining skips (backend 21, extension 2) were not individually enumerated. Error-level pino lines in the logs (`no JDK toolchain`, `no such table: project_registry`, `ECONNREFUSED 10.0.0.5:5432`, etc.) come from tests that deliberately inject failures. They are not test failures.

## 3. Test-code quality review (phase-6 Step 6d)

Method: scanned IT/acceptance/regression files for `vi.mock`/`vi.fn`, HTTP-layer use and real DB use, then compared with STC IT definitions and ADR-001 (SQLite embedded MVP).

| Test file | Real DB | HTTP layer | Mocks | Assessment |
|-----------|---------|-----------|-------|------------|
| `acceptance/__tests__/acceptance-ac01-08/09-12/13-16` | real SQLite (migrations V6–V8 applied) | none (service-level) | 0 | **Degraded**: AC were written as E2E-API in STC (E2E-API-01..16), here they call services directly, no HTTP |
| `api/__tests__/pinned-snapshot-guard.test.ts` | real SQLite | Hono `app.request` (in-process) | 0 | OK for IT; no real network |
| `agent-tools/__tests__/mcp-registration.it.test.ts` | real SQLite | no real MCP `tools/list` call; calls registration builder | 0 | **Degraded**: does not call the live `/mcp/tools/list` endpoint |
| `agent/__tests__/sse-stream.test.ts` | real SQLite | no HTTP/SSE socket; transport object tested | 0 | **Degraded**: reconnect/Last-Event-ID is simulated, not over a real SSE connection |
| `db/__tests__/schema.it.test.ts` | via migration helper | none | 0 | OK (1 test only, thin) |
| `regression/__tests__/sa4e-regression.test.ts` (backend) | real SQLite | none | 0 | OK; only 3 tests, scope narrower than STATUS 429 claims |
| `scratchpad/__tests__/token-eviction.integration.test.ts` (backend) | none | none | 0 | **Degraded**: pure-function composition (parse → evidence refs → batchEvict), no DB or HTTP. STC IT-01 specifies **13** tests; file has **5** |
| extension `token-eviction.integration.test.ts` | none | tokenizer HTTP mocked (llama.cpp `/tokenize`) | logger + tokenizer transport | Acceptable (external model server); no real llama.cpp run. STC IT-02 says 9 tests, matches |
| extension `acceptance-ac17.test.ts` | none | tokenizer mocked | yes | Acceptable; only 2 tests for AC-17 (STC lists UT-056..061 + E2E-UI-01; E2E-UI-01 not covered here) |
| extension `*context-governance-*.integration.test.ts`, `ProviderConfigService.integration` | none | none | `vi.mock` ×1–3 | Unit-style with mocks; outside SA4E-413..429 scope |

No red-flag "all-mock" IT in the SA4E-411 backend set. No test uses Testcontainers or PostgreSQL. SQLite is the ADR-001 MVP store, so this is acceptable, but PG parity (`migration-v6-pg.ts`) is **untested** (no PG run). No skipped/todo tests in SA4E-411 files except the 2 symlink skips above.

Degraded list for the Done decision: AC suite (no HTTP), MCP registration, SSE reconnect, backend token/eviction (5 vs 13), PG migration.

## 4. Per-ticket results and verdicts

Test counts come from run #8 (per file). "Done-ready" means test evidence is green AND no known open blocker in the epic docs. Security status is taken from `SECURITY-FINDINGS-OPEN.md` as written (I did not re-verify code state). Epic-level gates still open for all tickets: UG v3 BLOCKED (STATUS.json), pentest/UAT not re-run, STC E2E-API/E2E-UI not executed, all tickets still `in-review` in Jira STATUS.

| Ticket | Tests (pass/fail/skip) | Test files | Done-ready? | Reason |
|--------|-----------------------|-----------|------------|--------|
| 413 Data model | 8+27+4+5+7+1 = 52 / 0 / 0 | migration-v5/v6/v7, files-provenance, body-embeddings-upsert, schema.it | **No** | SEC-09 (High) open: the 18 `trg_16k_*` triggers do not block the snapshot UPDATE case; PG migration untested |
| 414 Indexing order | 15 / 0 / 0 | pipeline order/isolation/publish | **No** | SEC-09 (High) open (`index-pipeline.ts:52,65`) |
| 415 Snapshot retrieval | 26 / 0 / 0 | snapshot-retrieval, graph-traversal, retrieval-fix | **Conditional** | Tests green, TA APPROVED, no open SEC finding. Needs epic gates |
| 416 Agent persistence | 19 / 0 / 0 | agent-persistence(+fix), agent-fix2/2b | **No** | SEC-07 (High): `decideApproval` can flip APPROVED→REJECTED |
| 417 Patch & isolation | 39 / 0 / 2 | patch-protocol, sandbox, security-fix2, tool-schemas-range | **No** | SEC-01 (Critical, symlink), SEC-04, SEC-05 open. The symlink tests are skipped here (EPERM), so SEC-01 coverage is unproven |
| 418 Repo map | 15 / 0 / 0 | repo-map-rank/service/target-term | **Conditional** | Green, TA APPROVED, no SEC finding |
| 419 AST chunking | 22 / 0 / 0 | ast-chunker, chunking-fix, embedding-pipeline | **Conditional** | Green, TA APPROVED, no SEC finding |
| 420 Core tools | 24 / 0 / 0 | core-tools(+fix2/2a), mcp-registration.it | **No** | SEC-05 (High), SEC-06 (High, symlink read); MCP registration IT does not call live `tools/list` (degraded) |
| 421 Scratchpad/eviction | 21 / 0 / 0 | scratchpad, eviction(+fix2), token-eviction.integration (backend) | **Conditional** | Green, TA APPROVED; backend IT-01 has 5 tests vs 13 in STC (doc/test mismatch) |
| 422 Token budget | ext 11 / 0 / 0 (`test:token`) | extension token-eviction.integration, acceptance-ac17 | **Conditional** | Green; real llama.cpp `/tokenize` never exercised (mocked); tiktoken for other providers is a known deferred gap |
| 423 State recovery | 4 / 0 / 0 | agent-state-recovery | **No** | SEC-08 (High): `summarizeForResume` picks the wrong plan; only 4 tests |
| 424 Sandbox / staged patch | 14 / 0 / 0 (+ sandbox 10 counted in 417) | staged-patch, staged-patch-fix2 | **No** | SEC-02 (High, apply after approving a different patch), SEC-03 (High, non-transactional) |
| 425 SSE log/replay | 7 / 0 / 0 | sse-stream | **No** | SEC-10 (High): cross-project replay. No real SSE socket test |
| 426 Pinned snapshot API | 5+3 = 8 / 0 / 0 | pinned-snapshot-guard, agent-session-pin | **No** | SEC-12 (High): `/mcp/tools/call` accepts unauthenticated `X-User-Id`; the related MCP integration test fails (8 fail, §2.1) |
| 427 17-AC suite | backend 17 / 0 / 0; ext 2 / 0 / 0 | acceptance-ac01-16, ac17 | **Conditional** | All pass; AC are service-level (degraded vs E2E-API in STC); root `test:ac` script missing |
| 428 Token/eviction IT | backend 5 + ext 11 = 16 / 0 / 0 | token-eviction.integration ×2 | **Conditional** | Green; backend count 5 ≠ STC IT-01 13; root `test:token` missing |
| 429 Regression suite | backend 30 / 0 / 0 | sa4e-regression (3), migration-v7 (27); ext `sa4e-regression.test.ts` runs only in full run (pass) | **No** | SEC-11 (High, EntraConfig auth change has no security review); `test:regression` is narrower than STATUS claims (2 files/30 tests vs 11/63); no extension/root regression script; full-suite has 10 fails (§2) |

Counts overlap where a file serves two tickets (e.g. security-fix2, migration-v7); do not sum the column.

## 5. Summary

- Totals: **7790 pass / 10 fail / 23 skip of 7823.** Targeted scripts (`test:ac`, `test:token`, `test:regression`) all green: backend 17/5/30, extension 2/11.
- Failures: 8 backend (`mcp-tools.execution.test.ts`, missing auth header, pre-existing test defect); 2 extension (`design-gate-run` outside-workspace case, `design-gate-size-guard` 23-line function), both **regressions from the uncommitted `design-gate-resolve.ts` change**.
- Not Done-ready (No): 413, 414, 416, 417, 420, 423, 424, 425, 426, 429. Mostly open High/Critical security findings, plus the skipped symlink coverage.
- Conditional (tests green, no known blocker, but epic gates and documented gaps remain): 415, 418, 419, 421, 422, 427, 428.
- Recommended before commit: fix or revert `design-gate-resolve.ts` (restore reject-before-exists order, split `resolveSourceRoot` under 20 lines). Add `MCP_AUTH_HEADERS` to `mcp-tools.execution.test.ts`. Add root/extension scripts or correct STATUS 427–429. Re-run the symlink tests with Developer Mode or elevation to prove SEC-01.


