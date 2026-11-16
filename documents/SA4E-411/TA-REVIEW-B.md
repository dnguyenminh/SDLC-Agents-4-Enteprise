# TA Review — Implementation SA4E-411 / LÔ B (SA4E-420..426 code, SA4E-427..429 test)

> Reviewer: ta-agent · Phạm vi: design conformance so với FSD.md / TDD.md / TDD-01-data-model.md / ADR-001
> Worktree: `C:/Users/ASUS/orca/workspaces/SDLC-Agents-4-Enterprise/SA4E-411` (branch `dnguyenminh/SA4E-411`, HEAD `901be475`)
> Đường dẫn bên dưới tương đối theo worktree. Số dòng lấy từ HEAD. Không sửa code, không commit.
> Phương pháp: đọc source + test + diff từng commit. **Không chạy lại test.** Các lỗi đánh dấu "(suy luận)" được rút ra từ đọc code/schema, chưa tái hiện bằng test chạy.

## 0. Tổng hợp verdict

| Ticket | Commit | Verdict | Lý do chính |
|--------|--------|---------|-------------|
| SA4E-420 | 34b7c8dd | **CHANGES REQUESTED** | `get_file_skeleton` thiếu lọc `snapshot_id` (rò symbol giữa các snapshot cùng commit); `IMPLEMENTATIONS` trả sai node; test không bắt được cả hai |
| SA4E-421 | cd7d6dc4 | **CHANGES REQUESTED** | Evict nhầm message khi trùng `toolCallId`/khác role; exemption evidence không nối được với `toolCallId`; Goal có dấu `.` bị từ chối; chưa nối vào agent loop |
| SA4E-422 | 2bd396fb | **CHANGES REQUESTED** | URL `/v1/tokenize` có khả năng sai với llama.cpp; chỉ static context dùng count thật; lệch interface `RuntimeTokenizer` |
| SA4E-423 | f5a2aa55 | **CHANGES REQUESTED** | `summarizeForResume` lệch TDD §4.7 / FR-AGT-05; chọn plan sai; `verifyEventContiguity` sai khi nhiều run |
| SA4E-424 | 6514c9fc | **CHANGES REQUESTED** | Approval không gắn với patch đã duyệt (caller truyền lại patch lúc apply); patch invalid vẫn tạo approval; ghi DB không transaction |
| SA4E-425 | ae5aa60e | **CHANGES REQUESTED** | Replay luôn ném `SseGapError` khi có ≥2 run xen kẽ; FR-SSE-03 chưa đúng; transport chưa nối vào HTTP |
| SA4E-426 | 17a819f3 | **APPROVED** (kèm 4 ghi chú không chặn) | Enforcement 400 đúng FR-API-01/02, test chạy DB + Hono thật |
| SA4E-427 | 4a74a11f | **CHANGES REQUESTED** (chỉ test) | AC-04/06/09/17 gần như không assert hệ thống thật; AC-16 chỉ 1 run nên che lỗi 425; ACCEPTANCE-MATRIX nói quá |
| SA4E-428 | 7976e7af | **CHANGES REQUESTED** (nhẹ, chỉ test) | Backend test gán tay `toolCallId='abc'` để khớp exemption, che lỗ hổng của 421; phần extension tốt |
| SA4E-429 | 04f1f077 | **APPROVED** (test) + 1 hành động bắt buộc ngoài phạm vi | Test thật, không chỉ mock; commit còn sửa production auth (EntraConfig) cần security review riêng |

Tiêu chí: CHANGES REQUESTED khi có sai lệch với FSD/TDD, lỗi dữ liệu/bảo mật, hoặc test không chứng minh được AC mà ticket tuyên bố. Ticket 421..425 cần dev sửa trước khi epic được đánh dấu done.

---

## 1. Kết luận xuyên ticket

| # | Mức | Nội dung |
|---|-----|----------|
| X1 | Cao | `agent_event.id` là `AUTOINCREMENT` toàn cục (`backend/src/engine/db/migration-v6.ts:358-365`). Mọi logic "id liên tiếp theo từng run" (423, 425) sai ngay khi có ≥2 run ghi xen kẽ. Cả hai bộ test chỉ dùng 1 run. |
| X2 | Cao | Code 420/424 build lỗi tại chính commit của mình: commit 429 phải thêm import `QueryDatabaseAdapter` cho `staged-patch.ts`, sửa kiểu `HybridHit`/`SearchSymbolsArgs`/`SymbolEntry` trong `core-tools.ts`, thêm import `StageHandler` cho `index-pipeline.ts` (xem `git show 04f1f077`). Các STATUS.json 420..426 ghi `tsc` sạch nên không đúng tại thời điểm commit. Cần ghi nhận để ticket không bị coi là độc lập khi cherry-pick/revert. |
| X3 | TB | Tài liệu: TDD §4.x và FSD §5.x mô tả chữ ký khác code ở nhiều chỗ (xem từng bảng). Cần cập nhật TDD/FSD hoặc đổi code. TDD §9 "CoreAgentTools chưa đăng ký MCP" đã lỗi thời (xem §9). |
| X4 | TB | Bộ DSL: `BUDGET_USED` luôn là 0 trong header (`core-tools.ts:82,113,186`) trong khi FSD §5.2 ví dụ `BUDGET_USED: 82 tokens`. Số token thật nằm ở `budgetUsedTokens` và footer MCP. |

---

## 2. SA4E-420 — 4 core agent tools (34b7c8dd)

Files: `backend/src/engine/agent-tools/core-tools.ts`, `tool-context.ts`, `security/tool-schemas.ts`, `__tests__/core-tools.test.ts`.

