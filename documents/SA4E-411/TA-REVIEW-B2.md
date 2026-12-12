# TA-REVIEW-B2 — Technical Re-Review SA4E-420..425 (sau DEV-FIX-2A/2B)

Reviewer: ta-agent. Chỉ review, không sửa code. Nhánh `dnguyenminh/SA4E-411`, HEAD `7d9c988e`.
Đầu vào: `TA-REVIEW-B.md` §2-§7, `DEV-FIX-2A.md`, `DEV-FIX-2B.md`, code tại các commit fix (đã đọc file thật, không chỉ báo cáo).

## 1. Xác minh chạy lại
| Lệnh (worktree) | Kết quả |
|---|---|
| `backend`: `vitest run agent-tools scratchpad agent security acceptance db` | 65 file pass, 1 skipped; 499 test pass, 13 skipped, 0 fail |
| `backend`: `tsc --noEmit` | sạch |
| `extension`: `vitest run src/pi-agent` | 75 file, 578 test pass |

Ghi chú: kết quả chạy trên working tree (có file chưa commit của 413/429). Tôi không dựng được từng commit riêng, xem mục 4.

## 2. Verdict theo ticket
| Ticket | Commit | Verdict | Finding còn lại |
|---|---|---|---|
| SA4E-420 | 6b0bc9b2 | **APPROVED** | Không có blocker. Nợ: R-420-a, R-420-b |
| SA4E-421 | 5f4d6027 | **APPROVED** | Không có blocker. Nợ: R-421-a, R-421-b |
| SA4E-422 | e8d15e16 | **APPROVED** | Không có blocker. Nợ: R-422-a |
| SA4E-423 | 9a2f649e | **APPROVED** | Không có blocker. Nợ: R-423-a. Điều kiện merge: mục 4 |
| SA4E-424 | af2d8d33 | **APPROVED** | Không có blocker. Nợ: R-424-a, R-424-b. Điều kiện merge: mục 4 |
| SA4E-425 | 7d9c988e | **APPROVED** | Không có blocker. Nợ: R-425-a. Điều kiện merge: mục 4 |

Không ticket nào ở CHANGES REQUESTED.

## 3. Đối chiếu finding gốc
### 420
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| D420-1 skeleton không lọc snapshot (Cao) | Đã xử lý | `core-tools.ts` `WHERE snap.id = ? AND s.snapshot_id = snap.id`; test `core-tools-fix2.test.ts` |
| D420-2 IMPLEMENTATIONS sai node (Cao) | Đã xử lý | `call-graph-query.ts` SHAPES.IMPLEMENTATIONS neighbour = `from_symbol_id`, `kind='INHERITS'` |
| #7 lẫn kind, nhân dòng, không cap | Đã xử lý | lọc `r.kind=?`, `GROUP BY neighbour`, `MAX_GRAPH_NODES=50`, `truncated` |
| D420-3 lọc sau khi cắt limit | Đã xử lý | `symbol-search.ts` `collectFiltered`: over-fetch x4 tới 500, `exhausted` dừng vòng lặp |
| D420-5 catch rỗng, model cứng | Đã xử lý | warn một lần theo lý do; `EmbedModel` là tham số constructor |
| #6 symlink | Đã xử lý | `workspace-source-loader.ts` dùng `resolveWorkspacePath` (realpath) |
| D420-4 read_code_block đọc working tree | Chưa sửa, chấp nhận (R-420-a) | |
| #2/#3 tên `query`, shape `ToolResult` | Chưa sửa, chấp nhận (R-420-b) | |
| Hybrid không chạy ở runtime (embedder) | Chưa sửa, thuộc ticket khác (R-420-b) | `unavailableQueryEmbedder` luôn throw, nay có warn nên không còn im lặng |

### 421
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| D421-1 exempt không nối evidence→toolCallId (Cao) | Đã xử lý | `HistoryMessage.evidenceIds`, `isExempt` dùng `evidenceIds`, `historyMessageFromToolResult` |
| D421-2 evict nhầm role/trùng toolCallId (Cao) | Đã xử lý | chỉ `role==='tool'`, xếp hạng và tombstone theo chỉ số (`batchEvict`) |
| D421-3 Goal tách câu | Đã xử lý | `scratchpad.ts`, test `eviction-fix2.test.ts` |
| Test có `if` có thể không assert | Đã xử lý (theo báo cáo, `eviction.test.ts` sửa trong commit) | |
| D421-4 chưa nối vòng lặp agent | Chấp nhận, thuộc ticket khác (R-421-b) | |

