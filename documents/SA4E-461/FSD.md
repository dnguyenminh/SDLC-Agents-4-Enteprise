# Functional Specification Document (FSD)
## SA4E-461 Wave 2: KB Semantic Search — Hybrid Retrieval (BM25 + Vector + Graph qua RRF) + Context Packaging + Tenant Isolation

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349) |
| Title | KB semantic search thật — hybrid RRF (BM25 + vector + graph) + context packaging + tenant isolation |
| Author | TA Agent (technical enrichment of the BRD) |
| Version | 2.1 |
| Date | 2026-12-19 |
| Status | Approved — amended to align with real code/schema per DISCREPANCY.md + TDD v2.0 |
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
| 2.1 | 2026-12-19 | TA Agent | Amend per DISCREPANCY.md (SM-verified against real code): DISC-H1 knowledge_entries already has project_id (migration 020 only adds to knowledge_chunk_vector); DISC-H2 KB_CHUNK_* codes in migrations/chunk/cli-error-codes.ts (not vector/); DISC-M4 real JWT claims sub/wid/pid + X-Project-Id header (NOT project_id/scope/role); DISC-M2 no admin role claim in jwt-auth.ts → BR-W2-15 not implemented Wave 2; DISC-M1/M3 anchor fixes; DISC-L1/L2 migration numbering + fuseRankedList alignment. No scope change. |

---

## 1. Introduction

### 1.1 Purpose

This FSD specifies, at the functional and interface level, the **real KB semantic search** of Wave 2 — scoped to the real Jira SA4E-461 (issue id 14349) per **BRD v2.0** (objectives O1–O11, BRD v2.0 §1.1):

