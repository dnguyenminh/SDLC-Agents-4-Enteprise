# DPG — SA4E-469 Reranker cross-encoder (RRF top-50 → top-10)



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.rerankerEnabled (mặc định TẮT), rerankerModelId (onnx-community/bge-reranker-v2-m3-ONNX, cần restart), rerankerTopIn 50, rerankerTopOut 10, rerankerTimeoutMs 3000, rerankerCacheTtlSec 300; trạng thái chỉ đọc kbRagStatus.rerankerModelPresent. Chỉ chạy khi hybridSearchEnabled cũng bật.
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): Tải mô hình một lần trên máy production: cd backend; npm run kb:reranker:fetch (≈544 MB, kiểm mã băm với evidence/model-manifest.json). Mô hình đã có trong .code-intel/models-cache của workspace.
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

