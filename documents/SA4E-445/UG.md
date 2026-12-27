# User Guide — SDLC Agents 4 Enterprise

> **Dành cho:** Developer dùng extension **SDLC Agents 4 Enterprise** trong VS Code / Kiro và Admin dùng **Migrations Console**  
> **Phiên bản:** 1.56.0 · **Branch:** `SA4E-445` (`HEAD = b7e0dffd`) · **Ticket:** SA4E-445  
> **Trạng thái ảnh chụp:** Đã đính kèm đầy đủ **5/5 ảnh chụp thật** từ bản build 1.56.0 đang chạy (Chat Jobs banner/popup, thẻ In-Chat Approval 5 nút, Admin Migrations dropdown + inline error, Record verified backup dialog).

Bản **1.56.0** bổ sung khả năng chạy **Batch Index** bền vững ngay trong Chat Panel (có Pause/Resume/Cancel và báo lỗi chi tiết), tự bỏ qua tài liệu không đổi bằng **SHA-256**, thẻ phê duyệt **In-Chat Approval** cho dynamic tools, **Admin Migrations Console & Backup** an toàn hơn, quản lý **MCP Servers toàn cục**, và lưu ý phân tách dữ liệu RAG theo nhánh Git (`SA4E-481`).

---

## 1. Batch Index & Theo dõi Durable Jobs trong Chat Panel

Khi cần lập chỉ mục hàng chục đến hàng trăm tài liệu vào Knowledge Base (KB), bạn hoặc AI agent dùng **`kb_batch_index`**. Công việc chạy nền (durable background job), tự lưu tiến độ sau từng file nên có thể **tạm dừng, tiếp tục hoặc hủy** bất cứ lúc nào mà không làm mất phần đã xử lý.

![Banner tiến trình Background Jobs ngay trên ô nhập chat](diagrams/ui-ug-chat-jobs-banner.png)

![Popup Background Jobs hiển thị tiến trình và lỗi trực tiếp](diagrams/ui-ug-chat-jobs-popup.png)

### Key Elements — Banner tiến trình & Popup `Background Jobs`

| Thành phần | Vị trí trên màn hình | Ý nghĩa |
|-----------|----------------------|---------|
| Dòng **`Background Jobs`** | Sidebar của Chat Panel | Hiển thị tóm tắt nhanh: `Idle`, `N running · X%`, `N paused · X%`, hoặc `<status> · cursor/total` |
| Banner tiến trình trực tiếp | Ngay phía trên ô nhập chat | Hiện tên job, trạng thái, thanh tiến độ (%), `ok` / `skip` / `fail`, và các nút điều khiển |
| Popup **`Background Jobs`** | Mở khi bấm dòng `Background Jobs` ở sidebar | Danh sách đầy đủ tất cả job, lịch sử tiến độ và lỗi gần nhất của từng job |
| Nút **`Pause`** / **`Cancel`** | Trên banner & thẻ job (khi `running` / `queued`) | Tạm dừng hoặc hủy job đang chạy tại ranh giới file kế tiếp |
| Nút **`Resume`** / **`Cancel`** | Trên banner (khi `paused` và chưa xong) | Tiếp tục chạy từ đúng file đang dừng (`cursor`), hoặc **hủy cả job đang paused / bị mồ côi (orphaned)** |
| Nút **`×`** (Dismiss) | Góc phải banner (khi job đã kết thúc) | Ẩn banner khỏi khung chat; **trạng thái ẩn được giữ nguyên ngay cả sau khi Reload Window** |
| Nút **`Clear finished`** | Góc trên phải popup `Background Jobs` | Xóa toàn bộ bản ghi job đã hoàn tất / thất bại / bị hủy khỏi danh sách |
| Nhóm lỗi gộp **`N× <reason>`** | Dưới dòng thống kê trong banner & popup | Gom nhóm các lỗi giống nhau theo số lần xuất hiện (tối đa 5 nhóm phổ biến nhất) |
| Danh sách **tên file lỗi** | Bên dưới nhóm lỗi trong popup (hoặc `Failed:` ở banner) | Luôn hiển thị tên file cụ thể đi kèm lý do lỗi để bạn xử lý đúng file |