1. **Embed query cùng model lúc index** — query text được embed bằng đúng `EmbeddingService`/model đã dùng lúc index (Phase 1); guard dimension + model: lệch → **fail-closed kèm log**, không trả điểm sai (AC2.2).
2. **Vector search trên KB chunk vectors** — cosine similarity trên chunk vectors của Wave 1 (`SA4E-460`); brute-force scan chấp nhận ở MVP, giới hạn O(n) được ghi nhận (BR-W2-13).
3. **Hybrid RRF fusion** — hợp nhất 3 legs **BM25 + vector + graph** bằng `fuseRankedList` + RRF_K=60 (vehicle fusion đúng shape cho 3 legs KB — TDD v2.0 §5.1.5); **composite score KB (Temporal/Confidence/Superseded/Outcome) giữ nguyên** (AC2.3). *(v2.1 — DISC-L2: `RRFMerger` shape `{code, memory, graph}` KHÔNG phải 3 legs KB; nó tiếp tục được reuse trên curated-context path đã wire — không ép lên hybrid legs.)*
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
| S3 | **Hợp nhất hybrid RRF** — tái dùng `fuseRankedList` + RRF_K=60 (v2.1 DISC-L2: đây là fusion vehicle đúng shape cho 3 legs KB; `RRFMerger` shape `{code,memory,graph}` giữ trên curated-context path — không ép lên legs KB); giữ composite score KB (Temporal/Confidence/Superseded/Outcome) | `backend/src/engine/retrieval/retrieval-types.ts:124-142` (RRF_K `:124`, `fuseRankedList` `:126-142`, source union `:128`); `backend/src/engine/context/rrf-merger.ts:16-34` (curated path only — `curated-context-service.ts:64-67`); `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` | AC2.3; BR-W2-04/05; IC-45 | RRF fusion 3 legs + composite score giữ nguyên |
| S4 | **Top-k + filters** — scope/project/type/tier/tags/source_prefix/module/page/heading; filter-before-paging chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98` | AC2.3/AC2.4; BR-W2-06; IC-46/IC-47 | 9 filter types fail-closed + filter-before-paging |
| S5 | **Đóng gói ngữ cảnh** — tái dùng `BudgetAllocator` (progressive disclosure) + `TokenBudgetManager`; mỗi đoạn kèm nhãn nguồn cho Phase 3 citations | `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:95-132` (`assemble` — v2.1 DISC-M3 anchor fix) | AC2.5; BR-W2-07; IC-48 | Context packaging + source labels từng segment |
| S6 | **Sửa lệch khả năng/thực tế** — (a) `mem_search` description vs code; (b) `kb_graph_query` LIKE-based → ranking; (c) `find_tools` threshold; (d) `mem_search` thiếu projectId → lỗi rõ ràng; (e) parity PostgreSQL curated-context; (f) graph fallback mở rộng hybrid | `definitions/search.ts:8` vs `engine/core.ts:57-146`; `graph-queries.ts:17-20`; `OrchestrationModule.ts:152` vs `:83-94`; `dispatchers/search.ts:24` (v2.1 DISC-M1); `curated-helpers.ts:53-77` | AC2.7/AC2.8/AC2.9; BR-W2-09/10/11/12; IC-49…IC-54 | Tool-description sync + graph ranking + threshold + explicit zero-result + parity fix + fallback extension |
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
| project_id | Metadata field in `knowledge_chunk_vector` (added by migration 020) and `knowledge_entries` (**already exists** — nullable, `schema/tables.ts:10`), used for project-level isolation |
| scope *(v2.1 — DISC-M4)* | The KBScope clause of an entry — `USER`/`WORKSPACE`/`PROJECT`/`SHARED` (`schema/tables.ts:8`). NOT an alias of `project` and NOT a JWT claim. Visibility is enforced by `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`) combining `project_id` + scope clauses |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT *(v2.1 — DISC-M4)* | JSON Web Token. **Real claims (code-verified, `jwt-auth.ts:9`): `sub` (userId), `wid` (workspaceId), `pid` (projectId)**, plus optional `pids` array (`jwt-auth.ts:193-199`). Project identity reaches the request via header `X-Project-Id` (`jwt-auth.ts:92`) with fallback to claim `pid` (`jwt-auth.ts:147`) → `createProjectContext(projectId, userId)` (`jwt-auth.ts:97-98`). **There is NO `scope` claim, NO `role` claim, NO `project_id` claim** in the shipped middleware |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| kb-vector-routes.ts | The Hono router for KB vector endpoints (`backend/src/server/routes/kb-vector-routes.ts`) |
| jwtAuth | The JWT authentication middleware that binds the project context from the authenticated principal |
| 3 legs | Ba retrieval legs của hybrid search: **BM25/FTS** (lexical), **vector** (cosine trên chunk vectors), **graph** (graph query có ranking) — cả 3 được fuse bằng RRF |
| RRF (Reciprocal Rank Fusion) | Thuật toán hợp nhất các ranked list theo reciprocal rank: `score = Σ 1/(RRF_K + rank_i)` |
| RRF_K | Hằng số fusion cố định = **60** (`retrieval-types.ts:124`); governed constant — KHÔNG chỉnh per-request (BR-W2-04) |
| fuseRankedList | Helper fusion hiện có — `backend/src/engine/retrieval/retrieval-types.ts:126-142` — **vehicle fusion đúng cho 3 legs KB**: source union `'lexical` \| `vector` \| `graph` (`:128`) khớp BM25/vector/graph, fusion key = chunk id (TDD v2.0 §5.1.5). Tái dùng cho fusion 3 legs (CẤM viết lại) |
| RRFMerger *(v2.1 — DISC-L2)* | Merger hiện có — `backend/src/engine/context/rrf-merger.ts:16-34` — shape input `{ code, memory, graph }` (`:17`) + weights `{code: 0.5, memory: 0.3, graph: 0.2}` (`:20`) — **thiết kế cho curated-context multi-source (code/memory/graph), KHÔNG phải 3 legs KB**. Tái dùng NGUYÊN trạng trên curated-context path đã wire (`curated-context-service.ts:64-67`); KHÔNG ép lên hybrid legs (reshaping = redesign primitive) |
| Composite score | Điểm ranking KB kết hợp Temporal/Confidence/Superseded/Outcome — `CompositeScorer.ts:40-85`; giữ nguyên alongside RRF (BR-W2-05) |
| BudgetAllocator | Context packager với progressive disclosure — `backend/src/engine/context/budget-allocator.ts:18-61` |
| Progressive disclosure | Chiến lược budget: trả full content trước, rồi signature, rồi reference khi budget thắt dần |
| TokenBudgetManager | Accounting token budget — `backend/src/engine/context/token-budget-manager.ts:95-132` (hàm `assemble(sections, budget)` — v2.1 DISC-M3: anchor đã sửa từ `:84-120`; vùng `:84-89` là cuối hàm `truncateToFit`) |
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
| A4 *(v2.1 — DISC-H1 sửa)* | The `knowledge_entries` table **already has** a `project_id` metadata field (nullable, `schema/tables.ts:10` — added by `MigrationRunner.ts:44`; indexed `idx_ke_project_id` + `idx_ke_scope_project`, `schema/indexes.ts:40-41`). Có **KHÔNG** có cột tên `project`. Scope predicate dùng cột `project_id` hiện có + scope clauses qua `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`) — KHÔNG cần migration thêm cột | Nếu tưởng nhầm có cột `project` và thêm cột trùng → schema ô nhiễm, predicate phân mảnh (DISC-H1). FSD v2.0 đã mô tả sai; v2.1 sửa theo schema thật |
| A5 | The `jwtAuth` middleware is available in `kb-vector-routes.ts` and can be applied to all vector read routes | Without `jwtAuth`, routes would be unauthenticated — C5 condition fails |
| A6 | The same 384-dimension model remains the index/query contract for this wave; a change triggers the reindex path (BR-W2-16) | A model change invalidates all existing vectors and requires reindex |
| A7 | Isolation is at the **project-level**, not session-level: mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata). Confirmed from B-20 and SEC-467-04 | Project-level isolation would be wrong — cross-tenant leaks possible |
| A8 *(v2.1 — đã xác minh lại code thật)* | ~~The boot path currently auto-applies migrations, including 010~~ **ĐÃ SỬA theo code thật (TDD v2.0 §4.4)**: boot path CHỈ apply migrations 001–007 (`memory-db-bootstrap.ts:75-95`; 007 non-fatal `:85-90`); migration 009/010 là **CONTROLLED-ONLY** — boot không bao giờ apply (comment `:92-94`); reconciliation chunk schema là **read-only** (`reconcileChunkSchemaReadOnly` `:106-119`, mismatch → throw `KB_CHUNK_SCHEMA_MISMATCH` `:117`). C2 gap ĐÃ ĐÓNG từ Wave 1 (SA4E-460) | Nếu tin boot auto-apply 010 → thiết kế guard sai; thực tế 020 phải theo pattern controlled-only 010 (TDD §4.4) |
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
| WR-2 *(v2.1 — DISC-M4)* | Project context thiếu hoặc malformed — header `X-Project-Id` trống VÀ JWT không có claim `pid` → legitimate users blocked | High | `jwtAuth` vẫn commit context với projectId rỗng (anonymous/legacy) — predicate layer phải fail-closed: `IsolationLayer.buildReadFilter` trả `1=0` khi thiếu projectId (`IsolationLayer.ts:27-29`); tool path trả `PROJECT_CONTEXT_REQUIRED` (IC-52), route path 403 `ISOLATION_VIOLATION`; clear error messages |
| WR-3 | Cross-project isolation test passes on SQLite but fails on PostgreSQL (or vice versa) | High | Write test with engine-agnostic semantic assertions; document tie tolerance; ensure same test logic runs on both engines |
| WR-4 | `/api/v1/enrich` exemption not properly narrowed → unauthenticated exposure | High | Implement per-route allow-list; remove blanket exemption; audit all routes under `/api/v1/enrich` |
| WR-5 | Web ingest bị kéo nhầm vào Wave 2 (AC1.8/AC1.9 v1.x đã LOẠI BỎ — không tồn tại trong Jira thật) → scope creep | Medium | Traceability §A chỉ chứa AC2.1–AC2.11; web ingest theo dõi duy nhất tại `SA4E-478`; SM sign-off required for any scope amendment |
| WR-6 *(v2.1 — DISC-H1)* | predicate implementation causes performance degradation on vector search | Medium | Profile query performance with predicate; index mới CHỈ trên `knowledge_chunk_vector.project_id` (`idx_kcv_project_id`, migration 020); `knowledge_entries.project_id` ĐÃ indexed sẵn (`idx_ke_project_id`, `idx_ke_scope_project` — `schema/indexes.ts:40-41`) — KHÔNG tạo trùng; limit result set if needed |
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
> **Figure 2-1 (placeholder pending diagram).** A dedicated Wave 2 system-context drawing is pending; it will place the predicate-protected vector read path between its external actors — the authenticated caller (JWT principal — claims `sub`/`wid`/`pid` + header `X-Project-Id` → `ProjectContext`, v2.1 DISC-M4), the PostgreSQL/pgvector store `sa4e_db_uat`, the local ONNX embedding runtime and the audit sink — and mark the trust boundaries TB1–TB5 (§2.4). Until that drawing exists, the Wave 2 architecture context is carried by this textual description and by the flow diagrams of §B Diagram Set: the vector read path with project isolation (`diagrams/predicate-iscovery.drawio`, validation recorded in §1.4), the JWT auth flow (§B.2) and the two-project isolation test (§B.3).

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
| P10 | `kb-vector-routes.ts` — the existing vector route Hono router | `backend/src/server/routes/kb-vector-routes.ts:30-36` (v2.1 anchor fix — file dài 67 dòng; router factory `createKbVectorRoutes` tại `:30-36`, `api.use('*', jwtAuth)` `:32`) | The routes are extended with new `jwtAuth`-protected endpoints (§3.2) |
| P11 | `jwtAuth` middleware | `backend/src/server/middleware/jwt-auth.ts:89-168` (`createJwtAuth`), export `:203` (v2.1 anchor fix — file thật là `.ts`, không phải `.js`; claims `sub`/`wid`/`pid` `:9`, X-Project-Id `:92`, fallback `pid` `:147`) | Applied to all new vector read routes (§3.2) |
| P12 | `KB_CHUNK_PROD_NOT_ALLOWED` refusal code | `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts:11` (v2.1 — DISC-H2: anchor đã sửa từ `vector/cli-error-codes.ts:9-22` — file đó chứa `KB_VECTOR_*` codes, khác) | Used in migration guard and production refusal (§3.3); guard apply tại `migrations/chunk/cli-contract.ts:113` |
| P13 | `KB_CHUNK_SCHEMA_MISMATCH` refusal code | `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts:15` (v2.1 — DISC-H2) | Used in C2 health verdict (§3.3); reconciler throw tại `ChunkSchemaReconciler.ts:130` + `memory-db-bootstrap.ts:117` |
| P14 | `kb_schema_ledger` — the schema ledger table and health check | `migrations/010-add-knowledge-chunk.ts` / `kb_schema_ledger` | The boot path reads the ledger and refuses schema mutation (§3.3) |
| P15 | `knowledge_chunk_vector` — the per-chunk vector store (Wave 1 deliverable) | `§4.2` | The `project_id` column is added here for the predicate (§3.3) |
| P16 | `knowledge_entries` — the entry store (Wave 1 deliverable) | `backend/src/modules/memory/schema/tables.ts:2-27` | **Đã có cột `project_id` (nullable, `:10`)** — dùng cho scope predicate cùng scope clauses qua `IsolationLayer.buildReadFilter` (`:23-55`); KHÔNG có cột `project` (v2.1 — DISC-H1) |
| P17 *(v2.0, v2.1 anchor fix)* | `fuseRankedList` + RRF_K=60 — the existing RRF fusion helper | `backend/src/engine/retrieval/retrieval-types.ts:124-142` (RRF_K `:124`; hàm `:126-142`; source union `'lexical'\|'vector'\|'graph'` `:128` — khớp đúng 3 legs KB) | **Jira Scope 3 chỉ định tái dùng** — RRF fusion của 3 legs (BM25 → `'lexical'`, vector → `'vector'`, graph → `'graph'`). CẤM viết lại; RRF_K=60 là governed constant (BR-W2-04); TDD v2.0 §5.1.5 |
| P18 *(v2.0, v2.1 — DISC-L2)* | `RRFMerger` — the existing fusion merger | `backend/src/engine/context/rrf-merger.ts:16-34` (shape `{code, memory, graph}` `:17`; weights `:20`) | **Reuse NGUYÊN trạng trên curated-context path** đã wire (`curated-context-service.ts:64-67`). ⚠️ Shape `{code, memory, graph}` KHÔNG khớp 3 legs KB (BM25/vector/graph) — **fusion 3 legs KB dùng `fuseRankedList`** (P17, source union `'lexical'\|'vector'\|'graph'`); ép RRFMerger vào KB legs = redesign primitive (CẤM) |
| P19 *(v2.0)* | `CompositeScorer` — KB composite score (Temporal/Confidence/Superseded/Outcome) | `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` | **Giữ nguyên alongside RRF** (BR-W2-05) — composite score là thành phần ranking governed, không bị RRF thay thế |
| P20 *(v2.0)* | vectorSearch pattern — exact cosine, dimension guard, skip vector hỏng có log | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127` (mẫu đầy đủ `:94-194` gồm hybridSearch RRF) | **Mẫu chuẩn cho vector leg** (Jira Scope 2) — áp lên chunk vectors của KB; brute-force MVP, O(n) ghi nhận |
| P21 *(v2.0)* | filter-before-paging pattern — filters trước paging, chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98` | **Jira Scope 4 chỉ định** — filters được áp dụng TRƯỚC khi paging (AC2.4). CẤM đổi thứ tự filter/paging |
| P22 *(v2.0)* | degrade pattern — degrade kèm log (không silent) | `backend/src/engine/agent-tools/symbol-search.ts:56-71` | **Jira AC2.10 chỉ định** — vector leg lỗi → lexical-only KÈM LOG theo đúng pattern này |
| P23 *(v2.0)* | `BudgetAllocator` — progressive disclosure full/signature/reference | `backend/src/engine/context/budget-allocator.ts:18-61` | **Jira Scope 5 chỉ định tái dùng** — context packaging theo token budget (AC2.5). CẤM viết lại |
| P24 *(v2.0, v2.1 anchor fix — DISC-M3)* | `TokenBudgetManager` — token budget accounting | `backend/src/engine/context/token-budget-manager.ts:95-132` (hàm `assemble(sections, budget)`) | **Jira Scope 5 chỉ định tái dùng** — budget accounting cho packaged context (AC2.5). CẤM viết lại |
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
| K4 | Route — `GET /api/v1/kb/chunk/stats` (with project_id) | **exists — extend** *(v2.1 anchor fix)* | Chunk-store counters with project-level filtering — **route ĐÃ tồn tại** cùng project filter sẵn | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:22` + `kb-chunk-stats.ts:56-59` (đã `WHERE project_id = ?`) — KHÔNG phải file mới tại `server/routes/` (v2.0 ghi sai path) |
| K5 | Route — `GET /api/v1/kb/chunk/health` (with project_id) | **exists — extend** *(v2.1 anchor fix)* | Chunk-store health verdict with project-level filtering | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:23` — route ĐÃ tồn tại |
| K6 | Route — `GET /api/v1/kb/quarantine` (with project_id filter) | **exists — extend** *(v2.1 anchor fix)* | List quarantine entries filtered by project_id | `backend/src/modules/memory/server/routes/kb-quarantine-routes.ts:30` — route ĐÃ tồn tại |
| K7 | Route — `POST /api/v1/kb/quarantine/:quarantineId/review` (with KB_PROMOTE) | **exists — extend** *(v2.1 anchor fix)* | Review quarantine with `KB_PROMOTE` permission check + project_id filtering | `backend/src/modules/memory/server/routes/kb-quarantine-routes.ts:38` (review), `:119-121` (`KB_FORBIDDEN` 403 khi thiếu KB_PROMOTE); permission check `kb-route-scope.ts:34-39` |
| K8 | Route — `GET /api/v1/kb/audit` (with project_id filter) | **exists — extend** *(v2.1 anchor fix)* | Audit read with project_id, operation, actor, entry_id filtering | `backend/src/modules/memory/server/routes/kb-audit-routes.ts:44-45` (route ĐÃ tồn tại; `:7` — conflicting `project_id` param bị từ chối, luôn dùng authenticated project) |
| K9 | Migration 020 — `project_id` column + index on `knowledge_chunk_vector` | new | Adds `project_id` column, index, and `KB_CHUNK_PROD_NOT_ALLOWED` guard | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| K10 | Two-project isolation test framework | new | Test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` |
| K11 *(v2.0)* | **QueryEmbedder leg** — embed query text bằng đúng model lúc index | modified | Query embed + model/dimension guard fail-closed (lệch → reject + log, không trả điểm sai). Tái dùng P25 | `backend/src/engine/parsers/embedding/EmbeddingService.ts:66-92`; `backend/src/modules/memory/engine/core.ts` (search path) |
| K12 *(v2.0, v2.1 anchor fix)* | **VectorLeg** — cosine similarity trên KB chunk vectors | new | Exact cosine trên `knowledge_chunk_vector` chunk vectors (Wave 1); dimension guard; skip vector hỏng có log; brute-force MVP O(n). Áp pattern P20 | `backend/src/engine/retrieval/snapshot-retrieval.ts:94-127`; `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (write point); `backend/src/admin/db/kb-embeddings.ts:89-109` (read point hiện tại — `getVectorEmbeddings`; v2.0 ghi `:65-83` là vùng sai — đó là row-mapping/hasEmbeddingColumn) |
| K13 *(v2.0)* | **BM25Leg / FTS** — lexical search leg | modified | FTS lexical leg trên `knowledge_fts`; parity SQLite + PostgreSQL (sửa leg SQLite-only trong curated-context). Có project/scope filter fail-closed | `backend/src/modules/memory/engine/core.ts:57-146`; `backend/src/engine/context/curated-helpers.ts:53-77` (parity fix) |
| K14 *(v2.0, v2.1 anchor fix)* | **GraphLeg** — graph query leg có ranking | modified | Graph query có ranking (thay LIKE-based không ranking); project/scope filter fail-closed; fallback mở rộng ngoài Pega-pattern/0-hit | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE), `:29-32` (projectId filter hiện optional), `:36` (ORDER BY label ASC — không ranking); `backend/src/modules/memory/dispatchers/search.ts:36` (fallback condition — v2.0 ghi `:20-34`, thiếu dòng điều kiện thật) |
| K15 *(v2.0, v2.1 — DISC-L2)* | **RRF fusion stage** — hợp nhất 3 legs | new | `fuseRankedList` + RRF_K=60 (P17 — vehicle đúng shape 3 legs KB: source union `'lexical'\|'vector'\|'graph'`); composite score giữ nguyên (P19). `RRFMerger` (P18) KHÔNG tham gia stage này — giữ trên curated-context path. Filter-trước-fuse hoặc fuse-per-project để không trộn cross-project (S-13) | `backend/src/engine/retrieval/retrieval-types.ts:124-142`; `backend/src/modules/memory/evolution/CompositeScorer.ts:40-58` (`computeCompositeScore`), `:68-85` (`calculateFinal`); RRFMerger: `backend/src/engine/context/rrf-merger.ts:16-34` + wiring `curated-context-service.ts:64-67` |
| K16 *(v2.0)* | **Filter pipeline** — 9 loại filters | new | scope/project/type/tier/tags/source_prefix/module/page/heading; fail-closed; filter-before-paging (P21) chống starve | `backend/src/engine/agent-tools/symbol-search.ts:90-98`; `backend/src/modules/memory/dispatchers/search.ts` (filter injection) |
| K17 *(v2.0, v2.1 anchor fix — DISC-M3)* | **Packaging stage** — context packaging theo token budget | new | `BudgetAllocator` progressive disclosure + `TokenBudgetManager` (P23/P24); nhãn nguồn từng segment (file + page/heading + chunk id) | `backend/src/engine/context/budget-allocator.ts:18-61`; `backend/src/engine/context/token-budget-manager.ts:95-132` (`assemble`); `backend/src/engine/context/curated-context-service.ts:40-90` (builder precedent) |
| K18 *(v2.0)* | **Degrade handler** — lexical-only fallback kèm log | new | Vector leg lỗi →lexical-only KÈM LOG (operation, reason, timestamp, actor); cấm silent. Áp pattern P22 | `backend/src/engine/agent-tools/symbol-search.ts:56-71`; `backend/src/modules/memory/engine/core.ts` (catch path) |
| K19 *(v2.0, v2.1 anchor fix — DISC-M1)* | **Tool-description sync** — đồng bộ mô tả ↔ code | modified | `mem_search` description khớp code 100%; `kb_graph_query` ranking; `find_tools` threshold; `mem_search` thiếu projectId → lỗi rõ ràng | `backend/src/modules/memory/definitions/search.ts:8`; `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:83-94` (handler chỉ đọc `query`+`top_k` tại `:84-85`); `backend/src/modules/memory/dispatchers/search.ts:24` (v2.0 ghi `:23` — line thật của hành vi "No knowledge found" im lặng là `:24`) |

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
| 1 | Query intake | KB consumer / tool call (`mem_search`) | Query text + project context — header `X-Project-Id` / JWT claim `pid` → `createProjectContext` *(v2.1 — DISC-M4: JWT claims thật là `sub`/`wid`/`pid`, KHÔNG có claim `project_id`/`scope`/`role`)* | Request mang authenticated project context (`ProjectContext`) | **jwtAuth** | 401 nếu không/invalid JWT; thiếu project context → `PROJECT_CONTEXT_REQUIRED` (tool path, IC-52) |
| 2 | Embed query | QueryEmbedder leg (K11, P25) | Query text | Query vector 384-dim, cùng model lúc index | **model guard — fail-closed (AC2.2)** | Lệch model/dimension → reject + log, KHÔNG trả điểm sai; không embed im lặng |
| 3a | Vector leg | VectorLeg (K12, P20) | Query vector + chunk vectors | Ứng viên similarity (cosine) | **project filter fail-closed (IC-42)** | Vector leg lỗi → nhánh degrade (bước 3d) |
| 3b | BM25 leg | BM25Leg/FTS (K13) | Query text | Ứng viên lexical (FTS/BM25) | **project/scope filter fail-closed (IC-43)** | Lỗi engine-specific không bị nuốt (AC2.9) |
| 3c | Graph leg | GraphLeg (K14) | Query text / graph pattern | Ứng viên graph có ranking | **project/scope filter fail-closed (IC-44)** | Fallback mở rộng hybrid; không regress Pega-pattern path |
| 3d | Degrade branch | Degrade handler (K18, P22) | Vector leg error | Lexical-only results **KÈM LOG** (operation, reason, timestamp, actor) | **log bắt buộc (AC2.10)** | Cấm silent degrade; log entry phải nhìn thấy được |
| 4 | RRF fuse | RRF fusion stage (K15, P17/P19 — v2.1 DISC-L2: KHÔNG dùng P18 RRFMerger cho legs KB) | 3 ranked lists (BM25 → `'lexical'`, vector → `'vector'`, graph → `'graph'`) | Unified ranking: `fuseRankedList` RRF_K=60 + composite score giữ nguyên | **không trộn cross-project (S-13)** | Filter trước fuse hoặc fuse per-project |
| 5 | Filters fail-closed | Filter pipeline (K16) | Unified ranking + 9 filter types (scope/project/type/tier/tags/source_prefix/module/page/heading) | Filtered ranking | **fail-closed (AC2.3)** | Thiếu/mâu thuẫn project context → lỗi rõ ràng (AC2.8), không partial results |
| 6 | Top-k + filter-before-paging | Filter pipeline (K16, P21) | Filtered ranking + page params | Page đủ dữ liệu | **anti-starvation (AC2.4)** | Filters áp TRƯỚC paging; page không rỗng khi filter loại nhiều |
| 7 | Context packaging | Packaging stage (K17, P23/P24) | Ranked results + token budget | Packaged context trong budget; **mỗi đoạn kèm nhãn nguồn** (file + page/heading + chunk id) | **budget + source label (AC2.5)** | Vượt budget → progressive disclosure level, không cắt cụt không nhãn |
| 8 | Response + audit | Service + AuditService | Packaged context + ranked results | `{ data, error }` envelope + audit rows (actor attribution B-22) + degrade log khi vector leg lỗi | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` aborts operation |

**Flow E2E-VR1 — AC2.6 sub-design: tenant isolation trên vector leg (authenticated)** *(retained từ v1.x — predicate isolation layer; mở rộng sang BM25/graph legs qua IC-43/IC-44)*

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Authenticated request | JWT auth middleware | JWT (claims `sub`/`wid`/`pid` — `jwt-auth.ts:9`) + header `X-Project-Id` (`:92`); fallback `payload.pid` (`:147`) → `createProjectContext(projectId, userId)` (`:97-98`) *(v2.1 — DISC-M4)* | Principal + `ProjectContext` | **jwtAuth** | 401 Unauthorized if no/invalid JWT |
| 2 | Predicate evaluation | Vector read service | `ProjectContext.projectId` (từ `X-Project-Id`/`pid`) + scope clauses WORKSPACE/PROJECT/SHARED (`IsolationLayer.buildReadFilter` `:23-55`) vs `project_id` trong stores | Filtered query result | **fail-closed** (`1=0` khi thiếu projectId — `IsolationLayer.ts:27-29`) | 403 ISOLATION_VIOLATION if predicate fails |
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
| IC-45 *(v2.1 — DISC-L2)* | RRF fusion: `fuseRankedList` + RRF_K=60 cho 3 legs KB; composite score KB giữ nguyên. `RRFMerger` KHÔNG dùng cho legs KB — giữ curated-context path | 3 ranked lists (BM25 → `'lexical'`, vector → `'vector'`, graph → `'graph'`) | Unified ranking: RRF score = Σ 1/(60 + rank_i) **+** composite score (Temporal/Confidence/Superseded/Outcome) nguyên vẹn | — (fusion không từ chối; lỗi fusion là lỗi lập trình → fail loudly) | RRF_K=60 là **governed constant** — không chỉnh per-request (BR-W2-04); composite score KHÔNG bị RRF thay thế (BR-W2-05); fusion không trộn kết quả cross-project (S-13: filter trước fuse hoặc fuse per-project); CẤM ép `RRFMerger` shape `{code,memory,graph}` vào legs KB (reshaping = redesign) | `backend/src/engine/retrieval/retrieval-types.ts:126-142` (`fuseRankedList`; RRF_K=60 `:124`; source union `'lexical'\|'vector'\|'graph'` `:128`); composite: `backend/src/modules/memory/evolution/CompositeScorer.ts:40-58` (`computeCompositeScore`), `:68-85` (`calculateFinal`); RRFMerger (curated path only): `backend/src/engine/context/rrf-merger.ts:16-34` + `curated-context-service.ts:64-67`; AC2.3; BR-W2-04/05; TDD v2.0 §5.1.5 |
| IC-46 | Filters 9 loại fail-closed: scope/project/type/tier/tags/source_prefix/module/page/heading | Unified ranking + filter params từ caller (mặc định bind từ JWT context) | Filtered ranking chỉ chứa kết quả khớp MỌI filter được cung cấp | `ISOLATION_VIOLATION` (scope/project); `INVALID_FILTER` cho filter params malformed | Filters scope/project là bắt buộc từ JWT — caller body KHÔNG được override; thiếu project context → lỗi rõ ràng (IC-52), không partial results (BR-W2-03) | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (filter pipeline pattern); `backend/src/modules/memory/dispatchers/search.ts` (filter injection); AC2.3; BR-W2-03 |
| IC-47 | Filter-before-paging chống starve: filters áp dụng TRƯỚC khi paging | Filtered result set + page/limit params | Page luôn đủ dữ liệu trong giới hạn corpus đã filter | — | KHÔNG paging trước rồi mới filter; với filter loại bỏ nhiều kết quả, page vẫn đủ dữ liệu (test chống starve — TC-16); đổi thứ tự là vi phạm contract | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (pattern Jira Scope 4 chỉ định); AC2.4; BR-W2-06 |
| IC-48 *(v2.1 anchor fix — DISC-M3)* | Context packaging: `BudgetAllocator` progressive disclosure + `TokenBudgetManager`; MỖI đoạn kèm nhãn nguồn | Ranked results + token budget limit | Packaged context trong budget; mỗi segment kèm **file + page/heading + chunk id** | Chunk thiếu metadata nguồn → segment đánh dấu best-effort hoặc loại trừ theo quyết định SA (ghi nhận, không silent) | Vượt budget → xuống progressive disclosure level (full → signature → reference), KHÔNG cắt cụt không nhãn; 100% segment có nhãn nguồn đầy đủ hoặc bị loại trừ có ghi nhận; CẤM viết lại BudgetAllocator/TokenBudgetManager | `backend/src/engine/context/budget-allocator.ts:18-61` (progressive disclosure); `backend/src/engine/context/token-budget-manager.ts:95-132` (`assemble` — budget accounting); `backend/src/engine/context/curated-context-service.ts:40-90` (builder precedent); AC2.5; BR-W2-07 |
| IC-49 | `mem_search` description khớp code 100% hành vi thực tế | Tool definition text | Mô tả: FTS (BM25) + vector + graph hợp nhất RRF với filters fail-closed (hành vi sau Wave 2) | Description ↔ code behavior diff ≠ 0 là FAIL (AC2.7) | Mọi thay đổi hành vi search PHẢI đi kèm cập nhật description trong cùng thay đổi; review toàn bộ tool definitions trước gate (M3) | `backend/src/modules/memory/definitions/search.ts:8` (mô tả "BM25 + vector + graph" — hiện lệch) vs `backend/src/modules/memory/engine/core.ts:57-146` (code chỉ FTS + composite + graph fallback Pega-only); AC2.7; BR-W2-10 |
| IC-50 | `kb_graph_query` có ranking (thay cơ chế LIKE-based, không ranking) | Graph query params | Ranked graph results (FTS/ranking) | — | Query LIKE-based không ranking của v1.x phải được thay bằng FTS/ranking; kết quả trả về có thứ tự ranking nhìn thấy được | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based hiện tại); AC2.7; BR-W2-11 |
| IC-51 | `find_tools` áp dụng threshold đã khai báo | Query text + threshold param | Chỉ tools có score ≥ threshold được trả về | — | Handler PHẢI đọc và áp dụng threshold — khai báo threshold rồi bỏ qua (hành vi hiện tại) là vi phạm contract | `backend/src/modules/orchestration/OrchestrationModule.ts:152` (khai báo threshold) vs `:84-85` (handler bỏ qua — phải sửa); AC2.7; BR-W2-11 |
| IC-52 *(v2.1 anchor fix — DISC-M1)* | `mem_search` thiếu projectId → lỗi rõ ràng, không "No knowledge found" im lặng | Tool call không có project context (`X-Project-Id`/`pid` → `ProjectContext.projectId`) | Error rõ ràng: project context required — phân biệt với zero-result hợp lệ | `PROJECT_CONTEXT_REQUIRED` (error rõ ràng, không chuỗi rỗng) | Zero-result do thiếu project context KHÔNG được trả như "không tìm thấy gì"; phải là lỗi nhận thức được (khác với zero-result hợp lệ khi corpus rỗng) | `backend/src/modules/memory/dispatchers/search.ts:24` — `if (!scopeCtx?.projectId) return 'No knowledge found for "${query}"';` (v2.0 ghi `:23` — line thật là `:24`; `:23` là check `query` rỗng); AC2.8; BR-W2-09 (v2.0) |
| IC-53 | Curated-context parity PostgreSQL: memory leg không truy vấn `knowledge_fts` SQLite-only và không nuốt lỗi | Curated-context request trên PostgreSQL | Cùng semantic assertions pass trên cả SQLite và PostgreSQL; lỗi engine-specific surfaced (log/lỗi), không nuốt | Lỗi query surfaced — không swallow | PostgreSQL không có `knowledge_fts` (SQLite-only) → curated-context memory leg phải dùng chiến lược tương đương trên PG; lỗi bị nuốt là vi phạm parity (AC2.9) | `backend/src/engine/context/curated-helpers.ts:53-77` (knowledge_fts SQLite-only + lỗi bị nuốt); AC2.9; BR-W2-12 |
| IC-54 *(v2.1 anchor fix)* | Graph fallback mở rộng theo hybrid (không chỉ Pega-pattern/0-hit) | Graph fallback trigger condition | Fallback chạy theo điều kiện hybrid thiết kế mới; Pega-pattern path giữ nguyên là regression test | — | Mở rộng fallback theo hướng **additive** — không phá hành vi Pega-pattern hiện hữu; điều kiện fallback mới documented trong TDD (SA owns) | `backend/src/modules/memory/dispatchers/search.ts:36` (điều kiện graph fallback hiện tại — `results.length === 0 && !narrowed && isPegaQuery(query)`; PEGA_PATTERNS `graph-fallback.ts:15`, `isPegaQuery` `:40-41`); Jira Scope 6(f); BRD v2.0 §1.1 item 6 |
| IC-55 | Degrade lexical-only KÈM LOG — cấm silent degrade | Vector leg error (exception/timeout/corpus lỗi) | Lexical-only results (BM25/graph legs vẫn chạy) + log entry cấu trúc: operation, reason, timestamp, actor | Log entry bắt buộc nhìn thấy được; degrade silent là FAIL test (WR-14) | Vector leg lỗi → KHÔNG trả nguyên trạng lỗi cho user mà degrade sang lexical-only, nhưng log bắt buộc tồn tại; không có silent path nào trong code (catch không log = vi phạm) | `backend/src/engine/agent-tools/symbol-search.ts:56-71` (pattern degrade kèm log — Jira AC2.10 chỉ định); AC2.10; BR-W2-08 |

**Hybrid ICT minimum:** 15 rows (IC-41 through IC-55). Mỗi row có `file:line` anchor trỏ tới đúng vị trí code mà contract ràng buộc.

#### 3.1.2 Predicate Isolation ICT — AC2.6 sub-design (IC-01…IC-40, giữ nguyên văn từ v1.x)

<!-- TA enrichment -->
> **TA Note — how to read this table.** Each row is one **interface** the Wave 2 implementation touches: a function, a class, a route, a CLI alias or a store. The `Contract` column states the obligation the implementation must honour; the `Evidence` column names the code anchor that proves the obligation is real and not invented. Every row has a `file:line` anchor; a developer can open it and see the behaviour this FSD binds to. **Minimum 40 rows required.**
>
> **TA Note — v2.0 rehome.** Bảng IC-01…IC-40 này được giữ NGUYÊN VĂN từ FSD v1.x. Trong scope v2.0 nó là **thiết kế con cho AC2.6** (tenant isolation trên vector leg) và hỗ trợ AC2.3 (filters fail-closed), AC2.8 (explicit zero-result), AC2.9 (isolation test dual-engine). Contract tương đương cho BM25 leg và graph leg là IC-43/IC-44 (§3.1.1); enforcement trên cả 3 legs là S-11/S-12/S-13 (§7.1).

<!-- TA enrichment (v2.1) -->
> **TA Note — v2.1 amendments (DISC-M2/M4 + anchor re-verification against real code).** Bảng dưới đây được amend tại các điểm sau — NHƯNG scope thiết kế con AC2.6 KHÔNG đổi:
>
> 1. **DISC-M4 (vocabulary)**: các row mô tả "`project_id` from JWT" / "`scope` from JWT" / "`role` claim" được sửa theo code thật: project identity đến qua **header `X-Project-Id`** (`jwt-auth.ts:92`) fallback **claim `pid`** (`:147`) → `createProjectContext(projectId, userId)` (`:97-98`); JWT claims thật = `sub`/`wid`/`pid` (+`pids` `:193-199`) — **KHÔNG có claim `scope`, KHÔNG có claim `role`, KHÔNG có claim `project_id`**. "Scope" trong design = **scope clauses** WORKSPACE/PROJECT/SHARED của `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`; fail-closed `1=0` `:27-29`), kết hợp `project_id`. Mapping đầy đủ: TDD v2.0 §6.2.
> 2. **DISC-M2 (IC-10)**: admin cross-project qua `role: admin` claim — **KHÔNG implement trong Wave 2** (jwt-auth.ts không có role claim/check — grep verify). BR-W2-15 (BRD v2.0 §2.4) là design decision không phải AC Jira; TDD v2.0 §6.5 quyết định không implement. Mọi cross-project read trong Wave 2: 403.
> 3. **DISC-H1 (IC-03/IC-06/IC-16/IC-28)**: `knowledge_entries` KHÔNG có cột `project` — cột thật là **`project_id` (nullable, `schema/tables.ts:10`)** đã indexed (`schema/indexes.ts:40-41`). Predicate trên entries = `project_id` + scope clauses qua `IsolationLayer`.
> 4. **Anchor re-verify (tự grep/đọc code thật 2026-12-19)**: IC-08 `HttpRouteRegistrar-routes.ts:62`→`:63-65`; IC-09 exemption nằm ở `HttpRouteRegistrar-middleware.ts:27-28` (KHÔNG phải jwt-auth); IC-13/IC-14/IC-15/IC-29 trỏ **planned deliverables** (file chưa tồn tại — đánh dấu rõ); IC-17 → `memory-db-bootstrap.ts:106-119`; IC-18/IC-19/IC-20 → guard `KB_CHUNK_*` thật tại `migrations/chunk/cli-contract.ts:113/:157`, `ChunkSchemaReconciler.ts:130`, `cli-error-codes.ts:11/:15/:17/:18` (KHÔNG phải `vector/` — DISC-H2); IC-23…IC-27/IC-39/IC-40 → route files thật tại `backend/src/modules/memory/server/routes/` (KHÔNG phải `backend/src/server/routes/`); IC-26 KB_PROMOTE → `kb-route-scope.ts:34-39` + `kb-quarantine-routes.ts:119-121`; IC-32 → `dispatchers/crud-actions.ts:16-19`; IC-35 → `ingest-file-pipeline.ts:80` + `IsolationLayer.ts:84-86/:92-106` (file `crud-ingest-file.ts` chỉ 28 dòng — anchor `:94` không tồn tại).

| # | Contract | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|----------|-------|--------|-----------------|----------------------|----------|
| IC-01 *(v2.1 — DISC-M4)* | Inject `project_id` predicate on `knowledge_chunk_vector` read path (ANN) | `ProjectContext.projectId` (từ header `X-Project-Id` / claim `pid` — `jwt-auth.ts:92/:147`), the ANN query | The ANN query with `WHERE project_id = {ctx.projectId}` | `ISOLATION_VIOLATION` | A missing or mismatched project context produces `1=0` predicate (pattern đã shipped: `IsolationLayer.ts:27-29`), never an unfiltered ANN read | `backend/src/modules/memory/vector/vector-store.ts:126-150` (the ANN read path `annSearch` — injection site của Wave 2; B-20: predicate chưa wire) |
| IC-02 *(v2.1 — DISC-M4)* | Inject `project_id` predicate on `knowledge_chunk_vector` read path (exact scan) | `ProjectContext.projectId`, the exact-scan query | The exact-scan query with `WHERE project_id = {ctx.projectId}` | `ISOLATION_VIOLATION` | A missing or mismatched project context produces `1=0` predicate, never an unfiltered exact scan | `backend/src/modules/memory/vector/vector-store.ts:186-195` (the exact candidates read path `exactCandidates`, before row return — injection site) |
| IC-03 *(v2.1 — DISC-H1/M4)* | Inject scope predicate trên `knowledge_entries` query = `project_id` + scope clauses WORKSPACE/PROJECT/SHARED | `ProjectContext` (projectId + userId), the entries query | The entries query with predicate `buildReadFilter(ctx)` — `(scope='WORKSPACE' AND user_id=? AND project_id=?) OR (scope='PROJECT' AND project_id=?) OR (scope='SHARED' AND grant exists)` | `ISOLATION_VIOLATION` | A missing project context produces `1=0` predicate (`IsolationLayer.ts:27-29`), never an unfiltered entry query. ⚠️ KHÔNG có cột `project` trong `knowledge_entries` — cột thật là `project_id` nullable (`schema/tables.ts:10`) | `backend/src/modules/memory/IsolationLayer.ts:23-55` (`buildReadFilter` — shipped), `:61-76` (`validateReadAccess` post-fetch) |
| IC-04 *(v2.1 — DISC-M4)* | Fail-closed: thiếu project context (`X-Project-Id` trống + không có claim `pid`) → reject operation | Request không có project context (header + claim đều thiếu) | Tool path: `PROJECT_CONTEXT_REQUIRED`; route path: 403 Forbidden + `ISOLATION_VIOLATION` | `PROJECT_CONTEXT_REQUIRED` / `ISOLATION_VIOLATION` | Never return vector/entry data when project context is absent. ⚠️ `jwtAuth` shipped KHÔNG tự return 403 khi thiếu project (nó commit context rỗng — `jwt-auth.ts:97-106`); fail-closed là nghĩa vụ của **predicate layer** (IC-01…IC-03) + filter pipeline (IC-46/IC-52) — Wave 2 wiring | Precedent fail-closed đã shipped: `backend/src/modules/memory/IsolationLayer.ts:27-29`; jwt-auth context commit: `backend/src/server/middleware/jwt-auth.ts:89-106` (v2.0 ghi `jwt-auth.js:38-45` — anchor không tồn tại) |
| IC-05 *(v2.1 — DISC-M4)* | Fail-closed: project context mismatch (context ≠ vector store rows) → reject operation | `ProjectContext.projectId` ≠ `knowledge_chunk_vector.project_id` | 403 Forbidden + `ISOLATION_VIOLATION` error with message | `ISOLATION_VIOLATION` | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never return vector data cross-tenant | `backend/src/modules/memory/vector/vector-store.ts:126-150` (the ANN read path — mismatch response theo contract Wave 2); error format: BR-W2-10 v1.x / S-10 |
| IC-06 *(v2.1 — DISC-H1/M4)* | Fail-closed: entry ngoài scope/project context → reject operation | `ProjectContext` ≠ entry's `project_id`/`scope` clause | 403 Forbidden + `ISOLATION_VIOLATION` error | `ISOLATION_VIOLATION` | "Scope mismatch. Required project: {required}, found: {found}" — never return entry data cross-tenant. ⚠️ So sánh trên cột `project_id` + scope clauses (KHÔNG có cột `project`) | `backend/src/modules/memory/IsolationLayer.ts:61-76` (`validateReadAccess` — shipped: entry WORKSPACE phải khớp user_id+project_id; PROJECT phải khớp project_id; không khớp → undefined) |
| IC-07 | jwtAuth protection on all vector read routes | `Authorization: Bearer <jwt>` header | 401 Unauthorized if no/invalid JWT | `UNAUTHORIZED` | No vector read endpoint is auth-exempt; all routes require valid JWT | `backend/src/server/routes/kb-vector-routes.ts:32` (the `api.use('*', jwtAuth)` line) |
| IC-08 *(v2.1 anchor fix)* | No auth-exempt routes on `/api/v1/kb/vector/*` family | Any route under `/api/v1/kb/vector/` | 401 if unauthenticated, 403 if auth but project mismatch | `UNAUTHORIZED`, `ISOLATION_VIOLATION` | **KHÔNG** any route under `/api/v1/kb/vector/*` is exempt from `jwtAuth` | `backend/src/server/HttpRouteRegistrar-routes.ts:63-65` (mount `createKbApiRoutes` + `createKbVectorRoutes` — v2.0 ghi `:62` là dòng trống); `jwtAuth` nằm TRONG router: `kb-vector-routes.ts:32` |
| IC-09 *(v2.1 anchor fix)* | Narrow `/api/v1/enrich` exemption to per-route allow-list | The blanket `/api/v1/enrich` exemption | Per-route allow-list only, no broad exemption | `KB_ENRICH_EXEMPT_VIOLATION` | The blanket exemption is removed; each `/api/v1/enrich` sub-route has explicit auth. ⚠️ C5/B-21 = **CARRY** (§1.5) — không phải gate Wave 2; đây là design constraint cho enrich backlog ticket | Exemption thật nằm ở `backend/src/server/HttpRouteRegistrar-middleware.ts:27-28` (`path.startsWith('/api/v1/enrich')` — public cho SA4E-387 UAT); KHÔNG phải jwt-auth (v2.0 ghi `jwt-auth.js:52-58` — anchor không tồn tại) |
| IC-10 *(v2.1 — DISC-M2: KHÔNG implement Wave 2)* | ~~Admin cross-project access only with `role: admin` JWT claim~~ **NOT IMPLEMENTED in Wave 2** | — (không có role claim trong code) | — | `ISOLATION_VIOLATION` (mọi cross-project read trong Wave 2: 403) | **jwt-auth.ts KHÔNG có role/admin claim nào** (grep verify 2026-12-19 — chỉ có 2 import `admin/*` tại `:16-17`). BR-W2-15 (BRD v2.0 §2.4) là design decision carry từ v1.x AC1.11, KHÔNG phải AC Jira → **TDD v2.0 §6.5 quyết định: Wave 2 KHÔNG implement admin cross-project path** (tránh mở rộng surface bảo mật ngoài scope). Giữ làm documented future exception (cần role claim support trong jwt-auth + audit scope riêng — ticket riêng nếu cần) | v2.0 cite `jwt-auth.js:62-68` là "admin role check" — **anchor KHÔNG tồn tại** (file thật `.ts`; `:62-68` vùng `decodeJwtPayload`/`verifyHs256` helpers). Quyết định: TDD v2.0 §6.5; DISCREPANCY.md DISC-M2 |
| IC-11 | Audit logging: every vector read operation carries entry/chunk, project and non-null actor | Vector read operation | Audit row with `entry_id`, `project_id`, `actor` (non-null) | `KB_AUDIT_WRITE_FAILED` | A failed audit write aborts the governed operation | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the audit row write) |
| IC-12 | Error message format on predicate fail: "Project context required or project mismatch" | The predicate failure condition | The exact error message in the response | `ISOLATION_VIOLATION` | Message is "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal details | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error message formatting) |
| IC-13 *(v2.1 — planned file)* | Two-project isolation test on SQLite | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on SQLite | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on SQLite | ⚠️ **PLANNED deliverable** — `SA4E-461-TwoProjectIsolation.test.ts` CHƯA tồn tại (K10, DEV Phase 5 — TDD §5.3); pattern tham chiếu đã shipped: `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` |
| IC-14 *(v2.1 — planned file)* | Two-project isolation test on PostgreSQL | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on PostgreSQL | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on PostgreSQL | ⚠️ **PLANNED deliverable** — cùng file planned với IC-13; pattern: `SA4E-331-CrossProjectIsolation.test.ts` |
| IC-15 *(v2.1 — planned file)* | Chunk-vector `project_id` column exists and is indexed | `knowledge_chunk_vector` table schema | `project_id` column with index; query uses `WHERE project_id = ?` | none (structural) | Index exists; predicate can be injected efficiently | ⚠️ **PLANNED deliverable** — `migrations/020-add-knowledge-chunk-project-id.ts` CHƯA tồn tại (migration 001–010 hiện có; 011–019 chưa dùng; DISC-L1); DDL thiết kế: TDD v2.0 §4.2 (PG) / §4.3 (SQLite); hiện tại `knowledge_chunk_vector` (010 DDL `:39-42`) CHƯA có cột `project_id` |
| IC-16 *(v2.1 — DISC-H1)* | `knowledge_entries.project_id` column exists and is queryable | `knowledge_entries` table schema | `project_id` column available for scope predicate (cùng scope clauses) | none (structural) | Column exists; query can inject predicate efficiently qua `IsolationLayer.buildReadFilter` | `backend/src/modules/memory/schema/tables.ts:2-27` (DDL — cột `project_id TEXT DEFAULT NULL` tại `:10`); indexes `schema/indexes.ts:40-41`. ⚠️ KHÔNG có cột tên `project` — v2.0 mô tả sai (DISC-H1) |
| IC-17 *(v2.1 anchor fix)* | Migration 010 is read-only boot path; 020 adds `project_id` column | The migration registry | Migration 009/010 never auto-apply at boot (CONTROLLED-ONLY); 020 sẽ cùng pattern | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot path reads/reconciles ledger read-only, never mutates schema for 009/010/020 | `backend/src/modules/memory/memory-db-bootstrap.ts:106-119` (`reconcileChunkSchemaReadOnly` — read-only; throw `KB_CHUNK_SCHEMA_MISMATCH` `:117`); comment CONTROLLED-ONLY `:92-94`; boot scan test: `migrations/chunk/__tests__/kb-chunk-boot-scan.test.ts` |
| IC-18 *(v2.1 — DISC-H2 anchor fix)* | `KB_CHUNK_PROD_NOT_ALLOWED` guard on write operations | Any write/migration-apply to `sa4e_db` | Write refused with `KB_CHUNK_PROD_NOT_ALLOWED` | `403` / CLI refusal exit code 2 | Production write is blocked unless explicit prod allowance is set | `backend/src/modules/memory/migrations/chunk/cli-contract.ts:113` (the prod refusal — `CLI_ERROR_CODES.PROD_NOT_ALLOWED`); code definition `migrations/chunk/cli-error-codes.ts:11`. ⚠️ KHÔNG phải `vector/cli-contract.ts` (file đó là guard `KB_VECTOR_*` — DISC-H2) |
| IC-19 *(v2.1 — DISC-H2 anchor fix)* | `KB_CHUNK_SCHEMA_MISMATCH` health verdict on schema drift | C2 health check / boot reconciliation | Health returns `verdict: FAIL`, reason `KB_CHUNK_SCHEMA_MISMATCH` | `503` | Schema drift is detected and reported; writes are refused | `backend/src/modules/memory/migrations/chunk/ChunkSchemaReconciler.ts:130` (reasonCode `SCHEMA_MISMATCH`); throw tại boot: `memory-db-bootstrap.ts:117`; code definition `migrations/chunk/cli-error-codes.ts:15`. ⚠️ KHÔNG phải `vector/cli-contract.ts:132-144` (vùng đó là write/backup guard `KB_VECTOR_*` — DISC-H2) |
| IC-20 *(v2.1 — DISC-H2 anchor fix)* | `KB_CHUNK_SCHEMA_MISMATCH` on promotion re-run | Quarantine review promotion | Schema must be ready before promotion re-runs pipeline | `KB_CHUNK_SCHEMA_MISMATCH` | Promotion is refused if schema mismatch | `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts:15` (the refusal code — v2.0 trỏ `vector/cli-error-codes.ts:9-22` là SAI file, file đó chứa `KB_VECTOR_*`); cùngCodes: `:11` PROD, `:17` ROLLBACK_NOT_SUPPORTED, `:18` BOOT_AUTO_APPLY |
| IC-21 *(v2.1 — DISC-M4)* | Vector read với thiếu project context returns 403, not 401 | Request without project context (`X-Project-Id` + `pid` đều thiếu) | 403 Forbidden + `ISOLATION_VIOLATION` | `ISOLATION_VIOLATION` | Missing project context is an authz failure (403), not an authn failure (401 — chỉ dùng cho missing/invalid JWT, `jwt-auth.ts:108-113`) | Precedent fail-closed: `backend/src/modules/memory/IsolationLayer.ts:27-29` (`1=0`); jwt-auth chỉ xử lý authn (401 `AUTH_REQUIRED`/`TOKEN_INVALID` `:108-121`) — authz predicate là Wave 2 wiring (IC-04) |
| IC-22 | Scope predicate defaults to caller's project when not specified | Omit `scope` from JWT or query | Defaults to the caller's authenticated project | none (behavioral) | If omitted, the predicate uses the session project — never "all" | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` (the scope clause builder) |
| IC-23 *(v2.1 anchor fix)* | Knowledge chunk stats endpoint with project_id filter | `GET /api/v1/kb/chunk/stats?project_id=XXX` | Counters filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own counters | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:22` (route, ĐÃ tồn tại) + `kb-chunk-stats.ts:56-59` (builder — đã `WHERE project_id = ?`). ⚠️ v2.0 ghi `backend/src/server/routes/` — path SAI (file thật dưới `modules/memory/server/routes/`) |
| IC-24 *(v2.1 anchor fix)* | Knowledge chunk health endpoint with project_id filter | `GET /api/v1/kb/chunk/health?project_id=XXX` | Health verdict filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own health | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:23` (route ĐÃ tồn tại) + `kb-chunk-stats.ts` (health builder) — path đã sửa (v2.0 ghi `server/routes/`) |
| IC-25 *(v2.1 anchor fix)* | Quarantine list filtered by project_id | `GET /api/v1/kb/quarantine?project_id=XXX` | Quarantine entries for the specified project only | `INTERNAL_ERROR` | project_id filter is applied; cross-project entries are excluded | `backend/src/modules/memory/server/routes/kb-quarantine-routes.ts:30` (route ĐÃ tồn tại) — path đã sửa (v2.0 ghi `server/routes/`) |
| IC-26 *(v2.1 anchor fix — DISC-M2/M4)* | Quarantine review requires KB_PROMOTE permission | `POST /api/v1/kb/quarantine/:quarantineId/review` | Promotion or dismissal with full attribution | `KB_FORBIDDEN` (403), `KB_QUARANTINE_INVALID_RESOLUTION`, `KB_AUDIT_WRITE_FAILED` | `KB_PROMOTE` **permission** check (RBAC — KHÔNG phải JWT role claim); without it, 403 Forbidden | `backend/src/modules/memory/server/routes/kb-route-scope.ts:34-39` (permission check, fail-closed) + `kb-quarantine-routes.ts:38` (route), `:119-121` (`KB_FORBIDDEN` 403). ⚠️ v2.0 ghi `jwt-auth.js:62-68` — anchor KHÔNG tồn tại (jwt-auth không có check nào; KB_PROMOTE là permission hệ thống admin RBAC) |
| IC-27 *(v2.1 anchor fix)* | Audit read filtered by project_id, operation, entry_id | `GET /api/v1/kb/audit?project_id=XXX&operation=INGEST_FILE&entry_id=YYY` | Rows matching all specified filters | `INTERNAL_ERROR` | Filters are applied cumulatively; empty result set is valid; conflicting `project_id` param bị từ chối (luôn dùng authenticated project) | `backend/src/modules/memory/server/routes/kb-audit-routes.ts:44-45` (route ĐÃ tồn tại; `:7` — conflicting project_id refused; `:86` `WHERE project_id = ?`) — path đã sửa (v2.0 ghi `server/routes/`) |
| IC-28 *(v2.1 — DISC-H1)* | Knowledge entries column `project_id` exists (nullable) with indexes | `knowledge_entries` table DDL | `project_id` column is TEXT **DEFAULT NULL** (nullable — KHÔNG phải NOT NULL, KHÔNG có cột `project`) | none (structural) | Column exists; entries legacy có thể NULL — hybrid path coi thiếu project context là lỗi caller (IC-52), không phải lỗi dữ liệu; predicate inject qua `IsolationLayer.buildReadFilter` | `backend/src/modules/memory/schema/tables.ts:2-27` (DDL — `project_id TEXT DEFAULT NULL` tại `:10`); indexes `schema/indexes.ts:40-41`; thêm bởi `MigrationRunner.ts:44-46`. ⚠️ v2.0 yêu cầu "TEXT NOT NULL" — SAI schema thật |
| IC-29 *(v2.1 — planned file)* | Knowledge chunk vector column `project_id` exists with non-null constraint | `knowledge_chunk_vector` table DDL | `project_id` column becomes TEXT NOT NULL sau migration 020 (backfill từ `knowledge_chunk.project_id` — NOT NULL theo 010 DDL `:35`) | none (structural) | Column exists and is mandatory after 020; every vector row has a project | ⚠️ **PLANNED deliverable** — migration 020 chưa tồn tại; DDL: TDD v2.0 §4.2 (PG — ADD COLUMN nullable → backfill → SET NOT NULL → index) / §4.3 (SQLite — column-probe + backfill + write-path stamp + reconciler) |
| IC-30 | No vector read route exposes `knowledge_chunk_vector` data outside the authenticated project | Any vector read route | Vector data is only returned if predicate passes | `ISOLATION_VIOLATION` | Predicate enforces project boundary; cross-project data never returned | `backend/src/modules/memory/vector/vector-store.ts:126-195` (the read paths, predicate enforcement) |
| IC-31 | `mem_search` BM25/graph search respects project_id/scope predicate | `mem_search` tool call | Search results filtered by project and scope | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from JWT context; fail-closed if missing | `backend/src/modules/memory/dispatchers/search.ts:20-37` (the search dispatcher, project filter) |
| IC-32 *(v2.1 anchor fix)* | `mem_get` entry retrieval respects project_id/scope predicate | `mem_get` tool call | Entry retrieved only if project/scope predicate passes | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from `ProjectContext` (X-Project-Id/pid); fail-closed if missing | `backend/src/modules/memory/dispatchers/crud-actions.ts:16-19` (`findById` + `validateReadAccess(scopeCtx, raw)` — shipped); validator: `IsolationLayer.ts:61-76`. ⚠️ v2.0 ghi `MemoryEngineSessionsAudit.ts:46-51` — đó là `auditLog` (ghi audit), KHÔNG phải entry retrieval |
| IC-33 | Vector health endpoint includes predicate skip counts | `GET /api/v1/kb/vector/health` | Health payload includes predicate skip counts, quarantine states | `INTERNAL_ERROR` | Health endpoint reports skip counts without raw secrets | `backend/src/server/routes/kb-vector-stats.ts:102-161` (the health builder, skip counts) |
| IC-34 | Error code ISOLATION_VIOLATION is returned on all predicate failures | Any predicate failure | Error code `ISOLATION_VIOLATION` in the response | `ISOLATION_VIOLATION` | Every predicate failure returns this error code, never a generic code | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error code, ISOLATION_VIOLATION) |
| IC-35 *(v2.1 anchor fix)* | `mem_ingest_file` ghi theo project của session — KHÔNG có đường ghi cross-project | `mem_ingest_file` call | Entry/chunk được stamp `project_id` = session project; dedup/delete clause scoped theo project | — (không có "conflict refusal" path riêng) | **Hành vi thật (code-verified):** write KHÔNG nhận project_id từ caller để override — pipeline stamp `project_id: scopeCtx?.projectId ?? null` từ session context; write path không thể target project khác. (v2.0 mô tả "project_id conflict refusal" — path đó KHÔNG tồn tại trong code) | `backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts:80` (stamp project_id từ scopeCtx), `:113-116` (graph/chunk wiring cùng projectId); `IsolationLayer.ts:84-86` (`buildWriteDecorator`), `:92-106` (`buildIngestFileDeleteClause` — delete scoped project). ⚠️ v2.0 ghi `crud-ingest-file.ts:94` — file đó chỉ 28 dòng, anchor không tồn tại |
| IC-36 *(v2.1 anchor fix)* | Vector read route returns envelope `{ data, error }` format | All vector read HTTP routes | `{ data: ..., error: ... }` envelope | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:30-47` (router factory `:30-36`; `vectorStats` envelope success `:42` / error `:45`) |
| IC-37 *(v2.1 anchor fix)* | Vector stats endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/stats` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:39-47` (`vectorStats` builder, envelope) |
| IC-38 | Vector health endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/health` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:50-64` (the health builder, envelope) |
| IC-39 *(v2.1 anchor fix)* | Knowledge chunk stats envelope format | `GET /api/v1/kb/chunk/stats` | `{ data: {project_id, chunks, ...}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains project_id and counters | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:22` (route) + `kb-chunk-stats.ts:29-30` (`ChunkStats` interface — có `project_id`) — path đã sửa (v2.0 ghi `server/routes/`) |
| IC-40 *(v2.1 anchor fix)* | Knowledge chunk health envelope format | `GET /api/v1/kb/chunk/health` | `{ data: {status, schema, checks, counters}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains status and schema verdict | `backend/src/modules/memory/server/routes/kb-chunk-routes.ts:23` (route) + `kb-chunk-stats.ts:44` (`ChunkHealth` interface) — path đã sửa |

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
| R-04 | `POST /api/v1/kb/quarantine/:quarantineId/review` | `jwtAuth` + `KB_PROMOTE` permission *(v2.1 — RBAC permission, không phải JWT role claim; `kb-route-scope.ts:34-39`)* | `quarantineId` (path param), `resolution` (body: `promoted` or `dismissed`), `actor` (body), `note` (body) | `{ "resolution": "promoted" | "dismissed", "actor": "agent:security-agent", "note": "..." }` | `{"data": {quarantine review result}, "error": null}` | Review quarantine with `KB_PROMOTE` permission check + project_id filtering. Route ĐÃ tồn tại: `modules/memory/server/routes/kb-quarantine-routes.ts:38` (thiếu permission → `KB_FORBIDDEN` 403 `:119-121`). |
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
| R-16 *(v2.1 — DISC-M2)* | **Admin cross-project access — NOT IMPLEMENTED in Wave 2** | ~~Only with `role: admin` JWT claim~~ — jwt-auth.ts KHÔNG có role claim/check (grep verify). BR-W2-15 là design decision (BRD v2.0 §2.4), không phải AC Jira → TDD v2.0 §6.5: Wave 2 không implement; **mọi cross-project read: 403**. Future exception cần role claim support + audit scope riêng (ticket riêng nếu cần) |

### 3.3 Migration Plan

> **TA Note — v2.0 rehome.** Migration plan 020 dưới đây là **thiết kế con cho AC2.6** (cột `project_id` trên `knowledge_chunk_vector` + index phục vụ predicate isolation trên cả 3 legs). Không có migration mới cho hybrid retrieval trong Wave 2: chunk vectors đã tồn tại từ Wave 1 (`SA4E-460`); nếu SA quyết định cần schema change cho fusion/packaging metadata, nó đi theo con đường reindex (BR-W2-16) và do SA ownership trong TDD.
>
> **TA Note — v2.1 (DISC-H1 + DISC-L1, SM-verified against real code).** (1) v2.0 ghi migration 020 "adds `project` column to `knowledge_entries`" — **SAI**: `knowledge_entries` ĐÃ có `project_id` (nullable — `schema/tables.ts:10`, thêm bởi `MigrationRunner.ts:44`; indexed `idx_ke_project_id`/`idx_ke_scope_project` — `schema/indexes.ts:40-41`). Migration 020 **CHỈ** thêm `project_id` vào `knowledge_chunk_vector` + backfill từ `knowledge_chunk.project_id` + index. Đồng bộ TDD v2.0 §3.2/§4. (2) **Numbering (DISC-L1):** version 020 theo FSD/K9; migrations dir hiện có 001–010, 011–019 chưa dùng; BACKLOG-MINOR B-1 nói "số kế tiếp = 011" (cho `idx_ke_source_prefix` tương lai) — 020 > 011 không xung đột, nhưng `kb_schema_ledger.version` là UNIQUE ledger key → **DEV phải confirm 011–019 chưa được reserve tại thời điểm apply 020** + ghi ledger `name` rõ ràng (`add_knowledge_chunk_project_id`). Đồng bộ TDD v2.0 §4.1. (3) Backfill (M-021) KHÔNG phải version riêng — nó là step trong 020 (single transaction, TDD §4.2 Steps 1–4).

| # | Migration | Description | Guard codes | Forward-only |
|---|-----------|-------------|-------------|--------------|
| M-010 | Migration 010 (existing) | Creates `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger` tables + indexes. Adds B-22 columns to `memory_audit` and `search_log`. (`010-add-knowledge-chunk-ddl.ts:34-60` — verified) | `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Yes — boot path read-only (CONTROLLED-ONLY `:92-94` của `memory-db-bootstrap.ts`) |
| **M-020** *(v2.1 — DISC-H1)* | **Migration 020 (new — PLANNED, chưa tồn tại)** | **Adds `project_id` column to `knowledge_chunk_vector` table ONLY (KHÔNG đụng `knowledge_entries` — cột `project_id` đã tồn tại từ trước), backfills từ `knowledge_chunk.project_id` (NOT NULL theo 010 DDL `:35` ⇒ backfill toàn phần), adds index `idx_kcv_project_id`, and registers the C2 guard (ledger version 20, name `add_knowledge_chunk_project_id`).** | `KB_CHUNK_PROD_NOT_ALLOWED` (prod refusal — `migrations/chunk/cli-contract.ts:113`), `KB_CHUNK_SCHEMA_MISMATCH` (schema drift — `ChunkSchemaReconciler.ts:130`), `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` (boot mutation — `migrations/chunk/cli-contract.ts:157`), `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` (`cli-error-codes.ts:17`) | **Yes** — boot path reads ledger, never mutates schema for 020 (pattern CONTROLLED-ONLY 010) |
| M-021 *(v2.1 — đồng bộ TDD §4.2)* | Migration 020 backfill step (KHÔNG phải version riêng) | Populates `project_id` on existing `knowledge_chunk_vector` rows từ **`knowledge_chunk.project_id`** (chunk chủ sở hữu — NOT NULL, 010 DDL `:35`) trong cùng transaction với 020. v2.0 ghi nguồn "knowledge_entries.project" — SAI (cột không tồn tại — DISC-H1); v2.0 cũng gợi ý "default project from session context" — LOẠI BỎ (backfill phải từ chunk chủ sở hữu, fail loudly nếu không reconcile được — không có đường im lặng) | `KB_CHUNK_SCHEMA_MISMATCH` if data cannot be reconciled | Forward-only — no rollback |

**Migration 020 DDL (logical — SA owns physical DDL; verified shape theo TDD v2.0 §4.2/§4.3):**

```sql
-- PostgreSQL (TDD v2.0 §4.2)
-- Step 1: thêm cột nullable trước (tránh full-table rewrite lock khi SET NOT NULL trực tiếp)
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT;
-- Step 2: backfill từ chunk chủ sở hữu (knowledge_chunk.project_id NOT NULL ⇒ backfill toàn phần)
UPDATE knowledge_chunk_vector kcv
   SET project_id = kc.project_id
  FROM knowledge_chunk kc
 WHERE kc.id = kcv.chunk_id
   AND kcv.project_id IS NULL;
-- Step 3: enforce NOT NULL (fail loudly nếu còn NULL — không có đường im lặng)
ALTER TABLE knowledge_chunk_vector ALTER COLUMN project_id SET NOT NULL;
-- Step 4: predicate index (IX-6/IX-7)
CREATE INDEX IF NOT EXISTS idx_kcv_project_id ON knowledge_chunk_vector(project_id);
-- knowledge_entries: KHÔNG ADD COLUMN — project_id đã tồn tại (MigrationRunner.ts:44)
-- và đã indexed (idx_ke_project_id / idx_ke_scope_project — schema/indexes.ts:40-41). DISC-H1.
-- Ledger row (cùng transaction): INSERT INTO kb_schema_ledger (version=20, name='add_knowledge_chunk_project_id', ...)

-- SQLite (TDD v2.0 §4.3): column-probe (pragma_table_info) → ADD COLUMN → backfill cùng logic.
-- SQLite KHÔNG có ALTER COLUMN SET NOT NULL → NOT NULL enforce bởi: (a) write-path stamp từ
-- knowledge_chunk.project_id; (b) reconciler/health check (0 row NULL — drift => KB_CHUNK_SCHEMA_MISMATCH).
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
| RRF fusion primitives | System | SA4E-461 / DEV | `backend/src/engine/retrieval/retrieval-types.ts:126-142` (`fuseRankedList` — vehicle 3 legs KB; RRF_K=60 `:124`; source union `:128`); composite `CompositeScorer.ts:40-58`/`:68-85`; `RRFMerger` (`rrf-merger.ts:16-34`) chỉ curated-context path (`curated-context-service.ts:64-67`) — KHÔNG ép lên KB legs (v2.1 — DISC-L2) (IC-45) |
| KB composite score | System | SA4E-461 / DEV | `backend/src/modules/memory/evolution/CompositeScorer.ts:40-85` (Temporal/Confidence/Superseded/Outcome — giữ nguyên) (IC-45) |
| Filter-before-paging + degrade pattern | System | SA4E-461 / DEV | `backend/src/engine/agent-tools/symbol-search.ts:90-98` (filter-before-paging, IC-47); `:56-71` (degrade kèm log, IC-55) |
| Context packaging primitives | System | SA4E-461 / DEV | `backend/src/engine/context/budget-allocator.ts:18-61` (progressive disclosure); `backend/src/engine/context/token-budget-manager.ts:95-132` (`assemble` — v2.1 DISC-M3 anchor fix); `backend/src/engine/context/curated-context-service.ts:40-90` + `curated-helpers.ts:43-78` (builder + budget precedent) (IC-48) |
| mem_search description vs code | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/definitions/search.ts:8` vs `backend/src/modules/memory/engine/core.ts:57-146` (IC-49) |
| kb_graph_query ranking | Technical debt | SA4E-461 / DEV | `backend/src/modules/kb-graph/service/graph-queries.ts:17-20` (LIKE-based, không ranking) → FTS/ranking (IC-50) |
| find_tools threshold | Technical debt | SA4E-461 / DEV | `backend/src/modules/orchestration/OrchestrationModule.ts:152` vs `:84-85` (handler bỏ qua threshold) (IC-51) |
| mem_search dispatcher error | Technical debt | SA4E-461 / DEV | `backend/src/modules/memory/dispatchers/search.ts:24` ("No knowledge found" im lặng khi thiếu projectId — v2.1 DISC-M1: anchor đã sửa từ `:23`); `:36` (điều kiện graph fallback — v2.1: sửa từ `:20-34`) (IC-52, IC-54) |
| PostgreSQL parity curated-context | Technical debt | SA4E-461 / DEV | `backend/src/engine/context/curated-helpers.ts:53-77` (`knowledge_fts` SQLite-only, lỗi bị nuốt) (IC-53) |
| knowledge_vectors write/read points | System | Wave 1 (SA4E-460) | `backend/src/modules/memory/task-queue/code-summary.ts:130-137` (nơi DUY NHẤT ghi); `backend/src/admin/db/kb-embeddings.ts:65-83` (nơi DUY NHẤT đọc — visualize) — vector leg sẽ là consumer thứ hai |
| SA4E-460 BRD + FSD + TDD (Wave 1 foundation) | Governance | SA4E-460 / SA | Chunk vectors tồn tại trong `knowledge_vectors` — nền tảng cho vector leg (AC2.1/AC2.2/AC2.6); predicate design (sub-design cho AC2.6); `jwtAuth` middleware |
| SA4E-467 Security Assessment conditions C4/C5 | Compliance | SA4E-467 / Security | C4 đóng qua AC2.6; C5 CARRY → enrich backlog ticket (§1.5) |
| BACKLOG-MINOR B-20/B-21 | Technical debt | SA4E-461 / DEV + SA | B-20: vector read path chưa có predicate project_id/scope → đóng qua AC2.6; B-21: `/api/v1/enrich` auth-exempt → CARRY |
| KB vector store schema (predicate columns) | System | SA4E-461 / SA | `knowledge_chunk_vector.project_id` (MỚI — migration 020, §3.3); `knowledge_entries.project_id` **ĐÃ tồn tại** (nullable — `schema/tables.ts:10`; indexes `schema/indexes.ts:40-41`) — v2.1 DISC-H1: KHÔNG có cột `project`, KHÔNG thêm cột vào `knowledge_entries` |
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

<!-- TA enrichment (v2.1) -->
> **TA Note — v2.1 (DISC-H1, ERD label).** Trong ERD, predicate column của `knowledge_entries` (label "project" / predicate column màu vàng) **chính là cột `project_id` đã tồn tại** (`schema/tables.ts:10` — nullable; KHÔNG có cột tên `project`). File diagram giữ nguyên theo ràng buộc task (không đụng `diagrams/` trong lượt amend này); label "project" trong ERD được hiểu là shorthand của `project_id` + scope clauses. Correction chính thức nằm tại §4.2.1/§4.2.3 + §3.3; diagram có thể re-label ở lượt vẽ lại kế tiếp nếu SM yêu cầu.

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
> **TA Note — this section is a logical description only.** It contains **no DDL**. The physical schema, the column types, the indexes, the constraints and the migration body are owned by the **SA agent in the TDD**, which writes the migration DDL. The TA states the *entities*, their *attributes*, their *relationships*, their *invariants* and the *indexes the access pattern requires*, so that the SA can write the DDL without re-deriving the requirements. **Key change (v2.1 — DISC-H1): `project_id` column added to `knowledge_chunk_vector` ONLY (migration 020). `knowledge_entries` KHÔNG cần thay đổi — cột `project_id` (nullable) đã tồn tại từ trước (`schema/tables.ts:10`) + đã indexed (`schema/indexes.ts:40-41`).** v2.0 ghi "added to `knowledge_chunk_vector` and `knowledge_entries`" là SAI — đã sửa.

#### 4.2.1 Entity inventory (Wave 2 additions)

| # | Entity | Status in Wave 1 | Cardinality (Wave 2) | Anchor |
|---|--------|------------------|----------------------|--------|
| E1 | `knowledge_entries` | **unchanged** *(v2.1 — DISC-H1)* | **1 row per file**; **đã có** `project_id` (TEXT NULL — `:10`, không phải cột `project`, không phải NOT NULL) — dùng cho scope predicate cùng scope clauses qua `IsolationLayer.buildReadFilter` | `backend/src/modules/memory/schema/tables.ts:2-27`; indexes `schema/indexes.ts:40-41` |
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
| Invariants | (1) `dimensions = 384`; (2) `backend_kind = 'onnx'`; (3) `model = ACTIVE_MODEL`; (4) **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2); (5) **`project_id` is TEXT NOT NULL (sau migration 020)** and matches the authenticated `ProjectContext.projectId` (từ `X-Project-Id`/claim `pid` — v2.1 DISC-M4) on every read | The `project_id` predicate is injected as `WHERE project_id = {ctx.projectId}` before ANN/search execution |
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
| `project_id` | TEXT | **NOT NULL** *(sau 020 — thêm nullable rồi backfill + SET NOT NULL, TDD §4.2)* | **New in Wave 2** — The owning project (backfill từ `knowledge_chunk.project_id`); used for predicate injection `WHERE project_id = {ctx.projectId}` |

**Index requirements (IX-1 through IX-5, plus new IX-6 through IX-8):**

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-1 | Fetch the chunks of one entry, ordered by the chunk index | An index over `(entry_id, chunk_index)` | §4.2 |
| IX-2 | Fetch the chunk vector of one chunk | The unique constraint over `chunk_id` | §4.2 |
| IX-3 | The ANN search over the chunk vectors | The HNSW index over the chunk embedding column | `backend/src/modules/memory/vector/vector-store.ts:32` (the `idx_kv_embedding_hnsw` precedent) |
| IX-4 | The model-space guard reads the distinct corpus models | An index over the chunk vector `model` column | `backend/src/modules/memory/vector/model-space-guard.ts:64-69` |
| IX-5 | The reindex sweep finds the rows that need a re-embed | An index over the chunk vector `needs_reindex` column | `backend/src/modules/memory/vector/vector-store.ts:141`, `:171` (the `needs_reindex = false` filter of the shipped read paths) |
| **IX-6** | **The project_id predicate injection on ANN read** | **An index over `knowledge_chunk_vector.project_id`** (`idx_kcv_project_id` — migration 020) | **Wave 2 predicate: `WHERE project_id = ?` before HNSW search** |
| **IX-7** | **The project_id predicate injection on exact-scan read** | **An index over `knowledge_chunk_vector.project_id`** (`idx_kcv_project_id` — migration 020) | **Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter** |
| **IX-8** *(v2.1 — DISC-H1)* | **The scope predicate on knowledge_entries** | **KHÔNG cần index mới — `idx_ke_project_id` + `idx_ke_scope_project` ĐÃ tồn tại** (`schema/indexes.ts:40-41`) | Scope predicate = `project_id` + scope clauses WORKSPACE/PROJECT/SHARED (`IsolationLayer.buildReadFilter` `:23-55`) — KHÔNG có cột `project`; CẤM tạo index trùng |
| **IX-9** *(v2.1)* | **The quarantine list filters by project_id and state** | **KHÔNG cần index mới — `idx_kq_project_state` ĐÃ tồn tại** (010 DDL `:56`, trên `knowledge_quarantine(project_id, state)`) | Wave 2 quarantine listing dùng index có sẵn; CẤM tạo trùng |
| **IX-10** *(v2.1)* | **The audit read filters by project, operation and time** | **`idx_memory_audit_project_created` ĐÃ tồn tại** (010 DDL `:58`, trên `(project_id, created_at DESC)`) | Audit read (`kb-audit-routes.ts:86` `WHERE project_id = ?`) dùng index có sẵn; filter `operation`/`entry_id` là điều kiện bổ sung trên kết quả đã lọc project — SA có thể đánh giá index bổ sung nếu profile chỉ ra cần (không bắt buộc Wave 2) |

#### 4.2.3 `knowledge_entries` — the entry store (v2.1 — DISC-H1: KHÔNG thay đổi trong Wave 2)

| Field | Type | Null | Rule |
|-------|------|------|------|
| `id` | INTEGER | NOT NULL | The entry identity |
| `project_id` | TEXT | **NULL** (`DEFAULT NULL`) | **ĐÃ tồn tại từ trước Wave 2** (`schema/tables.ts:10` — thêm bởi `MigrationRunner.ts:44`; KHÔNG phải "new in Wave 2", KHÔNG phải NOT NULL, KHÔNG có cột tên `project`). Owning project; dùng cho scope predicate cùng scope clauses qua `IsolationLayer.buildReadFilter` (`:23-55`). Entries legacy có thể NULL — thiếu project context là lỗi caller (IC-52), không phải lỗi dữ liệu |
| `scope` | TEXT | NOT NULL (`DEFAULT 'USER'`) | KBScope clause — `USER`/`WORKSPACE`/`PROJECT`/`SHARED` (`schema/tables.ts:8`). KHÔNG phải alias của project (v2.1 DISC-M4) |
| ... (other fields unchanged from Wave 1 — không có cột nào bị thêm/sửa trong Wave 2) | | | |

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
| IX-6 | The project_id predicate injection on ANN read | `idx_kcv_project_id` — index over `knowledge_chunk_vector.project_id` (migration 020 — NEW) | Wave 2 predicate: `WHERE project_id = ?` before HNSW search |
| IX-7 | The project_id predicate injection on exact-scan read | `idx_kcv_project_id` — index over `knowledge_chunk_vector.project_id` (migration 020 — NEW) | Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter |
| IX-8 *(v2.1 — DISC-H1)* | The scope predicate on knowledge_entries | **ĐÃ tồn tại** — `idx_ke_project_id` + `idx_ke_scope_project` (`schema/indexes.ts:40-41`); KHÔNG tạo index trên cột `project` (không tồn tại) | Scope predicate = `project_id` + scope clauses (`IsolationLayer.buildReadFilter` `:23-55`) |
| IX-9 *(v2.1)* | The quarantine list filters by project_id and state | **ĐÃ tồn tại** — `idx_kq_project_state` (010 DDL `:56`) | Wave 2 quarantine listing dùng index có sẵn |
| IX-10 *(v2.1)* | The audit read filters by project, operation and time | **ĐÃ tồn tại** — `idx_memory_audit_project_created` (010 DDL `:58`, `(project_id, created_at DESC)`); filter operation/entry_id bổ sung trên kết quả | Wave 2 audit read (`kb-audit-routes.ts:86`) dùng index có sẵn |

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
| `ProjectContext.projectId` (từ header `X-Project-Id` / JWT claim `pid` — v2.1 DISC-M4) | `knowledge_chunk_vector.project_id` | Receive → filter | `WHERE project_id = {ctx.projectId}` before ANN/exact scan (IC-01, IC-02, BR-W2-03) |
| `ProjectContext` (projectId + userId) | `knowledge_entries.project_id` + scope clauses | Receive → filter | Predicate `IsolationLayer.buildReadFilter(ctx)` — `project_id` + scope clauses WORKSPACE/PROJECT/SHARED (IC-03 — v2.1 DISC-H1: KHÔNG có cột `project`, KHÔNG có claim `scope` trong JWT) |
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
**Input:** `ProjectContext` (projectId từ header `X-Project-Id` / claim `pid`, userId từ claim `sub` — v2.1 DISC-M4; KHÔNG có claim `project_id`/`scope`/`role` trong JWT), the 384-dim query embedding, read options (limit, filter).
**Output:** the `{ data, error }` envelope with project-filtered vectors/entries, or a 403 refusal.
**Activity Diagram:** §B.1 — vector read → JWT validation → project_id predicate → scope predicate → ANN/exact scan → audit (B-22) → response envelope.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 *(v2.1)* | Validate project context presence (`X-Project-Id`/`pid` → `ProjectContext.projectId`) | refuse: tool path `PROJECT_CONTEXT_REQUIRED`; route path 403 + `ISOLATION_VIOLATION` (IC-04, IC-21) |
| 2 *(v2.1 — DISC-M4)* | Resolve scope clauses (WORKSPACE/PROJECT/SHARED) từ `ProjectContext` qua `IsolationLayer.buildReadFilter` — KHÔNG phải "scope claim" | scope không thể "all" — predicate luôn ràng project (IC-22) |
| 3 | Inject `WHERE project_id` predicate on the ANN read | missing/mismatch → `1=0` predicate (`IsolationLayer.ts:27-29` pattern), never an unfiltered read (IC-01) |
| 4 *(v2.1 — DISC-H1)* | Inject predicate `buildReadFilter(ctx)` trên the entries query — `project_id` + scope clauses (KHÔNG có cột `project`) | mismatch → 403 + `ISOLATION_VIOLATION` (IC-03, IC-06) |
| 5 | Audit the read with B-22 attribution | `KB_AUDIT_WRITE_FAILED` aborts the operation (IC-11) |
| 6 | Respond with the `{ data, error }` envelope | envelope preserved on success and failure (IC-36) |

<!-- TA enrichment -->
> **TA Note — language.** The implementation language is **TypeScript**, confirmed from the project's build manifests. The snippets below use TypeScript with the project's own primitives; where the logic is language-neutral (the gate order, the predicate injection), it is written as an explicit ordered contract.

#### 6.1.1 The vector read with project isolation predicate (pseudocode)

```typescript
// Pseudocode for [Implements: AC2.6 (sub-design — vector leg), BR-W2-01 (v2.0: isolation cả 3 legs)]
// Vector read with project_id + scope-clause predicate injection
// (v1.x refs AC1.1/AC1.2/AC1.3 đã remap — xem §A.2 ghi chú trung thực; BRD v2.0 §11.3(b))
// v2.1 (DISC-M4): project context = ProjectContext từ X-Project-Id header / JWT claim pid
// (jwt-auth.ts:92/:147 → createProjectContext :97-98). KHÔNG có claim scope/role/project_id.

export async function vectorReadWithPredicate(
  projectCtx: ProjectContext, // { projectId, userId } — từ X-Project-Id / claim pid + claim sub
  queryVector: number[],   // the embedding vector for ANN search
  options: { limit?: number; filter?: any }
): Promise<VectorReadResult> {
  // Step 1: Validate project context presence (fail-closed)
  if (!projectCtx.projectId) {
    return refuse({
      code: 'ISOLATION_VIOLATION',
      message: 'Project context required or project mismatch. Required project_id: required, found: null',
      status: 403,
    });
  }

  // Step 2: Predicate = buildReadFilter(ctx) — project_id + scope clauses WORKSPACE/PROJECT/SHARED
  // (IsolationLayer.ts:23-55 shipped; thiếu projectId → '1=0' :27-29 — KHÔNG có "scope claim")
  const scopeFilter = buildReadFilter(projectCtx); // { clause, params } — fail-closed '1=0'

  // Step 3: Inject predicate on knowledge_chunk_vector (ANN path) — cột project_id từ migration 020
  const annPredicate = buildAnnPredicate(projectCtx.projectId, scopeFilter); // WHERE project_id = $1
  const annResults = await kbVectorStore.searchAnn(
    queryVector,
    { ...options, where: annPredicate, limit: options.limit }
  );

  // Step 4: Inject cùng predicate trên knowledge_entries (exact scan / lexical)
  // — cột project_id hiện có (tables.ts:10) + scope clauses; KHÔNG có cột `project` (DISC-H1)
  const entriesResults = await kbEntryStore.query({
    ...options,
    where: scopeFilter, // buildReadFilter clause + params
    limit: options.limit,
  });

  // Step 5: Audit the read operation (B-22 attribution)
  await auditService.log({
    operation: 'VECTOR_READ',
    entryId: null, // or the chunk/entry being read
    projectId: projectCtx.projectId,
    actor: getCurrentActor(), // resolved per B-22
    actorSource: 'session',
    details: `project_id=${projectCtx.projectId}, results=${annResults.length}, entries=${entriesResults.length}`,
  });

  // Step 6: Respond with envelope
  return {
    data: {
      vectors: annResults,
      entries: entriesResults,
      projectId: projectCtx.projectId,
      isolationStatus: 'PASS',
    },
    error: null,
  };
}

/** Build the ANN predicate: WHERE project_id = $1 (parameterized) */
function buildAnnPredicate(projectId: string, scopeFilter: ScopeFilter): string {
  return `project_id = ${db.escape(projectId)}`; // parameterized query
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

  // Step 2: Verify Project A project context can retrieve only Project A's vectors
  // (v2.1 DISC-M4: truyền ProjectContext — projectId từ X-Project-Id/claim pid, KHÔNG phải "JWT project_id claim")
  const projectAReadResult = await vectorReadWithPredicate(
    { projectId: projectAId, userId: 'test-user-a' }, // ProjectContext
    testQueryVector,
    { limit: 100 }
  );
  const projectAOwnVectors = projectAReadResult.data?.vectors?.length || 0;

  // Step 3: Verify Project A context cannot retrieve Project B's vectors
  const projectACrossReadResult = await vectorReadWithPredicate(
    { projectId: projectAId, userId: 'test-user-a' }, // ProjectContext = proj-A
    testQueryVector,
    { limit: 100 }
  );
  const projectBCrossVectors = projectACrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectBId)
  ).length || 0;

  // Step 4: Verify Project B project context can retrieve only Project B's vectors
  const projectBReadResult = await vectorReadWithPredicate(
    { projectId: projectBId, userId: 'test-user-b' }, // ProjectContext
    testQueryVector,
    { limit: 100 }
  );
  const projectBOwnVectors = projectBReadResult.data?.vectors?.length || 0;

  // Step 5: Verify Project B context cannot retrieve Project A's vectors
  const projectBCrossReadResult = await vectorReadWithPredicate(
    { projectId: projectBId, userId: 'test-user-b' }, // ProjectContext = proj-B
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

**Trigger:** tool call `mem_search` (hoặc consumer nội bộ tương đương) với query text + project context.
**Schedule:** on-demand (per request) — không scheduler.
**Input:** query text, `ProjectContext` (projectId từ `X-Project-Id`/claim `pid`, userId từ claim `sub` — v2.1 DISC-M4; KHÔNG có claim `project_id`/`scope`/`role`), filter params (9 loại), top-k/page params, token budget.
**Output:** packaged context (mỗi segment kèm nhãn nguồn) + ranked results trong `{ data, error }` envelope; hoặc fail-closed error; hoặc lexical-only degrade KÈM LOG.
**Activity Diagram:** §B.4 — hybrid RRF fusion flow.

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | Embed query bằng `EmbeddingService` (cùng model lúc index) | Model/dimension lệch → `EMBEDDING_MODEL_MISMATCH`/`EMBEDDING_DIMENSION_MISMATCH` + log, fail-closed (IC-41, AC2.2) |
| 2 | Chạy 3 legs **song song**: vector (cosine chunk vectors) + BM25/FTS + graph — mỗi leg đã bind project filter fail-closed từ `ProjectContext` (buildReadFilter; v2.1 DISC-M4) | Vector leg lỗi → §6.5 degrade; BM25/graph leg lỗi → surfaced, không nuốt (IC-42/43/44) |
| 3 | RRF fuse 3 ranked lists bằng `fuseRankedList` RRF_K=60 (sources `'lexical'`/`'vector'`/`'graph'` — v2.1 DISC-L2: KHÔNG dùng RRFMerger cho legs KB); composite score giữ nguyên qua `CompositeScorer`; KHÔNG trộn cross-project (filter trước fuse hoặc fuse per-project) | Fusion lỗi = lỗi lập trình → fail loudly (IC-45, S-13) |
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
// v2.1 (DISC-M4): context = ProjectContext (X-Project-Id / claim pid + claim sub) — không có claim scope/role
// v2.1 (DISC-L2): fusion vehicle = fuseRankedList (sources 'lexical'|'vector'|'graph'); RRFMerger KHÔNG vào legs KB

export async function hybridSearch(
  queryText: string,
  ctx: ProjectContext,            // { projectId, userId } — từ X-Project-Id / pid + sub (jwt-auth.ts:92/:147/:97-98)
  filters: FilterParams,          // 9 loại: scope/project/type/tier/tags/source_prefix/module/page/heading
  page: { limit: number; offset?: number },
  budget: TokenBudgetInput
): Promise<SearchEnvelope> {
  // Step 0 (IC-46/IC-52): thiếu project context → lỗi rõ ràng, KHÔNG partial results
  if (!ctx.projectId) return refuse({ code: 'PROJECT_CONTEXT_REQUIRED', message: 'Project context required — authenticated project_id/scope missing.' });

  // Step 1: Query embed — CÙNG model lúc index; guard model + dimension (IC-41, AC2.2)
  const queryVec = await embeddingService.generateEmbeddingDetailed(queryText);
  const guard = assertModelAndDimension(queryVec, ACTIVE_INDEX_MODEL, EMBEDDING_DIMENSIONS);
  if (!guard.ok) {
    logStructured('QUERY_EMBED_GUARD_REJECT', guard.reason, ctx); // operation, reason, timestamp, actor
    return refuse({ code: guard.code, message: guard.message });  // fail-closed, KHÔNG trả điểm sai
  }

  // Step 2: Ba legs song song — mỗi leg có project filter fail-closed từ ProjectContext
  // buildReadFilter(ctx) shipped: thiếu projectId → '1=0' (IsolationLayer.ts:27-29) — IC-01..IC-03, S-11/S-12
  const scopeFilter = buildReadFilter(ctx); // { clause, params } — project_id + scope clauses WORKSPACE/PROJECT/SHARED
  const [vectorLeg, bm25Leg, graphLeg] = await Promise.allSettled([
    vectorLegSearch(queryVec, { where: scopeFilter }),   // cosine chunk vectors (IC-42, P20)
    bm25LegSearch(queryText, { where: scopeFilter }),    // FTS/BM25 (IC-43)
    graphLegSearch(queryText, { where: scopeFilter }),   // graph có ranking (IC-44, IC-50)
  ]);

  // Step 2d: Degrade branch — vector leg lỗi → lexical-only KÈM LOG (IC-55, §6.5, AC2.10)
  if (vectorLeg.status === 'rejected') {
    logDegrade('HYBRID_SEARCH_VECTOR_DEGRADE', vectorLeg.reason, ctx); // BẮT BUỘC log, không silent
    const lexical = fuseLexicalOnly([bm25Leg, graphLeg]);              // lexical-only (còn leg nào chạy được) — cùng fuseRankedList
    return packageAndRespond(lexical, filters, page, budget, ctx, { degraded: true });
  }
  if (bm25Leg.status === 'rejected' || graphLeg.status === 'rejected') {
    // Leg lỗi khác: surfaced (không nuốt — AC2.9); fusion chạy trên các leg còn lại + log reason
    logStructured('HYBRID_LEG_ERROR', /* leg + reason */, ctx);
  }

  // Step 3: RRF fuse — fuseRankedList RRF_K=60 theo đúng shape shipped (retrieval-types.ts:126-142);
  // composite score giữ nguyên qua CompositeScorer.computeCompositeScore (IC-45, BR-W2-05, TDD §5.1.5)
  // Filter-before-fuse: cả 3 legs đã filter theo project SỚM → fusion không bao giờ trộn cross-project (S-13)
  const fused = new Map<string, HybridHit>();
  fuseRankedList(fused, 'lexical', bm25Leg.value.map(r => r.chunkId)); // BM25 → 'lexical' (:128 source union)
  fuseRankedList(fused, 'vector',  vectorLeg.value.map(r => r.chunkId));
  fuseRankedList(fused, 'graph',   graphLeg.value.map(r => r.chunkId));
  // RRF_K = 60 đã inside fuseRankedList (retrieval-types.ts:124) — governed constant, KHÔNG chỉnh per-request (BR-W2-04)
  const rankedIds = [...fused.entries()].sort((a, b) => b[1].fusedScore - a[1].fusedScore).map(([id]) => id);
  // Composite score (BR-W2-05): finalScore = fusedScore × compositeScore(entry, ftsRank) — multiplicative (CompositeScorer.ts:68-85)
  const ranked = applyCompositeScoring(rankedIds, fused, bm25Leg); // Temporal/Confidence/Superseded/Outcome nguyên vẹn
  // ⚠️ RRFMerger KHÔNG ở đây — shape {code,memory,graph} (rrf-merger.ts:17) chỉ dùng curated-context path (DISC-L2)

  // Step 4: Filters fail-closed — 9 loại (IC-46); thiếu project context → lỗi rõ ràng (IC-52, AC2.8)
  const filtered = applyFiltersFailClosed(ranked, filters, ctx);
  if (filtered.rejected) return refuse(filtered.error); // không partial results

  // Step 5: Top-k + FILTER-BEFORE-PAGING (IC-47, P21, AC2.4) — filters đã áp ở bước 4 TRƯỚC paging
  const paged = filtered.rows.slice(0, page.limit + (page.offset ?? 0));
  if (paged.length < page.limit && filtered.remaining > 0) {
    // anti-starvation check: page đủ dữ liệu trong corpus đã filter (TC-14)
  }

  // Step 6: Context packaging (§6.4, IC-48, AC2.5) + Step 7: response + audit (B-22)
  return packageAndRespond(paged, filters, page, budget, ctx, { degraded: false });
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
  const tokenManager = new TokenBudgetManager(budget);  // P24 — TÁI DỤNG (token-budget-manager.ts:95-132 — assemble; v2.1 DISC-M3 anchor fix)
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
  ctx: ProjectContext             // v2.1 DISC-M4 — ProjectContext, không phải "JwtClaims {project_id, scope, role}"
): SearchEnvelope {
  // BẮT BUỘC: log entry cấu trúc nhìn thấy được — operation, reason, timestamp, actor (IC-55)
  logDegrade(
    'HYBRID_SEARCH_VECTOR_DEGRADE',
    {
      operation: 'HYBRID_SEARCH',
      reason: vectorError.message,        // reason thật, không che
      timestamp: new Date().toISOString(),
      actor: resolveActor(ctx),           // non-null (B-22)
      project_id: ctx.projectId,
    }
  );
  // Lexical-only: fusion trên các leg còn lại (BM25 + graph) — cùng fuseRankedList RRF_K=60, cùng filters
  const lexical = fuseLexicalOnly(remainingLegs);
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

<!-- TA enrichment (v2.1) -->
> **TA Note — v2.1 (DISC-M2/M4): vocabulary bảng dưới đã sửa theo code thật.** Project identity = `ProjectContext` từ header `X-Project-Id` (`jwt-auth.ts:92`) / claim `pid` (`:147`) — KHÔNG có claim `project_id`/`scope`/`role` trong JWT. `KB_PROMOTE` là **RBAC permission** (hệ thống admin — `rbac.middleware.ts:16-17`), không phải JWT role claim. Admin cross-project (`role: admin`) **KHÔNG tồn tại và KHÔNG implement Wave 2** (TDD §6.5).

| Role / Claim | Permissions | Screens / Features (routes) |
|--------------|-------------|------------------------------|
| Authenticated project member *(v2.1: project context qua `X-Project-Id`/`pid` → `ProjectContext`)* | Read own project's vectors, entries, stats, health, quarantine list and audit rows | All `GET /api/v1/kb/vector|chunk|quarantine|audit` routes — `jwtAuth` mandatory, no auth-exempt route (C5/B-21, BR-W2-05, IC-07, IC-08) |
| Quarantine reviewer (`KB_PROMOTE` permission — RBAC, v2.1 anchor fix) | Review quarantine — promote or dismiss with full attribution | `POST /api/v1/kb/quarantine/:quarantineId/review` (R-04, IC-26) — check tại `kb-route-scope.ts:34-39`, thiếu → `KB_FORBIDDEN` 403 (`kb-quarantine-routes.ts:119-121`) |
| ~~Admin (`role: admin`)~~ *(v2.1 — DISC-M2: NOT IMPLEMENTED in Wave 2)* | ~~Controlled cross-project access~~ — jwt-auth.ts KHÔNG có role claim/check; BR-W2-15 (v2.0) là design decision, không phải AC Jira → **Wave 2 KHÔNG implement**; mọi cross-project read: 403 | Documented future exception (cần role claim support + audit scope riêng — ticket riêng nếu cần). Quyết định: TDD v2.0 §6.5; IC-10, R-16, S-8 |
| Unauthenticated caller | Denied | 401 UNAUTHORIZED before any predicate evaluation (S-3) |
| Authenticated but wrong/missing project context | Denied | Tool path: `PROJECT_CONTEXT_REQUIRED`; route path: 403 + ISOLATION_VIOLATION — an authorization failure, not authentication (IC-04, IC-21, S-4…S-6; TDD §6.1 point 3) |

**Fail-closed chain (C4/B-20)** *(v2.1 — DISC-M4 vocabulary)*: missing JWT → 401; missing project context (`X-Project-Id` trống + không có claim `pid`) → tool path `PROJECT_CONTEXT_REQUIRED` / route path 403 `ISOLATION_VIOLATION`; mismatched project context → 403; predicate trên entries = `project_id` + scope clauses (`IsolationLayer.buildReadFilter` — `1=0` fail-closed `:27-29`); no partial results ever returned (BR-W2-15 *v1.x* = no partial results, S-9; ⚠️ BR-W2-15 *v2.0* = admin exception — KHÔNG implement Wave 2, xem IC-10/R-16). The blanket `/api/v1/enrich` exemption is replaced by a per-route allow-list (BR-W2-06, IC-09 — CARRY, không phải gate Wave 2).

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

<!-- TA enrichment (v2.1) -->
> **TA Note — v2.1 (DISC-M2/M4) — đọc bảng BR-W2 v1.x ở trên theo hai lưu ý:** (1) **BR-W2-09 (v1.x) = admin cross-project** — trong **BRD v2.0 §2.4, BR-W2-09 đã đổi nghĩa thành "explicit zero-result"**, còn admin cross-project là **BR-W2-15 (v2.0) = design decision KHÔNG implement Wave 2** (jwt-auth.ts không có role claim — TDD §6.5; IC-10/R-16/S-8/M8 đã sửa). (2) **BR-W2-04 (v1.x) mô tả `WHERE project = JWT.project`** — predicate thật trên code là **`project_id` + scope clauses WORKSPACE/PROJECT/SHARED** qua `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`); `knowledge_entries` không có cột `project` (DISC-H1). Nội dung bảng giữ NGUYÊN VĂN làm lịch sử sub-design (mapping old→new: BRD v2.0 §11.3(d)).

**Security enforcement details:**

| # | Enforcement detail | Mechanism |
|---|-------------------|-----------|
| S-1 | `project_id` predicate injection | `IsolationLayer.buildReadFilter` injects `WHERE project_id = $1` as the first WHERE clause in the ANN read path (`vector-store.ts:126-135`) |
| S-2 *(v2.1 anchor fix)* | `scope` predicate injection | `MemoryEngineScopeTools.buildScopeClause`/`buildScopeParams` delegate tới `IsolationLayer.buildReadFilter` (`engine/MemoryEngineScopeTools.ts:78-89`) — predicate = `project_id` + scope clauses WORKSPACE/PROJECT/SHARED (KHÔNG phải `WHERE project = $1`); đã wire trong `core.ts:67-70` |
| S-3 | Fail-closed on missing JWT | `jwtAuth` middleware returns 401 Unauthorized if no valid JWT present (`jwt-auth.ts:108-121` — `AUTH_REQUIRED`/`TOKEN_INVALID`) |
| S-4 *(v2.1 — DISC-M4)* | Fail-closed on missing project context | `jwtAuth` shipped KHÔNG tự 403 khi thiếu project (commit context rỗng — `:97-106`); fail-closed thuộc predicate layer: `buildReadFilter` trả `1=0` khi thiếu projectId (`IsolationLayer.ts:27-29`); tool path trả `PROJECT_CONTEXT_REQUIRED` (IC-52), route path 403 `ISOLATION_VIOLATION` (IC-04) |
| S-5 *(v2.1 — DISC-M4)* | Fail-closed on project context mismatch | Vector read service compares `ProjectContext.projectId` (X-Project-Id/pid) with `knowledge_chunk_vector.project_id` (cột migration 020); mismatch → 403 + `ISOLATION_VIOLATION` |
| S-6 *(v2.1 — DISC-H1/M4)* | Fail-closed on entry ngoài scope/project | Entry query áp `buildReadFilter(ctx)`: entry WORKSPACE phải khớp `user_id`+`project_id`; PROJECT phải khớp `project_id`; SHARED cần grant; không khớp → từ chối (post-fetch: `validateReadAccess` `IsolationLayer.ts:61-76`). ⚠️ KHÔNG có cột `project` trong `knowledge_entries` |
| S-7 | Audit logging every read | Every vector read operation writes an audit row with `entry_id`, `project_id`, `actor` (non-null), `operation = 'VECTOR_READ'`, `actor_source` (shipped precedent: `writeGovernedAudit` — `dispatchers/search.ts:44-50`) |
| S-8 *(v2.1 — DISC-M2: NOT IMPLEMENTED in Wave 2)* | ~~Admin cross-project access~~ | jwt-auth.ts KHÔNG có `role: admin` claim/check (grep verify). **Wave 2: mọi cross-project read → 403 Forbidden** (không có ngoại lệ admin). BR-W2-15 (v2.0) là design decision không phải AC Jira — TDD v2.0 §6.5; future exception cần role claim support + audit scope riêng |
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
| M8 *(v2.1 — DISC-M2)* | ~~Admin access control~~ → **Cross-project denial** | cross-project access bị từ chối (403) — KHÔNG có admin exception trong Wave 2 (jwt-auth.ts không có role claim; BR-W2-15 không implement) | 100% |
| M9 | Audit coverage | vector read operations with actor attribution | 100% |
| M10 | Admin exemption narrowness | `/api/v1/enrich` exemption replaced by per-route allow-list | 100% |

### 8.4 Compatibility

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| COM-1 | Dual-engine parity | Equivalent predicate behavior passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance |
| COM-2 | SQLite | SQLite keeps the same logical predicate semantics and degrades explicitly where ANN is unavailable (falls back to exact scan) |
| COM-3 | Migration compatibility | Migration 020 is forward-only; applying it twice leaves the same schema (idempotent) |
| COM-4 *(v2.1 — DISC-M4)* | Backward compatibility | Existing vector read operations without the predicate continue to work in UAT with a feature flag; the predicate binds to the project context (header `X-Project-Id` / claim `pid` → `ProjectContext`) |

### 8.5 Portability

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| POR-1 | The predicate injection logic is engine-agnostic (same SQL WHERE clause shape on PostgreSQL and SQLite) |
| POR-2 | The HNSW index on PostgreSQL and the exact-scan fallback on SQLite both respect the `project_id` predicate |
| POR-3 *(v2.1 — DISC-H1)* | The `project_id` column on `knowledge_chunk_vector` (added by migration 020 — TDD §4.2 PG / §4.3 SQLite) and the **existing** `project_id` column on `knowledge_entries` (`schema/tables.ts:10` — nullable; KHÔNG có cột `project`) are present on both engines |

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
| Project context missing (`X-Project-Id` trống + không có claim `pid`) *(v2.1 — DISC-M4)* | Critical | Tool path: `PROJECT_CONTEXT_REQUIRED`; route path: `ISOLATION_VIOLATION` — 403 (authorization failure, not authentication) | Fail-closed (`1=0`); 0 rows; never an unfiltered read | IC-04, IC-21, S-4, BR-W2-02 |
| Project context mismatch (context ≠ vector store) *(v2.1)* | Critical | `ISOLATION_VIOLATION` — "Project context required or project mismatch. Required project_id: {required}, found: {found}" | 403 + 0 vectors; no partial results; message never reveals internal details | IC-05, IC-12, S-5, S-10, BR-W2-10/11/15 (v1.x) |
| Entry ngoài scope/project context *(v2.1 — DISC-H1/M4: so trên `project_id` + scope clauses, không có cột `project`)* | Critical | `ISOLATION_VIOLATION` — "Scope mismatch. Required project: {required}, found: {found}" | 403 + 0 rows; no partial results | IC-06, S-6, BR-W2-02 |
| Write attempted against prod `sa4e_db` | Critical | `KB_CHUNK_PROD_NOT_ALLOWED` — 403 | Refused unless explicit `KB_CHUNK_ALLOW_PROD=1` approval; zero-write constraint holds | IC-18, M-020 guard |
| Schema drift on the chunk store | Critical | `KB_CHUNK_SCHEMA_MISMATCH` — 503 | Health verdict FAIL; writes and promotion re-runs refused until reconciled | IC-19, IC-20 |
| Boot path attempts schema mutation (010/020) | Critical | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot is read-only; mutation only via the controlled C2 apply command | IC-17, M-020 |
| Audit write fails on a governed read | Critical | `KB_AUDIT_WRITE_FAILED` | Operation aborted — no unaudited vector read | IC-11, S-7, BR-W2-13 |
| Query vector lệch model/dimension so với contract index *(v2.0)* | Critical | `EMBEDDING_MODEL_MISMATCH` / `EMBEDDING_DIMENSION_MISMATCH` — fail-closed kèm log `[operation, reason, timestamp, actor]` | Reject + log; KHÔNG trả điểm similarity sai; không embed im lặng bằng model khác; terminal cho query đó (BRD v2.0 §2.5 lifecycle) | IC-41, AC2.2, BR-W2-02 (v2.0) |
| Zero-result do thiếu project context *(v2.0, v2.1 anchor fix — DISC-M1)* | High | `PROJECT_CONTEXT_REQUIRED` — lỗi rõ ràng, **không phải "No knowledge found" im lặng / chuỗi rỗng** | Phân biệt với zero-result hợp lệ (corpus rỗng): thiếu project context là lỗi nhận thức được của caller; message nêu rõ project context required | IC-52, AC2.8, BR-W2-09 (v2.0); `dispatchers/search.ts:24` (v2.0 ghi `:23` — line thật là `:24`) |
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
| TC-04 *(v2.1 — DISC-H1/M4)* | Predicate injection unit tests — entries/scope | `ProjectContext` (X-Project-Id/pid) vs `knowledge_entries.project_id` + scope clauses | Predicate `buildReadFilter(ctx)` injected (`project_id` + scope clauses WORKSPACE/PROJECT/SHARED); mismatch refused (IC-03, IC-06) | High |
| TC-05 *(v2.1 — DISC-M4)* | Fail-closed unit tests — thiếu project context | Request without project context (header `X-Project-Id` trống + không có claim `pid`) | Tool path: `PROJECT_CONTEXT_REQUIRED`; route path: 403 `ISOLATION_VIOLATION` (not 401); predicate `1=0` fail-closed (IC-04, IC-21, IC-22; `IsolationLayer.ts:27-29`) | High |
| TC-06 | Route guard tests — jwtAuth coverage | Unauthenticated request to every route under `/api/v1/kb/vector|chunk|quarantine|audit` | 401 UNAUTHORIZED; no auth-exempt route (IC-07, IC-08, R-10…R-16) | High |
| TC-07 | Route guard tests — exemption narrowing | Requests to `/api/v1/enrich` sub-routes | Per-route allow-list only; blanket exemption removed (IC-09, C5/B-21) | High |
| TC-08 *(v2.1 — DISC-M2)* | Route guard tests — cross-project denial | Cross-project read (Project A caller đọc data Project B) | **403 Forbidden — mọi trường hợp** (Wave 2 KHÔNG có admin exception; jwt-auth.ts không có role claim; BR-W2-15 không implement — TDD §6.5; IC-10, R-16, S-8) | High |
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
| AC2.6 | BRD v2.0 §3.1, §2.3 UC-W2-02, §2.4 BR-W2-01, §1.4 C4, §1.5.2 | **§3.1.2 IC-01…IC-40 (sub-design)**, §6.1, §6.2, R-01…R-16, migration 020 (v2.1: backfill M-021 hợp nhất vào 020 — §3.3), §7.1 S-1…S-13 | IC-01…IC-40 + IC-43, IC-44 | TC-01, TC-02 |
| AC2.7 | BRD v2.0 §3.1, §2.3 UC-W2-05, §2.4 BR-W2-10/11 | §2.3 K19, §3.1.1 | IC-49, IC-50, IC-51 | TC-17 |
| AC2.8 | BRD v2.0 §3.1, §2.3 UC-W2-05, §2.4 BR-W2-09 | §3.1.1, §6.3, §9.1 | IC-52 (+ IC-46 fail-closed) | TC-19 |
| AC2.9 | BRD v2.0 §3.1, §2.3 UC-W2-03, §2.4 BR-W2-12 | §3.1.1, §6.2 (methodology), §10.1 | IC-53 (+ IC-13, IC-14 isolation test) | TC-01, TC-02, TC-15 |
| AC2.10 | BRD v2.0 §3.1, §2.3 UC-W2-03, §2.4 BR-W2-08 | §2.2 P22, §2.3 K18, §3.1.1, §6.5, §9.1 | IC-55 | TC-16 |
| AC2.11 | BRD v2.0 §3.1, §8 M2 | §10.1 (toàn bộ TC set), §1.6 A16 | — (test-per-AC obligation) | TC-13 (+ TC-01…TC-19) |

> **Ghi chú mapping:** Row AC2.6 giữ toàn bộ thiết kế con predicate v1.x — §3.1.2 (IC-01…IC-40), §6.1, §6.2, R-01…R-16, migration 020/021 — cùng S-1…S-10, mở rộng thêm S-11…S-13 cho BM25/graph/fusion. Chi tiết disposition từng AC1.x cũ: **BRD v2.0 §11.3(b)**; nội dung v1.x bị loại bỏ/chuyển nơi: **BRD v2.0 §11.3(d)**.

---

## §B. Diagram Set (template extension — carried verbatim from FSD v1.0 §4)

Diagrams are maintained as **native draw.io files** (editable source of truth) with **PNG exports** embedded below. XML is never inlined in this document.

<!-- TA enrichment (v2.1) -->
> **TA Note — v2.1 (diagram labels vs amended text).** Các diagram trong §B được giữ NGUYÊN trạng trong lượt amend v2.1 (ràng buộc task: không đụng `diagrams/`). Một số label trong hình dùng vocabulary tiền-v2.1 và được hiểu theo correction chính thức trong thân tài liệu: (1) **§B.1/§B.2** — "JWT validation → project_id claim check → scope check" được đọc theo **DISC-M4**: project context từ `X-Project-Id`/claim `pid` → `ProjectContext`; "scope check" = scope clauses WORKSPACE/PROJECT/SHARED của `IsolationLayer.buildReadFilter` (không phải claim riêng); không có admin role check (DISC-M2 — IC-10/R-16/S-8); (2) **§B.4** — hộp "RRFMerger" trong fusion stage được đọc theo **DISC-L2**: vehicle fusion 3 legs KB là `fuseRankedList` (sources `'lexical'`/`'vector'`/`'graph'`); RRFMerger chỉ thuộc curated-context path. Diagram có thể re-label ở lượt vẽ lại kế tiếp nếu SM yêu cầu — nội dung text (§3/§6/§7) là nguồn tham chiếu có thẩm quyền.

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
| project_id | Metadata field in `knowledge_chunk_vector` (added by migration 020) and `knowledge_entries` (**already exists** — nullable, `schema/tables.ts:10`), used for project-level isolation |
| scope *(v2.1 — DISC-M4)* | The KBScope clause of an entry — `USER`/`WORKSPACE`/`PROJECT`/`SHARED` (`schema/tables.ts:8`). NOT an alias of `project` and NOT a JWT claim. Visibility is enforced by `IsolationLayer.buildReadFilter` (`IsolationLayer.ts:23-55`) combining `project_id` + scope clauses |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT *(v2.1 — DISC-M4)* | JSON Web Token. **Real claims (code-verified, `jwt-auth.ts:9`): `sub` (userId), `wid` (workspaceId), `pid` (projectId)**, plus optional `pids` array (`jwt-auth.ts:193-199`). Project identity reaches the request via header `X-Project-Id` (`jwt-auth.ts:92`) with fallback to claim `pid` (`jwt-auth.ts:147`) → `createProjectContext(projectId, userId)` (`jwt-auth.ts:97-98`). **There is NO `scope` claim, NO `role` claim, NO `project_id` claim** in the shipped middleware |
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
| fuseRankedList *(v2.0, v2.1 anchor fix)* | Helper fusion hiện có — `retrieval-types.ts:126-142` (RRF_K `:124`; source union `'lexical'\|'vector'\|'graph'` `:128`) — vehicle fusion đúng cho 3 legs KB; TÁI DỤNG; CẤM viết lại (P17; DISC-L2) |
| RRF_K *(v2.0)* | Hằng số fusion = 60 (`retrieval-types.ts:124`), governed constant — không chỉnh per-request (BR-W2-04 v2.0) |
| RRFMerger *(v2.0, v2.1 — DISC-L2)* | Merger fusion hiện có — `rrf-merger.ts:16-34`, shape `{code, memory, graph}` (`:17-20`) — reuse trên **curated-context path** (`curated-context-service.ts:64-67`); KHÔNG dùng cho 3 legs KB (shape không khớp) (P18) |
| BudgetAllocator *(v2.0)* | Context packager progressive disclosure — `budget-allocator.ts:18-61` — TÁI DỤNG (P23, IC-48) |
| Progressive disclosure *(v2.0)* | Trả full content → signature → reference khi budget thắt dần; không cắt cụt không nhãn nguồn (§6.4) |
| TokenBudgetManager *(v2.0, v2.1 anchor fix)* | Token budget accounting — `token-budget-manager.ts:95-132` (`assemble` — DISC-M3) — TÁI DỤNG (P24) |
| Filter-before-paging *(v2.0)* | Filters áp TRƯỚC paging để chống starve — `symbol-search.ts:90-98` (P21, IC-47, AC2.4) |
| Degrade (lexical-only) *(v2.0)* | Vector leg lỗi → rút lui lexical-only KÈM LOG bắt buộc; silent degrade là FAIL (P22, IC-55, §6.5, AC2.10) |
| recall@k *(v2.0)* | Độ phủ top-k kết quả liên quan trên bộ câu hỏi test; đo trên bộ tiếng Việt paraphrase, ngưỡng thống nhất với SM/QA trước gate (AC2.11, A16, TC-13) |
| Source label (nhãn nguồn) *(v2.0)* | file + page/heading + chunk id trên từng packaged segment (AC2.5, BR-W2-07 v2.0, IC-48) |
| Paraphrase *(v2.0)* | Câu hỏi không trùng từ khoá với tài liệu mục tiêu — bộ test AC2.1 (TC-12) |

### 11.2 Requirement Sources and Adjustments Register

> **v2.0:** Register đồng bộ với BRD v2.0 §11.3 (mapping register). Các dòng nói AC1.x như requirement sống đã được thay — AC1.x là di sản scope cũ, disposition đầy đủ tại BRD v2.0 §11.3(b)/(d).
>
> **v2.1:** Các anchor Jira-verbatim trong cột nguồn giữ NGUYÊN VĂN theo Jira; cột treatment phản ánh correction của v2.1 (đọc code thật — DISCREPANCY.md + TDD v2.0). Xem dòng DISCREPANCY.md bên dưới để biết 8 findings được resolve ở đâu.

| Source statement (Jira verbatim / Security / Backlog) | Treatment in FSD v2.0/v2.1 |
|-----------------|------------------------|
| **Jira §Objective** — KB semantic search thật: embed query cùng model, vector search trên chunk vectors, hợp nhất BM25+vector+graph bằng RRF, đóng gói context theo token budget; sửa mọi chỗ mô tả/khả năng lệch code | §1.1 Purpose (8 mục); E2E-HR1 §2.5; ICT §3.1.1 (IC-41…IC-55); §6.3–6.5 |
| **Jira §Scope item 1** — Embed query (EmbeddingService.ts:66-92; guard dimension+model fail-closed) | IC-41; K11; P25; TC-18; AC2.2 |
| **Jira §Scope item 2** — Vector search trên KB (snapshot-retrieval.ts:94-127; brute-force MVP O(n)) | IC-42; K12; P20; BR-W2-13; A17; AC2.1/AC2.10 |
| **Jira §Scope item 3** — Hợp nhất hybrid RRF (retrieval-types.ts:122-142; rrf-merger.ts:16-55; CompositeScorer.ts:40-85) | IC-45; K15; P17/P18/P19; AC2.3. **v2.1 (DISC-L2):** fusion 3 legs KB = `fuseRankedList` (retrieval-types.ts:126-142, source union `:128`); RRFMerger (shape `{code,memory,graph}`) giữ trên curated-context path (curated-context-service.ts:64-67) — TDD §5.1.5 |
| **Jira §Scope item 4** — Top-k + filters (symbol-search.ts:90-98 filter-before-paging) | IC-46/IC-47; K16; P21; TC-14; AC2.3/AC2.4 |
| **Jira §Scope item 5** — Đóng gói ngữ cảnh (budget-allocator.ts:18-61; token-budget-manager.ts:84-120; nhãn nguồn) | IC-48; K17; P23/P24; §6.4; TC (T-AC2.5); AC2.5. **v2.1 (DISC-M3):** anchor TokenBudgetManager sửa thành `token-budget-manager.ts:95-132` (`assemble`) |
| **Jira §Scope item 6** — Sửa lệch (search.ts:8 vs core.ts:57-146; graph-queries.ts:17-20; OrchestrationModule.ts:152 vs :84-85; dispatchers/search.ts:23; curated-helpers.ts:53-77; graph fallback) | IC-49…IC-54; K19; TC-17/TC-19; AC2.7/AC2.8/AC2.9. **v2.1 (DISC-M1):** anchor "No knowledge found" im lặng sửa thành `dispatchers/search.ts:24` |
| **DISCREPANCY.md (SA, 2026-12-19) — 8 findings DISC-H1/H2, M1–M4, L1/L2** *(v2.1)* | **RESOLVED in FSD v2.1 + TDD v2.0** — H1: §1.6 A4, §2.2 P16, §3.1.2 IC-03/06/16/28, §3.3 M-020/M-021+DDL, §4 (TA note, E1, §4.2.3, IX-8/9/10), §8.5 POR-3, WR-6; H2: §2.2 P12/P13, §3.1.2 IC-18/19/20, §3.3 guard codes; M1: IC-52, K19, §3.4, §9.1, register; M2: IC-10, R-16, §7.1 (role table, S-8), §8.3 M8, §10.1 TC-08, §11.3 M8; M3: §1.3/§11.1 definitions, §2.2 P24, K17, IC-48, §3.4, §6.4.1; M4: §1.3/§11.1 definitions (JWT/scope), §2.1, §2.5 E2E-VR1, §3.1.2 (IC-01…IC-06, IC-21), §5.1, §6.1, §6.3, §7.1, §9.1, TC-04/05; L1: §3.3 TA note (numbering 020 vs B-1 011; DEV confirm 011–019 unreserved); L2: §1.1 item 3, §1.3/§11.1 definitions, §2.2 P18, K15, IC-45, §3.4, §6.3 step 3 + §6.3.1 pseudocode. Chi tiết: `documents/SA4E-461/DISCREPANCY.md` + TDD v2.0 §8.1 |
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
| M8: Cross-project denial *(v2.1 — DISC-M2: thay "Admin access control" — không có admin exception Wave 2)* | 100% |
| M9: Audit coverage | 100% |
| M10: Admin exemption narrowness | 100% |

### 11.4 DOCX Export Note

This FSD will be exported to DOCX format after creation using the `embed_image` and `export_docx` MCP tools. The embedded markdown will contain base64-encoded diagrams; the final DOCX will be saved at `documents/SA4E-461/FSD-v2.1-SA4E-461.docx`.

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
| 10 *(v2.1)* | **Amend theo DISCREPANCY.md (8 findings RESOLVED) + đồng bộ TDD v2.0 — KHÔNG đổi scope hybrid**: (a) DISC-H1 — migration 020 chỉ thêm `project_id` vào `knowledge_chunk_vector`; `knowledge_entries` đã có `project_id` nullable + indexes (KHÔNG có cột `project`); (b) DISC-H2 — guard codes `KB_CHUNK_*` trỏ `migrations/chunk/cli-error-codes.ts` (+ `cli-contract.ts:113/:157`, `ChunkSchemaReconciler.ts:130`), phân biệt `KB_VECTOR_*`; (c) DISC-M4 — JWT claims thật `sub`/`wid`/`pid` + header `X-Project-Id` (không có `project_id`/`scope`/`role` claims); isolation thiết kế qua `ProjectContext` + `IsolationLayer.buildReadFilter`; (d) DISC-M2 — admin cross-project (BR-W2-15 v2.0) KHÔNG implement Wave 2; (e) DISC-M1/M3 — anchors `dispatchers/search.ts:24`, `token-budget-manager.ts:95-132`; (f) DISC-L1/L2 — migration numbering note (020 vs B-1 011) + fusion 3 legs KB = `fuseRankedList` (RRFMerger giữ curated path). Ngoài ra: sửa các anchor sai đã tự verify (route files `modules/memory/server/routes/`, IC-08/IC-17/IC-26/IC-32/IC-35, P10, K12, graph fallback `:36`, planned files IC-13/14/15/29, A8 stale) | SM verify 4 findings quan trọng bằng đọc code thật 2026-12-19; TA re-verify toàn bộ anchors bằng grep/đọc `backend/src`; đồng bộ TDD v2.0 (§3.2, §4, §5.1.5, §5.1.7, §5.1.9, §6.2, §6.5) |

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

**FSD-Amend START (v2.1)**: Beginning focused FSD amendment per `documents/SA4E-461/DISCREPANCY.md` (8 findings — SM đã verify 4 quan trọng bằng đọc code thật) + đồng bộ TDD v2.0 (`f99ce872`). Ràng buộc: KHÔNG đổi scope hybrid (11 AC2.x, 3 legs, RRF, packaging, tool-fix, degrade giữ nguyên); chỉ sửa các điểm factual sai. Mọi anchor file:line được TA tự grep/đọc từ `backend/src` trước khi ghi (không bịa).

**FSD-Amend ARTIFACT (v2.1)**: FSD v2.1 amendments to `documents/SA4E-461/FSD.md`:
- **DISC-H1 (data model/migration)**: §1.6 A4, §2.2 P16, §3.1.2 IC-03/IC-06/IC-16/IC-28, §3.3 (TA note + M-020/M-021 + DDL block viết lại theo TDD §4.2/§4.3), §4 (TA note + ERD label note + E1 + §4.2.2 invariant + §4.2.3 viết lại + IX-8/IX-9/IX-10 = index đã có), §5.1, §8.5 POR-3, WR-6. Verify: `schema/tables.ts:10` (project_id TEXT DEFAULT NULL), `schema/indexes.ts:40-41`, `MigrationRunner.ts:44-46`.
- **DISC-H2 (error codes)**: §2.2 P12/P13, §3.1.2 IC-18/IC-19/IC-20, §3.3 guard codes → `migrations/chunk/cli-error-codes.ts:11/:15/:17/:18`, `migrations/chunk/cli-contract.ts:113/:157`, `ChunkSchemaReconciler.ts:130`; phân biệt rõ `KB_CHUNK_*` vs `KB_VECTOR_*` (`vector/cli-error-codes.ts:9-25`).
- **DISC-M4 (JWT claims/isolation)**: §1.3 + §11.1 definitions (JWT/scope), §1.6 WR-2, §2.1 placeholder, §2.5 E2E-VR1, §3.1.2 TA note + IC-01…IC-06/IC-21, §5.1, §6.1 (input/steps/pseudocode 6.1.1), §6.3 (input/steps/pseudocode 6.3.1), §7.1 (role table/fail-closed chain/S-2/S-4/S-5/S-6), §9.1, TC-04/TC-05. Verify: `jwt-auth.ts:9/:92/:147/:193-199`, `IsolationLayer.ts:23-55/:27-29`, `ProjectContext.ts:28`, `OrchestrationModule.ts:125-129/:160`.
- **DISC-M2 (admin cross-project)**: IC-10, R-16, §7.1 role table + BR note + S-8, §8.3 M8, §10.1 TC-08, §11.3 M8 → **NOT IMPLEMENTED Wave 2** (TDD v2.0 §6.5; BR-W2-15 v2.0 = design decision, không phải AC Jira). Verify: grep `admin|role` trong jwt-auth.ts chỉ trả về 2 imports (`:16-17`); KB_PROMOTE thật = RBAC permission (`kb-route-scope.ts:34-39`, `kb-quarantine-routes.ts:119-121`).
- **DISC-M1 (anchor search.ts)**: IC-52, K19, §3.4, §9.1, register → `dispatchers/search.ts:24` (verify: `:23` = query-required check; `:24` = "No knowledge found" im lặng). Graph fallback condition → `:36` (v2.0 ghi `:20-34` thiếu dòng điều kiện).
- **DISC-M3 (anchor token-budget-manager)**: §1.3/§11.1 definitions, P24, K17, IC-48, §3.4, §6.4.1 → `:95-132` (`assemble` — TA verify: hàm trải :95-132, return tại :131; SA ghi :95-129 — chênh 3 dòng cuối, dùng số đã verify).
- **DISC-L1 (migration numbering)**: §3.3 TA note — version 020 (ledger UNIQUE key), migrations dir 001–010 hiện có, 011–019 chưa dùng, B-1 nói "kế tiếp = 011" → DEV confirm 011–019 unreserved tại thời điểm apply; backfill = step trong 020 (không phải version riêng), nguồn backfill = `knowledge_chunk.project_id` (NOT NULL, 010 DDL `:35`).
- **DISC-L2 (RRF fusion)**: §1.1 item 3, §1.3/§11.1 definitions, P18, K15, IC-45, §3.4, §6.3 step 3 + pseudocode → 3 legs KB dùng `fuseRankedList` (retrieval-types.ts:126-142; source union `'lexical'|'vector'|'graph'` :128; RRF_K :124); RRFMerger (shape `{code,memory,graph}` rrf-merger.ts:17-20) giữ curated-context path (curated-context-service.ts:64-67). Composite score qua CompositeScorer (:40-58/:68-85) — finalScore multiplicative theo TDD §5.1.5.
- **Anchor re-verify bổ sung (TA tự phát hiện, đã verify code thật)**: route files thật tại `backend/src/modules/memory/server/routes/` (K4–K8, IC-23…IC-27, IC-39/IC-40 — v2.0 ghi `server/routes/` SAI; routes ĐÃ tồn tại, không phải mới); IC-08 `HttpRouteRegistrar-routes.ts:63-65`; IC-09 exemption `HttpRouteRegistrar-middleware.ts:27-28`; IC-17 `memory-db-bootstrap.ts:106-119`; IC-26 KB_PROMOTE anchors; IC-32 `dispatchers/crud-actions.ts:16-19`; IC-35 `ingest-file-pipeline.ts:80` + `IsolationLayer.ts:84-86/:92-106` (crud-ingest-file.ts chỉ 28 dòng — anchor `:94` không tồn tại); IC-13/14/15/29 = planned deliverables (chưa tồn tại); P10 `kb-vector-routes.ts:30-36` (file 67 dòng — v2.0 ghi `:40-115` vượt file); IC-36/37 envelope anchors; K12 `kb-embeddings.ts:89-109`; A8 stale (boot chỉ apply 001–007; 009/010 CONTROLLED-ONLY `:92-94`; reconcile read-only `:106-119` — C2 đã đóng từ Wave 1).
- **Meta**: Document Information v2.1 + status; Revision History row 2.1; §11.2 register + dòng DISCREPANCY (8 findings RESOLVED); §11.4 DOCX v2.1; §11.5 Change Log row 10.
- **Scope confirmation**: 11 AC2.x (§A.1) nguyên văn; 55 ICT rows (15 hybrid + 40 sub-design) giữ nguyên số lượng; 19 TCs giữ nguyên; S-1…S-13 giữ nguyên; R-01…R-16 giữ nguyên; hybrid/packaging/tool-fix/degrade contracts không đổi — chỉ sửa factual (anchors, claims vocabulary, schema thật, guard-code sources, admin status).

**FSD-Amend DONE**: v2.1 complete — 8 DISCREPANCY findings RESOLVED (H1/H2/M1–M4/L1/L2) + các anchor sai tự verify được sửa; đồng bộ TDD v2.0 §3.2/§4/§5.1.5/§5.1.7/§5.1.9/§6.2/§6.5; KHÔNG đổi scope.


## Addendum — SA4E-459 Wave A: kbRag configuration section

Setting `kbRag.hybridSearchEnabled` (backend admin config screen, Configuration → kbRag). Precedence env `KB_HYBRID_SEARCH_ENABLED` (1/true/0/false, locks the key) > admin value > default. Restart: not required. Shipped default: ~~off~~ **superseded by SA4E-461 default-ON addendum below (default is now ON)** — decision record [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), gate evidence in [evidence/hybrid-default-gate.md](evidence/hybrid-default-gate.md).

| API | Behaviour |
|---|---|
| GET /api/admin/config | `config.kbRag.hybridSearchEnabled` + `config.kbRagMeta.hybridSearchEnabled` {source: env/admin/default, locked, requiresRestart=false, envVar, defaultValue} |
| PATCH /api/admin/config/kbRag/hybridSearchEnabled | zod-validated boolean (true/false/1/0); 400 invalid; 404 unknown key; 409 `LOCKED_BY_ENV` when env is set; 401/403 without auth or CONFIG_EDIT / read-only role; history row + audit row; hot reload |
| POST /api/admin/config/kbRag/reset | writes an empty history row per admin-set key ⇒ back to default |


## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.hybridSearchEnabled (env KB_HYBRID_SEARCH_ENABLED = 1/true/0/false). Mặc định TẮT (đã được thay thế: từ SA4E-461 mặc định là BẬT — xem addendum cuối tài liệu). Đổi trong Configuration → kbRag, không restart, env thắng và khóa dòng (409 LOCKED_BY_ENV).
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-hybrid.png](diagrams/screenshot-config-kbrag-hybrid.png)

