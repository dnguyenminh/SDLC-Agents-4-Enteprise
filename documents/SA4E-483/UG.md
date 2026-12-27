# User Guide — Quản lý Công cụ & Chính sách Bảo mật MCP

> **Dành cho:** Developer sử dụng **VS Code Extension** (`SDLC Agents 4 Enterprise`) và Administrator quản trị **Admin Portal**  
> **Ticket:** SA4E-483 · **Epic:** SA4E-411  
> **Phiên bản:** 1.0 · **Ngày cập nhật:** 2026-12-27

Tài liệu này hướng dẫn bạn cách xem toàn bộ danh mục công cụ và quản lý quyền tự động duyệt trong **VS Code Extension** (`Tools & Approvals`), cũng như cách cấu hình hiển thị, che dữ liệu nhạy cảm và yêu cầu phê duyệt công cụ MCP trên **Admin Portal**.

---

## 1. VS Code Extension — `Tools & Approvals` Manager

Panel **Tools & Approvals** hiển thị tập trung toàn bộ công cụ khả dụng từ 3 nguồn: công cụ cục bộ của extension, công cụ MCP đang chạy trên backend (kèm trạng thái chính sách từ server), và các quyền **Always Allow** đã lưu trong `workspace` hoặc `global`.

> `[SCREENSHOT REQUIRED: headless UI capture outside sandbox]` — Màn hình chính panel **Tools & Approvals** trong VS Code (header, sync pill, toolbar lọc/tìm kiếm, bảng công cụ kèm badge trạng thái).

### 1.1 Mở panel `Tools & Approvals`

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Trong VS Code, mở **Command Palette** (`Ctrl+Shift+P`) hoặc chọn mục tương ứng trong thanh bên **SDLC Agents** | Panel **Tools & Approvals** mở ra ở vùng editor |
| 2 | Đợi chỉ báo đồng bộ ở góc trên bên phải hoàn tất | Hiển thị `● Backend policy synced · HH:mm:ss` (nếu backend khả dụng) hoặc `⚠ Offline — local catalog only` (nếu không kết nối được) |

### 1.2 Các thành phần chính trên màn hình

| Thành phần | Vị trí | Ý nghĩa |
|-----------|--------|---------|
| Tiêu đề & bộ đếm | Góc trên bên trái | `Tools & Approvals (N total · M saved · H hidden)` — tổng số mục, số grant đã lưu, số công cụ đang bị server ẩn |
| Chỉ báo đồng bộ | Góc trên bên phải | `↻ Refreshing policies…` (đang tải), `● Backend policy synced` (đã đồng bộ), `⚠ Offline — local catalog only` (mất kết nối backend) |
| Banner ngoại tuyến | Ngay dưới header (khi mất kết nối) | Thông báo không thể lấy danh sách từ backend; các công cụ cục bộ và quyền đã lưu vẫn hiển thị và thao tác bình thường |
| Ô tìm kiếm | Thanh công cụ (bên trái) | `Filter tool, key, type, or policy…` — lọc trực tiếp theo tên công cụ, khóa grant, loại (`MCP Tool` / `Sandbox`), trạng thái duyệt hoặc badge chính sách |
| Các nút lọc (Filter pills) | Thanh công cụ (giữa) | `All`, `Saved only`, `Workspace`, `Global`, `Hidden by server` |
| Nút `Refresh` | Thanh công cụ (bên phải) | Tải lại danh sách công cụ mới nhất từ backend và đọc lại các grant đã lưu |
| Nút `Clear All` | Thanh công cụ (bên phải, màu đỏ) | Xóa toàn bộ grant đã lưu ở cả `workspace` và `global` (bị vô hiệu hóa khi không có grant nào) |
| Bảng danh mục | Vùng chính | Gồm 5 cột: **Tool / Approval Key**, **Type**, **Approval Status**, **Backend Policy**, **Actions** |

### 1.3 Ý nghĩa các badge trạng thái

