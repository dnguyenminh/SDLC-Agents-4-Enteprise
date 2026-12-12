# TEST-REPORT — Epic SA4E-411 (child tickets SA4E-413..429)

> Author: qa-agent · Run date: 2026-11-17 05:31–05:36 (local); **re-run v2 2026-11-17 06:18–06:23 after dev fixes (§0); **re-verification v3 2026-11-17 07:00–07:35 (§0.6, current state)** · Tree: `c:\projects\kiro\SDLC-Agents-4-Enterprise` (main worktree, **uncommitted working tree**, includes SEC-13/14/16 fixes; v2 also includes SEC-17/18, design-gate-resolve fix, mcp-tools Bearer auth) · Runner: vitest v4.1.12 · OS: Windows
> Production code and tests were **not modified**. Raw logs: `documents/SA4E-411/evidence/test-run/` (`backend-*.log`, `ext-*.log`, `backend-sa411-engine.json`).

## 0. Re-run v2 (after dev fixes, 2026-11-17 06:18–06:23) — supersedes §1 totals and §2 failures
Dev changes (uncommitted) since v1: `design-gate-resolve.ts` + `design-gate-security-fix.test.ts`; `backend/tests/integration/mcp-tools.execution.test.ts` (Bearer auth); SEC-17/18 (`pega-routes-tools.ts`, `PegaRuleFetcherService.ts`, `pega-endpoint-allowlist.ts`, `artifact-source.ts` + `pega-fetch-rule.sec17.test.ts`, `artifact-source.sec18.test.ts`). Production code and tests were not modified by QA.

| Package | Command | Files | Tests pass / fail / skip | Duration | Log |
|---------|---------|-------|--------------------------|----------|-----|
| extension | `npx vitest run src/__tests__/design-gate-security-fix.test.ts` | 1/1 | 7 / 0 / 0 | 0.7s | `ext-related-v2.log` |
| backend | `vitest run tests/integration/mcp-tools.execution.test.ts` + `pega-fetch-rule.sec17.test.ts` + `artifact-source.sec18.test.ts` | 3/3 | 21 / 0 / 1 | 6.3s | `backend-related-v2.log` |
| extension | `npx vitest run` (full) | 466/466 pass | **3654 / 0 / 2** (3656) | 270.7s | `ext-full-v2.log` |
| backend | `npx vitest run` (full) | 530 pass, 1 skipped (531) | **4160 / 0 / 21** (4181) | see log | `backend-full.log` (untracked on purpose: ~670 KB, contains hostnames) |

Full-suite total: 7814 pass / **0 fail** / 23 skip of 7837. Versus v1 (7790 / 10 / 23 of 7823): the 10 failures are gone; +24 pass = backend +21 (8 formerly failing + 13 new, mainly SEC-17/18) and extension +3 (2 formerly failing + 1 new SEC-F01 case). The targeted scripts were not re-run in v2; they were re-run in v3 (§0.6). Still not run: `test:integration` as a script, `test:contract`, `test:e2e-api`, `test:e2e-ui`.

### 0.1 The 8 `mcp-tools.execution.test.ts` 401 failures: origin corrected
v1 §2.1 called them "pre-existing, test-code defect". That is wrong. Correct origin (root cause: SEC-12): commit `ab834c50` (SEC-11..16, 2026-11-17 05:44; touches `routes/tools.ts` + new `tools-scope.ts`, `tools-auth.sec12.test.ts`) put `/mcp/tools/call` behind authentication (SEC-12). At merge `ab6594d8` (03:04) these tests passed (per dev/user; I did not re-check out `ab6594d8`). The test file itself was last changed in v1.55.3 (`7709f749`), so it was an unchanged test broken by a production security change, i.e. a regression caused by `ab834c50`, fixed on the test side. The v1 statement "unmodified file ⇒ not caused by working-tree fixes" only excluded the uncommitted tree, not `ab834c50`. Fix applied by dev (commit `0db5574b`, "mcp-tools.execution tests send Bearer auth (401 caused by SEC-12 ab834c50)"): all calls send `Authorization: Bearer ${CODE_INTEL_API_KEY}` (key set in `tests/vitest.setup.ts`). Result: 0 failures. Assessment: reasonable. Production auth stays strict and the test authenticates like a real client. Note the file's own helper `MCP_AUTH_HEADERS` (`X-API-Key`) was not used. Either header works, but reusing the shared helper would be more consistent (minor, optional).

