# Business Requirements Document (BRD)
## SA4E-461: KB Semantic Search — Hybrid RRF (BM25 + vector + graph) + Context Packaging (Wave 2)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349) |
| Title | KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging — *title derived từ Jira §Objective; trường Summary trống trong verbatim fetch 2026-12-19 (xem §11.3)* |
| Author | BA Agent |
| Version | 2.0 |
| Date | 2026-12-19 |
| Status | Approved-for-rebuild — rebuilt from verbatim Jira SA4E-461 |
| Source of truth | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19 qua MCP `jira_get_issue`, 0 comments) — mọi AC/Scope/Out-of-scope/DoD trong BRD này đều truy được về file này |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Full rebuild của Wave 2 BRD (v2.0) từ verbatim Jira SA4E-461; AC2.1–AC2.11 traceability; honest misattribution register (§11.3) |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave scope, C5/B-21 carry disposition, entry gates and sign-off |
| Business reviewer | Product Owner / Security reviewer | Confirm that semantic search quality + tenant isolation controls meet business risk needs |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | BA Agent | Initiate the Wave 2 BRD from SA4E-461, the Security Assessment conditions C4/C5, the BACKLOG-MINOR items B-20/B-21, and the Wave 1 disposition of AC1.8; include all 15 AC verbatim and the D44 traceability contract |
| 1.1 | 2026-12-19 | BA Agent | Template conformity micro-amend (SM D41 lot): restructure §1 (Out of Scope → 1.2, Preliminary Requirement → 1.3), add §2.1 Process Map diagram, template-extension note. No AC/BR/UC content change. Sync §10.1 anchors (1.2.2→1.5.2, 1.2.3→1.5.3) after §1 renumber. |
| 1.2 | 2026-12-19 | BA Agent | Diagram inventory sync (4 pairs, Used-in column), fix orphan step-9 gate ref, CJK text hygiene. No business-content change. |
| 2.0 | 2026-12-19 | BA Agent | FULL REBUILD from real Jira SA4E-461 (AC2.1–AC2.11). SM audit 2026-12-19: v1.0–v1.2 ACs misattributed to Jira (do not exist in issue 14349). Predicate isolation design folded into AC2.6/AC2.3/AC2.8/AC2.9 as sub-design; C5/B-21 moved to carry; AC1.8/web-ingest removed (tracked under SA4E-478). Old→new mapping register in §11.3. |

> **Template note (D44):** Sections "Acceptance Criteria", "Success Metrics", "Business Rules", "Traceability Matrix" và "Entry Conditions" là extension bắt buộc của D44 wave dossier, bổ sung ngoài BRD-TEMPLATE.md. Đánh số section từ §3 trở đi lệch so với template do các extension này — nội dung các mục chuẩn template (Dependencies, Stakeholders, Risks and Assumptions, Non-Functional Requirements, Related Tickets, Appendix) giữ nguyên đầy đủ.

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

**Business context (theo Jira SA4E-461 thật — verbatim 2026-12-19).** Wave 2 cung cấp KB **semantic search thật**: embed query cùng model đã dùng lúc index, vector search trên chunk vectors, hợp nhất BM25 + vector + graph bằng RRF, và đóng gói context theo token budget. Đồng thời sửa mọi chỗ mô tả/khả năng lệch với code thực tế. Story thuộc Epic **SA4E-459** (Jira: "Thuộc Epic: SA4E-459").

> ⚠️ **Honesty note:** BRD v1.0–v1.2 mô tả một scope khác ("predicate project_id/scope trên vector read path") và gán 15 AC (AC1.1–AC1.15) cho "Jira SA4E-461 §Acceptance Criteria". Các AC đó **không tồn tại** trong Jira issue 14349 thật. Audit trail đầy đủ và mapping cũ→mới: **§11.3**. Phần predicate isolation đã thiết kế (FSD/TDD hiện tại) KHÔNG bị bỏ — nó được fold vào thành thiết kế con cho AC2.6/AC2.3/AC2.8/AC2.9 (User decision A, 2026-12-19).

**Problem statement (từ Jira §Objective + §Scope item 6 + §Evidence):**
- `mem_search` được mô tả là "BM25 + vector + graph" nhưng code chỉ có FTS + composite + graph fallback Pega-only — `backend/src/modules/memory/definitions/search.ts:8` vs `backend/src/modules/memory/engine/core.ts:57-146`.
- Nơi DUY NHẤT ghi `knowledge_vectors` là `backend/src/modules/memory/task-queue/code-summary.ts:130-137`; nơi DUY NHẤT đọc là admin visualize `backend/src/admin/db/kb-embeddings.ts:65-83` — vector leg chưa tham gia KB search.
- `kb_graph_query` là LIKE-based, không ranking — `backend/src/modules/kb-graph/service/graph-queries.ts:17-20`.
- `find_tools` khai báo threshold nhưng handler bỏ qua — `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:84-85`.
- `mem_search` thiếu projectId trả "No knowledge found" im lặng — `backend/src/modules/memory/dispatchers/search.ts:23`.
- Parity PostgreSQL: curated-context memory leg truy vấn `knowledge_fts` (SQLite-only) và lỗi bị nuốt — `backend/src/engine/context/curated-helpers.ts:53-77`.
- Graph fallback hiện chỉ chạy cho Pega-pattern và chỉ khi 0 hit — cần mở rộng theo thiết kế hybrid.

**Objectives and quantified targets.**

| # | Objective | Quantified Wave 2 target | Source (Jira) |
|---|-----------|--------------------------|----------------|
| O1 | Paraphrase semantic search | `mem_search` trả kết quả khi câu hỏi PARAPHRASE (không có từ khoá trùng với tài liệu) — có test tự động chứng minh trước/sau | AC2.1 |
| O2 | Model/dimension contract | Query vector dùng cùng model lúc index; lệch model/dimension → fail-closed kèm log, không trả điểm sai | AC2.2; Scope 1 |
| O3 | Hybrid RRF ranking | Ranking hợp nhất RRF từ BM25 + vector + graph (RRF_K=60) kèm composite score KB giữ nguyên; filters vẫn fail-closed | AC2.3; Scope 3 |
| O4 | Không starvation trang kết quả | Filter-before-paging: với filter loại bỏ nhiều kết quả, page vẫn đủ dữ liệu | AC2.4; Scope 4 |
| O5 | Context packaging có nhãn nguồn | Mỗi đoạn context kèm nhãn nguồn (file + page/heading + chunk id) trong token budget | AC2.5; Scope 5 |
| O6 | Tenant isolation trên cả 3 legs | Entry project khác không xuất hiện qua BM25/vector/graph — test tương đương SA4E-331-CrossProjectIsolation | AC2.6 |
| O7 | Mô tả tool ↔ code đồng bộ | Mô tả `mem_search` khớp 100% hành vi thực tế; `kb_graph_query` có ranking; `find_tools` áp dụng threshold | AC2.7; Scope 6 |
| O8 | Zero-result minh bạch | Zero-result do thiếu project context trả lỗi rõ ràng, không phải chuỗi rỗng | AC2.8 |
| O9 | Dual-engine parity | Parity SQLite + PostgreSQL cho cả BM25 + vector leg | AC2.9 |
| O10 | Degrade kèm log | Vector leg lỗi → degrade sang lexical-only KÈM LOG (không silent) | AC2.10 |
| O11 | Recall trên bộ paraphrase tiếng Việt | Unit + integration test cho từng AC; recall đo trên bộ câu hỏi tiếng Việt paraphrase đạt ngưỡng thống nhất | AC2.11; DoD |

**In scope — `SA4E-461` (6 scope items từ Jira thật, kèm evidence file:line).**

1. **Embed query.** Dùng đúng `EmbeddingService`/model đã dùng lúc index (Phase 1) — `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92`. Guard dimension + model: lệch → fail-closed kèm log, không trả điểm sai.
2. **Vector search trên KB.** Cosine similarity trên chunk vectors (mẫu chuẩn: `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` — exact cosine, dimension guard, skip vector hỏng có log). Brute-force scan chấp nhận được ở MVP; ghi nhận giới hạn O(n).
3. **Hợp nhất hybrid (BM25 + vector + graph) bằng RRF.** Tái dùng `fuseRankedList` + RRF_K=60 (`backend/src/engine/retrieval/retrieval-types.ts:122-142`) và `RRFMerger` (`backend/src/engine/context/rrf-merger.ts:16-55`). Giữ composite score của KB (Temporal/Confidence/Superseded/Outcome) — `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85`.
4. **Top-k + filters.** scope/project/type/tier/tags/source_prefix/module/page/heading. Filter-before-paging để page không bị starve (pattern: `backend/src/engine/agent-tools/symbol-search.ts:90-98`).
5. **Đóng gói ngữ cảnh.** Tái dùng `BudgetAllocator` (progressive disclosure full/signature/reference) + `TokenBudgetManager` — `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:84-120`. Mỗi đoạn context kèm nhãn nguồn để Phase 3 sinh citation.
6. **Sửa lệch khả năng/thực tế.** (a) mô tả `mem_search` vs code — `definitions/search.ts:8` vs `engine/core.ts:57-146`; (b) `kb_graph_query` LIKE-based không ranking → FTS/ranking — `graph-queries.ts:17-20`; (c) `find_tools` bỏ qua threshold → phải áp dụng — `OrchestrationModule.ts:152` vs `:84-85`; (d) `mem_search` thiếu projectId im lặng → trả lỗi rõ ràng — `dispatchers/search.ts:23`; (e) parity PostgreSQL curated-context — `curated-helpers.ts:53-77`; (f) graph fallback chỉ Pega-pattern/0-hit → mở rộng theo thiết kế hybrid.

