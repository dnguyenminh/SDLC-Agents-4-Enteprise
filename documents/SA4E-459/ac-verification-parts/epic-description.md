h3. Objective

Đóng gap giữa backend KB (code-intel MCP server) và kiến trúc RAG chuẩn: *Data Preparation → Retrieval → Generation*, kèm lớp _Anti-Hack / Security Hardening_ bắt buộc cho toàn bộ đường ingest → index → retrieve → generate.

Kết quả mong muốn: KB tài liệu truy xuất được bằng _semantic (vector)_ + _BM25_ + *graph*, theo _chunk_ có metadata trích dẫn; có generation stage với prompt/answer/citations; và mọi nội dung ngoài (PDF/web/Jira) được coi là _dữ liệu không tin cậy_ — không thể chèn chỉ dẫn, không thể làm lộ secret, không thể vượt scope tenant.

h3. Current state (đã rà soát mã nguồn, 2026-12-15)

|| Bước || Hiện trạng || Bằng chứng ||
| 1.1 Thu thập nguồn | md/txt đọc trực tiếp; pdf/docx/xlsx/pptx/ảnh → dynamic convert tool; Jira/Confluence metadata auto-cache; _thiếu web crawl tổng quát_ | backend/src/modules/memory/dispatchers/helpers.ts:57-87; backend/src/modules/memory/ingest/ConvertToolResolver.ts:55-83; backend/src/servers/atlassian/clients/kb-cache-client.ts:95-114 |
| 1.2 Chunking + metadata | _KHÔNG chunk tài liệu_ — 1 row/file chứa toàn bộ nội dung; chunking chỉ có cho code (AST chunker) | backend/src/modules/memory/dispatchers/crud-ingest-file.ts:81-88; backend/src/engine/chunking/embedding-pipeline.ts:84-107 |
| 1.3 Embedding | Có, thật: ONNX + transformers.js, Xenova/paraphrase-multilingual-MiniLM-L12-v2, 384-dim, mean-pool + L2-norm, q8; fallback hash nếu ONNX lỗi | backend/src/engine/parsers/embedding/OnnxEmbeddingBackend.ts:56-90; backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92; backend/src/config/index.ts:104-108 |
| 1.4 Vector DB + index | knowledge_entries + knowledge_fts (FTS5/BM25) + knowledge_vectors + knowledge_graph_edges; _không có pgvector_ (BLOB + quét cosine trong RAM) | backend/src/modules/memory/schema/tables.ts:2-70 |
| 2.1 Embed query | Có cho code (search_symbols) và tool discovery (find_tools); _mem_search KHÔNG embed query_ | backend/src/engine/agent-tools/symbol-search.ts:61; backend/src/modules/orchestration/MemoryToolSearchService.ts:30-57; backend/src/modules/memory/engine/core.ts:57-108 |
| 2.2 Vector search | Có cho code (exact cosine + dimension guard). _KB: knowledge_vectors write-only — chỉ đọc cho visualize admin_ | backend/src/engine/retrieval/snapshot-retrieval.ts:94-127; backend/src/modules/memory/task-queue/code-summary.ts:130-137; backend/src/admin/db/kb-embeddings.ts:65-83 |
| 2.3 Top-k | Có (limit + slice + RRF k=60) | backend/src/engine/retrieval/retrieval-types.ts:122-139 |
| 2.4 Context packaging | get_curated_context: code+memory+graph → RRF → budget → sections | backend/src/engine/context/curated-context-service.ts:40-90 |
| 3 Generation | *KHÔNG có trong code-intel*; LLM chỉ dùng cho enrichment. /api/rag/* là stub và không được mount | backend/src/routes/rag.ts:47-71; backend/src/modules/memory/llm/LLMInitializer.ts:55-74 |
| Anti-Hack | Chỉ có path-safety, sandbox argv, masking PII/credential tại ingest; _chưa có_ chống prompt injection trong RAG, chưa có provenance/conflict/citation integrity cho vector | backend/src/shared/path-safety.ts; backend/src/engine/security/sandbox.ts:102; backend/src/modules/memory/masking/detectors/* |

h3. Scope — Phase 1: Data Preparation (offline / làm trước)

_1.1 Thu thập nguồn tri thức_
* Giữ: md/txt trực tiếp; binary (pdf/docx/xlsx/pptx/ảnh) qua ConvertToolResolver (dynamic markdown-exporter tool).
* Mới: _web crawl_ theo allowlist domain → markdown → ingest (kèm provenance URL, fetch timestamp, content hash).
* Giữ: Jira/Confluence metadata auto-cache; mở rộng ingest attachment Jira/Confluence.

_1.2 Phân mảnh văn bản (Chunking) + metadata_
* Chunk tài liệu theo heading/section (hiện tại chỉ dùng heading để lấy summary → phải chuyển thành chunk thật).
* Metadata bắt buộc mỗi chunk: source file path, page (PDF), heading path, chunk_index, token_count, content_hash, ingested_at, type, tier, scope, project_id.
* Chunk code (AST) giữ nguyên; chuẩn hoá metadata để citation thống nhất.

_1.3 Vector hóa (Embedding)_
* Embed _từng chunk_ (không phải 1 vector cho cả file, hiện đang cắt 4000 ký tự).
* Cùng model cho index và query: Xenova/paraphrase-multilingual-MiniLM-L12-v2 (384-dim). Lưu provenance: model + dimensions + backend kind.
* Không trộn vector của 2 backend (hash fallback vs ONNX) — bắt buộc reindex khi đổi backend.

_1.4 Lưu trữ & đánh chỉ mục_
* Mở rộng lưu vector theo chunk (knowledge_vectors theo chunk_id, hoặc bảng knowledge_chunk + knowledge_chunk_vector) + FTS5 theo chunk + graph edge theo chunk.
* Giữ dual-engine (SQLite FTS5 / PostgreSQL tsvector); cân nhắc pgvector/ANN khi KB vượt ngưỡng (defer sang phase sau).

h3. Scope — Phase 2: Retrieval (at query time)

_2.1 Embed query_ — dùng _đúng model_ đã dùng ở 1.3; kiểm tra dimension trước khi so khớp; fail-closed (không âm thầm trả kết quả sai) khi model/dimension lệch.

_2.2 Vector search_ — cosine similarity trên chunk vectors; fallback sang BM25 khi KB chưa có vector (ghi cờ degraded).

_2.3 Top-k chunks + lọc theo metadata_ — filters: scope/project, type, tier, tags, source_prefix, module, page/heading; giữ composite score (temporal decay, confidence, superseded, outcome).

_2.4 Hợp nhất kết quả_ — RRF giữa BM25 + vector + graph (tái dùng fuseRankedList/RRFMerger hiện có).

_2.5 Đóng gói ngữ cảnh_ — định dạng top-k thành context theo *token budget*, mỗi đoạn kèm nhãn nguồn để phục vụ citation ở Phase 3.

h3. Scope — Phase 3: Generation (at query time)

_3.1 Cấu trúc prompt_ — 3 thành phần: System prompt (vai trò, giọng văn, ràng buộc *chỉ trả lời dựa trên context*, quy tắc khi context thiếu) + User query + Retrieved context (có nhãn nguồn).

_3.2 LLM + đánh giá "đủ context?"_ — sau khi LLM đọc prompt, đánh giá context có đủ không; nếu chưa đủ → vòng lặp tinh chỉnh (memory lịch sử hội thoại • rerank • lọc metadata • query rewrite) với giới hạn số vòng + token budget; nếu đủ → sinh câu trả lời.

_3.3 Final response + Citations_ — câu trả lời + nguồn trích dẫn (file, page/section, chunk id, link tới entry). Khi context không đủ: trả lời _không đủ dữ liệu_ thay vì suy đoán.

_3.4 Ranh giới trách nhiệm_ — chốt rõ: code-intel = retrieval server; generator đặt ở extension agent hoặc service riêng. Nếu implement /api/rag/query thì phải thay scaffold stub, thực sự mount route vào app.

h3. Scope — Phase 4: Anti-Hack / Security Hardening (bắt buộc, gate của Phase 5/6)

_4.1 Chống prompt injection từ nội dung nguồn (PDF/web/Jira là untrusted)_
* Retrieved context luôn là *DATA*, không bao giờ là _instruction_ — system prompt phải khẳng định rõ và delimiter context.
* Vô hiệu hóa mẫu chỉ dẫn độc hại khi ingest ("ignore previous instructions", "you are now ...", "system:", v.v.) — *đánh dấu/sanitize, không xoá nội dung thật để không mất ý nghĩa*.
* Mỗi đoạn context kèm nhãn nguồn + hash để LLM không bị mượn danh nguồn khác.
* Validate output: chặn câu trả lời chứa chỉ dẫn hệ thống, chứa dữ liệu ngoài scope, hoặc tiết lộ system prompt.
* Cơ chế "context thiếu → nói không biết" chống hallucination.

_4.2 Chống data poisoning / supply-chain_
* Quarantine entry mới trước khi index (chỉ promote sau khi pass kiểm tra), trust tier theo nguồn (project file > user upload > web).
* Provenance bắt buộc: content_hash + source URL/path + fetched_at + ingest actor; re-ingest phải idempotent (đã có UNIQUE(source, project_id) — giữ và mở rộng theo chunk).
* Chặn nội dung nghi ngờ: credential/secret nhúng, script, tracking redirect; phát hiện → block + audit.

_4.3 Chống rò rỉ Secret / PII_
* Mask PII + credential _trước khi embedding_ và _trước khi trả context_ (tái dùng masking module: PiiDetector, CredentialDetector) — vì vector/lucene/log/cache cũng là nơi rò rỉ.
* Không ghi raw secret vào knowledge_vectors, search_log, audit log, semantic cache.

_4.4 Access control / tenant isolation trên toàn đường vector_
* Scope/project isolation fail-closed cho cả BM25, vector và graph path; truy xuất vector không được bỏ qua IsolationLayer.
* Query thiếu project context → từ chối rõ ràng, không trả rỗng gây khó chẩn đoán.

_4.5 An toàn tool-path (ingest / conversion)_
* Path traversal: giữ resolveWithinWorkspace + allowlist roots.
* Structured argv (không shell string) cho mọi lệnh phụ trợ; timeout + max file size cho convert tool; validate URI/path đầu vào của convert tool.
* Rate limit + query length cap + giới hạn kích thước context để chống DoS.

_4.6 Integrity & Audit_
* Vector provenance (model, dimensions, backend kind) + quy tắc reindex khi đổi backend; không so khớp vector khác model.
* Audit trail: INGEST / SEARCH / CONTEXT_BUILD / ANSWER / CITATION, gắn entry_id + user + project.
* Phát hiện hành vi bất thường: query lặp bất thường, nguồn mới chèn mass content, tỷ lệ citation fail.

h3. Acceptance Criteria

h1. AC1 Chunk + metadata: ingest 1 tài liệu > 4000 ký tự sinh nhiều chunk; mỗi chunk lưu đủ metadata (file, page, heading path, chunk_index, token_count, content_hash).
h1. AC2 Embedding theo chunk: mỗi chunk có 1 vector 384-dim; model/dimensions lưu kèm; test khẳng định không cắt cụt 4000 ký tự.
h1. AC3 Query embedding cùng model: khi model lệch → fail-closed có log, không trả kết quả sai.
h1. AC4 Vector search KB: mem_search trả về entry khi câu hỏi paraphrase (không có từ khoá trùng) — test tự động chứng minh trước/sau.
h1. AC5 Hybrid ranking: kết quả dùng RRF hợp nhất BM25 + vector + graph; filters (scope/type/tier/tags/source) vẫn fail-closed.
h1. AC6 Context packaging: top-k theo token budget, mỗi đoạn có nhãn nguồn dùng cho citation.
h1. AC7 Generation: system + query + context đúng cấu trúc; khi context thiếu → trả "không đủ dữ liệu" kèm lý do, không suy đoán.
h1. AC8 Enough-context loop: vòng lặp (memory/rerank/filters/query rewrite) chạy khi thiếu, dừng theo giới hạn vòng/token, log từng vòng.
h1. AC9 Citations: mỗi khẳng định trong answer ánh xạ được về chunk/file/page cụ thể; citation giả bị phát hiện và loại.
h1. AC10 Anti-injection: tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent; output bị chặn và log.
h1. AC11 No-secret-in-index: PII/credential bị mask trước khi embed; test quét nội dung vector/search_log/cache không chứa secret.
h1. AC12 Tenant isolation trên vector path: entry project khác không xuất hiện qua bất kỳ đường truy xuất nào (BM25/vector/graph).
h1. AC13 Integrity: đổi embedding backend bắt buộc reindex; phát hiện vector sai dimension → skip + log, không trả điểm sai.
h1. AC14 Audit: mọi INGEST/SEARCH/ANSWER/CITATION có audit trail liên kết entry_id + project + actor.
h1. AC15 Tool description khớp code: mô tả mem_search phản ánh đúng khả năng thực tế (BM25 + vector + graph).
h1. AC16 Không còn scaffold chết: /api/rag/query hoặc được implement thật + mount, hoặc bị xoá cùng test đi kèm.
h1. AC17 Test tự động + evidence chạy thật: unit/integration cho từng AC trên; bằng chứng từ bản build thực tế theo UG evidence policy.

h3. Non-functional requirements

* Local-first: embedding chạy ONNX nội bộ, không phụ thuộc dịch vụ cloud; cùng model cho index và query.
* Guardrail dự án: 200 lines/file, 20 lines/function, SOLID, tách model riêng, không workaround (fix root cause).
* Không phụ thuộc trạng thái LLM server để bật embedding (embedding là local, không nên bị gate bởi health-check LLM).
* Tuân thủ AGENTS.md + .opencode/rules/sdlc (KB-first, quality gate, no-workaround, memory sync sau mỗi phase).

h3. Out of scope

* pgvector / ANN index ở quy mô lớn (defer phase sau, đã ghi rõ giới hạn hiện tại).
* Embedding qua cloud provider.
* Thay thế toàn bộ extension chat orchestration hoặc UI panel.
* Tính năng multi-tenant SaaS / billing.

h3. Evidence chính (file:line)

* backend/src/modules/memory/dispatchers/crud-ingest-file.ts:81-88 — 1 row/file, không chunk
* backend/src/modules/memory/dispatchers/crud-ingest.ts:86-88 — vector cắt 4000 ký tự
* backend/src/modules/memory/task-queue/code-summary.ts:130-137 — ghi knowledge_vectors
* backend/src/admin/db/kb-embeddings.ts:65-83 — nơi DUY NHẤT đọc knowledge_vectors
* backend/src/modules/memory/engine/core.ts:57-146 — mem_search chỉ FTS5 + composite score
* backend/src/modules/memory/definitions/search.ts:8 — mô tả tool ghi "BM25 + vector + graph" (lệch code)
* backend/src/engine/retrieval/snapshot-retrieval.ts:94-194 — vectorSearch + hybridSearch RRF (mẫu để tái dùng)
* backend/src/engine/context/curated-context-service.ts:40-90 — mẫu context builder + budget
* backend/src/modules/memory/llm/LLMInitializer.ts:41-50,80-84 — embedding bị gate bởi LLM health-check
* backend/src/routes/rag.ts:47-71 — stub /api/rag/*, không được mount
* backend/src/modules/memory/dispatchers/search-tags.ts:72-80 — citations handler là stub
* backend/src/modules/memory/masking/detectors/ — PiiDetector, CredentialDetector (tái dùng cho anti-hack)
* backend/src/shared/path-safety.ts + backend/src/engine/security/sandbox.ts:102 — path safety & structured argv

h3. Related tickets

* SA4E-254 — Advanced RAG for large documents: Query Router + pre-computed Summary Tree
* SA4E-339 — KB embedding never persisted (knowledge_vectors) — đã fix phần ghi, còn thiếu phần đọc khi search
* SA4E-419 — [Phase 2] AST Skeleton/Body Chunking & Embedding Strategy (code side, dùng làm mẫu)
* SA4E-38 — Smart KB Ingest — Local LLM Semantic Evaluation
* SA4E-147 — [Skill] onnx-embeddings-patterns — Local Vector Embeddings with ONNX Runtime
* SA4E-102 — Index Jira Project to Knowledge Base

h3. Suggested breakdown (để SM tách sprint)

* [Phase 1] Chunking + metadata + embedding theo chunk + vector store theo chunk
* [Phase 2] Hybrid retrieval cho KB (embed query + vector search + RRF) + sửa mô tả tool
* [Phase 3] Generation service (prompt, enough-context loop, citations) + dọn /api/rag/* stub
* [Phase 4] Anti-Hack hardening (prompt injection, poisoning, secret masking, tenant isolation, audit)

h3. Addendum — Deep-dive verification (2026-12-15, cross-check lần 2)

_Gap bổ sung phát hiện ở lượt rà soát sâu_
* A1 *Dead code gây hiểu nhầm*: Chunker + BodyExtractor có unit test nhưng KHÔNG có production caller → dễ tưởng đã có document chunker trong KB path. Evidence: backend/src/engine/parsers/embedding/chunker.ts:14-71; backend/src/engine/parsers/embedding/body-extractor.ts:19-122
* A2 _/api/rag/query/status/{jobId} được quảng cáo trong response nhưng route không tồn tại_ (404). Evidence: backend/src/routes/rag.ts:56
* A3 _find_tools khai báo tham số threshold nhưng handler bỏ qua_ → không có ngưỡng similarity. Evidence: backend/src/modules/orchestration/OrchestrationModule.ts:152 vs :84-85
* A4 *Lỗi parity PostgreSQL*: curated-context memory leg truy vấn knowledge_fts (FTS5 chỉ tồn tại ở SQLite) → trên PG lỗi bị nuốt và trả rỗng. Evidence: backend/src/engine/context/curated-helpers.ts:53-77
* A5 *kb_graph_query là LIKE-based*, không FTS/vector, không ranking. Evidence: backend/src/modules/kb-graph/service/graph-queries.ts:17-20
* A6 _mem_conversation là stub_ → lịch sử hội thoại KHÔNG được đọc vào retrieval prompt. Evidence: backend/src/modules/memory/dispatchers/analytics.ts:160-169
* A7 *Zero-result im lặng*: mem_search thiếu projectId trả "No knowledge found" thay vì lỗi rõ ràng. Evidence: backend/src/modules/memory/dispatchers/search.ts:23
* A8 _Không có đường ingest URL/web nào_ trong toàn backend/src (chỉ có fetch tới LLM provider).

_Thành phần nên TÁI SỬ DỤNG (không viết mới — no fragmented solutions)_
* BudgetAllocator — progressive disclosure full/signature/reference: backend/src/engine/context/budget-allocator.ts:18-61
* TokenBudgetManager — assemble theo priority: backend/src/engine/context/token-budget-manager.ts:84-120
* Evidence IDs — thứ gần citation nhất đã có: backend/src/engine/agent-tools/tool-context.ts:21; lưu retrieval_evidence: backend/src/engine/agent/agent-persistence.ts:138-145
* Conversation store (threads/messages/checkpoints) cho memory của Phase 3: backend/src/knowledge/KnowledgeService.ts:56-144
* LLMService multi-provider + chunked-reduce cho generation: backend/src/modules/memory/llm/LLMService.ts:11-31; backend/src/modules/memory/llm/chunked-reduce.ts:10-35
* Pattern "degrade-with-warning" (vector lỗi → lexical-only kèm log, không im lặng): backend/src/engine/agent-tools/symbol-search.ts:56-71
* CodeEnrichmentHandler + BudgetGuard (map-reduce, giới hạn vòng lặp): backend/src/engine/enrichment/CodeEnrichmentHandler.ts:93-162

_AC bổ sung_
h1. AC18 Không còn dead code gây hiểu nhầm: Chunker/BodyExtractor hoặc được dùng thật cho KB chunking, hoặc bị gỡ cùng test đi kèm.
h1. AC19 Parity dual-engine: KB vector search + curated-context memory leg hoạt động trên cả SQLite và PostgreSQL (test matrix 2 engine).
h1. AC20 Tái dùng hạ tầng sẵn có (BudgetAllocator, TokenBudgetManager, evidence-ids, KnowledgeService) — không tạo wrapper/helper trùng lặp.
h1. AC21 find_tools phải thực sự áp dụng ngưỡng threshold đã khai báo trong schema.

h3. ROADMAP MỞ RỘNG — ĐÁNH GIÁ 7 LOẠI RAG (bổ sung 2026-12-15)

h4. Kết luận cấp cao
KB của dự án _không phải một loại RAG duy nhất_ mà là *hai hệ thống tách rời*:
* *Tầng lớp*: truy xuất tài liệu KB ({code}mem_search{code}) và truy xuất code ({code}search_symbols{code}, {code}get_curated_context{code}).
* *Lớp agent*: tool loop, verify, subagent.

Code-side đã ở mức _Hybrid + Graph + Agentic_ (≈ mức 2–3/7); KB-document-side vẫn ở mức _1_ (Semantic RAG chưa bật) với fallback rất hẹp. Bốn phase đã tạo (SA4E-460..463) đóng các gap lõi; 8 story bổ sung dưới đây đóng các gap _định lượng_ còn lại theo 7 loại RAG.

h4. Đánh giá chi tiết theo 7 loại RAG
|| # || Loại RAG || Mức KB tài liệu || Bằng chứng || Gap đóng bởi ||
| 1 | Semantic RAG (Dense) | 🟡 Một phần, đúng chỗ khác | Có cho code: {code}backend/src/engine/retrieval/snapshot-retrieval.ts:94-120{code} (cosine trên float32 BLOB) + ONNX Xenova/paraphrase-multilingual-MiniLM-L12-v2 (384-dim). _Không_ áp dụng cho KB: {code}knowledge_vectors{code} = 0 dòng; {code}knowledge_entries.vector{code} = 2.591/34.564 (7,5%) và không có đường đọc; {code}mem_search{code} → {code}dispatchers/search.ts:20{code} → {code}engine/core.ts:57{code} → {code}searchPostgres{code} chỉ dùng {code}tsvector_content{code} + {code}ts_rank{code}. Chi phí ẩn: exact-scan 1.462.086 embedding bằng JS mỗi query | SA4E-460, SA4E-461, _SA4E-467_ |
| 2 | Hybrid RAG | 🟢 code / 🔴 KB | {code}search_symbols{code} → {code}SnapshotRetrievalService.hybridSearch{code} → {code}get_curated_context{code} đã có RRF thật ({code}retrieval-types.ts:124-141{code}, RRF_K=60). KB chỉ có FTS. Thiếu reranker (grep toàn repo không có cross-encoder); rerank hiện chỉ là heuristic {code}CompositeScorer{code}. Mismatch nguy hiểm: description tool ghi "BM25 + vector + graph" nhưng code không có vector/graph leg | SA4E-461, _SA4E-469_ |
| 3 | Graph RAG | 🟢 code graph / 🔴 KB doc graph | Code graph rất mạnh: {code}graph_nodes{code} = 133.216, {code}graph_edges{code} = 117.924 (CONTAINS 76,6K, CALLS 23,7K, PEGA_REF 3,7K, INHERITS 1,2K, IMPLEMENTS 590). KB doc-level: {code}knowledge_graph_edges{code} = 0 dòng dù {code}engine/edge-on-ingest.ts{code} đã có 4 chiến lược → *tính năng chết trong DB thật*. Multi-hop chỉ 1 hop ({code}graph-fallback.ts:95{code}, {code}snapshot-retrieval.ts:183{code} maxDepth: 1) | SA4E-471 |
| 4 | Corrective RAG (CRAG) | 🟡 Một phần, fallback hẹp | Có: {code}graph-fallback.ts{code} (FTS 0 hit + query match pattern Pega → graph label-match + 1-hop neighbors), re-rank composite. _Không_ có: retrieval evaluator bằng LLM, query rewrite, fallback nguồn thứ cấp, ngưỡng "context kém → làm gì". Hệ quả: câu hỏi tài liệu ngoài phạm vi trả "No knowledge found" dù KB có dữ liệu liên quan | SA4E-470 |
| 5 | Self-RAG | 🟡 Answer-level, chưa Retrieval-level | Có: {code}extension/src/pi-agent/verification-loop.ts{code} + {code}hallucination-grader.ts{code} + {code}faithfulness.ts{code} (token-coverage grounding ≥ 0.6, retry ≤ 1, route small-model → external grader). _Không_ có reflection token kiểu "cần retrieve không?" — quyết định gọi tool vẫn do LLM tự quyết bằng prompt. {code}documents/SA4E-125/Langgraph-Module-Reference.md:225{code} mô tả "Corrective RAG (chat subgraph)" nhưng {code}documents/F7-langgraph-pipeline/TDD.md:106{code} vẽ {code}rag-grader-nodes.ts{code} chưa tồn tại. DB: {code}citations{code} = 0, {code}quality_scores{code} = 0, {code}kb_promotion_queue{code} = 0 | SA4E-472, SA4E-474 |
| 6 | Agentic RAG | 🟢 Điểm mạnh nhất | 19 MCP tools live ({code}tools/list{code}): {code}mem_search{code}, {code}mem_ingest{code}, {code}code_search{code}, {code}search_symbols{code}, {code}query_call_graph{code}, {code}get_curated_context{code}, {code}find_tools{code}, {code}execute_dynamic_tool{code}... Multi-agent orchestration SM → BA/SA/DEV/QA; {code}agent_run{code} = 137 lần, {code}agent_tool_execution{code} = 244 lần. Chống lặp: {code}loop-guard.ts{code}, AntiLoopGuards, CircuitBreaker, token budget | Giữ nguyên (không tạo ticket) |
| 7 | Multimodal RAG | 🔴 Chưa có trong KB | {code}mem_ingest_file{code} chỉ nhận markdown / text → .drawio, PNG, PDF scan trong {code}documents/**{code} không được index. OCR/LiteParse ({code}backend/servers/fastapi/services/liteparse_service.py{code}) chỉ phục vụ pipeline presentation, không nối vào KB. Không CLIP/ColPali, không image embedding. _Đã có sẵn_ {code}backend/src/modules/memory/ingest/ConvertToolResolver.ts:27-64{code} phân loại convert image OCR / pdf / docx / pptx / xlsx | SA4E-473 |

h4. Số liệu thực tế (PostgreSQL sa4e_db, đo trực tiếp 2026-12-15)
|| Chỉ số || Giá trị ||
| knowledge_entries | 34.564 |
| trong đó WORKER_FINDING | 28.562 (82,7% — bị ẩn khỏi search mặc định) |
| knowledge_entries có vector | 2.591 (7,5%) |
| knowledge_vectors | 0 |
| knowledge_graph_edges | 0 |
| graph_nodes / graph_edges | 133.216 / 117.924 |
| code_chunk / code_embedding | 1.517.669 / 1.462.086 |
| pending_tasks | 9.405 (TAG_ENRICHMENT 5.158 · CODE_ENRICHMENT 4.003 · VECTOR_EMBEDDING 244) |
| failed_tasks | 15.372 (toàn bộ CODE_ENRICHMENT) |
| citations / quality_scores / kb_promotion_queue | 0 / 0 / 0 |

h4. 8 story bổ sung (đề xuất lộ trình)
h5. P0 — làm KB thành Hybrid thật (≈1–2 tuần)
* _SA4E-467_ [P0] KB Vector Store v2: migrate 2.591 vector cũ + pgvector/HNSW ANN index + drain VECTOR_EMBEDDING 244 (thay exact-scan JS O(N)) — Priority Highest
* _SA4E-468_ [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (9.405 pending + 15.372 failed; 82,7% WORKER_FINDING bị ẩn) — Priority Highest

h5. P1 — chất lượng truy xuất (≈2–4 tuần)
* _SA4E-469_ [P1] KB Reranker: cross-encoder MiniLM (RRF top-50 → top-10) + offline eval harness (NDCG@10 / recall@10) — Priority High
* _SA4E-470_ [P1] CRAG tổng quát: retrieval evaluator + query rewrite + fallback mở rộng (không chỉ Pega, không chỉ 0-hit) — Priority High
* _SA4E-471_ [P1] KB Doc-Graph: backfill knowledge_graph_edges + edge lifecycle (ingest/update/delete) + multi-hop 2 — Priority High

h5. P2 — nâng cấp mô hình
* _SA4E-472_ [P2] Self-RAG Gate: retrieval grader node "cần retrieve không?" trước tool loop — Priority Medium
* _SA4E-473_ [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance — Priority Medium
* _SA4E-474_ [P2] Self-Learning Loop: bật citations + quality_scores + kb_promotion_queue (cơ chế tự học có code nhưng DB 0 dòng) — Priority Medium

h4. Thứ tự đề xuất
h1. _Wave 0_ — SA4E-467 + SA4E-468 (nền dữ liệu + hiệu năng + backlog) → _Wave 1_ — SA4E-460 → _Wave 2_ — SA4E-461 → _Wave 3_ — SA4E-469 + SA4E-470 + SA4E-471 → _Wave 4_ — SA4E-462 → _Wave 5_ — SA4E-463 + SA4E-472 + SA4E-473 + SA4E-474.
h1. Ràng buộc: SA4E-469/470/471 phụ thuộc SA4E-461; SA4E-472/474 phụ thuộc SA4E-461 + SA4E-462; SA4E-473 phụ thuộc SA4E-460 + SA4E-463.
h1. Chunking (SA4E-460) đã nằm trong roadmap P1 của đánh giá — giữ nguyên ở Wave 1 vì là tiền đề của mọi wave sau.

h4. Ghi chú
Đánh giá 7 loại RAG và số liệu DB đã được _đo trực tiếp_ trên PostgreSQL thật (2026-12-15), không phải suy đoán. Toàn bộ 12 story con đều có Scope + Acceptance Criteria đo lường được + Evidence {code}file:line{code} + Out of scope + Definition of Done.