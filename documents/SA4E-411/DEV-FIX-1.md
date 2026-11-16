# DEV-FIX-1 — Sửa lỗi TA-REVIEW-A (Lô A) và SECURITY-FINDINGS-OPEN (SEC-07, SEC-09)

- Epic SA4E-411, worktree `SA4E-411`. Không commit, không push, không sửa Jira.
- Quy trình: viết test tái hiện, xác nhận test FAIL, sửa tối thiểu, xác nhận PASS (theo `dev-bug-diagnosis`).
- ADR-001: giữ SQLite, cosine chính xác (không ANN).
- Không có phần nào bị antivirus/công cụ chặn. Không có quyết định rủi ro nào bị bỏ qua; các điểm chưa làm ghi ở mục 5.

## 1. Kết quả kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `npm run build` (tsc + copy) trong `backend/` | Thành công, 0 lỗi, 14,6 s |
| 7 thư mục liên quan (`db`, `pipeline`, `retrieval`, `agent`, `map`, `chunking`, `regression`) | 25 file, 172 test PASS |
| Baseline trước khi sửa (6 thư mục, không gồm `regression`) | 18 file, 104 test PASS |
| Toàn bộ backend `npx vitest run` (log `.analysis/backend-test-fix1.log`) | 508 file PASS, 1 skipped (509); 3928 test PASS, 19 skipped (3947); 204,6 s |

Test mới: 6 file (`migration-v7`, `index-pipeline.publish`, `retrieval-fix`, `agent-persistence.fix`, `repo-map-target-term`, `chunking-fix`). Test cũ phải sửa: 1 file (`sa4e-regression.test.ts`, xem SEC-09).
Lưu ý: test chạy trên SQLite in-memory (`SqliteAdapter`). Đường PostgreSQL chưa kiểm chứng (mục 5).

## 2. Gốc rễ chung: `transactionAsync` của SQLite không phải transaction

`SqliteAdapter.transactionAsync` là `return fn()`, nên bọc `transactionAsync` không cho tính nguyên tử trên engine mặc định. Thêm `backend/src/engine/db/tx.ts` (`withTransaction`): SQLite dùng `BEGIN IMMEDIATE` / `SAVEPOINT` lồng nhau, lỗi thì rollback và ném lại (không nuốt lỗi); engine khác gọi `transactionAsync` gốc. Không sửa `SqliteAdapter` vì ảnh hưởng nhiều module ngoài phạm vi.

## 3. Chi tiết theo lỗi

### SA4E-413 — V7 migration và trigger same-snapshot (B1, B2)
- Test tái hiện: `db/__tests__/migration-v7.test.ts`. Mỗi trường hợp có hai phía: V6 một mình CHẤP NHẬN dòng sai (xác nhận lỗ hổng), V7 TỪ CHỐI.
  - 9 cạnh: `code_embedding.chunk_id` vs `embedding_set`; `symbol_occurrence_resolution` (occurrence, resolved_symbol); `sfr_id` của `code_symbol`, `symbol_occurrence`, `code_chunk` (khác repository/commit của snapshot); `dependency_resolution_snapshot.module_id`; `repository_ref_index_state`; `git_ref.target_commit_id`.
  - Test nâng cấp DB v6 gốc (không có `agent_event`, `code_chunk.sfr_id NOT NULL`): chèn chunk external bị từ chối trước V7 (NOT NULL), được chấp nhận sau V7; dữ liệu và FK từ `code_embedding` được giữ.
- Root cause: V6 chỉ có 18 trigger cho 7 cạnh; runner chỉ chạy V6 khi `current < 6`, nên các sửa tại chỗ không tới được DB đã ở v6.
- Đã đổi:
  - Mới: `db/migration-v7.ts` (agent_event IF NOT EXISTS; rebuild `code_chunk` khi phát hiện `sfr_id NOT NULL`, với `foreign_keys=OFF` và transaction; chạy trigger), `db/migration-v7-triggers.ts` (sinh trigger insert và update từ bảng quy tắc), `db/tx.ts`.
  - Sửa: `db/migrations.ts` (gọi V7 khi `current < 7`, điều kiện bỏ qua nâng lên `>= 7`).
