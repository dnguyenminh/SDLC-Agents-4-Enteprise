# Test Execution Report — SA4E-449

## Workspace Indexing: Sync Race + 36 File Fetch Failures + Missing Per-File Status

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Executed By | QA Agent — feedback-loop iteration 1 targeted re-test and test implementation review |
| Date | 2026-12-10 |
| Environment | Windows; Node.js v24.23.0; npm 11.12.0; project-pinned Node.js 22.23.4 |
| Browser | Not launched — manual SIT remains pending human UAT |
| Overall Verdict | **⚠️ CONDITIONAL-GO — all 5 findings closed; 29/29 targeted tests PASS; full baseline not completed** |
| Re-test Rounds | 1 — all five code/test findings fixed and verified |
| Report Version | **2.0** |

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-10 | QA Agent | Initial Phase 6 report; full execution blocked by dependency setup; static review identified SF-001..SF-004 and TQ-001 |
| 2.0 | 2026-12-10 | QA Agent | Verified DEV fixes for all five findings; backend 16/16 and extension 13/13 targeted tests passed; verdict changed to CONDITIONAL-GO for human UAT |

---

## 1. Executive Summary

DEV has fixed all five v1 findings: SF-001 through SF-004 and TQ-001. QA re-ran the focused regression set and independently observed **16/16 backend tests and 13/13 extension tests passing**, for **29/29 PASS across 8 test files**. The fixes for the full-index contract, snake_case persistence, shared timeout error, substantive API/race tests, and upload → full-index → poll → sync ordering are therefore **CLOSED**.

This is a **conditional**, not full-baseline, result. The full 111-case automated plan and 15 manual SIT cases have not been completed, no coverage artifact was produced, and the exact historical 36-file corpus was not exercised. The verdict is **CONDITIONAL-GO for human UAT**, with production release still subject to the residual gates in Section 7.

### Final targeted execution

| Suite | Files | Executed | Passed | Failed | Pass Rate |
|-------|-------|----------|--------|--------|-----------|
| Backend targeted regression | 5 | 16 | 16 | 0 | **100%** |
| Extension targeted regression | 3 | 13 | 13 | 0 | **100%** |
| **Total observed** | **8** | **29** | **29** | **0** | **100%** |

### Full STP baseline reconciliation

| Level / group | Planned | Executed in this report | Passed | Not run | Final status |
|---------------|---------|--------------------------|--------|---------|--------------|
| Automated (PBT + UT + IT + E2E) | 111 | 29 targeted Vitest scenarios | 29 | 82 | ⚠️ Partial |
| Manual SIT | 15 | 0 | 0 | 15 | ⏳ Pending human UAT |
| **Total** | **126** | **29** | **29** | **97** | **⚠️ CONDITIONAL-GO** |

> The 29 passing scenarios are a targeted regression subset, not a claim that all 111 planned automated cases or all requirement mappings are complete. The report conservatively retains the STP 126-case baseline; the separate STC category-count discrepancy remains a planning reconciliation item.

---
## 2. Automated Test Results

### 2.1 Backend execution

**Working directory:** `backend/`

~~~text
npx vitest run src/modules/memory/dispatchers/__tests__/sync-code.test.ts src/modules/memory/__tests__/MemoryToolDispatcher.test.ts tests/integration/sa4e-449-file-status.it.test.ts tests/integration/sa4e-449-indexer-status.it.test.ts tests/integration/sa4e-449-sync-code.it.test.ts
~~~

| Metric | Observed result |
|--------|-----------------|
| Test files | **5 passed / 5** |
| Tests | **16 passed / 16** |
| Failed / skipped | 0 / 0 |
| Duration | 20.93s total; 761ms test execution |
| Evidence | `evidence/backend-targeted-tests-v2.log` |

### 2.2 Extension execution

**Working directory:** `extension/`

~~~text
npx vitest run src/services/__tests__/IndexerHttpClient.full-index.test.ts src/services/__tests__/IndexingService.sa4e-449.test.ts src/services/__tests__/IndexerHttpClient.progress.test.ts
~~~

| Metric | Observed result |
|--------|-----------------|
| Test files | **3 passed / 3** |
| Tests | **13 passed / 13** |
| Failed / skipped | 0 / 0 |
| Duration | 6.25s total; 4.05s test execution |
| Evidence | `evidence/extension-targeted-tests-v2.log` |

