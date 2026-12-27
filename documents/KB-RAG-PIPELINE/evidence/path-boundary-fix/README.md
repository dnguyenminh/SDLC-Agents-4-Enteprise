# SA4E-475 — Fix "KB file tools không đọc được file ngoài `<repo>/backend`"

**Ticket:** SA4E-475 · **Branch:** `SA4E-445` · **Phạm vi:** backend (`backend/src/**`) + tài liệu epic.
**Triệu chứng:** `mem_ingest_file` từ chối **mọi** file ngoài `<repo>/backend` (kể cả `documents/**` của epic KB-RAG-PIPELINE).

| Bằng chứng | File |
|---|---|
| Lỗi trước khi sửa (live) | `repro-before.md` |
| Test + build + lint | `unit-test-output.md`, `build-lint-output.md` |
| Live proof sau khi sửa (AC-9) | `ac9-live-proof.md` |

---

## 1. Root cause

Backend chạy với cwd = `<repo>/backend`. Trong 1 process có **hai** ranh giới path-security khác nhau:

| Tầng | Trước fix | Sau fix |
|---|---|---|
| Engine (index/review/sandbox) | repo root (`getEngineWorkspacePath()`) | repo root (không đổi) |
| KB/memory file tools (`mem_ingest_file`, …) | **`<repo>/backend`** (`config.workspace` = cwd) | **repo root** |

Mã nguồn gây lỗi (trước fix):

| File:line | Vấn đề |
|---|---|
| `backend/src/config/paths.ts:20-26` | `getWorkspacePath()` → CLI `--workspace` → `CODE_INTEL_WORKSPACE` → `process.cwd()` ⇒ `<repo>/backend`. Hàm này **sở hữu** `dbPath`/config ⇒ không được đổi. |
| `backend/src/index.ts:45` | `WorkspaceAllowlist.load(config.workspace, …)` ⇒ legacy allowlist chỉ có `<repo>/backend`. |
| `backend/src/index.ts:55` | `new MultiWorktreePathResolver(allowlist, config.workspace, …)` ⇒ `legacyRoot` = `<repo>/backend`. |
| `backend/src/modules/memory/MemoryModule.ts:78-83` | dispatcher `workspace` = `config.workspace` ⇒ `pinnedRoot` trong `dispatchers/crud-ingest-file.ts:50-55` (`resolveLegacyRead`) = `<repo>/backend`. |
| `backend/src/config/paths.ts:40-58` | `getEngineWorkspacePath()` **đã** resolve repo root và được engine dùng ⇒ chứng minh repo root mới là ranh giới đúng. |

⇒ `mem_ingest_file("C:\…\SDLC-Agents-4-Enterprise\documents\…\IMPLEMENTATION_PLAN.md")` bị chặn vì
`documents/**` nằm ngoài `<repo>/backend`; và `base_dir` = repo root bị chặn vì repo root **chưa**
được đăng ký trong allowlist ("Workspace root … is not registered in the allowlist").

---

## 2. Fix — nguồn sự thật duy nhất: repo root