**Out of scope** — liệt kê tại §1.2.

### 1.2 Out of Scope

**Từ Jira SA4E-461 thật (§Out of scope):**
- pgvector / ANN index.
- Generation + citations (Phase 3).
- Rerank LLM/cross-encoder (Phase 3).

**Wave constraints (kế thừa chính sách wave, giữ nguyên trong v2.0):**
- Any write to production `sa4e_db` vector/KB data — ZERO-WRITE; `sa4e_db_uat` là môi trường writable duy nhất.
- Version bump, tag, merge, push or VSIX publication — release giữ nguyên `1.56.0`.
- A new user-facing UI.
- A second D44 dossier or a separate BRD for `SA4E-461`.
- **Web ingest** — không thuộc phạm vi SA4E-461. Các mục web-ingest AC1.8/AC1.9 của v1.x bị LOẠI BỎ (chúng chưa từng tồn tại trong Jira thật); web ingest được theo dõi duy nhất tại story **SA4E-478** (tạo từ Wave 1).

### 1.3 Preliminary Requirement

Wave 2 chỉ bắt đầu khi các prerequisites sau hiện diện:

1. **Wave 1 deliverables completed** — SA4E-460 (Document Chunking + Metadata + Per-Chunk Embedding & Vector Store) Done: chunk vectors tồn tại trong `knowledge_vectors` — đây là nền tảng cho vector leg (AC2.1/AC2.2/AC2.6).
2. **Predicate isolation design available** — thiết kế predicate (`project_id`/`scope`) trong FSD/TDD hiện tại được fold vào làm thiết kế con cho AC2.6/AC2.3/AC2.8/AC2.9 (User decision A — xem §1.5.2). Thiết kế này được mở rộng để phủ cả BM25 + graph legs, không chỉ vector leg.
3. **EmbeddingService + ONNX model available** — cùng model contract 384-dim đã dùng lúc index (`EmbeddingService.ts:66-92`).
4. **B-19/B-22 wiring từ Wave 1** — provenance wiring và non-null actor attribution trên audit rows được tái sử dụng cho search audit trail.
5. **Production `sa4e_db` remains ZERO-WRITE** cho vector/KB data — `sa4e_db_uat` là môi trường writable duy nhất cho wave này.
6. **Version stays `1.56.0`** — không version bump, tag, merge, push hay VSIX publication trong Wave 2.

> Các điều kiện vào cửa bắt buộc (C4/B-20, C5/B-21) được liệt kê tại **§1.4 Entry Conditions** ngay dưới đây.

### 1.4 Entry Conditions for Wave 2

| ID | Condition (từ SA4E-467 Security Assessment / BACKLOG-MINOR) | Disposition trong BRD v2.0 |
|----|---------------------------------------------------------------|-----------------------------|
| **C4 / B-20** | Vector read path chưa có predicate `project_id`/scope ⇒ phải implement predicate bắt buộc + test 2 project trước khi expose search path. | **ĐÓNG qua AC2.6.** Thiết kế predicate hiện có (predicate-iscovery diagram, FSD/TDD) là phương án đã chọn, được mở rộng để isolation giữ trên CẢ 3 legs (BM25/vector/graph). AC2.6 yêu cầu test 2 project tương đương SA4E-331-CrossProjectIsolation; test fail nếu predicate bị bỏ. |
| **C5 / B-21** | Prefix `/api/v1/enrich` là auth-exempt ⇒ endpoint backlog-metrics (AC-B.12) sẽ nằm trong vùng không xác thực. | **CARRY.** Chuyển sang ticket enrich backlog kèm owner rõ ràng. KHÔNG phải gate của Wave 2 và KHÔNG phải AC của Wave 2. Ghi nhận trung thực: hạng mục này không tồn tại trong scope Jira SA4E-461 thật. |
| **UAT / Prod** | `sa4e_db_uat` writable; production `sa4e_db` zero-write; version `1.56.0`. | Giữ nguyên như v1.x; thực thi qua §7 NFR Governance. |

Entry to implementation is not evidence of closure: each condition must be demonstrated in real-run test evidence and accepted by the relevant reviewer before the Wave 2 gate can close.

### 1.5 Business Context and Decisions

#### 1.5.1 Decision A — FULL REBUILD từ Jira thật (User + SM, 2026-12-19)

SM audit ngày 2026-12-19 phát hiện CRITICAL: BRD v1.0–v1.2 sử dụng 15 AC (AC1.1–AC1.15) về "predicate project_id/scope" và gán nguồn là "Jira SA4E-461 §Acceptance Criteria" — nhưng Jira SA4E-461 THẬT (issue id 14349, fetch qua MCP, 0 comments) có scope hoàn toàn khác: **KB semantic search + hybrid RRF**, với **AC2.1–AC2.11** (11 AC). User đã quyết định **phương án A**: rebuild BRD từ Jira thật. Phần predicate isolation đã thiết kế (FSD/TDD hiện tại) KHÔNG bỏ — mà fold vào thành thiết kế con cho AC2.6/AC2.3/AC2.8/AC2.9. Audit trail đầy đủ: **§11.3**.

#### 1.5.2 Decision — fold thiết kế predicate isolation vào AC2.6/AC2.3/AC2.8/AC2.9

- Thiết kế predicate (project_id/scope injection, fail-closed, two-project isolation test — `diagrams/predicate-iscovery.drawio`) vẫn giá trị với tư cách **isolation sub-flow của vector leg** và được mở rộng sang BM25 + graph legs để AC2.6 giữ end-to-end.
- Ngữ nghĩa fail-closed của thiết kế cũ map sang AC2.2 (model/dimension guard), AC2.3 (filters fail-closed) và AC2.8 (explicit zero-result).
- Two-project isolation test methodology map sang AC2.6 + AC2.9 (`diagrams/two-project-isolation-test.drawio`).

#### 1.5.3 Decision — C5/B-21 carry

C5/B-21 (`/api/v1/enrich` auth exemption) không thuộc scope Jira SA4E-461 thật. Hạng mục được carry sang ticket enrich backlog kèm owner tường minh, để không bị âm thầm bỏ rơi cũng không bị tính nhầm là bằng chứng Wave 2.

#### 1.5.4 Decision — admin cross-project exception là BR, không phải AC

AC1.11 của v1.x (admin cross-project access với `role: admin`) không phải AC của Jira thật. Nó được giữ làm **business rule của design decision** (BR-W2-15 — controlled exception, luôn audit) gắn với AC2.6, kèm ghi chú rõ ràng rằng đây không phải tiêu chí nghiệm thu của Jira.

#### 1.5.5 Honest note về sự cố misattribution v1.x

Footnote AC1.8 trong v1.x đã cảnh báo verbatim export không còn trong local và cần xác nhận với Jira gốc. SM audit 2026-12-19 đã giải quyết bằng cách fetch lại issue qua MCP. BRD v2.0 này ghi nhận toàn bộ sự cố và mapping cũ→mới tại **§11.3** để không có nội dung v1.x nào còn sót thiếu destination được ghi nhận.

---

## 2. Business Requirements

### 2.1 High Level Process Map

Flow THẬT của Wave 2 retrieval (theo Jira §Scope):

**query → embed (EmbeddingService, cùng model lúc index) → 3 legs song song (vector leg: cosine trên chunk vectors; BM25 leg: FTS; graph leg) → RRF fuse (RRF_K=60, composite score giữ nguyên) → filters fail-closed (scope/project) → top-k + filter-before-paging → context packaging (BudgetAllocator + TokenBudgetManager, nhãn nguồn từng đoạn) → response.**

Isolation test (AC2.6) là nhánh dọc cắt qua cả 3 legs.

![Wave 2 isolation sub-flow (AC2.6)](diagrams/predicate-iscovery.png)

*[Edit in draw.io](diagrams/predicate-iscovery.drawio)*

> **Caption:** Diagram trên là **isolation sub-flow của vector leg** — thiết kế con chi tiết (predicate project_id/scope injection, fail-closed check, audit attribution, two-project test) làm nền cho **AC2.6**. Đây KHÔNG phải full Wave 2 flow. Flow diagram đầy đủ (query → embed → 3 legs → RRF → packaging) sẽ được tạo ở giai đoạn FSD.
>
> **[DIAGRAM PENDING FSD PHASE: full hybrid retrieval flow]**

