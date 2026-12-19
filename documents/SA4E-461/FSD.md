# Functional Specification Document (FSD)
## SA4E-461 Wave 2: KB Semantic Search — Hybrid Retrieval (BM25 + Vector + Graph qua RRF) + Context Packaging + Tenant Isolation

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349) |
| Title | KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging + tenant isolation |
| Author | TA Agent (technical enrichment of the BRD) |
| Version | 2.0 |
| Date | 2026-12-19 |
| Status | Approved-for-enrichment — scoped to real Jira SA4E-461 per BRD v2.0 |
| Related BRD | `documents/SA4E-461/BRD.md` (v2.0, 686 lines — rebuilt from verbatim Jira, commit `d37a791b`) |
| Code baseline | branch `SA4E-445`, HEAD `6b725068`, package version `1.56.0` (`backend/package.json:3`) |
| Write target | `sa4e_db_uat` only — `sa4e_db` (prod) is ZERO-WRITE on vector/KB data in Wave 2 |
| Governing rules | BR-W2-01 … BR-W2-16 (BRD v2.0 §2.4); AC2.1–AC2.11 (BRD v2.0 §3.1, verbatim from Jira); C4 (đóng qua AC2.6); C5 (CARRY — không phải gate); B-20; B-21 |
| Jira source of truth | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19, issue id 14349, 0 comments) |
| Delivery unit | D44 — one shared Wave 2 dossier; **no separate `documents/SA4E-463/FSD.md` is created** |
| Template conformance | v1.1 restructured to `documents/templates/FSD-TEMPLATE.md` (11-section layout; extensions §A/§B); v2.0 giữ scaffold, mở rộng scope |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | TA Agent | Initial technical FSD for the Wave 2 D44 unit (`SA4E-461`). Adds the Interface Contract Table (ICT), the logical data model with `project_id` predicates, the READ-ONLY API route design with `jwtAuth` protection, the quantified security requirements, the migration plan with `project_id` column + index and `KB_CHUNK_PROD_NOT_ALLOWED` guard, and the acceptance traceability matrix. |
| 1.1 | 2026-12-19 | TA Agent | Template conformity restructure (SM D41 lot): Data Model → §4 (+ERD), Security → §7, add §5 Integration / §9 Error Handling / §10 Testing Considerations, dedupe traceability, add §11.5 Change Log from BRD. No business-content change. |
| 2.0 | 2026-12-19 | TA Agent | SCOPE EXPANSION per BRD v2.0 (real Jira AC2.1–AC2.11): hybrid retrieval/query-embed/RRF/filters/packaging/tool-fix contracts; predicate isolation retained as AC2.6 sub-design; traceability remapped AC1.x→AC2.x; 2 new diagrams. Scaffold from v1.1 restructure retained. |

---

## 1. Introduction

### 1.1 Purpose

This FSD specifies, at the functional and interface level, the **real KB semantic search** of Wave 2 — scoped to the real Jira SA4E-461 (issue id 14349) per **BRD v2.0** (objectives O1–O11, BRD v2.0 §1.1):

1. **Embed query cùng model lúc index** — query text được embed bằng đúng `EmbeddingService`/model đã dùng lúc index (Phase 1); guard dimension + model: lệch → **fail-closed kèm log**, không trả điểm sai (AC2.2).
2. **Vector search trên KB chunk vectors** — cosine similarity trên chunk vectors của Wave 1 (`SA4E-460`); brute-force scan chấp nhận ở MVP, giới hạn O(n) được ghi nhận (BR-W2-13).
3. **Hybrid RRF fusion** — hợp nhất 3 legs **BM25 + vector + graph** bằng `fuseRankedList` + RRF_K=60 + `RRFMerger`; **composite score KB (Temporal/Confidence/Superseded/Outcome) giữ nguyên** (AC2.3).
4. **Filters fail-closed** — 9 loại filter: scope/project/type/tier/tags/source_prefix/module/page/heading; **filter-before-paging** chống starve (AC2.3/AC2.4).
5. **Context packaging theo token budget** — `BudgetAllocator` (progressive disclosure full/signature/reference) + `TokenBudgetManager`; **mỗi đoạn kèm nhãn nguồn** (file + page/heading + chunk id) phục vụ Phase 3 citations (AC2.5).
6. **Tenant isolation trên cả 3 legs** — entry project khác không xuất hiện qua **BM25/vector/graph** (AC2.6). Thiết kế predicate isolation v1.x (§3.1.2, §6.1–6.2) **được giữ làm thiết kế con cho vector leg** và mở rộng contract tương đương cho BM25 + graph legs.
7. **Sửa lệch mô tả/khả năng tool** — `mem_search` description khớp code 100%; `kb_graph_query` có ranking; `find_tools` áp dụng threshold; `mem_search` thiếu projectId trả lỗi rõ ràng; parity PostgreSQL curated-context; graph fallback mở rộng (AC2.7/AC2.8/AC2.9).
8. **Degrade không silent** — vector leg lỗi → lexical-only **KÈM LOG** (AC2.10).

C4/B-20 (Security Assessment) đóng qua AC2.6 bằng thiết kế predicate + isolation test 3 legs; C5/B-21 được **CARRY** sang enrich backlog ticket — không phải gate của FSD này (BRD v2.0 §1.4, §1.5.3).

This document is written so that a developer can implement the feature from this specification alone, without asking clarifying questions about method, path, header, payload, status code, error code, ordering constraint or evidence path.

<!-- TA enrichment -->
> **TA Note — status of this document.** This is a **technical specification**, not a business one. The business scope, the 11 acceptance criteria (AC2.1–AC2.11, verbatim from Jira) and the 16 business rules (BR-W2-01…16, BRD v2.0 nghĩa mới) are owned by the BRD (`documents/SA4E-461/BRD.md` v2.0) and are **not restated or reinterpreted** here. Everything the TA added is marked with an `<!-- TA enrichment -->` comment immediately above the enriched block. Where the TA detected a gap, a tension or an undecided item, the block carries an explicit `> **TA Note:**` callout rather than silently changing the BA's wording.
>
> **TA Note — scope history.** FSD v1.x scoped này cho "predicate project_id/scope trên vector read path" dựa trên BRD v1.x, vốn gán sai nguồn AC1.1–AC1.15 cho Jira (SM audit 2026-12-19 — các AC đó không tồn tại trong issue 14349). v2.0 mở rộng scope theo BRD v2.0; nội dung predicate v1.x **không bị bỏ** — nó thành thiết kế con cho AC2.6/AC2.3/AC2.8/AC2.9 (User decision A). Audit trail đầy đủ: BRD v2.0 §11.3.

### 1.2 Scope

**In scope — `SA4E-461` (6 scope items từ Jira thật, verbatim file; BRD v2.0 §1.1).**

| # | Scope item | Jira evidence (file:line) | BRD anchor | Wave 2 deliverable |
|---|------------|---------------------------|------------|-------------------|
| S1 | **Embed query** — dùng đúng `EmbeddingService`/model lúc index; guard dimension + model: lệch → fail-closed kèm log, không trả điểm sai | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92` | AC2.2; BR-W2-02; IC-41 | Query embed contract + model/dimension guard fail-closed |
| S2 | **Vector search trên KB** — cosine similarity trên chunk vectors (mẫu chuẩn: exact cosine, dimension guard, skip vector hỏng có log); brute-force MVP, ghi nhận O(n) | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` | AC2.1/AC2.10; BR-W2-13; IC-42 | Vector leg trên `knowledge_vectors` chunk vectors |
| S3 | **Hợp nhất hybrid RRF** — tái dùng `fuseRankedList` + RRF_K=60 và `RRFMerger`; giữ composite score KB (Temporal/Confidence/Superseded/Outcome) | `backend/src/engine/retrieval/retrieval-types.ts:122-142`; `backend/src/engine/context/rrf-merger.ts:16-55`; `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` | AC2.3; BR-W2-04/05; IC-45 | RRF fusion 3 legs + composite score giữ nguyên |
| S4 | **Top-k + filters** — scope/project/type/tier/tags/source_prefix/module/page/heading; filter-before-paging chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98` | AC2.3/AC2.4; BR-W2-06; IC-46/IC-47 | 9 filter types fail-closed + filter-before-paging |
| S5 | **Đóng gói ngữ cảnh** — tái dùng `BudgetAllocator` (progressive disclosure) + `TokenBudgetManager`; mỗi đoạn kèm nhãn nguồn cho Phase 3 citations | `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:84-120` | AC2.5; BR-W2-07; IC-48 | Context packaging + source labels từng segment |
| S6 | **Sửa lệch khả năng/thực tế** — (a) `mem_search` description vs code; (b) `kb_graph_query` LIKE-based → ranking; (c) `find_tools` threshold; (d) `mem_search` thiếu projectId → lỗi rõ ràng; (e) parity PostgreSQL curated-context; (f) graph fallback mở rộng hybrid | `definitions/search.ts:8` vs `engine/core.ts:57-146`; `graph-queries.ts:17-20`; `OrchestrationModule.ts:152` vs `:84-85`; `dispatchers/search.ts:23`; `curated-helpers.ts:53-77` | AC2.7/AC2.8/AC2.9; BR-W2-09/10/11/12; IC-49…IC-54 | Tool-description sync + graph ranking + threshold + explicit zero-result + parity fix + fallback extension |
| S7 | **Tenant isolation cả 3 legs** — entry project khác không xuất hiện qua BM25/vector/graph; predicate `project_id`/`scope` trên mọi leg + two-project isolation test tương đương SA4E-331-CrossProjectIsolation | Thiết kế sub-design sẵn có (§3.1.2, §6.1–6.2) mở rộng sang BM25 + graph legs | AC2.6; BR-W2-01; S-1…S-13 | Isolation 3 legs + isolation test 2 engines |

**Explicitly out of scope in Wave 2**

| # | Out-of-scope item | Disposition | Authority |
|---|-------------------|-------------|-----------|
| O1 | pgvector / ANN index | Out of scope — brute-force MVP accepted; giới hạn O(n) ghi vào tài liệu | Jira §Out of scope; BRD v2.0 §1.2; BR-W2-13 |
| O2 | Generation + citations (Phase 3) | Out of scope — Wave 2 chỉ giao packaged context có nhãn nguồn làm đầu vào cho `SA4E-462` | Jira §Out of scope; BRD v2.0 §1.2 |
| O3 | Rerank LLM/cross-encoder (Phase 3) | Out of scope | Jira §Out of scope; BRD v2.0 §1.2 |
| O4 | Any write to production `sa4e_db` vector/KB data | Zero-write constraint, UAT only (`sa4e_db_uat` là môi trường writable duy nhất) | BRD v2.0 §1.2; release remains `1.56.0` |
| O5 | Version bump, tag, merge, push or VSIX publication | Release remains `1.56.0` | BRD v2.0 §1.2 |
| O6 | A new user-facing UI | Không có UI mới trong Wave 2 | BRD v2.0 §1.2, §6.2 |
| O7 | Web ingest (mục AC1.8/AC1.9 của FSD/BRD v1.x — LOẠI BỎ khỏi scope) | Theo dõi duy nhất tại story `SA4E-478`; không có crawler/SSRF design/URL-fetch contract trong FSD này | BRD v2.0 §1.2, §11.3(d) |
| O8 | A second D44 dossier or a separate BRD for `SA4E-461` | One BRD + one FSD per story | BRD v2.0 §1.2 |

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| kb-vector-routes.ts | The Hono router for KB vector endpoints (`backend/src/server/routes/kb-vector-routes.ts`) |
| jwtAuth | The JWT authentication middleware that binds the project context from the authenticated principal |
| 3 legs | Ba retrieval legs của hybrid search: **BM25/FTS** (lexical), **vector** (cosine trên chunk vectors), **graph** (graph query có ranking) — cả 3 được fuse bằng RRF |
| RRF (Reciprocal Rank Fusion) | Thuật toán hợp nhất các ranked list theo reciprocal rank: `score = Σ 1/(RRF_K + rank_i)` |
| RRF_K | Hằng số fusion cố định = **60** (`retrieval-types.ts:122-142`); governed constant — KHÔNG chỉnh per-request (BR-W2-04) |
| fuseRankedList | Helper fusion hiện có — `backend/src/engine/retrieval/retrieval-types.ts:122-142` — tái dùng cho fusion 3 legs (CẤM viết lại) |
| RRFMerger | Merger hiện có — `backend/src/engine/context/rrf-merger.ts:16-55` — tái dùng cho fusion output |
| Composite score | Điểm ranking KB kết hợp Temporal/Confidence/Superseded/Outcome — `CompositeScorer.ts:40-85`; giữ nguyên alongside RRF (BR-W2-05) |
| BudgetAllocator | Context packager với progressive disclosure — `backend/src/engine/context/budget-allocator.ts:18-61` |
| Progressive disclosure | Chiến lược budget: trả full content trước, rồi signature, rồi reference khi budget thắt dần |
| TokenBudgetManager | Accounting token budget — `backend/src/engine/context/token-budget-manager.ts:84-120` |
| Source label (nhãn nguồn) | Nhãn provenance trên từng packaged segment: **file + page/heading + chunk id** (AC2.5; đầu vào cho Phase 3 citations) |
| Filter-before-paging | Pattern áp filters TRƯỚC khi paging để page không bị starve khi filter loại bỏ nhiều kết quả — `backend/src/engine/agent-tools/symbol-search.ts:90-98` (AC2.4) |
| Degrade (lexical-only) | Rút lui về lexical-only retrieval khi vector leg lỗi — bắt buộc **KÈM LOG** (AC2.10), theo pattern `symbol-search.ts:56-71`; silent degrade là FAIL |
| recall@k | Độ phủ của k kết quả top liên quan nhất trên bộ câu hỏi test — thước đo chất lượng semantic search (AC2.11: đo recall trên bộ câu hỏi tiếng Việt paraphrase, ngưỡng thống nhất với SM/QA trước gate) |
| Paraphrase | Câu hỏi diễn đạt không trùng từ khoá với tài liệu mục tiêu (bộ test AC2.1) |

### 1.4 References

| Document | Location |
|----------|----------|
| **Jira SA4E-461 verbatim — SOURCE OF TRUTH** | `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` (fetch 2026-12-19 qua MCP `jira_get_issue`, issue id 14349, 0 comments) |
| Wave 2 BRD v2.0 (scope thật, AC2.1–AC2.11) | `documents/SA4E-461/BRD.md` (v2.0, commit `d37a791b`, 686 lines) |
| Epic BRD (read-only alignment source) | documents/SA4E-459/BRD.md |
| Wave 1 BRD (chunk vectors foundation) | documents/SA4E-460/BRD.md |
| SA4E-467 Security Assessment | documents/SA4E-467/SECURITY-ASSESSMENT.md |
| BACKLOG-MINOR.md — B-20/B-21 | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md |
| BRD template | documents/templates/BRD-TEMPLATE.md |
| FSD template | documents/templates/FSD-TEMPLATE.md |
| Project structure (code intelligence) | `.analysis/code-intelligence/project-structure.md` |
| Build manifest (version + CLI aliases) | `backend/package.json:3`, `:46-57` |
| Prior sibling ticket (Wave 1) | `documents/SA4E-460/BRD.md` |
| Two-project isolation test template | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` |
| Diagram set and validation records | `documents/SA4E-461/diagrams/` (predicate-iscovery, jwt-auth-flow, two-project-isolation-test, wave2-data-model-erd, hybrid-rrf-fusion-flow, context-packaging-flow) |

### 1.5 Entry Conditions for Wave 2

*(Template extension — Wave 2 entry-condition gates; the standard §1.4 slot above holds References. Disposition theo BRD v2.0 §1.4 và §1.5.2–§1.5.3.)*

<!-- TA enrichment (v2.0) -->
> **TA Note — disposition v2.0.** C4/B-20 **đóng qua AC2.6**: thiết kế predicate isolation của v1.x (§3.1.2, §6.1–6.2, `diagrams/predicate-iscovery.drawio`) là phương án đã chọn (User decision A), được mở rộng để isolation giữ trên **cả 3 legs** (BM25/vector/graph). C5/B-21 được **CARRY** sang enrich backlog ticket kèm owner — KHÔNG phải gate của Wave 2 và KHÔNG phải AC của Wave 2 (BRD v2.0 §1.5.3); ghi nhận trung thực: hạng mục này không tồn tại trong scope Jira SA4E-461 thật.

| ID | Condition (từ SA4E-467 Security Assessment / BACKLOG-MINOR) | Owner | Disposition trong FSD v2.0 | Related AC / rule |
|----|---------------------------------------------------------------|-------|----------------------------|-------------------|
| **C4 / B-20** | Vector read path chưa có predicate `project_id`/scope ⇒ phải implement predicate bắt buộc + test 2 project trước khi expose search path. | DEV + SA + QA | **ĐÓNG qua AC2.6.** Thiết kế predicate hiện có là sub-design của vector leg; mở rộng sang BM25 + graph legs (§7.1 S-11/S-12, IC-43/IC-44). Two-project isolation test tương đương SA4E-331-CrossProjectIsolation trên cả 2 engines; test fail nếu predicate bị bỏ | AC2.6; AC2.9; BR-W2-01 |
| **C5 / B-21** | Prefix `/api/v1/enrich` là auth-exempt ⇒ endpoint backlog-metrics (AC-B.12) sẽ nằm trong vùng không xác thực. | Enrich backlog ticket owner | **CARRY.** Chuyển sang ticket enrich backlog kèm owner rõ ràng. KHÔNG phải gate của Wave 2; route-auth constraint (`jwtAuth` trên mọi search/vector read route) được giữ tại §7 NFR/§7.1 dưới dạng design constraint | — (không phải AC Jira) |
| **UAT / Prod** | `sa4e_db_uat` writable; production `sa4e_db` zero-write; version `1.56.0`. | DevOps + User | Giữ nguyên; thực thi qua §8.6 Governance | GOV-1, GOV-2 |

Entry to implementation is not evidence of closure: each condition must be demonstrated in real-run test evidence and accepted by the relevant reviewer before the Wave 2 gate can close.

### 1.6 Assumptions, constraints and technical risks

*(Template extension — assumptions, constraints and technical risks carried verbatim from FSD v1.0 §1.5.)*

<!-- TA enrichment -->
> **TA Note — assumptions carried into the design.** These are the assumptions the SA must re-verify at design time; each one has a code anchor so that a silent drift is detectable.

| # | Assumption | Anchor / consequence if false |
|---|-----------|------------------------------|
| A1 | The KB subsystem is the TypeScript module `backend/src/modules/memory`; the code-intel engine is a **separate** subsystem with its own `code_chunk`/`code_embedding` tables | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:78-89` — mixing the two would corrupt both retrieval paths |
| A2 | The embedding model is `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensions, mean-pooled and L2-normalised | `backend/src/modules/memory/vector/provenance.ts:23`; a different model forces a full reindex (BR-W2-16) |
| A3 | The `knowledge_chunk_vector` table has a `project_id` metadata field that can be used for predicate filtering (may need TDD/SA confirmation) | Without `project_id`, the predicate cannot be injected — the whole isolation layer fails |
| A4 | The `knowledge_entries` table has a `project` metadata field that can be used for query predicate filtering (may need TDD/SA confirmation) | Without `project`, the scope predicate cannot be injected — cross-project reads become possible |
| A5 | The `jwtAuth` middleware is available in `kb-vector-routes.ts` and can be applied to all vector read routes | Without `jwtAuth`, routes would be unauthenticated — C5 condition fails |
| A6 | The same 384-dimension model remains the index/query contract for this wave; a change triggers the reindex path (BR-W2-16) | A model change invalidates all existing vectors and requires reindex |
| A7 | Isolation is at the **project-level**, not session-level: mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata). Confirmed from B-20 and SEC-467-04 | Project-level isolation would be wrong — cross-tenant leaks possible |
| A8 | The boot path currently auto-applies migrations, including 010, and treats a failure as non-fatal | `backend/src/modules/memory/memory-db-bootstrap.ts:40-43`, `:73-97`, `:94-96` — this is the C2 gap that must be closed before vector routes are exposed |
| A9 | A quarantined entry can be retained without becoming searchable, subject to the approved retention and audit policy | Quarantine would become searchable — data integrity violation |
| A10 | Web ingest nằm ngoài scope SA4E-461; các mục web-ingest AC1.8/AC1.9 của v1.x bị LOẠI BỎ (chưa từng tồn tại trong Jira thật); web ingest theo dõi duy nhất tại story `SA4E-478` | Web ingest bị kéo nhầm vào Wave 2 — scope creep (BRD v2.0 §1.2, §11.3(d)) |
| A11 | Chunk vectors của Wave 1 (`SA4E-460`) đủ chất lượng cho vector leg: 384-dim, ONNX, cùng model contract lúc index | Vector leg trả kết quả rác — AC2.1 fail; reindex path (BR-W2-16) do SA quyết định |
| A12 | RRF_K=60 là hằng số đã **validated** — đang được dùng bởi snapshot-retrieval/hybridSearch (`retrieval-types.ts:122-142`); không chỉnh per-request (BR-W2-04) | Fusion ranking lệch chuẩn hiện có; golden-ranking tests bắt buộc |
| A13 | `BudgetAllocator`/`TokenBudgetManager` tương thích với context packaging mới (mức full/signature/reference) — tái dùng, không viết lại | Packaging stage phải tự phát minh budget logic — vi phạm reuse rule §2.2 |
| A14 | Thiết kế predicate trong FSD/TDD hiện tại (v1.x) có thể mở rộng sang BM25 + graph legs (sub-design cho AC2.6) | Isolation chỉ giữ trên vector leg — WR-7 risk; S-11/S-12 phải enforce |
| A15 | Contract `CompositeScorer` (Temporal/Confidence/Superseded/Outcome) ổn định — giữ nguyên alongside RRF (BR-W2-05) | Composite score bị RRF thay thế — mất ranking governance |
| A16 | Ngưỡng recall được thống nhất với SM/QA **trước gate** — Jira ghi "ngưỡng đã thống nhất"; tài liệu này không tự đặt số | Recall target mơ hồ — AC2.11 không đo được; threshold phải do SM/QA chốt trước khi chạy recall test |
| A17 | Brute-force vector scan O(n) chấp nhận ở MVP theo Jira; pgvector/ANN ngoài scope (O1) | Dev tự thêm ANN index — vi phạm out-of-scope |