### 422
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| URL `/v1/tokenize` (Cao) | Đã xử lý | `tokenizeUrl()` bỏ `/v1`; `evidence/llamacpp-tokenize-probe.md`: `/tokenize` 200, `/v1/tokenize` 404 trên llama-server thật |
| log debug | Đã xử lý | `warnFailOpenOnce` mức warn, một lần mỗi URL |
| Thiếu `RuntimeTokenizer` (TDD §4.6) | Đã xử lý | `createRuntimeTokenizer`, `RuntimeTokenizerUnavailableError` |
| Phạm vi AC-17 | Đã xử lý bằng tài liệu | `RUNTIME_COUNTED_SCOPE='static-context'`; `ACCEPTANCE-MATRIX.md` AC-17 ghi rõ giới hạn tool-schema |
| #5 trộn số thật/estimate | Chấp nhận (suy luận, mức thấp) | |

### 423
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| D423-1 chữ ký lệch TDD §4.7 | Đã xử lý | `summarizeForResume(db, runId)`, `createAgentStateRecovery`, trả `approvedPlan`, `pendingApproval` |
| D423-2 plan không APPROVED (Cao) | Đã xử lý | `currentPlan()` chỉ APPROVED/EXECUTING |
| D423-3 SKIPPED/FAILED/dependency/plan_id | Đã xử lý | lọc theo `plan_id`; SKIPPED coi là xong; chỉ PENDING/RUNNING có dependency xong là bước kế |
| D423-4 contiguity sai khi ≥2 run (Cao) | Đã xử lý | V8 `run_seq` do trigger AFTER INSERT gán, unique `(agent_run_id, run_seq)`; `verifyEventContiguity` dùng `run_seq`; test hai run xen kẽ |
| #6 multi-tenant | Đã xử lý | tham số `projectId` tùy chọn |

### 424
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| #2 apply patch do caller truyền (Cao) | Đã xử lý | bảng `staged_patch` (trigger chặn UPDATE), `applyAfterApproval(changeSetId, approvalId, projectId)` đọc patch từ DB, kiểm `diff_hash` |
| #3 approval không gắn change_set | Đã xử lý | `checkApproval`: cùng project, `agent_run_id`, `proposed_changeset_id` → `APPROVAL_MISMATCH` |
| #7 change_set không tồn tại | Đã xử lý | `CHANGE_SET_NOT_FOUND` |
| #6 patch invalid vẫn có approval | Đã xử lý | invalid → change_set `DISCARDED`, `approvalId=null` |
| #8 transaction | Đã xử lý | `withTransaction` cho stage và flip APPLIED; ghi file ngoài transaction |
| #9 lý do từ chối | Đã xử lý | `execution_run.log_ref` |
| test dòng 161 luôn đúng | Đã xử lý | assert `=== 'STALE_BASE'` |
| #10 tên mã lỗi, #1 chữ ký | Chấp nhận, cập nhật TDD/FSD (R-424-a) | |

### 425
| Finding gốc | Trạng thái | Bằng chứng |
|---|---|---|
| #5 SseGapError khi ≥2 run (Cao) | Đã xử lý | cursor = `run_seq`; test xen kẽ |
| #6 cursor đã prune/vượt cuối | Đã xử lý | `assertCursorInRange` ném `SseGapError` reason `CURSOR_PRUNED`/`CURSOR_AHEAD` |
| #3 `append` trả MAX(id) | Đã xử lý | `agent-event-log.ts` tra theo `lastInsertRowid` |
| #7 prune không ai gọi, không transaction | Đã xử lý | `maybePrune` mỗi 1000 publish, `pruneEventLog` trong `withTransaction`, giữ event mới nhất để `run_seq` không quay về 1 |
| SEC-10 tenant, frame injection | Đã xử lý | `assertRunVisible`, regex `SSE_EVENT_TYPE` |
| #1 `AsyncIterable`, #8 route HTTP/heartbeat | Chấp nhận, ghi nợ (R-425-a) | |

