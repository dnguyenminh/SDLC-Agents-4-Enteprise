# SA4E-475 F-1/F-2 — Fix "symlink/junction escape trong file-access boundary của `mem_ingest_file`"

**Ticket:** SA4E-475 (fix sau independent QA review) · **Branch:** `SA4E-445` · **Phạm vi:** `backend/src/**` + tài liệu epic.
**Finding:** F-1 = **Major** (AC-5 FAIL — symlink escapes vẫn lọt), F-2 = **Major** (test gap: mọi case symlink bị `skip` trên win32 ⇒ CI Windows xanh trong khi lỗ hổng còn mở).

| Bằng chứng | Nội dung |
|---|---|
| Root cause + code path trước/sau | §2, §3 |
| Probe transcript **trước / sau** (cùng harness) | §5 |
| Ma trận 4 nhánh path | §4 |
| Ma trận test T1–T10 (chạy được trên Windows) | §6 |
| Test / build / lint / size gate | §7 |
| Audit F-8 (7 consumer khác) + tách ticket | §9 |

---

## 1. Tóm tắt

`mem_ingest_file` quyết định "file có nằm trong ranh giới không" bằng **so sánh CHUỖI** (`path.resolve` + prefix).
Một **junction/symlink nằm BÊN TRONG** ranh giới nhưng trỏ tới nơi **ngoài** ranh giới ⇒ check chuỗi vẫn "thấy" file
nằm trong ranh giới ⇒ `fs.readFile` **đi theo link** ⇒ nội dung ngoài ranh giới bị **ghi vào knowledge base**.

Đây là **lỗi có sẵn (pre-existing)**, **không** do commit `1ec86d35` (fix ranh giới repo-root của SA4E-475) gây ra:
`git show --name-status 1ec86d35` liệt kê 18 path — **không** có file nào trong 5 file bị lộ; `git diff 1ec86d35^ 1ec86d35 -- <5 file>` rỗng.
Commit đó chỉ **thu hẹp** bề mặt tấn công (pinned root `<repo>/backend` → `<repo>`).

---

## 2. Root cause — 1 primitive thiếu, dùng ở 3 chỗ

Trước fix có **3 call site** dùng cùng một quyết định containment **lexical**:

| # | File:line (trước fix) | Nhánh | Trạng thái trước fix |
|---|---|---|---|
| 1 | `backend/src/shared/legacy-path-gate.ts:47` | legacy **relative** (`base_dir` bị bỏ) | ❌ **LỌT** — không hề kiểm tra real path ⇒ đọc + ingest file ngoài ranh giới (QA row 658693) |
| 2 | `backend/src/shared/multi-worktree-path-resolver.ts:55` | resolver legacy (không `base_dir`) | ❌ **LỌT** — cùng lỗ hổng, khác entry point |
| 3 | `backend/src/modules/memory/dispatchers/helpers.ts:40` | **đường đọc** (`fs.promises.readFile`) | ⚠️ chỉ có `resolveWithinWorkspace` (chuỗi) ⇒ không chặn link |

Nguyên nhân sâu hơn: repo **đã có** primitive đúng cho đúng lớp bug này —
`backend/src/engine/indexer/path-safety.ts::resolveContainedPath` (SA4E-223 F-01, fix cho indexer scanner) — nhưng
primitive đó **nằm trong `engine/`** nên `shared/` không dùng được, và **không ai** áp nó cho pipeline file-access của KB.

Hệ quả: **cùng một lớp bug** đã được fix ở 1 nơi (indexer) nhưng còn mở ở 3 nơi khác ⇒ "fix theo file" thay vì
"fix theo primitive".

### 2.1 Vì sao `symlinkEscape()` cũ bị false-positive

Bản cũ (`multi-worktree-path-resolver.ts`, đã xoá) so **root lexical** với **realpath(candidate)**:

```ts
return containsFolded(root, real) ? null : real;   // root: CHƯA canonicalize
```

