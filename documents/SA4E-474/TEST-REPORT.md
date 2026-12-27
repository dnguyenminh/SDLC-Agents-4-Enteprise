# TEST-REPORT — SA4E-474 Self-learning (citation, quality score, promotion)



## Addendum 2026-12-24 — kết quả chạy thật (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Hạng mục | Kết quả |
|---|---|
| Lệnh | `cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation` với `TEST_PG_URL` = UAT (schema tách biệt) |
| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |
| Riêng SA4E-474 | 9 file, 64 test đạt, 0 lỗi, 0 skip |
| `npx tsc --noEmit` | 0 lỗi |
| Verdict AC | 9/9 PASS |


## Addendum 2026-12-25 — bằng chứng LLM thật (LM Studio, commit `178efbd5`)

Môi trường: LM Studio cục bộ (`lmstudio`, `qwen-text` / `qwen-vl`), cấu hình qua `LMSTUDIO_URL`; SQLite in-memory, không chạm `sa4e_db`. Mỗi kịch bản 3 lần, test gated đòi ≥ 2/3. Kiểm tra cuối: backend `tsc` 0 lỗi; vitest backend (152 file) 469 đạt, 0 lỗi, 2 skip với `LMSTUDIO_URL` đặt. Tóm tắt chung: `documents/SA4E-462/evidence/lmstudio-real-llm-summary.md`.

| Kịch bản | Đạt |
|---|---|
| Cờ bật, câu trả lời thật ⇒ citations ⇒ quality_scores ⇒ PENDING | 2/3 (1 lần hết giờ 60 s, lỗi được báo) |
| Cờ tắt ⇒ không ghi | 3/3 |

Verdict AC: 9/9 PASS.

