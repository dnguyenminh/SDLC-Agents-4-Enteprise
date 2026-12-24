# SA4E-459 — việc dành cho bạn (production, Jira, phần không làm được ở đây)

Cập nhật 2026-12-24 (Wave D, nhánh `SA4E-445`, commit code cuối `d4ea1cef`). Agent không push, không chuyển trạng thái Jira, không chạy migration/drain/apply/backfill nào trên production `sa4e_db`. Mọi test PostgreSQL chạy trên `sa4e_db_uat` trong schema tách biệt và đã xóa sau khi chạy.

## 1. Thao tác production (chỉ bạn làm, theo thứ tự)

| # | Ticket | Việc | Lệnh / ghi chú |
|---|---|---|---|
| P-1 | 467 | Backup `sa4e_db` và thử restore | `cd backend; npm run db:backup` |
| P-2 | 460/461 | Cài kho chunk (migration 010 + 020) trong cửa sổ bảo trì | `npm run kb:chunk:migrate:plan`, rồi `:apply`, rồi `:verify`. Cần trước khi bật hybrid: nếu thiếu, `mem_search` trả `HYBRID_CHUNK_SCHEMA_MISSING` |
| P-3 | 467 | Vector store v2 | `npm run kb:vector:migrate:plan` → `:apply`; `npm run kb:vector:drain:plan` → `:apply` (REINDEX khóa ACCESS EXCLUSIVE); `npm run kb:vector:verify` |
| P-4 | 462 | Migration 022 (generation) trên UAT rồi production | Health generation báo `MIGRATION_V022_NOT_APPLIED` cho tới khi áp |
| P-5 | 468 | Trước migration 009: xử lý dòng trùng và backfill `content_hash` | UAT hiện có `duplicateLiveTasks = 1` (`documents/SA4E-468/evidence/phase-0-backlog/metrics-uat-read-only.json`). Migration 009 dừng có lỗi nếu không tạo được index dedupe |
| P-6 | 468 | Drain/requeue backlog trên UAT trước (sau backup UAT), rồi production sau backup | `KB_BACKLOG_TARGET_DB=sa4e_db_uat npm run kb:backlog:drain:apply` (điều kiện ghi), `npm run kb:backlog:requeue:plan` → `:apply`, `npm run kb:backlog:metrics`; lưu log cạnh `drain-plan-uat-read-only.log` |
| P-7 | 468 | SM duyệt ngưỡng backlog Q-1 | Trên Jira SA4E-468 |
| P-8 | 471 | Backfill doc-graph cho dữ liệu cũ | Sau backup: `npm run kb:docgraph:backfill:plan` → `:apply` với `KB_CHUNK_ALLOW_WRITE`, `KB_CHUNK_BACKUP_VERIFIED`, `KB_CHUNK_ALLOW_PROD=1` |
| P-9 | 469 | Tải mô hình reranker lên máy production (một lần) | `npm run kb:reranker:fetch` (`onnx-community/bge-reranker-v2-m3-ONNX`, ~544 MB); đối chiếu mã băm với `documents/SA4E-469/evidence/model-manifest.json`. Trong workspace này mô hình đã có ở `.code-intel/models-cache` |
| P-10 | 473 | Cài `tesseract` (+ `pdftoppm`) hoặc cấu hình LLM đọc ảnh nếu cần ingest ảnh/PDF scan | Không có thì `ocrProviderStatus = not_configured` và ảnh bị từ chối rõ ràng (0 mục) |
| P-11 | 460 | (Tùy chọn) re-ingest hàng loạt để điền `heading_path`/`page` cho entry cũ | Re-ingest đã idempotent |
| P-12 | 461 | GHCR publish image (từ đợt deploy 2026-12-22) | Cần PAT có `write:packages` |

## 2. Chọn cờ trên màn hình cấu hình (Configuration → kbRag)

Mọi cờ mặc định TẮT (trừ `multimodalVlmEnabled`). Bật cờ có hiệu lực ngay, không restart; env `KB_*` sẽ khóa dòng.

| Cờ | Đề xuất cho production | Điều kiện trước |
|---|---|---|
| `hybridSearchEnabled` | Bật sau P-2, thử trên UAT trước | Kho chunk đã cài; chấp nhận thay đổi kết quả `mem_search` (4 bộ test hành vi cũ đổi khi bật, xem `documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md`) |
| `rerankerEnabled` | Bật cùng hybrid nếu chấp nhận thêm ~1,3–1,9 s/lần tìm trên CPU | P-9; hybrid bật |
| `cragEnabled`, `docGraphEnabled` | Tùy chọn | hybrid bật (doc-graph: P-8) |
| `selfRagEnabled`, `selfLearningEnabled` | Bật sau khi có bằng chứng LLM thật (mục 4) | LLM đã cấu hình |
| `webIngestEnabled` + `webIngestAllowlist` | Chỉ bật với danh sách tên miền tin cậy | — |