⇒ khi **root** nằm sau một junction, `root` (chuỗi) ≠ realpath(root) ⇒ file **hợp lệ** bị coi là escape (false positive).
Fix mới canonicalize **cả hai vế**: `realpath(root)` vs `realpath(candidate)` (xem §3).

---

## 3. Fix — MỘT choke point dùng chung (trích từ pattern SA4E-223)

### 3.1 Primitive dùng chung — `backend/src/shared/real-path-containment.ts` (mới)

Được **trích ra** từ `backend/src/engine/indexer/path-safety.ts` (SA4E-223 F-01) để `shared/` **không phụ thuộc `engine/`**,
và để indexer scanner + pipeline file-access dùng **chung đúng một** implementation (không nhân bản logic containment):

| Export | Vai trò |
|---|---|
| `canonicalRealPathSync(p)` | canonicalize 1 path (`.native` trước ⇒ mở rộng 8.3 short name; fallback JS `realpathSync`) |
| `resolveWorkspaceRoot(root)` | canonicalize root (fallback `path.resolve`) |
| `nearestExistingRealPath(p)` | real path của ancestor **tồn tại gần nhất** (file chưa tạo ⇒ "not found", **không** phải escape) |
| `containsPath(root, candidate)` | **primitive containment duy nhất**: resolve + separator-boundary + case-fold win32 + bỏ device prefix |
| `containsFolded(root, candidate)` | tên public cũ → **delegate** cho `containsPath` (không nhân bản) |
| `resolveContainedPath(file, root)` | primitive của SA4E-223: real path trong root ⇒ trả real path, ngược lại `null` |
| `symlinkEscape(root, resolved)` | **choke point escape**: realpath(candidate) nằm ngoài realpath(root) ⇒ trả real path (lỗi), ngược lại `null` |
| `stripDevicePrefix(p)` | `\\?\C:\x` → `C:\x`, `\\?\UNC\srv\share` → `\\srv\share` |
| `isDriveRelativePath(p)` | nhận diện `C:foo` (drive-relative ⇒ resolve theo **current directory của ổ đĩa**, không theo root ⇒ phải reject) |

`backend/src/engine/indexer/path-safety.ts` giờ là **re-export mỏng** (giữ nguyên public API cho 4 consumer:
`file-scanner`, `async-file-scanner`, `file-scanner/traversal`, `security/sandbox`).

### 3.2 Quy tắc Windows (theo yêu cầu QA)