### 2.3 Test breakdown and finding coverage

| Test file | Count | Coverage | Result |
|-----------|-------|----------|--------|
| `backend/src/modules/memory/dispatchers/__tests__/sync-code.test.ts` | 6 | Structured error/indexing/completed responses, filtering, symbol count, SYNCED update | ✅ PASS |
| `backend/src/modules/memory/__tests__/MemoryToolDispatcher.test.ts` | 2 | Live status counts and structured mem_sync_code cross-reference behavior | ✅ PASS |
| `backend/tests/integration/sa4e-449-file-status.it.test.ts` | 3 | TQ-001: real file-status/retry APIs and sync-race behavior | ✅ PASS |
| `backend/tests/integration/sa4e-449-indexer-status.it.test.ts` | 3 | SF-002/SF-003: real SQLite identity, timestamp, error and attempts persistence | ✅ PASS |
| `backend/tests/integration/sa4e-449-sync-code.it.test.ts` | 2 | Real in-process Hono MCP structured responses | ✅ PASS |
| `extension/src/services/__tests__/IndexerHttpClient.full-index.test.ts` | 1 | SF-001: public full-index contract and operation metadata | ✅ PASS |
| `extension/src/services/__tests__/IndexingService.sa4e-449.test.ts` | 2 | TQ-001/SF-004: exact operation ordering and shared timeout handling | ✅ PASS |
| `extension/src/services/__tests__/IndexerHttpClient.progress.test.ts` | 10 | Progress formatting/logging plus completion and timeout regressions | ✅ PASS |
| **Total** | **29** | **Five v1 findings plus adjacent regressions** | **✅ 29/29 PASS** |

### 2.4 Test implementation quality review

| Area | Verified implementation | QA assessment |
|------|--------------------------|---------------|
| File-status API IT | Real in-process Hono routes, real SQLite, authentication/session setup, persisted status assertions | ✅ Substantive IT; skipped scenarios removed |
| Sync-race IT | Real MCP route and repositories assert indexing blocks sync, completion syncs one symbol, and status becomes SYNCED | ✅ Meaningful race assertion replaces placeholder |
| Indexer persistence IT | Real SQLite and temporary filesystem verify PENDING identity, INDEXED timestamp/symbols, FAILED attempts/error | ✅ Matches STC technique |
| Extension orchestration | HTTP/VS Code boundaries mocked; exact upload → full-index → poll-complete → sync sequence asserted | ✅ Appropriate UT; not mislabeled as E2E |
| Timeout regression | One shared `IndexPollTimeoutError` is asserted at polling and service levels; sync is not called after timeout | ✅ SF-004 verified |
| Placeholder/skip scan | No `it.skip`, `test.skip`, or `expect(true).toBe(true)` in the SA4E-449 backend/targeted regression files | ✅ No false coverage counted |

The backend log contains a non-failing checksum-preload fallback warning in the isolated fixture; all assertions still pass. The extension emits a Vite native-config compatibility warning. Neither warning changes the observed result, but both should be cleaned up during environment hardening.

---

## 3. Manual SIT Results (Final)

### 3.1 Environment

| Component | Status | Reason |
|-----------|--------|--------|
| Backend targeted tests | ✅ Passed | 16/16 focused scenarios completed |
| Extension targeted tests | ✅ Passed | 13/13 focused scenarios completed |
| Full application runtime | Not started for this report | Full environment/build entry criteria remain incomplete |
| Browser / Extension host | Not launched | Manual SIT deferred to human UAT |
| Historical 36-file corpus | Not executed | Original corpus evidence is still required for full regression sign-off |

### 3.2 Results summary

No manual SIT result is claimed as PASS or FAIL. All **15 SIT cases remain NOT RUN**, and no mockup or static image is used as runtime evidence.

| SIT coverage group | Cases | Final result | Required next action |
|--------------------|-------|--------------|----------------------|
| End-to-end indexing and sync ordering | Included in 15-case SIT baseline | ⏳ NOT RUN | Verify on the running build during UAT |
| Per-file status across extension restart | Included in 15-case SIT baseline | ⏳ NOT RUN | Verify persistence and rendered statuses after reload |
| Historical 36-file regression | Included in 15-case SIT baseline | ⏳ NOT RUN | Run the exact original files/batches and retain logs |
| Temp cleanup and retry UX | Included in 15-case SIT baseline | ⏳ NOT RUN | Verify cleanup, eligible retry, and max-retry behavior |
| Output messages, timeout, and visual states | Included in 15-case SIT baseline | ⏳ NOT RUN | Human visual/UX verification required |