| Step | Component / control | Business outcome | Evidence reference (Jira) |
|------|---------------------|------------------|---------------------------|
| 1. Query intake | KB consumer / tool call với query text + JWT context | Request mang authenticated project context (`project_id`, `scope`) | — |
| 2. Embed query | `EmbeddingService` — cùng model lúc index; guard dimension+model | Lệch → fail-closed kèm log, không trả điểm sai (AC2.2) | `EmbeddingService.ts:66-92` |
| 3. Vector leg | Cosine similarity trên chunk vectors; skip vector hỏng có log; brute-force MVP | Ứng viên similarity cho fusion; giới hạn O(n) được ghi nhận (AC2.1/AC2.10) | `snapshot-retrieval.ts:94-127` |
| 4. BM25 leg | FTS lexical search (existing); parity SQLite + PostgreSQL được sửa | Ứng viên lexical; dual-engine parity (AC2.9) | `core.ts:57-146`; `curated-helpers.ts:53-77` |
| 5. Graph leg | Graph query có ranking (thay thế LIKE-based); fallback mở rộng ngoài Pega-pattern/0-hit | Ứng viên graph có ranking (AC2.7) | `graph-queries.ts:17-20` |
| 6. RRF fuse | `fuseRankedList` + RRF_K=60 + `RRFMerger`; composite score giữ nguyên | Ranking hợp nhất BM25 + vector + graph (AC2.3) | `retrieval-types.ts:122-142`; `rrf-merger.ts:16-55`; `CompositeScorer.ts:40-85` |
| 7. Filters fail-closed | scope/project/type/tier/tags/source_prefix/module/page/heading; thiếu project context → lỗi rõ ràng | Không dữ liệu cross-tenant/partial; zero-result là lỗi rõ ràng (AC2.3/AC2.8) | `dispatchers/search.ts:23` |
| 8. Top-k + filter-before-paging | Filters áp dụng TRƯỚC khi paging (anti-starvation pattern) | Page luôn đủ dữ liệu (AC2.4) | `symbol-search.ts:90-98` |
| 9. Context packaging | `BudgetAllocator` (progressive disclosure) + `TokenBudgetManager`; nhãn nguồn từng đoạn | Packaged context trong budget, provenance truy vết được (AC2.5) | `budget-allocator.ts:18-61`; `token-budget-manager.ts:84-120` |
| 10. Response + audit | Ranked results + packaged context + audit rows (actor attribution) + degrade log khi vector leg lỗi | Response truy vết, audit được; degrade không bao giờ silent (AC2.10) | `symbol-search.ts:56-71` |
| ⟂ Isolation test (nhánh dọc) | Two-project test trên cả 3 legs | Entry project khác không xuất hiện qua BM25/vector/graph; tương đương SA4E-331-CrossProjectIsolation; cả 2 engines (AC2.6/AC2.9) | — |

> **Gate:** bước 7 (filters fail-closed) không được làm yếu bất kỳ control nào của SA4E-463. Isolation phải giữ trên TẤT CẢ retrieval legs (BM25, vector, graph), không chỉ vector leg.

### 2.2 List of User Stories / Use Cases

| # | User story / Use Case | Priority | Source ticket / AC |
|---|------------------------|----------|---------------------|
| UC-W2-01 | As a KB consumer, I want `mem_search` to return relevant results for paraphrased questions (no keyword overlap with the document), so that I can find knowledge even without knowing the exact wording. | MUST HAVE | `SA4E-461`; AC2.1, AC2.11 |
| UC-W2-02 | As a security reviewer, I want to confirm that entries of other projects never appear through BM25/vector/graph, so that tenant isolation is guaranteed on the entire search path. | MUST HAVE | `SA4E-461`; AC2.6 |
| UC-W2-03 | As a QA engineer, I want dual-engine parity (SQLite + PostgreSQL) for both BM25 + vector legs and an explicit degrade test when the vector leg errors, so that behavior is consistent and never silent. | MUST HAVE | `SA4E-461`; AC2.9, AC2.10 |
| UC-W2-04 | As an admin/ops, I want every packaged context segment to carry a source label (file + page/heading + chunk id), so that I can trace context provenance and prepare for Phase 3 citations. | SHOULD HAVE | `SA4E-461`; AC2.5 |
| UC-W2-05 | As a developer, I want tool descriptions (`mem_search`, `kb_graph_query`, `find_tools`) to match actual code behavior 100%, so that I can trust the tool contract. | MUST HAVE | `SA4E-461`; AC2.7, AC2.8 |

### 2.3 Details of User Stories

---

#### UC-W2-01 — Paraphrase semantic search (AC2.1, AC2.11)

> As a KB consumer, I want `mem_search` to return relevant results for paraphrased questions so that I can find knowledge even without knowing the exact wording.

**Requirement Details:**

1. Query text được embed bằng `EmbeddingService` với cùng model lúc index (Scope 1).
2. Vector leg tính cosine similarity trên chunk vectors (Scope 2; brute-force MVP, giới hạn O(n) ghi nhận).
3. Kết quả 3 legs vector + BM25 + graph được hợp nhất bằng RRF (Scope 3); composite score KB được giữ nguyên.
4. Test tự động chứng minh before/after trên bộ câu hỏi paraphrase tiếng Việt (AC2.1 yêu cầu "test tự động chứng minh trước/sau"; AC2.11 yêu cầu đo recall).

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| query text | string | Yes | Câu hỏi ngôn ngữ tự nhiên, có thể là paraphrase | "cách khôi phục phiên bản trước" |
| query vector | float[384] | Yes | Embedding của query bằng model lúc index | — |
| chunk vector + chunk id | float[384] + string | Yes | Vector chunk lưu lúc index Wave 1, kèm metadata nguồn | — |

**Validation Rules:**

- Model identity + dimension của query vector phải khớp contract lúc index; nếu không → fail-closed kèm log (AC2.2).
- Không trả điểm similarity sai khi lệch model/dimension.

**Error Handling:**

- Vector leg lỗi → degrade sang lexical-only KÈM LOG, không bao giờ silent (AC2.10).
- Thiếu project context → trả lỗi rõ ràng, không phải chuỗi rỗng (AC2.8).

**Acceptance Criteria:** AC2.1, AC2.11 (related: AC2.2, AC2.10). Xem nguyên văn tại §3.1.

---

#### UC-W2-02 — Tenant isolation trên cả 3 legs (AC2.6)

> As a security reviewer, I want to confirm that entries of other projects never appear through BM25/vector/graph so that tenant isolation is guaranteed on the entire search path.

**Requirement Details:**

1. Predicate `project_id`/`scope` áp dụng cho CẢ 3 legs — BM25, vector và graph — không chỉ vector leg. (AC2.6 nói "trên vector path" nhưng thân AC yêu cầu rõ "không xuất hiện qua BM25/vector/graph"; Wave 2 interpretation siết cả 3 legs.)
2. Thiết kế predicate hiện có (FSD/TDD, `diagrams/predicate-iscovery.drawio`) là phương án thiết kế con, được mở rộng sang BM25 + graph legs.
3. Two-project test tương đương SA4E-331-CrossProjectIsolation; test fail nếu predicate bị bỏ.

**Validation Rules:**

- Caller của Project A không bao giờ nhận entry của Project B qua bất kỳ leg nào; 0 cross-tenant findings.
- Thao tác bị chặn được log với entry/chunk, project và non-null actor (B-22 legacy).

**Error Handling:**

- Predicate fail → fail-closed; không partial results; lỗi rõ ràng (AC2.3/AC2.8).
- Admin cross-project exception chỉ với `role: admin` claim, luôn audit (BR-W2-15 — design decision, không phải Jira AC).

**Acceptance Criteria:** AC2.6 (related: AC2.3 filters fail-closed). Xem nguyên văn tại §3.1.

---

#### UC-W2-03 — Dual-engine parity + explicit degrade (AC2.9, AC2.10)

> As a QA engineer, I want dual-engine parity for both legs and an explicit degrade test so that behavior is consistent and never silent.

**Requirement Details:**

1. BM25 + vector legs hành xử tương đương trên SQLite và PostgreSQL (AC2.9).
2. Curated-context memory leg truy vấn `knowledge_fts` (SQLite-only) và nuốt lỗi được sửa — `curated-helpers.ts:53-77` (Scope 6e).
3. Khi vector leg lỗi, hệ thống degrade sang lexical-only KÈM LOG theo pattern `backend/src/engine/agent-tools/symbol-search.ts:56-71` (AC2.10).

**Validation Rules:**

- Cùng semantic assertions engine-agnostic phải pass trên cả 2 engines.
- Degrade path phải sinh log entry nhìn thấy được; degrade silent là FAIL test.

**Error Handling:**

- Lỗi engine-specific không bao giờ bị nuốt; surfaced dưới dạng log/lỗi.

**Acceptance Criteria:** AC2.9, AC2.10. Xem nguyên văn tại §3.1.

---

#### UC-W2-04 — Context packaging có nhãn nguồn (AC2.5)

> As an admin/ops, I want every packaged context segment to carry a source label so that I can trace context provenance and prepare for Phase 3 citations.

**Requirement Details:**

1. Tái dùng `BudgetAllocator` (progressive disclosure full/signature/reference) + `TokenBudgetManager` — `budget-allocator.ts:18-61`; `token-budget-manager.ts:84-120` (Scope 5).
2. Mỗi đoạn context kèm nhãn nguồn: file + page/heading + chunk id (AC2.5).
3. Nhãn nguồn là đầu vào cho Phase 3 citation generation (SA4E-462) — bản thân generation nằm ngoài scope.

**Validation Rules:**

- Packaged context nằm trong token budget; vượt budget → progressive disclosure level, không cắt cụt không nhãn.
- 100% segment có nhãn nguồn đầy đủ.

**Error Handling:**

- Chunk thiếu metadata nguồn → segment được đánh dấu best-effort hoặc loại trừ theo quyết định SA tại TDD (ghi nhận, không silent).

**Acceptance Criteria:** AC2.5. Xem nguyên văn tại §3.1.

---

#### UC-W2-05 — Tool description ↔ code sync (AC2.7, AC2.8)

> As a developer, I want tool descriptions to match actual code behavior 100% so that I can trust the tool contract.