| # | Design item (TDD/FSD) | Implemented | Conforms? | Note |
|---|----------------------|-------------|-----------|------|
| 1 | 4 tool, session pin bắt buộc (TDD §4.1) | `assertSessionPin` gọi ở cả 4 tool (`core-tools.ts:66,103,137,163`) | Có | Kiểm tra READY + repo + commit. Test `core-tools.test.ts:44-52` kiểm đủ 4 tool. |
| 2 | `search_symbols` input `{q,kind?,path_filter?,limit?}` | Tham số tên `query` (`tool-context.ts:56-62`, `tool-schemas.ts:35`), thêm `offset` ngoài schema | Lệch tên | Sửa doc hoặc code cho khớp. |
| 3 | Output `{resultId,summary,snippets[],evidenceIds[],truncated,cursor?}` | `ToolResult` có `dsl`, `data`, `budgetUsedTokens`, `nextPageCursor`; không có `snippets` (`tool-context.ts:16-25`) | Lệch | `dsl` đóng vai snippets. Cần chốt trong TDD. |
| 4 | Hybrid BM25 + vector, snapshot-pinned (FR-UX-03) | Lexical + vector, fuse RRF (`core-tools.ts:69-77`) | Có, với hai điểm lệch | (a) `'local-minilm','1.0'` cứng ở dòng 73. (b) Catch rỗng dòng 75 nuốt mọi lỗi vector. Ở production `embedFn` là `unavailableQueryEmbedder` (`workspace-source-loader.ts:26-28`, wire tại `CodeIntelModule.ts:126-127`) nên luôn rơi về lexical. "Hybrid" chưa có thật ở runtime. |
| 5 | `get_file_skeleton`: cấu trúc, không body, snapshot-pinned | SQL `core-tools.ts:104-111` | **Không** | Join `snapshot` qua `commit_id`+`repository_id` nhưng **không lọc `s.snapshot_id = snap.id`**. Khi một commit có nhiều snapshot (đúng kịch bản AC-01: S1 và S6 cùng `c1`, cùng `f1`), skeleton trả symbol của cả hai snapshot. Vi phạm FR-RET-01 và AC-07/AC-08. |
| 6 | `read_code_block` tối đa 120 dòng | Kiểm tra dòng 134-136, cursor dòng 150 | Có | Đọc từ working tree qua `createWorkspaceSourceLoader` (`workspace-source-loader.ts:9-18`), không phải nội dung commit đã pin, không kiểm file thuộc snapshot, không so `content_hash`. Mô tả schema nói "from the pinned snapshot" (`tool-schemas.ts:51`). Loader dùng `path.resolve` chứ không `realpath` nên symlink trong workspace vẫn thoát được (đã có `resolveWorkspacePath` ở `security/sandbox.ts:43-51`, nên dùng lại). |
| 7 | `query_call_graph` CALLERS/CALLEES/IMPLEMENTATIONS (FR-RET-03: cycle guard, node cap, stable order) | Một hop SQL (`core-tools.ts:164-185`), không dùng `bfsGraph` | Lệch | Không có node cap, không cycle guard. CALLERS/CALLEES không lọc `kind='CALLS'` nên lẫn IMPORTS/USES/INHERITS. Join `relationship_evidence` có thể nhân dòng khi một relationship có nhiều bằng chứng PROVEN. |
| 8 | IMPLEMENTATIONS = các symbol kế thừa | `joinCol='r.to_symbol_id'` (dòng 164) và `id = to_symbol_id` (dòng 181) | **Không** | Với INHERITS (from=con, to=cha) hàm trả chính symbol được hỏi, lặp theo số lớp con. Phải trả `from_symbol_id`. |
| 9 | Arg validation 417 schemas | `validateToolArgs` mọi tool | Có | `direction` không nằm trong schema (kiểm ở zod phía MCP). Không kiểm `offset`. |

### Deviations

| # | Thiết kế | Code làm | Mức | Biện minh? |
|---|----------|----------|-----|-----------|
| D420-1 | Skeleton thuộc đúng snapshot | Không lọc `snapshot_id` (`core-tools.ts:104-111`) | Cao | Không |
| D420-2 | IMPLEMENTATIONS trả lớp con | Trả node được hỏi (`core-tools.ts:164,181`) | Cao | Không |
| D420-3 | Cursor/truncated chính xác | `all` bị giới hạn `limit+offset` rồi mới lọc `kind`/`path_filter` (dòng 67-80). `truncated` chỉ đúng khi union lexical+vector dài hơn; lọc sau fetch làm trang thiếu kết quả (suy luận) | TB | Không |
| D420-4 | `read_code_block` đọc từ snapshot đã pin | Đọc working tree hiện tại | TB | Không (cần quyết định thiết kế: lấy theo `content_ref`/git object) |
| D420-5 | Catch rỗng ở đường vector | `core-tools.ts:75` | Thấp | Có chú thích "graceful", nhưng vi phạm code-standards (không nuốt lỗi); cần log mức warn |

### Test assessment (`core-tools.test.ts`)

- Dòng 108-110: IMPLEMENTATIONS chỉ assert `FOUND 0` vì fixture không có INHERITS, nên D420-2 lọt.
- Dòng 82-88: skeleton chỉ test một snapshot, D420-1 lọt.
- Dòng 71-79: phân trang bọc trong `if (page1.truncated)`, nhánh `else` chỉ assert cursor undefined; test có thể không bao giờ kiểm cursor.
- Tốt: pin test (dòng 44-52), DSL regex, 120 dòng, scope theo snapshot cho search (dòng 61-65).

**Verdict SA4E-420: CHANGES REQUESTED.**
Cần: (1) thêm `AND s.snapshot_id = snap.id` ở `core-tools.ts:108-110` hoặc lọc trực tiếp `s.snapshot_id = ?`; (2) IMPLEMENTATIONS dùng `from_symbol_id` (`core-tools.ts:164,181`); (3) thêm test: 2 snapshot cùng commit cho skeleton, fixture INHERITS cho IMPLEMENTATIONS, phân trang không điều kiện; (4) quyết định và ghi vào TDD: tên `query`/`q`, shape `ToolResult`, nguồn nội dung của `read_code_block`.

---

