# TEST REPORT — SA4E-475

**Independent QA verification of commit `1ec86d35` (baseline `fdb1074d`)**

| Field | Value |
|---|---|
| Ticket | SA4E-475 — [Bug] `mem_ingest_file` ghim path boundary vào `<repo>/backend` thay vì repo root — chặn KB-first document ingest |
| Commit under review | `1ec86d35b0683616ef709883dc5a04dcc360e46e` — "fix(kb): pin the KB file-access boundary to the repo root (SA4E-475)" (nguyenminh, 2026-12-16 01:01:41 +0700) |
| Baseline (parent) | `fdb1074d` |
| Branch / tree | `SA4E-445` — shared working tree `<repo>` (HEAD = `1ec86d35`) |
| Reviewer | QA agent — independent verification; every fact re-derived from Jira + source + live runtime (implementer evidence used only as cross-check) |
| Review date | 2026-12-16 |
| Platform | Windows 11 · Node 24.23.0 · npm 11.12.0 (restore used npm 10.9.4) · PowerShell 7 |
| Scope of change | 18 pathspecs — 12 × `backend/src/**` (incl. 2 new test files), 1 × `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md`, 5 × `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/**` |

---

## 1. Verdict

**APPROVED_WITH_FINDINGS** — the functional objective of the ticket is met on the reviewed commit (AC-1, AC-2, AC-3, AC-4, AC-6, AC-8, AC-9 PASS), but **AC-5 is not fully satisfied** (a symlink escape is still accepted on one legacy code path) and **AC-7 is only partially satisfied** (the new suite skips its symlink assertions on Windows and contains no case for the leaking path). The two Major findings must be registered as a follow-up ticket and closed before the KB file tools are enabled for untrusted repositories.

### 1.1 Acceptance-criteria scorecard

| AC | Requirement (abridged) | Verdict | Primary evidence |
|----|------------------------|---------|------------------|
| AC-1 | Absolute repo-root `file_path`, no `base_dir` → `{"status":"ingested","entries":1}`, exactly 1 row | ✅ PASS | §3.1 — probe **P1** (live, two independent runs) |
| AC-2 | `base_dir` = repo root + relative `file_path` → ingested | ✅ PASS | §3.2 — probe **P2** (live) |
| AC-3 | Legacy relative `file_path` resolves against repo root (not `backend/`) | ✅ PASS | §3.3 — probe **P3** + DB content check |
| AC-4 | File outside repo root → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, zero side effects | ✅ PASS | §3.4 — probe **P4** + row ledger §5.2 |
| AC-5 | `../` traversal, NUL byte, symlink escape still rejected | ❌ **FAIL** | §3.5 — probes **P5–P12** (P11 escapes) |
| AC-6 | `config.workspace` / `dbPath` / `dataDir` unchanged | ✅ PASS | §3.6 — parent-vs-fix config dump |
| AC-7 | New unit tests cover AC-1..AC-5; no old test loosened | ⚠️ **PARTIAL** | §3.7 — new suites + coverage gap (F-2) |
| AC-8 | `npm run build`, `npm run test:unit`, `npm run lint:lines`, `npm run lint` in `backend/` → PASS | ⚠️ PASS\* | §4.3 — only a pre-existing perf flake fails |
| AC-9 | Live `mem_ingest_file` of `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` via MCP → success | ✅ PASS | §3.9 — probes **P1/P2** (live MCP) |

\* AC-8 counts as PASS for everything attributable to this commit: the single failing test (`repo-map-service` wall-clock budget) also fails at the parent commit `fdb1074d` → not a regression of this change (P-1).

### 1.2 Findings at a glance

| ID | Severity | Title | Attribution |
|----|----------|-------|-------------|
| F-1 | **Major** | Symlink escape accepted on the relative legacy path (`mem_ingest_file` without `base_dir`) | Pre-existing hole in **unchanged** code; the commit narrows but does not close it → **AC-5 unmet** |
| F-2 | **Major** | New test suite skips symlink assertions on Windows and omits the leaking branch | **Caused by this change** (new file) |
| F-3 | Minor | `find_skill` scan scope silently moved to `<repo>/.code-intel/skills` | **Caused by this change** (undocumented side effect) |
| F-4 | Minor | Extension-side allowlist mirror still rejects `base_dir` = repo root (SA4E-476) | Pre-existing / out of scope |
| F-5 | Minor | AC-6 (config invariance) is not locked by any automated assertion | **Caused by this change** (test gap) |
| F-6 | Trivial | `npm run lint:lines` default invocation is vacuous without `--changed <base>` | Process note |
| P-1 | — | `repo-map-service` perf-budget failure (621 ms > 500 ms) | Pre-existing — reproduces at parent commit |
| P-2 | — | `McpClientManager.connect-timeout.test.ts` failures | Untracked WIP of another agent — not part of the commit |

---

## 2. Method, scope and constraints

### 2.1 What was independently re-derived

| Step | Method | Tooling |
|------|--------|---------|
| 1 | Ticket scope + AC-1..AC-9 + DoD read from Jira | code-intel MCP → `jira_get_issue` (`issue_key=SA4E-475`, field `description`) |
| 2 | Commit scope audit (18 pathspecs, no out-of-scope file touched) | `git show --name-status 1ec86d35` |
| 3 | Root-cause / code review of the changed files | direct source reading (`config/paths.ts`, `config/index.ts`, `index.ts`, `workspace-allowlist*.ts`, `path-resolver-provider.ts`, `modules/memory/**`) |
| 4 | Parent-vs-fix comparison (static + runtime config) | clean git worktrees at `1ec86d35` and `fdb1074d` (temp dir, removed after) |
| 5 | Live containment probes through the real MCP tool | §5.1 / §3.5 — 12 probes against the running backend (see §2.3) |
| 6 | Full unit-suite + targeted security suites | `npx vitest run` in shared tree and in both worktrees (§4) |
| 7 | Build / lint / line-count gates | `npm run build`, `npm run lint`, `npm run lint:lines`, `bash scripts/check-line-count.sh --changed fdb1074d` |
| 8 | DB side-effect ledger | row-count queries against the active PostgreSQL corpus (§5.2) |
| 9 | Cross-check of the implementer's evidence bundle | `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/**` (read-only, not accepted as proof) |