### User Actions — Điều khiển Durable Jobs

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Yêu cầu AI agent chạy `kb_batch_index` cho thư mục tài liệu (vd `documents`) | Banner tiến trình xuất hiện phía trên ô nhập chat; thanh tiến độ cập nhật theo thời gian thực |
| 2 | Bấm **`Pause`** khi cần tạm dừng | Job chuyển sang `paused` và dừng ở file kế tiếp; thanh tiến độ giữ nguyên phần đã xong |
| 3 | Bấm **`Resume`** để tiếp tục, hoặc bấm **`Cancel`** (kể cả với job `paused` hoặc `orphaned` còn sót lại sau reload) | Nếu **Resume**, job chạy tiếp từ đúng vị trí cũ; nếu **Cancel**, job chuyển sang `cancelled` ngay trên giao diện |
| 4 | Bấm dòng **`Background Jobs`** ở sidebar để mở popup | Xem được chi tiết từng job, bộ đếm `(ok, skip, fail)`, nhóm lỗi `N× reason` và tên file bị lỗi |
| 5 | Khi job đã kết thúc, bấm **`×`** trên banner để ẩn | Banner biến mất và **không hiện lại sau khi reload VS Code** |
| 6 | Mở popup → bấm **`Clear finished`** (hoặc xóa toàn bộ lịch sử chat) | Các job đã hoàn tất/thất bại/bị hủy được dọn khỏi danh sách; job đang chạy không bị ảnh hưởng |

### Cách đọc trạng thái job khi hoàn tất (từ commit `b7e0dffd`)

| Trạng thái hiển thị | Màu thanh tiến độ | Ý nghĩa & Hành động gợi ý |
|---------------------|-------------------|---------------------------|
| **`completed`** | Xanh lá | Tất cả file xử lý xong, `fail: 0`. Không cần thao tác thêm |
| **`completed with errors`** | Vàng cam | Job đã chạy hết danh sách, có file thành công nhưng cũng có file lỗi (`fail > 0` và `ok > 0`). Mở popup **`Background Jobs`** để xem dòng gộp `N× <reason>` và tên file lỗi |
| **`failed`** | Đỏ | Job thất bại hoàn toàn (kể cả trường hợp chạy hết nhưng `ok: 0` và `fail > 0`). Kiểm tra nhóm lỗi `N× <reason>` và tên file lỗi trước khi chạy lại |
| **`cancelled`** | Xanh dương / xám | Job đã bị hủy (bao gồm cả hủy job đang `paused` / `orphaned`). Nếu cần chạy tiếp từ phần còn lại, bấm **`Resume`** trong popup |

---

## 2. Ingest tài liệu & Bỏ qua file không đổi (SHA-256)

Từ bản 1.56.0, hệ thống kiểm tra nội dung file bằng mã băm **SHA-256** trước khi ingest. Nếu file có nội dung giống hệt bản đã lưu trong KB, hệ thống **tự bỏ qua** (`skipped`, lý do `unchanged`) để tránh phân mảnh lại và tiết kiệm thời gian.

### Khi nào dùng công cụ nào?

| Công cụ | Nên dùng khi | Lưu ý quan trọng |
|---------|--------------|------------------|
| **`mem_ingest`** | Ghi chú ngắn inline (quyết định, tóm tắt, bài học kinh nghiệm) | **Không dùng** để nạp cả file dài hoặc thư mục |
| **`mem_ingest_file`** | Nạp **1 file** cụ thể (vd `BRD.md`, `UG.md`) | Tự kiểm tra **SHA-256** và trả về `skipped` (`unchanged`) nếu file không đổi |
| **`kb_batch_index`** | Nạp **nhiều file / cả thư mục** (vd `documents/`) | Chạy nền có thanh tiến độ, tự cộng vào bộ đếm **`skip`** cho các file không đổi |

### User Actions — Kiểm tra file đã bỏ qua

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy lại `mem_ingest_file` hoặc `kb_batch_index` trên tập tài liệu đã index | Các file không thay đổi được đánh dấu `skipped` (`reason: "unchanged"`) |
| 2 | Xem dòng thống kê `ok: X, skip: Y, fail: Z` trên banner hoặc popup **Background Jobs** | Giá trị `skip` tăng tương ứng số file không đổi; chỉ file mới hoặc file đã sửa được ingest lại |

> **Lưu ý (`SA4E-481` — Phân tách theo git branch / worktree):** Dữ liệu RAG cho cả **code** và **tài liệu** được phân tách theo nhánh Git (`ref_name`). Khi bạn chuyển sang branch hoặc git worktree khác, kết quả tìm kiếm sẽ chỉ ưu tiên/cô lập đúng nội dung của nhánh đó — tránh bị lẫn dữ liệu cũ từ branch khác.

