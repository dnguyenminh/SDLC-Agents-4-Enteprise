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

### Rủi ro còn lại
- `wt-sa4e475-parent` còn là **orphan dir** (không còn trong `git worktree list`) — sau khi gỡ junction nó vô hại, nhưng **không được** `rm -rf` theo kiểu xoá đệ quy mà không kiểm tra reparse point.
- Backend QA của QA agent còn chạy ở port 48721 (PID 41092) — cần dọn sau khi chốt.
- `backend/.code-intel/index.db` cần rebuild/reindex (code-index có thể stale).

---

## 2026-12-16 — Quyết định R8 / R9 (user chốt)

| # | Câu hỏi | Quyết định | Tác động |
|---|---|---|---|
| R8 | pgvector có sẵn trên instance PostgreSQL prod không? | **CÓ** | `SA4E-467` chốt **HNSW ưu tiên**, ivfflat = fallback. AC-A.3 cập nhật; AC-A.5 / AC-A.6 giữ nguyên. Rủi ro R8 **đóng**. |
| R9 | 82,7% corpus là `WORKER_FINDING` bị ẩn — có mở không? | **ĐỒNG Ý** (theo hướng cờ tường minh) | `SA4E-468` thêm **AC-B.10..B.12**: cờ tường minh `include_worker_findings`, **mặc định giữ nguyên hành vi cũ**, session isolation **không** nới, phải đo impact (recall / noise / latency p95) trước khi đề xuất bật mặc định. Rủi ro R9 **đóng**. |

---

## 2026-12-16 — Tiến độ remediation SA4E-475 / SA4E-476

| Ticket | Commit | Trạng thái |
|---|---|---|
| `SA4E-475` (backend path boundary = repo root) | `1ec86d35` | QA verdict **APPROVED_WITH_FINDINGS** — 7 PASS / 1 PARTIAL / 1 **FAIL (AC-5)**. F-1 Major (symlink/junction escape ở nhánh legacy-relative) + F-2 Major (test skip symlink trên win32) ⇒ **đang sửa tận gốc** tại 1 choke point duy nhất. |
| `SA4E-476` (extension mirror đăng ký workspace folder) | `e524ff79` | Unit + integration 53/53 PASS, full extension suite 6.511 PASS / 0 fail. **Live AC-1 còn chờ** `Developer: Reload Window` (extension host đang phục vụ code cũ) — 1 thao tác của người vận hành. |
| `SA4E-475` QA report | `07081545` | `documents/SA4E-475/TEST-REPORT.md` (574 dòng) |
