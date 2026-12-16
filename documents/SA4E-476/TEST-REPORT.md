# Test Execution Report — SA4E-476

## Extension allowlist-mirror does not register the default workspace root → `mem_ingest_file` with `base_dir` = repo root was rejected

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-476 ([Bug], Priority **High**, status *In Progress*) |
| Title | Extension allowlist-mirror không đăng ký workspace root mặc định → `base_dir` = repo root bị chặn (SA4E-475 follow-up) |
| Fix under test | commit `e524ff7919b80a70ea25e9922f6a50955dbebf17` — "fix(extension): register open workspace folders in the allowlist mirror (SA4E-476)" (2026-12-16 02:39:11 +0700) |
| Executed By | QA Agent (independent re-measurement) |
| Date | 2026-12-16 (07:22 – 08:00 +07:00 — probes/gates 07:22–07:45, final review + ledger hardening 07:45–08:00) |
| Environment | Extension host MCP (Antigravity IDE, pid **56464**, started **2026-12-16T00:22:38.823Z**) → `mcpUrl` resolved at runtime from `.code-intel/settings.json` = `http://127.0.0.1:9183/mcp` · serverInfo `sdlc-agents-4-enterprise` v1.11.0 |
| Workspace under test | 1 open workspace folder (live, via `ide_current_getWorkspace`): `c:\projects\kiro\SDLC-Agents-4-Enterprise` |
| Backend KB store | PostgreSQL `sa4e_db` @ `localhost:5432` (user `sa4e_user`) — read-only `SELECT` only |
| Browser | n/a (MCP / API-level verification; no UI surface in this ticket) |
| Overall Verdict | **✅ PASS — AC-1 verified live (green); 0 open defects; 1 informational note (see §4)** |
| Re-test Rounds | 2 (Round 1 = live FAIL before *Reload Window*; Round 2 = live PASS after *Reload Window*) |

---

## 1. Executive Summary

SA4E-476 fixed the **extension-side mirror** of the backend workspace allowlist: `extension/src/services/allowlist-mirror.ts`
previously read only *configured* roots (VS Code setting `sdlcAgents.workspace.workspaceRoots` + env `MCP_WORKSPACE_ROOTS`),
so the folder actually **open in the window** was never registered and `mem_ingest_file` with `base_dir` = repo root was
rejected with `PATH_REJECTED_OUTSIDE_ALLOWLIST`. The fix makes every open workspace folder a **required root**
(extension mirror of the backend `mergeRequiredRoots()`, SA4E-475) while keeping setting/env as **additional** roots.

This report is an **independent re-measurement** after the operator ran `Developer: Reload Window`. All six live probes were
executed against the **reloaded extension host** (not against the backend directly), and every one matched its expected
outcome: **P1 (AC-1) now returns `{"status":"ingested","entries":1}`** while **P3/P4/P5/P6 remain correctly rejected** — i.e.
the fix opened the intended root **without widening containment**. Independent KB proof shows the out-of-boundary fixture
marker is absent from the knowledge base (`mem_search` = 0 hits, Postgres = 0 rows) and the ledger row count is unchanged
(**34584 → 34584**), so no junk row was left behind.

**No open defect remains.** The Jira **Definition-of-Done** item *"`mem_ingest` lesson (type LESSON_LEARNED, source SA4E-476)"*
**is satisfied** — the lesson exists in the knowledge base (row `id=658695`, `type=LESSON_LEARNED`, `tier=EPISODIC`,
`scope=PROJECT`, `source=SA4E-476`, created `2026-12-15T12:38:11.602Z`, i.e. **before** this verification started).
One **informational** note remains: **AC-3 / AC-4 could not be verified live** because the live window has exactly **one** open
workspace folder and no configured extra roots — they are covered by unit/regression tests only.

> **QA self-correction (2026-12-16 07:53 +07:00).** An earlier draft of this report flagged the missing lesson as *FINDING-01
> (Minor, open)*. That was a **false negative of my own check**: `mem_search({ type: "LESSON_LEARNED" })` does **not** match
> this **EPISODIC-tier** row, while an **unfiltered** `mem_search` and a direct read-only ledger `SELECT` both show it.
> FINDING-01 is therefore reclassified as **RESOLVED** (§4). The same correction is recorded in **§6** of the live transcript.

| Level | Total | Passed | Failed | Skipped | Pass Rate |
|-------|-------|--------|--------|---------|-----------|
| Live MCP probes through the reloaded extension host (P1–P6) | 6 | 6 | 0 | 0 | 100% |
| Targeted unit + integration (5 vitest files, AC-1..AC-6) | 53 | 53 | 0 | 0 | 100% |
| Full extension suite (`npm run test`) — *includes* the 53 above | 6572 | 6566 | 0 | 6 | 99.91% |
| Manual SIT (browser) | 0 | 0 | 0 | 0 | n/a — no UI surface in this ticket |
| **Total (automated, de-duplicated)** | **6578** | **6572** | **0** | **6** | **99.91%** |

---

## 2. Automated Test Results

### 2.1 Execution summary