---

## 3. In-Chat Approval cho Dynamic Tools

Trước đây, khi AI agent gọi một dynamic tool có khả năng thay đổi dữ liệu hoặc chưa có trong danh sách đọc an toàn, yêu cầu sẽ bị từ chối cứng. Nay extension hiển thị một **thẻ phê duyệt ngay trong khung chat** để bạn quyết định.

![Thẻ In-Chat Approval với 5 nút phê duyệt](diagrams/ui-ug-in-chat-approval.png)

### Key Elements — Thẻ phê duyệt trong Chat

| Thành phần | Vị trí trên thẻ | Ý nghĩa |
|-----------|-----------------|---------|
| Tiêu đề `Agent wants to run tool '<tên tool>'` | Đầu thẻ | Cho biết chính xác tool mà AI agent sắp thực thi |
| Danh sách tham số | Thân thẻ | Hiển thị tóm tắt tham số (các giá trị dài được cắt gọn để dễ đọc) |
| **`Allow once`** | Hàng nút dưới | Chỉ cho phép đúng 1 lần gọi này |
| **`Allow in this chat session`** | Hàng nút dưới | Cho phép tool này trong suốt phiên chat hiện tại |
| **`Allow in this workspace`** | Hàng nút dưới | Ghi nhớ cho phép trong workspace đang mở |
| **`Allow in all workspaces`** | Hàng nút dưới | Ghi nhớ cho phép trên mọi workspace |
| **`Deny`** | Hàng nút dưới | Từ chối lệnh gọi (nhớ cho phiên hiện tại) |

### User Actions — Phê duyệt hoặc từ chối tool

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Đọc tên tool và tham số tóm tắt trên thẻ xuất hiện trong khung chat | Xác nhận đúng thao tác bạn mong muốn |
| 2 | Chọn 1 trong 5 nút (`Allow once` … `Deny`) | Thẻ đóng lại và thay bằng dòng trạng thái quyết định; agent tiếp tục hoặc dừng lệnh gọi tương ứng |
| 3 | Muốn **xem hoặc xóa các quyền đã lưu** (`Allow in this workspace` / `Allow in all workspaces`) | Mở sidebar **SDLC Agents → Quick Actions → `Manage Saved Tool Approvals`** *(hoặc Command Palette `SDLC Agents: Manage Saved Tool Approvals`)* — mở bảng lọc theo `All` / `Workspace` / `Global` để bấm **`Remove`** từng flag hoặc **`Clear All`** |

---

## 4. Admin Migrations Console & Backup

Admin sử dụng trang **Migrations** trên Admin Console để kiểm tra trạng thái schema, lập kế hoạch (**Plan**), áp dụng (**Apply**) an toàn, theo dõi tác vụ nền và quản lý bản sao lưu (**Backup**).

![Trang Migrations với hộp thoại Confirm Apply dropdown và lỗi inline](diagrams/ui-ug-admin-migrations-confirm.jpg)

![Hộp thoại Record a verified backup với dropdown chọn file dump](diagrams/ui-ug-admin-backup-record.jpg)

### Key Elements — Trang `Migrations` & Hộp thoại

| Thành phần | Vị trí trên màn hình | Ý nghĩa |
|-----------|----------------------|---------|
| Thẻ **`Target`** | Đầu trang | Hiển thị tên database, engine, trạng thái `pgvector`, badge **`PRODUCTION`** (đỏ) hoặc **`dev/UAT`** (xanh lá) |
| Thẻ **`Backup`** | Dưới `Target` | Cho biết `pg_dump` có sẵn không, thư mục lưu backup, bản backup gần nhất, nút **`Create backup`** & **`Record backup`** |
| Badge **`missing`** | Cạnh tên file trong bảng lịch sử Backup | Cảnh báo file backup đã ghi nhận nhưng **không còn tồn tại trên ổ đĩa** |
| Nút **`Remove`** | Cuối mỗi dòng lịch sử Backup | Xóa bản ghi backup cũ (**stale backup**) khỏi lịch sử |
| Cột **`Status`** | Bảng Migrations | Badge trạng thái: `Applied` (xanh lá), `Not applied` (xanh dương), `Partially applied` (vàng), `Drift` (đỏ), `Failed` (đỏ) |
| Hộp thoại **`Apply <id>`** | Mở khi bấm **`Apply`** sau khi đã `Plan` | Có **dropdown** `— Select database —` để xác nhận đúng database đích và hiện **lỗi inline** ngay trong hộp thoại nếu Apply thất bại |
| Hộp thoại **`Record a verified backup`** | Mở khi bấm **`Record backup`** | Cho phép chọn file có sẵn trên server và bấm **`Compute SHA-256`** để tự động tính mã băm |
| Thẻ **`Job`** | Xuất hiện khi chạy backup / apply | Thanh tiến độ trực tiếp, dòng **`Step:`** mới nhất, % hoàn thành, nút **`Request cancel`** khi đang chạy |

