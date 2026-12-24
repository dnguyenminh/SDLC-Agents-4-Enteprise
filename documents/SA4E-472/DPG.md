# DPG — SA4E-472 Self-RAG retrieval gate (extension)



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.selfRagEnabled (mặc định TẮT), selfRagRetrieveThreshold 0.5, selfRagSegmentThreshold 0.6, selfRagMaxRetryRounds 2, selfRagRetryTokenBudget 2000, selfRagGraderTimeoutMs 2000. Extension đọc từ GET /api/admin/config (cache 30 s).
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): Chạy với LLM không-production để lấy bằng chứng (U-C1).
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

