# Tổng hợp kiểm chứng AC cấp epic — SA4E-459 (stories 460, 461, 462, 463, 467, 468)

> Nguồn: sáu file thành phần cùng thư mục (`SA4E-460.md` … `SA4E-468.md`). Phần SA4E-467 do tôi tự kiểm chứng trực tiếp trên code, test và Jira. Năm file còn lại tôi chỉ đọc và tổng hợp, **không kiểm lại độc lập**; mọi số liệu và `file:line` của chúng lấy nguyên từ các file đó.
> Chỉ tính các AC có trong mô tả Jira của từng story.

## 1. Bảng tổng hợp verdict

| Story | Chủ đề | Số AC | PASS | PARTIAL | FAIL | NOT-VERIFIABLE |
|-------|--------|-------|------|---------|------|----------------|
| SA4E-460 | Chunking + metadata + vector theo chunk | 10 | 3 | 6 | 0 | 1 (AC1.8 web ingest, có điều kiện) |
| SA4E-461 | Hybrid retrieval (BM25 + vector + graph) | 11 | 4 | 7 | 0 | 0 |
| SA4E-462 | Generation + citations | 9 | 3 | 5 | 1 (AC3.7) | 0 |
| SA4E-463 | Anti-hack / security hardening | 11 | 1 | 8 | 2 (AC4.2, AC4.9) | 0 |
| SA4E-467 | Vector store v2 (pgvector/HNSW) | 10 | 6 | 4 | 0 | 0 |
| SA4E-468 | Backlog drain + corpus visibility | 12 | 4 | 6 | 2 (B.9, B.12) | 0 |
| **Tổng** | | **63** | **21 (33 %)** | **36 (57 %)** | **5 (8 %)** | **1 (2 %)** |

AC ngoài mô tả Jira, ghi riêng: SA4E-467 A.1b và A.1c (PASS, chỉ có trong BRD); SA4E-468 B.13 (NOT-VERIFIABLE, cơ chế PASS, số liệu live không kiểm lại được).

AC FAIL: AC3.7 (`/api/rag/*` vẫn là stub, chưa mount), AC4.2 (không có chặn output), AC4.9 (không có rate limit và giới hạn độ dài query), B.9 (thiếu thư mục bằng chứng `phase-0-backlog/`), B.12 (không có số đo tác động của cờ `include_worker_findings`).

Nhận xét chung: không story nào đạt toàn bộ PASS. Trạng thái "Done" trên Jira và SIGNED trong RTM không khớp với kết quả đối chiếu code và test ở mọi story. Riêng SA4E-467 là story gần đủ nhất (6/10 PASS, 0 FAIL).

## 2. Các vấn đề xuyên suốt nhiều story

| # | Mức | Vấn đề | Story liên quan | Đề xuất |
|---|-----|--------|-----------------|---------|
| X1 | High | Đường đọc mới chưa nối vào luồng thật. Hybrid search tắt mặc định qua `KB_HYBRID_SEARCH_ENABLED`; `VectorSearchService` (ANN + fallback) không có caller production; chunk vector vẫn quét cosine trong RAM, chưa có ANN cho `knowledge_chunk_vector` | 461 G1, 467 G4, 460 | SM/PO quyết định bật cờ và nối ANN vào `mem_search`, hoặc ghi rõ trong Jira đây là "dark launch / hạ tầng chưa tiêu thụ" |
| X2 | High | Cách ly và bảo mật dữ liệu chưa đủ: vector/graph leg không lọc scope WORKSPACE/SHARED như BM25 (461 G2); đường vector của 467 không có predicate project/scope (B-20); entry quarantine vẫn tìm thấy qua BM25/graph (463 G2); raw secret còn trong `knowledge_entries.content` (463 G5) | 461, 463, 467 | Dùng một bộ lọc đọc chung cho cả ba leg, loại entry đang quarantine, mask khi trả context |
| X3 | High | Thiếu lớp chống injection và output guard, thiếu rate limit và giới hạn độ dài query | 463 G1, G3, G4 | Thêm ingress scanner, output guard sau extract citation, rate limit theo actor/project |
| X4 | High | Re-ingest không idempotent: `mem_ingest` giữ `entry_id` nhưng không dọn chunk/vector cũ, lần hai vi phạm `UNIQUE(entry_id, chunk_index)` và lỗi bị nuốt | 460 G-1 (AC1.4), 463 G8 (AC4.5) | Xóa rồi chèn trong cùng transaction, thêm test re-ingest hai lần |
| X5 | High | Rollout dữ liệu: DB prod `sa4e_db` chưa migrate vector (467), failed CODE_ENRICHMENT vẫn 15.372 và pending chưa drain (468); mọi bằng chứng là UAT | 467 G1, 468 G3 | Chạy plan/apply trên prod có backup đã xác nhận, lưu artefact trước/sau |
| X6 | High | Code chưa commit: theo part 462, `generate.ts`, `generate-routes.ts`, `generate-route-helpers.ts` đang untracked và `dispatcher.ts`, `tool-definitions.ts`, `CoreTools.ts` đã sửa nhưng chưa commit; checkout sạch thiếu route `/api/v1/generate` và tool `mem_generate` | 462 gap 2 (468 ghi nhận lại) | Commit đồng bộ các file này trước khi đóng epic (chưa kiểm lại trong phiên này) |
| X7 | Medium | Mẫu "try INSERT … RETURNING, catch rồi INSERT lại" nằm trong transaction (hỏng trên PostgreSQL, trái code-standards): `chunk-persistence.ts:39-45` (460) và `QuarantineService.insertHoldRow` (463) | 460 G-3, 463 G6 | Bỏ fallback, chọn câu lệnh theo `db.getEngine()` |
| X8 | Medium | Nuốt exception ở nhiều nơi (guard fail-open, lỗi ingest chunk chỉ log, catch rỗng): `ChunkModelSpaceGuard.ts:83`, `GovernedChunkIngest.ts:158-165`, `task-lifecycle.ts:120`, `QuarantineService.ts:122,156`; cùng loại ở 467: `vector-row.ts:30`, `008-kb-vector-ann-guard.ts` (42P01) | 460, 463, 467, 468 | Để lỗi lan lên hoặc báo người dùng; chỉ nuốt đúng mã lỗi "thiếu cột/đã tồn tại" và có log |
| X9 | Medium | Parity SQLite/PostgreSQL chưa được chứng minh bằng test chạy lại được: PG bị skip hoặc không truy cập được | 460 AC1.9, 461 AC2.9, 463 AC4.6, 467 AC-A.9 | Dựng PG test stack trong CI, thêm test so kết quả hai engine |
| X10 | Medium | Hồ sơ nói quá: RTM ghi ✅ cho AC không có test (AC1.4, AC4.9), thiếu evidence, `STATUS.json` lỗi thời, UG còn `[EVIDENCE REQUIRED]`, thư mục evidence rỗng hoặc không tồn tại | 460, 462, 463, 468, 467 (A.2) | Hạ trạng thái RTM về đúng thực tế hoặc bổ sung bằng chứng chạy thật |
| X11 | Low | Hàm vượt 20 dòng ở mọi story (vd. `migrate008KbVectorAnn` 67, `buildStats` 66, `HybridSearchService.search` 42, `GenerationService.answer` ~24, `PendingTaskRepository.create` 34). Giới hạn 200 dòng/file đạt ở mọi story | tất cả | Tách hàm khi chạm tới code, đo bằng công cụ AST thay vì ước lượng |

