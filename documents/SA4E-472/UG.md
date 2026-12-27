# User Guide — Self-RAG: chat tự quyết có cần tra KB hay không

> Dành cho: quản trị viên backend và người dùng SDLC Chat · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-472 (Epic SA4E-459)

## 1. Self-RAG là gì?

Trước khi agent trong SDLC Chat bắt đầu làm việc với câu hỏi của bạn, Self-RAG chấm xem câu hỏi có cần tra cứu KB không:

- Câu chào hỏi hoặc câu không cần dữ liệu dự án: **bỏ qua** tra cứu, trả lời nhanh hơn.
- Câu cần dữ liệu: tra KB, **giữ lại đoạn liên quan**, bỏ đoạn lạc đề.
- Kết quả còn yếu: **viết lại câu hỏi và tra lại**, có giới hạn số lần và token.

Mặc định: **TẮT**. Chỉ áp dụng cho câu bạn gõ (không áp dụng cho worker con).

## 2. Bật Self-RAG — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin của backend → **Configuration** → nút **kbRag** | Bảng kbRag hiện |
| 2 | Bấm ô đánh dấu của `selfRagEnabled` | Ô có dấu tích, thông báo `applied, no restart` |
| 3 | Đợi tối đa 30 giây | SDLC Chat đọc lại cấu hình của backend |
| 4 | Gửi một câu hỏi trong SDLC Chat | Câu chào hỏi không kèm ngữ cảnh KB; câu hỏi nghiệp vụ có kèm đoạn KB liên quan |

![Các dòng Self-RAG trong mục kbRag](diagrams/screenshot-config-kbrag-selfrag.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `selfRagEnabled` | Dòng có ô đánh dấu | Bật/tắt Self-RAG |
| `selfRagRetrieveThreshold` | Ô số (0.5) | Điểm "cần tra cứu" tối thiểu để tra KB |
| `selfRagSegmentThreshold` | Ô số (0.6) | Điểm tối thiểu để giữ một đoạn KB |
| `selfRagMaxRetryRounds` | Ô số (2) | Số lần viết lại câu hỏi tối đa |
| `selfRagRetryTokenBudget` | Ô số (2000) | Giới hạn token cho các lần tra lại |
| `selfRagGraderTimeoutMs` | Ô số (2000) | Quá thời gian này thì tra KB như bình thường |

## 3. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Bật cờ rồi mà chat vẫn như cũ | Chat chưa đọc lại cấu hình (chu kỳ 30 giây) | Đợi 30 giây rồi gửi câu mới |
| Câu hỏi nghiệp vụ không có ngữ cảnh KB | `selfRagRetrieveThreshold` quá cao | Giảm ngưỡng (ví dụ 0.4) |
| Chat tra KB cho mọi câu như khi tắt | Backend không trả lời được hoặc bộ chấm lỗi; Self-RAG tự tắt cho an toàn | Kiểm tra backend đang chạy; xem log của extension |

## 4. FAQ

- **Self-RAG có chặn câu hỏi của tôi không?** Không. Khi lỗi hoặc không chắc, chat tra KB như bình thường.
- **Log có ghi câu hỏi không?** Không. Log chỉ ghi mã băm và quyết định (bỏ qua / tra cứu / tra lại).
- **Cấu hình nằm ở đâu?** Chỉ ở màn hình Configuration của backend; extension không giữ bản sao riêng.
- **Bằng chứng với LLM thật?** Có (2026-12-25, LM Studio `qwen-text`): lời chào được bỏ qua tra cứu, câu hỏi về KB được tra cứu, và khi kết quả đầu kém thì LLM viết lại câu hỏi và tìm đúng tài liệu, cả ba đạt 3/3. Việc quyết định tra hay không tra không cần LLM. Chi tiết: `evidence/lmstudio-self-rag-evidence.json`.

## 5. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-472
- `evidence/ac-test-map.md`; `documents/SA4E-125/Langgraph-Module-Reference.md` mục "Self-RAG retrieval gate"