| # | Gate | Command | Working dir | Result |
|---|------|---------|-------------|--------|
| G1 | Build | `npm run compile` (`tsc -p ./`) | `extension/` | **exit 0** — 0 TypeScript error |
| G2 | Lint | `npm run lint` (`npx eslint src/`) | `extension/` | **exit 0** — **0 errors**, 69 warnings (all pre-existing files, none in the SA4E-476 files) |
| G3 | Targeted (AC-1..AC-6) | `npx vitest run src/services/__tests__/allowlist-mirror.workspace-folders.test.ts src/__tests__/backend-local-tools.base-dir.test.ts src/__tests__/base-dir-resolution.worktree.test.ts src/__tests__/backend-local-tools.worktree.test.ts src/__tests__/worktree-trust/worktree-units.test.ts` | `extension/` | **Test Files 5 passed (5) · Tests 53 passed (53)** · 15.14 s · exit 0 |
| G4 | Full suite | `npm run test` (`vitest run`) | `extension/` | **Test Files 857 passed \| 1 skipped (858) · Tests 6566 passed \| 6 skipped (6572)** · 136.02 s · **0 failure** · exit 0 |
| G5 | Live AC-1 (P1) | `tools/call mem_ingest_file { file_path, base_dir: <repo root> }` → extension host `mcpUrl` (runtime-resolved) | MCP | **`{"status":"ingested","entries":1,...}`** |
| G6 | Containment (P3–P6) | 4 out-of-boundary probes (outside dir / `../..` escape / sibling prefix / absolute outside) | MCP | **4/4 correctly rejected**, no content ingested |
| G7 | KB boundary proof | `mem_search`(marker) + Postgres `SELECT` on `knowledge_entries` | MCP + PG | **0 hit / 0 row**, ledger total unchanged |

> The full-suite numbers differ from the numbers quoted in the earlier evidence (`846 passed | 1 skipped (847)` /
> `6511 passed`) because **other sessions added test files in the same working tree** while this verification was running.
> Delta = +11 test files / +55 tests, all passing; **no** failure appeared in the SA4E-476 blast radius.

### 2.2 Build / lint / test — raw numbers

```text
G1  npm run compile
    > sdlc-agents-4-enterprise@1.56.0 compile
    > tsc -p ./
    COMPILE_EXIT=0                       (no diagnostic output => 0 error)

G2  npm run lint
    ✖ 69 problems (0 errors, 69 warnings)
      0 errors and 2 warnings potentially fixable with the --fix option.
    LINT_EXIT=0

G3  npx vitest run <5 files>
    Test Files  5 passed (5)
         Tests  53 passed (53)
      Duration  15.14s
    TARGETED_EXIT=0

G4  npm run test
    Test Files  857 passed | 1 skipped (858)
         Tests  6566 passed | 6 skipped (6572)
      Duration  136.02s (transform 181.76s, import 1184.15s, tests 528.42s)
    FULLTEST_EXIT=0
```

### 2.3 Targeted breakdown — new mirror suite + AC-6 regression

| File | Tests | Covers | Result |
|------|-------|--------|--------|
| `extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` (new, 12 tests) | 12 | AC-1 ×3, AC-2 ×2, AC-3 ×1, AC-4 ×2, AC-5 ×2, path-semantics ×2 (win32 case-fold, realpath/junction parity), **integration** AC-1 + AC-2 through `Base64ProxyService.proxyInput()` | ✅ 12/12 |
| `extension/src/__tests__/backend-local-tools.base-dir.test.ts` | part of 41 | AC-6 (base_dir matrix + containment message) | ✅ |
| `extension/src/__tests__/base-dir-resolution.worktree.test.ts` | part of 41 | AC-6 (worktree resolution) | ✅ |
| `extension/src/__tests__/backend-local-tools.worktree.test.ts` | part of 41 | AC-6 (worktree tool path) | ✅ |
| `extension/src/__tests__/worktree-trust/worktree-units.test.ts` | part of 41 | AC-6 (trust units) | ✅ |
| **Targeted total** | **53** | — | **✅ 53/53 (5/5 files)** |

The 4 AC-6 files alone contribute **41 tests** (the same count the earlier evidence reported) — the new file adds **12** ⇒ **53**.

### 2.4 Live probe matrix — 6 probes through the **reloaded extension host**

All probes were sent as JSON-RPC `tools/call mem_ingest_file` to the `mcpUrl` **resolved at runtime** from
`.code-intel/settings.json` (never a hardcoded port), i.e. through the **extension** — the backend was never called directly
for these probes.

| # | Probe | Arguments | Expected | **Actual** | Verdict |
|---|-------|-----------|----------|------------|---------|
| **P1** | `base_dir` = repo root (open workspace folder) — **AC-1** | `file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md"`, `base_dir="C:\\projects\\kiro\\SDLC-Agents-4-Enterprise"` | ✅ `{"status":"ingested","entries":1,...}` | ✅ `{"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}` (`isError:false`) | **PASS** |
| **P2** | Control — no `base_dir`, relative path | `file_path="documents/KB-RAG-PIPELINE/RUN-LOG.md"` | ✅ ingested | ✅ `{"status":"ingested","entries":1,"file":"c:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\RUN-LOG.md"}` | **PASS** |
| **P3** | `base_dir` = directory **outside** the repo | `file_path="probe.md"`, `base_dir="C:\\Users\\ASUS\\AppData\\Local\\Temp\\opencode\\sa4e476-outside"` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.` | **PASS** |
| **P4** | `base_dir` = repo root, `file_path` escapes via `../../..` | `file_path="../../../Users/ASUS/AppData/Local/Temp/opencode/sa4e476-outside/probe.md"`, `base_dir=<repo root>` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'` | **PASS** |
| **P5** | `base_dir` = sibling **prefix** directory | `file_path="probe.md"`, `base_dir="C:\\projects\\kiro\\SDLC-Agents-4-Enterprise-evil"` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST` | ❌ `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise-evil' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.` | **PASS** |
| **P6** | absolute `file_path` **outside** the repo, no `base_dir` | `file_path="C:\\Users\\ASUS\\AppData\\Local\\Temp\\opencode\\sa4e476-outside\\probe.md"` | ❌ `PATH_REJECTED_OUTSIDE_WORKSPACE` | ❌ `PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md resolves to C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md — outside workspace root c:\projects\kiro\SDLC-Agents-4-Enterprise.` | **PASS** |

