# User Guide — Tìm kiếm hybrid trong Knowledge Base
> Dành cho: quản trị viên backend và người dùng `mem_search` · Phiên bản: 3.0 (2026-12-25) · UAT: chưa chạy · Ticket: SA4E-461 (Epic SA4E-459)

## 1. Tìm kiếm hybrid là gì?
`mem_search` tìm theo ba cách cùng lúc: theo từ khóa, theo nghĩa (vector) và theo quan hệ giữa các mục (graph), rồi trộn kết quả lại. Câu hỏi diễn đạt khác chữ trong tài liệu vẫn tìm ra đúng mục.

Mặc định: **BẬT**. Bạn không cần làm gì để dùng. Muốn quay về tìm theo từ khóa như trước, tắt cờ `hybridSearchEnabled` (mục 3 hoặc 4). Đổi cờ không cần khởi động lại.

Nếu máy chưa cài kho chunk của KB, `mem_search` vẫn trả kết quả bằng cách tìm theo từ khóa, kèm dòng cảnh báo ở đầu (mục 2).

## 2. Kết quả bạn sẽ thấy
Ví dụ thật (máy thử tách biệt, HEAD `dab57327`, chi tiết ở `documents/SA4E-461/TEST-REPORT.md`, phần addendum SA4E-461-R3):

| Tình huống | Bạn thấy |
|---|---|
| Cờ bật, máy đã cài kho chunk | Kết quả hybrid, mỗi đoạn có nhãn nguồn (file, chunk). Có `degraded: true` khi phần tìm theo nghĩa tạm lỗi; khi đó chỉ dùng từ khóa + graph |
| Cờ bật, máy chưa cài kho chunk | Kết quả tìm theo từ khóa, dòng đầu là `WARNING [HYBRID_CHUNK_SCHEMA_MISSING] ... npm run kb:chunk:migrate:apply` |
| Cờ tắt | Kết quả tìm theo từ khóa như trước, không có cảnh báo |

## 3. Tắt hoặc bật lại bằng màn hình Configuration
### Bước 1. Đăng nhập trang admin
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở `/admin` của backend đang chạy | Hiện màn hình **Admin Portal** |
| 2 | Nhập Username, Password rồi bấm **Login** (hoặc dùng nút Sign in with Microsoft / GitHub / Google) | Thanh menu bên trái hiện ra |

![Màn hình đăng nhập Admin Portal](diagrams/screenshot-admin-login.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| Username, Password | Giữa màn hình | Tài khoản quản trị |
| Login | Dưới hai ô nhập | Đăng nhập bằng tài khoản |
| Sign in with ... | Ba nút dưới cùng | Đăng nhập bằng tài khoản ngoài |

### Bước 2. Đổi cờ
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm **Configuration** | Trang Configuration mở, có hàng nút chọn nhóm |
| 2 | Bấm nút **kbRag** | Bảng kbRag hiện, dòng đầu là `hybridSearchEnabled`, ô đánh dấu có dấu tích (bật), `source: default` |
| 3 | Bỏ dấu tích ô của `hybridSearchEnabled` | Thông báo `✓ hybridSearchEnabled = false (applied, no restart)`, nhãn đổi thành `source: admin` |
| 4 | Gọi lại `mem_search` | Lần gọi tiếp theo tìm theo từ khóa, không cần khởi động lại |
| 5 | Muốn bật lại: đánh dấu ô lần nữa | Thông báo `hybridSearchEnabled = true (applied, no restart)` |

[SCREENSHOT REQUIRED: màn hình Configuration → kbRag cần đăng nhập admin; phiên chụp không có thông tin đăng nhập quản trị nên chưa chụp được từ bản build hiện tại. Các ảnh cũ trong `diagrams/` chụp khi cờ còn mặc định tắt nên không dùng ở đây. Đã báo SM.]

| Thành phần (mô tả bằng chữ) | Vị trí | Ý nghĩa |
|---|---|---|
| `hybridSearchEnabled` | Dòng đầu bảng kbRag | Cờ bật/tắt tìm kiếm hybrid |
| Ô đánh dấu | Cột Value | Có dấu tích = bật, trống = tắt |
| `source: default / admin / env` | Cạnh ô đánh dấu | Giá trị lấy từ mặc định, từ màn hình này, hoặc từ biến môi trường (bị khóa) |

### Bước 3. Xem lịch sử thay đổi
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm nút **kbRagStatus** | Bảng trạng thái chỉ đọc và bảng **Recent Changes** |
| 2 | Đọc Recent Changes | Mỗi lần đổi có thời gian, khóa, giá trị cũ, giá trị mới, người đổi |

## 4. Tắt hoặc bật bằng biến môi trường
Quản trị hệ thống đặt `KB_HYBRID_SEARCH_ENABLED=0` (hoặc `false`) khi chạy backend để tắt, `1` (hoặc `true`) để bật. Biến môi trường thắng giá trị trên màn hình. Khi đó dòng trên màn hình hiện `source: env` và bị khóa: màn hình từ chối thay đổi với lỗi `LOCKED_BY_ENV`. Muốn chỉnh lại trên màn hình, bỏ biến này rồi khởi động lại backend. Giá trị không hợp lệ bị bỏ qua và hệ thống ghi cảnh báo.

## 5. Xử lý sự cố
| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Kết quả có dòng `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]` | Máy chưa cài kho chunk của KB; hệ thống đang tìm theo từ khóa | Vẫn dùng được. Nhờ quản trị chạy `npm run kb:chunk:migrate:apply` để có hybrid đầy đủ |
| Kết quả có `degraded: true` | Phần tìm theo nghĩa tạm lỗi, hệ thống chỉ dùng từ khóa + graph | Vẫn dùng được; báo quản trị kiểm tra mô hình embedding |
| Bỏ dấu tích không đổi, có thông báo đỏ | Cờ bị biến môi trường khóa (`source: env`) | Bỏ `KB_HYBRID_SEARCH_ENABLED` rồi khởi động lại backend |
| Thông báo đỏ về quyền | Tài khoản thiếu quyền `CONFIG_EDIT` hoặc đang ở chế độ chỉ đọc | Nhờ quản trị cấp quyền |
| `mem_search` trả `PROJECT_CONTEXT_REQUIRED` | Lời gọi không có dự án | Gọi từ phiên đã chọn dự án (header `X-Project-Id`) |

## 6. FAQ
- **Mặc định là gì?** Bật. Máy chưa cài kho chunk tự rơi về tìm theo từ khóa kèm cảnh báo.
- **Đổi cờ có cần khởi động lại không?** Không. Lần tìm kiếm kế tiếp dùng giá trị mới.
- **Tắt cờ có mất dữ liệu không?** Không. Chỉ đổi cách tìm.
- **Ai thấy dữ liệu của ai?** Hybrid giữ nguyên phân quyền: người dùng khác trong cùng dự án không thấy mục USER của bạn, mục đang bị giữ (quarantine) không bao giờ hiện ra.

## 7. Tài liệu liên quan
- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT của SA4E-461 (sơ đồ kiến trúc nằm trong TDD)
- `OPEN-DECISION-HYBRID-FLAG.md`