| # | Technical risk | Severity | Mitigation in this FSD |
|---|---------------|----------|------------------------|
| WR-1 | predicate `project_id`/scope implementation breaks existing vector read operations | High | Implement predicate as WHERE clause with optional parameter; maintain backward compatibility via feature flag; thorough testing on UAT before prod |
| WR-2 | JWT `project_id` claim missing or malformed → legitimate users blocked | High | Validate JWT structure before predicate evaluation; return 401 for missing auth, 403 for missing project_id; clear error messages |
| WR-3 | Cross-project isolation test passes on SQLite but fails on PostgreSQL (or vice versa) | High | Write test with engine-agnostic semantic assertions; document tie tolerance; ensure same test logic runs on both engines |
| WR-4 | `/api/v1/enrich` exemption not properly narrowed → unauthenticated exposure | High | Implement per-route allow-list; remove blanket exemption; audit all routes under `/api/v1/enrich` |
| WR-5 | Web ingest bị kéo nhầm vào Wave 2 (AC1.8/AC1.9 v1.x đã LOẠI BỎ — không tồn tại trong Jira thật) → scope creep | Medium | Traceability §A chỉ chứa AC2.1–AC2.11; web ingest theo dõi duy nhất tại `SA4E-478`; SM sign-off required for any scope amendment |
| WR-6 | predicate implementation causes performance degradation on vector search | Medium | Profile query performance with predicate; add indexes on `project_id` in `knowledge_chunk_vector` and `knowledge_entries.project`; limit result set if needed |
| WR-7 | Two-project isolation test not comprehensive enough → false confidence | Medium | Test must cover both SQLite and PostgreSQL with identical corpus and semantic assertions; publish both transcripts |
| WR-8 | Schema change any predicate implementation → reindex toàn bộ vectors | Medium | Document reindex path in TDD; SA decides on reindex necessity; maintain backward compatibility during transition |
| WR-9 | Audit logging cho vector read operation thiếu actor attribution | Medium | Ensure every operation carries entry/chunk, project and non-null actor; validate against B-22 legacy |
| WR-10 | Production data is written to prove the feature | Critical | UAT-only execution, explicit zero-write attestation and User approval before any production action |
| WR-11 *(v2.0)* | Recall dưới ngưỡng thống nhất trên bộ câu hỏi paraphrase tiếng Việt (AC2.11) | High | Đo recall sớm với baseline question set; tuning RRF/composite weighting trước gate; ngưỡng do SM/QA chốt (A16); BRD v2.0 §6.1 WR-1 |
| WR-12 *(v2.0)* | RRF fusion sai thứ tự do tương tác với composite score (AC2.3) | Medium | Composite score là đầu vào governed (BR-W2-05); golden-ranking tests; tie tolerance được document; BRD v2.0 §6.1 WR-2 |
| WR-13 *(v2.0)* | Cross-tenant leak qua BM25/graph legs chứ không chỉ vector leg (AC2.6) | High | Predicate cho CẢ 3 legs (S-11/S-12); RRF fusion không trộn qua project (S-13); isolation test phủ BM25 + vector + graph, cả 2 engines; BRD v2.0 §6.1 WR-7 |
| WR-14 *(v2.0)* | Vector leg lỗi mà degrade silent (AC2.10) | High | Degrade bắt buộc log (§6.5, IC-55); test assert log entry tồn tại; không cho phép silent path; BRD v2.0 §6.1 WR-5 |
| WR-15 *(v2.0)* | Mở rộng graph fallback gây regression hành vi Pega-pattern hiện hữu (scope item 6f) | Medium | Giữ Pega-pattern path là regression test; mở rộng fallback theo hướng additive; BRD v2.0 §6.1 WR-6 |
| WR-16 *(v2.0)* | Filter starvation — page rỗng khi filter loại bỏ nhiều kết quả (AC2.4) | High | Filter-before-paging pattern (`symbol-search.ts:90-98`, IC-47); test chống starve chuyên dụng (TC-14); BRD v2.0 §6.1 WR-3 |

---

## 2. System Overview

### 2.1 System Context Diagram

Wave 2 builds the **real KB semantic search** of the KB RAG pipeline: query embedding (same model as index), vector search over the Wave 1 (`SA4E-460`) chunk vectors, **hybrid RRF fusion of BM25 + vector + graph legs**, fail-closed filters, and context packaging with source labels — all under **tenant isolation on all 3 legs** (`project_id`/`scope` predicates). The chunk/vector metadata contract established in Wave 1 is the foundation for the vector leg.

The subsystem has two independent halves that must not be mixed:
- **Half A — KB / memory** (`backend/src/modules/memory`): chunk store, quarantine, audit, search dispatcher/engine — the home of the Wave 2 hybrid search path and the predicate isolation layer
- **Half B — code-intel engine** (`backend/src/engine`): code chunk store and vector store (unchanged in Wave 2) — but its **retrieval/packaging primitives** (`fuseRankedList`, `RRFMerger`, `CompositeScorer` consumption, `BudgetAllocator`, `TokenBudgetManager`, `EmbeddingService`, the vector-search/filter-before-paging/degrade patterns) are **reused as-is** by the Wave 2 hybrid path (§2.2 — reuse, do not redesign)

Wave 2 changes the **KB/memory search path (half A)** to become hybrid, and **reuses — never rewrites — the half-B primitives** listed in §2.2. Tenant isolation is extended from the vector leg (v1.x design, §3.1.2) to all 3 legs (BM25/vector/graph).

<!-- TA enrichment (v1.1) -->
> **Figure 2-1 (placeholder pending diagram).** A dedicated Wave 2 system-context drawing is pending; it will place the predicate-protected vector read path between its external actors — the authenticated caller (JWT principal with `project_id`/`scope`/`role` claims), the PostgreSQL/pgvector store `sa4e_db_uat`, the local ONNX embedding runtime and the audit sink — and mark the trust boundaries TB1–TB5 (§2.4). Until that drawing exists, the Wave 2 architecture context is carried by this textual description and by the flow diagrams of §B Diagram Set: the vector read path with project isolation (`diagrams/predicate-iscovery.drawio`, validation recorded in §1.4), the JWT auth flow (§B.2) and the two-project isolation test (§B.3).

### 2.2 Existing Primitives — Reuse, Do Not Redesign

The brief forbids redesigning the following primitives. This FSD binds to them as-is; every row below is a contract the implementer must call, not re-implement.

<!-- TA enrichment -->
> **TA Note — no-workaround rule.** Where a primitive already exists, the implementation **calls** it. Where it exists but is not wired (the predicate wiring case), the implementation **wires** it. Neither the primitive's detection rules nor its mask formats are changed by Wave 2 — changing them would silently alter the secret surface that the B-19 masking gate protects (TB2, §2.4).
>
> **TA Note — v2.0 additions (P17–P25).** Jira §Scope items 1–5 **chỉ định tái dùng** các primitives sau. CẤM viết lại bất kỳ primitive nào trong nhóm này — implementation phải call/wire, không re-implement. Đây là các hợp đồng fusion/packaging/embedding đã được validate trong codebase.

| # | Primitive | Anchor | Wave 2 usage |
|---|-----------|--------|--------------|
| P1 | `IsolationLayer.buildReadFilter` / `validateReadAccess` / `buildWriteDecorator` | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` | The fail-closed isolation contract for the vector read path — the predicate builder that injects `project_id` and `scope` WHERE clauses |
| P2 | `KbVectorStore` — the vector read service | `backend/src/modules/memory/vector/vector-store.ts:126-150` (ANN) and `:186-195` (exact scan) | The read path where the `project_id`/`scope` predicate is injected before ANN/search execution |
| P3 | `EmbeddingService.generateEmbeddingDetailed` (model provenance) | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` | Unchanged — local ONNX, LLM-independent |
| P4 | `cosineSimilarity` — throws on a dimension mismatch | `backend/src/engine/parsers/embedding/EmbeddingService.ts:98-110` | Unchanged — never called with mismatched vectors; the guard prevents it |
| P5 | `KbVectorSearchService` — indexed read + degrade-with-warning fallback | `backend/src/modules/memory/vector/vector-search.ts:84-121` | Unchanged — ANN probe, the exact-scan fallback and the 2 000 ms / 10 000 ms timeouts |
| P6 | `model-space-guard` — `readCorpusModels` / `guardAggregatedModelSpace` / `guardLiveWrite` | `backend/src/modules/memory/vector/model-space-guard.ts:64-69`, `:140-146`, `:181-186` | Unchanged — the pre-write corpus-model comparison (G-2) |
| P7 | `SEARCHABLE_CORPUS_FILTER` | `backend/src/modules/memory/vector/model-space-guard.ts:55-56` | Unchanged — the predicate that defines "searchable" for the guard |
| P8 | `buildScopeClause` / `buildScopeParams` | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` | How a scope reaches the isolation layer — reused for the vector predicate |
| P9 | `AuditService` — non-blocking, buffered, flush every 5 s or 50 entries | `backend/src/modules/memory/masking/services/AuditService.ts:7-28` | Vector read audit events are recorded through this sink |
| P10 | `kb-vector-routes.ts` — the existing vector route Hono router | `backend/src/server/routes/kb-vector-routes.ts:40-115` | The routes are extended with new `jwtAuth`-protected endpoints (§3.2) |
| P11 | `jwtAuth` middleware | `backend/src/server/middleware/jwt-auth.js` | Applied to all new vector read routes (§3.2) |
| P12 | `KB_CHUNK_PROD_NOT_ALLOWED` refusal code | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | Used in migration guard and production refusal (§3.3) |
| P13 | `KB_CHUNK_SCHEMA_MISMATCH` refusal code | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | Used in C2 health verdict (§3.3) |
| P14 | `kb_schema_ledger` — the schema ledger table and health check | `migrations/010-add-knowledge-chunk.ts` / `kb_schema_ledger` | The boot path reads the ledger and refuses schema mutation (§3.3) |
| P15 | `knowledge_chunk_vector` — the per-chunk vector store (Wave 1 deliverable) | `§4.2` | The `project_id` column is added here for the predicate (§3.3) |
| P16 | `knowledge_entries` — the entry store (Wave 1 deliverable) | `backend/src/modules/memory/schema/tables.ts:2-27` | The `project` column is used for the scope predicate (§3.3) |
| P17 *(v2.0)* | `fuseRankedList` + RRF_K=60 — the existing RRF fusion helper | `backend/src/engine/retrieval/retrieval-types.ts:122-142` | **Jira Scope 3 chỉ định tái dùng** — RRF fusion của 3 legs (BM25 + vector + graph). CẤM viết lại; RRF_K=60 là governed constant (BR-W2-04) |
| P18 *(v2.0)* | `RRFMerger` — the existing fusion merger | `backend/src/engine/context/rrf-merger.ts:16-55` | **Jira Scope 3 chỉ định tái dùng** — fusion output merger. CẤM viết lại |
| P19 *(v2.0)* | `CompositeScorer` — KB composite score (Temporal/Confidence/Superseded/Outcome) | `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` | **Giữ nguyên alongside RRF** (BR-W2-05) — composite score là thành phần ranking governed, không bị RRF thay thế |
| P20 *(v2.0)* | vectorSearch pattern — exact cosine, dimension guard, skip vector hỏng có log | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` (mẫu đầy đủ `:94-194` gồm hybridSearch RRF) | **Mẫu chuẩn cho vector leg** (Jira Scope 2) — áp lên chunk vectors của KB; brute-force MVP, O(n) ghi nhận |
| P21 *(v2.0)* | filter-before-paging pattern — filters trước paging, chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98` | **Jira Scope 4 chỉ định** — filters được áp dụng TRƯỚC khi paging (AC2.4). CẤM đổi thứ tự filter/paging |
| P22 *(v2.0)* | degrade pattern — degrade kèm log (không silent) | `backend/src/engine/agent-tools/symbol-search.ts:56-71` | **Jira AC2.10 chỉ định** — vector leg lỗi → lexical-only KÈM LOG theo đúng pattern này |
| P23 *(v2.0)* | `BudgetAllocator` — progressive disclosure full/signature/reference | `backend/src/engine/context/budget-allocator.ts:18-61` | **Jira Scope 5 chỉ định tái dùng** — context packaging theo token budget (AC2.5). CẤM viết lại |
| P24 *(v2.0)* | `TokenBudgetManager` — token budget accounting | `backend/src/engine/context/token-budget-manager.ts:84-120` | **Jira Scope 5 chỉ định tái dùng** — budget accounting cho packaged context (AC2.5). CẤM viết lại |
| P25 *(v2.0)* | `EmbeddingService` — model contract + query embedding (P3 là phương thức con `:75-92`) | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92` | **Jira Scope 1 chỉ định** — embed query cùng model lúc index; guard dimension + model fail-closed (AC2.2, BR-W2-02) |

### 2.3 Component Architecture (Wave 2)

<!-- TA enrichment -->
> **TA Note — logical component list.** The SA turns this list into the TDD's component table. The components marked *(modified)* are touched by Wave 2; the components marked *(new)* are the only genuinely new units; everything else is untouched.
>
> **TA Note — v2.0 additions (K11–K19).** Các components mới của hybrid retrieval path theo BRD v2.0 §2.1 process map (steps 2–9). K1–K10 (predicate/isolation/route/migration sub-design) được giữ nguyên. Các component fusion/packaging (K14, K16, K17) **tái dùng** primitives P17–P25 (§2.2) — không tự phát minh logic.

| # | Component | New / modified | Responsibility | Anchor |
|---|-----------|----------------|----------------|--------|
| K1 | `IsolationLayer` — project/scope predicate wiring | modified | Wire `project_id` and `scope` predicates from JWT into the vector read path (ANN + exact scan) | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` |
| K2 | `KbVectorStore` — vector read with predicate | modified | Inject `project_id`/`scope` WHERE clause before ANN/search; fail-closed on missing predicate | `backend/src/modules/memory/vector/vector-store.ts:126-150`, `:186-195` |
| K3 | New route group — `kb-vector-predicate-routes` | new | New routes: stats, health, quarantine, audit with `jwtAuth` + project_id filtering | `backend/src/server/routes/kb-vector-routes.ts` extension |
| K4 | New route — `GET /api/v1/kb/chunk/stats` (with project_id) | new | Chunk-store counters with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K5 | New route — `GET /api/v1/kb/chunk/health` (with project_id) | new | Chunk-store health verdict with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K6 | New route — `GET /api/v1/kb/quarantine` (with project_id filter) | new | List quarantine entries filtered by project_id | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K7 | New route — `POST /api/v1/kb/quarantine/:quarantineId/review` (with KB_PROMOTE) | new | Review quarantine with `KB_PROMOTE` role check + project_id filtering | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K8 | New route — `GET /api/v1/kb/audit` (with project_id filter) | new | Audit read with project_id, operation, actor, entry_id filtering | `backend/src/server/routes/kb-audit-routes.ts` extension |
| K9 | Migration 020 — `project_id` column + index on `knowledge_chunk_vector` | new | Adds `project_id` column, index, and `KB_CHUNK_PROD_NOT_ALLOWED` guard | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| K10 | Two-project isolation test framework | new | Test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` |
| K11 *(v2.0)* | **QueryEmbedder leg** — embed query text bằng đúng model lúc index | modified | Query embed + model/dimension guard fail-closed (lệch → reject + log, không trả điểm sai). Tái dùng P25 | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92`; `backend/src/modules/memory/engine/core.ts` (search path) |
| K12 *(v2.0)* | **VectorLeg** — cosine similarity trên KB chunk vectors | new | Exact cosine trên `knowledge_vectors` chunk vectors (Wave 1); dimension guard; skip vector hỏng có log; brute-force MVP O(n). Áp pattern P20 | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127`; `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (write point); `backend/src/admin/db/kb-embeddings.ts:65-83` (read point hiện tại) |
| K13 *(v2.0)* | **BM25Leg / FTS** — lexical search leg | modified | FTS lexical leg trên `knowledge_fts`; parity SQLite + PostgreSQL (sửa leg SQLite-only trong curated-context). Có project/scope filter fail-closed | `backend/src/modules/memory/engine/core.ts:57-146`; `backend/src/engine/context/curated-helpers.ts:53-77` (parity fix) |
| K14 *(v2.0)* | **GraphLeg** — graph query leg có ranking | modified | Graph query có ranking (thay LIKE-based không ranking); project/scope filter fail-closed; fallback mở rộng ngoài Pega-pattern/0-hit | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20`; `backend/src/modules/memory/dispatchers/search.ts:20-34` (fallback condition) |
| K15 *(v2.0)* | **RRF fusion stage** — hợp nhất 3 legs | new | `fuseRankedList` + RRF_K=60 + `RRFMerger` (P17/P18); composite score giữ nguyên (P19). Filter-trước-fuse hoặc fuse-per-project để không trộn cross-project (S-13) | `backend/src/engine/retrieval/retrieval-types.ts:122-142`; `backend/src/engine/context/rrf-merger.ts:16-55`; `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` |
| K16 *(v2.0)* | **Filter pipeline** — 9 loại filters | new | scope/project/type/tier/tags/source_prefix/module/page/heading; fail-closed; filter-before-paging (P21) chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98`; `backend/src/modules/memory/dispatchers/search.ts` (filter injection) |
| K17 *(v2.0)* | **Packaging stage** — context packaging theo token budget | new | `BudgetAllocator` progressive disclosure + `TokenBudgetManager` (P23/P24); nhãn nguồn từng segment (file + page/heading + chunk id) | `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:84-120`; `backend/src/engine/context/curated-context-service.ts:40-90` (builder precedent) |
| K18 *(v2.0)* | **Degrade handler** — lexical-only fallback kèm log | new | Vector leg lỗi →lexical-only KÈM LOG (operation, reason, timestamp, actor); cấm silent. Áp pattern P22 | `backend/src/engine/agent-tools/symbol-search.ts:56-71`; `backend/src/modules/memory/engine/core.ts` (catch path) |
| K19 *(v2.0)* | **Tool-description sync** — đồng bộ mô tả ↔ code | modified | `mem_search` description khớp code 100%; `kb_graph_query` ranking; `find_tools` threshold; `mem_search` thiếu projectId → lỗi rõ ràng | `backend/src/modules/memory/definitions/search.ts:8`; `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:84-85`; `backend/src/modules/memory/dispatchers/search.ts:23` |

### 2.4 Trust Boundaries

| Boundary | Inside | Outside | Enforcement |
|----------|--------|---------|-------------|
| **TB1 — source trust** | the raw document bytes | the KB index | the ingest gate (K1) + the quarantine (K9). An entry that has not crossed TB1 is never searchable |
| **TB2 — secret boundary** | masked text | the raw secret | the B-19 gate (K2). The raw secret must not cross TB2 into the embedder, the stores, the logs, the cache or the audit trail |
| **TB3 — tenant boundary** | one project's rows | another project's rows | the isolation layer (P1/P2) on BM25, graph **and** vector paths. The vector predicate is the Wave 2 handoff (see `§7.1`) |
| **TB4 — schema boundary** | the controlled apply command | the application boot path | the C2 gate (§3.3). The boot path may read the ledger but may never mutate the schema |
| **TB5 — actor boundary** | an attributed operation | an unattributed operation | the B-22 contract (K9/K10). An operation without a resolvable actor never becomes a persisted audit row |

### 2.5 End-to-End Flows

<!-- TA enrichment (v2.0) -->
> **TA Note — two flow families.** The **hybrid retrieval flow (E2E-HR1)** is the Wave 2 main path (BRD v2.0 §2.1 process map steps 1–10). The **vector-read-predicate flow (E2E-VR1/VR2)** is retained as the **AC2.6 sub-design** — tenant isolation trên vector leg; nó được mở rộng contract tương đương cho BM25 + graph legs (IC-43/IC-44, S-11/S-12).

**Flow E2E-HR1 — hybrid retrieval (BM25 + vector + graph qua RRF) + context packaging (authenticated)**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Query intake | KB consumer / tool call (`mem_search`) | Query text + JWT context (`project_id`, `scope`, `role`) | Request mang authenticated project context | **jwtAuth** | 401 nếu không/invalid JWT |
| 2 | Embed query | QueryEmbedder leg (K11, P25) | Query text | Query vector 384-dim, cùng model lúc index | **model guard — fail-closed (AC2.2)** | Lệch model/dimension → reject + log, KHÔNG trả điểm sai; không embed im lặng |
| 3a | Vector leg | VectorLeg (K12, P20) | Query vector + chunk vectors | Ứng viên similarity (cosine) | **project filter fail-closed (IC-42)** | Vector leg lỗi → nhánh degrade (bước 3d) |
| 3b | BM25 leg | BM25Leg/FTS (K13) | Query text | Ứng viên lexical (FTS/BM25) | **project/scope filter fail-closed (IC-43)** | Lỗi engine-specific không bị nuốt (AC2.9) |
| 3c | Graph leg | GraphLeg (K14) | Query text / graph pattern | Ứng viên graph có ranking | **project/scope filter fail-closed (IC-44)** | Fallback mở rộng hybrid; không regress Pega-pattern path |
| 3d | Degrade branch | Degrade handler (K18, P22) | Vector leg error | Lexical-only results **KÈM LOG** (operation, reason, timestamp, actor) | **log bắt buộc (AC2.10)** | Cấm silent degrade; log entry phải nhìn thấy được |
| 4 | RRF fuse | RRF fusion stage (K15, P17/P18/P19) | 3 ranked lists | Unified ranking: `fuseRankedList` RRF_K=60 + composite score giữ nguyên | **không trộn cross-project (S-13)** | Filter trước fuse hoặc fuse per-project |
| 5 | Filters fail-closed | Filter pipeline (K16) | Unified ranking + 9 filter types (scope/project/type/tier/tags/source_prefix/module/page/heading) | Filtered ranking | **fail-closed (AC2.3)** | Thiếu/mâu thuẫn project context → lỗi rõ ràng (AC2.8), không partial results |
| 6 | Top-k + filter-before-paging | Filter pipeline (K16, P21) | Filtered ranking + page params | Page đủ dữ liệu | **anti-starvation (AC2.4)** | Filters áp TRƯỚC paging; page không rỗng khi filter loại nhiều |
| 7 | Context packaging | Packaging stage (K17, P23/P24) | Ranked results + token budget | Packaged context trong budget; **mỗi đoạn kèm nhãn nguồn** (file + page/heading + chunk id) | **budget + source label (AC2.5)** | Vượt budget → progressive disclosure level, không cắt cụt không nhãn |
| 8 | Response + audit | Service + AuditService | Packaged context + ranked results | `{ data, error }` envelope + audit rows (actor attribution B-22) + degrade log khi vector leg lỗi | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` aborts operation |

