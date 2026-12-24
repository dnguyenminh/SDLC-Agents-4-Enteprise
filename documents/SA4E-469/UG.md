# User Guide — Sắp xếp lại kết quả KB bằng reranker

> Dành cho: quản trị viên backend · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-469 (Epic SA4E-459)

## 1. Reranker là gì?

Reranker đọc lại 50 kết quả đầu của tìm kiếm hybrid, chấm điểm từng kết quả so với câu hỏi và giữ 10 kết quả khớp nhất lên đầu. Trên bộ 32 câu hỏi tiếng Việt diễn đạt khác chữ, chất lượng xếp hạng (NDCG@10) tăng từ 0,843 lên 0,967 (+14,7 %), không mất kết quả đúng nào.

Reranker chỉ chạy khi **cả hai** cờ `hybridSearchEnabled` và `rerankerEnabled` đều bật. Mặc định: **TẮT**.

## 2. Bật reranker — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRag** | Bảng kbRag hiện |
| 2 | Bật `hybridSearchEnabled` (xem UG SA4E-461) | Thông báo `applied, no restart` |
| 3 | Bấm ô đánh dấu của `rerankerEnabled` | Ô có dấu tích, nhãn `source: admin`, thông báo `applied, no restart` |
| 4 | Gọi `mem_search` | Kết quả có thêm trường `rerankScore` và khối `rerank` (số ứng viên, thời gian) |

![Các dòng reranker trong mục kbRag](diagrams/screenshot-config-kbrag-reranker.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `rerankerEnabled` | Dòng thứ hai | Bật/tắt reranker |
| `rerankerModelId` | Ô chữ, có nhãn **Yes** ở cột Restart | Tên mô hình. Đổi giá trị này cần khởi động lại backend |
| `rerankerTopIn` / `rerankerTopOut` | Ô số | Số kết quả đưa vào (50) và giữ lại (10) |
| `rerankerTimeoutMs` | Ô số (3000) | Quá thời gian này thì trả thứ tự cũ, kèm cảnh báo |
| `rerankerCacheTtlSec` | Ô số (300) | Thời gian nhớ kết quả của cùng một câu hỏi |

## 3. Kiểm tra mô hình đã có sẵn chưa

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm nút **kbRagStatus** | Bảng trạng thái chỉ đọc |
| 2 | Đọc dòng `rerankerModelPresent` | `true` = mô hình có trong thư mục cache của workspace |

![Bảng kbRagStatus](diagrams/screenshot-config-kbrag-status.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `rerankerModelPresent` | Dòng đầu | Mô hình reranker có trong cache hay không |

Ảnh trên chụp từ máy thử tách biệt có thư mục workspace tạm, nên giá trị là `false`. Trong workspace của dự án, mô hình `onnx-community/bge-reranker-v2-m3-ONNX` đã nằm trong `.code-intel/models-cache` (khoảng 544 MB, mã băm ở `evidence/model-manifest.json`). Máy production cần tải mô hình này một lần (xem `user-actions.md`).

## 4. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Bật `rerankerEnabled` nhưng kết quả không có `rerankScore` | `hybridSearchEnabled` đang tắt | Bật cả hai cờ |
| Kết quả có cảnh báo reranker, thứ tự giống lúc tắt | Thiếu mô hình, mô hình lỗi hoặc quá `rerankerTimeoutMs` | Kiểm tra `rerankerModelPresent`; tăng `rerankerTimeoutMs` nếu máy chậm |
| Đổi `rerankerModelId` mà không thấy khác | Giá trị này chỉ có hiệu lực sau khi khởi động lại | Khởi động lại backend |
| Tìm kiếm chậm hơn khoảng 1–2 giây | Reranker chạy trên CPU | Giảm `rerankerTopIn` hoặc tắt reranker |

## 5. FAQ

- **Có gửi dữ liệu ra ngoài không?** Không. Mô hình chạy trên máy backend, không cần mạng.
- **Vì sao không dùng mô hình MiniLM ghi trong ticket?** MiniLM chỉ hiểu tiếng Anh và làm giảm chất lượng trên câu hỏi tiếng Việt (−3,2 %). Mô hình đa ngôn ngữ bge-reranker-v2-m3 đạt +14,7 %.
- **Log có chứa câu hỏi của tôi không?** Không. Log chỉ ghi mã băm của câu hỏi và điểm số.

## 6. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-469
- Đo đạc: `evidence/rerank-eval.md`