## 3. Gap hàng đầu theo story

| Story | Gap lớn nhất |
|-------|--------------|
| 460 | AC1.4 re-ingest tạo trùng/lỗi (G-1); `page` luôn NULL và `heading_path` luôn rỗng (G-2); `slice(0, 4000)` và vector entry-level song song vẫn còn (G-5) |
| 461 | Đường hybrid tắt mặc định (G1); thiếu lọc scope ở vector/graph leg (G2); embed lỗi làm cả search thất bại thay vì degrade (G3) |
| 462 | `/api/rag/*` là stub (AC3.7 FAIL); code chưa commit; loop không nối memory/rerank/filter và không tái dùng BudgetAllocator/TokenBudgetManager; thiếu test happy path cho citations |
| 463 | 2 FAIL (AC4.2, AC4.9) và 5 gap mức Cao: injection, quarantine không chặn BM25/graph, rate limit, output guard, secret trong `content` |
| 467 | Không có caller production cho ANN (G4); prod chưa migrate (G1); A.2 thiếu artefact drain apply (G2) |
| 468 | Thiếu thống kê entries theo type và tỷ lệ searchable (B.7); không có số đo tác động cờ (B.12) và thư mục `phase-0-backlog/` (B.9); backlog prod chưa giảm |

## 4. Kết quả chạy test đã ghi nhận

| Story | Kết quả |
|-------|---------|
| 467 (tôi chạy) | 62 file / 477 test pass, 0 skip; 5 IT chạy PG UAT thật (30/30); integration + e2e 30/30 |
| 461 (theo part) | 17 file / 105 test pass, 3 skip (PG TC-04/05/06 không kết nối được) |
| 462 (theo part) | 74/74 pass cùng dispatcher; test happy path citations chưa có |
| 460, 463, 468 | Part ghi test liên quan xanh; PG bị skip ở một số suite; 468 chưa chạy `npm run build`, `lint:lines`, `test:unit` toàn bộ |

## 5. Việc nên làm tiếp (thứ tự đề xuất)

1. Quyết định của SM/PO: bật hybrid search và nối ANN vào `mem_search`, hay ghi nhận là dark launch (X1).
2. Đóng nhóm bảo mật Cao (X2, X3) và lỗi re-ingest (X4) trước khi coi epic là xong.
3. Commit code 462 và chạy migrate/drain prod có backup (X5, X6).
4. Sửa các vi phạm code-standards có tính chất lỗi thật (X7, X8) rồi mới tách hàm dài (X11).
5. Hạ trạng thái RTM/STATUS cho khớp thực tế (X10) và đưa 5 AC FAIL vào backlog có owner.

## 6. Giới hạn của báo cáo này

- Năm part (460, 461, 462, 463, 468) chưa được tôi kiểm lại độc lập; sai lệch nếu có sẽ nằm trong đó. Nên lấy mẫu vài `file:line` quan trọng (AC3.7, AC4.2, AC4.9, AC1.4) trước khi dùng làm căn cứ ra quyết định.
- Không kiểm tra lại trạng thái Jira của các story ngoài 467.