## 3. Chuyển trạng thái Jira đề xuất (agent không thực hiện)

Các story đang ở trạng thái Done trên Jira từ trước khi có code (SA4E-469..478) hoặc trước khi sửa. Đề xuất, sau khi bạn review nhánh và merge:

| Ticket | Đề xuất | Lý do |
|---|---|---|
| SA4E-460, 463, 469, 470, 471, 473, 474, 478 | Giữ Done (hoặc mở lại → "Verify" → UAT → Done nếu quy trình yêu cầu UAT cho code mới) | Mọi AC PASS; code mới nằm trên nhánh `SA4E-445`, chưa merge/deploy |
| SA4E-461 | Giữ Done sau khi bạn chốt mặc định của cờ hybrid | AC PASS; cờ có trên màn hình |
| SA4E-462 | "Start UAT" → UAT, chờ bằng chứng LLM thật (AC3.9) | 8/9 PASS, AC3.9 cần LLM thật |
| SA4E-472 | "Start UAT" → UAT, chờ bằng chứng LLM thật (F.8) | 7/8 PASS |
| SA4E-467 | READY FOR PRODUCT, chờ P-1..P-3 | A.2 là apply production |
| SA4E-468 | Mở lại "Fix bugs"/IN PROGRESS hoặc giữ ở UAT cho tới P-5..P-7 + B.12 | 5 PARTIAL cần ghi dữ liệu UAT/production và bộ câu hỏi có nhãn |
| SA4E-459 (Epic) | Giữ mở cho tới khi 462/467/468/472 xong | |

## 4. Không làm được trong môi trường này

| Hạng mục | Vì sao | Cách làm |
|---|---|---|
| U-C1 Bằng chứng LLM thật: SA4E-462 AC3.9 (UG còn `[EVIDENCE REQUIRED]`), SA4E-472 F.8, VLM thật của SA4E-473 G.3 | Máy này không có LLM không-production: không có `LLM_*` trong `backend/.env*` hay shell, Ollama 127.0.0.1:11434 không chạy | `ollama serve` + `ollama pull qwen2.5:7b` (hoặc đặt `LLM_PROVIDER`/`LLM_BASE_URL`/`LLM_MODEL`/`LLM_API_KEY` tới endpoint UAT); áp P-4 trên UAT; `cd backend; npx vitest run src/modules/memory/generation src/server/routes/__tests__/generate-routes.it.test.ts`; gọi `POST /api/v1/generate` trên UAT; lưu transcript (không có secret) vào `documents/SA4E-462/evidence/` |
| OCR provider trên production | Chưa cấu hình trên máy production (trên máy này `ocrProviderStatus = ready` nhờ tesseract cục bộ) | P-10 |
| SA4E-468 B.12 (đo recall/noise/p95 khi bật `include_worker_findings`) | Cần bộ câu hỏi có nhãn: worker finding nào được coi là đúng | PO cung cấp 20–30 câu hỏi có nhãn; chạy trên UAT với cờ tắt/bật |
| SA4E-468 "after" evidence (B.9), B.2, B.3, B.13 | Cần ghi dữ liệu UAT/production | P-5, P-6, P-7 |
| ~~U-C2 stack `sa4e_db_test` @5433~~ | **Không còn cần**: các test PG trước đây gắn cứng vào stack này (461 TC-04..06, 460 IT-460-PG-01, BR16) nay chạy trên schema tách biệt của `sa4e_db_uat` và đã đạt | — |

## 5. Dọn dẹp tùy chọn

- `sa4e_db_uat` còn 23 schema test cũ (đếm lúc 2026-12-24 cuối ngày) (`sa4e_pg_rt_*`, `sa4e_467_it_*`, `sa4e_459_gate_*`) từ các lần chạy trước bị ngắt giữa chừng. Không ảnh hưởng gì; có thể xóa bằng `DROP SCHEMA … CASCADE` theo đúng tiền tố. Agent không xóa vì là thao tác không đảo ngược được.
- Instance thử tách biệt dùng để chụp ảnh UG (cổng 48799, thư mục tạm `%TEMP%\sa4e-ug-*`) đã được dừng; có thể xóa các thư mục tạm đó.

## 6. Ghi chú đợt rà soát UG (2026-12-25)
- SA4E-467: `npm run kb:vector:verify` trên UAT thoát mã 1 chỉ vì mục V-1 so tổng dòng với con số cũ 2591 (hiện 2835 do thêm dòng live). Mọi mục an toàn dữ liệu đạt. Cập nhật giá trị kỳ vọng của V-1 là quyết định của bạn.
- SA4E-462: `GET /api/v1/generate/<id>` trên instance chưa áp migration 022 trả HTTP 500 `RAG_GENERATION_FAILED` thay vì 404. Đã ghi trong UG mục 3; áp P-4 là cách xử lý.
- UG của 462, 468, 467 đã viết lại hoặc kiểm lại bằng lệnh chạy thật (chỉ đọc trên UAT; instance tách biệt đã dừng).