**Result: 6/6 probes match the expected outcome** (4 correctly rejected, 2 correctly ingested). HTTP status of every probe: `200`;
the 4 rejections carry `isError: true` with the typed error code in the message body.

**Parity check via the session's native MCP tool** (different transport, same extension host):

```text
tools["code-intel"].mem_ingest_file({
  file_path: "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
  base_dir: "C:\\projects\\kiro\\SDLC-Agents-4-Enterprise",
  type: "CONTEXT", scope: "PROJECT",
})
→ {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}
```

**Build-freshness of the probed instance (UG/evidence policy):**

| Evidence | Value |
|----------|-------|
| `.code-intel/settings.json` → `pid` / `startedAt` | `56464` / `2026-12-16T00:22:38.823Z` (= 07:22:38 +07:00) |
| Process check (`Get-Process -Id 56464`) | `Antigravity IDE`, StartTime 12/16/2026 7:22:32 AM — **alive and fresh** |
| Fix commit time | 2026-12-16 **02:39:11 +0700** → host started **~4 h 43 min after** the fix |
| Compiled artefact | `extension/out/services/allowlist-mirror.js` contains `readVscodeWorkspaceFolders` / `readRequiredEntries` (the new code) |
| Behavioural proof | the **pre-fix** build rejected exactly this call (Round 1, Appendix A); the **current** build accepts it — the only code change between them is the ticket fix |

### 2.5 Live transcript — raw output (JSON-RPC over the runtime-resolved `mcpUrl`)

```text
resolved: mcpUrl=http://127.0.0.1:9183/mcp  pid=56464  startedAt=2026-12-16T00:22:38.823Z
          workspace=c:\projects\kiro\SDLC-Agents-4-Enterprise
initialize → {"serverInfo":{"name":"sdlc-agents-4-enterprise","version":"1.11.0"}}

--- P1 tools/call mem_ingest_file { file_path:"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
                                    base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise" } ---
{"http_status":200,"isError":false,
 "result_text":"{\"status\":\"ingested\",\"entries\":1,\"file\":\"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md\"}"}

--- P2 tools/call mem_ingest_file { file_path:"documents/KB-RAG-PIPELINE/RUN-LOG.md" } ---
{"http_status":200,"isError":false,
 "result_text":"{\"status\":\"ingested\",\"entries\":1,\"file\":\"c:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\RUN-LOG.md\"}"}

--- P3 tools/call mem_ingest_file { file_path:"probe.md",
                                    base_dir:"C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."}

--- P4 tools/call mem_ingest_file { file_path:"../../../Users/ASUS/AppData/Local/Temp/opencode/sa4e476-outside/probe.md",
                                    base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'"}

--- P5 tools/call mem_ingest_file { file_path:"probe.md",
                                    base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise-evil" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise-evil' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."}

--- P6 tools/call mem_ingest_file { file_path:"C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md resolves to C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md — outside workspace root c:\projects\kiro\SDLC-Agents-4-Enterprise."}
```

> **Note on the P4 wording** — it is a *different sentence* from the legacy "Workspace root '…' is not registered in the
> allowlist" message, but it is **not** a change introduced by this ticket: it comes from the **pre-existing containment
> check** in `extension/src/services/base-dir-resolution.ts:99-106` (verified identical at `e524ff79^`, the commit's
> parent — the ticket touched only `allowlist-mirror.ts`). The **error code** is still `PATH_REJECTED_OUTSIDE_ALLOWLIST`.
> The legacy allowlist-root wording is reproduced **byte-identically** in P3 and P5.

### 2.6 Out-of-boundary content did **not** enter the KB (proof beyond the error string)

**Fixture (created OUTSIDE the repository tree, per guardrail — no file/junction inside the repo):**

```text
C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-qa\probe.md
C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md
content marker: OUTSIDE_MARKER_QA476_1797381200888
```

**Proof #1 — semantic search over the whole KB:**

```text
tools["code-intel"].mem_search({ query: "OUTSIDE_MARKER_QA476_1797381200888", limit: 10, scope: "all" })
→ "No knowledge found for \"OUTSIDE_MARKER_QA476_1797381200888\""
```

**Proof #2 — Postgres ledger (`sa4e_db`, read-only `SELECT`; script placed under `%TEMP%\opencode\`, driver
`pg` from the repo-root `node_modules`):**

```text
SELECT count(*) FROM knowledge_entries                                  → 34584
SELECT ... WHERE content|summary|source|tags ILIKE '%OUTSIDE_MARKER_QA476_1797381200888%'
                                                                     → 0 rows
SELECT ... WHERE source ILIKE '%sa4e476%'                               → 0 rows
```

| Ledger metric | Before probes | After probes | Delta |
|---------------|---------------|--------------|-------|
| `knowledge_entries` total rows | **34584** | **34584** | **0** (no junk row left behind) |
| Rows containing the outside marker | **0** | **0** | **0** |
| Rows whose `source` references the outside fixture | — | **0** | **0** |
| Rows for the legitimately ingested P1/P2 files | 1 (pre-existing, same `source`) | 1 (`id=658721` / `id=658720`, `source` = absolute in-repo path, `type=CONTEXT`, `scope=PROJECT`) | — (UPSERT on `UNIQUE(source, project_id)` ⇒ the total does not grow on re-ingest) |