## 3. SA4E-421 — Scratchpad + eviction (cd7d6dc4)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | Format XML Goal/DeadEnds/Facts/Plan (FR-EV-01) | `scratchpad.ts:55-71` | Có | Round-trip OK (`scratchpad.test.ts:35-41`). |
| 2 | `S_evict = Age×200 + Tokens − Ref×1000` (FR-EV-02) | `eviction.ts:59-63` | Có | Test kiểm công thức chính xác (`eviction.test.ts:22-32`). |
| 3 | In-use/exempt = −∞, tombstone giữ `tool_call_id` (FR-EV-03) | `eviction.ts:60,81-83` | Có | |
| 4 | Batch ở ~75%, không áp lực thì không evict (FR-EV-04) | `eviction.ts:95-104` | Có | Ngưỡng đích 70% (`eviction.ts:21`) là bổ sung ngoài spec, đã có comment. Ghi vào TDD. |
| 5 | Exempt evidence tham chiếu trong scratchpad | `referencedEvidenceIds` (`scratchpad.ts:114-120`) → `isExempt` so với `msg.toolCallId` (`eviction.ts:65-70`) | **Không nối được** | Scratchpad tham chiếu `evidence:<chunkId>`, còn `HistoryMessage` chỉ có `toolCallId` do model sinh. Không có trường/bản đồ `evidenceIds` trên message. Nhánh `tool_call_id:` ở `eviction.ts:69` không bao giờ khớp vì regex ở `scratchpad.ts:117` chỉ bắt `evidence|chunk`. Kết quả: ở runtime exemption không bao giờ kích hoạt. |
| 6 | Chỉ evict kết quả tool | `batchEvict` xếp hạng mọi message, không lọc `role==='tool'` (`eviction.ts:106-109`) | Lệch | `user`/`assistant` có thể bị tombstone bằng chuỗi "evicted tool_call_id". |
| 7 | Evict đúng message | `findIndex` theo `toolCallId` (`eviction.ts:117`) | **Không an toàn** | Trong định dạng OpenAI, message assistant (tool_call) và message tool (kết quả) dùng chung `tool_call_id`. `findIndex` lấy phần tử đầu tiên chưa evict, có thể tombstone message assistant thay vì kết quả (suy luận). |
| 8 | Goal "1 câu" | Đếm câu bằng tách theo `[.!?]` (`scratchpad.ts:62`) | Lỗi | "Fix bug in foo.ts" hoặc "Upgrade to v1.2" bị tính 2 câu và bị từ chối. Cần tách theo `[.!?]\s` hoặc bỏ kiểm tra. |
| 9 | Bắt buộc scratchpad trước mỗi tool call | `assertScratchpadBeforeToolCall` (`scratchpad.ts:105-111`) | Chưa nối | Không có chỗ gọi trong agent loop (grep ngoài `__tests__` không thấy). FSD §6.3 bước 1 chưa được thực thi. |

### Deviations

| # | Thiết kế | Code làm | Mức | Biện minh? |
|---|----------|----------|-----|-----------|
| D421-1 | Exempt theo tham chiếu scratchpad | Không có ánh xạ evidence→toolCallId (`eviction.ts:69`, `scratchpad.ts:117`) | Cao | Không |
| D421-2 | Evict đúng kết quả tool | `findIndex` theo `toolCallId` + không lọc role (`eviction.ts:106-117`) | Cao | Không |
| D421-3 | Goal một câu | Regex tách câu sai với tên file/số phiên bản (`scratchpad.ts:62`) | TB | Không |
| D421-4 | Enforce scratchpad | Hàm tồn tại, chưa wired (`scratchpad.ts:105`) | TB | Phạm vi "engine only" chưa được ghi trong STATUS |

### Test assessment

- `eviction.test.ts:69-80` "exempts scratchpad-referenced evidence IDs" truyền `toolCallId='ch1'` trực tiếp và `exemptEvidenceIds=Set(['ch1'])`, tức chỉ chứng minh so khớp chuỗi, không chứng minh ánh xạ evidence→toolCallId.
- `eviction.test.ts:89-98` có `if (r.evictedToolCallIds.includes('hot'))` nên có thể không assert gì.
- Không có test trùng `toolCallId`, role khác `tool`, Goal chứa dấu chấm.

**Verdict SA4E-421: CHANGES REQUESTED.**
Cần: (1) thêm `evidenceIds?: string[]` vào `HistoryMessage` (hoặc hàm ánh xạ) và dùng trong `isExempt`; bỏ hoặc sửa nhánh `tool_call_id:`; (2) chỉ xét `role==='tool'` và khóa theo chỉ số message thay vì `toolCallId` (`eviction.ts:106-117`); (3) sửa `scratchpad.ts:62`; (4) nối `assertScratchpadBeforeToolCall` vào vòng lặp agent hoặc ghi rõ ticket khác sở hữu; (5) test cho cả bốn điểm, bỏ `if` trong `eviction.test.ts:95`.

---

## 4. SA4E-422 — Runtime tokenizer (2bd396fb)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | `RuntimeTokenizer.countTokens(text): Promise<number>` (TDD §4.6) | Hàm `tryRuntimeTokenCount` trả `number\|null` (`extension/src/pi-agent/runtime-tokenizer.ts:39-66`) | Lệch | Không có interface/`countTokens`. Cập nhật TDD hoặc thêm adapter. |
| 2 | Endpoint llama.cpp `/tokenize` (FR-TOK-01) | `${baseUrl}/tokenize` (`runtime-tokenizer.ts:45`) với `baseUrl` kiểu `http://host:8080/v1` | **Nghi sai** | Comment dòng 16 nói "/v1 → /tokenize is derived" nhưng code chỉ nối thêm, nên URL là `/v1/tokenize`. llama.cpp serve `/tokenize` ở gốc (không prefix `/v1` theo mặc định). Test khóa URL sai tại `runtime-tokenizer.test.ts:23,35`. Nếu đúng, mọi request 404, hàm fail-open về estimate và AC-17 không bao giờ chạy thật. Cần xác nhận với llama-server thật (chưa có bằng chứng trong `documents/SA4E-411/evidence/`). |
| 3 | Count thật thay estimate (FR-TOK-01/02) | Chỉ "context files + workspace prompt" được đếm thật (`budget-gate.ts` diff, `create-host.ts` diff). System prompt, tool schema, history, user msg vẫn estimate | Một phần | AC-17 ghi "prompt/tool counting". Tool schema (`loadout.schemaTokens`) không qua tokenizer. |
| 4 | Fail-open | Mọi lỗi trả `null`, log mức `debug` (`runtime-tokenizer.ts:56,61`) | Có | Nên log `warn` một lần mỗi session để vận hành biết đang chạy bằng estimate. |
| 5 | Escalation giữ thứ tự (FR-TOK-04) | Biến thể compress/drop dùng estimate, baseline dùng số thật (`session-budget-gate.ts` diff) | Có, rủi ro nhỏ | Trộn số thật với estimate (có margin 8%) có thể làm biến thể "nhỏ hơn" đo lớn hơn baseline thật (suy luận). |
| 6 | tiktoken cho provider khác | Chưa làm | Chấp nhận | Known gap đã ghi TDD §9. Fallback estimate+8% vẫn bảo thủ. |

