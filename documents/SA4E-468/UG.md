# User Guide — Dọn hàng đợi enrichment của Knowledge Base (SA4E-468)
> **Dành cho:** người vận hành (operator) Knowledge Base · **Ticket:** SA4E-468 (Epic SA4E-459)
> **Phiên bản tài liệu:** 2.1 · **Ngày:** 2026-12-25 · **Build:** nhánh SA4E-445, commit code `d4ea1cef`
> **Bằng chứng:** mọi kết quả dưới đây chạy thật ngày 2026-12-24 trên build này, đọc từ database UAT `sa4e_db_uat` ở chế độ chỉ đọc. Không lệnh ghi nào được chạy. Chưa có lệnh nào chạy trên production.

## 1. Tính năng này làm gì?
Knowledge Base có một hàng đợi công việc làm giàu dữ liệu (gắn thẻ, phân tích mã). Hàng đợi đang tồn đọng nhiều việc và rất nhiều việc đã thất bại. Bộ lệnh của SA4E-468 giúp bạn:
- xem hàng đợi đang tồn đọng và hỏng ở đâu;
- đưa việc có thể làm lại vào hàng đợi, phân loại việc không thể làm lại sang trạng thái dead-letter (vẫn giữ lại, không xóa);
- chủ động bật việc xem các kết quả "worker finding" trong tìm kiếm (mặc định ẩn).

Mọi lệnh ghi mặc định chỉ chạy ở chế độ xem trước (PLAN) và chỉ ghi khi bạn đặt đủ biến môi trường bảo vệ.

## 2. Xem tình hình hàng đợi (an toàn, chỉ đọc)
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `cd backend` rồi chạy `$env:KB_BACKLOG_TARGET_DB='sa4e_db_uat'; npm run kb:backlog:metrics` | Dòng đầu ghi `mode: PLAN`, sau đó là một khối JSON |
| 2 | Đọc `queue.byStatus` | Kết quả thật: `PENDING 9134`, `PROCESSING 0`, `COMPLETED 83249`, `FAILED 15372` |
| 3 | Đọc `queue.failedByErrorClass` | `context_overflow 14886`, `symbol_not_found 292`, `network 91`, `provider_5xx 53`, `duplicate_live 49`, `invalid_utf8 1` |
| 4 | Đọc `queue.duplicateLiveTasks` và `liveRowsWithoutHash` | `1` và `468` |
| 5 | Đọc `thresholds.passed` | `false`. Danh sách `violations` nêu từng chỉ số vượt ngưỡng (ví dụ `queue.pending` 9134 so với 100) |
| 6 | Đọc `corpus.entriesByType` | `WORKER_FINDING` là `28590` trong tổng `34638` mục |

Key Elements của kết quả:
| Thành phần | Ý nghĩa |
|---|---|
| `queue.byStatus` | Số việc theo trạng thái |
| `queue.failedNonTerminal` / `failedDeadLettered` | Việc lỗi còn làm lại được (`15302`) và việc đã chuyển dead-letter (`70`) |
| `thresholds.violations` | Chỉ số nào chưa đạt ngưỡng chấp nhận |
| `corpus.entriesByType` | Số mục theo loại trong Knowledge Base |

## 3. Xem trước việc đưa lại vào hàng đợi (không ghi)
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `npm run kb:backlog:requeue:plan` | `requeued: 0`, `candidates.actionable: 0`; trường `contextOverflowPolicy` giải thích vì sao 14886 việc `context_overflow` chưa được đưa lại |
| 2 | `npm run kb:backlog:drain:plan` | `mode: PLAN`, `passes: []`, `pendingByType`: `CODE_ENRICHMENT 3911`, `TAG_ENRICHMENT 5223` |
| 3 | `$env:KB_BACKLOG_PROJECT='default'; npm run kb:backlog:hash:plan` | `projectScope: "default"`, `scanned: 1`, `remainingDuplicateGroups: 0` |

Lưu ý: lệnh `hash` bắt buộc đặt `KB_BACKLOG_PROJECT`. Thiếu biến này, lệnh dừng với `KB_BACKLOG_PROJECT_REQUIRED`.

