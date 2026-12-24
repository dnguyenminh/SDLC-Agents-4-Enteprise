# User Guide — Đưa trang web vào KB (web ingest)

> Dành cho: quản trị viên backend và người dùng `mem_ingest_url` · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-478 (Epic SA4E-459)

## 1. Web ingest là gì?

`mem_ingest_url` (hoặc API admin `POST /api/admin/kb/web-ingest`, cần quyền `KB_WRITE`) tải một trang web, chuyển sang markdown và lưu vào KB. Chỉ các tên miền trong **danh sách cho phép** mới được tải. Trang tải về được **giữ chờ duyệt** (quarantine) cho tới khi quản trị viên duyệt, nên chưa tìm thấy ngay.

Mặc định: **TẮT**, danh sách cho phép **rỗng** (mọi URL bị từ chối).

## 2. Bật web ingest — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRag**, kéo xuống các dòng `webIngest…` | Các dòng web ingest |
| 2 | Bấm ô đánh dấu của `webIngestEnabled` | Ô có dấu tích, thông báo `applied, no restart` |
| 3 | Nhập tên miền vào `webIngestAllowlist`, cách nhau bằng dấu phẩy (ví dụ `docs.example.com`) | Thông báo `applied, no restart` |
| 4 | Gọi `mem_ingest_url` với một URL của tên miền đó | `status: INGESTED`, `held: true` |

![Các dòng web ingest trong mục kbRag](diagrams/screenshot-config-kbrag-webingest.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `webIngestEnabled` | Ô đánh dấu | Bật/tắt web ingest |
| `webIngestAllowlist` | Ô chữ (rỗng) | Tên miền được phép; rỗng = từ chối hết |
| `webIngestMaxBytes` | Ô số (2000000) | Kích thước trang tối đa |
| `webIngestTimeoutMs` | Ô số (10000) | Thời gian tải tối đa |
| `webIngestMaxRedirects` | Ô số (3) | Số lần chuyển hướng tối đa |
| `webIngestRetries` | Ô số (2) | Số lần thử lại khi lỗi mạng |
| `webIngestMassInsertMax` | Ô số (20) | Số trang tối đa trong một đợt từ cùng tên miền; vượt thì chặn |
| Recent Changes | Bảng dưới | Lịch sử bật/tắt, ai đổi |

## 3. Các trường hợp bị từ chối (lời gọi thật)

Máy thử tách biệt, 2026-12-24, HEAD `2af48357`:

| Tình huống | Lời gọi | Kết quả thật |
|---|---|---|
| Web ingest đang tắt | `mem_ingest_url` `https://docs.example.com/guide` | `{"status":"DISABLED","entries":0,"reason":"web ingest is disabled (admin config: webIngestEnabled)"}` |
| Đã bật, tên miền không trong danh sách | `https://evil.example.net/page` | `{"status":"DOMAIN_NOT_ALLOWED","entries":0,"reason":"the host is not in the web-ingest allowlist"}` |
| Đã bật, địa chỉ nội bộ | `http://169.254.169.254/latest/meta-data/` | `{"status":"DOMAIN_NOT_ALLOWED","entries":0,…}` |

Không có yêu cầu mạng nào được gửi trong các trường hợp trên. Ngay cả khi tên miền nằm trong danh sách, hệ thống vẫn chặn nếu tên miền trỏ về địa chỉ nội bộ, hoặc chuyển hướng sang tên miền khác.

## 4. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `DISABLED` | `webIngestEnabled` tắt | Bật cờ |
| `DOMAIN_NOT_ALLOWED` | Tên miền không trong `webIngestAllowlist` | Thêm tên miền (chỉ tên miền tin cậy) |
| Báo địa chỉ riêng / không an toàn | Tên miền trỏ về mạng nội bộ | Không hỗ trợ, đây là bảo vệ chống tấn công SSRF |
| Báo quá kích thước hoặc quá thời gian | Trang lớn hơn `webIngestMaxBytes` hoặc chậm hơn `webIngestTimeoutMs` | Tăng giới hạn nếu trang tin cậy |
| Báo kiểu nội dung không hỗ trợ | Trang không phải HTML, markdown hoặc văn bản | Dùng `mem_ingest_file` cho file tải về |
| `INGESTED` nhưng tìm không thấy | Trang đang được giữ chờ duyệt | Quản trị viên duyệt trong hàng quarantine |
| `UNCHANGED` | Trang không đổi so với lần trước | Không cần làm gì |

## 5. FAQ

- **Tải lại cùng một trang có tạo bản trùng không?** Không. Nội dung không đổi trả `UNCHANGED`; nội dung đổi thì thay bản cũ.
- **Khóa bí mật trong trang có bị lưu không?** Không. Được che trước khi lưu.
- **Trang chứa chỉ dẫn tấn công thì sao?** Bị chặn và ghi log kiểm toán.

## 6. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / SECURITY-REVIEW / DPG của SA4E-478
- `evidence/ac-test-map.md`; lời gọi thật: `documents/SA4E-459/evidence/ug-transcripts.md`
