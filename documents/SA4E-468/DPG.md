# DPG — SA4E-468 Backlog drain + corpus visibility



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: Cờ theo lời gọi include_worker_findings (mặc định không đổi).
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): U-C3 drain apply trên UAT; P-8..P-11 (ngưỡng Q-1, requeue 15.372 dòng, xử lý trùng + backfill content_hash trước migration 009, đo impact cờ).
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

