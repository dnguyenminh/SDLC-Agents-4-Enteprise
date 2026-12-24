# User Guide — Tìm kiếm hybrid trong Knowledge Base

> Dành cho: quản trị viên backend và người dùng `mem_search` · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-461 (Epic SA4E-459)

## 1. Tìm kiếm hybrid là gì?

Khi bật, `mem_search` tìm theo ba cách cùng lúc: theo từ khóa, theo nghĩa (vector) và theo quan hệ giữa các mục (graph), rồi trộn kết quả lại. Câu hỏi diễn đạt khác chữ trong tài liệu vẫn tìm ra đúng mục. Khi tắt, `mem_search` chỉ tìm theo từ khóa như trước.

Mặc định: **TẮT**. Bạn bật hoặc tắt trong màn hình Configuration của backend, không cần khởi động lại.

## 2. Bật tìm kiếm hybrid — từng bước

### Bước 1. Mở mục kbRag trong màn hình Configuration

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Đăng nhập trang admin của backend (`/admin`) | Thanh menu bên trái hiện ra |
| 2 | Bấm **Configuration** | Trang Configuration mở, có hàng nút chọn nhóm |
| 3 | Bấm nút **kbRag** | Bảng kbRag hiện, dòng đầu là `hybridSearchEnabled` |

![Mục kbRag, cờ hybridSearchEnabled đang tắt](diagrams/screenshot-config-kbrag-hybrid.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `hybridSearchEnabled` | Dòng đầu bảng kbRag | Cờ bật/tắt tìm kiếm hybrid |
| Ô đánh dấu | Cột Value | Có dấu tích = bật, trống = tắt |
| `source: default` | Cạnh ô đánh dấu | Giá trị đang lấy từ đâu: `default` (mặc định), `admin` (đã đổi trên màn hình này), `env` (biến môi trường, khóa không sửa được) |
| Cột Restart | Bên phải | Trống = đổi có hiệu lực ngay. `Yes` = cần khởi động lại (chỉ `rerankerModelId`) |

### Bước 2. Bật cờ

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm vào ô đánh dấu của `hybridSearchEnabled` | Ô có dấu tích, nhãn đổi thành `source: admin` |
| 2 | Xem thông báo góc dưới phải | `✓ hybridSearchEnabled = true (applied, no restart)` |
| 3 | Gọi lại `mem_search` | Lần gọi tiếp theo đi theo đường hybrid, không cần restart |

![Đã bật cờ, thông báo applied, no restart](diagrams/screenshot-config-kbrag-hybrid-on.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| Ô đánh dấu có tích | Dòng `hybridSearchEnabled` | Cờ đang bật |
| `source: admin` | Cạnh ô đánh dấu | Giá trị do quản trị viên đặt trên màn hình |
| Thông báo xanh | Góc dưới phải | Thay đổi đã lưu và có hiệu lực ngay |

### Bước 3. Xem lịch sử thay đổi

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm nút **kbRagStatus** | Bảng trạng thái chỉ đọc và bảng **Recent Changes** |
| 2 | Đọc bảng Recent Changes | Mỗi lần đổi có thời gian, khóa, giá trị cũ, giá trị mới, người đổi |

![Trạng thái kbRag và lịch sử thay đổi](diagrams/screenshot-config-kbrag-status.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `rerankerModelPresent`, `docGraphEdgeCount`, `ocrProviderStatus` | Bảng kbRagStatus | Trạng thái chỉ đọc của các tính năng KB (không sửa được) |
| Recent Changes | Bảng dưới | Ai đổi cờ nào, lúc nào, từ giá trị nào sang giá trị nào |

## 3. Kết quả khi tìm kiếm

Ví dụ thật (máy thử tách biệt, 2026-12-24, HEAD `2af48357`, chi tiết ở `documents/SA4E-459/evidence/ug-transcripts.md`):

| Trạng thái cờ | Lệnh | Kết quả thật |
|---|---|---|
| Tắt | `mem_search` "HNSW vector KB" | `Found 1 results: [DECISION] Quyết định: dùng pgvector HNSW cho kho vector KB …` |
| Bật, máy chưa cài kho chunk | cùng lệnh | Lỗi `HYBRID_CHUNK_SCHEMA_MISSING` kèm hướng dẫn cài kho chunk hoặc tắt cờ |

Trên máy đã cài kho chunk (UAT/production sau migration 010/020), kết quả hybrid có thêm nhãn nguồn của từng đoạn (file, chunk) và cờ `degraded` khi phần tìm theo nghĩa tạm lỗi.

## 4. Đặt cờ bằng biến môi trường

Quản trị hệ thống có thể đặt `KB_HYBRID_SEARCH_ENABLED=1` (hoặc `true`, `0`, `false`) khi chạy backend. Khi đó dòng trên màn hình hiện `source: env` và bị khóa: màn hình từ chối thay đổi với lỗi `LOCKED_BY_ENV`. Bỏ biến môi trường rồi khởi động lại để chỉnh lại trên màn hình.

## 5. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Bấm ô đánh dấu không đổi, có thông báo đỏ | Cờ đang bị biến môi trường khóa (`source: env`) | Bỏ `KB_HYBRID_SEARCH_ENABLED` khỏi môi trường chạy backend rồi khởi động lại |
| `mem_search` trả lỗi `HYBRID_CHUNK_SCHEMA_MISSING` | Máy chưa cài kho chunk của KB | Nhờ quản trị chạy `npm run kb:chunk:migrate:apply`, hoặc tắt cờ |
| Kết quả có `degraded: true` | Phần tìm theo nghĩa tạm lỗi, hệ thống chỉ dùng từ khóa + graph | Vẫn dùng được; báo quản trị kiểm tra mô hình embedding |
| `mem_search` trả `PROJECT_CONTEXT_REQUIRED` | Lời gọi không có dự án | Gọi từ phiên đã chọn dự án (header `X-Project-Id`) |
| Bấm ô đánh dấu thì hiện thông báo đỏ về quyền | Tài khoản thiếu quyền `CONFIG_EDIT` (hoặc đang ở chế độ chỉ đọc) | Nhờ quản trị cấp quyền trong RBAC |

## 6. FAQ

- **Vì sao mặc định tắt?** Bật mặc định làm đổi kết quả của bốn bộ test hành vi `mem_search` đang dùng (kết quả rỗng tường minh, scope/pending, SA4E-331, worker findings). Chi tiết: `OPEN-DECISION-HYBRID-FLAG.md`.
- **Đổi cờ có cần khởi động lại không?** Không. Lần tìm kiếm kế tiếp dùng giá trị mới.
- **Ai thấy dữ liệu của ai?** Hybrid giữ nguyên phân quyền: người dùng khác trong cùng dự án không thấy mục USER của bạn, mục đang bị giữ (quarantine) không bao giờ hiện ra.
- **Tắt cờ có mất dữ liệu không?** Không. Chỉ đổi cách tìm.

## 7. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-461 (sơ đồ kiến trúc nằm trong TDD)
- `OPEN-DECISION-HYBRID-FLAG.md`, `evidence/hybrid-default-gate.md`
- Bằng chứng lời gọi thật: `documents/SA4E-459/evidence/ug-transcripts.md`