- V6 không bị sửa thêm. B3 (chat_session pin yêu cầu snapshot READY) chưa làm, xem mục 5.

### SEC-09 — Snapshot READY bất biến (xác nhận bằng test)
- Test: `migration-v7.test.ts` nhóm "SEC-09". V6 một mình cho READY→BUILDING và ghi artifact vào snapshot READY (tái hiện). Với V7:
  - READY→BUILDING/FAILED/PENDING bị chặn; READY→SUPERSEDED được phép; SUPERSEDED→khác bị chặn.
  - INSERT/UPDATE/DELETE trên 7 bảng đồ thị (`code_module`, `code_symbol`, `symbol_occurrence`, `symbol_occurrence_resolution`, `symbol_relationship`, `relationship_evidence`, `dependency_resolution_snapshot`) bị chặn khi snapshot READY hoặc SUPERSEDED.
  - Snapshot BUILDING vẫn ghi được; BUILDING→READY chạy bình thường.
  - `code_chunk`, `embedding_set`, `code_embedding` vẫn ghi được trên READY (đổi model embedding mà không reparse, TDD §10.4). Đây là quyết định có chủ ý.
- Phần pipeline của SEC-09 (J tuỳ chỉnh, rerun hạ READY) nằm ở 414.
- Đã đổi: `migration-v7-triggers.ts`; `sa4e-regression.test.ts` (seed artifact khi BUILDING rồi `UPDATE ... READY`; version kỳ vọng 6 → 7).

### SA4E-414 — Pipeline (B1, B2)
- Test: `pipeline/__tests__/index-pipeline.publish.test.ts` (6 test; 5 FAIL trước khi sửa).
  - J tuỳ chỉnh trả FAILED hoặc ném lỗi: trước đây DB kẹt BUILDING và `result.snapshotStatus = READY`; nay cả hai là FAILED.
  - J tuỳ chỉnh trả OK: orchestrator là nơi duy nhất flip READY.
  - Chạy lại trên snapshot READY: ném `SNAPSHOT_NOT_RUNNABLE`, snapshot vẫn READY. Snapshot FAILED chạy lại được. Snapshot không tồn tại bị từ chối.
- Root cause: `publish()` thoát sớm với J tuỳ chỉnh (không flip, không ghi FAILED); `markSnapshot('BUILDING')` UPDATE vô điều kiện.
- Đã đổi: `pipeline/index-pipeline.ts`.
  - `markSnapshot`: `WHERE status IN ('PENDING','FAILED')`, `changes = 0` thì ném lỗi.
  - `publish`/`finalize`: J tuỳ chỉnh chạy như hook; kết quả cuối ghi bằng một UPDATE `WHERE status='BUILDING'`; xung đột thì ném `SNAPSHOT_PUBLISH_CONFLICT`.
  - Khi đã có lỗi cứng ở stage trước, J tuỳ chỉnh không chạy nữa (trước đây vẫn chạy).

### SA4E-415 — Truy xuất (B1, B2, N1, N2)
- Test: `retrieval/__tests__/retrieval-fix.test.ts` (9 test; 6 FAIL trước khi sửa).
  - B1: khác chiều thì ném `EMBEDDING_DIMENSION_MISMATCH` thay vì cắt; Buffer có `byteOffset % 4 != 0` (trước đây ném RangeError) cho kết quả đúng; query lệch `embedding_set.dimensions` thì ném lỗi; vector lưu sai kích thước bị bỏ qua kèm cảnh báo, các hàng còn lại vẫn xếp hạng.
  - B2: `bfsGraph` đi theo cả cạnh vào (caller) lẫn cạnh ra; cạnh `to_symbol_id NULL` không trả root.
  - N1: `kinds` bind tham số (thử chuỗi chứa dấu nháy). N2: `maxDepth = 0` trả rỗng.
