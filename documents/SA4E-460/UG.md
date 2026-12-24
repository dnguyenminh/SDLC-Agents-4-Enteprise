# User Guide — Kho chunk của KB: tài liệu dài được chia đoạn và tìm theo nghĩa

> Dành cho: người dùng `mem_ingest` / `mem_ingest_file` và người vận hành backend · Phiên bản: 2.0 (2026-12-24) · UAT: migration 010 đã áp trên UAT · Ticket: SA4E-460 (Epic SA4E-459)

## 1. Tính năng này làm gì?

Khi bạn đưa một tài liệu dài vào KB, hệ thống chia nó thành nhiều đoạn (chunk) theo tiêu đề, che khóa bí mật và thông tin cá nhân, rồi tạo một vector cho mỗi đoạn. Nhờ đó tìm kiếm hybrid (SA4E-461) trả về đúng đoạn khớp câu hỏi, kèm vị trí: tiêu đề chứa đoạn (`heading_path`) và trang (`page`, khi file gốc có đánh dấu trang). Đưa lại cùng tài liệu không tạo đoạn trùng.

Tính năng cần kho chunk (migration 010/020) đã được cài trên database. Chưa cài thì tài liệu vẫn được lưu như trước, chỉ không có đoạn.

## 2. Kiểm tra kho chunk đã sẵn sàng chưa

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Gọi `GET /api/v1/kb/chunk/health` với token đăng nhập | HTTP 200, `status: healthy`, `verdict: PASS` khi đã cài |
| 2 | Xem khối `embedding` | `available: true`, `llm_independent: true` (tạo vector không cần LLM) |
| 3 | Gọi `GET /api/v1/kb/chunk/stats` | Số đoạn, số vector, số đoạn bị giữ, số vector lệch mô hình |

Kết quả thật trên máy thử mới chưa cài kho chunk (2026-12-24, HEAD `2af48357`):

```text
GET /api/v1/kb/chunk/health -> 503
"status": "unhealthy", "schema": { "verdict": "ABSENT" },
"checks": { "chunk_table_present": false, ... },
"embedding": { "backend": "onnx", "available": true, "llm_independent": true,
               "model": "Xenova/paraphrase-multilingual-MiniLM-L12-v2" }
```

Bằng chứng cài đặt trên UAT: `evidence/dev-migration-010-uat.log`.

## 3. Đưa một tài liệu dài vào KB

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `mem_ingest_file` với một file markdown dài (trên 4000 ký tự) | `status: ingested` |
| 2 | Gọi lại `GET /api/v1/kb/chunk/stats` | `chunks` tăng nhiều hơn 1, `chunk_vectors` bằng `chunks` |
| 3 | Đưa lại cùng file | Số đoạn không đổi (không tạo trùng) |

## 4. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `/kb/chunk/health` trả 503, `verdict: ABSENT` | Database chưa cài kho chunk | Người vận hành chạy `npm run kb:chunk:migrate:plan` rồi `:apply` theo DPG |
| `/kb/chunk/stats` trả 500 `INTERNAL_ERROR` | Thường là kho chunk chưa cài (xem `/health`) | Kiểm tra `/kb/chunk/health` trước |
| Trả 403 `KB_PROJECT_SCOPE_MISMATCH` | Hỏi số liệu của dự án khác | Chỉ xem dự án của mình |
| `dimension_mismatches` > 0 | Có vector của mô hình khác | Người vận hành chạy lại tạo vector theo DPG |
| `page` để trống | File gốc không có đánh dấu trang | Bình thường; `heading_path` vẫn có |

## 5. FAQ

- **Khóa bí mật có nằm trong vector không?** Không. Văn bản được che trước khi tạo vector.
- **LLM tắt thì sao?** Vẫn tạo được vector; mô hình vector chạy trên máy, không phụ thuộc LLM.
- **Web ingest?** Thuộc SA4E-478 (UG riêng).

## 6. Tài liệu liên quan

- BRD / FSD / TDD / STP / STC / RTM / TEST-REPORT / DPG / SECURITY-ASSESSMENT của SA4E-460 (chi tiết API nằm trong FSD §3.6.6–3.6.7)
- `evidence/`; lời gọi thật: `documents/SA4E-459/evidence/ug-transcripts.md`