## 4. Chạy thật trên UAT (ghi dữ liệu)
Chỉ làm sau khi đã sao lưu và được người phụ trách đồng ý. Chưa thực hiện trong đợt này.
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Sao lưu database (`npm run db:uat:backup`) | File `.dump` trong `backend/backups/` |
| 2 | Đặt `KB_BACKLOG_ALLOW_WRITE=1`, `KB_BACKLOG_BACKUP_VERIFIED=1`, `KB_BACKLOG_TARGET_DB=sa4e_db_uat` trong môi trường | Dòng đầu của lệnh hiện các biến này |
| 3 | `npm run kb:backlog:drain:apply` | `mode: APPLY`; số việc đưa lại, số việc chuyển dead-letter được in ra |
| 4 | Chạy lại `npm run kb:backlog:metrics` | Số `PENDING` và `failedNonTerminal` giảm, không dòng nào bị xóa |
Chạy trên production là việc của quản trị, cần thêm `KB_BACKLOG_ALLOW_PROD=1` (xem user-actions.md, mục P-5 đến P-7).

## 5. Xem worker finding trong tìm kiếm
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Gọi `mem_search` với `query` và `limit` như bình thường | Kết quả không gồm worker finding (mặc định) |
| 2 | Gọi lại với `include_worker_findings: true` mà không có `source_prefix` | Từ chối: `include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")` |
| 3 | Gọi với `include_worker_findings: true` và `source_prefix: "worker-findings/<sessionId>/"` | Tìm kiếm chạy, chỉ trong phạm vi phiên đó |
Kết quả thật ở bước 2 và bước 3 lấy từ instance thử riêng của build này (corpus rỗng, nên bước 3 trả "No knowledge found").

## 6. Xử lý sự cố (theo hiện tượng)
| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Lệnh `:apply` dừng ngay, thoát mã 2, thông báo `KB_BACKLOG_WRITE_NOT_ALLOWED: set KB_BACKLOG_ALLOW_WRITE=1` (thật) | Chưa đặt biến cho phép ghi | Đặt `KB_BACKLOG_ALLOW_WRITE=1` và xác nhận đã sao lưu bằng `KB_BACKLOG_BACKUP_VERIFIED=1` |
| `kb:backlog:metrics` báo `KB_BACKLOG_MODE_CONFLICT: this command is read-only` (thật) | Bạn đặt `KB_BACKLOG_MODE=apply` cho lệnh chỉ đọc | Bỏ biến `KB_BACKLOG_MODE` |
| `hash:plan` báo `KB_BACKLOG_PROJECT_REQUIRED` (thật) | Thiếu phạm vi project | Đặt `KB_BACKLOG_PROJECT=<project>` |
| Lệnh từ chối vì database đích | Đích không phải UAT hoặc chưa được phép dùng production | Đặt `KB_BACKLOG_TARGET_DB=sa4e_db_uat`; production cần chỉ thị của quản trị |
| `requeue:plan` luôn cho `actionable: 0` | 14886 việc `context_overflow` bị giữ lại có chủ đích cho đến khi bản sửa ước lượng token đã chạy trong backend | Sau khi triển khai bản sửa, đặt `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` |
| `include_worker_findings` bị từ chối | Thiếu `source_prefix` | Thêm `source_prefix` đúng dạng phiên |
| Tìm kiếm không còn thấy worker finding | Cờ mặc định tắt | Chỉ bật cờ khi cần, kèm `source_prefix` |

## 7. Câu hỏi thường gặp
**Có xóa việc thất bại không?** Không. Việc không làm lại được chỉ được đánh dấu dead-letter và vẫn xem được.

**Vì sao worker finding bị ẩn mặc định?** Chúng chiếm khoảng 82,5% corpus (28590 trên 34638). Ẩn đi để kết quả tìm kiếm không bị nhiễu.

**Khác nhau giữa PLAN và APPLY?** PLAN chỉ đọc và in kế hoạch. APPLY ghi thật và cần đủ biến bảo vệ.

**Biến cấu hình, mã lỗi đầy đủ, danh sách endpoint ở đâu?** Trong TDD của SA4E-468 và `documents/SA4E-468/evidence/`, không lặp lại ở đây.

## 8. Tài liệu liên quan
BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT, DPG của SA4E-468 trong `documents/SA4E-468/`. Thao tác production nằm ở `.agents/tasks/sa4e-459-complete/user-actions.md`.