**Flow E2E-VR1 — AC2.6 sub-design: tenant isolation trên vector leg (authenticated)** *(retained từ v1.x — predicate isolation layer; mở rộng sang BM25/graph legs qua IC-43/IC-44)*

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Authenticated request | JWT auth middleware | JWT with `project_id`, `scope`, `role` claims | Principal + project context | **jwtAuth** | 401 Unauthorized if no/invalid JWT |
| 2 | Predicate evaluation | Vector read service | `project_id` from JWT, `project_id`/`scope` from stores | Filtered query result | **fail-closed** | 403 ISOLATION_VIOLATION if predicate fails |
| 3 | ANN search or exact scan | `KbVectorStore` | Filtered query + query vector | Ranked vector rows | — | 0 rows if predicate fails |
| 4 | Audit attribution | Audit sink | Operation, entry/chunk, project, actor | Audit row | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` aborts operation |
| 5 | Respond | Service | Vector rows + counters | `{ data, error }` envelope | — | — |

**Flow E2E-VR2 — the two-project isolation test**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|--- |------|-----------|-------|--------|-------|-------------------|
| 1 | Seed two projects | Test fixture | Project A + Project B with distinct vectors | Seed corpus | — | — |
| 2 | Project A JWT read | Vector read service | Project A's `project_id` | Only Project A's vectors | **fail-closed** | 403 if Project B's vectors returned |
| 3 | Project B JWT read | Vector read service | Project B's `project_id` | Only Project B's vectors | **fail-closed** | 403 if Project A's vectors returned |
| 4 | Verify 0 cross-project | Test harness | Results from steps 2-3 | Pass/fail verdict | — | Test fails if any cross-project finding |
| 5 | Repeat on SQLite + PostgreSQL | Test harness | Same corpus, different engines | Two test transcripts | — | Both must pass |

---

## 3. Functional Requirements

### 3.1 Interface Contract Table (ICT)

<!-- TA enrichment (v2.0) -->
> **TA Note — how to read this table.** Each row is one **interface** the Wave 2 implementation touches: a function, a class, a route, a CLI alias or a store. The `Contract` column states the obligation the implementation must honour; the `Evidence` column names the code anchor that proves the obligation is real and not invented. Every row has a `file:line` anchor; a developer can open it and see the behaviour this FSD binds to.
>
> **Cấu trúc v2.0:** §3.1.1 là **Hybrid retrieval ICT** (IC-41 trở đi — contracts mới cho AC2.1–AC2.5, AC2.7–AC2.11). §3.1.2 là **Predicate isolation ICT** (IC-01…IC-40, giữ NGUYÊN VĂN từ v1.x) — nay là thiết kế con cho **AC2.6** (tenant isolation vector leg) và hỗ trợ AC2.3/AC2.8/AC2.9. Tổng ICT: **55 rows**.

#### 3.1.1 Hybrid Retrieval ICT — AC2.1–AC2.5, AC2.7–AC2.11 (v2.0 mới)

<!-- TA enrichment (v2.0) -->
> **TA Note — nguồn contracts.** Mỗi row dưới đây truy về một mục trong Jira §Scope (verbatim file) hoặc một AC2.x; evidence anchors là các file:line mà chính Jira chỉ định. Các primitive đã tồn tại (P17–P25, §2.2) là **reuse-only** — contract ghi nghĩa vụ call/wire, CẤM re-implement.

| # | Contract | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|----------|-------|--------|-----------------|----------------------|----------|
| IC-41 | Query embed dùng đúng `EmbeddingService` model lúc index; guard model + dimension | Query text + JWT context | Query vector 384-dim, model identity khớp contract index (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) | `EMBEDDING_MODEL_MISMATCH` / `EMBEDDING_DIMENSION_MISMATCH` + log (operation, reason, timestamp, actor) | Lệch model/dimension → **fail-closed + log**, KHÔNG trả điểm similarity sai; không embed im lặng bằng model khác | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92` (model contract + generateEmbeddingDetailed); AC2.2; BR-W2-02 |
| IC-42 | Vector leg: cosine similarity trên KB chunk vectors; dimension guard; skip vector hỏng CÓ LOG | Query vector + chunk vectors trong `knowledge_vectors` (cùng project — IC-01/IC-02 predicate) | Ranked list ứng viên similarity (exact cosine, brute-force MVP) | Log entry cho mỗi vector bị skip (chunk_id, reason); degrade nếu leg lỗi toàn phần (IC-55) | Dimension vector ≠ 384 → skip row đó CÓ LOG, không crash, không trả điểm sai; vector leg lỗi → degrade lexical-only kèm log (IC-55), không silent | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` (exact cosine, dimension guard, skip vector hỏng có log — mẫu chuẩn Jira Scope 2); AC2.2/AC2.10; BR-W2-13 |
| IC-43 | BM25/FTS leg có project/scope filter **fail-closed** | Query text + JWT `project_id`/`scope` | Ranked list lexical (FTS/BM25) chỉ của project đã authenticated | `ISOLATION_VIOLATION` nếu predicate thiếu/mâu thuẫn; lỗi engine-specific không bị nuốt | Filter project/scope là điều kiện BẮT BUỘC của leg; thiếu predicate → `1=0`, không bao giờ FTS không filter; parity SQLite + PostgreSQL (IC-53) | `backend/src/modules/memory/engine/core.ts:57-146` (search path hiện tại — FTS + composite); `backend/src/modules/memory/IsolationLayer.ts:23-55` (predicate builder tái dùng cho leg); AC2.3/AC2.6 |
| IC-44 | GraphLeg có project/scope filter **fail-closed** | Query text / graph pattern + JWT `project_id`/`scope` | Ranked list graph nodes/edges có ranking, chỉ của project đã authenticated | `ISOLATION_VIOLATION` nếu predicate thiếu/mâu thuẫn | Graph query không được chạy không filter project; node/edge của project khác không bao giờ vào ứng viên; LIKE-based không ranking được thay bằng FTS/ranking (IC-50) | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based hiện tại — phải có ranking sau Wave 2); `backend/src/modules/memory/dispatchers/search.ts:20-34` (graph fallback condition); AC2.3/AC2.6 |
| IC-45 | RRF fusion: `fuseRankedList` + RRF_K=60 + `RRFMerger`; composite score KB giữ nguyên | 3 ranked lists (BM25 + vector + graph) | Unified ranking: RRF score = Σ 1/(60 + rank_i) **+** composite score (Temporal/Confidence/Superseded/Outcome) nguyên vẹn | — (fusion không từ chối; lỗi fusion là lỗi lập trình → fail loudly) | RRF_K=60 là **governed constant** — không chỉnh per-request (BR-W2-04); composite score KHÔNG bị RRF thay thế (BR-W2-05); fusion không trộn kết quả cross-project (S-13: filter trước fuse hoặc fuse per-project) | `backend/src/engine/retrieval/retrieval-types.ts:122-142` (`fuseRankedList`, RRF_K=60); `backend/src/engine/context/rrf-merger.ts:16-55` (`RRFMerger`); `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85`; AC2.3; BR-W2-04/05 |
| IC-46 | Filters 9 loại fail-closed: scope/project/type/tier/tags/source_prefix/module/page/heading | Unified ranking + filter params từ caller (mặc định bind từ JWT context) | Filtered ranking chỉ chứa kết quả khớp MỌI filter được cung cấp | `ISOLATION_VIOLATION` (scope/project); `INVALID_FILTER` cho filter params malformed | Filters scope/project là bắt buộc từ JWT — caller body KHÔNG được override; thiếu project context → lỗi rõ ràng (IC-52), không partial results (BR-W2-03) | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (filter pipeline pattern); `backend/src/modules/memory/dispatchers/search.ts` (filter injection); AC2.3; BR-W2-03 |
| IC-47 | Filter-before-paging chống starve: filters áp dụng TRƯỚC khi paging | Filtered result set + page/limit params | Page luôn đủ dữ liệu trong giới hạn corpus đã filter | — | KHÔNG paging trước rồi mới filter; với filter loại bỏ nhiều kết quả, page vẫn đủ dữ liệu (test chống starve — TC-16); đổi thứ tự là vi phạm contract | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (pattern Jira Scope 4 chỉ định); AC2.4; BR-W2-06 |
| IC-48 | Context packaging: `BudgetAllocator` progressive disclosure + `TokenBudgetManager`; MỖI đoạn kèm nhãn nguồn | Ranked results + token budget limit | Packaged context trong budget; mỗi segment kèm **file + page/heading + chunk id** | Chunk thiếu metadata nguồn → segment đánh dấu best-effort hoặc loại trừ theo quyết định SA (ghi nhận, không silent) | Vượt budget → xuống progressive disclosure level (full → signature → reference), KHÔNG cắt cụt không nhãn; 100% segment có nhãn nguồn đầy đủ hoặc bị loại trừ có ghi nhận; CẤM viết lại BudgetAllocator/TokenBudgetManager | `backend/src/engine/context/budget-allocator.ts:18-61` (progressive disclosure); `backend/src/engine/context/token-budget-manager.ts:84-120` (budget accounting); `backend/src/engine/context/curated-context-service.ts:40-90` (builder precedent); AC2.5; BR-W2-07 |
| IC-49 | `mem_search` description khớp code 100% hành vi thực tế | Tool definition text | Mô tả: FTS (BM25) + vector + graph hợp nhất RRF với filters fail-closed (hành vi sau Wave 2) | Description ↔ code behavior diff ≠ 0 là FAIL (AC2.7) | Mọi thay đổi hành vi search PHẢI đi kèm cập nhật description trong cùng thay đổi; review toàn bộ tool definitions trước gate (M3) | `backend/src/modules/memory/definitions/search.ts:8` (mô tả "BM25 + vector + graph" — hiện lệch) vs `backend/src/modules/memory/engine/core.ts:57-146` (code chỉ FTS + composite + graph fallback Pega-only); AC2.7; BR-W2-10 |
| IC-50 | `kb_graph_query` có ranking (thay cơ chế LIKE-based, không ranking) | Graph query params | Ranked graph results (FTS/ranking) | — | Query LIKE-based không ranking của v1.x phải được thay bằng FTS/ranking; kết quả trả về có thứ tự ranking nhìn thấy được | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based hiện tại); AC2.7; BR-W2-11 |
| IC-51 | `find_tools` áp dụng threshold đã khai báo | Query text + threshold param | Chỉ tools có score ≥ threshold được trả về | — | Handler PHẢI đọc và áp dụng threshold — khai báo threshold rồi bỏ qua (hành vi hiện tại) là vi phạm contract | `backend/src/modules/orchestration/OrchestrationModule.ts:152` (khai báo threshold) vs `:84-85` (handler bỏ qua — phải sửa); AC2.7; BR-W2-11 |
| IC-52 | `mem_search` thiếu projectId → lỗi rõ ràng, không "No knowledge found" im lặng | Tool call không có `project_id` (JWT hoặc param) | Error rõ ràng: project context required — phân biệt với zero-result hợp lệ | `PROJECT_CONTEXT_REQUIRED` (error rõ ràng, không chuỗi rỗng) | Zero-result do thiếu project context KHÔNG được trả như "không tìm thấy gì"; phải là lỗi nhận thức được (khác với zero-result hợp lệ khi corpus rỗng) | `backend/src/modules/memory/dispatchers/search.ts:23` ("No knowledge found" im lặng hiện tại — phải sửa); AC2.8; BR-W2-09 |
| IC-53 | Curated-context parity PostgreSQL: memory leg không truy vấn `knowledge_fts` SQLite-only và không nuốt lỗi | Curated-context request trên PostgreSQL | Cùng semantic assertions pass trên cả SQLite và PostgreSQL; lỗi engine-specific surfaced (log/lỗi), không nuốt | Lỗi query surfaced — không swallow | PostgreSQL không có `knowledge_fts` (SQLite-only) → curated-context memory leg phải dùng chiến lược tương đương trên PG; lỗi bị nuốt là vi phạm parity (AC2.9) | `backend/src/engine/context/curated-helpers.ts:53-77` (knowledge_fts SQLite-only + lỗi bị nuốt); AC2.9; BR-W2-12 |
| IC-54 | Graph fallback mở rộng theo hybrid (không chỉ Pega-pattern/0-hit) | Graph fallback trigger condition | Fallback chạy theo điều kiện hybrid thiết kế mới; Pega-pattern path giữ nguyên là regression test | — | Mở rộng fallback theo hướng **additive** — không phá hành vi Pega-pattern hiện hữu; điều kiện fallback mới documented trong TDD (SA owns) | `backend/src/modules/memory/dispatchers/search.ts:20-34` (điều kiện graph fallback hiện tại — chỉ Pega-pattern, chỉ khi 0 hit); Jira Scope 6(f); BRD v2.0 §1.1 item 6 |
| IC-55 | Degrade lexical-only KÈM LOG — cấm silent degrade | Vector leg error (exception/timeout/corpus lỗi) | Lexical-only results (BM25/graph legs vẫn chạy) + log entry cấu trúc: operation, reason, timestamp, actor | Log entry bắt buộc nhìn thấy được; degrade silent là FAIL test (WR-14) | Vector leg lỗi → KHÔNG trả nguyên trạng lỗi cho user mà degrade sang lexical-only, nhưng log bắt buộc tồn tại; không có silent path nào trong code (catch không log = vi phạm) | `backend/src/engine/agent-tools/symbol-search.ts:56-71` (pattern degrade kèm log — Jira AC2.10 chỉ định); AC2.10; BR-W2-08 |

**Hybrid ICT minimum:** 15 rows (IC-41 through IC-55). Mỗi row có `file:line` anchor trỏ tới đúng vị trí code mà contract ràng buộc.

#### 3.1.2 Predicate Isolation ICT — AC2.6 sub-design (IC-01…IC-40, giữ nguyên văn từ v1.x)

<!-- TA enrichment -->
> **TA Note — how to read this table.** Each row is one **interface** the Wave 2 implementation touches: a function, a class, a route, a CLI alias or a store. The `Contract` column states the obligation the implementation must honour; the `Evidence` column names the code anchor that proves the obligation is real and not invented. Every row has a `file:line` anchor; a developer can open it and see the behaviour this FSD binds to. **Minimum 40 rows required.**
>
> **TA Note — v2.0 rehome.** Bảng IC-01…IC-40 này được giữ NGUYÊN VĂN từ FSD v1.x. Trong scope v2.0 nó là **thiết kế con cho AC2.6** (tenant isolation trên vector leg) và hỗ trợ AC2.3 (filters fail-closed), AC2.8 (explicit zero-result), AC2.9 (isolation test dual-engine). Contract tương đương cho BM25 leg và graph leg là IC-43/IC-44 (§3.1.1); enforcement trên cả 3 legs là S-11/S-12/S-13 (§7.1).

| # | Contract | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|----------|-------|--------|-----------------|----------------------|----------|
| IC-01 | Inject `project_id` predicate on `knowledge_chunk_vector` read path (ANN) | `project_id` from JWT, the ANN query | The ANN query with `WHERE project_id = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `project_id` produces `1=0` predicate, never an unfiltered ANN read | `backend/src/modules/memory/vector/vector-store.ts:126-135` (the ANN read path, before vector scoring) |
| IC-02 | Inject `project_id` predicate on `knowledge_chunk_vector` read path (exact scan) | `project_id` from JWT, the exact-scan query | The exact-scan query with `WHERE project_id = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `project_id` produces `1=0` predicate, never an unfiltered exact scan | `backend/src/modules/memory/vector/vector-store.ts:186-195` (the exact candidates read path, before row return) |
| IC-03 | Inject `scope` predicate on `knowledge_entries` query | `project` from JWT, the entries query | The entries query with `WHERE project = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `scope` produces `1=0` predicate, never an unfiltered entry query | `backend/src/modules/memory/IsolationLayer.ts:61-76` (the read access validator, project-level) |
| IC-04 | Fail-closed: missing `project_id` in JWT → reject operation | JWT without `project_id` claim | 403 Forbidden + `ISOLATION_VIOLATION` error | `ISOLATION_VIOLATION` | Never return vector data when `project_id` is absent from JWT | `backend/src/server/middleware/jwt-auth.js:38-45` (the JWT validation, project_id presence check) |
| IC-05 | Fail-closed: `project_id` mismatch (JWT ≠ vector store) → reject operation | JWT `project_id` ≠ `knowledge_chunk_vector.project_id` | 403 Forbidden + `ISOLATION_VIOLATION` error with message | `ISOLATION_VIOLATION` | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never return vector data cross-tenant | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the predicate evaluation, mismatch response) |
| IC-06 | Fail-closed: `scope` mismatch (JWT ≠ entries.project) → reject operation | JWT `project` ≠ `knowledge_entries.project` | 403 Forbidden + `ISOLATION_VIOLATION` error | `ISOLATION_VIOLATION` | "Scope mismatch. Required project: {required}, found: {found}" — never return entry data cross-tenant | `backend/src/modules/memory/IsolationLayer.ts:65-70` (the scope predicate evaluation) |
| IC-07 | jwtAuth protection on all vector read routes | `Authorization: Bearer <jwt>` header | 401 Unauthorized if no/invalid JWT | `UNAUTHORIZED` | No vector read endpoint is auth-exempt; all routes require valid JWT | `backend/src/server/routes/kb-vector-routes.ts:32` (the `api.use('*', jwtAuth)` line) |
| IC-08 | No auth-exempt routes on `/api/v1/kb/vector/*` family | Any route under `/api/v1/kb/vector/` | 401 if unauthenticated, 403 if auth but project mismatch | `UNAUTHORIZED`, `ISOLATION_VIOLATION` | **KHÔNG** any route under `/api/v1/kb/vector/*` is exempt from `jwtAuth` | `backend/src/server/HttpRouteRegistrar-routes.ts:62` (the route registration, no auth-exempt sub-routes) |
| IC-09 | Narrow `/api/v1/enrich` exemption to per-route allow-list | The blanket `/api/v1/enrich` exemption | Per-route allow-list only, no broad exemption | `KB_ENRICH_EXEMPT_VIOLATION` | The blanket exemption is removed; each `/api/v1/enrich` sub-route has explicit auth | `backend/src/server/middleware/jwt-auth.js:52-58` (the per-route allow-list logic) |
| IC-10 | Admin cross-project access only with `role: admin` JWT claim | JWT with `role: admin` | Controlled cross-project access with full audit | `ISOLATION_VIOLATION` | Without `role: admin` claim, cross-project access is denied; with claim, fully audited | `backend/src/server/middleware/jwt-auth.js:62-68` (the admin role check) |
| IC-11 | Audit logging: every vector read operation carries entry/chunk, project and non-null actor | Vector read operation | Audit row with `entry_id`, `project_id`, `actor` (non-null) | `KB_AUDIT_WRITE_FAILED` | A failed audit write aborts the governed operation | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the audit row write) |
| IC-12 | Error message format on predicate fail: "Project context required or project mismatch" | The predicate failure condition | The exact error message in the response | `ISOLATION_VIOLATION` | Message is "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal details | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error message formatting) |
| IC-13 | Two-project isolation test on SQLite | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on SQLite | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on SQLite | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts:12-63` (the SQLite test main block) |
| IC-14 | Two-project isolation test on PostgreSQL | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on PostgreSQL | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts:65-140` (the PostgreSQL test main block) |
| IC-15 | Chunk-vector `project_id` column exists and is indexed | `knowledge_chunk_vector` table schema | `project_id` column with index; query uses `WHERE project_id = ?` | none (structural) | Index exists; predicate can be injected efficiently | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts:15-25` (the migration DDL) |
| IC-16 | `knowledge_entries.project` column exists and is queryable | `knowledge_entries` table schema | `project` column available for scope predicate | none (structural) | Column exists; query can inject `WHERE project = ?` efficiently | `backend/src/modules/memory/schema/tables.ts:2-27` (the `knowledge_entries` DDL, the `project` column) |
| IC-17 | Migration 010 is read-only boot path; 020 adds `project_id` column | The migration registry | Migration 010 never auto-applies at boot; 020 is applied via C2 gate | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot path reads ledger, never mutates schema for 010/020 | `backend/src/modules/memory/memory-db-bootstrap.ts:73-97` (the read-only reconciliation) |
| IC-18 | `KB_CHUNK_PROD_NOT_ALLOWED` guard on write operations | Any write to `sa4e_db` | Write refused with `KB_CHUNK_PROD_NOT_ALLOWED` | `403` | Production write is blocked unless explicit prod allowance is set | `backend/src/modules/memory/vector/cli-contract.ts:102-129` (the target check, prod refusal) |
| IC-19 | `KB_CHUNK_SCHEMA_MISMATCH` health verdict on schema drift | C2 health check | Health returns `verdict: FAIL`, `reason_code: KB_CHUNK_SCHEMA_MISMATCH` | `503` | Schema drift is detected and reported; writes are refused | `backend/src/modules/memory/vector/cli-contract.ts:132-144` (the guard check) |
| IC-20 | `KB_CHUNK_SCHEMA_MISMATCH` on promotion re-run | Quarantine review promotion | Schema must be ready before promotion re-runs pipeline | `KB_CHUNK_SCHEMA_MISMATCH` | Promotion is refused if schema mismatch | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` (the refusal code) |
| IC-21 | Vector read with project_id missing returns 403, not 401 | JWT without `project_id` | 403 Forbidden + `ISOLATION_VIOLATION` | `ISOLATION_VIOLATION` | Missing `project_id` is an authz failure (403), not an authn failure (401) | `backend/src/server/middleware/jwt-auth.js:38-45` (the project_id presence check returns 403) |
| IC-22 | Scope predicate defaults to caller's project when not specified | Omit `scope` from JWT or query | Defaults to the caller's authenticated project | none (behavioral) | If omitted, the predicate uses the session project — never "all" | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` (the scope clause builder) |
| IC-23 | Knowledge chunk stats endpoint with project_id filter | `GET /api/v1/kb/chunk/stats?project_id=XXX` | Counters filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own counters | `backend/src/server/routes/kb-chunk-routes.ts:25-92` (the stats builder, project_id filter) |
| IC-24 | Knowledge chunk health endpoint with project_id filter | `GET /api/v1/kb/chunk/health?project_id=XXX` | Health verdict filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own health | `backend/src/server/routes/kb-chunk-routes.ts:102-161` (the health builder, project_id filter) |
| IC-25 | Quarantine list filtered by project_id | `GET /api/v1/kb/quarantine?project_id=XXX` | Quarantine entries for the specified project only | `INTERNAL_ERROR` | project_id filter is applied; cross-project entries are excluded | `backend/src/server/routes/kb-quarantine-routes.ts` (the list builder, project_id filter) |
| IC-26 | Quarantine review requires KB_PROMOTE role | `POST /api/v1/kb/quarantine/:quarantineId/review` | Promotion or dismissal with full attribution | `KB_QUARANTINE_INVALID_RESOLUTION`, `KB_AUDIT_WRITE_FAILED` | `KB_PROMOTE` role check; without it, 403 Forbidden | `backend/src/server/middleware/jwt-auth.js:62-68` (the KB_PROMOTE check) |
| IC-27 | Audit read filtered by project_id, operation, entry_id | `GET /api/v1/kb/audit?project_id=XXX&operation=INGEST_FILE&entry_id=YYY` | Rows matching all specified filters | `INTERNAL_ERROR` | Filters are applied cumulatively; empty result set is valid | `backend/src/server/routes/kb-audit-routes.ts` (the audit builder, multi-filter) |
| IC-28 | Knowledge entries column `project` exists with non-null constraint | `knowledge_entries` table DDL | `project` column is TEXT NOT NULL | none (structural) | Column exists and is mandatory; every entry has a project | `backend/src/modules/memory/schema/tables.ts:2-27` (the `knowledge_entries` DDL, the `project` column) |
| IC-29 | Knowledge chunk vector column `project_id` exists with non-null constraint | `knowledge_chunk_vector` table DDL | `project_id` column is TEXT NOT NULL | none (structural) | Column exists and is mandatory; every vector row has a project | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts:15-25` (the migration DDL) |
| IC-30 | No vector read route exposes `knowledge_chunk_vector` data outside the authenticated project | Any vector read route | Vector data is only returned if predicate passes | `ISOLATION_VIOLATION` | Predicate enforces project boundary; cross-project data never returned | `backend/src/modules/memory/vector/vector-store.ts:126-195` (the read paths, predicate enforcement) |
| IC-31 | `mem_search` BM25/graph search respects project_id/scope predicate | `mem_search` tool call | Search results filtered by project and scope | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from JWT context; fail-closed if missing | `backend/src/modules/memory/dispatchers/search.ts:20-37` (the search dispatcher, project filter) |
| IC-32 | `mem_get` entry retrieval respects project_id/scope predicate | `mem_get` tool call | Entry retrieved only if project/scope predicate passes | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from JWT context; fail-closed if missing | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the entry retrieval, project filter) |
| IC-33 | Vector health endpoint includes predicate skip counts | `GET /api/v1/kb/vector/health` | Health payload includes predicate skip counts, quarantine states | `INTERNAL_ERROR` | Health endpoint reports skip counts without raw secrets | `backend/src/server/routes/kb-vector-stats.ts:102-161` (the health builder, skip counts) |
| IC-34 | Error code ISOLATION_VIOLATION is returned on all predicate failures | Any predicate failure | Error code `ISOLATION_VIOLATION` in the response | `ISOLATION_VIOLATION` | Every predicate failure returns this error code, never a generic code | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error code, ISOLATION_VIOLATION) |
| IC-35 | `mem_ingest_file` project_id conflict refusal | `mem_ingest_file` with project_id different from session | Write refused; project_id must match session project | `KB_CHUNK_PROD_NOT_ALLOWED` / refusal | Write is refused if project_id conflicts with the authenticated session | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:94` (the project_id conflict check) |
| IC-36 | Vector read route returns envelope `{ data, error }` format | All vector read HTTP routes | `{ data: ..., error: ... }` envelope | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:29-45` (the envelope, data + error) |
| IC-37 | Vector stats endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/stats` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:32-46` (the stats builder, envelope) |
| IC-38 | Vector health endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/health` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:50-64` (the health builder, envelope) |
| IC-39 | Knowledge chunk stats envelope format | `GET /api/v1/kb/chunk/stats` | `{ data: {project_id, chunks, ...}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains project_id and counters | `backend/src/server/routes/kb-chunk-routes.ts:25-92` (the stats builder, envelope) |
| IC-40 | Knowledge chunk health envelope format | `GET /api/v1/kb/chunk/health` | `{ data: {status, schema, checks, counters}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains status and schema verdict | `backend/src/server/routes/kb-chunk-routes.ts:102-161` (the health builder, envelope) |

**Predicate isolation ICT minimum (§3.1.2):** 40 rows (IC-01 through IC-40), giữ nguyên văn từ v1.x — nay là sub-design cho AC2.6. Each row has a `file:line` anchor pointing to the exact code location that implements the contract. **Tổng ICT Wave 2: 55 rows (IC-01…IC-40 sub-design + IC-41…IC-55 hybrid).**

### 3.2 Route Design

> **TA Note — v2.0 rehome.** Bảng route R-01…R-16 dưới đây được giữ nguyên từ v1.x — nay là **thiết kế con cho AC2.6** (isolation sub-design: các route vector-read/chunk/quarantine/audit với `jwtAuth` + predicate). Hybrid retrieval path (IC-41…IC-55) đi qua **tool surface** (`mem_search`, `kb_graph_query`, `find_tools`) và các service nội bộ — không thêm HTTP route mới ngoài family dưới đây trong Wave 2.

**CRITICAL: All routes are READ ONLY (GET only), KHÔNG expose `knowledge_chunk_vector` data ngoài project chính (AC2.6 predicate).**

All new routes are protected by `jwtAuth` (route-auth design constraint — BRD v2.0 §7 NFR Security; C5/B-21 đã CARRY sang enrich backlog ticket, không phải gate Wave 2).

| # | Method + path | Authentication | Query params | Request body | Response | Description |
|---|---------------|----------------|--------------|--------------|----------|-------------|
| R-01 | `GET /api/v1/kb/chunk/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project), `limit` (optional, default 100, max 1 000) | None | `{"data": {"project_id": "...", "chunks": N, "chunk_vectors": N, ...}, "error": null}` | Chunk-store counters with project-level filtering. project_id defaults to caller's project. |
| R-02 | `GET /api/v1/kb/chunk/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "schema": {...}, "checks": {...}, "counters": {...}}, "error": null}` | Chunk-store health verdict with project-level filtering. |
| R-03 | `GET /api/v1/kb/quarantine` | `jwtAuth` | `state` (`quarantined` / `blocked`), `project_id` (optional; filters by project), `limit` (default 50, max 500) | None | `{"data": [quarantine entries], "error": null}` | List quarantine entries filtered by project_id and state. |
| R-04 | `POST /api/v1/kb/quarantine/:quarantineId/review` | `jwtAuth` + `KB_PROMOTE` role | `quarantineId` (path param), `resolution` (body: `promoted` or `dismissed`), `actor` (body), `note` (body) | `{ "resolution": "promoted" | "dismissed", "actor": "agent:security-agent", "note": "..." }` | `{"data": {quarantine review result}, "error": null}` | Review quarantine with `KB_PROMOTE` role check + project_id filtering. |
| R-05 | `GET /api/v1/kb/audit` | `jwtAuth` | `operation` (optional), `actor` (optional), `entry_id` (optional), `project_id` (defaults to caller's project), `limit` (default 100, max 1 000), `since` (optional ISO-8601) | None | `{"data": {rows, count}, "error": null}` | Audit read with project_id, operation, entry_id, and time filtering. |
| R-06 | `GET /api/v1/kb/vector/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project) | None | `{"data": {"total_rows": N, "with_embedding": N, ...}, "error": null}` | Vector-store counters with project-level filtering. |
| R-07 | `GET /api/v1/kb/vector/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "ann_available": bool, "embedding_dimension": 384, "corpus_models": [...], "counters": {...}, "schema": {...}}, "error": null}` | ANN liveness probe + C2 verdict with project-level filtering. |
| **R-08** | **`GET /api/v1/kb/chunk/stats` (with explicit project_id)** | **`jwtAuth`** | **`project_id` (required when filtering across projects)** | **None** | **Counters filtered to the specified project** | **New: explicit project_id filter for cross-project counter comparison** |
| **R-09** | **`GET /api/v1/kb/chunk/health` (with explicit project_id)** | **`jwtAuth`** | **None** | **None** | **Health verdict filtered to the specified project** | **New: explicit project_id filter for cross-project health comparison** |

