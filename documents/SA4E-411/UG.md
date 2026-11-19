# Hướng Dẫn Sử Dụng — Code Agent 16K

> **Dành cho:** Lập trình viên và thành viên dự án sử dụng extension **SDLC Agents 4 Enterprise** trong Kiro  
> **Ticket:** SA4E-411 · **Phiên bản tài liệu:** 3.0 · **Phiên bản extension:** 1.55.21  
> **Ngày chụp ảnh:** 2026-11-18 · **Trạng thái UAT:** Đã hoàn tất UAT — Chờ PO xác nhận

---

## 1. Code Agent 16K là gì?

**Code Agent 16K** là bộ tính năng hỗ trợ lập trình bằng AI trong extension **SDLC Agents 4 Enterprise** trên Kiro, được tối ưu để làm việc ổn định ngay cả với các mô hình AI có bộ nhớ ngữ cảnh nhỏ (~16K token) như mô hình chạy cục bộ trên máy bạn. Thay vì nạp cả tệp mã nguồn dài gây chậm hoặc tràn ngữ cảnh, công cụ tự động chọn đúng phần mã và tài liệu liên quan nhất cho câu hỏi của bạn. Bạn có thể trò chuyện với trợ lý dự án, theo dõi tiến độ kế hoạch trực quan, và sao chép nhanh ngữ cảnh của bất kỳ lớp hay hàm nào chỉ bằng một lệnh.

---

## 2. Chuẩn bị & kiểm tra kết nối

Trước khi bắt đầu, hãy đảm bảo extension **SDLC Agents 4 Enterprise** phiên bản **1.55.21** đã được cài đặt trong Kiro và dịch vụ hỗ trợ đang hoạt động bình thường.

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Mở thư mục dự án của bạn trong Kiro | Cửa sổ Kiro tải xong dự án; thanh trạng thái dưới cùng hiển thị `✓ SDLC Agents` |
| 2 | Nhấn vào biểu tượng **SDLC Agents** (màu tím) ở thanh dọc bên trái | Panel **SDLC AGENTS 4 ENTERPRISE: SDLC AGENTS** mở ra ở cột trái |
| 3 | Kiểm tra dòng `Backend Target` và mục `MCP Wrapper Server` | `Backend Target` trỏ tới `http://127.0.0.1:48721` và `MCP Wrapper Server` hiển thị `Status: Running` |
| 4 | Nhấn **Dashboard** trong mục **Knowledge Base** (tùy chọn) | Màn hình **KB Dashboard** mở ra với số liệu thực tế về tài liệu và ký hiệu mã đã được lập chỉ mục |