![screenshot-config-kbrag-hybrid-on.png](diagrams/screenshot-config-kbrag-hybrid-on.png)

![screenshot-config-kbrag-status.png](diagrams/screenshot-config-kbrag-status.png)


## Addendum 2026-12-25 — FSD v2.2: hybrid search default ON and legacy-DB degrade (SA4E-461)
> Supersedes "default off" in the Wave A and 2026-12-24 addenda above. Requirements: BR-W2-D1..D6 in BRD v2.2 addendum.

### F1. Setting resolution (FR-D1)
| Item | Specification |
|---|---|
| Key | `kbRag.hybridSearchEnabled`, env `KB_HYBRID_SEARCH_ENABLED` |
| Shipped default | `HYBRID_SEARCH_DEFAULT = true` (`backend/src/config/kb-rag/kb-rag-schema.ts`) |
| Precedence | env > admin value > default |
| Env values | `1/true/0/false`. An invalid value is ignored with a warning. |
| Restart | Not required for admin changes (hot reload via `Events.KB_RAG_CONFIG_CHANGED`). An env change needs a process restart. |
| Reader | `hybrid-config.ts` `isHybridSearchEnabled()` reads `getKbRag()` only. |
| `GET /api/admin/config` | `kbRagMeta.hybridSearchEnabled` = `{source: env/admin/default, locked, requiresRestart=false, envVar, defaultValue=true}` |
| Screen description | "Default ON. Off = legacy FTS + composite. On a DB without the chunk store (migrations 010/020) it degrades to lexical-only with a warning." |