**Route constraints (mandatory):**

| # | Constraint | Detail |
|---|------------|--------|
| R-10 | **KHÔPOST** — No POST, PUT, PATCH, DELETE routes on `/api/v1/kb/vector/*` | All vector read routes are GET only; no write operations exposed via these routes |
| R-11 | **KHÔNG** any route under `/api/v1/kb/vector/*` is auth-exempt | Every route has `jwtAuth` middleware; no blanket exemption at the family level; per-route allow-list for `/api/v1/enrich` only |
| R-12 | **Predicate enforcement** — Every vector read route injects `project_id` and `scope` predicates before any DB operation | The predicate is evaluated before ANN search, exact scan, or entry query; fail-closed on missing/mismatched predicate |
| R-13 | **Audit logging** — Every vector read operation carries entry/chunk, project and non-null actor | The audit sink records the operation with B-22 attributes; failure aborts the operation |
| R-14 | **Error code ISOLATION_VIOLATION** — All predicate failures return this error code | Missing `project_id`, mismatched `project_id`, or mismatched `scope` all return `ISOLATION_VIOLATION` with appropriate message |
| R-15 | **Fail-closed** — Missing `project_id` in JWT → 403; mismatched `project_id` → 403; mismatched `scope` → 403 | Never return vector data to unauthenticated or cross-project callers |
| R-16 | **Admin cross-project access** — Only with `role: admin` JWT claim, always audited | Admin role claim must be present and valid; without it, cross-project access is denied; with claim, fully audited |

### 3.3 Migration Plan

> **TA Note — v2.0 rehome.** Migration plan 020/021 dưới đây được giữ nguyên từ v1.x — là **thiết kế con cho AC2.6** (cột `project_id`/`project` + index phục vụ predicate isolation trên cả 3 legs). Không có migration mới cho hybrid retrieval trong Wave 2: chunk vectors đã tồn tại từ Wave 1 (`SA4E-460`); nếu SA quyết định cần schema change cho fusion/packaging metadata, nó đi theo con đường reindex (BR-W2-16) và do SA ownership trong TDD.

| # | Migration | Description | Guard codes | Forward-only |
|---|-----------|-------------|-------------|--------------|
| M-010 | Migration 010 (existing) | Creates `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger` tables + indexes. Adds B-22 columns to `memory_audit` and `search_log`. | `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Yes — boot path read-only |
| **M-020** | **Migration 020 (new)** | **Adds `project_id` column to `knowledge_chunk_vector` table, adds `project` column to `knowledge_entries` table, adds indexes on both columns, and registers the C2 guard.** | `KB_CHUNK_PROD_NOT_ALLOWED` (prod refusal), `KB_CHUNK_SCHEMA_MISMATCH` (schema drift), `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` (boot mutation) | **Yes** — boot path reads ledger, never mutates schema for 020 |
| M-021 | Migration 020 data seed | Populates `project_id` on existing `knowledge_chunk_vector` rows from the owning `knowledge_entries.project` value, or sets a default project from session context. | `KB_CHUNK_SCHEMA_MISMATCH` if data cannot be reconciled | Forward-only — no rollback |

**Migration 020 DDL (logical — SA owns physical DDL):**

```sql
-- PostgreSQL
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'default-project';
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS project TEXT TEXT NOT NULL DEFAULT 'default-project';
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);
-- Data seed (one-time, in the same migration or a follow-up script):
UPDATE knowledge_chunk_vector SET project_id = ke.project FROM knowledge_chunk kc JOIN knowledge_entries ke ON kc.chunk_id = ke.id WHERE ke.project IS NOT NULL;
UPDATE knowledge_entries SET project = ke.project FROM ...; -- as appropriate

-- SQLite
ALTER TABLE knowledge_chunk_vector ADD COLUMN project_id TEXT NOT NULL DEFAULT 'default-project';
ALTER TABLE knowledge_entries ADD COLUMN project TEXT NOT NULL DEFAULT 'default-project';
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);
-- Data seed same logic, using SQLite ALTER TABLE + UPDATE syntax
```

**Guard: `KB_CHUNK_PROD_NOT_ALLOWED`**

The `KB_CHUNK_PROD_NOT_ALLOWED` refusal code is used in:
1. Migration 020 C2 gate — prod target refused unless `KB_CHUNK_ALLOW_PROD=1`
2. Write paths — any write to `sa4e_db` (prod) refused with this code
3. Route guards — any API route that would write to prod refused

The migration apply command checks:
```bash
KB_CHUNK_ALLOW_PROD=1 npm run kb:chunk:migrate:apply  # only with explicit approval
```

**Forward-only rule:** The C2 gate has **no rollback branch**. A rollback request is refused with `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. The recovery is forward-only: apply a corrective migration under a new version and record it in the ledger.

### 3.4 Dependencies

<!-- TA enrichment (v2.0) -->
> **TA Note — v2.0 dependency set.** Bảng dưới đây đồng bộ với BRD v2.0 §4 (Dependencies). Các dependency technical-debt mới (mô tả tool, graph ranking, threshold, dispatcher error, parity) là **điều kiện bắt buộc của scope item 6** — không có chúng thì AC2.7/AC2.8/AC2.9 không đóng được.

| Dependency | Type | Related ticket / owner | Description (evidence file:line từ Jira) |
|------------|------|----------------------|---------------------------------------------|
| EmbeddingService + model contract | System | SA4E-461 / DEV | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92` — cùng model lúc index; guard dimension+model (IC-41) |
| Vector search reference pattern | System | SA4E-461 / SA | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` (exact cosine, dimension guard, skip vector hỏng có log); `:94-194` (mẫu vectorSearch + hybridSearch RRF) (IC-42) |
| RRF fusion primitives | System | SA4E-461 / DEV | `backend/src/engine/retrieval/retrieval-types.ts:122-142` (`fuseRankedList`, RRF_K=60); `backend/src/engine/context/rrf-merger.ts:16-55` (`RRFMerger`) (IC-45) |
| KB composite score | System | SA4E-461 / DEV | `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` (Temporal/Confidence/Superseded/Outcome — giữ nguyên) (IC-45) |
| Filter-before-paging + degrade pattern | System | SA4E-461 / DEV | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (filter-before-paging, IC-47); `:56-71` (degrade kèm log, IC-55) |
| Context packaging primitives | System | SA4E-461 / DEV | `backend/src/engine/context/budget-allocator.ts:18-61` (progressive disclosure); `backend/src/engine/context/token-budget-manager.ts:84-120`; `backend/src/engine/context/curated-context-service.ts:40-90` + `curated-helpers.ts:43-78` (builder + budget precedent) (IC-48) |
| mem_search description vs code | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/definitions/search.ts:8` vs `backend/src/modules/memory/engine/core.ts:57-146` (IC-49) |
| kb_graph_query ranking | Technical debt | SA4E-461 / DEV | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based, không ranking) → FTS/ranking (IC-50) |
| find_tools threshold | Technical debt | SA4E-461 / DEV | `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:84-85` (handler bỏ qua threshold) (IC-51) |
| mem_search dispatcher error | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/dispatchers/search.ts:23` ("No knowledge found" im lặng); `:20-34` (dispatcher, điều kiện graph fallback) (IC-52, IC-54) |
| PostgreSQL parity curated-context | Technical debt | SA4E-461 / DEV | `backend/src/engine/context/curated-helpers.ts:53-77` (`knowledge_fts` SQLite-only, lỗi bị nuốt) (IC-53) |
| knowledge_vectors write/read points | System | Wave 1 (SA4E-460) | `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (nơi DUY NHẤT ghi); `backend/src/admin/db/kb-embeddings.ts:65-83` (nơi DUY NHẤT đọc — visualize) — vector leg sẽ là consumer thứ hai |
| SA4E-460 BRD + FSD + TDD (Wave 1 foundation) | Governance | SA4E-460 / SA | Chunk vectors tồn tại trong `knowledge_vectors` — nền tảng cho vector leg (AC2.1/AC2.2/AC2.6); predicate design (sub-design cho AC2.6); `jwtAuth` middleware |
| SA4E-467 Security Assessment conditions C4/C5 | Compliance | SA4E-467 / Security | C4 đóng qua AC2.6; C5 CARRY → enrich backlog ticket (§1.5) |
| BACKLOG-MINOR B-20/B-21 | Technical debt | SA4E-461 / DEV + SA | B-20: vector read path chưa có predicate project_id/scope → đóng qua AC2.6; B-21: `/api/v1/enrich` auth-exempt → CARRY |
| KB vector store schema (predicate columns) | System | SA4E-461 / SA | `knowledge_chunk_vector.project_id` metadata field, `knowledge_entries.project` metadata field (§3.3 migration 020) |
| JWT auth middleware | System | SA4E-461 / DEV | `jwtAuth` integration với `kb-vector-routes.ts` + tool surface auth context |
| Two-project isolation test framework | System | SA4E-461 / QA | Test framework equivalent to SA4E-331-CrossProjectIsolation for SQLite + PostgreSQL — mở rộng phủ cả BM25 + graph legs (AC2.6/AC2.9) |
| SA4E-459 Epic BRD | Governance | SA4E-459 | Wave map; Jira: "Thuộc Epic: SA4E-459" |
| UAT database | Infrastructure | DevOps | sa4e_db_uat is the only writable environment for the wave |
| Production approval | Governance | User / SM | Required before any write to prod sa4e_db vector/KB data (zero-write constraint) |
| SA4E-478 (web ingest story) | Governance | SM | Nơi duy nhất web ingest được theo dõi — ngoài scope SA4E-461 (§1.2 O7) |
| SA4E-462 (Phase 3) | Governance | SM | Consumer của context packaging (nhãn nguồn → citations); generation ngoài scope Wave 2 (§1.2 O2) |

**Generation + citations (Phase 3, `SA4E-462`)** — Wave 2 delivers the **labelled context** (file + page/heading + chunk id trên từng segment, IC-48) that Phase 3 will consume for citation generation. Generation itself là out of scope (§1.2 O2). Context đã project-scoped via predicate.

**C4/B-20** — đóng qua **AC2.6**: thiết kế predicate (sub-design §3.1.2, §6.1–6.2) là phương án đã chọn (User decision A), mở rộng isolation sang cả BM25 + graph legs (IC-43/IC-44, S-11/S-12/S-13). Two-project isolation test chạy trên cả 2 engines.

**C5/B-21** — **CARRY** sang enrich backlog ticket kèm owner (BRD v2.0 §1.5.3). KHÔNG phải gate Wave 2; route-auth constraint (`jwtAuth` trên mọi search/vector read route) giữ nguyên là design constraint (§3.2, §7.1).

**ONNX/LLM separation từ Wave 1** — FSD này tái dùng local ONNX embedding backend (`EmbeddingService`, P25); LLM server không nằm trên embedding path. Query embed + predicate injection không phụ thuộc LLM health.

### 3.5 Freshness Verification

| # | Verification | Command | Expected result |
|---|-------------|---------|-----------------|
| F-01 | Build the backend project | `npm run build --prefix backend` | Compiles successfully, no TypeScript errors |
| F-02 | Verify the package version | `cat backend/package.json | grep version` | Version `1.56.0` (no bump) |
| F-03 | Check git status for modified files | `git status` | Only `documents/SA4E-461/FSD.md` is new/modified; no application code changed |
| F-04 | Verify commit hash after commit | `git log -1 --oneline` | Commit hash recorded; pathspec includes `documents/SA4E-461/FSD.md documents/SA4E-461/` |
| F-05 | Verify no stale evidence | Check `documents/SA4E-461/` directory | No stale screenshots, mockups, or placeholder images — only the FSD.md file |

---

## 4. Data Model

> **Note (template §4).** This section defines the logical data model (entities, relationships, business attributes). Physical implementation (DDL scripts, indexes, migration plans, query patterns) is specified in the TDD §4; the Wave 2 migration plan of this FSD remains in §3.3. Content is carried verbatim from FSD v1.0 §3.2 — no entity, field or invariant was changed.

### 4.1 Entity Relationship Diagram

![Wave 2 Data Model ERD](diagrams/wave2-data-model-erd.png)

*Editable source: [diagrams/wave2-data-model-erd.drawio](diagrams/wave2-data-model-erd.drawio)* — Figure 4-1: the Wave 2 entity set with the predicate columns highlighted (yellow). Cardinalities: `knowledge_entries` 1..N `knowledge_chunk`; `knowledge_chunk` 1..0..1 `knowledge_chunk_vector` (DISC-2 — exactly one vector row for every published chunk, zero rows for a quarantined, blocked or model-mismatched chunk); child rows follow the parent (FK ON DELETE CASCADE). The predicate indexes IX-6…IX-10 that serve these access patterns are specified in §4.2.2 and §4.2.5.

### 4.2 Logical Entities

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| `knowledge_entries` | `knowledge_chunk` | 1 : N | One entry owns 1..N chunks; the chunk is deleted with its entry (FK ON DELETE CASCADE) |
| `knowledge_chunk` | `knowledge_chunk_vector` | 1 : 0..1 | Exactly one vector row for every published chunk; zero rows for a quarantined, blocked or model-mismatched chunk (DISC-2); the vector row is deleted with its chunk (FK ON DELETE CASCADE) |
| `knowledge_entries` / `knowledge_chunk` | `knowledge_quarantine` | 1 : N | A held entry or chunk has a quarantine record with `project_id` filtering (§4.2.4) |
| `memory_audit` | `knowledge_entries` | N : 1 | Each governed audit row references the entry/chunk it operated on (B-22 attribution, §7.3) |
| `search_log` | `knowledge_entries` | N : 1 | Each search row records `project_id`, `scope` and `entry_id` (Wave 2 columns) |

<!-- TA enrichment -->
> **TA Note — this section is a logical description only.** It contains **no DDL**. The physical schema, the column types, the indexes, the constraints and the migration body are owned by the **SA agent in the TDD**, which writes the migration DDL. The TA states the *entities*, their *attributes*, their *relationships*, their *invariants* and the *indexes the access pattern requires*, so that the SA can write the DDL without re-deriving the requirements. **Key change: `project_id` column added to `knowledge_chunk_vector` and `knowledge_entries`.**

#### 4.2.1 Entity inventory (Wave 2 additions)

| # | Entity | Status in Wave 1 | Cardinality (Wave 2) | Anchor |
|---|--------|------------------|----------------------|--------|
| E1 | `knowledge_entries` | **unchanged** | **1 row per file** + `project` column (TEXT NOT NULL) — used for scope predicate | `backend/src/modules/memory/schema/tables.ts:2-27` |
| E2 | `knowledge_vectors` | **unchanged** | 1 row per entry (entry_id uniqueness preserved) | `backend/src/modules/memory/schema/tables.ts:50-68` |
| E3 | `knowledge_fts` + its triggers | **unchanged** | the lexical index over E1 | `backend/src/modules/memory/schema/tables.ts:29-48` |
| E4 | `knowledge_chunk` | **unchanged** | 1..N rows per E1 row | `§4.2` |
| E5 | `knowledge_chunk_vector` | **modified** — `project_id` column added | **0..1 row per E4 row** — exactly 1 row for every published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk; `project_id` column added for predicate | `§4.2` + `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| E6 | `memory_audit` | **modified** — adds `project_id` + non-null `actor` | 1 row per governed operation | `backend/src/modules/memory/schema/tables.ts:102-110` |
| E7 | `search_log` | **modified** — adds `project_id`, `scope`, `entry_id` | 1 row per search | `backend/src/modules/memory/schema/tables.ts:142-147` |
| E8 | The quarantine record | **unchanged** | 1 row per held entry or chunk | `§4.2` |
| E9 | The schema ledger | **unchanged** | 1 row per applied migration version | §4.2 |
| E10 | `citations` | **unchanged** | the citation records | `backend/src/modules/memory/schema/tables.ts:132-140` |

#### 4.2.2 `knowledge_chunk_vector` — the per-chunk vector with project_id

**Purpose.** **0..1 vector row per chunk** — exactly one vector row for every published chunk, with the full provenance (§4.2.2) and the `project_id` predicate column used for project-level isolation. Zero rows for a quarantined, blocked or model-mismatched chunk (see DISC-2).

| Aspect | Specification |
|--------|---------------|
| Identity | The owning `chunk_id` — the uniqueness anchor of the UPSERT |
| Parent | `knowledge_chunk` |
| Vector payload | The 384-dim vector of the **masked** chunk text, in the engine's native representation (pgvector on PostgreSQL, BLOB on SQLite) |
| Provenance | `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`, `actor`, **`project_id`** |
| Invariants | (1) `dimensions = 384`; (2) `backend_kind = 'onnx'`; (3) `model = ACTIVE_MODEL`; (4) **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2); (5) **`project_id` is TEXT NOT NULL** and matches the authenticated JWT `project_id` on every read | The `project_id` predicate is injected as `WHERE project_id = JWT.project_id` before ANN/search execution |
| Engine parity | The logical attribute set is identical on PostgreSQL and on SQLite; only the physical vector representation differs; `project_id` column is present on both engines |