### Test assessment

- `runtime-tokenizer.test.ts` mock `fetch` hoàn toàn, assert đúng payload/URL/fail-open. Phù hợp unit nhưng khóa URL nghi sai.
- Không có test chống lại endpoint thật hoặc fixture ghi lại từ llama-server.

**Verdict SA4E-422: CHANGES REQUESTED.**
Cần: (1) xác nhận đường dẫn `/tokenize` với llama-server thật, bỏ hậu tố `/v1` khỏi `baseUrl` trước khi nối (`runtime-tokenizer.ts:45`) và sửa test dòng 23,35; (2) đếm thật cho tool schema nếu AC-17 giữ nguyên câu chữ, hoặc sửa AC-17/FSD §3.8 thành "static context"; (3) khai báo `RuntimeTokenizer` đúng TDD hoặc cập nhật TDD; (4) nâng log fail-open lên warn một lần.

---

## 5. SA4E-423 — Agent state recovery (f5a2aa55)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | `summarizeForResume(agentRunId): Promise<ResumeSummary>` với `{objective, approvedPlan, nextStepIndex, pendingApproval}` (TDD §4.7, FR-AGT-05) | `summarizeForResume(state: RunStateSnapshot)` đồng bộ, trả `{runStatus, planStatus, objective, nextStepIndex, pendingApprovalIds[], ...}` (`agent-state-recovery.ts:100-134`) | Lệch | Không có `approvedPlan` (đối tượng) và `pendingApproval` (đối tượng). Caller phải tự gọi `loadRunState`. ACCEPTANCE-MATRIX dòng AC-12 mô tả "returns APPROVED plan" nhưng code không trả plan. |
| 2 | Lấy plan APPROVED | Lấy plan **cuối cùng** theo version (`agent-state-recovery.ts:117`) | Sai | Nếu plan v2 đang DRAFT/REJECTED, `objective` và `planStatus` lấy từ v2. Cần lọc `status==='APPROVED'` (hoặc `EXECUTING`). |
| 3 | Bước kế tiếp | `steps.find(s => s.status !== 'DONE')` (dòng 116) | Sai | `SKIPPED` bị coi là chưa làm; `FAILED` được chọn làm bước kế mà không có chính sách retry; bỏ qua `dependency_ids`; trộn bước của mọi `plan_id` (dòng 39-40 không lọc theo plan). |
| 4 | Khôi phục đầy đủ từ DB (AC-12) | `loadRunState` (dòng 32-54) | Có | Test dùng service mới trên cùng DB (`agent-state-recovery.test.ts:61-91`), assert trạng thái thật. Cùng process nên chưa chứng minh restart tiến trình, chấp nhận được. |
| 5 | Replay không trùng/không thiếu (AC-16) | `verifyEventContiguity` quét `agent_event WHERE agent_run_id=?` rồi kiểm id liên tiếp (dòng 74-97) | **Sai khi nhiều run** | `agent_event.id` toàn cục (xem X1). Run A chèn xen run B sẽ có "gaps" thật là id của run B, nên kết quả `contiguous=false` ngay cả khi không mất sự kiện. `duplicates` không bao giờ xảy ra (PK). |
| 6 | Multi-tenant | Mọi truy vấn lọc theo `agent_run_id`, không lọc `project_id` | Thấp | `run_id` là UUID nên rủi ro thấp; nên truyền `projectId` để khớp invariant ở TDD-01 §5. |

### Deviations

| # | Mức | Ghi chú |
|---|-----|---------|
| D423-1 | TB | Chữ ký/kiểu trả về khác TDD §4.7 và FR-AGT-05 |
| D423-2 | Cao | Plan không APPROVED vẫn được báo là kế hoạch hiện hành (`agent-state-recovery.ts:117`) |
| D423-3 | TB | SKIPPED/FAILED/dependency/plan_id không được xử lý (`:116`) |
| D423-4 | Cao | Tính liên tiếp theo từng run dựa trên id toàn cục (`:74-97`) |

### Test assessment

`agent-state-recovery.test.ts`: assert thật trên DB V6. Thiếu: nhiều plan version, step SKIPPED/FAILED, hai run ghi xen kẽ (đây là test đỏ cần có cho D423-4), nhiều pending approval.

**Verdict SA4E-423: CHANGES REQUESTED.**
Cần: (1) chọn plan theo trạng thái APPROVED/EXECUTING và theo `plan_id` cho step; (2) bỏ qua SKIPPED, xử lý FAILED và `dependency_ids`; (3) thay kiểm tra liên tiếp bằng cơ chế khác: sequence theo run (cột `seq` hoặc `run_event_no`) hoặc xác minh theo cursor + `COUNT`; (4) đồng bộ chữ ký với TDD §4.7 hoặc cập nhật TDD/matrix; (5) thêm test hai run xen kẽ.

---

