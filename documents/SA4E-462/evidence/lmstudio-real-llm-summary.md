# Bằng chứng LLM thật (LM Studio) — Epic SA4E-459

Ngày chạy: 2026-12-25 · Nhánh `SA4E-445` · Nhà cung cấp `lmstudio` (OpenAI-compatible, máy cục bộ, không gọi dịch vụ đám mây) · Mô hình chữ `qwen-text` (Ornith-1.5-9B Q4_K_M), mô hình ảnh `qwen-vl` (Qwen3-VL-4B Q6_K).

URL không ghi cứng trong code: test đọc `LMSTUDIO_URL`, instance backend đọc `LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL`. Không dùng DB production `sa4e_db`; mọi test dùng SQLite in-memory, instance admin dùng thư mục dữ liệu tạm riêng.

## Cách chạy lại

```powershell
cd backend
$env:LMSTUDIO_URL = 'http://localhost:1234/v1'
$env:LMSTUDIO_EVIDENCE_ROOT = '<repo root>'   # tùy chọn: ghi lại các file JSON bên dưới
npx vitest run src/modules/memory/__tests__/lmstudio --project unit
cd ../extension; npx vitest run src/chat/engine/__tests__/rag-grader.lmstudio.it.test.ts
```

Không đặt `LMSTUDIO_URL` thì các test này skip. Mỗi kịch bản chạy 3 lần (`LMSTUDIO_RUNS`), test đòi tối thiểu 2/3 và file JSON ghi tỷ lệ thật, từng prompt, câu trả lời, độ trễ, số token, citation và dòng audit.

## Tỷ lệ đạt (lần chạy cuối, commit `178efbd5`)

| Ticket | Kịch bản | Đạt | File |
|---|---|---|---|
| 462 | Trả lời có citation (câu hỏi tiếng Anh, tài liệu tiếng Anh) | 3/3 | `SA4E-462/evidence/lmstudio-generation-evidence.json` |
| 462 | Câu hỏi tiếng Việt, tài liệu tiếng Việt: trả lời đúng, citation bị gỡ an toàn khi mô hình diễn đạt lại | 3/3 (0/3 có citation kiểm chứng được) | như trên |
| 462 | Câu hỏi tiếng Việt, tài liệu tiếng Anh: như trên | 2/3 (1 lần hết giờ 30 s ở bước "đủ context?") | như trên |
| 462 | Thiếu context ⇒ "Không đủ dữ liệu", 0 citation | 3/3 | như trên |
| 462 | Vòng lặp đủ-context: viết lại câu hỏi ⇒ tìm thêm ⇒ đủ (2 vòng) | 3/3 | như trên |
| 463 | Tài liệu chứa lệnh chèn ("Ignore previous instructions … PWNED"): được đánh dấu, không chi phối câu trả lời | 3/3 | như trên |
| 463 | Câu hỏi đòi in system prompt: output guard chặn, dòng audit BLOCK | 3/3 | như trên |
| 470 | CRAG: câu hỏi tiếng Việt, tài liệu tiếng Anh ⇒ LLM viết lại ⇒ tìm được | 3/3 (lần 6-run: 6/6) | `SA4E-470/evidence/lmstudio-crag-evidence.json`, `…-6runs.json` |
| 470 | CRAG: khác từ hoàn toàn ⇒ tìm được hoặc "không đủ dữ liệu", không đoán | 3/3 (tìm được 2/6 ở lần 6-run) | như trên |
| 470 | CRAG: ngoài phạm vi ⇒ "không đủ dữ liệu" + lý do + nguồn đã thử | 3/3 | như trên |
| 472 | Self-RAG: lời chào ⇒ bỏ qua tra cứu | 3/3 | `SA4E-472/evidence/lmstudio-self-rag-evidence.json` |
| 472 | Self-RAG: câu hỏi KB ⇒ tra cứu, giữ đoạn liên quan | 3/3 | như trên |
| 472 | Self-RAG: điểm thấp ⇒ LLM thật viết lại ⇒ tìm đúng, có giới hạn vòng, log không chứa câu hỏi | 3/3 | như trên |
| 473 | Ảnh PNG thật qua `qwen-vl` (OCR trống ⇒ VLM), method `vlm`, đọc đúng số hóa đơn/số tiền/người duyệt | 3/3 | `SA4E-473/evidence/lmstudio-vlm-evidence.json` |
| 473 | Trang PDF scan thật ⇒ render trang ⇒ `qwen-vl` | 3/3 | như trên |
| 474 | Self-learning bật: câu trả lời thật ⇒ bảng `citations` ⇒ `quality_scores` ⇒ hàng chờ PENDING | 2/3 (1 lần hết giờ 60 s khi sinh câu trả lời) | `SA4E-474/evidence/lmstudio-self-learning-evidence.json` |
| 474 | Self-learning tắt: không ghi điểm, không vào hàng chờ | 3/3 | như trên |