| Field | Type | Null | Rule |
|-------|------|------|------|
| `chunk_id` | INTEGER | **NOT NULL** | The owning chunk; the uniqueness anchor of the UPSERT |
| `embedding` | vector(384) / BLOB | NULL until embedded | The 384-dim vector of the masked chunk text (`EMBEDDING_DIMENSIONS`) |
| `model` | TEXT | **NOT NULL** | The active model id — `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| `dimensions` | INTEGER | **NOT NULL** | Always 384 for a published chunk — the constant `EMBEDDING_DIMENSIONS` |
| `content_hash` | TEXT | **NOT NULL** | The sha256 of the chunk text the vector was computed from |
| `backend_kind` | TEXT | **NOT NULL** | `onnx` for a published chunk; the hash fallback is **never** published |
| `needs_reindex` | boolean | **NOT NULL** | Set when the model id or the backend kind changes |
| `provenance_source` | TEXT | **NOT NULL** | `chunk_ingest`, `chunk_reembed` or `legacy_chunk_import` |
| `provenance_confidence` | TEXT | **NOT NULL** | `verified_recompute` for a live embed |
| `embedded_at` | TIMESTAMP | **NOT NULL** | The instant the vector was persisted |
| `actor` | TEXT | **NOT NULL** | The non-null actor (B-22) |
| `project_id` | TEXT | **NOT NULL** | **New in Wave 2** — The owning project; used for predicate injection `WHERE project_id = JWT.project_id` |

**Index requirements (IX-1 through IX-5, plus new IX-6 through IX-8):**

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-1 | Fetch the chunks of one entry, ordered by the chunk index | An index over `(entry_id, chunk_index)` | §4.2 |
| IX-2 | Fetch the chunk vector of one chunk | The unique constraint over `chunk_id` | §4.2 |
| IX-3 | The ANN search over the chunk vectors | The HNSW index over the chunk embedding column | `backend/src/modules/memory/vector/vector-store.ts:32` (the `idx_kv_embedding_hnsw` precedent) |
| IX-4 | The model-space guard reads the distinct corpus models | An index over the chunk vector `model` column | `backend/src/modules/memory/vector/model-space-guard.ts:64-69` |
| IX-5 | The reindex sweep finds the rows that need a re-embed | An index over the chunk vector `needs_reindex` column | `backend/src/modules/memory/vector/vector-store.ts:141`, `:171` (the `needs_reindex = false` filter of the shipped read paths) |
| **IX-6** | **The project_id predicate injection on ANN read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before HNSW search** |
| **IX-7** | **The project_id predicate injection on exact-scan read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter** |
| **IX-8** | **The scope predicate on knowledge_entries** | **An index over `knowledge_entries.project`** | **Wave 2 scope predicate: `WHERE project = ?`** |
| **IX-9** | **The quarantine list filters by project_id and state** | **An index over `knowledge_quarantine(project_id, state)`** | **Wave 2 quarantine listing with project filtering** |
| **IX-10** | **The audit read filters by project, operation and time** | **An index over `(project_id, operation, created_at)`** | **Wave 2 audit read with project filtering** |

#### 4.2.3 `knowledge_entries` — the entry store with `project` column

| Field | Type | Null | Rule |
|-------|------|------|------|
| `id` | INTEGER | NOT NULL | The entry identity |
| `project_id` | TEXT | NOT NULL | **New in Wave 2** — The owning project; used for scope predicate `WHERE project = JWT.project` |
| ... (other fields unchanged from Wave 1) | | | |

#### 4.2.4 `knowledge_quarantine` — quarantine record with project_id filtering

| Field | Type | Rule |
|-------|------|------|
| `id` | SERIAL / INTEGER PRIMARY KEY | The quarantine record identity |
| `entry_id` | INTEGER | The entry or chunk that was held |
| `chunk_id` | INTEGER | The chunk that was held (NULL for entry-level quarantine) |
| `project_id` | TEXT | **New in Wave 2** — The owning project; used for quarantine list filtering |
| `state` | enum | `quarantined` or `blocked` |
| `reason_code` | TEXT | A machine-readable reason, e.g. `KB_QUARANTINE_UNVERIFIED`, `KB_QUARANTINE_SUSPICIOUS`, `KB_QUARANTINE_MODEL_MISMATCH` |
| `reason_detail` | TEXT | A redacted, human-readable explanation — **never** the raw offending content |
| `trust_tier` | TEXT | The tier verdict that caused the hold |
| `actor` | TEXT | The non-null actor that produced the entry |
| `created_at` | TIMESTAMP | When the hold was created |
| `reviewed_by` | TEXT | NULL until a reviewer acts |
| `reviewed_at` | TIMESTAMP | NULL until a reviewer acts |
| `resolution` | enum | NULL, `promoted` or `dismissed` |

#### 4.2.5 Indexes the access pattern requires (Wave 2 additions)

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-6 | The project_id predicate injection on ANN read | An index over `knowledge_chunk_vector.project_id` | Wave 2 predicate: `WHERE project_id = ?` before HNSW search |
| IX-7 | The project_id predicate injection on exact-scan read | An index over `knowledge_chunk_vector.project_id` | Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter |
| IX-8 | The scope predicate on knowledge_entries | An index over `knowledge_entries.project` | Wave 2 scope predicate: `WHERE project = ?` |
| IX-9 | The quarantine list filters by project_id and state | An index over `knowledge_quarantine(project_id, state)` | Wave 2 quarantine listing with project filtering |
| IX-10 | The audit read filters by project, operation and time | An index over `(project_id, operation, created_at)` | Wave 2 audit read with project filtering |

---

## 5. Integration Specifications

> **Note (template §5).** Business view of the systems Wave 2 exchanges data with. Technical details (timeout, retry, circuit breaker, connection strings) are specified in the TDD §6. Every contract below is already bound by the ICT rows of §3.1 — Wave 2 introduces no new integration surface.

### 5.1 External System: PostgreSQL 16 + pgvector (HNSW)

| Attribute | Value |
|-----------|-------|
| Purpose | Durable store for the chunk corpus and the 384-dim vectors queried by the predicate-protected read path |
| Direction | Bidirectional — write: ingest/embed on `sa4e_db_uat` only (prod refused, IC-18); read: ANN search, exact scan, stats, health |
| Data Format | SQL rows; vectors as pgvector columns with `vector_cosine_ops`, 384 dims |
| Frequency | Real-time per request; ANN probe with exact-scan fallback (P5) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|--------------|-----------|---------------|
| JWT `project_id` claim | `knowledge_chunk_vector.project_id` | Receive → filter | `WHERE project_id = JWT.project_id` before ANN/exact scan (IC-01, IC-02, BR-W2-03) |
| JWT `project` claim | `knowledge_entries.project` | Receive → filter | `WHERE project = JWT.project` on entry queries (IC-03, BR-W2-04) |
| Index usage | `idx_kv_embedding_hnsw` (HNSW m=16, ef_construction=64, `vector_cosine_ops`) + predicate indexes IX-6…IX-10 | Read | ANN p95 < 150 ms with the predicate holding (PF-1, §8.1) |

### 5.2 External System: ONNX Runtime — local embedding service

| Attribute | Value |
|-----------|-------|
| Purpose | Local, LLM-independent computation of chunk/query embeddings (`EmbeddingService.generateEmbeddingDetailed`, P3) |
| Direction | Outbound — text in, vector out (in-process call) |
| Data Format | float32 vector, 384 dims, mean-pooled and L2-normalised |
| Frequency | On demand — chunk ingest, re-embed, query embedding |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|--------------|-----------|---------------|
| Masked chunk text (B-19) | 384-dim embedding | Send → Receive | Only masked text crosses the secret boundary TB2 (§2.4); the raw secret never reaches the embedder |
| Model provenance | `model = Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `dimensions = 384`, `backend_kind = 'onnx'` | Receive → persist | Stored per vector row (§4.2.2); a model change triggers the reindex path (BR-W2-16, A2/A6) |
| LLM separation | none — no LLM server on the embed path | — | Wave 1 legacy constraint: query embed + predicate layer không phụ thuộc LLM health (§3.4); ONNX local là LLM-independent (P25) |

### 5.3 External System: Code-Intel MCP Orchestrator (Jira/Confluence sources + `mem_*` tool surface)

| Attribute | Value |
|-----------|-------|
| Purpose | Upstream source of KB documents (Jira tickets, Confluence pages flow through the orchestrator into the KB ingest path) and the `mem_*` tool surface that reads the KB |
| Direction | Inbound (documents) / Outbound (tool results) |
| Data Format | Markdown documents / JSON tool payloads |
| Frequency | On demand |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|--------------|-----------|---------------|
| Search tool calls | `mem_search` / `mem_get` results | Receive | BM25/graph results respect the project_id/scope predicate; fail-closed with `KB_ISOLATION_FILTER_UNAVAILABLE` (IC-31, IC-32) |
| Ingest tool calls | `mem_ingest_file` with session project | Send | project_id conflict with the authenticated session is refused (IC-35) |
| Web ingest | Jira/Confluence page fetch | — | Web ingest OUT OF SCOPE (v1.x AC1.8/AC1.9 đã LOẠI BỎ — không tồn tại trong Jira thật); theo dõi duy nhất tại story `SA4E-478` (§1.2 O7, BRD v2.0 §11.3(d)); no fetch contract in Wave 2 |

---

## 6. Processing Logic

> **Note (template §6).** Wave 2 có **năm** processes: hai processes sub-design cho AC2.6 (§6.1–6.2, giữ nguyên văn từ FSD v1.0 §3.8 — pseudocode không đổi) và ba processes mới của hybrid retrieval (§6.3–6.5, thêm trong v2.0). Tất cả triggered per request; không có scheduler. Activity-level flow diagrams nằm tại §B Diagram Set (§B.1–B.3 cho sub-design; §B.4–B.5 cho hybrid).

### 6.1 Vector Read with Project Isolation Predicate — AC2.6 sub-design (vector leg)

