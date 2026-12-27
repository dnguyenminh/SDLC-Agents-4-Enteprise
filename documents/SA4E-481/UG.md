# User Guide — Cô lập Knowledge Base & Code Index theo nhánh Git (`ref_name`)

> **Dành cho:** Developer, Branch Owner và Admin sử dụng **Admin Portal** & extension **SDLC Agents 4 Enterprise**  
> **Ticket:** SA4E-481 · **Phiên bản extension:** 1.56.0 (giữ nguyên) · **Nhánh triển khai:** SA4E-445  
> **Ảnh chụp:** Thực hiện trực tiếp trên bản build Admin Portal đang chạy thật với dữ liệu cô lập (ephemeral SQLite — không chạm DB production `sa4e_db`)

Tính năng này giúp dữ liệu tài liệu và code index của từng nhánh Git / worktree **không trộn lẫn vào nhau** khi bạn tìm kiếm hoặc hỏi đáp RAG. Mỗi nhánh có không gian riêng (`WORKSPACE`); khi nhánh đã merge vào `main`/`master`, bạn hoặc Admin dùng màn hình **Active Refs → Promote & Clean** để đưa tri thức đã duyệt lên cấp dự án (`PROJECT`) và dọn dẹp dữ liệu nhánh cũ một cách an toàn.

---

## 1. Những gì tự động diễn ra khi bạn làm việc

Khi bạn dùng extension ở phiên bản **1.56.0** trong một repository Git (nhánh hoặc worktree), mọi thao tác nạp/tìm dữ liệu được tự động gắn theo nhánh đang mở:

| Tình huống | Điều gì xảy ra |
|-----------|----------------|
| Nạp tài liệu / ghi chú trên **nhánh tính năng** | Tự động lưu ở phạm vi **WORKSPACE**, gắn tên nhánh hiện tại (`ref_name`). Không làm bẩn nhánh khác. |
| Nạp tài liệu trên **nhánh mặc định** (`main`/`master`) | Lưu ở phạm vi **PROJECT** để toàn dự án dùng chung. |
| Đưa dữ liệu lên phạm vi **SHARED** | Không cho phép nạp trực tiếp từ nhánh. Luôn đi qua hàng chờ đề xuất và **Admin duyệt thủ công**. |
| Re-index cùng một tài liệu trên cùng nhánh | **Ghi đè bản cũ** thay vì tạo bản trùng lặp, tránh câu trả lời mâu thuẫn. |
| Tìm kiếm / hỏi đáp từ một nhánh | Ưu tiên dữ liệu của **nhánh hiện tại**; nếu nhánh chưa có kết quả mới rơi về dữ liệu chung (nhánh mặc định) và **không bao giờ trộn nhánh tính năng khác**. |
| Chuyển nhánh hoặc worktree liên tục | Hệ thống dùng chung một định danh repository và tự giữ lại các bản snapshot mới nhất đang hoạt động. |
| Ghi chú cá nhân không gắn nhánh | Được bảo vệ tuyệt đối — thao tác dọn nhánh **không bao giờ chạm** vào ghi chú cá nhân. |

> **Lưu ý:** Nếu workspace không phải Git repository hoặc ở trạng thái detached HEAD, extension vẫn hoạt động bình thường như trước (không tự đoán tên nhánh).

---

## 2. Mở màn hình quản lý nhánh (`Active Refs`)

Sau khi đăng nhập **Admin Portal**, chọn dự án ở mục **Project Scope** bên trái → bấm **KB Management** → chọn tab **Active Refs**.