- Root cause: `cosineSimilarity` dùng `Math.min` và dựng `Float32Array` trực tiếp trên pool; `edgesFrom` chỉ lọc `from_symbol_id = ?` và chọn neighbor bằng `to ?? from`.
- Đã đổi: `retrieval/retrieval-types.ts` (`toFloat32` sao chép về buffer căn lề; kiểm kích thước), `retrieval/snapshot-retrieval.ts` (`vectorSearch` kiểm chiều theo `embedding_set.dimensions`), `retrieval/graph-traversal.ts` (`edgesOf`, `oppositeEnd`).
- Thay đổi hành vi: caller của `vectorSearch`/`cosineSimilarity` giờ có thể nhận lỗi `EMBEDDING_DIMENSION_MISMATCH`. Hiện chỉ test và `repo-map` dùng các hàm này (không caller production khác).

### SA4E-416 — Agent persistence (B1..B4, SEC-07, N1)
- Test: `agent/__tests__/agent-persistence.fix.test.ts` (11 test; 11 FAIL trước khi sửa) và nhóm "SEC-07" trong `migration-v7.test.ts`.
  - `decideApproval` lần hai ném `APPROVAL_ALREADY_DECIDED`, không ghi đè, không phát event thứ hai; id không tồn tại hoặc sai run/project ném `APPROVAL_NOT_FOUND`, không có event.
  - `setPlanStatus`/`setStepStatus`: giới hạn theo `(id, agent_run_id, project_id)` và trạng thái nguồn hợp lệ; sai thì ném `PLAN_NOT_FOUND`/`STEP_NOT_FOUND`/`INVALID_TRANSITION`.
  - Race `MAX(id)`: test chèn một event khác ngay sau INSERT của ta (proxy adapter); trước đây `append` trả id của event kia.
  - Nguyên tử: INSERT event bị lỗi thì quyết định approval rollback về PENDING, kết nối dùng lại được.
  - API mới `finishRun` (COMPLETED/FAILED/CANCELLED, ghi `finished_at`, transition, event `RUN_FINISHED`, chỉ một lần) và `setChangeSetStatus` (OPEN → APPLIED/DISCARDED một lần).
  - N1: `resumePoint` bỏ qua step SKIPPED.
- Root cause: UPDATE theo `id` đơn thuần; `SELECT MAX(id)`; mutation và event tách rời; thiếu API kết thúc.
- Đã đổi: `agent/agent-persistence.ts` (mọi mutation + event trong `withTransaction`), `agent/agent-event-log.ts` (id lấy từ `lastInsertRowid`), mới `agent/agent-state-guard.ts` (`guardedUpdate`, bảng chuyển trạng thái), `migration-v7-triggers.ts` (trigger `approval_final` chặn UPDATE `decision` khi không còn PENDING).
- Bảng chuyển trạng thái nới theo hành vi test cũ: step `PENDING→DONE` được phép và `RUNNING→RUNNING` (resume sau crash, tăng `attempts`). `DONE`/`SKIPPED` là cuối.

### SA4E-418 — Repo map (B1)
- Test: `map/__tests__/repo-map-target-term.test.ts` (FAIL trước khi sửa: `z-rare.ts` xếp sau `a-common.ts`). Một caller gọi một utility phổ biến (`format`, df=6) và một symbol hiếm (`zygomorph`, df=1) với fan-in bằng nhau; symbol hiếm phải xếp trên.
- Root cause: `repo-map-service.ts` truyền `from.name` (tên symbol gọi) thay vì tên symbol đích, nên mọi cạnh của cùng một file có chung tập term.
- Đã đổi: `map/repo-map-service.ts` (một dòng: `symbolName: to.name`).

### SA4E-419 — Chunking/embedding (B2, B3, B4, N5)
- Test: `chunking/__tests__/chunking-fix.test.ts` (11 test; 10 FAIL trước khi sửa).
  - B3: class lồng class lồng method lồng function sinh đủ chunk (`Outer`, `Outer#Inner`, `Outer#Inner#run`, `Outer#Inner#run#helper`); hàm top-level có hàm con giữ cả hai; bố cục 2 cấp cũ không đổi.
  - B2: lỗi chèn FTS giữa chừng không để lại chunk nào và chạy lại thành công; `embedFn` ném lỗi hoặc INSERT `code_embedding` lỗi không để lại `embedding_set` mồ côi; embed lại cùng model key dùng lại set đầy đủ (không vi phạm UNIQUE); vector sai kích thước (`!= dimensions*4`) bị từ chối, không ghi gì.
  - B4: thiếu `sourceLoader` ném `SOURCE_LOADER_REQUIRED`; `token_count` không còn 0 cho chunk skeleton.
  - N5: quan hệ `to_symbol_id NULL` không sinh `null` trong `deps.calls`.