**Requirement Details:**

1. Mô tả `mem_search` khớp hành vi thực tế — sau Wave 2: FTS (BM25) + vector + graph hợp nhất RRF với filters fail-closed (sửa `definitions/search.ts:8` vs `engine/core.ts:57-146`).
2. `kb_graph_query` có ranking (FTS/ranking) thay cho LIKE-based không ranking (`graph-queries.ts:17-20`).
3. `find_tools` áp dụng threshold đã khai báo (`OrchestrationModule.ts:152` vs `:84-85`).
4. `mem_search` thiếu projectId trả lỗi rõ ràng thay vì "No knowledge found" im lặng (`dispatchers/search.ts:23` → AC2.8).

**Validation Rules:**

- Description ↔ code behavior diff = 0 cho mọi tool thay đổi.
- Threshold test chứng minh `find_tools` thực sự áp dụng threshold.

**Error Handling:**

- Thiếu project context → lỗi rõ ràng (AC2.8), không kết quả im lặng kiểu chuỗi rỗng.

**Acceptance Criteria:** AC2.7, AC2.8. Xem nguyên văn tại §3.1.

---

### 2.4 Business Rules

> v2.0 rebuild numbering. Các ID BR-W2-01–16 của v1.x được TÁI SỬ DỤNG với nghĩa MỚI; mapping old→new ghi tại §11.3(d).

| Rule ID | Business rule | Source |
|---------|---------------|--------|
| BR-W2-01 | Tenant isolation trên cả 3 legs: entry của project khác không được xuất hiện qua BM25/vector/graph — predicate `project_id`/`scope` áp dụng cho mọi leg, không chỉ vector leg. | AC2.6 |
| BR-W2-02 | Fail-closed khi lệch model/dimension: query vector phải dùng cùng model lúc index; lệch → reject + log, không trả điểm sai. | AC2.2; Scope 1 |
| BR-W2-03 | Fail-closed filters: thiếu/mâu thuẫn project context → reject kèm lỗi rõ ràng; không trả dữ liệu cross-tenant hoặc partial. | AC2.3, AC2.8 |
| BR-W2-04 | RRF fusion được quản trị: `fuseRankedList` với RRF_K=60 cố định cho BM25 + vector + graph; RRF_K là hằng số governed, không chỉnh per-request. | AC2.3; Scope 3 |
| BR-W2-05 | Giữ composite score KB: Temporal/Confidence/Superseded/Outcome (`CompositeScorer`) là thành phần ranking, không bị RRF thay thế. | AC2.3; Scope 3 |
| BR-W2-06 | Filter-before-paging: filters được áp dụng TRƯỚC khi paging để page không bị starve khi filter loại bỏ nhiều kết quả. | AC2.4; Scope 4 |
| BR-W2-07 | Nhãn nguồn trên từng đoạn context: mọi packaged segment kèm nhãn nguồn (file + page/heading + chunk id) phục vụ Phase 3 citation. | AC2.5; Scope 5 |
| BR-W2-08 | Degrade kèm log: vector leg lỗi → degrade sang lexical-only VÀ bắt buộc log (không silent), theo pattern `symbol-search.ts:56-71`. | AC2.10 |
| BR-W2-09 | Explicit zero-result: zero-result do thiếu project context trả lỗi rõ ràng, không trả "No knowledge found" im lặng/chuỗi rỗng. | AC2.8; Scope 6 |
| BR-W2-10 | Tool description sync: mọi mô tả tool phải khớp 100% hành vi code thực tế; thay đổi mô tả kèm bằng chứng code. | AC2.7; Scope 6 |
| BR-W2-11 | `kb_graph_query` có ranking + `find_tools` áp dụng threshold: graph query phải có ranking (FTS/ranking, không LIKE-based) và `find_tools` phải thực sự áp dụng threshold đã khai báo. | AC2.7; Scope 6 |
| BR-W2-12 | Dual-engine parity: BM25 + vector legs hành xử tương đương trên SQLite và PostgreSQL; lỗi engine-specific không bị nuốt. | AC2.9; Scope 6 |
| BR-W2-13 | Brute-force MVP + ghi nhận O(n): vector scan brute-force chấp nhận ở MVP; giới hạn O(n) phải được ghi vào tài liệu (pgvector/ANN ngoài scope). | Scope 2; Out of scope |
| BR-W2-14 | Audit attribution (B-22 legacy): mọi thao tác search mang entry/chunk, project và non-null actor. | Wave 1 legacy (B-22) |
| BR-W2-15 | Admin cross-project exception (design decision): chỉ cho phép với JWT `role: admin` claim, luôn audit (scope=cross-project-audit). KHÔNG phải Jira AC — carry từ v1.x AC1.11 như controlled exception gắn AC2.6. | Design decision (v1.x AC1.11) |
| BR-W2-16 | Reindex on schema change: mọi thay đổi embedding/schema contract (model, dimension, chunking) yêu cầu reindex path do SA quyết định. | Design decision (v1.x AC1.15) |

### 2.5 Inputs, Outputs and Data Contract

**Business inputs.**

| Input | Required content | Owner / source |
|-------|------------------|-----------------|
| Query text | Câu hỏi ngôn ngữ tự nhiên (có thể paraphrase) | KB consumer / tool call |
| JWT context | `project_id`, `scope`, `role` claims — bắt buộc; body không được override | Auth middleware |
| Model contract | Embedding model identity + dimension (384-dim, ONNX) — cùng model lúc index | `EmbeddingService` |
| Filter parameters | scope/project/type/tier/tags/source_prefix/module/page/heading | Caller; mặc định bind từ JWT context |

**Business outputs.**

| Output | Required content | Consumer |
|--------|------------------|----------|
| Ranked results | Thứ tự RRF fusion (RRF_K=60) + composite score; filtered fail-closed theo scope/project | KB consumer / agent |
| Packaged context | Trong token budget (`BudgetAllocator` + `TokenBudgetManager`); nhãn nguồn từng đoạn (file + page/heading + chunk id) | Phase 3 generation (SA4E-462) |
| Audit rows | Operation, entry/chunk, project, non-null actor (B-22), timestamp, outcome/reason | Audit, operations |
| Degrade log | Vector leg lỗi → lexical-only degrade + lý do được log (không silent) | Ops, QA |
| Recall metrics | Recall trên bộ câu hỏi tiếng Việt paraphrase so với ngưỡng đã thống nhất | QA, SM |

**Lifecycle.** QUERY → EMBED (guarded) → 3 LEGS (vector / BM25 / graph) → RRF FUSE → FILTERS (fail-closed) → TOP-K + FILTER-BEFORE-PAGING → CONTEXT PACKAGING → RESPONSE. Trạng thái fail (model/dimension lệch hoặc predicate fail) là TERMINAL cho query đó: fail-closed kèm log, không trả kết quả sai hoặc cross-tenant.

---

## 3. Acceptance Criteria

### 3.1 Story `SA4E-461` — KB Semantic Search (Hybrid RRF) + Context Packaging

> As a KB consumer, I want real semantic search that fuses BM25 + vector + graph with RRF and packages context within a token budget, so that I can find knowledge by paraphrase and trace the provenance of the context.

**Source:** Jira SA4E-461 (issue id 14349) §Acceptance Criteria — verbatim file `jira-SA4E-461-verbatim.md`, fetch 2026-12-19 qua MCP. **Cột "Verbatim" dưới đây copy nguyên văn từng ký tự từ file đó.**

**Acceptance criteria — SA4E-461, verbatim.**

| AC | Verbatim acceptance criterion (Jira) | Wave 2 interpretation | Status |
|----|--------------------------------------|-----------------------|--------|
| AC2.1 | mem_search trả kết quả khi câu hỏi PARAPHRASE (không có từ khoá trùng với tài liệu) — có test tự động chứng minh trước/sau. | Test tự động before/after trên bộ câu hỏi paraphrase tiếng Việt; đo recall (AC2.11). | OPEN |
| AC2.2 | Query vector dùng cùng model lúc index; lệch model/dimension → fail-closed kèm log, không trả kết quả sai. | Guard model + dimension tại query embed; lệch → reject + log, không trả điểm. | OPEN |
| AC2.3 | Ranking hợp nhất RRF từ BM25 + vector + graph; filters vẫn fail-closed theo scope/project. | `fuseRankedList` RRF_K=60 + composite score giữ nguyên; predicate fail-closed trên cả 3 legs. | OPEN |
| AC2.4 | Filter-before-paging: với filter loại bỏ nhiều kết quả, page vẫn đủ dữ liệu (test chống starve). | Filters áp dụng trước paging; có test chống starve. | OPEN |
| AC2.5 | Context packaging theo token budget; mỗi đoạn có nhãn nguồn (file + page/heading + chunk id). | `BudgetAllocator` + `TokenBudgetManager`; nhãn nguồn từng segment. | OPEN |
| AC2.6 | Tenant isolation trên vector path: entry project khác không xuất hiện qua BM25/vector/graph (test tương đương SA4E-331-CrossProjectIsolation). | Predicate trên cả 3 legs (không chỉ vector); test 2 project trên cả 2 engines. | OPEN |
| AC2.7 | Mô tả tool mem_search khớp 100% với hành vi thực tế; kb_graph_query có ranking; find_tools áp dụng threshold. | Description ↔ code diff = 0; `kb_graph_query` FTS/ranking; `find_tools` áp dụng threshold. | OPEN |
| AC2.8 | Zero-result do thiếu project context phải trả lỗi rõ ràng, không phải chuỗi rỗng. | Thay "No knowledge found" im lặng bằng lỗi rõ ràng. | OPEN |
| AC2.9 | Parity dual-engine SQLite + PostgreSQL cho cả BM25 + vector leg. | Cùng semantic assertions trên 2 engines; sửa leg `knowledge_fts` trong `curated-helpers`. | OPEN |
| AC2.10 | Vector leg lỗi → degrade sang lexical-only KÈM LOG (không silent) — theo pattern backend/src/engine/agent-tools/symbol-search.ts:56-71. | Degrade + log; cấm silent degrade. | OPEN |
| AC2.11 | Unit + integration test cho từng AC; đo recall trên bộ câu hỏi tiếng Việt paraphrase. | Test cho từng AC; recall ≥ ngưỡng đã thống nhất (threshold thống nhất với SM/QA trước gate). | OPEN |

