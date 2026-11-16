# TA Re-review 2 — SA4E-417 / 418 / 419 (main, không dùng worktree SA4E-411)

- Baseline: `TA-REVIEW-A.md` (blocker B) + `DEV-FIX-3.md`. Fix: 417=72473f9c, 418=d49b5bbe, 419=88e07ac0 (+ V7 ở 83fc5ce3).
- Phương pháp: `git show --stat`, đọc code HEAD (các thư mục `security/ map/ chunking/` không có thay đổi chưa commit), đối chiếu 16K Doc §4-6/§12-13, TDD-01, ADR-001 (SQLite mặc định).
- Test: `npx vitest run src/engine/security src/engine/map src/engine/chunking src/engine/db` (backend) → **18 file PASS, 142 test PASS, 2 skipped, 0 FAIL**.

| Ticket | Verdict |
|---|---|
| SA4E-417 | **APPROVED** |
| SA4E-418 | **APPROVED** |
| SA4E-419 | **APPROVED** |

## SA4E-417 — Patch protocol + sandbox + tool schemas (72473f9c)

| Blocker baseline | Đã fix? | Bằng chứng (file:line) | Regression |
|---|---|---|---|
| B1 symlink treo thoát workspace | Có | `patch-protocol.ts:71-79` `entryExists` dùng `lstatSync`, chỉ ENOENT mới coi là vắng (fail-closed); `:87-91` `resolveTarget` đi qua `resolveWorkspacePath` khi entry tồn tại (kể cả symlink treo); test `security-fix2.test.ts` SEC-01 | Không |
| B2a path mất khỏi `sanitized` | Có | `tool-schemas.ts:81-88` `validatePath` trả path đã chuẩn hoá, `:150-151` gán `sanitized`; SEC-05 | Không |
| B2b free-text bị chặn nhầm metachar | Có (một phần chấp nhận được) | `:76` `FREE_TEXT_META` chỉ `; & \| \` $ < > \n \r`; `foo(bar)` qua được | `List<String>` vẫn bị chặn do `<>` (N1) |
| B2c `start_line <= end_line` | Có | `:113-117` `checkLineRange`, gọi `:153`; `tool-schemas-range.test.ts` | Không |
| B3 allowlist executable | Có | `sandbox.ts:66-68` `ALLOWED_EXECUTABLES`, `:80-85` từ chối path, `:87-95` + `FORBIDDEN_ARGS :71-77`, gọi ở `buildArgVector :101` | Không |

Non-blocking còn lại (417):
- N1. Free-text vẫn chặn `<` `>` (`List<String>`) dù không đi qua shell; cân nhắc bỏ khỏi `FREE_TEXT_META`.
- N2. `patch-protocol.ts:73` vẫn gọi `fs.lstatSync` trực tiếp, chưa đưa vào `PatchIo` (DEV-FIX-3 đã ghi nhận); test in-memory chưa thuần.
- N3. Baseline N1-N5 chưa xử lý (thứ tự ownership trước FS, ENOENT ở `workspaceFileGuard`, TOCTOU hash→write, thông báo lỗi tạo file trong thư mục chưa có, chuẩn hoá host registry / `Boolean("false")` ở `tool-schemas.ts:147`).
- N4. `FORBIDDEN_ARGS` là denylist; `npm run`/`install`/`git` subcommand vẫn chạy script bên ngoài. Chấp nhận vì runner nằm trong container (424), cần ghi rõ trong TDD.

## SA4E-418 — Repo map (d49b5bbe)

| Blocker baseline | Đã fix? | Bằng chứng | Regression |
|---|---|---|---|
| B1 `symbolName` phải là symbol đích | Có | `repo-map-service.ts:99` `symbolName: to.name`; test `repo-map-target-term.test.ts` (hai file gọi utility phổ biến vs symbol hiếm) | Không (diff 1 dòng) |

