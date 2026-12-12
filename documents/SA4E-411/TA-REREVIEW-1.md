# TA Re-review 1 — SA4E-411 (413, 414, 415, 416)

- Reviewer: ta-agent | Worktree: MAIN (`c:\projects\kiro\SDLC-Agents-4-Enterprise`, branch `main`)
- Baseline: `TA-REVIEW-A.md` (blocker B của 4 ticket) + `DEV-FIX-1.md`
- Fix commits (đã `git show`): 413=83fc5ce3, 414=664d47b2, 415=9b805549, 416=8b6b2c83
- Đối chiếu: FSD, TDD, TDD-01-data-model, ADR-001. Không sửa code, không commit.
- Kiểm chứng: `npx vitest run src/engine` (backend) → **146 file PASS, 1176 test PASS, 4 skipped, 0 fail** (bao gồm `migration-v7`, `index-pipeline.publish`, `retrieval-fix`, `agent-persistence.fix`, `agent-session-pin` và các test cũ cùng thư mục).
- Lưu ý: số dòng là ở HEAD của main (main đã có V8 `run_seq` cho `agent_event`, nằm ngoài phạm vi review này).

## Tổng hợp

| Ticket | Verdict | Blocker cũ | Resolved | Open | Regression mới (blocker) |
|---|---|---|---|---|---|
| SA4E-413 | **APPROVED** | 3 | 3 (B3 xử lý ở service, xem ghi chú) | 0 | Không |
| SA4E-414 | **APPROVED** | 2 | 2 | 0 | Không |
| SA4E-415 | **APPROVED** | 2 | 2 | 0 | Không |
| SA4E-416 | **APPROVED** | 4 | 4 | 0 | Không |

---

## SA4E-413 — Data model V6 + V7

| Blocker cũ | Trạng thái | Bằng chứng |
|---|---|---|
| B1. Thiếu trigger same-snapshot (9 cạnh) | **Resolved** | `db/migration-v7-triggers.ts:27-83` (`OWNERSHIP_RULES`): `code_embedding.chunk_id`↔`embedding_set` (`:29-34`), `occurrence_resolution.occurrence_id` / `resolved_symbol_id` (`:35-46`), `sfr_id` của `code_symbol` / `symbol_occurrence` / `code_chunk` (`:47-62`, so repository+commit của snapshot), `dependency_resolution_snapshot.module_id` (`:63-67`), `repository_ref_index_state` (`:68-73`), `git_ref.target_commit_id` (`:74-79`). Sinh cả BEFORE INSERT và BEFORE UPDATE OF (`:82-90`), NULL-guard đúng cho cột nullable. Gọi từ `migration-v7.ts` (`applyMigrationV7`, `buildV7TriggerSql()`), runner gọi khi `current < 7` (`migrations.ts:104-105`). |
| B2. Thiếu test vi phạm cho các cạnh trên | **Resolved** | `db/__tests__/migration-v7.test.ts` (197 dòng): mỗi cạnh có ca "V6 một mình chấp nhận dòng sai, V7 từ chối"; test nâng cấp DB v6 cũ; nhóm SEC-09. Đã chạy PASS. |
| B3. `chat_pin` cho phép pin snapshot không READY | **Resolved (ở tầng service)** | `agent-persistence.ts:37-43`: `createSession` dùng `INSERT ... SELECT ... WHERE s.status='READY' AND s.project_id=?`, `changes=0` → `SNAPSHOT_NOT_READY`; test `agent-session-pin.test.ts`. Baseline cho phép chọn "ghi rõ quy ước chặn ở service". Trigger DB chưa chặn (xem N-413-1). |

Kiểm tra phụ (đối chiếu 413-B3 trong baseline "agent_event/sfr_id sửa V6 tại chỗ" của 416/419): `migration-v7.ts` thêm `agent_event` IF NOT EXISTS và rebuild `code_chunk` khi phát hiện `sfr_id NOT NULL` (`:20-79`), chạy `foreign_keys=OFF` + `withTransaction`, copy dữ liệu, tạo lại index và trigger `chunk_symbol`. V6 không bị sửa thêm. Conform TDD-01 §5.1 và ADR-001 (additive, SQLite, không động bảng legacy).

Regression kiểm tra:
- Trigger đóng băng (SEC-09, `migration-v7-triggers.ts:92-118`): chỉ áp 7 bảng đồ thị; `code_chunk`, `embedding_set`, `code_embedding` vẫn ghi được trên READY (đúng TDD §10.4: đổi model không reparse). Không thấy luồng 414/415/419 bị chặn (test PASS).
- Trigger `approval_final` (`:121-123`) nhất quán với guard ở 416.

