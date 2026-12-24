# DPG — SA4E-470 CRAG — tìm kiếm tự sửa



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.cragEnabled (mặc định TẮT), cragThreshold 0.35, cragMaxRounds 2, cragTokenBudget 1200.
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): Không có; bật cờ khi muốn.
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