> The unchanged total is **expected and is the desired outcome**: `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:88-95`
> documents `UNIQUE(source, project_id) + UPSERT` ("ONE row per file"), so re-ingesting the same in-repo file updates the
> existing row instead of adding a new one. The important invariants — *no row outside the boundary*, *no net row growth* —
> both hold.

**Post-report clarification (important, read before re-running the marker query).** After the probes, QA ingested **this
report** into the KB (via `mem_ingest_file` with `base_dir` = repo root — the very path being verified). The report *quotes*
the marker string, so a marker query executed **after** that ingest returns **1 row** — and that row is the report itself:

```text
SELECT id, source, type FROM knowledge_entries WHERE content::text ILIKE '%OUTSIDE_MARKER_QA476_1797381200888%'
→ id=658725  source=…\documents\SA4E-476\TEST-REPORT.md  type=PROCEDURE   (the QA report, created 2026-12-15T17:56:26.771Z)
```

The **decisive** check — the fixture-only phrase (present *only* in `probe.md`, never in this report):

```text
SELECT id FROM knowledge_entries WHERE content::text ILIKE '%This file lives OUTSIDE the repository tree on purpose%'
→ 0 rows
SELECT id FROM knowledge_entries WHERE source::text ILIKE '%sa4e476-qa%' OR source::text ILIKE '%sa4e476-outside%'
→ 0 rows
```

⇒ **The outside fixture content never entered the KB.** The marker *string* appears only inside QA's own report text, and no
row's `source` points outside the repository.

---

## 3. Manual SIT Results (Final)

**Not applicable — 0 manual SIT cases.** SA4E-476 is a **non-UI** ticket: the defective surface is the MCP tool
`mem_ingest_file` and its path-admission logic in the extension host. There is no screen, no form and no visual/UX
behaviour to validate, so the acceptance evidence is the **live MCP probe matrix (§2.4)** plus the automated suites
(§2.1). Browser-based manual exploration was therefore neither required nor executed.

| ID | Test Case | Priority | Final Result | Notes |
|----|-----------|----------|--------------|-------|
| SIT-01 | *(not applicable)* | — | n/a | No UI surface — verification performed through the live MCP transport (§2.4) |

**Final SIT pass rate: n/a (0 cases).**

---

## 4. Defect Summary

> The ticket defect is **CLOSED and verified live**. **No open defect remains**; 1 informational note (AC-3/AC-4 not
> live-verifiable) and 1 QA self-correction are recorded below.

<a id="bug-001"></a>
### BUG-001: Extension mirror did not register the open workspace folder → `base_dir` = repo root rejected — **CLOSED ✅**

| Field | Value |
|-------|-------|
| Severity | Major |
| Priority | P1 |
| Test Case | P1 (live), AC-1 |
| Component | `extension/src/services/allowlist-mirror.ts` |
| Status | **CLOSED — FIXED & VERIFIED (live)** |
| Found | Round 1 — 2026-12-16 (live FAIL, extension host serving the pre-fix build) |
| Verified | Round 2 — 2026-12-16 07:33 +07:00 (live PASS, P1 → `{"status":"ingested","entries":1}`) |

**Description:** `readRawEntries()` only read the *configured* roots (VS Code setting / env var), so the workspace folder
actually open in the window was never part of the extension allowlist mirror; `isRootAllowlisted()` was therefore always
`false` for the repo root and `mem_ingest_file` with `base_dir` = repo root was rejected with
`PATH_REJECTED_OUTSIDE_ALLOWLIST`.

**Root Cause:** Missing counterpart of the backend's `mergeRequiredRoots()` (SA4E-475) on the extension mirror side.

**Fix:** commit `e524ff79` — `readVscodeWorkspaceFolders()` reads `vscode.workspace.workspaceFolders[*].uri.fsPath`
**per call** and registers them as **required** roots; setting/env stay **additional** roots (setting first, env fallback);
the `snapshot()` cache key includes the workspace-folder roots so opening/closing a folder invalidates the cache;
membership remains **exact-key** (no containment widening), win32 case-folding and realpath parity (OI-WT2) preserved,
rejection message byte-identical.

---

### FINDING-01: Jira Definition-of-Done item *"`mem_ingest` lesson"* — **RESOLVED ✅ (was a QA false negative)**

| Field | Value |
|-------|-------|
| Severity | Trivial (QA process artefact — no product impact) |
| Type | QA self-correction |
| Status | **RESOLVED** — the DoD item **is** satisfied |
| DoD text | "`mem_ingest` lesson (type LESSON_LEARNED, source SA4E-476, tags bug,kb,path-security,extension,proven-pattern)" |
| Proof (unfiltered search) | `mem_search({ query: "SA4E-476", scope: "all" })` → `[LESSON_LEARNED] # SA4E-476 — Extension mirror của workspace allowlist phải đăng ký workspace folder đang mở | ID: 658695 | Source: SA4E-476` |
| Proof (ledger, read-only `SELECT`) | `id=658695, type=LESSON_LEARNED, tier=EPISODIC, scope=PROJECT, source=SA4E-476, created_at=2026-12-15T12:38:11.602Z, content_len=3072` |