### 0.2 Two design-gate regressions: fixed
- `design-gate-run.test.ts` "source_path outside workspace" now passes: `resolveSourceRoot` runs `resolveWorkspacePath` (containment) before the existence check, so out-of-workspace paths give `PATH_REJECTED_OUTSIDE_WORKSPACE` again and the existence-oracle concern in v1 §2.2 is closed.
- `design-gate-size-guard.test.ts` now passes: the function was split into `notFoundIfMissing` and `escapesWorkspace` helpers (≤20 lines each).
- Correction to v1: the v1 text says the regression came from an "uncommitted working tree" change. The exists-first order was already in HEAD (`62097206`, commit message notes the 2 failures were unfixed). The uncommitted diff is the fix, not the cause.

### 0.3 SEC-F01 test change (dev altered the expectation) — assessment
`design-gate-security-fix.test.ts` case "does not leak absolute path…" changed its input from `..\..\escape` to `src\missing` (an in-workspace non-existent path), still expecting `PATH_NOT_FOUND: source_path does not exist` with no `ws`/`tmp` leak. A new case keeps `..\..\escape` and expects `PATH_REJECTED_OUTSIDE_WORKSPACE` without leaking `ws`/`tmp`. Assessment: **reasonable, not weakened.** The old input only reached "does not exist" because of the buggy exists-first order; under the intended order (containment first) it is an outside-workspace case. The SEC-F01 intent (no absolute path leak for a missing target) is preserved by `src\missing`, and the escape case is now asserted explicitly with the leak checks retained. Caveat: the new "does not exist" check does not assert an exact relative path (`src\missing`) in the message. Adding that would be stricter (optional).

### 0.4 Remaining failures
None in either package. No pre-existing failure remains. Skips: backend 21, extension 2 (the 2 symlink `EPERM` skips in `security-fix2.test.ts` are unchanged, so SEC-01 symlink coverage is still not exercised on this machine); the backend related-run skip is the pre-existing `it.skip('execute_dynamic_tool routes to actual tool')`.

### 0.5 Script contradictions in this report: resolved in v3
- Resolved: dev-agent restored root `test:ac`, `test:token`, `test:regression` (each delegates `--workspace=backend && --workspace=extension`), added `test:regression` to `extension/package.json` and widened `backend test:regression`. The v1/v2 statements "root has only `test`/`test:e2e*`" and "extension has no `test:regression`" describe the v1 tree and no longer hold. The three package.json changes are still **uncommitted** in the working tree (`git status`: `package.json`, `backend/package.json`, `extension/package.json` modified).
- Resolved: SA4E-427/428/429 STATUS.json now state the measured gate (backend 13 files/98 tests, extension 20 files/155 tests). The earlier "11 files/63 tests" was a snapshot at commit `04f1f077`; the gate is a set of specs, not a fixed count.
- §4/§5 were rewritten in v3 to the current state.

### 0.6 Re-verification v3 (2026-11-17, qa-agent, root `npm run ...`; HEAD `2aaf83b4` + uncommitted package.json changes)
| Command (root) | Backend: files / tests (pass / fail / skip) | Extension: files / tests (pass / fail / skip) |
|---|---|---|
| `npm run test:ac` | 3 / 17 (17 / 0 / 0), 1.8s | 1 / 2 (2 / 0 / 0), 0.4s |
| `npm run test:token` | 1 / 5 (5 / 0 / 0), 0.3s | 1 / 9 (9 / 0 / 0), 0.5s |
| `npm run test:regression` | 13 / 98 (96 / 0 / 2), 5.6s | 20 / 155 (155 / 0 / 0), 16.2s |
| full `npm test --workspace=<pkg>` | 531 files (530 pass, 1 skipped); **4160 / 0 / 21** of 4181, 227.6s | 466 files, all pass; **3654 / 0 / 2** of 3656, 521.9s |