**Cột `Approval Status` (trạng thái phê duyệt):**

| Badge | Ý nghĩa |
|-------|---------|
| `Always Allow (workspace)` | Bạn đã lưu quyền tự động cho phép riêng cho workspace hiện tại |
| `Always Allow (global)` | Bạn đã lưu quyền tự động cho phép áp dụng toàn cục |
| `Ask (default)` | Chưa có grant lưu sẵn; hệ thống sẽ hỏi xác nhận khi cần |
| `Prompted (server override)` | Server đặt chính sách bắt buộc hỏi phê duyệt (`Approval: always`), ghi đè grant `Always Allow` đã lưu cục bộ |

**Cột `Backend Policy` (chính sách từ server):**

| Badge | Ý nghĩa |
|-------|---------|
| `Visible` | Công cụ đang được phép hiển thị và gọi bình thường |
| `Hidden` | Công cụ bị Admin ẩn trên server (tên công cụ tô đỏ, không thể gọi thực thi) |
| `Masked: pii-secrets` | Đầu ra của công cụ được tự động che thông tin cá nhân (PII) và khóa bí mật |
| `Masked: strict` | Đầu ra được che ở mức nghiêm ngặt nhất |
| `Approval: always` | Admin yêu cầu luôn hỏi phê duyệt trước khi chạy công cụ |
| `Local only (N/A)` | Mục dạng `Sandbox` chỉ tồn tại cục bộ, không áp dụng chính sách MCP server |
| `Policy unknown` | Chưa lấy được thông tin chính sách từ backend (ví dụ đang ngoại tuyến) |

### 1.4 Các thao tác thường dùng

> `[SCREENSHOT REQUIRED: headless UI capture outside sandbox]` — Hộp thoại xác nhận modal khi nhấn `Clear All` trên panel **Tools & Approvals**.

| Mục tiêu | Thao tác | Kết quả mong đợi |
|----------|----------|------------------|
| Lọc theo nhóm | Nhấn một trong các nút `All`, `Saved only`, `Workspace`, `Global`, `Hidden by server` | Bảng chỉ hiển thị các dòng thuộc nhóm đã chọn; nút đang chọn được tô nổi bật |
| Tìm kiếm nhanh | Gõ từ khóa vào ô `Filter tool, key, type, or policy…` | Bảng cập nhật ngay không phân biệt hoa/thường |
| Đặt lại bộ lọc | Khi không có kết quả khớp, nhấn nút `Reset Filters` | Xóa từ khóa tìm kiếm và quay lại bộ lọc `All` |
| Cập nhật chính sách mới từ server | Nhấn nút `Refresh` | Đồng bộ lại danh sách công cụ và chính sách từ backend; cập nhật thời gian ở chỉ báo đồng bộ |
| Xóa 1 grant đã lưu | Tại dòng có grant (cột `Actions`), nhấn `Remove` | Chỉ xóa đúng khóa trong đúng phạm vi (`workspace` hoặc `global`) của dòng đó; nếu cùng khóa tồn tại ở phạm vi khác thì dòng kia vẫn được giữ nguyên |
| Xóa toàn bộ grant | Nhấn `Clear All` → đọc hộp thoại xác nhận → nhấn `Clear All` (hoặc `Cancel` để hủy) | Xóa toàn bộ grant đã lưu trong cả `workspace` và `global`. **Chính sách trên backend server KHÔNG bị thay đổi** |

> 💡 **Lưu ý:** Khi một công cụ được lưu ở cả `workspace` và `global`, bảng hiển thị **2 dòng riêng biệt** để bạn có thể xóa từng phạm vi độc lập.

---

## 2. Admin Portal — Quản lý Chính sách Công cụ MCP

Trang **MCP Servers** trên **Admin Portal** cho phép Administrator bật/tắt hiển thị (`Show / Hide`), chọn mức che dữ liệu đầu ra (`Masking`), và đặt yêu cầu phê duyệt (`Approval`) cho từng công cụ thuộc mỗi MCP server. Mọi thay đổi được lưu bền vững trên cơ sở dữ liệu và tự động ghi nhật ký audit.

