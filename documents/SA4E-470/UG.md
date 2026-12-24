# User Guide — Tìm kiếm tự sửa (CRAG): "không đủ dữ liệu" thay vì đoán

> Dành cho: quản trị viên backend và người dùng `mem_search` · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-470 (Epic SA4E-459)

## 1. CRAG là gì?

Khi bật, `mem_search` chấm điểm kết quả tìm được. Nếu điểm thấp, nó viết lại câu hỏi và thử lại, rồi thử thêm nguồn khác (mã nguồn, graph của KB). Nếu vẫn không đủ, nó trả lời **"không đủ dữ liệu"** kèm lý do và danh sách nguồn đã thử, thay vì đưa ra kết quả không liên quan.

Mặc định: **TẮT**.

## 2. Bật CRAG — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRag** | Bảng kbRag hiện |
| 2 | Bấm ô đánh dấu của `cragEnabled` | Ô có dấu tích, thông báo `applied, no restart` |
| 3 | Gọi `mem_search` với một câu hỏi | Kết quả có thêm khối `crag` (trạng thái, điểm, nguồn đã thử) |

![Các dòng CRAG trong mục kbRag](diagrams/screenshot-config-kbrag-crag.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `cragEnabled` | Dòng có ô đánh dấu | Bật/tắt CRAG |
| `cragThreshold` | Ô số (0.35) | Điểm tối thiểu để chấp nhận kết quả |
| `cragMaxRounds` | Ô số (2) | Số lần viết lại câu hỏi tối đa |
| `cragTokenBudget` | Ô số (1200) | Giới hạn token cho các lần thử lại |

## 3. Kết quả khi câu hỏi nằm ngoài KB

Ví dụ thật (máy thử tách biệt, 2026-12-24, HEAD `2af48357`):

| Bước | Thao tác | Kết quả thật |
|---|---|---|
| 1 | `mem_search` "giá vé máy bay Hà Nội đi Đà Nẵng tháng sau" | `không đủ dữ liệu for "giá vé máy bay Hà Nội đi Đà Nẵng tháng sau"` |
| 2 | Đọc dòng tiếp theo | `Sources tried: kb_semantic, search_symbols, kb_graph_query` |

Khi tìm kiếm hybrid đang bật, kết quả có dạng JSON với `crag.status = "insufficient"`, `crag.label = "không đủ dữ liệu"`, `crag.reason` (vì sao: điểm tốt nhất so với ngưỡng) và `crag.trace` (từng bước đã thử).

## 4. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Câu hỏi có trong KB vẫn ra "không đủ dữ liệu" | `cragThreshold` quá cao so với điểm của KB | Giảm `cragThreshold` (ví dụ 0.30) và thử lại |
| Tìm kiếm chậm hơn | CRAG đang viết lại câu hỏi và thử nhiều nguồn | Giảm `cragMaxRounds` hoặc `cragTokenBudget` |
| Nhận mã lỗi (ví dụ `HYBRID_ALL_LEGS_FAILED`, `INVALID_FILTER`) thay vì "không đủ dữ liệu" | Lỗi thật của tìm kiếm hoặc bộ lọc sai, CRAG không che lỗi | Sửa bộ lọc; báo quản trị nếu lỗi hệ thống |
| Có lọc theo type/tier mà không thấy nguồn dự phòng | Tìm kiếm có bộ lọc không dùng nguồn khác (giữ đúng phạm vi bạn chọn) | Bỏ bộ lọc nếu muốn tìm rộng hơn |

## 5. FAQ

- **CRAG có đọc dữ liệu dự án khác không?** Không. Mọi nguồn dự phòng đều giới hạn trong dự án của bạn.
- **CRAG có tự bịa câu trả lời không?** Không. Khi thiếu dữ liệu, kết quả rỗng và nhãn "không đủ dữ liệu".
- **Tắt CRAG thì sao?** `mem_search` hoạt động như trước.

## 6. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-470
- Đo đạc: `evidence/crag-eval.md`; lời gọi thật: `documents/SA4E-459/evidence/ug-transcripts.md`