**Final SIT Pass Rate: N/A — 0/15 executed.** Human UAT is **pending_human_approval**.

---

## 4. Defect Summary

> **All five code/test findings are CLOSED — FIXED and QA-verified.** ENV-001, the reproducible full-environment/full-suite blocker, remains open and is the principal reason the verdict is conditional rather than a full release PASS.

<a id="bug-sf-001"></a>
### SF-001: Full-index public method contract — CLOSED ✅

| Field | Value |
|-------|-------|
| Severity / Priority | Critical / P1 |
| Component | `IndexerHttpClientChain/indexer-http-client.ts`, `upload-api.ts` |
| Status | **CLOSED — FIXED** |
| Found / Verified | v1 static review / Round 1, 2026-12-10 |

**Root cause:** The public wrapper depended on an internal full-index implementation whose contract was not verified by an executable smoke test.

**Fix and verification:** `triggerFullIndex()` delegates to the protected `triggerFullIndexInternal()` implemented by the upload chain. The focused test proves a call to `/api/index/full`, authorization/project headers, and operation metadata parsing. **1/1 targeted test PASS.**

<a id="bug-sf-002"></a>
### SF-002: Full-index PENDING identity field mismatch — CLOSED ✅

| Field | Value |
|-------|-------|
| Severity / Priority | Critical / P1 |
| Component | `indexer-run-full.ts`, `FileStatusRepository.ts` |
| Status | **CLOSED — FIXED** |
| Found / Verified | v1 static review / Round 1, 2026-12-10 |

**Root cause:** Producer/consumer DTOs used inconsistent camelCase and snake_case property names.

**Fix and verification:** Full-index initialization now writes `user_id`, `project_id`, and `relative_path`. A real SQLite integration test confirms PENDING identity, path, and checksum persistence. **1/1 SF-002 test PASS.**

<a id="bug-sf-003"></a>
### SF-003: Indexed/error option field mismatch — CLOSED ✅

| Field | Value |
|-------|-------|
| Severity / Priority | Major / P2 |
| Component | `indexer-file-batch.ts`, `FileStatusRepository.ts` |
| Status | **CLOSED — FIXED** |
| Found / Verified | v1 static review / Round 1, 2026-12-10 |

**Root cause:** Status updates used `indexedAt/lastError` while repository options required `indexed_at/last_error`.

**Fix and verification:** Batch updates now use the repository's snake_case contract and increment attempts on failure. Real SQLite tests verify successful INDEXED persistence with `indexed_at` and extracted symbols, plus FAILED persistence with attempts, `last_error`, and null `indexed_at`. **2/2 SF-003 tests PASS.**

<a id="bug-sf-004"></a>
### SF-004: Split polling timeout error classes — CLOSED ✅

| Field | Value |
|-------|-------|
| Severity / Priority | Major / P2 |
| Component | `IndexerHttpClientChain/errors.ts`, `progress.ts`, `IndexingService/core.ts` |
| Status | **CLOSED — FIXED** |
| Found / Verified | v1 static review / Round 1, 2026-12-10 |

**Root cause:** Separate error constructors made `instanceof` unreliable across module boundaries.

**Fix and verification:** Both producer and consumer now import the shared `IndexPollTimeoutError`. Tests verify the polling layer throws that type and the service emits an actionable warning without calling sync. **2 direct regression tests PASS**, including the shared-type timeout path.

<a id="bug-tq-001"></a>
### TQ-001: Skipped/placeholder integration coverage — CLOSED ✅

| Field | Value |
|-------|-------|
| Severity / Priority | Major / P2 |
| Component | `sa4e-449-file-status.it.test.ts`, `IndexingService.sa4e-449.test.ts` |
| Status | **CLOSED — FIXED** |
| Found / Verified | v1 static review / Round 1, 2026-12-10 |

**Root cause:** Required API tests were skipped and the race test asserted only `expect(true).toBe(true)`.

**Fix and verification:** Real Hono/SQLite/auth tests now cover file-status filtering, eligible retry reset, and blocking/completion of sync. Extension tests assert exact operation order and poll timeout behavior. No targeted SA4E-449 skipped or placeholder assertion remains. **All related tests PASS.**

