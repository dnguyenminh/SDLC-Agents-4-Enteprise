# DPG — SA4E-473 Multimodal ingest (drawio, Office, ảnh, PDF scan)



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.multimodalMaxBytes 20000000, multimodalConvertTimeoutMs 30000, multimodalOcrMinChars 20, multimodalVlmEnabled (bật); trạng thái kbRagStatus.ocrProviderStatus.
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): Cài tesseract (+pdftoppm) hoặc cấu hình LLM đọc ảnh trên production nếu cần ảnh/PDF scan; nếu không, trạng thái là not_configured và ảnh bị từ chối rõ ràng.
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