Full-suite total: 7814 pass / 0 fail / 23 skip of 7837, identical to v2. All three root scripts exit 0. Error-level pino lines in the regression run (`no JDK toolchain`, `LSP unavailable`, `invariant check failed`, `db down`, `custom publication failed`) come from tests that inject failures deliberately; no test failed. Extension `test:token` is now 1 file / 9 tests (`token-eviction.integration`) instead of the v1 2 files / 11 tests, because the script no longer includes `acceptance-ac17` (covered by `test:ac`). Not re-run in v3: `test:integration`, `test:contract`, `test:e2e-api`, `test:e2e-ui`.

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

Script gaps found in v1 (historical, **resolved**, see §0.5): root `package.json` had no `test:ac`/`test:token`/`test:regression`, `extension/package.json` had no `test:regression`, and the v1 `backend test:regression` ran only 2 files / 30 tests. v3 numbers for all scripts are in §0.6.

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

## 4. Per-ticket results and verdicts (v3, current state)

Test counts come from run #8 (v1, per file; all those files are inside the v2/v3 full runs, which have 0 failures). "Done-ready" means test evidence is green AND no known open blocker in the epic docs. Security status is taken from `SECURITY-FINDINGS-OPEN.md` §5-§9 as written (I did not re-verify code state). Verdicts changed from v1 where the only blocker was a security finding that document now marks FIXED/CLOSED. Epic-level gates still open for all tickets: UG v3 BLOCKED (STATUS.json), pentest/UAT not re-run, STC E2E-API/E2E-UI not executed, all tickets still `in-review` in Jira STATUS.

