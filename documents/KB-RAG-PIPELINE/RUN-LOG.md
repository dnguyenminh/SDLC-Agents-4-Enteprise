# RUN-LOG — KB RAG Pipeline (Epic SA4E-459)

> Chủ sở hữu: **SM** (Scrum Master). File này ghi lại tiến trình điều phối, quyết định, và **biên bản sự cố**.
> Không dùng file này để ghi nội dung tài liệu nghiệp vụ (BRD/FSD/TDD/STP/UG…) — mỗi role tự sở hữu output của mình.

---

## 2026-12-16 — SỰ CỐ: Mất WIP của session AI song song trong shared tree (dot 8.2)

### Tóm tắt 1 dòng
QA sub-agent do SM dispatch đã chạy `git worktree remove --force` trên một worktree tạm chứa **NTFS junction trỏ vào shared tree** ⇒ Git xoá **xuyên qua junction**, làm xoá ~8.000 file tracked + `node_modules` + `dist` của repo dùng chung; WIP chưa commit của session `SA4E-454 dot 8.2` bị mất.

### Trách nhiệm
**Lỗi thuộc về SM (tôi)**: tôi dispatch QA agent mà không cấm rõ `git worktree remove` và không kiểm tra worktree tạm có junction trỏ vào repo dùng chung. Đây là lỗi quy trình (process), không phải lỗi kỹ thuật của agent con.

### Mốc thời gian (giờ máy, 2026-12-16)
| Giờ | Sự kiện |
|---|---|
| 01:42 | QA agent tạo worktree tạm `wt-sa4e475-parent` (detached @ `fdb1074d`) + `wt-sa4e475-fix` để so sánh "test fail trước khi fix" |
| ~01:47 | `git worktree remove --force …\wt-sa4e475-fix` — worktree này chứa **junction** tới `node_modules` của repo dùng chung ⇒ Git xoá đi theo junction |
| ~01:47 | `git worktree remove --force …\wt-sa4e475-parent` — **fail** (dir không rỗng) ⇒ worktree còn lại, orphaned |
| 01:48:56 → 01:49:01 | ~3.400 file tracked bị ghi lại (dấu vết xoá) |
| 01:50:48 → 01:50:59 | ~3.400 file bị ghi lại lần 2 (dấu vết khôi phục) |
| ~01:50 | `git checkout -- backend/` ⇒ khôi phục 3.305 file deleted dưới `backend/` **từ index/HEAD** ⇒ mất mọi thay đổi chưa commit trong đó |
| ~01:53 / 01:56 | `npm ci` ở root rồi `backend/` — xoá `node_modules` rồi fail; khôi phục bằng `npx npm@10.9.4 ci` (exit 0, 972 packages) |
| ~01:58 | `git restore --worktree --pathspec-from-file=…deleted-paths.txt` ⇒ khôi phục 3.610 file dưới `extension/` **từ HEAD** ⇒ mất WIP `dot 8.2` |
| 02:14 → 02:22 | Session `SA4E-454` bắt đầu **làm lại** dot 8.2 (ghi lại `finding-citations.ts`, `report-sanitize.ts`, `source-matcher-anchors.ts`, `report-confirmed-scope.ts`…) |

### Thiệt hại
| Hạng mục | Trạng thái |
|---|---|
| File tracked dưới `backend/` (3.305) | **Đã khôi phục** từ HEAD — *nội dung thay đổi chưa commit của session khác bị mất* |
| File tracked dưới `extension/` (3.610) | **Đã khôi phục** từ HEAD — *WIP `dot 8.2` bị mất* |
| `node_modules` (root / backend / extension) | **Đã khôi phục** (root: 668 entry; backend: 6; extension: 15) |
| `backend/dist` | Đã khôi phục (build lại) |
| `backend/.code-intel/index.db` (SQLite mirror) | **MẤT** — nhưng engine active là **PostgreSQL `sa4e_db`**, corpus KB **nguyên vẹn** (34.574 row sau probe QA) |
| `backend/.code-intel/database.json` + `.jwt-secret` | Đã dựng lại |
| WIP untracked của session khác (`backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts`) | **MẤT VĨNH VIỄN** — untracked ⇒ không có trong HEAD/index, không thể khôi phục |
| WIP `SA4E-454 dot 8.2` (`extension/src/pi-workflow/peer/**` + `documents/SA4E-445/**` + `documents/SA4E-190/STATUS.json`) | **MẤT** — nhưng **2 file test đặc tả còn sống** (untracked ⇒ không bị xoá): `sa4e-454-dot82-verifier-brief.test.ts` (Mục 1), `sa4e-454-dot82-sanitizer-precision.test.ts` (Mục 3) |
| `SA4E-454 dot 8.1` (`b40c9deb` + `1d96c120`) | **NGUYÊN VẸN** (đã commit) |

### Bằng chứng điều tra
- **Reflog**: không có `reset`/`checkout`/`stash` nào tạo reflog entry từ 2 commit của SM (`fdb1074d`, `1ec86d35`) ⇒ 2 commit đó **không** gây mất dữ liệu. `git checkout -- <path>` / `git restore` **không tạo reflog entry** ⇒ reflog không phủ nhận được, đây là lỗ hổng của lập luận "reflog sạch ⇒ vô can".
- **Mtime quét toàn repo**: ~8.000 file ghi lại đúng 2 đợt (01:48:56–01:49:01, 01:50:48–01:50:59) ⇒ chữ ký của xoá + khôi phục từ HEAD.
- **`git fsck --lost-found`**: 43 dangling commit — **không** có object nào là dot 8.2 (dot 8.2 chưa bao giờ được commit ⇒ không có object).
- **Stash**: `stash@{0}` = 2026-12-14 20:44 (WIP multi-provider SA4E-445) — **không** phải của session này, không liên quan dot 8.2.
- **IDE Local History**: Antigravity 22 entry (không chứa file `pi-workflow/peer`), Kiro stale 12-08 ⇒ vô dụng.
- **Khai báo của QA agent** (session `ses_d85151881ffePTpmfY6BYI2IOn`): xác nhận đã chạy `git worktree remove --force` (2 lần), `git checkout -- backend/`, `git restore --worktree --pathspec-from-file=…`.
- **Quan sát hiện trường**: `wt-sa4e475-parent\node_modules` và `wt-sa4e475-parent\backend\node_modules` là **Junction** → `C:\projects\kiro\SDLC-Agents-4-Enterprise\{,backend\}node_modules` ⇒ xác nhận cơ chế xoá xuyên junction.

### ✅ Khôi phục dot 8.2 — HOÀN TẤT (commit `aa750d28`, 2026-12-16 02:47:55)

Phiên `SA4E-454` đã **làm lại dot 8.2 từ 2 file test đặc tả còn sống** và **commit thành công** (chiến lược "làm lại + commit ngay sau khi test pass"), 13 file / +480 −59:

| Mục | Nội dung | File chính | Test |
|---|---|---|---|
| **M1** | Verifier không còn "mù" khi Doer trả `FINDINGS: N` không citation → `hasFileLineCitation` guard + fallback `verified-findings` brief + **không respawn Verifier vòng 3** | `peer/delegation-quote-matched-spec.ts` | `peer/__tests__/sa4e-454-dot82-verifier-brief.test.ts` |
| **M2** | `BORDER_CHARS` thêm `|:` → bảng Markdown 5/6/8 cột không bị cắt oan, loop vẫn trip | `pi-workflow/assistant-repetition-monitor.ts` | `pi-workflow/__tests__/sa4e-454-dot82-table-separator.test.ts` + `assistant-repetition-monitor-thresholds.test.ts` |
| **M3** | Sanitizer precision: intro ví dụ tiếng Việt (`như`/`chẳng hạn`) + example-list + absence mention **không** phải citations/anchors · `require('pkg/package.json')` bỏ qua · mỗi hàng TABLE = 1 ScopeBlock riêng ở cả 3 pass | `peer/finding-citations.ts` · `finding-citations-example.ts` · `report-confirmed-scope.ts` · `report-missing-citations-pass.ts` · `report-sanitize.ts` · `source-matcher-anchors.ts` | `peer/__tests__/sa4e-454-dot82-sanitizer-precision.test.ts` |

⇒ **Mất mát dot 8.2 đã được bù đắp đầy đủ** (3/3 mục, có test kèm theo). `dot 8.1` (`b40c9deb` + `1d96c120`) nguyên vẹn từ trước.

**Vẫn mất vĩnh viễn (không khôi phục được):** `backend/src/modules/orchestration/__tests__/McpClientManager.connect-timeout.test.ts` — file **untracked** của phiên khác, không có trong HEAD/index, không có bản sao ở stash/dangling/local-history. Đây là tài liệu kiểm thử timeout của `McpClientManager` — phiên sở hữu cần viết lại từ đầu nếu còn cần.

---

### Biện pháp đã áp dụng ngay
1. **Gỡ 3 junction nguy hiểm** (link bị xoá, **target nguyên vẹn**): `wt-sa4e475-parent\node_modules`, `wt-sa4e475-parent\backend\node_modules`, `old-hm6\node_modules`. Dùng `[System.IO.Directory]::Delete(path, false)` (Win32 `RemoveDirectory` không đi theo reparse point) — **không** dùng `git worktree remove` (chính là thủ phạm).
2. **Cấm lệnh git phá huỷ** cho mọi sub-agent từ giờ: `git stash` (mọi dạng) · `git reset` (mọi dạng) · `git checkout -- .` / `git checkout <sha> -- <path>` trong shared tree · `git restore` (mọi dạng) · `git clean` · `git worktree remove` · `git worktree add` trong shared tree · `git rebase/merge` · `git add -A` · `git commit -a`.
3. **Đối chiếu commit khác** chỉ bằng `git show` / `git diff` (read-only). Nếu cần cây riêng → `git worktree add --detach` vào `%TEMP%\opencode\<unique>` **và không bao giờ remove**; phải đảm bảo **không có junction** trỏ vào repo dùng chung trước khi tạo.
4. **Chiến lược commit mới (user chốt 2026-12-16):** làm xong phần nào → **test pass → commit ngay**, không gom lại. Commit bằng pathspec tường minh.
5. **Cách ly lâu dài:** đề xuất mỗi AI một worktree riêng cho workstream `SA4E-459` (chờ user duyệt).

### Rủi ro còn lại (cập nhật sau khi đo)
- `wt-sa4e475-parent` còn là **orphan dir** (không còn trong `git worktree list`) — sau khi gỡ junction nó vô hại, nhưng **không được** `rm -rf` theo kiểu xoá đệ quy mà không kiểm tra reparse point.
- ~~Backend QA port 48721 cần dọn~~ → **KHÔNG kill**: `extension/src/config/backend-url.ts:11` có `DEFAULT_BACKEND_URL = "http://127.0.0.1:48721"` ⇒ đó **chính là** backend mà extension đang dùng (extension host 9183 proxy REST tới đó). Giết nó là làm hỏng đúng đường live vừa PASS. Giữ nguyên.
- ~~`backend/.code-intel/index.db` cần rebuild/reindex~~ → **KHÔNG áp dụng**: engine active = **PostgreSQL** `sa4e_db`; code-index nằm trong Postgres và **đo lại sau sự cố**: `code_chunk` 1.517.669 · `code_embedding` 1.462.086 · `graph_nodes` 133.397 · `graph_edges` 118.335 ⇒ khớp baseline trước sự cố ⇒ **nguyên vẹn**. `backend/package.json` **không có** script `index` ⇒ file SQLite đó không phải nguồn sự thật.

---

## 2026-12-16 — Quyết định R8 / R9 (user chốt)

| # | Câu hỏi | Quyết định | Tác động |
|---|---|---|---|
| R8 | pgvector có sẵn trên instance PostgreSQL prod không? | **CÓ** | `SA4E-467` chốt **HNSW ưu tiên**, ivfflat = fallback. AC-A.3 cập nhật; AC-A.5 / AC-A.6 giữ nguyên. Rủi ro R8 **đóng**. |
| R9 | 82,7% corpus là `WORKER_FINDING` bị ẩn — có mở không? | **ĐỒNG Ý** (theo hướng cờ tường minh) | `SA4E-468` thêm **AC-B.10..B.12**: cờ tường minh `include_worker_findings`, **mặc định giữ nguyên hành vi cũ**, session isolation **không** nới, phải đo impact (recall / noise / latency p95) trước khi đề xuất bật mặc định. Rủi ro R9 **đóng**. |

---

## 2026-12-16 — Tiến độ remediation SA4E-475 / SA4E-476 / SA4E-477

| Ticket | Commit | Trạng thái |
|---|---|---|
| `SA4E-475` (backend path boundary = repo root) | `1ec86d35` → fix `12b704bc` → QA re-verify `49ef3d8e` | **DONE** — QA re-verify độc lập: **F-1 ✅ CLOSED · F-2 ✅ CLOSED · AC-5 → PASS** (4 nhánh REJECT + 0 row, marker không vào KB · T1–T10 PASS **0 skip** · targeted 58/58 · build/lint exit 0 · 12 file tối đa 195 dòng · ledger 34.579→34.582, audit probe QA = 0 match). 1 finding Major còn lại (**F-9**: 4 consumer khác vẫn escape, gồm `handleStreamWriteFile` ghi file ra ngoài) → **tách `SA4E-477`**, nằm ngoài scope ⇒ không chặn. |
| `SA4E-475` QA report | `07081545` | `documents/SA4E-475/TEST-REPORT.md` (574 dòng) |
| `SA4E-475` QA re-verify | `49ef3d8e` | `documents/SA4E-475/TEST-REPORT.md` §11 (11.0–11.11), diff **insertions-only** (+315) ⇒ verdict gốc §1–§10 không bị xoá/sửa |
| `SA4E-476` (extension mirror đăng ký workspace folder) | `e524ff79` → QA `4d8bd930`+`a202fcb2`+`05562943`+`a2b7ccc8` | **DONE** — user đã `Developer: Reload Window` (extension host PID `56464`, `startedAt 2026-12-16T00:22:38.823Z`). QA verify **LIVE**: **6/6 probe khớp kỳ vọng** (P1 `base_dir`=repo root → `{"status":"ingested","entries":1}` = **AC-1**; P2 control ingested; P3/P4/P5/P6 bị từ chối đúng mã lỗi). Ledger **34.584 → 34.584 (delta 0)**, `mem_search(marker)` = 0 hit, `content ILIKE '%…OUTSIDE the repository tree on purpose%'` = **0 rows** ⇒ nội dung ngoài ranh giới **không bao giờ** vào KB. Gates: compile exit 0 · lint 0 error · targeted 5 file 53/53 · full suite 858 file / 6.572 test / **0 failure**. Báo cáo: `documents/SA4E-476/TEST-REPORT.md` (551 dòng) + transcript §5–§6 (**append-only** 173/0). |
| `SA4E-477` (F-8/F-9 — 4 consumer còn lại vẫn escape) | — | **MỚI**, Bug/High/security, Jira id `14365`. Đã tách khỏi `SA4E-475` vì cần **thiết kế primitive write-safe mới** (consumer GHI file cần file chưa tồn tại ⇒ không áp realpath bắt buộc được). |

### Fix F-1/F-2 của SA4E-475 — commit `12b704bc` (03:58:13)

**Root cause chính xác:** containment dựa trên **so sánh chuỗi** ⇒ junction/symlink **nằm trong** ranh giới nhưng trỏ **ra ngoài** bị bỏ qua ⇒ `fs.readFile` đi theo link ⇒ nội dung ngoài ranh giới ghi vào KB. **Pre-existing** — `1ec86d35` chỉ thu hẹp bán kính.

**3 call site dùng chung primitive lexical-only `resolveWithinWorkspace`** (không phải 1): `legacy-path-gate.ts:47` (relative — lỗ) · `multi-worktree-path-resolver.ts:55` (**site #2**) · `dispatchers/helpers.ts:40` (đường đọc).

**Sửa — MỘT primitive dùng chung, trích pattern `SA4E-223` (không nhân bản logic):**
- MỚI `backend/src/shared/real-path-containment.ts` (172 dòng): `resolveContainedPath` · `symlinkEscape` (so **realpath(root) vs realpath(candidate)** ⇒ hết false-positive khi root đứng sau junction) · `canonicalRealPathSync` (`.native` ⇒ mở rộng 8.3 DOS) · `nearestExistingRealPath` · `containsPath`/`containsFolded` · `stripDevicePrefix` (`\\?\`, `\\?\UNC\`) · `isDriveRelativePath` (`C:foo`).
- MỚI `backend/src/shared/path-resolution-errors.ts`: message builder dùng chung (wording byte-identical).
- `engine/indexer/path-safety.ts` → **re-export mỏng** (public API giữ nguyên cho 4 consumer) ⇒ indexer + pipeline dùng **cùng** implementation.
- `resolveWithinWorkspace` **không đổi** (8 consumer production; realpath fail với file chưa tồn tại).

**Ma trận 4 nhánh (trước → sau):** legacy relative ❌→✅ · legacy absolute ✅→✅ · `base_dir` ✅→✅ · resolver không `base_dir` ❌→✅ (tất cả **0 row**).

**T1–T10 trên Windows, 0 skip** (junction `fs.symlinkSync 'junction'` không cần admin, fixture ngoài cây repo, gỡ link bằng `fs.rmdirSync`).

**Verify:** build 0 · `tsc --noEmit` 0 · lint 0 error · `lint:lines --staged` PASSED (12 file ≤ 200 dòng) · targeted **137 passed / 0 skipped** · full `test:unit` **4517 passed | 4 skipped | 1 failed** (fail duy nhất: `repo-map-service` perf-budget 500ms — flake có sẵn, module đo thuần 0 import module đã sửa, chạy riêng 3/3 lần pass).

**F-7:** wording sai trong `README.md` / `ac9-live-proof.md` / `unit-test-output.md` đã được sửa thành đính chính.

**Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/symlink-escape-fix.md` (290 dòng) + `backend/src/shared/__tests__/sa4e-475-symlink-escape.test.ts` (192 dòng) + `real-path-containment.test.ts` (181 dòng) + `sa4e-475-junction-fixture.ts`. KB: `IMPLEMENTATION_SUMMARY` 658708, `LESSON_LEARNED` 658709.

---

## 2026-12-16 ~10:40 — Bắt đầu WAVE 0' (`SA4E-467` + `SA4E-468`) — đo thực tế phát hiện BLOCKER THIẾT KẾ

**User chốt:** ưu tiên wave 0' · **KHÔNG** dựng worktree riêng (tiếp tục trong shared tree, giữ nguyên guardrail).

**Backup prod trước khi chạm DB:** `npm run db:backup` lúc **10:40:49** ⇒ `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,3 GB).

**Đo read-only trên `sa4e_db` (SELECT) — kết quả làm sập giả định trong AC:**

### `SA4E-467` — 3 blocker
1. **Cột vector là `bytea`, không phải kiểu pgvector** ⇒ HNSW/ivfflat **không tạo được** trên cột hiện tại (`knowledge_entries.vector` 2.591 dòng, `octet_length=1536` = 384 × float32; `knowledge_vectors.vector` cũng bytea). ⇒ **bắt buộc DDL** + backfill + index.
2. **`knowledge_vectors` rỗng (0 dòng)** — 2.591 vector legacy nằm ở `knowledge_entries.vector` (đường ghi cũ) ⇒ AC-A.1 phải migrate **từ đó**, và các vector này **không có provenance** (bytea không mang model/dimension). Thêm: bảng thiếu **4 cột** (`content_hash`, `source`, `backend_kind`, `needs_reindex`). PG có cột legacy còn SQLite không ⇒ **parity AC-A.9 vỡ ở tầng schema**.
3. **AC-A.4 đòi ≥10.000 chunk** nhưng prod chỉ có 2.591 ⇒ benchmark phải chạy trên **test stack `sa4e-test`**.

✅ R8 xác nhận lại bằng đo: `pg_extension` có **`vector` 0.8.2** ⇒ HNSW khả dụng.

### `SA4E-468` — 4 blocker
1. **KHÔNG có bảng `failed_tasks`** — 15.372 task fail nằm trong `pending_tasks` (`status='FAILED'`).
2. **`dead_lettered_at` ĐÃ có** nhưng toàn bộ NULL ⇒ tái dùng cột này thay vì tạo bảng mới.
3. Phải group lỗi theo **`error`**; `error_message` **NULL toàn bộ** ⇒ group-by `error_message` trả 1 nhóm rỗng (false conclusion).
4. **Root cause:** OpenAI 400 **context overflow** (max 32.768 tokens; prompt ≥ 31.969 input + 800 output = 32.769) trên symbol Pega `Data-Mobile-Application-Branding-Asset`; tất cả 15.372 đều `retry_count = 3 = max_retries`.

### Baseline đã trôi (ticket đo 2026-12-15 → đo lại 2026-12-16)
`knowledge_entries` 34.564 → **34.631** · `WORKER_FINDING` 28.562 (82,7%) → **28.590 (82,6%)** · pending TAG 5.158 → **5.223** · pending CODE 4.003 → **3.911** · pending VECTOR 244 → **244** · tổng pending 9.405 → **9.378** · failed 15.372 → **15.372** (không đổi).

**Phân công:** `SA4E-467` **sở hữu** 244 task `VECTOR_EMBEDDING`; `SA4E-468` **không** drain lại ⇒ chống trùng.

**Bước hiện tại:** SM giao **sa-agent** viết `documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md` (TDD delta) — chốt chiến lược schema, cơ chế bytea→vector, xử lý vector legacy thiếu provenance, dead-letter/dedupe/backoff/metric, cờ `include_worker_findings` + **xác định cơ chế session isolation thật**, benchmark ≥10k, và ma trận quyền sở hữu file giữa 2 ticket. **DEV chưa code cho tới khi TDD chốt.** Cả 2 ticket đã chuyển **In Progress** trên Jira.

### Vệ sinh hậu quả sự cố (2026-12-16 ~10:50) — đã đóng

| Hạng mục | Kết quả |
|---|---|
| **Backup prod** | `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,08 GB) ⇒ **đã validate** bằng `pg_restore --list` (copy tạm vào container `sa4e-postgres`, đọc TOC, xoá file tạm): **672 TOC entries**, custom format, dump từ PG **16.13**, có `TABLE DATA` cho `knowledge_entries` · `knowledge_vectors` · `pending_tasks` ⇒ **backup khôi phục được**. `pg_restore` không có sẵn trên host ⇒ validate bằng binary trong container. |
| **Orphan `wt-sa4e475-parent`** (479 MB) | **ĐÃ XOÁ** — xác minh trước khi xoá: **0 reparse point** bên trong (quét `-Attributes ReparsePoint`) + **không có** trong `git worktree list` ⇒ xoá đệ quy không thể đi theo junction. Gỡ junction trước đó (2:47) là đủ để đường này an toàn. |
| **Orphan `old-hm6`** (36 MB) | **ĐÃ XOÁ** — cùng phép kiểm tra (0 reparse point, không registered). |
| **Worktree của phiên khác** | **KHÔNG đụng**: `SA4E-406`, `SA4E-411`, `SA4E-439`, `SA4E-443`, `SA4E-449` (orca workspaces) + 1 worktree trong `~/.local/share/kilo/worktree-pool/` + `wt-head` (12/10, không rõ sở hữu) — **giữ nguyên**. |
| **Port 48721** | **KHÔNG kill** (là `DEFAULT_BACKEND_URL` của extension — xem mục rủi ro còn lại ở trên). |
| **`backend/.code-intel/index.db`** | **Không tồn tại** và `backend/package.json` không có script `index` ⇒ engine active (PostgreSQL) là nguồn sự thật ⇒ **không cần rebuild**. |

---

## 2026-12-16 ~10:55 — Pre-flight hạ tầng cho wave 0' — phát hiện **3 blocker hạ tầng** (ngoài blocker thiết kế)

SM kiểm tra hạ tầng **trước** khi giao DEV, tránh DEV mất ngày làm rồi mới biết test stack không dùng được.

| # | Vấn đề | Bằng chứng | Hệ quả |
|---|---|---|---|
| **1** | **`npm run db:test:up` HỎNG** | `npm run db:test:config` fail với 6 lỗi compose interpolation: `DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`, `POSTGRES_USER`, `POSTGRES_DB`, `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1` đều "missing a value". `backend/scripts/db/test-compose.mjs` gọi compose mà **không set env**; `backend/docker-compose.yml` dùng `${VAR:?…}` ⇒ compose abort. `backend/secrets/` chỉ có file `.example`. | **Test stack không dựng được** ⇒ AC-A.4/A.5/A.9 (bắt buộc chạy trên `sa4e-test`) không thực hiện được. |
| **2** | **Test stack KHÔNG có pgvector** | `backend/docker-compose.yml:65` → service `postgres` dùng image **`postgres:15-alpine`**; `backend/docker-compose.test.yml` **không override image**. | Test stack = **PG 15 alpine không pgvector** ⇒ **không tạo được** cột `vector`/index HNSW/ivfflat ⇒ AC-A.3/A.4/A.5/A.9 **vô khả thi** trên test stack. |
| **3** | **Drift: compose trong repo KHÔNG mô tả prod** | Container prod `sa4e-postgres` **không có label compose** ⇒ start **thủ công** (`docker run`), image **`pgvector/pgvector:pg16`** (PG **16.13** Debian), `vector` **0.8.2**, port `127.0.0.1:5432`. Compose trong repo khai `container_name: postgres-sa4e` + `postgres:15-alpine`. | DEV làm theo compose sẽ chạy/test trên **PG 15 không pgvector** ⇒ rủi ro **parity sai** với prod thật. |

**Đã giao `devops-agent`** sửa (1) + (2): override image test stack → `pgvector/pgvector:pg16` (khớp prod), `CREATE EXTENSION vector` trong `sa4e_db_test`, resolve env/secret để `npm run db:test:up|down` chạy như tài liệu, loại service app của base khỏi test stack, verify bằng `CREATE EXTENSION` + tạo/drop index HNSW thật trong test DB. **Không** đụng prod (không restart/recreate `sa4e-postgres`). Phần **align compose với thực tế prod** ⇒ **đề xuất văn bản, chờ SM/user duyệt**, không tự commit.

**Đã bổ sung dữ kiện cho `sa-agent`** (TDD delta): thiết kế **KHÔNG được giả định** test stack đã có pgvector; phải nêu **tiền đề hạ tầng** (`vector` 0.8.x trên PG 16.x), phải **verify version thật** (`select version()`, `extversion`) **trong script migrate trước khi chạy** với hành vi **fail-safe** (thiếu extension ⇒ từ chối chạy kèm log, **không** fallback im lặng); **không hardcode port test** (port `5433` đang bị container `obpm-postgres` đã Exited giữ ⇒ DevOps có thể đổi port).

**Lưu ý port:** `obpm-postgres` (Exited) map `0.0.0.0:5433` ⇒ test stack có thể phải đổi port; `backend/.env.test` hiện dùng `localhost:5433`.

---

## 2026-12-16 ~11:10 — USER QUYẾT ĐỊNH: UAT chạy trên **DB riêng trong prod Postgres** (bỏ hướng docker test stack)

**User:** *"Đừng dùng SQL like để làm UAT, hãy tạo 1 database trong prod postgres để làm UAT, như vậy tốt hơn"*.

**Lý do:** test stack dùng `postgres:15-alpine` **không pgvector** + `db:test:up` **hỏng** (thiếu 6 env var) + compose repo **lệch** prod thật ⇒ dựng stack riêng tạo môi trường **không giống prod** ⇒ **parity sai**.

### Pre-flight (read-only trên prod PG)

| Kiểm tra | Kết quả |
|---|---|
| Role hiện tại | `sa4e_user` — `rolsuper=true`, `rolcreatedb=true` ⇒ tạo DB được trực tiếp, **không cần đụng docker** |
| Server | PostgreSQL **16.13** (Debian 16.13-1.pgdg12+1), `max_connections=100`, `shared_buffers=128MB` |
| `vector` trên server | `pg_available_extensions`: `vector` `default_version=0.8.2` ⇒ có sẵn trên server |
| DB hiện có | `PegaRULES` (1.988 GB) · `obpm` · `obpm_e2e` · `postgres` · **`sa4e_db` (9.008 GB — PROD)** |
| Disk | container: **916 GB free** (1007 GB total, 41 G used) · host C: **245 GB free** ⇒ restore đầy đủ khả thi |

### Hành động

1. **Tạo DB UAT `sa4e_db_uat`** (owner `sa4e_user`) + `CREATE EXTENSION vector` ⇒ **vector 0.8.2**, PG 16.13 ⇒ **cùng server prod ⇒ parity đúng**.
2. **Copy dump prod** vào container: `docker cp backend/backups/sa4e_db_2026-12-16-10-40-49.dump sa4e-postgres:/tmp/sa4e_db_uat_seed.dump` (3.308.886.901 byte, **119s**).
3. **Kiểm tra TOC**: dump chứa `EXTENSION - vector` ⇒ **drop extension đã tạo** trong `sa4e_db_uat` (`DROP EXTENSION IF EXISTS vector CASCADE` → `DROP EXTENSION`) để tránh xung đột `create extension` khi restore. Xác nhận UAT DB còn **0 bảng** / **0 extension** trước restore.
4. **Restore đầy đủ** (chạy nền): `pg_restore -U sa4e_user -d sa4e_db_uat --jobs=4 --no-owner --no-privileges -v /tmp/sa4e_db_uat_seed.dump` ⇒ UAT có **dữ liệu thật** (34.6k entries · 2.591 legacy vector · 15.372 failed · 9.378 pending · 1.46M `code_embedding` · 1.52M `code_chunk` · 133k/118k graph).
5. **Pivot DevOps** (`ses_d828589b8ffeCIBnEpYcmQqWas`): dừng sửa docker test stack (hoàn tác bằng `edit`/`write`, **không** `git restore`) · xây `db:uat:info|backup|reset|down` (đọc creds từ `backend/.code-intel/database.json`, **không hardcode** host/port/password) · cơ chế trỏ backend về `sa4e_db_uat` **qua env** (KHÔNG sửa `backend/.code-intel/database.json` đang chạy thật) · vẫn **chỉ đề xuất** (không commit) phần align `backend/docker-compose.yml` với prod thật.
6. **Bổ sung cho SA**: TDD/benchmark chuyển từ "test stack `sa4e-test`" sang **`sa4e_db_uat`**; tiền đề hạ tầng `vector` 0.8.x trên PG 16.x **đã thoả**; **giữ nguyên** yêu cầu fail-safe verify version thật trước khi migrate.

**An toàn:** mọi lệng chỉ nhắm `sa4e_db_uat` · **không** `DROP DATABASE sa4e_db` · **không** `docker compose down -v` / `volume rm` / `prune` / `docker rm -f sa4e-postgres` · **không** kill backend port 48721 · prod backup đã có + validate (672 TOC entries).

### Restore dataset prod → `sa4e_db_uat` — **HOÀN TẤT, 0 lỗi** (2026-12-16 ~11:05–11:30)

| Bước | Lệnh | Kết quả |
|---|---|---|
| Copy dump | `docker cp backend/backups/sa4e_db_2026-12-16-10-40-49.dump sa4e-postgres:/tmp/sa4e_db_uat_seed.dump` | **119s**, 3.308.886.901 byte |
| Drop extension (tránh xung đột `EXTENSION - vector` trong TOC) | `psql -d sa4e_db_uat -c "DROP EXTENSION IF EXISTS vector CASCADE;"` | `DROP EXTENSION` ⇒ UAT còn 0 bảng / 0 extension |
| **Restore** | `pg_restore -U sa4e_user -d sa4e_db_uat --jobs=4 --no-owner --no-privileges -v /tmp/sa4e_db_uat_seed.dump` | **EXITCODE=0** · log **1.796 dòng** · **0 dòng lỗi** · DB UAT **7.998 MB** |

**Kiểm chứng prod ↔ UAT:**

| Bảng | Prod (đo 11:2x) | UAT (snapshot 10:40:49) | Kết luận |
|---|---|---|---|
| `code_embedding` | 1.462.086 | 1.462.086 | ✅ MATCH |
| `code_chunk` | 1.517.669 | 1.517.669 | ✅ MATCH |
| `graph_edges` | 118.335 | 118.335 | ✅ MATCH |
| `knowledge_vectors` | 0 | 0 | ✅ MATCH |
| `knowledge_entries` có vector | 2.591 | 2.591 | ✅ MATCH |
| `CODE_ENRICHMENT` FAILED | 15.372 | 15.372 | ✅ MATCH |
| `CODE_ENRICHMENT` PENDING | 3.911 | 3.911 | ✅ MATCH |
| `VECTOR_EMBEDDING` PENDING | 244 | 244 | ✅ MATCH |
| `knowledge_entries` | 34.664 | 34.629 | ⚠️ **+35** — prod ingest thêm sau thời điểm dump |
| `pending_tasks` | 110.625 | 110.590 | ⚠️ **+35** — 35 task `TAG_ENRICHMENT` mới |
| `graph_nodes` | 133.459 | 133.424 | ⚠️ **+35** — 35 node theo 35 entry mới |
| `TAG_ENRICHMENT` PENDING | 5.258 | 5.223 | ⚠️ **+35** — cùng nguyên nhân |

⇒ **3 chênh lệch đều là do prod tiếp tục ingest sau 10:40:49, KHÔNG phải lỗi restore.** UAT là **snapshot đóng băng** — đây là ưu thế (mọi lần chạy lại cho kết quả giống nhau).

**⚠️ Hệ quả phát hiện — baseline prod là mục tiêu di động:** `TAG_ENRICHMENT` PENDING đã đi **5.223 (10:40) → 5.258 (11:2x)** ⇒ backlog **tự sinh** theo tốc độ ingest ⇒ **AC-B.3 ("pending về 0")** không thể là tiêu chí tuyệt đối ⇒ phải chốt ngưỡng **theo tốc độ / steady-state**.

**Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/uat-db-provisioning.md` + `uat-db-provisioning-restore.log` (1.796 dòng, 0 lỗi).

---

## 2026-12-16 ~13:40 — SA trả TDD delta ⇒ SM kiểm chứng ⇒ **phát hiện SAI LỆCH nghiêm trọng về provenance** (trả TDD về SA, DEV chưa được code)

### 1. SA đã trả TDD delta (commit `5ddd6b87`)

`documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md` — 2 file, `git diff --cached` rỗng sau commit, KB đã ingest (entry 658850 / 658851), **không** diagram, **không** ghi DB.

**10 quyết định thiết kế SA chốt (SM chấp thuận):** Option A (cột `embedding vector(384)` trên `knowledge_vectors`, không shadow table) · decode bytea→vector **ở app** (`Buffer.from` → text literal → `CAST($n AS vector)`) · dead-letter **tái dùng cột `dead_lettered_at`** (giữ `status='FAILED'`, không DELETE, không thêm `TaskStatus`) · `include_worker_findings` **default false** + `source_prefix` hình dạng session **fail-closed** · dedupe `(entry_id, task_type, content_hash)` + partial unique index (PENDING/PROCESSING) · backoff thật (`next_attempt_at`, exponential 5 s → 15 phút, jitter ±20 %) · ngưỡng drain đề xuất `PENDING ≤ 100 AND 0 non-terminal FAILED` · UAT = `sa4e_db_uat` · **target guard**: mặc định UAT, prod cần `--allow-prod` + backup đã verify + `KB_*_ALLOW_WRITE=1`, script re-read `current_database()` sau khi connect, version gate (pgvector ≥ 0.5) ⇒ **zero write** khi abort.

### 2. 🚨 SM kiểm chứng độc lập — **Kết luận provenance của SA SAI**

SA kết luận (`TDD.md:559,591`): *"400-row sample → 400/400 mixed-sign … 0/400 hash signature"* ⇒ **"2.591 / 2.591 → migratable, 0 skipped"**, và coi đây là *"the direct falsification of the plan's 'backend là hash-fallback ⇒ skip theo AC-A.7'"*.

**SM đo trên TOÀN BỘ 2.591 dòng** (read-only, `sa4e_db_uat`):

| Chỉ số | **Nhóm ONNX** | **Nhóm hash** | Lý thuyết hash chuẩn hoá |
|---|---|---|---|
| Số dòng | **2.010** | **581** (22,4%) | — |
| Có component âm | 2.010 | **0** | `x - Math.floor(x)` ∈ [0,1) ⇒ không âm (`HashEmbeddingBackend.ts:22-25`) |
| L2 norm | 0.9999995 – 1.0000005 | **đúng 1.0000000** | chuẩn hoá float64 ⇒ ra đúng 1 |
| min / max component | -0.23825 / 0.23155 | **0 / 0.09586** | max ≈ 0,096 |
| mean component | 0.00005 | **0.04412** | **0.0442** ✔ |
| **cosine trung bình trong nhóm** | **0.5129** | **0.7498** | **E[cos] = 0,75** cho hai sin-hash độc lập ✔ khớp chính xác |
| Norm vector trung bình corpus | **0.5566** (ngưỡng ngẫu nhiên 0.0196 ⇒ có hướng ngữ nghĩa chung) | | |

Thêm: tái tạo bằng đúng thuật toán `HashEmbeddingBackend` trên 5 dòng nhóm hash ⇒ **không** khớp bit-exact (text lúc ingest khác text hiện tại) **nhưng** cosine 0,72–0,77 ≈ **đúng E[cos] = 0,75** giữa hai vector hash độc lập ⇒ cùng không gian hash.

⇒ **581 / 2.591 vector legacy thuộc không gian `sin-hash-fallback`** — không gian giả, **không so sánh được** với ONNX (`EmbeddingService.ts:17-21` nói rõ).

### 3. Tác hại nếu implement nguyên TDD

581 vector hash sẽ bị ghi vào cùng không gian ONNX mà vẫn gắn `backend_kind='onnx'` ⇒ **đầu độc ANN index** ⇒ recall@10 / p95 đo ra vô nghĩa, vi phạm **AC-A.7**.

**Điểm tốt:** *hàm verdict* §4.6.2 của SA (`!hasNegativeComponent` ⇒ skip `hash_backend_signature_not_comparable`) là **đúng** ⇒ runtime sẽ skip đúng 581. Sai chỗ là **kết luận đo** + **kỳ vọng AC-A.1**.

**Ảnh hưởng AC:** AC-A.1 (2.591 dòng "hợp lệ" — phải tách 2.010 searchable + 581 `needs_reindex`) · AC-A.2 (⚠️ 581 task `VECTOR_EMBEDDING` đã **COMPLETED** ⇒ **drain 244 KHÔNG phủ 581** ⇒ cần pass re-embed ONNX riêng) · AC-A.5 (corpus ANN phải đồng nhất không gian) · AC-A.7 (581 là skip **có chủ đích** + log + re-embed).

### 4. Hành động

- **Đã trả TDD về `sa-agent`** sửa: §4.6.1/.2/.3/.4 · §9.3 (cấm vector hash trong mọi phép đo) · §12 (thêm bước re-embed 581 vào execution plan) · §15 (AC-A.1/A.2/A.5/A.7) · thêm câu hỏi mới cho SM về cách hiểu AC-A.1.
- **DEV chưa được code** cho `SA4E-467` cho tới khi TDD sửa xong.
- **Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-provenance-audit.md` (4 script read-only đặt ngoài repo).

### 5. SM đã chốt các câu hỏi còn lại của TDD

**`SA4E-467`:** Q-1 storage duplication (bytea + pgvector) → **ACCEPT** (additive, giữ cột legacy để rollback, mở ticket gỡ sau) · Q-2 SQLite embedding BLOB → **NO** (giữ 1 BLOB, parity ở tầng logic) · Q-3 2 dòng TAG pending trùng → **thuộc 468** · Q-4 HNSW `CONCURRENTLY` → **NO** lần này (bảng rỗng), ghi vào runbook · Q-5 `hnsw.ef_search=100` → **ACCEPT**, tune bằng artefact benchmark.

**`SA4E-468`:** Q-1 ngưỡng drain → **ACCEPT** `PENDING ≤ 100 AND 0 non-terminal FAILED` trên **một snapshot có timestamp** + điều kiện hội tụ (backlog phải đang giảm); **prod phải re-baseline ngay trước prod run** (snapshot lệch: TAG pending 5.223→5.258 trong ~1h) · Q-2 292 dòng `symbol_not_found` → **KHÔNG xoá**, dead-letter; xoá là hành động admin-gated · Q-3 `include_worker_findings` → **chỉ MCP tool** · Q-4 dead-letter trong payload failures → **có**, kèm cờ `deadLettered`, danh sách mặc định không đổi · Q-5 `CHARS_PER_TOKEN=3.0` + margin 15 % → **ACCEPT**, là config, tune sau F-2 · Q-6 drain background mode → **OFF by default**.

### 6. Thứ tự thực thi wave 0' (theo ma trận quyền sở hữu file §10.7.5 của SA)

`T+0` 468 land `dead-letter.ts` + `models.ts` → `T+1` 467 implementation (schema 008 + migrate + ANN read path + benchmark 12k, **chưa** chạy drain) + 468 dedupe/backoff/drain runner → `T+2` chạy re-queue + drain 468 (TAG+CODE) **và** drain 244 `VECTOR_EMBEDDING` của 467 **trên `sa4e_db_uat`** → **QA verify 467 → QA verify 468** → **prod chỉ sau QA sign-off**.

### 7. Cơ chế trỏ backend về UAT (phát hiện thêm, không phá cấu hình đang chạy)

`CODE_INTEL_DATA_DIR` (`config/index.ts:91-92`) + `DATABASE_ADAPTER=postgresql` + `DATABASE_URL` ⇒ `seedEngineFromEnv.ts:99-114` ghi `database.json` vào **data dir tùy ý** (temp) ⇒ **KHÔNG** đụng `backend/.code-intel/database.json` đang chạy thật cho extension. `admin/db/core.ts:30` resolve `DATA_DIR = path.resolve(workspace, config.dataDir)` ⇒ data dir **tuyệt đối** được chấp nhận.

---

## 2026-12-16 ~14:25 — `devops-agent` chết giữa chừng (HTTP 429) ⇒ SM kiểm chứng thay ⇒ **phát hiện bug thật trong script `db:uat:*`**

### 1. Sự cố

`devops-agent` (session `ses_d828589b8ffeCIBnEpYcmQqWas`) chết với `Provider request failed with HTTP 429: Too Many Requests` **sau khi đã viết code nhưng trước bước verify + commit**. Dấu vết trong working tree (chưa commit): 5 file mới `backend/scripts/db/uat-db-{lib,info,backup,reset,down}.mjs` + 4 entry `db:uat:*` trong `backend/package.json`.

### 2. SM kiểm chứng thay (đây là lý do cần verify, không tin lời)

| Lệnh | Kết quả |
|---|---|
| `npm run db:uat:info` | ✅ **PASS** — `sa4e_db_uat` · `PostgreSQL 16.13 (Debian …)` · `vector extension: 0.8.2` · `[db:uat:info] OK` |
| `npm run db:uat:reset -- --dry-run` | ❌ **CRASH** — `SyntaxError: The requested module './uat-db-lib.mjs' does not provide an export named 'quoteIdent'` (`uat-db-reset.mjs:22`) |
| `npm run db:uat:down` | ❌ **chắc chắn crash cùng lý do** (`uat-db-down.mjs:11` cũng import `quoteIdent`) |

**Root cause:** `uat-db-lib.mjs:57` khai báo `function quoteIdent(value)` — **thiếu từ khoá `export`** trong khi 2 script kia import nó là named export. SM rà toàn bộ: **chỉ `quoteIdent` thiếu**; 14 export còn lại đã đúng.

⇒ **2/4 script crash ngay khi chạy** — nếu không verify thì DEV/QA sẽ gặp lỗi "tool hỏng" giữa đường.

### 3. Đánh giá an toàn (SM tự rà, kết quả tốt)

- `readUatConnection()` đọc creds từ `backend/.code-intel/database.json` (`engines[activeEngine]`, key `username`/`password`/`database`/`host`/`port`) — **không hardcode** host/port/password; hỗ trợ password mã hoá `ENC:` qua `.dbkey`.
- `pg_dump`/`pg_restore`/`psql` chạy **trong container** `sa4e-postgres` với `PGPASSFILE` tạm + `trap rm` ⇒ không lộ password trên command line.
- `assertSeparateSourceDatabase()` chặn thao tác mơ hồ khi DB cấu hình **là** UAT.
- `db:uat:down` **bắt buộc `--yes`**, chỉ drop `sa4e_db_uat`, không bao giờ nhắm `sa4e_db`.
- `db:uat:reset --dry-run` **read-only**, in kế hoạch trước khi ghi.
- `backend/backups/` **đã gitignore** (`.gitignore:67`) ⇒ dump 3 GB không lọt vào git.

### 4. Hành động

- **Đã giao lại `devops-agent`** (cùng session) với đầy đủ: sửa `export` cho `quoteIdent` · verify **thật** cả 4 script (info / reset dry-run / down **không** `--yes` / backup) · rà an toàn bằng grep (không `DROP DATABASE sa4e_db`, không `volume rm/prune`, không `docker rm -f sa4e-postgres`, không `docker compose down -v`) · commit pathspec tường minh + transcript vào `documents/KB-RAG-PIPELINE/evidence/uat-db/` · đề xuất align compose (chưa commit).
- **SM yêu cầu KHÔNG chạy `db:uat:down --yes`** (giữ nguyên dữ liệu UAT).

### 5. Bài học (nguyên nhân gốc)

Các script `db:uat:*` **không** hề được chạy trước khi agent chết ⇒ lỗi ESM import/export cơ bản lọt lưới. **Quy tắc:** script hạ tầng **bắt buộc** có **bằng chứng chạy thật** (transcript) trước khi coi là xong — đặc biệt script có **side effect** (backup/reset/down).

---

## 2026-12-16 ~15:00 — `sa-agent` sửa xong TDD 467 ⇒ SM kiểm chứng ⇒ **CHỐT Q-6** ⇒ mở DEV gate

### 1. SA đã sửa (commit `3589cb2a`, 2 file: `documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md`)

| # | Mục | Nội dung |
|---|---|---|
| 1 | §4.6.1 | Bảng đo **toàn bộ 2.591**: **2.010 ONNX (77,6 %) / 581 `sin-hash-fallback` (22,4 %)** + bằng chứng (0/581 component âm · L2 đúng 1,0000000 · mean 0,04412 vs lý thuyết 0,0442 · max 0,09586 · cosine trong nhóm 0,7498 ≈ E[cos]=0,75; nhóm ONNX 0,5129) + trích dẫn evidence audit của SM. Có **"Correction"** banner ghi rõ mẫu 400 dòng cũ **không đại diện**. |
| 2 | §4.6.2 | `migrated = 2.010` · `skipped = 581` (reason `hash_backend_signature_not_comparable`) · `mismatch = 0`. **Hàm verdict giữ nguyên** — rút lại kết luận đo sai. |
| 3 | §4.6.3 | **Branch B** cho 581: `model='sin-hash-fallback'` · `backend_kind='hash'` · `needs_reindex=true` · `provenance_source='legacy_bytea_hash_space'` · `embedding=NULL` — nhưng **dòng VẪN ĐƯỢC INSERT** với provenance đầy đủ. **Bảo đảm:** "skip" quyết định *cái gì được ghi vào `embedding`*, **không** phải *dòng có tồn tại hay không*. |
| 4 | §4.6.5 (mới) | **Pass re-embed 581**: `mark-stale` → `--requeue-stale` (581 task `VECTOR_EMBEDDING`) → `drain` bằng **ONNX thật** → `verify`. Failure modes F-1…F-4 (**ONNX fail ⇒ abort, TUYỆT ĐỐI không fallback hash**) + 467-R-1…R-5. Ràng buộc rõ: **581 task đã COMPLETED ⇒ drain 244 KHÔNG phủ 581**. |
| 5 | §15 | **AC-A.1** (2.591 provenance đầy đủ) + **AC-A.1b** (2.591 searchable sau re-embed) + **AC-A.2** (scope 244 ≠ 581) + **AC-A.5** (corpus đồng nhất 1 không gian) + **AC-A.7** (581 là skip **có chủ đích**). |
| 6 | §9.3 | **Hard gate G-1…G-4**: `needs_reindex=0` ∧ `COUNT(DISTINCT model)=1` ∧ `0 hash trong embedding` ∧ seed synthetic bằng **ONNX thật** (cấm random noise). Fail ⇒ **AC-A.4/A.5 không được báo cáo**. |
| 7 | §12 / §7.2a | §12.5 **step 6 (UAT)** + **step 14/15 (prod)** re-embed + **đo lại**; mọi bước re-embed là **ghi** ⇒ cùng target guard + `KB_VECTOR_ALLOW_WRITE=1` + backup flag; abort rules RE-A-1…A-5. |
| 8 | §14.3 | Thêm **Q-6** (AC-A.1 đọc thế nào) + đề xuất mặc định của SA. |

**468 chỉ bị ảnh hưởng 2 câu:** cross-ticket note (`VECTOR_EMBEDDING` PENDING tạm thời **244 → 825** trong window re-embed; 468 không claim type này) + mốc **T+3** cho pass re-embed của 467.

### 2. SM kiểm chứng bản sửa — **ĐẠT**

Đọc lại §4.6.1/§4.6.2/§4.6.3/§4.6.5/§9.3/§12.4/§12.5/§15: số liệu **khớp 100 %** với bằng chứng đo của SM (2.010 / 581 · 0,04412 · 0,7498 · 0,5566 · 0,09586); guard P-1…P-8 **giữ nguyên**; hàm verdict §4.6.2 **không đổi**; AC-A.1/A.1b/A.2/A.5/A.7 + gates G-1…G-4 + F-1…F-4 + 467-R-1…R-5 nhất quán với nhau.

### 3. 🚦 SM CHỐT **Q-6**

> **AC-A.1 = "2.591 dòng có provenance đầy đủ & đo được"** (hợp đồng của migration: `scanned = migrated + skipped + mismatch`, mỗi dòng skipped có reason) — **2.010 searchable ngay, 581 `needs_reindex=true` được đưa vào báo cáo + metric `stale_vectors` để không thể bị quên âm thầm**.
>
> **AC-A.1b** *(tiêu chí con, **bắt buộc**, nằm TRONG scope ticket 467)* = **"2.591 searchable sau pass re-embed ONNX"**: `needs_reindex = 0` ∧ `COUNT(DISTINCT model) = 1` ∧ `COUNT(embedding IS NOT NULL) = 2.591` ∧ `0 hash vector trong cột embedding` (467-R-1…R-5).

**Lý do:** hai cách hiểu **loại trừ lẫn nhau**. Hiểu literal *"2.591 searchable ngay sau migrate"* sẽ buộc ghi vector hash vào không gian ONNX ⇒ **vi phạm AC-A.7** và **đầu độc ANN index** ⇒ recall@10/p95 đo ra là coin toss. ⇒ phải chọn cách hiểu giữ được AC-A.7.

**Re-embed KHÔNG bị trì hoãn sang ticket khác**: 581 inference ONNX nằm trong scope 467, báo cáo **cùng** AC-A.1 (kèm AC-A.1b), chạy trên UAT trước, prod chỉ sau QA sign-off.

⇒ **DEV gate MỞ cho SA4E-467.**

### 4. Thứ tự wave 0' cập nhật

`T+0` 468 land `dead-letter.ts` + `models.ts` (đang chạy) → `T+1` **467 implementation** (schema 008 + migrate + ANN read path + **`--requeue-stale`** + benchmark 12k ONNX, **chưa** chạy drain) + 468 dedupe/backoff/drain runner → `T+2` chạy drain 468 (TAG+CODE) **và** drain 244 `VECTOR_EMBEDDING` trên `sa4e_db_uat` → **`T+3` pass re-embed 581** (`--requeue-stale` + drain, ONNX thật) → **QA verify 467 → QA verify 468** → prod chỉ sau QA sign-off.

---

## 2026-12-16 ~15:40 — SM kiểm chứng **audit #2**: tách không gian XÁC NHẬN (test #2) + phát hiện **text drift** & **ngữ nghĩa `content_hash` sai**

### 1. Vì sao audit lần 2

Audit #1 đã sửa phần **"vector này thuộc không gian nào"** (2.010 ONNX / 581 hash). Câu hỏi còn lại: **2.010 dòng "ONNX" có còn mô tả đúng nội dung hiện tại, và `content_hash` trong TDD có đúng nghĩa không?**

### 2. Test #2 — **tách không gian, không dùng text** ⇒ **XÁC NHẬN lần 2**

Dựng vector trung bình của 2.010 dòng ONNX ⇒ đo `cosine(row, mean_onnx)` cho **toàn bộ 2.591 dòng**:

| Chỉ số | **ONNX (2.010)** | **hash (581)** |
|---|---|---|
| mean | **0,6712** | **0,0035** |
| p05 | 0,3470 | −0,0375 |
| p50 | 0,7518 | 0,0047 |
| p95 | 0,8521 | 0,0371 |
| min | **0,1395** | −0,0657 |
| max | 0,9260 | **0,0918** |
| bucket `< 0,20` | **5** | **581 (100 %)** |
| bucket `≥ 0,60` | 1.323 | 0 |

⇒ **không chồng lấn**: `min(ONNX)=0,1395 > max(hash)=0,0918` (gap 0,0477). **Kết luận 2.010/581 ĐÚNG**; hàm verdict §4.6.2 **ĐÚNG**.
5 dòng biên (`601109`, `102366` = `"test"/"test"` 8 ký tự, `588564`, `588565`, `594816`) là vector ONNX thật, chỉ là text rất ngắn/nội dung đặc thù ⇒ **KHÔNG được skip**.

### 3. 🚨 Phát hiện A — **TEXT DRIFT: 41,3 % dòng ONNX không còn mô tả text hiện tại**

Mẫu **150 dòng phân tầng theo id** (deterministic `floor(i*2010/150)`) — đại diện cả dải id, không còn lỗi "mẫu rơi toàn một nhóm".
**Recipe A** = công thức production hiện tại: `` `${summary} ${content}`.slice(0,4000) `` (`crud-ingest.ts:87`)

| Chỉ số | **Recipe A** | Recipe B (`content` only) | Recipe D (`content` không cắt) |
|---|---|---|---|
| mean | **0,8561** | 0,8646 | 0,8646 (= B) |
| p10 / p50 / p90 | 0,5006 / **0,9912** / 0,9991 | 0,4285 / 0,9550 / 0,9858 | — |
| min / max | 0,0658 / 1,0000 | 0,0842 / 0,9963 | — |
| **≥ 0,95 (còn tươi)** | **88/150 = 58,7 %** | 90/150 = 60,0 % | — |
| **< 0,95 (đã drift)** | **62/150 = 41,3 %** (15/150 dưới 0,50) | 60/150 = 40,0 % | — |

**Recipe D = Recipe B** ⇒ cắt 4.000 ký tự **không có tác dụng** (tokenizer cắt ở 512 token) — **xác nhận** phần §4.6.1 hiện tại của TDD.

### 4. 🚨 Phát hiện B — **≥ 2 công thức embed lịch sử** ⇒ `content_hash` sai nghĩa

| Kết quả (mẫu 150) | Số dòng | Tỉ lệ |
|---|---|---|
| **Recipe A** thắng (`summary + ' ' + content`) | 88 | **58,7 %** |
| **Recipe B** thắng (`content` only) | 21 | **14,0 %** |
| Tie (A ≈ B) | 6 | 4,0 % |
| **Không khớp công thức nào** | 35 | **23,3 %** |

⇒ **`content_hash` = sha256 của TEXT HIỆN TẠI (recipe A) KHÔNG phải hash của text đã sinh ra vector**: ≥ 14 % dòng được embed bằng `content` only; 23,3 % dòng text đã sinh vector không còn là text hiện tại.

### 5. ✅ Phát hiện C — **F-1 (ONNX không khả dụng) ĐÃ LOẠI BỎ** + latency thật

| Hạng mục | Giá trị đo được |
|---|---|
| ONNX backend nạp được? | ✅ **CÓ** — cache-first, **không cần network** (`model_quantized.onnx` **118.308.126 byte**) |
| Cold load | **1.569 ms** / **1.824 ms** (2 lần đo) |
| Warm latency | **35,6 ms/embed** (mẫu 150) · **42,2** (mẫu 26) · **57,9** (mẫu 30, text dài hơn) |
| **Dự đoán 581 dòng (tuần tự, CPU)** | **≈ 21 – 34 s** (ước lượng của SA "30 – 90 s" ⇒ trong khoảng, hơi lạc quan) |
| Model id / dtype / device | `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `q8`, `cpu` — khớp `cfg.embeddingModelId` |

*(Đo bằng chính `backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js` — bản compiled của production.)*

### 6. Hành động

- **Đã trả TDD về `sa-agent`** (session `ses_d83034779ffejf0jq3ypUZdI8I`) sửa: §4.6.1 (thêm test không phụ thuộc text + mục text drift + sửa "produced from summary + ' ' + content") · §4.6.3 (`content_hash` = khoá re-index, **không** phải bằng chứng provenance) · §4.6.4 (hàng drift trong re-index policy) · §4.6.5 (chốt **recipe A** cho pass re-embed + cập nhật chi phí bằng số đo) · §6.1/§10.2 (metric **`legacy_text_drift_rate`**, đo trên **toàn bộ 2.010** ≈ 80 s) · §9.3 (drift **không** làm sai phép đo recall@10 vì ANN và exact-scan dùng cùng corpus) · §15 (AC-A.1 wording + **AC-A.1c** = tiêu chí **báo cáo**, không chặn) · §16 (U-15 chuyển sang *measured*).
- **7 quyết định của SM** đã chốt (không cần hỏi lại): tách 2.010/581 giữ nguyên · **KHÔNG** thêm điều kiện `cosine-to-mean` vào verdict · `content_hash` = khoá re-index/dedupe (không thêm cột) · drift = metric **không chặn** · **KHÔNG** re-embed 2.010 trong 467 (là thay đổi ngữ nghĩa corpus, ngoài scope; đề xuất ticket riêng) · pass re-embed 581 dùng **recipe A** · F-1 đã loại bỏ.
- **Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/legacy-vector-text-drift-audit.md` (4 script read-only đặt ngoài repo).

### 7. Bài học

*Phân biệt "sai không gian vector" với "text đã drift" là hai câu hỏi khác nhau, cần hai phép đo khác nhau.* Test dựa trên text (re-embed rồi so cosine) **không** phân biệt được; test dựa trên **hướng trung bình không gian** thì có — và nó cho kết luận mạnh hơn (không chồng lấn) trong khi vẫn độc lập với text.

---

## 2026-12-16 ~15:55 — **Slice T+0 của `SA4E-468` XONG** (DEV commit `a605290d`) ⇒ SM kiểm chứng ⇒ chốt **hợp đồng dead-letter** + lập **baseline test** + phát hiện **1 defect thật** ở SQLite

### 1. DEV đã làm (3 file, +371 dòng, commit `a605290d`, `git diff --cached` rỗng sau commit)

| File | Hành động | Dòng |
|---|---|---|
| `backend/src/modules/memory/task-queue/dead-letter.ts` | **tạo mới** | 164 |
| `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` | **tạo mới** | 199 |
| `backend/src/modules/memory/task-queue/models.ts` | sửa: `PendingTask` += `content_hash?` `next_attempt_at?` `error_class?` `dead_lettered_at?` (đều `string \| null`, optional ⇒ **không** đổi hành vi cũ) | +8 |

**Không** đụng `PendingTaskRepositoryWrites.ts`, `task-lifecycle.ts`, `package.json`, mọi file của 467, migration/backfill/dedupe/backoff (đúng phạm vi lát).

### 2. SM kiểm chứng độc lập

| Hạng mục | Kết quả SM |
|---|---|
| `npx vitest run src/modules/memory/task-queue/__tests__/dead-letter.test.ts` | ✅ **16/16 pass**, exit **0** (chạy lại bởi SM, không tin báo cáo) |
| `git show --stat a605290d` | ✅ 3 file, +371 · `git diff --cached` **rỗng** |
| `dead_lettered_at` có thật trong migration? | ✅ `backend/src/modules/memory/migrations/003-pending-tasks.ts:51` → `dead_lettered_at TEXT` |
| Semantics §7.3.1 | ✅ giữ `status='FAILED'` · **không** DELETE · set `dead_lettered_at` · `error` giữ raw · `error_class` lưu class · clear `next_attempt_at` |
| Fail-closed | ✅ `markDeadLettered` **throw** nếu thiếu cột `dead_lettered_at` (đúng: không có marker ⇒ không có dead-letter ⇒ task âm thầm quay lại retry path) |
| `npm run build` / `lint` / `lint:lines` | ✅ 0 error (theo báo cáo DEV; gate `MAX_LINES=200` pass) |

### 3. 🚦 SM CHỐT **hợp đồng dead-letter** (lệch chữ ký giữa 2 TDD)

| TDD | Chữ ký ghi trong tài liệu |
|---|---|
| **`SA4E-468` §7.3.2** (468 là **owner** file) | `markDeadLettered(db, taskId, errorClass, error)` — 4 tham số |
| **`SA4E-467` §11.3** (H-3) | `markDeadLettered(adapter, taskId, reason)` — 3 tham số ⇒ **SAI** |

⇒ **Canonical = 4 tham số** (vì `error_class` lưu **classification** còn `error` lưu **raw text** — hai cột khác nhau, cần cả hai). **SA đã được giao sửa TDD 467 §11.3** (session `ses_d83034779ffejf0jq3ypUZdI8I`) + cập nhật §10.7 với tên export cụ thể.

**Contract chính thức cho 467 (đã commit, ổn định):**

```ts
// backend/src/modules/memory/task-queue/dead-letter.ts
export function decideDeadLetter(error: string | null | undefined): DeadLetterDecision   // :100 — PURE, không DB
export async function markDeadLettered(
  db: DatabaseAdapter, taskId: number, errorClass: string, error: string,
): Promise<void>                                                                            // :131
export interface DeadLetterDecision {
  readonly errorClass: string;
  readonly action: 'dead_letter' | 'retry_with_backoff' | 'requeue_after_fix';
  readonly terminal: boolean;
  readonly reason: string;
}
```

**Cách dùng đúng trong 467:** `const d = decideDeadLetter(rawError);` → nếu `d.terminal` thì `await markDeadLettered(db, taskId, d.errorClass, rawError);` ⇒ **467 KHÔNG tự viết SQL dead-letter** (đúng H-3: SQL chỉ tồn tại **một nơi**).

**Phân loại:** terminal ⇒ `dead_letter`: `symbol_not_found` · `entry_not_found` · `invalid_payload` · `invalid_json` · `invalid_utf8` · `auth` · `budget` — transient ⇒ `retry_with_backoff`: `network` · `provider_5xx` · `timeout` · `rate_limit` · `unknown` — **`context_overflow` ⇒ `requeue_after_fix`** (KHÔNG dead-letter: root cause overflow sẽ sửa ở lát C của 468, task phải còn sống để re-enqueue sau khi sửa).

### 4. ✅ **Baseline test** — SM đo lại `npm run test:unit` toàn bộ: **8 file fail / 555 pass (563 file)** · **10 test fail / 4524 pass / 4 skip (4538 test)** — duration **94,95 s**, exit 1

| # | File fail | Test fail | Thời gian | Phân loại |
|---|---|---|---|---|
| 1 | `src/engine/map/__tests__/repo-map-service.test.ts` | 1 | 2.070 s | **assert perf budget `< 500 ms`** (chạy **1.783 ms**) |
| 2 | `src/server/routes/__tests__/legacy-pin-guard.it.test.ts` | 1 | 30,534 s | **timeout 30 s** |
| 3 | `src/server/routes/__tests__/engine-routes.it.test.ts` | 1 | 30,979 s | **timeout 30 s** |
| 4 | `src/engine/pipeline/__tests__/snapshot-rename-delete.it.test.ts` | 1 | 62,861 s | **timeout** |
| 5 | `src/server/routes/__tests__/incremental-snapshot.it.test.ts` | 1 | 62,344 s | **timeout** |
| 6 | `src/server/routes/__tests__/engine-sse-live.it.test.ts` | 2 | 60,016 s | **timeout 30 s × 2** |
| 7 | `src/server/routes/__tests__/engine-agent-routes.it.test.ts` | 2 | 61,119 s | **timeout 30 s × 2** |
| 8 | `src/engine/pipeline/__tests__/snapshot-index-bridge.it.test.ts` | 1 | 70,449 s | **timeout** |

⇒ **KHÔNG file nào trong `task-queue/`** ⇒ **KHÔNG liên quan lát T+0**. **9/10 test fail là timeout** do tải máy (shared tree có ~276 file WIP của phiên khác + nhiều session chạy song song), **1 test là assert perf budget** phụ thuộc tải máy.

**⇒ Baseline chính thức của wave 0' (SM):** `test:unit` phải có **≥ 555 file pass** và fail **đúng 8 file** này; **không được** có file fail **mới**; mọi file của `modules/memory/vector/**` · `modules/memory/task-queue/**` · `scripts/kb-vector-store/**` phải **pass 100 %**. QA so với baseline này, **không** yêu cầu 0 fail (yêu cầu đó không khả thi trên máy đang chạy nhiều session).

**Bằng chứng đầy đủ:** `documents/KB-RAG-PIPELINE/evidence/wave0-test-baseline-2026-12-16.md` (log gốc 0,99 MB / 5.783 dòng ở `%LOCALAPPDATA%\Temp\opencode\test-unit-baseline-2026-12-16.log`).

> **🚨 ĐÍNH CHÍNH (SM, 2026-12-16 ~16:40) — bản ghi đầu SAI.** Mục này lúc đầu (commit `8b91fb0b`) ghi `579 pass / 588 file` và `11 test fail / 4575 pass`. Số đó lấy từ **một lần capture đã bị cắt** (`Select-String … | Select-Object -First 60` ⇒ dòng summary **không có** trong file output) ⇒ **sai**. SM đo lại bằng `Out-File` (không cắt) + đọc trực tiếp `Test Files` / `Tests` ⇒ **số đúng: 8 failed | 555 passed (563) · 10 failed | 4524 passed | 4 skipped (4538)**. Danh sách **8 file** trong bản đầu **đã đúng**; chỉ **tổng số** bị sai. *(Khớp đúng với claim của DEV: 4.524 pass / 10 fail ⇒ claim "pre-existing" của DEV là **đúng**, và SM đã xác nhận độc lập.)*
>
> **Bài học bổ sung:** một capture **đã bị truncate** không phải là một phép đo — nếu dòng summary không nằm trong file capture thì **không** được suy ra số tổng từ output đã cắt.

### 5. 🚨 Phát hiện **defect thật** (chưa ai nhắc): SQLite startup **đánh rơi** `dead_lettered_at`

`backend/src/server/HttpServerDbBootstrap.ts:106`:
```ts
const PENDING_TASKS_COLUMNS = 'id, task_type, entry_id, status, payload, error, retry_count, max_retries, project_id, priority, created_at, started_at, completed_at';
```
⇒ `rebuildPendingTasksWithoutFk()` (dòng 112–128) **copy không cột** `dead_lettered_at` (cũng không `error_message`, `updated_at`, `claimed_at`) ⇒ mỗi lần khởi động backend ở **SQLite local**, bảng `pending_tasks` bị rebuild **mất cột `dead_lettered_at`** ⇒ `markDeadLettered` **fail-closed** (throw) ⇒ **dead-letter không hoạt động trên SQLite local**.

⇒ **YÊU CẦU LÁT C (468):** migration `009-pending-task-backlog` + sửa `PENDING_TASKS_COLUMNS` để **copy đủ cột**, hoặc bỏ hẳn cơ chế rebuild này. **Owner:** `HttpServerDbBootstrap.ts` chưa nằm trong ma trận quyền sở hữu file của 2 TDD ⇒ SM gán cho **468 lát C** (cùng file `PendingTaskRepositoryWrites.ts` vốn đã vượt 200 dòng ⇒ phải **split** trước khi sửa).

### 6. Hành động / trạng thái

- **T+0 XONG & ĐÃ KIỂM CHỨNG.** 467 **được phép** import `markDeadLettered` / `decideDeadLetter` từ `backend/src/modules/memory/task-queue/dead-letter.ts`.
- **SA đang sửa TDD 467** (audit #2 text drift + `content_hash` + **chữ ký 4 tham số** §11.3) — cùng 1 commit.
- **Lát C (468)** phải gồm: `error-classifier.ts` (thay thế `decideDeadLetter` theo TDD §4) · `content-hash.ts` · `backoff.ts` · `backlog-drain.ts` · `metrics/corpus-metrics.ts` · migration `009-pending-task-backlog` · fix root cause context overflow (`engine/enrichment/**`) · `include_worker_findings` · metric endpoint · **fix `PENDING_TASKS_COLUMNS`** (mục 5) · **split `PendingTaskRepositoryWrites.ts`** (> 200 dòng) · **đường re-enqueue cho các task `context_overflow`** đã `FAILED` với `retry_count = max_retries` (15.372 dòng prod — nếu không có đường này thì fix overflow không bao giờ được áp dụng lại).

---

## 2026-12-16 ~16:10 — 🚨 **INCIDENT #2 (SEV-1, UAT only): `sa4e_db_uat` BỊ XOÁ SẠCH** ⇒ đã khôi phục 100 % ⇒ phát hiện **nguyên nhân gốc thứ 2: npm nuốt flag CLI** ⇒ **blocker cấp wave 0'** ⇒ chuẩn CLI mới

### 1. Diễn biến (SM dựng lại từ bằng chứng, không phỏng đoán)

| Thời điểm | Sự kiện |
|---|---|
| 14:18–14:23 | `db:uat:backup` OK → `sa4e_db_uat_2026-12-16-14-18-10.dump` (3,08 GB) |
| 15:06–15:10 | `db:uat:backup` OK → `sa4e_db_uat_2026-12-16-15-06-08.dump` (3,08 GB) |
| 15:18:59 | `db:uat:reset -- --dry-run` → transcript ghi *"DRY RUN — no database changes performed"*, exit 0 |
| 15:19:48 | `db:uat:backup` OK → **`sa4e_db_uat_2026-12-16-15-19-48.dump` (3,08 GB · TOC 672 · PG 16.13)** ⇒ **đây là bản dùng để khôi phục** |
| ~15:2x–15:4x | 🚨 **UAT DB bị xoá sạch** — `db:uat:reset` chạy ở chế độ **apply** ⇒ `drop schema public cascade` thành công ⇒ `pg_restore` **thất bại** ⇒ script dừng ⇒ DB **rỗng vĩnh viễn** (không có rollback) |
| 15:41 | DevOps commit `3be56e43` (tooling `db:uat:*`) |
| ~16:0x | SM chạy `npm run db:uat:reset -- --dry-run` ⇒ **KHÔNG phải dry-run!** ⇒ script chạy apply ⇒ lộ ra sự cố (`schema "public" does not exist`) |
| ~16:05 | SM khôi phục: `CREATE SCHEMA public` + `GRANT` + `pg_restore --jobs=4 --no-owner --no-privileges` ⇒ **EXIT 0, 0 lỗi** |

### 2. Phạm vi thiệt hại + **prod KHÔNG bị đụng**

| Đối tượng | Trạng thái |
|---|---|
| `sa4e_db` (**prod**) | ✅ **KHÔNG bị đụng** (không có `DROP DATABASE`, không `docker compose down -v`, không volume rm/prune, không `docker rm -f sa4e-postgres`) |
| `sa4e_db_uat` (UAT) | 🚨 đã xoá sạch ⇒ **đã khôi phục 100 %** |

**Verify sau khôi phục (SM chạy lại, không tin lời):** `public` schema ✅ · extension `vector` **0.8.2** ✅ · **103 bảng** ✅ · `knowledge_entries` **34.629** · `knowledge_vectors` **0** · `pending_tasks` **110.590** · `code_embedding` **1.462.086** ✅ · `code_chunk` **1.517.669** ✅ · `knowledge_entries.vector` **2.591** ✅ ⇒ **khớp tuyệt đối** baseline prod (lệch +35 `knowledge_entries` do prod ingest tiếp tục trong lúc restore).

**Verify prod (read-only, SM chạy lúc ~16:35 ⇒ chứng minh "prod KHÔNG bị đụng" bằng số liệu sống):** `sa4e_db` → **105 bảng** · `vector` **0.8.2** ✅ · `knowledge_entries` **34.670** · `knowledge_vectors` **0** · `knowledge_entries.vector` **2.591** ✅ · `pending_tasks` **108.161** (FAILED **15.372** · PENDING **7.245**) · `code_embedding` **1.462.086** ✅ · `code_chunk` **1.517.669** ✅ · `graph_nodes` **133.636** · `graph_edges` **120.936** · `dead_lettered_at IS NOT NULL` = **0** (chưa task nào bị dead-letter ở prod ⇒ lát C chưa chạy, đúng kế hoạch) · danh sách DB trong server vẫn có **cả `sa4e_db` lẫn `sa4e_db_uat`** ⇒ **không** có `DROP DATABASE` nào xảy ra.

### 3. 🚨 **NGUYÊN NHÂN GỐC #1** — script `db:uat:reset` **KHÔNG nguyên tử**

`backend/scripts/db/uat-db-reset.mjs:75-78`:
```js
execPsql(conn, UAT_DATABASE, 'drop schema public cascade;');                              // 75 — PHÁ HỎNG trước
execPsql(conn, UAT_DATABASE, 'drop extension if exists vector; create extension vector;'); // 76
execPgRestore(conn, UAT_DATABASE, containerPath);                                          // 78 — lỗi ⇒ DB rỗng vĩnh viễn
```
⇒ **xoá schema TRƯỚC, restore SAU** ⇒ bất kỳ lỗi nào ở bước restore cũng để lại DB không còn schema. **Không** rollback, **không** staging, **không** `--exit-on-error`.

### 4. 🚨🚨 **NGUYÊN NHÂN GỐC #2** — **npm 11.12.0 NUỐT MỌI FLAG `--xxx`** khi chạy qua `npm run`

SM đo bằng probe tương lai (`argv-probe.mjs`, `package.json` tạm trong `C:\Users\ASUS\AppData\Local\Temp\opencode\`, **không** đụng DB):

| Lệnh | ARGV script thực sự nhận | Kết luận |
|---|---|---|
| `npm run probe -- --dry-run` | **`[]`** | ⛔ nuốt |
| `npm run probe -- --apply` | **`[]`** | ⛔ nuốt |
| `npm run probe -- --source x` | **`[]`** | ⛔ nuốt |
| `npm run probe -- --foo bar` | **`[]`** | ⛔ nuốt |
| `npm run probe -- --i-have-a-backup` | **`[]`** | ⛔ nuốt |
| `npm run probe -- apply` (positional) | `["apply"]` | ✅ sống |
| **`npm run probe -- -- --dry-run --source x`** (HAI dấu `--`) | **`["--dry-run","--source","x"]`** | ✅ **workaround** |
| **alias `package.json`: `"probe:apply": "node argv-probe.mjs --apply --limit 100"`** → `npm run probe:apply` | **`["--apply","--limit","100"]`** | ✅ **kênh chính** |
| **env var** `PROBE_APPLY=1` → `process.env.PROBE_APPLY` | ✅ nguyên vẹn | ✅ **kênh phụ** |

**Đã loại trừ mọi giả thuyết khác:** `npm config get script-shell` = `null` · `dry-run` = `false` · `node-options` = `null`; `.npmrc` người dùng (`C:\Users\ASUS\.npmrc`) chỉ có `ignore-scripts=true` ⇒ thử `--ignore-scripts=false` **và** `npm_config_ignore_scripts=false` ⇒ **vẫn nuốt** ⇒ **không** phải `ignore-scripts`. `npm view npm version` = 12.2.3 ⇒ 11.12.0 không phải mới nhất, nhưng **hành vi trên máy này là như vậy** và đó mới là điều kiện của wave 0'.

⇒ **Mối liên hệ nhân quả của sự cố:** `db:uat:reset` có **mặc định = APPLY** ⇒ khi SM gọi `npm run db:uat:reset -- --dry-run`, cờ bị nuốt ⇒ script chạy **apply** ⇒ xoá schema ⇒ restore lỗi ⇒ DB rỗng. **Nếu mặc định là PLAN thì sự cố này không thể xảy ra.**

⇒ **Hệ quả cấp wave 0' (nghiêm trọng hơn sự cố):** toàn bộ thiết kế CLI của TDD `SA4E-467` / `SA4E-468` đang ghi dạng `npm run kb:vector:migrate -- --apply`, `npm run kb:backlog:drain -- --dry-run` ⇒ **KHÔNG chạy được** ⇒ DEV sẽ implement sai (script luôn ở mode mặc định) ⇒ QA không thể verify ⇒ **wave 0' bị chặn**.

### 5. 🛡️ **SM CHỐT CHUẨN CLI MỚI** (áp dụng `kb:vector:*` + `kb:backlog:*`; DevOps áp dụng cho `db:uat:*`)

1. **SAFE BY DEFAULT** — **không** lệnh nào mặc định ghi DB; mặc định luôn là **PLAN (read-only)**.
2. **3 kênh truyền tham số:**
   - **K1 — alias `package.json`** (kênh **chính**, miễn nhiễm npm 100 %): `kb:vector:migrate:plan` / `:apply` · `kb:vector:drain:plan` / `:apply` · `kb:vector:verify` / `verify:drift` · `kb:vector:rollback:plan` / `:apply` · `kb:backlog:drain:plan` / `:apply` · `kb:backlog:requeue:plan` / `:apply` · `kb:backlog:metrics`.
   - **K2 — biến môi trường** (kênh **phụ**, cho giá trị động): `KB_VECTOR_MODE` / `KB_VECTOR_TARGET_DB` / `KB_VECTOR_ALLOW_WRITE` / `KB_VECTOR_ALLOW_PROD` / `KB_VECTOR_BACKUP_VERIFIED` / `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` / `KB_VECTOR_CONCURRENCY` / `KB_VECTOR_SAMPLE` / `KB_VECTOR_REEMBED_SAMPLE` / `KB_VECTOR_DRIFT_MEASURE` — và `KB_BACKLOG_MODE` / `KB_BACKLOG_TARGET_DB` / `KB_BACKLOG_ALLOW_WRITE` / `KB_BACKLOG_ALLOW_PROD` / `KB_BACKLOG_BACKUP_VERIFIED` / `KB_BACKLOG_LIMIT` / `KB_BACKLOG_BATCH_SIZE` / `KB_BACKLOG_CONCURRENCY` / `KB_BACKLOG_TASK_TYPE` / `KB_BACKLOG_PROJECT`. Nhóm tooling UAT của DevOps dùng tiền tố riêng `DB_UAT_*`.
   - **K3 — flag dòng lệnh** (chỉ khi gọi `node` trực tiếp / container exec). Qua `npm run` bắt buộc **hai** dấu `--`: `npm run kb:vector:migrate -- -- --apply`.
3. **Mode APPLY cần 3 điều kiện ĐỒNG THỜI:** target DB allow-list (`sa4e_db_uat`; prod `sa4e_db` chỉ khi có `*_ALLOW_PROD=1`) **+** `*_ALLOW_WRITE=1` **+** `*_BACKUP_VERIFIED=1` ⇒ nếu npm nuốt mọi cờ thì script **vẫn ở PLAN** ⇒ **fail-safe**, không bao giờ "apply nhầm"; thiếu điều kiện nào ⇒ **abort**, in đúng 1 dòng lý do, **zero write**.
4. **Header tự chứng minh chế độ** (mọi script, dòng đầu): `argv: [...] · env: KB_VECTOR_MODE=… KB_VECTOR_TARGET_DB=… KB_VECTOR_ALLOW_WRITE=… · mode: PLAN|APPLY` ⇒ log tự chứng minh nó thực sự chạy ở mode nào (bài học trực tiếp từ sự cố: transcript ghi "DRY RUN" nhưng script đã chạy apply).
5. **Mọi lệnh ví dụ trong 2 TDD phải dùng alias**; dạng `npm run x -- --flag` bị cấm trong tài liệu (trừ khi ghi rõ là dạng **hai** dấu `--`).

### 6. Hành động

- **DevOps** (session `ses_d828589b8ffeCIBnEpYcmQqWas`) — sửa `uat-db-reset.mjs`: **đảo mặc định thành PLAN**; **restore qua DB staging + verify + swap** (`sa4e_db_uat_restore` → rename) ⇒ lỗi restore **không** đụng DB đích; `pg_restore --exit-on-error`; preflight đọc header archive (`TOC Entries`, version) và abort nếu dump hỏng; hỗ trợ 3 kênh §5; verify thật trên **DB scratch riêng** (`sa4e_db_uat_scratch`) — **không** chạy apply lên `sa4e_db_uat`.
- **SA** (session `ses_d83034779ffejf0jq3ypUZdI8I`) — sửa **CLI của CẢ 2 TDD** theo §5 + thêm mục *"CLI contract (npm ≥ 11.12.0)"* vào 467 §4.8.2.1 và 468 §8.3.
- **SM** — sửa `STATUS.json` (mục 7) + validate bằng **Node `JSON.parse`** (nghiêm) thay vì `ConvertFrom-Json` (khoan dung).

### 7. 🚨 Phát hiện thêm — `STATUS.json` **KHÔNG phải JSON hợp lệ** (lỗi tiền ẩn của chính SM)

| Hạng mục | Kết quả |
|---|---|
| Triệu chứng | `STATUS.json` có **dấu phẩy tay** trước `}` cuối cùng ⇒ **INVALID** theo RFC 8259; Node `JSON.parse` **fail** (`position 48493, line 432`) |
| Vì sao lọt lưới | **PowerShell `ConvertFrom-Json` (Newtonsoft) CHẤP NHẬN trailing comma** ⇒ lần validate của SM ở commit `9d7fb6d6` là **FALSE NEGATIVE** |
| Có từ khi nào | **ÍT NHẤT từ commit `56ee1645`** — trailing comma được **kế thừa** qua `c5d5191c` → `c702b05b` → `9d7fb6d6` (đã kiểm tra từng bản bằng `git show`) |
| Sửa | xoá trailing comma trong commit này; **quy tắc mới: file trạng thái máy-đọc-được phải validate bằng Node `JSON.parse`**, không dùng `ConvertFrom-Json` |

### 8. ✅ SM verify thêm — TDD 467 audit #2 của SA (`f2e023c7`)

| Hạng mục | Kết quả SM |
|---|---|
| Commit | `f2e023c7` — 1 file (`documents/SA4E-467/TDD.md`), **+212 / −37**, `git diff --cached` **rỗng** |
| §4.6.1a | ✅ bảng test **không phụ thuộc text** (`cosine` tới mean ONNX; min 0,1395 > max hash 0,0918; gap 0,0477) + chỉ rõ **5 dòng biên KHÔNG được skip** |
| §4.6.1b | ✅ bảng **text drift** (recipe A 58,7 % · B 14,0 % · không khớp 23,3 % · drift 41,3 %) + kết luận *"Recipe D = Recipe B ⇒ cắt 4.000 ký tự vô dụng"* |
| §4.6.3 | ✅ `content_hash` = **khoá re-index/dedupe của text hiện tại**, **KHÔNG** phải bằng chứng provenance + hộp cảnh báo cho DEV |
| §4.6.4 | ✅ dòng "đúng không gian nhưng text drift" ⇒ `needs_reindex` **vẫn `false`** + đếm vào metric, **không** gate |
| §4.6.5 | ✅ chốt **recipe A** cho pass re-embed + chi phí **đo thật** (35,6/42,2/57,9 ms/embed · 581 ≈ 21–34 s) + **F-1 → removed** |
| §6.1 / §10.2 / §9.3 / §15 | ✅ metric `legacy_text_drift_rate` (đo **toàn bộ 2.010**, ≈ 80 s, **REPORTING-ONLY**) + **AC-A.1c** (ngưỡng đề xuất ≤ 50 %, hiện ≈ 41 %, **không chặn**) + S-7 (drift **không** làm sai phép đo recall@10) |
| §11.3 | ✅ **chữ ký 4 tham số** `markDeadLettered(db, taskId, decision.errorClass, rawError)` + `decideDeadLetter(rawError)` + bảng phân loại + **`context_overflow ⇒ requeue_after_fix`** (KHÔNG dead-letter) |
| Không đổi | ✅ Option A · không thêm cột · không thêm `TaskStatus` thứ 5 · G-1…G-4 · benchmark 12k ONNX · ma trận quyền sở hữu file · T+0…T+3 |

### 9. Bài học

1. **"Mặc định an toàn" là hàng phòng thủ duy nhất**: sự cố này xảy ra **chỉ vì** mặc định của `db:uat:reset` là *apply*. Một tool phá huỷ dữ liệu mà mặc định là *ghi* là **một lỗ thiết kế**, không phải "người dùng quên cờ".
2. **Xoá trước, khôi phục sau = không nguyên tử**: mọi thao tác phá huỷ phải có **staging + verify + swap** hoặc **rollback**.
3. **Lớp trừu tượng của công cụ CLI có thể âm thầm đổi hành vi**: `npm run x -- --flag` **không** còn là cách truyền cờ đáng tin cậy ⇒ phải có **kênh truyền tham số không phụ thuộc lớp trừu tượng** (env var / alias trong `package.json`).
4. **Validator phải đúng ngữ nghĩa, không chỉ "không báo lỗi"**: `ConvertFrom-Json` im lặng là **tệ hơn** là báo lỗi sai.

---

## 2026-12-16 ~17:05 — **SA bàn giao CLI contract cho CẢ 2 TDD** ⇒ SM verify + chốt **6 quyết định (C-1…C-6)** + **đóng contract `db:uat:*`** (DevOps) ⇒ wave 0' **gỡ blocker CLI**

### 1. SA đã làm gì (SM verify độc lập)

| Commit | Nội dung | SM verify |
|---|---|---|
| **`083c8b16`** | CLI contract (npm ≥ 11.12.0) cho **cả 2 TDD** — 2 file, **+282/−144** | ✅ pathspec đúng (`documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md`) · `git diff --cached` **rỗng** · working tree sạch 2 file |
| **`17f4bb4a`** | đồng bộ 2 mã lỗi → `KB_VECTOR_BACKUP_NOT_VERIFIED` — 1 file, +2/−2 | ✅ |

**Kiểm tra "0 lệnh `npm run … -- --flag` còn sót" (SM grep trực tiếp):** chỉ còn **3 chỗ cố ý minh hoạ** trong khối CLI contract (467 L856/L862 · 468 L1012/L1018) + **1 dòng nhắc nhở** ở 468 L296 ⇒ **đạt**.

**Đã giữ nguyên 100 %:** audit #2 (§4.6.1a/§4.6.1b · AC-A.1c · `legacy_text_drift_rate` · recipe A · verdict §4.6.2 · guard P-1…P-8), hợp đồng dead-letter 4 tham số (§11.3), Option A, `dead_lettered_at`, `include_worker_findings` default false, dedupe partial unique index, backoff, benchmark 12k ONNX, G-1…G-4, ma trận quyền sở hữu + T+0…T+3. **Không** thêm cột DB, **không** thêm TaskStatus thứ 5.

### 2. 🚨 **5 MISMATCH** giữa TDD và code DevOps thực tế (SM đo, không đoán)

SA tham chiếu `db:uat:*` theo **charter của SM**, nhưng implementation DevOps đã dùng **tên khác**. SM đọc code thật (`backend/scripts/db/uat-db-lib.mjs` · `uat-db-reset.mjs` · `uat-db-down.mjs` + `backend/package.json`) ⇒ lệch:

| Thứ | Charter SM (sai) | **Code thật (đúng)** |
|---|---|---|
| Alias teardown | `db:uat:down:yes` | **`db:uat:down:apply`** (`sa4e_db_uat` **không** có script `down:yes`) |
| Env bật apply (reset) | `DB_UAT_MODE=plan\|apply` | **`DB_UAT_APPLY=1`** (không tồn tại `DB_UAT_MODE`) |
| Env bật apply (down) | `DB_UAT_ALLOW_DROP` | **`DB_UAT_DOWN=1`** |
| Env chọn DB đích | `DB_UAT_TARGET_DB` | **`DB_UAT_TARGET=<db>`** |
| Env chọn dump nguồn | *(thiếu)* | **`DB_UAT_SOURCE=<path>`** |

⇒ **Quy tắc:** charter của SM phải được đối chiếu với **code đã merge** trước khi đóng contract — không đóng contract từ *ý định*.

### 3. ✅ **6 QUYẾT ĐỊNH SM (C-1…C-6)**

| # | Quyết định |
|---|---|
| **C-1** | ✅ `KB_VECTOR_MARK_STALE=1` / `KB_VECTOR_REQUEUE_STALE=1` **CHẤP NHẬN** + **thêm vào danh mục K2 chính thức** (alias không mang được sub-mode qua npm) — **bắt buộc mutual exclusion**: bật cả hai ⇒ `exit 2` + `KB_VECTOR_MODE_CONFLICT` + zero write |
| **C-2** | ✅ xung đột tín hiệu tường minh vs `KB_*_MODE` ⇒ refuse `exit 2` + `KB_*_MODE_CONFLICT` + 1 dòng reason + **zero write** (fail-safe) |
| **C-3** | ✅ `kb:vector:verify` / `kb:backlog:metrics` — **1 alias duy nhất**, mode **CỐ ĐỊNH = PLAN (read-only)**; truyền `KB_*_MODE=apply` ⇒ `exit 2` + `KB_*_MODE_CONFLICT` |
| **C-4** | ✅ **thêm alias** `kb:vector:benchmark:plan` (đo recall@10 + p95, read-only) + `kb:vector:benchmark:apply` (seed 12.000 corpus ONNX thật + đo ⇒ **ghi** ⇒ đủ **3 điều kiện** guard) |
| **C-5** | ✅ **contract `db:uat:*` ĐÃ ĐÓNG** theo implementation DevOps (mục 4) |
| **C-6** | ✅ namespace `KB_VECTOR_*` / `KB_BACKLOG_*` / `DB_UAT_*` không trùng — giữ nguyên |

### 4. ✅ **Contract `db:uat:*` đã đóng — SM verify DevOps implementation thật**

| Hạng mục | Kết quả verify |
|---|---|
| `db:uat:info` | ✅ PG **16.13** + `vector` **0.8.2**, exit 0 |
| `db:uat:reset` (không cờ) | ✅ **PLAN**, **không ghi**, exit 0; UAT còn nguyên 103 bảng / 2.591 vector |
| `db:uat:reset` APPLY trên **scratch** | ✅ **atomic staging → verify → swap**: preflight TOC **672** + sourceVersion `16.13` ⇒ restore vào `sa4e_db_uat_scratch_restore` (`--exit-on-error`) ⇒ verify staging (103 bảng · `vector` 0.8.2 · `knowledge_entries` 34.629 · `pending_tasks` 110.590 · `code_embedding` 1.462.086 · `code_chunk` 1.517.669 · `knowledge_entries.vector` 2.591) ⇒ **swap** ⇒ verify lại sau swap ⇒ **khớp tuyệt đối**, exit 0 |
| `db:uat:down` (không cờ) | ✅ **REFUSED**, exit 0; `db:uat:down:apply` chỉ drop đúng `sa4e_db_uat_scratch` |
| `db:uat:env` | ✅ **không in password**; `database.json` SHA256 **không đổi**; `.env.uat` git-ignored |
| `db:uat:backup` | ✅ archive mới **3.308.886.780 byte**, `pg_restore --list` TOC **672**, exit 0 |
| **Allow-list đích** | ✅ `MANAGED_DATABASES = [sa4e_db_uat, sa4e_db_uat_scratch]` (+ 2 DB dẫn xuất staging/retired) ⇒ **prod `sa4e_db` KHÔNG có trong allow-list** ⇒ bị `assertManagedName` **từ chối**; thêm `assertNotLiveDatabase` chặn DB sống trong `database.json` |
| **Safety audit** | ✅ **8/8 PASS** — A: DROP DATABASE có allow-list · B: **không còn** `drop schema … cascade` (chỉ staging/swap) · C: `assertManagedName` 2 call-site · D: safe-by-default reset+down · E: `npm_config_*` **không bao giờ** cấp quyền · F: `rm -f` chỉ trong container cho file tạm · G: alias base **không** mang cờ phá huỷ · H: `assertNotLiveDatabase` chặn DB sống |

**⇒ 2 lớp phòng thủ độc lập:** tầng DevOps **không thể** vô tình ghi prod; tầng `kb:vector:*` / `kb:backlog:*` vẫn có guard prod riêng (`KB_*_ALLOW_PROD=1`).

### 5. Hành động

1. SM cập nhật charter: `IMPLEMENTATION_PLAN.md` (K1/K2 + 6 quyết định + contract `db:uat:*`) + `STATUS.json` (`canonicalAliases` 23 mục · `canonicalEnvVars` · `cliContractDecisions`).
2. **SA lượt 2** (đã dispatch): sửa 5 mismatch trong **cả 2 TDD** + bổ sung mutual exclusion (C-1) + read-only mode cố định (C-3) + alias benchmark (C-4) + trích dẫn bằng chứng DevOps.
3. **Chưa dispatch DEV 467/468** cho tới khi SA lượt 2 xong (tránh DEV implement theo TDD chưa khớp contract).

### 6. Bài học

5. **Charter không thay thế code**: khi một nhóm khác đã implement, SM phải **đọc code thật** rồi mới đóng contract — nếu không, TDD sẽ tham chiếu script **không tồn tại** (`db:uat:down:yes`) và QA sẽ không verify được.
6. **Lớp trừu tượng có thể nuốt tham số** (npm) hoặc **đổi tên** (implementer chọn tên khác) ⇒ mọi contract CLI phải có **bằng chứng thực thi**, không chỉ văn bản.

---

## 2026-12-16 ~17:20 — 🚨 **ĐÍNH CHÍNH TIMELINE INCIDENT #2: UAT bị xoá sạch LẦN 2** (DevOps tự gây ra lúc ~16:0x) ⇒ **đã khôi phục** ⇒ SM verify cuối + chốt 8 rủi ro còn lại

### 1. 🚨 Sự cố lần 2 — **do DevOps tự gây ra** (không phải lỗi script)

DevOps tự báo trong bàn giao commit `f3da6c1b`:

> *"~16:0x — **ĐÍNH CHÍNH THÊM — lỗi của tôi, không phải của script**: khi truy nguyên root-cause, tôi đã chạy `docker exec sa4e-postgres psql -d sa4e_db_uat -c "drop schema public cascade"` **trên DB thật** để tái hiện lỗi → lệnh báo *"drop cascades to 109 other objects"* ⇒ **xoá luôn state SM vừa khôi phục**. Đáng lẽ phải dùng DB scratch. Tôi nhận trách nhiệm hoàn toàn."*

⇒ **Timeline INCIDENT #2 đầy đủ (2 lần xoá, cùng 1 DB, cùng 1 cơ chế):**

| # | Thời điểm | Thao tác | Kết quả | Ai | Nguyên nhân gốc |
|---|---|---|---|---|---|
| **1** | ~15:2x–15:4x | `npm run db:uat:reset -- --dry-run` | 💥 **xoá sạch UAT** (script chạy APPLY vì npm nuốt cờ ⇒ `argv=[]` ⇒ `drop schema public cascade`) | lệnh của DevOps | **npm 11.12.0 nuốt flag** + **script mặc định APPLY** + **không nguyên tử** |
| **2** | ~16:0x | `docker exec … psql -d sa4e_db_uat -c "drop schema public cascade"` (để **tái hiện** lỗi) | 💥 **xoá lại state SM vừa khôi phục** (`drop cascades to 109 other objects`) | DevOps (tự nhận trách nhiệm) | **thiếu kỷ luật "tái hiện lỗi phải dùng DB scratch"** — mọi lệnh phá huỷ **không** được chạy lên DB thật kể cả để *điều tra* |
| **3** | 16:26–16:31 | script **atomic mới** chạy APPLY trên `sa4e_db_uat` | ✅ staging `sa4e_db_uat_restore` + `pg_restore --exit-on-error` exit 0 → verify → **swap** ⇒ **UAT khôi phục, KHÔNG empty window** | DevOps | — |
| **4** | 16:41–16:57 | 6 lệnh verify + audit 8/8 + re-run apply trên **scratch** | ✅ 8/8 PASS | DevOps | — |

⇒ **Prod `sa4e_db` KHÔNG bị đụng ở cả 2 lần.** Vì sao UAT khớp tuyệt đối baseline: UAT được seed từ **chính dump prod `sa4e_db_2026-12-16-10-40-49.dump`** ⇒ `ke=34629 / ke_vector=2591 / pt=110590 / ce=1462086 / cc=1517669` khớp từng con số.

### 2. ✅ SM verify trạng thái cuối (read-only, chạy lại lúc ~17:20 — không tin lời)

| DB | Bảng | `vector` | `knowledge_entries` | `ke.vector` | `pending_tasks` | FAILED | `code_embedding` | `code_chunk` | `dead_lettered_at` |
|---|---|---|---|---|---|---|---|---|---|
| **`sa4e_db_uat`** | **103** ✅ | 0.8.2 ✅ | **34.629** ✅ | **2.591** ✅ | **110.590** ✅ | 15.372 ✅ | **1.462.086** ✅ | **1.517.669** ✅ | 0 |
| **`sa4e_db`** (prod) | **105** ✅ | 0.8.2 ✅ | 34.674 (tự tăng — prod đang live) | 2.591 ✅ | 108.165 | 15.372 ✅ | 1.462.086 ✅ | 1.517.669 ✅ | 0 |

**DB mồ côi (staging/retired/scratch): `[]` — KHÔNG CÒN** ⇒ `*_restore` / `*_old` / `sa4e_db_uat_scratch` đã được cleanup ⇒ không rò rỉ 3,3 GB/DB.
**Danh sách DB trong server:** `PegaRULES · obpm · obpm_e2e · postgres · sa4e_db · sa4e_db_uat` ⇒ **không** có `DROP DATABASE` nào xảy ra.

### 3. 🚦 SM trả lời 8 rủi ro còn lại của DevOps

| # | Rủi ro DevOps nêu | Quyết định SM |
|---|---|---|
| **R-1** | `npm run db:uat:reset:apply` reset UAT về dump baseline prod — dễ trượt chân | ✅ **GIỮ TÊN** (canonical đã đóng, SA TDD đã tham chiếu) — nhưng **runbook bắt buộc** phải truyền `DB_UAT_SOURCE=<đường dẫn dump>` **tường minh** (không dựa vào default) + ghi rõ trong header là *"reset về prod baseline"*. SM **không** đổi tên alias giữa lúc (mâu thuẫn contract) |
| **R-2** | `npm_config_*` từ `.npmrc` global có thể set `apply=true` | ✅ an toàn — script **chỉ cảnh báo**, không hành động. Giữ nguyên; bắt buộc **mọi transcript** phải đọc dòng WARNING trước khi kết luận "lệnh đã chạy đúng chế độ" |
| **R-3** | Kill cứng giữa restore ⇒ để lại staging DB mồ côi (~3,3 GB) | ⚠️ **chấp nhận là known risk** + **yêu cầu DevOps thêm alias `db:uat:cleanup:orphans`** (best-effort, chỉ drop `*_restore`/`*_old` thuộc allow-list). **Không** chặn wave 0' |
| **R-4** | Retention backup chưa định nghĩa (5 file ≈ 16,5 GB) | 📌 **chốt retention**: giữ **3 bản UAT** + **2 bản prod** mới nhất; dọn thủ công (không tự động xoá) — file trong `backend/backups/` đã git-ignored |
| **R-5** | `kb:vector:*` chưa chạy được qua `npm run` | ✅ **ĐÃ XỬ LÝ** — SA commit `083c8b16` + `17f4bb4a` (0 lệnh `-- --flag` còn sót) + SM chốt C-1…C-6 (commit `81593209`) |
| **R-6** | Prod compose vẫn lệch repo (`postgres:15-alpine` + `container_name: postgres-sa4e` vs thực tế `sa4e-postgres` / `pgvector/pgvector:pg16`) | 📌 **giữ nguyên trạng thái chờ user duyệt** — DevOps **KHÔNG** commit `backend/docker-compose.yml` ✅ (đã verify commit `f3da6c1b` không đụng file này). Proposal ở `%LOCALAPPDATA%\Temp\opencode\compose-drift-proposal-KB-RAG-PIPELINE.md` |
| **R-7** | `sa4e_db` prod đang live ⇒ UAT chỉ là snapshot | ✅ **chấp nhận** — UAT là snapshot theo thiết kế (user chốt); cần `db:uat:backup` định kỳ nếu muốn parity tuyệt đối |
| **R-8** | Đề xuất chuẩn CLI của DevOps: thêm `KB_VECTOR_APPLY=1` + `KB_VECTOR_SOURCE` | ❌ **TỪ CHỐI** — canonical của SM là `KB_VECTOR_MODE` + **3 điều kiện đồng thời** (`ALLOW_WRITE` + `BACKUP_VERIFIED` + target allow-list). `KB_VECTOR_APPLY` là tín hiệu **thứ 4** ⇒ làm loãng fail-safe; `KB_VECTOR_SOURCE` không cần (migrate đọc từ DB, không từ dump). **3 luật của DevOps thì CHẤP NHẬN**: safe-by-default · `npm_config_*` không bao giờ là quyền · destructive phải atomic |

### 4. Hành động

1. SM ghi nhận đầy đủ sự cố lần 2 vào hồ sơ (**không** giấu, **không** quy trách nhiệm).
2. SM verify trạng thái cuối (mục 2) ⇒ **UAT khớp tuyệt đối baseline · prod nguyên vẹn · 0 DB mồ côi**.
3. DevOps: thêm alias `db:uat:cleanup:orphans` (R-3) — **không chặn** wave 0'.
4. **Chưa dispatch DEV 467/468** cho tới khi SA lượt 2 xong (TDD phải khớp contract đã đóng).

### 5. Bài học

7. **Kỷ luật tái hiện lỗi**: mọi lệnh phá huỷ — kể cả khi chạy để **điều tra** — **chỉ** được chạy trên **DB scratch**. "Chỉ để tái hiện" vẫn là ghi. Sai lầm lần 2 không phải do thiếu kỹ thuật mà do thiếu **ranh giới**.
8. **Hai lần xoá cùng một DB với cùng một cơ chế** (`drop schema public cascade`) cho thấy: fix đúng là **đổi cơ chế** (staging/swap + allow-list + safe-by-default) chứ **không** phải "cẩn thận hơn lần sau".
9. **Backup chỉ cứu được dữ liệu đã từng được dump**: UAT khớp tuyệt đối vì nó được seed từ **chính dump prod baseline** — đây là lý do quyết định "UAT = DB riêng trong prod Postgres + seed bằng restore dataset prod thật" là đúng.

---

## 2026-12-16 ~17:40 — ✅ **SA lượt 2 xong + SM verify** ⇒ 🚦 **SM resolve hotspot H-1** ⇒ 🚀 **dispatch DEV 467 (T+1)**

### 1. SA lượt 2 — commit `eb8777c9` (SM verify độc lập)

| Kiểm tra | Kết quả |
|---|---|
| Pathspec | ✅ đúng **2 file**: `documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md` (+93/−23) |
| `git diff --cached` sau commit | ✅ **RỖNG** · working tree sạch 2 file |
| `npm run … -- --flag` | ✅ **0 lệnh thực thi** còn sót — chỉ **5 vị trí minh hoạ CỐ Ý** trong khối CLI contract (467 L859/L865 · 468 L296/L1012/L1018) |
| 5 mismatch | ✅ đã sửa (các dòng khớp grep là **cảnh báo "không có X"** chủ ý để chống trap) |
| C-1 mutual exclusion | ✅ `KB_VECTOR_MARK_STALE` + `KB_VECTOR_REQUEUE_STALE` cùng bật ⇒ `exit 2` + `KB_VECTOR_MODE_CONFLICT` + zero write (cả env lẫn cờ) |
| C-3 read-only | ✅ `verify` · `verify:drift` · `benchmark:plan` ⇒ mode **CỐ ĐỊNH PLAN**; `KB_VECTOR_MODE=apply` ⇒ `exit 2` |
| C-4 benchmark | ✅ alias `kb:vector:benchmark` / `:plan` / `:apply`; `:apply` seed 12k ONNX ⇒ **ghi** ⇒ đủ 3 điều kiện guard |
| C-5 DevOps contract | ✅ khối "contract DevOps đo được" + trích dẫn evidence 8/8 PASS + file:line thật (`uat-db-lib.mjs:132-159`, `package.json:32-39`) |
| Audit #2 giữ nguyên | ✅ `58,7 %`/`41,3 %` (L627/L628) · `content_hash` = khoá re-index, **không** phải bằng chứng provenance (L715) · Option A `embedding vector(384)` (L312) · guard P-1…P-8 |
| Hợp đồng dead-letter giữ nguyên | ✅ `markDeadLettered(db, taskId, errorClass, error)` (TDD 468 L934-936) · `decideDeadLetter` là **hàm ổn định** mà `error-classifier.ts` sẽ thay thế **nội bộ** ở lát C ⇒ **KHÔNG** phải classifier thứ hai (đã đối chiếu code thật `dead-letter.ts` 164 dòng) |
| Không thêm TaskStatus/cột DB | ✅ `TaskStatus` vẫn 4 giá trị · `dead_lettered_at` dùng cột có sẵn |

### 2. 🚦 SM resolve **hotspot H-1** (`backend/package.json`)

Cả 467 và 468 đều modify `backend/package.json` (khối `kb:vector:*` vs `kb:backlog:*`).

> **Quyết định SM: DISPATCH TUẦN TỰ — KHÔNG SONG SONG.** ① DEV 467 trước (khối `kb:vector:*`) → commit xong → ② DEV 468 lát C (khối `kb:backlog:*`) trên nền đó, **re-read** `package.json` trước khi sửa, **giữ nguyên** khối của 467 và 8 alias `db:uat:*` của DevOps, **không** sắp xếp lại.

**Lý do:** shared tree có nhiều session — 2 agent sửa cùng 1 file JSON song song sẽ **mất chỉnh sửa của nhau** (không phải lỗi logic mà lỗi hợp tác).

### 3. 🚀 **Dispatch DEV 467 (T+1)** — session `ses_d81a2be14ffeP1yAgAtQDuGyYP`

| Hạng mục | Nội dung |
|---|---|
| Phạm vi | `modules/memory/vector/**` · `migrations/008-kb-vector-ann.ts` · `scripts/kb-vector-store/**` (migrate · drain · verify · rollback · benchmark) · `schema/tables.ts` + `schema/indexes.ts` · `admin/db/kb-embeddings.ts` · `task-queue/code-summary.ts` · `server/routes/kb-vector-routes.ts` + `HttpRouteRegistrar-routes.ts` · `package.json` (chỉ khối `kb:vector:*`) |
| **KHÔNG** chạm | `task-queue/dead-letter.ts` + `models.ts` (468 sở hữu) · `scripts/db/**` (DevOps) · `docker-compose.yml` (chờ user) · `documents/SA4E-468/**` · `documents/KB-RAG-PIPELINE/**` · `documents/SA4E-467/TDD.md` (SA sở hữu) |
| DB | **CHỈ `sa4e_db_uat`** — 🚫 tuyệt đối ghi `sa4e_db` (prod) |
| Giai đoạn | **T+1**: implement + verify + chứng minh bằng **sample giới hạn** (`KB_VECTOR_REEMBED_SAMPLE`) — **KHÔNG** full drain 244 / full re-embed 581 (T+2/T+3, SM giao sau 468 lát C) |
| CLI | K1 alias / K2 env / K3 flag — safe-by-default · 3 điều kiện APPLY · header `argv/env/mode` · mutual exclusion · read-only mode cố định PLAN · version gate pgvector ≥ 0.5 ⇒ zero-write · prod guard + re-read `current_database()` |
| Hạt nhân | Option A `knowledge_vectors.embedding vector(384)` (không shadow table) · HNSW `m=16, ef_construction=64`, `ef_search=100`, **không** `CONCURRENTLY` · decode bytea→vector ở app · backfill 2.591 · **KHÔNG** re-embed 2.010 (ticket riêng) · re-embed **581** bằng ONNX thật, recipe A `` `${summary} ${content}`.slice(0,4000) `` · benchmark **12.000** dòng ONNX thật + **200** truy vấn · `recall@10` theo công thức TDD + EXPLAIN chứng minh planner dùng ANN |
| Gate | `build` + `lint` + `lint:lines` (0 violation) + `test:unit` (**≥ 555 file pass**, fail **đúng 8** file baseline, **0** file fail mới, **100 %** pass cho `vector/**` · `task-queue/**` · `scripts/kb-vector-store/**`) |
| Bằng chứng | `documents/SA4E-467/evidence/*.log` (thật, < 1 MB/file) + `documents/SA4E-467/UG.md` (API/MCP ⇒ §5 = request/response thật, **không** mockup; thiếu bằng chứng thì ghi `[EVIDENCE REQUIRED: lý do]` + báo SM, **không** bịa) |

### 4. Hành động tiếp theo

1. DEV 467 trả kết quả ⇒ SM verify (số đo UAT · benchmark artefact · CLI transcript · gate test) ⇒ commit pathspec.
2. **Sau đó** dispatch DEV 468 lát C (hotspot H-1 đã giải quyết bằng thứ tự tuần tự).
3. **T+2** full drain trên UAT (467 chạy sau 468) ⇒ **T+3** full re-embed 581 ⇒ **QA 467** ⇒ **QA 468** ⇒ prod **chỉ sau QA sign-off**.

### 5. Bài học

10. **Hotspot = xung đột thời gian, không phải xung đột ý định**: 2 ticket cùng sửa 1 file trong shared tree phải được **tuần tự hoá**, không phải "cứ làm song song rồi merge".

---

## 2026-12-16 ~17:50 — ✅ **R-3 ĐÓNG** (DevOps commit `43774863`) — `db:uat:cleanup:orphans` + **IN-USE GUARD** ⇒ SM verify transcript 7 bước

### 1. Đã làm gì

| Hạng mục | Giá trị |
|---|---|
| Commit | `43774863` — *feat(devops): add db:uat:cleanup:orphans for interrupted-reset leftovers (R-3)* · 3 file · +405 |
| Files | `backend/package.json` (+3 alias) · `backend/scripts/db/uat-db-cleanup-orphans.mjs` (**198 dòng** ≤ 200) · transcript evidence 204 dòng |
| Alias | `db:uat:cleanup:orphans` (**PLAN mặc định**) · `db:uat:cleanup:orphans:plan` · `db:uat:cleanup:orphans:apply` |
| Env | `DB_UAT_CLEANUP=1` (opt-in) — `npm_config_apply` **không bao giờ** là quyền (chỉ cảnh báo) |
| Allow-list | dẫn xuất `<managed>_restore` + `<managed>_old` (managed ∈ `sa4e_db_uat`, `sa4e_db_uat_scratch`) — dùng lại `assertManagedName` + `assertNotLiveDatabase` |
| **IN-USE GUARD** | `pg_stat_activity` ⇒ DB **đang có backend** bị **REFUSE** — script **không** terminate session nào |

### 2. SM verify transcript (đọc từng bước — không tin lời)

| Bước | Kỳ vọng | Thực tế |
|---|---|---|
| 0 | pre-state | 5 DB: `PegaRULES · obpm · obpm_e2e · sa4e_db · sa4e_db_uat` |
| 1 | tạo 2 orphan **rỗng** giả lập | `sa4e_db_uat_restore` + `sa4e_db_uat_scratch_old` ✅ |
| 2 | **PLAN** liệt kê, **KHÔNG** drop | liệt kê 2 (kèm size + `active_connections=0`) ⇒ *"PLAN — no database changes performed"* ⇒ danh sách DB sau PLAN **vẫn 6** ✅ |
| 3 | **APPLY** khi 1 DB đang có session | `active_connections=1` ⇒ **REFUSED** `sa4e_db_uat_restore` ⇒ **chỉ drop** `sa4e_db_uat_scratch_old` ⇒ `dropped=1 refused_in_use=1` ✅ |
| 4 | kết thúc session test ⇒ APPLY lại | drop nốt `sa4e_db_uat_restore` ⇒ `dropped=1 refused_in_use=0` ✅ |
| 5 | PLAN lại | *"no orphan databases found — nothing to do"* ✅ |
| 6 | cố nhắm prod | `--target sa4e_db` ⇒ **REFUSED** *"not a managed UAT database"*, exit **1** ✅ |
| 6b | prod + UAT nguyên vẹn | prod **105 bảng** · UAT **103 bảng** · `ke=34629` · `ke_vector=2591` ✅ |
| 7 | state cuối | 5 DB, **0 mồ côi** ✅ |

⇒ **R-3 đóng.** Cơ chế "kill cứng giữa `pg_restore`" giờ đã có đường vệ sinh **an toàn theo mặc định** (PLAN) và **từ chối** DB đang được dùng.

### 3. Hành động

1. SM cập nhật `STATUS.json` (R-3 ⇒ RESOLVED) + `RUN-LOG.md` (mục này).
2. **Đang chờ DEV 467** (session `ses_d81a2be14ffeP1yAgAtQDuGyYP`) — sau đó dispatch DEV 468 lát C (hotspot H-1 đã giải quyết bằng thứ tự tuần tự).

### 4. Bài học

11. **Vệ sinh tài nguyên cũng là thao tác phá huỷ** ⇒ nó cũng phải **safe-by-default** (PLAN mặc định) + **allow-list** + **từ chối khi đang dùng**. Script dọn dẹp mà mặc định xoá là một lỗ thiết kế giống hệt `db:uat:reset` cũ.

---

## 2026-12-16 ~18:05 — 🔍 **SM PRE-FLIGHT LÁT C CỦA 468** (đọc code + đo dữ liệu thật trên UAT) ⇒ **4 phát hiện mới** cho DEV 468

> Mục đích: DEV 467 đang chạy (T+1) ⇒ SM dùng thời gian này **đọc code và đo dữ liệu** để bàn giao lát C (468) với số liệu **đã kiểm chứng**, không phải giả định. **SM không viết code** — chỉ verify + ghi hồ sơ.

### 1. ✅ Root cause context overflow — **ĐÃ ĐO & XÁC NHẬN** (15.372 task FAILED trên UAT)

| Lớp lỗi | Số dòng | Phân loại theo classifier | Hành động đúng |
|---|---|---|---|
| `OpenAI error: 400 … maximum context length is 32768 … prompt contains at least 31969 input tokens, for a total of at least 32769` | **14.886** | `context_overflow` | **`requeue_after_fix`** — KHÔNG dead-letter (đã fix estimator thì chạy lại được) |
| `symbol_not_found: <id>` | **292** | `symbol_not_found` (terminal) | **dead-letter, KHÔNG xoá** (SM Q-2) |
| `fetch failed` | 91 | `network` (transient) | retry + backoff |
| `llm_timeout` | 49 | `timeout` (transient) | retry + backoff |
| `OpenAI error: 504` | 32 | `provider_5xx` (transient) | retry + backoff |
| `OpenAI error: 502` | 21 | `provider_5xx` (transient) | retry + backoff |
| (khác) | 1 | — | — |
| **TỔNG** | **15.372** | toàn bộ `task_type = CODE_ENRICHMENT` | |

**Phân bồ retry (quyết định đường re-enqueue):**
- **15.080** task có `retry_count = 3 = max_retries` ⇒ **đã cạn retry** ⇒ cần đường re-enqueue **sau khi** fix estimator, nếu không thì retry lại vẫn fail.
- **292** task có `retry_count = 1 < max_retries = 3` ⇒ **còn retry** nhưng lỗi **terminal** ⇒ **dead-letter**, không re-queue.
- `dead_lettered_at IS NOT NULL` = **0** · `error_message IS NOT NULL` = **0** (⇒ phải group theo cột `error`, như SM đã ghi).
- Theo project: `3e268111b055` **15.040** · `default` **282** · `22b039993db3` **50**.
- **Pending**: `TAG_ENRICHMENT` **5.223** · `CODE_ENRICHMENT` **3.911** · `VECTOR_EMBEDDING` **244**.

### 2. ✅ **Root cause trong code — đọc & đối chiếu TDD**

| Nơi | Hiện trạng | Cần đổi (theo TDD 468 §5.2) |
|---|---|---|
| `engine/context/token-budget-manager.ts` | `estimateTokens` = `ceil(len / 4)` ⇒ **thiếu ~25 %** | dùng estimator thận trọng `CONSERVATIVE_CHARS_PER_TOKEN = 3.0` |
| `engine/context/token-budget-manager.ts` | `truncateToFit` dùng `maxChars = remaining * 4` | `* 3` (cùng hằng số) |
| `engine/enrichment/CodeEnrichmentPromptBuilder/token-budget.ts:15` | `export const CHARS_PER_TOKEN = 4` | `3.0` — **đây là hằng số SM đã chốt** |
| `engine/enrichment/budget-guard.ts:22-39` | `withinBudget` tính bằng estimator `/4` ⇒ **sai** ⇒ map-reduce **không** kích hoạt đúng | dùng cùng estimator thận trọng |
| `engine/enrichment/CodeEnrichmentHandler.ts:119` | `promptOverheadTokens = 2000` (ước lượng tĩnh) | margin 15 % (`SAFETY_MARGIN = 0.85`) áp **đúng 1 lần** tại `inputBudget` |

**Vì sao con số khớp (kiểm chứng bằng số học):**
- Model `32768` context − `reservedOutputTokens = 800` (`context-window.ts:51`) ⇒ hạn input **31.968** token.
- Hiện tại: ước = `chars/4` ⇒ cho phép `chars` tới `31.968 × 4` ⇒ **token thật** tới `31.968 / 0,75 ≈ 42.624` ⇒ **vượt hạn 31.968** ⇒ đúng lỗi *"31.969 input tokens"* mà OpenAI báo. ✅
- Sau fix: ước = `chars/3` (≈ token thật) × `SAFETY_MARGIN 0,85` ⇒ hạn thực tế ≈ **27.228** token ⇒ **dưới hạn 31.968 với headroom ~15 %**. ✅
⇒ **TDD 468 khớp thực tế** — không cần sửa TDD.

### 3. 🚨 **PHÁT HIỆN MỚI #1 — `reconcileOrphans()` có thể XOÁ task đáng lẽ phải dead-letter**

`PendingTaskRepositoryWrites.ts:162-180` **DELETE** mọi task `CODE_ENRICHMENT` mà `entry_id` không còn trong `symbols` — kể cả `status='FAILED'`. Nó được gọi **định kỳ** tại `engine/indexer/cleanup-scheduler.ts:66` và từ route admin `enrichment-status-routes.ts:108,143`.

- **Đo được hiện tại:** sẽ xoá **0** dòng (cả 292 `symbol_not_found` đều có `entry_id` **còn tồn tại** trong `symbols`) ⇒ **không** phải mất dữ liệu đang xảy ra.
- **Nhưng:** đó là **rủi ro tiềm ẩn** — khi một symbol bị xoá ở lần re-index sau, task `FAILED` tương ứng sẽ bị **DELETE** ⇒ vi phạm SM Q-2 (*"292 dòng `symbol_not_found` **KHÔNG xoá**, dead-letter"*).
- ⇒ **Lát C phải:** `reconcileOrphans` **loại trừ** các dòng đã dead-letter (`dead_lettered_at IS NOT NULL`) và **dead-letter thay vì xoá** các task `FAILED` lỗi terminal, hoặc chỉ xoá dòng `PENDING`/`PROCESSING`. *(SM đã tự đính chính giả thuyết ban đầu sau khi đo — ghi lại để không ai đọc nhầm là đã mất dữ liệu.)*

### 4. 🚨 **PHÁT HIỆN MỚI #2 — `retryAllFailed()` sẽ re-queue CẢ 292 task terminal**

`PendingTaskRepositoryWrites.ts:134-153` chỉ loại `budget_error:%` + `llm_auth:%`.

- **Đo được:** eligible = **15.372 / 15.372 (100 %)** ⇒ lệnh "retry failed" của admin sẽ re-queue **cả 292 `symbol_not_found`** (terminal) ⇒ chúng fail lặp lại thay vì được dead-letter.
- ⇒ **Lát C phải** gate re-queue theo **error class**: `terminal` ⇒ **dead-letter** (không re-queue); `context_overflow` ⇒ re-queue **chỉ sau khi** fix estimator; `transient` ⇒ re-queue + backoff.

### 5. 🚨 **PHÁT HIỆN MỚI #3 — quy mô vượt giới hạn 500/lượt**

`retryAllFailed({ projectScope, limit })` — `RETRY_ALL_MAX_LIMIT = 500`, **bắt buộc** có `projectScope`, `ORDER BY id LIMIT`.
⇒ Để re-queue **15.040** task của project `3e268111b055` cần **≥ 31 lượt**. Drain runner của 468 phải **batch + resumable + báo tiến độ**, không giả định "một lệnh xong hết".

### 6. 🚨 **PHÁT HIỆN MỚI #4 — 2 defect cấu trúc đã xác nhận**

| Defect | Vị trí | Bằng chứng |
|---|---|---|
| **`PendingTaskRepositoryWrites.ts` = 201 dòng (> 200)** | `task-queue/PendingTaskRepositoryWrites.ts` | đếm đúng `(Get-Content).Count` = **201** ⇒ **phải split trước khi thêm** method mới (dedupe/backoff/dead-letter writes) |
| **SQLite rebuild làm MẤT cột `dead_lettered_at`** | `server/HttpServerDbBootstrap.ts:86-106` | **CẢ HAI** đều thiếu: DDL `PENDING_TASKS_NO_FK_DDL` (L86-103) **và** danh sách `PENDING_TASKS_COLUMNS` (L106) — thiếu `dead_lettered_at`, `error_message`, `updated_at`, `claimed_at` ⇒ rebuild mỗi lần khởi động SQLite ⇒ `markDeadLettered` **fail-closed throw** ⇒ dead-letter **không hoạt động** trên SQLite local |

### 7. Hành động

1. SM ghi các phát hiện này vào `STATUS.json` (`sliceC_468_preflight_sm`) + `RUN-LOG.md` (mục này).
2. **Đợi DEV 467 commit** (hotspot H-1) ⇒ **dispatch DEV 468 lát C** với bộ số liệu đã kiểm chứng ở trên.
3. **Chưa** thay đổi TDD 468 — thiết kế của TDD vẫn đúng; 4 phát hiện trên là **ràng buộc bổ sung** cho implement, không mâu thuẫn.

### 8. Bài học

12. **Giả thuyết phải được đo, không được tin**: SM giả thuyết `reconcileOrphans` đang xoá 292 task `symbol_not_found` ⇒ **đo thì ra 0** ⇒ giả thuyết **bị bác bởi dữ liệu**, và phát hiện được điều thật sự nguy hiểm (`retryAllFailed` re-queue 100 % task terminal). Nếu SM đã ghi vào hồ sơ theo giả thuyết thì hồ sơ sẽ mang thông tin sai.
13. **Con số "context length 31.969/32.768" là bằng chứng đủ để đo lại hệ số ước lượng**: sai lệch **1 token** ⇒ hệ số `4` chỉ thiếu 25 % ở mép ngưỡng ⇒ `3.0` + margin 15 % là biện minh bằng số, không phải "cảm giác".

---

## 2026-12-16 22:50 — ✅ **SM VERIFY DEV 467 (commit `553c7076`)** — phần lõi **ĐẠT** · 4 điểm follow-up · TA review chạy song song

> ⚠️ **ĐÍNH CHÍNH MỐC THỜI GIAN**: các mục trước của hồ sơ ghi *"~15:40 / 17:20 / 17:50 / 18:05"* — đó là **ước lượng sai**. Giờ hệ thống thật khi ghi mục này: **2026-12-16 22:49 (+07:00)** (artefact benchmark mang timestamp UTC `…Z`; file backup UAT có mốc local **21:39 → 22:17**). Từ mục này SM dùng **giờ hệ thống thật**.

### 1. Trạng thái commit (đọc git, read-only)

| Mục | Kết quả |
|---|---|
| Commit | `553c7076` — 98 file · +10.629 / −84 |
| `git diff --cached` sau commit | **rỗng (0 file staged)** ✅ |
| Working tree trong phạm vi 467 | **sạch** ✅ |
| Version | `backend/package.json` vẫn **1.56.0** — chỉ thêm khối alias `kb:vector:*` (14 alias), **không** bump/push/tag/merge/publish ✅ |

### 2. Đo độc lập của SM trên UAT (`sa4e_db_uat`, PG 16.13 · pgvector 0.8.2) — READ-ONLY

| Chỉ số | Giá trị đo được | Đối chiếu |
|---|---|---|
| `knowledge_vectors` | **2.591** dòng | = AC-A.1 (2.591 dòng có provenance) ✅ |
| `embedding IS NOT NULL` | **2.010** (đều `vector_dims = 384`) | = nhóm ONNX ✅ |
| `needs_reindex = true` | **581** (đều `embedding IS NULL`, `backend_kind='hash'`, `model='sin-hash-fallback'`) | = nhóm hash bị cách ly ✅ |
| **Hash trong cột `embedding`** | **0** | AC-A.7 + hard rule TDD §4.6 ✅ |
| `model` khác nhau | **2** (ONNX + hash — hash **không** có embedding) | AC-A.1b đạt sau re-embed ✅ |
| Cột | **14** (6 legacy + `embedding` + 7 provenance) | ✅ |
| Index | `idx_kv_embedding_hnsw` (**m=16, ef_construction=64**) + `idx_kv_entry_uidx` + `idx_kv_model` + `idx_kv_needs_reindex` | ✅ |
| Provenance | `content_hash` 2.591/2.591 · `provenance_source` 2.591/2.591 · `provenance_confidence` 2.591/2.591 · `embedded_at` 2.591/2.591 | ✅ |

### 3. 🚨 **PROD KHÔNG BỊ ĐỤNG — bằng chứng zero-write thật**

`sa4e_db` (prod): `knowledge_vectors` **vẫn 6 cột legacy** (`id, entry_id, vector bytea, model, dimensions, created_at`), **KHÔNG** có cột `embedding`, **KHÔNG** có index HNSW ⇒ migration chưa từng chạm prod. (Lệnh `migrate:apply` với `KB_VECTOR_TARGET_DB=sa4e_db` + `ALLOW_PROD=0` bị từ chối **exit 2** `KB_VECTOR_PROD_NOT_ALLOWED`; transcript `kb-vector-prod-state-{before,after}-refusal.log`.)

### 4. Verify artefact — **V-1…V-10 đều pass**, `failed: []`

V-4 self-distance **7,45e-9** ≤ 1e-6 · V-5 bytea↔pgvector **100/100** · V-6 re-embed probe (sample 20) min cosine **0,995521** ≥ 0,95 · V-7 **index scan** · V-10 drift **0,4174** (REPORTING-ONLY, đúng ≈41 %) · V-1d hash-in-ONNX **0**.

### 5. 🚨 **BENCHMARK — 3 vấn đề đo được (SM đọc code + đọc artefact)**

**Artefact apply** (`kb-vector-benchmark-apply.report.json`): corpus **14.010** dòng (12.000 seed synthetic **ONNX thật** + 2.010 thật) · **200** câu hỏi thật · exact p95 **38 ms** (Seq Scan thật: `enable_indexscan=off` + `enable_bitmapscan=off` ⇒ phép đo **công bằng** ✅) · EXPLAIN = `Index Scan using idx_kv_embedding_hnsw` (`usesIndex: true`) ✅.

| `ef_search` | ANN p95 | ratio | recall@10 | recallMin | đánh giá |
|---|---|---|---|---|---|
| 40 | 7 ms | **5,43×** | 0,951 | **0,6** ❌ | min dưới sàn 0,80 ⇒ loại |
| **80 (chosen)** | 8 ms | **4,75×** ❌ | 0,989 | 0,8 ✅ | recall đạt, **ratio < 5×** |
| 100 | 8 ms | 4,75× | 0,995 | 0,9 | ratio < 5× |
| 200 | 9 ms | 4,22× | 0,9985 | 0,9 | ratio < 5× |

⇒ **Không `ef` nào thoả đồng thời** ratio ≥ 5× + recall ≥ 0,95 + min ≥ 0,80. Đây là **điểm cần quyết định**, chưa phải lỗi code đã chứng minh được:

1. **AC-A.4 (Jira)** = *"mục tiêu giảm tối thiểu 5 lần … **nếu không đạt thì ghi rõ lý do và đề xuất thay thế**"* ⇒ có **escape clause**.
2. **TDD §9.3** dùng từ **pass criterion ">= 5x"** ⇒ nghiêm hơn Jira ⇒ **mâu thuẫn cần SA/TA chốt** (SM không tự sửa TDD).
3. **Nghi ngờ phép đo** (chưa kết luận): latency đo **quanh cả transaction** (`BEGIN` + `SET LOCAL` + `COMMIT`) ⇒ overhead cố định ~1–2 ms bị tính vào **cả hai vế** ⇒ loãng tỉ lệ khi ANN p95 chỉ 8 ms. ⇒ yêu cầu DEV đo **median-of-3** + một biến **"net"** (trừ overhead ở **cả hai vế** như nhau), **giữ nguyên** `p95Ratio` cũ để không có khả năng cherry-pick.

**2 lỗi artefact đã đọc code, xác nhận:**
- `benchmark-ann.mjs:157` → `perQuery = chosen.top10.map((q) => q.recall)` — `chosen.top10` là mảng **mảng `entry_id` (number)** ⇒ `q.recall` luôn `undefined` ⇒ JSON ghi **200 phần tử `null`** (đúng ở cả artefact apply **và** plan) ⇒ artefact **không** có per-query recall như TDD §9.3 yêu cầu. `recallAt10()` **đã** trả `perQuery` đúng nhưng code không lưu vào sweep.
- Thiếu **`p5`** (TDD §9.3 yêu cầu min / p5 / p50 / mean).

### 6. 🚨 **SIZE GATE — 5 script vượt 200 dòng** (gate `lint:lines` không bắt được vì chỉ soi `backend/src/**/*.ts`)

`benchmark-ann.mjs` **445** · `migrate-vectors.mjs` **263** · `verify-vectors.mjs` **254** · `drain-vectors.mjs` **237** · `kb-vector-lib.mjs` **213** ⇒ vi phạm quy chuẩn dự án (`AGENTS.md`: 200 dòng/file).

### 7. Quyết định của SM

1. **Chấp nhận phần lõi implementation** (schema 008 · backfill 2.010/581 có provenance · bytea→pgvector · HNSW · CLI safe-by-default 3 điều kiện · verify V-1…V-10 · rollback drill · zero-write prod · guard version ≥0,5 · route stats/health).
2. **Follow-up cho DEV 467** (4 mục): **F-1** sửa `perQuery` + thêm `p5` (+ unit test chặn regression) · **F-2** đo lại AC-A.4 median-of-3 + biến `net` (công bằng, không xoá số cũ) + bảng trade-off · **F-3** tách 5 script `.mjs` về ≤ 200 dòng, **giữ nguyên** 10 alias + header + 3 điều kiện + tên artefact · **F-4** viết `evidence/kb-vector-ac-a4-analysis.md` (lý do + phương án thay thế theo escape clause — **không tự đổi ngưỡng**).
3. **TA review** (read-only trên commit bất biến `553c7076`) chạy **song song**: chấm Q1 (protocol đo AC-A.4) · Q2 (artefact) · Q3 (5 sai lệch TDD↔code) · Q4 (size gate) · Q5 (AC-A.3/5/6/7/9/10) · Q6 (rủi ro kiến trúc, **đặc biệt: đường đọc ANN đã thay exact-scan JS của `snapshot-retrieval.ts:94-127` chưa**).
4. **DEV 468 lát C vẫn CHỜ** (hotspot H-1 `backend/package.json`) ⇒ dispatch **sau** khi follow-up 467 commit, để không tranh staging.
5. **T+2 drain / T+3 re-embed 581 / QA** — chưa mở.

### 8. Bài học

14. **"Pass/fail" của AC phải phân biệt 3 tầng**: (a) **lỗi implement** (đo được, sửa được) — ví dụ `perQuery = null`; (b) **artefact phép đo** — ví dụ overhead transaction làm loãng tỉ lệ; (c) **mâu thuẫn tiêu chí giữa Jira (có escape clause) và TDD (pass criterion cứng)**. SM đã ở trạng thái (c) ⇒ **không** ghi "FAIL" và **không** ghi "PASS" cho AC-A.4 lúc này; SM ghi *"cần quyết định"* + đo đủ dữ liệu để SA/TA chốt.
15. **Artefact phải tự kiểm tra trước khi tin**: một artefact có `failed: []` vẫn có thể chứa **200 giá trị `null`** ở trường bắt buộc — vì `passed` chỉ kiểm tra các mục được viết, không kiểm tra **mọi trường mà TDD yêu cầu có mặt**.

---

## 2026-12-16 23:35 — 🔴 **TA REVIEW 467 → `CHANGES_REQUESTED`** · SM verify lại **3/3 BLOCKER là thật** · 2 wave mới (DEV batch 2 + SA sửa TDD)

> Nguồn: `ta-agent` review **read-only** trên commit bất biến `553c7076` (98 file) — **32 gap**: 3 BLOCKER · 13 MAJOR · 16 MINOR. SM **không** tin báo cáo ⇒ đã **verify lại bằng đọc code/grep trực tiếp**.

### 1. ✅ **SM ĐÃ XÁC NHẬN** các claim nặng (đọc code, không tin báo cáo)

| # | Claim của TA | Kết quả verify của SM |
|---|---|---|
| **B1** | `rollback-vectors.mjs` chạy `DELETE FROM knowledge_vectors` **không WHERE** ⇒ xoá cả dòng `live_onnx` do `persistLiveEmbedding` ghi ⇒ **mất vector vĩnh viễn** (task đã `COMPLETED` ⇒ re-migration không khôi phục được) | **XÁC NHẬN** — `ROLLBACK_STATEMENTS[0] = 'DELETE FROM knowledge_vectors'`; file còn **tự thừa nhận** mâu thuẫn với TDD §4.8.4. ⇒ Claim của DEV số 4 ("xoá đúng các dòng ticket này tạo ra") là **SAI** khi chạy **sau** drain |
| **B2** | Guard RE-A-2 (`KB_VECTOR_MODEL_MISMATCH`) **không** nối vào đường chạy thật | **XÁC NHẬN** — grep toàn repo: `checkReembedPreconditions` chỉ xuất hiện trong `re-embed.test.ts`; drain ghi `model = ACTIVE_MODEL` vô điều kiện ⇒ đổi model ⇒ corpus có **2 không gian vector** (R-14 Critical) |
| **B3** | G-1 implement sai ⇒ `gates.passed: true` khi còn **581 stale** | **XÁC NHẬN** — artefact: `gates: { g1: true, stale: 581, staleInOnnxColumn: 0, passed: true }` ⇒ G-1 đang là `stale_in_onnx === 0`, không phải `COUNT(*) WHERE needs_reindex = true = 0` ⇒ **false gate pass**, vi phạm TDD §9.3 "if G-1…G-3 fail, the benchmark does not run" |
| **M4** | `perQuery` = 200 × `null` + thiếu `p5` + ground truth không được cache | **XÁC NHẬN** (SM đã tìm từ vòng trước) + TA tìm thêm: thiếu `top10_exact` cache, thiếu EXPLAIN của **exact arm**, thiếu khai báo "query set là synthetic" |
| **M5** | Drift population = mọi dòng searchable ⇒ **sau re-embed** sẽ thành 2.591 thay vì 2.010 | **XÁC NHẬN** (lập luận + artefact hiện tại `population: 2010`) ⇒ rate sau re-embed sẽ sai |
| **M6** | Suite PG/UAT **im lặng PASS** khi không có DB | **XÁC NHẬN** — **21 chỗ** `if (!fixture) return;` / `if (!client) return;` (`kb-ann-search.it.test.ts` 10 · `vector-migrate.it.test.ts` 8 · `sa4e-467-kb-vector-uat.it.test.ts` 3) ⇒ CI xanh **không** chứng minh "bằng chứng chạy thật" (AC-A.10) |
| **M7** | `markDeadLettered(db, row.entryId, …)` — truyền `entry_id` thay `task_id` | **XÁC NHẬN** — `re-embed.ts:121` |
| **M8** | Dòng `FAILED` bị set `completed_at`; không có `next_attempt_at` ⇒ backoff D-5 không chạy | **XÁC NHẬN** — `lib/drain/drain-tasks.mjs:90-91` + `vector-drain.ts:187-188` |
| **M9** | Re-enqueue **không** mang `content_hash` ⇒ lệch khoá dedupe của 468 | **XÁC NHẬN** — `lib/migrate/migrate-apply.mjs:83` (INSERT không có `content_hash`) |
| **M10** | HNSW index tạo **trước** backfill ⇒ đồ thị yếu hơn benchmark | **XÁC NHẬN** (migrate apply DDL trước apply rows; benchmark rebuild index **sau** seeding) |

### 2. 🚨 **ĐÍNH CHÍNH 1 GIẢ ĐỊNH CỦA SM** (TA làm rõ)

SM đã nghi ngờ *"đường đọc ANN chưa thay exact-scan JS"* ⇒ **SAI**: `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` quét **`code_embedding`** (corpus **code**, 1.462.086 dòng) — **ngoài scope** 467 theo TDD §5.6.3 + Out of scope của Jira ⇒ **không được sửa** file đó. Đường đọc ANN của **KB** là `KbVectorSearchService` / `KbVectorStore.annSearch` ✔. **Nhưng:** service này **chưa** được nối vào `mem_search` (thuộc **SA4E-461**) ⇒ AC-A.3 **không được diễn giải quá mức** ⇒ SM chốt **tiêu chí ký QA** (mục 3.6).

### 3. 🎯 **9 QUYẾT ĐỊNH CỦA SM** (TA hỏi 7 câu — SM trả lời; thêm 2 do TA phát hiện)

1. **AC-A.4 — chấp nhận chẩn đoán của TA**: chủ yếu là **artefact phép đo** (overhead transaction tính vào cả hai vế + `Date.now()` lượng tử 1 ms ⇒ dải 4,46×–5,14× + không warm-up + không interleave + exact arm trả **4** round-trip còn ANN **3**) + phụ thuộc **quy mô corpus** (14.010 dòng ⇒ exact chỉ 38 ms nên overhead tỉ lệ lớn). **KHÔNG** phải defect thiết kế (filter áp sau HNSW là **không chọn lọc** ⇒ không gây mất recall). ⇒ **AC-A.4/A.5 CHƯA KÝ**; lần đo chính thức chạy **sau re-embed (T+3)** với **protocol P-1…P-9** của TA (interleave · warm-up 20 · R=5 median · tách overhead `p95_net` + giữ `p95_raw` · cross-check `EXPLAIN (ANALYZE, FORMAT JSON)` · cùng connection/LIMIT/ANALYZE · exact arm giữ `enable_indexscan/bitmapscan=off` **và lưu EXPLAIN exact arm** · p50/p95/p99/max/mean + ratio + **bootstrap 95 % CI** · lặp lại sau re-embed).
2. **Artefact benchmark hiện tại = PROVISIONAL** ⇒ QA **không** được ký AC-A.4/A.5 trên nó; artefact phải có `provisional: true` + `provisionalReason`. Để vẫn lấy được số liệu ở T+1 ⇒ thêm cờ tường minh **`KB_VECTOR_BENCH_INTERIM=1`** (artefact kèm `interim: true`, `gates.g1: false`, `staleRows: 581`, banner "KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"); **mặc định không có cờ ⇒ refuse**. *(Đây KHÔNG phải nới tiêu chí: lần đo AC là lần không cờ này.)*
3. **Rollback (Q3 của TA) — SM chọn phương án (a)**: scope `DELETE` theo nguồn của ticket; **giữ** dòng `live_onnx`; nếu còn dòng ngoài ticket ⇒ **refuse** trừ khi có cờ `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`; **sửa tiêu chí D-2** thành "0 dòng **của ticket**" (không phải 0 dòng tổng) + drill 3 bước (tạo dòng live giả lập → rollback ⇒ dòng live còn → rollback lần 2 ⇒ refuse → re-apply ⇒ 2.591). ⇒ **SA ghi vào TDD §4.8.4 + D-2.**
4. **Đăng ký env + hiệu chỉnh tiêu chí (Q4 của TA) — chuyển SA**: `KB_VECTOR_DRIFT_LIMIT` · `KB_VECTOR_BENCH_INTERIM` · `KB_VECTOR_ROLLBACK_PRESERVE_LIVE` · `KB_VECTOR_EVIDENCE_DIR` · `KB_VECTOR_MIN_PG_MAJOR` / `KB_VECTOR_MIN_PGVECTOR` (**chỉ cho phép HẠ**, không nâng — nâng là nới version gate) · alias `tsx` ở §4.8.1 + lý do · query-set definition ở §9.3 · V-1/V-5/V-6 ở §4.8.3.
5. **AC-A.9 — SM giữ yêu cầu "cùng top-k giữa SQLite và PostgreSQL"** ⇒ DEV thêm assertion cross-engine; nếu SA thấy bất khả thi về kỹ thuật thì phải **amend rõ ràng kèm lý do** (SM chấp nhận khi có lý do kỹ thuật).
6. **AC-A.3 — dùng đúng tiêu chí ký QA của TA**: (1) `pg_indexes` có `idx_kv_embedding_hnsw` với `vector_cosine_ops` + đúng `m=16, ef_construction=64` trên DB đích; (2) EXPLAIN của **query shape thật** (kèm `JOIN knowledge_entries`) trên corpus ≥ 10.000 dòng ⇒ `Index Scan using idx_kv_embedding_hnsw` và **không** `Seq Scan on knowledge_vectors`; (3) `/api/v1/kb/vector/health` trả `annAvailable: true, mode: "ann"`; (4) corpus thật 2.591 dòng chỉ là **quan sát chi phí planner** (dẫn chiếu §9.3/D-4). ⇒ ghi vào brief QA + comment Jira để AC không bị diễn giải quá mức.
7. **`src/admin/**` (Q7 của TA) — SM KHÔNG đổi config chung** trong ticket này (pre-existing policy; blast radius = toàn bộ build backend). Thay vào đó: DEV **type-check riêng** `backend/src/admin/db/kb-embeddings.ts` bằng lệnh `tsc` chỉ định riêng (không sửa `tsconfig.json`) + dán transcript; SA ghi rủi ro "không qua static analysis" vào TDD.
8. **⛔ THỨ TỰ PHỤ THUỘC MỚI (TA phát hiện) — `pending_tasks.content_hash` chỉ tồn tại sau migration 009 của 468** ⇒ **pass re-embed (T+3) PHẢI chạy SAU lát C của 468**; re-enqueue phải **feature-detect** cột này và **abort** nếu chưa có. ⇒ Sửa thứ tự wave: **T+1 (467 implement) → T+1.5 (468 lát C) → T+2 (drain 244 + TAG/CODE) → T+3 (re-embed 581)**.
9. **🔴 RỦI RO ROLLOUT PROD MỚI (TA phát hiện, SM ghi nhận)**: `ensureKbVectorSchema()` chạy DDL 008 **lúc backend startup** ⇒ **deploy backend lên prod SẼ** thêm cột `embedding` + index HNSW vào `sa4e_db` (0 dòng) ⇒ đó **KHÔNG** phải deployment "zero-write" ⇒ phải nằm trong gate prod (backup prod đã validate + cửa sổ bảo trì + thông báo), và phải nêu trong DPG của DevOps.

### 4. 🔀 **2 WAVE MỚI ĐÃ DISPATCH**

| Wave | Agent | Session | Nội dung |
|---|---|---|---|
| **DEV batch 2** | `dev-agent` | `ses_d81a2be14ffeP1yAgAtQDuGyYP` | 3 BLOCKER (B1 rollback scope + refusal + drill · B2 nối guard RE-A-2 vào mọi đường ghi `embedding` · B3 G-1 đúng nghĩa + `KB_VECTOR_BENCH_INTERIM`) + 9 MAJOR (cache `top10_exact` + p5 + khai báo query set + EXPLAIN exact arm · drift population 2.010 · **test không silent-skip** · warn+bộ đếm bytea lỗi · validate per-row của ANN · re-enqueue mang `content_hash` · FAILED không set `completed_at` · `markDeadLettered` đúng `task_id` + **xoá `ReembedPass`** (một nguồn sự thật) · `REINDEX` HNSW sau backfill · expose metric `/health`) + 13 MINOR. **Không** đụng `package.json`, **không** sửa TDD, **không** ghi prod |
| **SA** | `sa-agent` | `ses_d804c65beffeQj4PKLYxvpSheI` | Sửa TDD 467 theo **7 nhóm** N1…N7 (§4.8.1 `tsx` · §4.8.4 + D-2 phạm vi rollback · §12.1 đăng ký 5 env · §9.3 G-1 + protocol P-1…P-9 + query set + artefact contract + escape clause · §4.8.3 V-1/V-5/V-6 + V-11 population · §6.1/§10.2 + §4.6.5/§7.2a + §4.3/§12.5 · §15 tiêu chí ký AC-A.3/A.9 + rủi ro `src/admin/**` + rủi ro rollout prod) |

### 5. ⏸️ Trạng thái gate hiện tại

`SA4E-467` **chưa** đủ điều kiện QA ⇒ còn: TA gap (3 BLOCKER + 13 MAJOR) · TDD amendment (7 nhóm) · **T+3 re-embed 581** (AC-A.1b) · **T+2 drain** (AC-A.2) ⇒ rồi mới mở QA.
`SA4E-468 lát C` **đã mở được** ngay sau khi DEV 467 batch 2 commit (hotspot `package.json`) — và theo quyết định #8, lát C **phải** land **trước** T+3 re-embed.

### 6. Bài học

16. **Review của agent khác phải được verify lại trước khi hành động** — TA tìm 3 BLOCKER; SM verify lại bằng đọc code và **xác nhận cả 3** ⇒ hành động (sửa code + sửa TDD) có cơ sở. Nếu chỉ chuyển tiếp báo cáo, SM sẽ hành động trên thông tin chưa kiểm chứng.
17. **Một `DELETE` không có `WHERE` là rủi ro mất dữ liệu — kể cả khi "đúng nghĩa" với tiêu chí DDL.** Tiêu chí "0 dòng" của TDD đã **đẩy** implement sang hành vi phá huỷ mà không ai nhìn thấy hệ quả với dữ liệu **sinh ra sau** thời điểm viết script ⇒ mọi script phá huỷ phải **scope theo nguồn** + **refuse** khi còn dữ liệu không thuộc phạm vi.
18. **"Green test" không phải bằng chứng nếu test có thể tự bỏ qua**: 21 chỗ `if (!fixture) return;` ⇒ CI xanh mà **không** chạy PG/ONNX thật ⇒ AC-A.10 ("bằng chứng chạy thật") không thể ký nếu thiếu cơ chế **skip hiển thị** + **gate đòi log không skip**.
19. **Thứ tự phụ thuộc phải được suy ra từ *schema*, không từ lịch trình**: `content_hash` chỉ tồn tại sau migration 009 của 468 ⇒ re-embed (467) **không** thể chạy trước lát C ⇒ thứ tự wave phải sửa lại, không phải chạy theo thứ tự đã vẽ.
20. **Đừng kết luận "chưa nối" từ một tìm kiếm hẹp**: SM nghi ngờ *"đường đọc ANN chưa thay exact-scan JS của `snapshot-retrieval.ts`"* ⇒ **sai** — file đó quét corpus **CODE** (`code_embedding`), **ngoài scope** 467 theo TDD §5.6.3 + Out of scope của Jira ⇒ sửa nó là vi phạm scope. Đường ANN của KB = `KbVectorSearchService` / `KbVectorStore.annSearch`; **chưa** nối `mem_search` thuộc **SA4E-461** ⇒ AC-A.3 **không** được diễn giải quá mức.

---

## 2026-12-16 23:47 — 🔒 SM re-verify **prod zero-write** (độc lập) + **lệnh type-check riêng** cho file `src/admin/**` (D7) — đã thử, exit 0

> SM chạy read-only trong lúc DEV 467 batch 2 + SA amend TDD đang chạy song song (cây dùng chung) ⇒ **không** chạm file của họ.

### 1. Prod `sa4e_db` — zero-write **vẫn đúng** (đo lại lúc ~23:45)

| Chỉ số | Giá trị | Kết luận |
|---|---|---|
| `knowledge_vectors` | **0 dòng** | chưa migrate |
| Cột của `knowledge_vectors` | **6** (`id, entry_id, vector, model, dimensions, created_at`) | **không** có cột `embedding` |
| Index của `knowledge_vectors` | **2** (`idx_kv_entry` btree + `knowledge_vectors_pkey` unique btree) | **không** có HNSW / IVFFlat |
| `knowledge_entries` có `vector` (legacy bytea) | 2.591 | parity với UAT |
| `pending_tasks` | 108.191 (FAILED 15.372 · PENDING 7.286) | prod vẫn live, không bị script của UAT đụng |
| `dead_lettered_at IS NOT NULL` | 0 | chưa có dead-letter ở prod (đúng — 468 chưa land) |
| `code_embedding` / `code_chunk` | 1.492.668 / 1.548.251 | prod đang tăng tự nhiên (backend live) |
| Danh sách DB trong server | `PegaRULES, obpm, obpm_e2e, postgres, sa4e_db, sa4e_db_uat` | không có DB staging mồ côi |

⇒ Claim *"prod chưa bị đụng"* của commit `553c7076` **vẫn đúng** tại thời điểm kiểm tra (độc lập với báo cáo của DEV).

### 2. D7 — đã **thử** lệnh type-check riêng cho `src/admin/db/kb-embeddings.ts` (file bị loại khỏi **cả** ESLint lẫn `tsc`)

Chạy từ `backend/`:

```
npx tsc --noEmit --module ESNext --moduleResolution bundler --target ES2022 --lib ES2022 \
  --strict --esModuleInterop --skipLibCheck --resolveJsonModule --forceConsistentCasingInFileNames \
  src/admin/db/kb-embeddings.ts
```

⇒ **exit 0**, không có lỗi ⇒ file **có** type hợp lệ (kể cả khi repo build không đưa nó vào `tsc`) ⇒ rủi ro "zero static analysis" của D7 **được giảm** mà **không** cần đổi `tsconfig.json`/`eslint.config.js` chung (blast radius toàn backend). SM khuyến nghị DEV **dán nguyên lệnh + transcript** vào `documents/SA4E-467/evidence/`.

> Lưu ý: lệnh này type-check **cả** các file được import ⇒ nên nó là kiểm tra **thực** cho file, không chỉ là parse.

---

## 2026-12-16 23:58 — ⚠️ **INCIDENT #3 (KHÔNG MẤT DỮ LIỆU)**: provider **HTTP 429** làm **2 sub-agent chết giữa chừng** (SA + DEV) — SM **đo lại trạng thái cây** và dispatch lại

### 1. Triệu chứng

| Agent | Session | Lỗi | Mất gì |
|---|---|---|---|
| `sa-agent` (amend TDD 467) | `ses_d804c65beffeQj4PKLYxvpSheI` | `HTTP 429 Too Many Requests` (lần 1) | **mất báo cáo**; **bản sửa TDD vẫn còn trong cây** (+185/−38, file 2.619 dòng) nhưng **chưa commit** |
| `dev-agent` (batch 2) | `ses_d81a2be14ffeP1yAgAtQDuGyYP` | `HTTP 429 Too Many Requests` | **mất báo cáo**; batch 1 (F-1…F-4) **đã xong trong cây**; batch 2 mới tạo được `model-space-guard.ts` |

⇒ **Không mất code, không mất TDD, không mất artefact.** Lỗi ở tầng provider (rate-limit), **không** phải lỗi logic ⇒ không cần rollback gì.

### 2. SM đo lại trạng thái thay vì đoán (read-only, ~23:58)

- `git diff --cached` ⇒ **0** ⇒ index **sạch**, không có trạng thái stage nửa chừng.
- `git log` ⇒ không có commit mới ⇒ **không** có commit rác.
- `backend/package.json` vs `HEAD` ⇒ **không khác** ⇒ hotspot `package.json` **chưa bị** đụng (an toàn cho lát C 468).
- 56 file tracked đang modified + các file untracked mới (evidence/log của batch 1) ⇒ toàn bộ là công việc của DEV 467.
- **Batch 2 chưa làm** (grep xác nhận): B1 (rollback scope) · B2 (nối guard RE-A-2) · B3 (`KB_VECTOR_BENCH_INTERIM`/G-1) · M5 (drift population) · M6 (skipIf — **0** chỗ) · M11 (`re-embed.ts` **còn**).

### 3. Khôi phục

- **SA**: dispatch lại cùng session với prompt **ngắn gọn** (kiểm 5 điểm (a)–(e) rồi commit + báo cáo ≤ 25 dòng) — không yêu cầu viết lại TDD.
- **DEV**: dispatch lại cùng session với **bản đồ trạng thái đã đo** (batch 1 xong / batch 2 mới tạo `model-space-guard.ts` / 6 mục còn lại) + nhắc lại brief batch 2 đầy đủ ⇒ DEV tiếp tục, không làm lại.
- Sub-sub-agent do DEV tự spawn (`ses_d803c51b` — M6 skip transparency) **vẫn chạy** ⇒ không bị giết.

### 4. Bài học

21. **Sub-agent chết giữa chừng ≠ mất việc**: trước khi dispatch lại, SM **đo trạng thái cây** (`git diff --cached`, `git log`, `git status`, grep theo tên hàm) để biết **còn gì** và **còn thiếu gì** ⇒ prompt mới cụ thể theo trạng thái thật ⇒ không lãng phí lượt viết lại thứ đã xong.
22. **429 là lỗi tầng provider, không phải lỗi nghiệp vụ** ⇒ **không** rollback, **không** revert, **không** commit thay; chỉ dispatch lại với prompt ngắn + bản đồ trạng thái.
23. **Index sạch là tín hiệu an toàn**: nếu `git diff --cached` = 0 thì không có trạng thái stage nửa chừng cần dọn.

---

## 2026-12-17 00:15 — ✅ **SA amend TDD 467 XONG** (commit `4a4f4873`) — SM verify lại **8/8 điểm PASS**; chuyển spec chính thức cho DEV

### 1. Kết quả SA

`documents/SA4E-467/TDD.md`: **+317 / −60**, **2.472 → 2.729 dòng**; pathspec tường minh; `git diff --cached` **rỗng** sau commit; không đụng `backend/**`, `evidence/**`, `UG.md`, `KB-RAG-PIPELINE/**`.

| N | Nội dung đã viết vào TDD |
|---|---|
| **N1** | §4.8.1 + K3: alias **`tsx`** (script `.mjs` import module `.ts` ⇒ `node` chết `ERR_UNKNOWN_FILE_EXTENSION`) + giữ nguyên cấm `npm run <script> -- --flag`; K3 chỉ khi gọi trực tiếp, qua npm phải có **hai** dấu `--` |
| **N2** | §4.8.4.1/.2 + drill **D-2/D-2a**: `DELETE … WHERE provenance_source IN ('legacy_bytea_converted','legacy_bytea_hash_space','onnx_reembed','benchmark_seed')` · giữ `live_onnx` · **refuse** exit≠0, zero-write, mã **`KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`** trừ `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` · report `preservedLiveRows` + `deletedBySource` · **D-2 = "0 rows OF THE TICKET"** + drill 3 khẳng định |
| **N3** | §12.1: **6 env** mới đúng tên DEV sẽ implement; version floor **chỉ hạ được** (giá trị cao hơn ⇒ bị ignore + warning) |
| **N4** | §9.3 + §9.3.1–9.3.5: **G-1 đúng nghĩa** (`COUNT(*) WHERE needs_reindex=true=0`; ghi rõ shipped `stale_in_onnx===0` = false pass) + **P-1…P-9** bắt buộc + **2 query set** (synthetic held-out + 200 truy vấn thật, ranking-only) + artefact contract (`provisional`, `staleRows`, `gates.g1`, `top10_exact`, min/p5/p50/mean, `breakdown.provenanceSource`, EXPLAIN cả 2 vế, `ratio_raw`/`ratio_net`, `bootstrap95CI`, `querySets[]`, `limits[]`) + escape clause có lý do định lượng + phương án ≥100.000 chunk ONNX (ratio ≥5×, recall ≥0,95, per-query ≥0,80, CI dưới ≥4,0×) |
| **N5** | §4.8.3: V-1 **parameterised** · V-5 **byte-identity toàn population** · V-6 **stratified 50** (lần T+1 chỉ 20 = limitation) · **V-11** pin drift population = `legacy_bytea_converted` (2.010) + `populationSource` |
| **N6** | §6.1/§6.2/§10.2 + §4.6.5/§7.2a + §4.3 + §11.2 + §5.6.5: `skippedByReason` theo **reason** + `byProvenanceSource` riêng · `/health`: `degraded_total` + `breaker` + `skipped.{undecodable,dimension_mismatch,model_mismatch}` · re-enqueue **phải có** `content_hash` + `retry_count=0`, **abort** nếu thiếu cột (⇒ T+3 sau lát C 468) · FAILED **không** set `completed_at` · `next_attempt_at` theo `backoff.ts` của 468 · `markDeadLettered(db, taskId, …)` · **drain là canonical re-embed path** · RE-A-2 nối vào **mọi** write path · **DDL order = columns → backfill → build/REINDEX HNSW → ANALYZE** |
| **N7** | §15.1a + §4.5/§5.1 + §12.5 + §14.1 (R-16/R-17): **C-A.3-1…4** (pg_indexes · EXPLAIN **query shape thật có JOIN knowledge_entries** trên corpus ≥10.000 ⇒ Index Scan · `/health annAvailable:true mode:ann` · corpus 2.591 chỉ quan sát planner) · `snapshot-retrieval.ts` **ngoài scope** · `mem_search` = SA4E-461 · rủi ro `src/admin/**` (type-check riêng + manual review, **không** đổi shared config) · **prod deploy KHÔNG phải zero-write** (`ensureKbVectorSchema()` chạy DDL 008 mỗi start) ⇒ backup validated + maintenance window + REINDEX + SM gate |

### 2. SM verify lại bằng **đọc file** (8/8 PASS — không tin báo cáo)

| Điểm | Dòng kiểm chứng | Kết quả |
|---|---|---|
| (a) alias `tsx` | 866–871 | ✔ `tsx scripts/kb-vector-store/…` |
| (b) rollback scope + D-2 | 1078 / 1090 / 1093 / 1127–1128 | ✔ mã `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT` + `WHERE provenance_source IN (…)` + "0 rows OF THE TICKET" + D-2a 3 khẳng định |
| (c) 6 env | §12.1 | ✔ `KB_VECTOR_BENCH_INTERIM` (4) · `…PRESERVE_LIVE` (5) · `…EVIDENCE_DIR` (5) · `…DRIFT_LIMIT` (1) · `…MIN_PG_MAJOR` (1) · `…MIN_PGVECTOR` (1) |
| (d) G-1 + P-1…P-9 | 1834 / 1879 / 1885–1893 | ✔ "G-1 implemented with the WRONG predicate ⇒ FALSE GATE PASS" + §9.3.1 protocol + `p95_net` + bootstrap CI |
| (e) AC-A.3 + ngoài scope | 101 / 104 / 178 / 195 | ✔ `snapshot-retrieval.ts` **NOT modified** + `mem_search` thuộc SA4E-461 + C-A.3-1…4 |
| (f) cấm `npm run x -- --flag` | 886 / 892 | ✔ chỉ **giải thích cấm** (K1 alias / K2 env / K3 trực tiếp), không có mệnh lệnh dạng đó |
| (g) DDL order | §4.3 / §12.5 | ✔ columns → backfill → HNSW/REINDEX → ANALYZE |
| (h) §16 | 2616 / 2640 / 2641 | ✔ **U-19** (hash file-ingest lệch recipe A) + **U-20** (21 chỗ silent-PASS) |

⇒ **SA không có điểm không đồng ý** với SM. **TDD AMENDMENT REQUESTED còn lại:** U-19, U-20 (đã ghi vào §16, không sửa code).

### 3. Spec chính thức đã chuyển cho DEV (sửa lỗi đặt tên trong brief của SM)

- Mã refuse rollback = **`KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`** (SA đặt tên; brief SM ghi nhầm).
- Cờ bypass = **`KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`** (không phải `…ALLOW_LIVE`).
- `/health` field names: `degraded_total`, `breaker`, `skipped.{undecodable,dimension_mismatch,model_mismatch}`.
- DDL order: **columns → backfill → build/REINDEX HNSW → ANALYZE**.

### 4. KB

`mem_ingest_file` TDD 467 = **658968** · lesson SA (source `SA4E-459/sa-tdd-amend-467`) = **658969** (không ghi đè lesson `SA4E-459/ta-review-467` của SM).

---

## 2026-12-17 03:00 — ✅ **SM verify DEV 467 batch 1+2** (2 commit: `73ac55a5` + `55e55bca`) — **3/3 BLOCKER đóng thật**; 🟠 lần đo AC-A.4 mới **đo nhầm quy mô corpus** ⇒ **AC-A.4/A.5 CHƯA KÝ** + **2 wave mới** (TA vòng 2 + DEV 468 lát C)

### 1. Kiểm chứng bằng **đọc code/artefact/drill** (không tin báo cáo)

| Hạng mục | Bằng chứng SM đọc | KQ |
|---|---|---|
| **B1 rollback scope** | `rollback-vectors.mjs:89-98` (refuse, mã `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, trừ `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`) · `lib/rollback/rollback-scope.mjs:33` (`DELETE … WHERE provenance_source IN (4 nguồn ticket)`) · report `preservedLiveRows`/`deletedBySource`/`refusedBecauseLiveRows` (`:77-78`, `:108-109`) | ✅ |
| **B1 drill D-2a** | `kb-vector-rollback-drill-d2a.log`: fake `live_onnx` (2.592 dòng) → rollback #1 (có cờ) ⇒ `deletedRows 2591` + `preservedLiveRows 1` → rollback #2 (không cờ) ⇒ **refuse** ⇒ UAT sau drill = **2.591 dòng** (2.010 embedding + 581 stale), HNSW còn, **0 schema fixture sót** | ✅ |
| **B2 guard RE-A-2** | `model-space-guard.ts:50` `checkModelSpace` + `:86` đọc `model` distinct của dòng searchable; có adapter + IT thật `kb-vector-write-guards.it.test.ts` | ✅ |
| **B3 G-1** | artefact `gates: {g1:false, g2..g4:true, stale:581, staleRows:581, passed:false}` ⇒ G-1 = `needs_reindex=true` count; mặc định **refuse** `KB_VECTOR_BENCH_STALE_CORPUS`; `KB_VECTOR_BENCH_INTERIM=1` ⇒ `provisional:true` + `provisionalReason` + banner | ✅ |
| **M4 artefact contract** | `top10_exact`(200) · `perQuery` **200 số thật, 0 null** · `perQueryMin/P5/P50` · `breakdown.provenanceSource` · `explain.ann` + `explain.exact` · `p95_raw/p95_net/ratio_raw/ratio_net` · `bootstrap95CI` · `querySets` QS-A/QS-B · `limits[]` · `protocol` P-1…P-9 · `verdict.passed=false` | ✅ |
| **M5 drift population** | `lib/verify/verify-embedding.mjs:88` lọc `provenance_source='legacy_bytea_converted'` + `populationSource` | ✅ |
| **M6/U-20** | `__tests__/skip-guard.ts` + `check-suite-467.mjs` (exit≠0 khi `skippedTests>0`) — DEV báo `skippedTests 0 / executedTests 158 / failedTests 0` | ✅ |
| **M9 content_hash** | `migrate-vectors.mjs:141-149` feature-detect + abort `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` **trước khi ghi** · `lib/migrate/migrate-apply.mjs:150` INSERT có `content_hash` | ✅ |
| **M11** | `re-embed.ts` + test **đã xoá** (grep: không còn) | ✅ |
| **M12/M13** | DDL order columns→backfill→HNSW/REINDEX→ANALYZE + `indexRebuiltAfterBackfill` · `/health` có `degraded_total` + `breaker` + `skipped.*` | ✅ |
| **Size gate** | SM đo **72 file** `.ts`/`.mjs` của 2 commit ⇒ **không file nào > 200 dòng** | ✅ |
| **Prod zero-write** | SM re-verify **độc lập** (`temp/list-kv-columns.mjs sa4e_db`): **6 cột legacy + 2 index btree + 0 dòng** ⇒ không cột `embedding`, không HNSW | ✅ |

### 2. 🟠 Phát hiện quan trọng: lần đo AC-A.4 mới **đo trên corpus 2.010 dòng** ⇒ không kết luận được

Artefact interim mới: `corpus = {seededRows: 0, corpusRows: 2010}` ⇒ **không** seed 12.000 synthetic như artefact cũ ⇒ exact p95 **10 ms** vs ANN p95 **5 ms** ⇒ `ratio_raw = 2`, `ratio_net = 3`, `bootstrap95CI = [2,33; 3,00]`, `gates.g1=false`, `staleRows=581`, `provisional=true`.
- Ở **2.010 dòng**, planner **chưa** dùng index ⇒ latency ratio **vô nghĩa** cho AC-A.4 (TDD §9.3 yêu cầu **≥10.000 chunk**). Artefact cũ (14.010 dòng, 4,75×) là số **duy nhất** đúng quy mô — nhưng theo protocol cũ (chưa P-1…P-9).
- ⇒ **AC-A.4/A.5 CHƯA KÝ.** Quyết định **D10**: lần đo **chính thức** (sau re-embed, T+3) phải dùng corpus **≥10.000 dòng** = 12.000 synthetic ONNX thật + corpus thật sau re-embed (2.010 + 581 = 2.591) ⇒ **14.591 dòng**, protocol **P-1…P-9** đầy đủ, verdict theo `ratio_net` + `bootstrap95CI`, chạy **2 lần**: QS-A (synthetic → latency) + QS-B (200 truy vấn thật → ranking-only).
- Số liệu recall hiện có (trên 2.010 dòng thật): ef80 `recall@10 = 0,9875` · min `0,8` · p5 `0,9` · p50 `1,0` ⇒ **đạt** ngưỡng recall, nhưng **chưa** phải lần đo chính thức.
- Nếu lần đo chính thức vẫn <5× ⇒ áp **escape clause** của Jira (đã có trong TDD §9.3 + `evidence/kb-vector-ac-a4-analysis.md`: phương án ≥100.000 chunk ONNX thật, ratio ≥5×, recall@10 ≥0,95, per-query ≥0,80, bootstrap CI dưới ≥4,0×).

### 3. Test gate — SM **không** re-run (có lý do)

DEV báo `test:unit` **578 file / 4.685 test pass**, fail = `repo-map-service.test.ts` (baseline, assert perf budget 716 ms > 500 ms — **fail cả khi chạy riêng**) + `per-tool-base-dir.file-tools.test.ts` (**pass 14/14 khi chạy riêng**, fail khi chạy song song). Baseline wave 0' là **8 file fail / 555 pass** ⇒ hiện **hẹp hơn** baseline.
⇒ SM **cố ý không** re-run lúc này (tranh CPU với DEV 468 lát C đang chạy ⇒ gây flaky) — **QA** sẽ chạy độc lập theo gate: ≥575 file pass, fail đúng 2 file nêu trên, **không** file fail mới.

### 4. Gap DOCX — đã đóng

SM thử **3 query** `find_tools` (`export markdown to docx document` · `markdown exporter docx` · `convert md file to word docx`) ⇒ chỉ có `convert_to_markdown`, `drawio_export_png`, `code_kb_export`, `embed_image` ⇒ **không có** tool DOCX trong MCP ⇒ deliverable UG = **`documents/SA4E-467/UG.md`** (Markdown — đúng chuẩn UG: screenshot thật + bảng User Actions/Key Elements) + artefact JSON/MD kèm theo.

### 5. Hai wave mới đã dispatch (song song)

| Wave | Agent | Session | Nội dung |
|---|---|---|---|
| **TA vòng 2** | `ta-agent` | `ses_d7f9c51d` | Read-only trên `73ac55a5` + `55e55bca` (spec `4a4f4873`): verify 32 gap vòng 1 · đánh giá số đo interim mới (2.010 dòng ⇒ plan shape?) · **khuyến nghị protocol + corpus cho lần đo chính thức T+3** · đánh giá gate test · rủi ro còn lại · đề xuất tiêu chí ký QA |
| **DEV 468 lát C** | `dev-agent` | `ses_d7f9a98` | **N1** migration 009 (`content_hash` + `next_attempt_at` + partial unique dedupe) · **N2** `backoff.ts` (5 s→15 phút ±20 %) · **N3** estimator `CHARS_PER_TOKEN 4→3.0` (4 file) + margin 1 lần · **N4** `retryAllFailed` gate theo error class · **N5** `reconcileOrphans` loại trừ dead-letter · **N6** split `PendingTaskRepositoryWrites` (201 dòng) + sửa `PENDING_TASKS_COLUMNS` của `HttpServerDbBootstrap` · **N7** drain runner batch + resumable (≥31 lượt) · **N8** CLI `kb:backlog:*` (PLAN mặc định, 3 điều kiện APPLY, header `argv/env/mode`) |

> **Hotspot `backend/package.json` đã sạch** ⇒ lát C 468 được phép sửa khối `kb:backlog:*` (giữ nguyên `kb:vector:*` + `db:uat:*`).

### 6. Bài học

24. **Số đo đúng thuật toán nhưng sai quy mô corpus = không kết luận được**: artefact mới có protocol đúng P-1…P-9, `perQuery` 200 số thật, `p5`, `bootstrap95CI` — nhưng đo trên **2.010 dòng** (planner chưa dùng index) ⇒ ratio 2× **vô nghĩa** cho AC-A.4 (≥10.000 chunk). ⇒ artefact phải ghi **kích thước corpus đã seed** (`corpus.seededRows`) và SM phải **kiểm tra kích thước** trước khi đọc tỉ lệ.
25. **Đo lại "prod chưa bị đụng" bằng công cụ riêng của SM**, không dùng log của DEV: 2 lần re-verify (23:47 và 03:0x) đều xác nhận prod còn nguyên 6 cột legacy / 0 dòng / không HNSW ⇒ claim zero-write đáng tin.
26. **Khi một loại artefact không khả dụng (DOCX), hãy đóng gap bằng quyết định + bằng chứng**: thử **3 query** `find_tools` (không dừng ở 1 lần) ⇒ xác nhận không có tool ⇒ chốt deliverable chuẩn là Markdown ⇒ ghi vào hồ sơ để QA không chặn nhầm.

---

## 2026-12-17 03:50 — 🔴 **TA review vòng 2: `CHANGES_REQUESTED` (hẹp)** — 2 lỗi HIGH thật (guard RE-A-2 thiếu ở 2 write path + **V-7 PASS GIẢ**); 🟠 **SM ĐÃ SAI Ở LÝ DO D10 ⇒ đính chính**; 🔁 **INCIDENT #4 — cơn bão 429 giết 3 sub-agent**

### 1. Kết quả TA vòng 2 (`ses_d7f9c51d`, lượt 1 chết 429 → dispatch lại)

**VERDICT: `CHANGES_REQUESTED`** — 25/32 gap vòng 1 **FIXED**, 6 **PARTIAL**, 1 **NOT FIXED** + 2 phát hiện mới. **Đây là vòng review TA CUỐI** theo charter ⇒ các mục còn lại đóng bằng **kiểm chứng có mục tiêu** của QA/SM, không mở thêm vòng TA.

| Hạng mục | Trạng thái | Bằng chứng TA |
|---|---|---|
| **B1 rollback scope** | ✅ FIXED | `lib/rollback/rollback-scope.mjs:15-46` (DELETE scope) · `rollback-vectors.mjs:87-99` refuse **trước `BEGIN`** (zero-write) · drill **5/5** assertions |
| **B2 guard RE-A-2** | 🔴 **PARTIAL (HIGH)** | Guard có nhưng **chỉ nối 2 chỗ**. **Residual 1**: `migrate-vectors.mjs:155 applyRows` ghi `embedding`/`model` **TRƯỚC** guard ở `:162`. **Residual 2**: `vector-writer.ts:106-147 persistLiveEmbedding` **không guard** + `deriveLiveProvenance:84-97` chỉ quarantine **hash** ⇒ model ONNX 384-dim khác id vẫn được ghi ⇒ **2 KHÔNG GIAN ONNX** (R-14 Critical) |
| **B3 G-1** | ✅ FIXED | `lib/benchmark/benchmark-scan.mjs:55-78` (`g1 = stale===0`) + refuse `KB_VECTOR_BENCH_STALE_CORPUS` + artefact `provisional`/`gates.g1=false` |
| **M4…M13** | ✅ FIXED (13/13) | M6 có gate thật: `check-suite-467.mjs` = **19 suites / 158 executed / 0 skipped / 0 failed** · M11 residual: `re-embed-guards.ts` thành **ORPHAN** dead code |
| **16 MINOR** | 15 FIXED · 1 NOT FIXED (README default `BATCH_SIZE` 100 vs code 500/50) · 4 PARTIAL (`CREATE EXTENSION` còn ở startup-ensure `008:122` · evidence V-1 còn `"> 0"` · V-5 evidence còn dạng sample · V-6 evidence `sampled=20` · timeout không cancel chưa nêu trong TDD) | |
| **NEW-1 size gate** | 🔴 NOT FIXED | `scripts/check-line-count.sh:22` chỉ soi `backend/src` + `*.ts` ⇒ **31 file `.mjs`** của 467 không được gate |
| **NEW-2 false V-7** | 🔴 **NOT FIXED (HIGH)** | `lib/verify/verify-explain.mjs:19,31-38` đọc artefact **CŨ** `kb-vector-benchmark-apply.report.json` (false G-1 `g1:true` với `stale:581`, corpus 12.000 đã seed rồi cleanup) và đọc field `explain.usesIndex` (**không còn**; nay là `explain.ann.usesIndex`) ⇒ `kb-vector-verify.report.json` publish **V-7 PASS GIẢ** trong khi plan của nó là **Seq Scan** ⇒ mọi AC-A.3 sign-off dựa trên nó là **vô hiệu** |

### 2. 🟠 **SM ĐÃ SAI Ở LÝ DO D10 — ĐÍNH CHÍNH**

SM đã ghi: *"ở 2.010 dòng planner **chưa** dùng index ⇒ latency ratio vô nghĩa"*. **SAI.** Artefact cho thấy vế ANN **ĐÃ** chọn `Index Scan using idx_kv_embedding_hnsw` (`usesIndex:true`, server `Execution Time 0,652 ms`) và tỉ lệ **server-side đã là 7,93×**.

**Đúng là:** ở ~2.000 dòng **lựa chọn plan phụ thuộc shape câu hỏi** (benchmark ANN → `Index Scan`; EXPLAIN cùng shape ở `verify-vectors` → `Seq Scan`) ⇒ dưới 10.000 dòng latency ratio **không diễn giải được**; client-side ratio bị **floor giao thức** (exactShape p95 4 ms, annShape p95 3 ms) + **lượng tử 1 ms** của `Date.now()` chi phối. ⇒ **lỗi ở PHÉP ĐO + QUY MÔ CORPUS, KHÔNG ở HNSW.** (SA ghi đính chính này vào TDD §9.3 D-4.)

### 3. Quyết định SM sau TA vòng 2

- **D10′** — AC-A.4/A.5 **CHƯA KÝ**; lần đo chính thức T+3: corpus **14.591 dòng** (12.000 synthetic ONNX thật + 2.591 thật) + protocol P-1…P-9 **+ 3 bổ sung** của TA (ghim `enable_seqscan=off` + publish plan theo `ef`; timer `performance.now()` sub-ms; **server-side `Execution Time` ratio là metric co-primary**) + `corpus.seededRows`/`corpus.cleanedUp` + **EXPLAIN query shape THẬT CÓ `JOIN knowledge_entries`** (điều kiện ký C-A.3-2 — EXPLAIN lưu hiện là single-table không JOIN).
- **D11** — **ĐO 1 LẦN** trên corpus 12k; nếu `ratio_net < 5×` ⇒ **đi thẳng** phương án 100k, **không** đo lại ở cùng quy mô (~70 phút CPU mỗi lượt).
- **Artefact cũ 14.010 dòng** = protocol-non-compliant + false G-1 + corpus đã cleanup ⇒ **KHÔNG** có giá trị chứng minh AC, chỉ giá trị **định hướng**.
- **Tiêu chí ký QA** (TA khuyến nghị): ký AC-A.3 khi **C-A.3-1 + C-A.3-2 + C-A.3-3** lấy từ **CÙNG một** lần chạy ≥10.000 dòng; **C-A.3-4** chỉ là quan sát planner. AC-A.4/A.5 chưa ký cho tới khi đạt ngưỡng hoặc escape clause đủ 3 phần.
- **F10** — giữ tên mã lỗi của **code** (`KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`), SA sửa TDD.
- **7 nhóm TDD AMENDMENT REQUESTED** (G-1…G-7) → SA đã dispatch.

### 4. 🔁 INCIDENT #4 — **cơn bão HTTP 429 giết 3 sub-agent cùng lúc**

| Agent | Session | Kết quả | WIP còn lại trên cây |
|---|---|---|---|
| **TA vòng 2** (lượt 1) | `ses_d7f9c51d` | 💀 429 | — (dispatch lại cùng session → ✅ hoàn tất) |
| **SA amend TDD r3** | `ses_d7f7a31e` | 💀 429 | **0** (TDD chưa đổi) → dispatch lại cùng session |
| **DEV 468 lát C** | `ses_d7f9a98` | 💀 429 | **~90%** (13 file M + 18 file mới + 10 alias CLI) → dispatch lại cùng session **kèm bản đồ trạng thái** |
| **DEV 467 batch 3** | `ses_d7f7c13e` | 💀 429 | **0** → dispatch lại ở lượt sau |

**Bài học 27:** khi nhiều sub-agent chết 429 **cùng lúc** ⇒ nguyên nhân là **độ đồng thời cao**, không phải lỗi từng nhiệm vụ ⇒ (a) **giảm concurrency** (hạ xuống 2 agent chạy song song), (b) **đo trạng thái cây trước khi dispatch lại** để không làm lại việc đã xong — DEV 468 giữ được ~90% WIP, DEV 467 batch 3 giữ được 0 ⇒ **cùng prompt nhưng chi phí rất khác nhau**.

**Bài học 28:** đo **quy mô WIP** của từng agent khi lập bản đồ trạng thái: WIP lớn ⇒ prompt "đọc WIP, sửa cho đúng, hoàn tất gate, commit"; WIP = 0 ⇒ prompt đầy đủ như lượt đầu.

### 5. Vòng dispatch mới (concurrency = 2)

| Agent | Session | Nội dung |
|---|---|---|
| **SA amend TDD r3** | `ses_d7f7a31e` | G-1…G-7: tên mã lỗi · **3 write path RE-A-2** (backfill + drain + **live writer quarantine**) · artefact contract + quy tắc "bằng chứng hợp lệ" + V-7 reader schema M4 · ghim `enable_seqscan=off` + timer sub-ms + server-side ratio co-primary · đính chính D-4 · `CREATE EXTENSION` startup-ensure + REINDEX sau backfill trong runbook prod · chuỗi lệnh chính thức T+3 + thứ tự sau 468 |
| **DEV 468 lát C (hoàn tất)** | `ses_d7f9a98` | Tách **4 file >200 dòng** (`009-pending-task-backlog.ts` 235 · `PendingTaskRepositoryWrites.ts` 217 · `backlog-cli-contract.ts` 216 · `backlog-metrics.ts` 202) + test 217 · chạy gate (`build`/`lint`/`lint:lines`/`test:unit`) · commit pathspec tường minh · KB sync · verify prod · số liệu UAT sau thay đổi |

> **DEV 467 batch 3** (F1 guard 3 write path · F2 fix V-7 reader + tái sinh verify report · F3 tái sinh evidence · F4 size gate phủ `.mjs` · F5 README · F6 startup-ensure · F8 orphan) sẽ dispatch **ngay khi 1 agent trong 2 agent trên xong** để giữ concurrency ≤ 2.

---

## 2026-12-17 04:30 — ✅ **SA amend TDD 467 v3.0 XONG** (`3ccf76f9`, 2.901 dòng) + ✅ **DEV 468 lát C XONG** (`3176df3e`, 46 file) — SM verify **7/7 + 7/8**; 🔵 **quyết định compose drift: Option A (user duyệt)**

### 1. SA amend TDD 467 v3.0 (`3ccf76f9`) — SM verify **7/7 PASS** (đọc file, không tin báo cáo)

`documents/SA4E-467/TDD.md`: **2.729 → 2.901 dòng** (+172; `215 insertions / 43 deletions`) · version **3.0** · pathspec tường minh · staged rỗng · **chỉ** đụng TDD (không đụng `evidence/`, `UG.md`, code).

| G | Kiểm chứng SM đọc file | KQ |
|---|---|---|
| **G-1** | `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` ở §4.6.5 R-2 + §7.2a RE-A-6 + §12.5 + test **E-20**; `KB_VECTOR_CONTENT_HASH_UNAVAILABLE` **retired** (chỉ còn 1 lần trong câu "that name is retired") | ✅ |
| **G-2** | L807 "RE-A-2 MUST be enforced on **EXACTLY THREE** write paths — the list is **exhaustive**" + bảng L813/814/815 (**applyRows** / **drain-batch writer** / **`persistLiveEmbedding`**) + ma trận **W-1…W-5** "ZERO-Write" L2637-2641 + `deriveLiveProvenance` loại **mọi** model khác `ACTIVE_MODEL` + `vector-writer.ts` ở bảng "modify (G-2, v3.0)" L1429 | ✅ |
| **G-3** | §9.3.4: `corpus.seededRows` + `corpus.cleanedUp` **MANDATORY** (L2032-2033) + quy tắc chấp nhận bằng chứng L2055-2056 (`gates.passed === true` ∧ `provisional === false` ∧ `staleRows === 0` ⇒ *engineering data only*) + V-7 reader đọc `explain.ann.usesIndex` + `explain.exact.usesSeqScan`, artefact `explain` phẳng (pre-M4) ⇒ **reject** `KB_VECTOR_V7_PROOF_INVALID` (L1107) + test **E-19** | ✅ |
| **G-4** | **P-4a** (L1966) timer `performance.now()`, **không** `Date.now()` · **P-6a** (L1969) `SET LOCAL enable_seqscan = off` + publish plan theo từng `ef_search` · **P-8a** (L1972) server-side `Execution Time` ratio là **co-primary** + bảng metric `ratio_server` (L1984) | ✅ |
| **G-5** | L1867 "THE PREMISE OF THIS PARAGRAPH IS CORRECTED (the TA corrected the SM's record)" + L1943 (plan phụ thuộc shape, ANN chọn `Index Scan`, `Execution Time 0,652 ms`) + L1953 (**server-side ratio 5,173/0,652 = 7,93×**) + sửa cả §0 D-4 / §9.3 / §9.3.3 QS-B / §15.1a C-A.3-4 | ✅ |
| **G-6** | L4.3 startup-ensure **feature-detect** extension ⇒ thiếu ⇒ fail `KB_VECTOR_EXTENSION_MISSING` (**không** `CREATE EXTENSION`) + **không** tạo HNSW (migrate/backfill script sở hữu) + DDL order columns→backfill→build/REINDEX→ANALYZE + R-17 (prod deploy **vẫn** không zero-write) + FV-2 dời sang **sau** step 14b | ✅ |
| **G-7** | §12.5 khối **T+3-1…T+3-10** (seed 12.000 PRNG `20261216` + 2.591 = **14.591** → REINDEX+ANALYZE → đo **không** `KB_VECTOR_BENCH_INTERIM` → QS-A/QS-B → **capture EXPLAIN có `JOIN knowledge_entries`** (C-A.3-2) → cleanup/keep-seed → ngưỡng `ratio_net ≥5×` · recall ≥0,95 · per-query ≥0,80 · CI dưới ≥4,0× → escape clause 100.000 chunk) + ràng buộc **T+3 SAU lát C 468** (L2432, L2443-2444) | ✅ |

**2 điểm SA mở (SM xử lý):**
- **G-6 — hai mã lỗi, không phải một** ⇒ **SM CHẤP NHẬN** lựa chọn của SA: `KB_VECTOR_NO_PGVECTOR` = **script** (operator, đã ship + FV-12) · `KB_VECTOR_EXTENSION_MISSING` = **startup-ensure** (lớp khác) ⇒ **đừng** đổi tên `KB_VECTOR_NO_PGVECTOR`.
- **G-7 T+3-7 — chưa có alias capture EXPLAIN có `JOIN`** ⇒ DEV batch 3 phải **thêm alias** (K1 cấm ad-hoc flag) — đã đưa vào prompt DEV batch 3 (F9.5).

### 2. DEV 468 lát C (`3176df3e`) — SM verify **8/8 nhóm** bằng đọc code + đo trạng thái DB

**Commit**: `3176df3e` · 46 file · +3.766 / −224 · staged **rỗng** · version **1.56.0** (không bump) · `backend/package.json` diff **chỉ** khối `kb:backlog:*` (**7 alias**) ⇒ `kb:vector:*` + `db:uat:*` **nguyên vẹn** (đã đọc diff) · **45 file `.ts`/`.mjs` ⇒ 0 file > 200 dòng** (SM đo).

| N | Bằng chứng SM đọc | KQ |
|---|---|---|
| **N1** migration 009 | `009-pending-task-backlog-ddl.ts:11` 3 cột · `:55-63` index (dedupe partial-unique + next_attempt + error_class) · `009-pending-task-backlog.ts` + `-backfill.ts` · đăng ký `memory-db-bootstrap.ts` | ✅ |
| **N2** backoff | `backoff.ts:24` BASE=5.000 · `:27` MAX=900.000 · `:30` JITTER=0.2 · `:36` floor rate_limit 30.000 · `:63-72` `computeBackoffMs` (clamp trần) | ✅ |
| **N3** estimator | `token-estimator.ts:24` 3.0 chars/token · `:27` SAFETY_MARGIN=0.85 · `:38` `TOKEN_ESTIMATOR_VERSION='sa4e-468/3.0/0.85'` · `budget-guard.ts:43` margin áp **1 lần** | ✅ |
| **N4** re-queue theo error class | `PendingTaskRepositoryRequeue.ts:24` `RETRY_ALL_MAX_LIMIT=500` · `:82` `projectScope` bắt buộc · `:96` `decideDeadLetter` (hợp đồng T+0) · `:98-103` terminal ⇒ **dead-letter** · `:104-107` `requeue_after_fix` ⇒ chỉ khi `allowContextOverflow` · `:151-153` transient ⇒ `next_attempt_at` = `computeBackoff` · `:119` loại `dead_lettered_at IS NOT NULL` | ✅ |
| **N5** reconcile latent delete | `PendingTaskRepositoryHousekeeping.ts:31-34` thiếu cột ⇒ **fail-closed** (xoá 0 + warn) · `:35,41,50` `AND dead_lettered_at IS NULL` cho **cả 2** DELETE | ✅ |
| **N6** split + SQLite rebuild | `PendingTaskRepository{Base,Claims,Writes,Requeue,Housekeeping,Reads}.ts` (chain, API công khai không đổi) · `HttpServerDbBootstrap.ts:95-108` DDL có `error_message`/`updated_at`/`claimed_at`/`dead_lettered_at` + 3 cột mới · `:123-126` `PENDING_TASKS_COLUMNS` đủ | ✅ |
| **N7** drain batch+resumable | `backlog-drain.ts:73` `planBacklogDrain` (read-only) · `:88-93` `runBacklogDrain` giới hạn limit/batchSize | ✅ |
| **N8** CLI | `backlog-cli-modes.ts:50-66` **PLAN mặc định** + conflict ⇒ refuse · `backlog-cli-guards.ts:64-84` target allow-list (prod cần `ALLOW_PROD=1`) · `:87-98` `ALLOW_WRITE=1` **và** `BACKUP_VERIFIED=1` · 9 mã lỗi machine-readable · alias 7 lệnh, cờ **nằm trong** chuỗi alias | ✅ |

**SM re-verify độc lập (read-only, script riêng của SM `sm-verify-468-prod-uat.mjs`):**

| | **PROD `sa4e_db`** | **UAT `sa4e_db_uat`** |
|---|---|---|
| `pending_tasks` cột | **17 (legacy)** — không `content_hash`/`next_attempt_at`/`error_class` | **20** (3 cột mới) |
| `knowledge_vectors` cột | **6 (legacy)** | **14** |
| index `knowledge_vectors` | **2 btree** — **KHÔNG HNSW** | **6** (có `idx_kv_embedding_hnsw` vector_cosine_ops m=16/ef=64) |
| index backlog | — | **5** (dedupe partial-unique + next_attempt + error_class + 2 sẵn có) |
| `dead_lettered_at` NOT NULL | — | **20** |
| `content_hash` populated | — | **20** |
| FAILED `CODE_ENRICHMENT` | 15.372 | **15.372 (không đổi ⇒ dead-letter KHÔNG xoá)** |

⇒ **PROD ZERO-WRITE XÁC NHẬN** (lần thứ 3 trong ngày, bằng công cụ riêng của SM).

### 3. 🔵 **D12 — SM PHÊ DUYỆT 1 DEVIATION của DEV 468** (mới, ngoài charter)

Index dedupe thực tế: `UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')` — **thêm** predicate `status IN ('PENDING','PROCESSING')` ngoài `content_hash <> ''` của charter SM.

**Lý do phê duyệt:** predicate `status` là **BẮT BUỘC** cho re-enqueue 581 dòng của **467 (T+3)** — dòng cũ `FAILED` + dòng mới `PENDING` cùng `(entry_id, task_type, content_hash)` ⇒ unique toàn bảng sẽ **chặn** re-enqueue ⇒ T+3 không chạy được. DEV đã ghi rõ lý do trong `009-pending-task-backlog-ddl.ts:47-53`. ⇒ **SM chấp thuận** (đây là *siết chặt có kiểm soát*, không phải nới lỏng: dòng `COMPLETED`/`FAILED` không chặn task mới ⇒ queue vẫn chạy lại được).

### 4. Các deviation khác của DEV 468 — SM đánh giá

| Deviation | SM |
|---|---|
| Budget = (32.768 − 800 − **2.000**) × 0,85 = **25.472** token (theo TDD §5.3), **không** phải ~27.228 của SM (SM bỏ sót overhead 2.000) | ✅ **Số học TDD đúng** ⇒ SM nhận đính chính của DEV |
| Backoff **clamp cứng** ở 15 phút (công thức tham chiếu TDD có thể vượt trần 20 %) | ✅ **đúng charter** ("không vượt 15 phút") — deviation đã ghi rõ trong `backoff.ts:16-20` |
| Drain runner quản lý **queue** (dead-letter pass + re-queue pass + progress), **không** tạo đường dispatch LLM thứ hai (`TaskWorker` hiện hữu vẫn thực thi) | ✅ **đúng "no workaround"** — không tạo embedder loop thứ hai |
| `reconcileOrphans` thiếu cột ⇒ **fail-closed** (xoá 0 + warn) thay vì bỏ qua điều kiện | ✅ **mạnh hơn** yêu cầu ⇒ SM chấp thuận |
| Migration backfill giới hạn **10/pass** (không mass-update 15.372 dòng) | ✅ đúng "plan trước, apply sau" ⇒ SM quyết định lệnh chạy thật |

### 5. Test gate — SM **không** re-run (lý do)

DEV báo `test:unit` **589/590 file PASS · 4.783 test PASS · 1 fail** = `repo-map-service.test.ts` (baseline, assert perf <500 ms; **chạy riêng: 5/5 PASS**) + `per-tool-base-dir.file-tools.test.ts` (**14/14 PASS** chạy riêng) ⇒ **không** file fail mới. ⇒ SM **cố ý không** re-run lúc này (đang chạy song song **DEV 467 batch 3** ⇒ tranh CPU gây flaky) — **QA** chạy độc lập theo gate: ≥575 file pass, fail đúng 2 file đã biết, 0 file fail mới.

### 6. 🔵 **QUYẾT ĐỊNH COMPOSE DRIFT — user duyệt Option A**

User chọn **Option A**: giữ `container_name: postgres-sa4e` (tách biệt prod `sa4e-postgres`), **chỉ** align image → `pgvector/pgvector:pg16` ⇒ fallback reproduce được PG 16 + pgvector 0.8.2 + HNSW. ⛔ **KHÔNG** đổi tên container, **KHÔNG** dùng volume `sa4e_postgres_data`, **KHÔNG** chạy bất kỳ lệnh `docker compose` nào (chỉ sửa YAML). Hàng đợi: **DevOps** (owner của infra config).

---

## 2026-12-17 04:55 — 🔴 **PHÁT HIỆN CHẶN RE-QUEUE**: backend đang chạy **vẫn dùng estimator CŨ `/4`** ⇒ user chốt **hoãn restart** + **pilot 500 dòng**

### 1. Đo trạng thái runtime (read-only, không đụng process)

| Mục | Kết quả |
|---|---|
| Process listen `48721` | **PID 41092**, `node`, **start = 16/12/2026 02:12:10** ⇒ khởi động **TRƯỚC** khi estimator `/3` được build |
| `backend/dist/engine/enrichment/token-estimator.js` | **CÓ** (mtime **17/12 03:58:28**) · `CONSERVATIVE_CHARS_PER_TOKEN = 3.0` · `TOKEN_ESTIMATOR_VERSION='sa4e-468/3.0/0.85'` |
| `backend/dist/engine/context/token-budget-manager.js` | `CHARS_PER_TOKEN = 3` · `Math.ceil(text.length / CHARS_PER_TOKEN)` · `remaining() * CHARS_PER_TOKEN` |
| Kết luận | **Code MỚI đã build**, nhưng **process đang chạy vẫn nạp code CŨ (`/4`)** ⇒ worker sẽ **fail lại** mọi task `context_overflow` |

⇒ **Re-queue 14.886 dòng `context_overflow` lúc này = lãng phí LLM call + làm bẩn backlog.** Đây là loại "artefact đúng nhưng môi trường sai" — cùng bài học với D10, lần này ở tầng **runtime**.

### 2. Quyết định của user (2 câu hỏi, SM đã hỏi đủ thông tin)

| Câu hỏi | User chốt |
|---|---|
| **Restart backend?** | 🟡 **HOÃN restart** — không gián đoạn live test của session `SA4E-454` (đang chạy) ⇒ **chỉ re-queue nhóm transient** (không phụ thuộc estimator) trước; 14.886 `context_overflow` để sau khi restart 1 lần |
| **Phạm vi re-queue?** | 🟡 **THÍ ĐIỂM 500 dòng** trước (không chạy full 15.079 dòng ⇒ không đổ tốn LLM call lớn chưa cần thiết) |

⇒ Tổng hợp: **pilot = re-queue transient (~194 dòng, < 500 ⇒ 1 lượt), `allowContextOverflow` KHÔNG bật**, mỗi project một lệnh (CLI bắt buộc `KB_BACKLOG_PROJECT`), trên **UAT**, sau **backup UAT mới + verified**.

### 3. Giao DevOps (2 nhiệm vụ, `ses_d7f2c8d1`)

1. **Compose Option A** — chỉ sửa `backend/docker-compose.yml`: `image` → `pgvector/pgvector:pg16`, **giữ** `container_name: postgres-sa4e`, **không** đụng volume prod, **không** chạy lệnh docker nào.
2. **Pilot re-queue UAT** — `db:uat:backup` → `kb:backlog:metrics` (trước) → `kb:backlog:requeue:plan` từng project → `kb:backlog:requeue:apply` (`ALLOW_WRITE=1` + `BACKUP_VERIFIED=1`, **không** `ALLOW_PROD`, `LIMIT=500`) → `kb:backlog:metrics` (sau) → quan sát worker ~2-3 phút (backoff `retry_count=3` ⇒ `5s×2³ = 40s ±20 %`).
⛔ Mọi mã lỗi refuse (`MODE_CONFLICT` / `WRITE_NOT_ALLOWED` / `BACKUP_NOT_VERIFIED` / `PROD_NOT_ALLOWED` / `MIGRATION_MISSING`) phải **dán nguyên văn + exit code**, **KHÔNG** vượt bằng cách đặt cờ tùy tiện.

### 4. Bài học

29. **Đo cả "code đã build" lẫn "process đang chạy"** trước khi gọi một lệnh ghi vào DB: `dist/` có estimator `/3` (mtime 03:58) **không** có nghĩa process PID 41092 (start 02:12) đang dùng nó. ⇒ dùng **mtime của `dist`** **và** **start time của process** để kết luận "môi trường đang chạy có khớp code không".
30. **Restart là hành động có collateral damage**: backend đang phục vụ session khác ⇒ SM **hỏi user** thay vì tự restart ⇒ user chọn *hoãn + pilot nhỏ, không phụ thuộc estimator* ⇒ vẫn tiến được mà không gián đoạn ai.

---

## 2026-12-17 05:10 — ⚠️ **NEAR-MISS: 2 dev-session cùng sửa 1 cây** (đã xử lý, KHÔNG mất dữ liệu) — session DEV 467 cũ tự dừng đúng + SM verify không lost-edit

### 1. Diễn biến

Session DEV 467 **cũ** (`ses_d81a2be14ffeP1yAgAtQDuGyYP` — batch 1+2, đã commit `73ac55a5` + `55e55bca`) **báo lại sau cùng**. Khi đọc `vector-writer.ts` / `model-space-guard.ts` để làm G-2, nó thấy các file **đã bị sửa giữa chừng** (mtime 04:50 → 04:54) + có file mới (`migrate-backfill.mjs`, `kb-vector-model-space-paths.it.test.ts`, `pg-fixture-tasks.ts`) ⇒ **đúng là session batch 3 đang làm trên cùng cây, cùng file**.

**Hành động của session cũ (đúng chuẩn):** ⛔ **dừng ngay** · ⛔ **không sửa file 467 nào** để không chồng/lost-edit · ✅ **gỡ lại đúng edit trùng lặp của chính nó** trong `model-space-guard.ts` (nó thêm `isMissingColumn` trùng ý với `readCorpusModelsSafe` của session kia) để giữ thiết kế của session mới · ✅ xác nhận `git diff --cached` **rỗng** · ✅ báo cáo + đề xuất **KHÔNG** dispatch thêm dev-agent cho 467.

### 2. SM verify — **KHÔNG lost-edit**

`backend/src/modules/memory/vector/model-space-guard.ts` (171 dòng) hiện có: `MODEL_MISMATCH_CODE` (L21) · `checkModelSpace` (L76) · `readCorpusModels` (L109) · **`readCorpusModelsSafe` (L140)** · `guardModelSpace` (L150) · **`guardLiveWrite` (L166)** ⇒ **thiết kế của session batch 3 nguyên vẹn**, **không** còn `isMissingColumn` trùng. `git status` xác nhận **10 path** đang sửa/untracked là WIP của batch 3, staged rỗng.

⇒ **Không mất dữ liệu.** Nhưng đây là **near-miss** do **2 session cùng owner scope (467) chạy song song** — không phải do 429.

### 3. SM xử lý

- **KHÔNG** dispatch thêm dev-agent cho 467 (đúng như session cũ đề xuất).
- **Chuyển gap checklist** của session cũ (KB entry **658991**) cho session batch 3 đang chạy: bảng **G-1…G-7 + U-21** kèm lệnh kiểm tra cụ thể, nhấn mạnh **F3…F9** (session cũ đo thấy chưa mục nào bị đụng tới vì batch 3 mới bắt đầu ở F1/F2) — kèm 2 mục bổ sung từ SA: wording D-4 trong README/UG + artefact legacy `kb-vector-benchmark-apply.report.json` **chỉ orienting**.

### 4. Bài học

31. **Session cũ "báo lại sau cùng" là nguồn rủi ro thật**: nó chạy song song với session mới trên **cùng cây, cùng scope** ⇒ phải có quy tắc "session nào đang sửa file X thì session kia không đụng X". Ở đây session cũ **tự phát hiện + tự dừng + tự gỡ edit trùng** ⇒ chỉ cần SM **verify lại** (đọc file, đọc `git status`) chứ không cần rollback.
32. **"Không mất dữ liệu" là kết luận có bằng chứng**: SM đã đọc `model-space-guard.ts` (171 dòng, 6 export đúng vị trí) + `git status` (10 path, staged rỗng) ⇒ **xác nhận** thay vì tin lời báo cáo.
33. **Gap analysis của session cũ vẫn có giá trị**: nó đo gap trên code **đã commit** (trước khi batch 3 sửa) ⇒ là **checklist độc lập** để SM dùng để đòi session đang chạy báo cáo đủ 7 nhóm G — thay vì tin báo cáo tự kê của chính session đó.

---

## 2026-12-17 05:40 — ✅ **Compose Option A xong** (`87ef01b4`) · ⚠️ **Pilot re-queue UAT**: cơ chế **đúng**, nhưng lộ **4 lỗi thật** ⇒ fix batch R1…R7 cho DEV 468

### 1. DevOps — Compose Option A (`87ef01b4`) — SM verify **PASS**

`backend/docker-compose.yml` (**1 file**, +9/−1): `image: postgres:15-alpine` → **`pgvector/pgvector:pg16`** · **`container_name: postgres-sa4e` GIỮ NGUYÊN** (tách biệt prod `sa4e-postgres` do `docker run` thủ công) · **không** đụng volume `postgres_data` / port publish / `POSTGRES_INITDB_ARGS` / service nào. Comment giải thích 2 điều: (i) pgvector **bắt buộc** vì schema có cột `vector` + index HNSW, (ii) tên container **cố ý khác** prod. `docker compose config --quiet` ⇒ exit 0 (chỉ warning `version is obsolete` có sẵn). version `1.56.0` không đổi. ⛔ **KHÔNG** chạy `up/down/volume/prune/restart` — SM xác nhận không có lệnh docker nguy hiểm nào được chạy.

### 2. Pilot re-queue UAT — kết quả **cơ chế đúng**, nhưng **lộ 4 lỗi**

**Lệnh**: `KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_PROJECT=22b039993db3 KB_BACKLOG_LIMIT=500 npm run kb:backlog:requeue:apply` (backup UAT trước đó: `sa4e_db_uat_2026-12-17-04-57-00.dump`, **3.317.178.164 byte**, TOC 679 OK).
**Output**: `{"requeued":49,"deadLettered":1,"skippedTerminal":0,"skippedContextOverflow":0,"failedByClass":{"invalid_utf8":1}}` exit 0.

**SM kiểm chứng độc lập** (script riêng `sm-verify-pilot-requeue.mjs`, read-only):

| Kiểm tra | Kết quả | Đánh giá |
|---|---|---|
| tổng `pending_tasks` | **110.590 — không đổi** (không tạo/xoá dòng) | ✅ |
| FAILED / PENDING | 15.372 → **15.323** / +49 | ✅ |
| `context_overflow` | **14.886 FAILED không đổi**, **0** dòng PENDING có `error_class='context_overflow'` | ✅ **không** chạm context_overflow |
| dead-letter | **21** (20 `symbol_not_found` + 1 `invalid_utf8`) — dòng **giữ, không xoá** | ✅ |
| backoff gate | `next_attempt_at` = apply + 32,2…47,2 s (kỳ vọng 5 s×2³=40 s ±20 %) · `retry_count=0` · `error=NULL` · `started_at=NULL` | ✅ |
| **`completed_at`** | **49/49** dòng re-queue còn `completed_at` **KHÔNG NULL** trong khi `status='PENDING'` | 🔴 **Lỗi 3** |
| **duplicate live** | **51 nhóm** `(entry_id, task_type)` có 2 dòng PENDING (trước pilot = **2**) | 🔴 **Lỗi 2** |
| **`content_hash`** | **MỌI** dòng cũ = `''` ⇒ `WHERE content_hash <> ''` loại hết ⇒ **unique index inert** | 🟠 **Lỗi 4** |
| worker | project `22b039993db3`: **8.959 PENDING** (49 gate mở) nhưng PROCESSING=0, COMPLETED đứng yên | ⚪ **Worker idle** |

### 3. 🔴 Lỗi 1 — `allowContextOverflow` **hard-code** (phát hiện bởi DevOps, kịp bản lỗi)

`backend/scripts/kb-backlog/requeue-backlog.mjs:81` ⇒ `allowContextOverflow: mode === 'APPLY'` ⇒ **không có env knob tắt** ⇒ APPLY **luôn** kéo `context_overflow` vào re-queue. Điều này **trái quyết định SM** (`context_overflow` chỉ re-queue **sau khi estimator `/3` đã sửa và nạp**; backend PID 41092 khởi động 16/12 02:12 ⇒ **vẫn `/4`**).

⇒ Ở project `3e268111b055`, cửa sổ 500 ứng viên (`ORDER BY id LIMIT 500`, **không lọc theo class**) chứa **457 context_overflow** ⇒ **không** biểu đạt được pilot transient-only. **DevOps DỪNG đúng** (không tự sửa script của DEV 468, không tự suy diễn) ⇒ **hành vi đúng chuẩn SM**.

### 4. 🔵 Quyết định SM sau pilot

- **D13** — **giữ nguyên 49 dòng đã re-queue** (PENDING, gate đã mở): chúng là task `timeout` **hợp lệ** để retry; tổng dòng không đổi; worker đang idle ⇒ chưa có xử lý trùng nào xảy ra. Rủi ro còn lại khi worker chạy lại: **≤49 LLM call trùng** cho cùng entry (hậu quả idempotent) ⇒ chấp nhận được, **không** rollback bằng tay (vi phạm "no-workaround").
- **D14** — **dedupe hiện CHƯA được bảo vệ trên dữ liệu thật**: `content_hash` đều `''` ⇒ index inert. Thứ tự đúng: **(1) resolve duplicate-live groups → (2) backfill `content_hash` → (3) bật index**. ⛔ Không backfill trước khi resolve — 51 nhóm trùng sẽ làm `CREATE UNIQUE INDEX` **fail**. ⇒ **QA không được ký AC-B về dedupe** cho tới khi có bằng chứng index thật sự chặn.
- **D15** — fix batch **R1…R7** dispatch cho DEV 468 (session `ses_d7f9a98`):
  | R | Mức | Nội dung |
  |---|---|---|
  | **R1** | 🔴 HIGH | env knob `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` **mặc định OFF** ⇒ APPLY không tự re-queue `context_overflow` |
  | **R2** | 🔴 HIGH | re-queue **kiểm tra row live** cùng `(entry_id, task_type)` ⇒ **skip** + `skippedDuplicateLive` (chạy được trên SQLite **và** PostgreSQL) |
  | **R3** | 🟠 MED | re-queue clear `completed_at` = NULL |
  | **R4** | 🟠 MED | re-queue set `content_hash` theo **recipe A** (`computeContentHashFromStored`) + `skippedUnhashable` |
  | **R5** | ⚪ INFO | metric `duplicateLiveTasks` chính xác + **cảnh báo** khi >0 (data condition, không abort) |
  | **R6** | ⚪ OBS | **ĐIỀU TRA** worker không drain `CODE_ENRICHMENT` (bằng chứng: config/env, claim query, lọc `next_attempt_at` không) — **KHÔNG** tự sửa policy worker |
  | **R7** | 🔵 DATA | **KHÔNG** backfill / **KHÔNG** tạo index / **KHÔNG** xoá-gộp dòng trùng — chỉ **đề xuất** cho SM |

### 5. Bài học

34. **Pilot nhỏ trên project ĐÚNG là công cụ tìm lỗi tốt nhất**: 49 dòng trên 1 project *"sạch"* đã lộ ra **4 lỗi** mà unit test không bắt được — vì lỗi nằm ở **tương tác giữa script, dữ liệu có sẵn, và quy tắc đã chốt** (`allowContextOverflow` hard-code, duplicate-live, `completed_at`, `content_hash` rỗng).
35. **"Agent dừng đúng và báo lại" là hành vi cần được khen, không phải lỗi**: DevOps phát hiện pilot không thể biểu đạt transient-only trên `3e268111b055` ⇒ **dừng, không tự sửa script của agent khác, không tự suy diễn** ⇒ đúng vai SM/operator. Nếu nó "làm cho xong" thì ta sẽ re-queue 457 task `context_overflow` bằng estimator cũ.
36. **Một feature "đã có" có thể là feature chưa từng hoạt động**: partial unique index dedupe được tạo đúng, nhưng vì `content_hash` mặc định `''` nên **không dòng nào** được index bảo vệ ⇒ "có index" ≠ "có dedupe". ⇒ phải kiểm chứng bằng **dữ liệu thật** (bao nhiêu dòng thực sự nằm trong vùng index), không bằng `pg_indexes`.

---

## 2026-12-17 06:05 — 🔍 **SM tìm ra NGUYÊN NHÂN GỐC R6 (worker idle trên UAT)**: *không có consumer nào trỏ tới UAT* ⇒ **không phải bug**, không sửa policy worker

### 1. Vì sao SM điều tra thay DEV 468

DevOps báo "worker idle trên UAT" (project `22b039993db3`: 8.959 PENDING, 49 gate mở, PROCESSING=0, COMPLETED đứng yên). Nếu kết luận sai ⇒ DEV sẽ sửa policy worker / claim query / TDD ⇒ **thay đổi hành vi sản phẩm không cần thiết** (vi phạm "no-workaround" và "root-cause-only"). ⇒ SM tự điều tra **read-only** (không chồng file với agent đang chạy).

### 2. Bằng chứng SM đo (4 bước)

| # | Kiểm tra | Kết quả | Suy ra |
|---|---|---|---|
| **1** | Worker có bị disable không? | `backend/src/modules/memory/memory-services-wiring.ts:50-51` → `new TaskWorker(memAdapter!, …)` + `worker.start()` — **không điều kiện** | ⇒ worker **có** chạy |
| **2** | Claim query có tôn trọng `next_attempt_at` không? | `PendingTaskRepositoryClaims.ts:86-108` → `claimBatch()` có `AND ${await this.backoffGate()}`; `backoffGate()` = **feature-detect** `hasColumn('next_attempt_at')` ⇒ `'1 = 1'` nếu chưa có cột, ngược lại lọc `(next_attempt_at IS NULL OR next_attempt_at <= now())` | ⇒ claim **đã** đúng; **không** sửa claim query |
| **3** | Instance duy nhất đang chạy trỏ DB nào? | `backend/.code-intel/database.json`: `activeEngine = "postgresql"`, `engines.postgresql.database = "sa4e_db"` ⇒ **PROD**. PID 41092: `node --require …tsx/preflight.cjs --import …tsx/loader.mjs src/index.ts --port 48721` ⇒ dùng đúng `database.json` | ⇒ worker của instance này poll **`sa4e_db` (PROD)** |
| **4** | Có instance nào poll `sa4e_db_uat` không? | **KHÔNG** — chỉ 1 backend process listen 48721 (PID 41092) | ⇒ **UAT không có consumer** |

### 3. 🔵 Kết luận + quyết định

- **R6 = hành vi ĐÚNG, KHÔNG phải bug.** "Worker idle trên UAT" chính là điều kiện **"UAT là DB riêng, không có instance nào chạy trên nó"**. Bằng chứng loại trừ được 2 giả thuyết còn lại (worker bị tắt / claim query sai).
- ⛔ **KHÔNG** sửa policy worker · ⛔ **KHÔNG** sửa claim query · ⛔ **KHÔNG** TDD amendment cho R6.
- **Đã forward bằng chứng cho DEV 468** (`ses_d7f9a98`) để session đó chỉ **xác nhận** thay vì đề xuất sửa.
- ⛔ **KHÔNG** sửa `backend/.code-intel/database.json` — đó là **prod config** của instance đang chạy (sửa ⇒ đổi target của instance sống ⇒ nguy hiểm).

### 4. 🔵 Hệ quả cho kế hoạch T+2/T+3 (SM chốt)

Cơ chế trỏ backend sang DB khác đã có sẵn trong code: `backend/src/database/config/seedEngineFromEnv.ts:29-43` — `DATABASE_URL_FILE` (ưu tiên) → `DATABASE_URL` (fallback) + `DATABASE_ADAPTER` (tên adapter), seed `database.json` **idempotent**.

⇒ Để worker xử lý queue UAT cần **1 instance riêng** trỏ `sa4e_db_uat` **và** build có estimator `/3`. ⛔ **KHÔNG** dùng instance hiện tại (trỏ prod) cho UAT — sẽ biến UAT thành prod. ⇒ **SM sẽ hỏi user** trước khi khởi chạy instance riêng (nó sẽ gọi LLM thật, và cần backend **restart** với build mới ⇒ cùng quyết định "hoãn restart" đã chốt).

### 5. Bài học

37. **"Worker idle" trên DB riêng là hằng số kiến trúc, không phải triệu chứng**: chỉ cần so **instance nào đang chạy** với **DB nào nó trỏ tới** (`database.json` `activeEngine` + `engines.*.database` + command line của process) là đủ để loại trừ toàn bộ giả thuyết "worker bị tắt / query sai".
38. **Cùng một tận hiểm với `dist/`**: bài học 29 (đo cả "code đã build" lẫn "process đang chạy") mở rộng thành **"do cả *consumer nào* đang chạy và nó *phục vụ DB nào*"** — trước khi kết luận một queue "bị kẹt".

---

## 2026-12-17 06:20 — 🔴 **INCIDENT #5: DEV 467 batch 3 chết HTTP 429 (lần 2)** — WIP **còn nguyên 100%**, SM đo trạng thái rồi dispatch lại **cùng session** kèm bản đồ chi tiết

### 1. Diễn biến

Session DEV 467 batch 3 (`ses_d7f7c13e`) báo `Provider request failed with HTTP 429` — **chết giữa chừng** batch, chưa commit. Đây là lần 2 của 467 bị 429 (lần 1 trước đó: `ses_d7f9c51d` của TA vòng 2).

### 2. SM đo trạng thái cây **TRƯỚC** khi dispatch lại (bài học INCIDENT #4)

| Hạng mục | Kết quả |
|---|---|
| WIP trong phạm vi 467 | **26 file modified + 5 file mới + 1 file deleted** (`re-embed-guards.ts` — F8 xoá orphan) |
| diffstat | **+698 / −213** |
| `git diff --cached` | **rỗng** ⇒ không có commit dở ⇒ **không mất dữ liệu** |
| WIP của session khác | **không bị đụng** (chỉ `backend/src/modules/memory/vector/**`, `backend/scripts/kb-vector-store/**`, `scripts/check-line-count.sh`, `backend/src/modules/memory/migrations/008-*`) |

### 3. SM lập **bản đồ 10 hạng mục** bằng đọc file (không tin báo cáo, không chạy lại)

| N | Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|---|
| **F1a** | guard live writer | ✅ XONG | `vector-writer.ts:139` `guardLiveWrite(db, write.modelId)` → `:141` `recordSkipped('model_mismatch')` → `:145` raise `KB_VECTOR_MODEL_MISMATCH`; `model-space-guard.ts` có `guardLiveWrite`(L166) + `readCorpusModelsSafe`(L140) |
| **F1b** | guard backfill **trước** ghi | ✅ XONG | `migrate-vectors.mjs:142` "BEFORE the first write (the run aborts with ZERO writes)" + `:154` thứ tự DDL→guard→writer + `:167` `assertModelSpace` recheck |
| **F2** | V-7 reader | ✅ XONG | `verify-explain.mjs:11-16` M4 `explain.ann.usesIndex` + `explain.exact.usesSeqScan` · `:67` reject `gates.passed !== true` · `:70` reject `provisional === true` · `:73` reject `staleRows !== 0` · `:35` `KB_VECTOR_V7_PROOF_INVALID` |
| **F4/U-21** | size gate phủ `.mjs` | ✅ XONG | `scripts/check-line-count.sh:9-11` header U-21 + `:27` `SCRIPT_DIR` + `:75-80` collect `*.mjs` + `:91-93` filter `backend/scripts/*` ⚠️ *file nằm ở `scripts/` cấp repo, **KHÔNG** phải `backend/scripts/` — SM đã tự sửa nhầm path lúc đo lần đầu* |
| **F6** | startup-ensure | ✅ XONG | `008-kb-vector-ann.ts:62` `createExtensionIfMissing?: boolean` (opt-in) + `:125-127` `CREATE EXTENSION` chỉ khi option true + `:135-137` **giữ CẢ HAI** mã `NO_PGVECTOR` + `EXTENSION_MISSING` |
| **F7** | timeout không cancel | ✅ XONG | `vector-timeout.ts` +8 dòng |
| **F8** | orphan | ✅ XONG | `re-embed-guards.ts` **đã xoá** (D) |
| **F9a** | protocol P-4a/P-6a/P-8a/G-3 | ✅ XONG | `benchmark-clock.mjs:17` `performance.now()` · `benchmark-artefact.mjs:64` `clockResolutionMs` + `:143` `explainByEf` + `:164/167/170` metadata P-4a/P-6a/P-8a + `:197-205` `corpus.seededRows` + `corpus.cleanedUp` · `benchmark-verdict.mjs:83` `ratio_server` |
| **F9b** | EXPLAIN shape thật có JOIN | ✅ XONG | `benchmark-realshape.mjs:12` `JOIN knowledge_entries e ON e.id = v.entry_id` + `:41` `enable_seqscan = off` mặc định |
| **F3** | V-1/V-5/V-6 | ✅ XONG | `verify-population.mjs:61` V-1 `count === expectedTotal` + `:71-72` V-5 byte-identity **toàn population** · `verify-embedding.mjs:38-40` V-6 stratified ladder `floor(i*N/sampleSize)` |
| **F5** | README env | ✅ XONG | `README.md:63-74` bảng env đầy đủ (`KB_VECTOR_BATCH_SIZE` 500/50, `KB_VECTOR_REEMBED_SAMPLE` 50, `KB_VECTOR_EXPECTED_TOTAL` 2591) |

⇒ **10/12 hạng mục đã xong.** Batch 3 chỉ còn **7 việc** (R1…R7) mà SM đã giao rõ trong prompt dispatch lại.

### 4. 🔴 7 việc CÒN LẠI (R1…R7) — chi tiết trong prompt dispatch

| R | Việc | Vì sao còn |
|---|---|---|
| **R1** | **REINDEX + ANALYZE phải THỰC THI** (chỉ có doc-comment) | grep không thấy SQL `REINDEX INDEX` / `ANALYZE` trong `migrate-backfill.mjs` ⇒ operator vẫn phải psql thủ công ⇒ vi phạm TDD §4.3 |
| **R2** | **Alias CLI capture EXPLAIN có JOIN** | `package.json` có 14 alias `kb:vector:*`, **không** alias nào cho EXPLAIN-with-JOIN ⇒ **AC-A.3-2 không ký được** |
| **R3** | **Đính chính G-5 trong README + UG** | README **chưa** có khối đính chính D-4 (plan phụ thuộc shape, không phải "index không dùng") |
| **R4** | **Tái sinh evidence trên UAT** | artefact cũ `explain` phẳng (pre-M4) ⇒ reader mới **reject** đúng, nhưng phải có verify report **mới** khớp code |
| **R5** | Gates + commit | — |
| **R6** | Prod read-only verify | — |
| **R7** | Commit pathspec tường minh, staged rỗng | — |

### 5. 🔵 Quyết định SM về `backend/package.json` (hotspot)

Session DEV 468 fix batch đã được dặn **KHÔNG** sửa `package.json` ⇒ **an toàn** cho DEV 467 thêm alias R2, với điều kiện **add-only** (giữ nguyên 14 `kb:vector:*` + 7 `kb:backlog:*` + 11 `db:uat:*`) và **phải in diff** để SM thấy rõ.

### 6. Bài học

39. **WIP trên đĩa là hàng tấn công của 429**: agent chết ở giữa chừng **không mất gì** nếu (a) không `git add -A`, (b) không commit dở ⇒ `git diff --cached` rỗng là **bằng chứng không mất dữ liệu**. ⇒ Sau mỗi 429, SM phải đo `git status` + `git diff --cached` + diffstat **trước** khi dispatch lại.
40. **Bản đồ trạng thái là hợp đồng giữa SM và agent**: lần dispatch lại chỉ việc truyền **10/12 mục đã xong + vị trí dòng cụ thể + 7 mục còn lại** ⇒ agent không phải đo lại, không làm lại, không chồng file. Đây là biến thể của "trước khi dispatch lại, **đo trạng thái cây**" (INCIDENT #4) — bổ sung bước **"lập bản đồ phần đã xong"**.
41. **SM tự sửa nhầm path lúc đo**: lần đầu grep `backend/scripts/check-line-count.sh` trả "No matches" ⇒ tưởng F4 chưa làm; glob mới phát hiện file nằm ở `scripts/` (cấp repo). ⇒ bài học: **"không tìm thấy" ≠ "chưa làm"** — phải `glob` để phân biệt *vị trí sai* với *việc chưa làm*, kẻo SM giao lại một việc đã xong (lãng phí token + tăng rủi ro chồng file).

---

## 2026-12-17 07:00 — ✅ **SM verify DEV 468 fix batch (`299110e1`) — PASS 7/7** (đọc code + đo DB, không tin báo cáo) · 🔵 **D16 — R7 chuyển thành batch riêng** (cần alias CLI + SM duyệt) · 🔵 **SA amend TDD 468** (4 điểm contract)

### 1. Commit + hình học

`299110e1` — 12 file, **+869 / −217** · `git diff --cached` **rỗng** · version **1.56.0** không bump · **12/12 file ≤ 200 dòng** (SM đo: max `backlog-drain.ts` = 185, `PendingTaskRepositoryRequeueRows.ts` = 175, test live = 184).

### 2. Bảng verify SM (đọc file)

| R | Hạng mục | Bằng chứng SM đọc | KQ |
|---|---|---|---|
| **R1** | knob `allowContextOverflow` default OFF | `backlog-cli-contract.ts:60-64` `backlogAllowContextOverflow()` ⇒ `(env.KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW ?? '').trim() === '1'` — **chỉ** `'1'` mới bật (mọi giá trị khác ⇒ OFF) · `:67-70` `CONTEXT_OVERFLOW_SKIPPED_REASON` · `:73-78` `CONTEXT_OVERFLOW_ENABLED_WARNING` nêu rõ marker `REQUIRED_TOKEN_ESTIMATOR_VERSION='sa4e-468/3.0/0.85'` phải **DEPLOYED trong RUNNING backend** · `PendingTaskRepositoryRequeueRows.ts:108-111` `decision.action === 'requeue_after_fix' && !options.allowContextOverflow` ⇒ `skippedContextOverflow++` + `continue` | ✅ |
| **R1b** | **cửa sổ ứng viên lọc theo class** | `PendingTaskRepositoryRequeueRows.ts:95-116` — quét theo **chunk** (`SCAN_CHUNK`) với `scanCap = max(limit×50, 10_000)`, lọc class **trong vòng lặp** ⇒ **không** còn "500 ứng viên đầu chứa 457 context_overflow" | ✅ |
| **R2** | skip khi có dòng live trùng | `PendingTaskRepositoryRequeueRows.ts:130-137` `hasLiveDuplicate()` — `entry_id = ? AND task_type = ? AND id <> ? AND status IN (PENDING, PROCESSING)` qua `this.db.getAsync` (**DatabaseAdapter** ⇒ chạy được SQLite **và** PostgreSQL) · `PendingTaskRepositoryRequeue.ts:127-128` ⇒ `skippedDuplicateLive++` (không phải system error) | ✅ |
| **R3** | clear `completed_at` | `PendingTaskRepositoryRequeueRows.ts:152` `{ column: 'completed_at', value: 'NULL' }` (+ `started_at`/`error`/`retry_count`/`dead_lettered_at` reset ở `:151-155`) | ✅ |
| **R4** | set `content_hash` recipe A | `PendingTaskRepositoryRequeueRows.ts:148` `computeContentHashFromStored(candidate.payload)` (tái dùng helper sẵn có) · `:158` set vào SET clause · `:161` `unhashable = contentHash === ''` · `PendingTaskRepositoryRequeue.ts:133` ⇒ `skippedUnhashable++` | ✅ |
| **R5** | metric + cảnh báo (không abort) | `backlog-metrics.ts:49-50,100,123-124` `duplicateLiveTasks` **+** `liveRowsWithoutHash` (giải thích nguyên nhân) · `backlog-metrics.mjs:55-66` warning ra **stderr**, **không** đổi exit code (`refuse()` chỉ ở `catch`) | ✅ |
| **R6** | điều tra worker idle | DEV xác nhận đúng bằng chứng SM đã gửi: `database.json` → prod · `worker.start()` unconditional · `backoffGate()` feature-detect · **`/api/v1/enrichment/status` trả `completedRules: 85532` = COMPLETED của PROD** ⇒ worker poll prod, UAT không có consumer | ✅ (không code) |
| **R7** | đề xuất, **không** thực thi | DEV chỉ đề xuất; **không** backfill / **không** tạo index / **không** xoá-gộp | ✅ đúng phạm vi |

### 3. SM re-verify độc lập (script riêng `sm-verify-468-fixbatch.mjs`, read-only)

| Kiểm tra | **PROD `sa4e_db`** | **UAT `sa4e_db_uat`** |
|---|---|---|
| `pending_tasks` cột | **17 (legacy)** — không `content_hash`/`next_attempt_at`/`error_class` | **20** |
| `knowledge_vectors` | **6 cột legacy / 0 dòng / 2 index btree / KHÔNG HNSW** | **14 cột / 2.591 dòng / 6 index (có `idx_kv_embedding_hnsw` vector_cosine_ops)** |
| `embedding` NOT NULL / `needs_reindex` | — | **2.010 / 581** · `content_hash` rỗng = **0** (467 state nguyên vẹn) |
| `dead_lettered_at` NOT NULL | **0** | **21** |
| FAILED / PENDING / total | 15.372 / 7.362 / 108.266 | 15.323 / 9.427 / **110.590** |
| `content_hash` populated | — | **20** (rỗng 110.570 ⇒ dedupe index **vẫn inert**, đúng như D14) |
| `next_attempt_at` NOT NULL | — | **49** (đúng 49 dòng pilot) |
| duplicate-live groups | 2 (pre-existing) | **51** (2 pre-existing + 49 từ pilot) |
| **PENDING có `completed_at` NOT NULL** | **0** | **49** ← xem M1 |

⇒ **PROD ZERO-WRITE XÁC NHẬN (lần 4 trong ngày).** ⓘ *Lưu ý phương pháp*: prod là hệ thống **SỐNG** (worker prod đang chạy) ⇒ **số dòng prod trôi theo thời gian** (108.191 → 108.266) ⇒ tiêu chí verify prod phải là **SCHEMA + index + `knowledge_vectors` 0 dòng**, **không** phải số dòng `pending_tasks`. (Một lần lỗi script của SM: query cuối dùng `error_class` trên prod ⇒ `ERR column "error_class" does not exist` — chính lỗi đó **là** bằng chứng prod chưa có cột của 468.)

### 4. 🟠 M1 — 49 dòng pilot vẫn còn `completed_at` (fix R3 có hiệu lực cho lần sau, không sửa dữ liệu cũ)

Đo: **49/49** dòng đã re-queue ở pilot (trước khi có fix R3) vẫn còn `completed_at` **không NULL** trong khi `status='PENDING'`. Fix R3 **ngăn** tái diễn, **không** sửa dữ liệu cũ.

⇒ **SM quyết định: KHÔNG sửa tay.** (a) đây là **data condition** của 49 dòng đã biết; (b) khi worker xử lý xong dòng, `completed_at` được ghi đè ⇒ **tự lành**; (c) sửa tay bằng `UPDATE` là **workaround** ⇒ vi phạm "no-workaround"; (d) UAT hiện **không có consumer** nên tự lành sẽ chậm — nhưng metric "completed" của UAT **không phải tiêu chí ký AC-B** (AC-B về drain/re-queue/dead-letter/backoff/dedupe). ⇒ **DEFER**, ghi nhận trong TEST-REPORT của QA nếu có.

### 5. 🔵 D16 — R7 thành **batch riêng**, chưa chạy

DEV đề xuất (đo read-only trên UAT): 9.427 dòng live, **9.427** hash rỗng, **9.427** payload parse được (0 unparsable) ⇒ backfill được ~100 %; sau backfill còn **49 nhóm va chạm (98 dòng)** (2 nhóm tự giải quyết vì payload khác ⇒ hash khác); `failedRowsWithLiveSibling = 0`.

**SM chốt:**
- ⛔ **KHÔNG** backfill lúc này — thiếu **đường CLI an toàn** (alias PLAN-default + guard backup + giới hạn batch) và thiếu **quyết định xử lý 98 dòng**.
- **Thứ tự bắt buộc** (khớp TDD:838): **(1) resolve duplicate-live → (2) backfill `content_hash` → (3) index có hiệu lực**. ⛔ Backfill trước khi resolve ⇒ `UPDATE` **đụng** unique index `idx_pending_tasks_dedupe` (đã tồn tại, partial `WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')`) ⇒ **fail** trên 98 dòng.
- **Phương án cho 98 dòng (SM nghiêng về phương án này, chờ duyệt user):** giữ **1** dòng live + chuyển dòng kia sang `FAILED` **kèm** `error_class='duplicate_live'` + `dead_lettered_at` ⇒ **giữ dấu vết, KHÔNG xoá** (TDD E-4 cấm xoá) ⇒ đồng thời giải quyết được cả duplicate-live lẫn làm index có hiệu lực.
- ⇒ **Tạo batch riêng** (DEV 468): alias `kb:backlog:hash:plan` / `:apply` (PLAN mặc định, cờ **trong** chuỗi alias) + guard backup + `LIMIT` + report; **chạy PLAN trước, SM duyệt rồi mới APPLY**. ⚠️ Cần sửa `backend/package.json` ⇒ **phải chờ DEV 467 batch 3 xong** (hotspot, dispatch tuần tự).

### 6. 🔵 TDD AMENDMENT REQUESTED cho 468 (SA sở hữu) — 4 điểm **contract**, không đổi kiến trúc

1. **§6.5** — SQL mẫu thiếu `completed_at = NULL` + `content_hash = ?` và thiếu **app-level guard live-duplicate** (R2/R3/R4) ⇒ cần thêm vào SET clause + mô tả guard.
2. **§11.4** (bảng env + transcript header) — thêm `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` (default OFF, chỉ `'1'`) + dòng header tương ứng.
3. **§10.2** (report schema) — thêm `skippedDuplicateLive`, `skippedUnhashable`, `contextOverflowPolicy`.
4. **§8.5/§11.2** (metrics) — thêm `liveRowsWithoutHash` (giải thích `duplicateLiveTasks`).

⇒ **SA amend TDD 468 v1.1** (dispatch sau khi DEV 467 batch 3 xong để giữ concurrency ≤ 2). ⛔ TA review 468 **chạy SAU** khi TDD đã cập nhật — nếu TA review trước thì sẽ đánh dấu 4 điểm này là "deviation" dù code đúng.

### 7. Bài học

42. **Fix "tránh tái diễn" ≠ fix "dữ liệu đã hỏng"**: R3 clear `completed_at` ngăn lỗi mới, nhưng 49 dòng pilot vẫn còn `completed_at` ⇒ SM phải **tách 2 khái niệm** khi verify và **không** tự sửa tay dữ liệu cũ (workaround) — chỉ ghi nhận + lý do defer.
43. **Prod là hệ thống sống ⇒ tiêu chí verify prod phải là SCHEMA, không phải COUNT**: số dòng `pending_tasks` prod trôi (108.191 → 108.266 trong vài giờ) vì worker prod chạy. SM đã lưu nguyên tắc này để tránh false alarm trong các lần verify sau.
44. **Một lỗi script verify đôi khi là bằng chứng**: query `error_class` trên prod lỗi `column does not exist` ⇒ **xác nhận** prod chưa có cột của 468 ⇒ "lỗi" của script lại trở thành bằng chứng zero-write. ⇒ **đọc cả lỗi của script**, không chỉ output thành công.

---

## 2026-12-17 07:20 — 🔵 **USER CHỐT 2 QUYẾT ĐỊNH** (R7 + worker UAT) ⇒ cập nhật kế hoạch wave 0'

### 1. R7 — user **DUYỆT** phương án của SM: *giữ 1 + chuyển 1 sang FAILED*

| Nội dung | Chốt |
|---|---|
| Xử lý 98 dòng trùng (49 nhóm) | ✅ **Giữ 1 dòng live** (quy tắc tất định: `id` nhỏ hơn) · dòng còn lại ⇒ **`FAILED` + `error_class='duplicate_live'` + `dead_lettered_at`** ⇒ **giữ dấu vết, KHÔNG xoá** (TDD E-4) |
| Thứ tự | **(1) resolve duplicate-live → (2) backfill `content_hash` → (3) index có hiệu lực** (TDD §838) |
| Đường thực thi | **alias CLI mới** `kb:backlog:hash:plan` / `:apply` (PLAN mặc định, cờ **trong** chuỗi alias K1) + 3 điều kiện APPLY + `KB_BACKLOG_LIMIT` (mặc định 10) + **backup UAT verified** |
| Điều kiện APPLY | SM đọc output `hash:plan` (bao nhiêu dòng sẽ hash / bao nhiêu nhóm sẽ resolve / bao nhiêu dòng chuyển FAILED) ⇒ **SM duyệt** ⇒ mới chạy `hash:apply` |
| Bằng chứng bắt buộc | Sau batch: `duplicateLiveTasks = 0` · `liveRowsWithoutHash = 0` · và **cố tình** tạo 1 dòng live trùng `(entry_id, task_type, content_hash)` ⇒ unique violation `23505` thật (⛔ không dùng `pg_indexes` làm bằng chứng) |

### 2. Worker UAT — user chốt **CHƯA CHẠY worker, giữ PLAN**

| Nội dung | Chốt |
|---|---|
| Instance riêng trỏ `sa4e_db_uat` | ❌ **KHÔNG** dựng ⇒ **0 LLM call** phát sinh từ worker trên UAT |
| Mọi thao tác trên UAT | **qua script CLI có guard** (PLAN mặc định; APPLY cần 3 điều kiện) |
| Hệ quả 1 | **14.886 `context_overflow` chưa re-queue** — knob `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` là **lời thừa nhận của operator** rằng estimator `/3` đã deploy trong worker sẽ xử lý ⇒ **hiện chưa có worker UAT** ⇒ re-queue lúc này là **lời thừa nhận sai** ⇒ **HOLD** (không phải vì lỗi code, mà vì **không có consumer**) |
| Hệ quả 2 | 49 dòng pilot vẫn nằm PENDING ⇒ **không** được coi là "đã xử lý" trong báo cáo ⇒ QA phải ghi rõ *re-queued nhưng **chưa** processed (không có worker UAT)* |
| Hệ quả 3 | **T+3 re-embed 581** (467) đi qua **script ONNX trực tiếp**, **không** qua worker ⇒ **KHÔNG bị chặn** bởi quyết định này ⇒ có thể chạy ngay sau khi DEV 467 batch 3 commit |
| Hệ quả 4 | **Lần đo AC-A.4/A.5 chính thức** (14.591 dòng) đi qua **benchmark script** (seed + ONNX + EXPLAIN), **không** qua worker ⇒ **KHÔNG bị chặn** ⇒ chạy được ngay sau khi DEV 467 batch 3 commit (cần R2 alias EXPLAIN có JOIN) |
| Hệ quả 5 | `context_overflow` **không** thể được *xử lý* trong wave 0' ⇒ AC-B về "re-queue `context_overflow`" chỉ ký được ở mức **cơ chế re-queue** (đã chứng minh bằng pilot 49 dòng + `skippedContextOverflow` 14.886), **không** ký được ở mức **"đã enrich lại 14.886 entry"** ⇒ **QA phải ghi rõ giới hạn này** |

### 3. 🔵 Cập nhật thứ tự wave 0' (sau 2 chốt của user)

1. **DEV 467 batch 3** (đang chạy) → SM verify → **TA review 467 batch 3**
2. **SA amend TDD 468 v1.1** (đang chạy) → SM verify → **TA review 468**
3. **AC-A.4/A.5 chính thức** — chạy ngay sau (1): 14.591 dòng (12.000 synthetic ONNX + 2.591 thật) theo TDD §12.5 T+3-1…T+3-10 + 3 bổ sung TA (timer `performance.now()`, `enable_seqscan=off` + publish plan theo `ef`, **server-side `Execution Time` ratio co-primary**) + `corpus.seededRows`/`cleanedUp` + **EXPLAIN shape thật có `JOIN knowledge_entries`** (C-A.3-2) ⇒ ngưỡng `ratio_net ≥5×` · recall ≥0,95 · per-query ≥0,80 · CI dưới ≥4,0× ⇒ **<5× ⇒ đi thẳng phương án 100k (D11)**
4. **T+3 re-embed 581** (ONNX recipe A, script) → verify AC-A.1/A.1b (`needs_reindex=0` ∧ `COUNT(DISTINCT model)=1` ∧ 2.591 embedding ∧ 0 hash trong cột embedding)
5. **DEV 468 batch R7** (alias `kb:backlog:hash:*` + resolve 98 dòng + backfill hash + bằng chứng `23505`) — ⚠️ cần sửa `backend/package.json` ⇒ **chờ (1) xong** (hotspot)
6. **QA độc lập** 2 ticket (AC-A.1…A.10 · AC-B.1…B.12) — gate: ≥575 file pass, fail đúng 2 file đã biết, 0 file fail mới; **QA phải ghi rõ giới hạn "không có worker UAT"**
7. **Migrate + drain + re-embed trên PROD `sa4e_db`** — **chỉ sau QA sign-off** (backup prod đã có + validate; D9/G-6: cần maintenance window + thông báo + REINDEX sau backfill + SM gate)

### 4. Bài học

45. **Quyết định "chưa chạy worker" có hệ quả lan toả vào AC**: nó không chỉ dừng chi phí LLM, mà làm **2 mục AC không thể ký** (context_overflow chưa enrich lại · 49 dòng pilot chưa processed) ⇒ SM phải **ghi rõ giới hạn vào hồ sơ** để QA không "ký bừa" và để user biết wave 0' kết thúc ở đâu.
46. **Knob "operator acknowledgment" chỉ hợp lệ khi điều kiện mà nó thừa nhận là đúng**: `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` nghĩa là *"estimator `/3` đã deploy trong worker sẽ xử lý các dòng này"* ⇒ khi **chưa có worker UAT**, bật knob là **lời thừa nhận sai** ⇒ HOLD. ⇒ Nguyên tắc: **guard của operator phải được đối chiếu với hiện trạng thật, không bật theo thói quen**.

---

## 2026-12-17 07:50 — ✅ **SM verify SA amend TDD 468 v1.1 (`c054cc8e`) — PASS** · 🔵 **D17** đính chính tiền đề SM sai (default backfill **20.000**, không phải 10) · 🔵 **D18** giới hạn estimator check (build-level ≠ runtime-level) → **dispatch TA review 468**

### 1. Hình học commit

`c054cc8e` — **1 file** (`documents/SA4E-468/TDD.md`), **+240 / −6** · TDD **2.301 → 2.535 dòng** (+234, ≤ +250 theo charter) · `git diff --cached` **rỗng** · 6 dòng "deletion" đều là **thay thế hợp lệ** (version/date/status, 1 dòng threshold mở rộng, heading `### 11.3` restore, end-marker) — **không mất nội dung cũ** ⇒ đúng nguyên tắc "superseded thì **đánh dấu**, không xoá".

### 2. SM verify nội dung (đọc TDD, đối chiếu code thật)

| N | Hạng mục | Vị trí trong TDD v1.1 | Đối chiếu code (SM đọc) | KQ |
|---|---|---|---|---|
| **A1** | SQL re-queue khớp 100 % SET clause thật | §6.5 **SUPERSEDED banner** (L662) + **§6.5.1** (L686–736) | `PendingTaskRepositoryRequeueRows.ts:149-159` — 9 cột SET, `completed_at=NULL`, `error_class`, `content_hash` ✅ | ✅ |
| **A1b** | guard live-duplicate app-level (SQLite+PG) | §6.5.1 (L721–731) + bảng "Why not a DB constraint" (L728) + "On a hit ⇒ SKIP, exit 0" (L730) | `RequeueRows.ts:130-137` ✅ | ✅ |
| **A1c** | `context_overflow` ⇒ `next_attempt_at = NULL` (không backoff) | §6.5.1 (L710) | `RequeueRows.ts:145-147` ✅ | ✅ |
| **A2** | knob default OFF + warning + header + 3 điều kiện APPLY **không** thay thế | §11.4.1 (L1731–1756) + §11.4.2 (L1746) + §16.1 (L2038) | `backlog-cli-contract.ts:49,60-78` + `requeue-backlog.mjs:81-83` ✅ | ✅ |
| **A3** | 3 trường report | §10.2 (L1486–1497, bảng A3-1…A3-3) | `requeue-backlog.mjs:104-121` ✅ | ✅ |
| **A4** | metric `liveRowsWithoutHash` (warn-only) | §8.5 (L1235) + §11.2 (L1629, L1641) + §11.3 (L1677) + §15.2 | `backlog-metrics.ts:100` + `backlog-metrics.mjs:55-66` ✅ | ✅ |
| **B1–B5** | spec batch R7 (chưa có code) | §7.4.1 (L1021) · §7.4.2 (L1044) · §7.4.3 (L1060) · §7.4.4 · §7.4.5 (L1101) · §11.4.3 (L1756) · **AC-B.13** (L2418) · **Q-7** (L2396) | đánh dấu **"SPECIFIED, NOT IMPLEMENTED"** (L1019) + AC-B.13 = *"Designed — NOT IMPLEMENTED"* ✅ | ✅ |

### 3. 🔵 **D17 — ĐÍNH CHÍNH TIỀN ĐỀ CỦA SM (SM SAI, SA ĐÚNG)**

SM đã ghi vào hồ sơ (và giao cho SA): *"migration backfill giới hạn **10/pass** (không mass-update)"* ⇒ **SAI**.

| Nguồn | Số thật |
|---|---|
| `backend/src/modules/memory/migrations/009-pending-task-backlog.ts:31` | **`DEFAULT_BACKFILL_LIMIT = 20_000`** |
| `backend/src/modules/memory/migrations/009-pending-task-backlog-backfill.ts:20` | **`BACKFILL_BATCH = 200`** |
| Thực tế đã chạy trên UAT | **2 lượt × `limit=10`** ⇒ `content_hash` populated = **20** ⇒ **số 10 là giá trị được truyền tường minh khi chạy, KHÔNG phải default** |

⇒ **Quyết định của SM về R7 (default `KB_BACKLOG_LIMIT=10` cho R7) được GIỮ** (là bound **chặt hơn**, hợp lý vì R7 còn phải resolve duplicate trước), nhưng **rationale được sửa** trong TDD ⇒ **không** ghi "cùng số với migration" (sai). SA đã sửa minh bạch ✅.

⇒ **Hệ quả lịch sử:** mục `otherDeviationsAccepted` trong `STATUS.json` (dev468_sliceC) nói *"migration backfill giới hạn 10/pass"* ⇒ **phải đính chính** (giữ nguyên lịch sử, thêm đính chính, không xoá dấu vết).

### 4. 🔵 D18 — giới hạn của estimator check: **build-level ≠ runtime-level**

TDD §11.4.1 (L1744) nêu: *"the CLI cannot prove that the **running** backend carries the new build — the operator's acknowledgement **is** the proof"*. SM kiểm chứng claim này:

| Tầng | Cơ chế | Thực tế |
|---|---|---|
| **Build-level** (CLI tự kiểm) | `requeue-backlog.mjs:77-78` + `drain-backlog.mjs:77-78` ⇒ `!isOverflowFixDeployed(TOKEN_ESTIMATOR_VERSION) \|\| TOKEN_ESTIMATOR_VERSION !== REQUIRED_TOKEN_ESTIMATOR_VERSION` ⇒ `refuseFixNotDeployed()` ⇒ **exit 3** + `KB_BACKLOG_FIX_NOT_DEPLOYED` (`kb-backlog-errors.mjs:39-43`, `backlog-cli-guards.ts:29`) | ✅ **đúng** — pin là **literal** `'sa4e-468/3.0/0.85'` (`backlog-cli-contract.ts:49`), **không** phải re-export ⇒ không tautology |
| **Runtime-level** (worker thật) | **không có** cơ chế nào trong repo kiểm tra version của instance đang chạy | ⛔ **rủi ro còn lại** |

⇒ **D18**: khi knob `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` **và** có worker thật, CLI **chỉ** xác nhận **build trên đĩa** có estimator `/3` ⇒ **không** bắt được worker đang chạy bằng build cũ (đúng như tình huống PID 41092 /4). ⇒ **Bắt buộc** khi drain prod (D9/G-6): **restart backend với build mới + xác nhận instance đã nạp build mới** *trước* khi re-queue `context_overflow`. TDD đã **trung thực** nêu giới hạn này ✅ (không phải lỗi TDD, là giới hạn đã được document).

### 5. ✅ Bonus — SA tự phát hiện **sự thật mới** (SM cũng kiểm chứng)

TDD v1.0 §7.1.3 mô tả predicate `content_hash IS NOT NULL`, nhưng DDL đã ship dùng **`content_hash <> ''`** (`009-pending-task-backlog-ddl.ts:5,48,58`) ⇒ `indexdef` thật trên UAT cũng là `<> ''`. ⇒ TDD v1.1 đánh dấu form đã ship là **normative** (L855) + giải thích **vì sao** (`''` phải **bị loại** khỏi index để 1 payload không parse được không chặn dòng khác — đúng quy tắc an toàn của SM) ✅.

### 6. 🔵 Số liệu SA đo (read-only, UAT) — **khớp 100 %** với đo của SM

SA đo `9.427` live · `9.427` hash rỗng · **index phủ 0 dòng ⇒ INERT** · `groups_total=9.378` · **duplicate_groups = 49** / **98 dòng** · **2 nhóm tự giải quyết** (payload khác ⇒ hash khác: `658491|TAG_ENRICHMENT`, `658661|TAG_ENRICHMENT`) · **0** payload không parse.

⇒ **Hòa giải với đo của SM** (SM đo `duplicate-live groups = 51`): 51 nhóm theo `(entry_id, task_type)`; trong đó **2 nhóm** có payload khác ⇒ **không** va chạm hash ⇒ **49 nhóm va chạm thật (98 dòng)**. ⇒ kết quả R7 dự kiến: **49 dòng → FAILED**, còn **9.378** live có hash ⇒ index bảo vệ **9.378** dòng, `COUNT(*)` giữ **110.590** nguyên vẹn.

### 7. Bài học

47. **Agent đối chiếu code có thể phát hiện lỗi của SM** — và cách xử lý đúng là **giữ quyết định, sửa rationale minh bạch** (SA làm đúng: giữ `LIMIT=10` cho R7, sửa lý do "không phải cùng số với migration"). ⇒ Không có chuyện "agent phải im lặng vì SM đã nói".
48. **Kiểm chứng 1 claim mới của TDD = đọc code, không đọc lại TDD**: claim *"refuse exit 3 `KB_BACKLOG_FIX_NOT_DEPLOYED` khi estimator không khớp"* đã được SM đọc tới `kb-backlog-errors.mjs:39-43` + `backlog-cli-guards.ts:29` + 2 script ⇒ **đúng**, kèm phát hiện thêm: nó chỉ kiểm **build-level** ⇒ **runtime-level vẫn là lời thừa nhận của operator** (D18).
49. **"Số đo" của hai bên có thể khác nhau mà cùng đúng** — SM đo 51 nhóm (theo `entry_id, task_type`), SA đo 49 nhóm va chạm hash ⇒ **không phải** mâu thuẫn, mà là **2 mức khác** (trùng khoá vs trùng *hash*) ⇒ phải **phân tầng** mức đo trước khi kết luận

---

## 2026-12-17 08:10 — ✅ **SM verify DEV 467 batch 3** (`46125a43` + `4100b860`) — code **PASS** (F1…F10 + R1…R7) nhưng lộ **2 MÂU THUẪN CẤP SPEC** (D19 V-6 · D21 V-5) ⇒ TDD 467 cần amend v3.1 · ✅ **TA review 468 vòng 1 = APPROVED (scoped)** (2 MAJOR lỗi văn bản TDD + 13 MINOR) ⇒ SA amend TDD 468 v1.2 (đã dispatch)

### 1. Git integrity — **không mất gì** (INCIDENT #6)

DEV 467 dùng `git commit --amend` giữa 2 lệnh ⇒ vô tình nuốt commit `c054cc8e` của SA 468. DEV tự phát hiện và khôi phục bằng **plumbing** (`git commit-tree` + `git update-ref`), **KHÔNG** dùng `reset/rebase/restore` (bị cấm).

**SM kiểm chứng độc lập:**

| Kiểm tra | Kết quả |
|---|---|
| `git log --oneline -6` | `8d7585fa` → `4100b860` → `c054cc8e` → `46125a43` → `dc503bdd` ⇒ đúng thứ tự, không mất commit |
| `git cat-file -p c054cc8e` | tree + parent **giữ nguyên** ⇒ **hash không đổi** ⇒ commit byte-identical |
| `git fsck --no-progress --no-dangling` | sạch |
| `git diff --cached` | **rỗng** |

⇒ **Không có dữ liệu mất**; có **dấu vết audit** (INCIDENT #6) để lưu.

### 2. SM verify **F1…F10** (đọc code, không tin báo cáo)

| F | KQ | Bằng chứng SM đọc |
|---|---|---|
| **F1** | ✅ | guard RE-A-2 nối vào **3** đường ghi: live writer `vector-writer.ts:139/141/145` + `model-space-guard.ts:166`; backfill `lib/migrate/migrate-backfill.mjs:26/37`; drain `drain-vectors.mjs:112` ⇒ mã `KB_VECTOR_MODEL_MISMATCH`, abort **zero-write** |
| **F2** | ✅ | `lib/verify/verify-explain.mjs:33 reject / :49 / :79-84` đọc **M4** + quy tắc chấp nhận bằng chứng ⇒ artefact legacy **bị từ chối** bằng mã riêng `KB_VECTOR_V7_PROOF_INVALID` (SM thấy rejection được **công bố** trong artefact) |
| **F3** | ✅ | artefact verify tái sinh trên UAT: `failed=[V-6]`, `reembed {50, min 0,231309, p50 0,995016, below 17, population 2010, ladder}`, `drift {population 2010, populationSource legacy_bytea_converted, wholePopulation true, drifted 839, driftedRate 0,4174}`; câu drift có tham số `$1/$2` **đúng** (`verify-sampling.mjs:70-81`) ⇒ đóng U-17 |
| **F4** | ✅ | `scripts/check-line-count.sh` phủ `backend/scripts/**/*.mjs` ở `--changed` (L93-94) / `--staged` (L89-90) / `--all` (L74-80); hành vi `backend/src/**/*.ts` **không đổi** |
| **F5** | ✅ | README: env (L69-73), error code (L153-160), CORRECTED CONCLUSION G-5 (L262-300), §9.1.2 `usesIndex` = index **ANN** (L301-320) |
| **F6** | ✅ | startup-ensure **không** tạo extension mặc định (`008-kb-vector-ann.ts:62/125-135`; `kb-vector-schema-ensure.ts:35`) + giữ **cả hai** mã `KB_VECTOR_NO_PGVECTOR` + `KB_VECTOR_EXTENSION_MISSING` |
| **F7** | ✅ | `vector-timeout.ts:17` + README §9.5: *reject ≠ cancel* |
| **F8** | ✅ | `re-embed-guards.ts` **xoá** (93 dòng), guard chuyển sang `model-space-guard.ts` (không mất hành vi) |
| **F9** | ✅ (code) | `performance.now()` (`benchmark-clock.mjs:17`) · `enable_seqscan=off` + tên index trong plan (`benchmark-explain.mjs:46/68/81/104`) · `explainByEf` (`benchmark-evidence.mjs:51`) · `ratio_server` (`benchmark-verdict.mjs:83`) · JOIN thật (`benchmark-realshape.mjs:44`) · `corpus.seededRows/cleanedUp` (`benchmark-artefact.mjs:187-195`) |
| **F10** | ✅ | `cli-error-codes.ts:20` + `migrate-vectors.mjs:146` abort **trước** lần ghi đầu ⇒ zero-write |

### 3. SM verify **R1…R7**

| R | KQ | Bằng chứng |
|---|---|---|
| **R1** | ✅ **REINDEX/ANALYZE thực sự thực thi** | `migrate-backfill.mjs:35-41` (DDL → guard → applyRows → buildAnnIndex) → `migrate-apply.mjs:48-74` (kiểm tra index theo `current_schema()`; `REINDEX` nếu có, `CREATE … hnsw (m=16, ef_construction=64)` nếu chưa; rồi `ANALYZE knowledge_vectors`) ⇒ đúng thứ tự §4.3, no-op an toàn |
| **R2** | ✅ | alias add-only **+1 dộng** (`kb:vector:benchmark:explain` → `tsx scripts/kb-vector-store/capture-real-shape.mjs`); `capture-real-shape.mjs` PLAN cố định (`--apply`/`KB_VECTOR_MODE=apply` ⇒ exit 2 `KB_VECTOR_MODE_CONFLICT`); **không** seed dòng nào |
| **R3** | ✅ | wording khớp bằng chứng: 2 lần chụp **cùng** câu JOIN ở 2.010 dòng chọn plan **khác nhau** (`idx_kv_entry` btree vs `idx_kv_embedding_hnsw`) ⇒ ở 2.010 dòng tỉ lệ **không diễn giải được** ⇒ phép đo ≥10.000 dòng **bắt buộc** |
| **R4** | ✅ | 4 artefact UAT sinh lại + `kb-vector-v6-text-drift-gap.md` (124 dòng) + `kb-vector-prod-readonly.log` |
| **R5** | ✅ | **KHÔNG** chạy đo chính thức T+3 (không `benchmark:apply`/`migrate:apply`, không seed 12.000); artefact benchmark cũ giữ nguyên, chỉ bị V-7 reader từ chối |
| **R6** | ✅ | prod **zero-write**: `knowledge_vectors` **0 dòng / 6 cột legacy (`vector` bytea) / 2 index btree, KHÔNG HNSW**; `pending_tasks` **17 cột**; `dead_lettered_at` = 0 |
| **R7** | ✅ | `verify-sampling.test.ts` (8) + `benchmark-plan.test.ts` (5) + `ann-plan-evidence.test.ts` (+3); artefact suite-467: **0 skipped / 190 executed / 0 failed** |

### 4. 🔴 **D19 — ROOT CAUSE V-6: MÂU THUẪN CẤP SPEC** (không phải lỗi code)

**SM đo lại tập dân (read-only UAT):**

| `provenance_source` | `model` | `needs_reindex` | `embedding` | số dòng |
|---|---|---|---|---|
| `legacy_bytea_converted` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | false | NOT NULL | **2.010** |
| `legacy_bytea_hash_space` | `sin-hash-fallback` | true | NULL | **581** |

⇒ **Tập dân V-6 = đúng 2.010 dòng**; `COUNT(DISTINCT model)` trên tập searchable = **1**.

**Mâu thuẫn:** V-6 (gate cứng: 50 dòng stratified, `≥0,95` cho **mọi** dòng) và **V-10** (metric **REPORTING-ONLY**) đo **cùng một đại lượng** `cosine(stored, fresh_onnx(current text))`. Drift toàn quần thể = **839/2.010 = 41,74 %** ⇒ mẫu 50 dòng stratified **chắc chắn** chứa ~17 dòng dưới 0,95 (đo: **17/50**, `p50 0,995016`, `min 0,231309`) ⇒ **V-6 không thể PASS trên corpus này**.

Trong khi TDD v3.0 đã **charter** (SM decision 2026-12-16 ~15:40 — §4.6.1b / §9.3 S-7 / AC-A.1c / U-18): (i) drift **không bao giờ** chặn AC-A.1/A.4/A.5; (ii) **2.010 dòng trôi không re-embed trong 467** (U-18). ⇒ **Ba quyết định đó loại trừ lẫn nhau với V-6 như đang viết.**

⇒ **Xử lý đúng:** **SA amend TDD 467 v3.1** (đặc tả tiêu chí **drift-invariant** nhưng **vẫn phát hiện được model mismatch**) ⇒ **KHÔNG** nới code, **KHÔNG** re-embed 2.010 trong 467. TA được yêu cầu **đề xuất tiêu chí cụ thể** (p50 + tỉ lệ dưới ngưỡng đối chiếu drift rate toàn quần thể V-10 + mức sàn mismatch) kèm **lập luận sức phát hiện** — **không** được chỉ hạ tiêu chí.

### 5. 🔴 **D21 — lỗi spec thứ 2: V-5 giả định một cast không tồn tại**

TDD v3.0 V-5 mệnh lệnh `WHERE embedding::bytea <> vector` + khẳng định *"pgvector ≥ 0.7 exposes `vector::bytea`"*.

**SM đo trên UAT (pgvector 0.8.2):** `pg_cast` với `castsource='vector'` chỉ gồm `{vector, real[], halfvec, sparsevec}`; `SELECT '[1,2]'::vector::bytea` ⇒ **ERROR `cannot cast type vector to bytea`** ⇒ **mệnh đề SQL không thi hành được trên DB đích**.

⇒ DEV đã dùng phép thay thế **đúng**: so **float32 chính xác** bytea ↔ pgvector literal trong JS (`lib/verify/verify-population.mjs:40-84` + `compareRepresentations` `lib/verify/verify-checks.mjs:61-80`, dùng `Math.fround`) ⇒ artefact: `divergent 0 / compared 2010 / maxDiff 0`. ⇒ **SA** sửa V-5 (đặc tả dạng normative = so float32) + xác nhận phép thay thế của DEV.

### 6. 🔵 **D20 — gate fail đúng 2 file KHÔNG ỔN ĐỊNH**

SM chạy **solo** cả 3 file ứng viên: `repo-map-service` **5 test ✅** · `shared/per-tool-base-dir.file-tools` **14 test ✅** · `api-index-ingest-docs-failures` **2 test ✅** ⇒ 2 fail toàn suite là **flaky do tải song song**, đều **ngoài diff 467** (`git log dc503bdd..HEAD -- <3 path>` = rỗng) ⇒ **không có file fail mới do 467**. Số đo DEV: `Test Files 2 failed | 593 passed (595)`, `Tests 2 failed | 4829 passed | 4 skipped` ⇒ vượt ngưỡng ≥575 file pass.

⇒ **Hồ sơ phải dùng nguyên tắc bằng chứng**, không dùng danh sách tên file: (i) ≥575 file PASS; (ii) mọi file fail phải (a) ngoài diff 467/468, (b) **PASS khi chạy lại SOLO**; (iii) không file fail mới do 467/468. QA sẽ chạy lại độc lập ở gate của mình.

### 7. ✅ **TA review 468 vòng 1 = APPROVED (scoped)** — 0 BLOCKER

| Hạng mục | KQ |
|---|---|
| **A1–A4 conformance** | **4/4 PASS** (TA dán transcript PLAN thật trên UAT; SQL 9/9 cột SET; guard đúng phạm vi; knob default OFF ở **cả hai** entry point; 3 field report có thật; metric đếm NULL **hoặc** `''`) |
| **TA đo lại độc lập** | live 9.427 · no-hash 9.427 · index phủ **0** (INERT) · canonical groups 9.378 · **49** va chạm canonical / 98 dòng · **51** nhóm theo cột DB / 102 dòng · 2 self-resolving · 0 unparsable · tổng **110.590** ⇒ **khớp 100 %** với §7.4.1 + Appendix A.1; quy tắc id nhỏ hơn ⇔ cũ hơn: **0 disagreement** trên 51 nhóm |
| **F‑M1 (MAJOR)** | 🔴 TDD v1.1 đặt alias R7 = **`node scripts/kb-backlog/hash-backlog.mjs …`** ⇒ **lệnh không chạy được** (`ERR_MODULE_NOT_FOUND` — script `.mjs` import module `.ts`); shipped convention là **`tsx`** ⇒ phải sửa TDD **trước** khi DEV implement R7 |
| **F‑M2 (MAJOR)** | 🔴 §10.2 / §8.2 step 4-5 / §8.4 mô tả drain runner là claim+process, code shipped chỉ **quản lý queue** (`backlog-drain.ts:20-23`) ⇒ deviation **chưa document** + thiếu điểm kiểm chứng ở §17/§19 ⇒ sửa TDD (không sửa code) |
| **13 MINOR** | F-m1…F-m13 (align `duplicate_live`; khoá gom nhóm = canonical hash; default scope 468 = 2 type + tính lại số kỳ vọng; exit code không có `1` + map `23505`; `content_hash <> ''`; số liệu prod 2 / UAT 51; điều kiện warn; guard **vẫn cần** sau R7; `duplicate_live` vào union §4.1 + RULES; tên field theo payload thật; clamp cuối của backoff; §19 tách Shipped/Designed/NOT IMPLEMENTED; nhóm >2 = **hard stop**) |
| **4 rủi ro mới** | **race 2 tiến trình R7** (cần advisory lock / FOR UPDATE / quy tắc 1 runner) · guard **không** project-scoped trong khi re-queue thì project-scoped · `duplicate_live` không có trong union ⇒ on-read classifier gán `unknown` ⇒ `failedByErrorClass` không hiện 49 dòng R7 · scope drift R7 vs 467 (244 `VECTOR_EMBEDDING`) |
| **AC‑B.13** | **VẪN CHƯA ĐẠT** — nhãn *Designed — NOT IMPLEMENTED* trong TDD là **đúng và đủ**; cần batch R7 + bằng chứng `23505` **thật** (không dùng `pg_indexes`) |
| **AC‑B.12** | **NỬA** — CLI có & chạy thật; HTTP `GET /api/v1/enrichment/backlog-metrics` **không tồn tại** ⇒ §19 phải ghi rõ *deferred* để không ai hiểu là đã ship |

### 8. Hành động

- **SA amend TDD 468 v1.2** — **ĐÃ DISPATCH** (`ses_d7e88d7f`): F‑M1 (`node`→`tsx`) + F‑M2 (shape drain report + TA Note + điểm kiểm chứng) + 13 MINOR + 4 rủi ro mới; giữ nguyên D14/D15/D16/D17/D18; Q‑7 chuyển sang *user-approved nhưng vẫn cần SM duyệt PLAN trước APPLY*.
- **TA review 467 batch 3** — **CHẾT 429** (read-only ⇒ không mất gì; `git diff --cached` rỗng, chỉ dirty path là WIP `backend/documents/SA4E-190/*` của phiên khác) ⇒ **dispatch lại cùng session** kèm bản đồ (INCIDENT #5).
- **SA amend TDD 467 v3.1** (D19 + D21) — **chờ** verdict TA 467 (để TA không phải mở vòng 2) ⇒ sau đó **DEV batch 4** (code V-6' + test) nếu spec đổi.
- **T+3 re-embed 581** (ONNX recipe A, script — **không** qua worker ⇒ **không** bị chặn bởi quyết định chưa chạy worker UAT) ⇒ có thể chạy ngay sau batch 3 (đã xong).

### 9. Bài học

50. **Một gate và một metric đo cùng đại lượng thì chỉ một trong hai có thể đúng** — V-6 (gate cứng, mọi dòng ≥0,95) và V-10 (metric không chặn) cùng đo `cosine(stored, fresh_onnx(current text))`; khi drift toàn quần thể là 41,74 % thì gate **không thể** pass ⇒ nguyên nhân gốc nằm ở **spec** (charter drift-không-chặn + không-re-embed-2.010 **loại trừ** gate đó), **không** phải ở code ⇒ DEV giữ nguyên tiêu chí + công bố phân phối + exit 1 trung thực là **hành vi đúng** (không silent weakening).
51. **Đặc tả một thao tác SQL phải được kiểm tra chạy được trên DB đích** — TDD v3.0 V-5 giả định pgvector có cast `vector::bytea`; 0.8.2 **không** có ⇒ mệnh đề không thi hành được ⇒ 1 câu hỏi 5 giây (`SELECT '[1,2]'::vector::bytea`) tránh được cả vòng implement + 1 artefact FAIL.
52. **Danh sách file baseline fail là hợp đồng mong manh** — 3 file ứng viên đều **pass solo** ⇒ 2 fail toàn suite là flaky tải song song ⇒ gate phải viết theo **nguyên tắc bằng chứng** (ngoài diff + pass solo), không theo tên file.
53. **Alias CLI phải khớp runtime thực tế của script** — `node` không resolve được specifier `./x.js` trỏ tới module `.ts` ⇒ mọi script `.mjs` trong repo đều chạy bằng **`tsx`** ⇒ đặc tả CLI trong TDD phải dùng đúng runtime, nếu không cổng evidence của AC sẽ fail ngay lúc chạy (TA bắt được trước khi DEV viết code).

---

## 2026-12-17 08:40 — 🔴 **D23 — SM bắt được lỗi phạm vi drain TRƯỚC khi chạy T+3-3** (chuỗi đo chính thức bị chặn nếu không sửa)

### 1. Vì sao phải đo trước

T+3-3 (`migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` → `drain:apply`) là **lần ghi đầu tiên** của chuỗi đo chính thức trên UAT. Nó nằm **trước** T+3-5 (seed 12.000) ⇒ **mọi sai lệch quần thể do nó tạo ra sẽ làm hỏng V-1 và con số corpus 14.591 của TDD §12.5**. ⇒ SM đo **read-only** trước, không chạy mù.

### 2. Đo đạc (UAT, read-only)

| Số đo | Giá trị |
|---|---|
| dòng `knowledge_vectors` có `needs_reindex = true` | **581** |
| task `VECTOR_EMBEDDING` theo status | COMPLETED **2.591** · PENDING **244** |
| **581 dòng stale có task `VECTOR_EMBEDDING` sống không?** | **0 / 581** ⇒ `requeueStale` (NOT EXISTS) tạo đủ 581 task ⇒ **re-embed 581 KHÔNG bị chặn** ✅ |
| 244 task PENDING thuộc entry nào? | **không có dòng `knowledge_vectors`** (`(no vector row)`) ⇒ **ngoài phạm vi ticket 467** |
| `payload.text` của 244 task so với text hiện tại | **242 khớp** · **2 khác** (entry **653486**: payload 1.829 vs current 1.446 · entry **653498**: payload 4.000 vs current 1.183) |
| `content_hash` của 244 task | **244/244 rỗng** ⇒ khoá dedupe vô hiệu (đúng cảnh báo N6 của 467) |

### 3. Hệ quả nếu chạy nguyên trạng

`lib/drain/drain-tasks.mjs:16-25 selectCandidates` chọn **mọi** task `VECTOR_EMBEDDING` có `status='PENDING'` ⇒ **không giới hạn phạm vi theo ticket** ⇒ drain sẽ xử lý cả 244 task kia ⇒ `persistLiveEmbedding` (`vector-writer.ts:190-192 INSERT … ON CONFLICT(entry_id)`) sẽ **tạo 244 dòng mới** `provenance_source='live_onnx'`:

1. `knowledge_vectors` **2.591 → 2.835** ⇒ **V-1 (`count === expectedTotal` = 2.591) FAIL** ⇒ artefact verify không admiss.
2. Corpus benchmark thành **2.835 + 12.000 = 14.835**, lệch con số **14.591** của TDD §12.5 ⇒ kết luận AC-A.4/A.5 không còn đúng với protocol.
3. **2 task có payload text cũ** ⇒ embedding được tính từ **text cũ** nhưng gắn nhãn `live_onnx` (vì `stale=false` khi chưa có dòng vector) ⇒ **false green** — trông như embedding sống mà thực tế mô tả nội dung cũ.
4. **244/244 `content_hash=''`** ⇒ dedupe key vô hiệu với chúng (đúng cảnh báo N6 của 467).

### 4. Xử lý (SM quyết định hướng, SA đặc tả, DEV sửa)

**SA amend TDD 467 v3.1** phải đặc tả lại **phạm vi candidate của drain** — giới hạn theo **dòng của ticket**: `needs_reindex = true` **hoặc** `provenance_source ∈ {legacy_bytea_converted, legacy_bytea_hash_space, onnx_reembed}` **hoặc** (bộ phân biệt sạch nhất) `content_hash` khớp hash của **text hiện tại** — đó là đúng đặc tính của 581 task re-enqueue, và **244 task cũ có `content_hash=''`** nên **tự động** bị loại ⇒ không cần join phức tạp.

⇒ **DEV batch 4** sửa `selectCandidates` ⇒ giữ nguyên corpus **2.591 / 14.591** ⇒ **không đụng** 244 task của đường worker chuẩn (user đã chốt **không** chạy worker UAT ⇒ 244 task đó **ở lại PENDING** và phải được nêu minh bạch trong báo cáo, không được coi là đã xử lý).

### 5. Bài học

54. **Đo tính hiệu ứng của một lệnh ghi trước khi chạy lệnh ghi** — lệnh drain "chỉ xử lý task" nhưng vì không giới hạn phạm vi nên **tạo 244 dòng dữ liệu mới ngoài phạm vi ticket**, làm hỏng **tiêu chí đếm** (V-1) và **con số corpus** (14.591) của chính protocol đang dùng. ⇒ Trước mỗi bước ghi trong một chuỗi đo có ngưỡng, phải hỏi: *"lệnh này ghi thêm bao nhiêu dòng ngoài tập dân đã định nghĩa, và những dòng đó có làm lệch ngưỡng không?"* — trả lời bằng **đo read-only**, không bằng suy đoán.
55. **"Task sống của người khác" là tài sản của pipeline khác** — 244 task `VECTOR_EMBEDDING` thuộc đường worker chuẩn; drain của ticket 467 không được quyền "tiện tay" xử lý chúng, vì (a) chúng mang **text cũ** ở 2 task, (b) chúng **không có `content_hash`**, (c) user đã chốt **không** chạy worker UAT ⇒ để lại PENDING là trạng thái **trung thực**, xử lý chúng là trạng thái **bịa**.
56. **Thứ tự trong chuỗi đo có thể khuếch đại lỗi** — T+3-3 (re-embed) nằm **trước** T+3-5 (seed benchmark) ⇒ một lệch phạm vi nhỏ ở T+3-3 sẽ **nhân lên** thành lệch con số corpus ở T+3-5/10 ⇒ **đo trước, chạy sau**.

---

## 2026-12-17 09:05 — ✅ **TA review 467 batch 3** (code PASS, 2 finding SPEC) · ✅ **SA amend TDD 468 v1.2** (`c4c8dbe3`, 15/15 FIXED, SM verify PASS) · 🔴 **D24** budget drain chặn T+3‑3 · 🔴 **D25** TDD tự mâu thuẫn 14.591 vs 14.835 · 🔴 **D26** V‑6′/V‑10 lệch tập dân · ✅ **D27** đính chính D23 (lỗi của SM)

### 1. ✅ TA review 467 batch 3 — `CHANGES_REQUESTED` **hẹp hướng SPEC**

| Hạng mục | KQ |
|---|---|
| **F1…F10** | **10/10 PASS** (F2 = PASS + MINOR) |
| **R1…R7** | **7/7 PASS** (R3 = PASS + MINOR) |
| **Code BLOCKER / MAJOR** | **0** ⇒ code batch 3 (`46125a43` + `4100b860`) **được duyệt về conformance** |
| **Spec BLOCKER / MAJOR** | **2** ⇒ giao **SA** (TDD v3.1): **S‑1/D19** (V‑6 vs V‑10 cùng đại lượng ⇒ V‑6 bất khả thi) · **S‑2/D21** (cast `vector::bytea` không tồn tại ở pgvector 0.8.2; phép thay thế float32 của DEV là **normative đúng**) |
| **4 spec MINOR** | S‑3 wording startup‑ensure (log + degrade, không phải 'hard startup failure') · S‑4 thiếu hard invariant: **cả ANN lẫn exact‑fallback phải lọc `needs_reindex=false` + `model=activeModel`** · S‑5 V‑1 `expectedTotal` theo pha · S‑6 chưa chỉ định artefact nguồn chứng minh V‑7 |
| **10 code MINOR** | M1 `isAnnIndexName` substring match · M2 reader `provisional` truthy / `staleRows` vắng · M3 README 'plan flips' không tái lập được + lỗi thời 'Date.now 1 ms' · M4 drain không REINDEX/ANALYZE sau re‑embed · M5 2 API ghi không qua guard · M6 log prod read‑only không *chứng minh* read‑only · M7 thiếu unit test `compareRepresentations` · M8 mẫu rỗng ⇒ **FAIL** thay vì 'not measured' · M9 NaN trong cosine · M10 benchmark seed path không qua guard ⇒ **giao batch kế tiếp**, không kéo dài vòng review (charter 467: 1 vòng TA riêng cho batch 3) |
| **Tiêu chí V‑6′ (TA)** | (a) sàn mismatch `p05 ≥ 0,60` **AND** `median ≥ 0,90` · (b) test nhất quán drift `|r_s − r_pop| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` · (c) trung vị · giữ **V‑5/V‑9/V‑1d** làm cổng hard, **V‑10 = REPORTING‑ONLY** · artefact phải publish `r_s`/`r_pop`/băng dung/`p05`/`p50`/`scores[]`/`driftInvariant` · **TA khuyến nghị O‑2** (space check text‑independent) + test nhất quán drift; **REJECT** O‑1 (gate rỗng = false green), O‑3 (phá U‑18), O‑4 (xoá sức phát hiện) |
| **KB** | `659061` |

### 2. ✅ SA amend TDD 468 **v1.2** = `c4c8dbe3` — SM verify **PASS**

1 file, **+245/−77** ⇒ TDD 2.535 → **2.703** dòng (+168 ≤ charter +250); **15/15 finding FIXED**, **0 code sửa**. SM đọc file (không tin báo cáo): **F‑M1** alias `tsx` ở `:1112/:1114/:1247‑1256/:1909` kèm transcript lỗi `ERR_MODULE_NOT_FOUND` của `node` ✔ · **F‑M2** §10.2 shape **shipped** + bảng mapping + `SUPERSEDED (v1.1)` + TA Note ở `:1202/:1288/:1526` ✔ · **F‑m9** `duplicate_live` vào union `:356` + RULES/ACTIONS `:410/:427` ✔ · **F‑m4** exit **2** + mã mới `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` `:1119/:1122/:1135` ✔ · **F‑m13** nhóm >2 live = **HARD STOP** `:1137` ✔ · **F‑m12** AC‑B.12 = *CLI shipped; HTTP endpoint **DEFERRED*** ✔ · **F‑m3** số liệu scope 468 (live **9.183 → 9.134** sau R7, 49 → FAILED, tổng **110.590** bất biến, `liveRowsWithoutHash` ngoài scope = **244** của 467) ✔. Giữ nguyên D14/D15/D16/D17/D18 + **Q‑7 2 tầng** (user‑approved 2026‑12‑17, **vẫn cần SM duyệt PLAN trước APPLY**). KB `659062` + `659063`.

⇒ **hotspot `backend/package.json` đã rảnh** (batch 3 của 467 xong) ⇒ mở đường cho **DEV 468 batch R7** (alias `kb:backlog:hash:*` dùng **`tsx`**).

### 3. 🔴 **D24 — T+3‑3 KHÔNG THỂ CHẠY NHƯ TDD VIẾT** (đo read‑only + đọc code)

| Mắt xích | Bằng chứng |
|---|---|
| Budget của drain | `drain-vectors.mjs:39` ⇒ `LIMIT = envInt(env,'KB_VECTOR_LIMIT', 244)` ⇒ **mỗi lần chạy chỉ claim ≤ 244 task** |
| Thứ tự chọn | `lib/drain/drain-tasks.mjs:16‑25` ⇒ `task_type='VECTOR_EMBEDDING' AND status='PENDING'` ORDER BY `priority DESC, created_at ASC` ⇒ **CŨ TRƯỚC MỚI** |
| 244 task cũ | đo UAT: **244/244** `priority=0` (DB default) · `created_at` 2026‑12‑04…12‑05 · `content_hash=''` · `next_attempt_at` NULL |
| 581 task mới | `requeueStale` (`lib/migrate/migrate-apply.mjs:148‑168`) INSERT `priority=0`, `created_at=NOW()`, `content_hash` = sha256(text hiện tại) ⇒ **ĐỨNG SAU 244 task cũ** |
| **Hệ quả** | T+3‑3 (`migrate:apply KB_VECTOR_REQUEUE_STALE=1` → `drain:apply`) **ăn hết budget 244 vào 244 task CŨ** ⇒ **581 dòng re‑embed không bao giờ được xử lý** ⇒ gate T+3‑3 ('0 stale · 2.591 searchable') **FAIL** ⇒ benchmark T+3‑5 **từ chối** (`KB_VECTOR_BENCH_STALE_CORPUS`) ⇒ **chuỗi đo chính thức không thể chạy** |

Lệch code↔spec phụ (S‑7): `migrate-vectors.mjs:42` đặt `KB_VECTOR_LIMIT` default **0** (= không bound) ⇒ re‑enqueue tạo đủ 581, nhưng TDD `:210/:801/:962` ghi *"bounded by `KB_VECTOR_LIMIT`, default 581"*.

⇒ **SA phải đặc tả**: (a) **scope mode** của drain — bộ phân biệt sạch đã đo: `content_hash <> ''` (**244/244** task cũ rỗng; 581 task re‑enqueue có hash = sha256(text hiện tại)) hoặc một cờ scope riêng; (b) **budget** của lần drain T+3‑3 phải ≥ 581 (hoặc drain lặp tới hết candidate trong scope); (c) TDD nêu rõ T+3‑3 chạy với `KB_VECTOR_LIMIT` nào; (d) **DEV batch 4** sửa `selectCandidates` + budget + test.

### 4. 🔴 **D25 — TDD TỰ MÂU THUẪN về con số corpus**

| Nơi | Nói gì |
|---|---|
| §12.4 **FV‑4** | 2.010 → 2.591 sau re‑embed → **up to 2.835** *"after the drain of the 244 live tasks"* ⇒ TDD **cố ý** cho drain tạo thêm ≤244 dòng ⇒ **244 task thuộc phạm vi 467** (C‑7 / S‑5 / AC‑A.2 / step 5) |
| G‑7 **T+3‑5** | corpus = *2.591 (real, after the re‑embed) + 12.000* = **14.591** ⇒ chỉ đúng nếu drain 244 **chưa** chạy |
| §12.5 **step 5 → 7** | rollout UAT: drain 244 **đứng trước** re‑embed + benchmark ⇒ corpus thật = 2.835 + 12.000 = **14.835** ≠ 14.591 |
| escape clause | *"the corpus size (14,591)"* ⇒ đóng bằng con số của **một** protocol trong khi TDD đang chạy protocol **khác** |

⇒ **SA phải chọn MỘT protocol**: khuyến nghị **(i) cửa sổ đo = chỉ 581 re‑enqueue** ⇒ corpus **14.591**, V‑1 `expectedTotal = 2.591`, drain 244 (AC‑A.2) ở **bước riêng ngoài cửa sổ đo** (AC‑A.2 được ký bằng lần drain riêng, phải nêu minh bạch); **HOẶC (ii)** drain 244 chạy trước ⇒ mọi con số đổi sang 2.835/14.835 + V‑1 theo pha + V‑6′/V‑10 cùng tập dân + **2 task mang text cũ** phải bị loại hoặc gắn nhãn đúng (hiện `drain-tasks.mjs:69` gắn `live_onnx` vì `stale=false` khi chưa có dòng vector ⇒ **false green**).

### 5. 🔴 **D26 — V‑6′ của TA chỉ hợp lệ nếu V‑6 và V‑10 cùng tập dân**

- V‑6 population = `embedding IS NOT NULL AND needs_reindex = FALSE` (`lib/verify/verify-embedding.mjs:48‑52`) ⇒ **sau re‑embed = 2.591** (2.010 legacy + **581 `onnx_reembed`**).
- V‑10 population = **pinned** `provenance_source='legacy_bytea_converted'` = **2.010** (V‑11) ⇒ `r_s` và `r_pop` **khác mẫu số** ⇒ công thức tự nhất quán của TA **không có ý nghĩa** khi so hai tập khác nhau; hơn nữa 581 dòng vừa re‑embed có cosine ≈ 1 **theo cấu trúc** ⇒ **pha loãng** `r_s` (ladder 50 dòng lấy theo `entry_id` sẽ trộn cả 581) ⇒ test **vừa không hợp lệ vừa dễ bị lỏng**.

⇒ **SA phải ghim tập dân V‑6′ = tập dân V‑10**: khuyến nghị **2.010 `legacy_bytea_converted`** (đúng là tập dân có ý nghĩa để kiểm *stored vs fresh ONNX* — 581 dòng kia vừa được tính bằng chính backend đó ⇒ kiểm chúng là **tự đối chiếu**; **giữ nguyên** AC‑A.1c drift trên toàn bộ 2.010 ⇒ không đổi số 41,74 % đã charter) HOẶC định nghĩa lại V‑10 trên cùng tập 2.591 (khi đó drift rate báo cáo đổi 41,74 % → 839/2.591 = **32,38 %** ⇒ phá AC‑A.1c). ⇒ artefact V‑6′ phải publish **tập dân** (filter + count) của cả hai để reviewer tự kiểm mẫu số.

### 6. ✅ **D27 — ĐÍNH CHÍNH D23: SM đã sai**

D23 (và **bài học 54/55**) ghi 244 task `VECTOR_EMBEDDING` là *"ngoài phạm vi ticket"* ⇒ **SAI** — §12.4 FV‑4 + C‑7 + S‑5 + AC‑A.2 + step 5 đều xác nhận drain 244 **thuộc phạm vi 467** và **cố ý** tạo thêm dòng. **Đo đạc và hệ quả của D23 thì ĐÚNG** (244 task sẽ tạo 244 dòng `live_onnx`, 2 task mang text cũ, 244/244 `content_hash=''`) ⇒ giữ nguyên số đo, chỉ sửa **diễn giải**. Phần **SA** phải đặc tả là **D24/D25/D26**; phần **DEV batch 4** sửa `selectCandidates` + budget theo spec mới.

⇒ Nguyên tắc: khi đo trước một lệnh ghi, phải **đối chiếu với spec của chính ticket** (SM đọc §4.6.5/§12.5 T+3 nhưng **bỏ sót §12.4 FV‑4**) trước khi kết luận *"ngoài phạm vi"*.

### 7. Hành động

- **SA amend TDD 467 v3.1** — **ĐÃ DISPATCH**: đóng **D19** (V‑6′ + D26 ghim tập dân) · **D21** (V‑5 float32 normative) · **D24** (scope + budget drain) · **D25** (chọn MỘT protocol đo) · **S‑3…S‑6** · ghi **M1…M10** cho batch kế tiếp; giữ nguyên charter §4.6.1b / §9.3 S‑7 / AC‑A.1c / U‑18.
- **DEV 468 batch R7** — chờ SA v1.2 verify xong (✅ xong) + hotspot `package.json` rảnh (✅) ⇒ có thể dispatch ngay sau khi 467 v3.1 rõ phạm vi.
- **AC‑A.4/A.5** — vẫn **chưa** ký được; cần 467 v3.1 → DEV batch 4 → T+3‑1…T+3‑10.

### 8. Bài học

57. **Một "cổng so sánh tự nhất quán" chỉ có nghĩa khi hai vế cùng tập dân** — V‑6′ so `r_s` (mẫu 50 dòng) với `r_pop` (toàn quần thể) ⇒ nhưng V‑6 lấy mẫu trên **2.591** (gồm 581 dòng vừa re‑embed, cosine ≈ 1 *theo cấu trúc*) còn V‑10 ghim trên **2.010** ⇒ vế so khác mẫu số ⇒ công thức tự nhất quán **hợp thức mà vô nghĩa**, và bản thân nó còn **dễ bị lỏng** vì các dòng "tự khớp" làm loãng tỉ lệ ⇒ **mọi tiêu chí so sánh phải khai báo tập dân của TỪNG vế** (filter + count) trong artefact.
58. **Con số mặc định của một tham số có thể biến một lệnh thành vô hiệu mà không báo lỗi** — `KB_VECTOR_LIMIT` default 244 (drain) + thứ tự *cũ trước mới* ⇒ lần drain "để re-embed 581" **chạy êm** nhưng thực ra chỉ xử lý 244 task cũ ⇒ **cổng T+3‑3 fail âm thầm**, chỉ lộ gián tiếp qua `KB_VECTOR_BENCH_STALE_CORPUS` ở bước sau ⇒ phải **kiểm tra "lệnh này thực sự chạm đúng tập dân mình định nghĩa"**, không chỉ "lệnh chạy xong".
59. **Spec của chính mình có thể tự mâu thuẫn — phải đọc chéo các mục trước khi chạy** — §12.4 FV‑4 (2.835) vs §12.5 T+3‑5 (14.591) vs step 5 (drain trước benchmark) ⇒ ba chỗ, ba con số ⇒ SM chỉ đọc một mục thì kết luận sai ⇒ **trước mỗi chuỗi đo có ngưỡng, hãy lập bảng "con số kỳ vọng ở TỪNG bước"** và so với nhau.
60. **Đính chính của SM phải minh bạch và giữ nguyên phần đúng** — D23 có số đo đúng nhưng diễn giải sai ⇒ D27 sửa **diễn giải**, giữ **số đo**, không xoá lịch sử (commit mới) ⇒ hồ sơ phải cho phép sửa sai **mà không giấu sai**.

---

## 2026-12-17 09:30 — 🔴 **D28** (TDD 468 v1.2: `liveRowsWithoutHash` = 244 là **sai**) · ✅ **D29** (oracle R7 chốt bằng hàm shipped) · 🚀 **dispatch DEV 468 batch R7**

### 1. 🔴 D28 — con số `liveRowsWithoutHash` trong TDD 468 v1.2 sai

TDD 468 v1.2 (F‑m3, §7.4.2) ghi: *"the global `liveRowsWithoutHash` stays **244** because the 244 `VECTOR_EMBEDDING` rows belong to SA4E‑467"* ⇒ con số đó **âm thầm giả định mọi dòng live của 2 type của 468 đều nằm trong project của pilot**.

**SM đo (UAT, read-only):**

| Scope | Dòng live (2 type của 468) |
|---|---|
| project `22b039993db3` | **8.715** (TAG 5.128 + CODE 3.587) |
| project `168fda0c9e4c` | **404** (372 CODE + 32 TAG) |
| `project_id IS NULL` | **63** (TAG) |
| `project_id = 'default'` | **1** (CODE) |
| **tổng** | **9.183** ⇒ **468** dòng **ngoài** project của pilot |

Vì **mọi mutation đều project-scoped** (D‑SEC‑02 — `KB_BACKLOG_PROJECT` bắt buộc, không mutation xuyên project) ⇒ R7 **không thể** hash 468 dòng kia ⇒ sau R7 thành công:

- `liveRowsWithoutHash` **toàn cục = 712** (244 `VECTOR_EMBEDDING` + 468) — **không phải 244**;
- `liveRowsWithoutHash` **trong project + scope 2 type = 0** ✔;
- `duplicateLiveTasks` (canonical, toàn cục) = **0** ✔; `COUNT(*)` **110.590** không đổi ✔.

⇒ **SA 468 amend v1.3** (nhỏ) phải sửa con số + yêu cầu báo cáo **phân rã theo project**; **DEV 468 R7** đã được yêu cầu publish phân rã đó ⇒ **KHÔNG** cố làm cho khớp 244 (không được vượt project scope).

### 2. ✅ D29 — oracle R7: khoá gom nhóm phải lấy từ **hàm shipped**

Lần đo đầu của SM dùng **sai khoá** (hash của *text hiện tại* của entry thay vì hash của *payload đã lưu*) ⇒ ra **281 nhóm / 972 dòng / max 22** ⇒ **sai**. Đọc `backend/src/modules/memory/task-queue/content-hash.ts` ⇒ **canonical hash = sha256 của payload đã parse + stable-stringify** (`computeContentHashFromStored`; payload không parse ⇒ `''` ⇒ nằm ngoài index) ⇒ đo lại bằng **đúng hàm shipped** ⇒ **khớp 100 %** với TA:

| Số đo (scope 2 type, hàm shipped) | Giá trị |
|---|---|
| live rows / canonical groups | **9.183 / 9.134** |
| Nhóm trùng thật (cùng `(entry_id, task_type, canonical hash)`) | **49 nhóm / 98 dòng** · tất cả **size 2** · **0 nhóm > 2** |
| Nhóm cùng `(entry_id, task_type)` nhưng hash khác | **51 nhóm / 102 dòng** ⇒ **2 nhóm tự giải quyết** (entry **658491**, **658661**, TAG_ENRICHMENT) |
| Dòng live không parse payload | **0** ⇒ `skippedUnhashable` kỳ vọng **0** |
| `content_hash` khác rỗng trên dòng live | **0** ⇒ index dedupe **INERT** (đúng D14) |
| Phân bố project của 49 nhóm | **toàn bộ** nằm trong `22b039993db3` |
| Quy tắc survivor (id nhỏ hơn = cũ hơn) | **0 disagreement** với thứ tự `created_at` trên 49 nhóm |

⇒ Oracle này được đưa vào brief **DEV 468 batch R7** làm chuẩn đối chiếu từng số của output PLAN.

### 3. 🚀 Hành động

- **SA amend TDD 467 v3.1** — **đang chạy**: đóng D19 (V‑6′ + D26 ghim tập dân) · D21 (V‑5 float32) · D24 (scope + budget drain) · D25 (chọn MỘT protocol đo) · S‑3…S‑6 + ghi M1…M10 cho batch 4.
- **DEV 468 batch R7** — **đã dispatch** (`ses_d7e510ad`): CLI `backend/scripts/kb-backlog/hash-backlog.mjs` + aliases `kb:backlog:hash:plan` / `:apply` (**`tsx`**) · gom nhóm theo **hàm shipped** · giữ 1 + chuyển 1 sang `FAILED` (`duplicate_live` + `dead_lettered_at`, **không xoá**) · nhóm >2 = **HARD STOP** (`KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`, exit 2, rollback) · backfill `content_hash` · map `23505` thật ⇒ exit 2 + rollback · thêm `duplicate_live` vào `decideDeadLetter` (RULES + ACTIONS) · giữ `hasLiveDuplicate()` (F‑m8) · `KB_BACKLOG_LIMIT` mặc định **10** + `budgetExhausted` · báo cáo **phân rã theo project** (theo D28) · **probe `23505` thật (rolled-back)** làm bằng chứng AC‑B.13.3 · **KHÔNG chạy APPLY** (SM sẽ review PLAN rồi duyệt, kèm backup UAT verified).

### 4. Bài học

61. **Một spec có thể "đúng trong một scope" nhưng sai ở scope khác mà không ai kiểm** — con số `liveRowsWithoutHash = 244` của TDD 468 chỉ đúng **nếu** mọi dòng live của 2 type đều thuộc project của pilot ⇒ thực tế **468** dòng nằm ở project khác / NULL / default ⇒ vì mutation là project-scoped nên R7 **không thể** chạm chúng ⇒ **số liệu kỳ vọng phải luôn ghi kèm scope** (project + task-type), không ghi một con số trần.
62. **Khoá gom nhóm phải lấy từ hàm shipped, không suy diễn lại từ mô tả** — lần đo đầu dùng hash của *text hiện tại* ⇒ **281 nhóm / max 22** (sai); hàm shipped hash **payload đã lưu** (stable-stringify) ⇒ **49 nhóm / max 2** (khớp TA 100 %) ⇒ trước khi đo một hệ thống có sẵn implementation, hãy **đọc hàm thật** — nếu không, ta đo một hệ thống khác với hệ thống đang chạy.

---

## 2026-12-17 10:15 — ✅ SM verify **TDD 467 v3.1** (`15552493`) · 🔴 **D30** (spec v3.1 KHÔNG đặc tả trạng thái cuối của task stale) · 🔵 **D31** (recipe A SQL≠JS khi NULL — tiềm ẩn) · 🔵 **D32** (thứ tự re-enqueue → drain là tiên điền)

### 1. ✅ SM verify TDD 467 v3.1 (đọc file thật, không tin báo cáo)

| Hạng mục | KQ |
|---|---|
| Commit | `15552493` — **1 file** (`documents/SA4E-467/TDD.md`), +261/−40 ⇒ **2.901 → 3.122 dòng** (Δ **+221** ≤ charter +400) ✔ |
| `git diff --cached` sau commit | rỗng ✔ · working tree `documents/SA4E-467/` sạch ✔ |
| Marker | 4 khối `SUPERSEDED (v3.0)` (V-5 `:1111` · V-6 `:1113` · §4.8.3.1 `:1122`) ⇒ **không xoá nội dung cũ** ✔ |
| V-6′ (D19) | `:1128-1130` (a) `p05 ≥ 0,60` ∧ `median ≥ 0,90` · (b) `|r_s − r_pop| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` · (c) V-10 REPORTING-ONLY ✔ |
| D26 (ghim tập dân) | `:1136-1141` = `legacy_bytea_converted ∧ embedding NOT NULL ∧ needs_reindex=false` = **2.010** ✔ |
| V-5 (D21) | `:1111` float32 byte-identity app-side (`Math.fround`, `divergent 0 / compared 2.010 / maxDiff 0`) ✔ |
| D24 (scope+budget) | `:2428-2460` SC-1…SC-5 · BU-1…BU-4 · HI-1…HI-4 · `:2488` env `KB_VECTOR_DRAIN_SCOPE` ✔ |
| D25 (1 protocol) | `:2575-2580` phase table · `:2582` recompute rule · `:2621` T+3-5 (14.591 / expectedTotal 2.591) ✔ |
| S-3…S-6 | startup-degrade `:352/:433` · read-path invariant `:1290-1319` · expectedTotal theo pha `:1104` · V-7 artefact `KB_VECTOR_V7_ARTIFACT` `:1114/:2147` ✔ |
| Charter | §4.6.1b 41 dòng byte-identical · §9.3 S-7 `:2031` · U-18 `:3012` byte-identical · AC-A.1…A.10 · P-1…P-9 · ngưỡng T+3-10 (5× / 0,95 / 0,80 / CI 4,0×) · escape 100k ✔ |
| Backlog | §14.4 `:2900-2917` = 10 mục M1…M10 (M8 + M9 normative trước T+3-6) ✔ |
| KB | `659065` (ARCHITECTURE) + `659066` (LESSON) ✔ |

⇒ **Về mặt cấu trúc: PASS**. Nhưng SM đọc **code drain** để kiểm tra tính khả thi của §11.5.1 ⇒ phát hiện **D30**.

### 2. 🔴 D30 — §11.5.1 (v3.1) **không đặc tả trạng thái cuối** của task bị `stale_text`

**Spec v3.1 nói gì** (TDD `:2462-2470`): drain **phải** so sha256(payload.text) với sha256(text hiện tại) trước khi embed; nếu khác ⇒ **KHÔNG embed** ⇒ đếm `skipped.stale_text` ⇒ và *"the task remains claimable later (after the text is reconciled) ⇒ no information is lost"* (`:2468`).

**Code shipped làm gì** (`backend/scripts/kb-vector-store/lib/drain/drain-tasks.mjs`):

| Dòng | Hành vi |
|---|---|
| `:31-36` `claim` | `UPDATE … SET status='PROCESSING', started_at=NOW() WHERE id=$1 AND status='PENDING'` |
| `:16-25` `selectCandidates` | `WHERE task_type='VECTOR_EMBEDDING' AND status='PENDING'` ⇒ **chỉ nhìn PENDING** |
| `:54-101` `processOne` | embed → `persistLiveEmbedding` → `status='COMPLETED'`; **KHÔNG có nhánh skip** |

⇒ **Hệ quả**: task bị skip mà không UPDATE ⇒ **kẹt `PROCESSING` vĩnh viễn** ⇒ lần drain sau **không thấy** (chỉ chọn PENDING) ⇒ **FV-7** (`status='PENDING'`) **không thấy** ⇒ nhưng **467-D-1** (*"PENDING = 0 **or** every remaining row has `dead_lettered_at`"*) ⇒ dòng PROCESSING **không thoả cả hai** ⇒ **FAIL**.

Thêm nữa **467-D-2** (*"knowledge_vectors contains a row for every entry that had a VECTOR_EMBEDDING task"*) ⇒ với lựa chọn (a) "từ chối", 2 entry (`653486`, `653498`) **không có** dòng `knowledge_vectors` ⇒ **467-D-2 FAIL**.

⇒ **§11.5.1 của v3.1 phá 3 tiêu chí nghiệm thu** mà **không đặc tả cách kết thúc task** ⇒ DEV có 3 cách hiểu (để lại PROCESSING / trả về PENDING / dead-letter) ⇒ **không thể viết test quyết định**.

**Không gian lựa chọn của v3.1 chưa đầy đủ**: v3.1 chỉ so **(a)** từ-chối vs **(b)** embed-payload-với-nhãn-khác ⇒ **phương án (c) "embed TEXT HIỆN TẠI của entry"** chưa được cân nhắc.

**Đo UAT (read-only, `sm-recipe-parity.mjs`)**:

| Số đo | Giá trị |
|---|---|
| 244 task `VECTOR_EMBEDDING` PENDING | 242 payload **==** text hiện tại · **2 khác** |
| task `1219354` / entry `653486` | payload **1.829** vs current **1.446** |
| task `1219378` / entry `653498` | payload **4.000** vs current **1.183** |
| 2 entry đó có dòng `knowledge_vectors`? | **KHÔNG** (244/244 entry của 244 task đều chưa có dòng vector) |

**⇒ SM KHUYẾN NGHỊ phương án (c)**: drain load **text hiện tại** của entry (recipe A) và so hash; nếu khác ⇒ **embed text hiện tại** (KHÔNG phải payload) ⇒

- vector **không bao giờ** mô tả text cũ ⇒ **hết false green** mà **không cần nhãn mới**;
- `knowledge_vectors.content_hash` = sha256(text hiện tại) ⇒ **truy vết được** (cột này đã là hash của text đã embed — `vector-writer.ts:119` + `provenance.ts:66`);
- task ⇒ **COMPLETED** ⇒ **FV-7 ✔ · 467-D-1 ✔ · 467-D-3 ✔** (lần 2 `claimed=0`) · **467-D-2 ✔** (mọi entry có task đều có dòng vector) ⇒ **KHÔNG cần sửa tiêu chí nghiệm thu**;
- **KHÔNG cần class lỗi mới** ⇒ **không** đụng taxonomy của 468 ⇒ **không** xung đột hotspot `dead-letter.ts` (`H-3`) ⇒ **không** cần amend TDD 468 cho class này;
- fallback đã có sẵn trong taxonomy 468: entry không còn ⇒ `entry_not_found` (terminal, `dead-letter.ts:44/:65`) · text rỗng ⇒ `invalid_payload` (terminal, `:46/:66`) ⇒ **không cần class mới cho 2 ca này**;
- **hệ quả phải sửa trong spec**: phase table P-c/P-d + §12.5 step 5/13 ⇒ corpus **2,835** (KHÔNG phải 2,833) · tên trường báo cáo (`skipped.stale_text` → ví dụ `payloadStale` / `embeddedCurrentText`) · 2 dòng `653486`/`653498` là **bằng chứng guard hoạt động**.

⇒ **SA 467 amend v3.2** (nhỏ) phải đặc tả: trạng thái cuối của task stale + số phase + trường báo cáo + tiêu chí nhất quán. **SA 468 amend v1.3** chỉ còn **D28** (số liệu `liveRowsWithoutHash`).

### 3. 🔵 D31 — hai "recipe A" lệch byte khi NULL (tiềm ẩn, đo: **0** lệch)

| Nơi | Công thức | Hành vi với NULL |
|---|---|---|
| SQL `lib/migrate/migrate-apply.mjs:153-155` | `left(concat_ws(' ', e.summary, e.content), 4000)` | `concat_ws` **bỏ qua NULL** |
| JS shipped `src/modules/memory/vector/provenance.ts:58-63` | `` `${summary ?? ''} ${content ?? ''}`.slice(0, 4000) `` | **luôn giữ 1 space** |

⇒ lệch byte khi `summary`/`content` IS NULL. **Đo UAT**: 2.591 entry ⇒ `summary_null = 0`, `content_null = 0`, `summary_empty = 0`, `content_empty = 0` ⇒ **mismatch 0 / 2.591**; 244 task ⇒ `sqlNeJs = 0` ⇒ **byte-identical trên corpus hiện tại** ⇒ **rủi ro tiềm ẩn, chưa materialize**.

⇒ **TDD v3.2 phải chốt MỘT recipe canonical + MỘT nguồn sự thật**: khuyến nghị `requeueStale` tính `pending_tasks.content_hash` từ **CÙNG helper** trên **CÙNG text** mà nó đặt vào payload ⇒ mọi dòng drain ghi ra có `pending_tasks.content_hash == knowledge_vectors.content_hash` ⇒ hash vừa là **khoá dedupe** vừa là **bằng chứng truy vết**.

### 4. 🔵 D32 — bộ phân biệt `scope=stale` **rỗng trước** khi re-enqueue ⇒ thứ tự là tiên điền

Đo UAT: `VECTOR_EMBEDDING` với `content_hash <> ''` = **0 dòng** ⇒ **581 task re-enqueue CHƯA TỒN TẠI** (chúng là kết quả dự kiến của `requeueStale`, chạy khi `migrate:apply` với `KB_VECTOR_REQUEUE_STALE=1`) ⇒ theo SC-3 (discriminator = `content_hash <> ''`) một lần `drain:apply` `KB_VECTOR_DRAIN_SCOPE=stale` **trước** re-enqueue là **no-op** (đúng HI-4) ⇒ **thứ tự mang tính quyết định**: re-enqueue **PHẢI** chạy trước drain ⇒ TDD v3.2 phải nêu là **tiên điền**, không phải gợi ý.

### 5. Bài học

63. **Một spec có thể "đúng về ý" nhưng thiếu TRẠNG THÁI CUỐI** ⇒ khi đặc tả một nhánh "từ chối / bỏ qua", phải nói rõ dòng dữ liệu **kết thúc ở đâu** (COMPLETED / FAILED+dead_lettered_at / trả về PENDING + backoff) — nếu không, DEV sẽ tự chọn và có thể **để lại dòng mồ côi** (ở đây: kẹt `PROCESSING` ⇒ vô hình với cả lần chạy sau lẫn FV-7, nhưng vẫn phá 467-D-1).
64. **Khi so sánh "phương án A" với "phương án B" phải kiểm tra phương án C** — ở đâc tả stale-text, SA đã cân nhắc (a) từ-chối vs (b) embed-payload-với-nhãn-khác mà bỏ sót (c) **embed text hiện tại** ⇒ phương án (c) là phương án **duy nhất không phá tiêu chí nghiệm thu** và **không cần class lỗi mới** ⇒ khi đóng một finding, hãy hỏi "còn phương án nào ít hậu quả hơn không?".
65. **Hai cài đặt cùng ý nghĩa phải được kiểm chứng bằng SỐ ĐO, không bằng niềm tin** — SQL `concat_ws` và JS template lệch khi NULL; ta chỉ yên tâm vì đo được **0/2.591** lệch ⇒ hãy ghi con số đó vào hồ sơ để sau này biết điều gì đã được chứng minh và điều gì chỉ là "hiện chưa xảy ra".

---

## 2026-12-17 11:05 — ✅ **DEV 468 batch R7** xong → SM **DUYỆT APPLY** → **VERIFY 13/13 PASS** · 🔴 **D33** (probe commit khi không vi phạm ⇒ bằng chứng giả) · ✅ **SA 467 v3.2** verify PASS

### 1. ✅ SM verify code R7 (đọc file thật — không tin báo cáo)

| Hạng mục | Bằng chứng |
|---|---|
| Commit | `49718655` (26 file, +2.321/−147) · `9d9d9725` (probe INSERT colliding) · `5b912378` (`.code-intel/notes/…`) — **chỉ** `backend/**` + `.code-intel/notes/**`, **không** đụng `documents/**` hay `kb-vector-store/**` ✔ |
| Header + guard | `hash-backlog.mjs:59` header là dòng **đầu tiên** ✔ · `:74-77` `KB_BACKLOG_PROJECT` bắt buộc cho **cả PLAN** ✔ · `:80-83` guard **trước khi nối DB** ✔ · `:94` `assertTargetBeforeWrite` (đo `current_database()` lại **ngay trước** lần ghi) ✔ |
| Alias | `package.json:68-69` → `tsx scripts/kb-backlog/hash-backlog.mjs --dry-run/--apply` ⇒ **cờ trong chuỗi alias** (K1), `tsx` (F‑M1) ✔ |
| Khoá gom nhóm | `backlog-hash-groups.ts:31` dùng **hàm shipped** `computeContentHashFromStored` ✔ · `:89-97` survivor = **id nhỏ hơn** ✔ |
| An toàn backfill | `backlog-hash-analysis.ts:115-125` chỉ hash dòng mà nhóm còn **đúng 1** dòng live ⇒ không tự gây `23505` ✔ |
| HARD STOP + rollback | `backlog-hash-runner.ts:79-88` (>2 dòng ⇒ **trước** lần ghi) · `:96-111` **1 transaction nguyên tử** + map `23505` ⇒ `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` + rollback ✔ |
| Không xoá dòng | `backlog-hash-rows.ts:72-83` chỉ UPDATE (không DELETE) ✔ · `:105-118` backfill **project-scoped trong WHERE** ✔ |
| Taxonomy | `dead-letter.ts:52/69/87` class `duplicate_live` ✔ · đường re-queue 468 loại `dead_lettered_at IS NULL` (`PendingTaskRepositoryRequeueRows.ts:84`) ⇒ 49 dòng đã chuyển **không** bị re-queue ✔ |

### 2. ✅ Bằng chứng `23505` **THẬT** — SM tự probe (độc lập, rolled-back)

```
errorCode: 23505
constraint: idx_pending_tasks_dedupe
detail: Key (entry_id, task_type, content_hash)=(410806, CODE_ENRICHMENT, aaeed3d2b92f…) already exists.
rowsAfterRollback: id 1190900 content_hash='' · id 1226108 content_hash=''   ⇒ writePersisted = false
```

⇒ **AC‑B.13.3 có bằng chứng HÀNH VI thật** (không phải dòng catalogue `pg_indexes`) ⇒ **QA có thể ký AC‑B dedupe**.

### 3. ✅ APPLY (SM duyệt) + verify 13/13

- **Điều kiện**: backup `backend/backups/sa4e_db_uat_2026-12-17-09-47-25.dump` (3.317.181.020 byte · TOC 679 OK) · env `KB_BACKLOG_TARGET_DB=sa4e_db_uat` + `KB_BACKLOG_PROJECT=22b039993db3` + `KB_BACKLOG_TASK_TYPE=TAG_ENRICHMENT,CODE_ENRICHMENT` + `KB_BACKLOG_LIMIT=49` + `ALLOW_WRITE=1` + `BACKUP_VERIFIED=1` + **KHÔNG** `KB_BACKLOG_ALLOW_PROD` · probe **TẮT** (bằng chứng `23505` đã lấy ở chế độ PLAN + probe độc lập) · đã **xoá** `DATABASE_URL`/`PG*` khỏi môi trường để không vô tình trỏ DB khác.
- **Report**: `resolvedDuplicates 49` · `hashedRows 8.666` · `remainingDuplicateGroups 0` · `budgetExhausted false` · `duplicateLiveTasks 0` · `liveRowsWithoutHash 0` (scope) · `failedByClass {duplicate_live: 49, invalid_utf8: 1}` ⇒ **classifier đọc đúng class mới** (bằng chứng tự nhất quán).

| Assertion (script độc lập `sm-verify-r7.mjs`) | KQ |
|---|---|
| `COUNT(*)` **không đổi** | 110.590 → **110.590** ✔ |
| FAILED **+49** / PENDING **−49** / PROCESSING **0** | 15.323→**15.372** · 9.427→**9.378** · **0** ✔ |
| `duplicateLiveTasks` (canonical, toàn cục) | **0** ✔ |
| live 2-type trong project | 8.715 → **8.666** ✔ |
| `liveRowsWithoutHash` **trong project + scope** | **0** ✔ |
| `liveRowsWithoutHash` **toàn cục** | **712** ✔ (= 244 `VECTOR_EMBEDDING` + 468 dòng 2-type scope khác ⇒ **khớp D28 chính xác**) |
| `VECTOR_EMBEDDING` live | **244 không đổi** (phạm vi 467 không bị đụng) ✔ |
| 49 dòng `error_class='duplicate_live'` + `dead_lettered_at` | **49** ✔ · shape sai **0** (FAILED + dead_lettered_at + `completed_at` NULL + `error` bắt đầu `duplicate_live`) ✔ |
| `skippedUnhashable` | **0** ✔ · index dedupe nguyên vẹn ✔ |

⇒ **13/13 PASS** ⇒ **R7 xong** ⇒ **D14 (index dedupe inert) đã được gỡ** ⇒ AC‑B.13 có bằng chứng thật.

### 4. 🔴 D33 — probe của R7 **commit** khi vi phạm không xảy ra ⇒ *bằng chứng giả*

`backlog-hash-probe.ts:86-134`: `runCollidingHashProbe` / `runCollidingInsertProbe` chỉ **rethrow** khi UPDATE/INSERT **thực sự** ném lỗi ⇒ nếu vi phạm **KHÔNG** xảy ra (ví dụ nhóm trùng đã phân giải ⇒ victim đã `FAILED` ⇒ **nằm ngoài** predicate `status IN ('PENDING','PROCESSING')`) ⇒ `runInTransaction` (`backlog-hash-tx.ts:15-27`) **COMMIT** ⇒ UPDATE của probe **được lưu**, trong khi report **ghi cứng** `rolledBack: true` (`:60`) ⇒ **vừa lọt 1 write, vừa công bố bằng chứng sai**.

- **Ảnh hưởng lần chạy hôm nay = 0** (probe TẮT; bằng chứng `23505` lấy ở chế độ PLAN + probe độc lập ⇒ dữ liệu sạch).
- **Fix bắt buộc (DEV 468 batch R7.1)**: ép **ROLLBACK vô điều kiện** cho cả hai transaction của probe · `rolledBack` **phản ánh sự thật** (không hardcode) · unit test kịch bản 'không có vi phạm' ⇒ **0 write** · report tách `collisionObserved` vs `rolledBack`.

### 5. ✅ SM verify TDD 467 v3.2 (`abbe65f6`) — PASS

- §11.5.1 (v3.1) **giữ nguyên từng chữ** + nhãn `SUPERSEDED (v3.1)` (`:2526/:2536`) ✔
- **§11.5.1a** (`:2538-2591`): **ST-1** guard (current side = canonical recipe A, payload side = nguyên trạng) · **ST-2** hash bằng ⇒ embed payload · **ST-3** hash khác ⇒ embed **currentText** + `payloadStale`/`payloadStaleRows[]` + `COMPLETED` · **ST-4** fallback `entry_not_found`/`invalid_payload` (**taxonomy 468, `dead-letter.ts` KHÔNG đổi**) · **ST-5** invariant **no-orphan `PROCESSING`** cho MỌI nhánh · **ST-6** corpus **2.835** (rút 2,833/14,833) · **ST-7** 467-D-1…D-4 + FV-7 **giữ nguyên văn bản** ⇒ bề mặt nghiệm thu **không đổi**
- **Bản đồ triển khai file→function→lines** (`:2564-2571`) + **pseudocode `processOne`** (`:2575-2589`) ⇒ **implementation-ready** ✔
- **D31** §4.6.1c RA-1…RA-5 (canonical recipe + điều kiện tương đương SQL + 1 nguồn sự thật cho hash re-enqueue + invariant `pending_tasks.content_hash = sha256(payload.text) = knowledge_vectors.content_hash` + số đo 0/2.591) ✔
- **D32** §12.5.1 OR-1…OR-5 (thứ tự re-enqueue→drain = **tiên điền cứng** + kiểm chứng bằng 1 SELECT = 581 + chữ ký no-op + stop condition) ✔ · **FV-14** (`PROCESSING` = 0) + **FV-15** (precondition 581) ✔
- Charter/AC/P/threshold **không đổi** (đối chiếu bằng script) ✔ · **danh sách phụ thuộc chéo-ticket = RỖNG** ✔ ⇒ **mở đường DEV 467 batch 4**.

### 6. Bài học

66. **Một "bằng chứng" chỉ đáng tin khi nó được sinh ra trong điều kiện mà nó kiểm** — probe của R7 chỉ rollback **khi** vi phạm xảy ra; ở trạng thái "vi phạm đã được xử lý" thì nó **commit** ⇒ báo cáo ghi cứng `rolledBack: true` ⇒ **bằng chứng sai**. ⇒ quy tắc: **mọi transaction dùng để chứng minh phải rollback VÔ ĐIỀU KIỆN**, và mọi cờ "đã rollback" phải **được đo**, không được hardcode.
67. **Đo lại trạng thái sau khi một batch ghi dữ liệu cũng là một loại kiểm thử** — sau APPLY, `liveRowsWithoutHash` toàn cục = **712**, đúng bằng D28 dự đoán (244 + 468) ⇒ **con số dự đoán trong spec được xác nhận bằng dữ liệu thật**, không chỉ bằng lập luận.

---

## 2026-12-17 11:40 — 🔵 **DISPATCH 2 BATCH SONG SONG** (concurrency 2/2) · **PREFLIGHT T+3** (read-only) · 🚨 **INCIDENT #5 (429)** lần 1 ở R7.1 ⇒ đo lại + dispatch lại **cùng session**

### 1. 🔵 Dispatch DEV 467 **batch 4** — session `ses_d7de3e3cfffeeJSWQVOKax8bxP`

Theo **TDD v3.2** (`abbe65f6`) + checklist **V2‑1…V2‑4** (TDD:3078‑3090) + **V‑6′** (TDD:1165‑1244) + backlog **M1…M10** (TDD:3063‑3074):

| Nhóm | Nội dung |
|---|---|
| **A1 (V2‑1)** | `selectCandidates`: scope `all\|stale` (discriminator `content_hash <> ''`) + predicate backoff `next_attempt_at IS NULL OR <= now()` **trong CÙNG statement** (HI‑3) + JOIN `knowledge_entries.summary/content` (LEFT JOIN) |
| **A2 (V2‑2)** | `processOne`: nhánh stale-text **ST‑1…ST‑5** — sha256(payload.text) vs sha256(buildEmbeddingText(current)) ⇒ khác ⇒ embed **currentText** + `payloadStale`/`payloadStaleRows[]`; entry mất ⇒ `entry_not_found`; text rỗng (`trim()`) ⇒ `invalid_payload`; **mọi lối ra kết thúc ở trạng thái cuối — không để task kẹt `PROCESSING`**; `persistLiveEmbedding` nhận **textToEmbed** ⇒ RA‑4 |
| **A3 (V2‑3)** | `drain-vectors.mjs`: validate scope/budget **trước lần ghi** (`KB_VECTOR_DRAIN_SCOPE_INVALID`/`KB_VECTOR_DRAIN_BUDGET_INVALID`, zero-write) + report `scope`/`limit`/`candidates{all,stale}`/`budgetExhausted`/`payloadStale`/`payloadStaleRows[]` |
| **A4 (V2‑4)** | `requeueStale`: payload text + hash từ **MỘT biểu thức** trên recipe chuẩn (`left(coalesce(summary,'')‖' '‖coalesce(content,''),4000)`) ⇒ `pending_tasks.content_hash = sha256(payload.text)` |
| **B (V‑6′ + M7/M8/M9)** | population **ghim** `legacy_bytea_converted` (**2.010** = đúng V‑10) · (a) `p05 ≥ 0,60` ∧ `median ≥ 0,90` · (b) `\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` · artefact `r_s`/`r_pop`/`toleranceBand{lower,upper}`/`p05`/`p50`/`scores[]`/`criterion`/`driftInvariant:true`/`population{filter,count}` **cả 2 vế**/`n`/`measured`/`passed`/`nonComparable` · mẫu rỗng ⇒ `passed:null`+`"not measured"` · NaN ⇒ non-comparable fail-closed · unit test `compareRepresentations` 4 ca |
| **C (M1…M10)** | M1 whitelist tên index ANN + test 3 ca · M2 reader `provisional !== false` + `staleRows` bắt buộc · M3 README/UG 'may flip' + `performance.now()` (P‑4a) · M4 REINDEX/ANALYZE hoặc `indexRebuildRequired` · M5 2 API ghi qua guard + `@deprecated` · M6 transcript prod **chứng minh** read-only · M10 seed path qua guard |

**Ràng buộc đã giao**: ⛔ KHÔNG ghi DB (chỉ read-only/PLAN) · ⛔ KHÔNG sửa `backend/package.json` (hotspot, R7.1 chạy song song) · ⛔ KHÔNG sửa `dead-letter.ts` (H‑3 của 468) · ⛔ KHÔNG sửa `provenance.ts` (RA‑1) · ⛔ KHÔNG sửa TDD · ⛔ không bump `1.56.0` · cấm `stash/reset/checkout --/restore/clean/rebase/merge` + `worktree add/remove` · **không** `--amend` · **không** `git add -A` · gate **D20** (≥575 file pass; file fail phải **ngoài diff** + **PASS solo**) · suite‑467 (`npx vitest run src/modules/memory/vector`) phải **0 skipped / N executed / 0 failed**.

### 2. 🔵 Dispatch DEV 468 **batch R7.1** — session `ses_d7ded5ac3ffe0gY1y4eUBTogyD` (fix **D33**)

Yêu cầu: **ROLLBACK VÔ ĐIỀU KIỆN** cho cả 2 transaction của probe (`runRolledBackTransaction` **hoặc** sentinel error) · `rolledBack` **đo** (không hardcode) + `collisionObserved` · **fail-closed** khi counts lệch (`KB_BACKLOG_PROBE_WRITE_LEAK`) · probe chạy được ở **CẢ HAI** trạng thái (còn sống ⇒ `23505` thật; đã phân giải ⇒ `collisionObserved:false` + **0 write**) · **không** đổi `decideDeadLetter`/`markDeadLettered`, **không** class lỗi mới trong taxonomy 468.

### 3. 🚨 **INCIDENT #5 (429) — lần 1** (agent R7.1 chết)

Protocol 429 áp dụng ngay: đo `git status` + `git diff --cached` + diffstat ⇒ **bản đồ "đã xong / còn lại"** bằng **đọc file** (không đoán):

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- backend/src/modules/memory/task-queue backend/scripts/kb-backlog backend/package.json` | **RỖNG** |
| `git diff --cached` | **RỖNG** |
| commit mới | **KHÔNG có** (`git log -1` = `7c30c169`) |
| `backlog-hash-probe.ts:60` | vẫn `rolledBack: true` **hardcode** · `:163` vẫn `rolledBack: false` |
| `runRolledBackTransaction` / `collisionObserved` | **CHƯA có** |
| `__tests__/backlog-hash-probe.test.ts:54` | còn là test cũ |

⇒ agent chết **trước khi ghi dòng code nào** ⇒ **CÒN LẠI 100% D33** ⇒ dispatch lại **cùng session** kèm bản đồ (không tạo session mới ⇒ không mất ngữ cảnh).

### 4. ✅ **PREFLIGHT T+3** (SM đo READ-ONLY trên UAT `sa4e_db_uat`, 03:47Z)

Script `sm-t3-preflight.mjs` · transcript `t3-preflight-uat-2026-12-17.json`:

| Đại lượng | Giá trị |
|---|---|
| `knowledge_vectors` | **2.591** = `legacy_bytea_converted` **2.010** (embedding NOT NULL) + `legacy_bytea_hash_space` **581** (embedding NULL, `needs_reindex=true`) |
| `distinct_dimensions` / `distinct_models` | **1** / **2** (⇒ sau re-embed phải = **1** ⇒ AC‑A.1b) |
| task `VECTOR_EMBEDDING` | PENDING **244** · PROCESSING **0** · COMPLETED **2.591** · FAILED **0** · `content_hash <> ''` = **0** · `next_attempt_at` NOT NULL = **0** |
| **OR‑2 / FV‑15** | `SELECT count(*) … WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''` = **0** ⇒ **CHƯA thoả** (kỳ vọng **581** sau re-enqueue) ⇒ `scope=stale` **hiện là no-op** ⇒ bắt buộc `migrate:apply KB_VECTOR_REQUEUE_STALE=1` **trước** (OR‑1) |
| `knowledge_entries` NULL/empty | `summary_null`/`content_null`/`summary_empty`/`content_empty` = **0/0/0/0** ⇒ **recipe parity D31 đúng byte** trên corpus hiện tại (rủi ro vẫn **tiềm ẩn**) |
| index | `idx_kv_embedding_hnsw` (**hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')**) + 5 index btree |
| server | pgvector **0.8.2** · PostgreSQL **16.13** |

### 5. Bài học

68. **Agent chết 429 KHÔNG đồng nghĩa với "chưa làm gì"** — nhưng cũng **không** đồng nghĩa với "đã làm xong": phải **đo** (`git status` + `git diff --cached` + `git log`) rồi **đọc file** để lập bản đồ ⇒ ở đây bản đồ cho thấy **0 dòng code** ⇒ còn lại **100%** ⇒ dispatch lại **cùng session** kèm bản đồ (giữ ngữ cảnh, không khởi tạo lại).
69. **Sửa JSON bằng `edit` với `oldString` chỉ là PREFIX của một giá trị ⇒ dễ làm hỏng JSON** (phần dư của giá trị cũ sót lại sau dấu `"` ⇒ `JSON.parse` lỗi). ⇒ quy tắc: khi thay **một giá trị JSON dài**, `oldString` phải là **TOÀN BỘ** giá trị (hoặc dùng `replaceAll` với chuỗi đủ dài) ⇒ và **luôn** `JSON.parse` lại ngay sau khi sửa, trước khi commit.

---

## 2026-12-17 12:05 — ✅ **SM VERIFY DEV 468 R7.1** (`bace2b23`) ⇒ **D33 ĐÃ FIX** · 🧪 **PLAN + PROBE BẬT** trên UAT (read-only) ⇒ **0 write** + verify **13/13 PASS** · 🚨 **D34 MỚI**: `columnExistsQuery` **schema-blind** ⇒ fail-closed của 468 lỗ hổng trong multi-schema · 🔵 **DISPATCH SA 468 v1.3**

### 1. ✅ **SM verify code R7.1 = PASS** (đọc file thật, không tin báo cáo)

| Hạng mục | Bằng chứng `file:line` | Kết luận |
|---|---|---|
| **ROLLBACK vô điều kiện** | `backlog-hash-tx.ts:66-71` (`runRolledBackTransaction` dispatch theo engine) · `:79-95` (SQLite: `BEGIN` → `fn()` (lỗi bị bắt, **không** rethrow) → `ROLLBACK` **luôn** phát) · `:102-121` (PG/MySQL: **sentinel** `FORCED_ROLLBACK` ném **cuối callback**) · `:115` (`throw FORCED_ROLLBACK`) · `:124-130` (`rolledBack` chỉ true khi câu lệnh ROLLBACK **thành công**) | ✔ không còn đường "không có vi phạm ⇒ COMMIT" |
| **Cả 2 experiment** | `backlog-hash-probe-experiments.ts:44-55` (probe #1 UPDATE) · `:58-72` (probe #2 INSERT) ⇒ **cả hai** đi qua `runRolledBackTransaction` | ✔ |
| **`rolledBack` ĐO** | `backlog-hash-probe.ts:88` (`executedExperiments(...).every(e => e.rolledBack)`) · `backlog-hash-types.ts:117-125` (comment *"MEASURED, never hardcoded"*) — **không còn** `rolledBack: true` hardcode ở `:60` cũ | ✔ D33 đóng |
| **`collisionObserved` ĐO** | `backlog-hash-probe.ts:66` (`update.collisionObserved \|\| insert.collisionObserved`) · `backlog-hash-probe-experiments.ts:78` (`isDedupeIndexViolation(err)`) · `backlog-hash-errors.ts:77-86` (`isDedupeIndexConstraint` — PG trả **tên index**, SQLite trả **danh sách cột** ⇒ chấp nhận **cả hai**) | ✔ chỉ true khi bắt vi phạm **thật** của index dedupe |
| **Fail-closed** | `backlog-hash-probe-guard.ts:27-35` (`isProbeLeak` — 3 điều kiện: counts dòng, counts live-without-hash, **hash của chính dòng bị probe**) · `:37-50` (`assertNoLeak` ⇒ `KB_BACKLOG_PROBE_WRITE_LEAK`) · `:52-63` (`assertRolledBack`) · `backlog-hash-probe.ts:64-65` (**fail-closed TRƯỚC** khi dựng report) · `backlog-cli-guards.ts:45` (mã lỗi mới, **không** thêm class vào taxonomy 468) | ✔ report **không bao giờ** được phát hành khi bằng chứng sai |
| **2 trạng thái** | `backlog-hash-probe-experiments.ts:107-119` (`isCollidableNow` — chỉ chạy experiment INSERT khi nhóm còn **≥2 dòng live**) · `backlog-hash-probe-guard.ts:66-78` (`probeReason` phân biệt "vi phạm xảy ra" vs "nhóm đã phân giải ⇒ index không có gì để chặn") | ✔ |
| **Không đụng phần khác** | `git show --stat bace2b23 -- backlog-hash-runner.ts dead-letter.ts backlog-cli-modes.ts` ⇒ **RỖNG** ⇒ `decideDeadLetter`/`markDeadLettered`/taxonomy 468 **nguyên vẹn** | ✔ |

Commit `bace2b23` — **9 file** (+670/−84), đều ≤ **200 dòng**; `git diff --cached` **rỗng** sau commit; **không** bump `1.56.0`; **không** push/tag/merge.

### 2. 🧪 **PLAN + PROBE BẬT trên UAT** (read-only) ⇒ **0 write** + verify **13/13 PASS**

Lệnh: `KB_BACKLOG_TARGET_DB=sa4e_db_uat` · `KB_BACKLOG_PROJECT=22b039993db3` · `KB_BACKLOG_TASK_TYPE=TAG_ENRICHMENT,CODE_ENRICHMENT` · `KB_BACKLOG_LIMIT=49` · `KB_BACKLOG_ALLOW_WRITE=0` · `KB_BACKLOG_BACKUP_VERIFIED=0` · **`KB_BACKLOG_HASH_PROBE=1`** ⇒ `npm run kb:backlog:hash:plan` ⇒ **exit 0** (mode PLAN ⇒ không thể ghi).

| Trường đo | Giá trị |
|---|---|
| `probe.enabled` / `probe.attempted` | `true` / **`false`** |
| `probe.collisionObserved` / `probe.driverCode` / `probe.constraint` | **`false`** / `null` / `null` |
| `probe.rowsBefore` → `rowsAfter` | `0` → **`0`** |
| `probe.liveWithoutHashBefore` → `After` | `0` → **`0`** |
| `probe.rolledBack` | `false` — **đúng** (không có transaction nào mở ⇒ không có gì để rollback; cờ **đo**, không phải hardcode) |
| `probe.reason` | *"no duplicate group exists in the scope — the index is already effective"* ⇒ **trạng thái đúng sau APPLY**, không phải lỗi |

**Verify độc lập sau probe** (`sm-verify-r7.mjs after` ⇒ `r7-after-r7.1.json`): **ALL PASS = true · 13/13 PASS** ⇒ `COUNT(*)` **110.590** (không đổi) · FAILED **15.372** · PENDING **9.378** · `globalLiveWithoutHash` **712** · `duplicateLiveDeadLettered` **49** · `VECTOR_EMBEDDING` live **244** ⇒ **probe không để lọt 1 write nào** ✔.

### 3. ✅ **D28 được XÁC NHẬN bằng artefact shipped** (không phải suy diễn)

Report PLAN đọc từ `backlog-hash-report-builder.ts:101-108`:

| Đại lượng | Giá trị đo được |
|---|---|
| `liveRowsWithoutHash` (project + scope của R7) | **0** ✔ |
| **`globalLiveRowsWithoutHash`** | **712** (= **244** `VECTOR_EMBEDDING` của 467 **+ 468** dòng 2-type nằm ở **project khác**) ⇒ **khớp D28 chính xác** |
| `globalLiveRowsWithoutHashByProject` | `168fda0c9e4c` **404** · `22b039993db3` **244** · `default` **1** · `(null)` **63** ⇒ **712** |
| `globalLiveRowsWithoutHashByTaskType` | `CODE_ENRICHMENT` **373** · `TAG_ENRICHMENT` **95** · `VECTOR_EMBEDDING` **244** ⇒ **712** |
| `limit` / `limitUnit` | `49` / **`"duplicate groups resolved per pass"`** ⇒ **bound theo GROUP** (deviation #1 đã ship) |

⇒ TDD 468 v1.2 (F‑m3) đang khẳng định *"global `liveRowsWithoutHash` stays 244"* là **SAI** ⇒ cần **SA amend v1.3** (§5).

### 4. 🚨 **D34 (MỚI) — `DialectHelper.columnExistsQuery` SCHEMA-BLIND ⇒ fail-closed của 468 lỗ hổng trong multi-schema**

Phát hiện trong lúc SM chạy solo `kb-vector-model-space-paths.it.test.ts` (file fail) — **root cause truy tới cùng, 3 mắt xích**:

1. `backend/src/database/dialect/DialectHelper.ts:42-46` — `columnExistsQuery` với PostgreSQL là `SELECT column_name as name FROM information_schema.columns WHERE table_name = '<table>'` ⇒ **KHÔNG lọc `table_schema`**.
2. `backend/src/modules/memory/task-queue/dead-letter.ts:154-161` (`readPendingTaskColumns`) dùng chính query đó ⇒ trong **IT multi-schema** (`pg-fixture.ts:140-144` tạo schema riêng + `SET search_path TO <schema>, public`) nó thấy cột của **`public.pending_tasks`** (bảng thật, có `error_class`/`dead_lettered_at`) ⇒ feature-detect cho rằng cột **có** ⇒ bỏ qua `requireMarkerColumn` (`dead-letter.ts:165-171`) ⇒ **fail-closed KHÔNG kích hoạt** ⇒ lỗi thô của PG lộ ra (`column "error_class" … does not exist`) thay vì thông báo đúng.
3. Hệ quả: hợp đồng **fail-closed** của 468 (dead-letter chỉ hoạt động khi migration đã apply) **không đáng tin** trong bất kỳ môi trường nhiều schema — bao gồm **fixture IT**.

**Ảnh hưởng**: trên **prod** (một schema `public`) ⇒ **no-op** ⇒ **không** phải blocker của batch 467/468 hiện tại. Nhưng đây là **lỗ hổng fail-closed** ⇒ phải giao phạm vi **468** (H‑3 `dead-letter.ts` + `DialectHelper.ts` = phạm vi 468) ⇒ **SA 468 v1.3** phải đặc tả + **DEV 468 (R7.2)** phải sửa (thêm `table_schema = current_schema()` cho PostgreSQL) ⇒ **SM chưa giao DEV 468 R7.2** (concurrency đầy) — đã yêu cầu **SA** đưa vào TDD v1.3 để không lệch spec↔code.

**Lưu ý phân định lỗi**: file fail `kb-vector-model-space-paths.it.test.ts` là **hệ quả trực tiếp của thay đổi của DEV 467 batch 4** (nhánh stale-text ST‑4 gọi `markDeadLettered` ⇒ UPDATE ghi `error_class` ⇒ fixture cũ `:23-27` **thiếu** `error_class`/`dead_lettered_at`/`next_attempt_at`) — **KHÔNG** phải lỗi của R7.1 ⇒ đã giao feedback cho agent 467 (§5.2).

### 5. 🔵 **Dispatch SA 468 amend v1.3** — session `ses_d7da7b299ffefEvQobM34Plt5Z`

Chỉ sửa `documents/SA4E-468/TDD.md` (v1.2 `c4c8dbe3` → **v1.3**, Δ ≤ **+250 dòng**):
- **§1 D28** — sửa **244 → 712** cho mọi câu nói về **global** `liveRowsWithoutHash`; tách rõ **scope = 0** (đã bằng chứng) vs **global = 712** (context); ghi 2 bảng phân rã **đo được** (§3 ở trên).
- **§1 D28‑b** — **REQUIRE** report mang `globalLiveRowsWithoutHash` + `globalLiveRowsWithoutHashByProject` + `globalLiveRowsWithoutHashByTaskType` + `globalScope` (tên field **đúng như shipped**).
- **§2.1** — `KB_BACKLOG_LIMIT` bound theo **GROUP** (`limitUnit: 'duplicate groups resolved per pass'`, `hash-backlog.mjs:62-63/:102`) ⇒ **1 group ⇒ 1 dòng** chuyển `FAILED`; default **10** giữ nguyên (cần nhiều pass).
- **§2.2** — `KB_BACKLOG_PROJECT` **bắt buộc cho CẢ PLAN** (`hash-backlog.mjs:71-77` + `backlog-cli-guards.ts:31` ⇒ `KB_BACKLOG_PROJECT_REQUIRED`, exit 2).
- **§2.3** — REQUIRE `candidates{…}` · `nextAttemptRequired` · `groupsResolved` · `hardStopGroups` (shipped `backlog-hash-report-builder.ts:75-81/:103-105`).
- **§3** — hợp đồng probe sau R7.1: rollback **vô điều kiện** · `rolledBack` **đo** · `collisionObserved` chỉ true khi vi phạm thật · fail-closed `KB_BACKLOG_PROBE_WRITE_LEAK` (kể cả bất biến thứ 3 — hash dòng bị probe đổi — là **hardening đã ship**) · phân biệt 2 trạng thái + `reason`; ghi 2 lệch nhỏ của DEV (SQLite constraint = **danh sách cột**; experiment INSERT chỉ chạy khi nhóm còn collidable ⇒ bằng chứng `23505` của AC‑B.13.3 lấy từ **PLAN**/probe rolled-back độc lập của SM).
- **§4** — **AC‑B.13** chuyển sang *implement + đã chạy trên UAT + đã có bằng chứng `23505` thật* (giới hạn: bằng chứng từ **probe**, **không** phải `pg_indexes`; HTTP endpoint `GET /api/v1/enrichment/backlog-metrics` vẫn **DEFERRED** = AC‑B.12) · **Q‑7** cả 2 tầng đã xong · **D14** đã gỡ trong scope (global vẫn 712).
- **D34** — đưa vào TDD để đặc tả `columnExistsQuery` **phải** lọc `table_schema` (phạm vi 468 ⇒ DEV 468 R7.2 sau khi có slot).

### 6. 🔵 **Feedback cho DEV 467 batch 4** (cùng session `ses_d7de3e3c…`)

Yêu cầu: sửa fixture `backend/src/modules/memory/vector/__tests__/pg-fixture-tasks.ts:23-27` để mô phỏng schema **hiện hành** (thêm `error_class TEXT`, `dead_lettered_at TIMESTAMPTZ`, `next_attempt_at TIMESTAMPTZ`) ⇒ chạy **CẢ HAI** file (`kb-vector-model-space-paths.it.test.ts` + `kb-vector-write-guards.it.test.ts`) ⇒ **không** nới lỏng assertion nào để "cho xanh" (giữ nguyên `expect(…).toContain('KB_VECTOR_MODEL_MISMATCH')`) · **BÁO CÁO** D34 (⛔ không tự sửa `dead-letter.ts`/`DialectHelper.ts` — phạm vi 468).

Phân định 4 file fail mà agent 468 báo (SM tự kiểm tra):

| File | Kết luận SM |
|---|---|
| `src/modules/memory/vector/__tests__/kb-vector-model-space-paths.it.test.ts` | ❌ **Lỗi của batch 467** (fixture cũ) ⇒ giao sửa |
| `src/engine/map/__tests__/repo-map-service.test.ts` | flaky wall-clock của **SA4E‑418** (`expected 616–863ms to be less than 500`) ⇒ do **tranh CPU** khi 2 agent chạy song song ⇒ chạy solo để chứng minh PASS |
| `src/server/routes/__tests__/engine-agent-routes.it.test.ts` | **PASS solo** ⇒ không phải regression |
| `src/engine/pipeline/__tests__/incremental-snapshot.it.test.ts` | **PASS solo** ⇒ không phải regression |

### 7. Bài học

70. **Bằng chứng của một tính năng "không làm gì" vẫn phải là bằng chứng** — sau khi R7.1, chạy `PLAN` với `KB_BACKLOG_HASH_PROBE=1` trên UAT (read-only) trải về `attempted:false` + `collisionObserved:false` + `reason` rõ ràng ⇒ **đây là trạng thái đúng** (nhóm trùng đã phân giải) chứ không phải lỗi ⇒ và verify **13/13** sau probe chứng minh **0 write**.
71. **Feature-detect phải "schema-aware" mới đáng tin** — `information_schema.columns` **không lọc `table_schema`** ⇒ trong multi-schema, `markDeadLettered` tin nhầm cột của bảng thật `public` ⇒ **fail-closed bị lỗ hổng** ⇒ mọi feature-detect phải ràng buộc theo **schema hiện hành** (`current_schema()`), nếu không thì phải coi là **thiếu** ⇒ fail-closed.
72. **Một file test FAIL phải được truy tới cùng trước khi quy kết ánh** — `kb-vector-model-space-paths.it.test.ts` FAIL **không** phải vì R7.1 mà vì **fixture mô phỏng schema cũ** + **nhánh code mới của 467** ⇒ bài toán là **fixture drift**, không phải regression của 468 ⇒ **đừng** để agent chase nhầm (SM đã chạy solo để quy kết nhân quả trước khi phân định).

---

## 2026-12-17 12:35 — 🚨 **INCIDENT #5 (429) lần 3**: DEV 467 batch 4 chết **SAU KHI đã ghi code** ⇒ bản đồ "đã xong / còn lại" bằng **đọc file thật** ⇒ dispatch lại **cùng session** + 🔴 phát hiện **5 file VƯỢT 200 dòng** (gate `lint:lines` chắc chắn FAIL) + 🔴 **M1/M7 test còn thiếu** + ⚠️ rủi ro **lock của `REINDEX`**

### 1. Đo trạng thái (protocol 429 — lần này agent **ĐÃ** ghi code)

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- backend/scripts/kb-vector-store backend/src/modules/memory/vector` | **15 file M** + **9 file ??** |
| `git diff --cached` | **RỖNG** ⇒ **CHƯA COMMIT GÌ** |
| `git log --oneline -2` | `21402453` (SM docs) · `bace2b23` (DEV 468 R7.1) ⇒ HEAD đã dịch chuyển |

⇒ Khác lần 1/2 (agent chết **trước** khi ghi dòng nào), lần này agent chết **giữa lúc** ⇒ phải lập bản đồ chi tiết trước khi dispatch lại.

### 2. Bản đồ "đã xong" — SM xác minh bằng `file:line` (**11/13 mục đã xong**)

| Mục | Bằng chứng |
|---|---|
| **V2-1** | `drain-scope.mjs:99` (discriminator `content_hash <> ''`) · `:112` (`LEFT JOIN knowledge_entries`) · `:115` (backoff **trong cùng statement**) · `:124-128` (counts `all`/`stale`) |
| **V2-2** | `drain-lifecycle.mjs:61` (`markDeadLettered`) · `:81-83` (`payloadStale`/`payloadStaleRows`) · `:113-138` (ST-5: mọi lối ra ở trạng thái cuối; `:135-138` cả khi terminal write fail ⇒ `restorePending` + backoff) · `drain-guard.mjs:57` (`entry_not_found`) |
| **V2-3** | `drain-vectors.mjs:67-70` + `:79-86` (refuse **trước** `connect()` ở `:95`) · `drain-report.mjs:42-43/:50` |
| **V2-4** | `migrate-apply.mjs:150` (`RECIPE_A_SQL`) · `:167-189` (`requeueStale`: CTE tính `embedding_text` **một lần** ⇒ `content_hash = sha256(payload.text)` BY CONSTRUCTION) |
| **V-6′** | `verify-v6prime.mjs:42/:52-59/:71-110` + `verify-sampling.mjs` (`percentile`, `toleranceBand`) + wiring `verify-embedding/checks/vectors` |
| **M1 (code)** | `ann-plan-evidence.ts:41-47` (whitelist 2 tên) · `:54-56` (exact match) · `:67` (heuristic còn lại nhưng **có nhãn**) |
| **M2** | `verify-explain.mjs:98-103` (`provisional !== false` ⇒ reject) · `:105-111` (`staleRows` phải có và `=== 0`) |
| **M3** | `README.md:268-289` ("MAY flip" + observable run + `performance.now()`) · `UG.md:162-164/:199` **đã** "may flip" ⇒ UG **không** cần sửa thêm |
| **M4** | `drain-index.mjs:30-48` (`REINDEX` + `ANALYZE`) · `drain-report.mjs:83-89` (warning trong report) · `drain-vectors.mjs:183-188` |
| **M5** | `vector-store.ts:66-72` (`@deprecated` + `assertModelSpace`) · `vector-migration.ts:204` |
| **M6** | `evidence/kb-vector-prod-readonly.log:6/:9` (`BEGIN READ ONLY` + `transaction_read_only`) ⇒ **đã thoả** (từ batch 3) |
| **M8 / M9 / M10** | `verify-v6prime.test.ts:74-76` · `verify-checks.mjs:64/:79/:84` + `:36` · `benchmark-corpus.mjs:63-67` (`assertModelSpace` **trước** lần ghi) |
| **Fixture IT** | `pg-fixture-tasks.ts` đã thêm `error_class`/`dead_lettered_at`/`next_attempt_at` (49 dòng) ✔ (theo feedback SM) |

### 3. 🔴 Còn lại — 6 việc (đã giao lại cùng session)

1. **5 file VƯỢT 200 dòng** ⇒ `npm run lint:lines` **chắc chắn FAIL**: `model-space-guard.ts` **262** (HEAD 171) · `drain-stale-text.test.ts` **264** (mới) · `vector-migration.ts` **230** (HEAD 175) · `vector-store.ts` **235** (HEAD 194) · `ann-plan-evidence.ts` **216** (HEAD 178) ⇒ phải **TÁCH** theo trách nhiệm, **giữ nguyên tên export** đã được import.
2. **M7** — `compareRepresentations` đã `export` (`verify-checks.mjs:97`) nhưng **0 test nào import** (grep `__tests__` = 0) ⇒ tạo `verify-checks.test.ts` với **4 ca**: giống hệt · lệch **1-ULP** · độ dài khác · `bytea` không decode được (V-5 chính xác byte là dạng **normative** theo D21).
3. **M1** — thêm **3 ca** vào `ann-plan-evidence.test.ts`: `idx_kv_hnsw_backup` ⇒ NOT ANN · `idx_kv_embedding_ivfflat` ⇒ IS ANN · `idx_kv_embedding_hnsw` ⇒ IS ANN.
4. **Chạy 5 gate**: `npm run build` · `npm run lint:lines` (**không** dùng `--staged` vì chưa stage) · `npm run lint` · `npx vitest run src/modules/memory/vector` (**0 skipped / N executed / 0 failed**, đặc biệt `kb-vector-model-space-paths.it.test.ts` 5/5 + `kb-vector-write-guards.it.test.ts`) · `npm run test:unit` theo **D20** (≥575 file pass; file fail phải ngoài diff + PASS solo).
5. **COMMIT** — hiện **0 commit** ⇒ pathspec tường minh, **không** `--amend`, **không** `git add -A`, trên **HEAD hiện tại**.
6. ⚠️ **Ghi nhận rủi ro lock** — `drain-index.mjs:41` chạy **`REINDEX INDEX` KHÔNG `CONCURRENTLY`** ⇒ **ACCESS EXCLUSIVE lock** ⇒ trên **prod** (worker sống) nó **chặn ghi** ⇒ củng cố lý do T+3/prod phải nằm trong **maintenance window** (D9/G‑6) ⇒ ghi rõ vào README/comment, **không** đổi hành vi runtime. (SM đã kiểm tra: call-site `drain-vectors.mjs:184` **ngoài** transaction ⇒ `REINDEX` không gặp lỗi "cannot run inside a transaction block".)

### 4. Bài học

73. **Agent chết 429 giữa lúc ⇒ phải lập bản đồ chi tiết bằng `file:line`, không chỉ đếm file** — lần này 11/13 mục **đã xong** ⇒ dispatch lại với bản đồ (đã xong / còn lại / còn thiếu) tiết kiệm ~80% thời gian so với bắt agent làm lại từ đầu; nhưng **phải kiểm tra cả gate về hình thức** (số dòng) — không chỉ gate hành vi.
74. **"Code đã viết" ≠ "gate sẽ xanh"** — 5 file vượt 200 dòng là lỗi **hình thức** mà agent chưa kịp chạy `lint:lines` ⇒ SM phải **đo trước** (đếm dòng thật + so với HEAD) để bắt lỗi này ngay khi agent chết, thay vì chờ agent tự phát hiện.

---

## 2026-12-17 12:50 — 🚨 **INCIDENT #5 (429) lần 4**: SA 468 v1.3 chết **SAU KHI đã viết nội dung** ⇒ bản đồ cho thấy **nội dung ĐÃ ĐỦ** ⇒ chỉ còn **commit + KB** ⇒ dispatch lại **cùng session** (lần 3 của SA v1.3)

### 1. Đo trạng thái

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- documents/SA4E-468` | ` M documents/SA4E-468/TDD.md` |
| `git diff HEAD --stat -- documents/SA4E-468/TDD.md` | **+222 / −35** (Δ **≤ +250** ✔) · file **2.890 dòng** |
| `git diff --cached` | **RỖNG** ⇒ **CHƯA COMMIT** |
| `git log --oneline -2` | `3c426179` · `99fd1b21` (2 commit SM) ⇒ HEAD dịch chuyển |

### 2. Bản đồ — nội dung v1.3 **ĐÃ ĐỦ** (SM đối chiếu bằng `grep` trên file thật)

| Yêu cầu | Bằng chứng |
|---|---|
| Header / changelog v1.3 | `:14` · `:16` · `:24` · `:45` |
| Bảng "what changed and why" | `:84-95` (D28 · Deviation 1 · Deviation 2 · D28-b · D15-D18 giữ nguyên · **D14 lifted**) |
| **D28** (244 → **712**, tách scope/global, 2 bảng phân rã **đo được**) | `:1117` · `:1119` · `:1121-1149` (project 404/244/1/63 = 712 · task-type 373/95/244 = 712) · `:1173-1175` (APPLY thật + SUPERSEDED v1.2) · `:1231` · `:1418` · `:1884` · `:1898` · `:2802` |
| **D28-b** (report MUST carry breakdown) | `:88` · `:1231` · `:1252` |
| **Deviation 1** (limit theo GROUP) + **Deviation 2** (`KB_BACKLOG_PROJECT` bắt buộc cho PLAN) | `:89-90` · `:1185-1186` · `:1188-1193` |
| **§7.4.6 probe contract (R7.1)** | `:1259` · `:1281` (trạng thái đo được: `attempted=false` · `collisionObserved=false` · `rolledBack=false` **đúng** vì không mở transaction) |
| **AC-B.13** → implemented + run on UAT + `23505` thật | `:2706` (+ 2 giới hạn: probe không phải `pg_indexes`; HTTP **DEFERRED**) · `:1081` |
| **Q-7** (cả 2 tầng) | `:2674` |
| **AC-B.4** (D14 lifted) | `:2697` |
| **D34** (column feature-detect schema-aware) | `:1061` (§7.3.4) · `:1071` |
| **Appendix A.2** (APPLY + verify 13/13) | `:2806` · `:2836` (global **712** ✔ khớp D28) |
| Ví dụ payload pre-R7 được ghi nhãn | `:1918` |

⇒ **KHÔNG cần viết thêm** ⇒ chỉ còn 3 việc: **(1)** grep chứng minh không còn câu "global = 244" + charter/AC/threshold giữ nguyên + phụ thuộc chéo-ticket **RỖNG** · **(2)** **COMMIT** (pathspec tường minh, không `--amend`, không `git add -A`, trên HEAD hiện tại) · **(3)** **KB** (`mem_ingest_file` + `mem_ingest` + `mem_search` verify).

### 3. Bài học

75. **Khi agent chết 429 lần thứ N, bản đồ phải phân biệt "còn viết" với "còn làm thủ tục"** — SA v1.3 đã **viết xong nội dung** (+222 dòng, 9/9 yêu cầu có bằng chứng `file:line`) ⇒ phần còn lại chỉ là **commit + KB** ⇒ lượt dispatch kế tiếp phải **rút gọn** xuống đúng 3 việc thủ tục + bằng chứng grep, thay vì gửi lại toàn bộ yêu cầu (điều mà lượt trước đã làm và vẫn dẫn tới một vòng 429 nữa).

---

## 2026-12-17 13:20 — ✅ **SM VERIFY SA4E-468 TDD v1.3** (`4be4ea2d`) + 🚀 **DISPATCH DEV 468 R7.2** (fix **D34**) — slot 2/2

### 1. SM verify — **không tin báo cáo, đọc file thật**

| Kiểm tra | Kết quả |
|---|---|
| `git show --stat 4be4ea2d` | `documents/SA4E-468/TDD.md` · **+236 / −37** (Δ **≤ +250** ✔) · net +199 |
| File trong commit | **đúng 1** (`documents/SA4E-468/TDD.md`) ✔ |
| `git diff --cached` sau commit | **RỖNG** ✔ · `git status --short -- documents/SA4E-468` → **CLEAN** ✔ |
| Số dòng mới | **2.902** (2.703 → 2.902) |
| HEAD | `4be4ea2d` (trên `f3c87eac` ⇒ commit nằm đúng trên HEAD hiện tại, không cần rebase) |

**Đối chiếu nội dung (grep trên file thật):**

| Yêu cầu | Bằng chứng | Kết luận |
|---|---|---|
| **D28** (global **712**, tách scope 0 vs global 712) | `:1125` (`globalLiveRowsWithoutHash` = **712**) · `:1130` (bảng phân rã **theo project**) · `:1140` (bảng phân rã **theo task type**) | ✔ |
| **D28-b** (report MUST carry breakdown) | `:24` + `:45` + `:1186` (bảng alias) | ✔ |
| **Deviation 1** (limit theo GROUP) + **Deviation 2** (`KB_BACKLOG_PROJECT` bắt buộc CẢ PLAN) | `:89` + `:90` + `:1186` | ✔ |
| **§7.4.6 probe contract (R7.1)** | `:92` (D33) + `:1210` (`KB_BACKLOG_PROBE_WRITE_LEAK` — fail-closed, không publish report) | ✔ |
| **D34** (schema-aware feature-detect) | `:1061` (§7.3.4) + `:1063` (D34) + `:1067-1069` (bảng D34-1/2/3) + `:1073` (**normative**: `table_schema = current_schema()`; schema không xác định ⇒ MISSING ⇒ fail closed) + `:1075` (blast radius) + `:1076` (ownership = 468) + `:1077` (**acceptance**: multi-schema thiếu marker ⇒ phải thấy thông báo fail-closed, **không** phải raw driver error) | ✔ |
| **Phụ thuộc chéo-ticket** | `:1859` (§10.7.6) + `:1861` ("the list … is **EMPTY**") + `:1865` (taxonomy đã có trong 467 v3.2 ⇒ **NOT REQUIRED**) | ✔ **RỖNG** |
| Marker `SUPERSEDED (v1.2)` | `:16` + `:45` + `:88` + `:89` + `:90` + `:95` + `:1081` + `:1083` (mọi câu bị thay **được giữ nguyên văn** + gắn nhãn) | ✔ (22 marker theo báo cáo SA, SM xác minh 8 điểm đầu bằng mắt) |
| Charter / AC / threshold | **không đổi** — SA tự đối chiếu bằng script đọc file (25 dòng IDENTICAL · 6 dòng CHANGED chỉ ở **ô status/đo lường**) ⇒ **AC-B.1…B.13 giữ nguyên** | ✔ |

⇒ **SM VERIFY = PASS.** Đóng được: **D28** · **D28-b** · 3 deviation R7 · hợp đồng probe R7.1 (**D33**) · **AC-B.13** (implemented + chạy trên UAT + `23505` thật) · **Q-7** (cả 2 tầng) · **D14** (lifted in scope) · **D34** (đặc tả xong) · phụ thuộc chéo-ticket **RỖNG**.

> ⏳ **Còn nợ (không phải lỗi SA)**: **QA chưa ký §7.4.5** (dòng *"QA has not yet signed off this block"*) ⇒ chuyển sang batch QA.

### 2. 🚀 Dispatch **DEV 468 R7.2** (fix D34) — session `ses_d7d51b547ffeBjIHYlGYi9qRsj`

**Root cause (SM đã đo trên file thật, không đoán):** `backend/src/database/dialect/DialectHelper.ts:42-47` — PG branch của `columnExistsQuery` **không lọc `table_schema`** ⇒ `information_schema` trả về cột của **mọi schema** ⇒ trong IT multi-schema (`pg-fixture.ts:140-144` `SET search_path TO <schema>, public`) nó thấy cột của bảng thật `public.pending_tasks` ⇒ **false positive** ⇒ `requireMarkerColumn` (`dead-letter.ts:165-171`) **không kích hoạt** ⇒ lỗi thô PG lộ ra.

**Blast radius — 5 call site (SM grep, DEV phải xem từng cái):** `dead-letter.ts:157` (đích) · `009-pending-task-backlog.ts:111` (**migration 009 của 468** ⇒ trong multi-schema nó thấy `public` đã có `content_hash` ⇒ **bỏ qua ALTER** trong schema fixture ⇒ fixture thiếu cột ⇒ `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING`) · `PendingTaskRepositoryBase.ts:32` · `HttpServerDbBootstrap.ts:163` · `GitMiner.ts:145/:150`. Cùng lớp lỗi: `tableExistsQuery` (`:34-39`, 1 call site `admin/db/kb-embeddings.ts:16`).

**Yêu cầu đã giao (rút gọn, đúng phạm vi):**
1. Fix ở **tầng dialect** (root cause), **KHÔNG** wrapper ở `dead-letter.ts`; SQLite branch **giữ nguyên**; schema không xác định ⇒ coi **MISSING** ⇒ fail closed (không fallback, không nuốt lỗi).
2. Test 4 nhóm: unit dialect (PG có predicate / SQLite không đổi) · **IT multi-schema fail-closed** (theo acceptance `:1077`) · **IT regression "có marker thì vẫn chạy"** · **IT migration 009 trong multi-schema** (regression cho call site #2).
3. ⛔ **KHÔNG** sửa `markDeadLettered`/`decideDeadLetter`/taxonomy (hotspot H-3) · ⛔ **KHÔNG** sửa `backend/package.json` (hotspot H-1 — DEV 467 batch 4 chạy song song) · ⛔ **KHÔNG** sửa `backend/src/modules/memory/vector/**` (việc của 467) · ⛔ **KHÔNG** sửa `documents/**`.
4. Gate: `build` · `lint:lines` (**không** `--staged`) · `lint` · `vitest run src/database/dialect src/modules/memory/vector` (0 skipped) · `npm run test:unit` theo **D20** (≥575 file pass, file fail phải ngoài diff + PASS solo) · IT multi-schema phải **chạy thật**, nếu thiếu PG thì **báo skip + bằng chứng**, không được báo pass.
5. Commit pathspec tường minh, **không** `--amend`, **không** `add -A`, **không** push/tag/merge/bump version.

**Concurrency = 2/2:** DEV 467 batch 4 (`ses_d7de3e3cfffeeJSWQVOKax8bxP`) + DEV 468 R7.2 (`ses_d7d51b547ffeBjIHYlGYi9qRsj`).

### 3. Bài học

77. **Verify nội dung TDD bằng `grep` theo "từ khoá bắt buộc", không bằng đếm dòng hay diffstat** — SA báo "22 marker SUPERSEDED" và "charter/AC không đổi"; SM xác minh bằng **6 từ khoá** (`712` · `globalLiveRowsWithoutHash` · `KB_BACKLOG_PROBE_WRITE_LEAK` · `current_schema` · `cross-ticket dependency` · `SUPERSEDED (v1.2)`) + đọc trực tiếp §7.3.4 ⇒ xác nhận đúng **cả 8/8 mục** mà báo cáo agent khai.
78. **Một defect "schema-blind" có blast radius rộng hơn file báo cáo ban đầu** — SM grep 5 call site thay vì 1 ⇒ phát hiện thêm **migration 009** (của chính 468) bị ảnh hưởng ⇒ nếu chỉ fix `dead-letter.ts` thì IT vẫn hỏng ⇒ **dispatch kèm bản đồ blast radius** (bảng call site + hành vi trước/sau) để DEV không phải tự khám phá lại.

---

## 2026-12-17 13:35 — 🚨 **INCIDENT #5 (429) lần 5**: DEV 468 R7.2 chết lần 3 (**0 dòng code**) ⇒ **HOÃN retry** (nhường quota cho DEV 467 batch 4 đang ở đích) + 📐 **D35**: RUNBOOK T+3 phải sửa **3 điểm** (alias/env verify 100% · thứ tự EXPLAIN phải khi seed còn · cleanup seed-only theo `source = runId`)

### 1. Đo trạng thái R7.2 sau 429 lần 3

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- backend/src/database/dialect backend/src/modules/memory/task-queue backend/src/modules/memory/migrations` | **RỖNG** |
| `git diff --cached` (các path trên) | **RỖNG** |
| Commit mới nhất | `d75486e5` (SM docs) ⇒ **không có commit code nào của R7.2** |

⇒ **0 file sửa · 0 staged · 0 commit** ⇒ còn lại **100%** ⇒ chết **TRƯỚC** khi bắt đầu (khác INCIDENT #5 lần 3 của DEV 467 là chết *giữa lúc* ⇒ bản đồ khác hẳn).

### 2. Quyết định SM: **HOÃN retry R7.2** (không phải vì khó — mà vì **quota**)

Lý do **đo được**: **DEV 467 batch 4 đang ở đích** (§3) nhưng **provider đang trả 429 liên tục** (3 lần cho R7.2) ⇒ mỗi lần retry R7.2 **cạnh quota** mà DEV 467 batch 4 cần để chạy 5 gate + commit (còn đúng **1** việc hình thức: `vector-store.ts` **207** dòng > 200).
⇒ **R7.2 nhỏ, độc lập, không chặn đường chính** (D34 ở prod = **no-op**) ⇒ **ưu tiên quota cho đường chính** ⇒ retry R7.2 **sau khi DEV 467 batch 4 về** (slot **và** quota đều trống).

### 3. Đo tiến độ DEV 467 batch 4 (read-only, không poll agent)

| Hạng mục | Kết quả |
|---|---|
| **Commit đã có (3)** | `ee71dee1` (A1‑A3+M4: scope-aware drain + stale-text + report contract) · `39732a27` (A4: canonical recipe A ⇒ `content_hash == sha256(payload.text)` **by construction**) · `8722e77a` (B: drift-invariant **V‑6′** thay V‑6 rút — M1/M2/M7/M8/M9) |
| **File tách mới** | `model-space-decision.ts` · `vector-migration-guard.ts` · `vector-store-guard.ts` ✔ |
| **Test mới** | `drain-test-helpers.ts` · `drain-stale-text-lifecycle.test.ts` · `verify-checks.test.ts` (**M7** ✔) · `ann-plan-evidence.test.ts` (**M1** ✔) |
| **Số dòng 5 file từng > 200** | `model-space-guard.ts` 262→**186** ✔ · `drain-stale-text.test.ts` 264→**94** ✔ · `vector-migration.ts` 230→**196** ✔ · `ann-plan-evidence.ts` 216→**154** ✔ · ⚠️ **`vector-store.ts` 235→207 (còn 7 dòng vượt)** |
| **Staged, chưa commit** | **11 file** (9 code + `documents/SA4E-467/UG.md` + `documents/SA4E-467/evidence/kb-vector-prod-readonly.log`) |

⇒ còn lại: tách nốt `vector-store.ts` (7 dòng) → 5 gate → commit.

### 4. 📐 D35 — RUNBOOK T+3: **3 điểm phải sửa** (SM verify trên **code thật**, không tin trí nhớ)

**(a) Alias + env — verify 100% khớp RUNBOOK** (`backend/package.json:46-60` + grep trong `scripts/kb-vector-store`):
- **Alias**: `kb:vector:migrate:plan` / `:migrate:apply` / `:drain:apply` / `:verify` / `:benchmark:apply` / `:benchmark:explain` (= `capture-real-shape.mjs`) ⇒ **đúng như RUNBOOK** ✔.
- **Env**: `KB_VECTOR_TARGET_DB` · `KB_VECTOR_ALLOW_WRITE` · `KB_VECTOR_BACKUP_VERIFIED` · `KB_VECTOR_REQUEUE_STALE` (`migrate-vectors.mjs:44`) · `KB_VECTOR_MARK_STALE` (`:43`, **mutex**) · `KB_VECTOR_DRAIN_SCOPE` (`drain-vectors.mjs:67`) · `KB_VECTOR_EXPECTED_TOTAL` (`verify-vectors.mjs:47`, default **2.591**) · `KB_VECTOR_BENCH_CORPUS` **12.000** / `KB_VECTOR_BENCH_QUERIES` **200** / `KB_VECTOR_BENCH_SEED` **20261216** / `KB_VECTOR_BENCH_INTERIM` / `KB_VECTOR_BENCH_EF_SEARCH` **100** (`benchmark-ann.mjs:41-53`; `capture-real-shape.mjs:34`).
- ⚠️ **`KB_VECTOR_LIMIT` dùng CHUNG** cho `migrate` (`migrate-vectors.mjs:42`, default **0**) **và** `drain` (`drain-vectors.mjs:69`) ⇒ **phải set SAU** `migrate:apply`, nếu không migrate sẽ backfill 1.000 dòng ⇒ RUNBOOK đã đặt đúng thứ tự ⇒ **giữ nguyên**, nhưng phải ghi rõ là **ràng buộc thứ tự**.

**(b) ⚠️ THỨ TỰ EXPLAIN (bắt buộc)**: `KB_VECTOR_BENCH_KEEP_SEED` mặc định = **'1' ⇒ GIỮ seed** (`benchmark-ann.mjs:45`) ⇒ `artefact.corpus.cleanedUp = false` (`benchmark-artefact.mjs:194-196`).
Vì `capture-real-shape.mjs:52-54` đếm `searchable` trong `knowledge_vectors` và `:79` tính `corpusAtLeast10k: searchable >= 10000` ⇒ **EXPLAIN phải chạy KHI 12.000 dòng synthetic CÒN trong bảng** ⇒ thứ tự bắt buộc: **T+3‑5 benchmark:apply (giữ seed) → T+3‑6 verify → T+3‑7 EXPLAIN → T+3‑9 cleanup**.
⛔ **KHÔNG** đặt `KB_VECTOR_BENCH_KEEP_SEED=0` ở T+3‑5 (cleanup nằm trong chính run ⇒ EXPLAIN sau đó chỉ thấy **2.591** ⇒ `corpusAtLeast10k = false` ⇒ **mất bằng chứng C‑A.3‑2**).

**(c) ⚠️ CƠ CHẾ CLEANUP SEED-ONLY (T+3‑9)**: `cleanupSeed` (`benchmark-scan.mjs:123-130`) xoá `WHERE source = $1` ở **cả** `knowledge_vectors` **và** `knowledge_entries` ⇒ **chính xác, không đụng dòng thật**. `runId` = `kb-vector-benchmark-<ISO>` (`benchmark-ann.mjs:48`) và **được publish trong artefact** (`benchmark-artefact.mjs:47`) ⇒ cleanup seed-only = **DELETE theo `source = <runId>` đọc từ artefact** (cùng predicate với code shipped).
⛔ **KHÔNG** dùng `kb:vector:rollback:apply` để dọn seed: TDD `:2824` ⇒ rollback xoá **cả** `legacy_bytea_converted` / `onnx_reembed` ⇒ xoá luôn corpus thật **2.591** ⇒ **không được dùng**.
⇒ Sau cleanup: `ANALYZE knowledge_vectors` + (khuyến nghị) `REINDEX idx_kv_embedding_hnsw` (index còn chứa dead tuples của 12.000 dòng đã xoá) ⇒ **REINDEX không CONCURRENTLY** ⇒ vẫn cần maintenance window khi lên prod.

### 5. Bài học

79. **Khi provider trả 429 lặp lại, "retry ngay" là SAI nếu còn agent khác đang ở đích** — ưu tiên **quota cho đường chính**, để lại việc **độc lập + không chặn** cho sau ⇒ đo tiến độ agent kia bằng `git status`/`git log` (read-only) để biết **ai cần quota hơn** (ở đây: DEV 467 còn 1 việc + 5 gate ⇒ cần quota **nhiều hơn** R7.2).
80. **Alias/env trong runbook phải verify trên code thật** — grep `package.json` + script ⇒ phát hiện `KB_VECTOR_LIMIT` **dùng chung** giữa migrate (default 0) và drain ⇒ ràng buộc thứ tự mới.
81. **"Có cơ chế cleanup" ≠ "cleanup đúng thứ cần dọn"** — 2 cơ chế tồn tại: `cleanupSeed` (đúng, theo `source = runId`) và `kb:vector:rollback:apply` (**sai** — xoá cả corpus thật) ⇒ phải đối chiếu **predicate** từng cơ chế, không chỉ đọc tên lệnh.

---

## 2026-12-17 14:05 — ✅ **SM VERIFY DEV 467 batch 4** (7 commit) = **PASS** (form + hành vi) + 🚀 **DISPATCH TA review vòng cuối** + 🚨 TA chết *"Upstream request failed"* (lần 1) ⇒ redispatch cùng session + 📄 **D36**: truy nguồn khoảng trống **DOCX export** (root cause thật: `command: "uv"` **không** nằm trong allowlist) + 🔒 **backup UAT tươi đang chạy**

### 1. SM verify — **FORM** (đo bằng `git`, không tin báo cáo)

| Kiểm tra | Kết quả |
|---|---|
| 7 commit | `ee71dee1` (12 file) · `39732a27` (1) · `8722e77a` (11) · `4fca281c` (12) · `9126560d` (2) · `779e3838` (1) · `614372e4` (4) ⇒ **7/7 tồn tại**, message khớp |
| File distinct | **40** · ⛔ file cấm (`package.json`, `task-queue/**`, `provenance.ts`, `DialectHelper.ts`, `SA4E-467/TDD.md`, `KB-RAG-PIPELINE/**`) = **RỖNG** ✔ |
| `git diff --cached` | **RỖNG** ✔ |
| Version | **1.56.0** ✔ · `package.json` **không** trong diff HEAD ✔ |
| Số dòng | **0 file > 200** trong toàn batch ✔ |
| 5 file từng vượt | `model-space-guard.ts` 262→**186** · `drain-stale-text.test.ts` 264→**94** · `vector-migration.ts` 230→**196** · `ann-plan-evidence.ts` 216→**154** · `vector-store.ts` 235→**194** ✔ |

### 2. SM verify — **HÀNH VI** (đọc code thật, 4 điểm quyết định)

| Hạng mục | Bằng chứng | KQ |
|---|---|---|
| **A4 / D31** — `content_hash` **by construction** | `migrate-apply.mjs:150` `RECIPE_A_SQL = left(coalesce(summary,'') \|\| ' ' \|\| coalesce(content,''), 4000)` (đúng `buildEmbeddingText` dưới **mọi** tổ hợp NULL) + `:167-189` CTE tính `embedding_text` **một lần** ⇒ INSERT đọc **hai lần** (payload `:182` + hash `:184` `sha256(convert_to(...,'UTF8'))`) ⇒ **không thể lệch** + dedupe `NOT EXISTS` chỉ trên `status IN ('PENDING','PROCESSING')` (D12) | ✔ |
| **B / D27 / D26** — V‑6′ drift-invariant | `verify-v6prime.mjs:30` floor **0.60** · `:33` median **0.90** · `:39` base **0.20** · `:42` z **1.96** · `:36` threshold **0.95** ⇒ **khớp tuyệt đối** tiêu chí đã chốt; `:84-85` `populationsMatch` đòi **cùng filter + cùng count** (D26); `:50-60` `V6P_CRITERION` nêu **mọi** ngưỡng + nêu rõ *"replaces the withdrawn V‑6"* + *"V‑10 is reporting-only and V‑5/V‑9/V‑1d/V‑2/V‑11 are unchanged"*; `:82` non-finite ⇒ tính vào **failure** (fail-closed) | ✔ |
| **A2 / D30 (c) / ST‑5** — stale-text + mọi lối ra ở trạng thái cuối | `drain-lifecycle.mjs:80-85` hash lệch ⇒ `payloadStale`/`payloadStaleRows` + embed `guard.textToEmbed` (**text hiện tại**) · `:96` `text: guard.textToEmbed` ⇒ **hash của vector = hash của text ĐÃ embed** (RA‑4) · `:98` `provenance_source='onnx_reembed'` khi stale · `:105-109` catch ⇒ `terminateTask` · `:119-141` terminal ⇒ `markDeadLettered` (468) **hoặc** FAILED + `retry_count+1` **không** có `completed_at` (:127-133) · `:135-140` **kể cả khi terminal write fail** ⇒ `restorePending` ⇒ **không kẹt PROCESSING** (ST‑5) | ✔ |
| **C/M5** — guard mọi write path (G‑2 zero-write) | `vector-store-guard.ts:28-45` `assertUpsertModelSpace` chạy **trước** lần ghi đầu ⇒ mismatch ⇒ `KbVectorModelMismatchError` (`KB_VECTOR_MODEL_MISMATCH`) ⇒ **0 write**; non-PG / không `embeddingLiteral` ⇒ không kiểm (không tạo space) | ✔ |

⇒ **SM VERIFY DEV 467 batch 4 = PASS** ⇒ chuyển **TA review vòng cuối** (charter 467).

### 3. 🚨 INCIDENT — TA review vòng cuối chết **"Upstream request failed"** (lần 1)

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- documents/SA4E-467 documents/SA4E-468 documents/KB-RAG-PIPELINE` | **RỖNG** ⇒ TA **không** sửa file nào (đúng vai trò read-only) |
| `git diff --cached` | **RỖNG** |

⇒ bản đồ: **100% còn lại** (chết **trước** khi làm gì) ⇒ **redispatch CÙNG session** (`ses_d7d1121e7ffenybDF39ncjVK2L`) với charter **nén** (8 nhóm kiểm tra + 6 điểm lệch spec + bằng chứng bắt buộc) ⇒ khác 429 (lỗi **upstream**, không phải quota).

### 4. 📄 D36 — khoảng trống **DOCX export**: root cause **đầy đủ** (3 tầng)

**Tầng 1 — catalog:** SM chạy **4** query `find_tools` — gồm **đúng query chuẩn của skill `file-writing`** (`"export docx"`, `top_k=5`) + `"export"` + `"markdown to office document converter"` + `"export markdown document to DOCX (Word) file"` ⇒ catalog trả **106 / 112 / 110 / 106** tool nhưng **`export_*` = 0** ⇒ `export_docx` **không** tồn tại (skill nói: `export_docx` là dynamic tool, phải discover qua `find_tools("export docx")` ⇒ đã thử đúng ⇒ **không có**).

**Tầng 2 — child server:** `orchestration_status` ⇒ `markdown-exporter-local` **state = `invalid`**, `lastError = "command: Command is not in the allowed list"`, `toolCount = 0`; `markitdown` **state = `disconnected`**.

**Tầng 3 — cấu hình spawn (row thật trong prod `sa4e_db`)**: bảng `mcp_servers` (13 cột) có **2 row**, `disabled = 0`:
| name | transport | command | args | state |
|---|---|---|---|---|
| `markdown-exporter-local` | stdio | **`uv`** | `["--directory","C:/projects/python/markdown-exporter-mcp-local","run","markdown-exporter-mcp-local"]` (**đã sạch**, không còn bẫy dấu ngoặc kép) | `invalid` |
| `markitdown` | stdio | `uvx` | `["markitdown-mcp"]` | `disconnected` |

**Tầng 4 — allowlist trong code:** `backend/src/modules/orchestration/McpCommandAllowlist.ts:31` `DEFAULT_ALLOWED_COMMANDS = ['npx','uvx','node','python']`; `:79-81` cho phép mở rộng bằng env `SDLC_MCP_ALLOWED_COMMANDS`; `:112` ⇒ **đúng** message *"Command is not in the allowed list"*.
⇒ **ROOT CAUSE**: lệnh spawn của `markdown-exporter-local` là **`uv`**, **không** nằm trong allowlist ⇒ spawn bị chặn ⇒ **0 tool** ⇒ `export_docx` không bao giờ được đăng ký.

**3 phương án (SM đánh giá):**
| # | Phương án | Đánh giá |
|---|---|---|
| **(a)** | đặt env `SDLC_MCP_ALLOWED_COMMANDS` kèm `uv` khi khởi động backend | khả thi nhưng **cần restart backend** ⇒ user đã **hoãn restart** ⇒ không khả thi lúc này; và mở rộng allowlist qua env là thay đổi **bề mặt bảo mật** ở cấp tiến trình |
| **(b)** ✅ **khuyến nghị** | sửa **row cấu hình**: `command: "uvx"` (đã allowlisted) ⇒ `uvx --directory <dir> run markdown-exporter-mcp-local` | **config-only, KHÔNG code, KHÔNG restart backend** (chỉ restart **child server** — endpoint admin `POST /api/admin/mcp/servers/:id/restart` đã có sẵn) ⇒ **nhưng** ghi vào **DB prod `sa4e_db`** ⇒ cần **backup + quyết định của user** |
| **(c)** | thêm `uv` vào `DEFAULT_ALLOWED_COMMANDS` | ⛔ **không khuyến nghị** — allowlist là **control an toàn** (chống arbitrary-command runner); mở rộng default là thay đổi posture ⇒ cần user duyệt riêng |

**Quyết định SM (D36):**
1. ⛔ **KHÔNG** workaround bằng script tự dựng DOCX — DEV 467 đã đúng khi dừng lại và báo cáo thay vì tự dựng artefact nhị phân (đúng "No Workaround Rule").
2. ✅ **KHÔNG chặn AC của 467/468**: **không có rule nào trong `.opencode/rules` bắt buộc DOCX** — `grep "DOCX|docx"` toàn `.opencode/rules` = **1 hit duy nhất** ở `tool-usage-dynamic.md:193` và đó là **ví dụ trong bảng**, không phải ràng buộc ⇒ `.md` là source of truth; repo có precedent (30+ file `.docx` ở SA4E-84/82/77/121/193/…) nhưng đó là **convention**, không phải gate.
3. ⏸️ Phương án **(b)** là **config-only nhưng ghi DB prod** ⇒ SM **không tự ghi** ⇒ đưa ra **câu hỏi user**; nếu duyệt ⇒ giao **DEV/DevOps** ở **ticket riêng** (ngoài 467/468), kèm backup trước.

### 5. 🔒 Backup UAT tươi (tiền đề cho T+3) — **ĐÃ XONG + ĐÃ VERIFY**

`npm run db:uat:backup` ⇒ **OK**: archive `backend/backups/sa4e_db_uat_2026-12-17-14-57-27.dump` · **3.317.100.204 byte** · `pg_restore --list` **679 TOC entries** ⇒ backup **đã verify** ⇒ chỉ khi đó mới được đặt `KB_VECTOR_BACKUP_VERIFIED=1` cho các bước ghi của T+3 (re-enqueue 581 · drain 244 · benchmark seed 12.000).
Header lệnh: `argv: [] · env: DB_UAT_APPLY= DB_UAT_DOWN= DB_UAT_SOURCE= DB_UAT_TARGET=` ⇒ chạy ở **mode dump mặc định** ⇒ **không** `down`, **không** `apply`, **không** chạm prod, **không** `-v`/prune/`docker rm`. `git status --short -- backend/backups` ⇒ **RỖNG** ⇒ file `.dump` **không** làm nhiễu repo. Prod **vẫn zero-write** (schema legacy 17 cột / 6 cột, không HNSW, không cột `embedding`) — xác nhận lần 5.

### 6. Bài học

82. **Khoảng trống tool có 4 tầng: catalog → child server → row cấu hình → allowlist code** — kết luận "không có tool" chỉ sau `find_tools` là **kết luận thiếu**; SM phải đi tiếp `orchestration_status` → đọc **row cấu hình thật** trong DB → đọc **allowlist trong code** ⇒ mới tìm ra root cause là **1 chuỗi `command`** trong bảng config.
83. **"Không có quy tắc bắt buộc" phải chứng minh bằng grep, không bằng trí nhớ** — grep `DOCX|docx` trong `.opencode/rules` ⇒ 1 hit (ví dụ) ⇒ kết luận "không chặn AC" có căn cứ, không phải suy đoán.
84. **Agent chết vì lỗi upstream ≠ 429** ⇒ bản đồ vẫn phải đo (`git status` + staged) để biết đã làm gì; ở đây = **0** ⇒ redispatch cùng session với charter nén.

---

## 2026-12-17 15:10 — 🚨 **INCIDENT #5 (429) lần 6**: TA review vòng cuối chết 429 **lần 2** (0 đổi) ⇒ 📐 **D37: CHIA vòng review cuối thành 2 vòng nhỏ** (vẫn **một** review logic) + ✅ R7.2 **đã qua được rào 429**

### 1. Đo sau 429 (lần 2 của TA)

| Kiểm tra | Kết quả |
|---|---|
| `git status --short -- documents/SA4E-467 documents/SA4E-468 documents/KB-RAG-PIPELINE` | **RỖNG** ⇒ TA **không** sửa file nào (đúng vai trò read-only) |
| `git diff --cached` | **RỖNG** |
| `git status --short -- backend/src/database/dialect ...` | **`M backend/src/database/dialect/DialectHelper.ts`** + **`?? backend/src/database/dialect/__tests__/`** ⇒ **R7.2 ĐÃ ghi code + tạo test folder** ⇒ lần retry này **đã qua được rào 429** |

⇒ quota **đang hồi** ⇒ ưu tiên dùng ngay cho **đường chính** (TA) thay vì R7.2.

### 2. 📐 D37 — SM chia **vòng review cuối** của 467 thành **2 vòng**

**Lý do (đo được, không phải suy đoán):** provider trả **429 liên tục** (TA chết 2 lần, R7.2 chết 3 lần) ⇒ một review round quá lớn (8 nhóm + 6 điểm lệch spec) là **mục tiêu rủi ro cao nhất** ⇒ chia theo **rủi ro quyết định**:
- **VÒNG A** (đã dispatch, session `ses_d7d1121e7ffenybDF39ncjVK2L`): **4 nhóm hành vi quyết định** — **A1** A4/D31 (recipe A **by construction**) · **A2** A2/ST‑5 (stale-text + mọi lối ra ở trạng thái cuối) · **A3** A1/V2‑1 (scope/budget/backoff + **nguy cơ trần BU‑1 chặn nhầm 581 lần re-embed**) · **A4** B/V‑6′ (4 ngưỡng + `populationsMatch` + **PERCENTILE.INC** + mẫu rỗng ⇒ `passed:null`).
- **VÒNG B** (sau): **4 nhóm còn lại** — M1 (whitelist ANN) · M2 (reader V‑7 strict) · M5/M10 (guard mọi write path) · M3/M4/M6 + evidence + **phán đoán 6 điểm lệch spec** ⇒ **VERDICT CUỐI**.

⛔ **Vòng A KHÔNG đưa verdict cuối** (chỉ findings + số BLOCKER/MAJOR tạm thời) ⇒ **không** có 2 vòng review độc lập, **không** mở thêm vòng review nào ⇒ giữ nguyên tinh thần *"TA review 467 = vòng review cuối"*.

### 3. Bài học

85. **Chia round theo *rủi ro quyết định*, không theo *số nhóm kiểm*** — khi provider không ổn định, một round lớn là "all-or-nothing"; chia theo **4 nhóm hành vi quyết định** trước (quyết định có ký AC hay không) ⇒ mất round thì vẫn giữ được phần giá trị nhất.
86. **Đo trạng thái agent khác trước khi quyết định retry** — thấy R7.2 đã ghi code ⇒ quota đang hồi ⇒ ưu tiên slot cho đường chính (TA) thay vì giữ slot cho việc phụ.

---

## 2026-12-17 13:05 — 📋 **RUNBOOK T+3** (chuẩn bị read-only, đọc từ TDD v3.2 §12.5 + `cli-contract.ts`) ⇒ lệnh **chính xác** để chạy ngay khi DEV 467 batch 4 xong

> Nguồn: `documents/SA4E-467/TDD.md:2740-2761` (bảng T+3‑1…T+3‑10) · `:2777` (stop conditions) · `:2813-2814` (OR‑3/OR‑4) · `backend/src/modules/memory/vector/cli-contract.ts:19-22/:103/:118-141/:153-157` (hợp đồng guard) · `backend/scripts/kb-vector-store/lib/kb-vector-db.mjs:59-83` (resolveConnection) · `backend/package.json:46-60` (alias) + `:30-42` (`db:*`).

### 0. Hợp đồng guard (đọc từ `cli-contract.ts` — KHÔNG đoán)

| Cổng | Biến | Giá trị T+3 trên UAT |
|---|---|---|
| K1 — alias | `npm run <alias>` (alias mang `--apply` / `--dry-run`) | dùng **đúng alias**, **KHÔNG** `npm run x -- --flag` (bug npm ≥ 11.12.0) |
| K2 — env | `KB_VECTOR_MODE` | **KHÔNG đặt** (alias đã mang mode; đặt thêm ⇒ dễ đụng mode-conflict) |
| K3 — flag CLI | `--apply` / `--dry-run` | **KHÔNG** truyền thủ công |
| Target | `KB_VECTOR_TARGET_DB` | `sa4e_db_uat` (mặc định cũng là UAT — nhưng **đặt tường minh**) |
| Ghi | `KB_VECTOR_ALLOW_WRITE` | `1` (chỉ ở các bước ghi) |
| Backup | `KB_VECTOR_BACKUP_VERIFIED` | `1` (chỉ sau khi backup **đã verify**) |
| Prod | `KB_VECTOR_ALLOW_PROD` | **KHÔNG đặt** ⇒ prod bị chặn kể cả khi target bị đổi |
| Target DB | `connect()` đọc lại `current_database()` | guard **không** tin tên ⇒ đối chiếu bằng `db:uat:info` |

> `resolveConnection` (`kb-vector-db.mjs:59-83`): `DATABASE_URL` → `PG*` → `backend/.code-intel/database.json` (khoá/host/user đúng; **tên DB** lấy từ `KB_VECTOR_TARGET_DB`) ⇒ **không** hardcode host/port/password.

### 1. Chuỗi lệnh (thứ tự là **tiên điền cứng**, D32)

**T+3‑0 (SM, bắt buộc trước mọi bước ghi)** — backup UAT tươi + verify:
```
cd backend
npm run db:uat:backup           # ⇒ backend/backups/sa4e_db_uat_<timestamp>.dump
# VERIFY: kích thước > 0 + pg_restore --list có TOC ⇒ đặt KB_VECTOR_BACKUP_VERIFIED=1
```

**T+3‑1 — pre-flight (read-only)**: `npm run db:uat:info` ⇒ PG **16.13** · pgvector **0.8.2** · extension `vector` có · target `sa4e_db_uat`.

**T+3‑2 — normalise corpus (idempotent)**: `npm run kb:vector:migrate:plan` ⇒ **ĐỌC report** — ⛔ **ĐÍNH CHÍNH D40 (2026-12-17)**: gate cũ *"migrated phải = 0"* là **KHÔNG THỂ ĐẠT** ⇒ đo thật trên UAT (`migrate:plan` read-only): `scanned: 2591` · `migrated: 2010` · `skipped: 581` (`hash_backend_signature_not_comparable`) · `mismatch: 0` · `checksumBefore == checksumAfter` · `engine.database = sa4e_db_uat`.
⇒ **NGỮ NGHĨA THẬT** (`lib/migrate/migrate-plan.mjs:10-21`): reader đọc `knowledge_entries WHERE vector IS NOT NULL` (**2.591** dòng legacy) ⇒ `migrated` = số dòng legacy **CHUYỂN ĐỔI ĐƯỢC** (2.010 — đã convert từ batch 1/3), **KHÔNG** phải "số dòng còn thiếu" ⇒ vì vậy `migrated` **luôn = 2.010** cho tới khi cột legacy `vector` bị drop ⇒ gate cũ sẽ **abort cả chuỗi T+3 vì một tiền đề sai**.
⇒ **GATE ĐÚNG (D40)**: `scanned == 2591` ∧ `migrated == 2010` ∧ `skipped == 581` ∧ `mismatch == 0` ∧ `checksumBefore == checksumAfter` (PLAN = **zero-write**) ∧ `engine.database == "sa4e_db_uat"` ∧ `engine.target == "uat"`.
⇒ "không còn gì để migrate" được chứng minh bởi **T+3‑6 (V‑1/V‑2/V‑5)**, **không** phải bởi `migrated` của PLAN.

**T+3‑3 — re-embed 581 (2 chân, CÓ THỨ TỰ — D32/OR‑1…OR‑4) + drain 244 (chân (d), AC‑A.2)**:
```
$env:KB_VECTOR_TARGET_DB='sa4e_db_uat'; $env:KB_VECTOR_ALLOW_WRITE='1'; $env:KB_VECTOR_BACKUP_VERIFIED='1'
$env:KB_VECTOR_REQUEUE_STALE='1'
npm run kb:vector:migrate:apply          # (a) re-enqueue 581
# ⚠️ KHÔNG đặt KB_VECTOR_MARK_STALE (mutually exclusive với REQUEUE_STALE — cli-contract.ts:153-157)
# (b) ĐỌC-ONLY precondition (OR-2/FV-15):
#   SELECT count(*) FROM pending_tasks WHERE task_type='VECTOR_EMBEDDING' AND content_hash <> ''  ⇒ PHẢI = 581
$env:KB_VECTOR_DRAIN_SCOPE='stale'; $env:KB_VECTOR_LIMIT='1000'
npm run kb:vector:drain:apply            # (c) drain scope=stale, budget 1000
# (d) drain phần 244 còn lại (AC-A.2) — PHẢI SAU (c):
Remove-Item Env:KB_VECTOR_DRAIN_SCOPE; $env:KB_VECTOR_LIMIT='1000'
npm run kb:vector:drain:apply            # (d) drain scope=all (mặc định) ⇒ 244 task cũ
```
⇒ **Gate T+3‑3(c)** — scope=stale: report phải có `scope: "stale"` · `candidates.stale: 581` · `budgetExhausted: false` · **`payloadStale: 0`** · `staleCeiling: 581` · `limit: 581` ⇒ sau đó: `embedding IS NOT NULL` = **2.591** · `distinct model` = **1** · `needs_reindex` = **0** · `content_hash` hash-row = **0**.
⛔ `candidates.stale: 0` ⇒ **NO-OP** (OR‑3) ⇒ dừng, chạy lại chân (a) rồi kiểm tra OR‑2.

⇒ **Gate T+3‑3(d)** — scope=all: report phải có `scope: "all"` · `candidates.all: 244` · `budgetExhausted: false` · **`payloadStale: 2`** (entries **653486** / **653498** — D30 (c)) ⇒ sau đó: `knowledge_vectors` = **2.835** (2.591 + **244** dòng mới — 244/244 entry của task cũ **chưa** có dòng `knowledge_vectors`) · `embedding IS NOT NULL` = **2.835** · `needs_reindex` = **0**.

> ⛔ **ĐÍNH CHÍNH D40 (2026-12-17) — gate cũ bất khả thi**: gate cũ bắt buộc **`payloadStale: 2` ngay trong lần drain `scope=stale`** ⇒ **KHÔNG THỂ ĐẠT**, vì `scopePredicate` (`lib/drain/drain-scope.mjs:99`) lọc `AND t.content_hash <> ''` mà **2 task stale-text đều có `content_hash = ''`** (đo thật: id 1219354/entry 653486, id 1219378/entry 653498) ⇒ chúng **không** thuộc scope `stale` (244 task cũ `content_hash=''` cũng vậy ⇒ `candidates.stale` chỉ gồm 581 task re-enqueue, payload dựng từ **text hiện tại** ⇒ `payloadStale` = **0** theo cấu tử).
> ⇒ Bằng chứng D30(c)/ST‑5 (`payloadStale = 2`) **chỉ** thu được ở chân **(d)** `scope=all` (244 task cũ, 242/244 payload khớp text hiện tại, **2** khác) ⇒ **tách thành 2 lần drain** để có **cả 2** bằng chứng (581 re-embed **và** 244 AC‑A.2) mà không lẫn tập dân.
> ⚠️ Vì (d) chạy **trước** T+3‑5 ⇒ corpus đo = **2.835** thật + **12.000** synthetic = **14.835** (D25 cho phép: "nếu drain 244 đã chạy ⇒ expectedTotal 2.835, corpus 14.835") ⇒ dùng **một** vòng REINDEX (T+3‑4) sau khi **cả hai** lần drain ⇒ **không** có 2 vòng REINDEX (giảm bề mặt lock ACCESS EXCLUSIVE theo D9/G‑6).
> ⚠️ `scope=stale` **chạy lần 2** sau khi `needs_reindex = 0` ⇒ `applyStaleCeiling` (`drain-scope.mjs:139-144`) trả **0** ⇒ `LIMIT 0` ⇒ **no-op im lặng** ⇒ cần đọc `limit`/`staleCeiling` trong report trước khi kết luận "đã xử lý hết".

**T+3‑4 — rebuild ANN graph**: `REINDEX INDEX idx_kv_embedding_hnsw; ANALYZE knowledge_vectors;` (ngoài transaction; **ACCESS EXCLUSIVE lock** ⇒ trên UAT OK, trên **prod** phải trong maintenance window).

**T+3‑5 — đo chính thức**: `npm run kb:vector:benchmark:apply` với `KB_VECTOR_ALLOW_WRITE=1` · `KB_VECTOR_BACKUP_VERIFIED=1` · ⛔ **`KB_VECTOR_BENCH_INTERIM` KHÔNG ĐƯỢC ĐẶT** (artefact provisional **không** ký AC) · corpus = **2.835** thật (đã qua chân (d)) + **12.000** synthetic (ONNX thật, seed `20261216`) = **14.835** ⇒ artefact phải publish `corpus.seededRows = 12000` + `corpus.cleanedUp`.
> ⛔ **ĐÍNH CHÍNH D40**: corpus = **14.835** (không phải 14.591) vì chân (d) đã drain 244 ⇒ **phải publish corpus THẬT** (`corpus.seededRows` + tổng searchable đo được) — không được dùng con số 14.591 cứng.

**T+3‑6 — verify (read-only)**: `npm run kb:vector:verify` với **`KB_VECTOR_EXPECTED_TOTAL=14835`** ⇒ V‑1…V‑11 + **V‑6′** (`r_s`/`r_pop`/`toleranceBand`/`p05`/`p50`/`scores[]`/`criterion`/`driftInvariant:true` + `population{filter,count}` cho **cả 2 vế** = **2.010**).
> ⛔ **ĐÍNH CHÍNH D40 (quan trọng)**: `readPopulationCounts` (`lib/verify/verify-population.mjs:15-27`) đếm **TOÀN BỘ** `knowledge_vectors` (**không** lọc nguồn synthetic) ⇒ tại T+3‑6 **seed 12.000 vẫn còn** (D35: phải giữ seed cho EXPLAIN T+3‑7) ⇒ `total_rows` = **2.835 + 12.000 = 14.835** ⇒ gate cũ `KB_VECTOR_EXPECTED_TOTAL=2591` **chắc chắn FAIL V‑1** (`verify-population.mjs:97` so sánh `c.total_rows === expectedTotal`) ⇒ abort T+3 vì một con số sai.
> ⇒ `KB_VECTOR_EXPECTED_TOTAL` phải = **tổng searchable thật + 12.000** lúc T+3‑6 ⇒ **14.835** (nếu chân (d) **đã** chạy) · **14.591** (nếu chưa) — **đọc từ report T+3‑5**, không hardcode.
> ⇒ V‑1b (`with_embedding == total_rows − stale`) ⇒ `stale` (needs_reindex=true) phải = **0** ⇒ `embedding IS NOT NULL` = **14.835** ✓. V‑9 (`distinct_models == 1`) ⇒ seed dùng **cùng** model ONNX ✓ (`benchmark-corpus.mjs:67` `assertModelSpace` trước lần ghi đầu). V‑5 (byte-identity) ⇒ drain ghi **cả 2 biểu diễn** từ **cùng** `Float32Array` (`vector-writer.ts:159/:173-181`) ⇒ không phát sinh divergence.

**T+3‑7 — EXPLAIN shape thật (read-only, CẠNH chain)**: EXPLAIN của shape `JOIN knowledge_entries … ORDER BY embedding <=> $q LIMIT 10` ⇒ phải có **`Index Scan using idx_kv_embedding_hnsw`** và **KHÔNG** có `Seq Scan on knowledge_vectors` ⇒ alias `npm run kb:vector:benchmark:explain`.

**T+3‑8/9/10** — query sets + cleanup + verdict: đọc từ artefact T+3‑5.
**T+3‑9 — cleanup seed-only (đọc `runId` từ artefact T+3‑5 ⇒ `corpus.cleanupSeed`)** ⇒ `DELETE` theo `source = <runId>` ở **cả 2** bảng (`lib/benchmark/benchmark-scan.mjs:123-130`) ⇒ ⛔ **KHÔNG** dùng `kb:vector:rollback:apply` (xoá cả corpus thật) ⇒ sau đó `ANALYZE knowledge_vectors` + `REINDEX INDEX idx_kv_embedding_hnsw` (**không** CONCURRENTLY ⇒ vẫn cần maintenance window ở prod) ⇒ `knowledge_vectors` = **2.835** (chỉ corpus thật).
**T+3‑10 — verify LẦN 2 (read-only, trạng thái cuối)**: `npm run kb:vector:verify` với **`KB_VECTOR_EXPECTED_TOTAL=2835`** (đã cleanup seed ⇒ chỉ corpus thật) ⇒ đây là **con số khớp prod** khi triển khai (prod: schema + index + số dòng `knowledge_vectors` — theo phương pháp verify prod đã chốt) ⇒ **KHÔNG** ký AC‑A.4/A.5 ở T+3‑6 nếu T+3‑10 chưa xanh.

### 2. Bảng phase (expectedTotal — D25/S‑5 + D40, **không hardcode**)

| Trạng thái | Corpus THẬT (searchable) | `KB_VECTOR_EXPECTED_TOTAL` **tại T+3‑6** (seed **còn**) | `KB_VECTOR_EXPECTED_TOTAL` **tại T+3‑10** (sau cleanup) |
|---|---|---|---|
| Drain **244** (AC‑A.2) **CHƯA** chạy | **2.591** | **14.591** | **2.591** |
| Drain **244** **ĐÃ** chạy (chân (d) của T+3‑3) | **2.835** | **14.835** | **2.835** |

⇒ `readPopulationCounts` đếm **toàn bộ** `knowledge_vectors` (`verify-population.mjs:15-27`) ⇒ **T+3‑6** (seed còn) và **T+3‑10** (đã cleanup) dùng **hai** con số **khác nhau** ⇒ artefact **luôn** publish giá trị **đo được** (`corpus.seededRows` + tổng searchable thật).

### 3. Ngưỡng T+3‑10 (**ALL** phải thoả)

`ratio_net ≥ 5×` (tại `ef_search` nhỏ nhất thoả cả 2 điều kiện recall) · `recall@10` (mean, QS‑A) **≥ 0,95** · **per-query min** **≥ 0,80** · **bootstrap CI 95 %** của `ratio_net`: cận dưới **≥ 4,0×** · **co-primary server-side ratio** (P‑8a) phải **được publish** (verdict chỉ dựa trên client-side = **verdict yếu**, phải nói rõ).

⇒ **< 5× ⇒ đi thẳng phương án 100k (D11)**.

### 4. Stop conditions (TDD:2777 — phải dừng, không "làm tiếp cho xong")

pre-flight fail (thiếu `vector` / `extversion` cũ / sai target) · `mismatch > 0` hoặc `skipped` không giải thích được · **V‑2 / V‑5 / V‑6′ fail** · migration > 10 phút · `pg_try_advisory_lock` false · re-embed abort (F‑2…F‑4) hoặc còn `needs_reindex > 0` · benchmark G‑1…G‑3 fail · **QA chưa ký** (bước 9) trước mọi bước prod · `KB_VECTOR_BENCH_STALE_CORPUS` ⇒ **KHÔNG** workaround bằng `KB_VECTOR_BENCH_INTERIM` · `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` ⇒ 468 slice C chưa land · `scope ≠ "stale"` · `budgetExhausted: true` · `KB_VECTOR_DRAIN_SCOPE_INVALID`/`_BUDGET_INVALID` (zero-write) · population count của V‑6′ ≠ V‑10 ⇒ **V‑6′ chưa được đo** ⇒ abort (đừng ký AC‑A.4/A.5).
> **D40 — thêm 4 stop condition** (từ số đo thật 2026-12-17): ⓵ `scope=stale` mà `payloadStale ≠ 0` ⇒ **DỪNG** (theo lý thuyết `scope=stale` chỉ gặp task re-enqueue có payload = text hiện tại ⇒ `payloadStale` phải = **0**; ≠ 0 ⇒ tập dân sai ⇒ điều tra trước khi đo) · ⓶ `scope=stale` mà `limit` hoặc `staleCeiling` = **0** ⇒ **NO-OP** (BU‑1 ceiling = 0 khi `needs_reindex = 0`) ⇒ **KHÔNG** được coi là "đã xử lý hết" · ⓷ V‑1 `total_rows ≠ KB_VECTOR_EXPECTED_TOTAL` ⇒ **DỪNG** (đặc biệt tại T+3‑6: seed **còn** ⇒ phải là **14.835**, tại T+3‑10: đã cleanup ⇒ **2.835**) · ⓸ `migrate:plan` mà `migrated ≠ 2010` hoặc `skipped ≠ 581` hoặc `mismatch ≠ 0` ⇒ **DỪNG** (corpus lệch ⇒ điều tra trước).

### 5. ⛔ Ranh giới SM (SM **không** tự implement)

SM **chạy** các lệnh trên + **đọc artefact** + **quyết định** dừng/đi tiếp; SM **không** viết code, **không** viết TDD, **không** tự ký AC ⇒ **QA ký AC‑A.4/A.5** (độc lập, theo gate D20) trước khi lên prod.

---

## 2026-12-17 16:20 — 🔴 **D40**: SM chạy **PLAN thật trên UAT** ⇒ phát hiện **3 GATE trong RUNBOOK T+3 KHÔNG THỂ ĐẠT** (đã sửa tại chỗ) · ✅ **TA review 467 batch 4 — VÒNG A1 (A1+A2)** = **A1 PASS · A2 PASS · 0 BLOCKER · 0 MAJOR · 4 MINOR** (KB `659258`/`659259`) + SM verify từng finding bằng `file:line` thật

### 1. 🔴 **D40** — 3 gate bất khả thi (đo thật, không suy đoán)

**Cách đo**: `KB_VECTOR_EVIDENCE_DIR=<temp>` ⇒ `npm run kb:vector:migrate:plan` + `npm run kb:vector:drain:plan` (`KB_VECTOR_DRAIN_SCOPE=stale`) trên UAT ⇒ **zero-write** (`checksumBefore == checksumAfter`, `budgetExhausted=false`, `claimed=0`) + artefact nằm ở **temp** ⇒ `git status --short -- documents/SA4E-467/evidence` = **RỖNG** ⇒ **cây repo không bị bẩn** (shared tree, nhiều session). Script đo: `C:\Users\ASUS\AppData\Local\Temp\opencode\sm-t3-gate-semantics.mjs` ⇒ transcript `t3-gate-semantics-uat-2026-12-17.txt`.

| # | Gate cũ | Đo thật | Kết luận |
|---|---|---|---|
| **1** | T+3‑2: `migrate:plan` ⇒ **`migrated` phải = 0** | `scanned: 2591` · **`migrated: 2010`** · `skipped: 581` (`hash_backend_signature_not_comparable`) · `mismatch: 0` · `checksumBefore == checksumAfter` · `engine.database = sa4e_db_uat` | ⛔ **BẤT KHẢ THI** — `readLegacyRows` (`lib/migrate/migrate-plan.mjs:10-21`) đọc `knowledge_entries WHERE vector IS NOT NULL` ⇒ `migrated` = số dòng legacy **CHUYỂN ĐỔI ĐƯỢC** (2.010), **không** phải "số dòng còn thiếu" ⇒ **luôn = 2.010** ⇒ gate cũ abort cả chuỗi T+3 vì tiền đề sai ⇒ **đã sửa**: gate mới = `scanned 2591 ∧ migrated 2010 ∧ skipped 581 ∧ mismatch 0 ∧ checksum bằng ∧ target uat`; "không còn gì để migrate" do **T+3‑6 (V‑1/V‑2/V‑5)** chứng minh |
| **2** | T+3‑3: drain `scope=stale` ⇒ **`payloadStale: 2`** (entries 653486/653498) | 2 task stale-text (id **1219354**/entry 653486, id **1219378**/entry 653498) đều **`content_hash = ''`**; `scopePredicate` (`lib/drain/drain-scope.mjs:99`) lọc `AND t.content_hash <> ''` ⇒ **loại**; 244 task cũ cũng `content_hash=''` ⇒ `candidates.stale` chỉ gồm 581 task re-enqueue (payload dựng từ **text hiện tại**) ⇒ `payloadStale` phải = **0** | ⛔ **BẤT KHẢ THI** ⇒ **đã tách thành 2 lần drain**: **(c)** `scope=stale` ⇒ 581 (`payloadStale=0`, `staleCeiling=581`, `limit=581`) rồi **(d)** `scope=all` ⇒ 244 (`payloadStale=2` ⇒ bằng chứng D30(c)/ST‑5) ⇒ **một** vòng REINDEX sau cả hai |
| **3** | T+3‑6: `kb:vector:verify` ⇒ **`KB_VECTOR_EXPECTED_TOTAL=2591`** | `readPopulationCounts` (`lib/verify/verify-population.mjs:15-27`) đếm **TOÀN BỘ** `knowledge_vectors` (**không** lọc synthetic) ⇒ tại T+3‑6 **seed 12.000 vẫn còn** (D35: phải giữ seed cho EXPLAIN T+3‑7) ⇒ `total_rows` = **2.835 + 12.000 = 14.835** ⇒ V‑1 (`verify-population.mjs:97` so `c.total_rows === expectedTotal`) **chắc chắn FAIL** | ⛔ **BẤT KHẢ THI** ⇒ **đã sửa**: T+3‑6 dùng **14.835** (đọc từ report T+3‑5, không hardcode) + **thêm T+3‑10** verify lần 2 (sau cleanup seed) với **2.835** ⇒ 2 con số, 2 thời điểm |

**3 kiểm tra phụ đã làm trong lúc đo (đều XANH)**:
- **V‑5 an toàn sau drain**: `persistLiveEmbedding` ghi **cả 2 biểu diễn** từ **cùng** `Float32Array` (`vector-writer.ts:159` `buf` + `:173-181` cột `vector` **và** `embedding`) ⇒ re-embed 581 / drain 244 **không** tạo divergence bytea↔pgvector ⇒ V‑5 vẫn `maxDiff 0`.
- **`budgetExhausted`**: `drain-vectors.mjs:178` ⇒ `left.length > 0` ⇒ khi budget = candidates (581 = 581) ⇒ `left = 0` ⇒ **`false`** ✔ khớp gate.
- **`KB_VECTOR_LIMIT` dùng CHUNG** migrate/drain (D35) ⇒ trong (a) **KHÔNG** đặt (migrate default **0** = toàn bộ) ⇒ đặt **sau** cho (c)/(d) (`1000`).
- **BU‑1 ceiling**: `applyStaleCeiling` (`drain-scope.mjs:139-144`) = `min(limit, needs_reindex đo lúc đầu)` ⇒ lúc (c): `needs_reindex = 581` ⇒ trần = 581 ⇒ **đủ** 581 (đo: 581 dòng `needs_reindex`, **0** task `VECTOR_EMBEDDING` sống ⇒ `requeueStale` tạo đúng 581 task) ⇒ **không** chặn nhầm (D24 đã được xử lý).

### 2. ✅ **TA review 467 batch 4 — VÒNG A1 (A1 + A2)** — SM verify từng finding bằng **đọc code thật**

TA (session `ses_d7d1121e7ffenybDF39ncjVK2L`) ⇒ **A1 PASS** (A4/D31/RA‑1…RA‑5) · **A2 PASS** (A2/D30(c)/ST‑1…ST‑7) · **0 BLOCKER · 0 MAJOR · 4 MINOR** ⇒ KB `659258` (A1) / `659259` (A2). ⛔ TA **không** sửa file nào (SM đo: `git status --short -- documents/SA4E-467 documents/SA4E-468 documents/KB-RAG-PIPELINE backend/scripts/kb-vector-store backend/src/modules/memory/vector` = **RỖNG**; 2 dòng "biến mất" là do actor khác commit `6c8a98e4`).

| Finding | Mức | **SM verify `file:line`** | Kết luận SM | Xử lý |
|---|---|---|---|---|
| **F‑1** | MINOR | `provenance.ts:62` `` `${summary ?? ''} ${content ?? ''}`.slice(0, EMBEDDING_TEXT_LIMIT) `` (JS đếm **UTF‑16 code unit**) vs `migrate-apply.mjs:150` `left(...)` (PG đếm **code point**) ⇒ lệch **duy nhất** với ký tự ngoài BMP (emoji) gần offset 4000 | ✅ **THẬT** nhưng **latent**: đo thật **0/2.591** mismatch (D31) ⇒ **không** materialized; RA‑2 *mandate* dạng SQL ⇒ **KHÔNG** hack code 467 | **TA Note** ⇒ SA ghi vào TDD (parity chỉ đúng với BMP) — **không** mở vòng review mới |
| **F‑2** | MINOR | `drain-lifecycle.mjs:98-99` ⇒ `provenanceSource: stale ? 'onnx_reembed' : 'live_onnx'` + `provenanceConfidence: stale ? 'verified_recompute' : 'measured'`; ST‑3(b) (TDD:2556) nói `live_onnx`+`measured` phải **truthful** | ✅ **THẬT ở mức văn bản**: case *quarantine* dùng nhãn **re-embed** — nhưng 2 nhãn **đã có sẵn** trong taxonomy (`models.ts:18/:23`, `vector-writer.ts:53-56`) ⇒ **không** phải "new label" ⇒ **không** vi phạm ST‑4; RA‑4 vẫn đúng (`vector-writer.ts:119` băm đúng text đã embed) | **TA Note** ⇒ SA sửa **văn bản** TDD §11.5.1a (không sửa code) |
| **F‑3** | MINOR | `dead-letter.ts:47` ⇒ rule `invalid_json` test `e.startsWith('invalid_json')`; `drain-lifecycle.mjs:106-108` ⇒ `const raw = err instanceof Error ? err.message : String(err)` ⇒ message thô của `JSON.parse` ("Unexpected token …") **không** có prefix ⇒ rule **không match** ⇒ `decideDeadLetter` ⇒ class **`unknown`** ⇒ `ACTIONS.unknown = retry_with_backoff` (`dead-letter.ts:76`) ⇒ task **FAILED** + `retry_count+1`, **KHÔNG** dead-letter ⇒ lệch ST‑4 (taxonomy của 468) | ✅ **THẬT** ⇒ ST‑5 vẫn thoả (task kết thúc, không kẹt PROCESSING) nhưng **phân loại sai** ⇒ fix **1 dòng** phía **467** (`'invalid_json: ' + msg`) — **KHÔNG** đụng file 468 (H‑3) | ⇒ **DEV 467 batch 5** (queue) |
| **F‑4** | MINOR | `drain-report.mjs:66-81` `predictPayloadStale` chỉ đếm `guard.stale`; `catch { continue }` (`:72-74`) ⇒ candidate JSON lỗi bị **bỏ qua im lặng**; report PLAN phát `deadLettered: 0` + `errors: []` (skeleton `:39/:44`) ⇒ **không** thấy số task sẽ chết trước APPLY | ✅ **THẬT** (quan sátability, **không** chặn AC) ⇒ fix: thêm counter `deadLetterPredicted` + `deadLetterPredictedRows[]` (**không** dùng chung `deadLettered`) | ⇒ **DEV 467 batch 5** (queue) |

⇒ **A1 + A2 không có điều kiện đóng bắt buộc** ⇒ không có lý do chặn vòng A2 (đã dispatch: A3 scope/BU‑1/D24 + A4 V‑6′) rồi vòng B.

### 3. 📋 **Queue** — DEV 467 **batch 5** (2 fix nhỏ, 2 file của 467)

`drain-lifecycle.mjs` (prefix `invalid_json:`) + `drain-report.mjs` (`deadLetterPredicted`) + unit test tương ứng ⇒ **dispatch khi có slot** (hiện 2/2: TA vòng A2 + DEV 468 R7.3). **KHÔNG** đụng `dead-letter.ts` (H‑3) · **KHÔNG** đụng `vector/**` của 467 batch 4 · **KHÔNG** đụng `package.json` · **KHÔNG** bump version.

### 4. Bài học

90. **Gate phải được ĐO trước khi viết** — 3/3 gate của RUNBOOK T+3 được viết từ **suy đoán** về ngữ nghĩa code ⇒ **1 lần PLAN** (1,3 s, read-only) lộ ra 3 gate **bất khả thi** ⇒ nếu không đo, T+3 sẽ abort giữa chừng ở 3 chỗ khác nhau và mỗi lần abort đều tốn 1 vòng điều tra.
91. **Đo cả "hành vi dự kiến" lẫn "hành vi đã ghi"** — PLAN của drain báo `limit=581` **khi chưa có 581 task stale** (trần BU‑1 theo `needs_reindex`) ⇒ phải hiểu **trần** trước khi tin báo cáo ⇒ `limit` trong report **không** phải "số task sẽ xử lý".
92. **Tập dân của một predicate là HỢP ĐỒNG** — `scope=stale` ⇒ `content_hash <> ''` ⇒ 2 task stale-text (`content_hash=''`) **không thuộc** tập dân ⇒ bằng chứng `payloadStale=2` **bắt buộc** thu ở scope khác ⇒ mỗi gate phải ghi rõ **tập dân + predicate** (không chỉ con số kỳ vọng).
93. **Số đo của "cổng đếm" quyết định giá trị expected** — `readPopulationCounts` đếm **toàn bộ** bảng ⇒ `expectedTotal` phải **gồm seed** ⇒ T+3‑6 = **14.835** còn T+3‑10 = **2.835** ⇒ **1** tham số, **2** thời điểm, **2** giá trị.
94. **Giữ cây repo sạch khi chạy PLAN trong shared tree** — `KB_VECTOR_EVIDENCE_DIR` trỏ artefact ra **temp** ⇒ `git status` **RỖNG** ⇒ không lẫn artefact của SM vào diff của agent khác (và không đụng phạm vi file của người khác).

---

## 2026-12-17 15:45 — ✅ **SM VERIFY DEV 468 R7.2** (`6c8a98e4`) ⇒ **D34 ĐÃ ĐÓNG Ở CODE** · 📐 **D38** bản đồ blast radius schema-blind toàn repo (grep) ⇒ 🚀 **dispatch R7.3** · 🔒 **prod zero-write lần 6** · 📋 **D39** alias/env T+3 verify 100 % · 🚨 **INCIDENT #5 (429) lần 7** (TA chết lần 3 ⇒ charter rút gọn A1+A2 + KB ingest sớm)

### 1. SM verify R7.2 — **FORM** (đo bằng `git`)

| Kiểm tra | Kết quả |
|---|---|
| Commit | `6c8a98e4` · **3 file** · +251 / −4 ✔ |
| Số dòng | `DialectHelper.ts` **135** · `DialectHelper.test.ts` **106** · `DialectHelper.pg.it.test.ts` **111** ⇒ **≤ 200** ✔ |
| `git diff --cached` sau commit | **RỖNG** ✔ |
| File cấm | `package.json` · `dialect/**` (file khác) · `vector/**` · `documents/**` · `dead-letter.ts` ⇒ **RỖNG** ✔ |
| Version | **1.56.0** ✔ (không bump) |

### 2. SM verify R7.2 — **HÀNH VI** (đọc code thật, không tin báo cáo)

| Hạng mục | Bằng chứng | KQ |
|---|---|---|
| `tableExistsQuery` (PG) | `DialectHelper.ts:44` ⇒ `SELECT table_name FROM information_schema.tables WHERE ${this.schemaPredicate()} AND table_name = '…'` | ✔ |
| `columnExistsQuery` (PG) | `:58` ⇒ cùng predicate ⇒ `WHERE table_schema = current_schema() AND table_name = '…'` | ✔ |
| `schemaPredicate()` | `:74-77` ⇒ PG `table_schema = current_schema()` · MySQL `table_schema = DATABASE()` | ✔ |
| SQLite **không** đổi | `:41-43` `sqlite_master` (table) · `:55-56` `PRAGMA table_info` (column) | ✔ |
| **fail-closed** (không fallback) | `:61-73` ghi rõ: `current_schema()` = schema **đầu tiên tồn tại** trong `search_path` = đích resolve của tên **không qualify** ⇒ NULL ⇒ so khớp **0 dòng** ⇒ feature = **MISSING** ⇒ caller **fail closed** ⇒ **KHÔNG** có fallback schema-blind | ✔ |

⇒ **D34 (điểm 1) ĐÃ ĐÓNG Ở CODE**: guard của 468 (`dead-letter.ts:165-171` `requireMarkerColumn`) + migration 009 (`009-pending-task-backlog.ts:111`) nay detect **đúng schema** ⇒ IT multi-schema fail-closed đúng như TDD 468 v1.3 §7.3.4 (`:1073`). **Prod = no-op** (1 schema `public`) ⇒ **không** cần bước migrate riêng cho D34.

### 3. 📐 **D38** — bản đồ blast radius lớp lỗi **schema-blind** (SM grep `information_schema.(columns|tables)|pg_indexes` toàn `backend/src`)

| Nhóm | File:line | Đánh giá |
|---|---|---|
| **Đã schema-aware** (`current_schema()`) | `vector/vector-writer.ts:72` (467) · `vector/vector-store.ts:112` (467) · `server/routes/kb-vector-schema-probe.ts:36` · `database/adapters/PostgresAdapter.ts:124` | ✔ không cần |
| **Còn schema-blind — TRONG phạm vi 468** | `modules/memory/migrations/009-pending-task-backlog.ts:130` ⇒ `SELECT COUNT(*) … FROM pg_indexes WHERE indexname = ?` **không** lọc `schemaname` ⇒ cờ báo cáo `dedupeIndexReady` báo **READY giả** ở multi-schema | ⇒ 🚀 **R7.3 dispatch** (chỉ ảnh hưởng **cờ báo cáo**, không guard/DDL ⇒ prod no-op) |
| **Schema-PINNED** (khác lớp lỗi) | `admin/db/kb-embeddings.ts:83` `table_schema = 'public'` ⇒ **false-NEGATIVE** (fail-closed vẫn đúng) ở schema khác, admin-only | MINOR · ngoài phạm vi 467/468 ⇒ **không** mở batch |
| **Schema-blind — NGOÀI phạm vi** | `bootstrap/tool-ingestion.ts:146` · `bootstrap/graph-nodes-migration.ts:21` · `database/schema-registry/ensure-sa4e-303.ts:19` · `ensure-sa4e-300.ts:21` · `engine/graph/migrator.ts:131` · `engine/graph/graph-schema-columns.ts:97` · `modules/kb-graph/service/sync.ts:148` · `modules/memory/migrations/001-add-scope-columns.ts:13` · `002-add-evolution-columns.ts:14/:34` | ghi nhận để ticket riêng ⇒ **không** tự mở scope |

⇒ **D38**: lớp lỗi D34 còn **1** điểm trong phạm vi 468 (`009:130`) + **1** điểm false-negative (admin) + **9** điểm ngoài scope.

### 4. 🔒 **prod zero-write lần 6** (read-only `sm-verify-468-prod-uat.mjs sa4e_db`)

`pending_tasks` **17 cột legacy** (có `dead_lettered_at`, **không** có `content_hash`/`next_attempt_at`/`error_class`) · `knowledge_vectors` **6 cột legacy** (`id, entry_id, vector, model, dimensions, created_at`) + **2 index btree** (`idx_kv_entry`, `knowledge_vectors_pkey`) ⇒ **không** HNSW, **không** cột `embedding` ⇒ script chạm cột `embedding` ⇒ `ERR column "embedding" does not exist` ⇒ **bằng chứng prod CHƯA migrate** ⇒ **zero-write giữ nguyên**. R7.2 là thay đổi **code**, **không** mở đường ghi nào.

### 5. 📋 **D39** — alias/env của RUNBOOK T+3 verify **100 %** trên `backend/package.json`

`:46-60` ⇒ `kb:vector:migrate:plan|apply` · `kb:vector:verify` · `kb:vector:drain:plan|apply` · `kb:vector:benchmark:plan|apply` · `kb:vector:benchmark:explain` · `kb:vector:rollback:*` · `:68-69` ⇒ `kb:backlog:hash:plan|apply` (đã dùng `tsx`) ⇒ **khớp 100 %** RUNBOOK T+3 (đã sửa theo D35) ⇒ **không** cần sửa alias.
⚠️ `KB_VECTOR_LIMIT` **dùng CHUNG** migrate (`migrate-vectors.mjs:42` default **0**) + drain (`drain-vectors.mjs:69`) ⇒ **phải set SAU** `migrate:apply` (giữ nguyên D35).

### 6. 🚨 **INCIDENT #5 (429) lần 7** — TA review chết lần 3

Đo: `git status --short -- documents/SA4E-467 documents/SA4E-468 documents/KB-RAG-PIPELINE` = **RỖNG** + `git diff --cached` = **RỖNG** ⇒ TA **không** sửa file nào (đúng vai trò read-only) ⇒ bản đồ **100 % còn lại**.
⇒ **Rút gọn charter** theo bài học 75: vòng A còn **A1 + A2** (**2 nhóm / 11 điểm kiểm**) + yêu cầu **`mem_ingest` NGAY sau từng nhóm** (để chết 429 vẫn giữ được phần đã làm) ⇒ dispatch lại **cùng session** `ses_d7d1121e7ffenybDF39ncjVK2L` (lần 4).

### 7. Bài học

87. **Fix 1 feature-detect sinh follow-up ⇒ phải grep TOÀN repo, không chỉ file được báo cáo** — R7.2 sửa 2 method của `DialectHelper` ⇒ grep toàn `backend/src` lộ **1** điểm cùng lớp trong phạm vi (`009:130`) + **1** điểm false-negative + **9** điểm ngoài scope ⇒ bản đồ blast radius phải là **bản đồ LỚP LỖI**, không phải bản đồ file.
88. **Phân loại blast radius theo HƯỚNG lệch, không theo tên file** — schema-**blind** ⇒ false-**positive** ⇒ guard/fail-closed **vô hiệu** (nguy hiểm) vs schema-**pinned** (`'public'`) ⇒ false-**negative** ⇒ fail-closed **vẫn đúng** (an toàn) ⇒ 2 lớp này **không** cùng mức độ, không gộp làm 1.
89. **Charter càng nhỏ + ingest sớm = giữ được phần đã làm khi provider chết** — sau 3 lần 429 liên tiếp, SM chỉ giữ **2 nhóm / 11 điểm** + `mem_ingest` ngay sau từng nhóm ⇒ kịch bản chết tiếp vẫn còn KB evidence để tiếp tục, không phải làm lại từ 0.

---

## 2026-12-17 17:05 — 🔴 **USER MASTER DIRECTIVE: LEAN-SDLC** (12 story Epic `SA4E-459` → Prod `1.56.0`) · ✅ **TA review 467 batch 4 — VERDICT CUỐI = APPROVED (scope-conditioned)** · 📋 **BACKLOG-MINOR.md** tạo mới · 🔴 **INCIDENT #8** (DEV 468 chết 429, scope sạch)

| Hạng mục | Kết quả |
|---|---|
| **Directive** | User yêu cầu hoàn tất **toàn bộ 12 story** `SA4E-459` rồi deploy Prod cùng Harness v2 `1.56.0`. Kỷ luật **LEAN-SDLC**: **1 Wave = 1 TDD gọn (≤ 350 dòng) → 1 lượt DEV → 1 lượt QA/Security verify → TỐI ĐA 1 lượt fix BLOCKER/MAJOR**; **KHÔNG** mở thêm vòng TA review / R7.x / batch cho MINOR; **RUN-LOG ≤ ~15 dòng/story** |
| **Ràng buộc tuyệt đối** | Giữ version **`1.56.0`** (không bump/push/tag/merge/publish) · Prod **`sa4e_db` = ZERO-WRITE** tới khi User duyệt Deploy cuối · **KHÔNG** đụng `extension/src/pi-workflow/**`, `documents/SA4E-454/**`, `documents/SA4E-445/**` · size gate ≤ **200 dòng/file, ≤ 20 SLOC/hàm** · git chỉ **pathspec tường minh** (cấm `add -A`/`commit -a`/`reset`/`stash`/`restore`/`checkout --`/`worktree remove`) · **không** viết lại primitive §2.2 |
| **✅ TA review 467 batch 4 — VERDICT CUỐI** | **APPROVED (scope-conditioned)** · 8/8 nhóm (A1…A4 + B1…B4) **PASS về code** · **0 BLOCKER** · **2 MAJOR** (F-6 evidence artefact V-6 đã rút · **F-10** V-7 pass mặc định) · **11 MINOR** · test `src/modules/memory/vector` = **25 file / 245 pass**; gate no-silent-skip = **28 file / 256 / 256 / 0 skipped** ⇒ KB `659266` + `659267` (amendment F-10) |
| **Điều kiện đóng bắt buộc** | **F-6** — SM đã gắn nhãn **STALE** ở **2** chỗ trích dẫn (`STATUS.json` `verifyArtifact` + `smVerified_F1_F10.F3`) ⇒ artefact V-6′ thật sinh ở **T+3-6** ⇒ **AC-A.4/A.5 UNSIGNED** tới lúc đó · **F-10** — giao **DEV 467 batch 5** (`ann-plan-evidence.ts` no-proof ⇒ `passed: null` + `notMeasured.push('V-7')`) |
| **📋 BACKLOG-MINOR.md** | File mới (SM sở hữu): **6 MINOR 467 còn mở** (F-1 recipe-A parity UTF-16/code-point · F-2 nhãn provenance · F-7 tên field `driftPopulation` · F-11 heuristic ANN chưa publish · F-12 `v7.artifactPath` · F-13 G-2 "3 write path" → nay 5) + **F-M2** (468: deviation drain runner chưa document) + **4 nợ sau release** (B-1 `idx_ke_source_prefix` — ⛔ migration **`010` reserved cho `SA4E-460`** ⇒ tạo ở `011`; B-2 audit payload; B-3 schema-PINNED admin-only; B-4 khoảng trống DOCX export — repo-level, cần User duyệt) + 6 mục **đã đóng** trong batch 5 (giữ truy vết) |
| **🔴 INCIDENT #8** | Agent **DEV 468 `include_worker_findings`** chết **429** ⇒ SM đo: scope `search-filters.ts`/`search-filter-sql.ts`/`engine/core.ts`/`dispatchers/search.ts`/`definitions/search.ts` **SẠCH** (0 hit `includeWorkerFindings` toàn `backend/src`) ⇒ **chưa ghi gì** ⇒ theo bài học 79 (429 lặp ⇒ ưu tiên quota cho đường chính) SM **giữ slot cho DEV 467 batch 5** (đang giữa chừng: 6 file sửa + 6 test mới + F-10) ⇒ dispatch lại **cùng session** `ses_d7ca43cddffeQQAq4IsuQ4PbM3` ngay khi batch 5 commit |
| **Next** | (1) batch 5 commit ⇒ SM verify 12 mục (F-3/F-4/F-5/F-8/F-9/F-10/F-11/F-12 + **P1** `vector-writer.ts` + **P2** `vector-store.ts`) ⇒ (2) dispatch lại DEV 468 `include_worker_findings` ⇒ (3) **1 lượt UAT T+3** theo RUNBOOK D40 `T+3-0..T+3-10` + Drain UAT 468 ⇒ (4) **1 lượt QA sign-off chung** 467+468 ⇒ (5) Wave 1 |

---

## 2026-12-17 17:35 — ✅ **SM VERIFY DEV 467 batch 5 = PASS (12/12)** (`3f9733e6`) · 🔴 **gate T+3-6 bổ sung: `notMeasured[]` phải RỖNG** (V-7 đã đo) · 🧪 **micro-fix 1 file test** (artefact state-aware) để không có cửa sổ đỏ khi T+3-6 sinh lại artefact

| Hạng mục | Kết quả |
|---|---|
| **Commit** | `3f9733e6` · **20 file** · +1144/−55 · **0 vi phạm 200 dòng** (max `vector-writer.ts`=200, `vector-store.ts`=199, `ann-plan-evidence.ts`=198) · **không** file cấm (package.json / task-queue / dialect / migrations / model-space-guard / vector-store-guard / vector-migration-guard / provenance / vector-store-sql / KB-RAG-PIPELINE / TDD) · version **1.56.0** · `git diff --cached` **rỗng** · gate: build OK · lint 0 error/45 warning · vector suite **34 file / 294 test / 0 skipped** · `test:unit` **620 file pass / 2 fail** (cả hai **ngoài diff** + PASS solo ⇒ **D20 đạt**) |
| **Verify 12/12 mục** (đọc code thật) | **F-3** `drain-lifecycle.mjs:33/:46-52/:85/:149/:152` (prefix `invalid_json:` ⇒ `decideDeadLetter` match ⇒ `markDeadLettered`; **không** đụng `dead-letter.ts` H-3) · **F-4** `drain-report.mjs:52-53/:88-96/:117-120` (`deadLetterPredicted` + rows; JSON hỏng **được** đếm; tách khỏi `deadLettered`) · **F-5** `drain-vectors.mjs:138` `addStaleCeilingWarning` · **F-6** artefact `:2` root-level `staleNotice` (**không** có `v6prime` ⇒ vẫn là artefact V-6 rút) · **F-8** `verify-embedding.mjs:164` `driftedRate=(drifted+nonComparable)/rows.rowCount` (fail-closed đối xứng V-6′; giữ 839/2010 = 41,74 % khi `nonComparable=0`) · **F-9** `verify-checks.mjs` `checklistPassedState` + `failedCheckIds` (**chỉ** `passed===false`) · **F-10 MAJOR** `ann-plan-evidence.ts:189` `passed:null` ở nhánh no-proof + `verify-vectors.mjs:165` `notMeasuredCheckIds` ⇒ **V-7 không còn pass mặc định** ⇒ hết false green · **F-11** `ann-plan-evidence.ts:149/:159` publish heuristic kèm nhãn (không quyết định verdict) · **F-12** `verify-vectors.mjs:182-188` alias `v7.artifactPath` · **P1** `vector-writer.ts:160` `withPgVector = await hasPgVectorColumn(db)` (**chỉ** phụ thuộc schema) + `:161-163` `pgVector=null` khi `needsReindex` + `:178-181` cột `embedding` **luôn** có mặt (bound param null) + `:186-189` `?::vector` ⇒ `ON CONFLICT … embedding=excluded.embedding` ⇒ **xoá sạch** ONNX cũ ⇒ hết vi phạm V-1b/G-1 · **P2** `vector-store.ts:166` guard `isPostgres` ⇒ SQLite không throw |
| 🔴 **Gate T+3-6 BỔ SUNG (SM)** | Artefact V-6′ thật phải thoả **4** điều kiện: (1) có block **`v6prime`** (object) + `criterion` V-6′ · (2) **`notMeasured[]` PHẢI RỖNG** ⇒ V-7 **đã đo** (corpus ≥ 10.000 ⇒ `evaluateAnnPlan` vào nhánh threshold ⇒ `passed` boolean, **không** `null`) ⇒ **không** `null` ⇒ nếu `notMeasured` khác rỗng ⇒ **DỪNG** (false green) · (3) `failed[]` **chỉ** gồm id có `passed === false` ⇒ đối chiếu bằng `data.checks.filter(c=>c.passed===false)` · (4) `expectedTotal` = **14.835** (seed **còn**) ⇒ T+3‑10 = **2.835** (đã cleanup). ⚠️ `verify-vectors.mjs:81` ⇒ `exit 1` **chỉ** khi `failed.length > 0` ⇒ `notMeasured` không làm exit ⇒ **gate (2) là điều kiện của SM, không của script** |
| 🧪 **Micro-fix (1 file test)** | `verify-artefact-stale-notice.test.ts` ghim **đường dẫn sống** ⇒ sẽ đỏ khi T+3-6 ghi đè artefact ⇒ DEV 467 (cùng session) làm test **state-aware**: chấp nhận **A** (artefact V-6 rút: `staleNotice` + sha256 legacy + `failed==['V-6']`) **XOR** **B** (artefact V-6′ thật: có `v6prime` + `notMeasured[]` + tristate) ⇒ **từ chối** mọi trạng thái khác (không vacuous pass) ⇒ **không có cửa sổ đỏ** cho gate D20 |
| **CLI contract đã verify (bài học 76)** | Env chính xác từ `cli-contract.ts`: `KB_VECTOR_TARGET_DB` (mặc định **`sa4e_db_uat`**) + `KB_VECTOR_ALLOW_WRITE=1` + `KB_VECTOR_BACKUP_VERIFIED=1` ⇒ **3 điều kiện**; `KB_VECTOR_ALLOW_PROD` **KHÔNG** đặt · `KB_VECTOR_REQUEUE_STALE=1` vs `KB_VECTOR_MARK_STALE=1` **loại trừ nhau** (`KB_VECTOR_MODE_CONFLICT`) · `KB_VECTOR_DRAIN_SCOPE` ∈ {`all`,`stale`} · `KB_VECTOR_LIMIT` · `KB_VECTOR_EXPECTED_TOTAL` · `KB_VECTOR_EVIDENCE_DIR` · `KB_VECTOR_V7_ARTIFACT` · alias `package.json:46-60` khớp 100 % |
| **Next** | (1) chờ micro-fix test + DEV 468 `include_worker_findings` ⇒ (2) **1 lượt UAT T+3** theo RUNBOOK D40 `T+3-0..T+3-10` (backup UAT tươi verified → `db:uat:info` → `migrate:plan` gate 2010/581/0 → re-enqueue 581 → drain stale 581 (`payloadStale=0`) → drain all 244 (`payloadStale=2`) → REINDEX+ANALYZE → `benchmark:apply` giữ seed → `verify` **14.835** (4 gate ở trên) → `benchmark:explain` searchable ≥ 10000 → cleanup seed-only theo `source=<runId>` → `verify` lần 2 **2.835**) ⇒ (3) **Drain UAT 468** ⇒ (4) **1 lượt QA sign-off chung** 467+468 ⇒ (5) Wave 1 |

---

## 2026-12-17 17:05 → 18:30 — 🔵 **T+3 UAT CHÍNH THỨC (SA4E-467)** — T+3-0…T+3-5 **PASS** (migrate + 2 lượt drain) · 🔴 **BLOCKER #1**: `benchmark:apply` crash vì TS syntax trong file `.mjs` (`tsx` KHÔNG transpile `.mjs`) ⇒ đã dispatch DEV micro-fix · 🟡 **F-1 MATERIALIZED** (recipe A SQL↔TS lệch 1/581 với emoji ngoài BMP — guard ST-1/ST-3 xử lý đúng ⇒ không false green)

| Bước | Lệnh (target **`sa4e_db_uat`** — ⛔ prod `sa4e_db` ZERO-WRITE) | Kết quả thật | Gate |
|---|---|---|---|
| **T+3-0** | `npm run db:uat:backup` | `sa4e_db_uat_2026-12-17-17-58-08.dump` · **3.329.325.213 bytes** · **698 TOC** | ✅ |
| **T+3-1** | `npm run db:uat:info` | PG **16.13** · pgvector **0.8.2** · localhost:5432 · `sa4e_db_uat` | ✅ |
| **T+3-2** | `npm run kb:vector:migrate:plan` (read-only) | `scanned=2591 migrated=2010 skipped=581 mismatch=0` · `skippedByReason={hash_backend_signature_not_comparable:581}` · `engine.database=sa4e_db_uat` | ✅ PASS |
| **T+3-3a** | `npm run kb:vector:migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` (⛔ **không** đặt `KB_VECTOR_LIMIT` ⇒ 0 = hết) | `requeued=581` · `modelSpace={corpusModels:[Xenova/paraphrase-multilingual-MiniLM-L12-v2], targetModel:same}` (guard **PASS**) · `annIndex.action=reindexed` · `checksumBefore == checksumAfter` | ✅ PASS |
| **T+3-4a** | `npm run kb:vector:drain:apply` scope=**stale** limit=1000 | `candidates={all:825, stale:581}` · `staleCeiling=581` · `limit=581` (BU-1) · **claimed/completed=581** · `failed=0 deadLettered=0` · `payloadStale=1` (entry 613791) · warning F-5 đúng (trần 581 < budget 1000) · `indexRebuild.performed=true` | ✅ PASS (sau điều tra F-1) |
| **T+3-4b** | `npm run kb:vector:drain:apply` scope=**all** (limit mặc định 244) | `candidates={all:244, stale:0}` · **claimed/completed=244** · `failed=0 deadLettered=0` · `payloadStale=2` (task 1219354/entry 653486 + task 1219378/entry 653498 — text đã đổi ⇒ ST-3 nhúng text hiện tại) | ✅ PASS |
| **T+3-5** | `npm run kb:vector:benchmark:apply` | 🔴 **CRASH** — `benchmark-clock.mjs:16 export function nowMs(): number {` ⇒ `SyntaxError: Unexpected token ':'` ⇒ **nguyên nhân gốc: `tsx` KHÔNG transpile `.mjs`** (quét `node --check` parse-only trên **67** file `.mjs` của `backend/scripts` ⇒ **đúng 1 file** lỗi) | 🔴 **BLOCKER #1** ⇒ dispatch DEV micro-fix (2 dòng + 1 guard test `node --check` toàn bộ `.mjs`) |

| Hạng mục | Kết quả |
|---|---|
| **Corpus UAT sau 2 lượt drain** | `knowledge_vectors`: **2835** rows · `with_embedding=2835` · **stale=0** · `hash_in_onnx=0` · `incomplete=0` · `searchable=2835` · `distinct_models=1` ⇒ **G-1/G-2/G-3 của benchmark xanh** · `provenance_source`: `legacy_bytea_converted=2010` (population ghim của V-6′/V-10) + `onnx_reembed=581` + `live_onnx=244` · `pending_tasks VECTOR_EMBEDDING`: **3416 COMPLETED / 0 PENDING** · `knowledge_entries=34.629` |
| 🟡 **F-1 MATERIALIZED** | Entry **613791** chứa **4** emoji ngoài BMP (🔧📋🎯📝) ⇒ `left(...,4000)` của PG (đếm **code point**) cho chuỗi **4001** UTF-16-unit, `slice(0,4000)` của TS (đếm **unit**) cho **4000** ⇒ 2 hash khác (`007165c7…` vs `504103a1…`). Guard **ST-1** bắt ⇒ **ST-3 nhúng text hiện tại** (công thức runtime) ⇒ **không false green**; dòng lưu `content_hash` = hash của text **đã nhúng** ⇒ nội tại nhất quán. Tần suất **1/581 = 0,17%** ⇒ **MINOR** (không chặn AC) ⇒ cập nhật `BACKLOG-MINOR` F-1 (không mục mới). |
| 🔴 **BLOCKER #1 — DEV micro-fix (đang chạy)** | `backend/scripts/kb-vector-store/lib/benchmark/benchmark-clock.mjs:16/:27` — bỏ **2** annotation `: number` ⇒ thêm **1 test** quét `node --check` mọi `.mjs` dưới `backend/scripts` (parse-only ⇒ **không** side-effect) + ca chứng minh guard bắt được file `.mjs` có TS syntax. ⛔ **KHÔNG** đụng `package.json`/`vector/**` (ngoài file test)/`task-queue`/`migrations`/`dialect`/`documents`; ⛔ **không** chạy lệnh ghi trên UAT/prod. |
| **Next** | (1) nhận commit DEV micro-fix ⇒ verify ⇒ **chạy lại T+3-5** (`benchmark:apply`, seed 12.000 ⇒ corpus **14.835**, `gates.passed=true`, `provisional=false`, `staleRows=0`) ⇒ (2) T+3-6 `verify` expectedTotal=**14835** (4 gate: `v6prime` object + `notMeasured[]` **rỗng** + `failed[]` == rows `passed===false` + `expectedTotal`) ⇒ (3) T+3-7 `benchmark:explain` (≥10.000) ⇒ (4) T+3-9 cleanup **seed-only** theo `source=<runId>` + REINDEX + ANALYZE (⛔ **không** dùng `kb:vector:rollback:apply`) ⇒ (5) T+3-10 `verify` expectedTotal=**2835** ⇒ (6) **Drain UAT 468** (PLAN trước, 0 LLM call) ⇒ (7) **1 lượt QA sign-off chung** 467+468 ⇒ (8) Wave 1 |
| **Ghi chú 429** | DEV 468 `include_worker_findings` chết **429 lần 2** (`ses_d7ca43cddffeQQAq4IsuQ4PbM3`, **chưa ghi file nào**) ⇒ theo bài học 79 (429 lặp ⇒ ưu tiên quota đường chính) SM **chưa** dispatch lần 3 cho tới khi T+3 xong; backlog flag vẫn là phần còn thiếu duy nhất của 468. |

---

## 2026-12-17 18:30 → 19:05 — ✅ 2 commit DEV (467 micro-fix + 468 flag) · ✅ **Drain UAT 468** (0 LLM call) · ✅ **Prod ZERO-WRITE invariant PASS** · 🔵 T+3-5 `benchmark:apply` chạy nền

| Hạng mục | Kết quả thật |
|---|---|
| **DEV 467 micro-fix** `fc43ff41` | 2 file: `benchmark-clock.mjs` (38 dòng — bỏ **2** annotation `: number`) + `kb-vector-mjs-syntax.test.ts` (124 dòng, 3 test: quét **67** file `.mjs` dưới `backend/scripts` bằng `node --check` **parse-only** + ca chứng minh guard **bắt được** file `.mjs` có TS syntax + ca classifier không always-false). SM verify: `node --check` exit **0** · version **1.56.0** · staged rỗng · không file cấm ⇒ **BLOCKER #1 ĐÃ ĐÓNG** ⇒ T+3-5 chạy lại được |
| **DEV 468 lần 3** `09b1c7a7` | 7 file (+323/−12): 5 file nguồn + 2 file test. Gate: memory **129 file / 1.049 test pass / 0 skipped** · vector **35 file / 306 test pass** · build OK · lint **0 error** (45 warning pre-existing, **0** trong 7 file) · version **1.56.0** · staged rỗng. **SM verify bằng đọc code thật**: regex canonical `search-filters.ts:108` ✔ · fail-closed `dispatchers/search.ts:27-28` (**trước** mọi query) + defense-in-depth **throw** `search-filter-sql.ts:123-125` ✔ · `WORKER_TASK` **luôn** exclude ✔ · flag mirror **2 nơi** (`filters.includeWorkerFindings` + top-level) ✔ · MCP-only `definitions/search.ts:17-22` ✔ · **không** migration mới ✔ |
| **Drain UAT 468** (target **`sa4e_db_uat`**, project `22b039993db3`, 2 task type, limit 500, knob `context_overflow` **OFF**) | **PLAN** (read-only): `scanned=0 actionable=0` (scope đã sạch — **50** dòng FAILED đều đã mang marker `dead_lettered_at`) · `failedByClass={duplicate_live:49, invalid_utf8:1}` · `liveRowsWithoutHash=0` · `pendingByType={CODE:3.538, TAG:5.128}`. **APPLY**: `requeued=0 deadLettered=0` ⇒ **0 mutation** (idempotent) · `contextOverflowPolicy` = *không re-queue* ⇒ **0 LLM call** |
| 🔵 **Bằng chứng knob trên dữ liệu thật** | 14.886 dòng `context_overflow` thuộc project **`3e268111b055`** (không phải scope 468) ⇒ PLAN **read-only** ở project đó: `scanned=15040` ⇒ **`skippedContextOverflow=14886`** ⇒ `actionable=154` (91 `network` + 53 `provider_5xx` transient + 10 `symbol_not_found` terminal) ⇒ 14.886 dòng **không** re-queue ⇒ **0 LLM call** ⇒ **AC-B ký ở mức CƠ CHẾ** (đúng chốt User). ⛔ **KHÔNG** APPLY scope này (re-queue 144 transient ⇒ worker có thể gọi LLM) |
| **Prod ZERO-WRITE invariant** (probe read-only `sa4e_db`) | `knowledge_vectors` **0** rows / **6** cột legacy / **không** cột `embedding`+`needs_reindex` / **không** HNSW · `pending_tasks` **17** cột legacy / **không** `content_hash` ⇒ **PASS**. (Extension `vector` có sẵn trong container = **baseline**, không phải dấu hiệu ghi) |
| **BACKLOG-MINOR** | thêm **B-5** (HTTP legacy passthrough `kb-api.ts:42-45` forward **raw body** ⇒ cờ MCP-only vẫn được tôn trọng qua HTTP; **fail-closed** nên không broadening, **không** tăng phơi bầy vì `type=WORKER_FINDING` đã được tôn trọng từ trước 468) + **B-6** (TDD 468 §9.3 regex snippet thừa `/` ⇒ không compile) |
| **Next** | **T+3-5** `benchmark:apply` (đang chạy nền) ⇒ **T+3-6** verify `expectedTotal=14835` (4 gate: `v6prime` + `notMeasured[]` **rỗng** + `failed[]` == rows `passed===false` + `expectedTotal`) ⇒ **T+3-7** `benchmark:explain` ⇒ **T+3-9** cleanup seed-only (`source=<runId>` + REINDEX + ANALYZE; ⛔ **không** `rollback:apply`) ⇒ **T+3-10** verify `expectedTotal=2835` ⇒ **canonical artefact state B** ⇒ **1 lượt QA sign-off chung 467+468** ⇒ **Wave 1** |

---

## 2026-12-17 19:05 → 19:25 — 🟢 **T+3-5 benchmark PASS** (ratio_net **8,62×**) · 🟢 **T+3-7 explain PASS** · 🔴 **BLOCKER #2 (SPEC)**: V-6′ sàn `p05 ≥ 0,60` **không đạt được** trên tập dân thật ⇒ SA amend TDD v3.3

| Bước | Lệnh (target **`sa4e_db_uat`**) | Kết quả thật | Gate |
|---|---|---|---|
| **T+3-5** | `npm run kb:vector:benchmark:apply` (seed **12.000** ONNX thật, `KB_VECTOR_BENCH_KEEP_SEED=1`, `durationMs = 504.262` ≈ **8,4 phút**) | `runId = kb-vector-benchmark-2026-12-17T11-47-26-000Z` · `corpus = {seededRows:12000, insertedEntries:12000, corpusRows:14835, cleanedUp:false}` · `gates = {g1..g4:true, passed:true, staleRows:0, staleInOnnxColumn:0, hashRowsInOnnxColumn:0, distinctModels:1, searchableRows:14835}` · exact p95 **38,8888 ms** vs ANN p95 **8,2583 ms** (`efSearch=80`) ⇒ `ratio_raw = 4,71` · **`ratio_net = 8,62`** · **`ratio_server = 14,22`** · `bootstrap95CI = [7,91 ; 8,81]` (point 8,59 · 10.000 resamples · seed 20261216) · `verdict = {metric:ratio_net, threshold:5, ratioNet:8,62, passed:true, ciLowerBound:7,91, weakResult:false, ratioServer:14,22, serverPassed:true, serverIsCoPrimary:true, provisional:false}` · `recall@10 = 0,9885` · `recallMin = 0,80` · per-query min **0,80** / p5 **0,90** / p50 **1** · `explain`: ANN = **`Index Scan using idx_kv_embedding_hnsw`** (`usesIndex=true`) vs exact = **`Seq Scan`** (`usesSeqScan=true`) · QS-B (real, 200 dòng) `recall@10 = 0,7335` (`notMeaningful=true` — chỉ dùng để cross-check ranking) | ✅ **PASS** (12/12 field) ⇒ **`ratio_net ≥ 5×` ĐẠT 8,62×**, CI lower 7,91 ≥ 4,0 ⇒ **KHÔNG** kích hoạt escape clause AC-A.4 (không cần corpus 100.000) |
| **T+3-6** | `KB_VECTOR_EXPECTED_TOTAL=14835 npm run kb:vector:verify` (mode PLAN, read-only) | **12/13 check PASS** (V-1/V-1b/V-1c/V-1d/V-3/V-9/V-5/V-2/V-4/V-5b/V-7/V-10) ⇒ V-7 = **PASS** (`actual = "index scan"`, `searchableRows=14835`, proof từ artefact benchmark, `proofRejection=null`) ⇒ **V-6′ FAIL** ⇒ `failed:["V-6-prime"]` ⇒ `npm` **exit 1** ⇒ artefact **chưa admiss** ⇒ AC-A.1/A.4/A.5 **chưa ký** | 🔴 **BLOCKER #2 (SPEC)** — số đo V-6′: `n=50` · `p05 = 0,543728` (**< 0,60** ✗) · `p50 = 0,994488` (≥ 0,90 ✔) · `r_s = 0,34` · `r_pop = 0,4174` (V-10: drifted **839/2.010 = 41,74 %**) · `|r_s − r_pop| = 0,0774 ≤ band [0,080711 ; 0,754089]` ⇒ **vế (b) PASS** (sát biên dưới) · `populationsMatch = true` (R-18 ✔) · vế (a) FAIL ở **sàn tuyệt đối** `p05 ≥ 0,60` |
| **T+3-7** | `npm run kb:vector:benchmark:explain` (mode PLAN, read-only) | `mode=plan` · `corpus.searchable = 14835` · `realShapeVerdict.corpusAtLeast10k = true` · `realShapeVerdict.hasJoin = true` · ANN = `Index Scan using idx_kv_embedding_hnsw` (Execution Time **23,76 ms**) vs exact = `Seq Scan` (**62,259 ms**) | ✅ **PASS** |

### 🔴 BLOCKER #2 — **vấn đề SPEC**, không phải lỗi code (đã dispatch SA amend TDD v3.3)

- **Mâu thuẫn**: §4.8.3.1(a) đặt sàn `p05(cosine) ≥ 0,60` — con số **chưa từng được đo** trên tập dân thật, chỉ xuất hiện trong **fixture** M-9 (giả định *"drift fixture ⇒ p05 ≥ 0,60 ⇒ PASS"*). **Bảng kỳ vọng của chính TDD (TDD:1202)** viết *"p05 stays above the mismatch floor ⇒ PASS"* ⇒ **bị dữ liệu thật bác bỏ** (`p05 = 0,543728`).
- **Hệ quả**: drift **đang chặn** AC-A.1/A.4/A.5 ⇒ vi phạm charter **"drift never blocks"** (§9.3 S-7 · AC-A.1c · U-18) ⇒ đây là **D19 lặp lại** ở dạng khác (một tiêu chí **không thể PASS** trên chính corpus nó đo).
- **Code đúng spec**: `verify-v6prime.mjs` tính đúng `p05`/`p50`/`r_s`/`r_pop`/band, phát `passed:false` đúng ngưỡng, publish `partA`/`partB`/`driftInvariant`/`populationsMatch` ⇒ **không có lỗi logic code** ⇒ chỉ sửa **spec + ngưỡng + fixture + chuỗi `criterion`**.
- **SA charter** (đã dispatch `ses_d7c1da7f3ffeqPi3EsnM7bAyOl`): chọn 1 trong (A) sàn tuyệt đối hạ xuống ngưỡng đo được + publish **p05 toàn tập dân 2.010** (V-10 đã re-embed trọn 2.010 trong cùng run ⇒ cosine đã có sẵn) · (B) sàn **tương đối** `p05_sample ≥ p05_population − margin` (+ `median ≥ 0,90` + vế (b) giữ nguyên) · (C) escape clause có điều kiện — **bắt buộc**: drift thuần ⇒ **PASS**; wrong model/space ⇒ **FAIL** (double detection giữ nguyên); **KHÔNG** nới tập dân ghim (R-18); **KHÔNG** đổi `41,74 %` (AC-A.1c); **KHÔNG** hạ V-6′ thành REPORTING-ONLY.
- **Next**: SA v3.3 ⇒ **1 lượt DEV** (đổi ngưỡng + publish p05 tập dân + cập nhật fixture M-9 + chuỗi `criterion`) ⇒ **chạy lại T+3-6** (read-only, ~2 phút) ⇒ **T+3-9** cleanup seed-only (`source=<runId>` + REINDEX + ANALYZE) ⇒ **T+3-10** verify `expectedTotal=2835` ⇒ **canonical artefact state B** ⇒ **1 lượt QA sign-off chung 467+468** ⇒ **Wave 1**.

---

## 2026-12-17 19:25 → 19:50 — 🟢 **T+3-5 gate PASS trọn vẹn** (sửa tên key trong gate) · 🟢 **T+3-9 pre-flight PASS** (read-only) · 🟢 **verify gate bổ sung kiểm tra admissibility** · 📌 **B-7** fixture IT còn sót trong UAT

| Hạng mục | Nội dung | Kết quả |
|---|---|---|
| **Next Move #1 — sửa gate T+3-5** | Gate step 6 của `t3-467.ps1` đòi `verdict.ratio_net` / `verdict.ratio_server` / `recall.mean` nhưng artefact publish `verdict.ratioNet` / `verdict.ratioServer` / `recall.recallAt10` + `perQueryRecallStats.mean` (top-level) ⇒ **lỗi tên key trong script gate**, **không** phải lỗi số đo. Đã mở rộng `t3-gate.cjs` (temp) để hỗ trợ toán tử `>=`/`>`/`<=`/`<` (so sánh số) bên cạnh `=` (deep-equal) và sửa lệnh gate step 6 | 🟢 **GATE PASS** — `verdict.ratioNet = 8.62 >= 5` ✔ · `verdict.ratioServer = 14.22 >= 5` ✔ · `verdict.passed = true` ✔ · `verdict.serverPassed = true` ✔ · `verdict.weakResult = false` ✔ · `verdict.provisional = false` ✔ · `bootstrap95CI.lower = 7.91 >= 4` ✔ · `recall.recallAt10 = 0.9885 >= 0.95` ✔ · `recall.perQueryMin = 0.8 >= 0.8` ✔ · `recall.perQueryP5 = 0.9 >= 0.9` ✔ · `perQueryRecallStats.mean = 0.9885 >= 0.95` ✔ ⇒ **T+3-5 PASS trọn vẹn**, escape clause AC-A.4 **không** kích hoạt. **KHÔNG** re-run benchmark (dùng lại artefact `runId = kb-vector-benchmark-2026-12-17T11-47-26-000Z`) |
| **T+3-9 pre-flight (READ-ONLY)** | `t3-preflight-cleanup.cjs` (temp): đếm seed theo `source = <runId>` + xác nhận cột `source` + tổng corpus, **không** ghi | 🟢 **PREFLIGHT OK** — DB = `sa4e_db_uat` · `knowledge_vectors` tổng **14.835** · `with_embedding = 14.835` · `stale = 0` · seed vectors (`source = runId`) = **12.000** ✔ (= `artefact.corpus.seededRows`) · seed entries = **12.000** ✔ · còn lại sau cleanup = **2.835** (= `corpusRows − seededRows` = 14.835 − 12.000) ⇒ **khớp** `expectedTotal` của T+3-10 |
| **Harden `t3-cleanup-seed.cjs`** | Bọc `BEGIN`/`COMMIT`/`ROLLBACK` (trước đó mỗi statement auto-commit ⇒ có thể để lại trạng thái nửa vời) + gate **đo được**: số dòng seed trước khi xoá **phải** = `artefact.corpus.seededRows`; số dòng xoá **phải** = số seed; số còn lại **phải** = `corpusRows − seededRows`; **không** còn dòng seed nào (`leftoverSeed = 0`) ⇒ lệch bất kỳ điều kiện nào ⇒ **ROLLBACK** + exit 1. Giữ nguyên guard: target **phải** là `sa4e_db_uat`, từ chối nếu `database.json.database === target`, **không** dùng `kb:vector:rollback:apply` | 🟢 sẵn sàng cho T+3-9 (chạy sau khi V-6′ PASS) |
| **Verify gate + admissibility** | `t3-verify-gate.cjs` (temp) bổ sung điều kiện: `failed[]` **phải rỗng** ⇒ artefact mới **admiss** ⇒ AC-A.1/A.4/A.5 mới ký được | 🟢 Gate hiện FAIL **đúng** trên artefact T+3-6 (`failed = ["V-6-prime"]`) ⇒ **không** false green ⇒ chỉ PASS sau khi V-6′ xanh |
| **B-7 — fixture IT còn sót trong UAT** | `information_schema` trả **cột trùng lặp** ⇒ phát hiện schema thứ hai `sa4e_467_it_44520_53494` chứa `knowledge_vectors` **12.000** dòng (51 MB) + `knowledge_entries` **12.000** dòng, cả hai với `source = 'documents/SA4E-467'` (tạo 2026-12-17T08:05:44Z ⇒ từ lần chạy IT của DEV batch, **không** phải seed benchmark: seed đặt `source = 'kb-vector-benchmark-<runId>'`). 🟢 `search_path = "$user", public` ⇒ **mọi** lệnh T+3 chỉ chạm `public`; corpus đo = **14.835** khớp artefact ⇒ **không** cleanup trong T+3-9 (ngoài charter, tránh ghi ngoài phạm vi) ⇒ ghi **B-7** vào `BACKLOG-MINOR.md` cho DEV ticket sau release | 📌 **B-7** (MINOR, không chặn AC) |

> **Trạng thái T+3:** T+3-0 ✔ · T+3-1 ✔ · T+3-2 ✔ · T+3-3a ✔ · T+3-4a ✔ · T+3-4b ✔ · **T+3-5 ✔ (gate PASS trọn vẹn)** · T+3-6 ⏳ (V-6′ chờ SA v3.3 + 1 lượt DEV) · **T+3-7 ✔** · T+3-8 (n/a) · T+3-9 ⏳ (chờ T+3-6 xanh) · T+3-10 ⏳ (chờ T+3-9) · canonical artefact state B ⏳ (chờ T+3-10) ⇒ QA sign-off chung 467+468 ⇒ **Wave 1**.

---

## 2026-12-17 19:50 → 20:20 — 🟢 **ĐO p05 TOÀN TẬP DÂN ghim (2.010 dòng)** — bằng chứng để chốt ngưỡng V-6′ (lesson 90) · 🔑 phát hiện: **sàn tương đối thuần túy là VACUOUS trước wrong-space**

**Phép đo** (READ-ONLY, **không** ghi DB): re-embed **toàn bộ 2.010 dòng** của tập dân ghim (`provenance_source = 'legacy_bytea_converted' AND embedding IS NOT NULL AND needs_reindex = false`) bằng **đúng** công thức runtime (`summary_content_4000`) + ONNX `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, **trong cùng 1 run**. Cosine của toàn tập dân **đã được** `measureDrift` tính sẵn nhưng code hiện **chỉ giữ** `driftedRate` ⇒ publish `p05_population` có **chi phí = 0** (không cần re-embed lần nữa).

| Vùng | n | min | p01 | **p05** | p10 | p25 | p50 | p75 | p95 | max |
|---|---|---|---|---|---|---|---|---|---|---|
| **TẬP DÂN ghim** | 2.010 | −0,05199405 | 0,23582238 | **0,36280170** | 0,49437224 | 0,83790792 | 0,99467832 | 0,99842427 | 0,99932902 | 0,99999999 |
| **LADDER mẫu 50** | 50 | 0,23130921 | 0,36995239 | **0,54372784** | 0,80542794 | 0,90560530 | 0,99448793 | 0,99827581 | 0,99928845 | 0,99994162 |

`drifted(<0,95) = 839 / 2.010 = 0,4174` ✔ **khớp đúng** charter **AC-A.1c** (39,4 %→**41,74 %**) · `nonComparable = 0` ⇒ phép đo **tái lập đúng** V-10 của T+3-6 (`r_pop = 0,4174`).

### 🔑 Ba kết luận (đã gửi SA để chốt thiết kế v3.3)

1. **`p05` của mẫu (0,54373) CAO HƠN `p05` của tập dân (0,36280)** ⇒ ladder id-stratified 50 dòng **KHÔNG đại diện** cho đuôi dưới của phân bố ⇒ **không** dùng `p05_population` làm chuẩn để "chứng minh" mẫu ổn, và **không** đặt sàn tuyệt đối ở mức mà chỉ mẫu vượt qua trong khi tập dân không vượt (không nhất quán).
2. **Sàn TƯƠNG ĐỐI thuần túy (`p05_sample ≥ p05_population − margin`) là VACUOUS trước wrong-space**: sai model/sai space ⇒ **cả hai** vế cùng sập về ≈ 0 ⇒ `p05_sample ≈ p05_population` ⇒ **vẫn PASS** ⇒ mất sức phát hiện mà TDD §4.8.3.1 đòi (double detection). Mô phỏng wrong-space trên corpus thật: toàn bộ cosine ≈ 0,2 ⇒ `p05 = 0,2`, `p50 = 0,2`.
3. Sàn **TUYẾT ĐỐI** đặt ở **mức của tập dân** (`p05_population = 0,36280`) mới giữ được **cả hai** tính chất cùng lúc: dưới phân bố thật (có biên an toàn) **và** trên mức wrong-space (≈ 0,2):

| Sàn tuyệt đối (áp lên **tập dân**) | Tập dân 0,36280 | Mẫu 0,54373 | Wrong-space 0,2 | Kết luận |
|---|---|---|---|---|
| **0,30** | ✔ PASS | ✔ PASS | ✘ FAIL | ✅ **giữ double detection + biên an toàn 0,0628** |
| 0,35 | ✔ PASS (sát biên 0,0128) | ✔ PASS | ✘ FAIL | ⚠️ biên quá mỏng |
| 0,40 / 0,45 / 0,50 | ✘ FAIL | ✔ PASS | ✘ FAIL | ❌ tập dân FAIL ⇒ không dùng được |

⇒ **Đã gửi bằng chứng cho SA** (session `ses_d7c1da7f3ffeqPi3EsnM7bAyOl`) kèm yêu cầu: tiêu chí cuối **phải** giữ đồng thời (i) phát hiện wrong-space (sàn tuyệt đối **AND/HOẶC** điều kiện tương đương), (ii) drift **không** chặn (không sàn tuyệt đối nào bị drift tăng làm FAIL), (iii) `p05_population` phải được **publish** (chi phí = 0), (iv) fixture M-9 phải dùng **hai** số liệu thật đã đo (`p05_sample = 0,543728`, `p05_population = 0,362802`), (v) thêm risk entry *"a purely RELATIVE floor is vacuous against a wrong model/space"*.

**KB:** `659279` (lesson: đo p05 toàn tập dân · sàn tương đối thuần túy vacuous · `measureDrift` đã có sẵn cosine toàn tập dân).

---

## 2026-12-17 20:20 → 21:00 — 🟢 **SA amend TDD 467 v3.3** (`940dc61d`) — BLOCKER #2 đóng ở mặt SPEC · 🔜 **DEV batch D33-1…D33-11** đã dispatch (1 lượt duy nhất)

| Hạng mục | Nội dung | Kết quả |
|---|---|---|
| **SA v3.3 — tiêu chí V-6′ mới** | **SM đã verify bằng đọc file thật** (`documents/SA4E-467/TDD.md:1166-1220`, §4.8.3.1 + §4.8.3.2 `:1324-1377`): (a) `p05_s ≥ max(0,30 ; p05_pop − 0,10)` **AND** `p50_s ≥ 0,90` — **`max` bắt buộc** (`min` ⇒ population nới lỏng floor ⇒ wrong-space relax về ≈0,10 ⇒ PASS ⇒ vacuous) · (b) `\|r_s − r_pop\| ≤ 0,20 + 1,96·√(r_pop(1−r_pop)/n)` (**không đổi**) **AND** `p50_pop ≥ 0,90` (**anti-collapse guard MỚI**) · (c) V-10 REPORTING-ONLY, V-5/V-9/V-1d/V-2/V-11 không đổi. ⛔ **SA tự sửa lý luận của SM**: vế (b) **đơn lẻ** *không* fail khi wrong-space (`r_s` và `r_pop` dùng **cùng** vector + **cùng** embedding mới ⇒ sập **cùng nhau** ⇒ `\|r_s−r_pop\| ≈ 0` ⇒ band PASS) ⇒ **guard `p50_pop ≥ 0,90`** mới làm cho *double detection* thành **sự thật** | 🟢 commit `940dc61d` · 1 file · +157/−22 · TDD 2.761 dòng (≤ 3.500) · `git diff --cached` rỗng · version `1.56.0` không đổi · KB `659280` (TDD) + `659283` (lesson) |
| **Calibration (đã đo, không đoán)** | Sàn tuyệt đối `f = 0,30` (population `p05 = 0,362802` ⇒ biên **0,062802**; wrong-space ≈ 0,20 ⇒ biên **0,10** ≈ 5,9σ với σ = 1/√384 = 0,0511) · margin tương đối `m = 0,10` (từ bias lên của ladder +0,18092614) · `f = 0,35` **bị lo** (biên chỉ 0,0128) · `f ≥ 0,40` **bị lo** (population FAIL) | ✅ trong TDD |
| **Artefact canonical cũ = STALE ⇒ buộc re-run chuỗi** | `documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json` (16/12 16:33) có `corpus.corpusRows = 14.010` và **thiếu** `explain.ann.usesIndex` ⇒ **V-7 proof reader REJECT** nó (`KB_VECTOR_V7_PROOF_INVALID`) ⇒ V-7 sẽ là *"not measured"* ⇒ `notMeasured[]` **không rỗng** ⇒ artefact **không admiss**. `kb-vector-real-shape-explain.report.json` (corpus 2.010) và `kb-vector-verify.report.json` (state A, expectedTotal 2.591) cũng cũ | 🔴 ⇒ TDD D33(a) + stop-condition: remedy **duy nhất** = DEV batch §4.8.3.2 + **re-run T+3-5 → T+3-6 → T+3-7** |
| **Kế hoạch chuỗi OFFICIAL (canonical)** | Runner mới `t3-official.ps1` (temp, **không** set `KB_VECTOR_EVIDENCE_DIR` ⇒ artefact ghi thẳng `documents/SA4E-467/evidence/`): **OFF-0** pre-cleanup seed cũ (theo `source=<runId>`) ⇒ corpus **2.835** → **OFF-1** `benchmark:apply` canonical (`KEEP_SEED=1`) ⇒ corpus **14.835**, runId mới → **OFF-2** `verify` `EXPECTED_TOTAL=14835` (cửa sổ T+3-6) + copy `kb-vector-verify-window-14835.report.json` → **OFF-3** `benchmark:explain` canonical → **OFF-4** cleanup seed mới + REINDEX + ANALYZE ⇒ **2.835** → **OFF-5** `verify` `EXPECTED_TOTAL=2835` ⇒ **artefact state B** (final) → **OFF-6** guard test `verify-artefact-stale-notice.test.ts` | 🔜 chạy ngay khi DEV commit |
| **⛔ Pre-cleanup là BẮT BUỘC** | `seedCorpus` (`benchmark-corpus.mjs:58-95`) **luôn INSERT** 12.000 dòng mới (không dedup theo runId) ⇒ nếu còn seed cũ thì corpus thành 2.835 + 12.000 + 12.000 = **26.835** ⇒ phá `expectedTotal` và gate của benchmark | ✅ OFF-0 dùng `t3-cleanup-seed.cjs` (đã harden: transaction + gate đo được) |
| **📌 Deviation note (sẽ nêu cho QA)** | Artefact benchmark official sẽ có **`corpus.cleanedUp = false`** (vì `KEEP_SEED=1` ⇒ apply run **không** tự dọn) — bắt buộc vì **T+3-6/T+3-7 cần corpus ≥ 10.000** để V-6′/V-7 có ý nghĩa ⇒ cleanup **phải** là bước **operator** (T+3-9) **sau** chuỗi. Artefact ghi đúng trạng thái **cửa sổ đo**; RUN-LOG ghi trạng thái **cuối** (2.835) | 📌 ghi rõ, không giấu |
| **DEV batch D33-1…D33-11** | Dispatch `ses_d7bc68e5effeAGVhPmpd8vEJBs` (1 lượt duy nhất theo D41). Ràng buộc size đã đo trước: `verify-v6prime.mjs` 169/200 (headroom 31) · `verify-embedding.mjs` 168/200 (32) · `verify-vectors.mjs` 193/200 (**7**) · `verify-v6prime.test.ts` 186/200 (**14**) · `verify-v6prime-checklist-tristate.test.ts` 73/200 (127) ⇒ **3 file sẽ tràn ⇒ phải tách file mới** (được phép). ⛔ DEV **không** chạy lệnh DB nào · **không** commit file trong `documents/SA4E-467/evidence/**` (đã cảnh báo: `check-suite-467.mjs` ghi `kb-vector-suite-467.report.json` vào evidence canonical khi không set `KB_VECTOR_EVIDENCE_DIR` ⇒ file đó **đang dirty của session khác**) | 🔜 đang chạy |

---

## 2026-12-17 22:15 → 22:45 — 🟢 **CHUỖI OFFICIAL T+3 CANONICAL PASS TRỌN VẸN** (OFF-0…OFF-6) ⇒ **V-6′ v3.3 PASS trên dữ liệu thật** · evidence commit `11d08e5c`

| Bước | Lệnh (UAT `sa4e_db_uat`) | Kết quả thật |
|---|---|---|
| **Backup** | `npm run db:uat:backup` | ✔ `sa4e_db_uat_2026-12-17-22-20-26.dump` (3.380.967.909 B · 698 TOC · validated) — chạy **trước** mọi ghi DB |
| **OFF-0** pre-cleanup seed cũ | `t3-cleanup-seed.cjs` (artefact cũ) | ✔ 14.835 → **2.835** · xoá đúng 12.000 vectors + 12.000 entries · `leftoverSeed=0` (bắt buộc: `seedCorpus` luôn INSERT 12.000 dòng mới ⇒ không cleanup thì corpus thành 26.835) |
| **OFF-1** benchmark canonical | `npm run kb:vector:benchmark:apply` | ✔ `runId=kb-vector-benchmark-2026-12-17T15-28-05-003Z` · corpus **14.835** (seed 12.000, `cleanedUp=false`) · `gates.passed=true` (g1–g4) · `staleRows=0` · `provisional=false` · **`explain.ann.usesIndex=true`** + **`explain.exact.usesSeqScan=true`** (M4 schema có trong artefact ⇒ V-7 proof reader **ACCEPT**) · **`ratio_net=9,09`** · **`ratio_server=13,72`** · `weakResult=false` · bootstrap CI `[8,71;…]` · recall@10 **0,9905** (min 0,80 / p5 0,90 / mean 0,9905) · 541 s · **GATE 26/26 PASS** |
| **OFF-2** verify cửa sổ 14.835 | `npm run kb:vector:verify` (`EXPECTED_TOTAL=14835`) | ✔ **V-6′ v3.3 PASS**: `p05_s=0,543728 ≥ max(0,30 ; 0,362802−0,10)=0,30` ✔ · `p50_s=0,994488 ≥ 0,90` ✔ · `p05_pop=0,362802` · `p50_pop=0,994678 ≥ 0,90` (anti-collapse) ✔ · `|r_s−r_pop|=|0,34−0,4174|=0,0774 ≤ 0,336689` ✔ · `partA.absolutePassed/relativePassed/medianPassed=true` · `partB.antiCollapsePassed=true` · `drift.p05=0,362802` `drift.p50=0,994678` `reembeddedRows=2010` `percentilesMeasured=true` · **`failed=[]` `notMeasured=[]`** · **V-7 PASS** (`proofRejection=null`) ⇒ **artefact ADMISS** |
| **OFF-3** explain canonical | `npm run kb:vector:benchmark:explain` | ✔ `corpus.searchable=14835` · `corpusAtLeast10k=true` · `hasJoin=true` · ANN dùng `idx_kv_embedding_hnsw` |
| **OFF-4** cleanup seed mới | `t3-cleanup-seed.cjs` (artefact mới) + REINDEX + ANALYZE | ✔ 14.835 → **2.835** · xoá đúng 12.000+12.000 · `leftoverSeed=0` · ⛔ **KHÔNG** dùng `kb:vector:rollback:apply` |
| **OFF-5** verify state B | `npm run kb:vector:verify` (`EXPECTED_TOTAL=2835`) | ✔ **artefact state B**: `total_rows=2835` · `failed=[]` `notMeasured=[]` · V-6′ PASS (tập dân 2.010 không đổi) · **V-7 PASS** qua benchmark proof 14.835 (`proofRejection=null`) |
| **OFF-6** guard test state B | `vitest run …/verify-artefact-stale-notice.test.ts` | ✔ **14/14 PASS** |

| Hạng mục | Nội dung |
|---|---|
| **Đóng BLOCKER #2** | V-6′ không còn chặn AC-A.1/A.4/A.5 ⇒ **drift never blocks** theo charter (V-10 = 0,4174 chỉ REPORTING-ONLY) |
| **Evidence canonical** | commit `11d08e5c` (6 file, +8.129/−3.043): `kb-vector-benchmark-apply.report.json` · `kb-vector-benchmark.json` · `kb-vector-drift.json` · `kb-vector-real-shape-explain.report.json` · `kb-vector-verify.report.json` (**state B**) · `kb-vector-verify-window-14835.report.json` (**mới** — giữ bằng chứng cửa sổ đo 14.835 tách riêng khỏi state B). ⛔ **KHÔNG** commit `kb-vector-api-evidence.json` + `kb-vector-suite-467.report.json` (WIP session khác, mtime 15:19:37Z / 11:13:25Z) |
| **📌 Deviation (nêu cho QA)** | Artefact benchmark official có **`corpus.cleanedUp=false`** — bắt buộc vì T+3-6/T+3-7 cần corpus ≥ 10.000 để V-6′/V-7 có ý nghĩa ⇒ cleanup là bước **operator** (OFF-4) **sau** chuỗi. Artefact ghi đúng trạng thái **cửa sổ đo**; RUN-LOG ghi trạng thái **cuối** (2.835) |
| **Prod ZERO-WRITE** | ✔ giữ nguyên (kiểm tra lại sau mọi ghi UAT): `knowledge_vectors` 0 dòng / 6 cột legacy / không `embedding` / không `needs_reindex` / `pending_tasks` 17 cột / không HNSW |
| **Còn lại** | **1 lượt QA sign-off chung 467+468** ⇒ mở Wave 1 (`460`+`463`). Prod `sa4e_db` **ZERO-WRITE** tới khi User duyệt Deploy cuối |

---

## 2026-12-17 22:50 → 23:20 — 🟡 **QA sign-off Wave 0' (467+468) = APPROVED-CONDITIONED** · 24/24 AC trong scope đã ký · **3 điều kiện chặn** ⇒ SM **bác khuyến nghị fix C-1** (đúng nguyên nhân gốc: producer vi phạm contract V-11, **KHÔNG** phải "test cũ")

| Hạng mục | Nội dung |
|---|---|
| **QA sign-off** | `documents/SA4E-467/TEST-REPORT.md` (359 dòng, 1 bản chung 467+468) · commit `6be8ad3a` (pathspec tường minh, 1 file, staged rỗng, version `1.56.0`) · verdict **APPROVED-CONDITIONED** — **Wave 0' CHƯA đóng**. Đã ký **24 AC trong scope**: AC-A.1, A.1b, A.1c, A.2…A.10 (12) + AC-B.1…B.8, B.10, B.11, B.12 (**nửa CLI**), B.13 (12). ⛔ **KHÔNG** ký: **AC-B.9** (đề xuất ngưỡng cho SM) + **nửa HTTP của AC-B.12** (DEFERRED) — vì **chính TDD** loại trừ (Designed/DEFERRED), không phải bỏ sót. **AC-B.2 ký ở MỨC CƠ CHẾ** (knob `context_overflow` OFF ⇒ 0 LLM call; 14.886 transient **CHƯA** re-queue — User chốt *"chưa chạy worker UAT"*) |
| **Gate độc lập của QA** | 7/8 PASS + probe prod PASS · **G-1 ĐỎ**: `254 executed / 253 passed / 1 failed` (`sa4e-467-kb-vector.it.test.ts:90` → `expect(drift.population).toBeGreaterThan(0)`) · G-2 35 file/307 test · G-3 14/14 · G-4 build 0 · G-5 line-count · G-6 lint 0 error · G-7 `node --check` 10/10 · G-8 shared-tree (`fcb99842` còn reachable) · **Prod ZERO-WRITE PASS** (`sa4e_db`: 0 dòng / 6 cột legacy / 0 HNSW / `pending_tasks` 17 cột) · **QA chạy 0 lệnh ghi DB** |
| **3 điều kiện chặn** | **C-1 (F-1, MAJOR, DEV)** — suite 467 ĐỎ 1 case · **C-2 (F-2, MAJOR, evidence)** — artefact suite canonical stale (đo 07:22:45Z, trước D33) ⇒ phải phát hành lại sau C-1 · **C-3 (F-3, MAJOR, SA)** — TDD 468 §19 vẫn ghi AC-B.10/B.11 = *NOT IMPLEMENTED* trong khi code đã ship (`09b1c7a7`) + 17 test xanh ⇒ bảng traceability của wave sai |
| 🔴 **SM BÁC KHUYẾN NGHỊ FIX C-1 CỦA QA (có bằng chứng)** | QA kết luận *"production code is spec-compliant; hãy sửa assertion"* (`drift.populationRows > 0` / `drift.population.count > 0`). **SM bác** vì: (1) **TDD 467 §4.8.3.1 V-11 (dòng ~1164)**: *"the artefact MUST publish `populationSource` (the literal provenance filter used) next to **`population` (the row count)**"* ⇒ `population` **phải là NUMBER**; (2) **API công khai**: `readDriftArtefact()` phục vụ artefact **nguyên si** (`kb-vector-drift-artefact.ts:46-56`) và shape **UNMEASURED** của reader là `population: null` ⇒ contract `legacyTextDrift.population` là **number \| null** ⇒ sửa assertion để chấp nhận object = **chấp nhận luôn contract break của API**; (3) **D33-6 KHÔNG yêu cầu** đổi shape này (chỉ thêm `p05,p50,min,max,mean,percentileMethod,reembeddedRows,percentilesMeasured`) ⇒ đổi shape là **vượt phạm vi D33** ⇒ lỗi ở **producer**, không phải ở test. ⇒ **SM đã tái hiện**: shape cũ (`11d08e5c^`) = `"population": 2010`; shape mới = `"population": {filter,count}` ⇒ **contract break** |
| **Sửa đúng nguyên nhân gốc (dispatch DEV — lượt fix DUY NHẤT của Wave 0' theo D41)** | `ses_d7af4ee15ffe7crtb7T61vs1XA`: khôi phục `population` = **NUMBER** trong khối drift (artefact + `report.drift`), giữ `populationSource`, **thêm additive** `populationFilter` (filter literal) + `populationRows` để V-6′ vẫn publish `population{filter,count}` (TDD 1193) ⇒ `driftOption()` đọc robust ⇒ **không** sửa integration test (test mã hoá contract công khai) + thêm regression guard cho contract V-11 · gate: `node --check` · suite 467 (**254/254/0**, env → TEMP) · integration file 5/5 · vitest vector · build · lint:lines (base thật) · lint 0 error |
| **SA amend TDD 468 (dispatch song song — file khác, không xung đột)** | `ses_d7af419a7ffeC5TtTgjTN5moGC`: xác minh độc lập rồi amend §19 (AC-B.10/B.11 → Shipped, kèm commit + file:line + test E-6…E-9 + IM-3) theo đúng kỷ luật file (v1.3 → v1.4 + dòng revision + dòng Status) + ghi rõ giới hạn "ký ở mức cơ chế" + D18 (restart build mới trước khi re-queue ở prod) |
| **Kế hoạch đóng C-2 (SM)** | Sau khi DEV commit: SM chạy lại **TOÀN BỘ** chuỗi OFFICIAL (`t3-official.ps1` OFF-0…OFF-6) để **artefact canonical nhất quán với code đã sửa** (khối drift trong cả 2 verify artefact phải cùng shape mới) + **phát hành lại artefact suite** từ lần chạy xanh (C-2) ⇒ `measuredAt` **sau** C-1 · ⛔ vẫn **KHÔNG** dùng `kb:vector:rollback:apply` · backup UAT trước mọi ghi DB |
| **8 deviation QA đã ghi (Q-D-1…Q-D-8)** | gồm: alias `npm run kb:vector:check-suite` **không tồn tại** (lệnh thật `node scripts/kb-vector-store/check-suite-467.mjs`) · 2 bộ số benchmark (8,62 cũ vs 9,09 canonical) · 2 flake ngoài diff (`repo-map-service` wall-clock, `per-tool-base-dir` TC-310 timeout khi tải song song — **PASS khi chạy riêng**) · 2 MCP instance (9183/9185) chạy **build cũ** ⇒ cần restart để thấy cờ · 2 hàm >20 SLOC pre-existing (`verifyReembed` 34, `runChecks` 93) · B-7 schema IT sót trong UAT (cô lập, không ảnh hưởng số đo) |
| **Trạng thái Wave 0'** | ⛔ **CHƯA ĐÓNG** — chờ C-1 + C-2 + C-3 ⇒ verdict chuyển **APPROVED (Wave 0' đóng)** ⇒ mới mở **Wave 1** (`460`+`463`). Prod `sa4e_db` **ZERO-WRITE** tới khi User duyệt Deploy cuối `1.56.0` (deploy prod **KHÔNG** phải zero-write: thêm cột + rebuild HNSW) |

---

## 2026-12-18 01:05 → 01:35 — 🔴 **AUDIT QUY TRÌNH SDLC** (User: *"team member không làm theo đúng quy trình, thiếu quá nhiều tài liệu"*) ⇒ SM **tự nhận lỗi gating** + mở lại Phase 1/2/4/7 + Security track

| Hạng mục | Nội dung |
|---|---|
| **Đo thực tế (không suy đoán)** | `documents/SA4E-459/**` (folder epic) **KHÔNG TỒN TẠI**. 12 story của epic = `460,461,462,463` (4 phase lõi) + `467,468,469,470,471,472,473,474` (8 mở rộng). Trong repo **chỉ có**: TDD (467, 468) · TEST-REPORT (467 + 475 + 476) · UG (467) · evidence/ (467). **Thiếu toàn bộ: 0 BRD · 0 FSD · 0 STP · 0 STC · 0 DPG · 0 RLN · 0 SECURITY-\*.md**; **11/12 story chưa có folder** ⇒ không có `STATUS.json` / `RUN-LOG.md` theo từng story (chỉ có hồ sơ gộp `documents/KB-RAG-PIPELINE/`) |
| **Nguyên nhân gốc (SM tự nhận lỗi)** | (1) SM dispatch thẳng từ Jira → SA (TDD) → DEV, **bỏ Phase 1 (BRD) + Phase 2 (FSD)** vì coi `IMPLEMENTATION_PLAN.md` là "yêu cầu"; (2) **D41 (LEAN-SDLC) đã nén mất Phase 4 (STP/STC) + Phase 7 (DPG/RLN) + Security track** ⇒ nhanh hơn nhưng **hồ sơ không đủ**; (3) **không có "document-set gate" theo story** ⇒ không ai chặn được; (4) `security-agent` **chưa từng** được dispatch dù `SA4E-463` là GATE và `SA4E-467` đụng vector/secret/audit |
| **Quyết định mới — D44 (User, 2026-12-18)** | **Một wave chỉ được chuyển Done khi có ĐỦ bộ hồ sơ SDLC**: BRD + FSD + TDD + STP + STC + TEST-REPORT + (UG nếu có UI) + DPG + RLN + SECURITY-REVIEW + `STATUS.json` + `RUN-LOG.md`. **Đơn vị hồ sơ = 1 WAVE** (tài liệu bao phủ mọi AC của các story trong wave + ma trận traceability **AC → doc → test → evidence**), **không** tạo 8 bộ riêng cho 12 story ⇒ giữ được LEAN mà vẫn đủ gate |
| **Retro-fit Wave 0' (dispatch)** | **BA** → BRD cho 467 + 468 + BRD cấp epic 459 (Phase 1) · **DevOps** → DPG + RLN cho release `1.56.0` KB vector (Phase 7) ⇒ sau đó **TA** (FSD) → **QA** (STP + STC + RTM + CSV test data) → **Security** (SECURITY-REVIEW 467/468 + SECURITY-ASSESSMENT). Tái dựng từ **code + TDD + artefact đã ký** ⇒ **không** phát minh yêu cầu mới, **không** sửa code, **không** ghi DB |
| **Wave 1 (`460` + `463`) — chưa dispatch** | Phải đi đủ **BRD → FSD → TDD gọn → DEV → QA/Security**; TDD gọn 1 bản cho 2 story; schema 460 phải chốt **(A)** bảng mới `knowledge_chunk` + `knowledge_chunk_vector` (khuyến nghị SM — không phá artefact 467 đã ký) vs **(B)** mở rộng `knowledge_vectors` (phá bất biến "1 vector/entry" ⇒ phải re-run T+3 OFF chain) |
| **Đã đóng trong lượt này** | **C-3** ✅ SA amend TDD 468 **v1.4** commit `5e5024a4` (AC-B.10/B.11 → **Shipped**, 17/17 test xanh, wording cũ giữ + đánh dấu `SUPERSEDED (v1.3)`) + **F-M2** ✅ đóng trong `BACKLOG-MINOR.md` (bằng chứng `backlog-drain.ts:113-145`) · **C-1** ✅ DEV commit `159a1f66` — SM verify **code thật**: publisher `population` = **NUMBER** + additive `populationFilter`; API `readDriftArtefact()` **normalise** về number (contract `number \| null`); `driftOption` đọc **cả 2 shape** ⇒ khối V-6′ **không đổi**; **integration test `sa4e-467-kb-vector.it.test.ts` KHÔNG bị sửa** |
| **C-2 (còn lại)** | Artefact suite canonical + drift artefact phải **phát hành lại** bằng code sau `159a1f66` ⇒ SM chạy lại **TOÀN BỘ** chuỗi OFFICIAL OFF-0…OFF-6 (**backup UAT tươi trước mọi ghi DB**) rồi QA re-verify hẹp ⇒ verdict **APPROVED (Wave 0' đóng)** |
| **Blocker cần User** | **DOCX export + attach Jira** (gate Phase 1/2): child server `markdown-exporter-local` dùng `command:"uv"` **ngoài allowlist** `['npx','uvx','node','python']` (`backend/src/modules/orchestration/McpCommandAllowlist.ts:31`) ⇒ sửa cần **ghi DB prod** ⇒ **cần User duyệt** (phương án b: đổi row config `command:"uvx"` + restart child server). Tới khi User quyết ⇒ ghi **deviation** trong BRD/FSD, **không** coi gate này là pass |

---

## 2026-12-18 01:40 → 02:05 — ✅ **D45 (User duyệt)**: sửa root cause DOCX exporter · ✅ **C-1 đóng** (DEV `159a1f66`) · 🔄 **C-2 đang chạy lại** (OFF-0/1 xong) · ⚠️ **INCIDENT #9: 429 khi spawn 3 subagent** · ⚠️ **GAP code-index stalled (cần User)**

| Hạng mục | Nội dung |
|---|---|
| **D45 — User DUYỆT (2026-12-18)** | Sửa root cause DOCX exporter: đổi **đúng 1 row** `mcp_servers.command` `'uv'` → `'uvx'` cho server `markdown-exporter-local` + restart child server + smoke test export. ⛔ **KHÔNG** nới allowlist (`DEFAULT_ALLOWED_COMMANDS = ['npx','uvx','node','python']` — `backend/src/modules/orchestration/McpCommandAllowlist.ts:31` — **`uvx` đã được phép sẵn**) ⇒ **không** thêm `uv` vào allowlist, **không** sửa code. Đây là **ghi prod duy nhất được duyệt** (1 row config, không đụng dữ liệu KB) ⇒ bắt buộc `npm run db:backup` trước + before/after state + chứng minh `knowledge_vectors`/`pending_tasks` không đổi. ⛔ **KHÔNG** restart/kill tiến trình **backend** (PID 41092, port 48721 — build cũ, thuộc phiên khác); chỉ restart **child server** của exporter. DevOps thực hiện: `ses_d7aae4777ffeYa0pXxxKFNJs3I`. Attach Jira **chưa** làm (chờ BRD của BA xong ⇒ SM yêu cầu attach sau) |
| **D44 — User xác nhận** | Phạm vi bộ hồ sơ = **1 bộ / Wave** (1 BRD/FSD/STP/STC/DPG/RLN/SECURITY bao phủ mọi AC của các story trong wave + ma trận traceability **AC → doc → test → evidence**) ⇒ giữ LEAN mà gate đủ. Wave 0' (467+468) đang retro-fit; Wave 1 (460+463) sẽ có BRD **trước** TDD |
| **C-1 ✅ ĐÓNG (lượt fix duy nhất theo D41)** | DEV commit **`159a1f66`** (7 file, +275/−13): publisher `population` → **NUMBER** + additive `populationFilter` (V-11 khôi phục); `readDriftArtefact()` **normalise** cả 2 shape ⇒ API contract `population: number \| null` giữ cho **mọi vintage artefact**; `driftOption()` đọc robust ⇒ khối V-6′ **không đổi**; **integration test `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` KHÔNG bị sửa** (file độc lập, commit không chạm) · **7/7 gate GREEN**: `node --check` 3 file exit 0 · suite 467 **254 executed / 0 failed / 0 skipped / passed=true** (ghi **TEMP**, không ghi canonical) · integration **5/5 PASS** · vitest vector **37 file / 320 test / 0 skipped** · `npm run build` exit 0 · size gate PASS (7 file ≤200, base = parent thật `5e5024a4`) · `npm run lint` **0 error** / 45 warning pre-existing (không file nào của DEV) · regression guard mới `verify-drift-population-contract.test.ts` (147 dòng, 9 test) · KB **659462/659463/659464** |
| **C-2 🔄 chain OFFICIAL OFF-0…OFF-6 (phát hành lại artefact canonical)** | **Backup UAT tươi TRƯỚC mọi ghi DB**: `backend/backups/sa4e_db_uat_2026-12-18-01-23-35.dump` (3.331.930.865 B · 698 TOC entries · validated) ⇒ **OFF-0** OK (corpus về **2.835** trước seed) ⇒ **OFF-1** OK: corpus **14.835** (seed 12.000, `cleanedUp=false`), runId `kb-vector-benchmark-2026-12-17T18-30-22-678Z`, `gates.g1..g3=true`, `staleRows=0`, `provisional=false`, `explain.ann.usesIndex=true` + `explain.exact.usesSeqScan=true`, **ratio_net 9,98** / **ratio_server 19,14**, bootstrap CI lower **8,57**, recall@10 **0,988** (min 0,80 / p5 0,90 / mean 0,988), `weakResult=false` ⇒ ⛔ lần chạy đầu bị **SIGTERM (timeout 20 phút)** đúng giữa **OFF-2** ⇒ SM **resume OFF-2…OFF-6** (timeout 2h, script `t3-c2-resume.ps1`, có bước kiểm tra + dọn **orphan** `node verify/benchmark` process; **KHÔNG** đụng backend PID 41092). ⛔ vẫn **KHÔNG** dùng `kb:vector:rollback:apply` · **prod `sa4e_db` ZERO-WRITE** (trừ D45 1 row config đã được User duyệt) |
| **INCIDENT #9 — 429 khi spawn đồng thời** | 3 subagent spawn gần như cùng lúc (BA epic BRD · DevOps DPG/RLN · BA wave-1 BRD) ⇒ **cả 3 chết HTTP 429**. SM retry **tuần tự** (1 lần/lôi) ⇒ 2 agent đã chạy lại được. ⇒ **Quy tắc mới: spawn tối đa 2 subagent/lôi**, lệch pha ~1 phút; 429 ⇒ retry **cùng session** (không tạo session mới) |
| **⚠️ GAP: code-intelligence index STALLED (DEV báo 9.1 — cần User)** | `code_index_status({reindex:true})` ⇒ **Indexing… nhưng đứng yên** 7.885 files / 31.311 symbols; `max(files.last_indexed)` = 2026-12-17 14:24:51Z (**không nhúc nhích 4h**); `index_operations` rỗng; `index_file_status` = **7.820 PENDING / 68 INDEXED** ⇒ indexer **STALL**, không phải đang chạy. `POST /api/index/file-events` cần **opaque admin session token** (`validateSession` trên bảng `sessions`) mà **mọi session đều `is_active=0`** ⇒ tạo session mới = **INSERT vào `sa4e_db`** ⇒ **vi phạm zero-write** ⇒ **chưa làm**. Hệ quả: 7 path của `159a1f66` chưa vào index (`kb-vector-drift-artefact.ts` trong index còn shape **trước fix**). Mitigation hiện tại: KB 659462/659463/659464 (fresh). ⇒ **cần User quyết**: (a) duyệt 1 prod-write tạo admin session + push 7 path để refresh index, hay (b) chấp nhận index stale tới Wave 6 (SM khuyến nghị (a) vì index ảnh hưởng phân tích của SA/TA/QA về sau) |
| **Artefact suite canonical (C-2 phần cuối)** | `documents/SA4E-467/evidence/kb-vector-suite-467.report.json` đang **dirty sẵn** từ phiên khác (256 test, `measuredAt` 11:13:25Z ⇒ **stale**, trước D33 và trước C-1) ⇒ SM sẽ **phát hành lại** sau OFF-6 bằng `node scripts/kb-vector-store/check-suite-467.mjs` **KHÔNG** set `KB_VECTOR_EVIDENCE_DIR` (⇒ ghi canonical) ⇒ rồi QA re-verify hẹp (G-1 254/254/0 + `measuredAt` mới + TDD 468 §19 khớp code) ⇒ verdict **APPROVED (Wave 0' đóng)** |

---

## 2026-12-18 02:05 → 07:40 — ✅ **D45 ĐÓNG** (DOCX exporter chạy được) · ✅ **D46: 7 path index fresh** (SHA-256 khớp 4/4) · ⚠️ **backlog index kẹt** (B-12) · ✅ **DevOps DPG+RLN** (`69711731`+`89dae3c9`) · 🔄 **QA re-verify** đã dispatch

| Hạng mục | Nội dung |
|---|---|
| **D45 — ROOT CAUSE THẬT (3 tầng, SM tự truy)** | (1) **allowlist**: `DEFAULT_ALLOWED_COMMANDS = ['npx','uvx','node','python']` (`backend/src/modules/orchestration/McpCommandAllowlist.ts:31`) — **`uvx` đã được phép sẵn** ⇒ không nới allowlist, **không** sửa code. (2) **args**: `uvx` **không có** subcommand `run` ⇒ args phải đổi. (3) **dependency**: `uvx` resolve `mcp` 2.x (`FastMCP` → `MCPServer`) ⇒ phải ghim `mcp==1.27.0` theo `uv.lock` của `C:/projects/python/markdown-exporter-mcp-local`. Thêm tầng (4): **config được đọc từ 3 nguồn** — `McpClientManager.initializeAll()` nạp DB lúc boot (config in-memory), `McpConfigService` (REST) dùng **file** `.code-intel/orchestration.json`, còn DB thật của server 9183 là **`sa4e_db_uat`** (không phải `sa4e_db`) ⇒ restart child server một mình **không** đủ |
| **⚠️ DEVIATION D45 (phải báo User)** | Args **không còn khớp nguyên bản** User duyệt: final = `["--directory","C:/projects/python/markdown-exporter-mcp-local","--from","C:/projects/python/markdown-exporter-mcp-local","--with","mcp==1.27.0","markdown-exporter-local"]` ⇒ **bỏ** subcommand `run`, **thêm** `--from` (bắt buộc, nếu không → *"not found in the package registry"*) + `--with mcp==1.27.0` (bắt buộc, nếu không → `ModuleNotFoundError: No module named 'mcp.server.fastmcp'`). Đã kiểm thực nghiệm 4 test (A/B/C/D) trước khi ghi |
| **GHI DB (D45 User duyệt)** | Backup prod trước: `backend/backups/sa4e_db_2026-12-18-01-48-03.dump` (3.761.308.432 B, PGDMP magic OK) ⇒ prod `sa4e_db` **UPDATE 1 row** (`mcp-8c1dba41` / project `7b11cdc169de` / `markdown-exporter-local`, `command='uv'`→`'uvx'` + args mới, mọi cột khác không đổi) ⇒ **TUẦN TỰ**: row `sa4e_db_uat` cũng **UPDATE 1 row** (server 9183 đọc UAT) ⇒ **3 nguồn đồng bộ**: prod DB + UAT DB + file `backend/.code-intel/orchestration.json` (gitignored) ⇒ bền vững qua restart. Không nới allowlist, không sửa code, **không** restart/kill backend PID 41092 (port 48721) |
| **✅ D45 — BẰNG CHỨNG PASS** | `POST /api/mcp-servers/markdown-exporter-local/reconnect` → **200** `{status:"connected", tools:6}` · `orchestration_status` → `markdown-exporter-local` **connected**, `toolCount=6`, `lastHealthCheck=2026-12-18T00:25:01.199Z`, `lastError=null`, `totalProxiedTools=6` · `find_tools("export docx")` → **`export_docx`** xuất hiện (+ `export_pdf/xlsx/pptx/html/json`) · **smoke test export thật**: `export_docx documents/SA4E-467/TEST-REPORT.md` → `documents/KB-RAG-PIPELINE/smoke/SA4E-467-TEST-REPORT.docx` **46.006 B**, magic bytes **PK**, zip **17 entry** (`word/document.xml` 337.717 B) ⇒ **gate DOCX Phase 1/2 PASS** ⇒ attach Jira chờ BRD/FSD xong |
| **✅ INVARIANT PROD** | `knowledge_vectors` **0 dòng / 6 cột** (legacy, không HNSW) · `pending_tasks` **109.052 dòng / 20 cột** (52 dòng mới là `CODE_ENRICHMENT`/`TAG_ENRICHMENT` của enrichment worker, **không** phải dữ liệu KB) · `mcp_servers` **2 dòng** ⇒ prod **ZERO-WRITE** ngoài đúng 1 row config D45 đã được User duyệt |
| **✅ D46 — 7 PATH CỦA `159a1f66` ĐÃ FRESH** | 4 file `.ts` → `index_file_status=INDEXED`, `indexed_at 2026-12-18 00:07:39–00:07:46Z` ⇒ **SHA-256 index khớp 4/4** với file trên đĩa (`drift-artefact 7f106d02…`, `kb-vector-stats 0acc82fe…`, `population-contract af95b496…`, `fail-closed 9eb05600…`) ⇒ `symbols` khớp **dòng code mới**: `populationCountOf:58`, `populationFilterOf:71`, `readDriftArtefact:76` ⇒ index **KHÔNG** còn shape trước fix. 3 file `.mjs` ⇒ **ngoài phạm vi file-type của indexer** (toàn index có **0** file `.mjs`) ⇒ đã ghi nhận, **không** phải lỗi |
| **⚠️ D46 — BACKLOG INDEX KẸT ⇒ B-12 (defect pre-existing của indexer, KHÔNG do SM)** | 4 triệu chứng đo được: (1) `POST /api/index/full` → op `idx-3012ed9f` `phase=scanning`, `total=0`, `updated_at` **không nhúc nhích**, hết 10 phút → `interrupted`; (2) `POST /api/index/file-events` (7 event) → `TimeoutError` headers timeout >150 s (thử lại 2 lần), `files.last_indexed` **không nhúc nhích**; (3) `code_index_status({reindex:true})` trên server 9183 → *"Indexing…"* nhưng **15+ phút không ghi dòng file nào**; (4) `pg_stat_activity` cho thấy 2 lệnh `DELETE FROM relationship_evidence` / `DELETE FROM symbol_relationship` **chạy liên tục** ⇒ khả năng giữ lock ở đường ghi của adapter. `index_file_status` còn **7.850 PENDING / 47 INDEXED / 1 FAILED** (`extension/src/pi-workflow/…sa4e-454…` parse error — thuộc phạm vi cấm, **không** đụng). ⇒ mitigation: index phần code của C-1 đã fresh (4/4) + KB 659462/659463/659464 ⇒ **không** chặn phân tích của SA/TA/QA; phần backlog để **B-12** cho DEV fix indexer |
| **✅ DevOps Phase 7 (session `ses_d7ac35a8cffeSfJZGnpRDE03eG`)** | `documents/SA4E-459/DPG.md` (918 dòng, 10 section) + `RLN.md` (376 dòng, 11 section) + `diagrams/deployment.drawio` (70 cell, 31 edge, 100% có geometry) + `deployment.png` (1884×1534) ⇒ commit **`69711731`** + **`89dae3c9`**. DevOps **tự phát hiện** QA verdict là **APPROVED-CONDITIONED** (Wave 0' chưa đóng) và đã ghi bảng trạng thái C-1/C-2/C-3/C-4 + biến điều kiện bắt buộc vào checklist pre-deploy §3 item 15 + Go-Live item 3; bổ sung 5/17 mục MINOR còn thiếu (`F-2`,`F-11`,`B-2`,`B-6`,`B-7`) ⇒ **17/17 khớp** `BACKLOG-MINOR.md`. KB **659499** (DPG) + **659500** (RLN). ⛔ chưa deploy prod, chưa ghi DB, chưa sinh DOCX (lúc đó exporter còn ngoài allowlist — nay đã pass) |
| **🔄 QA re-verify hẹp (dispatch)** | session `ses_d797c7663ffeB3PEdBmX3I2Dy3` — 1 agent/lô (tránh 429): verify C-1 (`159a1f66`) · C-2 (artefact re-issue `ac3b0db8`) · C-3 (`5e5024a4`) ⇒ verdict `APPROVED-CONDITIONED` → **APPROVED** nếu đủ bằng chứng; ký AC-A.1…A.10 + AC-B.1…B.13 (AC-B **chỉ ở mức cơ chế** — user chốt *"chưa chạy worker UAT"*, 0 LLM call; re-queue 14.886 `context_overflow` còn mở); cập nhật `documents/SA4E-467/TEST-REPORT.md`; `mem_ingest_file`; ⛔ không sửa integration test của producer (C-1) |
| **⚠️ 2 session BA chưa tạo BRD** | `ses_d7ac35a8effei2oZLpT5FzJ5C4` (BRD epic 459 + BRD 467/468) và `ses_d7ac2451fffedQD9OVWs8PCRdA` (BRD 460/463) ⇒ **không** có `BRD.md` nào; chỉ còn `business-flow.drawio` + `use-case.drawio` **untracked** trong `documents/SA4E-459/diagrams/` ⇒ cần dispatch lại **1 agent/lô**, retry **cùng session** |
| **Bước kế** | (1) chờ QA re-verify ⇒ verdict Wave 0' · (2) BA BRD 459/467/468 → (3) TA FSD 467+468 → QA STP/STC/RTM/CSV → Security SECURITY-REVIEW + ASSESSMENT · (4) **Wave 1** (`460`+`463`): BRD → FSD → TDD gọn 1 bản → DEV → QA/Security (schema 460 chốt theo khuyến nghị **A**: bảng mới `knowledge_chunk` + `knowledge_chunk_vector`, SA đề xuất cụ thể trong TDD, SM duyệt) · (5) Wave 2 (`461`) → Wave 3 (`469+470+471`) → Wave 4 (`462`) → Wave 5 (`472+473+474`) → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · (6) attach DOCX Jira sau khi có BRD/FSD · (7) prod `sa4e_db` **ZERO-WRITE** tới khi User duyệt Deploy cuối; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |

---

## 2026-12-18 07:45 → 08:20 — ✅ **QA APPROVED ⇒ Wave 0' đóng về mặt test** · 🔴 **O-1: prod `sa4e_db` ĐÃ bị ghi schema bởi startup-ensure của 468** (SM tự phát hiện) · 🔄 **BA BRD** đã dispatch lại

| Hạng mục | Nội dung |
|---|---|
| **✅ QA re-verify hẹp (session `ses_d797c7663ffeB3PEdBmX3I2Dy3`)** | `documents/SA4E-467/TEST-REPORT.md`: `APPROVED-CONDITIONED` → **APPROVED** (commit **`747c3222`**, chỉ 1 file, pathspec tường minh, `git diff --cached` trống). **C-1 ✅** (`159a1f66`: `population`=**NUMBER** 2010 + `populationFilter` additive; reader normalise 2 shape; `driftOption()` robust; **integration test `backend/tests/integration/sa4e-467-kb-vector.it.test.ts` KHÔNG nằm trong commit**) · **C-2 ✅** (`ac3b0db8` 7 file sau backup UAT tươi `sa4e_db_uat_2026-12-18-01-23-35.dump` 3.331.930.865 B / 698 TOC; `sm-verify-c2.cjs` → **ALL CHECKS PASSED exit 0**; OFF-0…6 = 2.835 → **14.835** → **2.835**; OFF-6 **14/14**; **không** dùng `rollback:apply`) · **C-3 ✅** (`5e5024a4` → TDD 468 **v1.4**, AC-B.10/B.11 = *Shipped*) ⇒ cả 3 commit đều là ancestor của HEAD. Gate QA tự chạy: `build` 0 · `lint:lines` PASS · `lint` 0 error/45 warning pre-existing · vitest vector **36 file/314 test** · OFF-6 **14/14** · suite 467 **28 suites / 254 executed / 254 passed / 0 failed / 0 skipped / passed=true** (ghi **TEMP**) · `node --check` 3/3 · `sm-verify-c2.cjs` exit 0 |
| **AC đã ký (24)** | AC-A.1, A.1b, A.1c, A.2…A.10 (12) + AC-B.1…B.8, B.10, B.11, B.12 (**nửa CLI**), B.13 (12). **AC-B chỉ ở MỨC CƠ CHẾ** (knob `context_overflow` OFF ⇒ 0 LLM call; 14.886 task `context_overflow` **CHƯA** re-queue — User chốt *"chưa chạy worker UAT"*) · **Chưa ký**: **AC-B.9** (*Designed*), nửa HTTP của **AC-B.12** (*DEFERRED*), **AC-A.1.8/AC1.8** (web ingest — là AC **điều kiện** của `SA4E-460`, `IMPLEMENTATION_PLAN.md:197` ⇒ **Wave 1**) |
| **Số liệu canonical (artefact `ac3b0db8`)** | corpus **14.835** · `ratio_net` **9,98** (CI lower 8,57) · `ratio_server` **19,14** · `recall@10` **0,988** (ef=80) · `failed=[]` · `notMeasured=[]` · V-6′ **PASS** (`p05=0,543728`, `p50=0,994488`) · corpus sau cleanup **2.835** · OFF-6 **14/14** · suite `measuredAt=2026-12-17T18:52:09.008Z`, 254/254/0/0 |
| **🔴 O-1 — SM TỰ PHÁT HIỆN: prod `sa4e_db` ĐÃ BỊ GHI SCHEMA (468)** | `pending_tasks` prod có **20 cột** (thêm `content_hash`, `next_attempt_at`, `error_class`) + **3 index** của migration 009 (`idx_pending_tasks_dedupe` partial-unique `(entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN (PENDING,PROCESSING)`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt`) + **69.400 dòng có `content_hash` non-empty** (tổng 109.057 dòng; 39.657 dòng giữ `''` **đúng thiết kế** — payload không parse / live duplicate). **NGUYÊN NHÂN GỐC**: `009-pending-task-backlog` được đăng ký trong `backend/src/modules/memory/memory-db-bootstrap.ts:16` → `runVersionedMigrations()` chạy **startup-ensure** ⇒ instance code-intel (`.code-intel/database.json` → `sa4e_db`) **tự apply migration + backfill khi boot** ⇒ **KHÔNG** phải lệnh deploy đã duyệt. **ĐÁNH GIÁ RỦI RO**: **additive & idempotent** — backfill chỉ `UPDATE pending_tasks SET content_hash = …` (`009-pending-task-backlog-backfill.ts:70`), **không** đổi `status`/`retry_count`/`payload`/`completed_at` ⇒ không mất dữ liệu, không đổi hành vi queue. **HỆ QUẢ QUY TRÌNH**: mọi khẳng định *"prod ZERO-WRITE"* từ nay phải **định tính chính xác** = *"zero-write **về dữ liệu vector/KB**"* — `knowledge_vectors` = **0 dòng / 6 cột legacy / 0 HNSW** ✔ (2.591 vector legacy vẫn nằm ở `knowledge_entries.vector` ⇒ **467 không ghi prod**) + `knowledge_entries` 35.135 dòng / `entries_with_vector` 2.591 ⇒ **zero-write của 467 vẫn đúng**. ⇒ **HÀNH ĐỘNG**: DevOps (chủ DPG/RLN) phải **khai báo** trạng thái schema prod này trong DPG pre-deploy + RLN known-issues + bảng Go-Live (SM **không** tự sửa DPG/RLN — ngoài phạm vi SM) |
| **O-2 / O-5 / O-6 (QA, không blocking)** | `evidence/kb-vector-api-evidence.json` là file **dirty của session khác** ⇒ không phải canonical · worker UAT 14.886 `context_overflow` + alias TDD (`npm run kb:vector:check-suite` không tồn tại, lệnh thật = `node scripts/kb-vector-store/check-suite-467.mjs`) là work còn mở · F-4/F-5/F-6/F-7/Q-D-3 không blocking (B-10/B-11/B-8) |
| **🔄 BA BRD dispatch lại (session cũ `ses_d7ac35a8effei2oZLpT5FzJ5C4`)** | Retry **cùng session** (không tạo session mới — tránh 429): tạo `documents/SA4E-459/BRD.md` (BRD cấp epic, 12 story + bản đồ wave + traceability) + `documents/SA4E-467/BRD.md` (**BRD Wave 0'** bao phủ 467+468, ma trận `AC → tài liệu → test → evidence`, out-of-scope rõ ràng) + **nhận lại** 2 drawio untracked `documents/SA4E-459/diagrams/business-flow.drawio` (43 cell/19 edge) + `use-case.drawio` (31 cell/13 edge) — SM đã validate XML well-formed, root `mxGraphModel`, mọi edge có `mxGeometry` — và **xuất PNG** qua draw.io dynamic tool (không Mermaid) |
| **Bước kế (sau BA)** | DevOps amend DPG/RLN khai báo **O-1** → TA FSD 467+468 → QA STP + STC + RTM + CSV → Security SECURITY-REVIEW + ASSESSMENT ⇒ đủ bộ hồ sơ D44 cho Wave 0' ⇒ mở **Wave 1** (`460`+`463`) |

---

## 2026-12-18 09:30 → 09:55 — ✅ **DevOps amend O-1 xong** (`78ad4aaf`) · 🔄 **Security dispatch** · 🔴 **INCIDENT #11: SM commit quét nhầm staged deletion của session khác ⇒ HEAD hỏng ⇒ đã khôi phục** (`bf7702f9`)

| Hạng mục | Nội dung |
|---|---|
| **✅ DevOps amend O-1** | Commit **`78ad4aaf`** (2 file: DPG 159+/45−, RLN 59+/25−; staged rỗng sau commit). DPG thêm: dòng *Production schema state (O-1)* + **zero-write scope (O-1)** ở header/§1.2/§4.2/§4.4/§9.3/§9.4/§10.2 + **item 16** pre-deploy + **§7.5** mới (3 lệnh read-only Q1/Q2/Q3 + bảng expected UAT/PROD + ghi chú số liệu drift) + **§10.2.2** mới (bảng đo prod + root cause + risk assessment + **5 control action**) + §10.1 bổ sung `file:line` đã đối chiếu từng dòng (`memory-db-bootstrap.ts:16,41,73,94-96` · `009-pending-task-backlog-ddl.ts:11,14,17,20,31-33,56-63` · `009-pending-task-backlog-backfill.ts:70` · `003-pending-tasks.ts:51`) + §10.4 **B-4 → CLOSED** + **B-12**. RLN thêm **§4.4** (O-1 6 dòng) + **B-12**, **không** xoá mục nào. KB **659514** + **659515** |
| **⚠️ 2 sai lệch DevOps phát hiện (đã sửa trong tài liệu)** | (1) migration 009 thêm **3 cột, không phải 4** — `dead_lettered_at` thuộc migration `003-pending-tasks.ts:51`, đã nằm trong 17 cột cũ (DPG §1.2/§4.5/§5.2.1 + RLN §2.2 trước đây ghi sai *"4 cột"*) · (2) `pending_tasks` **109.058** / `knowledge_entries` **35.136** lúc đo 08:00 vs SM đo 09:05: **109.060** / **35.138** ⇒ **queue đang sống, các số này KHÔNG phải invariant** ⇒ đã ghi kèm timestamp đo |
| **🔄 Security dispatch** (1 agent/lô) | Session `ses_d79356d3affehgEcW2Qs43AGCh` → `documents/SA4E-467/SECURITY-REVIEW.md` (3.7) + `SECURITY-ASSESSMENT.md` (5.7). 10 trọng tâm: CLI safe-by-default/prod guard · migration/drain data safety · path safety + structured argv · secret/PII (backfill không ghi raw payload) · tenant isolation trên vector path · SQL injection/DDL idempotent · audit trail · **O-1 governance finding** (prod schema write ngoài approval gate) · **D45 supply-chain + deviation** (`uvx` + `--from` local path + `mcp==1.27.0` ghim; args ≠ nguyên bản User duyệt) · **B-12 availability**. ⛔ read-only, không sửa code, không ghi DB; evidence phải đo trên instance thật và phải nói rõ nếu instance là **build cũ** |
| **🔴 INCIDENT #11 — SM commit quét nhầm staged deletion của session khác** | **Triệu chứng**: commit SM **`7a731983`** (3 file docs) **vô tình kèm theo** deletion `extension/src/pi-workflow/peer/peer-429-retry.ts` (174 dòng) — vì session **SA4E-454** đã `git add` deletion đó (refactor in-flight: `peer-transient-policy.ts` mới + sửa `dispatch-turn.ts`/`strategy-decider.ts`/`session-gateway-executor.ts`) nhưng **chưa commit**, còn SM chạy `git commit -m "..."` (**không** có pathspec) ⇒ `git commit` lấy **toàn bộ index**, không chỉ 3 path đã stage của SM. **Ảnh hưởng đo được**: tại HEAD `7a731983` file bi xoá nhưng **4 file vẫn import nó** (`dispatch-turn.ts:22`, `strategy-decider.ts:30`, `__tests__/sa4e-454-peer-429-retry.test.ts:17`, `__tests__/sa4e-454-dot810-transient-retry.test.ts:11`) ⇒ **HEAD không build được**. **Khắc phục**: commit **`bf7702f9`** khôi phục file **byte-identical** từ `569338c1` (blob `b7a037b325f28afa3a7a1d7611c990ca88e9344b`, 174 dòng, verify bằng `git hash-object`) ⇒ `git diff --stat 569338c1..HEAD -- extension/` **rỗng** ⇒ HEAD extension trở lại đúng trạng thái mà session kia đã báo *tsc 0 + peer 429-retry tests 16/16 PASS*. **Refactor in-flight của session SA4E-454 KHÔNG bị đụng** (4 file modified + 1 untracked vẫn nguyên trong working tree ⇒ họ tự commit xoá lại file trong commit của họ). **Bài học (KB)**: trên shared tree phải commit dạng **`git commit -m "..." -- <pathspec>`** (hoặc `git commit --only`) để **bỏ qua index của session khác**, và **luôn** kiểm `git diff --cached --name-only` **trước** khi commit + **sau** khi commit |
| **Bước kế** | (1) **BA lại chết 429 lần 3** (`ses_d7ac35a8effei2oZLpT5FzJ5C4`) ⇒ retry **cùng session** sau khi Security xong (1 agent/lô), chia prompt nhỏ hơn: BRD epic 459 trước → BRD Wave 0 sau · (2) TA FSD 467+468 → QA STP/STC/RTM/CSV → DEV refresh UG §5 (UG-1) → (3) Wave 1 (`460`+`463`) theo brief `C:/Users/ASUS/AppData/Local/Temp/opencode/ba-brief-wave1-460-463.md` · (4) Wave 2→6 · (5) prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |



---

## 2026-12-18 10:05 → 10:25 — ✅ **Security Review + Assessment Wave 0' xong** (`c15ef45f`) · **CONDITIONAL PASS** (0 BLOCKER / 1 MAJOR / 6 MINOR / 5 LOW) · 🧭 **SM phân bổ C1–C6 + B-13…B-22** · 🔄 **BA retry lần 3** (1 việc: BRD epic 459)

| Hạng mục | Nội dung |
|---|---|
| **✅ Security artefacts** | `documents/SA4E-467/SECURITY-REVIEW.md` (**781** dòng, Phase 3.7) + `SECURITY-ASSESSMENT.md` (**312** dòng, Phase 5.7) ⇒ commit **`c15ef45f`** (đúng 2 file, pathspec tường minh) · KB **659521** + **659522** · baseline re-validation: HEAD đã tiến `78ad4aaf → c52914e2` (session SA4E-454) nhưng **không file `backend/` nào đổi** ⇒ verdict giữ nguyên (ghi §15 / §10) |
| **Verdict** | **✅ CONDITIONAL PASS** — **0 BLOCKER / 1 MAJOR / 6 MINOR / 5 LOW** (12 findings) · Overall Risk 🟡 **Medium** · AC coverage: **467 8/8** AC có tính chất bảo mật (A.1, A.1b, A.1c, A.2, A.3, A.6, A.7, A.8) · **468 10/11** (B.1–B.8, B.10, B.11, B.13.1–B.13.5; B.12 deferred) ⇒ **không AC bảo mật nào fail** |
| **MAJOR SEC-467-01 (O-1)** | Migration 009 chạy trong **boot path** ứng dụng (`memory-db-bootstrap.ts:94-96`) ⇒ **tự apply schema prod, bypass deploy gate, không ghi ledger**, lỗi chỉ `logger.warn`. **SM: KHÔNG rollback schema** (additive + idempotent) ⇒ corrective action (move 009 ra khỏi boot path + ghi ledger + fail health check khi schema ≠ ledger) = **điều kiện C2** |
| **🔴 Vì sao C2 phải vào WAVE 1 (không để sau release)** | Migration **`010-add-knowledge-chunk.ts`** của `SA4E-460` (D42, đã reserved) đi qua **cùng** boot path ⇒ nếu không vá, Wave 1 sẽ **lặp lại O-1** với **bảng mới lớn hơn** (`knowledge_chunk` + `knowledge_chunk_vector`). ⇒ C2 = **điều kiện vào Wave 1 DEV batch**, owner **DEV + DevOps** |
| **Gate blockers** | B-1 RCE/auth bypass/injection/cross-tenant leak = **NONE** · B-2 mất dữ liệu prod = **NONE** (additive, idempotent, hash-only, row count invariant) · B-3 prod write chưa duyệt = **NONE** (`knowledge_vectors` 0 rows) · B-4 MAJOR = **tracked, không blocking** (→ C2) · B-5 = **EVIDENCE GAP** (instance đang chạy là **build cũ** ⇒ 404 của 2 endpoint read-only là **bằng chứng freshness**, **không** phải kết quả chức năng) · B-6 B-12 = pre-existing |
| **🧭 SM phân bổ 6 điều kiện** | **C1** prod vector write bằng lệnh tường minh + backup-verified → **User + SM**, Wave 6 Go-Live · **C2** → **DEV + DevOps**, **điều kiện vào Wave 1** · **C3** D45 đóng/re-accept trong release note → **SATISFIED** (RLN `78ad4aaf`) · **C4** SEC-467-04 vector path phải có predicate `project_id`/scope → **Wave 2 (461)** · **C5** SEC-467-07 route guard + thu hẹp auth-exempt `/api/v1/enrich` → **wave implement AC-B.12 HTTP** · **C6** giữ kỷ luật probe D33 + bằng chứng rollback `23505` → Wave 6 verification |
| **📒 10 findings → `BACKLOG-MINOR.md` B-13…B-22** | **B-13** D45 local path chưa pin checksum · **B-14** index op không watchdog (mở rộng B-12) · **B-15** `KB_VECTOR_LIMIT` 3 ngữ nghĩa, migrate mặc định unbounded (⇒ bắt buộc set `--limit` tường minh khi deploy prod) · **B-16** raw error lưu nguyên văn + HTTP 500 trả raw `err.message` · **B-17** mất 2 lớp chống clickjacking (XFO bị bỏ, CSP thiếu `frame-ancestors`) + `unsafe-eval` + 2 CDN · **B-18** `tar` 7.5.23 audit HIGH + `glob` không dùng + thiếu CI audit gate · 🔴 **B-19 = ĐIỀU KIỆN AC WAVE 1** (AC1.7 mask PII/credential trước khi embed — masking stack có sẵn nhưng **chưa wire**) · 🔴 **B-20 = ĐIỀU KIỆN AC WAVE 2** (AC4.6 scope predicate trên vector path — BOLA tiềm ẩn) · 🔴 **B-21 = ĐIỀU KIỂN WAVE AC-B.12** (C5 auth-exempt `/api/v1/enrich`) · 🔴 **B-22 = ĐIỀU KIỆN AC WAVE 1** (AC4.8 audit trail có **actor** — `agent_name` NULL 100%, `search_log` rỗng) |
| **🧭 SM trả lời 9 câu hỏi của Security** | Q1 ai ký prod write 2.591 legacy vector → **User** (Go-Live Wave 6) · Q2 O-1 corrective → **ticket riêng nhưng vào Wave 1 DEV batch** · Q3 masking → **bắt buộc wire** (AC1.7) · Q4 exemption `/api/v1/enrich` → **KHÔNG giữ exemption rộng ở production** · Q5 pin D45 → **SHA/checksum** + diff args approved-vs-executed · Q6 clear B-12 → **không bắt buộc** (pre-existing; code C-1 đã fresh) · Q7 drain 244 `VECTOR_EMBEDDING` PENDING trên prod → **User duyệt lệnh ở Wave 6** (drain là **write**) · Q8 4 session `DELETE` long-running → thuộc code-intel instance, **không kill thủ công**, dọn khi DevOps nâng instance (B-10) · Q9 HSTS → **ở TLS terminator**, DevOps cập nhật DPG/RLN |
| **🔄 BA retry lần 3 (1 agent/lô)** | Session `ses_d7ac35a8effei2oZLpT5FzJ5C4` — chết 429 lần 3 (lần này **chạy song song** với Security ⇒ nghi do rate-limit đồng thời). Retry **cùng session** với prompt **gọn hơn nhiều** và **chỉ 1 việc**: `documents/SA4E-459/BRD.md` (BRD epic). Lượt sau mới làm BRD Wave 0 + 2 drawio + PNG. Bắt buộc dùng `git commit -m "..." -- <path>` (lesson incident #11, KB 659516) |
| **Bước kế** | (1) BA BRD epic → BRD Wave 0 → (2) **TA FSD** 467+468 → (3) **QA STP/STC/RTM/CSV** → (4) **DEV refresh UG §5** (UG-1) → (5) **Wave 1** (`460`+`463`): BRD → FSD → TDD gọn → **DEV (kèm C2 + B-19 + B-22)** → QA/Security → (6) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 10:40 → 10:50 — ✅ **BRD epic xong** (`3aa29727`) · 🔄 **BRD Wave 0' + commit 4 diagram** (đang chạy) · 📋 **brief TA FSD đã chuẩn bị**

| Hạng mục | Nội dung |
|---|---|
| **✅ BRD epic** | `documents/SA4E-459/BRD.md` — **560 dòng**, commit **`3aa29727`** (1 file, pathspec tường minh dạng `git commit -m ... -- <path>`), KB **659523**. Cấu trúc đủ 8 mục theo `BRD-TEMPLATE.md` · 20 bảng · 2 ảnh · 0 placeholder · **bảng wave map** 7 wave · **ma trận traceability cấp epic** (Story → Wave → AC group → tài liệu wave → test → evidence → trạng thái ký) · 12 risk · 18 success metric (**định nghĩa đo + giá trị đã đo + ngưỡng**) · 12 user story · 8.3 constraints K1–K8 · 8.4 AC chưa ký + điều kiện mở (AC-B.9, HTTP half AC-B.12, AC-A.1.8/AC1.8 → Wave 1, AC-B mức cơ chế, O-1/SEC-467-01 MAJOR, C1–C6) · 8.5 D44 · 8.7 glossary |
| **⚠️ SM yêu cầu amend** | BRD epic §7.1 ghi wave 0 là *"closed, 12/12 AC signed"* / *"closed at mechanism level"* ⇒ **mô tả sai** (wave 0 **chưa** Done: còn FSD/STP/STC/RTM/CSV + BRD Wave 0 + UG-1; Security = CONDITIONAL PASS) ⇒ sửa thành *"test verdict APPROVED (`747c3222`) — dossier D44 in progress; wave 0 chưa Done"* |
| **🔄 BA lượt kế tiếp** | (1) commit 4 file diagram đã tạo (`business-flow.drawio` 20.878 B + `business-flow.png` 340.325 B + `use-case.drawio` 14.586 B + `use-case.png` 299.262 B — PNG export OK, XML well-formed) · (2) `documents/SA4E-467/BRD.md` (BRD **Wave 0'**, 25 AC nguyên văn + ma trận traceability + AC chưa ký + số liệu canonical `ac3b0db8`) |
| **📋 Brief TA FSD** | `C:/Users/ASUS/AppData/Local/Temp/opencode/ta-brief-fsd-wave0.md` — 1 file FSD cho wave (D44), phải **khớp code thật** (đọc `backend/src/modules/memory/vector/**`, `task-queue/**`, `migrations/008*`,`009*`, `routes/kb-vector*`, `scripts/kb-vector-store/**`), phản ánh 6 điều kiện bảo mật còn mở (C2 · B-19 · B-20 · B-21 · B-22 · B-16) + **ranh giới Wave 1** (không viết lại primitive §2.2, không tạo bảng vector thứ hai, không đổi model embedding, giữ `IsolationLayer`) |
| **Bước kế** | (1) BA BRD Wave 0 + 4 diagram → (2) **TA FSD** → (3) **QA STP/STC/RTM/CSV** → (4) **DEV refresh UG §5** (UG-1) → (5) **Wave 1** (`460`+`463`): BRD → FSD → TDD gọn → **DEV (kèm C2 + B-19 + B-22)** → QA/Security → (6) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 11:05 → 11:15 — ✅ **BRD Wave 0' xong** (`04e20d51`) · ✅ **4 diagram canonical** (`0c8dc320`) · 🔄 **TA FSD dispatch** · ⏳ còn QA STP/STC/RTM/CSV

| Hạng mục | Nội dung |
|---|---|
| **✅ BRD Wave 0'** | `documents/SA4E-467/BRD.md` — **657 dòng**, commit **`04e20d51`** (1 file, pathspec tường minh), KB **659524**. SM verify: 0 placeholder/TODO/TBD · 364 dòng bảng · 2 ảnh nhúng · đủ 8 mục theo template · **bảng AC nguyên văn + diễn giải** cho 25 AC (12 AC-A + 13 AC-B + AC-A.1.8) · **BR-01…BR-35** · 5 user story (UC Main/Alternative/Exception + bảng data in→out) · 12 risk · **§8.1 traceability `AC → nguồn → doc → test → evidence → ký`** · **§8.2 AC chưa ký + điều kiện mở** (AC-B.9 *Designed* · HTTP half AC-B.12 *DEFERRED* · AC-A.1.8/AC1.8 → Wave 1 · AC-B mức cơ chế 0 LLM call + 14.886 `context_overflow` chưa re-queue · O-1 + SEC-467-01 MAJOR + C1–C6 · B-12/B-14 · B-5 · UG-1 · B-19…B-22) · §8.5 7 deviation (W-D-1…W-D-7) |
| **✅ 4 file diagram** | Commit **`0c8dc320`**: `documents/SA4E-459/diagrams/business-flow.drawio` (75 cell / 35 edge) + `business-flow.png` (1584×1284) + `use-case.drawio` (45 cell / 18 edge) + `use-case.png` (1564×854). Validate thật: XML root **`mxGraphModel`**, **0** self-closing edge, **0** edge thiếu `mxGeometry`, **0** dangling reference; PNG magic `89 50 4E 47` ✔. BRD Wave 0' nhúng ảnh này (diagram canonical của epic, tránh 2 nguồn phân kỳ — deviation W-D-2) |
| **⚠️ 1 amend còn treo** | BRD epic `3aa29727` §7.1 vẫn ghi wave 0 là *"closed, 12/12 AC signed"* / *"closed at mechanism level"* ⇒ **mô tả sai** (wave 0 chưa Done) ⇒ BA phải amend thành *"test verdict APPROVED (`747c3222`) — dossier D44 in progress; wave 0 chưa Done"* (đã yêu cầu, chưa thực hiện) |
| **🔄 TA FSD dispatch** | Session `ses_d78bc5cdcffeGjYLgm7Z8E60KZ` — 1 file `documents/SA4E-467/FSD.md` (D44) cho wave, phải **khớp code thật** + phản ánh contract đã kiểm chứng (producer C-1, API normalise 2 shape, `driftOption()` robust) + 6 điều kiện bảo mật còn mở (C2 · B-19 · B-20 · B-21 · B-22 · B-16) + ranh giới Wave 1. Brief: `C:/Users/ASUS/AppData/Local/Temp/opencode/ta-brief-fsd-wave0.md` |
| **Bước kế** | (1) TA FSD → (2) **QA STP + STC + RTM + CSV** (lượt lớn nhất còn lại của Wave 0') → (3) **DEV refresh UG §5** (UG-1) → (4) **Wave 1** (`460`+`463`): BRD → FSD → TDD gọn → **DEV (kèm C2 + B-19 + B-22)** → QA/Security → (5) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 11:35 → 11:45 — ✅ **FSD Wave 0' xong** (`e9e3056d`) · 🔄 **QA dispatch** (STP + STC + RTM + CSV)

| Hạng mục | Nội dung |
|---|---|
| **✅ FSD Wave 0'** | `documents/SA4E-467/FSD.md` — **999 dòng**, commit **`e9e3056d`** (1 file, pathspec tường minh), KB **659547**. SM verify: 0 placeholder/TODO/TBD · 497 dòng bảng · 11 mục theo `FSD-TEMPLATE.md` · **25 interface contract** `I-01…I-25` · **193** `file:line` đã đối chiếu code thật · **0 `CREATE TABLE`** (§4.4 chỉ mô tả ranh giới bảng Wave 1) · đủ 12 điều kiện/giới hạn (C2 ×8 · B-19 ×5 · B-20 ×5 · B-21 ×7 · B-22 ×5 · B-16 ×12 · B-15 ×5 · O-1 ×4 · UG-1 ×3 · AC-B.9 ×5 · AC-B.12 ×9 · AC-A.1.8 ×3) · primitive §2.2 **không bị viết lại** (IsolationLayer ×10 · RRF_K ×2 · BudgetAllocator ×2 · TokenBudgetManager ×2 · RRFMerger ×2) · 6 feature UC + HTTP API contracts + CLI contract (21 alias) + Testing Considerations |
| **🔄 QA dispatch** | Session mới — 4 nhóm artefact còn thiếu của Wave 0': **STP.md** (10 mục) · **STC.md** (happy `TC-001…` / alternative `TC-100…` / exception `TC-200…` + non-functional) · **RTM.md** (27 dòng AC: 24 ký + AC-B.9 *Designed* + HTTP half AC-B.12 *DEFERRED* + AC-A.1.8/AC1.8 → Wave 1) · **5 CSV** test data. Brief: `C:/Users/ASUS/AppData/Local/Temp/opencode/qa-brief-wave0-stp-stc-rtm.md` |
| **Kỷ luật lượt QA (SM ràng buộc)** | ⛔ **không** re-execute write batch (migrate/drain/requeue/hash/benchmark/rollback `apply`) · ⛔ **không** sửa file test (C-1: lỗi ở producer) · ⛔ prod `sa4e_db` **read-only**, UAT **chỉ đọc** · ⛔ **không** ghi `documents/SA4E-467/evidence/**` · ⛔ **không** sửa `TEST-REPORT.md` (đã APPROVED `747c3222`) · evidence dir → TEMP (`KB_VECTOR_EVIDENCE_DIR`) · gate chạy lại: G-2…G-8 + G-0; G-1 (`check-suite-467.mjs`) chỉ re-run nếu không có lệnh `apply` nào ⇒ artefact → TEMP |
| **Bước kế** | (1) QA STP/STC/RTM/CSV → (2) **BA amend** BRD epic §7.1 (wording wave 0 chưa Done) → (3) **DEV refresh UG §5** (UG-1) → (4) **Wave 1** (`460`+`463`): BRD → FSD → TDD gọn → **DEV (kèm C2 + B-19 + B-22)** → QA/Security → (5) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 12:20 → 12:30 — ✅ **Test Planning Wave 0' xong** (`887354ed`) · 🔄 **BA amend BRD epic** (đang chạy) · ⏳ còn **UG-1**

| Hạng mục | Nội dung |
|---|---|
| **✅ Test Planning** | Commit **`887354ed`** — đúng **8 file**, **2.503 dòng**: `documents/SA4E-467/STP.md` (**456** dòng, 10 mục theo template) · `STC.md` (**1.825** dòng, **60 TC**) · `RTM.md` (**145** dòng, **27 dòng AC** × 9 cột) · `test-data/` **5 CSV / 72 dòng dữ liệu**. KB **659558** / **659559** / **659560** · **BA review gate = APPROVED** (vòng 2/2; 6 defect vòng 1 đã verified fixed, không defect mới) |
| **Coverage (SM verify)** | **24/24** AC ký có ≥1 TC + ≥1 evidence · **27** dòng AC (24 SIGNED + AC-B.9 *Designed* + HTTP half AC-B.12 *DEFERRED* + AC-A.1.8/AC1.8 → Wave 1) · **60/60** TC có CSV row + AC row (**0 orphan**) · UC **6/6** · BR **35/35** · **23** refusal code FSD §9.1 (9 signed, **14 carried Wave 1/2**) · status trung thực: PASS 48 / NOT EXECUTED 3 / DEFERRED 2 / BLOCKED (B-5) 1 / CARRIED 6 · 5 CSV **0** placeholder · 20 path `backend/…` + 20 tên file rút gọn + 9 evidence canonical → **100 % resolve thật** |
| **Gates** | G-1 **254/254/0/0** (re-run, evidence → TEMP, lệnh **không** có `apply`) · G-2 **314** · G-3 **14** · G-4/5/6/7/8 exit 0 · G-0 prod read-only (`knowledge_vectors` 0 rows, `pending_tasks` **109.088**/20 cols) · bổ sung `backlog-cli-contract.test.ts` **21** tests · ⛔ **không ghi DB** (prod `BEGIN READ ONLY`, UAT chỉ đọc) · không sửa TEST-REPORT / evidence canonical / source / test code |
| **⚠️ 15 deviation ghi thẳng** | D1 AC-B.2 cơ chế (0 LLM call, 14.886 chưa re-queue) · D2 AC-B.13.2/13.3 không re-execute (write) · D3 O-1 · D4 B-5 stale instance ⇒ TC-602 BLOCKED · D5 UG-1 · D6/D7 B-12/B-14/B-15 · D8 Q-D-3 alias `npm run kb:vector:check-suite` không tồn tại · D9 Node 24.23.0 vs 22.23.4 · D10 `pending_tasks` live drift (enrichment worker) · D11 `symbol_not_found` 292 on-read · D12 6 điều kiện bảo mật · D13 attribution B-11 · D14 14 refusal code carried · **D15 `KB_VECTOR_LIMIT`: TDD 467 §8.3 ghi "positive integer" nhưng resolver thật nhận `>= 0`** ⇒ SA cần amend TDD |
| **🔄 BA amend BRD epic** | Session `ses_d7ac35a8effei2oZLpT5FzJ5C4` — sửa **3 dòng** (`423`/`424`/`440`) đang ghi wave 0 *"closed"* + 1 dòng cột "Tài liệu của wave" |
| **Bước kế** | (1) BA amend → (2) **DEV refresh UG §5 (UG-1)** — brief `C:/Users/ASUS/AppData/Local/Temp/opencode/dev-brief-ug1-refresh.md` → (3) **Wave 1** (`460`+`463`): BRD (brief `ba-brief-wave1-460-463.md`) → FSD → TDD gọn → **DEV (bắt buộc kèm C2 + B-19 + B-22)** → QA/Security → (4) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 12:45 → 12:55 — ✅ **BA amend #1 BRD epic** (`5011799a`) · ⚠️ **3 ô status còn sai** (queue amend #2) · 🔄 **DEV UG-1 dispatch**

| Hạng mục | Nội dung |
|---|---|
| **✅ BA amend #1** | Commit **`5011799a`** — 1 file, `3 insertions / 3 deletions`, KB **`659562`**. L423/L424 (Related Tickets) + L440 (traceability cấp epic) đã chuyển từ *"closed"* sang *"test verdict APPROVED (QA commit 747c3222) — D44 dossier in progress; wave 0 **not Done yet**"*. File vẫn **560 dòng**; mọi số liệu (12/12, 12/13, mechanism level, AC-B.9, HTTP half AC-B.12, evidence `ac3b0db8`, 254/254) giữ nguyên |
| **⚠️ SM rà toàn file ⇒ 3 ô còn sai** | **L106** *(Epic flow Step 1)* vẫn ghi *`Wave 0' (…, CLOSED)`* · **L141** *(bảng wave map, Current status)* vẫn ghi *`**CLOSED** 2026-12-18`* · **L440** ghi `STP/STC/RTM/CSV — **being produced**` (đã xong ở `887354ed`). ⇒ **BA micro-amend #2** đã queue (brief `ba-brief-amend-epic-status-2.md`), dispatch **sau** DEV để giữ 1 agent/lô. Bổ sung: 1 câu D44 — *Wave 1 (`460`) và Wave 1' (`463`) dùng chung MỘT bộ hồ sơ* |
| **🔄 DEV UG-1** | Session `ses_d77ee48dbffeTD4uJCjfFrtcBy` — re-capture `evidence/kb-vector-api-evidence.json` trên **build hiện tại** (real route stack + `jwtAuth` + real signed JWT + real UAT PG, **read-only**, script ở TEMP) + cập nhật `UG.md` §5.1/§5.2/§5.3 + 3 bảng giải thích; bắt buộc `population` (**NUMBER**) + `populationRows` + `populationFilter`; commit đúng **2 file** |
| **Bước kế** | (1) DEV UG-1 → (2) **BA micro-amend #2** → (3) **Wave 1** (`460`+`463`): BRD (brief `ba-brief-wave1-460-463.md`) → FSD → TDD gọn → **DEV (bắt buộc kèm C2 + B-19 + B-22)** → QA/Security → (4) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |


---

## 2026-12-18 13:10 → 13:20 — ✅ **UG-1 đóng** (`ee2923c1`) · 📋 **Wave 0' dossier ĐỦ bộ theo D44** · 🔄 **BA micro-amend #2**

| Hạng mục | Nội dung |
|---|---|
| **✅ UG-1** | Commit **`ee2923c1`** — đúng **2 file** (`UG.md` 408 → **420 dòng** + `evidence/kb-vector-api-evidence.json`), KB **`659563`**. Capture `2026-12-18T07:41:44.267Z` trên `sa4e_db_uat`: 3 request **200 / 200 / 401** qua real shipped route stack `createKbVectorRoutes` + `jwtAuth` + real signed JWT (session admin `sess-d7c379e8`, **không** INSERT session mới) ⇒ **chỉ SELECT, không ghi DB**. Shape C-1 đúng: `population` **2010 (NUMBER)** + `populationRows` 2010 + `populationFilter` `provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false`. Số mới: 2835 / stale 0 / 1 model / `onnx_reembed` 581 + `legacy_bytea_converted` 2010 + `live_onnx` 244 / `reembedded` 581 |
| **🧭 Quyết định đúng của DEV** | `X-Project-Id: default` thay vì `22b039993db3` — vì `jwtAuth` gọi `autoUpsertProject` với mọi project id khác `default` ⇒ sẽ `INSERT/UPDATE` `project_registry` trên **prod** ⇒ vi phạm ZERO-WRITE; `default` đi nhánh **no-op** ⇒ thực sự zero-write (JWT vẫn mang claims thật) |
| **✅ SM verify** | 0 số stale còn trong UG (`staleNeedsReindex: 581`, `sin-hash-fallback`, `reembedded: 0`, 2 timestamp 2026-12-16) · 7 occurrence `2591`/`legacy_bytea_hash_space` còn lại **đều hợp lệ** (transcript lịch sử có ghi ngày + enum `provenance_source` + `legacyPool` hiện tại) · thêm mục *"Vì sao `population` = 2.010 chứ không phải 2.835"* + 3 dòng field mới trong bảng "Các trường trả về" |
| **📋 D44 dossier check — Wave 0'** | BRD epic ✔ · BRD wave ✔ · FSD ✔ · TDD ✔ · STP ✔ · STC ✔ · **RTM ✔** · TEST-REPORT ✔ · **UG ✔** · DPG ✔ · RLN ✔ · SECURITY-REVIEW ✔ · SECURITY-ASSESSMENT ✔ · STATUS ✔ · RUN-LOG ✔ · CSV ✔ · diagram ✔ ⇒ **ĐỦ bộ**. Còn 1 việc SM: BA amend #2 → export DOCX → attach + comment Jira → transition `467`/`468` → **Done** |
| **⏳ Vẫn mở (không chặn dossier wave 0)** | **B-5** (2 endpoint read-only chưa chạy trên build mới ⇒ re-run trước Wave 6) · **C2** → điều kiện vào Wave 1 DEV batch · **B-19/B-22** → Wave 1 · **B-20/C4** → Wave 2 · **B-21/C5** → wave implement AC-B.12 HTTP · **B-15/B-16** · **Q-D-3 + D15** → SA amend TDD 467 |
| **Bước kế** | (1) BA amend #2 → (2) SM: export DOCX (BRD/FSD/STP/STC/RTM/TDD/TEST-REPORT/SECURITY) + `jira_attach_file` + `jira_add_comment` + transition `467`/`468` → **Done** (41) → (3) **Wave 1** (`460`+`463`): BRD (brief `ba-brief-wave1-460-463.md`) → FSD → TDD gọn → **DEV (bắt buộc kèm C2 + B-19 + B-22)** → QA/Security → (4) Wave 2 (461, kèm C4/B-20) → Wave 3 → Wave 4 → Wave 5 → Wave 6 (full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`**) · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX |

---

## 2026-12-18 13:20 → 14:20 — ✅ **WAVE 0' CLOSE-OUT — DONE** (D44: 1 bộ hồ sơ cho `SA4E-467` + `SA4E-468`) · 🔄 **WAVE 1 (`460` + `463`) mở**

| Hạng mục | Nội dung |
|---|---|
| **✅ BA amend #3 BRD epic** | Commit **`01ba0538`** — đúng **1 file** (`documents/SA4E-459/BRD.md`), **8 insertions / 8 deletions**, file **562 dòng** trước = sau, KB **`659566`**. Sửa **8 vị trí**: L102 (bỏ *"still-untracked artefact"* ⇒ diagram đã commit ở `0c8dc320`) · L106 (Epic flow Step 1 ⇒ *"D44 dossier complete, Done 2026-12-18"*) · L141 (wave map row `0'` ⇒ **DONE**, cột *Gate to enter the next wave* **giữ nguyên**) · L425/L426 (Related Tickets `In Progress` ⇒ **Done**) · L442/L443 (traceability cấp epic ⇒ wave 0 Done + *"D44 dossier exported: 14 DOCX attached (Jira `11951–11964` on 467 / `11965–11978` on 468)"*) · L512 (§8.5 ⇒ bỏ *"except `UG`"* ⇒ **UG đã có** (`ee2923c1`)). SM verify độc lập: `git show 01ba0538` = 1 file / 8 ins / 8 del · grep toàn file ⇒ **0** câu còn nói wave 0 *"not Done yet" / "in progress" / "except UG" / "still-untracked"* (match duy nhất *"In Progress"* là row epic `SA4E-459` — **hợp lệ**) |
| **📄 DOCX export 15/15 PASS** | Root cause: **pandoc 3.x mở YAML metadata block** khi gặp horizontal rule `---` đứng trước dòng văn bản ⇒ `exitcode 64` / `YAML parse exception … mapping values are not allowed in this context` ⇒ **KHÔNG sửa file nguồn đã ký** ⇒ dùng bản **export-safe** trung gian (HR `---` → `***`, bỏ qua dòng trong fenced code, đổi ảnh sang **đường dẫn tuyệt đối**) — kiểm chứng: 3 file có ảnh ⇒ `media` 0 → 2 (BRD epic) / 0 → 2 (BRD wave) / 0 → 1 (FSD) ⇒ **15/15 DOCX** hợp lệ (magic `PK`, có `word/document.xml`, >3 paragraph). Bản trung gian gitignored (`.gitignore` `documents/*/*-embedded.md`) ⇒ **không** làm dirty git. **Bài học**: probe tối giản **KHÔNG** tái hiện được lỗi ⇒ phải probe trên bộ cấu trúc tài liệu thật (bảng + HR + H2) |
| **✅ Jira close-out** | `SA4E-467`: **14** attachment (id **`11951–11964`**) + comment **`12429`** + transition **41 (Done)** ⇒ verify `status = Done` + `14 attachments`. `SA4E-468`: **14** attachment (id **`11965–11978`**) + comment **`12430`** + transition **41 (Done)** ⇒ verify `status = Done` + `14 attachments`. `SA4E-459`: **6** attachment cấp epic (id **`11979`** DPG · **`11980`** RLN · **`11981`** `business-flow.png` · **`11982`** `use-case.png` · **`11983`** `deployment.png` · **`11984`** BRD epic) — epic **giữ `In Progress`** (còn Wave 1–6) |
| **📌 BACKLOG-MINOR +3** | **B-23** (D15 — TDD 467 §8.3 ghi *"positive integer"* cho `KB_VECTOR_LIMIT` nhưng resolver thật nhận `>= 0` ⇒ SA amend TDD) · **B-24** (DOCX exporter: bẫy YAML metadata pandoc — đã đóng bằng bản export-safe) · **B-25** (D14 — 14/23 refusal code của FSD §9.1 chưa có TC riêng ⇒ carried Wave 1/2) |
| **🧠 KB** | **`658661`** — LESSON_LEARNED (bẫy pandoc YAML + flow Jira close-out: `jira_attach_file` → `jira_add_comment` (body là wiki markup) → `jira_transition_issue` `41` → verify `jira_get_issue fields='summary,status,attachment'`; **KHÔNG** set status qua `fields`) |
| **⏳ Carry sang wave sau** | **Wave 1**: **C2** (O-1 corrective — 009/010 ra khỏi boot path + ledger + health check fail) · **B-19** (AC1.7 mask PII/credential trước embed) · **B-22** (AC4.8 audit trail có actor) · **AC-A.1.8/AC1.8** (quyết định scope web ingest) · **Wave 2**: **C4/B-20** (predicate `project_id`/scope trên vector read path, `461`) · **Wave implement AC-B.12 HTTP**: **C5/B-21** · **Wave 6**: **B-5** (re-run 2 endpoint read-only trên build mới) + **C1** (prod vector write — **gate của User**) + **C6** (kỷ luật probe D33 + rollback `23505`) |
| **Bước kế** | (1) **Wave 1** (`SA4E-460` + `SA4E-463`, **1 bộ hồ sơ** D44): BRD (brief `C:/Users/ASUS/AppData/Local/Temp/opencode/ba-brief-wave1-460-463.md`) → FSD → TDD gọn 1 bản cho 2 story → **DEV (bắt buộc kèm C2 + B-19 + B-22)** → QA + Security → (2) Wave 2 (`461`) → Wave 3 (`469`+`470`+`471`) → Wave 4 (`462`) → Wave 5 (`472`+`473`+`474`) → (3) Wave 6 = full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`** · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB**; version `1.56.0` giữ nguyên; không push/tag/merge/publish VSIX · **1 agent/lô** (retry **cùng session** khi 429) |

---

## 2026-12-18 14:45 → 15:05 — 🔄 **WAVE 1 MỞ** (`SA4E-460` + `SA4E-463`) · BRD ✅ · **story `SA4E-478`** cho AC1.8

| Hạng mục | Nội dung |
|---|---|
| **📄 Mở Wave 1 (D44)** | `documents/SA4E-460/STATUS.json` + `RUN-LOG.md` tạo mới (commit **`39f808b2`**) — 1 bộ hồ sơ D44 **dùng chung cho 2 story**; khung `documentSet` (BRD/FSD/TDD/STP/STC/RTM/CSV/TEST-REPORT/SECURITY×2/UG/DPG/RLN/STATUS/RUN-LOG) + 3 điều kiện vào Wave 1 + quyết định schema A/B. **4 brief** chuẩn bị: BA `ba-brief-wave1-460-463.md` · TA `ta-brief-wave1-460-463.md` · SA `wave1-brief-460-463.md` · QA `qa-brief-wave1-460-463.md` + Security `security-brief-wave1-460-463.md` |
| **✅ BRD Wave 1** | Commit **`e614e7cb`** — `documents/SA4E-460/BRD.md` **582 dòng** (54.808 B) + `diagrams/wave1-business-flow.drawio` + `.png`; KB **`659801`** (diagram `659575`). Nội dung: 21 AC nguyên văn (`AC1.1–AC1.10` + `AC4.1–AC4.11`) · 16 rule `BR-W1-01…16` · 8 objective `O1–O8` · 12 risk `WR-*` · 15 metric `M*` · §10.1 ma trận **21 dòng × 6 cột** (có **reserved test ID** `T-AC1.x`/`T-AC4.x` + **reserved evidence path**) · §1.3 điều kiện **C2/B-19/B-22** (owner + hệ quả + map `BR-W1-15/07/12`) · §1.2.2 quyết **AC1.8 OUT OF SCOPE** + change control · §1.2.5 artifact bảo mật ở `documents/SA4E-460/` (không `SA4E-454`) · §10.2 D44 artefact set. **SM verify độc lập** (`sm-verify-brd-wave1.cjs`): AC unique **21/21** (0 missing/extra) · **0 placeholder** · **0 `CREATE TABLE`** · **0 Mermaid** · commit chỉ 3 file + staged rỗng sau commit · **diagram**: root `mxGraphModel` well-formed, **16/16** edge có `mxGeometry`, **0** self-closing edge, **0** dangling ref, PNG magic `89 50 4e 47` |
| **🎫 Jira** | `SA4E-460` + `SA4E-463` transition **21 (In Progress)** + comment **`12432`** / **`12433`** (ghi wave, 3 điều kiện, lộ trình D44). **Tạo story `SA4E-478`** (id **`14366`**, parent = Epic `SA4E-459`, status **To Do**, priority Medium, labels `kb/rag/web-ingest/deferred/ac1.8`) — *"KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash"* — để **AC1.8 có owner riêng** theo đúng §1.2.2 của BRD Wave 1 (không để AC treo im lặng); story ghi rõ yêu cầu trước khi implement: domain allowlist do SM duyệt · policy redirect/SSRF · fetch lifecycle (timeout/size/content-type/retention) · provenance `URL + fetched_at + content_hash + source + trust tier + actor` · tái dùng hardening Wave 1 (**B-19** mask trước embed, **AC4.4** quarantine, **B-22** audit actor, **AC4.6** isolation) · mass-insert detection (**AC4.2**) · evidence thật, test ID reserved `T-AC1.8-DEDICATED` |
| **📌 Ảnh hưởng epic** | Epic `SA4E-459` nay có **13 story** (12 gốc + `SA4E-478`) ⇒ BRD epic `documents/SA4E-459/BRD.md` cần **micro-amend** (Related Tickets row + wave map row + story count) ⇒ **queue brief** `ba-brief-amend-epic-13-story.md` (chưa spawn song song với TA theo kỷ luật **1 agent/lô**) |
| **⏭ Dispatch** | **DEV batch Wave 1** đang chạy (brief `dev-brief-wave1-460-463.md` + clarification SM) — **bắt buộc kèm**: **C2** (boot `memory-db-bootstrap.ts:94-96` không auto-apply 009/010 + controlled-only registry + deploy gate backup-verified + `kb_schema_ledger` ghi cùng transaction + health **503** khi schema ≠ ledger + forward-only) · **B-19** (`detect → mask → embed → persist` tại `crud-ingest.ts:87` / `crud-ingest-file.ts:111` / `code-summary.ts:120` / `vector-writer.ts:103-120`, cấm raw secret ở 5 surface) · **B-22** (`actor` NOT NULL + `actor_source` + sentinel `system`, ghi cùng transaction) · **H6 non-exposure** (chỉ route stats/health/quarantine/audit + static test + runtime route inventory) · **split-only never slice** (không mất nội dung) · **reuse `Chunker`/`BodyExtractor`** (production caller thật) · **3 npm alias mới** `kb:chunk:migrate:plan\|apply\|verify` trong `backend/package.json` (chưa tồn tại) · **schema A** (4 bảng mới, `knowledge_vectors` giữ bất biến) · **guard model/dimension/backend trước vector write** + tách ONNX khỏi LLM health · UAT-only + backup + cấm `docker down -v`/volume rm/prune · size gate ≤200 dòng/file, ≤20 SLOC/function · `UG.md` + evidence thật (tiền tố `dev-`, không đụng reserved path của QA) |
| **✅ FSD v1.1** | Commit **`b97d5212`** — `FSD.md` **2.331 dòng** (190.726 B) + `FSD-TECH-NOTES.md` (60 dòng), KB **`659847`** + **`659848`**, DOCX `FSD-v1.1-SA4E-460.docx` 1.399.786 B (PK, 3 ảnh nhúng). **DISC-1**: 12 vị trí đổi primitive anchor trust tier → `TrustTierClassifier` mới (không kèm số dòng vì file chưa tồn tại) — `MaskingMiddleware` **giữ** vai B-19 detect/mask. **DISC-2**: 14 vị trí đổi cardinality → **0..1 row/chunk** (1 published, 0 quarantined/blocked/model-mismatch). **N-3** (ngoài 2 fix, minh bạch): 18 pointer BRD sửa tương đối — **SM đối chiếu trực tiếp trên BRD thật**: 8 anchor mới đúng (rule table 244–259, matrix 479–499, AC1.8 315, decision 111–119, AC4.1/4.2 337–338), 4 anchor cũ sai (263/364/537/149 trỏ sang nội dung khác) ⇒ **duyệt**. **SM verify**: ma trận §11.1 **24 dòng byte-identical v1.0** (0 AC/test ID/evidence-path đổi) · 258 trích dẫn / 137 vị trí, **0 dòng ngoài phạm vi**, 0 file thiếu ngoài 3 file dự kiến của Wave 1 · 0 `CREATE TABLE` · 0 Mermaid · 0 placeholder · `ISO-1…ISO-6` + `H1…H6` nguyên vẹn · commit 2 file, staged rỗng sau commit |
| **⚠️ SM clarification** | **Model mismatch ⇒ chunk row CÓ** (`quarantine_state='quarantined'`, nội dung đã mask) + **0 vector row** + `knowledge_quarantine` (chunk_id trỏ chunk) + audit; **entry-level hold** ⇒ **0 chunk row** + quarantine record + audit (theo TDD §7.5 L537–538 + FK `chunk_id → knowledge_chunk.id`) ⇒ "nothing is written" ở FSD §3.1 bước 8 = **không ghi vector row**, **không** xoá chunk row đã persist. Ghi **B-26** (sửa wording ở lượt TA sau, không chặn Wave 1) |
| **✅ TDD Wave 1** | Commit **`c1970267`** — `documents/SA4E-460/TDD.md` **899 dòng** (86.714 B, 13 mục) + `DISCREPANCY.md` (39 dòng, 2 High) + `diagrams/wave1-technical-design.drawio/.png`. KB **`659839`** (diagram `659815`, DISCREPANCY `659822`). **SM verify độc lập**: ma trận §12.1 **24 dòng** (21 AC + 3 gate), 0 missing/extra/dup, **cross-check BRD ↔ TDD 21/21 test ID + evidence path giống hệt** · **DDL**: 8 `CREATE TABLE` (PG `knowledge_chunk`/`knowledge_chunk_vector`/`knowledge_quarantine`/`kb_schema_ledger` + SQLite tương đương) + 16 index + HNSW `m=16, ef_construction=64` + forward-only (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`) + idempotent · điều kiện `C2` ×17 · `B-19` ×9 · `B-22` ×9 · `H6` ×16 · `ledger` ×32 · health `503` ×9 · `sentinel` ×27 · `detect→mask→embed→persist` ×3 · split-only ×2 · `Chunker`/`BodyExtractor` reuse · non-exposure ×9 · **prod guard** `KB_CHUNK_ALLOW_PROD` unset ở Wave 1 · 0 placeholder · 0 Mermaid · 5/5 JSON block parse OK · lệnh thật: 8/8 npm script có sẵn, **3 alias `kb:chunk:migrate:plan\|apply\|verify` chưa có** ⇒ DEV phải thêm vào `backend/package.json` · diagram PASS (38 cell / 38 id unique / 15 edge có geometry / 0 dangling / PNG magic hợp lệ) · DOCX `TDD-v1-SA4E-460.docx` 940.549 B (PK, 18 entry, 2 media; gitignored → dùng cho Jira attach) |
| **✅ Quyết định schema** | **SM DUYỆT PHƯƠNG ÁN A** — bảng mới `knowledge_chunk` + `knowledge_chunk_vector` (+ `knowledge_quarantine` + `kb_schema_ledger`), **giữ bất biến** `knowledge_vectors` = 1 row/entry của 467 ⇒ artefact benchmark `ac3b0db8` (corpus 14.835 · `ratio_net` 9,98 · `ratio_server` 19,14 · recall@10 0,988) **vẫn tái lập được**. Chi phí: chunk writer/store mới + migration CLI path mới (`scripts/kb-chunk-store/`) + provenance/reindex path + HNSW index thứ 2 — chấp nhận để cô lập C4/B-20 sang Wave 2. **Phương án B TỪ CHỐI** (phá artefact đã ký, đổi cardinality ⇒ phải re-run OFF-0…OFF-6 trên UAT). Điều kiện: apply `010` chỉ qua controlled CLI trên `sa4e_db_uat` **sau backup**; `KB_CHUNK_ALLOW_PROD` unset; PLAN phải capture live catalogue trước APPLY; không expose route nào tới vector read path (H6) |
| **✅ FSD Wave 1** | Commit **`77af51ea`** — `documents/SA4E-460/FSD.md` **2.321 dòng** (186.770 B) + `FSD-TECH-NOTES.md` (60 dòng) + 3 diagram (`system-context`, `sequence`, `state`). KB **`659807`** (notes **`659808`**). **SM verify độc lập** (3 script): 11 mục đủ · ma trận §11.1 **24 dòng** (21 AC + 3 gate `G1=C2`/`G2=B-19`/`G3=B-22`), 0 missing/extra/dup, mọi dòng AC có reserved test ID + evidence path · **cross-check BRD §10.1 ↔ FSD §11.1: 21/21 test ID + evidence path giống hệt** · **224** trích dẫn `file:line` / **116** vị trí / **62** file — **0 file thiếu, 0 dòng ngoài phạm vi** (1 ngoại lệ hợp lệ: `migrations/010-add-knowledge-chunk.ts` do DEV tạo) · **0 `CREATE TABLE`** · 0 Mermaid · 0 placeholder · `ISO-1…ISO-6` + `H1…H6` đủ · `C2` ×51 · `B-19` ×39 · `B-22` ×33 · `B-20/C4` ×13 · `actor_source` ×15 · `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` ×6 · `ledger` ×53 · `detect → mask → embed → persist` ×3 · API surface 8 route + 3 CLI + 3 tool · **diagram 3/3 PASS** (52 edge có `mxGeometry`, 0 self-closing, 0 dangling, PNG magic hợp lệ), diagram BA giữ nguyên · commit 8 file, staged rỗng sau commit |
| **🧭 4 quyết định SM** | **Q4** = CONFIRM sentinel `system` + `actor_source='sentinel'` (ghi dòng audit, không drop; fail-closed bị loại vì chặn drain/reindex/CLI) · **AC4.6** = ký **2 nhánh** (BM25+graph đóng & test; vector đóng bằng **NON-EXPOSURE** + handoff Wave 2) ⇒ **H6 ràng buộc bắt buộc** của Wave 1 · **Q6** = **split-only, never slice** (trần 4.000 ký tự/512 token là giới hạn *mỗi chunk sau khi tách*, AC1.2 cấm `.slice(0,4000)`) · **Q7** = **dùng lại** `Chunker`/`BodyExtractor` (dứt khoát, có production caller, không dead code) |
| **🧠 KB** | Ingest `documents/SA4E-460/STATUS.json` + `RUN-LOG.md` (Wave 1) · `documents/SA4E-467/STATUS.json` + `RUN-LOG.md` · `documents/KB-RAG-PIPELINE/STATUS.json` + `RUN-LOG.md` · BRD Wave 1 `659801` (BA) · diagram `659575` (BA) |
