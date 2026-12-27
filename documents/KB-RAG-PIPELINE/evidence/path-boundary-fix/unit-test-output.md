# SA4E-475 — Unit test output (build + test + lint), chạy trong `backend/`

Tất cả lệnh chạy từ `backend/` trên Windows (PowerShell), Node 24, git branch `SA4E-445`.

---

## 1. Test mới — AC-1..AC-5 (`sa4e-475-file-access-boundary.test.ts`)

File mới: `backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts` (172 dòng, 11 test).

Bao phủ:

| AC | Nội dung |
|---|---|
| AC-1 | `mem_ingest_file` với đường dẫn tuyệt đối dưới repo root → **được** ingest (trước fix: `PATH_REJECTED_OUTSIDE_ALLOWLIST`) |
| AC-2 | `base_dir` = repo root + `file_path` tương đối → **được** ingest (trước fix: "Workspace root … is not registered in the allowlist") |
| AC-3 | File **ngoài** repo root → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, ghi 0 dòng |
| AC-4 | `../` traversal, NUL byte → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, ghi 0 dòng |
| AC-4 (⚠️ đính chính F-7) | **symlink escape**: tại thời điểm chạy bản test này, case symlink **bị skip trên win32** và nhánh legacy relative **lọt** (F-1) ⇒ **không** thể khẳng định "symlink escape bị reject" từ bản log này. Bản fix F-1/F-2 bổ sung suite `sa4e-475-symlink-escape.test.ts` (T1–T10, chạy thật trên Windows) — xem `symlink-escape-fix.md` |
| AC-5 | Multi-root (`MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE`) vẫn chạy; repo root luôn được allow (kể cả khi không khai báo env) |

---

## 2. Targeted run — 7 file path-security (gồm 3 file AC-7 yêu cầu giữ nguyên)

```powershell
npx vitest run src/shared/__tests__/sa4e-475-file-access-boundary.test.ts `
  src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts `
  src/shared/__tests__/per-tool-base-dir.mem-ingest.test.ts `
  src/shared/__tests__/multi-worktree-path-resolver.test.ts `
  src/shared/__tests__/workspace-allowlist.test.ts `
  src/shared/__tests__/per-tool-base-dir.file-tools.test.ts `
  src/shared/__tests__/per-tool-base-dir.service-tools.test.ts
```

```text
 Test Files  7 passed (7)
      Tests  84 passed (84)
TARGETED_EXIT=0
```

- `sa4e-475-file-access-boundary.test.ts` (file mới, AC-1..AC-5) — 11 test.
- `sa4e-475-multi-root-allowlist.test.ts` (file mới) — 4 test: `MCP_WORKSPACE_ROOTS` **và**
  `MCP_WORKSPACE_ROOTS_FILE` vẫn chạy (multi-root mode) **và** repo root vẫn được allow;
  root lạ (không phải repo root, không cấu hình) vẫn bị chặn `PATH_REJECTED_OUTSIDE_ALLOWLIST`.
- `per-tool-base-dir.mem-ingest.test.ts`, `multi-worktree-path-resolver.test.ts`, `workspace-allowlist.test.ts`:
  **không sửa 1 dòng** (semantic unchanged) — vẫn xanh.
- `workspace-allowlist.test.ts` vẫn assert `snapshot() === [a, b]` ⇒ `requiredRoots` mặc định `[]` ⇒
  **không** tự thêm `legacyRoot` khi không có env (giữ nguyên hành vi cũ).

---

## 3. Full unit suite — `npm run test:unit`

```powershell
npm run test:unit
```

```text
 Test Files  2 failed | 559 passed (561)
      Tests  4 failed | 4480 passed | 5 skipped (4489)
```

4 failure **không do SA4E-475** — bằng chứng độc lập:

### 3.1 `src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` (3 test)

- File **untracked** (`git status --porcelain` → `??`) ⇒ **không tồn tại trong HEAD** ⇒ là WIP chưa commit
  của AI khác (không thuộc phạm vi SA4E-475, không được sửa/stage).
- Cố chứng minh độc lập: revert toàn bộ thay đổi SA4E-475 (9 file tracked → `git checkout --`,
  file test mới tạm move ra ngoài) ⇒ **vẫn fail y hệt**:

```text
 Test Files  2 failed (2)
      Tests  4 failed | 4 passed (8)
```

### 3.2 `src/engine/map/__tests__/repo-map-service.test.ts` (1 test — perf budget 500 ms)

- Test budget **wall-clock** của SA4E-418 (SA4E-418, không liên quan path boundary).
- Chạy lại **trên code nguyên bản HEAD (đã revert SA4E-475)** ⇒ vẫn fail (`616ms`).
- Flaky theo tải máy (cùng 1 file, chạy liên tiếp):

```text
--- run 1 ---   × performance: repo map generation < 500ms … 531ms   (FAIL)
--- run 2 ---   Tests  5 passed (5)                                (PASS)
--- run 3 ---   × performance: repo map generation < 500ms … 640ms   (FAIL)
```

### 3.3 Full suite trừ file WIP của AI khác (config tạm, đã xoá sau khi chạy)

```text
 Test Files  1 failed | 558 passed (559)
      Tests  1 failed | 4476 passed | 5 skipped (4482)
```

⇒ chỉ còn đúng 1 failure là perf-budget flaky của SA4E-418 (không liên quan SA4E-475).

**Kết luận:** không có test nào do SA4E-475 sinh ra bị fail. Không hạ / skip / nới assertion nào.

---

## 4. Build / lint / size gate

```powershell
npm run build        # tsc + copy assets
npm run lint:lines   # bash ../scripts/check-line-count.sh
npm run lint         # npx eslint src/ --ext .ts
```

```text
BUILD_EXIT=0
== line-count gate (SA4E-223 / BR-18 / AC7) ==
mode=changed  max=200  target=…/backend/src
Gate PASSED.
LINTLINES_EXIT=0
✖  47 problems (0 errors, 47 warnings)
LINT_EXIT=0
```

- 47 warnings đều là `max-lines` của các file **có sẵn** (Pega, jwt-auth, atlassian tests, …),
  **không file nào của SA4E-475** (grep trên log lint không khớp path của SA4E-475).
- `lint:lines --staged` (chạy lại sau `git add` các pathspec của SA4E-475): xem `build-lint-output.md`.
- Số dòng các file của SA4E-475 (gate = 200):

```text
  119  backend/src/config/paths.ts
  141  backend/src/config/index.ts
  185  backend/src/shared/workspace-allowlist.ts
   57  backend/src/shared/workspace-allowlist-roots.ts
   33  backend/src/shared/path-resolver-provider.ts
  155  backend/src/index.ts
  156  backend/src/modules/memory/MemoryModule.ts
  114  backend/src/modules/memory/MemoryModuleBuilder.ts
  123  backend/src/modules/memory/memory-services-wiring.ts
  152  backend/src/modules/memory/dispatchers/dispatcher.ts
  172  backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts
   89  backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts
```
