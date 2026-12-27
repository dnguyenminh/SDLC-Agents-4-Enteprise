## Implementation Summary — SA4E-475 F-1/F-2 (symlink/junction escape trong file-access boundary của KB)

> **Ghi chú thủ công của index (Step 8.5 fallback):** indexer **KHÔNG chạy được** từ phiên DEV này —
> repo **không có** script `npm run index` (root lẫn `backend/package.json` đều không có), hook
> `code-index-edit.json` trỏ tới đường dẫn upstream `.analysis/code-intelligence/scripts/src/incremental-indexer.ts`
> **không tồn tại** trong repo này, và `POST /api/index/file-events` cần một **admin session còn hiệu lực**.
> Đo được trước khi ghi chú này: `code_file_meta("backend/src/shared/real-path-containment.ts")` ⇒ `found:false`;
> `code_symbols(name="symlinkEscape")` ⇒ vẫn trỏ về **vị trí cũ** `backend/src/shared/multi-worktree-path-resolver.ts:167`
> ⇒ **index Còn cũ** ⇒ ghi chú này là kênh thay thế cho các agent khác (đúng convention của
> `.code-intel/notes/SA4E-450-implementation-summary.md`).
> Tóm tắt cho KB: **IMPLEMENTATION_SUMMARY id 658708**, **LESSON_LEARNED id 658709**.

### Vấn đề (đo được, không phải giả định)

Containment của ranh giới truy cập file của KB quyết định bằng **so sánh CHUỖI** (`path.resolve` + prefix) ⇒
một **junction/symlink nằm BÊN TRONG** ranh giới nhưng trỏ ra **ngoài** ranh giới bị bỏ qua ⇒ `fs.readFile`
đi theo link ⇒ nội dung ngoài ranh giới **được ghi vào knowledge base** (QA row 658693).

Probe **trước** (source từ `git archive HEAD`, chạy bằng chính harness sau):

```text
BRANCH 1 legacy-relative      : ACCEPTED (!!) → …\repo\link-out\secret.txt
BRANCH 2 legacy-absolute      : REJECTED
BRANCH 3 base_dir             : REJECTED
BRANCH 4 resolver-no-base_dir : ACCEPTED (!!) → …\repo\link-out\secret.txt
```

Lỗi **có sẵn**: `git diff 1ec86d35^ 1ec86d35 -- <5 file>` rỗng (commit đó chỉ **thu hẹp** bán kính tấn công).

### Fix — MỘT choke point dùng chung (trích từ pattern SA4E-223, không nhân bản logic)

- **MỚI** `backend/src/shared/real-path-containment.ts` — primitive real-path containment dùng chung:
  `resolveContainedPath` · `symlinkEscape` · `canonicalRealPathSync` (`.native` ⇒ mở rộng 8.3) ·
  `resolveWorkspaceRoot` · `nearestExistingRealPath` · `containsPath`/`containsFolded` · `containmentKey` ·
  `stripDevicePrefix` (`\\?\`, `\\?\UNC\`) · `isDriveRelativePath` (`C:foo`).
  Cả hai vế (root & candidate) đều canonicalize ⇒ **root đứng sau junction không còn false-positive**.
- **MỚI** `backend/src/shared/path-resolution-errors.ts` — message builder dùng chung (wording byte-identical).
- **SỬA** `backend/src/engine/indexer/path-safety.ts` — thành **re-export mỏng** (public API giữ nguyên cho
  `file-scanner`, `async-file-scanner`, `file-scanner/traversal`, `security/sandbox`) ⇒ **một** implementation cho
  indexer scanner + pipeline file-access.
- **SỬA** `backend/src/shared/legacy-path-gate.ts` — site #1 (legacy **relative**, nhánh rò rỉ) + drive-relative guard.
- **SỬA** `backend/src/shared/multi-worktree-path-resolver.ts` — site #2 (legacy relative + legacy absolute + `base_dir`).
- **SỬA** `backend/src/modules/memory/dispatchers/helpers.ts` — site #3: **đường đọc** (`fs.promises.readFile`).
- **SỬA** `backend/src/modules/memory/dispatchers/crud-ingest-file.ts` — truyền `effectiveRoot` xuống đường đọc.
- **KHÔNG đụng** `backend/src/shared/path-safety.ts::resolveWithinWorkspace` (8 consumer production; realpath fail
  với file chưa tồn tại ⇒ sửa tại chỗ sẽ hỏng flow write/create).

### Test

- **MỚI** `backend/src/shared/__tests__/sa4e-475-symlink-escape.test.ts` (15 test — ma trận **T1–T10**),
  `real-path-containment.test.ts` (23 test — unit từng export), `sa4e-475-junction-fixture.ts` (fixture dùng chung).
- **SỬA** `backend/src/engine/indexer/__tests__/path-safety.test.ts` — 2 case symlink chuyển sang **junction thư mục**
  ⇒ chạy thật trên Windows (trước: `skipIf`).
- **SỬA** `backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts` — bỏ `skip` win32.
- Fixture (kể cả junction) nằm trong `%LOCALAPPDATA%\Temp\opencode\`, **không** trong cây repo; junction gỡ bằng
  `fs.rmdirSync` (**chỉ gỡ link**) trước cleanup ⇒ không xoá nhầm target.

### Đo được

- Probe **sau** (cùng harness): cả 4 nhánh ⇒ **REJECTED**; control in-boundary ⇒ **ACCEPTED**.
- Targeted (SA4E-475 + **mọi** file path-security liên quan tới module đã sửa): 12 file / **137 passed, 0 skipped**;
  3 suite mới: **47 passed** (15 + 23 + 9).
- `npm run build` ⇒ 0 · `npx tsc --noEmit` ⇒ 0 · `npm run lint` ⇒ **0 error** (47 warning max-lines của file có sẵn).
- `npm run lint:lines --staged` ⇒ **PASSED** (12 changed file ≤ 200 dòng).
- `npm run test:unit` ⇒ **4517 passed | 4 skipped | 1 failed** — fail duy nhất là perf-budget 500 ms của
  `engine/map/__tests__/repo-map-service.test.ts` (**có sẵn**, **không liên quan**: `engine/map/repo-map-rank.ts` là module
  0 import, không chạm module nào đã sửa; chạy riêng ⇒ 5 passed 3/3 lần).
- Evidence đầy đủ: `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/symlink-escape-fix.md`.

### Ngoài phạm vi — tách ticket

F-8: 7 consumer còn lại của `resolveWithinWorkspace` vẫn quyết định containment bằng chuỗi. Đã **probe động** 4
consumer ⇒ **ESCAPED** (`getSourceSnippet`, `handleCodeContext`, `handleStreamWriteFile` (ghi ra ngoài),
`AgentShieldScanner`); 3 còn lại audit tĩnh (cùng pattern). 3 consumer **WRITE** tạo file chưa tồn tại ⇒ cần
primitive write-safe mới (thiết kế, không vá tay) ⇒ đề xuất ticket **SA4E-477** (Bug / High / security).