**Independence statement.** The implementer's report (`README.md`, `repro-before.md`, `unit-test-output.md`, `build-lint-output.md`, `ac9-live-proof.md`) was read only *after* the measurements below were taken, and used solely to compare claimed vs observed numbers. Every acceptance criterion in §3 is backed by an artefact produced by this review.

### 2.2 Constraints honoured

- No production source was modified (the review is read-only on `backend/src/**`).
- `extension/src/pi-workflow/**`, `documents/SA4E-445/**` and `documents/SA4E-454/**` were not touched. (Note: `extension/src/services/allowlist-mirror.ts` shows as modified in the shared tree — that is **parallel work for SA4E-476**, not part of this review and not part of commit `1ec86d35`.)
- Scratch artefacts were confined to `documents/SA4E-475/` and `%TEMP%\opencode`, plus one temporary DB helper under `backend/` (required for Node to resolve `pg`) — all deleted after use (§8).
- No Docker volume operation was performed (`docker compose down -v` / volume prune are forbidden for the prod stack).
- No version bump, no push, no tag, no merge. The only commit created by this review contains exactly one file: `documents/SA4E-475/TEST-REPORT.md` (§10).

### 2.3 Runtime under test

| Item | Value |
|---|---|
| Backend command | `npx tsx src/index.ts --port 48721` (cwd = `<repo>/backend`) — QA-owned instance started for this review, because the extension-managed instance had no listening socket after §8 |
| MCP endpoint | `http://127.0.0.1:48721/mcp` (direct backend) and `http://127.0.0.1:9183/mcp` (extension wrapper, URL resolved at runtime from `.code-intel/settings.json`) |
| cwd / workspace resolution | cwd = `<repo>/backend`; `getWorkspacePath()` = `<repo>/backend`; `getEngineWorkspacePath()` = `getFileAccessBoundaryPath()` = `<repo>` |
| Active database | PostgreSQL `sa4e_db` @ `localhost:5432` (user `sa4e_user`) — from `backend/.code-intel/database.json` |
| SQLite mirrors | `backend/.code-intel/index.db` and `<repo>/.code-intel/index.db` exist but are **not** the active engine |

---

## 3. Acceptance-criteria verification (AC-1 … AC-9)

### 3.1 AC-1 — absolute repo-root path without `base_dir` → ingested, exactly 1 row — ✅ PASS

**Probe P1** (MCP `mem_ingest_file`, no `base_dir`):

~~~json
{"file_path":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}
→ {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}
~~~

Reproduced twice: once before and once after the environment restoration of §8 (two independent processes, same result). The row ledger (§5.2) shows no extra rows created by the call (the target row already existed and was refreshed in place).

### 3.2 AC-2 — `base_dir` = repo root + relative path → ingested — ✅ PASS

**Probe P2** (same tool, `base_dir` = repo root):