![Màn hình danh sách Active Refs và thanh cảnh báo an toàn](diagrams/ui-ug-active-refs.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| `Project Scope` | Cột trái trên cùng | Chọn dự án cần xem danh sách nhánh |
| Tab `Active Refs` | Thanh tab giữa màn hình | Mở danh sách các nhánh tính năng đang có dữ liệu `WORKSPACE` |
| Ô `Filter by ref_name or owner...` | Thanh công cụ | Lọc nhanh danh sách theo tên nhánh hoặc chủ sở hữu |
| Ô tick `Include archived` | Cạnh ô lọc | Bật để xem thêm các nhánh/mục đã được lưu trữ (`archived`) |
| Nút `Refresh` | Cạnh `Include archived` | Tải lại danh sách mới nhất từ hệ thống |
| Banner xanh an toàn | Dưới thanh công cụ | Nhắc rõ ghi chú cá nhân (`ref_name IS NULL`) được loại khỏi danh sách và không bao giờ bị tác động |
| Cột `ref_name` | Cột 1 của bảng | Tên nhánh Git và dòng `owner: ...` bên dưới |
| Cột `WORKSPACE` / `PROJECT` | Cột 2–3 của bảng | Số lượng mục dữ liệu đang nằm ở `WORKSPACE` và `PROJECT` (hiển thị kèm nhãn `archived` nếu có) |
| Cột `Last updated` | Cột 4 của bảng | Thời điểm cập nhật gần nhất |
| Cột `Merge Verify` | Cột 5 của bảng | Trạng thái xác minh merge; mặc định hiển thị `Check on open` và kiểm tra ngay khi mở hộp thoại |
| Nút `Promote & Clean` | Cột cuối mỗi dòng | Mở hộp thoại xem trước (dry-run) và xác nhận dọn nhánh |
| Thanh tóm tắt dưới bảng | Cuối trang | Tổng `Active Refs`, `WORKSPACE`, `PROJECT` và thời gian lưu trữ chờ xóa (`Grace period: 7 days`) |

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chọn dự án trong `Project Scope` | Bảng cập nhật danh sách nhánh thuộc dự án đó |
| 2 | Bấm **KB Management** → tab **Active Refs** | Hiển thị toàn bộ nhánh tính năng đang hoạt động (ẩn ghi chú cá nhân) |
| 3 | Gõ tên nhánh hoặc tên owner vào ô lọc | Bảng lọc ngay trên màn hình theo từ khóa |
| 4 | Đánh dấu `Include archived` (nếu cần) | Danh sách hiển thị thêm các nhánh đã lưu trữ trước đó |
| 5 | Bấm `Promote & Clean` ở dòng nhánh muốn xử lý | Hộp thoại xác nhận bắt buộc mở ra và tự chạy chế độ xem trước (chưa ghi dữ liệu) |

> **Ai có thể bấm `Promote & Clean`?**  
> - **Branch Owner** (chủ sở hữu dữ liệu trên nhánh): chỉ thao tác được trên **nhánh của mình**.  
> - **Admin** (quyền quản trị KB hoặc phân quyền): thao tác được trên **mọi nhánh**, kể cả nhánh mồ côi.  
> - **Người dùng khác**: nút `Promote & Clean` bị khóa và hiển thị chú thích yêu cầu quyền khi di chuột vào.

---

## 3. Xác nhận `Promote & Clean` — Trường hợp đã xác minh (`git-remote`)

Khi nhánh đã được xác minh merge vào `main` qua kho Git từ xa (**Tier 1 — `git-remote`**), hộp thoại hiển thị huy hiệu xanh và tự động chạy xem trước số lượng mục sẽ thay đổi.

![Hộp thoại xác nhận Tier 1 git-remote màu xanh với 4 ô KPI](diagrams/ui-ug-confirm-verified.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Tiêu đề hộp thoại | Trên cùng | Cho biết rõ nhánh nguồn và nhánh đích (`SA4E-481 → main`) |
| 4 ô KPI (`Promote`, `Supersede`, `Archive`, `Snapshots`) | Hàng đầu hộp thoại | Số lượng **xem trước**: mục chuyển lên `PROJECT`, mục `PROJECT` cũ bị thay thế, mục `WORKSPACE` còn lại bị lưu trữ, và snapshot cũ sẽ đưa vào hàng dọn dẹp |
| Huy hiệu xanh `✔ git-remote · Verified` | Dưới 4 ô KPI | Xác nhận nhánh đã merge dựa trên bằng chứng từ Git remote |
| Hộp bằng chứng (`source`, `commit`, `mergedAt`, `prUrl`, `checkedBy`) | Giữa hộp thoại | Thông tin đối chiếu: nguồn xác minh, mã commit merge, thời gian, link PR (nếu có) và bên kiểm tra |
| Khung xanh an toàn | Dưới hộp bằng chứng | Khẳng định lại ghi chú cá nhân không bị thay đổi |
| Ô tick xác nhận | Dưới khung xanh | Bắt buộc đánh dấu *"I confirm this branch has been merged into main."* |
| Nút `Cancel` / `Promote & Clean` | Góc dưới phải | `Cancel` đóng hộp thoại không ghi dữ liệu; nút `Promote & Clean` (màu xanh dương) chỉ sáng lên khi đã tick xác nhận |

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Kiểm tra 4 con số `Promote / Supersede / Archive / Snapshots` | Nắm chính xác phạm vi tác động trước khi thực hiện |
| 2 | Đối chiếu huy hiệu `✔ git-remote · Verified` và link PR / commit | Đảm bảo đúng nhánh đã được merge |
| 3 | Đánh dấu ô *"I confirm this branch has been merged into main."* | Nút `Promote & Clean` chuyển sang trạng thái bấm được |
| 4 | Bấm `Promote & Clean` | Hệ thống thực thi (có chống bấm đúp) và chuyển sang màn hình kết quả |
| — | Hoặc bấm `Cancel` / nhấn `Esc` | Hộp thoại đóng lại, không có dữ liệu nào bị thay đổi |

> **Trường hợp Tier 2 (`client-git`):** Khi không gọi được Git remote nhưng extension gửi kèm bằng chứng merge cục bộ, hộp thoại hiển thị huy hiệu vàng **`◐ client-git · Client Evidence`** cùng thông tin `checkedBy`. Cách thao tác giống hệt Tier 1 (kiểm tra số lượng → tick xác nhận → bấm `Promote & Clean`).

---

## 4. Xác nhận `Promote & Clean` — Trường hợp chưa xác minh (`manual-override`)

Khi hệ thống **không xác minh được** nhánh đã merge qua cả `git-remote` lẫn `client-git`, hộp thoại tự động bật chế độ cảnh báo đỏ (**Tier 3 — `manual-override`**) để tránh thao tác nhầm.

![Hộp thoại xác nhận Tier 3 manual-override cảnh báo đỏ và ô gõ tên nhánh](diagrams/ui-ug-confirm-override.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Huy hiệu đỏ `⚠ manual-override · Unverified` | Dưới 4 ô KPI | Báo hiệu chưa có bằng chứng tự động xác nhận nhánh đã merge |
| Khung cảnh báo đỏ | Dưới huy hiệu | Nhắc người dùng thao tác này sẽ ghi nhận cờ ghi đè thủ công vào nhật ký kiểm toán bất biến |
| Hộp bằng chứng | Giữa hộp thoại | Ghi rõ `source: manual-override`, các trường commit/PR để trống (`—`) và hiển thị `checkedBy` là người đang thao tác |
| Ô tick xác nhận | Dưới khung xanh an toàn | Bắt buộc đánh dấu như mọi cấp độ khác |
| Ô nhập tên nhánh chính xác | Dưới ô tick | Yêu cầu **gõ đúng từng ký tự (phân biệt chữ hoa/thường, không thừa khoảng trắng)** tên nhánh, ví dụ `feat/rag-cache` |
| Nút `Promote & Clean` (màu đỏ) | Góc dưới phải | Chỉ mở khóa khi **vừa** đánh dấu ô tick **vừa** gõ khớp hoàn toàn tên nhánh |

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Kiểm tra kỹ bên ngoài (PR/Git) xem nhánh thực sự đã merge hay chưa | Chỉ tiếp tục khi chắc chắn nhánh đã merge |
| 2 | Đánh dấu ô *"I confirm this branch has been merged into main."* | Điều kiện 1 hoàn tất; nút đỏ vẫn bị khóa nếu chưa gõ tên nhánh |
| 3 | Gõ chính xác tên nhánh (ví dụ `feat/rag-cache`) vào ô nhập | Nếu sai chữ hoa/thường hoặc dư dấu cách, dòng nhắc đỏ hiện ra và nút vẫn khóa; khi khớp 100%, nút đỏ `Promote & Clean` mở khóa |
| 4 | Bấm `Promote & Clean` | Hệ thống thực thi và ghi rõ `manual-override` vào bản ghi Audit |

---

## 5. Xem kết quả & mã Audit sau khi hoàn tất

Ngay khi quá trình hoàn tất, hộp thoại chuyển sang màn hình xác nhận kết quả và tự động làm mới danh sách **Active Refs** phía sau.

![Màn hình kết quả Promote & Clean thành công kèm Audit ID](diagrams/ui-ug-promote-success.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Huy hiệu xanh `✔ Promote & Clean completed` | Trên cùng nội dung | Xác nhận quá trình đã chạy xong |
| Nhãn `Idempotent replay` *(nếu xuất hiện)* | Cạnh huy hiệu thành công | Cho biết yêu cầu này là bản chạy lại an toàn của cùng một thao tác — không tạo trùng dữ liệu |
| Dòng `Audit ID` | Dưới huy hiệu | Mã định danh bản ghi kiểm toán dùng để tra cứu hoặc đính kèm ticket |
| Dòng `Promoted / Superseded / Archived` | Giữa hộp thoại | Số lượng thực tế đã được chuyển lên `PROJECT`, thay thế và lưu trữ |
| Huy hiệu `Snapshot retention` | Dưới dòng số lượng | Trạng thái dọn snapshot cũ (`ok` màu xanh hoặc `warning` màu vàng nếu việc dọn được hoãn lại để chạy sau) |
| Nút `Close` | Góc dưới phải | Đóng hộp thoại và quay lại bảng `Active Refs` đã làm mới |

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Ghi lại `Audit ID` nếu cần báo cáo / đính kèm ticket | Có bằng chứng đầy đủ về người thực hiện, nguồn xác minh và số lượng đã xử lý |
| 2 | Kiểm tra nhãn `Snapshot retention` | `ok` nghĩa là dọn snapshot hoàn tất; `warning` không làm hỏng dữ liệu KB và sẽ được dọn ở lần tiếp theo |
| 3 | Bấm `Close` | Hộp thoại đóng, tiêu điểm quay về bảng `Active Refs` đã cập nhật |

---

## 6. Bốn cách kích hoạt dọn nhánh

Bạn không nhất thiết phải bấm thủ công mỗi lần merge nhánh. Tất cả 4 nguồn sau đều dùng chung một quy trình an toàn duy nhất:

1. **Tự động khi CI merge PR** vào nhánh mặc định (cách khuyến nghị chính).
2. **Từ workflow extension / SDLC** khi release merge hoặc khi ticket chuyển sang **Done**.
3. **Cơ chế đối soát tự động (reconciliation)** khi extension gửi danh sách nhánh đang còn hoạt động — các nhánh đã merge/bị xóa mà chưa được dọn sẽ được lưu trữ và giữ thêm **7 ngày** trước khi xóa cứng.
4. **Thủ công trên Admin Portal (`Active Refs → Promote & Clean`)** — luôn yêu cầu xem trước và hộp thoại xác nhận bắt buộc như hướng dẫn ở mục 2–5.

---

## 7. Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|-----------|-------------|-----------|
| Nút `Promote & Clean` bị mờ (không bấm được) | Bạn không phải chủ sở hữu nhánh và không có quyền Admin (`KB_MANAGE` / `RBAC_MANAGE`) | Liên hệ chủ nhánh hoặc Admin thực hiện |
| Hộp thoại báo lỗi `403` / không có quyền | Quyền tài khoản thay đổi hoặc không khớp chủ nhánh | Kiểm tra lại tài khoản đang đăng nhập; hộp thoại tự khóa nút xác nhận để bảo vệ dữ liệu |
| Nút đỏ ở chế độ `manual-override` vẫn bị khóa | Chưa tick ô xác nhận, hoặc tên nhánh gõ sai chữ hoa/thường / dư khoảng trắng | Đánh dấu ô xác nhận và nhập chính xác tên nhánh như dòng nhắc phía trên ô nhập |
| Danh sách hiển thị *"No active feature-branch refs for this project."* | Dự án chưa có dữ liệu nhánh tính năng, hoặc bộ lọc không khớp | Xóa từ khóa trong ô lọc, thử bật `Include archived`, hoặc kiểm tra lại `Project Scope` |
| Danh sách báo lỗi tải dữ liệu | Mạng chập chờn hoặc phiên đăng nhập hết hạn | Bấm `Retry` hoặc `Refresh`; nếu hết phiên, đăng nhập lại |
| Kết quả hiện `Snapshot retention: warning` | Dọn snapshot cũ tạm thời lỗi sau khi dữ liệu KB đã promote xong | Dữ liệu KB vẫn an toàn; kiểm tra lại ở lần dọn sau hoặc báo Admin |

---

## 8. Câu hỏi thường gặp (FAQ)

**Hỏi: Bấm `Promote & Clean` có làm mất ghi chú cá nhân của tôi không?**  
Đáp: Không. Ghi chú cá nhân (`ref_name IS NULL`) bị loại khỏi bảng `Active Refs` và được hệ thống bỏ qua hoàn toàn trong mọi thao tác dọn nhánh.

**Hỏi: Lỡ bấm mở hộp thoại `Promote & Clean` thì dữ liệu đã bị thay đổi chưa?**  
Đáp: Chưa. Lúc mở hộp thoại, hệ thống chỉ chạy chế độ **xem trước (dry-run)**. Bấm `Cancel` hoặc nhấn `Esc` sẽ đóng hộp thoại mà không ghi bất kỳ thay đổi nào.

**Hỏi: Lỡ chạy `Promote & Clean` hai lần cho cùng một nhánh có bị nhân đôi dữ liệu không?**  
Đáp: Không. Thao tác có tính **idempotent** — lần chạy lại giữ nguyên trạng thái dữ liệu và gắn nhãn `Idempotent replay`.

**Hỏi: Sau khi dọn nhánh, dữ liệu `WORKSPACE` bị lưu trữ có mất ngay không?**  
Đáp: Không. Dữ liệu được đánh dấu lưu trữ trước và giữ lại theo thời gian chờ mặc định **7 ngày** trước khi xóa cứng.

**Hỏi: Extension VS Code có cần nâng cấp phiên bản mới để dùng tính năng này không?**  
Đáp: Không. Extension giữ nguyên phiên bản **1.56.0** và chỉ bổ sung việc truyền tên nhánh đang mở.

---

## 9. Tài liệu liên quan

| Tài liệu | Nội dung |
|----------|----------|
| Business Requirements Document (SA4E-481) | 11 User Stories, mục tiêu nghiệp vụ và phạm vi tính năng |
| Functional Specification Document (SA4E-481) | Chi tiết nghiệp vụ, quy tắc kiểm tra và thông báo lỗi |
| UI Specification (SA4E-481) | Đặc tả giao diện chi tiết màn hình Active Refs và hộp thoại xác nhận |
| Technical Design Document (SA4E-481) | Thiết kế kiến trúc, mô hình dữ liệu và đặc tả kỹ thuật |