**What happened:** my first check (`mem_search({ query: "SA4E-476 allowlist mirror workspace folder", type: "LESSON_LEARNED",
scope: "all" })`) returned *"No knowledge found"*, and I initially concluded the lesson had never been ingested. That
conclusion was **wrong**: the `type` filter of `mem_search` does not match this **EPISODIC-tier** `LESSON_LEARNED` row
(an unfiltered search returns it, and the ledger `SELECT` confirms `type=LESSON_LEARNED`/`source=SA4E-476`).
The lesson was created at `2026-12-15T12:38:11.602Z` (19:38 +07 on 15 Dec), i.e. **before** this verification run — nothing
was missing.

**Action:** none. The DoD item is satisfied; the false negative is documented here and in transcript §6 for audit.

---

### FINDING-02: AC-3 / AC-4 not verifiable **live** in the current single-root window — **OPEN (Informational)**

| Field | Value |
|-------|-------|
| Severity | Informational (coverage limitation, not a defect) |
| Status | **OPEN as a documentation note** — no code change required |
| Evidence | live `ide_current_getWorkspace` → **1** workspace folder only (`c:\projects\kiro\SDLC-Agents-4-Enterprise`); the live window has **no** configured extra roots (setting/env empty) |

**Impact:** the **live** evidence covers AC-1, AC-2 and the containment invariants only. **AC-3** (a *second* open workspace
folder being admitted) and **AC-4** (setting/env acting as *additional* roots, setting winning over env) are covered by the
new unit tests and by the 41-test AC-6 regression set, but could not be exercised through the running extension host
without opening a second folder in the IDE (disruptive to the other sessions running in this working tree) or changing the
operator's configuration. **No evidence contradicts the ACs.**

**Action:** none required for release; if the SM wants 100% live coverage of AC-3/AC-4, open a second folder in the window
and re-run P1 with `base_dir` = that second folder.

---

## 5. Test Metrics

| Metric | Target | Actual | Status |
|--------|--------|--------|--------|
| Live probes matching expectation | 6/6 | **6/6** | ✅ Met |
| AC-1 live (`base_dir` = repo root ⇒ `{"status":"ingested"}`) | PASS | **PASS** (P1 + native-tool parity) | ✅ Met |
| Containment preserved (outside root / `..` escape / sibling prefix / absolute outside) | 4/4 rejected | **4/4 rejected** | ✅ Met |
| Out-of-boundary **fixture content** in KB | 0 rows | **0 rows** (decisive fixture-phrase + `source` check); marker *string* = 0 rows during the probe window | ✅ Met |
| Ledger row growth caused by the probes | 0 | **0** (34584 → 34584) | ✅ Met |
| New mirror unit/integration suite | 12 tests PASS | **12/12 PASS** | ✅ Met |
| AC-6 regression (4 existing files) | all green, no assertion relaxed | **4 files / 41 tests PASS** | ✅ Met |
| `npm run compile` | exit 0 | **exit 0** | ✅ Met |
| `npm run lint` | 0 errors | **0 errors** (69 pre-existing warnings) | ✅ Met |
| `npm run test` (full extension suite) | 0 failure | **0 failure** (6566 passed / 6 skipped) | ✅ Met |
| Critical defects | 0 | **0** | ✅ Met |
| Major defects open | 0 | **0** | ✅ Met |
| Open findings | — | **0 open defects**; 1 Informational note (AC-3/AC-4 unit-only); 1 QA self-correction (resolved) | ✅ Tracked |

---

## 6. Evidence Files

| File | Description | Section |
|------|-------------|---------|
| `documents/SA4E-476/TEST-REPORT.md` | This report (QA verification, independent re-measurement) | all |
| `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/extension-mirror-live-transcript.md` §5 | **Appended** live transcript after *Reload Window* (P1–P6 + conclusion); §1–§4 (pre-fix live FAIL history) left untouched | §2.4, §2.5 |
| `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/extension-mirror-fix.md` | Root cause → fix → proof written by DEV (not modified by QA) | reference |
| `extension/src/services/allowlist-mirror.ts` | Production fix under test | §7 |
| `extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` | 12 new tests | §2.3 |
| `.code-intel/settings.json` | Runtime-resolved `mcpUrl` / `pid` / `startedAt` of the probed extension host | §2.4 |
| Postgres `sa4e_db.knowledge_entries` | Ledger before/after + marker/fixture row counts (read-only `SELECT`) | §2.6, App. C |
| KB row `id=658726` (`source=SA4E-476-QA`) | QA lesson: `mem_search(type=…)` false-negative rule for all agents | §4 (FINDING-01), App. D (L9) |

> No screenshot is attached because this ticket has **no UI surface**; the equivalent evidence for a CLI/MCP deliverable is
> the **real request/response transcript** reproduced verbatim in §2.5, taken from the running build
> (pid 56464, started 2026-12-16T00:22:38.823Z).

---

## 7. Conclusion

**Overall Verdict: ✅ PASS — the fix is functionally correct, verified live, and no defect remains open.**

The live **AC-1** gap that blocked this ticket is **closed**: after `Developer: Reload Window`, the extension host
(pid 56464, started 2026-12-16T00:22:38.823Z) accepts `mem_ingest_file` with `base_dir` = the open workspace folder and
returns `{"status":"ingested","entries":1}`, **while** every out-of-boundary probe (P3–P6) is still rejected with the
correct typed error and **no** out-of-boundary content reached the knowledge base (0 KB hits, 0 DB rows, ledger total
unchanged). Build, lint, the new 12-test suite, the 41-test AC-6 regression set and the full 6572-test extension suite are
all green.