> `[SCREENSHOT REQUIRED: headless UI capture outside sandbox]` — Bảng chính sách công cụ MCP mở rộng bên dưới một server trong **Admin Portal → MCP Servers**.

### 2.1 Mở bảng chính sách công cụ

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Đăng nhập **Admin Portal** bằng tài khoản có quyền quản trị MCP | Màn hình quản trị hiển thị thanh điều hướng bên trái |
| 2 | Chọn mục **MCP Servers** | Danh sách các MCP server hiện có xuất hiện |
| 3 | Mở rộng dòng server cần cấu hình (ví dụ `code-intel`) | Bảng **Tool Name (server / tool)** hiện ra với thanh tóm tắt số lượng (`visible / hidden / masked / approval: always`) và ô `Filter tools...` |

### 2.2 Các thành phần chính trên bảng

| Thành phần | Vị trí | Ý nghĩa |
|-----------|--------|---------|
| Thanh thông tin & tóm tắt | Đầu bảng | Xác nhận chính sách lưu bền vững (được ghi audit mỗi lần thay đổi) và tổng số công cụ đang `visible`, `hidden`, `masked`, `approval: always` |
| Ô `Filter tools...` | Phía trên danh sách | Lọc nhanh công cụ trong server đang mở theo tên |
| Cột `Tool Name (server / tool)` | Cột 1 | Tên đầy đủ `server / tool` và mô tả ngắn (nếu có); tên công cụ bị ẩn hiển thị màu đỏ |
| Cột `Show / Hide` | Cột 2 | Nút chuyển trạng thái `● Visible` (xanh) / `○ Hidden` (đỏ) |
| Cột `Masking` | Cột 3 | Danh sách chọn mức che dữ liệu đầu ra: `none`, `pii-secrets`, `strict` |
| Cột `Approval` | Cột 4 | Danh sách chọn yêu cầu phê duyệt: `default`, `always` |
| Cột `Save / Audit` | Cột 5 | Trạng thái lưu của từng dòng: `— Default policy`, `↻ Saving…`, hoặc `✓ Saved · <người sửa>` kèm thời gian UTC và nhãn `audited` |

### 2.3 Thực hiện thay đổi chính sách

| Thao tác | Cách thực hiện | Kết quả mong đợi |
|----------|----------------|------------------|
| Ẩn / hiện công cụ | Nhấn nút `● Visible` hoặc `○ Hidden` ở cột `Show / Hide` | Dòng chuyển sang `↻ Saving…`, sau đó hiển thị thông báo thành công `Policy saved & audited: <server> / <tool>`. Công cụ bị ẩn sẽ không còn xuất hiện trong kết quả khám phá thông thường và bị chặn khi gọi |
| Đổi mức che dữ liệu | Chọn giá trị ở cột `Masking`: `none` (không che), `pii-secrets` (che PII & khóa bí mật), hoặc `strict` (che nghiêm ngặt) | Chính sách được lưu ngay và áp dụng cho các lần gọi công cụ tiếp theo |
| Đặt yêu cầu phê duyệt | Chọn giá trị ở cột `Approval`: `default` (theo mặc định) hoặc `always` (luôn hỏi người dùng) | Khi VS Code Extension nhấn `Refresh`, công cụ hiển thị badge `Approval: always` và chuyển trạng thái thành `Prompted (server override)` |
| Kiểm tra trạng thái audit | Quan sát cột `Save / Audit` tại dòng vừa sửa | Hiển thị `✓ Saved · <tên admin>` kèm mốc thời gian `YYYY-MM-DD HH:mm UTC · audited` |

> ⚠️ **Khi lưu thất bại:** Nếu bạn không đủ quyền hoặc gặp lỗi kết nối, hệ thống hiển thị thông báo lỗi màu đỏ ở góc dưới bên phải kèm ghi chú *"Reverted control to previous persisted value."* và tự động khôi phục lại giá trị đã lưu trước đó.

