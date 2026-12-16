# IMPLEMENTATION PLAN — KB RAG Pipeline (Epic SA4E-459)

> Tài liệu dành cho: AI agent thực thi code (dev-agent / sa-agent) — đọc đủ mục 0 và mục 2 trước khi sửa dòng code đầu tiên.
> Người duyệt: SM · Ngày lập: 2026-12-15 · Trạng thái: READY FOR EXECUTION

| Trường | Giá trị |
|---|---|
| Jira Epic | `SA4E-459` — [Epic] KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Story con (lõi, 4 phase) | `SA4E-460` (Phase 1) · `SA4E-461` (Phase 2) · `SA4E-462` (Phase 3) · `SA4E-463` (Phase 4) |
| Story con (mở rộng, 8 ticket) | `SA4E-467` (P0 vector store/ANN) · `SA4E-468` (P0 backlog drain) · `SA4E-469` (P1 reranker) · `SA4E-470` (P1 CRAG) · `SA4E-471` (P1 doc-graph) · `SA4E-472` (P2 self-RAG gate) · `SA4E-473` (P2 multimodal) · `SA4E-474` (P2 self-learning) |
| Repo | `C:/projects/kiro/SDLC-Agents-4-Enterprise` (TypeScript backend + TypeScript extension) |
| Branch đề xuất | `feature/sa4e-459-rag` — tạo mới, KHÔNG dùng branch của AI khác |
| Thư mục tài liệu | `documents/KB-RAG-PIPELINE/` (evidence tại `documents/KB-RAG-PIPELINE/evidence/phase-N/`) |
| Phạm vi code | `backend/src/**` (KB module + engine). Extension chỉ sửa khi Phase 3 chốt generator ở extension. |
| Lệnh test | `cd backend && npm run build && npm run test:unit && npm run lint:lines` |

---

## 0. ĐỌC TRƯỚC — 8 ràng buộc không được phá

### 0.1 Cô lập workspace với AI khác (rủi ro lớn nhất)
- Workstream *Harness v2* của AI khác đang chạy song song trong cùng repo: branch `SA4E-454`, `SA4E-454-m3`, thư mục `documents/SA4E-454/`.
- Repo hiện có **~64 file modified chưa commit** (của AI khác). Tuyệt đối:
  - KHÔNG checkout / switch / merge / rebase các branch trên.
  - KHÔNG ghi file nào vào `documents/SA4E-454/`.
  - KHÔNG `git add -A`, KHÔNG `git commit -a` — luôn commit bằng **pathspec tường minh**.
  - Trước mỗi commit: `git status --porcelain` để chắc chỉ file của mình được stage.
- Key Jira `SA4E-454` đã bị burn (xoá trong project next-gen = vĩnh viễn). AI kia đã được dành sẵn ticket `SA4E-466`. **Không đụng `SA4E-466`.**

### 0.2 Không làm hành động release
- Giữ version `1.56.0` (root/extension/backend + 3 lockfile + README). **Không bump** — bump là hành động release, chỉ khi user ra lệnh (KB entry 658324).
- Không `git push`, `git tag`, `git merge` vào main, không publish VSIX.

### 0.3 Bảo vệ dữ liệu Postgres
- Cấm tuyệt đối trên stack prod: `docker compose down -v`, `docker volume rm/prune`, `docker system prune`, `docker rm -f sa4e-postgres`.
- Trước mọi thao tác chạm DB: `npm run db:backup` (trong `backend/`).
- Test stack: `npm run db:test:up` / `npm run db:test:down` (project `sa4e-test`, volume riêng).

### 0.4 Size gate
- Mọi file `.ts` MỚI / THAY ĐỔI dưới `backend/src`: **≤ 200 dòng/file, ≤ 20 SLOC/hàm**. Kiểm tra: `npm run lint:lines` (`scripts/check-line-count.sh`, MAX_LINES=200).