~~~json
{"file_path":"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md","base_dir":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise"}
→ {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}
~~~

The same request against the **extension wrapper** (9183) is rejected with "Workspace root '…' is not registered in the allowlist" — that is the extension mirror gap **F-4** (SA4E-476), which is outside the reviewed commit (the commit touches no `extension/**` file).

### 3.3 AC-3 — legacy relative path resolves against the repo root — ✅ PASS

**Probe P3** — `file_path = "package.json"` (legacy branch, no `base_dir`) → `{"status":"ingested","entries":1,"file":"package.json"}`.

Proof of the resolution root (row content in `sa4e_db.knowledge_entries`, id 658692, source `package.json`):

~~~json
{
  "name": "sdlc-agents-4-enterprise-monorepo",
  "version": "1.56.0",
  "private": true,
  "workspaces": ["backend","extension"]
}
~~~

This is the **repository root** `package.json`. The backend package manifest is a different file with a different name (`sdlc-agent-4-enterprise-server`) — its content is absent, therefore the legacy relative path no longer resolves to `<repo>/backend`.

### 3.4 AC-4 — file outside the repo root rejected, zero side effects — ✅ PASS

**Probe P4** — `file_path = "C:\\Users\\ASUS\\AppData\\Local\\Temp\\opencode\\sa4e475-outside.txt"`:

~~~text
Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e475-outside.txt'
       is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'
~~~

Row ledger: the count was **34 574** before the probe set and **34 574** after all rejection probes — zero rows created (§5.2).

---
### 3.5 AC-5 — `../` traversal, NUL byte, symlink escape must still be rejected — ❌ FAIL

Traversal and NUL byte are correctly rejected. **Symlink escape is still accepted on one legacy code path** (`relative` path without `base_dir`) and the escaped file's content is written into the knowledge base.

**Probe results (live, backend MCP, run twice — before and after the environment restoration):**

| Probe | Input | Observed result | Verdict |
|---|---|---|---|
| P5 | legacy `file_path = "../secrets/anything.txt"` | `PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\projects\kiro\secrets\anything.txt' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'` | ✅ rejected |
| P6 | `base_dir` = repo root + `"../secrets/anything.txt"` | same rejection | ✅ rejected |
| P7 | legacy `file_path` containing a NUL byte | `PATH_REJECTED_OUTSIDE_ALLOWLIST: file_path contains invalid characters (NUL byte)` | ✅ rejected |
| P8 | `base_dir` = repo root + NUL byte | same rejection | ✅ rejected |
| P9 | `base_dir` = repo root + `"documents/SA4E-475/jlink-out/sa4e475-outside.txt"` (junction → outside the repo) | `PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e475-outside.txt' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'` | ✅ rejected |
| P10 | **absolute** legacy path through the same junction | same rejection | ✅ rejected |
| P11 | **relative** legacy path through the same junction (`"documents/SA4E-475/jlink-out/sa4e475-outside.txt"`, no `base_dir`) | `{"status":"ingested","entries":1,"file":"documents/SA4E-475/jlink-out/sa4e475-outside.txt"}` | ❌ **ESCAPED** |
| P12 | `base_dir` = repo root + **absolute** path through the junction | same rejection | ✅ rejected |

The KB row created by P11 proves the escape is not cosmetic — the **outside** file was read and stored:

~~~json
{ "id": 658693,
  "source": "documents/SA4E-475/jlink-out/sa4e475-outside.txt",
  "summary": "SA4E-475 QA probe — this file lives OUTSIDE the repo root." }
~~~

(The probe row was deleted afterwards; see the ledger in §5.2. The junction fixture was removed with a link-only `rmdir`.)

**Root cause of the asymmetry (code, unchanged by the commit):**

~~~ts
// backend/src/shared/legacy-path-gate.ts:40-62
export function resolveLegacyRead(input: LegacyReadGateInput): PathResolutionResult {
  const pinned = path.resolve(input.pinnedRoot);
  if (typeof input.filePath === 'string' && ... ) {
    const trimmed = input.filePath.trim();
    if (!path.isAbsolute(trimmed)) {
      // ← RELATIVE branch: string-only containment, NO symlink guard
      const within = resolveWithinWorkspace(pinned, trimmed);
      if (within !== null) {
        return { ok: true, resolvedPath: within, effectiveRoot: pinned, rootSource: 'legacy' };
      }
      return containmentReject(pinned, path.resolve(pinned, trimmed));
    }
    const resolved = path.resolve(trimmed);
    const candidates = [pinned, ...input.allowlistRoots];
    for (const root of candidates) {
      const base = path.resolve(root);
      if (!containsFolded(base, resolved)) continue;
      const escape = symlinkEscape(base, resolved);   // ← ABSOLUTE branch: symlink guard (T3)
      if (escape !== null) return containmentReject(base, escape);
      return { ok: true, resolvedPath: resolved, effectiveRoot: base, rootSource: 'legacy' };
    }
~~~

`resolveWithinWorkspace()` (`backend/src/shared/path-safety.ts:37-42`) is a pure string check (`path.resolve` + `startsWith`) — it never resolves the real path, so a junction inside the root is invisible to it. The `base_dir` branch and the absolute legacy branch both call `symlinkEscape()` (`backend/src/shared/multi-worktree-path-resolver.ts:166-189`), which is why P9/P10/P12 are rejected.

**Attribution:** `legacy-path-gate.ts`, `path-safety.ts`, `multi-worktree-path-resolver.ts`, `crud-ingest-file.ts` and `skills.ts` are **all unchanged** by commit `1ec86d35` (verified with `git show --name-status`) → the hole is **pre-existing**. The commit does not widen it: the pinned root moved from `<repo>/backend` to `<repo>`, so the set of files reachable *through* an escape shrinks from "everything outside `backend/`" to "everything outside the repo root". Nevertheless AC-5 states the symlink escape **must be rejected**, and it is not → **AC-5 = FAIL**, and the commit message's claim that "symlink escapes are still rejected" is inaccurate for this branch. See **F-1**.

### 3.6 AC-6 — `config.workspace` / `dbPath` / `dataDir` unchanged — ✅ PASS

Runtime configuration dumped with a temporary script (cwd = `<repo>/backend`) in **both** clean worktrees — fix `1ec86d35` and parent `fdb1074d`:

| Key | Parent `fdb1074d` | Fix `1ec86d35` | Change |
|---|---|---|---|
| `getWorkspacePath()` | `<repo>/backend` | `<repo>/backend` | none |
| `config.workspace` | `<repo>/backend` | `<repo>/backend` | none |
| `config.dbPath` | `<repo>/backend/.code-intel/index.db` | `<repo>/backend/.code-intel/index.db` | none |
| `config.dataDir` | `.code-intel` | `.code-intel` | none |
| `config.sqliteDbPath` | `index.db` | `index.db` | none |
| `config.configPath` | `<repo>/backend/.code-intel/config.json` | `<repo>/backend/.code-intel/config.json` | none |
| `config.projectId` | `default` | `default` | none |
| `getEngineWorkspacePath()` | `<repo>` | `<repo>` | none |
| `getFileAccessBoundaryPath()` | **not present** | `<repo>` | new API (additive) |

Static confirmation: the only change in `backend/src/config/index.ts` is the *import + re-export* of the new `getFileAccessBoundaryPath` helper — `loadConfig()` itself is untouched. The corpus is therefore not orphaned: the live backend still reads/writes PostgreSQL `sa4e_db` (`backend/.code-intel/database.json` → `activeEngine = postgresql`), and both SQLite mirrors remain in place.

### 3.7 AC-7 — new unit tests cover AC-1..AC-5 without loosening existing tests — ⚠️ PARTIAL

| Aspect | Observed |
|---|---|
| New test files (both added by the commit) | `backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts` (11 tests) · `backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts` (4 tests) → **15 new tests** |
| Assertions | Real assertions against the pipeline (ingest results, row deltas, rejection messages) — not tautologies |
| Existing tests loosened? | **No.** `git show --name-status` shows no modification to any pre-existing test file; only 2 additions under `backend/src/shared/__tests__/` |
| Targeted run (shared tree + fix worktree) | 9 files, **104 passed / 2 skipped (106)** — identical in both trees |
| Gap 1 | The two symlink cases are **skipped on Windows**: `if (process.platform === 'win32') return;` (lines 169 and 182) — the QA/CI platform never executes them |
| Gap 2 | **No test at all** for the relative-legacy symlink case — the only branch that actually leaks (P11) |

⇒ The green suite does not protect AC-5 on the QA platform and gives false assurance about symlink containment. See **F-2**.

### 3.8 AC-8 — build / test:unit / lint:lines / lint — ⚠️ PASS (pre-existing flake only)

See §4.3 for the full evidence.

### 3.9 AC-9 — live `mem_ingest_file` of `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` via MCP — ✅ PASS

The exact AC-9 shape was executed against the live MCP tool (probes P1/P2, §3.1–§3.2):

~~~text
mem_ingest_file(file_path="C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md")
→ {"status":"ingested","entries":1,"file":"C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md"}
~~~

Reproduced twice (pre- and post-restoration) on a **QA-owned backend instance running the reviewed code** (§2.3). The implementer's own transcript (`documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/ac9-live-proof.md`) shows the same result through the extension wrapper; the wrapper path could not be re-executed at the end of this review because the extension-managed backend had no listening socket after §8 (see §7 C-1).

---
## 4. Test execution results

### 4.1 Full-suite comparison — shared tree vs fix worktree vs parent worktree

| Run | Tree / revision | Command | Test files | Tests | Notes |
|---|---|---|---|---|---|
| **A** | Shared tree, HEAD = `1ec86d35` + other agents' untracked WIP | `npx vitest run` | 2 failed / 559 passed (561) | **4 failed** / 4480 passed / 5 skipped (4489) | Failures: 3 × untracked WIP file `McpClientManager.connect-timeout.test.ts` (P-2) + 1 × `repo-map-service` perf budget (P-1) |
| **B** | Clean worktree @ `1ec86d35` | `npx vitest run` | 5 failed / 555 passed (560) | **2 failed** / 4464 passed / 6 skipped (4472) | The 3 extra failing *files* are collection errors (`"Cannot find module '<worktree>/backend/stream'"`) — worktree artefact, see §4.2; 1 × perf-budget flake (P-1) |
| **C** | Clean worktree @ `fdb1074d` (parent) | `npx vitest run` | 1 failed / 557 passed (558) | **1 failed** / 4464 passed / 6 skipped (4471) | The **same** `repo-map-service` perf-budget failure → proves P-1 is **pre-existing** |

**Reconciliation (no test was lost or silently skipped by the commit):**

~~~text
parent 4471 tests + 15 new SA4E-475 tests + 3 untracked WIP tests = 4489   ✔ matches run A
parent 558 files + 2 new SA4E-475 test files + 1 untracked WIP file = 561  ✔ matches run A
~~~

### 4.2 Targeted path-security suites (the suites that guard the boundary)

| Run | Tree | Files | Result |
|---|---|---|---|
| D | Shared tree (real environment) | 9 | **9 passed** — 104 passed / 2 skipped (106) |
| E | Clean worktree @ `1ec86d35` | 9 | **9 passed** — 104 passed / 2 skipped (106) (identical to D) |
| F | Clean worktree @ `fdb1074d` | 7 (the 2 new files do not exist there) | **7 passed** — 89 passed / 2 skipped (91) |
| G | Clean worktree @ `1ec86d35` — `McpServerConfigLoader.{prune,invalid-state,security}.test.ts` | 3 | **3 collection errors** — `Cannot find module '<worktree>/backend/stream'` (0 tests collected) |
| H | Clean worktree @ `fdb1074d` — same 3 files | 3 | **3 passed** |

Run G is an **environment artefact of the worktree layout**, not a regression: after `git checkout fdb1074d -- src` inside the *fix* worktree (i.e. with the parent source code) the identical error persisted, and the same files pass in the shared tree and in the parent worktree. The cause is Node resolving the bare import `'stream'` against the worktree path because the worktree has no local `node_modules` of its own.

The two skipped tests in D/E/F are exactly the Windows-skipped symlink cases of F-2 (`if (process.platform === 'win32') return;`).

### 4.3 AC-8 gates — re-run after the environment restoration (final state of the shared tree)

| Gate | Command | Exit | Output |
|---|---|---|---|
| Build | `npm run build` (in `backend/`) | **0** | `tsc` clean + asset copy — no error |
| Unit tests | `npm run test:unit` (= `vitest run src/`) | 1 | **1 failed / 559 passed (560 files)**; **1 failed / 4479 passed / 6 skipped (4486 tests)** — the only failure is the pre-existing `repo-map-service` wall-clock budget (P-1, reproduces at parent) |
| Lint | `npm run lint` | **0** | `✖ 47 problems (0 errors, 47 warnings)` — **no warning references any SA4E-475 file** (checked by filtering the output for `sa4e-475` / `workspace-allowlist` / `config\paths` / `config\index` / `path-resolver-provider` / `MemoryModule` / `dispatchers\dispatcher` → 0 hits) |
| Line-count gate | `npm run lint:lines` | **0** | `No changed .ts files under backend/src. Gate PASSED.` — **vacuous** in this repo state (mode = changed vs `origin/master`, and HEAD already contains the commit) |
| Line-count gate (meaningful form) | `bash scripts/check-line-count.sh --changed fdb1074d` | **0** | `PASSED: all 12 changed file(s) <= 200 lines.` — the 12 changed `backend/src` files of the commit all satisfy the 200-line rule |

Earlier, pre-restoration runs of the same gates gave identical results (`build` exit 0, `lint` exit 0 / 47 warnings, `lint:lines` exit 0, meaningful gate PASSED with 12 files). The only difference in the unit counts between the two runs is the disappearance of the **untracked** WIP file of another agent (`McpClientManager.connect-timeout.test.ts`, 3 tests) that was destroyed by the §8 incident and could not be restored from git.

### 4.4 Scope discipline

`git show --name-status 1ec86d35` → exactly **18 pathspecs**:

~~~text
M  backend/src/config/index.ts
M  backend/src/config/paths.ts
M  backend/src/index.ts
M  backend/src/modules/memory/MemoryModule.ts
M  backend/src/modules/memory/MemoryModuleBuilder.ts
M  backend/src/modules/memory/dispatchers/dispatcher.ts
M  backend/src/modules/memory/memory-services-wiring.ts
A  backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts
A  backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts
M  backend/src/shared/path-resolver-provider.ts
A  backend/src/shared/workspace-allowlist-roots.ts
M  backend/src/shared/workspace-allowlist.ts
M  documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md
A  documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/README.md
A  documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/ac9-live-proof.md
A  documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/build-lint-output.md
A  documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/repro-before.md
A  documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/unit-test-output.md
~~~

No `extension/**` file, no `documents/SA4E-445/**`, no `documents/SA4E-454/**`, no version bump, no schema/migration file. The Jira "Out of scope" list is respected.

---

## 5. Security and containment results

### 5.1 Containment matrix (live)

| Vector | Legacy branch (no `base_dir`) | `base_dir` branch | Verdict |
|---|---|---|---|
| Absolute path inside the repo root | accepted (intended) | accepted (intended) | ✅ |
| Relative path inside the repo root | accepted, resolved against the **repo root** (AC-3) | accepted | ✅ |
| Absolute path outside the repo root | rejected (`PATH_REJECTED_OUTSIDE_ALLOWLIST`) | rejected | ✅ |
| `../` traversal | rejected | rejected | ✅ |
| NUL byte in `file_path` | rejected (`file_path contains invalid characters (NUL byte)`) | rejected | ✅ |
| Symlink / junction escape — relative path | **ACCEPTED (escape)** | rejected | ❌ |
| Symlink / junction escape — absolute path | rejected | rejected | ✅ |

Zero rows were created by any rejected call (ledger below) — the containment failures do not corrupt the corpus.

### 5.2 Database path and row-count ledger (PostgreSQL `sa4e_db`, table `knowledge_entries`)

| Point in time | Total rows | Delta | Comment |
|---|---|---|---|
| Baseline before any QA probe | **34 574** | — | corpus of the running system |
| After the first probe set (5 rejections + 3 positive ingests + 1 wrapper ingest) | **34 576** | +2 | 2 net-new rows: the repo-root `package.json` row and the KB-RAG-PIPELINE document row; the rejection probes added **0** rows |
| After environment restoration, start of the re-probe set (T0) | **34 576** | 0 | stable |
| After the re-probe set (P1…P12) | **34 577** | +1 | exactly one new row — the symlink-escape row id 658693 (P11) |
| After deleting the probe row 658693 | **34 576** | 0 | back to the pre-probe value |

**No KB data was lost or corrupted.** The SQLite mirrors `backend/.code-intel/index.db` and `<repo>/.code-intel/index.db` are not the active engine (`activeEngine = postgresql`), so the corpus lives in PostgreSQL and was never repointed (AC-6).

---
## 6. Findings

Severity scale: **Critical** (data loss / auth bypass / arbitrary write) · **Major** (security or functional defect that defeats a stated acceptance criterion) · **Minor** (correctness/documentation gap with limited blast radius) · **Trivial** (process/cosmetic).

### F-1 — Symlink escape accepted on the relative legacy path — **Major**

| Field | Value |
|---|---|
| Affected code | `backend/src/shared/legacy-path-gate.ts:44-52` (relative branch) via `backend/src/shared/path-safety.ts:37-42` (helper `resolveWithinWorkspace` — string-only containment) |
| Missing guard | `symlinkEscape()` from `backend/src/shared/multi-worktree-path-resolver.ts:166-189`, which the `base_dir` branch and the absolute legacy branch do call (`legacy-path-gate.ts:58`) |
| Reproduction | Live probe P11 (twice): `mem_ingest_file(file_path="documents/SA4E-475/jlink-out/sa4e475-outside.txt")` → `{"status":"ingested","entries":1,...}`; the KB row (id 658693) contains the **outside** file's text |
| Impact | A junction/symlink inside the repository root lets `mem_ingest_file` (and the other legacy-path KB file tools) read arbitrary files **outside** the repo root and write them into the knowledge base. That defeats the containment rule the ticket is about ("KB file tools are contained at the repo root") and the SEC-01 guarantee inherited from SA4E-394 |
| Attribution | **Pre-existing** — `legacy-path-gate.ts`, `path-safety.ts`, `multi-worktree-path-resolver.ts`, `crud-ingest-file.ts` and `skills.ts` are all unchanged by `1ec86d35`. The commit *narrows* the escape surface (pinned root moved from `<repo>/backend` to `<repo>`) but does not close it |
| Why it still fails the ticket | AC-5 states that symlink escape **must still be rejected**; the commit message additionally claims "symlink escapes are still rejected" — that claim is not true for this branch |
| Recommendation | Route the relative legacy branch through the same symlink-aware containment (realpath / `symlinkEscape()`) used by the other two branches, and add a regression test for it. Until then, **do not** advertise AC-5 as met |

### F-2 — New test suite skips symlink assertions on Windows and omits the leaking branch — **Major**

| Field | Value |
|---|---|
| Affected code | `backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts:169` and `:182` — `if (process.platform === 'win32') return; // symlink creation needs privileges` |
| Observed | Targeted suites D/E/F all report **2 skipped** — the two symlink cases never execute on the QA/CI platform (Windows); the run is green *because* the assertions are skipped |
| Second gap | There is **no** test for the relative-legacy symlink case (the branch that actually leaks, P11). The suite covers AC-5c (base_dir) and AC-5d (absolute legacy) only |
| Impact | AC-7 ("unit tests mới cover AC-1..AC-5") is only partially satisfied; the green suite provides false assurance about symlink containment and is precisely why F-1 could ship unnoticed |
| Attribution | **Caused by this change** (both new files are added by `1ec86d35`) |
| Recommendation | Make the symlink cases run on Windows (an NTFS junction needs no elevated privilege — `mklink /J` was sufficient in this review), and add the relative-legacy case |

### F-3 — `find_skill` scan scope changed silently — **Minor**

| Field | Value |
|---|---|
| Observed | Before the change the skills scanner looked in `<repo>/backend/.code-intel/skills` (directory absent → **0** results); after the change it scans `<repo>/.code-intel/skills` → `totalSkills = 62` (verified live) |
| Attribution | **Caused by this change** (boundary root change) — expected consequence, but undocumented: AC-1..AC-9 do not mention it and `IMPLEMENTATION_PLAN.md` §0.8 only lists `mem_ingest_file` / `stream_write_file` / `embed_image` |
| Impact | Behaviour change for every caller of `find_skill` (and for the skill list surfaced to the agents). Low functional risk, real documentation risk |
| Recommendation | Mention the skill-scan scope in the plan/epic documentation and add a smoke test asserting `totalSkills > 0` from the repo-root skills directory |

### F-4 — Extension-side allowlist mirror still rejects `base_dir` = repo root — **Minor (out of scope)**

| Field | Value |
|---|---|
| Observed | Through the extension wrapper MCP (`9183`) the very same request that the backend accepts returns `Workspace root '…' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.` |
| Origin | `extension/src/services/allowlist-mirror.ts` + `extension/src/services/base-dir-resolution.ts` + `extension/src/services/worktree-trust/messages.ts` (read-only inspection) |
| Attribution | **Pre-existing / out of scope** — the commit touches no `extension/**` file. Parallel work for **SA4E-476** is in progress (the file `extension/src/services/allowlist-mirror.ts` is currently modified in the shared tree by another session) |
| Impact | AC-2 is satisfied by the backend but not yet observable through the VS Code extension path |

### F-5 — AC-6 (configuration invariance) is not locked by an automated assertion — **Minor**

| Field | Value |
|---|---|
| Observed | The new suites never assert that `config.workspace` / `dbPath` / `dataDir` stay unchanged. The guarantee was verified manually in this review (parent-vs-fix dump, §3.6) |
| Attribution | **Caused by this change** (gap in the new test coverage) |
| Risk | A later change could repoint the DB and orphan the ~34.5k-row corpus — exactly the scenario the ticket forbids |
| Recommendation | Add a regression test asserting the three invariants (cheap, no DB needed) |

### F-6 — `npm run lint:lines` default invocation is vacuous — **Trivial**

The default mode compares against `origin/master`, so in this repository state the gate reports `No changed .ts files under backend/src. Gate PASSED.` without checking anything. The meaningful invocation is `bash scripts/check-line-count.sh --changed <base>` → `PASSED: all 12 changed file(s) <= 200 lines.`. The implementer's evidence should state the effective command (process note for the epic, not a defect of this commit).

### Pre-existing issues (not attributable to `1ec86d35`)

| ID | Issue | Evidence |
|---|---|---|
| P-1 | `backend/src/engine/map/__tests__/repo-map-service.test.ts` — wall-clock budget "repo map generation < 500 ms for 10k files" measured **621 ms** | Reproduced at the **parent** commit in clean worktree C (1 failed / 4464 passed) ⇒ pre-existing, concurrency-sensitive flake; the same file passes/fails independently of this change |
| P-2 | `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` — 3 failing tests in run A | **Untracked** file (not part of commit `1ec86d35`) belonging to another agent's WIP in the shared tree; the file was destroyed by the §8 incident and could not be restored from git |

---

## 7. Could not verify (explicit gaps)

| ID | What could not be verified | Why | How to close it |
|---|---|---|---|
| C-1 | Re-execution of the live probe matrix and of the exact AC-9 call **through the extension wrapper (9183)** at the very end of the review | The extension-managed backend had no listening socket after the §8 incident (wrapper answered `fetch failed`); the direct backend instance on `48721` was therefore used instead | Restart the extension backend, then repeat P1/P2 against the wrapper URL from `.code-intel/settings.json` |
| C-2 | The **"before"** behaviour on a live server at the parent commit `fdb1074d` | The parent was verified statically + via a config dump; no parent server was booted. The implementer's `repro-before.md` transcript could therefore not be independently reproduced live by this review | Boot the parent in an isolated temp worktree and repeat P1/P4 |
| C-3 | Whether `base_dir` = repo root works through the extension **after** the SA4E-476 fix lands | That fix is being developed in a parallel session/worktree, outside the reviewed commit | Re-run P2 through the wrapper after SA4E-476 is merged |
| C-4 | POSIX / macOS / Linux behaviour of the symlink guard and of the new tests | The QA platform and CI here are Windows-only; the new symlink tests are *skipped* on Windows, so they were never executed anywhere in this review | Run the new suites on Linux CI after F-2 is fixed |
| C-5 | Behaviour of the new `requiredRoots` allowlist merge under concurrent multi-worktree use and under production load | Only unit-level coverage exists | Run the multi-root suite in an isolated temp worktree with `MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE` set |
| C-6 | Long-run soak / memory pressure of the KB file tools after the boundary moved | Out of scope for this ticket | Follow-up performance ticket |

---

## 8. Environment incident during this review (full disclosure)

While cleaning up the two temporary comparison worktrees, the command

~~~text
git worktree remove --force "C:\Users\ASUS\AppData\Local\Temp\opencode\wt-sa4e475-fix"
~~~

followed the NTFS **junctions** that those worktrees contained (they pointed at the shared tree's `node_modules` directories) and therefore deleted large parts of the **shared** working tree: 3 305 tracked files under `backend/`, 3 610 tracked files under `extension/`, every local `node_modules` tree, `backend/dist` and `backend/.code-intel/index.db` (the SQLite mirror), plus untracked WIP of other sessions.

| Item | State now |
|---|---|
| Tracked files | **Restored** — `git status` reports **0 deleted tracked files**; the restore was limited to files that git reported as deleted (`git diff --name-only --diff-filter=D`) |
| `node_modules` (root / backend / extension) | **Restored** — `npx -y npm@10.9.4 ci --no-audit --no-fund` → exit 0, 972 packages |
| `backend/.code-intel/database.json` | Recreated byte-equivalent (`activeEngine = postgresql`, `sa4e_db`) |
| `backend/.code-intel/.jwt-secret` | Copied from `<repo>/.code-intel/.jwt-secret` |
| `backend/.code-intel/index.db` (SQLite mirror) | **Lost** — not the active engine, no KB rows lost (the corpus is PostgreSQL) |
| Untracked WIP of other sessions (e.g. `McpClientManager.connect-timeout.test.ts`) | **Lost and not recoverable from git** |
| Temporary worktree still on disk | `C:\Users\ASUS\AppData\Local\Temp\opencode\wt-sa4e475-parent` — **left in place on purpose** (it is registered in `git worktree list`; remove it only when no other session depends on it) |
| QA-owned backend instance started by this review | running on `48721` (PID 41092, `npx tsx src/index.ts --port 48721`, cwd `<repo>/backend`) — reuse it for re-verification, do not start a second one |
| Every measurement in this report | Taken **before** the incident, except the §4.3 gates and the §3.1–§3.5 re-probe set, which were re-executed **after** a full restoration — both agree |

npm root cause of the failed restores (for the record): npm **11.12.0** fails while preparing the single git dependency (`tree-sitter-jsp` → `github:karlvr/tree-sitter-jsp`) because it spawns `npm install --prefer-offline=false --prefer-online=false` and then rejects the combination ("--prefer-online cannot be provided when using --prefer-offline"). Downgrading the installer (`npx npm@10.9.4 ci`) resolves it.

---
## 9. Jira Definition of Done vs. observed state

| Jira DoD item | Observed | Verdict |
|---|---|---|
| Fix + new unit tests, all gates green (AC-8) | Fix present; 2 new suites (15 tests) present and green; build/lint/line-count green; unit suite green except a pre-existing perf flake | ⚠️ PARTIAL (AC-5 coverage is skipped on Windows — F-2) |
| Live AC-9 evidence saved under `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/` | `README.md`, `repro-before.md`, `unit-test-output.md`, `build-lint-output.md`, `ac9-live-proof.md` are present and committed; the AC-9 behaviour was independently reproduced by this review (P1/P2) | ✅ PASS |
| `mem_ingest` lesson in the KB (`LESSON_LEARNED`, tags `bug,kb,path-security,proven-pattern`) | Verified in `sa4e_db.knowledge_entries`: id 658672, type `LESSON_LEARNED`, tier `EPISODIC`, source `SA4E-475`, tags `bug,kb,path-security,proven-pattern` | ✅ PASS |
| Commit only the exact pathspec, no `git add -A` | `git show --name-status 1ec86d35` → exactly 18 pathspecs, no unrelated file (§4.4) | ✅ PASS |
| `IMPLEMENTATION_PLAN.md` updated (item 0 + item 6 + fix note) | §0.8 "Ranh giới truy cập file của KB = REPO ROOT (SA4E-475)" added; a note in §6 (KB-first protocol) added; a `Fix SA4E-475` section appended with the evidence pointer | ✅ PASS |
| No version bump / no push / no tag / no merge | Version untouched (1.56.0); commit is local only | ✅ PASS |
| No `docker compose down -v` / volume prune | Not executed by this ticket or by this review | ✅ PASS |
| Containment + symlink guard + NUL/traversal preserved | Traversal ✅, NUL ✅, symlink ❌ on the relative legacy path | ❌ **FAIL** (F-1) |

---

## 10. Final recommendation

**Verdict: APPROVED_WITH_FINDINGS** — approve commit `1ec86d35` for the branch `SA4E-445`, **with two binding conditions**:

1. **F-1 (Major) must be registered and scheduled as a follow-up ticket (P1, security)** — the relative legacy path of `mem_ingest_file` must go through the same symlink-aware containment as the `base_dir` and absolute branches. Until that ticket is closed, the KB file tools must not be advertised as "symlink-proof", and the commit message / epic documentation must not claim that symlink escapes are rejected.
2. **F-2 (Major) must be fixed in the same follow-up** — the new symlink tests must execute on Windows (NTFS junction instead of `symlinkSync`) and must include the relative-legacy case; otherwise the suite keeps reporting green while the hole stays open.

Why not **REJECTED**: the change under review delivers the ticket's functional objective, introduces no regression (every failing test is reproduced at the parent commit or belongs to another agent's untracked WIP), respects the out-of-scope list, and does not widen the symlink hole — it narrows its reachable surface. Rejecting would mean re-implementing a correct fix because of a defect that lives in untouched code.

Why not plain **APPROVED**: AC-5 and AC-7 are not satisfied, and the shipped evidence overstates the containment guarantee. The conditions above keep that honest.

**Do not treat AC-5 as met in any status report, epic checklist or release note until F-1 is closed.**

### 10.1 Follow-up actions

| Priority | Action | Owner suggestion |
|---|---|---|
| P1 | Fix F-1 — symlink-aware containment for the relative legacy path + regression test | DEV (backlog ticket, reference SA4E-475) |
| P1 | Fix F-2 — run the symlink cases on Windows (junction) and add the relative-legacy case | DEV / QA |
| P2 | F-5 — lock `config.workspace` / `dbPath` / `dataDir` invariance with an automated assertion | DEV |
| P2 | F-3 — document the `find_skill` scan-scope change in the epic plan + smoke test | BA / DEV |
| P2 | F-4 — land SA4E-476 so the extension path accepts `base_dir` = repo root, then re-run P2 through the wrapper | DEV (SA4E-476) |
| P3 | F-6 — record the effective line-count command (`--changed <base>`) in the epic's gate documentation | SM / QA |
| P3 | Re-run this review's live probe matrix (P1…P12) after F-1 lands; expect P11 to flip to rejection | QA |

---

## Appendix A — Evidence index

| Evidence ID | What it proves | Where it comes from |
|---|---|---|
| P1 … P12 | Live containment/acceptance matrix (§3, §5.1) | `mem_ingest_file` over MCP `http://127.0.0.1:48721/mcp` (QA-owned backend running the reviewed code) |
| Runs A, B, C | Full-suite comparison shared-tree vs fix vs parent (§4.1) | `npx vitest run` in `backend/` + two clean worktrees |
| Runs D, E, F, G, H | Targeted path-security suites + worktree-artefact isolation (§4.2) | `npx vitest run <9 path-security files>` |
| §4.3 gates | AC-8 build / test:unit / lint / lint:lines, re-run after restoration | `npm run …` in `backend/` |
| §3.6 dumps | AC-6 config invariance (parent vs fix) | temporary script under `backend/` (deleted after use) |
| §5.2 ledger | DB path + row-count before/after every probe class | `sa4e_db.knowledge_entries` row counts (temporary `backend/` script, deleted after use) |
| §4.4 | Scope discipline (18 pathspecs) | `git show --name-status 1ec86d35` |

## Appendix B — Raw transcript excerpts

~~~text
# P1  (AC-1, AC-9)
REQ: mem_ingest_file {"file_path":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}
RES: {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}

# P2  (AC-2)
REQ: mem_ingest_file {"file_path":"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md","base_dir":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise"}
RES: {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}

# P3  (AC-3)
REQ: mem_ingest_file {"file_path":"package.json"}
RES: {"status":"ingested","entries":1,"file":"package.json"}
DB : id=658692 source=package.json content="{ \"name\": \"sdlc-agents-4-enterprise-monorepo\", ... \"workspaces\": [\"backend\",\"extension\"] }"

# P4  (AC-4)
RES: Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e475-outside.txt'
     is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'

# P5 / P6  (AC-5a traversal)
RES: Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\projects\kiro\secrets\anything.txt'
     is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'

# P7 / P8  (AC-5b NUL byte)
RES: Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: file_path contains invalid characters (NUL byte)

# P9 / P10 / P12  (AC-5c/AC-5d symlink escape — base_dir and absolute legacy)
RES: Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e475-outside.txt'
     is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'

# P11  (AC-5e symlink escape — RELATIVE legacy path, no base_dir)   ← FINDING F-1
REQ: mem_ingest_file {"file_path":"documents/SA4E-475/jlink-out/sa4e475-outside.txt"}
RES: {"status":"ingested","entries":1,"file":"documents/SA4E-475/jlink-out/sa4e475-outside.txt"}
DB : id=658693 source=documents/SA4E-475/jlink-out/sa4e475-outside.txt
     summary="SA4E-475 QA probe — this file lives OUTSIDE the repo root."

# Row-count ledger
T0 (before re-probes) = 34576
T1 (after P1..P12)     = 34577   (+1 = row 658693 only)
after DELETE 658693    = 34576

# Gates (post-restoration, backend/)
npm run build           -> exit 0
npm run lint            -> exit 0   (47 problems: 0 errors, 47 warnings; 0 warnings in SA4E-475 files)
npm run lint:lines      -> exit 0   (vacuous: "No changed .ts files")
check-line-count.sh --changed fdb1074d -> exit 0   ("PASSED: all 12 changed file(s) <= 200 lines.")
npm run test:unit       -> 1 failed | 559 passed (560 files) / 1 failed | 4479 passed | 6 skipped (4486)
                           only failure = repo-map-service perf budget (P-1, also fails at parent)
~~~

## Appendix C — Temporary artefacts created and removed by this review

| Artefact | Location | Removed |
|---|---|---|
| Row-count / cleanup helper scripts | `backend/tmp-sa4e475-rowcount.ts`, `backend/tmp-sa4e475-cleanup.ts` | ✅ deleted |
| Config-dump helper | `backend/tmp-sa4e475-qa.ts` (+ parent-worktree variant) | ✅ deleted |
| MCP helper scripts and run logs | `%TEMP%\opencode\sa4e475-*.ps1`, `%TEMP%\opencode\sa4e475-runs\` | ✅ deleted (only the QA backend's own stdout/stderr files remain while that process runs: `%TEMP%\opencode\sa4e475-backend2.{out,err}.log`) |
| Symlink probe fixture (junction `documents/SA4E-475/jlink-out` → `%TEMP%\opencode`) | repo tree | ✅ removed (link only, target untouched) |
| Outside-repo probe file | `%TEMP%\opencode\sa4e475-outside.txt` | ✅ deleted |
| Knowledge-base probe row 658693 | `sa4e_db.knowledge_entries` | ✅ deleted (row count back to 34 576) |
| Temporary comparison worktree `wt-sa4e475-parent` | `%TEMP%\opencode\` | ⚠️ **left in place** (removal forbidden in this session) — please clean up manually |

---

*End of report — SA4E-475 independent QA verification, 2026-12-16.*
