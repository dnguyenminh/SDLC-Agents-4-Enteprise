# DEV-FIX-2A — Sửa SA4E-420/421/422 theo TA-REVIEW-B §2–§4
Worktree SA4E-411. Không push/merge/Jira. Không có công cụ bị chặn.

## Phát hiện quan trọng
Working tree đã chứa sẵn một đợt sửa chưa commit (DEV-FIX-2 trước đó, file `*-fix2*.test.ts`) cho phần lớn finding Cao của 420/421/422. Tôi xác minh chúng (test PASS), sửa các finding còn lại, rồi commit theo ticket.

## Bảng kết quả
| Ticket | Finding | Test tái hiện | Fix | Commit |
|---|---|---|---|---|
| 420 | D420-1 skeleton không lọc snapshot (Cao) | `core-tools-fix2.test.ts` (có sẵn, PASS) | `AND s.snapshot_id = snap.id` | 6b0bc9b2 |
| 420 | D420-2 IMPLEMENTATIONS trả sai node (Cao) | `core-tools-fix2.test.ts` (PASS) | trả `from_symbol_id` | 6b0bc9b2 |
| 420 | #6 loader theo symlink (TB) | `core-tools-fix2.test.ts` SEC-06 (PASS) | dùng `resolveWorkspacePath` | 6b0bc9b2 |
| 420 | #7 call graph: lẫn kind, nhân dòng, không cap (TB) | `core-tools-fix2a.test.ts` 3 test: FAIL trước (`['symUtil'×3]`, `['symLogin','symAuth','symLogin']`), PASS sau | `call-graph-query.ts`: lọc `kind=CALLS/INHERITS`, GROUP BY neighbour, cap `MAX_GRAPH_NODES=50` + `truncated` | 6b0bc9b2 |
| 420 | D420-3 lọc kind/path sau khi cắt limit (TB) | `fix2a` 3 test (kind, path_filter, phân trang không điều kiện): FAIL trước, PASS sau | `symbol-search.ts`: over-fetch ×4 (tối đa 500) tới khi đủ sau lọc; `truncated` chính xác | 6b0bc9b2 |
| 420 | D420-5 catch rỗng + model cứng (Thấp, vi phạm code-standards) | `fix2a` 1 test: FAIL trước, PASS sau | warn 1 lần/lý do; `EmbedModel` là tham số constructor (mặc định cũ) | 6b0bc9b2 |
| 421 | D421-1 exemption không nối evidence→toolCallId (Cao) | `eviction-fix2.test.ts` (có sẵn, PASS) | `HistoryMessage.evidenceIds`, `historyMessageFromToolResult` | 5f4d6027 |
| 421 | D421-2 evict nhầm role/trùng toolCallId (Cao) | `eviction-fix2.test.ts` (PASS) | chỉ role `tool`, khóa theo chỉ số | 5f4d6027 |
| 421 | D421-3 Goal tách câu sai (TB) | `eviction-fix2.test.ts` Goal (PASS) | tách theo `[.!?]+\s|$` | 5f4d6027 |
| 422 | URL `/v1/tokenize` sai (Cao/Nghi) | `runtime-tokenizer.test.ts` (PASS); bằng chứng thật `evidence/llamacpp-tokenize-probe.md` (`/tokenize` 200, `/v1/tokenize` 404) | `tokenizeUrl()` bỏ `/v1` | e8d15e16 |
| 422 | log debug, thiếu adapter TDD §4.6, phạm vi AC-17 (TB) | cùng file test + `acceptance-ac17.test.ts` (PASS) | warn-once, `createRuntimeTokenizer`, `RUNTIME_COUNTED_SCOPE` | e8d15e16 |

Lưu ý FAIL-trước: 7/7 test `core-tools-fix2a` FAIL trên `core-tools.ts` gốc HEAD (đã thêm tạm 2 export để import chạy); các test fix2/fix2-eviction/422 là của đợt trước, FAIL-trước do đợt đó ghi nhận.

## Regression
- `backend`: `tsc --noEmit` sạch; `vitest agent-tools scratchpad retrieval regression`: 52/53 PASS.
- 1 FAIL ngoài phạm vi: `regression/sa4e-regression.test.ts:98` kỳ vọng schema version 7 nhưng có `migration-v8.ts` (chưa commit, của đợt khác) nên là 8. Cần cập nhật kỳ vọng ở đợt sở hữu V8.
- `extension`: `vitest src/pi-agent`: 75 file, 578 test PASS.

## Chưa sửa
- 420 D420-4 / #2 / #3: `read_code_block` đọc working tree thay vì snapshot đã pin; tên `query` vs `q`; shape `ToolResult`. Cần quyết định thiết kế/cập nhật TDD (không phải bug code).
- 420 #4 "hybrid" ở runtime: `embedFn` production là `unavailableQueryEmbedder` (luôn throw) nên chỉ lexical; cần nối embedder đồng bộ thật (ngoài phạm vi).
- 421 D421-4: `assertScratchpadBeforeToolCall` chưa nối vào vòng lặp agent. Repo không có vòng lặp chứa scratchpad (extension không tham chiếu); cần chủ sở hữu agent loop.
- 422 #5 (trộn số thật/estimate trong escalation): mức thấp, suy luận, chưa có test chứng minh.

## Ghi chú commit
- `core-tools.ts` trong commit 420 gồm cả hunk SEC-05 (dùng `v.sanitized`) của đợt trước; `workspace-source-loader.ts` (SEC-06) cũng vào commit 420. `security/tool-schemas.ts` (có thay đổi sanitized chưa commit) KHÔNG được commit, nên commit 420 đứng độc lập chỉ khi tool-schemas được commit cùng.
- `token-eviction.integration.test.ts` backend nằm trong commit 421; bản extension (428) không commit.
- Script tạm `.analysis/edit-core-tools.mjs`, `.analysis/core-tools.new.bak` không commit.