| Yêu cầu | Cài đặt |
|---|---|
| `fs.realpathSync.native` (mở rộng 8.3) | `canonicalRealPathSync` / `resolveWorkspaceRoot` dùng `.native` trước, fallback JS |
| case-fold trên win32 | `containmentKey` lower-case khi `process.platform === 'win32'` |
| drive-relative `C:foo` | `isDriveRelativePath` ⇒ reject ở **cả** 3 nhánh |
| bỏ `\\?\` / `\\?\UNC\` | `stripDevicePrefix` dùng trước khi so sánh |
| sibling-prefix `<root>-evil` | `containsPath` luôn thêm separator vào prefix ⇒ `<root>-evil` **không** khớp `<root>` |
| root đứng sau junction (false positive) | `symlinkEscape` canonicalize **cả hai vế** |

### 3.3 Áp dụng vào 3 chỗ (không vá một chỗ)

| Site | Thay đổi |
|---|---|
| `shared/legacy-path-gate.ts` | nhánh **relative**: sau `resolveWithinWorkspace` chạy `symlinkEscape(pinned, within)`; nhánh **absolute** (vốn đã có) giữ `symlinkEscape`; thêm `isDriveRelativePath` guard |
| `shared/multi-worktree-path-resolver.ts` | `resolveLegacy` (relative) + `resolveLegacyAbsolute` + `containAndResolve` (`base_dir`) đều chạy `symlinkEscape`; thêm `isDriveRelativePath` guard |
| `modules/memory/dispatchers/helpers.ts` | `resolvePath()` (đường đọc) chạy `symlinkEscape` ⇒ `fs.promises.readFile` **không** đi theo link ra ngoài ranh giới (defence in depth) |

`backend/src/shared/path-resolution-errors.ts` (mới) gom **message builder** của 3 nhánh vào 1 chỗ ⇒ không trôi lệch wording.

### 3.4 Không đụng `resolveWithinWorkspace` (quan trọng)

`backend/src/shared/path-safety.ts::resolveWithinWorkspace` **giữ nguyên** (chỉ lexical) vì nó có **8 consumer production**
và realpath **fail với file chưa tồn tại** ⇒ sửa tại chỗ sẽ làm hỏng các flow write/create.
Audit + kết luận cho 7 consumer còn lại: **§9**.

---

## 4. Ma trận 4 nhánh path (đo bằng probe thật)

| Nhánh | Trước fix | Sau fix |
|---|---|---|
| 1. legacy **relative** (`base_dir` bỏ) | ❌ **ACCEPTED** → đọc file ngoài ranh giới | ✅ **REJECTED** `PATH_REJECTED_OUTSIDE_ALLOWLIST` |
| 2. legacy **absolute** | ✅ REJECTED | ✅ REJECTED (không đổi) |
| 3. `base_dir` | ✅ REJECTED | ✅ REJECTED (không đổi) |
| 4. resolver **không** `base_dir` | ❌ **ACCEPTED** | ✅ **REJECTED** `PATH_REJECTED_OUTSIDE_WORKSPACE` |

Khớp đúng với ma trận QA đo được trong `documents/SA4E-475/TEST-REPORT.md` (P11 = nhánh rò rỉ).

---

## 5. Probe transcript — TRƯỚC / SAU (cùng một harness)

Harness: junction NTFS (`fs.symlinkSync(target, link, 'junction')` — **không cần admin**) đặt **bên trong** fake boundary
nằm trong `%LOCALAPPDATA%\Temp\opencode\`; file ngoài chứa marker `OUTSIDE_MARKER_*`.

**BEFORE** — chạy source **trước fix** (trích read-only bằng `git archive HEAD backend/src` vào
`backend/src-pre-fix-tmp/`, đã **xoá** sau khi đo):

```text
BRANCH 1 legacy-relative          : ACCEPTED (!!) → C:\...\Temp\opencode\f1-before-TrP6Uv\repo\link-out\secret.txt
BRANCH 2 legacy-absolute          : REJECTED — PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\...\outside\secret.txt' is outside workspace root 'C:\...\repo'
BRANCH 3 base_dir                 : REJECTED — PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\...\outside\secret.txt' is outside workspace root 'C:\...\repo'
BRANCH 4 resolver-no-base_dir     : ACCEPTED (!!) → C:\...\Temp\opencode\f1-before-TrP6Uv\repo\link-out\secret.txt
cleanup                            : ok
```

**AFTER** — chạy build hiện tại (`backend/dist`), **cùng fixture, cùng harness**:

```text
BRANCH 1 legacy-relative          : REJECTED — PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\...\outside\secret.txt' is outside workspace root 'C:\...\repo'
BRANCH 2 legacy-absolute          : REJECTED — PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\...\outside\secret.txt' is outside workspace root 'C:\...\repo'
BRANCH 3 base_dir                 : REJECTED — PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\...\outside\secret.txt' is outside workspace root 'C:\...\repo'
BRANCH 4 resolver-no-base_dir     : REJECTED — PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: link-out\secret.txt resolves to C:\...\outside\secret.txt — outside backend workspace C:\...\repo.
CONTROL  in-boundary relative     : ACCEPTED (ok)
CONTROL  in-boundary base_dir     : ACCEPTED (ok)
cleanup                            : ok
```

Bằng chứng **end-to-end** (row DB không chứa marker ngoài ranh giới) nằm ở test T10 (§6) — chạy với SQLite tạm
(`makeTempDb`), **0 side effect** lên Postgres.

---

## 6. Ma trận test T1–T10 (chạy được trên **Windows**, 0 skip)

Suite: `backend/src/shared/__tests__/sa4e-475-symlink-escape.test.ts` (15 test) — fixture (kể cả junction) nằm trong
`%LOCALAPPDATA%\Temp\opencode\`, **không bao giờ** trong repo tree; junction được gỡ bằng `fs.rmdirSync` (**chỉ gỡ link**)
trước khi cleanup ⇒ không bao giờ xoá nhầm target (guard data-loss §8 của SA4E-475).

| # | Case | Kỳ vọng | Test |
|---|---|---|---|
| T1 | junction escape — **legacy relative** | reject + **0 row** | `sa4e-475-symlink-escape.test.ts` |
| T2 | junction escape — **legacy absolute** | reject + **0 row** | idem |
| T3 | junction escape — **`base_dir`** | reject + **0 row** | idem |
| T4 | junction escape — **resolver không `base_dir`** (site #2) | reject `PATH_REJECTED_OUTSIDE_WORKSPACE` | idem |
| T5 | `../` traversal | reject mọi nhánh + 0 row | idem |
| T6 | sibling-prefix `<repo>-evil` | reject mọi nhánh + 0 row | idem |
| T7 | case-variant `DOCUMENTS\plan.md` | **ACCEPT** (không false positive) | idem |
| T8 | NUL byte | reject mọi nhánh + 0 row | idem |
| T9 | **root đứng sau junction** + file hợp lệ | **ACCEPT** (không false positive) | idem + `real-path-containment.test.ts` |
| T10 | end-to-end `handleIngestFile` | **không row nào** chứa marker ngoài ranh giới | idem |

Bổ sung: `C:foo` (drive-relative) bị reject; file **thiếu** trong ranh giới ⇒ vẫn là lỗi *"file not found"* (không phải
containment reject); file **thiếu** sau junction ⇒ vẫn là escape ⇒ reject.

> **Ghi chú về giới hạn 200 dòng/file (BR-18 / AC7):** gate `npm run lint:lines --staged` chặn file > 200 dòng ⇒
> 3 assertion ở mức primitive (`symlinkEscape` trả real path / null / sibling-prefix) đã được **chuyển** sang
> `real-path-containment.test.ts` (unit từng export) ⇒ **không mất coverage**, chỉ đổi nơi đặt. Suite chuyên dụng còn
> **15 test** (T1–T10 + drive-relative + missing-file×2 + in-boundary + data-loss guard).

---

## 7. Test / build / lint / size gate (win32)

```text
npm run build                → BUILD_EXIT=0
npx tsc --noEmit             → TSC_EXIT=0
npm run lint                 → 0 errors, 47 warnings (mọi warning là max-lines của file có sẵn; file của SA4E-475 ≤ 200 dòng)
npm run lint:lines (staged)  → Gate PASSED (12 changed file(s) ≤ 200 lines)
npm run test:unit            → Test Files 1 failed | 561 passed (562); Tests 1 failed | 4517 passed | 4 skipped (4522)
```

- **Failure duy nhất**: `src/engine/map/__tests__/repo-map-service.test.ts` — perf-budget "10k files < 500 ms" (đo được ~575 ms khi máy tải nặng).
  **Không liên quan** thay đổi này, chứng minh được: (a) file **không** nằm trong staged set; (b) test import
  `engine/map/repo-map-rank.ts` — module **0 import** (thuần) ⇒ không chạm bất kỳ module đã sửa nào; (c) chạy **riêng**
  ⇒ `5 passed` **3/3 lần liên tiếp** ⇒ flake theo tải máy, không phải regression.
  (Tổng test giảm 3 so với lần đo trước vì 3 assertion trùng lặp ở mức primitive đã được gộp vào
  `real-path-containment.test.ts` để giữ file ≤ 200 dòng — coverage không giảm.)
- **4 skip** còn lại thuộc suite có sẵn (`security-fix2`, `core-tools-fix2`, `snapshot-workspace-loader`, 2 file `*.it.test.ts` cần Postgres)
  — **không** nằm trong file SA4E-475. Trước fix, 4 case symlink của chính SA4E-475 + 2 case của `engine/indexer/path-safety`
  bị **skip trên win32** ⇒ nay **chạy thật** (0 skip trong toàn bộ file của SA4E-475).

Targeted (file của SA4E-475 + **mọi** file path-security liên quan tới các module đã sửa):

```text
npx vitest run <12 file liên quan>  → Test Files 12 passed (12); Tests 137 passed (137)   (0 skipped)
npx vitest run <3 file mới>         → Test Files 3 passed (3);   Tests 47 passed (47)     (0 skipped)
```

- 12 file targeted = `sa4e-475-symlink-escape` · `real-path-containment` · `sa4e-475-file-access-boundary` ·
  `engine/indexer/path-safety` · `shared/path-safety` · `shared/multi-worktree-path-resolver` ·
  `sa4e-475-multi-root-allowlist` · `per-tool-base-dir.mem-ingest` · `per-tool-base-dir.file-tools` ·
  `per-tool-base-dir.service-tools` · `ingest-file-single-row.it` · `ingest-file-tags-fallback.it`.
- 3 file mới = `sa4e-475-symlink-escape` (15) · `real-path-containment` (23) · `sa4e-475-file-access-boundary` (9) = **47**.

---

## 8. F-2 — test gap (case bị skip trên Windows)

| Trước fix | Sau fix |
|---|---|
| `sa4e-475-file-access-boundary.test.ts` có `if (process.platform === 'win32') return;` ⇒ **case symlink không chạy** trên Windows | case symlink **tách** sang suite chuyên dụng `sa4e-475-symlink-escape.test.ts`, dùng **junction** (không cần admin) ⇒ **chạy thật** trên Windows |
| **không có** case cho nhánh rò rỉ (legacy relative) | có T1 (và T4 cho resolver) |
| `engine/indexer/__tests__/path-safety.test.ts` skip 2 case khi `fs.symlinkSync` fail (file symlink cần Developer Mode) | chuyển sang **junction thư mục** ⇒ 2 case chạy trên Windows ⇒ **0 skip** |

### 8.1 F-7 — sửa wording tài liệu (claim "symlink escapes are still rejected" **không chính xác**)

QA yêu cầu bỏ claim sai trong tài liệu epic. Claim cũ chỉ đúng với 2/4 nhánh ⇒ đã sửa **3 file**:

| File | Trước | Sau |
|---|---|---|
| `evidence/path-boundary-fix/README.md` | "Ngoài repo root / `../` / NUL byte / **symlink escape** ⇒ `PATH_REJECTED_OUTSIDE_ALLOWLIST` và **0 dòng** ghi." | tách claim symlink ra + thêm **đính chính F-7** (nhánh legacy relative **đã lọt**, AC-5 = FAIL) + dẫn tới bản fix này |
| `evidence/path-boundary-fix/ac9-live-proof.md` | "… NUL bytes and **symlink escapes are still rejected** with `PATH_REJECTED_OUTSIDE_ALLOWLIST`" | bỏ claim + thêm đính chính (proof này **không** chứng minh symlink escape bị chặn) |
| `evidence/path-boundary-fix/unit-test-output.md` | AC-4: "`../` traversal, NUL byte, **symlink escape** → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, ghi 0 dòng" | ghi rõ case symlink **bị skip trên win32** và **không** thể khẳng định từ log đó ⇒ dẫn sang suite T1–T10 |

Không sửa `documents/SA4E-475/TEST-REPORT.md` (QA-owned) và `documents/KB-RAG-PIPELINE/STATUS.json` (SM-owned).

---

## 9. F-8 — audit 7 consumer còn lại của `resolveWithinWorkspace` (KHÔNG tự mở rộng scope)

Đã **probe động** (junction thật, harness cùng loại) 4 consumer; 3 còn lại audit tĩnh (static-read):

| # | Consumer (file:line) | Loại | Kết quả probe |
|---|---|---|---|
| 1 | `engine/graph/traverse-helpers.ts:90` (`getSourceSnippet`) | READ | ❌ **ESCAPED** (đọc file ngoài ranh giới) |
| 2 | `engine/tools/code-intel-handlers.ts:71` (`handleCodeContext`) | READ | ❌ **ESCAPED** (đọc file ngoài ranh giới) |
| 3 | `engine/tools/code-intel-handlers.ts:136` (`handleStreamWriteFile`) | WRITE | ❌ **ESCAPED** (**ghi** file ngoài ranh giới) |
| 4 | `modules/security/agentshield/AgentShieldScanner.ts:50` | READ | ❌ **ESCAPED** (đọc file ngoài ranh giới) |
| 5 | `modules/utility/UtilityModule.ts:77` (`stream_write_file`) | WRITE | ⚠️ chưa probe — **cùng pattern** #3 (lexical, không realpath) |
| 6 | `server/routes/api-index-file-events.ts:124` | WRITE (watcher event) | ⚠️ chưa probe — **cùng pattern** #3 |
| 7 | `engine/tools/code-context.ts:39` (`getContext`) | READ | ⚠️ chưa probe — **cùng pattern** #1/#2 |

**Kết luận:** F-8 là **lỗ hổng thật**, nhưng **nằm ngoài ranh giới của `mem_ingest_file`** ⇒ **không** sửa trong SA4E-475
(không tự mở rộng scope). Lý do không migrate ngay:

1. 3 consumer **WRITE** tạo file **chưa tồn tại** ⇒ `realpath` fail ⇒ cần primitive khác
   (realpath của ancestor tồn tại gần nhất + separator-boundary) ⇒ **cần design mới** (SA/TA), không vá tay được.
2. Mỗi tool có **contract riêng** (message, response shape, AC) ⇒ cần test matrix riêng.
3. Đều là **tool khác** (`get_code_context`, `write_file`, `stream_write_file`, agentshield, graph traversal, file-event watcher).

⇒ **Đề xuất tách ticket: `SA4E-477` — Bug / High / security — "reject symlink/junction escape ở 7 consumer còn lại của `resolveWithinWorkspace`"**,
kèm yêu cầu: (a) primitive write-safe cho file chưa tồn tại, (b) probe matrix tương tự T1–T10 cho từng tool,
(c) không sửa `resolveWithinWorkspace` tại chỗ (giữ nguyên cho 8 consumer hiện tại).

---

## 10. File thay đổi (phạm vi SA4E-475 F-1/F-2)

```text
backend/src/shared/real-path-containment.ts                                (A)  ← choke point dùng chung
backend/src/shared/path-resolution-errors.ts                                (A)  ← message builder dùng chung
backend/src/engine/indexer/path-safety.ts                                   (M)  ← re-export (trích primitive)
backend/src/engine/indexer/__tests__/path-safety.test.ts                    (M)  ← bỏ skip trên win32
backend/src/shared/legacy-path-gate.ts                                      (M)  ← site #1
backend/src/shared/multi-worktree-path-resolver.ts                          (M)  ← site #2
backend/src/modules/memory/dispatchers/helpers.ts                           (M)  ← site #3 (đường đọc)
backend/src/modules/memory/dispatchers/crud-ingest-file.ts                 (M)  ← truyền effectiveRoot xuống đường đọc
backend/src/shared/__tests__/sa4e-475-junction-fixture.ts                   (A)
backend/src/shared/__tests__/sa4e-475-symlink-escape.test.ts                (A)  ← T1–T10
backend/src/shared/__tests__/real-path-containment.test.ts                  (A)  ← unit từng export
backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts          (M)  ← bỏ skip win32
documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/symlink-escape-fix.md (A)
documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/README.md              (M)  ← sửa wording F-7
documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md                           (M)  ← ghi chú append-only
```

> `documents/SA4E-475/TEST-REPORT.md` (QA-owned) và `documents/KB-RAG-PIPELINE/STATUS.json` (SM-owned) **không** bị sửa.