### 0.5 KB-first + memory sync + index freshness
- Trước khi viết/sửa tài liệu: `mem_search` → grep `documents/**/*.md` → `code_search` (rule #1: tìm hiểu giải pháp có sẵn trước).
- Trước phase Design/Implementation: đảm bảo code-index còn mới (query/refresh qua code-intel MCP).
- Sau mỗi phase: `mem_ingest_file` (tài liệu vừa tạo) + `mem_ingest` (bài học mới) — bắt buộc.

### 0.6 Draw.io only — KHÔNG Mermaid.

### 0.7 Bằng chứng phải đến từ build thật
- Wireframe/mockup/placeholder **không** phải bằng chứng cho UG/test/security.
- Phải chạy app thật; tái dùng instance đang chạy nếu có (không start bản thứ hai); xác minh feature có trong build rồi mới ghi bằng chứng.
- Không hạ / skip / nới assertion test để làm xanh.

### 0.8 Ranh giới truy cập file của KB = REPO ROOT (SA4E-475)
- Các tool đọc/ghi file của KB (`mem_ingest_file`, `stream_write_file`, `embed_image`, …) bị **containment tại REPO ROOT** (`<repo>`), KHÔNG phải tại `<repo>/backend`. Khi backend chạy với cwd = `<repo>/backend`, đường dẫn `documents/**` (tài liệu epic này) là hợp lệ và phải ingest được.
- `config.workspace` / `dbPath` / `dataDir` **không** được đổi: chúng trỏ tới `.code-intel/index.db` + `config.json` của package backend (`<repo>/backend/.code-intel/`). Đổi ⇒ orphan corpus KB hiện có (~34.5k rows).
- Nguồn sự thật duy nhất cho ranh giới file = `getFileAccessBoundaryPath()` (`backend/src/config/paths.ts`) — dùng chung với `getEngineWorkspacePath()`; **không** dùng `getWorkspacePath()` (cwd) cho containment.
- `MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE` vẫn chạy (multi-root); repo root luôn nằm trong allowlist (đăng ký tường minh, không chỉ qua legacy mode).
- Ngoài repo root vẫn bị chặn: `../` traversal, NUL byte, symlink escape → `PATH_REJECTED_OUTSIDE_ALLOWLIST`, ghi 0 dòng (SA4E-394 SEC-01).

---

## 1. Nhiệm vụ (Mission)

**Mục tiêu:** KB tài liệu trả lời được câu hỏi ngữ nghĩa end-to-end theo RAG 3 giai đoạn, kèm lớp Anti-Hack bắt buộc.

| Giai đoạn | Hiện trạng | Mục tiêu |
|---|---|---|
| 1. Data Preparation | 1 row/file, không chunk, vector bị cắt 4000 ký tự, embedding bị gate bởi LLM | chunk + metadata + embed từng chunk + vector store theo chunk + embedding độc lập LLM |
| 2. Retrieval | `mem_search` chỉ FTS5/BM25 + composite score; vector của KB là write-only | embed query + vector search + RRF(BM25+vector+graph) + top-k + filters + context theo token budget |
| 3. Generation | không có; `/api/rag/*` là stub chưa mount; citations stub | prompt 3 phần + vòng lặp "đủ context?" + answer + citations thật |
| 4. Anti-Hack | chỉ path-safety + masking lúc ingest | chống prompt injection, data poisoning, rò secret/PII, vượt tenant, audit đầy đủ |

---

## 2. Baseline — đọc trước khi code

### 2.1 Hai subsystem độc lập (đừng lẫn)

| | A. KB / memory | B. code-intel engine |
|---|---|---|
| Thư mục | `backend/src/modules/memory` | `backend/src/engine` |
| Đơn vị lưu | 1 `knowledge_entries` row / file | `code_chunk` row / AST symbol |
| Text index | `knowledge_fts` (FTS5) / `tsvector_content` (PG) | `code_chunk_fts` / `to_tsvector` |
| Vector | `knowledge_vectors` (BLOB 384-dim) | `code_embedding` + `embedding_set` |
| Retrieval | **lexical only** | **hybrid thật**: BM25 ∥ cosine ∥ graph → RRF k=60 |
| Corpus | Docs, ticket, KB entry | Source code symbols |

Bên B **đã đúng kiến trúc RAG**. Nhiệm vụ là đưa bên A về cùng mức và tái dùng chính primitive của B (mục 2.2), không viết lại.

### 2.2 Thành phần ĐÃ CÓ — TÁI SỬ DỤNG (no-workaround)

| Hạt nhân | File:line | Dùng ở |
|---|---|---|
| `EmbeddingService.generateEmbeddingDetailed` (model provenance) | backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92 | P1, P2 |
| ONNX backend 384-dim (MiniLM multilingual, mean-pool + L2, q8) | backend/src/engine/parsers/embedding/OnnxEmbeddingBackend.ts:56-90 | P1 |
| `cosineSimilarity` (throw khi lệch dimension) | backend/src/engine/retrieval/retrieval-types.ts:101-119 | P2 |
| `fuseRankedList` + `RRF_K = 60` | backend/src/engine/retrieval/retrieval-types.ts:122-142 | P2 |
| `RRFMerger` (weight code .5 / mem .3 / graph .2) | backend/src/engine/context/rrf-merger.ts:16-55 | P2 |
| `BudgetAllocator` (full/signature/reference) | backend/src/engine/context/budget-allocator.ts:18-61 | P2 |
| `TokenBudgetManager` (assemble theo priority) | backend/src/engine/context/token-budget-manager.ts:84-120 | P2, P3 |
| `evidenceIds` + bảng `retrieval_evidence` | backend/src/engine/agent-tools/tool-context.ts:21; backend/src/engine/agent/agent-persistence.ts:138-145 | P3 |
| `KnowledgeService` (threads/messages/checkpoints) | backend/src/knowledge/KnowledgeService.ts:56-144 | P3 |
| `LLMService` multi-provider + `chunked-reduce` | backend/src/modules/memory/llm/LLMService.ts:11-31; llm/chunked-reduce.ts:10-35 | P3 |
| `CodeEnrichmentHandler` + BudgetGuard (map-reduce, giới hạn vòng) | backend/src/engine/enrichment/CodeEnrichmentHandler.ts:93-162 | P3 |
| `PiiDetector` / `CredentialDetector` | backend/src/modules/memory/masking/detectors/* | P1, P4 |
| `resolveWithinWorkspace` + allowlist roots | backend/src/shared/path-safety.ts; dispatchers/crud-ingest-file.ts:39-56 | P4 |
| structured argv (không shell string) | backend/src/engine/security/sandbox.ts:102 | P4 |
| `IsolationLayer.buildReadFilter` | backend/src/modules/memory/IsolationLayer.ts:23; engine/MemoryEngineScopeTools.ts:78-89 | P2, P4 |
| `McpEnvRedaction` / `McpSecretRedaction` / `McpUrlPolicy*` | backend/src/modules/orchestration/ | P4 |
| pattern "degrade-with-warning" (vector lỗi → lexical-only kèm log) | backend/src/engine/agent-tools/symbol-search.ts:56-71 | P2 |
| mẫu chunk + FTS + embedding_set (transaction, kiểm tra dimension*4) | backend/src/engine/chunking/embedding-pipeline.ts:84-147 | P1 |
| `memory_audit` + `search_log` | backend/src/modules/memory/schema/tables.ts:92-100, 132-137 | P4 |

### 2.3 Root cause / gap đã xác minh (đọc file:line trước khi sửa)

| ID | Vấn đề | Bằng chứng |
|---|---|---|
| G1 | Vector KB write-only: có ghi `knowledge_vectors` nhưng không đường đọc trong search | task-queue/code-summary.ts:130-137 (ghi) vs admin/db/kb-embeddings.ts:65-83 (nơi DUY NHẤT đọc, chỉ visualize) |
| G2 | Không chunk tài liệu: 1 row/file; heading chỉ dùng làm summary | dispatchers/crud-ingest-file.ts:70, 81-88 |
| G3 | Embedding bị gate bởi LLM health-check → LLM down là mất vector | modules/memory/llm/LLMInitializer.ts:41-50, 80-84 |
| G4 | Mô tả tool lệch code ("BM25 + vector + graph") | modules/memory/definitions/search.ts:8 vs modules/memory/engine/core.ts:57-146 |
| G5 | `/api/rag/*` stub, không được mount; `status_url` 404 | backend/src/routes/rag.ts:47-71 |
| G6 | Citations handler stub, bảng `citations` không được ghi | dispatchers/search-tags.ts:72-80; schema/tables.ts:122-130 |
| G7 | `mem_search` không có token budget | modules/memory/dispatchers/search.ts:20-34 |
| G8 | Thiếu projectId → trả "No knowledge found" im lặng thay vì lỗi rõ ràng | dispatchers/search.ts:23 |
| G9 | Vector search brute-force trong RAM, không ANN | engine/retrieval/snapshot-retrieval.ts:94-127 |
| A1 | Dead code gây hiểu nhầm: `Chunker`, `BodyExtractor` có test nhưng không production caller | engine/parsers/embedding/chunker.ts:14-71; body-extractor.ts:19-122 |
| A2 | `find_tools` khai báo `threshold` nhưng handler bỏ qua | modules/orchestration/OrchestrationModule.ts:152 vs :84-85 |
| A3 | Parity PostgreSQL: curated-context memory leg query `knowledge_fts` (SQLite-only) và nuốt lỗi | engine/context/curated-helpers.ts:53-77 |
| A4 | `kb_graph_query` LIKE-based, không ranking | modules/kb-graph/service/graph-queries.ts:17-20 |
| A5 | `mem_conversation` stub → lịch sử hội thoại không vào prompt | dispatchers/analytics.ts:160-169 |
| A6 | Không có đường ingest URL/web | grep `ingest_url\|url_ingest\|web_url` trong backend/src → 0 hit |
| A7 | Hash-fallback vector khác không gian với ONNX, không ép reindex | engine/parsers/embedding/EmbeddingService.ts:18-21, 83-86 |
| A8 | Rerank LLM / query-rewrite / HyDE: không tồn tại | grep `rerank\|cross-encoder\|HyDE` trong backend/src → 0 hit |

### 2.4 Đây là GAP SO VỚI SPEC CŨ, không phải feature mới
- `documents/F1-memory-kb/TDD.md:343-349` đã thiết kế **Vector Search (ONNX)** (brute-force cosine, chấp nhận <100K entry); `:351-356` **Graph Expansion**; `:358-362` **Score Merging 0.5/0.3/0.2**.
- `documents/F1-memory-kb/BRD.md:109` nói rõ `mem_search` phải chạy **song song** FTS5 BM25 + vector cosine + graph neighbor expansion.
- ⇒ Spec đã hứa, code chưa làm. Việc cần làm: **hiện thực hoá đúng spec** + bổ sung phần spec cũ chưa có (chunking, citations, generation, anti-hack).

### 2.5 Quyết định kiến trúc đã chốt (SM — không mở lại)
1. **Fusion = RRF có sẵn** (`fuseRankedList`, `RRF_K=60`, `RRFMerger` weight .5/.3/.2) — không viết thuật toán fusion mới, không dùng weighted-sum của TDD cũ.
2. **Vector search = brute-force cosine** ở MVP (đúng thiết kế gốc), ghi rõ giới hạn O(n); pgvector/ANN = out of scope.
3. **Embedding = ONNX local**, cùng model cho index và query; hash-fallback chỉ là failover và phải ghi provenance để ép reindex.
4. **Đơn vị lưu trữ = chunk** (bảng `knowledge_chunk` + vector theo chunk); `knowledge_entries` giữ vai trò "document" (1 file = 1 entry).
5. **Ranh giới trách nhiệm**: code-intel = retrieval + context packaging; **generator đặt ở extension agent hoặc service riêng** (Phase 3 phải chốt và ghi vào ARCHITECTURE/TECH-REF).
6. **Anti-Hack là gate**: Phase 5/6 không khép nếu chưa có bằng chứng.

---

## 3. Kế hoạch thực thi chi tiết (4 phase)

> Quy ước: tên file trong bảng là **đề xuất**. Trước khi tạo, kiểm tra code thật — nếu đã có file cùng trách nhiệm thì **mở rộng** nó, không tạo bản trùng (no-workaround). Mọi file mới phải ≤200 dòng.

### 3.1 Phase 1 — `SA4E-460` — Chunking + Metadata + Per-Chunk Embedding
**Depends on:** không · **Đóng gap:** G2, G3, A1, A7 (và G1 một nửa: tạo nền để đọc vector theo chunk) · **Priority:** High

**Root cause:** KB đang lưu 1 row cho cả file, nên (a) FTS không có mốc trích dẫn, (b) embedding bị cắt cụt 4000 ký tự, (c) vector trùng nghĩa cho mọi tài liệu dài, (d) khi LLM down thì không tạo task embedding nào.

**Scope**
1. Tách tài liệu thành chunk theo heading/section (markdown + text). Tái dùng `Chunker` (engine/parsers/embedding/chunker.ts:14-71) hoặc gỡ nó + test theo AC1.6.
2. Metadata bắt buộc mỗi chunk: source path, page (PDF), heading path, chunk_index, token_count, content_hash, ingested_at, type, tier, scope, project_id — đủ để sinh citation ở Phase 3.
3. Embed **từng chunk**; bỏ hành vi cắt 4000 ký tự ở dispatchers/crud-ingest.ts:87 và dispatchers/crud-ingest-file.ts:104.
4. Lưu vector theo chunk: bảng `knowledge_chunk` + `knowledge_chunk_vector` (FK entry_id) hoặc mở rộng `knowledge_vectors` theo chunk_id — **chọn 1** và ghi rõ vào tài liệu thiết kế.
5. FTS theo chunk + graph edge theo chunk (tái dùng engine/edge-on-ingest.ts:48-119).
6. Tách embedding khỏi LLM: `setEmbeddingAvailable(true)` không còn phụ thuộc health-check LLM (LLMInitializer.ts:41-50, 80-84). Embedding là local ONNX ⇒ không cần LLM server.
7. Mask PII/credential **trước khi embedding** (tái dùng masking/detectors/*) — không có secret trong vector/fts.
8. Provenance vector: model + dimensions + backend kind (onnx vs hash) + cờ `needs_reindex` khi backend đổi.
9. Re-ingest idempotent: dọn chunk cũ + vector cũ đúng thứ tự FK (pattern crud-ingest-file.ts:138-155; engine/crud.ts:135-153).
10. (Tách ticket con nếu làm) Web ingest allowlist domain → markdown + provenance URL / fetched_at / content_hash.

**Files to create**
| File | Trách nhiệm |
|---|---|
| backend/src/modules/memory/chunking/document-chunker.ts | tách heading/section → chunk có metadata |
| backend/src/modules/memory/chunking/chunk-metadata.ts | metadata + content_hash + token_count |
| backend/src/modules/memory/chunking/chunk-store.ts | ghi chunk + FTS + vector (transaction) |
| backend/src/modules/memory/schema/tables-chunk.ts | DDL knowledge_chunk / vector + index |
| backend/src/modules/memory/migrations/008-add-knowledge-chunk.ts | migration idempotent |
| backend/src/modules/memory/embedding/embedding-availability.ts | trạng thái embedding độc lập LLM |
| backend/src/modules/memory/task-queue/chunk-embedding.ts | task embed theo chunk |
| backend/src/modules/memory/chunking/__tests__/document-chunker.test.ts | unit chunker + metadata |
| backend/src/modules/memory/__tests__/chunk-vector-persistence.it.test.ts | integration ghi chunk + vector |
| backend/src/modules/memory/__tests__/embedding-available-without-llm.test.ts | LLM down vẫn sinh vector |

**Files to modify**: schema/tables.ts · schema/indexes.ts · dispatchers/crud-ingest.ts · dispatchers/crud-ingest-file.ts · task-queue/code-summary.ts · llm/LLMInitializer.ts · engine/crud.ts · memory-db-bootstrap.ts · admin/db/kb-embeddings.ts

**Acceptance Criteria (từ ticket `SA4E-460`)**
- AC1.1 ingest tài liệu >4000 ký tự → nhiều chunk, mỗi chunk đủ metadata (file, page, heading path, chunk_index, token_count, content_hash)
- AC1.2 mỗi chunk có đúng 1 vector 384-dim + model/dimensions; test chứng minh không còn cắt cụt 4000 ký tự
- AC1.3 query embedding dùng cùng model; lệch model/dimension → fail-closed kèm log
- AC1.4 re-ingest không tạo chunk trùng; dọn FK đúng thứ tự
- AC1.5 LLM server down → KB vẫn sinh vector
- AC1.6 `Chunker`/`BodyExtractor`: dùng thật cho KB chunking hoặc gỡ kèm test
- AC1.7 PII/credential mask trước khi embedding; không secret trong vector
- AC1.8 (nếu làm web ingest) URL ngoài allowlist bị từ chối; mỗi entry có URL + fetched_at + content_hash
- AC1.9 parity dual-engine SQLite + PostgreSQL
- AC1.10 unit + integration test cho từng AC; bằng chứng chạy thật

**Evidence cần thu thập**: log ingest thật (1 file >4000 ký tự → N chunk), truy vấn DB (rows ở knowledge_chunk + knowledge_chunk_vector), log LLM down → vector vẫn sinh. Lưu `documents/KB-RAG-PIPELINE/evidence/phase-1/`.

**Out of scope**: pgvector/ANN · generation/prompt/answer · rerank LLM/query rewrite.
**Done khi**: AC1.1-AC1.10 pass · size gate 0 violation · tài liệu thiết kế cập nhật · `mem_ingest_file` + `mem_ingest` đã sync.

### 3.2 Phase 2 — `SA4E-461` — Hybrid Retrieval cho KB
**Depends on:** `SA4E-460` (cần vector theo chunk) · **Đóng gap:** G1, G4, G7, G8, G9, A2, A3, A4 · **Priority:** High

**Root cause:** `mem_search` chỉ chạy FTS5 + composite score; vector KB không bao giờ được đọc; mô tả tool hứa "BM25 + vector + graph" trong khi code không có vector leg; thiếu budget; thiếu lỗi rõ ràng khi thiếu scope; curated-context memory leg hỏng trên PostgreSQL.

**Scope**
1. **Embed query** bằng đúng `EmbeddingService`/model đã dùng lúc index; guard dimension + model → lệch là fail-closed kèm log, không trả điểm sai.
2. **Vector search** trên chunk vectors: cosine chính xác, tái dùng `cosineSimilarity` (retrieval-types.ts:101-119) + guard dimension + skip vector hỏng kèm log (mẫu snapshot-retrieval.ts:94-127).
3. **Hợp nhất hybrid**: BM25 ∥ vector ∥ graph → `fuseRankedList` / `RRFMerger` (RRF k=60, weight .5/.3/.2). Giữ composite score của KB (Temporal/Confidence/Superseded/Outcome) như tie-breaker, không thay thế RRF.
4. **Top-k + filters**: scope/project/type/tier/tags/source_prefix/module/page/heading; **filter trước khi phân trang** (pattern agent-tools/symbol-search.ts:90-98) để page không bị starve.
5. **Đóng gói ngữ cảnh**: tái dùng `BudgetAllocator` + `TokenBudgetManager`; mỗi đoạn context kèm **nhãn nguồn** (file + page/heading + chunk id) để Phase 3 sinh citation.
6. **Sửa lệch khả năng/thực tế**:
   - `mem_search` description phải khớp 100% hành vi thật (definitions/search.ts:8) — cập nhật sau khi có vector leg thật.
   - `find_tools` phải áp dụng ngưỡng `threshold` đã khai báo (OrchestrationModule.ts:152 vs :84-85).
   - `kb_graph_query`: LIKE-based → có ranking (graph-queries.ts:17-20).
   - `mem_search` thiếu projectId → trả **lỗi rõ ràng**, không phải chuỗi rỗng (dispatchers/search.ts:23).
   - Parity PostgreSQL: memory leg của curated-context không query `knowledge_fts` (SQLite-only) và không nuốt lỗi (curated-helpers.ts:53-77).
   - Graph expansion không chỉ chạy cho Pega-pattern khi 0 hit — mở rộng theo thiết kế hybrid.
7. **Degrade-with-warning**: vector leg lỗi → fallback lexical-only **kèm log**, không silent (pattern agent-tools/symbol-search.ts:56-71).

**Files to create**
| File | Trách nhiệm |
|---|---|
| backend/src/modules/memory/search/query-embedder.ts | embed query + guard model/dimension |
| backend/src/modules/memory/search/vector-search.ts | cosine trên chunk vectors (scope-aware) |
| backend/src/modules/memory/search/hybrid-search.ts | BM25 ∥ vector ∥ graph → RRF + filters |
| backend/src/modules/memory/search/context-packager.ts | budget + nhãn nguồn (dùng BudgetAllocator) |
| backend/src/modules/memory/search/__tests__/hybrid-search.test.ts | unit RRF/filters |
| backend/src/modules/memory/__tests__/mem-search-paraphrase.it.test.ts | AC2.1 (câu hỏi paraphrase) |
| backend/src/modules/memory/__tests__/kb-vector-isolation.it.test.ts | AC2.6 cross-project |

**Files to modify**: modules/memory/engine/core.ts (hoặc service mới — giữ file ≤200 dòng) · dispatchers/search.ts · definitions/search.ts · engine/context/curated-helpers.ts · engine/context/curated-context-service.ts · modules/orchestration/OrchestrationModule.ts · modules/kb-graph/service/graph-queries.ts · admin/db/kb-embeddings.ts

**Acceptance Criteria (từ ticket `SA4E-461`)**
- AC2.1 `mem_search` trả kết quả với câu hỏi **paraphrase** (không trùng từ khoá) — test tự động chứng minh trước/sau
- AC2.2 query vector cùng model lúc index; lệch → fail-closed kèm log
- AC2.3 ranking hợp nhất RRF BM25+vector+graph; filters vẫn fail-closed theo scope/project
- AC2.4 filter-before-paging (test chống starve)
- AC2.5 context packaging theo token budget; mỗi đoạn có nhãn nguồn
- AC2.6 tenant isolation trên vector path (test tương đương `SA4E-331-CrossProjectIsolation`)
- AC2.7 mô tả tool khớp code; kb_graph_query có ranking; find_tools áp dụng threshold
- AC2.8 thiếu project context → lỗi rõ ràng
- AC2.9 parity dual-engine SQLite + PostgreSQL
- AC2.10 vector leg lỗi → degrade lexical-only **kèm log**
- AC2.11 unit + integration test; đo recall trên bộ câu hỏi tiếng Việt paraphrase

**Evidence cần thu thập**: transcript `mem_search` trước/sau (cùng câu hỏi paraphrase), log RRF hợp nhất, log degrade khi vector lỗi, test matrix 2 engine. Lưu `evidence/phase-2/`.

**Out of scope**: pgvector/ANN · generation + citations · rerank LLM/cross-encoder.
**Done khi**: AC2.1-AC2.11 pass · mô tả tool đồng bộ code · đo recall đạt ngưỡng đã thống nhất với SM · KB sync.

### 3.3 Phase 3 — `SA4E-462` — Generation Service
**Depends on:** `SA4E-461` (cần context có nhãn nguồn) · **Đóng gap:** G5, G6, A5, A8 · **Priority:** High

**Root cause:** không có đường "câu hỏi → câu trả lời" trong backend; `/api/rag/query` trả chuỗi `stub answer` và route không được mount; `/api/rag/query/status/{jobId}` được quảng cáo nhưng không tồn tại; `mem_citations` là stub nên bảng `citations` không được ghi; lịch sử hội thoại không được đọc vào prompt.

**Scope**
1. **Chốt ranh giới trách nhiệm** (bắt buộc, ghi vào ARCHITECTURE/TECH-REF): code-intel = retrieval + context packaging; generator ở extension agent hoặc service riêng. Nếu implement trong backend thì phải thay scaffold stub, mount route thật, có status route, và có test assert **hành vi thật** (không chỉ assert JWT như routes/__tests__/rag.auth.test.ts).
2. **Cấu trúc prompt 3 phần**: System prompt (vai trò, giọng văn, ràng buộc *chỉ trả lời dựa trên context*, quy tắc khi context thiếu, ràng buộc anti-hack của Phase 4) + User query + Retrieved context (đã có nhãn nguồn từ Phase 2).
3. **Đánh giá "đủ context?"**: sau khi LLM đọc prompt → nếu thiếu thì kích hoạt vòng lặp (memory lịch sử hội thoại · rerank · lọc metadata · query rewrite); nếu đủ thì sinh answer. **Giới hạn số vòng + token budget**, log từng vòng (mẫu: CodeEnrichmentHandler + BudgetGuard, engine/enrichment/CodeEnrichmentHandler.ts:93-162).
4. **Memory trong vòng lặp**: dùng `KnowledgeService` (knowledge/KnowledgeService.ts:56-144); `mem_conversation` hiện là stub (dispatchers/analytics.ts:160-169) → phải đọc được thread/messages thật.
5. **Answer + Citations thật**: ghi vào bảng `citations` (schema có sẵn: schema/tables.ts:122-130) — thay stub ở dispatchers/search-tags.ts:72-80. Tái dùng evidence-IDs (engine/agent-tools/tool-context.ts:21 + `retrieval_evidence`: agent-persistence.ts:138-145). Citation phải ánh xạ được về chunk/file/page cụ thể; citation không hợp lệ bị loại.
6. **Context thiếu** → trả "không đủ dữ liệu" kèm lý do, **không suy đoán**.
7. **Không tạo helper trùng lặp**: BudgetAllocator, TokenBudgetManager, evidence-ids, KnowledgeService, LLMService đều tái dùng (AC3.8).

**Files to create**
| File | Trách nhiệm |
|---|---|
| backend/src/modules/rag/generation/prompt-builder.ts | system + query + context (có delimiter) |
| backend/src/modules/rag/generation/context-sufficiency.ts | đánh giá "đủ context?" |
| backend/src/modules/rag/generation/retrieval-loop.ts | vòng lặp (memory/rerank/filters/query rewrite) + giới hạn |
| backend/src/modules/rag/generation/citation-assembler.ts | dựng citations từ evidence ids |
| backend/src/modules/rag/generation/answer-service.ts | điều phối prompt → loop → answer |
| backend/src/modules/rag/generation/__tests__/answer-service.test.ts | unit prompt + loop |
| backend/src/modules/rag/__tests__/citations.it.test.ts | ghi citations thật vào DB |

**Files to modify**: routes/rag.ts (implement + mount, hoặc gỡ scaffold kèm test) · modules/memory/dispatchers/search-tags.ts · modules/memory/dispatchers/analytics.ts · server/HttpRouteRegistrar-routes.ts (nếu mount route) · rag/summary-tree.ts, rag/async-queue.ts, rag/semantic-cache.ts (mock/stub → bỏ hoặc implement)

**Acceptance Criteria (từ ticket `SA4E-462`)**
- AC3.1 prompt đúng 3 phần; system prompt có ràng buộc chỉ-dựa-trên-context + quy tắc khi thiếu context
- AC3.2 có cơ chế "đủ context?"; thiếu → kích hoạt vòng lặp; đủ → sinh answer; log từng vòng
- AC3.3 vòng lặp dừng theo giới hạn số vòng + token budget (không lặp vô hạn)
- AC3.4 answer kèm citations thật, ánh xạ được về file/page/chunk; citation giả bị loại
- AC3.5 bảng `citations` được ghi thật (không còn stub trả chuỗi tĩnh)
- AC3.6 context thiếu → "không đủ dữ liệu" + lý do, không suy đoán
- AC3.7 `/api/rag/*`: implement thật + mount + status route, **hoặc** gỡ kèm test — test assert hành vi thật
- AC3.8 không tạo wrapper/helper trùng lặp
- AC3.9 unit + integration + e2e test; bằng chứng chạy thật

**Evidence cần thu thập**: transcript prompt/answer/citations thật (chạy trên build hiện tại), query DB bảng `citations`, log vòng lặp khi thiếu context. Lưu `evidence/phase-3/`.

**Out of scope**: anti-hack chi tiết (P4) · đổi UX/UI chat · vector DB/ANN.
**Done khi**: AC3.1-AC3.9 pass · không còn scaffold chết · answer + citation kiểm chứng được trên bộ câu hỏi mẫu · KB sync.

### 3.4 Phase 4 — `SA4E-463` — Anti-Hack Hardening (GATE)
**Depends on:** có thể chạy song song từ Wave 1 với Phase 1, nhưng phải **hoàn tất trước khi khép Phase 5/6** · **Đóng gap:** phần lớn guardrail chưa có · **Priority:** High

**Root cause:** nội dung nguồn (PDF/web/Jira/user upload) là **untrusted** nhưng đang đi thẳng vào index rồi vào prompt; không có quarantine, không có provenance bắt buộc, secret có thể nằm trong vector/fts/log/cache, vector path chưa chắc đã đi qua IsolationLayer, không có audit cho ANSWER/CITATION, không rate limit.

**Scope**
1. **Chống prompt injection** (4.1)
   - Retrieved context luôn là **DATA, không bao giờ là INSTRUCTION** — system prompt phải khẳng định rõ + delimiter context.
   - Đánh dấu/sanitize mẫu chỉ dẫn độc hại khi ingest ("ignore previous instructions", "you are now ...", "system:", ...) — **không xoá nội dung thật** để không mất ý nghĩa.
   - Mỗi đoạn context kèm nhãn nguồn + hash để LLM không bị mượn danh nguồn khác.
   - Validate output: chặn câu trả lời chứa chỉ dẫn hệ thống / dữ liệu ngoài scope / lộ system prompt.
   - Cơ chế "context thiếu → nói không biết" (phối hợp Phase 3).
2. **Chống data poisoning / supply-chain** (4.2): quarantine entry mới trước khi index (chỉ promote sau khi pass kiểm tra); trust tier theo nguồn (project file > user upload > web); provenance bắt buộc (content_hash + source URL/path + fetched_at + ingest actor); re-ingest idempotent; chặn nội dung nghi ngờ (credential nhúng, script, tracking redirect) + audit; phát hiện mass-insert bất thường từ một nguồn.
3. **Chống rò secret / PII** (4.3): mask PII + credential **trước khi embedding** và **trước khi trả context** (tái dùng masking/detectors/*); không ghi raw secret vào `knowledge_vectors` / `search_log` / audit log / semantic cache; rà lại `McpEnvRedaction` / `McpSecretRedaction`.
4. **Tenant isolation trên toàn đường vector** (4.4): scope/project fail-closed cho BM25, vector và graph; vector path không được bỏ qua IsolationLayer (IsolationLayer.ts:23; engine/MemoryEngineScopeTools.ts:78-89).
5. **An toàn tool-path** (4.5): giữ `resolveWithinWorkspace` + allowlist roots (shared/path-safety.ts; crud-ingest-file.ts:39-56); structured argv thay vì shell string (engine/security/sandbox.ts:102); timeout + max file size cho convert tool; validate URI/path đầu vào (ingest/ConvertToolResolver.ts:79-83); rate limit + query length cap + giới hạn kích thước context (chống DoS).
6. **Integrity & Audit** (4.6): vector provenance (model, dimensions, backend kind) + quy tắc reindex khi đổi backend; không so khớp vector khác model; audit trail INGEST / SEARCH / CONTEXT_BUILD / ANSWER / CITATION gắn entry_id + user + project (bảng `memory_audit`, `search_log`); phát hiện hành vi bất thường (query lặp bất thường, nguồn chèn mass content, tỷ lệ citation fail).

**Files to create**
| File | Trách nhiệm |
|---|---|
| backend/src/modules/memory/security/injection-sanitizer.ts | đánh dấu/sanitize mẫu chỉ dẫn độc hại |
| backend/src/modules/memory/security/quarantine.ts | trạng thái quarantine → promote |
| backend/src/modules/memory/security/provenance.ts | content_hash + source + fetched_at + actor |
| backend/src/modules/memory/security/output-validator.ts | validate answer (lộ system prompt / ngoài scope) |
| backend/src/modules/memory/security/audit.ts | ghi audit trail chuẩn hoá |
| backend/src/modules/memory/security/rate-limit.ts | rate limit + query length cap |
| backend/src/modules/memory/security/__tests__/injection-sanitizer.test.ts | unit |
| backend/src/modules/memory/security/__tests__/quarantine.it.test.ts | integration |
| backend/src/modules/memory/__tests__/secret-leak-scan.it.test.ts | quét secret trong vector/log/cache |

**Files to modify**: dispatchers/crud-ingest.ts · dispatchers/crud-ingest-file.ts · dispatchers/helpers.ts (mask trước embed) · engine/crud.ts (cascade quarantine/audit) · modules/memory/search/vector-search.ts (scope + rate limit) · modules/memory/definitions/search.ts (mô tả guardrail) · rag/generation/* (output validator, delimiter)

**Acceptance Criteria (từ ticket `SA4E-463`)**
- AC4.1 tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent — test tự động
- AC4.2 output chứa chỉ dẫn hệ thống / dữ liệu ngoài scope bị chặn và log
- AC4.3 PII/credential mask trước khi embed; test quét vector/search_log/cache không có secret
- AC4.4 entry chưa qua kiểm tra không được index (quarantine); entry nhiễm bị block + audit
- AC4.5 mỗi chunk/vector lưu content_hash + source + ingested_at + actor; re-ingest idempotent
- AC4.6 tenant isolation trên vector path (test tương đương `SA4E-331-CrossProjectIsolation`)
- AC4.7 đổi embedding backend bắt buộc reindex; vector sai dimension → skip + log
- AC4.8 audit trail INGEST/SEARCH/ANSWER/CITATION có entry_id + project + actor
- AC4.9 rate limit + query length cap + context budget được enforce và có test
- AC4.10 bằng chứng: threat model + test khai thác + kết quả + xác nhận gate Phase 5/6
- AC4.11 unit + security test; không bỏ sót biên (path traversal, base64 injection, redirect)

**Evidence cần thu thập**: transcript khai thác thật (inject → agent bị từ chối), log audit, log quarantine, quét secret. Lưu `evidence/phase-4/`.
**Out of scope**: sandbox OS-level cho tiếng trình ingest · DLP doanh nghiệp · pen-test từ bên thứ ba (scope security-agent ở Phase 6).
**Done khi**: AC4.1-AC4.11 pass · threat model + báo cáo khai thác lưu trong `documents/KB-RAG-PIPELINE/` · SM xác nhận gate · KB sync.
---

## 3.5. Roadmap mở rộng — 8 ticket bổ sung (đánh giá 7 loại RAG, 2026-12-15)

> Nguồn: đánh giá 7 loại RAG do user cung cấp, đã *đo lực lại trực tiếp* trên PostgreSQL `sa4e_db` ngày 2026-12-15. Mọi số liệu dưới đây là số đo thật, không phải suy đoán.
> Kết luận cấp cao: KB là *hai hệ thống tách rời* — tầng lớp (`mem_search` cho tài liệu KB · `search_symbols`/`get_curated_context` cho code) và lớp agent (tool loop · verify · subagent). Code-side đã ở mức *Hybrid + Graph + Agentic* (≈2–3/7); KB-document-side vẫn ở mức *1* — Semantic RAG chưa bật, fallback rất hẹp.

### 3.5.1 Số liệu thực tế (PostgreSQL `sa4e_db`, đo trực tiếp 2026-12-15)

|| Chỉ số || Giá trị || Ý nghĩa ||
| knowledge_entries | 34.564 | corpus KB tài liệu |
| trong đó WORKER_FINDING | 28.562 (82,7%) | bị ẩn khỏi search mặc định |
| knowledge_entries có vector | 2.591 (7,5%) | vector rải rác, không có đường đọc |
| knowledge_vectors | *0* | bảng vector chuẩn rỗng |
| knowledge_graph_edges | *0* | doc-graph là tính năng chết |
| graph_nodes / graph_edges | 133.216 / 117.924 | code graph rất mạnh |
| code_chunk / code_embedding | 1.517.669 / 1.462.086 | exact-scan JS = O(N) mỗi query |
| pending_tasks | 9.405 | TAG_ENRICHMENT 5.158 · CODE_ENRICHMENT 4.003 · VECTOR_EMBEDDING 244 |
| failed_tasks | 15.372 | toàn bộ CODE_ENRICHMENT, không ai đọc |
| citations / quality_scores / kb_promotion_queue | 0 / 0 / 0 | cơ chế tự học có code nhưng không chạy |

### 3.5.2 Bảng đối chiếu 7 loại RAG → ticket

|| # || Loại RAG || Mức KB tài liệu || Bằng chứng || Ticket xử lý ||
| 1 | Semantic RAG (Dense) | 🟡 có cho code, chưa cho KB | `snapshot-retrieval.ts:94-120` (cosine float32 BLOB) + ONNX MiniLM 384-dim có sẵn; nhưng `knowledge_vectors`=0, `knowledge_entries.vector`=2.591/34.564, `mem_search`→`engine/core.ts:57` chỉ dùng `tsvector_content`+`ts_rank` | SA4E-460, SA4E-461, **SA4E-467** |
| 2 | Hybrid RAG | 🟢 code / 🔴 KB | RRF thật chỉ ở code path (`retrieval-types.ts:124-141`, RRF_K=60); thiếu reranker; `definitions/search.ts:8` mô tả "BM25+vector+graph" nhưng code không có leg | SA4E-461, **SA4E-469** |
| 3 | Graph RAG | 🟢 code graph / 🔴 KB doc graph | 133.216 node / 117.924 edge cho code; `knowledge_graph_edges`=0 dù `edge-on-ingest.ts` có 4 chiến lược; multi-hop chỉ 1 (`graph-fallback.ts:95`, `snapshot-retrieval.ts:183`) | **SA4E-471** |
| 4 | Corrective RAG | 🟡 fallback hẹp | `graph-fallback.ts` chỉ chạy khi 0 hit + pattern Pega; không có evaluator/query rewrite/fallback thứ cấp | **SA4E-470** |
| 5 | Self-RAG | 🟡 answer-level | có `verification-loop.ts`/`hallucination-grader.ts`/`faithfulness.ts` (grounding ≥0.6); chưa có reflection "cần retrieve không?"; `SA4E-125/Langgraph-Module-Reference.md:225` mô tả CRAG chat subgraph nhưng `F7-langgraph-pipeline/TDD.md:106` vẽ `rag-grader-nodes.ts` chưa tồn tại | **SA4E-472**, **SA4E-474** |
| 6 | Agentic RAG | 🟢 điểm mạnh | 19 MCP tools live; 137 agent runs; 244 tool executions; đã có loop-guard + AntiLoopGuards + CircuitBreaker + token budget | *Giữ nguyên — không tạo ticket* |
| 7 | Multimodal RAG | 🔴 chưa có | `mem_ingest_file` chỉ nhận markdown/text; LiteParse (`liteparse_service.py`) chưa nối vào KB; đã có `ingest/ConvertToolResolver.ts:27-64` phân loại convert | **SA4E-473** |

### 3.5.3 `SA4E-467` — [P0] KB Vector Store v2: migrate 2.591 vector cũ + ANN index + drain VECTOR_EMBEDDING
**Priority**: Highest · **Depends on**: `SA4E-460` (vector theo chunk) · **Evidence**: `evidence/phase-0-vector-store/`

*Root cause*: `knowledge_entries.vector` có 2.591 dòng nhưng không đường đọc; `knowledge_vectors`=0; đường vector search duy nhất là exact-scan JS trên 1.462.086 embedding.

*Scope*
# Migrate 2.591 vector `knowledge_entries.vector` → `knowledge_vectors` kèm model + dimensions + content_hash + source; idempotent; báo cáo migrated/skipped/mismatch kèm lý do.
# Drain 244 task VECTOR_EMBEDDING pending; task lỗi → dead-letter có lý do, không retry vô hạn.
# Tạo ANN index PostgreSQL (pgvector ivfflat/hnsw) cho KB chunk vector; đo recall@10 vs exact-scan trước khi chốt loại index.
# Thay exact-scan JS bằng đường đọc có index; exact-scan chỉ còn làm fallback SQLite / khi index lỗi (degrade-with-warning, không silent).
# Provenance bắt buộc: model, dimensions, backend kind (onnx/hash), cờ `needs_reindex` khi đổi backend.
# Script migrate/backfill chạy lại được (dry-run + idempotent); thử trên test stack `sa4e-test` trước, không đụng DB prod khi chưa backup.

*AC (rút gọn — full list trong ticket)*: AC-A.1 ≥2.591 dòng hợp lệ + báo cáo · AC-A.2 pending VECTOR_EMBEDDING = 0, lỗi vào dead-letter · AC-A.3 ANN index tồn tại và planner dùng (EXPLAIN) — **R8 ĐÃ CHỐT 2026-12-16: pgvector CÓ sẵn trên instance prod ⇒ HNSW là lựa chọn ưu tiên, ivfflat = fallback** (đo recall@10 vs exact-scan trước khi chốt loại index) · AC-A.4 p95 latency giảm ≥5× (đo trước/sau, ≥10.000 chunk) · AC-A.5 recall@10 ≥0,95× exact-scan · AC-A.6 lỗi index → fallback + log · AC-A.7 sai dimension/model → skip + log · AC-A.8 idempotent · AC-A.9 parity SQLite+PG · AC-A.10 unit+integration test.

*Files*: `backend/src/modules/memory/migrations/*-kb-vector-ann.ts` (DDL index + migration) · `backend/src/modules/memory/vector/vector-migrate.ts` (migrate idempotent) · `backend/src/modules/memory/vector/ann-search.ts` (truy vấn ANN + fallback) · `backend/src/modules/memory/task-queue/vector-drain.ts` (drain 244 task) · `backend/src/modules/memory/vector/__tests__/vector-migrate.test.ts` · `backend/src/modules/memory/__tests__/kb-ann-search.it.test.ts`
*Modify*: `schema/indexes.ts` · `schema/tables.ts` · `task-queue/code-summary.ts` · `admin/db/kb-embeddings.ts` · `engine/retrieval/snapshot-retrieval.ts` (chỉ nếu dùng chung đường đọc)

### 3.5.4 `SA4E-468` — [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit
**Priority**: Highest · **Depends on**: chạy *sau* `SA4E-460` (để embedding không còn bị cắt 4000 ký tự) · **Evidence**: `evidence/phase-0-backlog/`

*Root cause*: 9.405 pending + 15.372 failed không ai xử lý; 82,7% corpus là WORKER_FINDING bị ẩn mặc định.

*Scope*
# Phân loại lỗi 15.372 failed CODE_ENRICHMENT theo error signature → sửa *root cause*, không retry mù.
# Drain 9.405 pending theo lô, kiểm soát concurrency; ưu tiên VECTOR_EMBEDDING (đang chặn Hybrid RAG).
# Dedupe task trùng theo (entry_id, task_type, content_hash).
# Backoff + dead-letter + metric cho task fail (lý do + số lần retry).
# Audit corpus visibility: xác minh WORKER_FINDING ẩn mặc định là chủ ý (session-scoped), bảo đảm có đường truy cập *có chủ đích* (type filter + source prefix) và tài liệu hóa trong mô tả tool; không rò rỉ session khác.
# Metric CLI/endpoint: pending/failed theo task_type, entries theo type, % corpus searchable, số entry có vector.
# Drain thử trên test stack `sa4e-test`; nếu đụng DB prod thì `npm run db:backup` trước.

*AC (rút gọn)*: AC-B.1 báo cáo phân loại lỗi trước khi xử lý · AC-B.2 failed → 0 mà *không* xóa dòng để làm xanh · AC-B.3 pending → 0 hoặc dưới ngưỡng SM chốt · AC-B.4 idempotent · AC-B.5 dead-letter + metric · AC-B.6 audit visibility + test không rò session · AC-B.7 metric CLI chạy trên DB thật · AC-B.8 test dedupe/backoff/visibility · AC-B.9 bằng chứng trước/sau · **AC-B.10 cờ tường minh `include_worker_findings` — mặc định = hành vi cũ (vẫn ẩn)** · **AC-B.11 session isolation KHÔNG nới — bật cờ không được rò entry của session khác** · **AC-B.12 đo impact (recall / noise / latency p95) trước khi đề xuất bật mặc định** — *R9 ĐÃ CHỐT 2026-12-16: ĐỒNG Ý đổi chính sách theo hướng cờ tường minh, **KHÔNG** đổi mặc định ngay*.

*Files*: `backend/src/modules/memory/task-queue/backlog-drain.ts` · `backend/src/modules/memory/task-queue/dead-letter.ts` · `backend/src/modules/memory/metrics/corpus-metrics.ts` · `backend/src/modules/memory/__tests__/backlog-drain.test.ts`
*Modify*: `task-queue/code-summary.ts` · `engine/search-filter-sql.ts` (tài liệu hóa chính sách WORKER_FINDING) · `definitions/search.ts` (mô tả + filter) · `admin/db/*` (metric)

### 3.5.5 `SA4E-469` — [P1] KB Reranker: cross-encoder MiniLM (RRF top-50 → top-10) + offline eval harness
**Priority**: High · **Depends on**: `SA4E-461` (đường RRF của KB) · **Evidence**: `evidence/phase-1-reranker/`

*Root cause*: "rerank" hiện chỉ là heuristic composite score; grep toàn repo không có reranker/cross-encoder.

*Scope*
# Cross-encoder ONNX (MiniLM đa ngôn ngữ nếu có trong cache), tái dùng pattern loader ONNX hiện có — không viết lại hạ tầng.
# Gắn rerank *sau* RRF, chỉ trên KB document path; code path giữ nguyên (tránh regression).
# Benchmark harness tự động: ≥30 câu hỏi tiếng Việt paraphrase + ground truth trong repo; đo recall@10, NDCG@10, MRR.
# Fallback: model thiếu/lỗi/timeout → giữ thứ tự RRF *kèm log*.
# Ngân sách latency + cache theo query hash TTL ngắn; log điểm rerank (trước/sau).
# Test chạy offline (model phải cache sẵn, không phụ thuộc network).

*AC (rút gọn)*: AC-C.1 harness + fixture ≥30 câu · AC-C.2 NDCG@10 tăng ≥10% tương đối (không hạ assertion nếu không đạt — ghi lý do) · AC-C.3 recall@10 không giảm >2% · AC-C.4 p95 ≤ ngưỡng SM+QA · AC-C.5 fallback RRF + log · AC-C.6 regression code path xanh · AC-C.7 log điểm/thời gian, không lộ dữ liệu nhạy cảm · AC-C.8 offline unit+integration test.

*Files*: `backend/src/modules/memory/search/reranker.ts` · `backend/src/modules/memory/search/reranker-eval.ts` · `backend/src/modules/memory/search/__tests__/reranker.test.ts` · `backend/src/modules/memory/search/__tests__/fixtures/reranker-eval.vi.json`
*Modify*: `modules/memory/search/hybrid-search.ts` (hook sau RRF) · `engine/parsers/embedding/OnnxEmbeddingBackend.ts` (chỉ nếu cần loader chung)

### 3.5.6 `SA4E-470` — [P1] CRAG tổng quát: retrieval evaluator + query rewrite + fallback mở rộng
**Priority**: High · **Depends on**: `SA4E-461` (context KB có nhãn nguồn) + phối hợp `SA4E-462` (policy "không đủ dữ liệu") · **Evidence**: `evidence/phase-1-crag/`

*Root cause*: fallback chỉ chạy khi FTS 0 hit và chỉ cho pattern Pega; "No knowledge found" im lặng.

*Scope*
# Retrieval evaluator chấm relevance của context (LLM grader hoặc heuristic có ngưỡng cấu hình được), log điểm mỗi lần search.
# Query rewrite sinh biến thể khi evaluator đánh giá kém; giới hạn số vòng + token budget; log từng vòng.
# Fallback kích hoạt theo *ngưỡng relevance* — kết quả yếu cũng phải được đánh giá, không chỉ khi 0 kết quả.
# Fallback nguồn thứ cấp theo thứ tự: KB semantic → code_search/search_symbols → kb_graph_query; log rõ nguồn đã dùng.
# Policy "context kém → làm gì": retry với query đã rewrite → mở rộng nguồn → trả "không đủ dữ liệu" kèm lý do; dùng chung với `SA4E-462`.
# Giữ composite score làm tie-breaker; bỏ hành vi im lặng — mọi trường hợp không tìm thấy đều trả lý do + nguồn đã thử.

*AC (rút gọn)*: AC-D.1 evaluator có ngưỡng + log điểm · AC-D.2 câu hỏi paraphrase ngoài Pega nhưng có trong KB → trả đúng kết quả (đo trước/sau) · AC-D.3 ngoài phạm vi → lý do cụ thể + nguồn đã thử · AC-D.4 fallback chain đúng thứ tự + log nguồn · AC-D.5 rewrite giới hạn vòng + budget · AC-D.6 dưới ngưỡng → gắn nhãn "không đủ dữ liệu", không suy đoán · AC-D.7 composite score còn là tie-breaker · AC-D.8 unit+integration test từng nhánh · AC-D.9 số đo tự động.

*Files*: `backend/src/modules/memory/search/retrieval-evaluator.ts` · `backend/src/modules/memory/search/query-rewriter.ts` · `backend/src/modules/memory/search/fallback-chain.ts` · `backend/src/modules/memory/search/__tests__/crag-fallback.test.ts`
*Modify*: `dispatchers/search.ts` · `dispatchers/graph-fallback.ts` (bỏ điều kiện chỉ-Pega) · `modules/memory/search/hybrid-search.ts` · `evolution/CompositeScorer.ts` (chỉ nếu cần tie-break)

### 3.5.7 `SA4E-471` — [P1] KB Doc-Graph: backfill knowledge_graph_edges + edge lifecycle + multi-hop
**Priority**: High · **Depends on**: `SA4E-460` (chunk_id) · **Evidence**: `evidence/phase-1-doc-graph/`

*Root cause*: `knowledge_graph_edges`=0 dù code đã có 4 chiến lược tạo edge → tính năng chết trong DB thật; multi-hop chỉ 1.

*Scope*
# Backfill `knowledge_graph_edges` cho toàn bộ entry, tái dùng hàm backfill theo lô sẵn có — không viết bản trùng.
# Vòng đời edge đầy đủ: ingest tạo edge, *update entry* cập nhật edge, *delete entry* xóa edge; test cho cả ba, không để orphan edge.
# Edge theo chunk: sau `SA4E-460`, edge trỏ entry_id + chunk_id để trả lời "tài liệu nào liên quan tới quyết định Y".
# Multi-hop KB: depth cấu hình được (mặc định 2, trần 3) + node cap, thay hardcode 1 hop.
# Quan hệ giữa các entry: cùng ticket / cùng tài liệu / cùng chủ đề — đủ để tìm tài liệu liên quan.
# Kiểm soát chi phí: giới hạn số edge/entry, log số edge tạo, chạy theo lô để không khóa bảng.

*AC (rút gọn)*: AC-E.1 edges khác 0 + log theo chiến lược · AC-E.2 idempotent (không edge trùng) · AC-E.3 lifecycle ingest/update/delete có test · AC-E.4 depth cấu hình được (1 và 2) · AC-E.5 test "tài liệu nào liên quan quyết định Y" có ground truth · AC-E.6 edge gắn entry_id + chunk_id · AC-E.7 node cap + log khi cắt nhánh · AC-E.8 parity SQLite+PG · AC-E.9 unit+integration test.

*Files*: `backend/src/modules/memory/graph/kb-doc-graph.ts` (service đọc doc-graph) · `backend/src/modules/memory/graph/backfill-doc-graph.ts` · `backend/src/modules/memory/graph/__tests__/doc-graph-backfill.test.ts`
*Modify*: `engine/edge-on-ingest.ts` (multi-hop depth + chunk_id) · `engine/crud.ts:138` (update entry → cập nhật edge) · `dispatchers/graph-fallback.ts` (depth cấu hình được)

### 3.5.8 `SA4E-472` — [P2] Self-RAG Gate: retrieval grader node "cần retrieve không?"
**Priority**: Medium · **Depends on**: `SA4E-461` (context có nhãn nguồn) + phối hợp `SA4E-470` (query rewrite) · **Evidence**: `evidence/phase-2-self-rag/`

*Root cause*: tầng tự kiểm chứng chỉ ở answer level; quyết định gọi tool vẫn do LLM tự quyết bằng prompt, không có cổng chấm điểm.

*Scope*
# Tạo node grader ở tầng retrieval, đặt tên + vị trí *đúng theo thiết kế đã có* (`F7-langgraph-pipeline/TDD.md:106`) để không phát sinh khái niệm mới.
# Gate trước tool loop: quyết định RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY dựa trên điểm chấm, không chỉ dựa vào prompt.
# Điểm chấm từng đoạn context ("đoạn này có liên quan không?") dùng cơ chế tương tự faithfulness/token-coverage sẵn có.
# Điểm thấp → retry với query đã rewrite, giới hạn số vòng + token budget.
# Log quyết định + metric tỷ lệ gate chặn sai.
# Đồng bộ `documents/SA4E-125/Langgraph-Module-Reference.md` để mô tả khớp code.
# Không phá vỡ loop-guard / AntiLoopGuards / CircuitBreaker / token budget (lớp bảo vệ cuối).

*AC (rút gọn)*: AC-F.1 node đúng vị trí/tên theo thiết kế có sẵn · AC-F.2 gate quyết định được (có test chứng minh không gọi tool khi không cần) · AC-F.3 điểm từng đoạn + loại đoạn không liên quan · AC-F.4 retry khi thấp điểm, có giới hạn · AC-F.5 regression: mọi test verification-loop/loop-guard/CircuitBreaker xanh · AC-F.6 log + metric · AC-F.7 tài liệu Langgraph cập nhật · AC-F.8 unit+integration test từng nhánh.

*Files*: `extension/src/chat/engine/rag-grader-nodes.ts` (đúng tên theo F7 TDD) hoặc `extension/src/pi-agent/retrieval-gate.ts` — *chọn 1 theo thiết kế đang có, không tạo cả hai* · `extension/src/pi-agent/__tests__/retrieval-gate.test.ts`
*Modify*: `extension/src/chat/engine/ChatEngineAdapter.ts` hoặc `extension/src/pi-agent/session-orchestrator.ts` (đúng chỗ đang điều phối tool loop) · `documents/SA4E-125/Langgraph-Module-Reference.md`

### 3.5.9 `SA4E-473` — [P2] Multimodal KB Ingest: OCR/VLM cho .drawio / PNG / PDF scan + provenance
**Priority**: Medium · **Depends on**: `SA4E-460` (chunk+embed) + `SA4E-463` (quarantine/sanitize) · **Evidence**: `evidence/phase-2-multimodal/`

*Root cause*: `mem_ingest_file` chỉ nhận markdown/text → .drawio, PNG, PDF scan trong `documents/**` không được index. Hạ tầng convert đã có sẵn — cần nối, không viết mới.

*Scope*
# Nối đường binary ingest hiện có: .pdf/.png/.docx/.pptx/.xlsx → `ConvertToolResolver` → pipeline chunk + embed của `SA4E-460`.
# Hỗ trợ .drawio: chuyển XML sang text mô tả (nhãn node + cạnh) để embed — dùng draw.io tooling có sẵn.
# PDF scan: OCR / LiteParse; fallback VLM tạo mô tả khi OCR không đủ.
# Provenance bắt buộc: nguồn, loại media, phương pháp trích xuất, thời điểm, hash — để citation trỏ đúng + audit.
# Ưu tiên *mô tả văn bản* (text) thay vì image embedding; ghi rõ giới hạn.
# Guardrail: file nhị phân là nội dung không tin cậy → qua quarantine/sanitize của `SA4E-463`; giới hạn kích thước; timeout convert tool; structured argv.
# Loại nội dung không hỗ trợ → lỗi rõ ràng, không ingest rỗng.

*AC (rút gọn)*: AC-G.1 nhận .pdf (text+scan)/.png/.docx/.pptx/.xlsx/.drawio và tạo entry có text · AC-G.2 .drawio sinh mô tả có nhãn node + cạnh (test file thật) · AC-G.3 PDF scan có text qua OCR/VLM (test file thật) · AC-G.4 provenance đầy đủ · AC-G.5 qua quarantine/sanitize, không có bypass · AC-G.6 giới hạn size + timeout + structured argv · AC-G.7 loại không hỗ trợ → lỗi rõ ràng · AC-G.8 chunk+embed áp dụng cho text trích xuất · AC-G.9 unit+integration test từng định dạng.

*Files*: `backend/src/modules/memory/ingest/media-extractor.ts` · `backend/src/modules/memory/ingest/drawio-text-extractor.ts` · `backend/src/modules/memory/ingest/__tests__/media-ingest.test.ts`
*Modify*: `backend/src/modules/memory/ingest/ConvertToolResolver.ts` (nối OCR/LiteParse) · `backend/src/modules/memory/dispatchers/crud-ingest-file.ts` (nhánh binary) · `backend/src/modules/memory/ingest/FormatClassifier.ts`

### 3.5.10 `SA4E-474` — [P2] Self-Learning Loop: bật citations + quality_scores + kb_promotion_queue
**Priority**: Medium · **Depends on**: `SA4E-462` (citations thật) + `SA4E-461` (nhãn nguồn) · **Evidence**: `evidence/phase-2-self-learning/`

*Root cause*: bảng có, service có, dispatcher có — nhưng 3 bảng đều 0 dòng ⇒ cơ chế tự học *có code nhưng không chạy*.

*Scope*
# Nối `citations`: mỗi câu trả lời ghi citation ánh xạ được về chunk/file/trang; nguồn là context thật đã dùng, không tự sinh.
# Nối `quality_scores`: tính điểm chất lượng theo tín hiệu có sẵn (faithfulness/token-coverage/outcome success-fail-partial/độ tin cậy).
# Nối `kb_promotion_queue`: ứng viên đủ điều kiện (quality_score ≥ 70 theo `promotion/rules.ts:28`) vào hàng đợi review; vòng đời pending → approved/rejected + cooldown.
# Vòng lặp feedback: outcome → điểm chất lượng → ranking composite (đã có `CompositeScorer`) → cải thiện kết quả sau.
# Cơ chế tự học phải *đo được*: metric citation ghi, entry có điểm, ứng viên promotion, tỷ lệ promote.
# Không tự nâng scope không có kiểm duyệt — giữ mô hình review của admin.

*AC (rút gọn)*: AC-H.1 citations có dòng sau 1 phiên thật, trỏ đúng chunk/file/trang · AC-H.2 quality_scores có dòng, điểm từ tín hiệu thật (không hằng số) · AC-H.3 promotion queue có ứng viên + approve/reject hoạt động · AC-H.4 reject không đề xuất lại trong cooldown · AC-H.5 outcome thực sự thay đổi điểm + ảnh hưởng ranking (test trước/sau) · AC-H.6 metric đếm được · AC-H.7 không rò PII/secret · AC-H.8 parity SQLite+PG · AC-H.9 unit+integration test.

*Files*: `backend/src/modules/memory/quality/quality-scorer.ts` · `backend/src/modules/memory/quality/citation-recorder.ts` · `backend/src/modules/memory/quality/__tests__/quality-loop.test.ts`
*Modify*: `dispatchers/search-tags.ts:72-80` (bỏ stub) · `promotion/service.ts` + `promotion/scan-queue.ts` (nối nguồn ứng viên) · `dispatchers/analytics.ts:180` · `admin/services/kb-admin.service.ts:31-44` · `schema/tables.ts:114-130`

### 3.5.11 Bảng đồ phụ thuộc 12 ticket

|| Ticket || Phụ thuộc bắt buộc || Có thể chạy song song với ||
| SA4E-467 | SA4E-460 | SA4E-468 |
| SA4E-468 | — (nên sau SA4E-460) | SA4E-467 |
| SA4E-460 | — | SA4E-463, SA4E-468 |
| SA4E-461 | SA4E-460, SA4E-467 | — |
| SA4E-469 | SA4E-461 | SA4E-470, SA4E-471 |
| SA4E-470 | SA4E-461 | SA4E-469, SA4E-471 |
| SA4E-471 | SA4E-460 | SA4E-469, SA4E-470 |
| SA4E-462 | SA4E-461 | — |
| SA4E-463 | — | SA4E-460, SA4E-468, SA4E-471 |
| SA4E-472 | SA4E-461, SA4E-462 | SA4E-473, SA4E-474 |
| SA4E-473 | SA4E-460, SA4E-463 | SA4E-472, SA4E-474 |
| SA4E-474 | SA4E-462, SA4E-461 | SA4E-472, SA4E-473 |

### 3.5.12 Đánh giá 7 loại RAG — điểm bổ sung cho plan (để AI sau không phải đo lại)

*Điểm mạnh cần giữ*: code path đã là mẫu tham chiếu — vector search + RRF + graph expansion + agent loop + loop-guard. *Không* viết lại những thứ này cho KB; **mọi ticket KB phải tái dùng hoặc mở rộng đường đã có**.
*Điểm yếu cần sửa*: KB đang *trông như* đã hybrid (mô tả tool) nhưng thực tế chỉ lexical ⇒ **mọi mô tả tool phải khớp 100% hành vi** (đã có trong AC2.7 của `SA4E-461`).
*Số đo đã lấy sẵn* (dùng để so sánh trước/sau, không cần đo lại):
`knowledge_entries` = 34.564 · `WORKER_FINDING` = 28.562 (82,7%) · `knowledge_entries.vector` = 2.591 (7,5%) · `knowledge_vectors` = 0 · `knowledge_graph_edges` = 0 · `graph_nodes` = 133.216 · `graph_edges` = 117.924 · `code_chunk` = 1.517.669 · `code_embedding` = 1.462.086 · pending = 9.405 · failed = 15.372 · `citations`/`quality_scores`/`kb_promotion_queue` = 0/0/0.
*Mốc kỳ vọng sau khi đóng toàn bộ*: `knowledge_vectors` = 100% entry có chunk được embed · `knowledge_graph_edges` khác 0 và trả đúng câu hỏi liên quan · pending/failed về 0 · `citations`/`quality_scores`/`kb_promotion_queue` khác 0 sau 1 phiên thật · vector search không còn exact-scan toàn bảng · `mem_search` trả đúng với câu hỏi paraphrase tiếng Việt.
---

## 4. Thứ tự thực thi & phân song

> Lộ trình đầy đủ 12 story (4 phase lõi + 8 ticket mở rộng) — xem **mục 3.5** cho chi tiết 8 ticket mới.

| Wave | Nội dung | Điều kiện |
|---|---|---|
| 0 | Setup: tạo branch `feature/sa4e-459-rag` · chạy baseline `npm run build && npm run test:unit` trong `backend/` (ghi lại số test baseline) · đọc mục 0 + mục 2 · refresh code-index | không |
| 0' | `SA4E-467` (P0 vector store/ANN) + `SA4E-468` (P0 backlog drain) — **chạy song song**, nền dữ liệu + hiệu năng — **R8/R9 đã chốt 2026-12-16 ⇒ wave 0' KHÔNG còn bị chặn bởi câu hỏi mở** | Wave 0 xong |
| 1 | `SA4E-460` (Phase 1) | Wave 0 xong |
| 1' | `SA4E-463` (Phase 4) — **chạy song song**, ưu tiên mục 4.1/4.3/4.4/4.6 (đường ingest + vector + audit) | Wave 0 xong |
| 2 | `SA4E-461` (Phase 2) | Phase 1 xong (cần vector theo chunk) |
| 3 | `SA4E-469` (P1 reranker) + `SA4E-470` (P1 CRAG) + `SA4E-471` (P1 doc-graph) — **chạy song song** | Phase 2 xong (cần RRF + context nhãn nguồn) |
| 4 | `SA4E-462` (Phase 3) | Wave 3 xong (cần context có nhãn nguồn + rerank) |
| 5 | `SA4E-472` (P2 self-RAG gate) + `SA4E-473` (P2 multimodal) + `SA4E-474` (P2 self-learning) | Phase 2/3 xong · Phase 4 cho đường nhị phân |
| 6 | Tổng hợp: chạy lại toàn bộ gate, tổng hợp bằng chứng, cập nhật tài liệu kiến trúc, đóng gói cho SM review | Wave 0-5 xong |

**Quy tắc phân song cho 2 AI**
- Hai AI **không được sửa cùng một file**. Phase 1 (memory/chunking, memory/schema, dispatchers) và Phase 4 (memory/security, masking, audit) giao nhau ở `dispatchers/crud-ingest*.ts` và `engine/crud.ts` → **chia theo vùng file, không theo hàm**; phối hợp qua 1 commit boundary rõ ràng.
- Mỗi AI commit bằng **pathspec tường minh**, không `git add -A`.
- Phase 2/3 làm **tuần tự** (phụ thuộc trực tiếp Phase 1/2).
- Nếu có 1 AI duy nhất: đi đúng thứ tự 0' → 1 → 2 → 3 → 4 → 5, nhưng **làm mục 4.3/4.4/4.6 ngay sau Phase 1** (đường ingest/vector đã tồn tại) để không phát lộ vector/secret vào cuối.
- Với 2 AI: chia theo **vùng file**, ưu tiên tách 2 trục song song không overlap —
  - AI-A: `SA4E-467` (vector store/ANN) + `SA4E-460` (chunking) + `SA4E-469` (reranker) + `SA4E-472` (self-RAG gate) → chủ yếu `modules/memory/{chunking,embedding,search,schema}` + `extension/src/pi-agent`.
  - AI-B: `SA4E-468` (backlog) + `SA4E-463` (anti-hack) + `SA4E-471` (doc-graph) + `SA4E-473` (multimodal) + `SA4E-474` (self-learning) → chủ yếu `modules/memory/{dispatchers,task-queue,promotion,security,ingest}` + `engine/edge-on-ingest`.
  - **Vùng overlap phải thỏa thuận trước**: `dispatchers/crud-ingest*.ts`, `engine/crud.ts`, `schema/tables.ts`, `schema/indexes.ts`. Quy tắc: mỗi file do *một* AI sở hữu trong cả Epic; AI còn lại gửi yêu cầu qua RUN-LOG thay vì tự sửa.

**Định nghĩa "xong" cho 1 phase**: AC pass · test xanh (không hạ assertion) · size gate 0 violation · bằng chứng thật lưu `evidence/phase-N/` · tài liệu kiến trúc cập nhật · KB sync (`mem_ingest_file` + `mem_ingest`) · commit pathspec sạch.

---

## 5. Quy trình verify (lệnh thật, chạy trong `backend/`)

| Mục đích | Lệnh |
|---|---|
| Type-check + build | `npm run build` (tsc) |
| Unit toàn bộ | `npm run test:unit` (vitest run src/) |
| Test đích theo phase | `npx vitest run src/modules/memory/chunking src/modules/memory/search ...` |
| Size gate | `npm run lint:lines` (≤200 dòng/file, ≤20 SLOC/hàm) |
| Lint | `npm run lint` |
| DB test stack | `npm run db:test:up` / `npm run db:test:down` (project sa4e-test, volume riêng) |
| Backup trước khi đụng DB prod | `npm run db:backup` |

**Baseline bắt buộc**: ở Wave 0, chạy `npm run test:unit` và ghi lại tổng số file/test PASS/FAIL. Mọi FAIL mới sau đó phải do **code của bạn** — nếu là flake đã biết, chạy lại riêng để chứng minh và ghi vào RUN-LOG.

**Dual-engine matrix**: mọi AC liên quan schema/search phải pass trên **cả SQLite và PostgreSQL** (AC1.9, AC2.9). Test hiện có để mô phỏng: `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts`, `backend/src/engine/db/__tests__/engine-runtime-pg.it.test.ts`.

**Bằng chứng**: lưu dưới `documents/KB-RAG-PIPELINE/evidence/phase-N/` (log, transcript, ảnh chụp nếu có UI). Mọi bằng chứng phải từ **build đang chạy thật**; nếu capture không được thì ghi rõ `[SCREENSHOT REQUIRED: lý do]` — không bỏ sót âm thầm.

---

## 6. Giao thức KB-first & memory sync (bắt buộc)

Bootstrap MCP (không hardcode port/URL — đọc `.code-intel/settings.json` → `mcpUrl`):
1. `POST {mcpUrl}` method `initialize` → `tools/list` (xác nhận ≥1 tool).
2. Khám phá tool: `find_tools(query)` → `execute_dynamic_tool(toolName, arguments)`. **Không đoán tên tool.**
3. Trước khi viết tài liệu: `mem_search(<vấn đề> detail=true)` → grep `documents/**/*.md` → `code_search(<symbol>)`. Chỉ khi cả 3 rỗng mới đề xuất giải pháp mới.
4. Sau mỗi phase: `mem_ingest_file(file_path=..., type=REQUIREMENT|ARCHITECTURE|PROCEDURE)` + `mem_ingest(content="<bài học>", type=LESSON_LEARNED, source=SA4E-459, tags="rag,phase-N,proven-pattern")`.

> **Lưu ý về đường dẫn `mem_ingest_file` (SA4E-475):** ranh giới truy cập file của KB là **REPO ROOT** (`<repo>`), không phải `<repo>/backend`. Vì vậy `file_path` trỏ tới `documents/KB-RAG-PIPELINE/**` (tài liệu của epic này) là hợp lệ; dùng đường dẫn tương đối (relative) hoặc tuyệt đối (absolute) dưới repo root đều được. Nếu gặp `PATH_REJECTED_OUTSIDE_ALLOWLIST` ⇒ file nằm ngoài repo root (traversal `../`, symlink escape…) — **không** nới allowlist để "cho qua", hãy sửa lại đường dẫn. `config.workspace` / `dbPath` / `dataDir` vẫn trỏ về `<repo>/backend/.code-intel/` (không đổi — corpus KB ~34.5k rows).

Tài liệu tạo ra trong phase nào đặt ở `documents/KB-RAG-PIPELINE/phase-N/` — **không** dùng `documents/{TICKET}/` của AI khác.

---

## 7. Definition of Done (cấp Epic)

- [ ] `SA4E-460`, `SA4E-461`, `SA4E-462`, `SA4E-463`: toàn bộ AC pass, không hạ/skip assertion
- [ ] `SA4E-467`, `SA4E-468`, `SA4E-469`, `SA4E-470`, `SA4E-471`, `SA4E-472`, `SA4E-473`, `SA4E-474`: toàn bộ AC pass, không hạ/skip assertion
- [ ] `npm run build` (tsc) 0 lỗi · `npm run test:unit` xanh so với baseline hoặc rõ ràng hơn baseline
- [ ] `npm run lint:lines`: 0 violation trên mọi file mới/thay đổi
- [ ] Test matrix SQLite + PostgreSQL cho chunk/vector/search
- [ ] Bằng chứng thật cho từng phase tại `evidence/phase-N/` (không mock, không wireframe)
- [ ] Mô tả tool `mem_search` khớp 100% hành vi thật
- [ ] Không còn scaffold chết: `/api/rag/*` implement+mount **hoặc** gỡ kèm test
- [ ] Không còn dead code gây hiểu nhầm (`Chunker`/`BodyExtractor`)
- [ ] Tài liệu kiến trúc cập nhật: ranh giới retrieval-vs-generation, schema chunk, mô hình embedding, provenance
- [ ] Audit + provenance + quarantine hoạt động; threat model Phase 4 có bằng chứng khai thác
- [ ] **Mốc định lượng (đo lại trên DB thật, so với baseline mục 3.5.1)**:
  - [ ] `knowledge_vectors` > 0 và phủ ≥ 95% entry có chunk được embed (hiện 0 / 2.591 rải rác)
  - [ ] `knowledge_graph_edges` > 0 và trả đúng câu hỏi "tài liệu nào liên quan quyết định Y" (hiện 0)
  - [ ] `pending_tasks` = 0 và `failed_tasks` = 0 (hiện 9.405 / 15.372)
  - [ ] `citations` / `quality_scores` / `kb_promotion_queue` > 0 sau một phiên hỏi đáp thật (hiện 0/0/0)
  - [ ] Vector search không còn exact-scan toàn bảng (có ANN index + EXPLAIN chứng minh planner dùng index)
  - [ ] `mem_search` trả đúng kết quả với câu hỏi paraphrase tiếng Việt (có số đo trước/sau)
- [ ] KB sync: `mem_ingest_file` từng tài liệu + `mem_ingest` bài học từng phase
- [ ] Không bump version · không push/tag/merge/publish · không đụng branch/docs của AI khác

## 8. Rủi ro & câu hỏi cần user/ SM quyết

| # | Rủi ro / câu hỏi | Xử lý tạm thời |
|---|---|---|
| R1 | Generator đặt ở backend hay extension/service riêng? | Phase 3 **chốt + ghi tài liệu**; mặc định theo mục 2.5 |
| R2 | Web ingest (URL allowlist) nằm trong Phase 1 hay tách ticket riêng? | Tách ticket riêng nếu chưa có nguồn/allowlist rõ ràng; Phase 1 chỉ làm chunking |
| R3 | Ngưỡng recall tối thiểu cho AC2.11 | SM + QA thống nhất trước khi đóng Phase 2 |
| R4 | Hash-fallback vs ONNX: reindex toàn bộ hay fallback bị chặn index? | Chặn index khi fallback đang bật + gắn cờ `needs_reindex`; reindex = script riêng |
| R5 | Knowledge cũ đã ingest chưa chunk | Cần backfill script — tách task, ghi rõ phạm vi dữ liệu bị ảnh hưởng |
| R6 | Phase 4 là gate nhưng có thể chạy song song | Ưu tiên 4.3/4.4/4.6 ngay sau Phase 1 để không rò dữ liệu |
| R7 | Chưa có môi trường web để chụp bằng chứng UI | Nếu deliverable là API/MCP thì bằng chứng = request/response thật (không cần UI) |
| R8 | pgvector extension có sẵn trên instance PostgreSQL prod không? | **ĐÃ CHỐT 2026-12-16: CÓ** (pgvector có sẵn) ⇒ `SA4E-467` dùng **HNSW ưu tiên**, ivfflat = fallback; AC-A.3 cập nhật, AC-A.5 / AC-A.6 giữ nguyên. Rủi ro **đóng** |
| R9 | 82,7% corpus là WORKER_FINDING bị ẩn — có nên mở ra không? | **ĐÃ CHỐT 2026-12-16: ĐỒNG Ý** đổi chính sách theo hướng **cờ tường minh `include_worker_findings`** — **mặc định giữ nguyên hành vi cũ**, session isolation **không** nới, phải đo impact (recall / noise / latency p95) trước khi đề xuất bật mặc định ⇒ `SA4E-468` AC-B.10..B.12. Rủi ro **đóng** |
| R10 | Cross-encoder MiniLM đa ngôn ngữ có sẵn trong cache môi trường không? | Nếu không → chọn model ONNX tương thích + cache sẵn trong repo/CI artifact; test phải chạy offline (AC-C.8) |
| R11 | Thứ tự giữa `SA4E-467` (ANN) và `SA4E-460` (chunk) | `SA4E-467` cần vector theo chunk để index đúng đơn vị; phần migrate cấp *entry* có thể chạy trước. Quyết định: Wave 0' chạy song song, hợp nhất tại Wave 2 |
| R12 | `rag-grader-nodes.ts` đặt ở extension hay backend? | Theo F7 TDD là phía extension (chat subgraph). Phải đọc `documents/F7-langgraph-pipeline/TDD.md:106` + `documents/SA4E-125/Langgraph-Module-Reference.md:225` trước khi tạo file — *chọn 1 vị trí, không tạo cả hai* |

---

## Appendix A — Evidence index (file:line) đầy đủ

```
```

- backend/src/modules/memory/engine/core.ts:57-175 — search chỉ FTS5 + composite score (G1, G4)
- backend/src/modules/memory/dispatchers/search.ts:20-34 — dispatcher, graph fallback điều kiện, zero-result im lặng (G7, G8)
- backend/src/modules/memory/dispatchers/crud-ingest-file.ts:70, 81-88, 104 — 1 row/file, heading chỉ dùng cho summary, vector cắt 4000 ký tự (G2)
- backend/src/modules/memory/dispatchers/crud-ingest.ts:86-88 — task VECTOR_EMBEDDING chỉ khi embeddingAvailable (G3)
- backend/src/modules/memory/task-queue/code-summary.ts:107-139 — UPSERT knowledge_vectors kèm model/dimensions
- backend/src/admin/db/kb-embeddings.ts:65-83 — nơi DUY NHẤT đọc knowledge_vectors (visualize)
- backend/src/modules/memory/llm/LLMInitializer.ts:41-50, 80-84 — gate embedding theo LLM health-check (G3)
- backend/src/modules/memory/definitions/search.ts:8 — mô tả tool lệch code (G4)
- backend/src/modules/memory/dispatchers/search-tags.ts:72-80 — citations handler stub (G6)
- backend/src/modules/memory/dispatchers/analytics.ts:160-169 — mem_conversation stub (A5)
- backend/src/modules/memory/schema/tables.ts:2-70 (knowledge_*), :122-130 (citations), :92-100 (memory_audit), :132-137 (search_log)
- backend/src/modules/memory/schema/indexes.ts:18 — idx_kv_entry chỉ là B-tree trên FK, không ANN (G9)
- backend/src/modules/memory/engine/crud.ts:135-153 — cascade delete entry + vector + edges
- backend/src/modules/memory/memory-db-bootstrap.ts:24-117 — bootstrap + migration list + rebuild FTS
- backend/src/modules/memory/engine/edge-on-ingest.ts:48-119 — pattern tạo edge theo entry (tái dùng cho chunk)
- backend/src/modules/memory/ingest/ConvertToolResolver.ts:27-52, 79-83 — convert tool path + args (P4.5)
- backend/src/modules/memory/masking/detectors/* — PiiDetector + CredentialDetector (tái dùng P1/P4)
- backend/src/modules/memory/IsolationLayer.ts:23 + engine/MemoryEngineScopeTools.ts:78-89 — scope isolation (P2/P4)
- backend/src/modules/memory/llm/LLMService.ts:11-31 + llm/chunked-reduce.ts:10-35 — LLM + reduce có giới hạn (P3)
- backend/src/engine/retrieval/snapshot-retrieval.ts:94-194 — MẪU vectorSearch + hybridSearch RRF (P2)
- backend/src/engine/retrieval/retrieval-types.ts:101-142 — cosine + RRF_K (P2)
- backend/src/engine/context/rrf-merger.ts:16-55 — RRFMerger weight .5/.3/.2 (P2)
- backend/src/engine/context/budget-allocator.ts:18-61 + token-budget-manager.ts:84-120 — budget (P2/P3)
- backend/src/engine/context/curated-context-service.ts:40-90 + curated-helpers.ts:43-78 — context builder + lỗi parity PG (A3)
- backend/src/engine/agent-tools/tool-context.ts:21 + engine/agent/agent-persistence.ts:138-145 — evidence ids + retrieval_evidence (P3)
- backend/src/engine/agent-tools/symbol-search.ts:56-98 — degrade-with-warning + filter-before-paging (P2)
- backend/src/engine/chunking/embedding-pipeline.ts:84-147 — MẪU chunk + FTS + embedding_set (P1)
- backend/src/engine/parsers/embedding/EmbeddingService.ts:18-21, 66-92 — provenance + failover hash (A7)
- backend/src/engine/parsers/embedding/OnnxEmbeddingBackend.ts:56-90 — ONNX 384-dim
- backend/src/engine/parsers/embedding/chunker.ts:14-71 + body-extractor.ts:19-122 — dead code (A1)
- backend/src/engine/knowledge/../KnowledgeService.ts:56-144 — conversation store (P3)
- backend/src/knowledge/KnowledgeService.ts:56-144 — threads/messages/checkpoints (P3)
- backend/src/routes/rag.ts:47-71 — stub /api/rag/*, không mount, status_url 404 (G5)
- backend/src/rag/summary-tree.ts:16-39 + rag/async-queue.ts:11-28 + rag/semantic-cache.ts:24-61 — mock/stub (G5)
- backend/src/modules/orchestration/OrchestrationModule.ts:84-85 vs :152 — find_tools bỏ qua threshold (A2)
- backend/src/modules/kb-graph/service/graph-queries.ts:17-20 — LIKE-based, không ranking (A4)
- backend/src/shared/path-safety.ts + backend/src/engine/security/sandbox.ts:102 — path safety + structured argv (P4)
- backend/src/modules/orchestration/McpEnvRedaction.ts / McpSecretRedaction.ts / McpUrlPolicy*.ts — redaction + SSRF (P4)
- backend/src/server/mcpServer.ts:35-103 + server/routes/kb-api.ts:39-85, 180-194 — ingress + scope stamping
- documents/F1-memory-kb/TDD.md:343-362 — thiết kế gốc: vector search, graph expansion, score merging 0.5/0.3/0.2
- documents/F1-memory-kb/BRD.md:109 — spec: mem_search chạy song song BM25 + vector + graph

## Appendix B — Tickets liên quan & KB entries
- `SA4E-459` — Epic (ticket này) · `SA4E-460`…`SA4E-463` — story con lõi (4 phase) · `SA4E-467`…`SA4E-474` — story con mở rộng (8 ticket, đánh giá 7 loại RAG) — *tất cả đều `parent = SA4E-459`*
- `SA4E-254` — Advanced RAG for large documents: Query Router + Summary Tree (liên quan, để đối chiếu, không trùng phạm vi)
- `SA4E-339` — KB embedding never persisted (đã fix phần ghi, còn thiếu phần đọc khi search)
- `SA4E-419` — [Phase 2] AST Skeleton/Body Chunking (mẫu chunking phía code)
- `SA4E-411` — Epic cha của các workstream extension (không dùng làm parent cho ticket này)
- `SA4E-466` — ticket dành sẵn cho AI khác (Harness v2) — **không đụng**
- `SA4E-125` — Langgraph Module Reference (mô tả CRAG chat subgraph, cần cập nhật khớp code sau `SA4E-472`)
- `F7-langgraph-pipeline` — TDD vẽ `rag-grader-nodes.ts` chưa tồn tại (nguồn thiết kế cho `SA4E-472`)
- KB entries: 658661 (ERROR_PATTERN — xoá issue next-gen là vĩnh viễn), 658661 (LESSON_LEARNED — browser-harness gọi Jira REST bằng session cookie), 658317 (procedure tạo Jira issue qua code-intel MCP)

## Appendix C — Ghi chú sự cố key `SA4E-454` (để AI sau không lặp lại)
- Epic ban đầu được cấp key `SA4E-454`, trùng với key workstream Harness v2 của AI khác (branch `SA4E-454`/`SA4E-454-m3`, thư mục `documents/SA4E-454/`).
- Project `SA4E` là **next-gen (team-managed)** → Jira **không có Trash, không có API `undelete`/`unarchive`**; `bulkfetch` trả về rỗng ⇒ xoá issue là **xoá vĩnh viễn**; key đã xoá **không tái sử dụng** (probe: xoá `SA4E-464` → tạo mới ra `SA4E-465`).
- Toàn bộ nội dung RAG đã được **migrate nguyên vẹn** sang `SA4E-459` + `SA4E-460`…`SA4E-463` (description giống hệt, self-reference đã sửa, parent đã re-link).
- AI kia được dành sẵn ticket `SA4E-466` (parent `SA4E-411`) để tránh tranh chấp key.
- Bài học áp dụng: **tạo issue mới TRƯỚC, copy + re-parent, xác nhận user, rồi mới xoá issue cũ**; và kiểm tra `GET /rest/api/3/project/{key}` → `style` trước khi xoá bất kỳ issue nào.
---

## Appendix A2 — Evidence index cho 8 ticket mở rộng (bổ sung)

- backend/src/engine/retrieval/snapshot-retrieval.ts:94-127 — exact-scan cosine toàn bảng bằng JS (SA4E-467)
- backend/src/engine/retrieval/snapshot-retrieval.ts:147, 183 — `graphFrom` + `maxDepth: 1` hardcode (SA4E-471)
- backend/src/engine/retrieval/graph-traversal.ts:22, 77 — `bfsGraph` đã hỗ trợ `maxDepth` tới 5 (SA4E-471)
- backend/src/engine/retrieval/retrieval-types.ts:122-142 — `fuseRankedList` + RRF_K=60 (SA4E-461, SA4E-469)
- backend/src/modules/memory/engine/edge-on-ingest.ts:48-119 — 4 chiến lược tạo edge (SA4E-471)
- backend/src/modules/memory/engine/edge-on-ingest.ts:152-205 — backfill theo lô + batch insert, sẵn sàng dùng lại (SA4E-471)
- backend/src/modules/memory/engine/crud.ts:138 — xóa edge khi xóa entry (SA4E-471)
- backend/src/modules/memory/engine/search-filter-sql.ts:78 — WORKER_FINDING bị loại khỏi search khi không chỉ định type (SA4E-468)
- backend/src/modules/memory/engine/core.ts:56 — comment xác nhận hành vi ẩn (SA4E-468)
- backend/src/modules/memory/__tests__/WorkerFindingFilters.it.test.ts:37-78 — test bảo vệ hành vi ẩn (SA4E-468)
- backend/src/modules/memory/evolution/CompositeScorer.ts — re-rank heuristic, không phải reranker (SA4E-469)
- backend/src/modules/memory/dispatchers/graph-fallback.ts:80-119 — fallback chỉ khi 0 hit + Pega, expand 1 hop (SA4E-470, SA4E-471)
- backend/src/modules/memory/promotion/service.ts:25 · promotion/scan-queue.ts · promotion/rules.ts:19-28 (minQualityScore = 70) — pipeline promotion có sẵn nhưng không có ứng viên (SA4E-474)
- backend/src/modules/memory/dispatchers/analytics.ts:180 — `handlePromote` đã có (SA4E-474)
- backend/src/admin/services/kb-admin.service.ts:31-44 — duyệt/từ chối promotion queue (SA4E-474)
- backend/src/modules/memory/schema/tables.ts:114-130 — `quality_scores`, `citations` đã có schema (SA4E-474)
- backend/src/modules/memory/schema/indexes.ts:33 — `idx_citations_entry` (SA4E-474)
- backend/src/modules/memory/ingest/ConvertToolResolver.ts:27-64 — đã phân loại convert image OCR / pdf / docx / pptx / xlsx (SA4E-473)
- backend/src/modules/memory/ingest/FormatClassifier.ts:3-7 — markdown/text đi thẳng, còn lại là binary (SA4E-473)
- backend/servers/fastapi/services/liteparse_service.py + servers/fastapi/services/documents_loader.py:173, 237 — parser LiteParse chưa nối vào KB (SA4E-473)
- extension/src/pi-agent/verification-loop.ts + hallucination-grader.ts + faithfulness.ts — answer-level verification, grounding ≥ 0.6, retry ≤ 1 (SA4E-472)
- extension/src/chat/engine/ChatEngineAdapter.ts — adapter chat → LangGraph engine, nơi gắn gate (SA4E-472)
- documents/F7-langgraph-pipeline/TDD.md:106 — `rag-grader-nodes.ts` trong thiết kế (chưa tồn tại) (SA4E-472)
- documents/SA4E-125/Langgraph-Module-Reference.md:225 — mô tả "Corrective RAG (chat subgraph)" (SA4E-472)

---

## Fix SA4E-475 — Ranh giới truy cập file của KB = REPO ROOT (đã sửa trong branch `SA4E-445`)

**Vấn đề:** `mem_ingest_file` từ chối **mọi** file ngoài `<repo>/backend`, vì ranh giới containment của KB/memory bị ghim vào `config.workspace` (= cwd `<repo>/backend`) thay vì **repo root** — trong khi engine (`getEngineWorkspacePath()`) đã dùng repo root ⇒ 2 ranh giới path-security khác nhau trong cùng 1 process. Hệ quả: không ingest được tài liệu epic (`documents/KB-RAG-PIPELINE/**`), 34.5k rows KB hiện có không bị orphan nhưng tài liệu mới không vào được KB.

**Sửa (nguồn sự thật duy nhất = repo root):**
- `backend/src/config/paths.ts` — thêm `getFileAccessBoundaryPath()`; `getEngineWorkspacePath()` trở thành wrapper mỏng của cùng một `resolveRepoWorkspaceRoot()` (hành vi cũ **không đổi**).
- `backend/src/shared/workspace-allowlist.ts` + `workspace-allowlist-roots.ts` — `load(..., requiredRoots)` gộp root bắt buộc (repo root) vào allowlist ở **cả** legacy mode lẫn multi-root mode (`MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE` vẫn chạy).
- `backend/src/index.ts` — allowlist + `MultiWorktreePathResolver` dùng boundary root (không phải `config.workspace`).
- `backend/src/modules/memory/{MemoryModule.ts,MemoryModuleBuilder.ts,memory-services-wiring.ts,dispatchers/dispatcher.ts}` — dispatcher nhận `fileAccessRoot` = boundary root.

**Không đổi:** `config.workspace`, `dbPath`, `dataDir` (⇒ `backend/.code-intel/index.db` + Postgres `sa4e_db` giữ nguyên corpus).

**Containment (cập nhật sau QA 2026-12-16):** ngoài repo root / `../` / NUL byte ⇒ `PATH_REJECTED_OUTSIDE_ALLOWLIST`, ghi **0** dòng. ⚠️ **symlink/junction escape ở nhánh legacy-relative CHƯA bị chặn** (F-1 **Major** — xem mục "Verdict QA" bên dưới); đang sửa tận gốc tại **một choke point duy nhất** cho cả 3 nhánh (absolute / `base_dir` / legacy-relative).

**Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/` (repro-before · unit-test · build/lint · live AC-9 · README). Test mới: `backend/src/shared/__tests__/sa4e-475-file-access-boundary.test.ts` (AC-1..AC-5) + `backend/src/shared/__tests__/sa4e-475-multi-root-allowlist.test.ts` (multi-root env/file).

---

## Fix SA4E-476 — Extension mirror của workspace allowlist cũng phải đăng ký **workspace folder đang mở** (đã sửa trong branch `SA4E-445`)

**Vấn đề:** SA4E-475 đã sửa nửa **backend** (repo root là required root trong `WorkspaceAllowlist`), nhưng nửa **extension** — `extension/src/services/allowlist-mirror.ts` — mirror chỉ đọc `sdlcAgents.workspace.workspaceRoots` (setting) và `MCP_WORKSPACE_ROOTS` (env). Thư mục workspace **đang mở** (`vscode.workspace.workspaceFolders[*].uri.fsPath`) không bao giờ được đăng ký ⇒ `base_dir` = repo root bị từ chối ngay ở extension (`Base64ProxyService.proxyInput` → `resolveWorkspacePath` → `isRootAllowlisted`), với message `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root '…' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.` ⇒ **nguyên tắc "repo root luôn được allow" không đối xứng giữa 2 tầng**.

**Sửa (1 file production, đối xứng `mergeRequiredRoots` của backend):**
- `extension/src/services/allowlist-mirror.ts` — `vscode.workspace.workspaceFolders[*].uri.fsPath` trở thành **REQUIRED root, luôn được đăng ký**; setting + env vẫn là root **bổ sung** (setting trước, env fallback cho phần bổ sung); cache key của `snapshot()` **gồm cả** workspace-folder roots ⇒ mở/đóng folder tự invalidate cache.
- **Không nới containment:** membership vẫn là exact-key ⇒ root nằm ngoài mọi workspace folder vẫn bị từ chối, message legacy **byte-identical**; realpath parity (OI-WT2) + case-folding win32 giữ nguyên.

**Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/extension-mirror-fix.md` + `extension-mirror-live-transcript.md`. Test mới: `extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` (12 test: AC-1..AC-5 + integration trên đúng đường code `Base64ProxyService.proxyInput`).

**Giới hạn (đã GỠ — nói rõ lịch sử):** trước khi reload, extension host còn phục vụ code cũ ⇒ live `mem_ingest_file` với `base_dir` = repo root bị từ chối. **User đã chạy `Developer: Reload Window` (2026-12-16 ~07:22 +07)** ⇒ extension host restart (PID `56276` → `56464`, `startedAt 2026-12-16T00:22:38.823Z`) ⇒ **live AC-1 đã PASS**, xem mục "✅ QA verify live `SA4E-476`" bên dưới.

---

## Verdict QA độc lập — `SA4E-475` (2026-12-16, commit `07081545`)

**Nguồn:** `documents/SA4E-475/TEST-REPORT.md` (QA agent chạy độc lập, 574 dòng) — không phải tự đánh giá của DEV.

**Kết luận: `APPROVED_WITH_FINDINGS`** — 7 PASS · 1 PARTIAL · **1 FAIL**.

| AC | Kết quả | Ghi chú |
|---|---|---|
| AC-1 absolute path trong repo root | ✅ PASS | `{"status":"ingested","entries":1}` |
| AC-2 `base_dir` = repo root (backend) | ✅ PASS | tầng extension còn lỗi → `SA4E-476` |
| AC-3 legacy relative → repo root | ✅ PASS | nội dung DB là monorepo root, không phải backend |
| AC-4 ngoài repo root | ✅ PASS | `PATH_REJECTED_OUTSIDE_ALLOWLIST`, **0 row** |
| **AC-5 traversal / NUL / symlink** | ❌ **FAIL** | **F-1 Major** — symlink/junction escape ở nhánh legacy-relative **được ingest** (row 658693 chứa nội dung file ngoài repo) |
| AC-6 `workspace/dbPath/dataDir` | ✅ PASS | không đổi |
| AC-7 unit test cover AC-1..5 | ⚠️ PARTIAL | **F-2 Major** — symlink bị `skip` trên win32, thiếu case leak |
| AC-8 build/test/lint/size | ⚠️ PASS* | 1 fail = flake perf có sẵn, **không** do thay đổi |
| AC-9 live proof | ✅ PASS | absolute + relative OK, ngoài root bị chặn |

**Findings cần xử lý:**
- **F-1 (Major)** — `backend/src/shared/legacy-path-gate.ts:44-52` không gọi `symlinkEscape()`; `backend/src/shared/path-safety.ts:37-42` chỉ so chuỗi ⇒ junction/symlink trỏ ra ngoài repo **không** bị chặn. Lỗ hổng **có sẵn** (commit `1ec86d35` chỉ **thu hẹp** bán kính), nhưng nằm trong AC-5 ⇒ phải sửa tận gốc: **một choke point real-path containment cho cả 3 nhánh**.
- **F-2 (Major)** — test escape phải **chạy được trên Windows** (junction tạo dưới `%TEMP%\opencode`, không tạo junction trong repo).
- **F-3 (Minor)** — `find_skill` giờ quét `<repo>/.code-intel/skills` (0 → 62 skills) do boundary đổi ⇒ cần tài liệu hoá.
- **F-4 (Minor)** — mirror extension chưa nhận repo root ⇒ `SA4E-476` (đã fix ở `e524ff79`, **đã verify LIVE PASS** — commit QA `4d8bd930`+`a202fcb2`+`05562943`+`a2b7ccc8`).
- **F-5/F-6** — AC-6 chưa có assertion tự động; `lint:lines` mặc định rỗng.

**Ledger DB (PostgreSQL `sa4e_db.knowledge_entries`):** 34.564 (baseline) → 34.574 (QA probes hợp lệ) → **34.574 sau toàn bộ probe từ chối (0 side effect)** → 34.576 (ingest hợp lệ) → 34.577 (probe escape) → **34.576 (đã xoá row probe 658693)** ⇒ **không mất dữ liệu KB, không orphan**.

**Không xác minh được (nói rõ, lúc review `SA4E-475`):** live AC-9 qua wrapper 9183 ở cuối review (backend của extension mất listening socket) · hành vi "before" live của parent commit · fix `SA4E-476` (→ **đã verify live ở mục kế tiếp**) · hành vi POSIX/macOS · multi-root concurrency · soak test.

### ✅ Re-verify sau fix F-1/F-2 (commit `12b704bc`) — QA độc lập, commit `49ef3d8e`

**Verdict: `APPROVED_WITH_FINDINGS` — F-1 ✅ CLOSED · F-2 ✅ CLOSED · AC-5 → PASS · AC-7 → PASS.**

QA **đo lại độc lập** (không tin báo cáo implementer): probe end-to-end bằng **module production thật** (import qua `pathToFileURL`) + **SQLite tạm** (`makeTempDb()`), fixture + junction **ngoài repo** (`%TEMP%\opencode\qa475-reverify`).

| Kiểm chứng | Kết quả thực đo |
|---|---|
| Ma trận 4 nhánh | legacy-relative · legacy-absolute · `base_dir` · resolver-no-`base_dir` → **REJECT, 0 row, marker KHÔNG vào KB** ✅ |
| Ma trận T1–T10 (win32) | **PASS, 0 skip** — T7 case-variant **ACCEPT** · T9 root-đứng-sau-junction **ACCEPT** ⇒ **không** false-positive ✅ |
| Targeted suite | **5 files / 58 tests / 58 pass / 0 skipped** ✅ |
| Gates | `npm run build` exit 0 · `npm run lint` exit 0 (47 warning pre-existing, **0** ở file SA4E-475) · 12 file đổi tối đa **195** dòng ✅ (`lint:lines` exit 0 nhưng **vacuous** ⇒ F-6 vẫn open) |
| F-7 | 3 file evidence đã có block "⚠️ Đính chính (F-7, QA review)" ✅ |
| F-8 động | **Xác nhận 4/4 ESCAPE** + attribution pre-existing (`git diff` rỗng cho cả 2 commit) ⇒ tách `SA4E-477` ✅ |
| Ledger DB | 34.579 → 34.582 (+3 artefact của chính implementer); audit artefact probe QA = **0 match** ⇒ không rò rỉ ✅ |

**`SA4E-475` → Done.** Báo cáo: `documents/SA4E-475/TEST-REPORT.md` §11 (11.0–11.11), diff **insertions-only** (+315) ⇒ verdict gốc §1–§10 không bị xoá/sửa.

**F-9 (Major, còn OPEN — đã tách `SA4E-477`, ngoài scope `SA4E-475`):** 4 consumer khác của `resolveWithinWorkspace` vẫn escape — `handleStreamWriteFile` (legacy branch → **ghi file ra ngoài ranh giới**), `AgentShieldScanner`, `getSourceSnippet`, `handleCodeContext`. Consumer **ghi** file cần file *chưa tồn tại* ⇒ cần **primitive write-safe mới** (thiết kế, không vá tay).

---

## ✅ QA verify LIVE `SA4E-476` — sau `Developer: Reload Window` (2026-12-16)

**Verdict: `PASS` — AC-1 xanh LIVE.** Commit QA: `4d8bd930` → `a202fcb2` → `05562943` → `a2b7ccc8`.

**Instance được probe (resolve runtime, không hardcode):** `mcpUrl` từ `.code-intel/settings.json` = `http://127.0.0.1:9183/mcp` · extension host PID `56464`, `startedAt 2026-12-16T00:22:38.823Z` (restart ~4h43m sau fix `e524ff79`) · `serverInfo` `sdlc-agents-4-enterprise` v1.11.0 · workspace folder live: **1** (`…\SDLC-Agents-4-Enterprise`).

**Ma trận 6 probe (JSON-RPC `tools/call mem_ingest_file` qua extension host):**

| # | Probe | Kết quả thật | Verdict |
|---|---|---|---|
| **P1** | `base_dir` = repo root | `{"status":"ingested","entries":1,...}` `isError:false` | ✅ **AC-1** |
| P2 | control, không `base_dir` | `{"status":"ingested","entries":1,...}` | ✅ |
| P3 | `base_dir` ngoài repo | `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root '…' is not registered in the allowlist` | ✅ |
| P4 | `base_dir` = repo root + `file_path` `../../../…` | `PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path '…' is outside workspace root '…'` | ✅ |
| P5 | `base_dir` = sibling prefix `<repo>-evil` | `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root '…-evil' is not registered…` | ✅ |
| P6 | absolute path ngoài repo, không `base_dir` | `PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: … outside workspace root …` | ✅ |

**6/6 khớp kỳ vọng** (2 ingested + 4 bị từ chối đúng mã lỗi). P3/P5 wording legacy **byte-identical**; wording P4 là containment message có sẵn từ `base-dir-resolution.ts:99-106` (đối chiếu `e524ff79^` ⇒ **không** do ticket này sửa). Parity qua tool native: cùng `{"status":"ingested","entries":1}`.

**Tầng nào chặn (SM đối chiếu code, không suy đoán từ message):** cả 4 probe tiêu cực bị chặn **ở tầng extension** (first line of defense), **chưa tới backend** — P3/P5: `extension/src/services/base-dir-resolution.ts:70` (`isRootAllowlisted` false) · P4: `base-dir-resolution.ts:99-106` (`isPathWithinRoot` false) · P6: `extension/src/backend-local-tools/fs-guards.ts:49-50`. Tầng backend có cổng tương đương, đã đo độc lập ở `SA4E-475` (`multi-worktree-path-resolver.ts:106-114`, `:139`, `:94-100`; `legacy-path-gate.ts:101`).

**Ledger (`sa4e_db`, chỉ `SELECT`):** 34.584 trước 6 probe → **34.584 sau 6 probe (delta 0)** · `mem_search(marker)` = **0 hit** · `content ILIKE '%This file lives OUTSIDE the repository tree on purpose%'` = **0 rows** ⇒ nội dung ngoài ranh giới **không bao giờ** vào KB.

**Gates (chạy thật trong `extension/`):** `npm run compile` exit **0** · `npm run lint` exit **0**, **0 error** (69 warning có sẵn) · targeted 5 file **53/53 PASS** · `npm run test` → **858 file: 857 passed | 1 skipped · 6.572 test: 6.566 passed | 6 skipped · 0 failure (136,02s)**.

**Mapping AC:** AC-1 live ✅ · AC-2 ✅ (P3/P5 live + assert byte-identical) · AC-3 ✅ *mức UNIT* (chưa verify live) · AC-4 ✅ *mức UNIT* (chưa verify live) · AC-5 ✅ 12/12 · AC-6 ✅ 4 file/41 test · AC-7 ✅ · DoD-1/2/3 ✅ (lesson `id=658695`).

**Không verify được (nói rõ):** AC-3 multi-root live (window chỉ có **1** workspace folder — mở folder thứ 2 sẽ gián đoạn phiên khác) · AC-4 extra-root live (chưa cấu hình root bổ sung) · không chạy lại backend (`SA4E-475`) · không test OS khác · không audit write-level từng row P1/P2 (UPSERT không bump `updated_at`).

**Báo cáo:** `documents/SA4E-476/TEST-REPORT.md` (551 dòng) + `evidence/path-boundary-fix/extension-mirror-live-transcript.md` **§5–§6** (append-only: `git diff --numstat e524ff79..HEAD` = **173 insertions / 0 deletions** ⇒ §1–§4 (bằng chứng live FAIL cũ) còn nguyên lịch sử).

**⇒ `SA4E-476` → Done.** Cả 2 lớp path-boundary (backend `SA4E-475` + extension mirror `SA4E-476`) đã đóng và **verify live**.

**Vẫn OPEN — `SA4E-477` (Bug/High/security, id `14365`):** F-9 — 4 consumer khác của `resolveWithinWorkspace` vẫn escape (`handleStreamWriteFile` **ghi file ra ngoài ranh giới** · `AgentShieldScanner` · `getSourceSnippet` · `handleCodeContext`). P3–P6 chỉ phủ **đường `mem_ingest_file`** ⇒ **không** đồng nghĩa cả lớp lỗ hổng đã đóng.

---

## ⚠️ WAVE 0' — ĐO THỰC TẾ PHÁT HIỆN BLOCKER THIẾT KẾ (2026-12-16 ~10:40)

**User chốt 2026-12-16:** ưu tiên wave 0' (`SA4E-467` + `SA4E-468`) · **KHÔNG** dựng worktree riêng (tiếp tục trong shared tree, giữ nguyên guardrail).

**Backup prod trước khi chạm DB:** `npm run db:backup` lúc **10:40:49** ⇒ `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,3 GB).

**Đo read-only trên `sa4e_db` (SELECT) — kết quả làm sập giả định trong AC của cả 2 ticket.** ⇒ **DEV không được code trước khi TDD delta chốt.**

### `SA4E-467` — 3 blocker
| # | Blocker | Hệ quả |
|---|---|---|
| 1 | Cột vector là **`bytea`**, không phải kiểu pgvector (`knowledge_entries.vector` 2.591 dòng, `octet_length=1536` = 384 × float32; `knowledge_vectors.vector` cũng bytea) | pgvector **không tạo được** HNSW/ivfflat trên cột bytea ⇒ **bắt buộc DDL** (cột `vector(384)` hoặc bảng shadow) + backfill + index. **AC-A.3 không thể đạt** nếu không đổi schema. |
| 2 | **`knowledge_vectors` rỗng (0 dòng)** — 2.591 vector legacy nằm ở `knowledge_entries.vector` (đường ghi cũ); vector này **không mang provenance** (bytea không có model/dimension). Bảng thiếu **4 cột**: `content_hash`, `source`, `backend_kind`, `needs_reindex`. PG có cột legacy còn SQLite **không** (`SQLITE_ERROR: no such column: vector`) | AC-A.1 phải migrate **từ `knowledge_entries.vector`** + suy ra model/dimension (`octet_length/4 = 384` + model đang cấu hình; backend là hash-fallback ⇒ `needs_reindex=true` ⇒ skip theo AC-A.7). **Parity AC-A.9 vỡ ngay ở tầng schema.** |
| 3 | **AC-A.4 đòi đo p95 trên ≥10.000 chunk** nhưng prod chỉ có 2.591 | Benchmark phải chạy trên **test stack `sa4e-test`** với ≥10k dòng (AC-A.4 cho phép "ghi rõ lý do" nếu không đạt). |

✅ **R8 xác nhận lại bằng đo:** `pg_extension` có **`vector` 0.8.2** ⇒ HNSW khả dụng.

### `SA4E-468` — 4 blocker
| # | Blocker | Hệ quả |
|---|---|---|
| 1 | **KHÔNG có bảng `failed_tasks`** — 15.372 task fail nằm trong `pending_tasks` (`status='FAILED'`) | Mọi thiết kế phải dựa trên `pending_tasks`, không có bảng riêng. |
| 2 | Cột **`dead_lettered_at` ĐÃ TỒN TẠI** nhưng toàn bộ NULL | Cơ chế dead-letter **có cột chưa ai dùng** ⇒ tái dùng thay vì tạo bảng mới. |
| 3 | `error_message` **NULL ở toàn bộ 15.372 dòng**; thông tin lỗi thật ở cột **`error`** | Phải group theo `error` — group-by `error_message` trả 1 nhóm rỗng (false conclusion "một lỗi duy nhất"). |
| 4 | Root cause: OpenAI 400 **context overflow** (max 32.768 tokens; prompt ≥ 31.969 input + 800 output = 32.769) trên symbol Pega `Data-Mobile-Application-Branding-Asset`; tất cả 15.372 đều `retry_count = 3 = max_retries` | AC-B.2 cấm xoá dòng ⇒ phải **sửa prompt assembly** rồi re-enqueue có kiểm soát. |

### Baseline đã trôi (ticket đo 2026-12-15 → đo lại 2026-12-16)
`knowledge_entries` 34.564 → **34.631** · `WORKER_FINDING` 28.562 (82,7%) → **28.590 (82,6%)** · pending TAG 5.158 → **5.223** · pending CODE 4.003 → **3.911** · pending VECTOR 244 → **244** · **tổng pending 9.405 → 9.378** · failed 15.372 → **15.372** (không đổi).

⇒ **AC-B.3 ("về 0 hoặc dưới ngưỡng thống nhất với SM")** — SM sẽ **chốt ngưỡng** sau khi có đề xuất từ TDD delta; **không** chốt ngưỡng bừa.

### Phân công & trạng thái
- **`SA4E-467` sở hữu 244 task `VECTOR_EMBEDDING`** (AC-A.2) ⇒ `SA4E-468` **không** drain lại (chống trùng); `SA4E-468` chỉ drain TAG_ENRICHMENT + CODE_ENRICHMENT (5.223 + 3.911).
- Cả 2 ticket đã chuyển **In Progress** trên Jira (kèm comment nêu blocker).
- **Đang chạy:** `sa-agent` viết `documents/SA4E-467/TDD.md` + `documents/SA4E-468/TDD.md` — chốt: chiến lược schema, cơ chế bytea→vector, xử lý vector legacy thiếu provenance, đường đọc ANN + fallback kèm log (AC-A.6), phương pháp benchmark ≥10k, dead-letter/dedupe/backoff/metric, cờ `include_worker_findings` + **xác định cơ chế session isolation thật**, và **ma trận quyền sở hữu file giữa 2 ticket** để tránh đụng file khi chạy song song.
- **Sau khi TDD chốt:** DEV triển khai theo TDD → QA verify độc lập → SM chuyển Done.

### Pre-flight hạ tầng (SM, 2026-12-16 ~10:55) — 3 blocker **hạ tầng** ngoài blocker thiết kế

> SM kiểm tra hạ tầng **trước** khi giao DEV, tránh DEV mất ngày làm rồi mới biết test stack không dùng được.

| # | Vấn đề | Bằng chứng | Hệ quả |
|---|---|---|---|
| **1** | **`npm run db:test:up` HỎNG** | `npm run db:test:config` fail: `DATABASE_URL_SECRET_FILE`, `POSTGRES_PASSWORD_SECRET_FILE`, `POSTGRES_USER`, `POSTGRES_DB`, `PRIMARY_WORKSPACE`, `ORCA_WORKSPACE_1` đều "missing a value" (`backend/scripts/db/test-compose.mjs` gọi compose mà **không set env**; `backend/docker-compose.yml` dùng `${VAR:?…}`). `backend/secrets/` chỉ có file `.example`. | Test stack không dựng được ⇒ **AC-A.4/A.5/A.9 không thực hiện được**. |
| **2** | **Test stack KHÔNG có pgvector** | `backend/docker-compose.yml:65` → image **`postgres:15-alpine`**; `backend/docker-compose.test.yml` không override image. | Test stack **PG 15 không pgvector** ⇒ **không tạo được** HNSW/ivfflat ⇒ AC-A.3/A.4/A.5/A.9 **vô khả thi**. |
| **3** | **Drift compose ↔ prod** | Prod thật: container **`sa4e-postgres`**, image **`pgvector/pgvector:pg16`** (PG **16.13**), `vector` **0.8.2**, port 5432, **không có label compose** ⇒ start thủ công. Compose trong repo khai `postgres-sa4e` + `postgres:15-alpine`. | DEV theo compose ⇒ chạy/test trên **PG 15 không pgvector** ⇒ **parity sai** với prod thật. |

**Đã giao `devops-agent`** sửa (1)+(2) — override image test stack → `pgvector/pgvector:pg16` (khớp prod), `CREATE EXTENSION vector` trong `sa4e_db_test`, resolve env/secret, loại service app của base khỏi test stack, verify bằng `CREATE EXTENSION` + tạo/drop index HNSW thật. **Không** đụng prod. Align compose với thực tế prod ⇒ **đề xuất văn bản, chờ SM/user duyệt**.

**Yêu cầu bổ sung cho TDD:** thiết kế **KHÔNG giả định** test stack đã có pgvector; phải nêu **tiền đề hạ tầng** (`vector` 0.8.x trên PG 16.x), phải **verify version thật** (`select version()`, `extversion`) **trong script migrate trước khi chạy** với hành vi **fail-safe** (thiếu extension ⇒ từ chối chạy kèm log, **không** fallback im lặng); **không hardcode port test** (port `5433` đang bị container `obpm-postgres` đã Exited giữ).

---

## ✅ QUYẾT ĐỊNH USER 2026-12-16 ~11:10 — UAT chạy trên **DB riêng trong prod Postgres** (bỏ hướng docker test stack)

**User:** *"Đừng dùng SQL like để làm UAT, hãy tạo 1 database trong prod postgres để làm UAT, như vậy tốt hơn"*.

**Lý do:** `backend/docker-compose.test.yml` dùng `postgres:15-alpine` **không pgvector** + `db:test:up` **hỏng** (thiếu 6 env var) + compose repo **lệch** prod thật ⇒ dựng stack riêng tạo ra môi trường **không giống prod** ⇒ sai parity.

### Hạ tầng UAT mới

| Hạng mục | Giá trị |
|---|---|
| **Database UAT** | **`sa4e_db_uat`** (owner `sa4e_user`) — **trong prod Postgres instance**, **KHÔNG** phải container riêng |
| **Server** | container `sa4e-postgres`, image `pgvector/pgvector:pg16` — **cùng server với prod** ⇒ PG **16.13** + pgvector **0.8.2** ⇒ **parity đúng** |
| **Seed dataset** | `pg_restore` đầy đủ dump prod `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,08 GB) ⇒ UAT có **dữ liệu thật**: 34.6k entries · 2.591 legacy vector · 15.372 failed · 9.378 pending · 1.46M `code_embedding` · 1.52M `code_chunk` · 133k/118k graph |
| **Vì sao restore được** | Dump custom-format có `TABLE DATA` cho `knowledge_entries`/`knowledge_vectors`/`pending_tasks` (đã validate `pg_restore --list`: 672 TOC entries). Drop extension `vector` đã tạo trước khi restore (TOC chứa `EXTENSION - vector`) để tránh xung đột. |
| **An toàn** | Mọi lệnh chỉ nhắm `sa4e_db_uat`. **KHÔNG** script nào `DROP DATABASE sa4e_db`. `db:uat:down` bắt buộc `--yes`. Prod backup đã có + validate. |
| **Scripts (DevOps)** | `npm run db:uat:info` (PG version + `vector` version + fail-safe nếu thiếu) · `db:uat:backup` · `db:uat:reset [--dry-run]` · `db:uat:down [--yes]` — đọc creds từ `backend/.code-intel/database.json` (key `username`/`password`/`database`/`host`/`port`), **không hardcode** |
| **Trỏ backend về UAT** | Qua **env** (`DATABASE_URL`/`DATABASE_ADAPTER`), **KHÔNG** sửa `backend/.code-intel/database.json` (đang chạy thật cho extension) |

### Hệ quả lên AC của wave 0'
- **AC-A.4 / A.5** (p95 ≥5× trên ≥10.000 chunk; recall@10 ≥0,95× exact-scan) → đo trên **`sa4e_db_uat`**; ≥10k chunk bằng **seed synthetic bổ sung** vào UAT DB (prod **không** bị đụng).
- **AC-A.2** (drain 244 VECTOR_EMBEDDING) → chạy trên UAT DB trước; prod chỉ chạy **sau khi QA xác nhận**.
- **AC-A.9** (parity SQLite + PG) → PG nhánh chính chạy trên `sa4e_db_uat`; SQLite nhánh brute-force BLOB.
- **Tiền đề hạ tầng** cho TDD: `vector` **0.8.x** trên PG **16.x** — **đã thoả** (cùng server prod), không còn phụ thuộc DevOps sửa docker.
- **Fail-safe vẫn giữ**: script migrate phải **verify version thật** (`select version()`, `extversion`) **trước khi chạy**; thiếu extension ⇒ từ chối chạy kèm log, **không** fallback im lặng.

### ✅ UAT DB đã sẵn sàng (restore 2026-12-16 ~11:25, 0 lỗi)

`pg_restore -d sa4e_db_uat --jobs=4 --no-owner --no-privileges` từ dump prod ⇒ **EXITCODE=0**, log 1.796 dòng, **0 lỗi**, DB UAT **7.998 MB**.

| Bảng | Prod (đo 11:2x) | UAT (snapshot 10:40:49) |
|---|---|---|
| `code_embedding` / `code_chunk` | 1.462.086 / 1.517.669 | ✅ **khớp tuyệt đối** |
| `graph_edges` / `knowledge_vectors` | 118.335 / 0 | ✅ **khớp tuyệt đối** |
| `knowledge_entries` có vector | 2.591 | ✅ **khớp** |
| `CODE_ENRICHMENT` FAILED / PENDING | 15.372 / 3.911 | ✅ **khớp** |
| `VECTOR_EMBEDDING` PENDING | 244 | ✅ **khớp** |
| `knowledge_entries` / `pending_tasks` / `graph_nodes` / `TAG_ENRICHMENT` PENDING | 34.664 / 110.625 / 133.459 / 5.258 | 34.629 / 110.590 / 133.424 / 5.223 (**+35** — prod ingest thêm sau 10:40:49, **không** phải lỗi restore) |

⇒ UAT là **snapshot đóng băng** ⇒ mọi lần chạy lại cho kết quả giống nhau. Bằng chứng: `documents/KB-RAG-PIPELINE/evidence/uat-db-provisioning.md` + `uat-db-provisioning-restore.log`.

**⚠️ Baseline prod là mục tiêu di động:** `TAG_ENRICHMENT` PENDING **5.223 (10:40) → 5.258 (11:2x)** ⇒ backlog tự sinh theo tốc độ ingest ⇒ **AC-B.3 phải chốt ngưỡng theo tốc độ/steady-state**, không phải "về 0" tuyệt đối. SM sẽ chốt sau khi có đề xuất từ TDD.

---

## ⚠️ SỰ CỐ 2026-12-16 — Mất WIP trong shared tree (bài học bắt buộc cho AI sau)

Chi tiết đầy đủ: **`documents/KB-RAG-PIPELINE/RUN-LOG.md`**.

**Tóm tắt:** QA sub-agent chạy `git worktree remove --force` trên worktree tạm chứa **NTFS junction trỏ vào repo dùng chung** ⇒ Git xoá xuyên junction ⇒ mất ~8.000 file tracked + `node_modules`; WIP chưa commit của session `SA4E-454 dot 8.2` bị xoá (untracked file không khôi phục được; dot 8.1 đã commit nên nguyên vẹn).

**Quy tắc bắt buộc cho mọi agent làm việc trong repo này:**
1. **Cấm tuyệt đối:** `git stash` (mọi dạng) · `git reset` (mọi dạng) · `git checkout -- .` · `git checkout <sha> -- <path>` trong shared tree · `git restore` (mọi dạng) · `git clean` · `git worktree remove` · `git rebase/merge` · `git add -A` · `git commit -a`.
2. **Đối chiếu revision khác** chỉ bằng `git show` / `git diff` (read-only). Cần cây riêng → `git worktree add --detach` vào `%TEMP%\opencode\<unique>`, **không bao giờ remove**, và phải bảo đảm **không junction** nào trỏ vào repo dùng chung.
3. **Không tạo junction/symlink trong cây repo** — luôn đặt dưới `%TEMP%\opencode\`.
4. **Commit ngay sau khi test pass** (không gom lại), pathspec tường minh.
5. **`git worktree remove` là lệnh NGUY HIỂM trong shared tree** — không dùng để "dọn tạm"; dùng `[System.IO.Directory]::Delete(path, false)` cho junction thay thế.

---

## Fix SA4E-475 F-1/F-2 — Chặn symlink/junction escape ở **mọi** nhánh của file-access boundary (đã sửa trong branch `SA4E-445`)

**Vấn đề (F-1 = Major, AC-5 FAIL):** ranh giới truy cập file của KB quyết định containment bằng **so sánh chuỗi** (`path.resolve` + prefix) ⇒ junction/symlink **bên trong** ranh giới nhưng trỏ ra **ngoài** ranh giới bị bỏ qua ⇒ `fs.readFile` đi theo link ⇒ nội dung ngoài ranh giới **được ghi vào knowledge base** (QA row 658693). Lỗi **có sẵn**, không do `1ec86d35` gây ra (commit đó chỉ **thu hẹp** bán kính tấn công). **F-2 = Major:** mọi case symlink bị `skip` trên win32 ⇒ CI Windows xanh trong khi lỗ hổng còn mở.

**Sửa — MỘT choke point dùng chung (trích từ pattern SA4E-223, không nhân bản logic):**
- `backend/src/shared/real-path-containment.ts` **(mới)** — primitive real-path containment dùng chung: `resolveContainedPath` / `symlinkEscape` / `canonicalRealPathSync` (`.native` ⇒ mở rộng 8.3) / `resolveWorkspaceRoot` / `nearestExistingRealPath` / `containsPath` (+`containsFolded` delegate) / `stripDevicePrefix` (`\\?\`, `\\?\UNC\`) / `isDriveRelativePath` (`C:foo`). Cả hai vế (root & candidate) đều canonicalize ⇒ **root đứng sau junction không còn false-positive**.
- `backend/src/engine/indexer/path-safety.ts` — **re-export mỏng** (giữ public API cho 4 consumer) ⇒ indexer scanner và pipeline file-access dùng **cùng một** implementation.
- `backend/src/shared/legacy-path-gate.ts` (site #1, nhánh legacy **relative** — nhánh rò rỉ) · `backend/src/shared/multi-worktree-path-resolver.ts` (site #2, resolver legacy) · `backend/src/modules/memory/dispatchers/helpers.ts` (site #3, **đường đọc** `fs.promises.readFile`) — **mọi** nhánh (legacy relative / legacy absolute / `base_dir` / đường đọc) đều chạy `symlinkEscape`.
- `backend/src/shared/path-resolution-errors.ts` **(mới)** — gom message builder của các nhánh (wording byte-identical với contract cũ).
- `backend/src/shared/path-safety.ts::resolveWithinWorkspace` — **không đổi** (8 consumer production; realpath fail với file chưa tồn tại ⇒ không sửa tại chỗ).

**Ma trận 4 nhánh (đo bằng probe thật, trước/sau cùng harness):**

| Nhánh | Trước | Sau |
|---|---|---|
| legacy **relative** | ❌ ACCEPTED (đọc + ingest file ngoài ranh giới) | ✅ REJECTED + 0 row |
| legacy **absolute** | ✅ REJECTED | ✅ REJECTED |
| `base_dir` | ✅ REJECTED | ✅ REJECTED |
| resolver **không** `base_dir` | ❌ ACCEPTED | ✅ REJECTED |

**Test (F-2):** `backend/src/shared/__tests__/sa4e-475-symlink-escape.test.ts` (15 test — ma trận **T1–T10**) + `real-path-containment.test.ts` (23 test — unit từng export) + fixture `sa4e-475-junction-fixture.ts`. Junction NTFS (`fs.symlinkSync(..., 'junction')`, **không cần admin**), fixture nằm trong `%LOCALAPPDATA%\Temp\opencode\`, **không** trong cây repo; gỡ link bằng `fs.rmdirSync` (**chỉ gỡ link**) trước cleanup ⇒ không xoá nhầm target. **0 skip** trên Windows (trước fix: 4 case của SA4E-475 + 2 case của `engine/indexer/path-safety` bị skip). Vì gate 200 dòng/file, 3 assertion ở mức primitive được **chuyển** sang `real-path-containment.test.ts` (không mất coverage).

**Kết quả (win32):** `npm run build` → 0 · `npx tsc --noEmit` → 0 · `npm run lint` → 0 error (47 warning max-lines của file có sẵn) · `npm run lint:lines --staged` → **PASSED** (12 file ≤ 200 dòng) · targeted 12 file → **137 passed / 0 skipped** · 3 suite mới → **47 passed** · `npm run test:unit` → **4517 passed | 4 skipped | 1 failed** (fail duy nhất = perf-budget 500 ms của `repo-map-service.test.ts`, **có sẵn** & **không liên quan**: `engine/map/repo-map-rank.ts` là module 0 import ⇒ chạy riêng ⇒ 5 passed 3/3 lần).

**F-7 — sửa claim sai trong tài liệu epic:** "symlink escapes are still rejected" **không chính xác** (chỉ đúng 2/4 nhánh) ⇒ đã sửa ở `evidence/path-boundary-fix/README.md`, `ac9-live-proof.md`, `unit-test-output.md` (thêm đính chính, không xoá lịch sử).

**F-8 — tách ticket, KHÔNG tự mở rộng scope:** đã **probe động** 4 consumer còn lại của `resolveWithinWorkspace` ⇒ `engine/graph/traverse-helpers.ts` (đọc ra ngoài), `engine/tools/code-intel-handlers.ts` (`handleCodeContext` đọc ra ngoài, `handleStreamWriteFile` **ghi** ra ngoài), `modules/security/agentshield/AgentShieldScanner.ts` (đọc ra ngoài) — cùng lớp lỗi nhưng thuộc **tool khác**; 3 consumer **WRITE** tạo file chưa tồn tại ⇒ cần primitive write-safe mới (thiết kế, không vá tay) ⇒ đề xuất ticket **`SA4E-477` (Bug / High / security)**.

**Bằng chứng đầy đủ:** `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/symlink-escape-fix.md` (root cause · code path trước/sau · probe transcript trước/sau · ma trận 4 nhánh · ma trận T1–T10 · audit F-8).

---

## ⚠️ CHUẨN CLI CỦA WAVE 0' — npm 11.12.0 NUỐT FLAG (2026-12-16 ~16:10, SM chốt)

> Chi tiết đầy đủ: **`documents/KB-RAG-PIPELINE/RUN-LOG.md`** (mục *INCIDENT #2*) + `STATUS.json` (`npmArgBug`, `incidentUatDbWipe`).

### Vì sao có mục này

Trong lúc điều tra **INCIDENT #2** (`sa4e_db_uat` bị xoá sạch — **đã khôi phục 100 %**, prod **không** bị đụng), SM đo được trên máy này:

> **npm 11.12.0 NUỐT MỌI FLAG `--xxx` sau MỘT dấu `--`** — `npm run x -- --dry-run` ⇒ script nhận `argv=[]`.

Đo bằng probe tương lai (`package.json` tạm, **không** đụng DB): `--dry-run` / `--apply` / `--source x` / `--foo bar` / `--i-have-a-backup` ⇒ **đều `[]`**; positional `apply` ⇒ `["apply"]`; **hai** dấu `--` (`npm run x -- -- --dry-run`) ⇒ `["--dry-run"]` ✅; **alias trong `package.json`** ⇒ flag truyền nguyên vẹn ✅; **env var** ⇒ nguyên vẹn ✅. Đã **loại trừ**: `ignore-scripts=true` (thử `--ignore-scripts=false` + `npm_config_ignore_scripts=false` — vẫn nuốt), `script-shell=null`, `dry-run=false`, `node-options=null`.

⇒ **Toàn bộ CLI ghi trong TDD 467/468 theo dạng `npm run kb:* -- --flag` là KHÔNG chạy được** ⇒ DEV sẽ implement sai ⇒ QA không verify được ⇒ wave 0' bị chặn. Vì `db:uat:reset` mặc định là **apply**, sự cố đã nổ thành mất dữ liệu UAT.

### Chuẩn áp dụng (bắt buộc cho `kb:vector:*`, `kb:backlog:*`, `db:uat:*`)

| # | Quy tắc |
|---|---|
| **1** | **SAFE BY DEFAULT** — mọi script mặc định **PLAN (read-only)**; **không** lệnh nào mặc định ghi DB |
| **2** | **K1 — alias `package.json`** là kênh **CHÍNH** (miễn nhiễm npm 100 %: flag nằm trong script string nên npm không parse nó): `kb:vector:migrate:plan` / `:apply` · `kb:vector:drain:plan` / `:apply` · `kb:vector:verify` / `:verify:drift` · `kb:vector:rollback:plan` / `:apply` · `kb:vector:benchmark:plan` / `:apply` · `kb:backlog:drain:plan` / `:apply` · `kb:backlog:requeue:plan` / `:apply` · `kb:backlog:metrics` · `db:uat:info` · `db:uat:backup` · `db:uat:reset` (PLAN) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (REFUSE) · `db:uat:down:apply` · `db:uat:env` |
| **3** | **K2 — biến môi trường** (kênh phụ, cho giá trị động): `KB_VECTOR_*` (MODE · TARGET_DB · ALLOW_WRITE · ALLOW_PROD · BACKUP_VERIFIED · LIMIT · BATCH_SIZE · CONCURRENCY · SAMPLE · REEMBED_SAMPLE · DRIFT_MEASURE · **MARK_STALE** · **REQUEUE_STALE**) · `KB_BACKLOG_*` (MODE · TARGET_DB · ALLOW_WRITE · ALLOW_PROD · BACKUP_VERIFIED · LIMIT · BATCH_SIZE · CONCURRENCY · TASK_TYPE · PROJECT) · `DB_UAT_*` (**APPLY** · **DOWN** · **TARGET** · **SOURCE** — theo implementation DevOps thực tế, KHÔNG phải `MODE`/`TARGET_DB`/`ALLOW_DROP`) |
| **4** | **K3 — flag CLI** chỉ khi gọi `node` **trực tiếp**; qua `npm run` bắt buộc **hai** dấu `--`: `npm run x -- -- --apply` |
| **5** | Mode **APPLY** cần **3 điều kiện ĐỒNG THỜI**: target allow-list (`sa4e_db_uat`; prod `sa4e_db` chỉ khi `*_ALLOW_PROD=1`) **+** `*_ALLOW_WRITE=1` **+** `*_BACKUP_VERIFIED=1` ⇒ cờ bị nuốt ⇒ script **vẫn ở PLAN** (fail-safe) ⇒ thiếu điều kiện ⇒ **abort**, in đúng 1 dòng lý do, **zero write** |
| **6** | Mọi script **in header tự chứng minh chế độ**: `argv: [...] · env: ... · mode: PLAN\|APPLY` |
| **7** | Thao tác **phá huỷ** phải **nguyên tử**: restore vào DB staging → verify → **swap** (rename); **không** drop DB đích trước khi bản thay thế đã được chứng minh tốt |
| **8** | Dạng `npm run x -- --flag` **bị cấm** trong tài liệu (trừ khi ghi rõ là dạng **hai** dấu `--`) |

### 6 quyết định SM về CLI (C-1…C-6, 2026-12-16 ~17:05)

SA đã bàn giao CLI contract cho **cả 2 TDD** (commit `083c8b16` + `17f4bb4a`) và nêu 6 câu hỏi cần SM chốt. **SM đã chốt:**

| # | Câu hỏi của SA | Quyết định SM |
|---|---|---|
| **C-1** | `KB_VECTOR_MARK_STALE=1` / `KB_VECTOR_REQUEUE_STALE=1` (ngoài danh mục chuẩn) | ✅ **CHẤP NHẬN** — thêm vào danh mục K2 chính thức (alias không mang được sub-mode qua npm ⇒ env là kênh đúng). **Bổ sung: mutual exclusion** — bật cả hai ⇒ `exit 2` + `KB_VECTOR_MODE_CONFLICT` + zero write |
| **C-2** | Xung đột tín hiệu tường minh vs `KB_*_MODE` | ✅ **CHẤP NHẬN** — fail-safe: xung đột ⇒ refuse `exit 2` + `KB_*_MODE_CONFLICT` + 1 dòng reason + **zero write** |
| **C-3** | `kb:vector:verify` / `kb:backlog:metrics` không có cặp `:plan`/`:apply` | ✅ **CHẤP NHẬN 1 alias** — nhưng mode **CỐ ĐỊNH = PLAN (read-only)**; truyền `KB_*_MODE=apply` ⇒ `exit 2` + `KB_*_MODE_CONFLICT` (không có nhánh apply) |
| **C-4** | Script benchmark `benchmark-ann.mjs` chưa có alias | ✅ **CHẤP NHẬN + thêm alias** — `kb:vector:benchmark:plan` (đo recall@10 + p95, read-only) + `kb:vector:benchmark:apply` (seed 12.000 corpus ONNX thật + đo ⇒ **ghi** ⇒ đủ **3 điều kiện** guard) |
| **C-5** | `db:uat:*` là script của DevOps | ✅ **CHẤP NHẬN — contract ĐÃ ĐÓNG** theo implementation DevOps đã verify thật (mục dưới) |
| **C-6** | Namespace `KB_VECTOR_*` / `KB_BACKLOG_*` / `DB_UAT_*` không trùng | ✅ **CHẤP NHẬN** — giữ nguyên |

### Contract `db:uat:*` đã đóng (đo từ code DevOps thực tế, 2026-12-16 ~17:00)

> **Bằng chứng:** `documents/KB-RAG-PIPELINE/evidence/uat-db/db-uat-safety-audit-2026-12-16-16-45.log` — **8/8 PASS** (A · B · C · D · E · F · G · H).

| Hạng mục | Giá trị chuẩn (theo code thật) |
|---|---|
| Alias | `db:uat:info` · `db:uat:backup` · `db:uat:reset` (**PLAN**) · `db:uat:reset:plan` · `db:uat:reset:apply` · `db:uat:down` (**REFUSE**) · `db:uat:down:apply` · `db:uat:env` |
| Env | `DB_UAT_APPLY=1` (reset apply) · `DB_UAT_DOWN=1` (down apply) · `DB_UAT_TARGET=<db>` · `DB_UAT_SOURCE=<path>` |
| Allow-list đích | **chỉ** `sa4e_db_uat` + `sa4e_db_uat_scratch` (+ 2 DB dẫn xuất staging/retired) ⇒ **prod `sa4e_db` BỊ TỪ CHỐI** bởi `assertManagedName`; thêm `assertNotLiveDatabase` chặn DB đang chạy thật trong `database.json` |
| Phá huỷ | **KHÔNG** còn `drop schema … cascade` — chỉ **atomic staging → verify → swap (rename)**; `pg_restore --exit-on-error`; preflight đọc header archive (TOC/version) và abort nếu dump hỏng |
| `npm_config_*` | **KHÔNG BAO GIỜ** cấp quyền (`npm_config_apply` / `npm_config_yes` chỉ để **cảnh báo** "npm đã nuốt cờ") |

⇒ **Tầng DevOps không thể vô tình ghi prod.** Tầng `kb:vector:*` / `kb:backlog:*` vẫn phải có **guard prod riêng** (`KB_*_ALLOW_PROD=1`) — 2 tầng độc lập, 2 lớp phòng thủ.

### Baseline test của wave 0' (SM lập 2026-12-16 ~16:27, đo lại bằng `Out-File`)

`npm run test:unit` toàn bộ: **8 file fail / 555 pass (563 file)** · **10 test fail / 4524 pass / 4 skip (4538 test)** · duration **94,95 s**. Không file nào trong `task-queue/` ⇒ không liên quan lát T+0; **9/10 test fail là timeout** do tải máy (shared tree nhiều session), **1 test là assert perf budget** `< 500 ms`. ⇒ **Gate cho QA:** phải **≥ 555 file pass** và fail **đúng 8 file** đó, **không** được có file fail mới — **không** yêu cầu 0 fail (không khả thi trên máy đang chạy nhiều session). Bằng chứng: `documents/KB-RAG-PIPELINE/evidence/wave0-test-baseline-2026-12-16.md`.

---

## 📍 TRẠNG THÁI WAVE 0' (cập nhật 2026-12-16 23:50 — sau review TA)

| Hạng mục | Trạng thái |
|---|---|
| Hạ tầng UAT | ✅ `sa4e_db_uat` trong prod Postgres (PG 16.13 + pgvector 0.8.2) — **đã bị xoá sạch 1 lần, đã khôi phục 100 %, verify parity tuyệt đối** |
| Backup prod | ✅ `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,08 GB · TOC 672 · validated) · UAT: `sa4e_db_uat_2026-12-16-22-17-57.dump` (3,33 GB · TOC 703) |
| TDD 467 | 🔄 **SA đang amend 7 nhóm** sau review TA (§4.8.1 `tsx` · §4.8.4+D-2 phạm vi rollback · §12.1 5 env mới · §9.3 G-1 + protocol P-1…P-9 · §4.8.3 V-1/V-5/V-6/V-11 · §6.1/§10.2 + §4.3/§12.5 · §15 tiêu chí ký AC-A.3/A.9) |
| TDD 468 | ✅ owner dead-letter đúng (`a605290d`, 16/16 test pass) — CLI contract đã đóng (`81593209`) |
| Slice T+0 (468) | ✅ `dead-letter.ts` + `models.ts` — SM verified (16/16 test) |
| DEV 467 T+1 | ✅ commit `553c7076` (98 file) — SM verify: **2.591 dòng / 2.010 ONNX / 581 hash bị cách ly / 0 hash trong cột `embedding`** · V-1…V-10 pass · **prod zero-write** (re-verify lúc 23:47: 6 cột legacy, 0 dòng, không HNSW) |
| Review TA 467 | 🔴 **`CHANGES_REQUESTED`** — 32 gap (3 BLOCKER · 13 MAJOR · 16 MINOR); SM **verify lại độc lập** ⇒ xác nhận **3/3 BLOCKER là thật** (rollback `DELETE` không WHERE · guard RE-A-2 không nối · G-1 false gate pass) |
| Fix đang chạy | 🔄 **DEV batch 2** (3 BLOCKER + 9 MAJOR + 13 MINOR) **+** **SA amend TDD** — chạy song song |
| AC-A.4 / A.5 | ⏸️ **CHƯA KÝ** — artefact hiện tại **PROVISIONAL** (`p95Ratio 4,75×` < 5×; chẩn đoán: artefact phép đo + quy mô corpus, **không** phải defect thiết kế). Lần đo chính thức **sau re-embed (T+3)** với protocol **P-1…P-9** (`p95_net` tách overhead + bootstrap 95% CI). `KB_VECTOR_BENCH_INTERIM=1` chỉ để lấy số liệu tạm |
| AC-A.1 (đạt) | ✅ 2.591 dòng có provenance đầy đủ; **AC-A.1b** (2.591 searchable sau pass re-embed ONNX) ⏳ chờ T+3 |
| ONNX | ✅ cache-first, **không** cần network — warm **35,6 ms/embed** ⇒ 581 dòng ≈ **21–34 s**; F-1 đã loại bỏ |
| Baseline test | ✅ 8 file fail (môi trường) — xem mục trên |
| D7 (`src/admin/**`) | ✅ **không** đổi config chung — SM đã **thử** lệnh `npx tsc --noEmit … src/admin/db/kb-embeddings.ts` ⇒ **exit 0** ⇒ DEV chỉ cần dán transcript vào evidence |
| Rủi ro rollout prod | 🔴 `ensureKbVectorSchema()` chạy DDL 008 **lúc startup** ⇒ deploy backend **SẼ** thêm cột `embedding` + HNSW vào prod ⇒ **KHÔNG** phải deploy "zero-write" ⇒ cần backup validate + cửa sổ bảo trì + thông báo + nêu trong DPG |
| Blocked | `SA4E-477` (F-9 primitive write-safe) — **không** chặn wave 0' |
| Thứ tự (**đã sửa** ⛔ D8) | T+0 ✅ → **T+1** (467 implement + batch 1 + batch 2) → **T+1.5 (468 lát C)** → **T+2** (drain trên UAT) → **T+3** (re-embed 581) → **QA 467** → **QA 468** → prod **chỉ sau QA sign-off** |

> **Vì sao thêm T+1.5:** pass re-embed của 467 cần re-enqueue mang `content_hash` ⇒ cột đó chỉ tồn tại sau **migration 009 của 468**; `next_attempt_at` (backoff 5 s→15 phút) do `backoff.ts` của 468 sở hữu ⇒ **T+3 không thể chạy trước lát C**.