### F2. Admin override and env lock (FR-D2, unchanged)
| Call | Result |
|---|---|
| `PATCH /api/admin/config/kbRag/hybridSearchEnabled {value:true/false}` | 200, history and audit row, hot reload |
| Same, with env set | **409 `LOCKED_BY_ENV`** (unchanged) |
| Invalid value / unknown key | 400 / 404 (unchanged) |
| No auth / no CONFIG_EDIT / read-only role | 401 / 403 (unchanged) |
| `POST /api/admin/config/kbRag/reset` | Admin rows cleared, value returns to the default (now ON) |

### F3. `mem_search` routing (FR-D3)
Entry point `handleSearch` (`dispatchers/search.ts`) calls `searchRouted(..., forceLegacy=false)`.

| Step | Condition | Behaviour |
|---|---|---|
| 1 | Project context missing | `PROJECT_CONTEXT_REQUIRED` (unchanged) |
| 2 | Flag OFF (and CRAG off) | Legacy lexical FTS (BM25) + composite + Pega graph fallback. Text output. No warning. |
| 3 | Flag ON, chunk store installed | Hybrid 3-leg RRF, scope and held filters at fusion, packaged JSON envelope. |
| 4 | Step 3, embedding or vector leg fails | `degraded=true`, lexical-only, warn log `HYBRID_SEARCH_VECTOR_DEGRADE` (unchanged). |
| 5 | Flag ON, chunk store missing | `HybridSearchService.requireChunkSchema()` throws `HybridSearchError HYBRID_CHUNK_SCHEMA_MISSING`. `runHybridSearch` and `crag-search` rethrow it. `handleSearch` catches it and runs `searchRouted(..., forceLegacy=true)`. |