## 6. SA4E-424 — Staged patch workflow (6514c9fc)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | `stage(patch) → {changeSetId, approvalId}` (TDD §4.3) | `stage(runId, projectId, baseCommitId, patch)` trả `StagedPatchRecord` (`staged-patch.ts:64-93`) | Lệch hợp lý | Thêm `runId/projectId/baseCommitId` cần cho DB; ghi vào TDD. |
| 2 | `applyAfterApproval(changeSetId, approvalId): ExecutionRun` | `applyAfterApproval(runId, projectId, record, patch)` trả `ApplyOutcome` (`:100-129`) | **Không an toàn** | Patch được **caller truyền lại** lúc apply. Không lưu diff/hash trong `change_set`, không so sánh patch lúc apply với patch đã stage. Người dùng duyệt patch A, caller có thể apply patch B (file khác, diff khác) miễn approval là APPROVED. Đây là hở bypass approval. |
| 3 | Gắn approval với change_set | Chỉ đọc `approval_request.decision` theo `record.approvalId` (`:106-110`) | Thiếu | Không kiểm `approval.proposed_changeset_id == record.changeSetId`, không kiểm `agent_run_id`. `record` do caller dựng nên có thể ghép approval APPROVED của changeset khác. |
| 4 | Pre-approval integrity (AC-14) | `stage` dùng `validateOnly` với `writeContent` no-op (`:152-159`) | Có | Test dùng fingerprint (`acceptance-ac13-16.test.ts:57-83`). |
| 5 | Stale-base kiểm lại lúc apply (FR-PAT-02) | `patchProtocol.validateAndApply` (`:119`) | Có | Từ chối thì change_set vẫn OPEN, đúng FSD §6.4. |
| 6 | FAIL ở stage: "Return validation errors" (FSD §6.4) | Vẫn INSERT change_set + approval PENDING + execution_run khi patch invalid (`:74-90`) | Lệch | Tạo yêu cầu duyệt cho patch đã biết là invalid; người duyệt có thể bấm APPROVED rồi apply bị từ chối (test chấp nhận hành vi này ở `staged-patch.test.ts:131-141`). Nên chỉ ghi `change_set` ở trạng thái DISCARDED/REJECTED hoặc không tạo approval. |
| 7 | change_set không tồn tại | `changeSet?.status` undefined → vẫn đi tiếp apply (`:111-119`) | Thiếu | Cần từ chối khi không có hàng change_set. |
| 8 | Atomic / nhất quán DB | Ba INSERT liên tiếp không transaction (`:76-90`); ghi file rồi `UPDATE change_set` (`:119-126`) | Thiếu | Lỗi giữa chừng để lại orphan; check-then-act chạy đồng thời (hai apply cùng lúc) chỉ được chặn nhờ STALE_BASE ở file. Dùng `transactionAsync` cho phần DB và giữ ghi file ngoài transaction theo code-standards. |
| 9 | Lưu lý do từ chối | Chỉ `logger.warn`; `execution_run` chỉ có `exit_code` (`:122,140-146`) | Thiếu | Audit không thể truy lý do. Dùng `log_ref` hoặc cột chi tiết. |
| 10 | Mã lỗi FSD §9.1 | `STALE_BASE`, `PATH_INVALID` (kế thừa 417) so với `STALE_BASE_HASH`, `PATH_TRAVERSAL` | Lệch tên | Cần bảng ánh xạ khi lộ ra API. |

### Test assessment

- Thật: `staged-patch.test.ts` dùng SQLite V6 + file hệ thống tạm, assert cây file và trạng thái DB.
- `staged-patch.test.ts:161`: `pass: r1.rejection === 'STALE_BASE' || r1.valid` luôn đúng nếu patch hợp lệ, nên không bắt buộc STALE_BASE.
- Thiếu test: apply patch khác với patch đã stage; approval của changeset khác; change_set bị xóa.

**Verdict SA4E-424: CHANGES REQUESTED.**
Cần: (1) lưu `patch` (hoặc `diff_hash` + `file_path` + `expected_new_hash`) khi stage và làm `applyAfterApproval(changeSetId, approvalId)` đọc lại từ DB, hoặc tối thiểu so sánh hash của patch truyền vào với bản đã stage (`staged-patch.ts:100-119`); (2) kiểm `approval.proposed_changeset_id`/`agent_run_id`; (3) không tạo approval cho patch invalid, hoặc đánh dấu rõ; (4) transaction cho phần DB; (5) test cho (1)-(3), sửa `staged-patch.test.ts:161`.

---

## 7. SA4E-425 — SSE over durable event log (ae5aa60e)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | `SSEStream.append(event): Promise<number>`; `replay(lastEventId): AsyncIterable<AgentEvent>` (TDD §4.4) | `SseEventTransport.publish(runId, projectId, type, payload): Promise<string>`; `replay(runId, lastEventId): Promise<string[]>` (`sse-stream.ts:46-79`) | Lệch | Trả frame text và mảng đầy đủ trong bộ nhớ, không phải `AsyncIterable`; mỗi lần replay quét liên tiếp toàn run. |
| 2 | Append trước publish (FR-SSE-01) | `publish` append rồi đọc lại (`:57-64`) | Có | Test `sse-stream.test.ts:64-75` chứng minh payload quá lớn không tạo hàng. |
| 3 | `append` trả đúng `event_id` | `INSERT` rồi `SELECT MAX(id) WHERE agent_run_id=?` (`agent-event-log.ts:46-54`, thuộc 416) | Rủi ro | Hai append đồng thời cùng run đều trả id lớn nhất. Dùng `RETURNING id` hoặc `last_insert_rowid()`. |
| 4 | Replay 0 trùng 0 thiếu (FR-SSE-02) | Cursor + `id > cursor ORDER BY id` | Có, một run | Hợp lệ khi chỉ có một run (xem 5). |
| 5 | Phát hiện gap | `verifyEventContiguity` trước mỗi replay (`:67-69`) | **Sai khi ≥2 run** | Xem X1. Với ≥2 run xen kẽ, **mọi replay ném `SseGapError`** (suy luận từ `migration-v6.ts:358-365` và `agent-state-recovery.ts:93-95`). Test chỉ dùng một run (`sse-stream.test.ts:55-58`, `acceptance-ac13-16.test.ts:100-116` khẳng định id cố định `[1..7]`). |
| 6 | `SseGapError` khi client xin id không tồn tại (FR-SSE-03) | Chỉ phát hiện lỗ hổng **bên trong** log | Chưa đúng | `replay(runId, k)` với `k` đã bị prune (`k < firstId-1`) hoặc `k > lastId` không ném gì: client lặng lẽ mất sự kiện. Test retention chỉ replay từ 0 (`sse-stream.test.ts:134-145`). |
| 7 | Retention cấu hình được (FR-SSE-04) | `resolveRetentionPolicy` env + `pruneEventLog` (`:96-137`) | Có | `pruneEventLog` chưa được ai gọi (grep ngoài test chỉ thấy định nghĩa), nên retention không chạy. Prune không có transaction. |
| 8 | Transport HTTP | Không có route/handler SSE, không heartbeat | Chưa | Chỉ có hàm format frame. FSD §3.9 nói "SSE transport"; cần ghi rõ phần còn lại thuộc ticket nào. |

