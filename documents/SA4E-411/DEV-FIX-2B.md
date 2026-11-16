# DEV-FIX-2B — Sửa SA4E-423/424/425 theo TA-REVIEW-B §5–§7
Worktree SA4E-411. Không push/merge/Jira. Không bị chặn.

## Phát hiện chính
Working tree đã có sẵn đợt DEV-FIX-2 (chưa commit) cho phần lớn finding 423–425. Tôi xác minh lại, bổ sung test còn thiếu (retention có chạy thật; lý do từ chối lưu ở `log_ref`), cập nhật kỳ vọng schema V8, rồi commit riêng từng ticket.
FAIL-trước: log `.analysis/redcheck-E.log` (chạy test trên code HEAD cũ): `agent-fix2.test.ts` 12/13 FAIL, `staged-patch-fix2.test.ts` 6/6 FAIL. Test mới `agent-fix2b` (retention): đã bẻ tạm `maybePrune` → FAIL (`expected 1002 <= 51`), khôi phục → PASS.

## Bảng kết quả
| Ticket | Finding | Test tái hiện (FAIL trước → PASS sau) | Fix | Commit |
|---|---|---|---|---|
| 423 | D423-1 chữ ký/kiểu trả về lệch TDD §4.7 | `agent-fix2` SEC-08 (FAIL→PASS) | `summarizeForResume(db, runId)` + `createAgentStateRecovery`; trả `approvedPlan`, `pendingApproval` | 9a2f649e |
| 423 | D423-2 plan không APPROVED vẫn là hiện hành (Cao) | "takes the APPROVED plan…", "no approved plan → null" | `currentPlan()` chỉ APPROVED/EXECUTING | 9a2f649e |
| 423 | D423-3 SKIPPED/FAILED/dependency/plan_id | "steps: SKIPPED…", "a dependency that finished…" | lọc theo `plan_id`; SKIPPED=xong; chỉ PENDING/RUNNING và deps xong mới là bước kế | 9a2f649e |
| 423 | D423-4 contiguity sai khi nhiều run (Cao) | "two runs appending interleaved" (FAIL: `SseGapError … [3,4,6,8]`) | cột `run_seq` theo run (migration V8); `verifyEventContiguity` dùng `run_seq` | 9a2f649e |
| 423 | #6 multi-tenant | "a run of another project is not replayable" | `verifyEventContiguity(db, runId, projectId?)` lọc project | 9a2f649e |
| 424 | D424 #2 apply patch do caller truyền (bypass approval) (Cao) | `staged-patch-fix2` "approved patch A is what gets written" | bảng `staged_patch` (bất biến, trigger), `applyAfterApproval(changeSetId, approvalId, projectId)` đọc patch từ DB, kiểm `diff_hash` | af2d8d33 |
| 424 | #3 approval không gắn change_set | "approvals from another run/project or unknown change set are refused" | kiểm `proposed_changeset_id`, `agent_run_id`, `project_id` → `APPROVAL_MISMATCH` | af2d8d33 |
| 424 | #7 change_set không tồn tại | cùng test trên | `CHANGE_SET_NOT_FOUND` | af2d8d33 |
| 424 | #6 patch invalid vẫn tạo approval | "stale-base at stage time creates NO pending approval" + `staged-patch.test` SEC-03 | invalid → change_set DISCARDED, không approval | af2d8d33 |
| 424 | #8 không transaction | "stage is atomic…", "APPLIED flip … rollback" | `withTransaction` cho stage và flip APPLIED (ghi file nằm ngoài transaction) | af2d8d33 |
| 424 | #9 không lưu lý do từ chối | `staged-patch-fix2` "#9 audit…" (mới; log_ref=STALE_BASE) | lý do ghi `execution_run.log_ref` (code đã có, nay có test) | af2d8d33 |
| 424 | test line 161 luôn đúng | `staged-patch.test.ts` audit check đã là `=== 'STALE_BASE'` | sửa assert | af2d8d33 |
| 425 | #5 mọi replay ném SseGapError khi ≥2 run (Cao) | `agent-fix2` interleaved (FAIL→PASS) | cursor = `run_seq` | 7d9c988e |
| 425 | #6 cursor đã prune / vượt cuối không báo (FR-SSE-03) | "cursor already pruned", "cursor ahead" | `SseGapError` reason `CURSOR_PRUNED`/`CURSOR_AHEAD` | 7d9c988e |
| 425 | #3 `append` trả MAX(id) | `agent-persistence.fix` B2 (xen kẽ writer) | tra theo `lastInsertRowid` | 7d9c988e |
| 425 | #7 `pruneEventLog` không ai gọi, không transaction | `agent-fix2b` (mới, FAIL khi tắt) + "retention never deletes newest" | `maybePrune` mỗi 1000 publish, `runRetention`, transaction, lỗi prune log error không làm hỏng publish; giữ event mới nhất | 7d9c988e |
| 425 | SEC-10 replay theo tenant, frame injection | "SEC-10 …" 2 test | `assertRunVisible`, regex cho event type | 7d9c988e |

## Regression
- `backend` `tsc --noEmit`: sạch.
- `vitest agent security acceptance db regression retrieval pipeline`: 31 file, 231 PASS / 2 skipped, 0 FAIL (sau khi sửa kỳ vọng schema V8 ở `sa4e-regression.test.ts`).

## Chưa sửa / lưu ý
- 423 #1 cũ: `RunStateSnapshot`-based `summarizeRunState` giữ lại (thuần, test được). Không có vấn đề.
- 424 #10 (tên mã lỗi FSD §9.1 `STALE_BASE_HASH`/`PATH_TRAVERSAL` vs code `STALE_BASE`/`PATH_INVALID`) và 424 #1 (chữ ký thêm runId/projectId/baseCommitId), 425 #1 (`publish` trả frame, `replay` trả mảng thay vì AsyncIterable), 425 #8 (chưa có route HTTP/heartbeat): là cập nhật TDD/FSD hoặc ticket kế, không phải bug code. Chưa làm.
- 423 #4 (restart tiến trình thật): chấp nhận theo review.

## Ghi chú commit (file lẫn / phụ thuộc)
- `db/migrations.ts` trong commit 423 chứa cả hunk V7 (của 413) + V8; import `migration-v7.js` chưa được commit nên commit 423 chưa build độc lập cho tới khi 413 (migration-v7*.ts) được commit.
- `db/tx.ts` (413, untracked) được `staged-patch.ts` (424) và `sse-stream.ts` (425) import; chưa commit.
- `migration-v8.ts` (commit 423) chứa cả `staged_patch` (424) và `run_seq` (423/425), không tách.
- `agent-fix2.test.ts` (commit 423) chứa cả test của 425.
- `agent-event-log.ts` (416) vào commit 425; `agent-persistence.ts` (416) KHÔNG commit (đang lẫn thay đổi khác).
- Không commit: `sa4e-regression.test.ts` (đã sửa `toBe(8)`, nhưng lẫn hunk SEC-09 của 413/429), `acceptance-ac13-16.test.ts` (427), `.kiro/settings/mcp.json`, các file 413–419/427–429.