### F4. Legacy or fresh DB degrade (FR-D4)
| Item | Specification |
|---|---|
| Trigger | Flag ON (default or set) and `knowledge_chunk` not installed (migrations 010/020 missing) |
| Result | Lexical-only legacy path, with project isolation, held-entry exclusion and the `include_pending` opt-in unchanged |
| Warning prefix | `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]: hybrid search is enabled but the chunk store (migrations 010/020) is not installed; results below are lexical-only (BM25/FTS). Apply it with `npm run kb:chunk:migrate:apply`, or turn kbRag.hybridSearchEnabled off.` |
| Log | warn, `operation=HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE`, `reason=HYBRID_CHUNK_SCHEMA_MISSING`, `project_id`, every occurrence |
| CRAG on | CRAG is skipped in the degraded call. |
| Flag OFF | No warning (the legacy path is the chosen mode). |
| Forbidden | Raw driver error, the old refusal envelope, silent lexical results without warning |
| Code | `engine/hybrid/chunk-schema-degrade.ts` (`isChunkSchemaMissing`, `logChunkSchemaDegrade`, `withChunkSchemaWarning`) |

![Default-ON search flow](diagrams/hybrid-default-on-search-flow.png)

### F5. Zero-result shapes (FR-D5)
| Mode | Zero result output |
|---|---|
| Legacy (flag OFF) | Text "No knowledge found" |
| Degraded (flag ON, legacy DB) | Warning prefix, then the text zero-result |
| Hybrid DB (flag ON) | JSON envelope with `results=[]`, `error=null` |

