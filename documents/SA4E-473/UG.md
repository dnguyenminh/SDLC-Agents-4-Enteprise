# User Guide — Đưa sơ đồ, ảnh và file Office vào KB (multimodal)

> Dành cho: người dùng `mem_ingest_file` và quản trị viên backend · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-473 (Epic SA4E-459)

## 1. Tính năng này làm gì?

`mem_ingest_file` nhận thêm sơ đồ draw.io, file Word/PowerPoint/Excel, ảnh (PNG, JPG) và PDF scan. Hệ thống rút nội dung chữ ra rồi lưu vào KB như một tài liệu bình thường:

- **draw.io**: đọc trực tiếp các hình, nhãn và mũi tên trong file, không cần mô hình.
- **Word / PowerPoint / Excel**: chuyển sang văn bản bằng công cụ chuyển đổi đã cấu hình.
- **Ảnh và PDF scan**: chạy OCR trước; nếu OCR không ra chữ thì nhờ mô hình đọc ảnh (VLM) của LLM đã cấu hình.

Mỗi mục ghi rõ nguồn và cách rút nội dung (`extractionMethod`). Khi không rút được chữ, hệ thống báo lỗi rõ ràng và **không tạo mục nào**.

## 2. Đưa một sơ đồ draw.io vào KB

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Đặt file `.drawio` trong workspace | — |
| 2 | Gọi `mem_ingest_file` với `file_path` của file | `{"status":"ingested","entries":1,"file":"architecture.drawio"}` |
| 3 | Tìm theo tên một hình trong sơ đồ bằng `mem_search` | Mục vừa tạo xuất hiện |

Kết quả ở bước 2 là lời gọi thật trên máy thử tách biệt (2026-12-24, HEAD `2af48357`, file `architecture.drawio` của dự án).

## 3. Kiểm tra OCR/VLM đã sẵn sàng chưa

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRagStatus** | Bảng trạng thái chỉ đọc |
| 2 | Đọc dòng `ocrProviderStatus` | `ready` = có công cụ OCR hoặc LLM đọc ảnh; `not_configured` = chưa có |

![Bảng kbRagStatus khi đã cấu hình LLM đọc ảnh: ocrProviderStatus = ready](diagrams/screenshot-config-kbragstatus-ocr-ready.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `ocrProviderStatus` | Dòng thứ ba | Ảnh và PDF scan có xử lý được không |

## 4. Giới hạn có thể chỉnh

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Configuration → nút **kbRag**, kéo xuống các dòng `multimodal…` | Bốn dòng cấu hình |
| 2 | Sửa ô số rồi rời ô | Thông báo `applied, no restart` |

![Các dòng multimodal trong mục kbRag](diagrams/screenshot-config-kbrag-multimodal.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `multimodalMaxBytes` | Ô số (20000000) | Kích thước file tối đa (byte) |
| `multimodalConvertTimeoutMs` | Ô số (30000) | Thời gian chuyển đổi tối đa |
| `multimodalOcrMinChars` | Ô số (20) | OCR ra ít chữ hơn mức này thì chuyển sang VLM |
| `multimodalVlmEnabled` | Ô đánh dấu (bật) | Cho phép dùng VLM khi OCR không đủ |

## 5. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Lỗi `OCR_VLM_NOT_CONFIGURED`, 0 mục | Máy không có OCR và chưa cấu hình LLM đọc ảnh | Cài `tesseract` hoặc cấu hình LLM có khả năng đọc ảnh trong mục llm |
| Lỗi `EXTRACTION_EMPTY` | File không có chữ đọc được (ảnh trống, PDF scan mờ) | Dùng bản rõ hơn |
| Lỗi `FILE_TOO_LARGE` | File lớn hơn `multimodalMaxBytes` | Tăng giới hạn hoặc tách file |
| Lỗi `CONVERT_TIMEOUT` | Chuyển đổi quá `multimodalConvertTimeoutMs` | Tăng giới hạn |
| Lỗi `UNSUPPORTED_TYPE` hoặc `INVALID_DRAWIO` | Định dạng không hỗ trợ hoặc file draw.io hỏng | Mở lại bằng draw.io và lưu lại |
| Mục bị giữ, không tìm thấy | Nội dung có dấu hiệu tấn công (ví dụ chỉ dẫn "ignore previous instructions") | Quản trị kiểm tra trong hàng quarantine |

## 6. FAQ

- **Nội dung bí mật trong file có bị lưu không?** Không. Khóa, mật khẩu, email được che trước khi lưu, như với mọi tài liệu khác.
- **VLM có tự bịa nội dung ảnh không?** Khi VLM không trả gì, hệ thống từ chối (0 mục), không tạo nội dung giả.
- **Bằng chứng với VLM thật?** Có (2026-12-25): LLM cục bộ LM Studio, mô hình `qwen-vl`. Một ảnh PNG và một PDF scan thật đều được đọc đúng "Invoice number 2026-0042 / Total amount 1500000 VND / Approved by Finance department" trong 3/3 lần, mục KB ghi cách rút là `vlm`. Với PDF scan, hệ thống đọc tối đa 3 trang đầu. Chi tiết: `evidence/lmstudio-vlm-evidence.json`.

## 7. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-473
- `evidence/ac-test-map.md`; lời gọi thật: `documents/SA4E-459/evidence/ug-transcripts.md`