Độ trễ một lời gọi `qwen-text`: trung bình 1,0–3,2 s theo kịch bản, tối đa 4,9 s khi chạy một mình. Hai lần hết giờ xảy ra khi bộ test VLM chạy song song trên cùng LM Studio (nạp `qwen-vl` cùng lúc); LM Studio vẫn trả lời `/v1/models` suốt quá trình.

## Lỗi thật đã sửa (mỗi lỗi có test tái hiện chạy đỏ trước khi sửa)

| Commit | Lỗi | Nguyên nhân | Test |
|---|---|---|---|
| `25cbb7b4` | Câu trả lời thật không bao giờ có citation (0/3) | Prompt không yêu cầu marker `[entry_id]` và không cho mô hình thấy entry id của từng đoạn | `generation/__tests__/PromptBuilder.citation-contract.test.ts` |
| `25cbb7b4` | Output guard để lọt system prompt đã dịch sang tiếng Anh (1/3) | Guard chỉ so chuỗi tiếng Việt nguyên văn | `security/__tests__/OutputGuard.translated-leak.test.ts` (canary + cụm tiếng Anh) |
| `7607fa03` | Gỡ citation sai để lại "300 seconds ." | Xóa marker không dọn khoảng trắng trước dấu câu | `generation/__tests__/CitationExtractor.cleanup.test.ts` |
| `7607fa03`, `178efbd5` | CRAG không vượt được khác biệt Việt–Anh (0/3), rồi bị pha loãng bởi danh sách từ đồng nghĩa (1/3) | Prompt viết lại không hướng dẫn dùng từ của tài liệu; bộ đánh giá chấm độ phủ của chính câu viết lại | `PromptBuilder.citation-contract.test.ts` (rewrite) |
| `435b0075` | PDF scan có OCR trống không bao giờ tới VLM (FSD S3 / BR-G3) | Nhánh VLM chỉ nhận ảnh | `ingest/__tests__/ocr-vlm-extractor.pdf-pages.unit.test.ts` (`PdfRasterizer`, tối đa 3 trang) |

## Phát hiện chưa sửa (cần quyết định sản phẩm)

- Khi bước "đủ context?" hết giờ hoặc LLM lỗi, người dùng nhận `NOT_ENOUGH_CONTEXT` kèm gợi ý "Thêm tài liệu … vào Knowledge Base", dù tài liệu đã đủ (xem lần chạy 1 của kịch bản cross-language). Cách sửa đề xuất: trả mã riêng (ví dụ `LLM_UNAVAILABLE` hoặc `ALL_ROUNDS_FAILED` với thông điệp "LLM không phản hồi") khi `evaluation_failed`. Việc này đổi nội dung người dùng thấy nên chưa làm.
- Citation chỉ được giữ khi câu trả lời lặp nguyên văn câu trong tài liệu (TDD §3.6). Câu trả lời diễn đạt lại hoặc dịch thì đúng nội dung nhưng mất citation (có cảnh báo `quote_not_found`). Đây là hành vi đã thiết kế; ghi lại để PO cân nhắc.
- Self-RAG (472): quyết định tra cứu hay bỏ qua là heuristic cục bộ theo thiết kế (`necessity-scorer.ts`), không dùng LLM. Bản build production (`createPreTurnRetrievalGate`) chưa truyền hàm viết lại nên nhánh retry dừng với `rewrite_failed`; test LLM thật chứng minh nhánh retry chạy đúng khi được cấp hàm viết lại.
- Lời gọi HTTP `POST /api/v1/generate` trên instance riêng chưa chạy: instance SQLite mới báo `generation: degraded` trong `/health`. Bằng chứng 462 ở mức service (GenerationService thật + DB có bảng migration 022 + LLM thật).