> `[SCREENSHOT REQUIRED: headless UI capture outside sandbox]` — Thông báo toast xác nhận lưu thành công (`Policy saved & audited`) và cột `Save / Audit` sau khi thay đổi chính sách.

---

## 3. Xử lý sự cố (Troubleshooting)

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|-----------|------------------------|-----------|
| VS Code hiện `⚠ Offline — local catalog only` | Backend server chưa chạy, mất mạng, hoặc phiên đăng nhập hết hạn | Kiểm tra kết nối/đăng nhập backend, sau đó nhấn `Refresh`. Trong lúc chờ, các công cụ cục bộ và grant đã lưu vẫn dùng được bình thường |
| Panel hiện `No saved tool approvals yet.` | Bạn chưa từng lưu quyền `Always Allow` nào (hoặc đang lọc `Saved only` khi chưa có grant) | Chuyển sang bộ lọc `All` để xem toàn bộ danh mục công cụ; nút `Clear All` sẽ tự bật lại khi có ít nhất 1 grant |
| Panel hiện `No tools match the current filter.` | Từ khóa tìm kiếm hoặc filter pill đang quá hẹp | Nhấn nút `Reset Filters` để xóa bộ lọc |
| Công cụ có grant `Always Allow` nhưng vẫn hỏi xác nhận | Admin đã đặt `Approval: always` trên server | Đây là hành vi bảo mật dự kiến (cột `Approval Status` hiển thị `Prompted (server override)`). Liên hệ Admin nếu cần đổi chính sách |
| Công cụ không còn chạy được và báo bị từ chối | Admin đã chuyển công cụ sang `○ Hidden` hoặc tài khoản chưa được cấp quyền | Kiểm tra bộ lọc `Hidden by server` trong `Tools & Approvals`; liên hệ Admin nếu cần mở lại |
| Admin đổi công cụ nhưng báo lỗi & tự quay về giá trị cũ | Tài khoản không có quyền quản trị MCP server đó, hoặc lỗi mạng/server | Kiểm tra quyền quản trị MCP của tài khoản và thử lại |

---

## 4. Câu hỏi thường gặp (FAQ)

**1. Nhấn `Clear All` trong VS Code có làm thay đổi chính sách trên Admin Portal không?**  
Không. `Clear All` chỉ xóa các quyền `Always Allow` đã lưu cục bộ trên máy bạn (`workspace` và `global`). Mọi chính sách `Show / Hide`, `Masking`, và `Approval` do Admin đặt trên server đều giữ nguyên.

**2. Tôi có thể xóa grant ở `workspace` mà giữ nguyên grant ở `global` không?**  
Có. Hai phạm vi hiển thị thành hai dòng riêng biệt trong bảng `Tools & Approvals`; nhấn `Remove` ở dòng nào chỉ xóa đúng phạm vi của dòng đó.

**3. Sau khi Admin đổi chính sách, bao lâu thì VS Code Extension cập nhật?**  
Chính sách được áp dụng ngay trên backend khi gọi công cụ. Trong panel `Tools & Approvals`, nhấn nút `Refresh` để thấy các badge mới ngay lập tức.

**4. Vì sao một số công cụ đọc dữ liệu đã ở chế độ `pii-secrets` ngay cả khi Admin chưa chỉnh tay?**  
Để bảo vệ an toàn mặc định, các công cụ đọc dữ liệu (như tìm kiếm/đọc KB, code hoặc Jira) mặc định áp dụng mức che `pii-secrets` cho đến khi Admin thay đổi tường minh trên Admin Portal.

**5. Nút `Clear All` bị mờ không bấm được là do đâu?**  
Nút chỉ bật khi bạn có ít nhất 1 grant đã lưu (`M saved > 0`). Khi chưa có grant nào, nút tự động vô hiệu hóa để tránh thao tác thừa.