### ENV-001: Reproducible full-suite environment — OPEN ⚠️

| Field | Value |
|-------|-------|
| Severity / Priority | Critical process/environment risk / P1 |
| Status | **OPEN — limits this report to CONDITIONAL-GO** |
| Current evidence | Targeted Vitest execution succeeds using installed dependencies; clean install, locked dependency reconstruction, full build, and full suite were not revalidated |
| Runtime mismatch | Node.js v24.23.0 observed vs project-pinned Node.js 22.23.4 |

**Required closure evidence:** pinned runtime, valid dependency/lockfile baseline, clean install/build logs, complete automated suite, coverage output, and manual/runtime regression evidence. ENV-001 is not counted among the five fixed code/test findings.

---

## 5. Test Metrics

| Metric | Target | Actual | Status |
|--------|--------|--------|--------|
| Backend targeted pass rate | 100% | **100% (16/16)** | ✅ Met |
| Extension targeted pass rate | 100% | **100% (13/13)** | ✅ Met |
| Combined targeted pass rate | 100% | **100% (29/29)** | ✅ Met |
| v1 code/test findings resolved | 5/5 | **5/5 (100%)** | ✅ Met |
| Open Critical/Major code/test findings | 0 | **0** | ✅ Met |
| Full automated execution | 111/111 | 29/111 targeted scenarios (26.1% execution proxy) | ⚠️ Not met |
| Manual SIT execution | 15/15 | 0/15 | ⏳ Pending human UAT |
| Historical 36-file regression | Exact original corpus | Not executed | ⚠️ Not met |
| Instrumented new-code coverage | STP threshold | No coverage artifact generated | ⚠️ Unverified |
| Reproducible environment | Clean pinned setup | ENV-001 remains open | ⚠️ Not met |

> The 100% pass rate applies only to the 29 executed scenarios. It is not a 100% pass rate for the full STP baseline, and the 26.1% figure is an execution-count proxy rather than statement/branch coverage.

---

## 6. Evidence Files

| File | Description | Report section |
|------|-------------|----------------|
| `documents/SA4E-449/evidence/backend-targeted-tests-v2.log` | Actual QA run: 5 files, 16/16 tests passed, duration 20.93s | 2.1, 2.3, 5 |
| `documents/SA4E-449/evidence/extension-targeted-tests-v2.log` | Actual QA run: 3 files, 13/13 tests passed, duration 6.25s | 2.2, 2.3, 5 |
| `backend/tests/integration/sa4e-449-file-status.it.test.ts` | Substantive real Hono/SQLite/auth API and sync-race assertions | SF-002, TQ-001 |
| `backend/tests/integration/sa4e-449-indexer-status.it.test.ts` | Real SQLite persistence tests for PENDING/INDEXED/FAILED | SF-002, SF-003 |
| `backend/tests/integration/sa4e-449-sync-code.it.test.ts` | Real MCP route structured-response checks | 2.3, 2.4 |
| `extension/src/services/__tests__/IndexerHttpClient.full-index.test.ts` | Public full-index contract regression | SF-001 |
| `extension/src/services/__tests__/IndexingService.sa4e-449.test.ts` | Operation-order and timeout regressions | SF-004, TQ-001 |
| `extension/src/services/__tests__/IndexerHttpClient.progress.test.ts` | Ten progress and polling regression scenarios | SF-004 |
| `backend/src/modules/memory/dispatchers/__tests__/sync-code.test.ts` | Six structured sync-code unit scenarios | 2.3 |
| `backend/src/modules/memory/__tests__/MemoryToolDispatcher.test.ts` | Two dispatcher/live-status regressions | 2.3 |
| `documents/SA4E-449/STP.md` and `STC.md` | Planned baseline and requirement traceability | 1, 3, 5, 7 |

No UI screenshots are listed because manual SIT was not executed. No screenshot, wireframe, or mockup is presented as running-build evidence.

---

## 7. Conclusion and Release Decision

**Overall Verdict: ⚠️ CONDITIONAL-GO — proceed to human UAT with documented residual gates.**