### Test assessment

Test thật trên SQLite V6 nhưng một run duy nhất. Thiếu: hai run xen kẽ, `Last-Event-ID` nằm trong vùng đã prune, `Last-Event-ID > lastId`, append đồng thời.

**Verdict SA4E-425: CHANGES REQUESTED.**
Cần: (1) thay cơ chế liên tiếp bằng số thứ tự theo run (`run_seq`) hoặc bỏ yêu cầu liên tiếp và phát hiện gap theo cursor so với `firstId/lastId` của run; (2) ném `SseGapError` khi `lastEventId < firstId-1` (đã prune) hoặc `> lastId` (FR-SSE-03); (3) lấy id bằng `RETURNING`/`last_insert_rowid()` ở `agent-event-log.ts:46-54`; (4) gọi `pruneEventLog` theo lịch hoặc ghi rõ ticket kế; (5) test hai run + cursor ngoài vùng.

---

## 8. SA4E-426 — API pinned `index_snapshot_id` (17a819f3)

| # | Design item | Implemented | Conforms? | Note |
|---|-------------|-------------|-----------|------|
| 1 | Cả `session_id` và `index_snapshot_id` bắt buộc (FR-API-01) | `pinned-snapshot-guard.ts:100-101`, 400 qua middleware dòng 139-153 | Có | |
| 2 | 400 khi thiếu / lệch pin / không READY (FR-API-02) | Dòng 108-127; `pinOrThrow` cho READY + repo | Có | Branch chỉ echo, không dùng để resolve (dòng 133). |
| 3 | `resolvePinnedContext(sessionId, indexSnapshotId): {snapshot, repositoryId}` (TDD §4.5) | `resolvePinnedContext(db, retrieval, input): PinnedContext` | Lệch | Đủ thông tin hơn, cập nhật TDD §4.5/FSD §5.6. |
| 4 | Mã lỗi FSD §9.1: `SNAPSHOT_NOT_FOUND` 404 | Trả 400 cho mọi lỗi (`:32-41`, `:149`) | Lệch | FR-API-02 chỉ nói 400 cho "missing/mismatch/not READY"; chưa có yêu cầu cho not-found. Thống nhất bảng §9.1. |
| 5 | Phân biệt lỗi hệ thống | `mapPinError` ép mọi lỗi lạ thành `SNAPSHOT_NOT_FOUND` (`:81`) | Thấp | Lỗi DB bị che thành lỗi client 400. Nên rethrow lỗi không phải mã `SNAPSHOT_*`. |
| 6 | Cô lập tenant | `chat_session WHERE id = ?` không lọc `project_id` (`:103-107`); thông báo `SNAPSHOT_MISMATCH` lộ id snapshot đã pin (`:109-113`) | Thấp-TB | Biết `session_id` là đọc được pin của session khác. Thêm kiểm project/chủ phiên khi có auth context. |
| 7 | Phạm vi áp dụng "mọi endpoint chat/search" | Guard dùng trong `engine/agent-tools/mcp-tool-handlers.ts:67` (HEAD); middleware Hono `pinnedSnapshotGuard` chưa gắn route nào | Chấp nhận có điều kiện | Repo hiện chưa có route `/agent/chat` hay `/agent/search`. Khi thêm route phải gắn guard. |

### Test assessment

`pinned-snapshot-guard.test.ts`: Hono thật + DB thật, assert 400/200 và envelope. Test AC-3 (`:104-137`) chứng minh pin không đổi khi branch head đổi. Thiếu: `SNAPSHOT_COMMIT_MISMATCH`, `SNAPSHOT_REPOSITORY_MISMATCH`, `SNAPSHOT_NOT_FOUND`, body không phải JSON object ở mức HTTP đã có (`:141-143` trong source nhưng chưa test).

**Verdict SA4E-426: APPROVED.**
Ghi chú theo dõi (không chặn): (a) đồng bộ chữ ký/mã lỗi với TDD §4.5 và FSD §9.1; (b) không ép lỗi lạ thành `SNAPSHOT_NOT_FOUND` (`pinned-snapshot-guard.ts:81`); (c) thêm kiểm tenant/project cho session; (d) gắn guard vào mọi route chat/search khi tạo.

---

## 9. Known gaps (theo yêu cầu)