## 4. Phân loại các mục dev nêu
| Mục | Phân loại | Lý do |
|---|---|---|
| 420 `read_code_block` đọc working tree, tên `query`, shape `ToolResult` | Ghi nhận nợ + cập nhật TDD | Hành vi an toàn (sandbox realpath). Cần quyết định thiết kế (lấy theo git object), không phải bug |
| 420 embedder đồng bộ chưa nối | Thuộc ticket khác | Không còn nuốt lỗi; lexical-only được log. Cần ticket nối embedder |
| 421 chưa nối vòng lặp agent | Thuộc ticket khác | Repo chưa có agent loop dùng scratchpad. Phải ghi vào STATUS: 421 là "engine only" |
| 422 chỉ đếm thật static context | Chấp nhận | Đã ghi vào code và ACCEPTANCE-MATRIX |
| 424 tên mã lỗi/chữ ký | Chấp nhận | Cập nhật TDD §4.3 và FSD §9.1 bằng bảng ánh xạ |
| 425 `AsyncIterable`, route SSE | Ghi nhận nợ | Cần ticket transport HTTP. Replay đọc cả run vào bộ nhớ nhưng đã bị giới hạn bởi retention (`maxEventsPerRun` 50.000) |
| **Commit 423/424/425 phụ thuộc file chưa commit của 413** (`db/tx.ts`, `migration-v7.ts`, `migration-v7-triggers.ts`, `agent-state-guard.ts`) | **Điều kiện merge, không phải lỗi code của ticket** | `migrations.ts`, `staged-patch.ts`, `sse-stream.ts` import các file này. Lịch sử git hiện tại không build được ở các commit 423-425 (và HEAD) nếu thiếu chúng. Hành động cho SM: commit nhóm 413 trước 423, hoặc gộp thứ tự (413 → 423 → 424 → 425) trước khi push/merge. Cùng điều kiện cho hunk chưa commit ở `tool-schemas.ts`, `sandbox.ts`, `patch-protocol.ts` (đã kiểm: các symbol 420/424 cần như `sanitized`, `resolveWorkspacePath`, `sha256Hex` đã có ở HEAD, nên 420 không bị chặn) |
| `migration-v8.ts` gộp `run_seq` (423/425) và `staged_patch` (424); `agent-fix2.test.ts` chứa test của 425 | Chấp nhận | Một migration đơn nhất là hợp lý; không tách |
| `agent-persistence.ts` (416) không commit | Thuộc ticket 413/416 | 425 không phụ thuộc thay đổi này ở mức biên dịch (đã chạy xanh); cần commit cùng 413 |

## 5. Nợ ghi nhận (không chặn)
| ID | Mức | Nội dung |
|---|---|---|
| R-420-a | TB | `read_code_block` đọc working tree, không phải commit đã pin (schema mô tả "pinned snapshot"). Quyết định thiết kế, sửa mô tả hoặc đọc theo `content_ref` |
| R-420-b | TB | Embedder đồng bộ chưa nối nên hybrid thực tế là lexical; tên `query` vs `q`; `ToolResult` khác TDD §4.1. Cập nhật TDD |
| R-421-a | Thấp | `evidenceIds` của `get_file_skeleton` là symbol id, còn scratchpad tham chiếu `evidence:<chunkId>`; `read_code_block` trả `[]`. Exemption chỉ hiệu lực khi tool trả chunk id. Cần thống nhất khi nối agent loop |
| R-421-b | TB | `assertScratchpadBeforeToolCall` chưa được gọi; cần ticket agent loop |
| R-422-a | Thấp | Tool schema và history chưa qua tokenizer thật; bằng chứng tokenize probe lấy từ instance đang chạy |
| R-423-a | Thấp | Step FAILED không được chọn làm bước kế và `summarizeForResume` không có cờ "có bước FAILED"; run có FAILED kèm không bước nào runnable sẽ báo `nextStepIndex=null` mà không nêu lý do. `JSON.parse(dependency_ids)` không có guard |
| R-424-a | Thấp | Tên mã lỗi (`STALE_BASE`, `PATH_INVALID`) và chữ ký `stage` khác FSD §9.1/TDD §4.3; cần bảng ánh xạ |
| R-424-b | Thấp | Ghi file rồi mới flip `change_set=APPLIED`: nếu flip lỗi, tree đã ghi nhưng change_set còn OPEN (apply lại sẽ ra `STALE_BASE`). Chấp nhận vì không thể gộp ghi file vào transaction DB; nên có recovery hoặc ghi chú vận hành |
| R-425-a | Thấp | Transport chỉ tạo frame: không route HTTP, heartbeat; `replay` trả `string[]`; `SseGapError` với `CURSOR_*` in thông điệp "missing event ids" (cosmetic) |

## 6. Việc cho SM trước merge
1. Commit/sắp thứ tự nhóm 413 (`db/tx.ts`, `migration-v7*.ts`, `agent-state-guard.ts`, `agent-persistence.ts`, hunk `tool-schemas.ts`/`sandbox.ts`/`patch-protocol.ts`) trước các commit 423-425; xác nhận `tsc` + test trên từng commit hoặc ít nhất trên HEAD sạch (không có file untracked).
2. Cập nhật TDD §4.1/4.3/4.4 và FSD §9.1 theo R-420-b, R-424-a, R-425-a (thuộc BA/SA, không phải dev).
3. Ghi vào STATUS 421 và 425 là "engine only", phần nối thuộc ticket sau.