| Decision metric | Final result |
|-----------------|--------------|
| Backend targeted tests | **16/16 PASS (100%)** |
| Extension targeted tests | **13/13 PASS (100%)** |
| Combined targeted tests | **29/29 PASS (100%)** |
| Code/test findings found in v1 | 5: SF-001..SF-004, TQ-001 |
| Code/test findings resolved | **5/5 (100%) — all CLOSED** |
| Open Critical/Major code/test findings | **0** |
| Full automated baseline | 29/111 executed; 82 not run |
| Manual SIT | 0/15 executed; human UAT pending |
| Environment/full-suite blocker | ENV-001 remains OPEN |
| UAT status | **pending_human_approval** |

The five identified implementation/test defects are fixed and supported by actual test output. The focused regression set provides sufficient evidence to close those findings and request human UAT. It does **not** prove the entire STP baseline, exact historical incident corpus, instrumented coverage target, or production deployment readiness.

**Recommendation:** Allow human UAT under CONDITIONAL-GO. Before unconditional production release approval:

1. Restore and demonstrate a clean, pinned Node.js/dependency/build baseline and close ENV-001.
2. Run the complete automated suite without counting skipped/placeholder tests as coverage.
3. Execute all manual SIT scenarios on the verified running build, including restart persistence and visual states.
4. Re-run the exact historical 36-file corpus and retain request/index logs proving no Status 0 regression.
5. Generate instrumented coverage evidence and reconcile the STP/STC execution-count discrepancy.
6. Obtain explicit human UAT approval before the downstream release decision.

---

## Appendix A: Re-Test History

> Sections 1–7 contain the final observed state. This appendix preserves the audit trail.

### Timeline overview

~~~text
Initial v1 (2026-12-10) → dependency setup blocked full execution; static review found SF-001..SF-004 + TQ-001
Round 1  (2026-12-10) → DEV fixes received; backend 16/16 + extension 13/13 PASS; all five findings CLOSED
Final                  → CONDITIONAL-GO for human UAT; ENV-001 and full-baseline execution remain open
~~~

| Item | Initial v1 | Round 1 | Final |
|------|------------|---------|-------|
| SF-001 | ⚠️ Static finding | ✅ Fixed and tested | **CLOSED** |
| SF-002 | ⚠️ Static finding | ✅ Fixed and tested | **CLOSED** |
| SF-003 | ⚠️ Static finding | ✅ Fixed and tested | **CLOSED** |
| SF-004 | ⚠️ Static finding | ✅ Fixed and tested | **CLOSED** |
| TQ-001 | ⚠️ Skipped/placeholder IT | ✅ Substantive tests pass | **CLOSED** |
| ENV-001 | ⛔ Full execution blocked | Targeted execution recovered; full clean baseline not verified | **OPEN** |

<details>
<summary>Round 1 backend re-test — 16/16 PASS</summary>

1. Executed the five backend files listed in Section 2.1 with Vitest 4.1.12.
2. Observed structured sync responses, real route/repository behavior, PENDING/INDEXED/FAILED persistence, retry eligibility, and sync-race blocking/completion assertions.
3. Observed **5 test files passed and 16 tests passed**, with no failed or skipped test in the selected run.

**Evidence:** `evidence/backend-targeted-tests-v2.log`.

</details>

<details>
<summary>Round 1 extension re-test — 13/13 PASS</summary>

1. Executed the three extension files listed in Section 2.2 with Vitest 4.1.12.
2. Verified the full-index public contract, exact upload → full-index → poll → sync order, shared timeout type, no-sync-on-timeout behavior, and adjacent progress regressions.
3. Observed **3 test files passed and 13 tests passed**, with no failed or skipped test in the selected run.

**Evidence:** `evidence/extension-targeted-tests-v2.log`.

</details>

**Round 1 Result:** 29/29 targeted tests PASS (100%); all five v1 code/test findings verified CLOSED.

---

## Appendix B: Required Full Re-Run Handoff

The focused re-test closes the feedback-loop findings but does not replace full Phase 6 completion evidence. QA/human UAT should:

1. Record clean install and build logs under the project-pinned runtime.
2. Run the full PBT/UT/IT/E2E suite with instrumentation and retain coverage output.
3. Execute all manual SIT scenarios against the actual running build and store evidence under `documents/SA4E-449/evidence/`.
4. Execute the original 36-file incident regression and verify per-file terminal status, retries, cleanup, and sync counts.
5. Reconcile the approved execution manifest, then update this report with final full-baseline results.

**End of Test Execution Report — v2.0**