### F6. Operator procedure to turn the flag off (FR-D6)
| Step | Admin screen | Environment |
|---|---|---|
| 1 | Open backend admin → Configuration → kbRag | Set `KB_HYBRID_SEARCH_ENABLED=0` in the backend environment |
| 2 | Switch `hybridSearchEnabled` off | Restart the backend |
| 3 | Check Recent Changes row (old, new, user, time) | Check the row shows "set by env … (locked)" |
| Result | Legacy lexical path on the next call | Same, and the screen toggle is disabled (409 on PATCH) |
| Undo | Switch on, or Reset kbRag | Unset the variable and restart |

![Operator control](diagrams/hybrid-flag-operator-control.png)

### F7. Test impact and traceability
| Req | Test evidence |
|---|---|
| FR-D1 | `kb-rag-resolver` literal default `true`; admin.config-kbrag suites |
| FR-D2 | admin.config-kbrag* (409 `LOCKED_BY_ENV` unchanged) |
| FR-D3, FR-D5 | ExplicitZeroResult UT-EZR-01..04 (pinned OFF), UT-EZR-03d, UT-EZR-03e |
| FR-D4 | `HybridSearchService.chunk-schema`; MemSearchScopeAndPending, SA4E-331-CrossProjectIsolation and IncludeWorkerFindings default-ON cases |
| Gates | gates.json: isolation SQLite+PG, TwoProjectIsolation, held-entry, PG UAT, embedding degrade, wrong-model skip |
| Run results | Commit dab57327: backend `tsc --noEmit` clean, 1733 tests, 0 failed, 2 pending. Commit 63b4a3d0: two green runs, 172/172, performance sanity. |

Flag-OFF cases stay explicit in the four suites; nothing was skipped or weakened.

### F8. Diagram index
| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Default-ON search flow | [hybrid-default-on-search-flow.png](diagrams/hybrid-default-on-search-flow.png) | [hybrid-default-on-search-flow.drawio](diagrams/hybrid-default-on-search-flow.drawio) |
| 2 | Operator control and precedence | [hybrid-flag-operator-control.png](diagrams/hybrid-flag-operator-control.png) | [hybrid-flag-operator-control.drawio](diagrams/hybrid-flag-operator-control.drawio) |

Out of scope: real-LLM evidence, Jira status changes, reranker and CRAG defaults, production migration.
Revision: FSD v2.2, 2026-12-25, BA Agent.
