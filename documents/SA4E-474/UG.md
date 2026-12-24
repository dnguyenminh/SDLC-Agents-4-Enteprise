# User Guide — KB tự học từ câu trả lời (self-learning)

> Dành cho: quản trị viên backend · Phiên bản: 2.0 (2026-12-24) · UAT: chưa chạy · Ticket: SA4E-474 (Epic SA4E-459)

## 1. Self-learning là gì?

Khi bật, mỗi câu trả lời có trích dẫn KB sẽ:

- ghi lại trích dẫn thật (mục nào được dùng, ở đoạn nào),
- chấm điểm chất lượng cho mục được trích dẫn,
- đưa mục USER được dùng nhiều vào hàng chờ đề xuất nâng lên PROJECT để quản trị duyệt.

Phản hồi tốt/xấu (`mem_outcome`) làm đổi điểm và thứ hạng tìm kiếm. Mục bị từ chối không được đề xuất lại trong thời gian chờ.

Mặc định: **TẮT**.

## 2. Bật self-learning — từng bước

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở trang admin → **Configuration** → nút **kbRag** | Bảng kbRag hiện |
| 2 | Bấm ô đánh dấu của `selfLearningEnabled` | Ô có dấu tích, thông báo `applied, no restart` |
| 3 | Dùng hệ thống như bình thường (hỏi đáp có trích dẫn KB) | Các bộ đếm ở trang KB Quality tăng dần |

![Các dòng self-learning trong mục kbRag](diagrams/screenshot-config-kbrag-selflearning.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| `selfLearningEnabled` | Dòng có ô đánh dấu | Bật/tắt tự học |
| `selfLearningCooldownDays` | Ô số (30) | Số ngày một mục bị từ chối không được đề xuất lại |
| `selfLearningJunkQualityFloor` | Ô số (20) | Mục có điểm dưới mức này không bao giờ vào hàng chờ |
| `selfLearningMinSummaryChars` | Ô số (3) | Mục có tóm tắt ngắn hơn mức này bị coi là rác |

## 3. Theo dõi kết quả trên trang KB Quality

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Bấm **KB Quality** ở menu trái | Trang KB Quality mở |
| 2 | Đọc hàng thẻ thứ hai | Bốn bộ đếm: Citations recorded, Entries scored, Promotion candidates, Promote rate |

![Trang KB Quality với bốn bộ đếm self-learning](diagrams/screenshot-kb-quality-selflearning.png)

| Thành phần | Vị trí trên ảnh | Ý nghĩa |
|---|---|---|
| Citations recorded | Thẻ thứ nhất hàng hai | Số trích dẫn thật đã ghi |
| Entries scored | Thẻ thứ hai | Số mục đã có điểm chất lượng |
| Promotion candidates | Thẻ thứ ba | Số mục đang chờ duyệt nâng cấp |
| Promote rate | Thẻ thứ tư | Tỷ lệ được duyệt; `n/a` khi chưa có quyết định nào |
| Quality Distribution | Biểu đồ dưới | Số mục theo khoảng điểm |

Ảnh chụp từ máy thử mới nên các bộ đếm là 0. Có thể xem cùng số liệu bằng lệnh `cd backend; npm run kb:selflearning:stats`.

## 4. Duyệt đề xuất nâng cấp

Quản trị viên có quyền `KB_PROMOTE` duyệt hoặc từ chối đề xuất trong hàng chờ. Duyệt: mục chuyển từ USER sang PROJECT. Từ chối: mục vào thời gian chờ `selfLearningCooldownDays` ngày.

## 5. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Bộ đếm luôn 0 | `selfLearningEnabled` tắt, hoặc chưa có câu trả lời nào có trích dẫn | Bật cờ; dùng hỏi đáp có trích dẫn |
| Có trích dẫn nhưng Entries scored không tăng | Cờ tắt: trích dẫn vẫn ghi, nhưng không chấm điểm và không đề xuất | Bật cờ |
| Một mục không bao giờ được đề xuất | Điểm dưới `selfLearningJunkQualityFloor` hoặc đang trong thời gian chờ | Kiểm tra điểm của mục; đợi hết thời gian chờ |

## 6. FAQ

- **Có lưu thông tin cá nhân không?** Không. Email, mật khẩu, khóa bí mật bị che trước khi lưu; điểm chỉ là con số.
- **Tắt cờ có xóa dữ liệu đã học không?** Không.

## 7. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG của SA4E-474
- `evidence/ac-test-map.md`