| Gap | Trạng thái đã kiểm | Đánh giá |
|-----|-------------------|----------|
| CoreAgentTools chưa đăng ký MCP `tools/list` | **Đã đóng ở HEAD** bởi commit `901be475` (ngoài 10 commit đang review): `engine/agent-tools/mcp-tool-definitions.ts`, `mcp-tool-handlers.ts`, `CodeIntelModule.ts:123-139`. TDD §9 và STATUS 420 vẫn ghi "deferred" | Cập nhật TDD §9. Hệ quả khi đã đăng ký: lỗi D420-1/D420-2 giờ đi thẳng ra model; `embedFn` là `unavailableQueryEmbedder` nên hybrid thành lexical-only; `read_code_block` đọc working tree. Cần xử lý trước khi coi tính năng sẵn sàng. |
| tiktoken | Chưa làm, fallback estimate + margin 8% | Chấp nhận trì hoãn. Phải sửa mục 422 trước, vì ngay cả llama.cpp cũng có khả năng không chạy thật. |
| AC-09 exact scan | Theo ADR-001, `vectorSearch` quét cosine toàn bộ (`snapshot-retrieval.ts:107-130`) | Chấp nhận cho MVP. Test AC-09 không đo recall thật (xem 427). Quét toàn bộ embedding set mỗi truy vấn có chi phí tuyến tính theo số chunk; cần giới hạn kích thước hoặc benchmark ở PERF-BASELINES. |

---

## 10. SA4E-427 — AC acceptance suite (4a74a11f) — chỉ test

Phạm vi: `backend/src/engine/acceptance/__tests__/*`, `extension/src/pi-agent/__tests__/acceptance-ac17.test.ts`, `documents/SA4E-427/ACCEPTANCE-MATRIX.md`, `PERF-BASELINES.md`.

| AC | Khớp FSD §10.2? | Assert hệ thống thật? | Ghi chú (file:dòng) |
|----|-----------------|----------------------|---------------------|
| 01 | Có | Một phần | Handler pipeline là stub tự chèn dòng (`acceptance-ac01-08.test.ts:35-46`). Chứng minh pipeline publish snapshot mới và không đụng S1, không chứng minh adapter mới. Không gọi tool nào trên S1/S6 nên lỗi D420-1 lọt. |
| 02 | Có | Có | `vectorSearch` thật (`:56-61`). |
| 03 | Có | Có | `resolvePinnedContext` + `symbolByName` thật (`:63-71`). |
| 04 | Có | **Không** | Chỉ SQL đọc lại fixture (`:73-80`). Không có rename detection (FR-SNAP-06 giao cho indexer). |
| 05 | Có | Một phần | Assert trên fixture + `symbolByName` scoped theo snapshot (`:82-90`). Không chạy indexer với commit xóa file. |
| 06 | Có | **Không** | Đọc lại `git_commit_parent` và status do fixture chèn (`:92-100`). Không index merge commit. |
| 07 | Có | Có | Hai trigger thật ném lỗi (`:109-112`). |
| 08 | Có | Có | Vector + lexical thật, 2 repo/snapshot (`:115-124`). |
| 09 | Có | Một phần | "Ground truth" lấy từ chính `vectorSearch` (`acceptance-ac09-12.test.ts:30`), recall@2 luôn 1 (`:33-34`). Chỉ phần đếm kết quả theo snapshot (`:38-41`) có giá trị. Fixture chỉ 1-2 chunk mỗi snapshot nên không thể đo ANN. Ghi chú ADR-001 hợp lý, nhưng tên "recall" gây hiểu nhầm. |
| 10 | Có | Một phần | Handler E/F là stub ghi `calls` (`:44-62`), không đổi dependency/classpath. Chứng minh pipeline chạy lại E→F trên snapshot mới. |
| 11 | Có | Một phần | Stub ném lỗi cho java; assert `coverage` và F không chạy (`:64-87`). Hợp lệ cho logic điều phối, không cho hành vi toolchain. |
| 12 | Có | Có | DB thật, service mới (`:89-106`). |
| 13 | Có | Có | `PatchProtocol` thật + file tạm (`acceptance-ac13-16.test.ts:43-55`). |
| 14 | Có | Có | Fingerprint file thật (`:57-83`). |
| 15 | Có | Có (policy) | Hàm sandbox thật (`:85-98`). Chỉ lớp policy, không có container/network thật (đã ghi trong matrix). |
| 16 | Có | Có, nhưng 1 run | `:100-116` cứng `[1..7]`, che X1/D425. |
| 17 | Có | **Mock** | `fetch` giả trả mảng 4200 phần tử (`acceptance-ac17.test.ts:24-30`); `toolSchemaTokens=300` là hằng số (`:32`). Chỉ chứng minh cộng số học trong gate. "Tool counting" không có. Gọi là "real tokenizer" là quá. |

Vấn đề tài liệu: `ACCEPTANCE-MATRIX.md` §1 viết "no mocks of the system under test" nhưng AC-01/10/11 stub handler pipeline và AC-17 mock tokenizer. Dòng AC-12 trong bảng ghi `summarizeForResume` trả "APPROVED plan, pending approval", không đúng với code (xem 423). Cột "Evidence" AC-17 viết "llama.cpp `/tokenize` count (4200)" gợi ý đã gọi server thật.

Số lượng: 16 backend + 1 extension, khớp FR-AC-02. Fixture 2 repo/5 commit/8 snapshot (6 READY, 2 PENDING) khớp FR-AC-03.

**Verdict SA4E-427: CHANGES REQUESTED (chỉ test + tài liệu).**
Cần: (1) AC-04/06: chạy indexer thật hoặc đổi tên thành "fixture sanity" và không tính là AC pass; (2) AC-09: đo recall trước một oracle độc lập (brute-force trong test) hoặc bỏ chữ "recall"; (3) AC-16: thêm ca hai run xen kẽ và cursor đã prune (sẽ đỏ cho tới khi 423/425 sửa); (4) AC-17: dùng fixture ghi từ llama-server hoặc đếm schema tool qua cùng đường tokenizer; (5) sửa câu chữ trong ACCEPTANCE-MATRIX §1, AC-12, AC-17; (6) AC-01: sau khi tạo S6 gọi `getFileSkeleton` trên S1 và assert không có symbol của S6.

---

## 11. SA4E-428 — Token/eviction integration (7976e7af) — chỉ test