![Màn hình kiểm tra kết nối trên panel SDLC Agents 4 Enterprise trong Kiro](diagrams/ug-sa411-01-sdlc-agents-panel.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| `Backend Target http://127.0.0.1:48721` | Cột trái, dòng đầu tiên | Xác nhận extension đang kết nối đúng tới máy chủ hỗ trợ cục bộ |
| `Logged in as admin` | Ngay dưới `Backend Target` | Trạng thái tài khoản đang đăng nhập vào kho tri thức |
| `Knowledge Base` (`Dashboard`, `Graph`, `Tags`, `Quality`, `Analytics`) | Cột trái, nhóm giữa | Lối tắt mở các bảng theo dõi tri thức và mã nguồn của dự án |
| `MCP Wrapper Server` — `Status: Running Port 9183` | Cột trái, nhóm dưới | Xác nhận cầu nối công cụ AI đang chạy và sẵn sàng nhận lệnh |
| `KB Dashboard` (`KB Entries: 4,418`, `Code Symbols: 41,310`) | Giữa trái | Cho biết dự án đã lập chỉ mục sẵn mã nguồn và tài liệu để trợ lý tra cứu |
| `✓ SDLC Agents` | Thanh trạng thái dưới cùng | Đèn báo nhanh extension đang hoạt động ổn định |

---

## 3. Hỏi đáp & theo dõi kế hoạch với Agentic Chat

Bạn dùng khung trò chuyện **SDLC CHAT** để đặt câu hỏi về mã nguồn, giao tác vụ cho trợ lý, hoặc khôi phục lại phiên làm việc đang tạm dừng; đồng thời theo dõi tiến độ từng giai đoạn ngay trên **Plan Canvas**.

### 3.1. Trò chuyện và cấu hình mô hình AI

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Mở tab **SDLC CHAT** ở panel phía dưới (hoặc nhấn `Ctrl+Shift+P` → chọn `SDLC Agents: Settings` để kiểm tra mô hình AI) | Khung **SDLC PIPELINE** hiển thị nhãn màu xanh `connected` ở góc phải trên |
| 2 | Kiểm tra mô hình đang chọn ở góc dưới bên phải khung chat (ví dụ `qwen-text`) và chế độ `Autopilot` | Mô hình sẵn sàng; nếu cần đổi nhà cung cấp hoặc kiểm tra kết nối, cuộn xuống cuối tab **SDLC Pipeline Settings** và nhấn nút **Test LLM** |
| 3 | Nhập yêu cầu vào ô `Ask a question or describe a task...` hoặc chọn một nút tác vụ nhanh (như `Show pipeline status`, `Resume paused pipeline`), rồi nhấn nút gửi `↑` | Trợ lý tiếp nhận yêu cầu, tự chọn ngữ cảnh gọn nhẹ và phản hồi ngay trong phiên chat |
| 4 | Khi cần tạo cuộc trò chuyện mới, nhấn dấu `+` cạnh tab hội thoại hiện tại (ví dụ `Chat 8`) | Một tab hội thoại mới được tạo, tách biệt ngữ cảnh với phiên trước |

![Màn hình SDLC CHAT và SDLC Pipeline Settings trong Kiro](diagrams/ug-sa411-02-agentic-chat.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Tab `SDLC CHAT` & tiêu đề `SDLC PIPELINE` | Thanh tiêu đề panel dưới | Không gian trò chuyện chính với trợ lý dự án |
| Nhãn `connected` màu xanh lá | Góc trên bên phải `SDLC CHAT` | Báo hiệu khung chat đã kết nối thông suốt với máy chủ |
| Các nút tác vụ nhanh (`Create BRD from ticket`, `Create FSD from ticket`, `Full pipeline`, `Show pipeline status`, `Resume paused pipeline`) | Giữa panel `SDLC CHAT` | Gọi nhanh các quy trình thường dùng hoặc tiếp tục luồng việc bị gián đoạn sau khi tải lại Kiro |
| Ô nhập `Ask a question or describe a task...` & nút `↑` | Đáy panel `SDLC CHAT` | Nơi nhập câu hỏi, yêu cầu giải thích mã hoặc mã ticket dự án |
| Bộ chọn `qwen-text ▾` và công tắc `Autopilot` | Góc dưới bên phải `SDLC CHAT` | Chọn mô hình AI đang dùng và bật/tắt chế độ tự động thực thi các bước |
| Bảng `SDLC Pipeline Settings` (`LLM Provider: LMStudio`, `http://localhost:1234/v1`, `Model: qwen-text`) | Nửa trên giữa màn hình | Nơi xem và chỉnh nhà cung cấp AI, địa chỉ máy chủ mô hình và tên mô hình |

### 3.2. Theo dõi tiến độ kế hoạch trên Plan Canvas

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Nhấn `Ctrl+Shift+P` để mở Command Palette | Hộp tìm lệnh hiện ra ở đầu cửa sổ Kiro |
| 2 | Gõ `Plan Canvas` và chọn `SDLC Agents: Open Plan Canvas` | Tab **Plan Canvas** mở ra, hiển thị thẻ tiến độ và bảng chi tiết các giai đoạn |
| 3 | Xem màu trạng thái từng giai đoạn hoặc nhấn nút **Refresh** ở góc trên bên phải | Dữ liệu mới nhất của các giai đoạn (`Requirements`, `Specification`, `Design`, `Test Planning`, `Implementation`, `Testing`, `Deployment`) được cập nhật tức thì |

![Màn hình Plan Canvas hiển thị tiến độ các giai đoạn trong Kiro](diagrams/ug-sa411-03-plan-canvas.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Tiêu đề hạng mục (ví dụ `F1-MEMORY-KB — Pipeline Status`) | Trên mỗi khối tiến độ | Tên tính năng hoặc gói công việc đang được theo dõi |
| Nút `Refresh` màu tím | Góc trên bên phải `Plan Canvas` | Tải lại trạng thái mới nhất của toàn bộ bảng tiến độ |
| Hàng thẻ giai đoạn (`Requirements`, `Specification`, `Design`... đến `Deployment`) | Dưới tiêu đề mỗi hạng mục | Thanh tiến độ trực quan; thẻ viền xanh lá báo hiệu giai đoạn đã hoàn tất |
| Bảng `Phase \| Status \| File \| Updated` | Dưới hàng thẻ giai đoạn | Liệt kê trạng thái (`done` / `not_started`), tên tài liệu đầu ra và thời điểm cập nhật gần nhất |

---

## 4. Lấy ngữ cảnh nhanh cho một symbol

Khi muốn dán nhanh định nghĩa và các phần mã liên quan của một lớp hoặc hàm vào câu hỏi cho AI mà không phải tự tìm thủ công nhiều tệp, hãy dùng lệnh **Get AI Context for Symbol**.

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Mở một tệp mã nguồn trong Kiro (ví dụ `backend/src/engine/agent-tools/core-tools.ts`) | Tệp mở ra trong vùng soạn thảo ở giữa |
| 2 | Đặt con trỏ vào đúng tên lớp, hàm hoặc biến cần tra cứu (ví dụ `CoreAgentTools` tại dòng 29) | Thanh breadcrumb phía trên hiển thị đường dẫn tới `CoreAgentTools` và thanh trạng thái hiện `Ln 29, Col 17` |
| 3 | Nhấn `Ctrl+Shift+P` → gõ `Get AI Context` → chọn `SDLC Agents: Get AI Context for Symbol` | Khung **NOTIFICATIONS** ở góc dưới bên phải hiện thông báo `Context for "CoreAgentTools" copied to clipboard.` |
| 4 | Nhấn `Ctrl+V` vào khung chat AI bất kỳ | Đoạn ngữ cảnh gọn nhẹ của `CoreAgentTools` đã sẵn sàng trong clipboard để dán ngay |

![Thông báo sao chép ngữ cảnh thành công cho symbol CoreAgentTools trong Kiro](diagrams/ug-sa411-04-ai-context-symbol.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Đường dẫn breadcrumb `... > core-tools.ts > CoreAgentTools` | Ngay dưới thanh tab tệp đang mở | Xác nhận con trỏ đang đứng đúng bên trong ký hiệu `CoreAgentTools` |
| Dòng mã được chọn (`export class CoreAgentTools {`, dòng 29) | Giữa vùng soạn thảo | Vị trí con trỏ dùng để xác định đối tượng cần gom ngữ cảnh |
| Khung `NOTIFICATIONS` — biểu tượng `(i)` & chữ `Context for "CoreAgentTools" copied to clipboard.` | Góc dưới bên phải | Xác nhận đã lấy xong ngữ cảnh và sao chép thành công vào bộ nhớ tạm |
| Chỉ báo vị trí `Ln 29, Col 17` | Thanh trạng thái dưới cùng | Giúp đối chiếu nhanh dòng và cột hiện tại của con trỏ |

---

## 5. Luồng ngoại lệ — Gọi lệnh khi chưa mở file nào

Nếu bạn chạy lệnh lấy ngữ cảnh khi chưa mở bất kỳ tệp mã nguồn nào trong Kiro, extension sẽ không gây lỗi mà nhắc rõ việc cần làm tiếp theo.

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Đóng toàn bộ các tab đang mở trong vùng soạn thảo (màn hình chỉ hiện biểu tượng **KIRO** ở giữa) | Không có tệp mã nào đang hoạt động |
| 2 | Nhấn `Ctrl+Shift+P` → chọn `SDLC Agents: Get AI Context for Symbol` | Khung **NOTIFICATIONS** hiện cảnh báo màu vàng `No active editor. Open a file first.` |
| 3 | Mở lại tệp mã cần xem, đặt con trỏ lên tên lớp/hàm rồi chạy lại lệnh | Lệnh hoạt động bình thường và sao chép ngữ cảnh vào clipboard |

![Cảnh báo màu vàng khi gọi lệnh Get AI Context lúc chưa mở tệp mã nào](diagrams/ug-sa411-05-no-active-editor.png)

**Key Elements (ảnh trên):**

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|-----------|-----------------|---------|
| Vùng soạn thảo trống với biểu tượng `KIRO` | Trung tâm màn hình | Cho thấy hiện không có tệp mã nào đang mở |
| Khung `NOTIFICATIONS` — tam giác vàng `⚠` & dòng `No active editor. Open a file first.` | Góc dưới bên phải | Thông báo hướng dẫn người dùng mở một tệp mã trước khi chạy lại lệnh |

---

## 6. Xử lý sự cố

| Hiện tượng bạn thấy | Nguyên nhân | Cách xử lý |
|---------------------|-------------|------------|
| Nhấn `Get AI Context for Symbol` nhưng hiện `No active editor. Open a file first.` | Bạn chưa mở tệp mã nào hoặc đang chọn vào một tab bảng điều khiển thay vì tệp mã | Mở một tệp mã nguồn, nhấp chuột vào vùng code rồi chạy lại lệnh |
| Hiện cảnh báo `No symbol found at cursor position.` | Con trỏ đang nằm ở dòng ghi chú hoặc dòng trống | Di chuyển con trỏ vào đúng tên lớp, hàm hoặc biến rồi gọi lại lệnh |
| Panel **SDLC CHAT** không hiện chữ `connected` màu xanh | Dịch vụ hỗ trợ cục bộ chưa khởi động hoặc chưa kết nối xong | Kiểm tra mục `MCP Wrapper Server` ở cột trái; đợi vài giây rồi tải lại cửa sổ Kiro (`Developer: Reload Window`) |
| Không thấy phản hồi từ mô hình AI khi gửi câu hỏi | Mô hình AI cục bộ chưa bật hoặc địa chỉ trong cài đặt chưa đúng | Mở `SDLC Agents: Settings` → kiểm tra mục `LLM Provider` → cuộn xuống nhấn **Test LLM** để xác nhận kết nối |
| Command Palette không tìm thấy lệnh `SDLC Agents: Open Plan Canvas` | Bạn đang dùng phiên bản extension cũ hơn **1.55.21** | Cập nhật lên bản **1.55.21** và tải lại cửa sổ Kiro |
| Đang chạy dở một phiên làm việc nhưng Kiro bị đóng hoặc tải lại | Kết nối tạm gián đoạn trong lúc làm việc | Mở lại tab **SDLC CHAT** và nhấn nút **Resume paused pipeline** để tiếp tục từ bước gần nhất |

---

## 7. Câu hỏi thường gặp (FAQ)

**Hỏi: Tôi chỉ chạy mô hình AI cục bộ cấu hình vừa phải (ngữ cảnh khoảng 16K) thì có dùng được không?**  
Đáp: Có. Code Agent 16K được thiết kế riêng cho các mô hình ngữ cảnh gọn nhẹ — hệ thống tự động chọn lọc đúng đoạn mã cần thiết và giữ kích thước hội thoại trong giới hạn an toàn để không bị ngắt giữa chừng.

**Hỏi: Trợ lý có tự ý ghi đè tệp mã trên máy tôi không?**  
Đáp: Không. Khi có đề xuất chỉnh sửa mã, hệ thống chuẩn bị trước thay đổi để bạn xem và xác nhận trước khi áp dụng vào tệp thật; nếu bạn từ chối, tệp gốc trên đĩa được giữ nguyên hoàn toàn.

**Hỏi: Sau khi dùng lệnh `Get AI Context for Symbol`, kết quả nằm ở đâu?**  
Đáp: Kết quả được sao chép thẳng vào bộ nhớ tạm (clipboard) của máy bạn. Ngay khi thấy thông báo xác nhận, bạn chỉ cần nhấn `Ctrl+V` vào khung chat AI hoặc tài liệu đang soạn.

**Hỏi: Nếu tôi tắt Kiro giữa chừng khi đang theo dõi một kế hoạch, tôi có bị mất tiến độ không?**  
Đáp: Không. Tiến độ các bước được lưu lại; khi mở lại Kiro, bạn vào **Plan Canvas** (nhấn **Refresh**) để xem trạng thái mới nhất hoặc nhấn **Resume paused pipeline** trong **SDLC CHAT** để tiếp tục.

**Hỏi: Làm sao biết dự án của tôi đã được lập chỉ mục mã nguồn hay chưa?**  
Đáp: Mở panel **SDLC Agents** ở cột trái → chọn **Dashboard** trong mục **Knowledge Base**. Nếu thấy số liệu `KB Entries` và `Code Symbols` lớn hơn 0, dự án đã sẵn sàng để tra cứu.

---

## 8. Tài liệu liên quan

> 💡 **Lưu ý:** Các sơ đồ kiến trúc, luồng xử lý nội bộ, cấu hình kỹ thuật và mô tả giao diện lập trình nằm trong tài liệu thiết kế kỹ thuật (TDD), không lặp lại trong hướng dẫn người dùng này.

| Tài liệu | Nội dung chính |
|----------|----------------|
| `documents/SA4E-411/BRD.md` | Yêu cầu nghiệp vụ và mục tiêu sản phẩm của Epic Code Agent 16K |
| `documents/SA4E-411/FSD.md` | Đặc tả chi tiết tính năng và quy tắc xử lý |
| `documents/SA4E-411/TDD.md` | Thiết kế kỹ thuật, sơ đồ kiến trúc và tài liệu tham chiếu cấu hình |
| `documents/SA4E-411/STC.md` | Bộ kịch bản kiểm thử hệ thống và tiêu chí nghiệm thu |