Non-blocking còn lại / mới:
- N-413-1. Trigger `trg_16k_chat_pin_*` vẫn không kiểm `status='READY'`; SQL trực tiếp vẫn pin được snapshot không READY. Ghi tech debt hoặc thêm điều kiện trong V8+.
- N-413-2 (mới). `withTransaction` (`db/tx.ts:21-36`) dùng bộ đếm độ sâu theo adapter. Hai lời gọi đồng thời trên cùng adapter (không `await` tuần tự) sẽ lồng vào cùng một transaction và dùng chung tên `sp_tx_1`, nên rollback của lời gọi này có thể huỷ/giải phóng savepoint của lời gọi kia. Chấp nhận được khi caller tuần tự (hiện tại đúng); cần ghi chú hoặc mutex theo adapter trước khi đưa vào SSE/đa-request.
- N-413-3. Các N cũ chưa đổi: UNIQUE `code_chunk(snapshot_id, sfr_id, chunk_index)` không chống trùng khi `sfr_id` NULL (kéo theo từ V7 `CODE_CHUNK_V7_DDL`), FTS không có trigger xoá, TDD-01 §6 cần cập nhật số bảng (29) và mô tả FTS tự chứa.
- N-413-4. `applyMigrationV7` ghi version ngoài transaction với DDL (idempotent nên chấp nhận).

**Verdict SA4E-413: APPROVED**

---

## SA4E-414 — SnapshotIndexPipeline

| Blocker cũ | Trạng thái | Bằng chứng |
|---|---|---|
| B1. J tuỳ chỉnh FAILED vẫn để READY/BUILDING | **Resolved** | `pipeline/index-pipeline.ts:175-190` (`publish`): J tuỳ chỉnh chạy như hook qua `runSingle` (bắt throw, `:94-101`); FAILED → `hardFailure`, `result.snapshotStatus='FAILED'`. Orchestrator là nơi duy nhất ghi trạng thái cuối bằng một UPDATE `WHERE id=? AND status='BUILDING'` (`finalize`, `:193-206`); conflict → `SNAPSHOT_PUBLISH_CONFLICT`. J không chạy khi đã có lỗi cứng (`:178`). Test 6 ca `index-pipeline.publish.test.ts`. |
| B2. Rerun hạ READY về BUILDING | **Resolved** | `markSnapshot` (`:209-218`): `UPDATE ... WHERE status IN ('PENDING','FAILED')`, `changes=0` → `SNAPSHOT_NOT_RUNNABLE`. Thêm lớp bảo vệ DB bởi trigger `snap_status` V7 (`migration-v7-triggers.ts:96-101`). Test có ca READY / không tồn tại / FAILED chạy lại được. |

Regression: không có. `result.snapshotStatus` nay khớp trạng thái DB; hành vi per-language isolation và gate E→F không đổi (`:104-144`).

Non-blocking còn lại:
- N-414-1 (cũ N1). Thiếu handler D/I vẫn publish READY (`runStage` `:73-87`); cần quyết định `degraded` hoặc bắt buộc.
- N-414-2 (cũ N2). `run()` không bọc lỗi DB ở `finalize`: nếu `finalize` ném sau khi stage đã chạy, snapshot kẹt BUILDING (rerun nhờ B2 chỉ cho phép từ FAILED/PENDING, nên BUILDING treo cần cơ chế recovery). Ghi tech debt.
- N-414-3 (mới, nhỏ). Khi có lỗi cứng ở stage trước, `stageOutcomes.J_ATOMIC_PUBLISH` ghi `OK` dù J chưa chạy (`:186`); nên ghi `SKIPPED`.
- N-414-4 (cũ N3). `PipelineTarget` vẫn khai báo nhưng không dùng.

**Verdict SA4E-414: APPROVED**

---

## SA4E-415 — Snapshot-scoped retrieval

| Blocker cũ | Trạng thái | Bằng chứng |
|---|---|---|
| B1. Cosine cắt vector khi lệch chiều / RangeError do byteOffset | **Resolved** | `retrieval/retrieval-types.ts:90-119`: `toFloat32` copy sang buffer căn chỉnh; `cosineSimilarity` ném `EMBEDDING_DIMENSION_MISMATCH` khi `byteLength` khác hoặc không chia hết 4. `snapshot-retrieval.ts:110-135`: select thêm `es.dimensions`, so `queryEmbedding.byteLength` với `dimensions*4`; vector lưu sai kích thước bị bỏ qua kèm cảnh báo (`hasExpectedSize` `:138-142`). Test `retrieval-fix.test.ts` (mismatch, byteOffset lẻ, query lệch set, hàng hỏng). |
| B2. Graph chỉ duyệt một chiều | **Resolved** | `retrieval/graph-traversal.ts:41-64`: `edgesOf` dùng `from_symbol_id = ? OR to_symbol_id = ?`, `oppositeEnd` chọn đầu đối diện, cạnh `to NULL` không trả root; BFS (`:71-113`) giữ cycle guard, node cap, thứ tự ổn định. Test caller-direction có trong `retrieval-fix.test.ts`. |

Cũng đã sửa các N cũ: N1 (`kinds` bind tham số, `:47,56`), N2 (`maxDepth<=0` trả rỗng, `:79`).

