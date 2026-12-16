# Baseline unit test — wave 0' (`SA4E-459`)

> **Mục đích:** lập **baseline chính thức** của `npm run test:unit` mà QA sẽ so sánh khi verify `SA4E-467` / `SA4E-468`.
> **Nguyên tắc:** gate = *không được có file fail **mới*** — **không** yêu cầu 0 fail (không khả thi trên máy đang chạy nhiều session).

## 1. Lệnh đo

```powershell
cd backend
npm run test:unit 2>&1 | Out-File -Encoding utf8 C:\Users\ASUS\AppData\Local\Temp\opencode\test-unit-baseline-2026-12-16.log
```

| Hạng mục | Giá trị |
|---|---|
| Thời điểm chạy | **2026-12-16 16:27:53** (bắt đầu) → duration **94,95 s** |
| **Exit code** | **1** (do có fail) |
| **Test Files** | **8 failed \| 555 passed (563)** |
| **Tests** | **10 failed \| 4524 passed \| 4 skipped (4538)** |
| Tổng thời gian (aggregated) | transform 233,44 s · setup 101,90 s · import 558,24 s · tests 596,53 s |
| Log đầy đủ | `C:\Users\ASUS\AppData\Local\Temp\opencode\test-unit-baseline-2026-12-16.log` (**0,99 MB · 5.783 dòng** — không commit vì quá lớn) |

## 2. 8 file FAIL (đầy đủ, không thiếu)

| # | File | Test fail | Thời gian | Phân loại nguyên nhân |
|---|---|---|---|---|
| 1 | `src/engine/map/__tests__/repo-map-service.test.ts` | 1 | 2.070 s | **assert perf budget `< 500 ms`** — chạy **1.783 ms** |
| 2 | `src/server/routes/__tests__/legacy-pin-guard.it.test.ts` | 1 | 30,534 s | **timeout 30 s** — *"4. returns 200 with strictly snapshot-scoped results and pinned metadata on valid pin"* |
| 3 | `src/server/routes/__tests__/engine-routes.it.test.ts` | 1 | 30,979 s | **timeout 30 s** — *"POST /api/engine/search returns 200 with pinned snapshot results"* |
| 4 | `src/engine/pipeline/__tests__/snapshot-rename-delete.it.test.ts` | 1 | 62,861 s | **timeout** — *"prunes deleted files on Commit #2, publishes READY Snapshot #2 (gen=2), and keeps Snapshot #1 immutable"* |
| 5 | `src/server/routes/__tests__/incremental-snapshot.it.test.ts` | 1 | 62,344 s | **timeout** — *"mints Snapshot #2 READY (gen=2) on uncommitted add/change/delete while keeping Snapshot #1 immutable"* |
| 6 | `src/server/routes/__tests__/engine-sse-live.it.test.ts` | 2 | 60,016 s | **timeout 30 s × 2** — *"SA4E-425: GET /events?follow=1 stays open…"* · *"SA4E-416: POST /api/engine/search writes real agent_tool_execution & retrieval_evidence rows…"* |
| 7 | `src/server/routes/__tests__/engine-agent-routes.it.test.ts` | 2 | 61,119 s | **timeout 30 s × 2** — *"auto-resolves READY snapshot, persists run/plan/steps/approvals, resumes on a fresh app with 0 duplicate events"* · *"enforces tenant isolation on /resume and /approvals/:id/decision (404 for foreign JWT)"* |
| 8 | `src/engine/pipeline/__tests__/snapshot-index-bridge.it.test.ts` | 1 | 70,449 s | **timeout** — *"populates all V6 snapshot tables from runFullIndex(), serves hybrid search/tools/repo-map, and is idempotent"* |

⇒ **Tổng 10 test fail / 8 file fail.** **KHÔNG file nào** thuộc `modules/memory/task-queue/` ⇒ **không** liên quan lát T+0 (`dead-letter.ts`).

## 3. Phân loại

| Nhóm | Số test | Nguyên nhân |
|---|---|---|
| **Timeout do tải máy** | **9** | 8 file × integration test cần > 30 s; shared tree có ~276 file WIP của phiên khác + nhiều session chạy song song ⇒ thời gian import/transform bị nhân lên |
| **Assert perf budget** | **1** | `repo-map-service.test.ts` đòi `< 500 ms`, chạy **1.783 ms** ⇒ phụ thuộc tải máy (đã biết là flaky: lần chạy DEV trước đó **pass**) |

## 4. Gate cho QA

> `npm run test:unit` sau khi implement `SA4E-467` / `SA4E-468` phải:
> 1. có **≥ 555 file pass**;
> 2. **fail đúng 8 file** ở §2 (được phép đổi *thứ tự* / *thời gian* / *assert perf budget* theo tải máy, nhưng **không được** đổi **tập file**);
> 3. **KHÔNG** có file fail **mới**;
> 4. **mọi file** thuộc `modules/memory/vector/**`, `modules/memory/task-queue/**`, `scripts/kb-vector-store/**` phải **pass 100 %**.

## 5. Đính chính (SM, 2026-12-16 ~16:40)

Bản **đầu tiên** của hồ sơ (commit `8b91fb0b`) đã ghi sai số tổng (`579 pass / 588 file`, `11 test fail / 4575 pass`) — số đó lấy từ một lần chạy **bị cắt output** (dòng summary không có trong file capture) ⇒ **sai**. Số liệu **đúng** là số ở §1, đo lại bằng `Out-File` (không cắt) + đọc trực tiếp dòng `Test Files` / `Tests`.

Danh sách **8 file** trong bản đầu **đã đúng**; chỉ **tổng số** bị sai. Hồ sơ đã sửa tại commit `sửa baseline` (RUN-LOG §4 · STATUS `sliceT0_468.testBaseline` · PLAN mục *Baseline test*).

> **Bài học (bổ sung cho RUN-LOG §7):** một capture đã bị **truncate** không phải là một phép đo — nếu dòng summary không nằm trong file capture thì **không** được suy ra số tổng từ output đã cắt.