> **Traceability note:** AC1.1–AC1.15 của BRD v1.x KHÔNG tồn tại trong Jira issue 14349 thật. Disposition của chúng (fold / carry / remove / giữ làm BR) được đăng ký tại **§11.3**. Không AC nào trong tài liệu này được phép gán nguồn "Jira SA4E-461 §Acceptance Criteria" ngoài AC2.1–AC2.11 ở trên.

---

## 4. Dependencies

| Dependency | Type | Related ticket / owner | Description (evidence file:line từ Jira) |
|------------|------|------------------------|---------------------------------------------|
| EmbeddingService + model contract | System | SA4E-461 / DEV | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92` — cùng model lúc index; guard dimension+model |
| Vector search reference pattern | System | SA4E-461 / SA | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` (exact cosine, dimension guard, skip vector hỏng có log); `:94-194` (mẫu vectorSearch + hybridSearch RRF); `backend/src/engine/retrieval/retrieval-types.ts:101-142` (cosine + RRF_K) |
| RRF fusion | System | SA4E-461 / DEV | `backend/src/engine/retrieval/retrieval-types.ts:122-142` (`fuseRankedList`, RRF_K=60); `backend/src/engine/context/rrf-merger.ts:16-55` (`RRFMerger`) |
| KB composite score | System | SA4E-461 / DEV | `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` (Temporal/Confidence/Superseded/Outcome) |
| Filter-before-paging + degrade pattern | System | SA4E-461 / DEV | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (filter-before-paging); `:56-71` (degrade kèm log) |
| Context packaging | System | SA4E-461 / DEV | `backend/src/engine/context/budget-allocator.ts:18-61` (progressive disclosure); `backend/src/engine/context/token-budget-manager.ts:84-120`; `backend/src/engine/context/curated-context-service.ts:40-90` + `curated-helpers.ts:43-78` (context builder + budget) |
| mem_search description vs code | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/definitions/search.ts:8` vs `backend/src/modules/memory/engine/core.ts:57-146` (và `:57-175` — search chỉ FTS + composite score) |
| kb_graph_query ranking | Technical debt | SA4E-461 / DEV | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based, không ranking) → FTS/ranking |
| find_tools threshold | Technical debt | SA4E-461 / DEV | `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:84-85` (handler bỏ qua threshold) |
| mem_search dispatcher error | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/dispatchers/search.ts:23` ("No knowledge found" im lặng); `:20-34` (dispatcher, điều kiện graph fallback) |
| PostgreSQL parity curated-context | Technical debt | SA4E-461 / DEV | `backend/src/engine/context/curated-helpers.ts:53-77` (`knowledge_fts` SQLite-only, lỗi bị nuốt) |
| knowledge_vectors write/read points | System | Wave 1 (SA4E-460) | `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (nơi DUY NHẤT ghi); `backend/src/admin/db/kb-embeddings.ts:65-83` (nơi DUY NHẤT đọc — visualize) |
| Wave 1 foundation | Governance | SA4E-460 / SA4E-463 | chunk vectors tồn tại; predicate design (sub-design cho AC2.6); `jwtAuth` middleware |
| Security Assessment C4/C5 | Compliance | SA4E-467 / Security | C4 đóng qua AC2.6; C5 carry → enrich backlog ticket |
| Two-project isolation test framework | System | SA4E-461 / QA | Test tương đương SA4E-331-CrossProjectIsolation cho SQLite + PostgreSQL |
| UAT database | Infrastructure | DevOps | `sa4e_db_uat` là môi trường writable duy nhất cho wave |
| Production approval | Governance | User / SM | Required trước bất kỳ write nào lên prod `sa4e_db` vector/KB data (zero-write constraint) |
| Epic SA4E-459 | Governance | SA4E-459 | Wave map; Jira: "Thuộc Epic: SA4E-459" |
| SA4E-478 (web ingest story) | Governance | SM | Nơi duy nhất web ingest được theo dõi — ngoài scope SA4E-461 |
| SA4E-462 (Phase 3) | Governance | SM | Consumer của context packaging (nhãn nguồn → citations); generation ngoài scope Wave 2 |

---

## 5. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order and final deploy approval | Jira reporter |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Selects wave, xác nhận rebuild decision A + C5 carry disposition, gates design/deploy and owns STATUS/RUN-LOG | Wave brief + SM audit 2026-12-19 |
| Business Analyst | BA Agent | Rebuilt Wave 2 BRD v2.0 từ verbatim Jira, business rules, metrics and AC traceability | This document |
| Technical Architect | TA Agent | Enrich FSD from this BRD without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD, reindex/data model and integration design (incl. graph fallback extension) | Role matrix |
| Developer | DEV Agent | Implements hybrid retrieval + tool-sync fixes on UAT | Role matrix |
| QA Agent | QA Agent | Builds STP/STC from §10, executes real-engine tests (incl. recall measurement) and signs evidence | Role matrix |
| Security Agent | Security Agent | Verifies AC2.6 isolation across 3 legs, C4 closure via AC2.6, gate verdict | Role matrix |
| DevOps Agent | DevOps Agent | Controlled deploy gate, health checks, DPG/RLN | Role matrix |
| Operations / DBA | Platform team | Executes backup-verified production plan/apply after approval | DPG/RLN process |

---

## 6. Risks and Assumptions

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR-1 | Recall dưới ngưỡng thống nhất trên bộ câu hỏi paraphrase tiếng Việt (AC2.11) | High | Medium | Đo recall sớm với baseline question set; tuning RRF/composite weighting trước gate; tài liệu hoá ngưỡng đã thống nhất |
| WR-2 | RRF fusion sai thứ tự do tương tác với composite score | Medium | Medium | Giữ composite score là đầu vào governed; golden-ranking tests; tie tolerance được document |
| WR-3 | Filter starvation — page rỗng khi filter loại bỏ nhiều kết quả (AC2.4) | High | Medium | Filter-before-paging pattern (`symbol-search.ts:90-98`); test chống starve chuyên dụng |
| WR-4 | Parity lệch giữa SQLite và PostgreSQL (AC2.9) | High | Medium | Semantic assertions engine-agnostic; sửa leg `knowledge_fts` SQLite-only; chạy cả 2 engines trong CI |
| WR-5 | Vector leg lỗi mà degrade silent (AC2.10) | High | Medium | Degrade bắt buộc log; test assert log entry tồn tại; không cho phép silent path |
| WR-6 | Mở rộng graph fallback gây regression hành vi Pega-pattern hiện hữu | Medium | Medium | Giữ Pega-pattern path là regression test; mở rộng fallback theo hướng additive |
| WR-7 | Cross-tenant leak qua BM25/graph legs chứ không chỉ vector leg (AC2.6) | High | Medium | Áp predicate cho CẢ 3 legs; isolation test phủ BM25 + vector + graph, cả 2 engines |
| WR-8 | Tool description sync thiếu sót (AC2.7) | Medium | Medium | Description ↔ code diff check cho mọi tool thay đổi; review toàn bộ tool definitions |
| WR-9 | Brute-force vector scan O(n) chậm ở quy mô prod | Medium | Medium | MVP brute-force được chấp nhận theo Jira; giới hạn O(n) ghi nhận; pgvector/ANN ngoài scope — xem xét lại ở wave sau |
| WR-10 | Production data bị ghi để chứng minh feature | Critical | Low | UAT-only execution; zero-write attestation tường minh và User approval trước mọi hành động prod |

### 6.2 Assumptions

- Chunk vectors của Wave 1 đủ chất lượng cho vector leg (384-dim, ONNX, cùng model contract).
- RRF_K=60 là hằng số đã validated (đang được dùng bởi snapshot-retrieval/hybridSearch).
- `BudgetAllocator`/`TokenBudgetManager` tương thích với context packaging mới (mức full/signature/reference).
- Thiết kế predicate trong FSD/TDD hiện tại có thể mở rộng sang BM25 + graph legs (sub-design cho AC2.6).
- Contract `CompositeScorer` (Temporal/Confidence/Superseded/Outcome) ổn định.
- Ngưỡng recall được thống nhất với SM/QA trước gate — Jira ghi "ngưỡng đã thống nhất"; BRD này không tự đặt số.
- SM sẽ gán test/evidence identifiers từ reserved IDs tại §10; BRD này không claim tests đã pass.
- Không có user-facing UI mới trong Wave 2; nếu phát sinh, cần UI specification và screenshot thật.
- Web ingest nằm ngoài Wave 2 và được theo dõi tại SA4E-478.

---

## 7. Non-Functional Requirements

| Category | Requirement | Details / acceptance |
|----------|-------------|---------------------|
| Security | Tenant isolation | 0 cross-tenant findings trên BM25/vector/graph legs (AC2.6); filters fail-closed theo scope/project (AC2.3) |
| Security | Authentication | Tất cả search/vector read routes yêu cầu `jwtAuth`; không auth-exempt routes. *(Constraint giữ từ v1.x AC1.4 — KHÔNG phải AC của Jira thật; giữ tại đây dưới dạng route-auth NFR.)* |
| Security | Model/dimension guard | Lệch → fail-closed kèm log, không trả kết quả sai (AC2.2) |
| Observability | Degrade logging | Vector leg lỗi → degrade lexical-only KÈM LOG — không bao giờ silent (AC2.10) |
| Auditability | Attribution | 100% search operations mang entry/chunk, project và non-null actor (B-22 legacy) |
| Performance | Brute-force MVP | Vector scan brute-force O(n) chấp nhận ở MVP; giới hạn được ghi nhận; p95 latency target đặt tại giai đoạn FSD/TDD |
| Compatibility | Dual-engine parity | BM25 + vector legs tương đương trên SQLite + PostgreSQL (AC2.9) |
| Integrity | Idempotency | Re-query cùng input cho ranking nhất quán; không duplicate vectors |
| Governance | Release control | Version giữ `1.56.0`; production `sa4e_db` vector/KB zero-write tới khi User approval |

---

## 8. Success Metrics

Theo Jira §Definition of Done: "AC2.1-AC2.11 pass; mô tả tool đồng bộ code; số đo recall đạt ngưỡng đã thống nhất; tài liệu kiến trúc cập nhật; memory sync."

| # | Metric | Definition | Wave 2 target |
|---|--------|------------|---------------|
| M1 | AC pass rate | AC2.1–AC2.11 pass với evidence thật | 11 / 11 |
| M2 | Recall trên paraphrase set | Recall trên bộ câu hỏi tiếng Việt paraphrase so với ngưỡng đã thống nhất | ≥ ngưỡng đã thống nhất |
| M3 | Tool description sync | Mô tả tool khớp 100% hành vi code thực tế | 100% |
| M4 | Cross-tenant leak | Entry project khác xuất hiện qua BM25/vector/graph | 0 |
| M5 | Dual-engine parity | Isolation + behavior tests pass trên cả 2 engines | 100% |
| M6 | Architecture documentation | Tài liệu kiến trúc cập nhật | Updated |
| M7 | Memory sync | KB/memory sync hoàn tất sau implementation | Done |

---

## 9. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic — Jira: "Thuộc Epic: SA4E-459"; owns wave map |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | Done | Wave 1 foundation — chunk vectors tồn tại (nền cho vector leg) |
| SA4E-463 | Anti-Hack Hardening | Done | Wave 1 — predicate design + AC4.6 isolation prerequisite cho AC2.6 |
| SA4E-467 | KB Vector Store v2 | Done | Wave 0' — vector store + Security Assessment với điều kiện C4/C5 |
| SA4E-461 | KB semantic search — hybrid RRF + context packaging | To Do | **Wave 2 story (tài liệu này)** |
| SA4E-478 | Web ingest story | To Do | Nơi duy nhất web ingest được theo dõi — ngoài scope SA4E-461 (AC1.8/AC1.9 cũ đã loại bỏ) |
| SA4E-462 | Generation + Enough-Context + Citations | To Do | Phase 3 — consumer của context packaging (nhãn nguồn → citations) |
| Enrich backlog ticket | AC-B.12 backlog-metrics + `/api/v1/enrich` exemption | To Do | Nơi C5/B-21 được carry — KHÔNG phải gate Wave 2 |

---

## 10. Traceability Matrix

### 10.1 AC → Requirement Source → BRD → Reserved Test ID → Reserved Evidence → Status

| AC | Source requirement | BRD section | Reserved test ID | Reserved evidence file | Status |
|----|-------------------|-------------|------------------|------------------------|--------|
| AC2.1 | Jira SA4E-461 §Acceptance Criteria (verbatim file, fetch 2026-12-19, issue id 14349) | BRD §3.1, §2.3 UC-W2-01 | T-AC2.1 | documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt | OPEN |
| AC2.2 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-01, §2.4 BR-W2-02 | T-AC2.2 | documents/SA4E-461/evidence/ac2.2-model-guard-fail-closed.log | OPEN |
| AC2.3 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.1 step 6-7, §2.4 BR-W2-03/04/05 | T-AC2.3 | documents/SA4E-461/evidence/ac2.3-rrf-ranking-filters.test-report.txt | OPEN |
| AC2.4 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.1 step 8, §2.4 BR-W2-06 | T-AC2.4 | documents/SA4E-461/evidence/ac2.4-filter-before-paging.test-report.txt | OPEN |
| AC2.5 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-04, §2.4 BR-W2-07 | T-AC2.5 | documents/SA4E-461/evidence/ac2.5-context-packaging-source-labels.test-report.txt | OPEN |
| AC2.6 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-02, §2.4 BR-W2-01, §1.4 C4 | T-AC2.6 | documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt | OPEN |
| AC2.7 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-10/11 | T-AC2.7 | documents/SA4E-461/evidence/ac2.7-tool-description-sync.test-report.txt | OPEN |
| AC2.8 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-05, §2.4 BR-W2-09 | T-AC2.8 | documents/SA4E-461/evidence/ac2.8-explicit-zero-result.test-report.txt | OPEN |
| AC2.9 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-03, §2.4 BR-W2-12 | T-AC2.9 | documents/SA4E-461/evidence/ac2.9-dual-engine-parity.test-report.txt | OPEN |
| AC2.10 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §2.3 UC-W2-03, §2.4 BR-W2-08 | T-AC2.10 | documents/SA4E-461/evidence/ac2.10-vector-degrade-log.log | OPEN |
| AC2.11 | Jira SA4E-461 §Acceptance Criteria (verbatim) | BRD §3.1, §8 M2 | T-AC2.11 | documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt | OPEN |

**Matrix semantics.**

- "Source requirement" là Jira issue và section có thẩm quyền. Mọi AC ở trên truy về verbatim file `jira-SA4E-461-verbatim.md` (fetch 2026-12-19, issue id 14349). Business interpretation không thay thế wording Jira.
- "BRD section" xác định vị trí requirement. FSD/TDD/STP/STC và test reports sẽ được bổ sung vào shared D44 set này; không tạo BRD riêng cho SA4E-461 ngoài tài liệu này.
- Test IDs và evidence paths là RESERVATIONS cho QA/Security, không phải claim đã thực thi. Path reserved mà không có file thật không tính là evidence.
- Status chỉ chuyển SIGNED khi evidence được chỉ định hiện diện, test pass, và reviewer liên quan ký.

### 10.2 D44 Wave Artefact Set

The shared Wave 2 set must eventually contain BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT, SECURITY-REVIEW, SECURITY-ASSESSMENT, DPG, RLN, STATUS.json and RUN-LOG.md, plus the AC-to-document-to-test-to-evidence matrix. UG applies only if a user-facing UI is introduced. This BRD is the single business-requirements artefact for the story.

### 10.3 Diagram Set

Wave-level diagram inventory for Wave 2 — dùng chung giữa BRD này và Wave 2 FSD. 4 diagram hiện có VẪN CÒN GIÁ TRỊ dưới scope v2.0; không tạo diagram mới ở BRD phase.

| # | Diagram | Source (editable) | PNG export | Role trong v2.0 | Used in |
|---|---------|-------------------|------------|------------------|---------|
| 1 | Predicate isolation sub-flow (vector leg) | [predicate-iscovery.drawio](diagrams/predicate-iscovery.drawio) | [predicate-iscovery.png](diagrams/predicate-iscovery.png) | Isolation sub-flow cho **AC2.6** (predicate project_id/scope + fail-closed + audit + two-project test) | **BRD §2.1 (embed)** + FSD |
| 2 | JWT auth flow cho search/vector read endpoints | [jwt-auth-flow.drawio](diagrams/jwt-auth-flow.drawio) | [jwt-auth-flow.png](diagrams/jwt-auth-flow.png) | Route-auth constraint (§7 NFR Security; constraint từ v1.x AC1.4) | FSD |
| 3 | Two-project isolation test | [two-project-isolation-test.drawio](diagrams/two-project-isolation-test.drawio) | [two-project-isolation-test.png](diagrams/two-project-isolation-test.png) | Test methodology cho **AC2.6 / AC2.9** | FSD |
| 4 | Data model ERD | [wave2-data-model-erd.drawio](diagrams/wave2-data-model-erd.drawio) | [wave2-data-model-erd.png](diagrams/wave2-data-model-erd.png) | Data model cho hybrid retrieval + context packaging | FSD |

> **[NEW DIAGRAMS PENDING FSD: hybrid RRF fusion flow, context packaging flow]** — sẽ được tạo ở FSD phase theo §2.1.

---

## 11. Appendix

### 11.1 Glossary

| Term | Definition |
|------|------------|
| Hybrid search | Retrieval kết hợp nhiều legs (BM25/FTS lexical, vector semantic, graph) thành một ranked result set |
| BM25 / FTS | Lexical ranking / full-text search leg trên KB corpus |
| RRF (Reciprocal Rank Fusion) | Thuật toán hợp nhất các ranked list theo reciprocal rank: score = Σ 1/(RRF_K + rank_i) |
| fuseRankedList | Helper fusion hiện có — `backend/src/engine/retrieval/retrieval-types.ts:122-142` — tái dùng cho fusion 3 legs |
| RRF_K | Hằng số fusion (=60), governed; không chỉnh per-request |
| RRFMerger | Merger hiện có — `backend/src/engine/context/rrf-merger.ts:16-55` — tái dùng cho fusion output |
| Composite score | Điểm ranking KB kết hợp Temporal/Confidence/Superseded/Outcome — `CompositeScorer.ts:40-85`; giữ nguyên alongside RRF |
| Cosine similarity | Phép đo tương tự vector dùng cho vector leg (exact cosine ở MVP) |
| Chunk vector | Embedding từng chunk lưu lúc index Wave 1 (`knowledge_vectors`) |
| Paraphrase | Câu hỏi diễn đạt không trùng từ khoá với tài liệu mục tiêu (bộ test AC2.1) |
| Filter-before-paging | Pattern áp filters trước khi paging để page không bị starve — `symbol-search.ts:90-98` |
| BudgetAllocator | Context packager với progressive disclosure (full/signature/reference) — `budget-allocator.ts:18-61` |
| Progressive disclosure | Trả full content, rồi signature, rồi reference khi budget thắt dần |
| TokenBudgetManager | Accounting token budget — `token-budget-manager.ts:84-120` |
| Source label | Nhãn provenance từng segment: file + page/heading + chunk id (AC2.5) |
| Degrade (lexical-only) | Rút lui về lexical-only retrieval khi vector leg lỗi — bắt buộc KÈM LOG (AC2.10) |
| Fail-closed | Từ chối thao tác khi model, dimension, project hoặc scope validation thiếu/mâu thuẫn |
| Predicate | WHERE-clause filter áp lên query dựa trên authenticated context (project_id/scope) |
| JWT | JSON Web Token chứa claims người dùng đã xác thực (project_id, scope, role) |
| Two-project isolation test | Test tự động verify Project A không retrieve được dữ liệu Project B và ngược lại (tương đương SA4E-331-CrossProjectIsolation) |
| ISOLATION_VIOLATION | Error code cho attempt cross-tenant (design decision từ v1.x) |

### 11.2 Reference Documents

| Document | Location |
|----------|----------|
| **Jira SA4E-461 verbatim — SOURCE OF TRUTH** | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19 qua MCP `jira_get_issue`, issue id 14349, 0 comments) |
| BRD template | documents/templates/BRD-TEMPLATE.md |
| Epic BRD (read-only alignment source) | documents/SA4E-459/BRD.md |
| Wave 1 BRD (chunk vectors foundation) | documents/SA4E-460/BRD.md |
| SA4E-467 Security Assessment (C4/C5) | documents/SA4E-467/SECURITY-ASSESSMENT.md |
| BACKLOG-MINOR.md — B-20/B-21 | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md |
| Wave 2 FSD (predicate design folded in) | documents/SA4E-461/FSD.md |
| Wave 2 TDD (predicate sub-design) | documents/SA4E-461/TDD.md |

### 11.3 Requirement Sources and Adjustments Register

Register này là audit trail trung thực theo yêu cầu của SM audit 2026-12-19.

**(a) Sự cố misattribution v1.x.**

- BRD v1.0–v1.2 sử dụng 15 AC (AC1.1–AC1.15) về "predicate project_id/scope trên vector read path" và gán nguồn là "Jira SA4E-461 §Acceptance Criteria".
- Jira SA4E-461 THẬT (issue id 14349, fetch qua MCP ngày 2026-12-19, 0 comments) có scope hoàn toàn khác: **KB semantic search + hybrid RRF**, với **AC2.1–AC2.11** (11 AC). AC1.1–AC1.15 KHÔNG tồn tại trong Jira thật.
- Phát hiện bằng cách nào: SM audit 2026-12-19, khi đối chiếu footnote AC1.8 của v1.x (chính footnote này đã đánh dấu một chuỗi garbled — có ký tự CJK thừa sau `note` — và việc verbatim export local không còn để đối chiếu) với Jira issue gốc qua MCP.
- Quyết định User (2026-12-19): **phương án A** — rebuild BRD từ Jira thật; phần predicate isolation đã thiết kế (FSD/TDD hiện tại) KHÔNG bỏ — fold vào thành thiết kế con cho AC2.6/AC2.3/AC2.8/AC2.9.

**(b) Bảng mapping AC cũ → AC mới (v1.x → v2.0).**

| AC cũ (v1.x — KHÔNG có trong Jira) | Đích quy xử lý trong v2.0 |
|--------------------------------------|-----------|
| AC1.1 / AC1.2 (predicate project_id/scope inject) | **AC2.6** + **AC2.3** — thiết kế con đã có trong FSD/TDD (predicate-iscovery diagram) |
| AC1.3 (fail-closed) | **AC2.2** (model/dimension guard) + **AC2.3** + **AC2.8** |
| AC1.4 (jwtAuth routes) | Không phải AC Jira → giữ ở **§7 NFR Security** (constraint route auth, không phải AC) |
| AC1.5 (enrich exemption narrow) | **CARRY** → ticket enrich backlog; KHÔNG phải Wave 2 AC |
| AC1.6 / AC1.7 (isolation test SQLite/PG) | **AC2.6** + **AC2.9** (two-project-isolation-test diagram) |
| AC1.8 / AC1.9 (web ingest) | **LOẠI BỎ** — không tồn tại trong Jira thật; web ingest theo dõi riêng tại story **SA4E-478** (tạo từ Wave 1) |
| AC1.10 (error message) | **AC2.8** |
| AC1.11 (admin cross-project) | Không phải AC Jira → giữ thành **BR** (design decision, controlled exception) gắn AC2.6, ghi chú rõ |
| AC1.12 (test setup 2 project) | **AC2.6** methodology |
| AC1.13 (audit B-22) | Không phải AC Jira → giữ thành **BR** (Wave 1 legacy, actor attribution) |
| AC1.14 (no partial results) | **AC2.10** (degrade kèm log, không silent) + **AC2.3** |
| AC1.15 (schema change → reindex) | Không phải AC Jira → giữ thành **BR** (schema evolution constraint) |

**(c) Nguồn Jira statement → treatment trong v2.0.**

| Jira statement (verbatim file) | Treatment trong v2.0 |
|--------------------------------|-----------------------|
| §Objective | §1.1 business context + problem statement |
| §Scope 1 — Embed query (EmbeddingService.ts:66-92; guard dimension+model) | §1.1 in-scope item 1; BR-W2-02; AC2.2 |
| §Scope 2 — Vector search trên KB (snapshot-retrieval.ts:94-127; brute-force MVP O(n)) | §1.1 item 2; BR-W2-13; AC2.1/AC2.10 |
| §Scope 3 — Hợp nhất hybrid RRF (retrieval-types.ts:122-142; rrf-merger.ts:16-55; CompositeScorer.ts:40-85) | §1.1 item 3; BR-W2-04/BR-W2-05; AC2.3 |
| §Scope 4 — Top-k + filters (symbol-search.ts:90-98) | §1.1 item 4; BR-W2-06; AC2.3/AC2.4 |
| §Scope 5 — Đóng gói ngữ cảnh (budget-allocator.ts:18-61; token-budget-manager.ts:84-120) | §1.1 item 5; BR-W2-07; AC2.5 |
| §Scope 6 — Sửa lệch (search.ts:8 vs core.ts:57-146; graph-queries.ts:17-20; OrchestrationModule.ts:152 vs :84-85; dispatchers/search.ts:23; curated-helpers.ts:53-77; graph fallback) | §1.1 item 6; BR-W2-09/10/11/12; AC2.7/AC2.8/AC2.9 |
| AC2.1–AC2.11 | §3.1 verbatim + §10.1 traceability |
| §Evidence (file:line) | §4 dependencies + §2.1 process map evidence column |
| §Out of scope (pgvector/ANN; generation+citations; rerank) | §1.2 |
| §Definition of Done | §8 success metrics |

**(d) Nội dung v1.x bị loại bỏ hoặc chuyển nơi.**

| Nội dung v1.x | Treatment |
|---------------|-----------|
| AC1.1–AC1.15 (§3.1) | Thay bằng AC2.1–AC2.11; mapping tại 11.3(b) |
| BR-W2-01–16 (nghĩa v1.x) | Rebuild; old→new: isolation→BR-W2-01 (mở rộng 3 legs); fail-closed→BR-W2-02/03; predicate WHERE clauses→thiết kế con của BR-W2-01 (FSD/TDD); jwtAuth→§7 NFR; enrich exemption→CARRY (enrich backlog ticket); isolation test→AC2.6/AC2.9; rules AC1.8→LOẠI BỎ (SA4E-478); admin→BR-W2-15; error message→BR-W2-09 + AC2.8; test setup→AC2.6 methodology; audit B-22→BR-W2-14; no partial results→BR-W2-08 + AC2.3; reindex→BR-W2-16 |
| UC-W2-01–05 (v1.x — predicate isolation stories) | Rebuild thành semantic-search stories (§2.2/§2.3); nội dung predicate fold vào UC-W2-02 (AC2.6) |
| Related-ticket rows SA4E-471 / SA4E-473 | Loại khỏi §9 — downstream consumers (Wave 3/5) ngoài Wave 2; vẫn theo dõi theo epic wave map |
| C4/B-20 là entry gate | C4 đóng qua AC2.6 (predicate design là phương án); B-20 xử lý bởi predicate design + isolation test (§1.4) |
| C5/B-21 là entry gate | CARRY → enrich backlog ticket (§1.4) |
| Objectives O1–O5 (v1.x) | Thay bằng O1–O11 suy ra từ AC thật của Jira (§1.1) |
| Success metrics M1–M10 (v1.x) | Thay bằng M1–M7 suy ra từ Jira §DoD (§8) |

### 11.4 Business Acceptance Summary

Wave 2 sẵn sàng sign-off khi:

1. AC2.1–AC2.11 (11/11) có evidence thật và reviewer signatures (§10.1).
2. C4/B-20 đóng qua AC2.6 — predicate isolation giữ trên cả 3 legs và two-project test pass trên cả 2 engines.
3. C5/B-21 được ghi nhận CARRY tại enrich backlog ticket (không phải gate Wave 2; ghi nhận trung thực).
4. Recall trên bộ câu hỏi tiếng Việt paraphrase đạt ngưỡng đã thống nhất (§8 M2, AC2.11).
5. Mô tả tool khớp code 100% (§8 M3, AC2.7); tài liệu kiến trúc cập nhật; memory sync xong (§8 M6/M7).
6. Không có production vector/KB write nào xảy ra và release giữ nguyên 1.56.0.
7. Shared D44 dossier và traceability matrix hoàn tất.

**End of BRD.**


## Addendum — SA4E-459 Wave A: hybrid search setting

Setting `kbRag.hybridSearchEnabled` (backend admin config screen, Configuration → kbRag). Precedence env `KB_HYBRID_SEARCH_ENABLED` (1/true/0/false, locks the key) > admin value > default. Restart: not required. Shipped default: ~~off~~ **superseded by SA4E-461 default-ON addendum below (default is now ON)** — decision record [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), gate evidence in [evidence/hybrid-default-gate.md](evidence/hybrid-default-gate.md).

| ID | Requirement | Acceptance |
|---|---|---|
| BR-W2-A1 | An administrator can turn hybrid KB search on or off from the backend configuration screen, without a restart | Toggle in the kbRag section changes the next mem_search call |
| BR-W2-A2 | Every change is recorded with old value, new value, user and time | Change appears in Recent Changes |
| BR-W2-A3 | When the environment variable is set, the screen shows the value as locked | Toggle disabled, badge 'set by env … (locked)' |


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **11/11 PASS + DoD màn hình PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.hybridSearchEnabled (env KB_HYBRID_SEARCH_ENABLED = 1/true/0/false). Mặc định TẮT (đã được thay thế: từ SA4E-461 mặc định là BẬT — xem addendum cuối tài liệu). Đổi trong Configuration → kbRag, không restart, env thắng và khóa dòng (409 LOCKED_BY_ENV).
- Thay đổi: Wave A: cờ trên màn hình cấu hình (e0508ce6). Wave D: HYBRID_CHUNK_SCHEMA_MISSING khi DB chưa có kho chunk (2af48357); TC-04..06 chạy trên PG schema tách biệt (d4ea1cef).
- Việc production (không tự thực hiện): Quyết định bật cờ trên production (mặc định tắt); production cần migration 010/020 trước khi bật.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.


## Addendum 2026-12-25 — BRD v2.2: hybrid search default ON (SA4E-461)
> Supersedes the "default off" statements in the SA4E-459 Wave A addendum and the 2026-12-24 as-built addendum above. Decision record: [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md). Gate record: `.agents/tasks/sa4e-461/gates.json`. Real-LLM evidence is out of scope of this addendum.

### 1. Business decision and rationale
The setting `kbRag.hybridSearchEnabled` now ships **ON**. The user approved the flip on condition that the isolation, PostgreSQL and degrade gates were green.

| Gate (from gates.json) | Result | Why it matters to the business |
|---|---|---|
| Two users, same project isolation (SQLite + PG) | PASS | Search must not leak entries between users or projects |
| TwoProjectIsolation TC-01..TC-06 | PASS | Tenant isolation holds on all three legs |
| Held-entry exclusion on all legs | PASS | Quarantined entries never reach a caller |
| PG on the isolated UAT schema | PASS | Evidence did not touch production data |
| Embedding failure degrades to lexical-only | PASS | A failing embedder does not break search |
| Wrong-model / wrong-dimension vectors skipped | PASS | No wrong-model similarity scores |
| Legacy/fresh DB without chunk store, flag ON | FAIL, then fixed | Was a refusal envelope; now lexical-only with warning (BR-W2-D2) |

Benefit: users get semantic (BM25 + vector + graph) results without an administrator having to discover and enable the flag. Risk: databases that have not applied the chunk-store migrations. That risk is removed by BR-W2-D2 (degrade, never fail).

### 2. Business requirements
| ID | Requirement | Acceptance |
|---|---|---|
| BR-W2-D1 | With no override, `mem_search` uses hybrid retrieval (default ON). | Fresh install: Configuration → kbRag shows the toggle ON with source "default". `kb-rag-resolver` test asserts the default is `true`. |
| BR-W2-D2 | On a legacy or fresh DB without the chunk store (migrations 010/020), `mem_search` still answers. It returns lexical-only results with an explicit warning, and never a raw driver error or a silent result. | Output starts with `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]` and names `npm run kb:chunk:migrate:apply` and the option to turn the setting off. A warn log `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` is written on every occurrence. |
| BR-W2-D3 | Project isolation, held-entry exclusion and `include_pending` opt-in stay enforced on the degraded path. | Tests in SA4E-331-CrossProjectIsolation, MemSearchScopeAndPending and IncludeWorkerFindings (default-ON cases). |
| BR-W2-D4 | Environment variable `KB_HYBRID_SEARCH_ENABLED` and the admin override keep working. Precedence is env > admin value > default. The env lock is unchanged: PATCH returns 409 `LOCKED_BY_ENV`. | Existing admin.config-kbrag tests unchanged and green. |
| BR-W2-D5 | An operator can turn hybrid search off from the admin screen or by environment, without code change. Off restores the legacy lexical path. | See section 4. |
| BR-W2-D6 | No test is skipped or weakened by the flip. Suites that depended on the legacy path pin the flag OFF explicitly, and each gains a default-ON case. | See section 3. |

### 3. Changed behaviour of the four mem_search suites
| Suite | Change | Reason |
|---|---|---|
| ExplicitZeroResult | UT-EZR-01..04 pinned OFF. New UT-EZR-03d (default, legacy DB: zero-result text plus warning) and UT-EZR-03e (default, hybrid DB: envelope with `results=[]`, `error=null`). | The zero-result shape differs per path. Both are now asserted. |
| MemSearchScopeAndPending | Pending-block tests pinned OFF. New default-ON case: degrade keeps the `include_pending` opt-in and warns. | Hybrid-ready DBs ignore `include_pending` by design. Legacy DBs keep the block. |
| SA4E-331-CrossProjectIsolation | mem_search tests pinned OFF. New default-ON case: degrade is project-isolated both ways, with warning. | Isolation must hold on the degraded path. |
| IncludeWorkerFindings | E-6..E-9 and IM-3 pinned OFF to avoid a real embedder per call. New default-ON case: exclusion and session scoping hold on the degraded path. | Same assertions plus an explicit default case. |

Related contract change: `HybridSearchService.chunk-schema` test no longer expects a refusal envelope. `runHybridSearch` rethrows and `handleSearch` degrades. `kb-rag-resolver` asserts the literal default `true`.

### 4. How an operator turns hybrid search off
| Method | Steps | Effect |
|---|---|---|
| Admin screen | Backend admin → Configuration → kbRag → switch `hybridSearchEnabled` off. | Next `mem_search` uses the legacy path. No restart. Change is in Recent Changes with old value, new value, user and time. |
| Environment | Set `KB_HYBRID_SEARCH_ENABLED=0` (or `false`) and restart the backend. | Env wins, the screen row is locked, PATCH returns 409 `LOCKED_BY_ENV`. |
| Back to default | Reset kbRag in the admin screen, and unset the env variable. | Default ON applies again. |

An operator who sees the legacy-DB warning has two choices: apply the migrations (`npm run kb:chunk:migrate:apply`) or turn the setting off.

### 5. Out of scope
Real-LLM evidence; changing Jira statuses; reranker (SA4E-469) and CRAG defaults (both stay OFF); production migration execution.

![Default-ON search flow](diagrams/hybrid-default-on-search-flow.png)
![Operator control](diagrams/hybrid-flag-operator-control.png)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Default-ON search flow | [hybrid-default-on-search-flow.png](diagrams/hybrid-default-on-search-flow.png) | [hybrid-default-on-search-flow.drawio](diagrams/hybrid-default-on-search-flow.drawio) |
| 2 | Operator control and precedence | [hybrid-flag-operator-control.png](diagrams/hybrid-flag-operator-control.png) | [hybrid-flag-operator-control.drawio](diagrams/hybrid-flag-operator-control.drawio) |

Revision: BRD v2.2, 2026-12-25, BA Agent. Source facts: commits dab57327 and 63b4a3d0 on branch SA4E-445. KB search was unavailable in this session (MCP settings file absent), so SA4E-459 context was read from `documents/SA4E-459` and `documents/SA4E-461` files.