Regression: không có. `snapshot_id` vẫn là filter bắt buộc và `pinOrThrow` vẫn đặt đầu mỗi đường (`:117`, `:146`). ADR-001 (exact cosine, không ANN) vẫn đúng.

Non-blocking còn lại:
- N-415-1. `expectedBytes` lấy từ `rows[0].dimensions` (`snapshot-retrieval.ts:126`); nếu cùng (model_key, model_version) có nhiều `embedding_set` khác `preprocessing_version` với dimensions khác nhau thì so sai. Hiện không xảy ra (cùng model), nên chỉ ghi chú; tốt hơn là so theo từng `r.dimensions`.
- N-415-2. `bfsGraph` còn N+1 query (`:88,92`), `vectorSearch` nạp toàn bộ embedding vào RAM (cũ N3, N4); `lexicalSearch` nhận FTS thô (N5); ngữ nghĩa nhánh "proven-reference" của `symbolByName` chưa làm rõ (N6).

**Verdict SA4E-415: APPROVED**

---

## SA4E-416 — Agent persistence + event log

| Blocker cũ | Trạng thái | Bằng chứng |
|---|---|---|
| B1. `decideApproval` / `setPlanStatus` / `setStepStatus` ghi đè, thiếu scope run | **Resolved** | `agent/agent-state-guard.ts:54-69` (`guardedUpdate`): một UPDATE có điều kiện `id AND agent_run_id AND project_id AND state IN (from)`, `changes=0` phân loại `*_NOT_FOUND` / `INVALID_TRANSITION`. `agent-persistence.ts:212-221` (`decideApproval` PENDING→APPROVED/REJECTED, code `APPROVAL_ALREADY_DECIDED`), `:90-98` (`PLAN_FROM`), `:115-125` (`STEP_FROM`). Lớp DB phụ: trigger `approval_final` (V7). Không phát event khi no-op vì lỗi ném trước `append`. Test `agent-persistence.fix.test.ts` (160 dòng). |
| B2. `MAX(id)` race + mutation/event không atomic | **Resolved** | Mọi mutation + `events.append` nằm trong `this.tx` = `withTransaction` (`agent-persistence.ts:28-30,48-56,80-87,...`); không có try/catch nuốt lỗi. `agent-event-log.ts:52-65`: id lấy từ `res.lastInsertRowid` của chính INSERT, không dùng `MAX()`; cursor SSE là `run_seq` (V8) và `replay` có scope `project_id` (SEC-10). |
| B3. `agent_event` thêm vào V6 tại chỗ | **Resolved** | V7 `AGENT_EVENT_DDL` (`migration-v7.ts:24-33`) tạo bảng IF NOT EXISTS cho DB đã ở v6; V6 không sửa thêm. |
| B4. Thiếu `finishRun` / `setChangeSetStatus` | **Resolved** | `finishRun` `agent-persistence.ts:60-77` (RUNNING→COMPLETED/FAILED/CANCELLED, ghi `finished_at`, transition + event `RUN_FINISHED`); `setChangeSetStatus` `:188-196` (OPEN→APPLIED/DISCARDED). Có test. |

Regression: không có. `createRun` vẫn ghi transition `CREATED→RUNNING` và event; `STEP_FROM` cho phép `DONE` trực tiếp từ `PENDING` để tương thích caller cũ (ghi chú rõ trong code); `agent-persistence.test.ts` cũ chỉ đổi 2 dòng và PASS.

Non-blocking còn lại:
- N-416-1. `registerWorkspace` (`:168-175`) không phát event và không kiểm run/project scope; `recordToolExecution` vẫn ghi cứng `status='OK'` (`:149`), không có đường cập nhật kết quả/lỗi (cũ N4).
- N-416-2. `resumePoint` chưa xét `dependency_ids`; step `FAILED` được coi là "next" (cũ N1, đã bỏ SKIPPED).
- N-416-3. Vẫn dùng `datetime('now')` gắn SQLite (`:51,63,121,217`), chưa dual-dialect (cũ N3).
- N-416-4. `replay` không có `LIMIT` (cũ N5).
- N-416-5. Phụ thuộc N-413-2: tính atomic của `tx()` đúng khi caller tuần tự trên một adapter.

**Verdict SA4E-416: APPROVED**

---

## Kết luận

Cả 4 ticket (413, 414, 415, 416): mọi blocker trong `TA-REVIEW-A.md` đã Resolved, không phát hiện regression blocker, test vitest `src/engine` xanh (1176 pass). Vi phạm chéo ADR-001 (sửa V6 tại chỗ) đã được thay bằng V7 additive/idempotent.

Việc nên làm sau (không chặn): N-413-2 (mutex/ghi chú cho `withTransaction`), N-413-1 (trigger chat_pin READY), N-414-2 (recovery snapshot kẹt BUILDING), N-415-1, cập nhật TDD-01 (số bảng, FTS tự chứa). Các ticket 417, 418, 419 nằm ngoài phạm vi vòng này.