| FR | Khớp? | Assert thật? | Ghi chú |
|----|-------|-------------|---------|
| FR-INT-01 backend | Một phần | Có, nhưng gán tay | `token-eviction.integration.test.ts:62` đặt `messages[1].toolCallId = 'abc'` để khớp `evidence:abc`. Trong luồng thật không có bước này (xem 421 #5), nên test che lỗ hổng. Các assert còn lại (score, tombstone, đích 70%, không overflow) thật (`:66-81`). |
| FR-INT-02 extension | Có | Có | Dùng module thật; chỉ mock logger và `fetch` tokenizer (`extension/.../token-eviction.integration.test.ts:11-31`). |
| FR-INT-03 tiers | Có | Có | 8192/32768/128000 với `resolveSessionTier`, `staticTokens=700+base+200`, usage <100% (`:42-69`). Count 700 là mock. |
| Escalation | Có | Có | Thứ tự chính xác `['compress','drop-steering','min-loadout']` (`:80`). `:85` dùng `['ALLOW','WARN']` hơi lỏng. |
| Actionable error | Có | Có | `PiContextBudgetExceededError` + message (`:98-100`). |
| Role scope 5→1 | Có | Có | `:116-121`. |
| Tool cap 1000 | Có | Có | `:151-161`. |
| FR-INT-04 gate `test:token` | Có | n/a | Script có trong 3 package.json. |

Không có ca kiểm duplicate `toolCallId`, role khác `tool`, hay Goal chứa dấu chấm. Hạn chế ở 421, không phải riêng 428, nhưng harness này đáng lẽ là nơi bắt chúng.

**Verdict SA4E-428: CHANGES REQUESTED (nhẹ).**
Cần: sau khi 421 sửa ánh xạ evidence→toolCallId, bỏ dòng gán tay `:62` và dựng message qua đường ánh xạ thật; thêm ca trùng `toolCallId` và message không phải `tool`. Phần extension giữ nguyên, có thể siết `:85` thành đúng `'ALLOW'` hoặc `'WARN'` theo kịch bản.

---

## 12. SA4E-429 — SA4E regression (04f1f077) — chỉ test

| FR | Khớp? | Assert thật? | Ghi chú |
|----|-------|-------------|---------|
| FR-REG-01 backend | Có | Có | `sa4e-regression.test.ts` (backend): migration V6 cộng thêm (bảng cũ, FTS5, `relationships`, pragma FK, export file khi disconnect `:93-127`); `AIContextService` trên DB V6 (`:131-147`); cô lập legacy vs snapshot (`:149-165`). DB thật, không mock. Dữ liệu legacy được seed bằng SQL, không qua indexer F2 thật. Phần "F2 indexer không bị ảnh hưởng" dựa vào bằng chứng bổ sung: các suite indexer trong gate. |
| FR-REG-02 extension | Có | Có (kiểm tài liệu + router) | `VALID_PHASES` + `PhaseRouter` thật (`:80-105`); role matrix đọc từ `.opencode/rules/sdlc/role-boundaries.md` (`:108-165`) và `.opencode/agents/*.md` đã tracked trong git. Đây là kiểm tra nhất quán tài liệu, không phải kiểm tra runtime chặn vai trò. |
| FR-REG-03 gate | Có | n/a | Tất cả đường dẫn trong `test:regression` đều tồn tại (đã kiểm `Test-Path`). |
| FR-REG-04 build/test xanh | Theo STATUS | Không chạy lại | Con số 500/3825/19 và 443/3469/6 lấy từ STATUS, chưa tái hiện. |

Ghi chú không chặn:
- Backend `:95` `expect(version?.v).toBe(6)` sẽ vỡ ở migration V7; dùng `>= 6`.
- `parseRoleMatrix()` chạy trong `describe` (extension `:109`), lỗi đọc file làm hỏng thu thập test thay vì một test đỏ.
- Role "không vừa tạo vừa cấm" dùng regex từ khóa nên có thể đúng tình cờ; chấp nhận cho regression nhẹ.

**Verdict SA4E-429: APPROVED (phần test).**

**Hành động bắt buộc ngoài phạm vi test:** commit này sửa code production cấu hình xác thực: `backend/src/config/EntraConfig/env-parse.ts` (blank → `undefined`, dòng 27-30,36-38) và `schema.ts` (`authority/issuer/jwksUri` chuyển từ `z.string().url().default('')` sang `httpsUrl.optional()`, dòng 44-48). Hệ quả: các URL `http://` (ví dụ môi trường dev/stack nội bộ) trước đây được chấp nhận nay bị từ chối. Thay đổi này không thuộc 16K epic và chưa có ticket/ADR. Đề nghị: tách sang ticket riêng, security-agent review, và ghi nhận trong RLN. Các chỉnh sửa import kiểu ở `core-tools.ts`, `index-pipeline.ts`, `staged-patch.ts` chỉ là sửa build (xem X2).

---

## 13. Việc cần làm theo thứ tự ưu tiên

1. **420**: lọc `snapshot_id` ở skeleton; sửa IMPLEMENTATIONS; thêm test hai snapshot cùng commit và INHERITS.
2. **424**: gắn approval với patch đã stage (lưu diff/hash, bỏ patch truyền lại); kiểm `proposed_changeset_id`; transaction DB.
3. **425 + 423**: bỏ phụ thuộc id toàn cục (thêm `run_seq`), phát hiện cursor ngoài vùng, `RETURNING id` ở `append`, test hai run.
4. **421**: ánh xạ evidence→toolCallId, evict theo chỉ số message và `role==='tool'`, sửa regex Goal, nối `assertScratchpadBeforeToolCall`; cập nhật test 428.
5. **422**: xác minh `/tokenize` với llama-server thật; làm rõ phạm vi "real count".
6. **427/428**: sửa test theo mục 10-11 và hiệu chỉnh ACCEPTANCE-MATRIX.
7. **429**: tách thay đổi EntraConfig sang ticket có security review.
8. Cập nhật TDD §4.x/§9 và FSD §5.x/§9.1 theo bảng deviation (X3).

Sau mỗi vòng sửa, TA review lại theo giới hạn tối đa 2 lần theo phase-5 Step 5c; nếu 420-425 còn CHANGES REQUESTED sau vòng 2, báo user.
