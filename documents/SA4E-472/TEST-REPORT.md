# TEST-REPORT — SA4E-472 Self-RAG retrieval gate (extension)



## Addendum 2026-12-24 — kết quả chạy thật (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Hạng mục | Kết quả |
|---|---|
| Lệnh | `cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation` với `TEST_PG_URL` = UAT (schema tách biệt) |
| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |
| Riêng SA4E-472 | extension: 4 file gate Self-RAG, 30 test đạt, 0 lỗi, 0 skip (extension tổng: 103 file / 764 test đạt) |
| `npx tsc --noEmit` | 0 lỗi |
| Verdict AC | 7 PASS, 1 PARTIAL (F.8 LLM thật) |


## Addendum 2026-12-25 — bằng chứng LLM thật (LM Studio, commit `178efbd5`)

Môi trường: LM Studio cục bộ (`lmstudio`, `qwen-text` / `qwen-vl`), cấu hình qua `LMSTUDIO_URL`; SQLite in-memory, không chạm `sa4e_db`. Mỗi kịch bản 3 lần, test gated đòi ≥ 2/3. Kiểm tra cuối: backend `tsc` 0 lỗi; vitest backend (152 file) 469 đạt, 0 lỗi, 2 skip với `LMSTUDIO_URL` đặt. Tóm tắt chung: `documents/SA4E-462/evidence/lmstudio-real-llm-summary.md`.

| Kịch bản | Đạt |
|---|---|
| Lời chào ⇒ bỏ qua tra cứu | 3/3 |
| Câu hỏi KB ⇒ tra cứu | 3/3 |
| Retry với LLM thật viết lại | 3/3 |

Extension vitest `src/chat/engine` + `retrieval-gate.integration`: 124 đạt. Verdict AC: 8/8 PASS (F.8 có bằng chứng LLM thật). Ghi chú: production chưa truyền hàm viết lại cho gate.