- Root cause: INSERT từng dòng ngoài transaction và guard `COUNT(*) > 0`; `embedding_set` tạo trước khi embed; `chunkFile` chỉ đi 2 cấp; `sourceLoader ?? ''`; `token_count = tokens(body)`.
- Đã đổi: `chunking/ast-chunker.ts` (`emit` đệ quy, id theo đường dẫn tổ tiên, chống vòng), `chunking/embedding-pipeline.ts` (viết lại: transaction, kiểm kích thước, get-or-reuse), mới `chunking/chunk-inputs.ts` (tách phần đọc đầu vào).
- `EmbedStats` thêm trường tùy chọn `reused`.

## 4. File đã đổi

Mới (11): `backend/src/engine/db/{tx,migration-v7,migration-v7-triggers}.ts`, `agent/agent-state-guard.ts`, `chunking/chunk-inputs.ts`, và 6 file test ở mục 1. Script chạy test cục bộ `.analysis/vt.ps1` (công cụ, không phải sản phẩm).
Sửa (11): `db/migrations.ts`, `pipeline/index-pipeline.ts` (219 dòng; đã 200 trước khi sửa), `retrieval/{retrieval-types,snapshot-retrieval,graph-traversal}.ts`, `agent/{agent-persistence,agent-event-log}.ts`, `map/repo-map-service.ts`, `chunking/{ast-chunker,embedding-pipeline}.ts`, `regression/__tests__/sa4e-regression.test.ts`.
File mới đều ≤ 200 dòng. Hàm vượt 20 dòng còn lại: `embedSnapshotChunks` (~45 dòng, đã dài sẵn), `insertChunks` (~25), `AgentPersistenceService` giữ nguyên cấu trúc cũ; chưa tách thêm.

## 5. Chưa làm / cần quyết định

1. PostgreSQL: chưa có `migration-v7-pg`. `applyMigrationV6Pg` không có caller và không có PG để kiểm chứng; PG vẫn dựa vào composite FK của V6-PG cho các cạnh cũ. Cạnh mới (`code_embedding`, `sfr_id`, ...) và trigger bất biến chưa có phía PG.
2. 413-B3 (pin snapshot READY trong trigger `chat_session`): chưa đổi vì phải DROP/CREATE trigger V6 và có thể làm vỡ các test seed khác; hiện service `createSession` vẫn không kiểm READY. Cần quyết định: chặn ở trigger hay ở service.
3. 414-N1 (D và I bắt buộc cho đường READY) cần quyết định nghiệp vụ; 414-N2/N3 chưa làm.
4. Bất biến SEC-09 không bao phủ `code_chunk`/`embedding_*` (lý do ở mục 3). Nếu muốn khoá cả chunk khi READY thì phải đổi thiết kế "chunk lười sau publish".
5. 415-N3..N6, 416-N2..N5, 418-N1..N5, 419-N1, N2, N3, N4 chưa làm (không thuộc danh sách yêu cầu).
6. Chưa chạy `runMigrations` trên một file DB v6 thật từ bản cũ; nâng cấp v6 → v7 được kiểm bằng DB dựng lại đúng hình dạng V6 gốc, và `runMigrations` từ DB trống được kiểm trong test regression. DB lớn: rebuild `code_chunk` chạy một lần trong một transaction.
7. Ngoài phạm vi (không đụng tới): 417 và SEC-01..06, 08, 10..15.
8. Sau khi chạy test toàn bộ, `documents/SA4E-190/STATUS.json` bị test ghi lại timestamp; đã khôi phục bằng `git checkout` file đó. `.kiro/settings/mcp.json` đã ở trạng thái modified từ trước, không đụng.