### User Actions — Plan & Apply migration (kể cả `v467-vector-drain`)

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Mở Admin Console → chọn mục **`Migrations`** ở menu trái | Thấy thẻ `Target`, thẻ `Backup` và danh sách migration kèm badge trạng thái |
| 2 | Bấm **`Plan`** ở migration cần chạy | Panel `Plan — <id>` hiện các thay đổi dự kiến, đồng hồ đếm ngược hết hạn và cảnh báo (với **`v467-vector-drain`**, nếu tổng task vượt giới hạn 1 batch sẽ có cảnh báo *Bounded batch* kèm số task còn lại) |
| 3 | Bấm **`Apply`** (hoặc **`Apply…`** trong panel Plan) | Hộp thoại `Apply <id>` mở ra; nút **`Confirm apply`** đang bị khóa |
| 4 | Mở **dropdown** `Select the database name to confirm:` → chọn đúng database đích | Nút **`Confirm apply`** được bật |
| 5 | Bấm **`Confirm apply`** | Nếu thành công: dialog đóng, thẻ **`Job`** hiện tiến trình trực tiếp; với **`v467-vector-drain`**, log cuối báo rõ **`0 pending remaining`** (chuyển `Applied`) hoặc **số pending vector tasks còn lại** để bạn bấm `Plan → Apply` tiếp. Nếu thất bại: **dialog vẫn mở** và hiện **lỗi inline** ngay trong dialog |
| 6 | (Tùy chọn) Bấm **`Verify`** sau khi xong | Hiển thị hộp kiểm tra `✔ Verify … — passed` hoặc `✖ … — failed` |

### User Actions — Tạo, kiểm tra & dọn dẹp Backup

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Trong thẻ **`Backup`**, bấm **`Create backup`** | Job `pg_dump` chạy nền; thẻ **`Job`** stream trực tiếp từng bước (`Step 1/3` → `Step 3/3`), phiên bản DB, % tiến độ, dung lượng đã ghi và thời gian đã trôi qua |
| 2 | Để ghi nhận file backup có sẵn: bấm **`Record backup`** → chọn file từ dropdown → bấm **`Compute SHA-256`** | Ô SHA-256, dung lượng và thời gian tự động được điền chính xác từ server |
| 3 | Bấm **`Record backup`** trong dialog để lưu | Bản ghi mới xuất hiện trong bảng lịch sử Backup |
| 4 | Nếu thấy badge **`missing`** màu vàng cạnh tên file cũ | Bấm **`Remove`** trên dòng đó và xác nhận để xóa bản ghi stale backup khỏi lịch sử |

---

## 5. Quản lý MCP Servers toàn cục

Từ bản 1.56.0, các **MCP Servers** trên Admin Console được lưu và quản lý ở phạm vi **toàn cục (global)**, không còn bị ràng buộc theo từng project.

### User Actions — Quản lý MCP Servers

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Mở Admin Console → chọn mục **`MCP Servers`** ở menu trái | Xem danh sách toàn bộ MCP servers dùng chung trên hệ thống |
| 2 | Bấm **`+ Add Server`** để thêm mới, hoặc chỉnh sửa/xóa server hiện có | Thay đổi áp dụng toàn cục, không cần chọn project hay lo lỗi thiếu project registry |

---