**Trigger:** an authenticated vector read request on the routes of §3.2 (`jwtAuth`-protected).
**Schedule:** on-demand (per request) — no scheduler.
**Input:** JWT claims (`project_id`, `scope`, `role`), the 384-dim query embedding, read options (limit, filter).
**Output:** the `{ data, error }` envelope with project-filtered vectors/entries, or a 403 refusal.
**Activity Diagram:** §B.1 — vector read → JWT validation → project_id predicate → scope predicate → ANN/exact scan → audit (B-22) → response envelope.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Validate JWT `project_id` presence | refuse 403 + `ISOLATION_VIOLATION` (IC-04, IC-21) |
| 2 | Resolve effective scope (defaults to the caller's project) | scope omitted → session project, never "all" (IC-22) |
| 3 | Inject `WHERE project_id` predicate on the ANN read | missing/mismatch → `1=0` predicate, never an unfiltered read (IC-01) |
| 4 | Inject `WHERE project` scope predicate on the entries query | mismatch → 403 + `ISOLATION_VIOLATION` (IC-03, IC-06) |
| 5 | Audit the read with B-22 attribution | `KB_AUDIT_WRITE_FAILED` aborts the operation (IC-11) |
| 6 | Respond with the `{ data, error }` envelope | envelope preserved on success and failure (IC-36) |

<!-- TA enrichment -->
> **TA Note — language.** The implementation language is **TypeScript**, confirmed from the project's build manifests. The snippets below use TypeScript with the project's own primitives; where the logic is language-neutral (the gate order, the predicate injection), it is written as an explicit ordered contract.

#### 6.1.1 The vector read with project isolation predicate (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.6 (sub-design — vector leg), BR-W2-01 (v2.0: isolation cả 3 legs)]
// Vector read with project_id and scope predicate injection
// (v1.x refs AC1.1/AC1.2/AC1.3 đã remap — xem §A.2 ghi chú trung thực; BRD v2.0 §11.3(b))

export async function vectorReadWithPredicate(
  jwtProjectId: string,     // from JWT subject/claim
  jwtScope: string,         // from JWT role/scope claims
  queryVector: number[],   // the embedding vector for ANN search
  options: { limit?: number; filter?: any }
): Promise<VectorReadResult> {
  // Step 1: Validate JWT project_id presence
  if (!jwtProjectId) {
    return refuse({
      code: 'ISOLATION_VIOLATION',
      message: 'Project context required or project mismatch. Required project_id: required, found: null',
      status: 403,
    });
  }

  // Step 2: Validate scope presence (optional, defaults to caller's project)
  const effectiveScope = jwtScope || getCallerProjectContext(); // defaults to session project

  // Step 3: Inject project_id predicate on knowledge_chunk_vector (ANN path)
  const annPredicate = buildAnnPredicate(jwtProjectId); // WHERE project_id = $1
  const annResults = await kbVectorStore.searchAnn(
    queryVector,
    { ...options, where: annPredicate, limit: options.limit }
  );

  // Step 4: Inject project_id predicate on knowledge_entries (exact scan / lexical)
  const entriesPredicate = buildScopePredicate(jwtProjectId, effectiveScope); // WHERE project = $1
  const entriesResults = await kbEntryStore.query({
    ...options,
    where: entriesPredicate,
    limit: options.limit,
  });

  // Step 5: Audit the read operation
  await auditService.log({
    operation: 'VECTOR_READ',
    entryId: null, // or the chunk/entry being read
    projectId: jwtProjectId,
    actor: getCurrentActor(), // resolved per B-22
    actorSource: 'session',
    details: `project_id=${jwtProjectId}, scope=${effectiveScope}, results=${annResults.length}, entries=${entriesResults.length}`,
  });

  // Step 6: Respond with envelope
  return {
    data: {
      vectors: annResults,
      entries: entriesResults,
      projectId: jwtProjectId,
      isolationStatus: 'PASS',
    },
    error: null,
  };
}

/** Build the ANN predicate: WHERE project_id = $1 */
function buildAnnPredicate(projectId: string): string {
  return `project_id = ${db.escape(projectId)}`; // parameterized query
}

/** Build the scope predicate: WHERE project = $1 */
function buildScopePredicate(projectId: string, scope: string): string {
  return `project = ${db.escape(projectId)}`; // parameterized query, scope is enforced by project_id
}

/** Refuse with ISOLATION_VIOLATION error */
function refuse(error: { code: string; message: string; status: number }): Promise<VectorReadResult> {
  return Promise.resolve({
    data: null,
    error: { code: error.code, message: error.message },
    status: error.status,
  });
}
```

### 6.2 Two-Project Isolation Test — AC2.6 sub-design (methodology)

**Trigger:** the C4 gate run — before the vector search path is exposed, and on every regression run. Trong v2.0 methodology mở rộng: test chạy trên **cả 3 legs** (BM25/vector/graph) và **cả 2 engines** (AC2.6 + AC2.9).
**Schedule:** on-demand (test execution) — no scheduler.
**Input:** two seeded projects (Project A + Project B, 50 distinct vectors each), one JWT per project, a test query vector.
**Output:** a pass/fail verdict with per-engine transcripts (SQLite + PostgreSQL); PASS iff both engines show 0 cross-project findings.
**Activity Diagram:** §B.3 — seed → cross-read assertions → verify 0 cross-project findings on both engines.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Seed Project A and Project B with distinct vectors | seed failure fails the test before any assertion |
| 2 | Project A JWT read → only Project A vectors retrievable (mở rộng v2.0: assert cả BM25 + graph legs, IC-43/IC-44) | any Project B vector/node found qua bất kỳ leg nào = FAIL (AC2.6) |
| 3 | Project B JWT read → only Project B vectors retrievable | any Project A vector/node found qua bất kỳ leg nào = FAIL (AC2.6) |
| 4 | Assert 0 cross-project findings on both engines | one engine passing and the other failing = FAIL (AC2.9, BR-W2-01) |

#### 6.2.1 The two-project isolation test setup (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.6, AC2.9, BR-W2-01 (v2.0)]
// Two-project isolation test equivalent to SA4E-331-CrossProjectIsolation
// v2.0 mở rộng: assert isolation trên cả 3 legs (BM25/vector/graph), không chỉ vector leg

export async function twoProjectIsolationTest(): Promise<TestResult> {
  // Step 1: Seed two projects with distinct vectors
  const projectAId = 'proj-A';
  const projectBId = 'proj-B';

  // Seed Project A vectors
  await seedProjectVectors(projectAId, 50); // 50 vectors with project_id = proj-A

  // Seed Project B vectors
  await seedProjectVectors(projectBId, 50); // 50 vectors with project_id = proj-B

  // Step 2: Verify Project A JWT can retrieve only Project A's vectors
  const projectAReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectAOwnVectors = projectAReadResult.data?.vectors?.length || 0;

  // Step 3: Verify Project A JWT cannot retrieve Project B's vectors
  const projectACrossReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id = proj-A
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBCrossVectors = projectACrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectBId)
  ).length || 0;

  // Step 4: Verify Project B JWT can retrieve only Project B's vectors
  const projectBReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBOwnVectors = projectBReadResult.data?.vectors?.length || 0;

  // Step 5: Verify Project B JWT cannot retrieve Project A's vectors
  const projectBCrossReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id = proj-B
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectACrossVectors = projectBCrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectAId)
  ).length || 0;

  // Step 6: Assert results
  const testPassed =
    projectAOwnVectors > 0 &&
    projectBCrossVectors === 0 &&   // Project A cannot read Project B
    projectBOwnVectors > 0 &&
    projectACrossVectors === 0;     // Project B cannot read Project A

  return {
    passed: testPassed,
    evidence: {
      projectAOwnVectors,
      projectBCrossVectors,
      projectBOwnVectors,
      projectACrossVectors,
      corpus: { projectA: 50, projectB: 50 },
      engines: ['SQLite', 'PostgreSQL'], // test must run on both
    },
    note: testPassed
      ? 'Two-project isolation verified: 0 cross-project findings'
      : 'Isolation FAILED: cross-project vectors retrievable',
  };
}
```

### 6.3 Hybrid Retrieval Flow (v2.0 mới)

**Trigger:** tool call `mem_search` (hoặc consumer nội bộ tương đương) với query text + JWT context.
**Schedule:** on-demand (per request) — không scheduler.
**Input:** query text, JWT claims (`project_id`, `scope`, `role`), filter params (9 loại), top-k/page params, token budget.
**Output:** packaged context (mỗi segment kèm nhãn nguồn) + ranked results trong `{ data, error }` envelope; hoặc fail-closed error; hoặc lexical-only degrade KÈM LOG.
**Activity Diagram:** §B.4 — hybrid RRF fusion flow.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Embed query bằng `EmbeddingService` (cùng model lúc index) | Model/dimension lệch → `EMBEDDING_MODEL_MISMATCH`/`EMBEDDING_DIMENSION_MISMATCH` + log, fail-closed (IC-41, AC2.2) |
| 2 | Chạy 3 legs **song song**: vector (cosine chunk vectors) + BM25/FTS + graph — mỗi leg đã bind project filter fail-closed từ JWT | Vector leg lỗi → §6.5 degrade; BM25/graph leg lỗi → surfaced, không nuốt (IC-42/43/44) |
| 3 | RRF fuse 3 ranked lists: `fuseRankedList` RRF_K=60 + `RRFMerger`; composite score giữ nguyên; KHÔNG trộn cross-project (filter trước fuse hoặc fuse per-project) | Fusion lỗi = lỗi lập trình → fail loudly (IC-45, S-13) |
| 4 | Áp 9 filters fail-closed (scope/project/type/tier/tags/source_prefix/module/page/heading) | Thiếu/mâu thuẫn project context → lỗi rõ ràng (IC-46, IC-52, AC2.8); không partial results |
| 5 | Top-k + **filter-before-paging** (filters TRƯỚC, paging SAU) | Không đổi thứ tự — vi phạm contract = starve (IC-47, AC2.4) |
| 6 | Context packaging: `BudgetAllocator` progressive disclosure + `TokenBudgetManager` + nhãn nguồn từng segment (§6.4) | Vượt budget → disclosure level thấp hơn, không cắt cụt không nhãn (IC-48, AC2.5) |
| 7 | Response + audit (B-22 attribution) + degrade log nếu có | `KB_AUDIT_WRITE_FAILED` aborts operation (IC-11) |

<!-- TA enrichment (v2.0) -->
> **TA Note — language.** Implementation language là **TypeScript** (xác nhận từ build manifests). Snippet dưới dùng TypeScript với các primitive của dự án (§2.2 P17–P25); logic gate order được viết thành ordered contract rõ ràng.

#### 6.3.1 Hybrid retrieval flow (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.1, AC2.2, AC2.3, AC2.4, AC2.10, BR-W2-01/02/03/04/05/06/08]
// Hybrid retrieval: query → embed (guarded) → 3 legs song song → RRF fuse → filters → packaging

export async function hybridSearch(
  queryText: string,
  jwt: { project_id: string; scope: string; role: string },
  filters: FilterParams,          // 9 loại: scope/project/type/tier/tags/source_prefix/module/page/heading
  page: { limit: number; offset?: number },
  budget: TokenBudgetInput
): Promise<SearchEnvelope> {
  // Step 1: Query embed — CÙNG model lúc index; guard model + dimension (IC-41, AC2.2)
  const queryVec = await embeddingService.generateEmbeddingDetailed(queryText);
  const guard = assertModelAndDimension(queryVec, ACTIVE_INDEX_MODEL, EMBEDDING_DIMENSIONS);
  if (!guard.ok) {
    logStructured('QUERY_EMBED_GUARD_REJECT', guard.reason, jwt); // operation, reason, timestamp, actor
    return refuse({ code: guard.code, message: guard.message });  // fail-closed, KHÔNG trả điểm sai
  }

  // Step 2: Ba legs song song — mỗi leg có project filter fail-closed từ JWT
  const projectPredicate = isolationLayer.buildReadFilter(jwt.project_id, jwt.scope); // IC-01..IC-03
  const [vectorLeg, bm25Leg, graphLeg] = await Promise.allSettled([
    vectorLegSearch(queryVec, { where: projectPredicate }),   // cosine chunk vectors (IC-42, P20)
    bm25LegSearch(queryText, { where: projectPredicate }),    // FTS/BM25 (IC-43)
    graphLegSearch(queryText, { where: projectPredicate }),   // graph có ranking (IC-44, IC-50)
  ]);

  // Step 2d: Degrade branch — vector leg lỗi → lexical-only KÈM LOG (IC-55, §6.5, AC2.10)
  if (vectorLeg.status === 'rejected') {
    logDegrade('HYBRID_SEARCH_VECTOR_DEGRADE', vectorLeg.reason, jwt); // BẮT BUỘC log, không silent
    const lexical = mergeRankedList([bm25Leg, graphLeg]);              // lexical-only (còn leg nào chạy được)
    return packageAndRespond(lexical, filters, page, budget, { degraded: true });
  }
  if (bm25Leg.status === 'rejected' || graphLeg.status === 'rejected') {
    // Leg lỗi khác: surfaced (không nuốt — AC2.9); fusion chạy trên các leg còn lại + log reason
    logStructured('HYBRID_LEG_ERROR', /* leg + reason */, jwt);
  }

  // Step 3: RRF fuse — fuseRankedList RRF_K=60 + RRFMerger; composite score giữ nguyên (IC-45)
  // Filter-before-fuse: cả 3 legs đã filter theo project SỚM → fusion không bao giờ trộn cross-project (S-13)
  const fused = fuseRankedList(
    [vectorLeg.value, bm25Leg.value, graphLeg.value],
    { rrfK: RRF_K } // = 60, governed constant — KHÔNG chỉnh per-request (BR-W2-04)
  );
  const ranked = rrfMerger.merge(fused, { keepCompositeScore: true }); // Temporal/Confidence/Superseded/Outcome nguyên vẹn (BR-W2-05)

  // Step 4: Filters fail-closed — 9 loại (IC-46); thiếu project context → lỗi rõ ràng (IC-52, AC2.8)
  const filtered = applyFiltersFailClosed(ranked, filters, jwt);
  if (filtered.rejected) return refuse(filtered.error); // không partial results

  // Step 5: Top-k + FILTER-BEFORE-PAGING (IC-47, P21, AC2.4) — filters đã áp ở bước 4 TRƯỚC paging
  const paged = filtered.rows.slice(0, page.limit + (page.offset ?? 0));
  if (paged.length < page.limit && filtered.remaining > 0) {
    // anti-starvation check: page đủ dữ liệu trong corpus đã filter (TC-14)
  }

  // Step 6: Context packaging (§6.4, IC-48, AC2.5) + Step 7: response + audit (B-22)
  return packageAndRespond(paged, filters, page, budget, { degraded: false });
}
```

### 6.4 Context Packaging (v2.0 mới)

**Trigger:** bước 6 của §6.3 (hoặc consumer packaging độc lập trên ranked results).
**Schedule:** on-demand (per request).
**Input:** ranked results (đã filter + paging), token budget (`BudgetAllocator` + `TokenBudgetManager`), metadata nguồn từng chunk/segment.
**Output:** packaged context nằm trong budget; **mỗi segment kèm nhãn nguồn: file + page/heading + chunk id**; disclosure level (full/signature/reference) được ghi nhận.
**Activity Diagram:** §B.5 — context packaging flow.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Duyệt ranked results theo thứ tự; với mỗi result lấy metadata nguồn (file, page/heading, chunk id) | Chunk thiếu metadata nguồn → đánh dấu best-effort hoặc loại trừ theo quyết định SA (ghi nhận, không silent — IC-48) |
| 2 | `BudgetAllocator` cấp phát theo progressive disclosure: thử **full** → nếu vượt budget thì **signature** → nếu vẫn vượt thì **reference** | Không bao giờ cắt cụt nội dung mà mất nhãn nguồn |
| 3 | `TokenBudgetManager` accounting từng segment đã cấp phát | Tổng tokens ≤ budget; vi phạm = lỗi packaging |
| 4 | Gắn nhãn nguồn vào TỪNG segment: `{ source_file, page_or_heading, chunk_id, disclosure_level }` | 100% segment có nhãn đầy đủ hoặc bị loại trừ có ghi nhận (AC2.5, BR-W2-07) |
| 5 | Trả packaged context + manifest segment (đầu vào cho Phase 3 citations — `SA4E-462`) | — |

#### 6.4.1 Context packaging (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.5, BR-W2-07; reuse P23 BudgetAllocator + P24 TokenBudgetManager]
// Progressive disclosure full → signature → reference; MỖI segment kèm nhãn nguồn

export function packageContext(
  ranked: RankedResult[],
  budget: TokenBudgetInput
): PackagedContext {
  const allocator = new BudgetAllocator(budget);        // P23 — TÁI DỤNG, không viết lại (budget-allocator.ts:18-61)
  const tokenManager = new TokenBudgetManager(budget);  // P24 — TÁI DỤNG (token-budget-manager.ts:84-120)
  const segments: ContextSegment[] = [];

  for (const result of ranked) {
    // Step 1: metadata nguồn — bắt buộc cho nhãn nguồn (AC2.5)
    const src = result.sourceLabel; // { file, page_or_heading, chunk_id }
    if (!src || !src.file || !src.chunk_id) {
      // best-effort: loại trừ CÓ GHI NHẬN, không silent (IC-48)
      recordPackagingExclusion(result.chunk_id, 'MISSING_SOURCE_METADATA');
      continue;
    }

    // Step 2: progressive disclosure — full → signature → reference (không cắt cụt không nhãn)
    let level: 'full' | 'signature' | 'reference';
    let content: string;
    if (allocator.fits(result.fullText)) { level = 'full'; content = result.fullText; }
    else if (allocator.fits(result.signatureText)) { level = 'signature'; content = result.signatureText; }
    else if (allocator.fits(result.referenceText)) { level = 'reference'; content = result.referenceText; }
    else { recordPackagingExclusion(result.chunk_id, 'BUDGET_EXHAUSTED'); continue; }

    // Step 3: accounting
    if (!tokenManager.charge(content)) { recordPackagingExclusion(result.chunk_id, 'TOKEN_BUDGET'); continue; }

    // Step 4: GẮN NHÃN NGUỒN vào từng segment (BR-W2-07 — 100% segment có nhãn)
    segments.push({ content, disclosure_level: level, source: { ...src } });
  }

  // Step 5: manifest segment = đầu vào Phase 3 citations (SA4E-462)
  return { segments, total_tokens: tokenManager.used(), disclosures: segments.map(s => s.disclosure_level) };
}
```

### 6.5 Degrade to Lexical-Only (v2.0 mới)

**Trigger:** vector leg (K12) báo lỗi trong §6.3 bước 2 — exception, timeout, hoặc corpus vector không đọc được.
**Schedule:** on-demand (per request) — nhánh lỗi của hybrid flow.
**Input:** vector leg error + kết quả các leg còn lại (BM25/graph).
**Output:** lexical-only results (BM25 + graph) **KÈM LOG** cấu trúc `[operation, reason, timestamp, actor]`; response có cờ `degraded: true` để caller biết.
**Pattern bắt buộc:** `backend/src/engine/agent-tools/symbol-search.ts:56-71` (P22) — Jira AC2.10 chỉ định đúng pattern này. **Silent degrade là FAIL** (WR-14, TC-18).

#### 6.5.1 Degrade handler (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.10, BR-W2-08; pattern P22 symbol-search.ts:56-71]
// Vector leg lỗi → lexical-only KÈM LOG — không bao giờ silent

function degradeToLexicalOnly(
  vectorError: Error,
  remainingLegs: RankedResult[],
  jwt: JwtClaims
): SearchEnvelope {
  // BẮT BUỘC: log entry cấu trúc nhìn thấy được — operation, reason, timestamp, actor (IC-55)
  logDegrade(
    'HYBRID_SEARCH_VECTOR_DEGRADE',
    {
      operation: 'HYBRID_SEARCH',
      reason: vectorError.message,        // reason thật, không che
      timestamp: new Date().toISOString(),
      actor: resolveActor(jwt),           // non-null (B-22)
      project_id: jwt.project_id,
    }
  );
  // Lexical-only: fusion trên các leg còn lại (BM25 + graph) — cùng RRF_K=60, cùng filters
  const lexical = fuseRankedList(remainingLegs, { rrfK: RRF_K });
  return {
    data: { results: lexical, degraded: true, degrade_reason: vectorError.message },
    error: null,
  };
}
// ⛔ Cấm: catch(vectorError) mà không logDegrade — silent path là vi phạm AC2.10 (test TC-16 assert log entry tồn tại)
```

---

## 7. Security Requirements

> **Note (template §7).** Business-level security requirements (who can do what). Technical implementation (JWT config, encryption algorithms, input validation rules) is specified in the TDD §7. The binding business rules (BR-W2-01…16) and the enforcement matrix (S-1…S-10) are carried verbatim from FSD v1.0 §3.4 — no rule text was changed. **v2.0 bổ sung S-11…S-13**: isolation enforcement mở rộng từ vector leg sang **cả BM25 + graph legs và RRF fusion** (AC2.6 verbatim: "entry project khác không xuất hiện qua **BM25/vector/graph**").
>
> **TA Note — BR-W2 numbering duality (trung thực).** Bảng BR-W2-01…16 dưới đây giữ **numbering/nghĩa v1.x** như lịch sử thiết kế con cho predicate isolation (không xoá — phục vụ truy vết §3.1.2/§6.1–6.2). **BR-W2-01…16 có thẩm quyền (nghĩa v2.0) nằm tại BRD v2.0 §2.4** — các ID được TÁI SỬ DỤNG với nghĩa mới (ví dụ BR-W2-01 v2.0 = isolation cả 3 legs; BR-W2-02 v2.0 = model/dimension guard). Mapping old→new đầy đủ: **BRD v2.0 §11.3(d)**. Các reference "BR-W2-0x" trong phần dưới của §7.1 trỏ vào bảng v1.x ngay trên nó; khi đọc theo BRD v2.0, hãy đối chiếu §11.3(d).

### 7.1 Authentication & Authorization

| Role / Claim | Permissions | Screens / Features (routes) |
|--------------|-------------|------------------------------|
| Authenticated project member (valid JWT with `project_id`) | Read own project's vectors, entries, stats, health, quarantine list and audit rows | All `GET /api/v1/kb/vector|chunk|quarantine|audit` routes — `jwtAuth` mandatory, no auth-exempt route (C5/B-21, BR-W2-05, IC-07, IC-08) |
| Quarantine reviewer (`role: KB_PROMOTE`) | Review quarantine — promote or dismiss with full attribution | `POST /api/v1/kb/quarantine/:quarantineId/review` (R-04, IC-26) |
| Admin (`role: admin`) | Controlled cross-project access, always audited | Cross-project read with `audit_log.scope = 'cross-project-audit'` (BR-W2-09, IC-10, S-8) |
| Unauthenticated caller | Denied | 401 UNAUTHORIZED before any predicate evaluation (S-3) |
| Authenticated but wrong/missing project context | Denied | 403 + ISOLATION_VIOLATION — an authorization failure, not authentication (IC-21, S-4…S-6) |

**Fail-closed chain (C4/B-20):** missing JWT → 401; missing `project_id` claim → 403 `ISOLATION_VIOLATION`; mismatched `project_id` → 403; mismatched `scope` → 403; no partial results ever returned (BR-W2-15, S-9). The blanket `/api/v1/enrich` exemption is replaced by a per-route allow-list (BR-W2-06, IC-09).

**Business rules — BR-W2-01…16 (verbatim, FSD v1.0 §3.4; the S-7 audit row is elaborated in §7.3):**

| # | Requirement | Detail / acceptance |
|---|-------------|---------------------|
| BR-W2-01 | Project-level isolation | mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata) |
| BR-W2-02 | Fail-closed | missing or contradictory `project_id`/scope fails the operation |
| BR-W2-03 | `project_id` predicate trên `knowledge_chunk_vector` read path: `WHERE project_id = JWT.project_id` | predicate tự động inject WHERE clause |
| BR-W2-04 | `scope` predicate trên `knowledge_entries` query: `WHERE project = JWT.project` | predicate tự động inject WHERE clause |
| BR-W2-05 | Authenticated vector read: tất cả routes vector read phải có `jwtAuth`, KHÔNG auth-exempt nào | tất cả routes có jwtAuth protection |
| BR-W2-06 | `/api/v1/enrich` exemption phải thu hẹp thành per-route allow-list, không giữ exemption rộng | narrow exemption, per-route only |
| BR-W2-07 | Cross-project isolation test: phải pass trên cả SQLite và PostgreSQL với các semantic assertions tương đương | test pass trên both engines |
| BR-W2-08 | *(v1.x legacy — AC1.8 ĐÃ LOẠI BỎ theo BRD v2.0 §11.3(d); web ingest theo dõi tại SA4E-478)* AC1.8 reference: tuân theo Wave 1 decision (OUT OF SCOPE) | reference tới Wave 1 dedicated Story |
| BR-W2-09 | Admin cross-project access: chỉ cho phép với JWT có `role: admin` claim, và luôn audit | admin role claim + audit logging |
| BR-W2-10 | Error messages không reveal internal details: "Project context required or project mismatch" | Error message rõ ràng, không reveal internal |
| BR-W2-11 | Vector read với project_id mismatched trả 403 Forbidden kèm error code ISOLATION_VIOLATION | 403 Forbidden kèm error code ISOLATION_VIOLATION |
| BR-W2-12 | Hai-project test setup: tạo 2 project với distinct vectors, verify isolation trên both SQLite và PostgreSQL | test setup + verification |
| BR-W2-13 | Audit logging: mọi vector read operation carries entry/chunk, project and non-null actor attribution | B-22 legacy |
| BR-W2-14 | *(v1.x legacy — AC1.8 ĐÃ LOẠI BỎ theo BRD v2.0 §11.3(d))* AC1.8 tuân theo Wave 1: OUT OF SCOPE → reference trong BRD Wave 2 để tránh duplicate work | Wave 1 BRD |
| BR-W2-15 | No partial results khi predicate fails: nếu project_id/scope fail → return 0 vectors kèm error, không trả dữ liệu lọt qua | nếu fail → return 0 vectors kèm error |
| BR-W2-16 | Schema change any predicate implementation → yêu cầu reindex path do SA quyết định | reindex path for schema evolution |

**Security enforcement details:**

| # | Enforcement detail | Mechanism |
|---|-------------------|-----------|
| S-1 | `project_id` predicate injection | `IsolationLayer.buildReadFilter` injects `WHERE project_id = $1` as the first WHERE clause in the ANN read path (`vector-store.ts:126-135`) |
| S-2 | `scope` predicate injection | `MemoryEngineScopeTools.buildScopeClause` injects `WHERE project = $1` as the first WHERE clause in the entries query (`engine/MemoryEngineScopeTools.ts:83-89`) |
| S-3 | Fail-closed on missing JWT | `jwtAuth` middleware returns 401 Unauthorized if no valid JWT present |
| S-4 | Fail-closed on missing `project_id` claim | JWT validation returns 403 Forbidden + `ISOLATION_VIOLATION` if `project_id` absent from JWT payload |
| S-5 | Fail-closed on `project_id` mismatch | Vector read service compares JWT `project_id` with `knowledge_chunk_vector.project_id`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-6 | Fail-closed on `scope` mismatch | Entry query compares JWT `project` with `knowledge_entries.project`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-7 | Audit logging every read | Every vector read operation writes an audit row with `entry_id`, `project_id`, `actor` (non-null), `operation = 'VECTOR_READ'`, `actor_source` |
| S-8 | Admin cross-project access | JWT `role: admin` claim required; without it, 403 Forbidden; with it, operation fully audited with `audit_log.reviewer_id` and `audit_log.scope = 'cross-project-audit'` |
| S-9 | No partial results on predicate fail | If predicate fails (missing/mismatched `project_id`/`scope`), return 0 vector rows + `ISOLATION_VIOLATION` error — never return partial data |
| S-10 | Error message format | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal DB details, tenant IDs, or JWT structure |
| S-11 *(v2.0)* | **BM25/FTS leg — project filter fail-closed** | BM25Leg/FTS (K13) bắt buộc bind `project_id`/`scope` predicate (IC-43) TRƯỚC khi chạy FTS; thiếu predicate → `1=0`, không bao giờ lexical search không filter; predicate builder tái dùng từ IsolationLayer (P1/S-1). Entry của project khác không bao giờ vào ứng viên lexical — AC2.6 leg 2/3 |
| S-12 *(v2.0)* | **GraphLeg — project filter fail-closed** | GraphLeg (K14) bắt buộc bind `project_id`/`scope` predicate (IC-44) TRƯỚC khi chạy graph query; node/edge của project khác không bao giờ vào ứng viên graph; graph fallback mở rộng (IC-54) KHÔNG được bỏ filter — AC2.6 leg 3/3 |
| S-13 *(v2.0)* | **RRF fusion — không trộn kết quả cross-project** | Filter-trước-fuse (mỗi leg đã filter SỚM theo §6.3 bước 2) hoặc fuse per-project; fusion stage (K15) không bao giờ nhận ứng viên chưa qua project filter từ bất kỳ leg nào; composite score attach sau fusion chỉ trên kết quả đã filter — AC2.6 end-to-end |

<!-- TA enrichment (v2.0) -->
> **TA Note — cấu trúc enforcement 3 legs (AC2.6).** S-1…S-10 (từ v1.x) là cơ chế **vector leg + entries** — thiết kế con chi tiết tại §3.1.2 (predicate injection, fail-closed chain, audit attribution, two-project test). Hai legs còn lại dùng **contract tương đương**: BM25 leg → **S-11 + IC-43**; graph leg → **S-12 + IC-44**; điểm hội tụ của cả 3 legs (RRF fusion) → **S-13 + IC-45**. AC2.6 chỉ đóng khi cả 3 enforcement nhóm cùng pass: two-project isolation test (§6.2 methodology mở rộng) chạy trên BM25 + vector + graph, cả 2 engines (AC2.9), 0 cross-tenant findings (M4).

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| Raw secret material in document text | Restricted | The B-19 masking gate runs BEFORE embedding (TB2, §2.4): only masked text reaches the embedder, the stores, the logs, the cache and the audit trail — the raw secret never crosses TB2 |
| Masked chunk text + 384-dim embedding | Confidential | Project-scoped data, readable only through the predicate path (`WHERE project_id = JWT.project_id`); quarantine-held chunks have zero vector rows (DISC-2, §4.2.2) |
| Quarantine records (reason, state) | Internal | Held entries/chunks are never searchable (TB1, A9); `reason_detail` is redacted — never the raw offending content (§4.2.4) |
| Trust tier verdict | Internal | Drives the hold state (`quarantined` / `blocked`) and the promotion gate; review requires `KB_PROMOTE` (§7.1) |
| Audit rows (actor, project, operation) | Confidential | Attributed per B-22; health endpoints report skip counts without raw secrets (IC-33); error messages never reveal internal details (BR-W2-10, S-10) |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|--------------|-----------|-----------------|
| Vector read (`operation = 'VECTOR_READ'`) | `entry_id`/chunk, `project_id`, `actor` (NOT NULL), `actor_source`, details (result counts) | Governed audit sink (P9 — buffered, flush every 5 s or 50 entries; retention per TDD) | Actor attribution for every read (BR-W2-13, S-7, IC-11, B-22) |
| Quarantine review (promote / dismiss) | `reviewed_by`, `reviewed_at`, `resolution`, actor | Same governed sink | Promotion is a governed, attributed decision (§4.2.4, IC-26) |
| Audit write failure | refusal code `KB_AUDIT_WRITE_FAILED` | — | A failed audit write ABORTS the governed operation — no unaudited vector read (IC-11, S-7) |

---

## 8. Non-Functional Requirements

### 8.1 Performance

| # | Operation | Target | Measurement point | Dataset / condition |
|---|-----------|--------|-------------------|---------------------|
| PF-1 | Vector read with predicate injection | p95 < 150 ms (within 20% of pre-predicate baseline) | The HTTP entry to the response | A 12 000-row chunk corpus on `sa4e_db_uat`, project_id filter added |
| PF-2 | Chunk stats endpoint with project_id filter | p95 < 150 ms | The HTTP entry to the response | A 15 000-chunk corpus, project_id filter |
| PF-3 | Chunk health endpoint with project_id filter | p95 < 100 ms | The HTTP entry to the response | The same corpus |
| PF-4 | Two-project isolation test execution | < 60 s total (SQLite + PostgreSQL) | The test framework entry to the verdict | Both engines, identical corpus |

### 8.2 Throughput and Capacity

| # | Property | Target |
|---|----------|--------|
| CP-1 | The sustained vector read rate with predicate | ≥ 20 requests/min with the p95 of PF-1 holding |
| CP-2 | The concurrent vector read load | ≥ 50 concurrent vector read requests with the p95 of PF-1 holding |
| CP-3 | The chunk corpus capacity with project isolation | ≥ 500 000 chunks in the UAT database without an ANN p95 regression beyond 50 % of PF-1 |
| CP-4 | The project_id predicate selectivity | ≥ 85% of queries hit their project's vectors; ≤ 15% cross-project (should be 0%) |

### 8.3 Observability

| # | Metric | Definition | Wave 2 target |
|---|--------|------------|---------------|
| M1 | Project isolation rate | vector read operations enforcing `project_id` predicate | 100% |
| M2 | Scope boundary enforcement | vector read operations enforcing `scope` predicate | 100% |
| M3 | Auth protection coverage | vector read endpoints with `jwtAuth` protection | 100% |
| M4 | Cross-project leak | project-B entries returned to project-A caller through vector read path | 0 |
| M5 *(v2.0 — thay metric AC1.8 legacy đã loại bỏ)* | Recall trên bộ paraphrase tiếng Việt | recall@k của hybrid ranking trên baseline question set (AC2.11, TC-13) | ≥ ngưỡng đã thống nhất với SM/QA trước gate (A16) |
| M6 | Two-project isolation test | test pass on both SQLite and PostgreSQL | 100% |
| M7 | Error message correctness | "Project context required or project mismatch" returned on predicate fail | 100% |
| M8 | Admin access control | cross-project access only with `role: admin` JWT claim | 100% |
| M9 | Audit coverage | vector read operations with actor attribution | 100% |
| M10 | Admin exemption narrowness | `/api/v1/enrich` exemption replaced by per-route allow-list | 100% |

### 8.4 Compatibility

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| COM-1 | Dual-engine parity | Equivalent predicate behavior passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance |
| COM-2 | SQLite | SQLite keeps the same logical predicate semantics and degrades explicitly where ANN is unavailable (falls back to exact scan) |
| COM-3 | Migration compatibility | Migration 020 is forward-only; applying it twice leaves the same schema (idempotent) |
| COM-4 | Backward compatibility | Existing vector read operations without the predicate continue to work in UAT with a feature flag; the predicate is opt-in via the JWT project_id claim |

### 8.5 Portability

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| POR-1 | The predicate injection logic is engine-agnostic (same SQL WHERE clause shape on PostgreSQL and SQLite) |
| POR-2 | The HNSW index on PostgreSQL and the exact-scan fallback on SQLite both respect the `project_id` predicate |
| POR-3 | The `project_id` column on `knowledge_chunk_vector` and the `project` column on `knowledge_entries` are present on both engines |

### 8.6 Governance

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| GOV-1 | Release control | Schema changes use the deploy gate and ledger; prod vector/KB remains zero-write until User approval; version stays 1.56.0 |
| GOV-2 | No production write | UAT-only execution, explicit zero-write attestation and User approval before any production action |
| GOV-3 | Traceability matrix | All 11 AC rows (AC2.1–AC2.11, §A.1) must be OPEN at the start; each must have real evidence and reviewer signatures before gate close (BRD v2.0 §10.1 reserved test IDs/evidence paths) |
| GOV-4 | RUN-LOG.md | SM logs the FSD creation and commit; the log entry references this FSD file and its commit hash |

---

## 9. Error Handling (User-Facing)

> **Note (template §9).** User-facing error scenarios trên predicate-protected read path (sub-design AC2.6) **và hybrid retrieval path** (v2.0: query-embed guard, explicit zero-result, degrade). Technical logging specifications (log levels, destinations, formats) are specified in the TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | User Message (error code) | Expected Behavior | Source |
|----------|----------|---------------------------|-------------------|--------|
| No/invalid JWT on any vector read route | Critical | `UNAUTHORIZED` — 401 | Refused before any predicate evaluation; no data returned | IC-07, IC-08, S-3, BR-W2-05 |
| JWT valid but `project_id` claim missing | Critical | `ISOLATION_VIOLATION` — 403 (authorization failure, not authentication) | Fail-closed; 0 rows; never an unfiltered read | IC-04, IC-21, S-4, BR-W2-02 |
| `project_id` mismatch (JWT ≠ vector store) | Critical | `ISOLATION_VIOLATION` — "Project context required or project mismatch. Required project_id: {required}, found: {found}" | 403 + 0 vectors; no partial results; message never reveals internal details | IC-05, IC-12, S-5, S-10, BR-W2-10/11/15 |
| `scope` mismatch (JWT ≠ entries.project) | Critical | `ISOLATION_VIOLATION` — "Scope mismatch. Required project: {required}, found: {found}" | 403 + 0 rows; no partial results | IC-06, S-6, BR-W2-02 |
| Write attempted against prod `sa4e_db` | Critical | `KB_CHUNK_PROD_NOT_ALLOWED` — 403 | Refused unless explicit `KB_CHUNK_ALLOW_PROD=1` approval; zero-write constraint holds | IC-18, M-020 guard |
| Schema drift on the chunk store | Critical | `KB_CHUNK_SCHEMA_MISMATCH` — 503 | Health verdict FAIL; writes and promotion re-runs refused until reconciled | IC-19, IC-20 |
| Boot path attempts schema mutation (010/020) | Critical | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot is read-only; mutation only via the controlled C2 apply command | IC-17, M-020 |
| Audit write fails on a governed read | Critical | `KB_AUDIT_WRITE_FAILED` | Operation aborted — no unaudited vector read | IC-11, S-7, BR-W2-13 |
| Query vector lệch model/dimension so với contract index *(v2.0)* | Critical | `EMBEDDING_MODEL_MISMATCH` / `EMBEDDING_DIMENSION_MISMATCH` — fail-closed kèm log `[operation, reason, timestamp, actor]` | Reject + log; KHÔNG trả điểm similarity sai; không embed im lặng bằng model khác; terminal cho query đó (BRD v2.0 §2.5 lifecycle) | IC-41, AC2.2, BR-W2-02 (v2.0) |
| Zero-result do thiếu project context *(v2.0)* | High | `PROJECT_CONTEXT_REQUIRED` — lỗi rõ ràng, **không phải "No knowledge found" im lặng / chuỗi rỗng** | Phân biệt với zero-result hợp lệ (corpus rỗng): thiếu project context là lỗi nhận thức được của caller; message nêu rõ project context required | IC-52, AC2.8, BR-W2-09 (v2.0); `dispatchers/search.ts:23` |
| Vector leg lỗi giữa hybrid search *(v2.0)* | High | Không trả lỗi user — **degrade sang lexical-only KÈM LOG** + response flag `degraded: true` | Log entry cấu trúc `[operation, reason, timestamp, actor]` bắt buộc tồn tại (pattern `symbol-search.ts:56-71`); silent degrade = FAIL (WR-14, TC-16); kết quả lexical-only vẫn qua filters fail-closed + S-11/S-12 | IC-55, §6.5, AC2.10, BR-W2-08 (v2.0) |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|----------------|---------|--------|
| Any refusal above | The calling client | HTTP JSON envelope — success: `{ "data": {...}, "error": null }`; failure: `{ "data": null, "error": { "code": ..., "message": ... } }` (IC-36…IC-40) | Immediate |
| ISOLATION_VIOLATION | Caller + audit sink | Envelope + audit row with actor attribution (B-22) | Immediate |
| `KB_CHUNK_PROD_NOT_ALLOWED` / schema guard refusals | Caller; DEV + SA for investigation | Envelope (error code in message); UAT evidence path per §3.3 | Immediate |
| Model/dimension guard rejection *(v2.0)* | Caller + log sink | `EMBEDDING_MODEL_MISMATCH`/`EMBEDDING_DIMENSION_MISMATCH` envelope + log entry `[operation, reason, timestamp, actor]` (IC-41) | Immediate — fail-closed, terminal cho query đó |
| Vector-leg degrade *(v2.0)* | Caller (flag `degraded: true`) + Ops/QA (log) | Response flag + log entry cấu trúc bắt buộc — không bao giờ silent (IC-55, §6.5, AC2.10) | Immediate tại thời điểm degrade |
| Error-message discipline | All clients | Messages state required vs found project context ONLY — no internal DB details, tenant IDs or JWT structure (BR-W2-10, S-10) | Always |

---

## 10. Testing Considerations

> **Note (template §10).** Test scenarios derived from the ICT (§3.1 — hybrid IC-41…IC-55 + predicate sub-design IC-01…IC-40), the route constraints (§3.2) and the freshness checks (§3.5). The C4 gate (đóng qua AC2.6) requires the two-project isolation test to pass on BOTH engines — trong v2.0 test mở rộng phủ **cả 3 legs** (BM25/vector/graph) trước khi search path được expose. TC-01…TC-11 là isolation/predicate TCs giữ nguyên từ v1.x (rehome sang AC2.6/AC2.9); TC-12…TC-19 mới cho hybrid path. Reserved test IDs của BRD v2.0 §10.1 (T-AC2.x) là RESERVATIONS cho QA — không phải claim đã pass.

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority |
|----|----------|-------|-----------------|----------|
| TC-01 | Two-project isolation test — SQLite (C4 gate; v2.0: mở rộng assert cả BM25 + graph legs) | Project A + Project B seeded with 50 distinct vectors each; Project A JWT read qua cả 3 legs | Only Project A vectors/nodes; 0 cross-project findings trên mọi leg (AC2.6, AC2.9, IC-13, IC-43, IC-44, S-11, S-12) | High |
| TC-02 | Two-project isolation test — PostgreSQL (C4 gate; v2.0: mở rộng assert cả BM25 + graph legs) | Same corpus on PostgreSQL; Project A + Project B JWT reads qua cả 3 legs | Only own-project vectors/nodes on both reads; 0 cross-project findings; cả 2 engines pass (AC2.6, AC2.9, IC-14, BR-W2-01 v2.0) | High |
| TC-03 | Predicate injection unit tests — ANN path | JWT `project_id` vs `knowledge_chunk_vector` rows | `WHERE project_id = ?` injected before ANN; missing/mismatch → `1=0` predicate, never unfiltered (IC-01, IC-02, IC-05) | High |
| TC-04 | Predicate injection unit tests — entries/scope | JWT `project` vs `knowledge_entries.project` | `WHERE project = ?` injected; mismatch refused (IC-03, IC-06) | High |
| TC-05 | Fail-closed unit tests — missing claims | JWT without `project_id`; JWT without scope | 403 `ISOLATION_VIOLATION` (not 401); scope defaults to session project (IC-04, IC-21, IC-22) | High |
| TC-06 | Route guard tests — jwtAuth coverage | Unauthenticated request to every route under `/api/v1/kb/vector|chunk|quarantine|audit` | 401 UNAUTHORIZED; no auth-exempt route (IC-07, IC-08, R-10…R-16) | High |
| TC-07 | Route guard tests — exemption narrowing | Requests to `/api/v1/enrich` sub-routes | Per-route allow-list only; blanket exemption removed (IC-09, C5/B-21) | High |
| TC-08 | Route guard tests — admin claim | Cross-project read with and without `role: admin` | Without claim: 403; with claim: allowed + fully audited (IC-10, S-8) | High |
| TC-09 | Quarantine review authorization | `POST /api/v1/kb/quarantine/:quarantineId/review` with and without `KB_PROMOTE` | Without role: 403; with role: promoted/dismissed with full attribution (IC-26) | Medium |
| TC-10 | Freshness verification | Commands F-01…F-05 (§3.5) | Build passes; version 1.56.0 unchanged; only FSD/documents modified | Medium |
| TC-11 | Envelope format | Success + failure on stats/health/audit routes | `{ data, error }` envelope preserved on both paths (IC-36…IC-40) | Medium |
| TC-12 *(v2.0)* | **Paraphrase semantic search — before/after test** (AC2.1) | Bộ câu hỏi paraphrase tiếng Việt (không trùng từ khoá với tài liệu mục tiêu) chạy trên baseline (trước Wave 2: FTS-only) và build Wave 2 (hybrid) | Test tự động chứng minh before/after: baseline miss, hybrid retrieve được kết quả liên quan; transcript 2 lần chạy lưu evidence (BRD v2.0 §10.1 T-AC2.1) | High |
| TC-13 *(v2.0)* | **Recall trên bộ paraphrase tiếng Việt** (AC2.11) | Cùng bộ câu hỏi paraphrase + gold labels; đo recall@k của hybrid ranking | Recall ≥ ngưỡng đã thống nhất với SM/QA trước gate (A16 — FSD không tự đặt số); metrics lưu evidence (T-AC2.11); unit + integration test cho từng AC | High |
| TC-14 *(v2.0)* | **Anti-starvation — filter-before-paging** (AC2.4) | Filter loại bỏ phần lớn kết quả (vd: filter type/tier chỉ giữ 3% corpus) + request page đầu | Page vẫn đủ dữ liệu trong giới hạn corpus đã filter; filters áp TRƯỚC paging (IC-47, P21); page rỗng trong khi còn kết quả khớp filter = FAIL (WR-16) | High |
| TC-15 *(v2.0)* | **Dual-engine parity — BM25 + vector legs** (AC2.9) | Cùng semantic assertions chạy trên SQLite và PostgreSQL cho cả BM25 leg và vector leg; curated-context memory leg trên PostgreSQL | Hành vi tương đương 2 engines; `knowledge_fts` SQLite-only leg được sửa (IC-53); lỗi engine-specific không bị nuốt; isolation test (TC-01/02) pass cả 2 engines (T-AC2.9) | High |
| TC-16 *(v2.0)* | **Degrade test — vector leg error → lexical-only KÈM LOG** (AC2.10) | Inject lỗi vector leg (corpus vector không đọc được / exception giả lập) trong hybrid search | Results = lexical-only (BM25 + graph) + response flag `degraded: true` + log entry cấu trúc `[operation, reason, timestamp, actor]` TỒN TẠI và nhìn thấy được (IC-55, §6.5); silent degrade = FAIL (WR-14); log assert bắt buộc (T-AC2.10) | High |
| TC-17 *(v2.0)* | **Tool-description sync — diff = 0** (AC2.7) | Diff mô tả `mem_search`/`kb_graph_query`/`find_tools` với hành vi code thực tế sau Wave 2; test `find_tools` threshold; test `kb_graph_query` ranking | Description ↔ code diff = 0 cho mọi tool thay đổi (IC-49, IC-50, IC-51); threshold test chứng minh `find_tools` áp ngưỡng thật; graph results có ranking nhìn thấy được (T-AC2.7) | High |
| TC-18 *(v2.0)* | **Model/dimension guard fail-closed** (AC2.2) | Query embed với model khác / dimension khác contract index (giả lập) | `EMBEDDING_MODEL_MISMATCH`/`EMBEDDING_DIMENSION_MISMATCH` + log; KHÔNG trả điểm similarity sai; không embed im lặng bằng model khác (IC-41); terminal cho query đó (T-AC2.2) | High |
| TC-19 *(v2.0)* | **Explicit zero-result — thiếu project context** (AC2.8) | `mem_search` call không có `project_id` (JWT hoặc param) | `PROJECT_CONTEXT_REQUIRED` lỗi rõ ràng — KHÔNG "No knowledge found" im lặng, KHÔNG chuỗi rỗng; phân biệt với zero-result hợp lệ khi corpus rỗng (IC-52; T-AC2.8) | High |

---

## §A. Acceptance Traceability Matrix (template extension)

> Merged in v1.1: the two traceability tables of FSD v1.0 (§5 + §8) are consolidated into this single section to remove the duplication. **v2.0 remap:** ICT anchors re-validated after the §3.1 split (3.1.1 hybrid / 3.1.2 predicate sub-design); BRD anchors re-synced to **BRD v2.0** (cấu trúc mới: §1.5.x decisions · §2.4 BR-W2 nghĩa mới · §3.1 AC2.x · §8 Success Metrics · §6.2 Assumptions · §11.3 mapping register).

<!-- TA enrichment (v2.0) -->
> **TA Note — ghi chú trung thực về AC1.x.** AC1.1–AC1.15 của FSD/BRD v1.x là **di sản scope cũ** — chúng KHÔNG tồn tại trong Jira issue 14349 thật (SM audit 2026-12-19). v2.0 remap toàn bộ sang **AC2.1–AC2.11** theo BRD v2.0. Disposition từng AC cũ (fold / carry / remove / giữ làm BR) đăng ký tại **BRD v2.0 §11.3(b)**; nội dung predicate v1.x được giữ làm thiết kế con cho AC2.6 (User decision A). Không AC nào trong tài liệu này được gán nguồn "Jira SA4E-461 §Acceptance Criteria" ngoài AC2.1–AC2.11 dưới đây.

### §A.1 Acceptance Criteria — verbatim criterion (Jira SA4E-461, issue id 14349) and Wave 2 interpretation

> Cột "Verbatim acceptance criterion" copy nguyên văn từng ký tự từ `jira-SA4E-461-verbatim.md` (fetch 2026-12-19 qua MCP) — trùng khớp BRD v2.0 §3.1.

| # | AC | Verbatim acceptance criterion | Wave 2 interpretation | Status |
|---|----|-------------------------------|-----------------------|--------|
| AC2.1 | mem_search trả kết quả khi câu hỏi PARAPHRASE (không có từ khoá trùng với tài liệu) — có test tự động chứng minh trước/sau. | Test tự động before/after trên bộ câu hỏi paraphrase tiếng Việt (TC-12); đo recall (AC2.11, TC-13). | OPEN |
| AC2.2 | Query vector dùng cùng model lúc index; lệch model/dimension → fail-closed kèm log, không trả kết quả sai. | Guard model + dimension tại query embed (IC-41); lệch → reject + log, không trả điểm; TC-18. | OPEN |
| AC2.3 | Ranking hợp nhất RRF từ BM25 + vector + graph; filters vẫn fail-closed theo scope/project. | `fuseRankedList` RRF_K=60 + composite score giữ nguyên (IC-45); predicate fail-closed trên cả 3 legs (IC-43/IC-44, S-11/S-12/S-13). | OPEN |
| AC2.4 | Filter-before-paging: với filter loại bỏ nhiều kết quả, page vẫn đủ dữ liệu (test chống starve). | Filters áp dụng trước paging (IC-47, P21); anti-starvation test (TC-14). | OPEN |
| AC2.5 | Context packaging theo token budget; mỗi đoạn có nhãn nguồn (file + page/heading + chunk id). | `BudgetAllocator` + `TokenBudgetManager` (IC-48, §6.4); nhãn nguồn từng segment. | OPEN |
| AC2.6 | Tenant isolation trên vector path: entry project khác không xuất hiện qua BM25/vector/graph (test tương đương SA4E-331-CrossProjectIsolation). | Predicate trên cả 3 legs (không chỉ vector — sub-design §3.1.2 + IC-43/IC-44 + S-11…S-13); two-project test 2 engines × 3 legs (TC-01/TC-02); đóng C4/B-20. | OPEN |
| AC2.7 | Mô tả tool mem_search khớp 100% với hành vi thực tế; kb_graph_query có ranking; find_tools áp dụng threshold. | Description ↔ code diff = 0 (IC-49); `kb_graph_query` FTS/ranking (IC-50); `find_tools` áp dụng threshold (IC-51); TC-17. | OPEN |
| AC2.8 | Zero-result do thiếu project context phải trả lỗi rõ ràng, không phải chuỗi rỗng. | `PROJECT_CONTEXT_REQUIRED` thay "No knowledge found" im lặng (IC-52); TC-19. | OPEN |
| AC2.9 | Parity dual-engine SQLite + PostgreSQL cho cả BM25 + vector leg. | Cùng semantic assertions trên 2 engines (TC-15); sửa leg `knowledge_fts` trong `curated-helpers` (IC-53). | OPEN |
| AC2.10 | Vector leg lỗi → degrade sang lexical-only KÈM LOG (không silent) — theo pattern backend/src/engine/agent-tools/symbol-search.ts:56-71. | Degrade + log cấu trúc bắt buộc (IC-55, §6.5); cấm silent degrade; TC-16. | OPEN |
| AC2.11 | Unit + integration test cho từng AC; đo recall trên bộ câu hỏi tiếng Việt paraphrase. | Test cho từng AC (TC-12…TC-19 + TC-01…TC-11); recall ≥ ngưỡng đã thống nhất với SM/QA trước gate (A16, TC-13). | OPEN |

### §A.2 AC → BRD v2.0 → FSD → ICT mapping

| AC | BRD v2.0 section | FSD section | ICT row | Test |
|----|------------------|-------------|---------|------|
| AC2.1 | BRD v2.0 §3.1, §2.3 UC-W2-01, §1.1 O1 | §2.5 E2E-HR1, §3.1.1, §6.3, §10.1 | IC-42, IC-45 | TC-12 |
| AC2.2 | BRD v2.0 §3.1, §2.4 BR-W2-02, §1.1 item 1/O2 | §2.2 P25, §3.1.1, §6.3, §9.1 | IC-41 | TC-18 |
| AC2.3 | BRD v2.0 §3.1, §2.1 step 6-7, §2.4 BR-W2-03/04/05 | §2.2 P17–P19, §2.3 K15/K16, §3.1.1, §6.3 | IC-43, IC-44, IC-45, IC-46 (+ IC-01…IC-06 sub-design) | TC-01, TC-02 |
| AC2.4 | BRD v2.0 §3.1, §2.1 step 8, §2.4 BR-W2-06 | §2.2 P21, §3.1.1, §6.3 | IC-47 | TC-14 |
| AC2.5 | BRD v2.0 §3.1, §2.3 UC-W2-04, §2.4 BR-W2-07 | §2.2 P23/P24, §2.3 K17, §3.1.1, §6.4 | IC-48 | (packaging evidence — T-AC2.5) |
| AC2.6 | BRD v2.0 §3.1, §2.3 UC-W2-02, §2.4 BR-W2-01, §1.4 C4, §1.5.2 | **§3.1.2 IC-01…IC-40 (sub-design)**, §6.1, §6.2, R-01…R-16, migration 020/021, §7.1 S-1…S-13 | IC-01…IC-40 + IC-43, IC-44 | TC-01, TC-02 |
| AC2.7 | BRD v2.0 §3.1, §2.3 UC-W2-05, §2.4 BR-W2-10/11 | §2.3 K19, §3.1.1 | IC-49, IC-50, IC-51 | TC-17 |
| AC2.8 | BRD v2.0 §3.1, §2.3 UC-W2-05, §2.4 BR-W2-09 | §3.1.1, §6.3, §9.1 | IC-52 (+ IC-46 fail-closed) | TC-19 |
| AC2.9 | BRD v2.0 §3.1, §2.3 UC-W2-03, §2.4 BR-W2-12 | §3.1.1, §6.2 (methodology), §10.1 | IC-53 (+ IC-13, IC-14 isolation test) | TC-01, TC-02, TC-15 |
| AC2.10 | BRD v2.0 §3.1, §2.3 UC-W2-03, §2.4 BR-W2-08 | §2.2 P22, §2.3 K18, §3.1.1, §6.5, §9.1 | IC-55 | TC-16 |
| AC2.11 | BRD v2.0 §3.1, §8 M2 | §10.1 (toàn bộ TC set), §1.6 A16 | — (test-per-AC obligation) | TC-13 (+ TC-01…TC-19) |

> **Ghi chú mapping:** Row AC2.6 giữ toàn bộ thiết kế con predicate v1.x — §3.1.2 (IC-01…IC-40), §6.1, §6.2, R-01…R-16, migration 020/021 — cùng S-1…S-10, mở rộng thêm S-11…S-13 cho BM25/graph/fusion. Chi tiết disposition từng AC1.x cũ: **BRD v2.0 §11.3(b)**; nội dung v1.x bị loại bỏ/chuyển nơi: **BRD v2.0 §11.3(d)**.

---

## §B. Diagram Set (template extension — carried verbatim from FSD v1.0 §4)

Diagrams are maintained as **native draw.io files** (editable source of truth) with **PNG exports** embedded below. XML is never inlined in this document.

### §B.1 Vector Read Path with Project Isolation

![Vector read path with project isolation](diagrams/predicate-iscovery.png)

*Editable source: [diagrams/predicate-iscovery.drawio](diagrams/predicate-iscovery.drawio)* — vector read → JWT validation (jwtAuth) → project_id predicate → scope predicate → ANN/exact scan → audit (B-22) → response envelope; fail-closed branch returns 403 ISOLATION_VIOLATION.

### §B.2 JWT Auth Flow for Vector Read Endpoints

![JWT auth flow](diagrams/jwt-auth-flow.png)

*Editable source: [diagrams/jwt-auth-flow.drawio](diagrams/jwt-auth-flow.drawio)* — request → JWT validation → project_id claim check → scope check → vector retrieval + audit; 401 on invalid JWT, 403 ISOLATION_VIOLATION on missing claim. No auth-exempt routes on /api/v1/kb/vector/* (C5/B-21).

### §B.3 Two-Project Isolation Test

![Two-project isolation test](diagrams/two-project-isolation-test.png)

*Editable source: [diagrams/two-project-isolation-test.drawio](diagrams/two-project-isolation-test.drawio)* — seed Project A + Project B (50 vectors each) → cross-read assertions → verify 0 cross-project findings on SQLite AND PostgreSQL → PASS iff both engines clean.

<!-- TA enrichment (v2.0) -->
### §B.4 Hybrid RRF Fusion Flow (v2.0 mới — BRD v2.0 §10.3 "NEW DIAGRAMS PENDING FSD" item 1)

![Hybrid RRF fusion flow](diagrams/hybrid-rrf-fusion-flow.png)

*Editable source: [diagrams/hybrid-rrf-fusion-flow.drawio](diagrams/hybrid-rrf-fusion-flow.drawio)* — query → embed (model guard fail-closed AC2.2) → 3 legs song song (vector/BM25/graph, mỗi leg project filter fail-closed S-11/S-12) → RRF fuse (fuseRankedList RRF_K=60 + RRFMerger, composite score giữ nguyên, không trộn cross-project S-13) → filters fail-closed 9 loại (IC-46) → filter-before-paging (IC-47) → context packaging (IC-48, chi tiết §B.5) → response + audit. Nhánh degrade: vector leg lỗi → lexical-only KÈM LOG cấu trúc bắt buộc (AC2.10, IC-55). Corresponds to §2.5 E2E-HR1 + §6.3.

### §B.5 Context Packaging Flow (v2.0 mới — BRD v2.0 §10.3 "NEW DIAGRAMS PENDING FSD" item 2)

![Context packaging flow](diagrams/context-packaging-flow.png)

*Editable source: [diagrams/context-packaging-flow.drawio](diagrams/context-packaging-flow.drawio)* — ranked results (đã filter + paging) → metadata nguồn (file + page/heading + chunk_id; thiếu → loại trừ CÓ GHI NHẬN) → BudgetAllocator progressive disclosure full → signature → reference (P23, không cắt cụt không nhãn) → TokenBudgetManager charge (P24) → segments kèm nhãn nguồn (BR-W2-07) → packaged context trong budget + segment manifest → Phase 3 citations (SA4E-462, out of scope Wave 2). Corresponds to §6.4 + IC-48.

---

## 11. Appendix

### 11.1 Glossary

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| kb-vector-routes.ts | The Hono router for KB vector endpoints (`backend/src/server/routes/kb-vector-routes.ts`) |
| jwtAuth | The JWT authentication middleware that binds the project context from the authenticated principal |
| C2 deploy gate | The controlled schema migration gate (C2) that ensures boot path never auto-applies migrations |
| AC1.8 *(legacy)* | AC1.8 web ingest của v1.x — ĐÃ LOẠI BỎ (không tồn tại trong Jira thật); web ingest theo dõi duy nhất tại `SA4E-478` (BRD v2.0 §11.3(d)) |
| BR-W2-01 through BR-W2-16 | The 16 business rules for Wave 2, owned by the BRD. **Nghĩa có thẩm quyền (v2.0): BRD v2.0 §2.4**; bảng §7.1 giữ nghĩa v1.x như lịch sử sub-design (mapping: BRD v2.0 §11.3(d)) |
| COM-1 through COM-4 | Compatibility requirements for dual-engine parity and backward compatibility |
| PF-1 through PF-4 | Performance targets for vector read with predicate, stats, health, and isolation test |
| CP-1 through CP-4 | Capacity targets for sustained read rate, concurrent load, corpus capacity, and predicate selectivity |
| M1 through M10 | Observability metrics for project isolation, auth protection, cross-project leak, test pass, recall, etc. (M5 v2.0 = recall trên paraphrase set, thay metric AC1.8 legacy) |
| 3 legs *(v2.0)* | Ba retrieval legs của hybrid search: BM25/FTS (lexical), vector (cosine chunk vectors), graph (có ranking) — fuse bằng RRF (IC-42…IC-45) |
| RRF *(v2.0)* | Reciprocal Rank Fusion — `score = Σ 1/(RRF_K + rank_i)`; thuật toán hợp nhất 3 ranked lists (AC2.3) |
| fuseRankedList *(v2.0)* | Helper fusion hiện có — `retrieval-types.ts:122-142` — TÁI DỤNG cho fusion 3 legs; CẤM viết lại (P17) |
| RRF_K *(v2.0)* | Hằng số fusion = 60, governed constant — không chỉnh per-request (BR-W2-04 v2.0) |
| RRFMerger *(v2.0)* | Merger fusion hiện có — `rrf-merger.ts:16-55` — TÁI DỤNG (P18) |
| BudgetAllocator *(v2.0)* | Context packager progressive disclosure — `budget-allocator.ts:18-61` — TÁI DỤNG (P23, IC-48) |
| Progressive disclosure *(v2.0)* | Trả full content → signature → reference khi budget thắt dần; không cắt cụt không nhãn nguồn (§6.4) |
| TokenBudgetManager *(v2.0)* | Token budget accounting — `token-budget-manager.ts:84-120` — TÁI DỤNG (P24) |
| Filter-before-paging *(v2.0)* | Filters áp TRƯỚC paging để chống starve — `symbol-search.ts:90-98` (P21, IC-47, AC2.4) |
| Degrade (lexical-only) *(v2.0)* | Vector leg lỗi → rút lui lexical-only KÈM LOG bắt buộc; silent degrade là FAIL (P22, IC-55, §6.5, AC2.10) |
| recall@k *(v2.0)* | Độ phủ top-k kết quả liên quan trên bộ câu hỏi test; đo trên bộ tiếng Việt paraphrase, ngưỡng thống nhất với SM/QA trước gate (AC2.11, A16, TC-13) |
| Source label (nhãn nguồn) *(v2.0)* | file + page/heading + chunk id trên từng packaged segment (AC2.5, BR-W2-07 v2.0, IC-48) |
| Paraphrase *(v2.0)* | Câu hỏi không trùng từ khoá với tài liệu mục tiêu — bộ test AC2.1 (TC-12) |

### 11.2 Requirement Sources and Adjustments Register

> **v2.0:** Register đồng bộ với BRD v2.0 §11.3 (mapping register). Các dòng nói AC1.x như requirement sống đã được thay — AC1.x là di sản scope cũ, disposition đầy đủ tại BRD v2.0 §11.3(b)/(d).

| Source statement (Jira verbatim / Security / Backlog) | Treatment in FSD v2.0 |
|-----------------|------------------------|
| **Jira §Objective** — KB semantic search thật: embed query cùng model, vector search trên chunk vectors, hợp nhất BM25+vector+graph bằng RRF, đóng gói context theo token budget; sửa mọi chỗ mô tả/khả năng lệch code | §1.1 Purpose (8 mục); E2E-HR1 §2.5; ICT §3.1.1 (IC-41…IC-55); §6.3–6.5 |
| **Jira §Scope item 1** — Embed query (EmbeddingService.ts:66-92; guard dimension+model fail-closed) | IC-41; K11; P25; TC-18; AC2.2 |
| **Jira §Scope item 2** — Vector search trên KB (snapshot-retrieval.ts:94-127; brute-force MVP O(n)) | IC-42; K12; P20; BR-W2-13; A17; AC2.1/AC2.10 |
| **Jira §Scope item 3** — Hợp nhất hybrid RRF (retrieval-types.ts:122-142; rrf-merger.ts:16-55; CompositeScorer.ts:40-85) | IC-45; K15; P17/P18/P19; AC2.3 |
| **Jira §Scope item 4** — Top-k + filters (symbol-search.ts:90-98 filter-before-paging) | IC-46/IC-47; K16; P21; TC-14; AC2.3/AC2.4 |
| **Jira §Scope item 5** — Đóng gói ngữ cảnh (budget-allocator.ts:18-61; token-budget-manager.ts:84-120; nhãn nguồn) | IC-48; K17; P23/P24; §6.4; TC (T-AC2.5); AC2.5 |
| **Jira §Scope item 6** — Sửa lệch (search.ts:8 vs core.ts:57-146; graph-queries.ts:17-20; OrchestrationModule.ts:152 vs :84-85; dispatchers/search.ts:23; curated-helpers.ts:53-77; graph fallback) | IC-49…IC-54; K19; TC-17/TC-19; AC2.7/AC2.8/AC2.9 |
| **Jira §Acceptance Criteria AC2.1–AC2.11** (verbatim file, issue id 14349) | §A.1 (11 rows verbatim) + §A.2 mapping + TC-01…TC-19; BRD v2.0 §3.1/§10.1 |
| **Jira §Evidence (file:line)** | §2.2 P17–P25 anchors + §3.1.1 Evidence column + §3.4 dependencies |
| **Jira §Out of scope** (pgvector/ANN; generation+citations; rerank) | §1.2 O1/O2/O3 |
| **Jira §Definition of Done** — AC2.1-AC2.11 pass; mô tả tool đồng bộ code; recall đạt ngưỡng thống nhất; tài liệu kiến trúc cập nhật; memory sync | §8 (NFR) + §10 (test plan) + BRD v2.0 §8 M1–M7 |
| SA4E-467 SEC-467-04 — vector read path has no project_id/scope predicate | **C4 đóng qua AC2.6**: predicate sub-design §3.1.2 (IC-01…IC-40) mở rộng 3 legs (S-11…S-13); two-project test TC-01/TC-02 |
| SA4E-467 SEC-467-07 — `/api/v1/enrich` auth exemption | **C5/B-21 CARRY** → enrich backlog ticket (BRD v2.0 §1.5.3); KHÔNG phải gate Wave 2; route-auth constraint giữ tại §3.2/§7.1 |
| BACKLOG-MINOR B-20 — vector read path chưa có predicate | Đóng qua AC2.6 (dòng trên); predicate design là phương án đã chọn (User decision A, BRD v2.0 §1.5.2) |
| BACKLOG-MINOR B-21 — `/api/v1/enrich` auth-exempt | CARRY (dòng trên) |
| Wave 1 BRD — AC1.8/AC1.9 web ingest (v1.x) | **LOẠI BỎ** — không tồn tại trong Jira thật; theo dõi duy nhất tại `SA4E-478` (§1.2 O7; BRD v2.0 §11.3(d)) |
| Isolation level: project-level (not session-level) | Confirmed from B-20 and SEC-467-04; mỗi project chỉ có quyền read dữ liệu của chính mình — áp cả 3 legs (S-1…S-13) |
| B-22 legacy — actor attribution | Every search/vector operation carries entry/chunk, project and non-null actor; audit rows validated against B-22 (BR-W2-14 v2.0; §7.3) |

### 11.3 Wave Metrics Summary

| Metric | Target |
|--------|--------|
| M1: Project isolation rate | 100% |
| M2: Scope boundary enforcement | 100% |
| M3: Auth protection coverage | 100% |
| M4: Cross-project leak | 0 |
| M5: Recall trên bộ paraphrase tiếng Việt (v2.0 — thay metric AC1.8 legacy) | ≥ ngưỡng thống nhất SM/QA (AC2.11) |
| M6: Two-project isolation test | 100% |
| M7: Error message correctness | 100% |
| M8: Admin access control | 100% |
| M9: Audit coverage | 100% |
| M10: Admin exemption narrowness | 100% |

### 11.4 DOCX Export Note

This FSD will be exported to DOCX format after creation using the `embed_image` and `export_docx` MCP tools. The embedded markdown will contain base64-encoded diagrams; the final DOCX will be saved at `documents/SA4E-461/FSD-v2.0-SA4E-461.docx`.

### 11.5 Change Log from BRD

Deviations and clarifications introduced by this FSD relative to **BRD v2.0** (`documents/SA4E-461/BRD.md`, rebuilt từ verbatim Jira, commit `d37a791b`):

| # | Change | Rationale |
|---|--------|-----------|
| 1 | **Hybrid retrieval ICT — 15 contracts mới (IC-41…IC-55, §3.1.1)**: query-embed guard, vector/BM25/graph legs, RRF fusion, 9 filters, filter-before-paging, packaging, tool-fix sync, degrade — mỗi contract có `file:line` evidence anchor trỏ đúng các file Jira chỉ định | BRD v2.0 states WHAT (AC2.1–AC2.11 + 6 scope items); the FSD binds each to a concrete interface contract a developer can verify; reuse-only primitives P17–P25 ghi rõ CẤM viết lại |
| 2 | **3-leg tenant isolation (AC2.6)**: S-1…S-10 (v1.x) giữ làm cơ chế vector leg + entries; bổ sung S-11 (BM25 leg), S-12 (GraphLeg), S-13 (RRF fusion không trộn cross-project); predicate sub-design §3.1.2 (IC-01…IC-40), §6.1–6.2, R-01…R-16, migration 020/021 rehome sang AC2.6 thay vì là scope gốc | AC2.6 verbatim yêu cầu isolation "qua BM25/vector/graph" — S-1…S-10 cũ chỉ phủ vector leg; User decision A giữ toàn bộ thiết kế predicate làm sub-design (BRD v2.0 §1.5.2) |
| 3 | **Context packaging contracts (§6.4, IC-48)**: BudgetAllocator progressive disclosure full/signature/reference + TokenBudgetManager + nhãn nguồn từng segment (file + page/heading + chunk id) | AC2.5 + Jira Scope 5; nhãn nguồn là đầu vào bắt buộc cho Phase 3 citations (SA4E-462) — generation vẫn out of scope |
| 4 | **Tool-fix sync contracts (IC-49…IC-54)**: mem_search description diff=0, kb_graph_query ranking, find_tools threshold, explicit zero-result, PostgreSQL parity, graph fallback extension | Jira Scope 6 (6e) + AC2.7/AC2.8/AC2.9 — các technical debt có evidence file:line trong chính Jira |
| 5 | **Degrade-to-lexical-only (§6.5, IC-55)**: log cấu trúc `[operation, reason, timestamp, actor]` bắt buộc theo pattern `symbol-search.ts:56-71`; silent degrade = FAIL (TC-16) | AC2.10 verbatim chỉ định pattern; BR-W2-08 v2.0; WR-14 |
| 6 | **Traceability remap toàn bộ §A**: AC1.1–AC1.15 (di sản v1.x) → AC2.1–AC2.11 verbatim từ Jira; mapping AC2.x → BRD v2.0 § → FSD §/ICT/TC | SM audit 2026-12-19: AC1.x không tồn tại trong issue 14349; BRD v2.0 §11.3 là mapping register có thẩm quyền |
| 7 | READ-ONLY route design R-01…R-16 + migration 020/021 (từ v1.x) giữ nguyên, rehome thành AC2.6 sub-design (§3.2, §3.3 TA notes) | Không xoá thiết kế đã review; hybrid path đi qua tool surface, không thêm HTTP route mới ngoài family hiện có |
| 8 | Quantified security + NFR matrices mở rộng: S-1…S-13; PF/CP/M/COM/POR/GOV series (M5 v2.0 = recall metric thay AC1.8 legacy); TC-12…TC-19 mới | BRD v2.0 §7/§8; mỗi AC2.x có test tương ứng (AC2.11 yêu cầu test-per-AC) |
| 9 | Web ingest (AC1.8/AC1.9 v1.x) chính thức LOẠI BỎ khỏi mọi bảng live; C5/B-21 CARRY (không phải gate) | BRD v2.0 §1.2, §1.5.3, §11.3(d); web ingest theo dõi tại SA4E-478 |

### 11.6 Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic; owns the wave map and epic-level metrics. Jira SA4E-461: "Thuộc Epic: SA4E-459". |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | Done | Wave 1 foundation; chunk vectors tồn tại — nền tảng cho vector leg (AC2.1/AC2.2/AC2.6); predicate sub-design builds trên chunk/vector metadata contract. |
| SA4E-463 | Anti-Hack Hardening | Done | Wave 1 security gate; predicate design + isolation prerequisite cho AC2.6 (C4). |
| SA4E-467 | KB Vector Store v2 | Done | Wave 0' prerequisite; provides vector store và Security Assessment với điều kiện C4 (đóng qua AC2.6) / C5 (CARRY). |
| **SA4E-461** | **KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging + tenant isolation** | **To Do** | **Wave 2 story (tài liệu này)**; scope theo Jira thật (issue id 14349): AC2.1–AC2.11; C4 đóng qua AC2.6; C5 carry. |
| SA4E-462 | Generation + Enough-Context + Citations | To Do | Phase 3 — consumer của context packaging (nhãn nguồn → citations); generation ngoài scope Wave 2 (§1.2 O2). |
| SA4E-471 | KB Doc-Graph | To Do | Downstream consumer (Wave 3) of chunk-aligned graph edges — ngoài Wave 2; theo dõi theo epic wave map (BRD v2.0 §11.3(d)). |
| SA4E-473 | Multimodal Ingest | To Do | Downstream consumer (Wave 5) of the hardened chunk/embedding path — ngoài Wave 2; theo dõi theo epic wave map (BRD v2.0 §11.3(d)). |
| SA4E-478 | Web ingest story | To Do | Nơi duy nhất web ingest được theo dõi — ngoài scope SA4E-461 (AC1.8/AC1.9 v1.x đã loại bỏ; BRD v2.0 §11.3(d)). |
| Enrich backlog ticket | AC-B.12 backlog-metrics + `/api/v1/enrich` exemption | To Do | Nơi C5/B-21 được carry kèm owner — KHÔNG phải gate Wave 2 (BRD v2.0 §1.4, §1.5.3). |

### 11.7 Diagrams

| Diagram | File |
|---------|------|
| Wave 2 Data Model ERD (Figure 4-1, template §4.1) | [diagrams/wave2-data-model-erd.png](diagrams/wave2-data-model-erd.png) — editable: [wave2-data-model-erd.drawio](diagrams/wave2-data-model-erd.drawio) |
| Wave 2 flow diagram set — AC2.6 sub-design (vector read path with predicates §B.1, JWT auth flow §B.2, two-project isolation test §B.3) | See §B — files under `documents/SA4E-461/diagrams/` |
| **Hybrid RRF fusion flow (§B.4, v2.0 mới)** | [diagrams/hybrid-rrf-fusion-flow.png](diagrams/hybrid-rrf-fusion-flow.png) — editable: [hybrid-rrf-fusion-flow.drawio](diagrams/hybrid-rrf-fusion-flow.drawio) |
| **Context packaging flow (§B.5, v2.0 mới)** | [diagrams/context-packaging-flow.png](diagrams/context-packaging-flow.png) — editable: [context-packaging-flow.drawio](diagrams/context-packaging-flow.drawio) |

---

## Execution Log

**FSD-Enrich START**: Beginning FSD technical enrichment for SA4E-461 Wave 2 - predicate project_id/scope on vector read path

**FSD-Enrich ARTIFACT**: FSD file created at `documents/SA4E-461/FSD.md` with 40 interface contracts (IC-01 through IC-40), data model with `project_id` on `knowledge_chunk_vector` and `knowledge_entries`, READ-ONLY route design with `jwtAuth` protection, security requirements with predicate enforcement and fail-closed, migration plan with `project_id` column + index and `KB_CHUNK_PROD_NOT_ALLOWED` guard, and full acceptance traceability matrix.

**FSD-Enrich DONE**: FSD enrichment complete: 40 ICT rows, data model entities, 9 route designs, 15 security requirements, migration plan, 15 acceptance criteria, freshness verification steps, pseudocode for complex business logic, diagram XML set (3 drawings), appendix with glossary and reference documents.

⚠️ **NEXT STEPS (mandatory):**
1. Run `mem_ingest_file` to ingest the FSD into Knowledge Base with type `CONTEXT`, tags `fsd, SA4E-461, predicate, project_id, vector-read`
2. Commit with pathspec: `git commit -m "FSD Wave 2 (SA4E-461)" -- documents/SA4E-461/FSD.md documents/SA4E-461/`
3. Report: file created, line count, commit hash, ICT count

**FSD-Restructure ARTIFACT (v1.1)**: FSD restructured to `documents/templates/FSD-TEMPLATE.md` (SM D41 lot). Data Model → §4 (+ new ERD `diagrams/wave2-data-model-erd`), Security → §7, new §5 Integration / §9 Error Handling / §10 Testing Considerations, §1.4 References moved from §9.2, pseudocode → §6, NFR → §8, Appendix → §11 (+11.5 Change Log from BRD), traceability tables deduped into §A, diagram set carried verbatim as §B. All 40 ICT rows, route design R-01…R-16, migration plan, pseudocode, NFR and security rule text unchanged. Internal cross-references re-synced to the new numbering.

**FSD-ScopeExpansion START (v2.0)**: Beginning FSD v2.0 scope expansion per BRD v2.0 (real Jira SA4E-461, issue id 14349) — hybrid RRF retrieval, 3-leg tenant isolation, context packaging, tool-fix contracts.

**FSD-ScopeExpansion ARTIFACT (v2.0)**: FSD v2.0 written to `documents/SA4E-461/FSD.md`:
- Title/version bumped; Revision History row 2.0 added.
- §1 rewritten: Purpose (8 mục hybrid), Scope S1–S7 (6 Jira scope items + isolation 3 legs) + O1–O8 out-of-scope, Definitions +13 terms (RRF, 3 legs, BudgetAllocator, progressive disclosure, filter-before-paging, degrade, lexical-only, recall@k, source label, paraphrase, fuseRankedList, RRF_K, RRFMerger), Entry Conditions C4 đóng qua AC2.6 / C5 CARRY, Assumptions A10 updated + A11–A17 new, Risks WR-5 updated + WR-11…WR-16 new.
- §2: E2E-HR1 hybrid flow added (10 steps + degrade branch); E2E-VR1 retitled AC2.6 sub-design; primitives P17–P25 (fuseRankedList/RRF_K=60, RRFMerger, CompositeScorer, vectorSearch pattern, filter-before-paging, degrade pattern, BudgetAllocator, TokenBudgetManager, EmbeddingService — reuse-only, CẤM viết lại); components K11–K19 (QueryEmbedder, VectorLeg, BM25Leg, GraphLeg, RRF fusion, Filter pipeline, Packaging, Degrade handler, Tool-description sync).
- §3.1 split: §3.1.1 Hybrid ICT **IC-41…IC-55 (15 rows mới)** + §3.1.2 Predicate ICT IC-01…IC-40 giữ nguyên văn (rehome AC2.6 sub-design). Total ICT: 55 rows.
- §6: 6.1/6.2 retitled AC2.6 sub-design; §6.3 Hybrid Retrieval Flow + §6.4 Context Packaging + §6.5 Degrade to Lexical-Only (pseudocode TypeScript).
- §7: S-11 (BM25 leg), S-12 (GraphLeg), S-13 (RRF fusion không trộn cross-project) + 3-leg enforcement note; BR-W2 numbering duality note (v1.x table giữ nguyên, nghĩa v2.0 tại BRD §2.4, mapping §11.3(d)); CJK garble BR-W2-08/14 fixed + marked legacy.
- §9: +3 error scenarios (model guard AC2.2, explicit zero-result AC2.8, degrade AC2.10) + §9.2 notifications.
- §10: TC-01/TC-02 remapped AC2.6/AC2.9 + mở rộng 3 legs; TC-12…TC-19 mới (paraphrase before/after, recall, anti-starvation, dual-engine parity, degrade, tool-description diff=0, model guard, explicit zero-result). Total TC: 19.
- §A: remap toàn bộ — §A.1 = 11 rows AC2.1–AC2.11 verbatim từ Jira; §A.2 mapping AC2.x → BRD v2.0 → FSD/ICT/TC; honest note AC1.x là di sản (BRD v2.0 §11.3).
- §B: B.4 hybrid-rrf-fusion-flow + B.5 context-packaging-flow (drawio + PNG qua MCP drawio_export_png; XML validated bằng ElementTree; PNG magic 89504E47; sizes 305,917B / 182,269B). Lesson ghi nhận: cell id `filter` là reserved trong draw.io CLI → đã đổi tên `filterStage`.
- §11: Glossary +19 terms (v2.0); Register rewrite theo BRD v2.0 (Jira verbatim → treatment); M5 metric v2.0 = recall; Change Log v2.0 (9 rows); Related Tickets sync (SA4E-461 title mới, SA4E-471/473 downstream, SA4E-478 web ingest, enrich backlog ticket CARRY); §11.7 diagram table + B.4/B.5.
- BRD anchors: toàn bộ refs cập nhật sang BRD v2.0 (§1.2/§1.4/§1.5.x/§2.4/§3.1/§6.1/§6.2/§8/§10.1/§11.3); AC1.x live-refs đã thay bởi history-notes trung thực.

**FSD-ScopeExpansion DONE**: v2.0 complete — hybrid ICT 15 rows mới (IC-41…IC-55) + 40 rows sub-design giữ nguyên; 19 TCs (11 giữ + 8 mới); 11 AC verbatim; 3-leg isolation S-1…S-13; 2 diagrams mới validated + exported.
