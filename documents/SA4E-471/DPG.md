# DPG — SA4E-471 Doc-graph lifecycle + multi-hop



## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.docGraphEnabled (mặc định TẮT), docGraphMaxDepth 2 (trần 3), docGraphNodeCap 200; trạng thái kbRagStatus.docGraphEdgeCount.
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): P-12: sau backup production, npm run kb:docgraph:backfill:plan rồi :apply (KB_CHUNK_ALLOW_WRITE, KB_CHUNK_BACKUP_VERIFIED, KB_CHUNK_ALLOW_PROD=1).
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.