| Ticket | Tests (pass/fail/skip) | Test files | Done-ready? (v3) | Reason |
|--------|-----------------------|-----------|------------|--------|
| 413 Data model | 8+27+4+5+7+1 = 52 / 0 / 0 | migration-v5/v6/v7, files-provenance, body-embeddings-upsert, schema.it | **Conditional** (v1: No) | SEC-09 CLOSED (§5.1); PG migration untested (no PG run) |
| 414 Indexing order | 15 / 0 / 0 | pipeline order/isolation/publish | **Conditional** (v1: No) | SEC-09 CLOSED |
| 415 Snapshot retrieval | 26 / 0 / 0 | snapshot-retrieval, graph-traversal, retrieval-fix | **Conditional** | Tests green, TA APPROVED, no open SEC finding. Needs epic gates |
| 416 Agent persistence | 19 / 0 / 0 | agent-persistence(+fix), agent-fix2/2b | **Conditional** (v1: No) | SEC-07 FIXED (§5.1) |
| 417 Patch & isolation | 39 / 0 / 2 | patch-protocol, sandbox, security-fix2, tool-schemas-range | **Conditional** (v1: No) | SEC-01, SEC-04, SEC-05 FIXED (SEC-04 with residual). The 2 symlink tests are still skipped here (EPERM, v3 skip count unchanged), so SEC-01 symlink coverage is unproven on this machine |
| 418 Repo map | 15 / 0 / 0 | repo-map-rank/service/target-term | **Conditional** | Green, TA APPROVED, no SEC finding |
| 419 AST chunking | 22 / 0 / 0 | ast-chunker, chunking-fix, embedding-pipeline | **Conditional** | Green, TA APPROVED, no SEC finding |
| 420 Core tools | 24 / 0 / 0 | core-tools(+fix2/2a), mcp-registration.it | **Conditional** (v1: No) | SEC-05, SEC-06 FIXED; MCP registration IT does not call live `tools/list` (degraded) |
| 421 Scratchpad/eviction | 21 / 0 / 0 | scratchpad, eviction(+fix2), token-eviction.integration (backend) | **Conditional** | Green, TA APPROVED; backend IT-01 has 5 tests vs 13 in STC (doc/test mismatch, v3 re-confirmed: 5) |
| 422 Token budget | ext 9 / 0 / 0 (`test:token` v3; v1 had 11 incl. ac17) | extension token-eviction.integration (+ acceptance-ac17 via `test:ac`) | **Conditional** | Green; real llama.cpp `/tokenize` never exercised (mocked); tiktoken for other providers is a known deferred gap |
| 423 State recovery | 4 / 0 / 0 | agent-state-recovery | **Conditional** (v1: No) | SEC-08 FIXED; only 4 tests in the original file (agent-fix2 adds cases) |
| 424 Sandbox / staged patch | 14 / 0 / 0 (+ sandbox 10 counted in 417) | staged-patch, staged-patch-fix2 | **Conditional** (v1: No) | SEC-02, SEC-03 FIXED |
| 425 SSE log/replay | 7 / 0 / 0 | sse-stream | **Conditional** (v1: No) | SEC-10 CLOSED; no real SSE socket test (degraded) |
| 426 Pinned snapshot API | 5+3 = 8 / 0 / 0 | pinned-snapshot-guard, agent-session-pin | **Conditional** (v1: No) | SEC-12 CLOSED-with-residual (`/mcp/tools/call` now returns 401 without a principal). The 8 mcp-tools.execution 401 failures were caused by that fix, not a test-code defect (§0.1), and pass since commit `0db5574b` |
| 427 17-AC suite | backend 17 / 0 / 0; ext 2 / 0 / 0 | acceptance-ac01-16, ac17 | **Conditional** | All pass via root `npm run test:ac`; AC are service-level (degraded vs E2E-API in STC) |
| 428 Token/eviction IT | backend 5 + ext 9 = 14 / 0 / 0 (v1: 5 + 11) | token-eviction.integration ×2 | **Conditional** | Green via root `npm run test:token`; backend count 5 ≠ STC IT-01 13 |
| 429 Regression suite | backend 98 (96 / 0 / 2) in 13 files; ext 155 / 0 / 0 in 20 files | `test:regression` spec set (SM E2E, F12, enrichment, context budget, F2 indexer, F4 context, role boundaries, pipeline, migration-v7) | **Conditional** (v1: No) | SEC-11 CLOSED-with-residual (§6); gate now exists at root, backend and extension; full suite 0 fail. Residuals in SECURITY-FINDINGS-OPEN stay open |

Counts overlap where a file serves two tickets (e.g. security-fix2, migration-v7); do not sum the column.

## 5. Summary (v3, current state)

- Totals (v3, `npm test` per workspace): **7814 pass / 0 fail / 23 skip of 7837** (backend 4160 / 0 / 21, extension 3654 / 0 / 2). Targeted scripts via root, all exit 0: `test:ac` backend 17 + extension 2; `test:token` backend 5 + extension 9; `test:regression` backend 96 pass + 2 skip (13 files) + extension 155 (20 files).
- Failures in v1 (10) are all resolved: 8 backend `mcp-tools.execution.test.ts` 401s were caused by SEC-12 (`ab834c50`) and fixed on the test side (`0db5574b`, Bearer auth); 2 extension failures were the `design-gate-resolve.ts` regressions, fixed.
- Security: SEC-17 and SEC-18 are closed (SEC-18 residual TOCTOU/DNS-rebinding is tracked in SA4E-438). Other SEC states per `SECURITY-FINDINGS-OPEN.md`; residuals listed there remain open.
- Not Done-ready (No): none on test evidence. Conditional for all tickets 413-429 because epic gates remain: UG v3 BLOCKED, E2E-API/E2E-UI (STC) not executed, pentest/UAT not re-run, and documented test degradations (AC service-level, MCP registration, SSE, backend token IT 5 vs 13, PG migration untested, symlink tests skipped on this machine).
- Open before commit: the three package.json script changes are uncommitted; optional: reuse `MCP_AUTH_HEADERS` helper in `mcp-tools.execution.test.ts`; re-run the symlink tests with Developer Mode to prove SEC-01.
