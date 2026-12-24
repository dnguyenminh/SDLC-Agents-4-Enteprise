# User Guide — Graph liên kết tài liệu trong KB (doc-graph)

> Dành cho: quản trị viên backend · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-471 (Epic SA4E-459)

## 1. Doc-graph là gì?

Mỗi khi bạn đưa một mục vào KB, hệ thống tự nối nó với các mục liên quan: cùng mã ticket (ví dụ SA4E-461), cùng tên lớp, cùng đường dẫn file, hoặc mục cha/con. Khi tìm kiếm hybrid bật, `mem_search` đi theo các liên kết này (mặc định 2 bước) để mang thêm các mục liên quan, ví dụ "mọi tài liệu liên quan tới quyết định Y". Sửa hoặc xóa một mục thì liên kết của nó được cập nhật hoặc xóa theo.

Mặc định: **TẮT** (`docGraphEnabled`).

## 2. Bật doc-graph — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRag** | Bảng kbRag hiện |
| 2 | Bật `hybridSearchEnabled` (UG SA4E-461) | Thông báo `applied, no restart` |
| 3 | Bấm ô đánh dấu của `docGraphEnabled` | Ô có dấu tích, thông báo `applied, no restart` |
| 4 | Gọi `mem_search` về một ticket hoặc quyết định | Kết quả có thêm các mục liên quan qua graph (`matchType`/`contributing` có `graph`) |

![Các dòng doc-graph trong mục kbRag](diagrams/screenshot-config-kbrag-docgraph.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `docGraphEnabled` | Dòng có ô đánh dấu | Bật/tắt việc đi theo liên kết |
| `docGraphMaxDepth` | Ô số (2) | Số bước đi theo liên kết, tối đa 3 |
| `docGraphNodeCap` | Ô số (200) | Số mục tối đa lấy qua graph; vượt thì dừng và ghi cảnh báo |

## 3. Kiểm tra số liên kết hiện có

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm nút **kbRagStatus** | Bảng trạng thái chỉ đọc |
| 2 | Đọc dòng `docGraphEdgeCount` | Số liên kết đang có trong KB |

![Bảng kbRagStatus](diagrams/screenshot-config-kbrag-status.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `docGraphEdgeCount` | Dòng thứ hai | Số liên kết. Ảnh chụp từ máy thử mới nên là 0 |

## 4. Tạo liên kết cho dữ liệu cũ (quản trị hệ thống)

Các mục đã có từ trước cần chạy một lần lệnh tạo liên kết. Lệnh có hai chế độ: xem trước (không ghi) và áp dụng.

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `cd backend; npm run kb:docgraph:backfill:plan` | Báo cáo số liên kết sẽ tạo, `edgesInserted: 0` |
| 2 | Sao lưu database, rồi `npm run kb:docgraph:backfill:apply` với các biến cho phép ghi | Báo cáo `edgesInserted` > 0 và số theo từng loại |
| 3 | Chạy lại lệnh apply | `edgesInserted: 0` (chạy lại không tạo trùng) |

Kết quả thật trên UAT (schema tách biệt, 2026-12-24): lần 1 tạo 11 liên kết (ticket-ref 5, belongs-to 2, class-name-ref 2, file-path-ref 2); lần 2 tạo 0, bảng vẫn 11.

## 5. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `docGraphEdgeCount` là 0 sau khi đã có dữ liệu | Dữ liệu cũ chưa được tạo liên kết | Chạy bước 4 |
| Lệnh apply báo bị từ chối | Thiếu biến cho phép ghi hoặc xác nhận đã sao lưu | Sao lưu, đặt biến theo DPG rồi chạy lại |
| Lệnh báo `KB_DOCGRAPH_SCHEMA_MISSING` | Database chưa có bảng graph của KB | Chạy migration theo DPG |
| Tìm kiếm trả ít mục liên quan hơn mong đợi, log có cảnh báo giới hạn | Vượt `docGraphNodeCap` | Tăng `docGraphNodeCap` hoặc giảm `docGraphMaxDepth` |

## 6. FAQ

- **Liên kết có vượt ra ngoài dự án không?** Không. Graph chỉ đi trong dự án của bạn.
- **Xóa một mục thì sao?** Mọi liên kết vào và ra của mục đó bị xóa cùng lúc.
- **Tắt `docGraphEnabled` có xóa liên kết không?** Không. Chỉ ngừng dùng chúng khi tìm kiếm.

## 7. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-471
- Bằng chứng: `evidence/doc-graph-evidence.md`, `evidence/backfill-*.report.json`