## 6. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|-----------|-------------|-----------|
| `kb_batch_index` báo `completed with errors` | Một số file trong thư mục lỗi khi ingest | Mở popup **`Background Jobs`**, xem nhóm lỗi `N× <reason>` và tên file lỗi để sửa hoặc loại bỏ file hỏng |
| Job bị kẹt ở trạng thái `paused` hoặc `orphaned` sau khi reload | Job cũ chưa chạy hết khi phiên trước đóng | Bấm **`Resume`** để chạy tiếp từ vị trí dừng, hoặc bấm **`Cancel`** (được hỗ trợ trực tiếp từ `6e558084`) |
| Banner job cũ vẫn hiện lại sau khi reload | Dùng bản extension cũ hơn 1.56.0 | Cập nhật bản 1.56.0, bấm **`×`** để ẩn hoặc **`Clear finished`** trong popup |
| Không thấy tài liệu vừa index trên branch mới | Dữ liệu RAG được cô lập theo `ref_name` (`SA4E-481`) | Chạy lại `kb_batch_index` / `mem_ingest_file` trên đúng branch hiện tại |
| Apply migration báo lỗi nhưng hộp thoại đóng mất? | Không xảy ra ở 1.56.0; nếu vẫn thấy lỗi đỏ trong dialog | Đọc thông báo **inline** ngay trong dialog `Apply <id>` (thường do thiếu backup production `412 BACKUP_REQUIRED` hoặc plan đã hết hạn → bấm **`Plan`** lại) |
| **`v467-vector-drain`** xong 1 lượt nhưng vẫn chưa `Applied` | Đây là batch có giới hạn (*bounded batch*) | Xem số **pending vector tasks** còn lại trong log của Job, sau đó bấm **`Plan → Apply`** lại cho đến khi còn `0` |
| Dòng lịch sử backup hiện badge **`missing`** | File `.dump` đã bị xóa hoặc di chuyển khỏi thư mục backup | Bấm **`Remove`** để xóa bản ghi stale backup; tạo backup mới nếu cần apply trên production |
| Nút **`Create backup`** bị mờ | Server không tìm thấy hoặc không chạy được `pg_dump` | Kiểm tra lý do hiển thị ngay trên thẻ **`Backup`**, hoặc dùng **`Record backup`** với file dump đã có sẵn |

---

## 7. FAQ

**Hỏi: Bấm `Cancel` trên job `kb_batch_index` đang `paused` có làm mất các file đã index không?**  
Đáp: Không. Các file đã xử lý trước đó vẫn nằm trong KB; nút `Cancel` chỉ dừng job và chuyển trạng thái sang `cancelled`.

**Hỏi: Tại sao chạy lại `kb_batch_index` nhanh hơn nhiều và hiện `skip` cao?**  
Đáp: Vì hệ thống so sánh mã băm **SHA-256** nội dung file. File không thay đổi sẽ tự động bị bỏ qua (`skipped` / `unchanged`).

**Hỏi: Tôi chọn nhầm `Allow in all workspaces` hoặc muốn thu hồi quyền cho một dynamic tool thì sao?**  
Đáp: Các quyết định `Allow in this chat session` chỉ có hiệu lực đến khi đóng phiên chat. Các quyền lưu lâu dài (`workspace`/`global`) nằm trong bộ nhớ phê duyệt của extension; khi cần an toàn hơn, ưu tiên chọn **`Allow once`** hoặc **`Allow in this chat session`**.

**Hỏi: Trong hộp thoại Apply migration, tại sao không gõ tên database nữa?**  
Đáp: Bản 1.56.0 chuyển sang **dropdown** `— Select database —` để tránh gõ sai ký tự nhưng vẫn bắt buộc bạn chủ động chọn đúng database đích trước khi mở khóa nút **`Confirm apply`**.

**Hỏi: Dữ liệu backup ghi nhận bằng `Record backup` có cần tự tính SHA-256 bên ngoài không?**  
Đáp: Không. Bạn chỉ cần chọn file trong dropdown rồi bấm **`Compute SHA-256`**, server sẽ tự tính và điền mã băm cho bạn.

**Hỏi: Chuyển git branch có làm mất dữ liệu KB đã index ở branch cũ không?**  
Đáp: Không. Theo `SA4E-481`, dữ liệu RAG được tách theo `ref_name`, nên dữ liệu của mỗi branch vẫn được giữ riêng.

---

## 8. Tài liệu liên quan

| Tài liệu | Nội dung |
|----------|----------|
| `documents/SA4E-445/BRD.md` | Yêu cầu nghiệp vụ (Business Requirements) |
| `documents/SA4E-445/FSD.md` | Đặc tả chức năng (Functional Specification) |
| `documents/SA4E-445/TDD.md` | Thiết kế kỹ thuật & kiến trúc (các sơ đồ draw.io nằm tại đây) |
| `documents/SA4E-393/UG.md` | Tài liệu mẫu chuẩn viết User Guide cho người dùng cuối |
| `documents/SA4E-445/RUN-LOG.md` | Lịch sử chạy và xác minh chi tiết |