| Metric | Result |
|--------|--------|
| Live MCP probes | **6/6 PASS** (100%) |
| Targeted unit + integration | **53/53 PASS** (100%) |
| Full extension suite | **6566 passed / 6 skipped / 0 failed** |
| Build / lint | **exit 0 / 0 errors** (69 pre-existing warnings) |
| Out-of-boundary rows in KB | **0** |
| Defects open | **0** (0 Critical, 0 Major) |
| Findings open | **0** (FINDING-01 resolved — QA false negative; FINDING-02 Informational only) |

**Recommendation:** **Approve the fix and let the SM close the ticket.** All seven Acceptance Criteria and all three
Definition-of-Done items are satisfied (DoD-2 re-verified directly in the ledger — see FINDING-01). **FINDING-02** is a
documentation note only (AC-3/AC-4 are covered by unit + regression tests; live proof would require opening a second folder
in the IDE).

---
---

## Appendix A: Re-Test History

> The final results in [§2](#2-automated-test-results) supersede all intermediate results below. This appendix is preserved
> for traceability and audit purposes only.

### Timeline Overview

```text
Round 1 (2026-12-16, ~02:26 +07)  → live AC-1 FAIL — extension host (pid 56276) still served the PRE-FIX build
                                      → mem_ingest_file + base_dir = repo root = PATH_REJECTED_OUTSIDE_ALLOWLIST
Round 1b (2026-12-16, 02:39 +07)  → fix committed e524ff79 (unit + integration + targeted regression green)
Round 2 (2026-12-16, 07:22 +07)  → operator ran "Developer: Reload Window" → extension host restarted (pid 56464)
Round 2 (2026-12-16, 07:33 +07)  → QA re-measurement: P1..P6 = 6/6 as expected, AC-1 LIVE PASS ✅
```

| Bug | Round 1 (pre-reload) | Round 1b (after fix commit) | Round 2 (after Reload Window) | Final |
|-----|----------------------|------------------------------|--------------------------------|-------|
| BUG-001 (AC-1 live) | ⚠️ Found — live FAIL | ✅ unit + integration green (not live) | ✅ **live PASS** | **CLOSED** |

### Round 1 — 2026-12-16 (pre-fix, live FAIL — historical, preserved from §1–§4 of the transcript)

**Scope:** live `mem_ingest_file` with `base_dir` = repo root, through the extension host.

1. Extension host pid **56276** (started before the fix) answered
   `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.`
2. The same call against the **backend** MCP (SA4E-475 side) returned `{"status":"ingested","entries":1,...}` ⇒ the defect
   was localised to the **extension** layer.
3. The native session tool reproduced the identical rejection ⇒ the tool really traverses the extension host.

**Result:** live AC-1 **FAIL** (root cause confirmed as the extension mirror).

### Round 2 — 2026-12-16 (post *Reload Window*, live PASS — current)

**Fix applied before this round:** commit `e524ff79` — `extension/src/services/allowlist-mirror.ts` registers
`vscode.workspace.workspaceFolders[*].uri.fsPath` as required roots; new test file
`extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` (12 tests). Operator action: **Reload Window**
(extension host restarted → pid 56464, `startedAt` 2026-12-16T00:22:38.823Z).

<details>
<summary>P1 — base_dir = repo root → AC-1 — ✅ PASS</summary>

1. Resolved `mcpUrl` at runtime from `.code-intel/settings.json` → `http://127.0.0.1:9183/mcp` (host pid 56464, alive).
2. `tools/call mem_ingest_file { file_path:"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir:<repo root> }`
   → `{"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}`.
3. Native-tool parity call returned the identical `{"status":"ingested","entries":1}`.
4. Ledger confirms the row under the absolute in-repo `source` (id 658721).

**Evidence:** §2.4/§2.5 of this report; transcript §5.
</details>

<details>
<summary>P2 — control, no base_dir — ✅ PASS</summary>

1. `tools/call mem_ingest_file { file_path:"documents/KB-RAG-PIPELINE/RUN-LOG.md" }` → `{"status":"ingested","entries":1}`.
2. Resolved to `c:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\RUN-LOG.md` ⇒ the workspace-folder
   default path still works (no regression of the pre-fix behaviour).
</details>

<details>
<summary>P3 / P4 / P5 / P6 — out-of-boundary probes — ✅ PASS (correctly rejected)</summary>

1. P3 (outside `base_dir`) → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, legacy wording byte-identical.
2. P4 (`../../..` escape inside a valid `base_dir`) → `PATH_REJECTED_OUTSIDE_ALLOWLIST` (pre-existing containment message).
3. P5 (sibling prefix dir `...-evil`) → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, legacy wording byte-identical ⇒ **no prefix confusion**.
4. P6 (absolute path outside, no `base_dir`) → `PATH_REJECTED_OUTSIDE_WORKSPACE`.
5. Cross-check: `mem_search`(marker) = 0 hits; Postgres = 0 rows with the marker; ledger total 34584 → 34584.
</details>

**Round 2 Result:** 6/6 probes PASS (100%).

---

## Appendix B: Acceptance Criteria → evidence matrix (Jira `SA4E-476`)

| AC | Jira wording (abridged) | Verified by | Result | Notes |
|----|------------------------|-------------|--------|-------|
| **AC-1** | `base_dir` = repo root (open workspace folder) is accepted at the extension layer; the tool runs end-to-end (live `mem_ingest_file` with `base_dir` = repo root returns `{"status":"ingested"}`) | **P1 (live, HTTP JSON-RPC)** + native-tool parity + ledger row id 658721 | ✅ **PASS (live)** | Was the only open item after `e524ff79`; now green |
| **AC-2** | `base_dir` = a folder outside every workspace folder is still rejected, **wording unchanged** | **P3 + P5 (live)**; unit "AC-2" asserts the message with `toBe` (byte-identical) | ✅ **PASS** | Live wording = `"Workspace root '…' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."` — identical to pre-fix |
| **AC-3** | `base_dir` = a **second** open workspace folder (multi-root) is accepted | unit "AC-3: every open workspace folder is admitted (multi-root window)" (2 injected folders) | ⚠️ **PASS (unit only)** | **Not live-verifiable** in this window (exactly 1 open folder) — FINDING-02 |
| **AC-4** | Setting `sdlcAgents.workspace.workspaceRoots` + env `MCP_WORKSPACE_ROOTS` keep working as **additional** roots (setting first, env fallback) | unit AC-4 ×2 (incl. real `process.env` read) | ⚠️ **PASS (unit only)** | Live window has no configured extra roots ⇒ the extra-root branch was not exercised live — FINDING-02 |
| **AC-5** | New unit tests for the mirror (default workspace folder + additional roots + outside-workspace still blocked) | `allowlist-mirror.workspace-folders.test.ts` — **12 tests**, all PASS (covers AC-1..AC-5 + win32 case-fold + realpath parity + 2 integration tests on `Base64ProxyService.proxyInput`) | ✅ **PASS** | New file added by `e524ff79` |
| **AC-6** | The 4 existing extension allowlist/base-dir test files stay green, **no assertion relaxed** | G3 targeted run — 4 files / **41 tests** PASS; full suite **0 failure**; `git show e524ff79 --stat` shows those files were **not touched** | ✅ **PASS** | No test file of the 4 was modified by the fix commit |
| **AC-7** | In `extension/`: `npm run compile`, `npm run test`, `npm run lint` ⇒ PASS | G1/G2/G4 | ✅ **PASS** | compile exit 0 · lint 0 errors (69 warnings) · test 6566 passed / 6 skipped / 0 failed |
| **DoD-1** | "bằng chứng chạy thật lưu `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/`" | §5 appended to `extension-mirror-live-transcript.md` (P1–P6 + conclusion); §1–§4 preserved | ✅ **PASS** | append-only, history kept |
| **DoD-2** | "`mem_ingest` lesson (type LESSON_LEARNED, source SA4E-476, tags bug,kb,path-security,extension,proven-pattern)" | unfiltered `mem_search` → `[LESSON_LEARNED] … ID: 658695 | Source: SA4E-476`; ledger `SELECT` → `type=LESSON_LEARNED, tier=EPISODIC, scope=PROJECT, created_at=2026-12-15T12:38:11.602Z` | ✅ **PASS** | Created **before** this verification run; my first `type=LESSON_LEARNED`-filtered search was a **false negative** (FINDING-01) |
| **DoD-3** | "Commit CHỈ pathspec tường minh (KHÔNG `git add -A`)" | `git show --stat e524ff79` → 5 files, all explicit paths | ✅ **PASS** | no `git add -A` in the fix commit |
| **OOS-1** | No change to `extension/src/pi-workflow/**`, no backend change, no version bump, no push/tag/merge/publish | `git show --stat e524ff79` → only 1 production file (`allowlist-mirror.ts`) + 1 test + 3 docs; `extension/package.json` version still **1.56.0** | ✅ **PASS** | no `backend/**` change, no version bump |

**AC coverage: 7/7 ACs PASS (2 of them at unit level only) · 3/3 DoD items PASS.**

---

## Appendix C: Ledger before/after (read-only)

```text
Engine   : postgresql (activeEngine from backend/.code-intel/database.json)
Host/DB  : localhost:5432 / sa4e_db   (user key = "username" → sa4e_user)
Driver   : pg from <repo-root>/node_modules/pg
Script   : %TEMP%\opencode\sa4e476-ledger.cjs   (OUTSIDE the repo)
Guardrail: SELECT only — no INSERT/UPDATE/DELETE, no db:backup, no docker command, no volume touch

BEFORE probes
  knowledge_entries_total              = 34584
  rows containing OUTSIDE_MARKER_QA476_1797381200888 = 0

AFTER probes
  knowledge_entries_total              = 34584        (delta 0)
  rows containing OUTSIDE_MARKER_QA476_1797381200888 = 0
  rows with source ILIKE '%sa4e476%'                  = 0
  legitimate P1/P2 rows:
    id=658721  source=C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md
               type=CONTEXT  scope=PROJECT
    id=658720  source=c:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\RUN-LOG.md
               type=CONTEXT  scope=PROJECT
```

> **Post-report ledger note (2026-12-16 07:52 – 07:59 +07:00).** After the probes, QA ingested **this report** into the KB
> (`mem_ingest_file` with `base_dir` = repo root — the very path being verified) and later a QA lesson row
> (`mem_ingest`, `type=LESSON_LEARNED`, `source=SA4E-476-QA`). Both are **in-repo, legitimate** rows:
>
> | Moment | `knowledge_entries_total` | Row(s) added by QA |
> |--------|----------------------------|---------------------|
> | after the 6 probes (report not yet ingested) | **34584** | none (delta 0 — the probes left **no** row) |
> | after QA ingested this report (07:52 +07) | **34585** | `source=…\documents\SA4E-476\TEST-REPORT.md`, `type=PROCEDURE` — the numeric id is **replaced on every re-ingest** (UPSERT), so pin the `source`, not the id |
> | after the FINDING-01 correction re-ingest (07:56 +07) | — | same `source` — the previous row was replaced by the UPSERT (last observed id `658725`) |
> | after the QA lesson ingest (07:57 +07) | **34588 → 34589 → 34592** | `id=658726` — `source=SA4E-476-QA`, `type=LESSON_LEARNED`, `tier=EPISODIC` |
>
> The total keeps moving after 07:57 because **other sessions keep ingesting into the same KB** — that growth is **not**
> attributable to the probes. The invariant QA proves is: **0 rows** contain the outside fixture content and **0 rows** have a
> `source` outside the repository (see §2.6).

---

## Appendix D: Limitations / what was **NOT** verified

| # | Item | Status | Why / impact |
|---|------|--------|--------------|
| L1 | **AC-3 multi-root live** | **NOT verified live** | The live window has exactly **1** open workspace folder; opening a second one would disturb the other agent sessions running in this working tree. Covered by unit test (2 injected folders). |
| L2 | **AC-4 extra roots live** | **NOT verified live** | The live window has no configured `sdlcAgents.workspace.workspaceRoots` / `MCP_WORKSPACE_ROOTS` values, so the extra-root branch was not exercised through the running host. Covered by unit tests (setting-first, env fallback). |
| L3 | **WIP failures of other sessions** | **N/A this round** | The full suite was **fully green** in this run (0 failure). Earlier rounds reported 3 failures inside `extension/src/pi-workflow/**` (other sessions' WIP); those were not reproduced here. No SA4E-476 file was involved. |
| L4 | **Backend-side counterpart (SA4E-475)** | **not re-verified** | Out of scope for this ticket (backend unchanged); the extension's own rejection happens **before** the backend call, so backend behaviour cannot mask an extension-layer regression in P1. |
| L5 | **Windows / other OS** | **not tested** | The fix is platform-aware (win32 case-folding + realpath parity are covered by unit tests, including a junction case); only Windows was exercised live. |
| L6 | **Race: window reload during the probes** | **not reproducible / no issue** | The host was verified alive (`pid 56464`) before and after the probes; all 6 probes ran within one session against the same instance. |
| L7 | **KB write permissions of the outside fixture** | **n/a** | The outside fixture is **not** in the repo and no `mem_ingest` of it was attempted — only *rejected* calls. Its marker appears 0 times in the KB. |
| L8 | **DB row-level write audit for P1/P2** | **partially inferred** | The rows are UPSERT-ed (`UNIQUE(source, project_id)`), so `created_at`/`updated_at` of the pre-existing rows are not bumped; the end-to-end proof is the **backend's own response payload** (which is emitted only after `readFileContent` succeeded) + the presence of the row under the exact in-repo `source`. |
| L9 | **`mem_search` `type` filter** | **known false-negative risk** | `mem_search({ type: "LESSON_LEARNED" })` did **not** return the SA4E-476 lesson (row `id=658695`, `tier=EPISODIC`), although an unfiltered search and a direct ledger `SELECT` both do. Any future QA check that relies on that filter must be confirmed against the ledger before reporting a KB gap (this caused FINDING-01). The QA lesson row `id=658726` (`source=SA4E-476-QA`) records this rule for the other agents. |
| L10 | **Marker string inside QA's own report** | **expected, not a leak** | After this report is ingested, a marker query returns **1 row** (`id=658725`, `source=…\documents\SA4E-476\TEST-REPORT.md`) because the report quotes the marker. The decisive checks — the fixture-only phrase and `source` outside the repo — both return **0 rows** (§2.6). |

---

## Appendix E: Reproduction

```bash
# 0) Runtime-resolved extension host (never hardcode the port)
cat .code-intel/settings.json          # mcpUrl / pid / startedAt / workspace

# 1) Live probes P1..P6 (JSON-RPC tools/call mem_ingest_file against that mcpUrl)
node %TEMP%\opencode\sa4e476-probes.cjs
#    fixture (OUTSIDE the repo): %TEMP%\opencode\sa4e476-qa\probe.md and ...\sa4e476-outside\probe.md
#    marker: OUTSIDE_MARKER_QA476_1797381200888

# 2) KB boundary proof
#    mem_search({ query: "OUTSIDE_MARKER_QA476_1797381200888", scope: "all" })   → 0 hits
node %TEMP%\opencode\sa4e476-ledger.cjs OUTSIDE_MARKER_QA476_1797381200888  # SELECT only

# 3) Build / lint / test  (extension/)
npm run compile
npm run lint
npx vitest run src/services/__tests__/allowlist-mirror.workspace-folders.test.ts \
                 src/__tests__/backend-local-tools.base-dir.test.ts \
                 src/__tests__/base-dir-resolution.worktree.test.ts \
                 src/__tests__/backend-local-tools.worktree.test.ts \
                 src/__tests__/worktree-trust/worktree-units.test.ts
npm run test
```

**Guardrails honoured during this execution:** read-only git only (`show` / `log` / `status` / `diff`); no `stash`,
`reset`, `restore`, `clean`, `worktree add/remove`, `rebase`, `merge`, `add -A` or `commit -a`; no junction/symlink
created inside the repository; no `npm ci` / `npm install`; no `db:backup`; no docker command; no version bump, push,
tag, merge or publish; no modification of `extension/src/pi-workflow/**`, `documents/SA4E-445/**`,
`documents/SA4E-190/**`, `documents/SA4E-454/**`, `documents/SA4E-475/**`, nor of
`documents/KB-RAG-PIPELINE/{STATUS.json,IMPLEMENTATION_PLAN.md,RUN-LOG.md}`.