Non-blocking còn lại (418): N1 (freq khử trùng theo cặp file), N2 (DSL thiếu signature thật), N3 (O(F×S) / `matched.includes`), N4 (header `path:` mồ côi sau khi cắt), N5 (N ≤ 2 → idf ≤ 0) — đều chưa làm, không đổi verdict.

## SA4E-419 — AST chunking + embedding (88e07ac0, V7 83fc5ce3)

| Blocker baseline | Đã fix? | Bằng chứng | Regression |
|---|---|---|---|
| B1 `code_chunk.sfr_id` nullable bằng sửa V6 tại chỗ | Có (SQLite) | `migration-v7.ts:33-45` rebuild `code_chunk_v7` với `sfr_id` nullable; trigger `chunk_sfr` chỉ khi `NEW.sfr_id IS NOT NULL` (`migration-v7-triggers.ts:57`); đã commit 83fc5ce3; `migration-v7.test.ts` PASS | PG chưa có (xem tồn đọng) |
| B2a chunk không atomic | Có | `embedding-pipeline.ts:70-75` `withTransaction`, kiểm lại `hasChunks` trong tx (`:71`) | Không |
| B2b embedding_set mồ côi / UNIQUE chặn retry | Có | `:126-127` embed + validate trước khi chạm DB; `:129-143` set + vectors trong 1 transaction; `:123-124` `findCompleteSet` tái dùng set hoàn chỉnh | Không |
| B2c không kiểm chiều vector | Có | `:149-154` `checkSize` `byteLength === dimensions*4` → `EMBEDDING_DIMENSION_MISMATCH` | Không |
| B3 rơi symbol lồng sâu | Có | `ast-chunker.ts:129-148` `emit` đệ quy toàn cây, `visited` chống vòng, id có prefix tổ tiên (`:146`) | Không |
| B4a loader mặc định rỗng | Có | `embedding-pipeline.ts:59-61` throw `SOURCE_LOADER_REQUIRED` | Không |
| B4b `token_count` sai | Có | `:91` `max(skeleton_tokens, body_tokens, estimateTokens(sig))` | Không |

Bổ sung: `chunk-inputs.ts:53-54` bỏ quan hệ có đích NULL (đóng baseline N5, không còn "null" vào `deps.calls`); id chunk có prefix tổ tiên giảm trùng tên (một phần N2).

Non-blocking còn lại (419):
- N1. **PostgreSQL**: chưa có `migration-v7-pg` (DEV-FIX-3 §2.1). ADR-001 chọn SQLite mặc định nên không chặn MVP, nhưng phải mở ticket trước khi bật PG. Dùng `V6` đã sửa tại chỗ cho PG vẫn là vi phạm "migration có version" trên đường PG.
- N2. `UNIQUE (snapshot_id, sfr_id, chunk_index)` (`migration-v7.ts:45`) không chống trùng khi `sfr_id` NULL (chunk external); chỉ mục idempotent hiện dựa vào `hasChunks`.
- N3. FTS chỉ chứa văn bản embed, không có body (baseline N1); `content_ref = ast:<id>` chưa có resolver, id vẫn trùng giữa các file cho symbol top-level cùng tên (N2); `embedFn` đồng bộ `Buffer`, chưa batch/async (N3, khớp ghi chú 420 về embedder); text embed đóng băng ở FTS (N4).
- N4. `ensureSnapshotChunks` đọc toàn bộ file qua `sourceLoader` trước khi mở transaction và giữ mọi chunk trong bộ nhớ; chấp nhận cho MVP, theo dõi với repo lớn.

## Tổng kết

- Cả 3 ticket: mọi blocker baseline đã fix, có test tái hiện, không thấy regression mới; test liên quan 142/142 PASS.
- Danh sách cần sửa (CHANGES REQUESTED): không có.
- Điều kiện theo dõi (không chặn): ticket `migration-v7-pg` (419/413/416), tách `lstat` vào `PatchIo` (417-N2).
- Phạm vi: chỉ 417/418/419; không đánh giá 413-416, 420-425.