### 2.1 `backend/src/config/paths.ts`
- Tách phần logic cũ của `getEngineWorkspacePath()` ra hàm private `resolveRepoWorkspaceRoot()`.
- `getEngineWorkspacePath()` → wrapper mỏng gọi `resolveRepoWorkspaceRoot()` ⇒ **hành vi cũ không đổi** (SA4E-445 #3).
- Thêm `getFileAccessBoundaryPath()` → cùng `resolveRepoWorkspaceRoot()` ⇒ **một implementation, hai public name**
  (engine workspace ≡ KB file-access boundary root).
- `getWorkspacePath()` **không đổi** (vẫn sở hữu `dbPath`/config ⇒ `<repo>/backend/.code-intel/`).

### 2.2 `backend/src/shared/workspace-allowlist.ts` + `workspace-allowlist-roots.ts` (mới)
- `WorkspaceAllowlist.load(legacyRoot, logger, env, requiredRoots = [])` — tham số 4 **optional** ⇒
  call site cũ (3 tham số) giữ nguyên **byte-identical semantics**.
- `mergeRequiredRoots()` gộp root bắt buộc (repo root) vào allowlist ở **cả** legacy mode lẫn multi-root mode
  ⇒ repo root **luôn** được allow (đăng ký tường minh, không chỉ "may mắn" qua legacy mode),
  `MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE` vẫn hoạt động.
- Helper `foldKey` / `realpathIfExists` / `mergeRequiredRoots` tách sang file riêng để giữ
  `workspace-allowlist.ts` ≤200 dòng (gate SA4E-223 / BR-18).

### 2.3 `backend/src/index.ts`
- `fileAccessRoot = getFileAccessBoundaryPath()`.
- `WorkspaceAllowlist.load(fileAccessRoot, logger, process.env, [fileAccessRoot])`.
- `new MultiWorktreePathResolver(allowlist, fileAccessRoot, logger)`.
- Log startup bổ sung `fileAccessRoot`, `configWorkspace`, `dbPath` để quan sát được 3 đường dẫn này.

### 2.4 `backend/src/shared/path-resolver-provider.ts`
- Lazy fallback (`getSharedPathResolver`) dùng boundary root + `requiredRoots` ⇒ không còn "lệch" khi
  resolver được tạo trước `index.ts`.

### 2.5 `backend/src/modules/memory/*`
- `MemoryModule.ts` → builder nhận `fileAccessRoot: getFileAccessBoundaryPath()`.
- `MemoryModuleBuilder.ts` → `BuilderConfig.workspace` **đổi tên** thành `BuilderConfig.fileAccessRoot`
  (consumer duy nhất là `wireDispatcher`).
- `memory-services-wiring.ts` → `wireDispatcher` dùng `fileAccessRoot`.
- `dispatchers/dispatcher.ts` → doc `workspace` = file-access boundary root.

### 2.6 Không đổi (AC-6)
`config.workspace`, `dbPath`, `dataDir` ⇒ `<repo>/backend/.code-intel/index.db` + Postgres `sa4e_db` giữ nguyên
⇒ corpus KB hiện có **không bị orphan** (đo trực tiếp trên Postgres: `knowledge_entries` = 34 567 rows trước,
34 568 rows sau 1 lần ingest hợp lệ của bản chứng minh).

---

## 3. Proof

### 3.1 Unit (AC-1..AC-5) — file mới
`backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts` (11 test) +
`backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts` (4 test) + 5 file path-security có sẵn
⇒ **7 file / 84 test PASS**. Ba file AC-7 yêu cầu giữ nguyên
(`per-tool-base-dir.mem-ingest`, `multi-worktree-path-resolver`, `workspace-allowlist`) **không sửa 1 dòng**
và vẫn xanh.

### 3.2 Live (AC-9) — backend đang chạy thật
MCP URL resolve runtime từ `.code-intel/settings.json` → `mcpUrl` (không hardcode):

```text
mem_ingest_file(file_path="C:\…\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md")
→ {"status":"ingested","entries":1,"file":"C:\\…\\IMPLEMENTATION_PLAN.md"}

mem_ingest_file(file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir="C:\…\SDLC-Agents-4-Enterprise")
→ {"status":"ingested","entries":1,"file":"C:\\…\\IMPLEMENTATION_PLAN.md"}

mem_ingest_file(file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md")     # legacy relative
→ {"status":"ingested","entries":1,"file":"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md"}
```

### 3.3 Containment còn nguyên (SA4E-394 SEC-01)

```text
mem_ingest_file(file_path="C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e-475-outside.txt")
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path '…' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'

mem_ingest_file(file_path="..\..\..\Users\ASUS\AppData\Local\Temp\opencode\sa4e-475-outside.txt")
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: …
```

Ngoài repo root / `../` / NUL byte ⇒ `PATH_REJECTED_OUTSIDE_ALLOWLIST` và **0 dòng** ghi.

> ⚠️ **Đính chính (F-7, QA review):** câu trước đây ghi *"… / symlink escape ⇒ `PATH_REJECTED_OUTSIDE_ALLOWLIST`"* là **không chính xác**
> tại thời điểm đó — nhánh **legacy relative** (bỏ `base_dir`) **đọc và ingest được** file ngoài ranh giới qua junction/symlink
> (AC-5 = FAIL, finding F-1). Từ bản fix **F-1/F-2** (xem `symlink-escape-fix.md`) **mọi** nhánh — legacy relative, legacy absolute,
> `base_dir` và đường đọc — đều chạy **real-path containment** ⇒ junction/symlink escape bị reject và ghi **0 dòng**.

### 3.4 Build / lint / size gate

```text
npm run build        → BUILD_EXIT=0
npm run lint:lines   → Gate PASSED (mode=staged, sau khi stage pathspec của SA4E-475)
npm run lint         → 0 errors, 47 warnings (đều của file có sẵn, không file của SA4E-475)
```

### 3.5 Full unit suite

```text
npm run test:unit → Test Files 2 failed | 559 passed (561); Tests 4 failed | 4480 passed | 5 skipped
```

4 failure **không do SA4E-475** (chứng minh bằng cách revert toàn bộ thay đổi SA4E-475 → **vẫn fail y hệt**):
`McpClientManager.connect-timeout.test.ts` (file **untracked** của AI khác) + perf-budget 500 ms của
`repo-map-service.test.ts` (SA4E-418, flaky theo tải máy). Chi tiết: `unit-test-output.md`.

---

## 4. Hành vi ngoài AC (cần biết)

- `find_skill` giờ quét `<repo>/.code-intel/skills` thay vì `<repo>/backend/.code-intel/skills`
  (thư mục cũ **không tồn tại** ⇒ trước đây `find_skill` luôn rỗng khi chạy từ `backend/`).
- `sync_code` có tham số `workspace` nhưng **không dùng** ⇒ không ảnh hưởng.
- `config.workspace` vẫn = `<repo>/backend` ⇒ `.code-intel/index.db`, `config.json`, log runtime vẫn nằm ở package backend.

## 5. File thay đổi

```text
backend/src/config/paths.ts                                        (M)
backend/src/config/index.ts                                        (M)
backend/src/index.ts                                               (M)
backend/src/shared/workspace-allowlist.ts                          (M)
backend/src/shared/workspace-allowlist-roots.ts                    (A)
backend/src/shared/path-resolver-provider.ts                       (M)
backend/src/modules/memory/MemoryModule.ts                         (M)
backend/src/modules/memory/MemoryModuleBuilder.ts                  (M)
backend/src/modules/memory/memory-services-wiring.ts               (M)
backend/src/modules/memory/dispatchers/dispatcher.ts               (M)
backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts (A)
backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts (A)
documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md                  (M)
documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/*            (A)
```
