# DEV-FIX-3 — Commit lô A (SA4E-413..419) + chốt blocker còn lại
Worktree SA4E-411. Không push/merge/Jira. Không đụng 427/428.
## 1. Blocker theo ticket (TA-REVIEW-A)
| Ticket | Blocker | Trạng thái | Test | Commit |
|---|---|---|---|---|
| 413 | B1 trigger thiếu cạnh (9 cạnh) | Đã fix (V7) | `db/__tests__/migration-v7.test.ts` | 83fc5ce3 |
| 413 | B2 test vi phạm các cạnh | Đã có | cùng file | 83fc5ce3 |
| 413 | B3 chat_session chỉ pin snapshot READY | **Fix mới (DEV-FIX-3)**: chặn ở service `createSession` (INSERT…SELECT `status='READY'`, `changes=0` → `SNAPSHOT_NOT_READY`). Không DROP trigger V6 (rủi ro vỡ seed và lệch PG). Test FAIL trước (2/3), PASS sau | `agent/__tests__/agent-session-pin.test.ts` | 8b6b2c83 (cùng file với 416) |
| 414 | B1 J tuỳ chỉnh / B2 hạ READY | Đã fix | `pipeline/__tests__/index-pipeline.publish.test.ts` | 664d47b2 |
| 415 | B1 cosine/dimension, B2 graph 1 chiều | Đã fix | `retrieval/__tests__/retrieval-fix.test.ts` | 9b805549 |
| 416 | B1 approval/plan/step, B2 id + transaction, B3 agent_event (V7), B4 finishRun | Đã fix | `agent-persistence.fix.test.ts`, `migration-v7.test.ts` | 8b6b2c83 (+V7 ở 83fc5ce3) |
| 417 | B1 dangling symlink | Đã fix (lstat) | `security-fix2.test.ts` SEC-01 | 72473f9c |
| 417 | B2 path mất khỏi `sanitized`, free-text bị chặn | Đã fix | `security-fix2.test.ts` SEC-05 | 72473f9c |
| 417 | B2 `start_line <= end_line` | **Fix mới**: `checkLineRange`; test FAIL trước, PASS sau | `security/__tests__/tool-schemas-range.test.ts` | 72473f9c |
| 417 | B3 allowlist executable | Đã fix (+ cờ nguy hiểm node/python/git/npm) | `security-fix2.test.ts` SEC-04 | 72473f9c |
| 418 | B1 `to.name` | Đã fix | `map/__tests__/repo-map-target-term.test.ts` | d49b5bbe |
| 419 | B1 (V7 nullable sfr_id), B2 transaction/idempotent/dimension, B3 đệ quy, B4 loader/token_count | Đã fix | `chunking/__tests__/chunking-fix.test.ts`, `migration-v7.test.ts` | 88e07ac0 (+V7 83fc5ce3) |
Commit khác: `SA4E-429` regression (schema 8, seed BUILDING→READY) = ef051892. 420–425 đã commit ở đợt trước (6b0bc9b2, 5f4d6027, e8d15e16, 9a2f649e, af2d8d33, 7d9c988e).
Ghi chú: các commit 413..419 tsc sạch từng commit (kiểm trong worktree tạm).
## 2. Chưa làm / cần quyết định (không bịa)
1. **PostgreSQL**: chưa có `migration-v7-pg` (cạnh mới, trigger bất biến, `code_chunk.sfr_id DROP NOT NULL`, `agent_event`). Không có PG để kiểm chứng. Blocker 413-B1/416-B3/419-B1 chỉ được xác nhận trên SQLite (đường mặc định theo ADR-001).
2. **417-B1 phần phụ**: TA đề nghị đưa `lstat/exists` vào `PatchIo` thay vì gọi `fs` trực tiếp. Lỗ hổng đã chặn (có test) nhưng `patch-protocol.ts` vẫn gọi `fs.lstatSync`; chưa tách vào `PatchIo`.
3. 414-N1 (D/I bắt buộc cho đường READY): cần quyết định nghiệp vụ. Các nit N khác chưa làm (xem DEV-FIX-1 mục 5).
4. Bất biến SEC-09 không khoá `code_chunk`/`embedding_*` (quyết định có chủ ý, DEV-FIX-1).
5. `backend/src/config/EntraConfig/schema.ts` + `__tests__/entra-config-hosts.test.ts` (SEC-11, phạm vi 429): KHÔNG commit, để nguyên working tree (không thuộc 413–419/423–425).
6. Không commit (phạm vi 427/428 hoặc ngoài ticket): `acceptance-ac01-08/09-12/13-16.test.ts`, `ac-fixtures.ts`, `documents/SA4E-427/ACCEPTANCE-MATRIX.md`, `extension/.../token-eviction.integration.test.ts`, `extension/build_output.txt`, `.analysis/*`, `.kiro/settings/mcp.json`, `documents/SA4E-190/STATUS.json`, `STATUS.json`/`RUN-LOG.md` của SM.
## 3. Xác minh trên HEAD sạch (worktree tạm từ ef051892, đã xoá)
| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` backend | Sạch |
| `npm run build` backend | Thành công |
| `npx vitest run` backend | 515 file PASS / 2 FAIL (518); 3991 test PASS / 3 FAIL / 21 skipped |
3 FAIL đều thuộc 427: `AC-12`, `AC-14`, `AC-16` trong `acceptance-ac09-12/ac13-16.test.ts`. HEAD chứa bản test cũ; bản sửa (cần V8) nằm trong working tree chưa commit. Trên working tree chính, `vitest agent acceptance regression`: 15 file / 90 test PASS. Extension không đổi nên không chạy lại.
